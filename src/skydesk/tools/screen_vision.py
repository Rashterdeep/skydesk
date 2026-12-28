"""Live screen vision advisor: capture screen and suggest smart ideas in Hinglish/Hindi/English."""

from __future__ import annotations

import base64
import io
import logging
from collections.abc import Callable
from typing import Any

import httpx

from skydesk.agent.registry import Tool, ToolRegistry
from skydesk.config import Settings
from skydesk.safety import RiskLevel

logger = logging.getLogger("skydesk.tools.screen_vision")

CaptureFn = Callable[[], bytes]


def default_capture_screen_jpeg(max_width: int = 1280, quality: int = 72) -> bytes:
    """Capture desktop screen and compress to JPEG bytes for fast vision API analysis."""
    from PIL import ImageGrab  # type: ignore

    img = ImageGrab.grab().convert("RGB")
    if img.width > max_width:
        ratio = max_width / float(img.width)
        new_h = max(1, int(img.height * ratio))
        img = img.resize((max_width, new_h))

    buf = io.BytesIO()
    img.save(buf, format="JPEG", quality=quality, optimize=True)
    return buf.getvalue()


class ScreenVisionAdvisor:
    """Analyzes what is on the user's screen and gives concise spoken advice/ideas."""

    def __init__(
        self,
        settings: Settings,
        capture_fn: CaptureFn = default_capture_screen_jpeg,
        client: httpx.Client | None = None,
    ) -> None:
        self.settings = settings
        self.capture_fn = capture_fn
        self._client = client

    def _get_client(self) -> tuple[httpx.Client, bool]:
        if self._client is not None:
            return self._client, False
        return httpx.Client(timeout=45), True

    def _build_vision_prompt(self, question: str) -> str:
        honorific = self.settings.voice.honorific.strip() or "sir"
        mode = self.settings.voice.language_mode.lower()
        if mode == "english":
            lang_guide = f"Speak warmly and concisely in English, addressing the user as '{honorific}'."
        else:
            lang_guide = (
                f"Speak warmly in easy Roman Hinglish, addressing the user as '{honorific}' "
                "(use natural phrases like 'Ji sir', 'Sir, screen pe yeh dikh raha hai', and when something "
                "looks wrong or can be better, say 'Aisa nahi hoga sir, hum aise kar sakte hain...')."
            )
        return (
            f"You are SkyDesk looking at the user's live Windows screen.\n"
            f"User question: {question}\n"
            f"{lang_guide}\n"
            "Describe what is happening on screen briefly, spot any error or blocker, and give 1-2 practical ideas "
            "or next steps in 2-4 crisp spoken sentences (no markdown dumps)."
        )

    def _provider_order(self) -> list[str]:
        seen: list[str] = []
        for name in [self.settings.llm.active_provider, *self.settings.llm.fallback_chain, "gemini", "openai", "anthropic", "ollama"]:
            k = name.strip().lower()
            if k not in seen:
                seen.append(k)
        return seen

    def see_screen(
        self,
        question: str = "Screen pe kya chal raha hai? Agar koi problem hai ya better idea hai to batao.",
    ) -> dict[str, Any]:
        try:
            jpeg_bytes = self.capture_fn()
        except ImportError:
            return {
                "ok": False,
                "error": "Pillow is not installed. Run: pip install pillow",
            }
        except Exception as exc:
            return {"ok": False, "error": f"Could not capture screen: {exc}"}

        image_b64 = base64.b64encode(jpeg_bytes).decode("ascii")
        prompt = self._build_vision_prompt(question)
        errors: list[str] = []

        for provider in self._provider_order():
            try:
                if provider == "gemini" and self.settings.llm.gemini_api_key:
                    answer = self._ask_gemini(image_b64, prompt)
                    return {"ok": True, "provider": "gemini", "advice": answer}
                if provider == "openai" and self.settings.llm.openai_api_key:
                    answer = self._ask_openai(image_b64, prompt)
                    return {"ok": True, "provider": "openai", "advice": answer}
                if provider == "anthropic" and self.settings.llm.anthropic_api_key:
                    answer = self._ask_anthropic(image_b64, prompt)
                    return {"ok": True, "provider": "anthropic", "advice": answer}
                if provider == "ollama" and self.settings.llm.ollama_base_url and self.settings.llm.ollama_vision_model:
                    answer = self._ask_ollama(image_b64, prompt)
                    return {"ok": True, "provider": "ollama", "advice": answer}
            except Exception as exc:
                logger.warning("Vision provider %s failed: %s", provider, exc)
                errors.append(f"{provider}: {exc}")

        return {
            "ok": False,
            "error": (
                "No vision AI provider available. Add GEMINI_API_KEY (recommended & fast), "
                "OPENAI_API_KEY, ANTHROPIC_API_KEY, or pull an Ollama vision model "
                f"(`ollama pull {self.settings.llm.ollama_vision_model}`).\n" + "\n".join(errors)
            ),
        }

    def _ask_gemini(self, image_b64: str, prompt: str) -> str:
        model = self.settings.llm.gemini_model or "gemini-2.5-flash"
        url = f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent"
        payload = {
            "contents": [
                {
                    "role": "user",
                    "parts": [
                        {"text": prompt},
                        {"inlineData": {"mimeType": "image/jpeg", "data": image_b64}},
                    ],
                }
            ],
            "generationConfig": {"temperature": 0.4},
        }
        client, should_close = self._get_client()
        try:
            resp = client.post(url, params={"key": self.settings.llm.gemini_api_key}, json=payload)
            resp.raise_for_status()
            data = resp.json()
        finally:
            if should_close:
                client.close()
        parts = ((data.get("candidates") or [{}])[0].get("content") or {}).get("parts") or []
        return "".join(p.get("text", "") for p in parts).strip()

    def _ask_openai(self, image_b64: str, prompt: str) -> str:
        base_url = self.settings.llm.openai_base_url.rstrip("/")
        payload = {
            "model": self.settings.llm.openai_model or "gpt-4o-mini",
            "messages": [
                {
                    "role": "user",
                    "content": [
                        {"type": "text", "text": prompt},
                        {"type": "image_url", "image_url": {"url": f"data:image/jpeg;base64,{image_b64}"}},
                    ],
                }
            ],
            "max_tokens": 400,
        }
        client, should_close = self._get_client()
        try:
            resp = client.post(
                f"{base_url}/chat/completions",
                headers={"Authorization": f"Bearer {self.settings.llm.openai_api_key}"},
                json=payload,
            )
            resp.raise_for_status()
            data = resp.json()
        finally:
            if should_close:
                client.close()
        return ((data.get("choices") or [{}])[0].get("message") or {}).get("content", "").strip()

    def _ask_anthropic(self, image_b64: str, prompt: str) -> str:
        payload = {
            "model": self.settings.llm.anthropic_model or "claude-3-5-sonnet-latest",
            "max_tokens": 400,
            "messages": [
                {
                    "role": "user",
                    "content": [
                        {
                            "type": "image",
                            "source": {"type": "base64", "media_type": "image/jpeg", "data": image_b64},
                        },
                        {"type": "text", "text": prompt},
                    ],
                }
            ],
        }
        client, should_close = self._get_client()
        try:
            resp = client.post(
                "https://api.anthropic.com/v1/messages",
                headers={
                    "x-api-key": self.settings.llm.anthropic_api_key,
                    "anthropic-version": "2023-06-01",
                    "content-type": "application/json",
                },
                json=payload,
            )
            resp.raise_for_status()
            data = resp.json()
        finally:
            if should_close:
                client.close()
        return "".join(
            b.get("text", "") for b in (data.get("content") or []) if b.get("type") == "text"
        ).strip()

    def _ask_ollama(self, image_b64: str, prompt: str) -> str:
        base_url = self.settings.llm.ollama_base_url.rstrip("/")
        payload = {
            "model": self.settings.llm.ollama_vision_model,
            "messages": [{"role": "user", "content": prompt, "images": [image_b64]}],
            "stream": False,
        }
        client, should_close = self._get_client()
        try:
            resp = client.post(f"{base_url}/api/chat", json=payload)
            resp.raise_for_status()
            data = resp.json()
        finally:
            if should_close:
                client.close()
        return (data.get("message") or {}).get("content", "").strip()


def register_screen_vision_tools(
    registry: ToolRegistry,
    settings: Settings,
    advisor: ScreenVisionAdvisor | None = None,
) -> ScreenVisionAdvisor:
    adv = advisor or ScreenVisionAdvisor(settings)
    registry.register(
        Tool(
            name="see_screen",
            description=(
                "Capture the user's current screen, see what is happening, spot errors, "
                "and give practical spoken advice/ideas (in Hinglish/Hindi/English)."
            ),
            parameters={
                "type": "object",
                "properties": {
                    "question": {
                        "type": "string",
                        "description": "What the user wants to know or get ideas about on their screen.",
                    }
                },
            },
            handler=adv.see_screen,
            risk=RiskLevel.LOW,
            category="vision",
        )
    )
    return adv
