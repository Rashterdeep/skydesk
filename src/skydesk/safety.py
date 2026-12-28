"""Action risk levels and confirmation gate for safe autonomous execution."""

from __future__ import annotations

from collections.abc import Callable
from enum import Enum
from typing import Any

from skydesk.config import SafetySettings


class RiskLevel(str, Enum):
    LOW = "low"          # Read-only or safe launches (list files, open folder, probe video)
    MEDIUM = "medium"    # Writes/edits files, scaffolds projects, exports video
    HIGH = "high"        # Deletes files, places calls, sends messages, runs shell commands


ConfirmCallback = Callable[[str, dict[str, Any], RiskLevel, str], bool]


def default_console_confirm(
    tool_name: str, args: dict[str, Any], risk: RiskLevel, reason: str
) -> bool:
    """Interactive terminal confirmation prompt used in CLI mode."""
    print(f"\n[Safety Confirmation | {risk.value.upper()}] {reason}")
    print(f"  Tool: {tool_name}")
    print(f"  Args: {args}")
    try:
        answer = input("  Proceed? [y/N]: ").strip().lower()
    except EOFError:
        return False
    return answer in {"y", "yes"}


class SafetyGate:
    """Checks whether a tool call requires explicit user confirmation."""

    def __init__(
        self,
        settings: SafetySettings,
        confirm_cb: ConfirmCallback | None = None,
    ) -> None:
        self.settings = settings
        self.confirm_cb = confirm_cb

    def needs_confirmation(self, risk: RiskLevel) -> bool:
        if risk == RiskLevel.HIGH:
            return self.settings.confirm_high_risk
        if risk == RiskLevel.MEDIUM:
            return self.settings.confirm_medium_risk
        return False

    def approve(
        self, tool_name: str, args: dict[str, Any], risk: RiskLevel, reason: str
    ) -> bool:
        if not self.needs_confirmation(risk):
            return True
        if self.confirm_cb is None:
            # Fail closed if no confirmation handler is wired for a risky action.
            return False
        return bool(self.confirm_cb(tool_name, args, risk, reason))
