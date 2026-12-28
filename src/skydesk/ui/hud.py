"""Floating always-on-top SkyDesk Voice HUD window with live Screen Vision button."""

from __future__ import annotations

import threading
import time
from typing import Any

from PySide6.QtCore import QPoint, Qt, Signal
from PySide6.QtWidgets import (
    QHBoxLayout,
    QLabel,
    QLineEdit,
    QMessageBox,
    QPushButton,
    QTextEdit,
    QVBoxLayout,
    QWidget,
)

from skydesk.agent.orchestrator import AgentOrchestrator
from skydesk.config import Settings
from skydesk.llm.router import LLMRouter
from skydesk.safety import RiskLevel
from skydesk.tools.screen_vision import ScreenVisionAdvisor
from skydesk.ui.orb import VoiceOrb
from skydesk.ui.settings_dialog import SettingsDialog
from skydesk.ui.theme import APP_STYLESHEET
from skydesk.voice.pipeline import VoicePipeline


class SkyDeskHUD(QWidget):
    """Sleek floating voice assistant window with live transcript, vision advisor, and tool cards."""

    state_changed = Signal(str)
    transcript_appended = Signal(str)
    confirm_requested = Signal(str, str, str)
    hotkey_triggered = Signal()
    visibility_requested = Signal(bool)

    def __init__(
        self,
        settings: Settings,
        router: LLMRouter,
        agent: AgentOrchestrator,
    ) -> None:
        super().__init__()
        self.settings = settings
        self.router = router
        self.agent = agent
        self.vision = ScreenVisionAdvisor(settings)
        self._drag_pos: QPoint | None = None

        self._confirm_event = threading.Event()
        self._confirm_result = False

        self.setWindowTitle("SkyDesk")
        self.setWindowFlags(
            Qt.WindowType.FramelessWindowHint
            | Qt.WindowType.WindowStaysOnTopHint
        )
        self.setAttribute(Qt.WidgetAttribute.WA_TranslucentBackground)
        self.setStyleSheet(APP_STYLESHEET)
        self.resize(400, 540)
        self._position_on_screen()

        self._build_ui()

        self.state_changed.connect(self._apply_state)
        self.transcript_appended.connect(self._append_html)
        self.confirm_requested.connect(self._show_confirm_dialog)
        self.hotkey_triggered.connect(self._on_mic_clicked)
        self.visibility_requested.connect(lambda show: self.show() if show else self.hide())

        self.agent.on_event = self._on_agent_event
        self.agent.safety_gate.confirm_cb = self._request_gui_confirmation
        self.voice = VoicePipeline(
            settings=settings,
            agent=agent,
            on_state=lambda st: self.state_changed.emit(st),
            on_notice=lambda msg: self.transcript_appended.emit(
                f"<span style='color:#fbbf24;'>ℹ {msg}</span>"
            ),
        )

    def _build_ui(self) -> None:
        outer = QVBoxLayout(self)
        outer.setContentsMargins(0, 0, 0, 0)

        container = QWidget()
        container.setObjectName("HudRoot")
        layout = QVBoxLayout(container)
        layout.setContentsMargins(16, 14, 16, 16)
        layout.setSpacing(10)

        # Header
        header = QHBoxLayout()
        title = QLabel("SkyDesk")
        title.setObjectName("TitleLabel")
        self.provider_badge = QLabel(
            f"{self.settings.llm.active_provider.upper()} · {self.settings.voice.language_mode.upper()}"
        )
        self.provider_badge.setObjectName("StatusLabel")
        settings_btn = QPushButton("Settings")
        settings_btn.setObjectName("IconBtn")
        settings_btn.clicked.connect(self._open_settings)
        hide_btn = QPushButton("Hide")
        hide_btn.setObjectName("IconBtn")
        hide_btn.clicked.connect(self.hide)
        header.addWidget(title)
        header.addSpacing(8)
        header.addWidget(self.provider_badge)
        header.addStretch()
        header.addWidget(settings_btn)
        header.addWidget(hide_btn)
        layout.addLayout(header)

        # Voice Orb
        orb_row = QHBoxLayout()
        orb_row.addStretch()
        self.orb = VoiceOrb(size=108)
        orb_row.addWidget(self.orb)
        orb_row.addStretch()
        layout.addLayout(orb_row)

        self.status_label = QLabel(f"Ready · {self.settings.voice.hotkey}")
        self.status_label.setAlignment(Qt.AlignmentFlag.AlignCenter)
        self.status_label.setObjectName("StatusLabel")
        layout.addWidget(self.status_label)

        # Transcript
        self.transcript = QTextEdit()
        self.transcript.setObjectName("Transcript")
        self.transcript.setReadOnly(True)
        self.transcript.setPlaceholderText(
            "Bol ke try karein (Hindi / Haryanvi / Hinglish / English):\n"
            "• \"PC khol de\"\n"
            "• \"WhatsApp pe Rahul ko video call laga de\"\n"
            "• \"Screen dekh ke idea de\"\n"
            "• \"Ek portfolio website bana de\""
        )
        layout.addWidget(self.transcript, stretch=1)

        # Input row
        input_row = QHBoxLayout()
        self.input_box = QLineEdit()
        self.input_box.setObjectName("CommandInput")
        self.input_box.setPlaceholderText("Type command in Hindi / Hinglish / English…")
        self.input_box.returnPressed.connect(self._on_send_text)
        send_btn = QPushButton("Send")
        send_btn.clicked.connect(self._on_send_text)
        input_row.addWidget(self.input_box, stretch=1)
        input_row.addWidget(send_btn)
        layout.addLayout(input_row)

        # Action row: Speak + See Screen
        action_row = QHBoxLayout()
        self.mic_btn = QPushButton("Speak")
        self.mic_btn.setObjectName("MicBtn")
        self.mic_btn.clicked.connect(self._on_mic_clicked)
        self.screen_btn = QPushButton("See Screen")
        self.screen_btn.clicked.connect(self._on_see_screen_clicked)
        action_row.addWidget(self.mic_btn, stretch=2)
        action_row.addWidget(self.screen_btn, stretch=1)
        layout.addLayout(action_row)

        outer.addWidget(container)

    def mousePressEvent(self, event) -> None:  # type: ignore[override]
        if event.button() == Qt.MouseButton.LeftButton:
            self._drag_pos = event.globalPosition().toPoint() - self.frameGeometry().topLeft()

    def mouseMoveEvent(self, event) -> None:  # type: ignore[override]
        if self._drag_pos is not None and event.buttons() == Qt.MouseButton.LeftButton:
            self.move(event.globalPosition().toPoint() - self._drag_pos)

    def mouseReleaseEvent(self, _event) -> None:  # type: ignore[override]
        self._drag_pos = None

    def _position_on_screen(self) -> None:
        from PySide6.QtGui import QGuiApplication

        screen = QGuiApplication.primaryScreen()
        if screen is None:
            return
        geo = screen.availableGeometry()
        x = geo.right() - self.width() - 24
        y = geo.bottom() - self.height() - 24
        self.move(max(geo.left(), x), max(geo.top(), y))

    def _apply_state(self, state: str) -> None:
        self.orb.set_state(state)
        labels = {
            "idle": f"Ready · {self.settings.voice.hotkey}",
            "listening": "Sun raha hoon sir… boliye",
            "thinking": "Ji sir, soch raha hoon…",
            "speaking": "Bol raha hoon sir… (tap Stop to interrupt)",
            "error": "Kuch problem aayi sir — Settings/logs check karein",
        }
        self.status_label.setText(labels.get(state, state.title()))
        self.mic_btn.setText("Stop" if state in ("listening", "speaking") else "Speak")

    def _append_html(self, html: str) -> None:
        self.transcript.append(html)

    def _on_agent_event(self, event_type: str, payload: dict[str, Any]) -> None:
        if event_type == "user_message":
            self.transcript_appended.emit(f"<b>You:</b> {payload['text']}")
        elif event_type == "tool_start":
            self.transcript_appended.emit(
                f"<span style='color:#93c5fd;'>⚙ Running <code>{payload['tool']}</code>…</span>"
            )
        elif event_type == "tool_denied":
            self.transcript_appended.emit(
                f"<span style='color:#fca5a5;'>⛔ Cancelled <code>{payload['tool']}</code></span>"
            )
        elif event_type == "tool_error":
            self.transcript_appended.emit(
                f"<span style='color:#fca5a5;'>⚠ {payload['tool']}: {payload['error']}</span>"
            )
        elif event_type == "assistant_message":
            self.transcript_appended.emit(
                f"<b style='color:#a5b4fc;'>SkyDesk:</b> {payload['text']}<br>"
            )

    def _request_gui_confirmation(
        self, tool_name: str, args: dict[str, Any], risk: RiskLevel, reason: str
    ) -> bool:
        self._confirm_event.clear()
        self._confirm_result = False
        self.confirm_requested.emit(tool_name, str(args), f"[{risk.value.upper()}] {reason}")
        self._confirm_event.wait(timeout=120)
        return self._confirm_result

    def _show_confirm_dialog(self, tool_name: str, args_str: str, reason: str) -> None:
        box = QMessageBox(self)
        box.setWindowTitle("SkyDesk Safety Check")
        box.setText(f"{reason}\n\nTool: {tool_name}\nArguments: {args_str}")
        box.setStandardButtons(QMessageBox.StandardButton.Yes | QMessageBox.StandardButton.No)
        box.setDefaultButton(QMessageBox.StandardButton.No)
        self._confirm_result = box.exec() == QMessageBox.StandardButton.Yes
        self._confirm_event.set()

    def _on_mic_clicked(self) -> None:
        if not self.isVisible():
            self.show()
            self.raise_()
        self.voice.run_voice_turn_async()

    def _on_see_screen_clicked(self) -> None:
        custom_q = self.input_box.text().strip()
        self.input_box.clear()
        question = custom_q or "Screen pe kya chal raha hai? Agar koi mistake hai ya better idea hai to batao."

        def _worker() -> None:
            self.state_changed.emit("thinking")
            self.transcript_appended.emit(f"<b>You (Screen):</b> {question}")
            self.visibility_requested.emit(False)
            time.sleep(0.2)
            res = self.vision.see_screen(question)
            self.visibility_requested.emit(True)

            if res.get("ok"):
                reply = str(res["advice"])
                self.transcript_appended.emit(f"<b style='color:#a5b4fc;'>SkyDesk:</b> {reply}<br>")
            else:
                reply = str(res.get("error", "Screen check failed."))
                self.transcript_appended.emit(f"<span style='color:#fca5a5;'>⚠ {reply}</span><br>")

            if self.settings.voice.tts_backend != "none" and reply:
                self.state_changed.emit("speaking")
                self.voice.tts.speak(reply)
            self.state_changed.emit("idle")

        threading.Thread(target=_worker, daemon=True).start()

    def _on_send_text(self) -> None:
        text = self.input_box.text().strip()
        if not text:
            return
        self.input_box.clear()

        def _worker() -> None:
            self.state_changed.emit("thinking")
            reply = self.agent.run_turn(text)
            if reply and self.settings.voice.tts_backend != "none":
                self.state_changed.emit("speaking")
                self.voice.tts.speak(reply)
            self.state_changed.emit("idle")

        threading.Thread(target=_worker, daemon=True).start()

    def _open_settings(self) -> None:
        dlg = SettingsDialog(self.settings, self)
        if dlg.exec():
            self.router.reload(self.settings.llm)
            self.agent.refresh_system_prompt()
            self.provider_badge.setText(
                f"{self.settings.llm.active_provider.upper()} · {self.settings.voice.language_mode.upper()}"
            )
            self.status_label.setText(f"Ready · {self.settings.voice.hotkey}")
