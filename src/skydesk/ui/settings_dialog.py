"""GUI Settings dialog for hybrid LLM providers, Hindi/Haryanvi voice, vision, and safety."""

from __future__ import annotations

from PySide6.QtCore import Qt
from PySide6.QtWidgets import (
    QCheckBox,
    QComboBox,
    QDialog,
    QDialogButtonBox,
    QFormLayout,
    QLabel,
    QLineEdit,
    QScrollArea,
    QVBoxLayout,
    QWidget,
)

from skydesk.config import Settings, save_settings
from skydesk.ui.theme import SETTINGS_STYLESHEET


class SettingsDialog(QDialog):
    """Configures hybrid AI brain, Indian voice stack, vision model, and safety gates."""

    def __init__(self, settings: Settings, parent=None) -> None:
        super().__init__(parent)
        self.settings = settings
        self.setWindowTitle("SkyDesk Settings")
        self.setMinimumSize(500, 580)
        self.setAttribute(Qt.WidgetAttribute.WA_StyledBackground, True)
        self.setStyleSheet(SETTINGS_STYLESHEET)

        outer = QVBoxLayout(self)
        outer.setContentsMargins(14, 14, 14, 14)
        outer.setSpacing(10)

        scroll = QScrollArea()
        scroll.setWidgetResizable(True)
        inner = QWidget()
        inner.setObjectName("SettingsInner")
        inner.setAttribute(Qt.WidgetAttribute.WA_StyledBackground, True)
        form = QFormLayout(inner)
        form.setContentsMargins(14, 12, 14, 14)
        form.setSpacing(10)
        form.setLabelAlignment(Qt.AlignmentFlag.AlignLeft | Qt.AlignmentFlag.AlignVCenter)

        def _section(text: str) -> None:
            lbl = QLabel(text)
            lbl.setObjectName("SectionHeader")
            form.addRow(lbl)

        _section("AI BRAIN & LANGUAGE")

        self.provider_box = QComboBox()
        self.provider_box.addItems(["gemini", "ollama", "openai", "anthropic"])
        self.provider_box.setCurrentText(settings.llm.active_provider)
        form.addRow("Active AI Brain:", self.provider_box)

        self.lang_box = QComboBox()
        self.lang_box.addItems(["hinglish", "hindi", "haryanvi", "english", "auto"])
        self.lang_box.setCurrentText(settings.voice.language_mode)
        form.addRow("Language / Dialect:", self.lang_box)

        self.honorific_edit = QLineEdit(settings.voice.honorific)
        form.addRow("Call Me:", self.honorific_edit)

        _section("VOICE INPUT & OUTPUT")

        self.stt_box = QComboBox()
        self.stt_box.addItems(["gemini", "faster-whisper", "openai"])
        self.stt_box.setCurrentText(settings.voice.stt_backend)
        form.addRow("Voice Input (STT):", self.stt_box)

        stt_hint = QLabel("Tip: 'gemini' is fastest & best for Hindi/Haryanvi. 'faster-whisper' downloads ~500 MB on first use.")
        stt_hint.setObjectName("HintLabel")
        stt_hint.setWordWrap(True)
        form.addRow(stt_hint)

        self.whisper_size = QComboBox()
        self.whisper_size.addItems(["base", "small", "medium", "large-v3-turbo"])
        self.whisper_size.setCurrentText(settings.voice.whisper_model_size)
        form.addRow("Offline Whisper Size:", self.whisper_size)

        self.tts_box = QComboBox()
        self.tts_box.addItems(["edge-tts", "openai", "pyttsx3", "none"])
        self.tts_box.setCurrentText(settings.voice.tts_backend)
        form.addRow("Voice Output (TTS):", self.tts_box)

        self.tts_voice_box = QComboBox()
        self.tts_voice_box.setEditable(True)
        self.tts_voice_box.addItems([
            "hi-IN-MadhurNeural",
            "hi-IN-SwaraNeural",
            "en-IN-PrabhatNeural",
            "en-IN-NeerjaNeural",
            "nova",
        ])
        self.tts_voice_box.setCurrentText(settings.voice.tts_voice)
        form.addRow("Voice Actor:", self.tts_voice_box)

        self.instant_acks = QCheckBox("Instant voice acks ('Ji sir', 'Ok sir', 'Thik hai sir')")
        self.instant_acks.setChecked(settings.voice.instant_acks_enabled)
        form.addRow(self.instant_acks)

        _section("CLOUD API KEYS")

        self.gemini_key = QLineEdit(settings.llm.gemini_api_key)
        self.gemini_key.setPlaceholderText("Paste Gemini API key (best for Hindi/Haryanvi + Screen)")
        self.gemini_key.setEchoMode(QLineEdit.EchoMode.Password)
        form.addRow("Gemini API Key:", self.gemini_key)
        self.gemini_model = QLineEdit(settings.llm.gemini_model)
        form.addRow("Gemini Model:", self.gemini_model)

        self.openai_key = QLineEdit(settings.llm.openai_api_key)
        self.openai_key.setPlaceholderText("Optional OpenAI API key")
        self.openai_key.setEchoMode(QLineEdit.EchoMode.Password)
        form.addRow("OpenAI API Key:", self.openai_key)
        self.openai_model = QLineEdit(settings.llm.openai_model)
        form.addRow("OpenAI Model:", self.openai_model)

        self.anthropic_key = QLineEdit(settings.llm.anthropic_api_key)
        self.anthropic_key.setPlaceholderText("Optional Anthropic API key")
        self.anthropic_key.setEchoMode(QLineEdit.EchoMode.Password)
        form.addRow("Anthropic API Key:", self.anthropic_key)
        self.anthropic_model = QLineEdit(settings.llm.anthropic_model)
        form.addRow("Anthropic Model:", self.anthropic_model)

        _section("LOCAL OLLAMA (OFFLINE)")

        self.ollama_url = QLineEdit(settings.llm.ollama_base_url)
        form.addRow("Ollama URL:", self.ollama_url)
        self.ollama_model = QLineEdit(settings.llm.ollama_model)
        form.addRow("Ollama Model:", self.ollama_model)
        self.ollama_vision = QLineEdit(settings.llm.ollama_vision_model)
        form.addRow("Ollama Vision Model:", self.ollama_vision)

        _section("SHORTCUTS, PROJECTS & SAFETY")

        self.hotkey_edit = QLineEdit(settings.voice.hotkey)
        form.addRow("Push-to-Talk Hotkey:", self.hotkey_edit)

        self.projects_dir = QLineEdit(settings.projects_dir)
        form.addRow("Projects Folder:", self.projects_dir)

        self.confirm_high = QCheckBox("Ask before high-risk actions (delete, WhatsApp calls)")
        self.confirm_high.setChecked(settings.safety.confirm_high_risk)
        form.addRow(self.confirm_high)

        self.allow_shell = QCheckBox("Allow shell commands (power users only)")
        self.allow_shell.setChecked(settings.safety.allow_shell_commands)
        form.addRow(self.allow_shell)

        scroll.setWidget(inner)
        outer.addWidget(scroll)

        buttons = QDialogButtonBox(
            QDialogButtonBox.StandardButton.Save | QDialogButtonBox.StandardButton.Cancel
        )
        buttons.accepted.connect(self._save_and_accept)
        buttons.rejected.connect(self.reject)
        outer.addWidget(buttons)

    def _save_and_accept(self) -> None:
        s = self.settings
        s.llm.active_provider = self.provider_box.currentText()
        s.llm.ollama_base_url = self.ollama_url.text().strip()
        s.llm.ollama_model = self.ollama_model.text().strip()
        s.llm.ollama_vision_model = self.ollama_vision.text().strip() or "qwen2.5vl:7b"
        s.llm.openai_api_key = self.openai_key.text().strip()
        s.llm.openai_model = self.openai_model.text().strip()
        s.llm.gemini_api_key = self.gemini_key.text().strip()
        s.llm.gemini_model = self.gemini_model.text().strip()
        s.llm.anthropic_api_key = self.anthropic_key.text().strip()
        s.llm.anthropic_model = self.anthropic_model.text().strip()
        s.voice.language_mode = self.lang_box.currentText()
        s.voice.honorific = self.honorific_edit.text().strip() or "sir"
        s.voice.stt_backend = self.stt_box.currentText()
        s.voice.whisper_model_size = self.whisper_size.currentText()
        s.voice.tts_backend = self.tts_box.currentText()
        s.voice.tts_voice = self.tts_voice_box.currentText().strip() or "hi-IN-MadhurNeural"
        s.voice.instant_acks_enabled = self.instant_acks.isChecked()
        s.voice.hotkey = self.hotkey_edit.text().strip() or "ctrl+alt+space"
        s.projects_dir = self.projects_dir.text().strip() or s.projects_dir
        s.safety.confirm_high_risk = self.confirm_high.isChecked()
        s.safety.allow_shell_commands = self.allow_shell.isChecked()
        save_settings(s)
        self.accept()
