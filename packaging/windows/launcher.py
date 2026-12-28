"""Top-level PyInstaller entrypoint for SkyDesk.exe with crash popup and log file."""

from __future__ import annotations

import ctypes
import sys
import traceback
from pathlib import Path


def _write_crash_log(text: str) -> Path | None:
    try:
        if sys.platform == "win32":
            import os

            base = Path(os.environ.get("APPDATA") or Path.home() / "AppData" / "Roaming")
        else:
            base = Path.home() / ".config"
        log_dir = base / "SkyDesk"
        log_dir.mkdir(parents=True, exist_ok=True)
        crash_file = log_dir / "crash.log"
        crash_file.write_text(text, encoding="utf-8")
        return crash_file
    except Exception:
        return None


def _show_error_popup(title: str, message: str) -> None:
    if sys.platform == "win32":
        try:
            ctypes.windll.user32.MessageBoxW(0, message, title, 0x10)  # MB_ICONERROR
            return
        except Exception:
            pass
    if sys.stderr is not None:
        print(f"{title}: {message}", file=sys.stderr)


def _run() -> int:
    try:
        from skydesk.main import main

        return main()
    except SystemExit as exc:
        return int(exc.code) if isinstance(exc.code, int) else 0
    except Exception:
        tb = traceback.format_exc()
        crash_file = _write_crash_log(tb)
        where = f"\n\nSaved log to:\n{crash_file}" if crash_file else ""
        _show_error_popup(
            "SkyDesk failed to start",
            f"An error prevented SkyDesk from opening:\n\n{tb[-1200:]}{where}",
        )
        return 1


if __name__ == "__main__":
    raise SystemExit(_run())
