"""Low-latency VAD microphone recorder with pre-speech ring buffer and global hotkey."""

from __future__ import annotations

import logging
import tempfile
import threading
import wave
from collections import deque
from collections.abc import Callable
from pathlib import Path

from skydesk.config import VoiceSettings

logger = logging.getLogger("skydesk.voice.wake")


def record_utterance(
    settings: VoiceSettings,
    stop_event: threading.Event | None = None,
) -> Path | None:
    """Record audio with a pre-roll buffer so the first syllable is never clipped."""
    import numpy as np  # type: ignore
    import sounddevice as sd  # type: ignore

    sample_rate = settings.sample_rate
    block_duration = 0.08
    block_size = int(sample_rate * block_duration)
    max_blocks = int(settings.max_record_sec / block_duration)
    silence_blocks_needed = max(4, int(settings.silence_duration_sec / block_duration))
    pre_roll_blocks = max(2, int(settings.pre_roll_sec / block_duration))

    pre_roll: deque = deque(maxlen=pre_roll_blocks)
    frames = []
    speech_started = False
    silent_blocks = 0

    with sd.InputStream(
        samplerate=sample_rate,
        channels=1,
        dtype="float32",
        blocksize=block_size,
    ) as stream:
        for _ in range(max_blocks):
            if stop_event is not None and stop_event.is_set():
                break
            data, _overflowed = stream.read(block_size)
            chunk = data.copy()
            rms = float(np.sqrt(np.mean(np.square(chunk))))

            if not speech_started:
                pre_roll.append(chunk)
                if rms >= settings.silence_threshold:
                    speech_started = True
                    frames.extend(pre_roll)
                    pre_roll.clear()
                    silent_blocks = 0
            else:
                frames.append(chunk)
                if rms >= settings.silence_threshold:
                    silent_blocks = 0
                else:
                    silent_blocks += 1
                    if silent_blocks >= silence_blocks_needed:
                        break

    if not frames or not speech_started:
        return None

    audio = np.concatenate(frames, axis=0)
    pcm = np.clip(audio * 32767.0, -32768, 32767).astype(np.int16)

    with tempfile.NamedTemporaryFile(suffix=".wav", delete=False) as tmp:
        wav_path = Path(tmp.name)

    with wave.open(str(wav_path), "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(sample_rate)
        wf.writeframes(pcm.tobytes())

    return wav_path


def register_global_hotkey(hotkey: str, callback: Callable[[], None]) -> bool:
    """Register a Windows global push-to-talk hotkey if `keyboard` is installed."""
    try:
        import keyboard  # type: ignore

        keyboard.add_hotkey(hotkey, callback)
        logger.info("Registered global hotkey: %s", hotkey)
        return True
    except Exception as exc:
        logger.warning("Global hotkey '%s' unavailable: %s", hotkey, exc)
        return False
