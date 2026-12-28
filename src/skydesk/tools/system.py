"""Windows/desktop system control tools."""

from __future__ import annotations

import subprocess
from datetime import datetime
from pathlib import Path
from typing import Any

from skydesk.agent.registry import Tool, ToolRegistry
from skydesk.config import Settings
from skydesk.platform_utils import (
    get_system_summary,
    launch_application,
    open_this_pc as _open_this_pc,
    open_url as _open_url,
)
from skydesk.safety import RiskLevel


def open_this_pc() -> dict[str, Any]:
    return {"ok": True, "message": _open_this_pc()}


def launch_app(app_name: str) -> dict[str, Any]:
    msg = launch_application(app_name)
    return {"ok": True, "app": app_name, "message": msg}


def open_url(url: str) -> dict[str, Any]:
    normalized = url.strip()
    if not normalized.startswith(("http://", "https://", "mailto:", "whatsapp:")):
        normalized = "https://" + normalized
    msg = _open_url(normalized)
    return {"ok": True, "url": normalized, "message": msg}


def get_system_info() -> dict[str, Any]:
    return {"ok": True, "system": get_system_summary()}


def take_screenshot(output_path: str = "") -> dict[str, Any]:
    try:
        from PIL import ImageGrab  # type: ignore
    except ImportError:
        return {"ok": False, "error": "Pillow is not installed. Install with: pip install pillow"}

    if output_path:
        target = Path(output_path).expanduser().resolve()
    else:
        stamp = datetime.now().strftime("%Y%m%d_%H%M%S")
        target = Path.home() / "Pictures" / f"SkyDesk_{stamp}.png"

    target.parent.mkdir(parents=True, exist_ok=True)
    img = ImageGrab.grab()
    img.save(target)
    return {"ok": True, "path": str(target), "size": list(img.size)}


def register_system_tools(registry: ToolRegistry, settings: Settings) -> None:
    registry.register(
        Tool(
            name="open_this_pc",
            description="Open 'This PC' in Windows File Explorer (or home folder on Linux/macOS).",
            parameters={"type": "object", "properties": {}},
            handler=open_this_pc,
            risk=RiskLevel.LOW,
            category="system",
        )
    )
    registry.register(
        Tool(
            name="launch_app",
            description="Launch a desktop application by name (e.g., Chrome, Notepad, VS Code, WhatsApp, Calculator, Terminal).",
            parameters={
                "type": "object",
                "properties": {"app_name": {"type": "string", "description": "App name or executable."}},
                "required": ["app_name"],
            },
            handler=launch_app,
            risk=RiskLevel.LOW,
            category="system",
        )
    )
    registry.register(
        Tool(
            name="open_url",
            description="Open a website URL in the default browser.",
            parameters={
                "type": "object",
                "properties": {"url": {"type": "string", "description": "URL to open."}},
                "required": ["url"],
            },
            handler=open_url,
            risk=RiskLevel.LOW,
            category="system",
        )
    )
    registry.register(
        Tool(
            name="get_system_info",
            description="Return OS, CPU, RAM, and hostname details.",
            parameters={"type": "object", "properties": {}},
            handler=get_system_info,
            risk=RiskLevel.LOW,
            category="system",
        )
    )
    registry.register(
        Tool(
            name="take_screenshot",
            description="Capture a screenshot of the current desktop screen and save it as a PNG.",
            parameters={
                "type": "object",
                "properties": {"output_path": {"type": "string", "description": "Optional output file path."}},
            },
            handler=take_screenshot,
            risk=RiskLevel.LOW,
            category="system",
        )
    )

    def _run_shell_command(command: str, timeout_sec: int = 30) -> dict[str, Any]:
        if not settings.safety.allow_shell_commands:
            return {
                "ok": False,
                "error": (
                    "Shell command execution is disabled in Safety settings. "
                    "Enable `allow_shell_commands` in Settings if you want to allow it."
                ),
            }
        completed = subprocess.run(
            command,
            shell=True,
            check=False,
            capture_output=True,
            text=True,
            timeout=max(1, min(timeout_sec, 120)),
        )
        return {
            "ok": completed.returncode == 0,
            "returncode": completed.returncode,
            "stdout": completed.stdout[:4000],
            "stderr": completed.stderr[:2000],
        }

    registry.register(
        Tool(
            name="run_shell_command",
            description="Execute a shell command on the PC (disabled unless enabled in Settings; requires confirmation).",
            parameters={
                "type": "object",
                "properties": {
                    "command": {"type": "string", "description": "Shell command to execute."},
                    "timeout_sec": {"type": "integer", "description": "Timeout in seconds."},
                },
                "required": ["command"],
            },
            handler=_run_shell_command,
            risk=RiskLevel.HIGH,
            category="system",
        )
    )
