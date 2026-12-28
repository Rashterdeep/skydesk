"""Website builder tools for generating, editing, and previewing web projects."""

from __future__ import annotations

import functools
import http.server
import re
import socket
import threading
from pathlib import Path
from typing import Any

from skydesk.agent.registry import Tool, ToolRegistry
from skydesk.config import Settings
from skydesk.platform_utils import open_url
from skydesk.safety import RiskLevel

_ACTIVE_SERVERS: dict[str, tuple[http.server.ThreadingHTTPServer, int]] = {}


def _slugify(name: str) -> str:
    slug = re.sub(r"[^a-zA-Z0-9_-]+", "-", name.strip().lower()).strip("-")
    return slug or "my-website"


def _safe_project_path(projects_root: Path, project_name: str, relative_file: str = "") -> Path:
    root = projects_root.expanduser().resolve()
    project_dir = (root / _slugify(project_name)).resolve()
    if root not in project_dir.parents and project_dir != root:
        raise ValueError("Invalid project name.")
    if not relative_file:
        return project_dir
    target = (project_dir / relative_file).resolve()
    if project_dir not in target.parents and target != project_dir:
        raise ValueError("Path traversal outside project directory is not allowed.")
    return target


def _render_template(title: str, subtitle: str, template: str) -> tuple[str, str, str]:
    safe_title = title.strip() or "SkyDesk Site"
    safe_sub = subtitle.strip() or "Built effortlessly with voice commands using SkyDesk."
    accent = {
        "portfolio": "#6366f1",
        "saas": "#0ea5e9",
        "blog": "#10b981",
        "landing": "#8b5cf6",
    }.get(template.lower(), "#6366f1")

    html = f"""<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>{safe_title}</title>
  <link rel="stylesheet" href="styles.css" />
</head>
<body>
  <header class="nav">
    <div class="brand">{safe_title}</div>
    <nav>
      <a href="#features">Features</a>
      <a href="#about">About</a>
      <a href="#contact" class="btn-sm">Get Started</a>
    </nav>
  </header>

  <main>
    <section class="hero">
      <span class="badge">{template.title()} Template</span>
      <h1>{safe_title}</h1>
      <p>{safe_sub}</p>
      <div class="actions">
        <button id="ctaBtn" class="btn-primary">Explore Now</button>
        <a href="#features" class="btn-secondary">Learn More</a>
      </div>
    </section>

    <section id="features" class="grid">
      <article class="card">
        <h3>Fast &amp; Responsive</h3>
        <p>Clean layout that adapts seamlessly across desktop, tablet, and Android devices.</p>
      </article>
      <article class="card">
        <h3>Easy to Customize</h3>
        <p>Just ask SkyDesk to update colors, sections, copy, or add new pages anytime.</p>
      </article>
      <article class="card">
        <h3>Open &amp; Lightweight</h3>
        <p>Zero bloat—standard HTML, CSS, and JavaScript ready to host anywhere.</p>
      </article>
    </section>

    <section id="about" class="about">
      <h2>About</h2>
      <p>This website was scaffolded by SkyDesk. Edit <code>index.html</code>, <code>styles.css</code>, or <code>script.js</code> directly or by voice.</p>
    </section>
  </main>

  <footer id="contact">
    <p>&copy; {safe_title} &middot; Generated with SkyDesk</p>
  </footer>
  <script src="script.js"></script>
</body>
</html>
"""

    css = f""":root {{
  --bg: #0b1020;
  --surface: #131b31;
  --text: #e5ecff;
  --muted: #9aa7c7;
  --accent: {accent};
  --border: rgba(255, 255, 255, 0.1);
}}

* {{ box-sizing: border-box; margin: 0; padding: 0; }}
body {{
  font-family: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
  background: radial-gradient(circle at top, #182342 0%, var(--bg) 55%);
  color: var(--text);
  line-height: 1.6;
  min-height: 100vh;
}}
.nav {{
  max-width: 1080px;
  margin: 0 auto;
  padding: 1.25rem 1.5rem;
  display: flex;
  justify-content: space-between;
  align-items: center;
}}
.brand {{ font-weight: 700; font-size: 1.2rem; }}
.nav nav {{ display: flex; gap: 1.25rem; align-items: center; }}
.nav a {{ color: var(--muted); text-decoration: none; font-size: 0.95rem; }}
.nav a:hover {{ color: var(--text); }}
.btn-sm {{
  background: var(--accent);
  color: #fff !important;
  padding: 0.45rem 0.9rem;
  border-radius: 999px;
}}
main {{ max-width: 1080px; margin: 0 auto; padding: 2rem 1.5rem 4rem; }}
.hero {{ text-align: center; padding: 4rem 1rem 3.5rem; }}
.badge {{
  display: inline-block;
  border: 1px solid var(--border);
  background: rgba(255,255,255,0.05);
  color: var(--muted);
  font-size: 0.8rem;
  padding: 0.25rem 0.75rem;
  border-radius: 999px;
  margin-bottom: 1rem;
}}
.hero h1 {{ font-size: clamp(2.2rem, 5vw, 3.6rem); line-height: 1.15; margin-bottom: 1rem; }}
.hero p {{ color: var(--muted); max-width: 620px; margin: 0 auto 2rem; font-size: 1.1rem; }}
.actions {{ display: flex; gap: 0.85rem; justify-content: center; flex-wrap: wrap; }}
.btn-primary, .btn-secondary {{
  padding: 0.75rem 1.4rem;
  border-radius: 10px;
  font-weight: 600;
  cursor: pointer;
  text-decoration: none;
  border: 1px solid transparent;
}}
.btn-primary {{ background: var(--accent); color: #fff; }}
.btn-secondary {{ border-color: var(--border); color: var(--text); }}
.grid {{
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(240px, 1fr));
  gap: 1.25rem;
  margin-top: 1rem;
}}
.card {{
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: 16px;
  padding: 1.5rem;
}}
.card h3 {{ margin-bottom: 0.5rem; }}
.card p {{ color: var(--muted); font-size: 0.95rem; }}
.about {{
  margin-top: 3.5rem;
  background: rgba(255,255,255,0.03);
  border: 1px solid var(--border);
  border-radius: 16px;
  padding: 2rem;
}}
.about p {{ color: var(--muted); margin-top: 0.5rem; }}
footer {{ text-align: center; padding: 2rem 1rem; color: var(--muted); font-size: 0.9rem; }}
"""

    js = """document.getElementById("ctaBtn")?.addEventListener("click", () => {
  document.getElementById("features")?.scrollIntoView({ behavior: "smooth" });
});
"""
    return html, css, js


