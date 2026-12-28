"""Tests for hybrid LLM providers (MockTransport) and router fallback."""

import json

import httpx
import pytest

from skydesk.config import ProviderSettings
from skydesk.llm.anthropic import AnthropicProvider
from skydesk.llm.base import LLMProviderError
from skydesk.llm.gemini import GeminiProvider
from skydesk.llm.ollama import OllamaProvider
from skydesk.llm.openai_compat import OpenAICompatProvider
from skydesk.llm.router import LLMRouter
from skydesk.llm.types import Message, ToolSchema

SAMPLE_TOOL = ToolSchema(
    name="open_this_pc",
    description="Open This PC",
    parameters={"type": "object", "properties": {}},
)


def _mock_client(handler) -> httpx.Client:
    return httpx.Client(transport=httpx.MockTransport(handler))


def test_ollama_provider_parses_tool_calls() -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        assert request.url.path == "/api/chat"
        body = json.loads(request.content)
        assert body["tools"][0]["function"]["name"] == "open_this_pc"
        return httpx.Response(
            200,
            json={
                "message": {
                    "role": "assistant",
                    "content": "",
                    "tool_calls": [
                        {"function": {"name": "open_this_pc", "arguments": {}}}
                    ],
                }
            },
        )

    provider = OllamaProvider(client=_mock_client(handler))
    resp = provider.chat([Message(role="user", content="open pc")], tools=[SAMPLE_TOOL])
    assert resp.provider == "ollama"
    assert len(resp.tool_calls) == 1
    assert resp.tool_calls[0].name == "open_this_pc"


def test_openai_provider_parses_tool_calls() -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        assert request.headers["Authorization"] == "Bearer sk-test"
        return httpx.Response(
            200,
            json={
                "choices": [
                    {
                        "message": {
                            "role": "assistant",
                            "content": "Opening now.",
                            "tool_calls": [
                                {
                                    "id": "call_1",
                                    "type": "function",
                                    "function": {
                                        "name": "open_this_pc",
                                        "arguments": "{}",
                                    },
                                }
                            ],
                        }
                    }
                ]
            },
        )

    provider = OpenAICompatProvider(api_key="sk-test", client=_mock_client(handler))
    resp = provider.chat([Message(role="user", content="open pc")], tools=[SAMPLE_TOOL])
    assert resp.tool_calls[0].id == "call_1"
    assert resp.text == "Opening now."


def test_gemini_provider_parses_function_call() -> None:
    def handler(_request: httpx.Request) -> httpx.Response:
        return httpx.Response(
            200,
            json={
                "candidates": [
                    {
                        "content": {
                            "parts": [
                                {"functionCall": {"name": "open_this_pc", "args": {}}}
                            ]
                        }
                    }
                ]
            },
        )

    provider = GeminiProvider(api_key="gem-key", client=_mock_client(handler))
    resp = provider.chat(
        [Message(role="system", content="sys"), Message(role="user", content="hi")],
        tools=[SAMPLE_TOOL],
    )
    assert resp.tool_calls[0].name == "open_this_pc"


def test_anthropic_provider_parses_tool_use() -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        assert request.headers["x-api-key"] == "ant-key"
        return httpx.Response(
            200,
            json={
                "content": [
                    {"type": "text", "text": "Sure!"},
                    {"type": "tool_use", "id": "tu_1", "name": "open_this_pc", "input": {}},
                ]
            },
        )

    provider = AnthropicProvider(api_key="ant-key", client=_mock_client(handler))
    resp = provider.chat([Message(role="user", content="hi")], tools=[SAMPLE_TOOL])
    assert resp.text == "Sure!"
    assert resp.tool_calls[0].name == "open_this_pc"


def test_router_falls_back_when_primary_fails() -> None:
    def fail_handler(_req: httpx.Request) -> httpx.Response:
        return httpx.Response(503, text="down")

    def ok_handler(_req: httpx.Request) -> httpx.Response:
        return httpx.Response(
            200, json={"choices": [{"message": {"content": "From OpenAI fallback"}}]}
        )

    settings = ProviderSettings(active_provider="ollama", fallback_chain=["openai"])
    router = LLMRouter(
        settings,
        providers={
            "ollama": OllamaProvider(client=_mock_client(fail_handler)),
            "openai": OpenAICompatProvider(api_key="sk-ok", client=_mock_client(ok_handler)),
        },
    )
    resp = router.chat([Message(role="user", content="hello")])
    assert resp.provider == "openai"
    assert resp.text == "From OpenAI fallback"


def test_router_raises_when_all_providers_fail() -> None:
    settings = ProviderSettings(active_provider="ollama", fallback_chain=["openai"])
    router = LLMRouter(
        settings,
        providers={
            "ollama": OllamaProvider(base_url="", model=""),
            "openai": OpenAICompatProvider(api_key=""),
        },
    )
    with pytest.raises(LLMProviderError):
        router.chat([Message(role="user", content="hello")])
