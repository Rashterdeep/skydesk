"""File and folder management tools for SkyDesk."""

from __future__ import annotations

import shutil
from typing import Any

from skydesk.agent.registry import Tool, ToolRegistry
from skydesk.platform_utils import open_path_with_default_app, resolve_user_path
from skydesk.safety import RiskLevel


def list_folder(path: str = "home", max_items: int = 100) -> dict[str, Any]:
    target = resolve_user_path(path)
    if not target.exists():
        return {"ok": False, "error": f"Folder not found: {target}"}
    if not target.is_dir():
        return {"ok": False, "error": f"Not a directory: {target}"}

    items: list[dict[str, Any]] = []
    for entry in sorted(target.iterdir(), key=lambda p: (not p.is_dir(), p.name.lower())):
        if len(items) >= max_items:
            break
        try:
            stat = entry.stat()
            items.append(
                {
                    "name": entry.name,
                    "type": "folder" if entry.is_dir() else "file",
                    "size_bytes": 0 if entry.is_dir() else stat.st_size,
                }
            )
        except OSError:
            continue

    return {"ok": True, "path": str(target), "count": len(items), "items": items}


def search_files(
    query: str,
    root: str = "home",
    max_results: int = 25,
) -> dict[str, Any]:
    base = resolve_user_path(root)
    if not base.exists() or not base.is_dir():
        return {"ok": False, "error": f"Search root not found: {base}"}

    needle = query.strip().lower()
    if not needle:
        return {"ok": False, "error": "Search query cannot be empty."}

    matches: list[str] = []
    skipped_dirs = {".git", "node_modules", "__pycache__", ".venv", "AppData"}
    for entry in base.rglob("*"):
        if any(part in skipped_dirs for part in entry.relative_to(base).parts):
            continue
        if needle in entry.name.lower():
            matches.append(str(entry))
            if len(matches) >= max_results:
                break

    return {"ok": True, "root": str(base), "query": query, "matches": matches}


def open_folder(path: str) -> dict[str, Any]:
    target = resolve_user_path(path)
    if not target.exists():
        return {"ok": False, "error": f"Path not found: {target}"}
    msg = open_path_with_default_app(target)
    return {"ok": True, "path": str(target), "message": msg}


def open_file(path: str) -> dict[str, Any]:
    target = resolve_user_path(path)
    if not target.exists():
        return {"ok": False, "error": f"File not found: {target}"}
    msg = open_path_with_default_app(target)
    return {"ok": True, "path": str(target), "message": msg}


def read_file(path: str, max_chars: int = 12000) -> dict[str, Any]:
    target = resolve_user_path(path)
    if not target.exists() or not target.is_file():
        return {"ok": False, "error": f"File not found: {target}"}
    content = target.read_text(encoding="utf-8", errors="replace")
    truncated = len(content) > max_chars
    return {
        "ok": True,
        "path": str(target),
        "truncated": truncated,
        "content": content[:max_chars],
    }


def write_file(path: str, content: str, append: bool = False) -> dict[str, Any]:
    target = resolve_user_path(path)
    target.parent.mkdir(parents=True, exist_ok=True)
    mode = "a" if append else "w"
    with target.open(mode, encoding="utf-8") as fh:
        fh.write(content)
    return {
        "ok": True,
        "path": str(target),
        "bytes_written": len(content.encode("utf-8")),
        "mode": "appended" if append else "written",
    }


def edit_file(
    path: str,
    old_text: str,
    new_text: str,
    replace_all: bool = False,
) -> dict[str, Any]:
    target = resolve_user_path(path)
    if not target.exists() or not target.is_file():
        return {"ok": False, "error": f"File not found: {target}"}
    original = target.read_text(encoding="utf-8")
    occurrences = original.count(old_text)
    if occurrences == 0:
        return {"ok": False, "error": f"Target text not found in {target.name}."}
    if occurrences > 1 and not replace_all:
        return {
            "ok": False,
            "error": (
                f"Target text matched {occurrences} times. "
                "Provide more context or set replace_all=true."
            ),
        }
    updated = (
        original.replace(old_text, new_text)
        if replace_all
        else original.replace(old_text, new_text, 1)
    )
    target.write_text(updated, encoding="utf-8")
    return {"ok": True, "path": str(target), "replacements": occurrences if replace_all else 1}


def copy_or_move_file(
    source: str,
    destination: str,
    move: bool = False,
) -> dict[str, Any]:
    src = resolve_user_path(source)
    dst = resolve_user_path(destination)
    if not src.exists():
        return {"ok": False, "error": f"Source not found: {src}"}
    dst.parent.mkdir(parents=True, exist_ok=True)
    if move:
        final_path = shutil.move(str(src), str(dst))
        action = "moved"
    elif src.is_dir():
        final_path = shutil.copytree(src, dst, dirs_exist_ok=True)
        action = "copied"
    else:
        final_path = shutil.copy2(src, dst)
        action = "copied"
    return {"ok": True, "action": action, "source": str(src), "destination": str(final_path)}


