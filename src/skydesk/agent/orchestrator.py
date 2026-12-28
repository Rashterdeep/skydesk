"""Multi-step tool-calling agent orchestrator for SkyDesk."""

from __future__ import annotations

import json
import logging
from collections.abc import Callable
from typing import Any

from skydesk.agent.prompts import build_system_prompt
from skydesk.agent.registry import ToolRegistry
from skydesk.config import Settings
from skydesk.llm.base import LLMProviderError
from skydesk.llm.router import LLMRouter
from skydesk.llm.types import Message
from skydesk.safety import SafetyGate

logger = logging.getLogger("skydesk.agent")

# Event callback receives (event_type, payload) for UI / logging updates.
EventCallback = Callable[[str, dict[str, Any]], None]


class AgentOrchestrator:
    """Runs conversational turns with tool calling, memory, and safety checks."""

    def __init__(
        self,
        settings: Settings,
        router: LLMRouter,
        registry: ToolRegistry,
        safety_gate: SafetyGate | None = None,
        on_event: EventCallback | None = None,
    ) -> None:
        self.settings = settings
        self.router = router
        self.registry = registry
        self.safety_gate = safety_gate or SafetyGate(settings.safety)
        self.on_event = on_event
        self.history: list[Message] = []
        self.reset()

    def _emit(self, event_type: str, payload: dict[str, Any]) -> None:
        if self.on_event is not None:
            try:
                self.on_event(event_type, payload)
            except Exception:  # pragma: no cover
                logger.exception("Event callback error for %s", event_type)

    def reset(self) -> None:
        """Clear conversation history while keeping system prompt."""
        self.history = [Message(role="system", content=build_system_prompt(self.settings))]

    def refresh_system_prompt(self) -> None:
        if self.history and self.history[0].role == "system":
            self.history[0].content = build_system_prompt(self.settings)
        else:
            self.history.insert(0, Message(role="system", content=build_system_prompt(self.settings)))

    def _execute_tool(self, name: str, arguments: dict[str, Any]) -> str:
        tool = self.registry.get(name)
        if tool is None:
            return json.dumps({"ok": False, "error": f"Unknown tool: {name}"})

        reason = f"Execute '{name}' ({tool.description})"
        if not self.safety_gate.approve(name, arguments, tool.risk, reason):
            self._emit("tool_denied", {"tool": name, "args": arguments, "risk": tool.risk.value})
            return json.dumps(
                {
                    "ok": False,
                    "blocked": True,
                    "error": f"User declined {tool.risk.value}-risk action '{name}'.",
                }
            )

        self._emit("tool_start", {"tool": name, "args": arguments, "risk": tool.risk.value})
        try:
            result = tool.run(arguments)
            self._emit("tool_done", {"tool": name, "result": result[:500]})
            return result
        except TypeError as exc:
            err = f"Invalid arguments for '{name}': {exc}"
            self._emit("tool_error", {"tool": name, "error": err})
            return json.dumps({"ok": False, "error": err})
        except Exception as exc:
            err = str(exc)
            logger.exception("Tool %s failed", name)
            self._emit("tool_error", {"tool": name, "error": err})
            return json.dumps({"ok": False, "error": err})

    def run_turn(self, user_text: str) -> str:
        """Process a user command through up to max_agent_steps tool iterations."""
        text = user_text.strip()
        if not text:
            return ""

        self.history.append(Message(role="user", content=text))
        self._emit("user_message", {"text": text})
        schemas = self.registry.schemas()
        max_steps = max(1, self.settings.safety.max_agent_steps)

        for step in range(1, max_steps + 1):
            self._emit("thinking", {"step": step, "provider": self.settings.llm.active_provider})
            try:
                response = self.router.chat(self.history, tools=schemas)
            except LLMProviderError as exc:
                msg = f"I couldn't reach any AI provider right now. {exc}"
                self._emit("error", {"error": msg})
                self.history.append(Message(role="assistant", content=msg))
                return msg

            if not response.tool_calls:
                final_text = response.text.strip() or "Done."
                self.history.append(Message(role="assistant", content=final_text))
                self._emit(
                    "assistant_message",
                    {"text": final_text, "provider": response.provider, "model": response.model},
                )
                return final_text

            self.history.append(
                Message(
                    role="assistant",
                    content=response.text or "",
                    tool_calls=response.tool_calls,
                )
            )
            for tc in response.tool_calls:
                result = self._execute_tool(tc.name, tc.arguments)
                self.history.append(
                    Message(
                        role="tool",
                        tool_call_id=tc.id,
                        name=tc.name,
                        content=result,
                    )
                )

        fallback = "I completed several steps and paused before hitting the step limit. Let me know if you want me to continue."
        self.history.append(Message(role="assistant", content=fallback))
        self._emit("assistant_message", {"text": fallback})
        return fallback
