"""Local Ollama LLM provider (/api/chat with native tool calling)."""

from __future__ import annotations

import json
import uuid
from typing import Any

import httpx

from skydesk.llm.base import BaseLLMProvider, LLMProviderError
from skydesk.llm.types import LLMResponse, Message, ToolCall, ToolSchema


class OllamaProvider(BaseLLMProvider):
    """Connects to a local or LAN Ollama server for free offline inference."""

    name = "ollama"

    def __init__(
        self,
        base_url: str = "http://localhost:11434",
        model: str = "qwen2.5:7b",
        timeout: int = 60,
        client: httpx.Client | None = None,
    ) -> None:
        self.base_url = base_url.rstrip("/")
        self.model = model
        self.timeout = timeout
        self._client = client

    def is_configured(self) -> bool:
        return bool(self.base_url and self.model)

    def _get_client(self) -> tuple[httpx.Client, bool]:
        if self._client is not None:
            return self._client, False
        return httpx.Client(timeout=self.timeout), True

    def health_check(self) -> tuple[bool, str]:
        if not self.is_configured():
            return False, "Ollama URL or model not set."
        client, should_close = self._get_client()
        try:
            resp = client.get(f"{self.base_url}/api/tags")
            resp.raise_for_status()
            models = [m.get("name", "") for m in resp.json().get("models", [])]
            has_model = any(self.model == m or m.startswith(self.model) for m in models)
            if has_model:
                return True, f"Connected ({self.model} ready)"
            return True, f"Ollama running; pull model with: ollama pull {self.model}"
        except Exception as exc:
            return False, f"Ollama unreachable at {self.base_url}: {exc}"
        finally:
            if should_close:
                client.close()

    def _serialize_messages(self, messages: list[Message]) -> list[dict[str, Any]]:
        out: list[dict[str, Any]] = []
        for msg in messages:
            if msg.role == "assistant" and msg.tool_calls:
                out.append(
                    {
                        "role": "assistant",
                        "content": msg.content or "",
                        "tool_calls": [
                            {"function": {"name": tc.name, "arguments": tc.arguments}}
                            for tc in msg.tool_calls
                        ],
                    }
                )
            elif msg.role == "tool":
                out.append(
                    {
                        "role": "tool",
                        "content": msg.content,
                    }
                )
            else:
                out.append({"role": msg.role, "content": msg.content})
        return out

    def chat(
        self,
        messages: list[Message],
        tools: list[ToolSchema] | None = None,
        temperature: float = 0.3,
    ) -> LLMResponse:
        if not self.is_configured():
            raise LLMProviderError("Ollama provider is not configured.")

        payload: dict[str, Any] = {
            "model": self.model,
            "messages": self._serialize_messages(messages),
            "stream": False,
            "options": {"temperature": temperature},
        }
        if tools:
            payload["tools"] = [t.to_openai() for t in tools]

        client, should_close = self._get_client()
        try:
            resp = client.post(f"{self.base_url}/api/chat", json=payload)
            resp.raise_for_status()
            data = resp.json()
        except Exception as exc:
            raise LLMProviderError(f"Ollama request failed: {exc}") from exc
        finally:
            if should_close:
                client.close()

        message = data.get("message") or {}
        tool_calls: list[ToolCall] = []
        for raw_call in message.get("tool_calls") or []:
            fn = raw_call.get("function") or {}
            args = fn.get("arguments") or {}
            if isinstance(args, str):
                try:
                    args = json.loads(args)
                except json.JSONDecodeError:
                    args = {}
            tool_calls.append(
                ToolCall(
                    id=raw_call.get("id") or f"call_{uuid.uuid4().hex[:8]}",
                    name=fn.get("name", ""),
                    arguments=dict(args),
                )
            )

        return LLMResponse(
            text=message.get("content") or "",
            tool_calls=tool_calls,
            provider=self.name,
            model=self.model,
            raw=data,
        )
