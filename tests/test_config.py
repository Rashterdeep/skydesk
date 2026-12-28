"""Tests for persistent configuration and env overrides."""

from pathlib import Path

from skydesk.config import Settings, load_settings, save_settings


def test_save_and_load_roundtrip(tmp_path: Path, monkeypatch) -> None:
    monkeypatch.delenv("SKYDESK_LLM_PROVIDER", raising=False)
    cfg_file = tmp_path / "config.json"

    s = Settings()
    s.llm.active_provider = "gemini"
    s.llm.gemini_model = "gemini-2.5-pro"
    s.whatsapp_contacts["Rahul"] = "+919876543210"
    s.safety.confirm_high_risk = False
    save_settings(s, cfg_file)

    loaded = load_settings(cfg_file, load_dotenv_file=False)
    assert loaded.llm.active_provider == "gemini"
    assert loaded.llm.gemini_model == "gemini-2.5-pro"
    assert loaded.whatsapp_contacts["Rahul"] == "+919876543210"
    assert loaded.safety.confirm_high_risk is False


def test_env_overrides(tmp_path: Path, monkeypatch) -> None:
    cfg_file = tmp_path / "config.json"
    save_settings(Settings(), cfg_file)

    monkeypatch.setenv("SKYDESK_LLM_PROVIDER", "openai")
    monkeypatch.setenv("OPENAI_API_KEY", "sk-test-123")
    monkeypatch.setenv("SKYDESK_LLM_FALLBACKS", "gemini, ollama")
    monkeypatch.setenv("SKYDESK_CONFIRM_HIGH_RISK", "true")

    loaded = load_settings(cfg_file, load_dotenv_file=False)
    assert loaded.llm.active_provider == "openai"
    assert loaded.llm.openai_api_key == "sk-test-123"
    assert loaded.llm.fallback_chain == ["gemini", "ollama"]
    assert loaded.safety.confirm_high_risk is True
