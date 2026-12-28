"""Speech-to-Text backends tuned for Hindi, Hinglish, Haryanvi, and English."""

from __future__ import annotations

import base64
import logging
from pathlib import Path

import httpx

from skydesk.config import Settings

logger = logging.getLogger("skydesk.voice.stt")

# Vocabulary bias helps Whisper catch Indian accents, Hinglish, and Haryanvi commands cleanly.
HINDI_HARYANVI_PROMPT = (
    "SkyDesk voice commands in Hindi, Hinglish, Haryanvi, and English. "
    "Common phrases: ok sir, ji sir, thik hai sir, ho gaya sir, PC khol de, "
    "This PC open kar, downloads folder khol, file edit kar de, WhatsApp pe video call laga de, "
    "voice call kar, message bhej, website bana de, video trim kar, reels 9:16 bana de, "
    "screen dekh ke batao, ke chal raha hai, ib, karde, lagade, suthra, ghana, aisa nahi hoga, "
    "hum kar sakte hain."
)


class SpeechToText:
    """Modular speech-to-text transcriber with Gemini audio, Whisper, and OpenAI fallbacks."""

    def __init__(self, settings: Settings, client: httpx.Client | None = None) -> None:
        self.settings = settings
        self._whisper_model = None
        self._client = client

    def _get_client(self) -> tuple[httpx.Client, bool]:
        if self._client is not None:
            return self._client, False
        return httpx.Client(timeout=45), True

    def _load_whisper(self):
        if self._whisper_model is None:
            from faster_whisper import WhisperModel  # type: ignore

            size = self.settings.voice.whisper_model_size
            logger.info("Loading faster-whisper model '%s'...", size)
            self._whisper_model = WhisperModel(size, device="auto", compute_type="int8")
        return self._whisper_model

    def _language_hint(self) -> str | None:
        mode = self.settings.voice.language_mode.lower()
        if mode in {"hindi", "hinglish", "haryanvi"}:
            return "hi"
        if mode == "english":
            return "en"
        return None

    def transcribe_file(self, audio_path: Path) -> str:
        preferred = self.settings.voice.stt_backend.lower()
        order: list[str] = [preferred]
        for fallback in ("gemini", "openai", "faster-whisper"):
            if fallback not in order:
                order.append(fallback)

        errors: list[str] = []
        for backend in order:
            if backend == "gemini" and not self.settings.llm.gemini_api_key:
                continue
            if backend == "openai" and not self.settings.llm.openai_api_key:
                continue
            try:
                if backend == "gemini":
                    return self._transcribe_gemini(audio_path)
                if backend == "openai":
                    return self._transcribe_openai(audio_path)
                if backend == "faster-whisper":
                    return self._transcribe_local_whisper(audio_path)
            except Exception as exc:
                logger.warning("STT backend '%s' failed: %s", backend, exc)
                errors.append(f"{backend}: {exc}")

        raise RuntimeError(
            "No STT backend succeeded. Configure GEMINI_API_KEY (best for Haryanvi/Hindi), "
            "OPENAI_API_KEY, or install faster-whisper.\n" + "\n".join(errors)
        )

    def _transcribe_gemini(self, audio_path: Path) -> str:
        """Transcribe Hindi/Haryanvi/Hinglish/English audio accurately via Gemini multimodal."""
        api_key = self.settings.llm.gemini_api_key
        model = self.settings.llm.gemini_model or "gemini-2.5-flash"
        audio_b64 = base64.b64encode(audio_path.read_bytes()).decode("ascii")
        prompt = (
            "Transcribe this user voice command accurately. "
            "The speaker may use Hindi, Haryanvi dialect, Hinglish, or English (often mixed together). "
            "Output ONLY the transcribed text in clear Roman Hinglish/English (keep Hindi/Haryanvi meaning exact), "
            "with no extra explanation or quotes. If there is only silence/noise, return an empty string."
        )
        payload = {
            "contents": [
                {
                    "role": "user",
                    "parts": [
                        {"text": prompt},
                        {"inlineData": {"mimeType": "audio/wav", "data": audio_b64}},
                    ],
                }
            ],
            "generationConfig": {"temperature": 0.0},
        }
        url = f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent"
        client, should_close = self._get_client()
        try:
            resp = client.post(url, params={"key": api_key}, json=payload)
            resp.raise_for_status()
            data = resp.json()
        finally:
            if should_close:
                client.close()

        candidates = data.get("candidates") or []
        if not candidates:
            return ""
        parts = (candidates[0].get("content") or {}).get("parts") or []
        return "".join(p.get("text", "") for p in parts).strip()

    def _transcribe_local_whisper(self, audio_path: Path) -> str:
        model = self._load_whisper()
        lang = self._language_hint()
        mode = self.settings.voice.language_mode.lower()
        prompt = HINDI_HARYANVI_PROMPT if mode != "english" else None
        segments, _info = model.transcribe(
            str(audio_path),
            language=lang,
            initial_prompt=prompt,
            beam_size=2,
            vad_filter=True,
        )
        return " ".join(seg.text.strip() for seg in segments if seg.text.strip()).strip()

    def _transcribe_openai(self, audio_path: Path) -> str:
        api_key = self.settings.llm.openai_api_key
        base_url = self.settings.llm.openai_base_url.rstrip("/")
        data_fields: dict[str, str] = {
            "model": "whisper-1",
            "prompt": HINDI_HARYANVI_PROMPT,
        }
        lang = self._language_hint()
        if lang:
            data_fields["language"] = lang

        client, should_close = self._get_client()
        try:
            with audio_path.open("rb") as fh:
                resp = client.post(
                    f"{base_url}/audio/transcriptions",
                    headers={"Authorization": f"Bearer {api_key}"},
                    data=data_fields,
                    files={"file": (audio_path.name, fh, "audio/wav")},
                )
                resp.raise_for_status()
                return (resp.json().get("text") or "").strip()
        finally:
            if should_close:
                client.close()
