"""Anthropic Claude Messages API provider with tool use."""

from __future__ import annotations

import uuid
from typing import Any

import httpx

from skydesk.llm.base import BaseLLMProvider, LLMProviderError
from skydesk.llm.types import LLMResponse, Message, ToolCall, ToolSchema


class AnthropicProvider(BaseLLMProvider):
    """Calls Anthropic /v1/messages endpoint with structured tool use."""

    name = "anthropic"

    def __init__(
        self,
        api_key: str,
        model: str = "claude-3-5-sonnet-latest",
        timeout: int = 60,
        client: httpx.Client | None = None,
    ) -> None:
        self.api_key = api_key
        self.model = model
        self.timeout = timeout
        self._client = client

    def is_configured(self) -> bool:
        return bool(self.api_key and self.model)

    def _get_client(self) -> tuple[httpx.Client, bool]:
        if self._client is not None:
            return self._client, False
        return httpx.Client(timeout=self.timeout), True

    def _serialize(
        self, messages: list[Message]
    ) -> tuple[str, list[dict[str, Any]]]:
        system_parts: list[str] = []
        out: list[dict[str, Any]] = []

        for msg in messages:
            if msg.role == "system":
                system_parts.append(msg.content)
            elif msg.role == "assistant":
                blocks: list[dict[str, Any]] = []
                if msg.content:
                    blocks.append({"type": "text", "text": msg.content})
                for tc in msg.tool_calls:
                    blocks.append(
                        {
                            "type": "tool_use",
                            "id": tc.id,
                            "name": tc.name,
                            "input": tc.arguments,
                        }
                    )
                out.append({"role": "assistant", "content": blocks or msg.content})
            elif msg.role == "tool":
                block = {
                    "type": "tool_result",
                    "tool_use_id": msg.tool_call_id or "call_0",
                    "content": msg.content,
                }
                if out and out[-1]["role"] == "user" and isinstance(out[-1]["content"], list):
                    out[-1]["content"].append(block)
                else:
                    out.append({"role": "user", "content": [block]})
            else:
                out.append({"role": "user", "content": msg.content})

        return "\n\n".join(system_parts), out

    def chat(
        self,
        messages: list[Message],
        tools: list[ToolSchema] | None = None,
        temperature: float = 0.3,
    ) -> LLMResponse:
        if not self.is_configured():
            raise LLMProviderError("Anthropic API key is not configured.")

        system_text, serialized = self._serialize(messages)
        payload: dict[str, Any] = {
            "model": self.model,
            "max_tokens": 2048,
            "temperature": temperature,
            "messages": serialized,
        }
        if system_text:
            payload["system"] = system_text
        if tools:
            payload["tools"] = [t.to_anthropic() for t in tools]

        headers = {
            "x-api-key": self.api_key,
            "anthropic-version": "2023-06-01",
            "content-type": "application/json",
        }

        client, should_close = self._get_client()
        try:
            resp = client.post("https://api.anthropic.com/v1/messages", headers=headers, json=payload)
            resp.raise_for_status()
            data = resp.json()
        except Exception as exc:
            raise LLMProviderError(f"Anthropic request failed: {exc}") from exc
        finally:
            if should_close:
                client.close()

        texts: list[str] = []
        tool_calls: list[ToolCall] = []
        for block in data.get("content") or []:
            btype = block.get("type")
            if btype == "text":
                texts.append(block.get("text", ""))
            elif btype == "tool_use":
                tool_calls.append(
                    ToolCall(
                        id=block.get("id") or f"call_{uuid.uuid4().hex[:8]}",
                        name=block.get("name", ""),
                        arguments=dict(block.get("input") or {}),
                    )
                )

        return LLMResponse(
            text="".join(texts),
            tool_calls=tool_calls,
            provider=self.name,
            model=self.model,
            raw=data,
        )
