"""Abstract base class for SkyDesk LLM providers."""

from __future__ import annotations

from abc import ABC, abstractmethod

from skydesk.llm.types import LLMResponse, Message, ToolSchema


class LLMProviderError(RuntimeError):
    """Raised when an LLM provider fails or is misconfigured."""


class BaseLLMProvider(ABC):
    """Common interface implemented by Ollama, OpenAI, Gemini, and Anthropic."""

    name: str = "base"

    @abstractmethod
    def is_configured(self) -> bool:
        """Return True if the provider has the credentials/URL required to run."""

    @abstractmethod
    def chat(
        self,
        messages: list[Message],
        tools: list[ToolSchema] | None = None,
        temperature: float = 0.3,
    ) -> LLMResponse:
        """Run a chat completion turn with optional tool schemas."""

    def health_check(self) -> tuple[bool, str]:
        """Return (ok, message) describing current provider availability."""
        return (self.is_configured(), "Configured" if self.is_configured() else "Not configured")
