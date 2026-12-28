"""Dark glassmorphic theme inspired by modern voice-first AI assistants."""

APP_STYLESHEET = """
QWidget#HudRoot {
    background-color: rgba(13, 18, 34, 242);
    border: 1px solid rgba(129, 140, 248, 95);
    border-radius: 20px;
}
QLabel {
    color: #eef2ff;
    font-family: "Segoe UI", "Inter", sans-serif;
    background: transparent;
}
QLabel#StatusLabel {
    color: #93c5fd;
    font-size: 12px;
    font-weight: 600;
}
QLabel#TitleLabel {
    color: #f8fafc;
    font-size: 15px;
    font-weight: 700;
}
QTextEdit#Transcript {
    background-color: rgba(255, 255, 255, 12);
    border: 1px solid rgba(255, 255, 255, 28);
    border-radius: 12px;
    color: #e2e8f0;
    font-size: 13px;
    padding: 8px;
}
QLineEdit#CommandInput, QLineEdit, QComboBox, QSpinBox {
    background-color: #0f172a;
    border: 1px solid rgba(148, 163, 184, 85);
    border-radius: 10px;
    color: #f8fafc;
    padding: 8px 10px;
    font-size: 13px;
}
QLineEdit#CommandInput:focus, QLineEdit:focus {
    border: 1px solid #818cf8;
}
QComboBox QAbstractItemView {
    background-color: #0f172a;
    color: #f8fafc;
    selection-background-color: #4f46e5;
    border: 1px solid #334155;
}
QPushButton {
    background-color: #6366f1;
    color: #ffffff;
    border: none;
    border-radius: 10px;
    padding: 8px 14px;
    font-size: 13px;
    font-weight: 600;
}
QPushButton:hover {
    background-color: #818cf8;
}
QPushButton#IconBtn {
    background-color: rgba(255, 255, 255, 20);
    color: #cbd5e1;
    border-radius: 8px;
    padding: 4px 10px;
    font-size: 12px;
}
QPushButton#IconBtn:hover {
    background-color: rgba(255, 255, 255, 38);
    color: #ffffff;
}
QPushButton#MicBtn {
    background-color: qlineargradient(x1:0, y1:0, x2:1, y2:1, stop:0 #6366f1, stop:1 #06b6d4);
    border-radius: 12px;
    padding: 10px 18px;
    font-weight: 700;
}
QMessageBox {
    background-color: #0f172a;
    color: #f8fafc;
}
QMessageBox QLabel {
    color: #f1f5f9;
    font-size: 13px;
}
"""

SETTINGS_STYLESHEET = """
QDialog {
    background-color: #0b1120;
    color: #f8fafc;
    font-family: "Segoe UI", "Inter", sans-serif;
}
QScrollArea {
    background-color: #0f172a;
    border: 1px solid #1e293b;
    border-radius: 12px;
}
QScrollArea > QWidget > QWidget, QWidget#SettingsInner {
    background-color: #0f172a;
    color: #f8fafc;
}
QLabel {
    color: #e2e8f0;
    font-size: 13px;
    font-weight: 500;
    background: transparent;
}
QLabel#SectionHeader {
    color: #93c5fd;
    font-size: 12px;
    font-weight: 700;
    padding-top: 8px;
    padding-bottom: 2px;
}
QLabel#HintLabel {
    color: #94a3b8;
    font-size: 11px;
    font-weight: 400;
}
QCheckBox {
    color: #e2e8f0;
    font-size: 13px;
    spacing: 8px;
    background: transparent;
}
QCheckBox::indicator {
    width: 16px;
    height: 16px;
    border-radius: 4px;
    border: 1px solid #475569;
    background-color: #1e293b;
}
QCheckBox::indicator:checked {
    background-color: #6366f1;
    border-color: #818cf8;
}
QLineEdit, QComboBox, QSpinBox {
    background-color: #1e293b;
    border: 1px solid #334155;
    border-radius: 8px;
    color: #f8fafc;
    padding: 7px 10px;
    font-size: 13px;
    min-height: 20px;
}
QLineEdit:focus, QComboBox:focus {
    border: 1px solid #818cf8;
}
QComboBox QAbstractItemView {
    background-color: #1e293b;
    color: #f8fafc;
    selection-background-color: #4f46e5;
    border: 1px solid #334155;
}
QScrollBar:vertical {
    background: #0f172a;
    width: 10px;
    margin: 2px;
}
QScrollBar::handle:vertical {
    background: #334155;
    border-radius: 4px;
    min-height: 24px;
}
QScrollBar::handle:vertical:hover {
    background: #475569;
}
QScrollBar::add-line:vertical, QScrollBar::sub-line:vertical {
    height: 0px;
}
QPushButton {
    background-color: #6366f1;
    color: #ffffff;
    border: none;
    border-radius: 8px;
    padding: 8px 18px;
    font-size: 13px;
    font-weight: 600;
}
QPushButton:hover {
    background-color: #818cf8;
}
"""
