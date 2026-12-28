"use strict";

const fs = require("node:fs");
const http = require("node:http");
const path = require("node:path");

const activeServers = new Map();

function slugify(name) {
  return String(name || "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, "-")
    .replace(/^-+|-+$/g, "") || "my-website";
}

function safeProjectPath(projectsDir, projectName, relFile = "") {
  const root = path.resolve(projectsDir);
  const projectDir = path.resolve(root, slugify(projectName));
  if (!projectDir.startsWith(root + path.sep) && projectDir !== root) {
    throw new Error("Invalid project name.");
  }
  if (!relFile) return projectDir;
  const target = path.resolve(projectDir, relFile);
  if (!target.startsWith(projectDir + path.sep) && target !== projectDir) {
    throw new Error("Path traversal outside project directory is not allowed.");
  }
  return target;
}

function createWebsiteProject(projectsDir, { name, title = "", subtitle = "", template = "landing" }) {
  const projectDir = safeProjectPath(projectsDir, name);
  fs.mkdirSync(projectDir, { recursive: true });
  const heading = String(title || name).trim();
  const sub = String(subtitle || "Built fast with SkyDesk live voice AI.").trim();
  const accent = { portfolio: "#6366f1", saas: "#0ea5e9", blog: "#10b981", landing: "#8b5cf6" }[template] || "#6366f1";

  const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${heading}</title>
  <link rel="stylesheet" href="styles.css" />
</head>
<body>
  <header class="nav"><div class="brand">${heading}</div><nav><a href="#features">Features</a><a href="#contact" class="btn-sm">Contact</a></nav></header>
  <main>
    <section class="hero">
      <span class="badge">${template.toUpperCase()}</span>
      <h1>${heading}</h1>
      <p>${sub}</p>
      <button id="cta" class="btn-primary">Get Started</button>
    </section>
    <section id="features" class="grid">
      <article class="card"><h3>Fast &amp; Responsive</h3><p>Looks sharp on Windows, Mac, and Android phones.</p></article>
      <article class="card"><h3>Voice Editable</h3><p>Ask SkyDesk anytime to update sections, styles, or copy.</p></article>
      <article class="card"><h3>Clean Code</h3><p>Standard HTML, CSS, and JavaScript ready to host anywhere.</p></article>
    </section>
  </main>
  <footer id="contact">&copy; ${heading} &middot; Built with SkyDesk</footer>
  <script src="script.js"></script>
</body>
</html>`;

  const css = `:root{--bg:#090e1a;--card:#11192d;--text:#eef2ff;--muted:#94a3b8;--accent:${accent}}
*{box-sizing:border-box;margin:0;padding:0}
body{font-family:system-ui,-apple-system,"Segoe UI",sans-serif;background:radial-gradient(circle at top,#172242,var(--bg) 55%);color:var(--text);min-height:100vh}
.nav{max-width:1040px;margin:auto;padding:1.25rem;display:flex;justify-content:space-between;align-items:center}
.brand{font-weight:700;font-size:1.2rem}.nav nav{display:flex;gap:1rem;align-items:center}.nav a{color:var(--muted);text-decoration:none}
.btn-sm{background:var(--accent);color:#fff!important;padding:.4rem .9rem;border-radius:999px}
main{max-width:1040px;margin:auto;padding:2rem 1.25rem}.hero{text-align:center;padding:4rem 1rem}
.badge{display:inline-block;padding:.25rem .7rem;border-radius:999px;background:rgba(255,255,255,.06);color:var(--muted);font-size:.75rem;margin-bottom:1rem}
h1{font-size:clamp(2.2rem,5vw,3.5rem);margin-bottom:1rem}.hero p{color:var(--muted);max-width:580px;margin:0 auto 1.8rem}
.btn-primary{background:var(--accent);color:#fff;border:none;border-radius:10px;padding:.75rem 1.5rem;font-weight:600;cursor:pointer}
.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(240px,1fr));gap:1rem}
.card{background:var(--card);border:1px solid rgba(255,255,255,.08);border-radius:14px;padding:1.4rem}.card p{color:var(--muted);margin-top:.4rem}
footer{text-align:center;padding:2.5rem;color:var(--muted);font-size:.85rem}`;

  const js = `document.getElementById("cta")?.addEventListener("click",()=>document.getElementById("features")?.scrollIntoView({behavior:"smooth"}));`;

  fs.writeFileSync(path.join(projectDir, "index.html"), html, "utf8");
  fs.writeFileSync(path.join(projectDir, "styles.css"), css, "utf8");
  fs.writeFileSync(path.join(projectDir, "script.js"), js, "utf8");
  return { ok: true, project: path.basename(projectDir), path: projectDir, files: ["index.html", "styles.css", "script.js"] };
}

function writeProjectFile(projectsDir, { project_name, relative_path, content }) {
  const target = safeProjectPath(projectsDir, project_name, relative_path);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, String(content || ""), "utf8");
  return { ok: true, file: target };
}

function previewWebsiteProject(projectsDir, projectName) {
  const dir = safeProjectPath(projectsDir, projectName);
  if (!fs.existsSync(dir)) return { ok: false, error: `Project not found: ${dir}` };
  if (activeServers.has(dir)) {
    const existing = activeServers.get(dir);
    return Promise.resolve({ ok: true, url: `http://127.0.0.1:${existing.port}/` });
  }
  const mime = { ".html": "text/html", ".css": "text/css", ".js": "application/javascript", ".json": "application/json", ".png": "image/png", ".svg": "image/svg+xml" };
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      const reqPath = (req.url || "/").split("?")[0];
      const filePath = path.resolve(dir, reqPath === "/" ? "index.html" : reqPath.replace(/^\/+/, ""));
      if (!filePath.startsWith(dir) || !fs.existsSync(filePath)) {
        res.writeHead(404);
        return res.end("Not found");
      }
      res.writeHead(200, { "Content-Type": mime[path.extname(filePath)] || "text/plain" });
      fs.createReadStream(filePath).pipe(res);
    });
    server.listen(0, "127.0.0.1", () => {
      const addr = server.address();
      activeServers.set(dir, { server, port: addr.port });
      resolve({ ok: true, url: `http://127.0.0.1:${addr.port}/` });
    });
  });
}

module.exports = { slugify, safeProjectPath, createWebsiteProject, writeProjectFile, previewWebsiteProject };
