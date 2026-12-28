"""Tool registry with automatic JSON Schema export for LLM function calling."""

from __future__ import annotations

import json
from collections.abc import Callable
from dataclasses import dataclass
from typing import Any

from skydesk.llm.types import ToolSchema
from skydesk.safety import RiskLevel


@dataclass
class Tool:
    """Registered executable tool exposed to the AI agent."""

    name: str
    description: str
    parameters: dict[str, Any]
    handler: Callable[..., Any]
    risk: RiskLevel = RiskLevel.LOW
    category: str = "general"

    def to_schema(self) -> ToolSchema:
        return ToolSchema(
            name=self.name,
            description=self.description,
            parameters=self.parameters,
        )

    def run(self, arguments: dict[str, Any]) -> str:
        """Execute handler and return a JSON-serialized string result."""
        result = self.handler(**arguments)
        if isinstance(result, str):
            return result
        return json.dumps(result, ensure_ascii=False, default=str)


class ToolRegistry:
    """Stores, lists, and dispatches SkyDesk tools."""

    def __init__(self) -> None:
        self._tools: dict[str, Tool] = {}

    def register(self, tool: Tool) -> None:
        self._tools[tool.name] = tool

    def get(self, name: str) -> Tool | None:
        return self._tools.get(name)

    def all(self) -> list[Tool]:
        return list(self._tools.values())

    def schemas(self) -> list[ToolSchema]:
        return [tool.to_schema() for tool in self._tools.values()]

    def names(self) -> list[str]:
        return sorted(self._tools.keys())

    def describe_by_category(self) -> dict[str, list[str]]:
        grouped: dict[str, list[str]] = {}
        for tool in self._tools.values():
            grouped.setdefault(tool.category, []).append(tool.name)
        return {cat: sorted(items) for cat, items in sorted(grouped.items())}
