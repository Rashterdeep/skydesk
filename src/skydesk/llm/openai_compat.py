"""OpenAI-compatible chat completions provider (OpenAI, Groq, OpenRouter, LM Studio)."""

from __future__ import annotations

import json
import uuid
from typing import Any

import httpx

from skydesk.llm.base import BaseLLMProvider, LLMProviderError
from skydesk.llm.types import LLMResponse, Message, ToolCall, ToolSchema


class OpenAICompatProvider(BaseLLMProvider):
    """Calls any OpenAI-compatible /chat/completions endpoint with tool calling."""

    name = "openai"

    def __init__(
        self,
        api_key: str,
        model: str = "gpt-4o-mini",
        base_url: str = "https://api.openai.com/v1",
        timeout: int = 60,
        client: httpx.Client | None = None,
    ) -> None:
        self.api_key = api_key
        self.model = model
        self.base_url = base_url.rstrip("/")
        self.timeout = timeout
        self._client = client

    def is_configured(self) -> bool:
        return bool(self.api_key and self.model and self.base_url)

    def _get_client(self) -> tuple[httpx.Client, bool]:
        if self._client is not None:
            return self._client, False
        return httpx.Client(timeout=self.timeout), True

    def _serialize_messages(self, messages: list[Message]) -> list[dict[str, Any]]:
        out: list[dict[str, Any]] = []
        for msg in messages:
            if msg.role == "assistant" and msg.tool_calls:
                out.append(
                    {
                        "role": "assistant",
                        "content": msg.content or None,
                        "tool_calls": [
                            {
                                "id": tc.id,
                                "type": "function",
                                "function": {
                                    "name": tc.name,
                                    "arguments": json.dumps(tc.arguments),
                                },
                            }
                            for tc in msg.tool_calls
                        ],
                    }
                )
            elif msg.role == "tool":
                out.append(
                    {
                        "role": "tool",
                        "tool_call_id": msg.tool_call_id or "call_0",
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
            raise LLMProviderError("OpenAI API key is not configured.")

        payload: dict[str, Any] = {
            "model": self.model,
            "messages": self._serialize_messages(messages),
            "temperature": temperature,
        }
        if tools:
            payload["tools"] = [t.to_openai() for t in tools]
            payload["tool_choice"] = "auto"

        headers = {
            "Authorization": f"Bearer {self.api_key}",
            "Content-Type": "application/json",
        }

        client, should_close = self._get_client()
        try:
            resp = client.post(
                f"{self.base_url}/chat/completions",
                headers=headers,
                json=payload,
            )
            resp.raise_for_status()
            data = resp.json()
        except Exception as exc:
            raise LLMProviderError(f"OpenAI request failed: {exc}") from exc
        finally:
            if should_close:
                client.close()

        choices = data.get("choices") or []
        if not choices:
            raise LLMProviderError("OpenAI response contained no choices.")

        message = choices[0].get("message") or {}
        tool_calls: list[ToolCall] = []
        for raw_call in message.get("tool_calls") or []:
            fn = raw_call.get("function") or {}
            raw_args = fn.get("arguments") or "{}"
            try:
                args = json.loads(raw_args) if isinstance(raw_args, str) else dict(raw_args)
            except json.JSONDecodeError:
                args = {}
            tool_calls.append(
                ToolCall(
                    id=raw_call.get("id") or f"call_{uuid.uuid4().hex[:8]}",
                    name=fn.get("name", ""),
                    arguments=args,
                )
            )

        return LLMResponse(
            text=message.get("content") or "",
            tool_calls=tool_calls,
            provider=self.name,
            model=self.model,
            raw=data,
        )
