"""Tests for AgentOrchestrator tool loop and SafetyGate."""

from skydesk.agent.orchestrator import AgentOrchestrator
from skydesk.agent.registry import Tool, ToolRegistry
from skydesk.config import Settings
from skydesk.llm.base import BaseLLMProvider
from skydesk.llm.router import LLMRouter
from skydesk.llm.types import LLMResponse, Message, ToolCall, ToolSchema
from skydesk.safety import RiskLevel, SafetyGate


class _ScriptedProvider(BaseLLMProvider):
    name = "scripted"

    def __init__(self, responses: list[LLMResponse]) -> None:
        self._responses = list(responses)
        self.calls = 0

    def is_configured(self) -> bool:
        return True

    def chat(
        self,
        messages: list[Message],
        tools: list[ToolSchema] | None = None,
        temperature: float = 0.3,
    ) -> LLMResponse:
        resp = self._responses[self.calls]
        self.calls += 1
        return resp


def test_multi_step_tool_execution() -> None:
    settings = Settings()
    settings.llm.active_provider = "scripted"
    settings.llm.fallback_chain = []

    registry = ToolRegistry()
    seen: list[str] = []
    registry.register(
        Tool(
            name="greet",
            description="Say hi",
            parameters={"type": "object", "properties": {"name": {"type": "string"}}},
            handler=lambda name: (seen.append(name) or {"ok": True, "greeting": f"Hello {name}"}),
            risk=RiskLevel.LOW,
        )
    )

    provider = _ScriptedProvider(
        [
            LLMResponse(tool_calls=[ToolCall(id="c1", name="greet", arguments={"name": "Asha"})]),
            LLMResponse(text="I greeted Asha for you!"),
        ]
    )
    router = LLMRouter(settings.llm, providers={"scripted": provider})
    agent = AgentOrchestrator(settings, router, registry)

    reply = agent.run_turn("Greet Asha")
    assert reply == "I greeted Asha for you!"
    assert seen == ["Asha"]


def test_safety_gate_blocks_high_risk_when_declined() -> None:
    settings = Settings()
    settings.llm.active_provider = "scripted"
    settings.llm.fallback_chain = []
    settings.safety.confirm_high_risk = True

    deleted = False

    def danger() -> dict:
        nonlocal deleted
        deleted = True
        return {"ok": True}

    registry = ToolRegistry()
    registry.register(
        Tool(
            name="danger_op",
            description="Delete something",
            parameters={"type": "object", "properties": {}},
            handler=danger,
            risk=RiskLevel.HIGH,
        )
    )

    provider = _ScriptedProvider(
        [
            LLMResponse(tool_calls=[ToolCall(id="c1", name="danger_op", arguments={})]),
            LLMResponse(text="Okay, I cancelled that action."),
        ]
    )
    router = LLMRouter(settings.llm, providers={"scripted": provider})
    gate = SafetyGate(settings.safety, confirm_cb=lambda *_args: False)
    agent = AgentOrchestrator(settings, router, registry, safety_gate=gate)

    reply = agent.run_turn("Do dangerous thing")
    assert deleted is False
    assert "cancelled" in reply.lower()
