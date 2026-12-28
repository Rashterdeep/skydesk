"""Cross-platform OS helpers with Windows-first behavior."""

from __future__ import annotations

import os
import platform
import shutil
import subprocess
import sys
import webbrowser
from pathlib import Path

IS_WINDOWS = sys.platform == "win32"
IS_MACOS = sys.platform == "darwin"
IS_LINUX = sys.platform.startswith("linux")

KNOWN_FOLDERS = {
    "home": lambda: Path.home(),
    "desktop": lambda: Path.home() / "Desktop",
    "documents": lambda: Path.home() / "Documents",
    "docs": lambda: Path.home() / "Documents",
    "downloads": lambda: Path.home() / "Downloads",
    "pictures": lambda: Path.home() / "Pictures",
    "photos": lambda: Path.home() / "Pictures",
    "videos": lambda: Path.home() / "Videos",
    "music": lambda: Path.home() / "Music",
}

# Common Windows app names mapped to launch commands or URI schemes.
WINDOWS_APP_ALIASES: dict[str, str] = {
    "notepad": "notepad.exe",
    "calculator": "calc.exe",
    "calc": "calc.exe",
    "paint": "mspaint.exe",
    "explorer": "explorer.exe",
    "file explorer": "explorer.exe",
    "this pc": "explorer.exe shell:MyComputerFolder",
    "cmd": "cmd.exe",
    "command prompt": "cmd.exe",
    "powershell": "powershell.exe",
    "terminal": "wt.exe",
    "settings": "ms-settings:",
    "task manager": "taskmgr.exe",
    "chrome": "chrome",
    "google chrome": "chrome",
    "edge": "msedge",
    "firefox": "firefox",
    "vscode": "code",
    "vs code": "code",
    "code": "code",
    "whatsapp": "whatsapp:",
    "spotify": "spotify:",
    "vlc": "vlc",
}


def resolve_user_path(raw_path: str) -> Path:
    """Resolve shortcuts like 'downloads/report.pdf', 'desktop', or full paths."""
    cleaned = raw_path.strip().strip('"').strip("'")
    if not cleaned:
        return Path.home()

    lowered = cleaned.lower()
    if lowered in KNOWN_FOLDERS:
        return KNOWN_FOLDERS[lowered]()

    for prefix, factory in KNOWN_FOLDERS.items():
        for sep in ("/", "\\"):
            token = prefix + sep
            if lowered.startswith(token):
                return (factory() / cleaned[len(token):]).expanduser().resolve()

    return Path(os.path.expandvars(cleaned)).expanduser().resolve()


def open_path_with_default_app(path: Path) -> str:
    """Open a file or folder in the OS default application or file manager."""
    target = str(path)
    if IS_WINDOWS:
        os.startfile(target)  # type: ignore[attr-defined]
    elif IS_MACOS:
        subprocess.Popen(["open", target], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    else:
        opener = shutil.which("xdg-open")
        if not opener:
            raise RuntimeError("No graphical opener (xdg-open) available on this system.")
        subprocess.Popen([opener, target], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    return f"Opened: {target}"


def open_this_pc() -> str:
    """Open 'This PC' on Windows or Home folder on Linux/macOS."""
    if IS_WINDOWS:
        subprocess.Popen(
            ["explorer.exe", "shell:MyComputerFolder"],
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
        )
        return "Opened This PC in File Explorer."
    return open_path_with_default_app(Path.home())


def open_url(url: str) -> str:
    """Open a URL or protocol URI (e.g., https://..., whatsapp://...)."""
    cleaned = url.strip()
    if not cleaned:
        raise ValueError("URL cannot be empty.")
    if IS_WINDOWS:
        os.startfile(cleaned)  # type: ignore[attr-defined]
    else:
        webbrowser.open(cleaned)
    return f"Opened URL: {cleaned}"


def launch_application(app_name: str) -> str:
    """Launch an application by friendly alias or executable name."""
    key = app_name.strip().lower()
    if not key:
        raise ValueError("Application name cannot be empty.")

    if key in ("this pc", "my computer"):
        return open_this_pc()

    if IS_WINDOWS:
        target = WINDOWS_APP_ALIASES.get(key, app_name.strip())
        if target.endswith(":") or "://" in target:
            os.startfile(target)  # type: ignore[attr-defined]
            return f"Launched protocol app: {app_name}"
        if " " in target and target.startswith("explorer.exe"):
            subprocess.Popen(target.split(), stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
            return f"Launched: {app_name}"
        exe = shutil.which(target)
        if exe:
            subprocess.Popen([exe], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
            return f"Launched: {app_name} ({exe})"
        # Fall back to shell start for registered App Paths / Store apps.
        subprocess.Popen(
            ["cmd", "/c", "start", "", target],
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
        )
        return f"Requested Windows launch for: {app_name}"

    exe = shutil.which(key) or shutil.which(app_name.strip())
    if not exe:
        raise FileNotFoundError(f"Application '{app_name}' was not found on PATH.")
    subprocess.Popen([exe], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    return f"Launched: {app_name} ({exe})"


def get_system_summary() -> dict[str, str | float | int]:
    """Return concise system metadata for diagnostics and assistant context."""
    info: dict[str, str | float | int] = {
        "os": platform.system(),
        "release": platform.release(),
        "version": platform.version(),
        "architecture": platform.machine(),
        "python": platform.python_version(),
        "hostname": platform.node(),
        "home_dir": str(Path.home()),
    }
    try:
        import psutil  # type: ignore

        info["cpu_percent"] = round(psutil.cpu_percent(interval=0.1), 1)
        mem = psutil.virtual_memory()
        info["ram_used_gb"] = round((mem.total - mem.available) / (1024**3), 2)
        info["ram_total_gb"] = round(mem.total / (1024**3), 2)
        info["ram_percent"] = round(mem.percent, 1)
    except ImportError:
        pass
    return info
