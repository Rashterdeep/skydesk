"""Hybrid LLM router supporting runtime switching and automatic fallback."""

from __future__ import annotations

import logging

from skydesk.config import ProviderSettings
from skydesk.llm.anthropic import AnthropicProvider
from skydesk.llm.base import BaseLLMProvider, LLMProviderError
from skydesk.llm.gemini import GeminiProvider
from skydesk.llm.ollama import OllamaProvider
from skydesk.llm.openai_compat import OpenAICompatProvider
from skydesk.llm.types import LLMResponse, Message, ToolSchema

logger = logging.getLogger("skydesk.llm.router")


class LLMRouter:
    """Routes requests to the active provider with optional fallback chain."""

    def __init__(
        self,
        settings: ProviderSettings,
        providers: dict[str, BaseLLMProvider] | None = None,
    ) -> None:
        self.settings = settings
        self.providers: dict[str, BaseLLMProvider] = providers or self._build_providers(settings)

    @staticmethod
    def _build_providers(s: ProviderSettings) -> dict[str, BaseLLMProvider]:
        return {
            "ollama": OllamaProvider(
                base_url=s.ollama_base_url,
                model=s.ollama_model,
                timeout=s.timeout_seconds,
            ),
            "openai": OpenAICompatProvider(
                api_key=s.openai_api_key,
                model=s.openai_model,
                base_url=s.openai_base_url,
                timeout=s.timeout_seconds,
            ),
            "gemini": GeminiProvider(
                api_key=s.gemini_api_key,
                model=s.gemini_model,
                timeout=s.timeout_seconds,
            ),
            "anthropic": AnthropicProvider(
                api_key=s.anthropic_api_key,
                model=s.anthropic_model,
                timeout=s.timeout_seconds,
            ),
        }

    def reload(self, settings: ProviderSettings) -> None:
        """Rebuild providers after user changes settings at runtime."""
        self.settings = settings
        self.providers = self._build_providers(settings)

    def set_active_provider(self, provider_name: str) -> None:
        key = provider_name.strip().lower()
        if key not in self.providers:
            raise ValueError(f"Unknown provider '{provider_name}'. Choose from: {list(self.providers)}")
        self.settings.active_provider = key

    def provider_order(self) -> list[str]:
        seen: list[str] = []
        for name in [self.settings.active_provider, *self.settings.fallback_chain]:
            key = name.strip().lower()
            if key in self.providers and key not in seen:
                seen.append(key)
        return seen

    def status_report(self) -> dict[str, tuple[bool, str]]:
        return {name: provider.health_check() for name, provider in self.providers.items()}

    def chat(
        self,
        messages: list[Message],
        tools: list[ToolSchema] | None = None,
        temperature: float | None = None,
    ) -> LLMResponse:
        temp = self.settings.temperature if temperature is None else temperature
        errors: list[str] = []

        for name in self.provider_order():
            provider = self.providers[name]
            if not provider.is_configured():
                errors.append(f"{name}: not configured")
                continue
            try:
                response = provider.chat(messages, tools=tools, temperature=temp)
                if name != self.settings.active_provider:
                    logger.info("Fell back from %s to %s", self.settings.active_provider, name)
                return response
            except LLMProviderError as exc:
                logger.warning("Provider %s failed: %s", name, exc)
                errors.append(f"{name}: {exc}")

        raise LLMProviderError(
            "No LLM provider succeeded. Check Ollama or configure an API key.\n"
            + "\n".join(f"  - {e}" for e in errors)
        )
