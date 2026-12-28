"""Tests for system tools and default tool registration."""

from skydesk.agent.registry import ToolRegistry
from skydesk.config import Settings
from skydesk.tools import register_default_tools
from skydesk.tools.system import get_system_info


def test_default_tools_registered_and_shell_disabled_by_default() -> None:
    settings = Settings()
    registry = ToolRegistry()
    register_default_tools(registry, settings)

    names = set(registry.names())
    for expected in (
        "open_this_pc",
        "see_screen",
        "list_folder",
        "edit_file",
        "delete_path",
        "whatsapp_video_call",
        "whatsapp_send_message",
        "create_website_project",
        "preview_website_project",
        "video_trim",
        "video_resize",
        "android_list_devices",
    ):
        assert expected in names

    shell_tool = registry.get("run_shell_command")
    assert shell_tool is not None
    res = shell_tool.handler(command="echo hi")
    assert res["ok"] is False
    assert "disabled" in res["error"].lower()


def test_system_info_returns_os_metadata() -> None:
    res = get_system_info()
    assert res["ok"] is True
    assert "os" in res["system"]
    assert "python" in res["system"]
