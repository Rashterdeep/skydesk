"""Google Gemini REST API provider with function calling."""

from __future__ import annotations

import json
import uuid
from typing import Any

import httpx

from skydesk.llm.base import BaseLLMProvider, LLMProviderError
from skydesk.llm.types import LLMResponse, Message, ToolCall, ToolSchema


class GeminiProvider(BaseLLMProvider):
    """Calls Google Gemini generateContent REST API with tool calling."""

    name = "gemini"

    def __init__(
        self,
        api_key: str,
        model: str = "gemini-2.5-flash",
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
        contents: list[dict[str, Any]] = []

        for msg in messages:
            if msg.role == "system":
                system_parts.append(msg.content)
            elif msg.role == "assistant":
                parts: list[dict[str, Any]] = []
                if msg.content:
                    parts.append({"text": msg.content})
                for tc in msg.tool_calls:
                    parts.append({"functionCall": {"name": tc.name, "args": tc.arguments}})
                contents.append({"role": "model", "parts": parts or [{"text": ""}]})
            elif msg.role == "tool":
                try:
                    parsed = json.loads(msg.content)
                    payload = parsed if isinstance(parsed, dict) else {"result": parsed}
                except json.JSONDecodeError:
                    payload = {"result": msg.content}
                contents.append(
                    {
                        "role": "user",
                        "parts": [
                            {
                                "functionResponse": {
                                    "name": msg.name or "tool",
                                    "response": payload,
                                }
                            }
                        ],
                    }
                )
            else:
                contents.append({"role": "user", "parts": [{"text": msg.content}]})

        return "\n\n".join(system_parts), contents

    def chat(
        self,
        messages: list[Message],
        tools: list[ToolSchema] | None = None,
        temperature: float = 0.3,
    ) -> LLMResponse:
        if not self.is_configured():
            raise LLMProviderError("Gemini API key is not configured.")

        system_text, contents = self._serialize(messages)
        payload: dict[str, Any] = {
            "contents": contents,
            "generationConfig": {"temperature": temperature},
        }
        if system_text:
            payload["systemInstruction"] = {"parts": [{"text": system_text}]}
        if tools:
            payload["tools"] = [{"functionDeclarations": [t.to_gemini() for t in tools]}]

        url = f"https://generativelanguage.googleapis.com/v1beta/models/{self.model}:generateContent"
        client, should_close = self._get_client()
        try:
            resp = client.post(url, params={"key": self.api_key}, json=payload)
            resp.raise_for_status()
            data = resp.json()
        except Exception as exc:
            raise LLMProviderError(f"Gemini request failed: {exc}") from exc
        finally:
            if should_close:
                client.close()

        candidates = data.get("candidates") or []
        if not candidates:
            raise LLMProviderError("Gemini response contained no candidates.")

        parts = (candidates[0].get("content") or {}).get("parts") or []
        texts: list[str] = []
        tool_calls: list[ToolCall] = []
        for part in parts:
            if "text" in part:
                texts.append(part["text"])
            if "functionCall" in part:
                fc = part["functionCall"]
                tool_calls.append(
                    ToolCall(
                        id=f"call_{uuid.uuid4().hex[:8]}",
                        name=fc.get("name", ""),
                        arguments=dict(fc.get("args") or {}),
                    )
                )

        return LLMResponse(
            text="".join(texts),
            tool_calls=tool_calls,
            provider=self.name,
            model=self.model,
            raw=data,
        )