def delete_path(path: str) -> dict[str, Any]:
    target = resolve_user_path(path)
    if not target.exists():
        return {"ok": False, "error": f"Path not found: {target}"}
    if target.is_dir():
        shutil.rmtree(target)
    else:
        target.unlink()
    return {"ok": True, "deleted": str(target)}


def register_file_tools(registry: ToolRegistry) -> None:
    registry.register(
        Tool(
            name="list_folder",
            description="List files and folders in a directory (supports shortcuts like 'desktop', 'documents', 'downloads').",
            parameters={
                "type": "object",
                "properties": {
                    "path": {"type": "string", "description": "Folder path or shortcut name."},
                    "max_items": {"type": "integer", "description": "Max entries to return."},
                },
            },
            handler=list_folder,
            risk=RiskLevel.LOW,
            category="files",
        )
    )
    registry.register(
        Tool(
            name="search_files",
            description="Search for files or folders by name under a root directory.",
            parameters={
                "type": "object",
                "properties": {
                    "query": {"type": "string", "description": "Filename text to search for."},
                    "root": {"type": "string", "description": "Directory to search in."},
                    "max_results": {"type": "integer", "description": "Maximum matches."},
                },
                "required": ["query"],
            },
            handler=search_files,
            risk=RiskLevel.LOW,
            category="files",
        )
    )
    registry.register(
        Tool(
            name="open_folder",
            description="Open a folder in Windows File Explorer (or OS file manager).",
            parameters={
                "type": "object",
                "properties": {"path": {"type": "string", "description": "Folder path or shortcut."}},
                "required": ["path"],
            },
            handler=open_folder,
            risk=RiskLevel.LOW,
            category="files",
        )
    )
    registry.register(
        Tool(
            name="open_file",
            description="Open a file with its default desktop application.",
            parameters={
                "type": "object",
                "properties": {"path": {"type": "string", "description": "File path."}},
                "required": ["path"],
            },
            handler=open_file,
            risk=RiskLevel.LOW,
            category="files",
        )
    )
    registry.register(
        Tool(
            name="read_file",
            description="Read text content from a file.",
            parameters={
                "type": "object",
                "properties": {
                    "path": {"type": "string", "description": "File path."},
                    "max_chars": {"type": "integer", "description": "Max characters to read."},
                },
                "required": ["path"],
            },
            handler=read_file,
            risk=RiskLevel.LOW,
            category="files",
        )
    )
    registry.register(
        Tool(
            name="write_file",
            description="Create, overwrite, or append text to a file.",
            parameters={
                "type": "object",
                "properties": {
                    "path": {"type": "string", "description": "File path."},
                    "content": {"type": "string", "description": "Text to write."},
                    "append": {"type": "boolean", "description": "Append instead of overwrite."},
                },
                "required": ["path", "content"],
            },
            handler=write_file,
            risk=RiskLevel.MEDIUM,
            category="files",
        )
    )
    registry.register(
        Tool(
            name="edit_file",
            description="Replace specific text inside an existing file.",
            parameters={
                "type": "object",
                "properties": {
                    "path": {"type": "string", "description": "File path."},
                    "old_text": {"type": "string", "description": "Exact existing text to replace."},
                    "new_text": {"type": "string", "description": "Replacement text."},
                    "replace_all": {"type": "boolean", "description": "Replace all occurrences."},
                },
                "required": ["path", "old_text", "new_text"],
            },
            handler=edit_file,
            risk=RiskLevel.MEDIUM,
            category="files",
        )
    )
    registry.register(
        Tool(
            name="copy_or_move_file",
            description="Copy or move a file or folder to a destination path.",
            parameters={
                "type": "object",
                "properties": {
                    "source": {"type": "string", "description": "Source path."},
                    "destination": {"type": "string", "description": "Destination path."},
                    "move": {"type": "boolean", "description": "True to move, false to copy."},
                },
                "required": ["source", "destination"],
            },
            handler=copy_or_move_file,
            risk=RiskLevel.MEDIUM,
            category="files",
        )
    )
    registry.register(
        Tool(
            name="delete_path",
            description="Permanently delete a file or folder. Requires user confirmation.",
            parameters={
                "type": "object",
                "properties": {"path": {"type": "string", "description": "Path to delete."}},
                "required": ["path"],
            },
            handler=delete_path,
            risk=RiskLevel.HIGH,
            category="files",
        )
    )
