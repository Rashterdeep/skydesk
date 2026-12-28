"""SkyDesk CLI, diagnostics (--doctor), and PySide6 HUD entrypoint."""

from __future__ import annotations

import argparse
import ctypes
import logging
import shutil
import sys
import traceback
from pathlib import Path

from skydesk import __version__
from skydesk.agent.orchestrator import AgentOrchestrator
from skydesk.agent.registry import ToolRegistry
from skydesk.config import Settings, get_app_data_dir, load_settings
from skydesk.llm.router import LLMRouter
from skydesk.logging_setup import setup_logging
from skydesk.platform_utils import get_system_summary
from skydesk.safety import SafetyGate, default_console_confirm
from skydesk.tools import register_default_tools
from skydesk.voice.wake import register_global_hotkey

logger = logging.getLogger("skydesk.main")


def _notify_error(title: str, message: str) -> None:
    """Write error to stderr if available and show a Windows MessageBox when headless."""
    if sys.stderr is not None:
        print(f"{title}: {message}", file=sys.stderr)
    elif sys.platform == "win32":
        try:
            ctypes.windll.user32.MessageBoxW(0, message, title, 0x10)
        except Exception:
            pass


def _save_crash_log(tb: str) -> Path | None:
    try:
        crash_file = get_app_data_dir() / "crash.log"
        crash_file.write_text(tb, encoding="utf-8")
        return crash_file
    except OSError:
        return None


def build_runtime(settings: Settings) -> tuple[LLMRouter, ToolRegistry, AgentOrchestrator]:
    """Wire LLM router, default tools, safety gate, and orchestrator."""
    router = LLMRouter(settings.llm)
    registry = ToolRegistry()
    register_default_tools(registry, settings)
    safety_gate = SafetyGate(settings.safety)
    agent = AgentOrchestrator(
        settings=settings,
        router=router,
        registry=registry,
        safety_gate=safety_gate,
    )
    return router, registry, agent


def run_doctor(settings: Settings) -> int:
    """Print environment, binary, LLM provider, and tool health report."""
    router, registry, _ = build_runtime(settings)
    print(f"SkyDesk v{__version__} Diagnostics")
    print("=" * 40)

    sys_info = get_system_summary()
    print(f"OS: {sys_info['os']} {sys_info['release']} ({sys_info['architecture']})")
    print(f"Python: {sys_info['python']}")
    print(f"Projects Dir: {settings.projects_dir}")
    print(f"Active LLM: {settings.llm.active_provider}")
    print(f"Fallback Chain: {', '.join(settings.llm.fallback_chain) or '(none)'}")

    print("\nLLM Providers:")
    for name, (ok, msg) in router.status_report().items():
        mark = "OK" if ok else "OFF"
        print(f"  [{mark}] {name}: {msg}")

    print("\nExternal Binaries:")
    for binary in ("ffmpeg", "ffprobe", "adb", "node"):
        path = shutil.which(binary)
        print(f"  [{'OK' if path else 'MISSING'}] {binary}: {path or 'not found on PATH'}")

    print("\nOptional Desktop Dependencies:")
    for mod in ("PySide6", "edge_tts", "faster_whisper", "pyttsx3", "sounddevice", "pywinauto", "keyboard", "PIL"):
        try:
            __import__(mod)
            print(f"  [OK] {mod}")
        except ImportError:
            print(f"  [MISSING] {mod}")

    print("\nRegistered Tools:")
    for cat, names in registry.describe_by_category().items():
        print(f"  {cat} ({len(names)}): {', '.join(names)}")
    return 0


def run_cli(settings: Settings) -> int:
    """Run interactive terminal chat mode for testing or headless usage."""
    router, registry, agent = build_runtime(settings)
    agent.safety_gate.confirm_cb = default_console_confirm
    print(f"SkyDesk v{__version__} CLI Mode (active brain: {settings.llm.active_provider})")
    print(f"Loaded {len(registry.all())} tools. Type '/provider ollama|openai|gemini|anthropic' or 'exit'.\n")

    while True:
        try:
            user_input = input("You> ").strip()
        except (EOFError, KeyboardInterrupt):
            print("\nGoodbye!")
            return 0
        if not user_input:
            continue
        if user_input.lower() in {"exit", "quit"}:
            return 0
        if user_input.startswith("/provider "):
            target = user_input.split(maxsplit=1)[1].strip()
            try:
                router.set_active_provider(target)
                print(f"Switched active provider to: {target}")
            except ValueError as exc:
                print(str(exc))
            continue
        if user_input.lower() == "/reset":
            agent.reset()
            print("Conversation history cleared.")
            continue

        reply = agent.run_turn(user_input)
        print(f"SkyDesk> {reply}\n")


def run_gui(settings: Settings) -> int:
    """Launch the floating PySide6 Voice HUD and system tray icon."""
    try:
        from PySide6.QtWidgets import QApplication
    except ImportError as exc:
        msg = (
            "PySide6 is missing or failed to load.\n"
            f"Details: {exc}\n\n"
            "Fix: run `pip install -r requirements.txt` (or double-click START_WINDOWS.bat)."
        )
        logger.error(msg)
        _notify_error("SkyDesk - Missing PySide6", msg)
        return 1

    from skydesk.ui.hud import SkyDeskHUD
    from skydesk.ui.tray import SkyDeskTray

    logger.info("Starting SkyDesk v%s GUI...", __version__)
    app = QApplication(sys.argv)
    app.setQuitOnLastWindowClosed(False)
    app.setApplicationName("SkyDesk")

    router, _registry, agent = build_runtime(settings)
    hud = SkyDeskHUD(settings, router, agent)
    _tray = SkyDeskTray(app, hud)
    hud.show()
    hud.raise_()
    hud.activateWindow()

    register_global_hotkey(settings.voice.hotkey, lambda: hud.hotkey_triggered.emit())
    logger.info("SkyDesk HUD opened successfully.")
    return app.exec()


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        prog="skydesk",
        description="SkyDesk — open-source voice-first AI assistant for Windows.",
    )
    parser.add_argument("--cli", action="store_true", help="Run in interactive terminal mode.")
    parser.add_argument("--doctor", action="store_true", help="Run environment & provider diagnostics.")
    parser.add_argument("--provider", type=str, help="Override active LLM provider (ollama|openai|gemini|anthropic).")
    parser.add_argument("--version", action="store_true", help="Print version and exit.")
    args = parser.parse_args(argv)

    if args.version:
        print(f"SkyDesk {__version__}")
        return 0

    setup_logging()
    try:
        settings = load_settings()
        if args.provider:
            settings.llm.active_provider = args.provider.strip().lower()

        if args.doctor:
            return run_doctor(settings)
        if args.cli:
            return run_cli(settings)
        return run_gui(settings)
    except Exception:
        tb = traceback.format_exc()
        logger.critical("Fatal startup error:\n%s", tb)
        crash_file = _save_crash_log(tb)
        where = f"\n\nCrash log: {crash_file}" if crash_file else ""
        _notify_error("SkyDesk Startup Error", f"{tb[-1200:]}{where}")
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
