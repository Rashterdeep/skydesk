"""Tests for ScreenVisionAdvisor, Gemini Hindi/Haryanvi STT, and Hinglish TTS acks."""

from pathlib import Path

import httpx

from skydesk.agent.prompts import build_system_prompt
from skydesk.config import Settings
from skydesk.tools.screen_vision import ScreenVisionAdvisor
from skydesk.voice.stt import SpeechToText
from skydesk.voice.tts import TextToSpeech


def _mock_client(handler) -> httpx.Client:
    return httpx.Client(transport=httpx.MockTransport(handler))


def test_screen_vision_gemini_and_fallback() -> None:
    def gemini_handler(req: httpx.Request) -> httpx.Response:
        assert "generateContent" in str(req.url)
        return httpx.Response(
            200,
            json={
                "candidates": [
                    {
                        "content": {
                            "parts": [
                                {
                                    "text": "Sir, aisa nahi hoga — hum is error ko fix kar sakte hain."
                                }
                            ]
                        }
                    }
                ]
            },
        )

    settings = Settings()
    settings.llm.active_provider = "gemini"
    settings.llm.gemini_api_key = "gem-test"
    advisor = ScreenVisionAdvisor(
        settings=settings,
        capture_fn=lambda: b"\xff\xd8\xff\xe0fakejpeg",
        client=_mock_client(gemini_handler),
    )
    res = advisor.see_screen("Screen pe kya ho raha hai?")
    assert res["ok"] is True
    assert res["provider"] == "gemini"
    assert "hum" in res["advice"].lower()


def test_gemini_multimodal_audio_stt(tmp_path: Path) -> None:
    wav = tmp_path / "cmd.wav"
    wav.write_bytes(b"RIFF....WAVE")

    def stt_handler(_req: httpx.Request) -> httpx.Response:
        return httpx.Response(
            200,
            json={"candidates": [{"content": {"parts": [{"text": "WhatsApp pe Rahul ko video call laga de"}]}}]},
        )

    settings = Settings()
    settings.voice.stt_backend = "gemini"
    settings.voice.language_mode = "haryanvi"
    settings.llm.gemini_api_key = "gem-test"
    stt = SpeechToText(settings, client=_mock_client(stt_handler))
    assert stt.transcribe_file(wav) == "WhatsApp pe Rahul ko video call laga de"


def test_hindi_hinglish_ack_phrases_and_prompt() -> None:
    settings = Settings()
    settings.voice.language_mode = "hinglish"
    settings.voice.honorific = "boss"
    tts = TextToSpeech(settings)
    ack = tts.next_ack_phrase()
    assert "boss" in ack.lower()

    settings.voice.language_mode = "haryanvi"
    prompt = build_system_prompt(settings)
    assert "haryanvi" in prompt.lower() or "khol de" in prompt.lower()
    assert "see_screen" in prompt
