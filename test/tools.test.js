"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { test } = require("node:test");

const { SettingsStore } = require("../src/main/settings");
const desktop = require("../src/main/desktop-win");
const web = require("../src/main/web-builder");
const { createToolDispatcher } = require("../src/main/tools");

test("SettingsStore encrypts Gemini API key with safeStorage", () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "skydesk-cfg-"));
  const fakeSafeStorage = {
    isEncryptionAvailable: () => true,
    encryptString: (s) => Buffer.from(`enc:${s}`),
    decryptString: (b) => b.toString("utf8").replace(/^enc:/, ""),
  };
  const store = new SettingsStore(tmp, fakeSafeStorage);
  store.update({ geminiApiKey: "AIzaSecret123", languageMode: "haryanvi" });
  const raw = JSON.parse(fs.readFileSync(path.join(tmp, "settings.json"), "utf8"));
  assert.equal(raw.plainGeminiKeyFallback, "");
  assert.ok(raw.encryptedGeminiKey.length > 0);
  assert.equal(store.getGeminiApiKey(), "AIzaSecret123");
  assert.equal(store.getPublicSettings().keyEncrypted, true);
  fs.rmSync(tmp, { recursive: true, force: true });
});

test("File CRUD, FFmpeg args, WhatsApp contact resolution, and web traversal guard", () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "skydesk-tools-"));
  const f = path.join(tmp, "notes.txt");
  assert.equal(desktop.writeFile(f, "hello world").ok, true);
  assert.equal(desktop.editFile(f, "world", "sir").ok, true);
  assert.equal(desktop.readFile(f).content, "hello sir");

  const resolved = desktop.resolveContact("rahul", { "Rahul Sharma": "+91 98765-43210" });
  assert.equal(resolved.phone, "919876543210");

  const ff = desktop.buildFfmpegArgs({ action: "resize", inputPath: f, preset: "9:16" });
  assert.ok(ff.args.some((a) => a.includes("1080:1920")));

  const proj = web.createWebsiteProject(tmp, { name: "Alex Dev", template: "portfolio" });
  assert.equal(proj.ok, true);
  assert.ok(fs.existsSync(path.join(proj.path, "index.html")));
  assert.throws(() => web.writeProjectFile(tmp, { project_name: "alex-dev", relative_path: "../../evil.txt", content: "x" }), /traversal/i);

  assert.equal(desktop.deletePath(f).ok, true);
  fs.rmSync(tmp, { recursive: true, force: true });
});

test("Tool dispatcher enforces safety approval gate for high-risk actions", async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "skydesk-safe-"));
  const store = new SettingsStore(tmp);
  const f = path.join(tmp, "keep.txt");
  fs.writeFileSync(f, "important");

  const exec = createToolDispatcher({
    settingsStore: store,
    requestApproval: async () => false,
  });

  const res = await exec("delete_path", { path: f });
  assert.equal(res.ok, false);
  assert.equal(res.cancelled, true);
  assert.equal(fs.existsSync(f), true);

  const shellRes = await exec("run_shell_command", { command: "echo hi" });
  assert.equal(shellRes.ok, false);
  fs.rmSync(tmp, { recursive: true, force: true });
});
