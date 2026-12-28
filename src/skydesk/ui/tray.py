"""System tray icon controller for SkyDesk."""

from __future__ import annotations

from PySide6.QtGui import QAction, QColor, QIcon, QPainter, QPixmap
from PySide6.QtWidgets import QApplication, QMenu, QSystemTrayIcon

from skydesk.ui.hud import SkyDeskHUD


def _make_tray_icon() -> QIcon:
    pix = QPixmap(64, 64)
    pix.fill(QColor(0, 0, 0, 0))
    painter = QPainter(pix)
    painter.setRenderHint(QPainter.RenderHint.Antialiasing)
    painter.setBrush(QColor("#6366f1"))
    painter.setPen(QColor("#22d3ee"))
    painter.drawEllipse(6, 6, 52, 52)
    painter.end()
    return QIcon(pix)


class SkyDeskTray:
    """Keeps SkyDesk accessible from the Windows system tray."""

    def __init__(self, app: QApplication, hud: SkyDeskHUD) -> None:
        self.app = app
        self.hud = hud
        self.tray = QSystemTrayIcon(_make_tray_icon(), app)
        self.tray.setToolTip("SkyDesk Voice Assistant")

        menu = QMenu()
        show_action = QAction("Show / Hide HUD", menu)
        show_action.triggered.connect(self.toggle_hud)
        speak_action = QAction("Start Voice Command", menu)
        speak_action.triggered.connect(lambda: hud.hotkey_triggered.emit())
        settings_action = QAction("Settings", menu)
        settings_action.triggered.connect(hud._open_settings)
        quit_action = QAction("Quit SkyDesk", menu)
        quit_action.triggered.connect(app.quit)

        menu.addAction(show_action)
        menu.addAction(speak_action)
        menu.addAction(settings_action)
        menu.addSeparator()
        menu.addAction(quit_action)

        self.tray.setContextMenu(menu)
        self.tray.activated.connect(self._on_activated)
        self.tray.show()

    def toggle_hud(self) -> None:
        if self.hud.isVisible():
            self.hud.hide()
        else:
            self.hud.show()
            self.hud.raise_()

    def _on_activated(self, reason) -> None:
        if reason == QSystemTrayIcon.ActivationReason.Trigger:
            self.toggle_hud()
