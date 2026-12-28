"""Fast voice interaction pipeline: listen -> transcribe -> ack -> agent -> speak."""

from __future__ import annotations

import logging
import threading
from collections.abc import Callable
from pathlib import Path

from skydesk.agent.orchestrator import AgentOrchestrator
from skydesk.config import Settings
from skydesk.voice.stt import SpeechToText
from skydesk.voice.tts import TextToSpeech
from skydesk.voice.wake import record_utterance

logger = logging.getLogger("skydesk.voice.pipeline")

StateCallback = Callable[[str], None]  # idle | listening | thinking | speaking | error
NoticeCallback = Callable[[str], None]  # live status/error message for transcript


class VoicePipeline:
    """Coordinates push-to-talk voice turns with snappy acknowledgement replies."""

    def __init__(
        self,
        settings: Settings,
        agent: AgentOrchestrator,
        on_state: StateCallback | None = None,
        on_notice: NoticeCallback | None = None,
    ) -> None:
        self.settings = settings
        self.agent = agent
        self.on_state = on_state
        self.on_notice = on_notice
        self.stt = SpeechToText(settings)
        self.tts = TextToSpeech(settings)
        self._stop_event = threading.Event()
        self._busy = threading.Lock()

    def _set_state(self, state: str) -> None:
        if self.on_state is not None:
            self.on_state(state)

    def _notice(self, message: str) -> None:
        if self.on_notice is not None:
            self.on_notice(message)

    def cancel(self) -> None:
        """Stop recording or speaking immediately (barge-in)."""
        self._stop_event.set()
        self.tts.stop()
        self._set_state("idle")

    def run_voice_turn_async(self) -> None:
        if self._busy.locked():
            self.cancel()
            return
        threading.Thread(target=self._run_voice_turn, daemon=True).start()

    def _run_voice_turn(self) -> None:
        with self._busy:
            self._stop_event.clear()
            wav_path: Path | None = None
            try:
                self._set_state("listening")
                wav_path = record_utterance(self.settings.voice, stop_event=self._stop_event)
                if wav_path is None or self._stop_event.is_set():
                    self._notice("Koi awaaz nahi mili sir — mic check karke dobara boliye.")
                    self._set_state("idle")
                    return

                self._set_state("thinking")
                stt_name = self.settings.voice.stt_backend
                if stt_name == "faster-whisper" and not self.settings.llm.gemini_api_key:
                    self._notice(
                        f"Transcribing with offline Whisper ({self.settings.voice.whisper_model_size})… "
                        "First run downloads the model once — please wait."
                    )
                transcript = self.stt.transcribe_file(wav_path)
                if not transcript:
                    self._notice("Awaaz clear nahi aayi sir — thoda pass bol ke try karein.")
                    self._set_state("idle")
                    return

                # Speak quick ack ('Ji sir.' / 'Ok sir.') concurrently while agent works.
                ack_thread: threading.Thread | None = None
                if self.settings.voice.instant_acks_enabled and self.settings.voice.tts_backend != "none":
                    ack_thread = threading.Thread(target=self.tts.speak_ack, daemon=True)
                    ack_thread.start()

                reply = self.agent.run_turn(transcript)
                if ack_thread is not None:
                    ack_thread.join(timeout=2.5)

                if not self._stop_event.is_set() and reply:
                    self._set_state("speaking")
                    self.tts.speak(reply)
                self._set_state("idle")
            except Exception as exc:
                logger.exception("Voice turn failed")
                self._notice(f"Voice error: {exc}")
                self._set_state("error")
            finally:
                if wav_path is not None:
                    wav_path.unlink(missing_ok=True)