def _find_free_port() -> int:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        s.bind(("127.0.0.1", 0))
        return int(s.getsockname()[1])


def register_web_builder_tools(registry: ToolRegistry, settings: Settings) -> None:
    def create_website_project(
        name: str,
        title: str = "",
        subtitle: str = "",
        template: str = "landing",
    ) -> dict[str, Any]:
        project_dir = _safe_project_path(Path(settings.projects_dir), name)
        project_dir.mkdir(parents=True, exist_ok=True)
        html, css, js = _render_template(title or name, subtitle, template)
        (project_dir / "index.html").write_text(html, encoding="utf-8")
        (project_dir / "styles.css").write_text(css, encoding="utf-8")
        (project_dir / "script.js").write_text(js, encoding="utf-8")
        (project_dir / "README.md").write_text(
            f"# {title or name}\n\nGenerated by SkyDesk using the `{template}` template.\n",
            encoding="utf-8",
        )
        return {
            "ok": True,
            "project": project_dir.name,
            "path": str(project_dir),
            "files": ["index.html", "styles.css", "script.js", "README.md"],
        }

    def write_project_file(
        project_name: str,
        relative_path: str,
        content: str,
    ) -> dict[str, Any]:
        target = _safe_project_path(Path(settings.projects_dir), project_name, relative_path)
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_text(content, encoding="utf-8")
        return {
            "ok": True,
            "project": _slugify(project_name),
            "file": str(target),
            "bytes_written": len(content.encode("utf-8")),
        }

    def list_website_projects() -> dict[str, Any]:
        root = Path(settings.projects_dir).expanduser().resolve()
        if not root.exists():
            return {"ok": True, "root": str(root), "projects": []}
        projects = sorted(p.name for p in root.iterdir() if p.is_dir())
        return {"ok": True, "root": str(root), "projects": projects}

    def preview_website_project(project_name: str, open_browser: bool = True) -> dict[str, Any]:
        project_dir = _safe_project_path(Path(settings.projects_dir), project_name)
        if not project_dir.exists():
            return {"ok": False, "error": f"Project not found: {project_dir}"}

        key = str(project_dir)
        if key in _ACTIVE_SERVERS:
            _, port = _ACTIVE_SERVERS[key]
        else:
            port = _find_free_port()
            handler = functools.partial(
                http.server.SimpleHTTPRequestHandler,
                directory=str(project_dir),
            )
            server = http.server.ThreadingHTTPServer(("127.0.0.1", port), handler)
            thread = threading.Thread(target=server.serve_forever, daemon=True)
            thread.start()
            _ACTIVE_SERVERS[key] = (server, port)

        url = f"http://127.0.0.1:{port}/"
        if open_browser:
            open_url(url)
        return {"ok": True, "project": project_dir.name, "url": url}

    registry.register(
        Tool(
            name="create_website_project",
            description="Scaffold a responsive multi-file website project (HTML/CSS/JS).",
            parameters={
                "type": "object",
                "properties": {
                    "name": {"type": "string", "description": "Project folder name."},
                    "title": {"type": "string", "description": "Website headline/title."},
                    "subtitle": {"type": "string", "description": "Hero subtitle/description."},
                    "template": {
                        "type": "string",
                        "enum": ["landing", "portfolio", "saas", "blog"],
                        "description": "Starter layout theme.",
                    },
                },
                "required": ["name"],
            },
            handler=create_website_project,
            risk=RiskLevel.MEDIUM,
            category="web_builder",
        )
    )
    registry.register(
        Tool(
            name="write_project_file",
            description="Create or update a file inside a SkyDesk website project (e.g., index.html, styles.css, script.js).",
            parameters={
                "type": "object",
                "properties": {
                    "project_name": {"type": "string", "description": "Project folder name."},
                    "relative_path": {"type": "string", "description": "File path relative to project root."},
                    "content": {"type": "string", "description": "Full file content."},
                },
                "required": ["project_name", "relative_path", "content"],
            },
            handler=write_project_file,
            risk=RiskLevel.MEDIUM,
            category="web_builder",
        )
    )
    registry.register(
        Tool(
            name="list_website_projects",
            description="List generated website projects in the SkyDesk projects folder.",
            parameters={"type": "object", "properties": {}},
            handler=list_website_projects,
            risk=RiskLevel.LOW,
            category="web_builder",
        )
    )
    registry.register(
        Tool(
            name="preview_website_project",
            description="Serve a website project locally and open it in the browser.",
            parameters={
                "type": "object",
                "properties": {
                    "project_name": {"type": "string", "description": "Project folder name."},
                    "open_browser": {"type": "boolean", "description": "Automatically open browser."},
                },
                "required": ["project_name"],
            },
            handler=preview_website_project,
            risk=RiskLevel.LOW,
            category="web_builder",
        )
    )
