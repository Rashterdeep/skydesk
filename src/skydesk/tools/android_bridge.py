"""Android companion bridge foundation via ADB (roadmap v2)."""

from __future__ import annotations

import shutil
import subprocess
from typing import Any

from skydesk.agent.registry import Tool, ToolRegistry
from skydesk.config import Settings
from skydesk.safety import RiskLevel


def register_android_tools(registry: ToolRegistry, settings: Settings) -> None:
    def _adb(*args: str) -> dict[str, Any]:
        adb = shutil.which(settings.adb_path)
        if not adb:
            return {
                "ok": False,
                "error": (
                    "ADB is not installed or not on PATH. "
                    "Install Android Platform Tools on Windows (`winget install Google.PlatformTools`) "
                    "and enable USB Debugging to control your Android phone."
                ),
            }
        completed = subprocess.run([adb, *args], check=False, capture_output=True, text=True, timeout=15)
        return {
            "ok": completed.returncode == 0,
            "stdout": completed.stdout.strip(),
            "stderr": completed.stderr.strip(),
        }

    def android_list_devices() -> dict[str, Any]:
        res = _adb("devices")
        if not res["ok"]:
            return res
        lines = [line.strip() for line in res["stdout"].splitlines()[1:] if line.strip()]
        return {"ok": True, "devices": lines}

    def android_open_url(url: str) -> dict[str, Any]:
        return _adb("shell", "am", "start", "-a", "android.intent.action.VIEW", "-d", url)

    registry.register(
        Tool(
            name="android_list_devices",
            description="List connected Android phones over ADB (v2 companion bridge).",
            parameters={"type": "object", "properties": {}},
            handler=android_list_devices,
            risk=RiskLevel.LOW,
            category="android",
        )
    )
    registry.register(
        Tool(
            name="android_open_url",
            description="Open a URL or app deep link on a connected Android phone via ADB.",
            parameters={
                "type": "object",
                "properties": {"url": {"type": "string"}},
                "required": ["url"],
            },
            handler=android_open_url,
            risk=RiskLevel.MEDIUM,
            category="android",
        )
    )
