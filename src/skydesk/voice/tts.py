"""Text-to-Speech backends: natural Indian neural voices (edge-tts), OpenAI TTS, and offline pyttsx3."""

from __future__ import annotations

import asyncio
import logging
import subprocess
import sys
import tempfile
import threading
import time
from pathlib import Path

import httpx

from skydesk.config import Settings

logger = logging.getLogger("skydesk.voice.tts")

# Friendly quick acknowledgement phrases (spoken immediately when executing tasks).
ACK_PHRASES: dict[str, list[str]] = {
    "hinglish": ["Ji sir.", "Ok sir.", "Thik hai sir, abhi karta hoon.", "Ho raha hai sir."],
    "hindi": ["जी सर।", "ठीक है सर।", "अभी करता हूँ सर।"],
    "haryanvi": ["Ji sir, ib karta hoon.", "Ok sir.", "Bilkul thik hai sir."],
    "english": ["Sure sir.", "On it sir.", "Got it sir."],
    "auto": ["Ji sir.", "Ok sir.", "Thik hai sir."],
}


def _play_mp3_silent(mp3_path: Path, stop_event: threading.Event) -> None:
    """Play MP3 audio silently without spawning visible media player windows."""
    if sys.platform == "win32":
        import ctypes

        winmm = ctypes.windll.winmm  # type: ignore[attr-defined]
        alias = f"skydesk_{threading.get_ident()}"
        winmm.mciSendStringW(f'open "{mp3_path}" type mpegvideo alias {alias}', None, 0, None)
        try:
            winmm.mciSendStringW(f"play {alias}", None, 0, None)
            buf = ctypes.create_unicode_buffer(64)
            while not stop_event.is_set():
                winmm.mciSendStringW(f"status {alias} mode", buf, 64, None)
                if buf.value.strip().lower() not in {"playing", "seeking"}:
                    break
                time.sleep(0.05)
            if stop_event.is_set():
                winmm.mciSendStringW(f"stop {alias}", None, 0, None)
        finally:
            winmm.mciSendStringW(f"close {alias}", None, 0, None)
        return

    if sys.platform == "darwin":
        proc = subprocess.Popen(["afplay", str(mp3_path)])
    else:
        proc = subprocess.Popen(
            ["ffplay", "-nodisp", "-autoexit", "-loglevel", "quiet", str(mp3_path)]
        )
    while proc.poll() is None:
        if stop_event.is_set():
            proc.terminate()
            break
        time.sleep(0.05)


class TextToSpeech:
    """Thread-safe TTS synthesizer with fast barge-in stop and Indian neural voices."""

    def __init__(self, settings: Settings) -> None:
        self.settings = settings
        self._stop_event = threading.Event()
        self._lock = threading.Lock()
        self._engine = None
        self._ack_index = 0

    def stop(self) -> None:
        self._stop_event.set()
        if self._engine is not None:
            try:
                self._engine.stop()
            except Exception:
                logger.debug("Ignoring pyttsx3 stop error")

    def next_ack_phrase(self) -> str:
        mode = self.settings.voice.language_mode.lower()
        phrases = ACK_PHRASES.get(mode, ACK_PHRASES["hinglish"])
        phrase = phrases[self._ack_index % len(phrases)]
        self._ack_index += 1
        honorific = self.settings.voice.honorific.strip()
        if honorific and honorific.lower() != "sir":
            phrase = phrase.replace("sir", honorific).replace("सर", honorific)
        return phrase

    def speak_ack(self) -> None:
        """Speak a super short acknowledgement like 'Ji sir' / 'Ok sir'."""
        if not self.settings.voice.instant_acks_enabled:
            return
        self.speak(self.next_ack_phrase())

    def speak(self, text: str) -> None:
        cleaned = text.strip()
        if not cleaned:
            return
        backend = self.settings.voice.tts_backend.lower()
        if backend == "none":
            return

        self._stop_event.clear()
        with self._lock:
            order = [backend]
            if backend != "pyttsx3":
                order.append("pyttsx3")
            for candidate in order:
                if self._stop_event.is_set():
                    return
                try:
                    if candidate == "edge-tts":
                        self._speak_edge_tts(cleaned)
                        return
                    if candidate == "openai":
                        self._speak_openai(cleaned)
                        return
                    self._speak_pyttsx3(cleaned)
                    return
                except Exception as exc:
                    logger.warning("TTS backend '%s' failed: %s", candidate, exc)

    def _speak_edge_tts(self, text: str) -> None:
        import edge_tts  # type: ignore

        voice = self.settings.voice.tts_voice or "hi-IN-MadhurNeural"
        rate = self.settings.voice.edge_tts_rate or "+10%"
        with tempfile.NamedTemporaryFile(suffix=".mp3", delete=False) as tmp:
            mp3_path = Path(tmp.name)

        async def _synthesize() -> None:
            communicate = edge_tts.Communicate(text=text, voice=voice, rate=rate)
            await communicate.save(str(mp3_path))

        try:
            asyncio.run(_synthesize())
            if not self._stop_event.is_set():
                _play_mp3_silent(mp3_path, self._stop_event)
        finally:
            mp3_path.unlink(missing_ok=True)

    def _speak_pyttsx3(self, text: str) -> None:
        import pyttsx3  # type: ignore

        engine = pyttsx3.init()
        self._engine = engine
        engine.setProperty("rate", self.settings.voice.tts_rate)
        if self.settings.voice.tts_voice:
            for voice in engine.getProperty("voices") or []:
                if self.settings.voice.tts_voice.lower() in (voice.name or "").lower():
                    engine.setProperty("voice", voice.id)
                    break
        if not self._stop_event.is_set():
            engine.say(text)
            engine.runAndWait()

    def _speak_openai(self, text: str) -> None:
        api_key = self.settings.llm.openai_api_key
        if not api_key:
            raise RuntimeError("OpenAI API key is required for OpenAI TTS.")
        base_url = self.settings.llm.openai_base_url.rstrip("/")
        voice = self.settings.voice.tts_voice if not self.settings.voice.tts_voice.startswith("hi-IN-") else "nova"
        resp = httpx.post(
            f"{base_url}/audio/speech",
            headers={"Authorization": f"Bearer {api_key}"},
            json={"model": "tts-1", "voice": voice or "nova", "input": text},
            timeout=60,
        )
        resp.raise_for_status()
        with tempfile.NamedTemporaryFile(suffix=".mp3", delete=False) as tmp:
            tmp.write(resp.content)
            mp3_path = Path(tmp.name)
        try:
            if not self._stop_event.is_set():
                _play_mp3_silent(mp3_path, self._stop_event)
        finally:
            mp3_path.unlink(missing_ok=True)
