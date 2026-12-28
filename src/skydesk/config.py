"""Persistent configuration system for SkyDesk (%APPDATA%/SkyDesk/config.json)."""

from __future__ import annotations

import json
import os
from dataclasses import asdict, dataclass, field
from pathlib import Path
from typing import Any

try:
    from dotenv import load_dotenv
except ImportError:  # pragma: no cover
    def load_dotenv(*_args: Any, **_kwargs: Any) -> bool:
        return False


def get_app_data_dir() -> Path:
    """Return OS-appropriate persistent config directory for SkyDesk."""
    if os.name == "nt":
        base = Path(os.environ.get("APPDATA") or Path.home() / "AppData" / "Roaming")
    else:
        base = Path(os.environ.get("XDG_CONFIG_HOME") or Path.home() / ".config")
    path = base / "SkyDesk"
    path.mkdir(parents=True, exist_ok=True)
    return path


def get_config_path() -> Path:
    """Return path to config.json, allowing SKYDESK_CONFIG_PATH override."""
    override = os.environ.get("SKYDESK_CONFIG_PATH")
    if override:
        p = Path(override).expanduser()
        p.parent.mkdir(parents=True, exist_ok=True)
        return p
    return get_app_data_dir() / "config.json"


def _default_projects_dir() -> str:
    return str(Path.home() / "SkyDeskProjects")


@dataclass
class ProviderSettings:
    """Settings for hybrid LLM providers."""

    active_provider: str = "ollama"  # ollama | openai | gemini | anthropic
    fallback_chain: list[str] = field(default_factory=lambda: ["gemini", "openai", "anthropic"])

    # Local Ollama
    ollama_base_url: str = "http://localhost:11434"
    ollama_model: str = "qwen2.5:7b"
    ollama_vision_model: str = "qwen2.5vl:7b"

    # OpenAI / OpenAI-compatible (Groq, OpenRouter, LM Studio, etc.)
    openai_api_key: str = ""
    openai_base_url: str = "https://api.openai.com/v1"
    openai_model: str = "gpt-4o-mini"

    # Google Gemini (great for Hindi/Haryanvi audio + fast screen vision)
    gemini_api_key: str = ""
    gemini_model: str = "gemini-2.5-flash"

    # Anthropic Claude
    anthropic_api_key: str = ""
    anthropic_model: str = "claude-3-5-sonnet-latest"

    temperature: float = 0.35
    timeout_seconds: int = 60


@dataclass
class VoiceSettings:
    """Voice I/O settings tuned for fast Hindi / Hinglish / Haryanvi interaction."""

    stt_backend: str = "gemini"  # gemini | faster-whisper | openai | text
    whisper_model_size: str = "small"  # base | small | medium | large-v3-turbo
    language_mode: str = "hinglish"  # hinglish | hindi | haryanvi | english | auto
    tts_backend: str = "edge-tts"  # edge-tts | openai | pyttsx3 | none
    tts_voice: str = "hi-IN-MadhurNeural"  # hi-IN-MadhurNeural (male) | hi-IN-SwaraNeural (female)
    tts_rate: int = 190
    edge_tts_rate: str = "+10%"
    instant_acks_enabled: bool = True
    honorific: str = "sir"
    hotkey: str = "ctrl+alt+space"
    wake_word_enabled: bool = False
    wake_word: str = "hey sky"
    sample_rate: int = 16000
    silence_threshold: float = 0.012
    silence_duration_sec: float = 0.85
    pre_roll_sec: float = 0.4
    max_record_sec: float = 15.0


@dataclass
class SafetySettings:
    """Controls confirmation prompts for risky actions."""

    confirm_high_risk: bool = True
    confirm_medium_risk: bool = False
    allow_shell_commands: bool = False
    max_agent_steps: int = 8


