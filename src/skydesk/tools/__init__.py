"""Register all built-in SkyDesk tool modules."""

from __future__ import annotations

from skydesk.agent.registry import ToolRegistry
from skydesk.config import Settings
from skydesk.tools.android_bridge import register_android_tools
from skydesk.tools.files import register_file_tools
from skydesk.tools.screen_vision import register_screen_vision_tools
from skydesk.tools.system import register_system_tools
from skydesk.tools.video_editor import register_video_tools
from skydesk.tools.web_builder import register_web_builder_tools
from skydesk.tools.whatsapp import register_whatsapp_tools


def register_default_tools(registry: ToolRegistry, settings: Settings) -> ToolRegistry:
    """Attach all built-in SkyDesk capabilities to a ToolRegistry."""
    register_file_tools(registry)
    register_system_tools(registry, settings)
    register_screen_vision_tools(registry, settings)
    register_whatsapp_tools(registry, settings)
    register_web_builder_tools(registry, settings)
    register_video_tools(registry)
    register_android_tools(registry, settings)
    return registry
