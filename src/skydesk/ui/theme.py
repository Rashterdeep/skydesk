"""Dark glassmorphic theme inspired by modern voice-first AI assistants."""

APP_STYLESHEET = """
QWidget#HudRoot {
    background-color: rgba(13, 18, 34, 240);
    border: 1px solid rgba(129, 140, 248, 85);
    border-radius: 20px;
}
QLabel {
    color: #eef2ff;
    font-family: "Segoe UI", "Inter", sans-serif;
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
    background-color: rgba(255, 255, 255, 10);
    border: 1px solid rgba(255, 255, 255, 22);
    border-radius: 12px;
    color: #e2e8f0;
    font-size: 13px;
    padding: 8px;
}
QLineEdit#CommandInput, QLineEdit, QComboBox, QSpinBox {
    background-color: rgba(15, 23, 42, 220);
    border: 1px solid rgba(148, 163, 184, 65);
    border-radius: 10px;
    color: #f8fafc;
    padding: 8px 10px;
    font-size: 13px;
}
QLineEdit#CommandInput:focus, QLineEdit:focus {
    border: 1px solid #818cf8;
}
QPushButton {
    background-color: rgba(99, 102, 241, 210);
    color: #ffffff;
    border: none;
    border-radius: 10px;
    padding: 8px 14px;
    font-size: 13px;
    font-weight: 600;
}
QPushButton:hover {
    background-color: rgba(129, 140, 248, 240);
}
QPushButton#IconBtn {
    background-color: rgba(255, 255, 255, 18);
    color: #cbd5e1;
    border-radius: 8px;
    padding: 4px 10px;
    font-size: 12px;
}
QPushButton#IconBtn:hover {
    background-color: rgba(255, 255, 255, 36);
    color: #ffffff;
}
QPushButton#MicBtn {
    background-color: qlineargradient(x1:0, y1:0, x2:1, y2:1, stop:0 #6366f1, stop:1 #06b6d4);
    border-radius: 20px;
    padding: 10px 18px;
    font-weight: 700;
}
QDialog {
    background-color: #0f172a;
    color: #f8fafc;
}
QCheckBox {
    color: #e2e8f0;
    font-size: 13px;
}
"""