@dataclass
class Settings:
    """Top-level SkyDesk settings object."""

    llm: ProviderSettings = field(default_factory=ProviderSettings)
    voice: VoiceSettings = field(default_factory=VoiceSettings)
    safety: SafetySettings = field(default_factory=SafetySettings)
    projects_dir: str = field(default_factory=_default_projects_dir)
    assistant_name: str = "SkyDesk"
    user_name: str = ""
    whatsapp_contacts: dict[str, str] = field(default_factory=dict)
    adb_path: str = "adb"

    def to_dict(self) -> dict[str, Any]:
        return asdict(self)

    @classmethod
    def from_dict(cls, data: dict[str, Any]) -> Settings:
        llm_raw = data.get("llm") or {}
        voice_raw = data.get("voice") or {}
        safety_raw = data.get("safety") or {}

        llm_fields = {k: v for k, v in llm_raw.items() if k in ProviderSettings.__dataclass_fields__}
        voice_fields = {k: v for k, v in voice_raw.items() if k in VoiceSettings.__dataclass_fields__}
        safety_fields = {k: v for k, v in safety_raw.items() if k in SafetySettings.__dataclass_fields__}

        return cls(
            llm=ProviderSettings(**llm_fields),
            voice=VoiceSettings(**voice_fields),
            safety=SafetySettings(**safety_fields),
            projects_dir=data.get("projects_dir") or _default_projects_dir(),
            assistant_name=data.get("assistant_name") or "SkyDesk",
            user_name=data.get("user_name") or "",
            whatsapp_contacts=dict(data.get("whatsapp_contacts") or {}),
            adb_path=data.get("adb_path") or "adb",
        )

    def apply_env_overrides(self) -> None:
        """Apply environment variable overrides without persisting secrets if not desired."""
        env = os.environ
        if env.get("SKYDESK_LLM_PROVIDER"):
            self.llm.active_provider = env["SKYDESK_LLM_PROVIDER"].strip().lower()
        if env.get("SKYDESK_LLM_FALLBACKS"):
            self.llm.fallback_chain = [
                item.strip().lower()
                for item in env["SKYDESK_LLM_FALLBACKS"].split(",")
                if item.strip()
            ]
        if env.get("OLLAMA_BASE_URL"):
            self.llm.ollama_base_url = env["OLLAMA_BASE_URL"].strip()
        if env.get("OLLAMA_MODEL"):
            self.llm.ollama_model = env["OLLAMA_MODEL"].strip()
        if env.get("OLLAMA_VISION_MODEL"):
            self.llm.ollama_vision_model = env["OLLAMA_VISION_MODEL"].strip()
        if env.get("OPENAI_API_KEY"):
            self.llm.openai_api_key = env["OPENAI_API_KEY"].strip()
        if env.get("OPENAI_BASE_URL"):
            self.llm.openai_base_url = env["OPENAI_BASE_URL"].strip()
        if env.get("OPENAI_MODEL"):
            self.llm.openai_model = env["OPENAI_MODEL"].strip()
        if env.get("GEMINI_API_KEY"):
            self.llm.gemini_api_key = env["GEMINI_API_KEY"].strip()
        if env.get("GEMINI_MODEL"):
            self.llm.gemini_model = env["GEMINI_MODEL"].strip()
        if env.get("ANTHROPIC_API_KEY"):
            self.llm.anthropic_api_key = env["ANTHROPIC_API_KEY"].strip()
        if env.get("ANTHROPIC_MODEL"):
            self.llm.anthropic_model = env["ANTHROPIC_MODEL"].strip()
        if env.get("SKYDESK_STT_BACKEND"):
            self.voice.stt_backend = env["SKYDESK_STT_BACKEND"].strip().lower()
        if env.get("SKYDESK_TTS_BACKEND"):
            self.voice.tts_backend = env["SKYDESK_TTS_BACKEND"].strip().lower()
        if env.get("SKYDESK_TTS_VOICE"):
            self.voice.tts_voice = env["SKYDESK_TTS_VOICE"].strip()
        if env.get("SKYDESK_LANGUAGE_MODE"):
            self.voice.language_mode = env["SKYDESK_LANGUAGE_MODE"].strip().lower()
        if env.get("SKYDESK_HOTKEY"):
            self.voice.hotkey = env["SKYDESK_HOTKEY"].strip().lower()
        if env.get("SKYDESK_CONFIRM_HIGH_RISK"):
            self.safety.confirm_high_risk = env["SKYDESK_CONFIRM_HIGH_RISK"].strip().lower() in {
                "1", "true", "yes", "on"
            }


def load_settings(path: Path | None = None, *, load_dotenv_file: bool = True) -> Settings:
    """Load settings from JSON config file and apply environment overrides."""
    if load_dotenv_file:
        load_dotenv()

    config_file = path or get_config_path()
    data: dict[str, Any] = {}
    if config_file.exists():
        try:
            data = json.loads(config_file.read_text(encoding="utf-8"))
        except (json.JSONDecodeError, OSError):
            data = {}

    settings = Settings.from_dict(data)
    settings.apply_env_overrides()
    return settings


def save_settings(settings: Settings, path: Path | None = None) -> Path:
    """Persist settings to JSON config file."""
    config_file = path or get_config_path()
    config_file.parent.mkdir(parents=True, exist_ok=True)
    config_file.write_text(
        json.dumps(settings.to_dict(), indent=2, ensure_ascii=False),
        encoding="utf-8",
    )
    return config_file
