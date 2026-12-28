"""Tests for website builder scaffolding, editing, and path safety."""

from pathlib import Path

import pytest

from skydesk.agent.registry import ToolRegistry
from skydesk.config import Settings
from skydesk.tools.web_builder import register_web_builder_tools


def test_create_edit_and_list_website_project(tmp_path: Path) -> None:
    settings = Settings(projects_dir=str(tmp_path))
    registry = ToolRegistry()
    register_web_builder_tools(registry, settings)

    create = registry.get("create_website_project")
    write = registry.get("write_project_file")
    listing = registry.get("list_website_projects")
    assert create and write and listing

    res = create.handler(name="Alex Portfolio", title="Alex Dev", template="portfolio")
    assert res["ok"] is True
    project_dir = Path(res["path"])
    assert (project_dir / "index.html").exists()
    assert (project_dir / "styles.css").exists()
    assert (project_dir / "script.js").exists()

    upd = write.handler(project_name="alex-portfolio", relative_path="about.html", content="<h1>About</h1>")
    assert upd["ok"] is True
    assert (project_dir / "about.html").read_text(encoding="utf-8") == "<h1>About</h1>"

    projects = listing.handler()
    assert "alex-portfolio" in projects["projects"]


def test_write_project_file_blocks_path_traversal(tmp_path: Path) -> None:
    settings = Settings(projects_dir=str(tmp_path))
    registry = ToolRegistry()
    register_web_builder_tools(registry, settings)
    write = registry.get("write_project_file")
    assert write

    with pytest.raises(ValueError, match="traversal"):
        write.handler(project_name="demo", relative_path="../../escape.txt", content="nope")
