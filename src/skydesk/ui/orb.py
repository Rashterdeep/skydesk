"""Animated pulsing voice orb widget for the SkyDesk floating HUD."""

from __future__ import annotations

import math

from PySide6.QtCore import Qt, QTimer
from PySide6.QtGui import QColor, QPainter, QRadialGradient
from PySide6.QtWidgets import QWidget

STATE_COLORS: dict[str, tuple[str, str]] = {
    "idle": ("#6366f1", "#1e1b4b"),
    "listening": ("#22d3ee", "#0e7490"),
    "thinking": ("#a855f7", "#581c87"),
    "speaking": ("#38bdf8", "#0284c7"),
    "error": ("#f43f5e", "#881337"),
}


class VoiceOrb(QWidget):
    """Smoothly animated circular orb reflecting assistant voice state."""

    def __init__(self, parent: QWidget | None = None, size: int = 110) -> None:
        super().__init__(parent)
        self._state = "idle"
        self._phase = 0.0
        self.setFixedSize(size, size)

        self._timer = QTimer(self)
        self._timer.setInterval(30)
        self._timer.timeout.connect(self._tick)
        self._timer.start()

    def set_state(self, state: str) -> None:
        self._state = state if state in STATE_COLORS else "idle"
        self.update()

    def _tick(self) -> None:
        speed = {
            "idle": 0.04,
            "listening": 0.14,
            "thinking": 0.11,
            "speaking": 0.18,
            "error": 0.09,
        }.get(self._state, 0.05)
        self._phase += speed
        self.update()

    def paintEvent(self, _event) -> None:  # type: ignore[override]
        painter = QPainter(self)
        painter.setRenderHint(QPainter.RenderHint.Antialiasing)

        cx, cy = self.width() / 2.0, self.height() / 2.0
        base_r = min(self.width(), self.height()) * 0.30
        pulse_amp = 7.0 if self._state in ("listening", "speaking") else 3.5
        radius = base_r + math.sin(self._phase) * pulse_amp

        inner_hex, outer_hex = STATE_COLORS.get(self._state, STATE_COLORS["idle"])

        # Outer halo
        halo_grad = QRadialGradient(cx, cy, radius * 1.65)
        halo_color = QColor(inner_hex)
        halo_color.setAlpha(95)
        halo_grad.setColorAt(0.0, halo_color)
        halo_grad.setColorAt(1.0, QColor(0, 0, 0, 0))
        painter.setBrush(halo_grad)
        painter.setPen(Qt.PenStyle.NoPen)
        painter.drawEllipse(int(cx - radius * 1.65), int(cy - radius * 1.65), int(radius * 3.3), int(radius * 3.3))

        # Core sphere
        core_grad = QRadialGradient(cx - radius * 0.25, cy - radius * 0.25, radius * 1.25)
        core_grad.setColorAt(0.0, QColor("#e0f2fe"))
        core_grad.setColorAt(0.35, QColor(inner_hex))
        core_grad.setColorAt(1.0, QColor(outer_hex))
        painter.setBrush(core_grad)
        painter.drawEllipse(int(cx - radius), int(cy - radius), int(radius * 2), int(radius * 2))
