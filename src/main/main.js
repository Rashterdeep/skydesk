"use strict";

const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const {
  app,
  BrowserWindow,
  Menu,
  Notification,
  Tray,
  desktopCapturer,
  globalShortcut,
  ipcMain,
  nativeImage,
  safeStorage,
  screen,
} = require("electron");

const { runFallbackChatTurn } = require("./fallback-agent");
const { GeminiLiveClient } = require("./gemini-live");
const { parseLocalCommand } = require("./local-commands");
const { MemoryStore } = require("./memory");
const { buildSystemInstruction } = require("./prompts");
const { ReminderScheduler } = require("./scheduler");
const { SettingsStore } = require("./settings");
const { FUNCTION_DECLARATIONS, createToolDispatcher } = require("./tools");
const { WakeWordWatcher } = require("./wake-word");

const ICON_PATH = path.join(__dirname, "..", "..", "assets", "icon.png");

let settingsStore = null;
let memoryStore = null;
let scheduler = null;
let lastResumeHandle = null;
let hudWindow = null;
let settingsWindow = null;
let overlayWindow = null;
let overlayHideTimer = null;
let tray = null;
let liveClient = null;
let wakeWatcher = null;
let isQuitting = false;
let approvalCounter = 0;
let reconnectTimer = null;
const pendingApprovals = new Map();

function emitToHud(payload) {
  if (hudWindow && !hudWindow.isDestroyed()) {
    hudWindow.webContents.send("skydesk:event", payload);
  }
}

const PILL_WIDTH = 540;
const PILL_HEIGHT = 78;
const DRAWER_HEIGHT = 450;

function ensureOverlayWindow() {
  const primary = screen.getPrimaryDisplay().bounds;
  if (!overlayWindow || overlayWindow.isDestroyed()) {
    overlayWindow = new BrowserWindow({
      x: primary.x,
      y: primary.y,
      width: primary.width,
      height: primary.height,
      transparent: true,
      frame: false,
      alwaysOnTop: true,
      skipTaskbar: true,
      focusable: false,
      hasShadow: false,
      webPreferences: {
        preload: path.join(__dirname, "overlay-preload.js"),
        contextIsolation: true,
        nodeIntegration: false,
      },
    });
    overlayWindow.setIgnoreMouseEvents(true);
    overlayWindow.loadFile(path.join(__dirname, "..", "renderer", "overlay.html"));
    return new Promise((resolve) => {
      overlayWindow.webContents.once("did-finish-load", () => resolve(overlayWindow));
    });
  }
  overlayWindow.setBounds(primary);
  overlayWindow.showInactive();
  return Promise.resolve(overlayWindow);
}

function scheduleOverlayClear(ms = 3200) {
  if (overlayHideTimer) clearTimeout(overlayHideTimer);
  overlayHideTimer = setTimeout(() => {
    if (overlayWindow && !overlayWindow.isDestroyed()) {
      overlayWindow.webContents.send("overlay:clear");
      setTimeout(() => {
        if (overlayWindow && !overlayWindow.isDestroyed()) overlayWindow.hide();
      }, 220);
    }
  }, ms);
}

function showTargetOverlay(elements = []) {
  if (!elements || elements.length === 0) return;
  ensureOverlayWindow().then((win) => {
    win?.webContents.send("overlay:targets", elements);
    scheduleOverlayClear(5000);
  });
}

function showCursorOverlay(cursorData) {
  if (!cursorData) return;
  ensureOverlayWindow().then((win) => {
    win?.webContents.send("overlay:cursor", cursorData);
    scheduleOverlayClear(cursorData.click ? 1800 : 2800);
  });
}

function registerEscapeStop(active) {
  try {
    if (active) {
      globalShortcut.register("Escape", () => {
        stopLiveSession();
        emitToHud({ type: "notice", text: "Stopped (Esc)." });
      });
    } else {
      globalShortcut.unregister("Escape");
    }
  } catch {
    // Ignore shortcut registration races.
  }
}

function requestApproval(toolName, args) {
  return new Promise((resolve) => {
    const id = ++approvalCounter;
    const timer = setTimeout(() => {
      pendingApprovals.delete(id);
      resolve(false);
    }, 45000);
    pendingApprovals.set(id, (approved) => {
      clearTimeout(timer);
      resolve(Boolean(approved));
    });
    if (hudWindow && !hudWindow.isDestroyed()) {
      hudWindow.show();
      hudWindow.focus();
    }
    emitToHud({ type: "approval", id, tool: toolName, args });
  });
}

async function captureScreenJpegBase64(width = 1280, height = 720, quality = 65) {
  const sources = await desktopCapturer.getSources({
    types: ["screen"],
    thumbnailSize: { width, height },
  });
  if (!sources.length) return null;
  const img = sources[0].thumbnail;
  if (img.isEmpty()) return null;
  return img.toJPEG(quality).toString("base64");
}

async function saveScreenshotPng() {
  const sources = await desktopCapturer.getSources({
    types: ["screen"],
    thumbnailSize: { width: 1920, height: 1080 },
  });
  if (!sources.length) return { ok: false, error: "No screen source found." };
  const dir = path.join(os.homedir(), "Pictures", "SkyDesk");
  fs.mkdirSync(dir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
  const outPath = path.join(dir, `SkyDesk_${stamp}.png`);
  fs.writeFileSync(outPath, sources[0].thumbnail.toPNG());
  return { ok: true, path: outPath };
}

const toolDispatcher = () =>
  createToolDispatcher({
    settingsStore,
    memoryStore,
    scheduler,
    requestApproval,
    captureScreenshot: saveScreenshotPng,
    onShowOverlay: showTargetOverlay,
    onCursor: showCursorOverlay,
    onSettingsUpdated: (updated) => emitToHud({ type: "settingsUpdated", settings: updated }),
  });

function stopLiveSession(clearResume = true, emitInactive = true) {
  if (reconnectTimer) {
    clearTimeout(reconnectTimer);
    reconnectTimer = null;
  }
  if (clearResume) lastResumeHandle = null;
  registerEscapeStop(false);
  if (liveClient) {
    liveClient.disconnect();
    liveClient = null;
  }
  if (emitInactive) {
    emitToHud({ type: "session", active: false });
    emitToHud({ type: "state", state: "idle" });
  }
}

function debugLog(line) {
  try {
    const dir = app.getPath("userData");
    fs.mkdirSync(dir, { recursive: true });
    fs.appendFileSync(path.join(dir, "debug.log"), `${new Date().toISOString()} | ${line}\n`, "utf8");
  } catch {
    // Ignore log errors.
  }
}

function startLiveSession(useResumeHandle = false) {
  const apiKey = settingsStore.getGeminiApiKey();
  if (!apiKey) {
    debugLog("startLiveSession: missing API key");
    emitToHud({
      type: "error",
      text: "Gemini API key missing — open Settings to add your key (local commands + fallback API still work!).",
    });
    return { ok: false, error: "missing_key" };
  }

  // Keep mic alive during startup/restart: do NOT emit session:false here.
  stopLiveSession(!useResumeHandle, false);
  const s = settingsStore.data;
  const memSummary = memoryStore ? memoryStore.formatForPrompt() : "";
  debugLog(`startLiveSession: model=${s.geminiModel} voice=${s.voiceName} resume=${useResumeHandle}`);
  const client = new GeminiLiveClient({
    apiKey,
    model: s.geminiModel || "gemini-live-1",
    voiceName: s.voiceName || "Puck",
    systemInstruction: buildSystemInstruction(s, memSummary),
    functionDeclarations: FUNCTION_DECLARATIONS,
    onToolCall: toolDispatcher(),
    captureAfterTool: () => captureScreenJpegBase64(960, 540, 55),
    resumeHandle: useResumeHandle ? lastResumeHandle : null,
  });

  client.on("resumeHandle", (h) => {
    lastResumeHandle = h;
  });
  client.on("state", (state) => emitToHud({ type: "state", state }));
  client.on("ready", () => {
    debugLog("Live session READY");
    registerEscapeStop(true);
    emitToHud({ type: "session", active: true });
    emitToHud({ type: "notice", text: `Live connected (${s.geminiModel}) — bolna shuru karein sir!` });
  });
  client.on("inputTranscript", (text) => {
    memoryStore?.recordHistory("user", text);
    emitToHud({ type: "inputTranscript", text });
  });
  client.on("outputTranscript", (text) => {
    memoryStore?.recordHistory("assistant", text);
    emitToHud({ type: "outputTranscript", text });
  });
  client.on("audio", (chunk) => emitToHud({ type: "audio", data: chunk.data, mimeType: chunk.mimeType }));
  client.on("interrupted", () => emitToHud({ type: "interrupted" }));
  client.on("turnComplete", () => emitToHud({ type: "turnComplete" }));
  client.on("toolStart", (info) => {
    debugLog(`toolStart: ${info.name} ${JSON.stringify(info.args)}`);
    emitToHud({ type: "toolStart", ...info });
  });
  client.on("toolDone", (info) => {
    debugLog(`toolDone: ${info.name} ok=${info.result?.ok} err=${info.result?.error || ""}`);
    emitToHud({ type: "toolDone", ...info });
  });
  client.on("goAway", () => {
    debugLog("Live goAway received — resuming session with handle");
    emitToHud({ type: "notice", text: "Session refreshing — resuming smoothly…" });
    if (reconnectTimer) clearTimeout(reconnectTimer);
    reconnectTimer = setTimeout(() => {
      if (liveClient === client && !client.closedByUser) {
        startLiveSession(true);
        emitToHud({ type: "wakeAutoStart" });
      }
    }, 500);
  });
  client.on("error", (err) => {
    debugLog(`Live ERROR: ${err.message || String(err)}`);
    emitToHud({ type: "error", text: `Gemini Live error: ${err.message || String(err)}` });
  });
  client.on("close", ({ code, reason, closedByUser }) => {
    debugLog(`Live CLOSE: code=${code} reason=${reason} byUser=${closedByUser}`);
    if (liveClient === client) {
      liveClient = null;
      registerEscapeStop(false);
      emitToHud({ type: "session", active: false });
      if (!closedByUser && code && code !== 1000) {
        emitToHud({
          type: "error",
          text: `Live closed (code ${code}): ${reason || "Check API key or model name in Settings."}`,
        });
      }
    }
  });

  liveClient = client;
  client.connect();
  return { ok: true };
}

let hudExpanded = false;

function positionHud(expanded = hudExpanded) {
  if (!hudWindow || hudWindow.isDestroyed()) return;
  const wa = screen.getPrimaryDisplay().workArea;
  const targetH = expanded ? DRAWER_HEIGHT : PILL_HEIGHT;
  const x = Math.round(wa.x + (wa.width - PILL_WIDTH) / 2);
  const y = Math.round(wa.y + wa.height - targetH - 22);
  hudWindow.setBounds({ x, y, width: PILL_WIDTH, height: targetH }, false);
}

function createHudWindow() {
  const wa = screen.getPrimaryDisplay().workArea;
  hudWindow = new BrowserWindow({
    x: Math.round(wa.x + (wa.width - PILL_WIDTH) / 2),
    y: Math.round(wa.y + wa.height - PILL_HEIGHT - 22),
    width: PILL_WIDTH,
    height: PILL_HEIGHT,
    frame: false,
    transparent: true,
    resizable: false,
    alwaysOnTop: true,
    skipTaskbar: true,
    hasShadow: false,
    icon: ICON_PATH,
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  hudWindow.loadFile(path.join(__dirname, "..", "renderer", "index.html"));
  hudWindow.once("ready-to-show", () => positionHud(false));

  hudWindow.on("close", (event) => {
    if (!isQuitting) {
      event.preventDefault();
      hudWindow.hide();
    }
  });
}

function openSettingsWindow() {
  if (settingsWindow && !settingsWindow.isDestroyed()) {
    settingsWindow.show();
    settingsWindow.focus();
    return;
  }
  settingsWindow = new BrowserWindow({
    width: 560,
    height: 700,
    minWidth: 480,
    minHeight: 560,
    title: "SkyDesk Settings",
    backgroundColor: "#0b1120",
    autoHideMenuBar: true,
    icon: ICON_PATH,
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  settingsWindow.loadFile(path.join(__dirname, "..", "renderer", "settings.html"));
  settingsWindow.on("closed", () => {
    settingsWindow = null;
  });
}

function createTray() {
  const icon = nativeImage.createFromPath(ICON_PATH).resize({ width: 16, height: 16 });
  tray = new Tray(icon);
  tray.setToolTip("SkyDesk — Gemini Live Voice AI");
  const menu = Menu.buildFromTemplate([
    { label: "Show / Hide SkyDesk (Ctrl+Space)", click: () => toggleHud() },
    { label: "Start Live Voice", click: () => { hudWindow?.show(); startLiveSession(); } },
    { label: "Stop Live Voice (Esc)", click: () => stopLiveSession() },
    { type: "separator" },
    { label: "Settings", click: () => openSettingsWindow() },
    { type: "separator" },
    { label: "Quit SkyDesk", click: () => { isQuitting = true; app.quit(); } },
  ]);
  tray.setContextMenu(menu);
  tray.on("click", () => toggleHud());
}

function toggleHud() {
  if (!hudWindow) return;
  if (hudWindow.isVisible() && hudWindow.isFocused()) {
    hudWindow.hide();
  } else {
    positionHud(hudExpanded);
    hudWindow.show();
    hudWindow.focus();
    emitToHud({ type: "focusInput" });
  }
}

function syncWakeWord() {
  if (wakeWatcher) {
    wakeWatcher.stop();
    wakeWatcher = null;
  }
  if (!settingsStore.data.wakeWordEnabled) return;
  wakeWatcher = new WakeWordWatcher(
    settingsStore.data.wakePhrase || "hey sky",
    () => {
      if (hudWindow && !hudWindow.isDestroyed()) {
        hudWindow.show();
        hudWindow.focus();
      }
      if (!liveClient) {
        startLiveSession();
        emitToHud({ type: "wakeAutoStart" });
      }
    },
    (status) => emitToHud({ type: status.ok ? "notice" : "error", text: status.message })
  );
  wakeWatcher.start();
}

function registerToggleShortcut() {
  globalShortcut.unregisterAll();
  const combo = settingsStore.data.toggleHotkey || "CommandOrControl+Space";
  try {
    globalShortcut.register(combo, () => toggleHud());
  } catch {
    try {
      globalShortcut.register("CommandOrControl+Alt+Space", () => toggleHud());
    } catch {
      // Ignore.
    }
  }
}

function wireIpc() {
  let audioChunksReceived = 0;
  let audioChunksSent = 0;
  ipcMain.handle("live:start", () => {
    audioChunksReceived = 0;
    audioChunksSent = 0;
    return startLiveSession();
  });
  ipcMain.handle("live:stop", () => {
    stopLiveSession();
    return { ok: true };
  });
  ipcMain.on("debug:log", (_evt, msg) => {
    debugLog(`[HUD] ${String(msg || "").slice(0, 300)}`);
  });
  ipcMain.on("live:audio", (_evt, base64Pcm16k) => {
    audioChunksReceived++;
    const sent = liveClient ? liveClient.sendAudioChunk(base64Pcm16k) : false;
    if (sent) audioChunksSent++;
    if (audioChunksReceived === 1 || audioChunksSent === 1 || audioChunksReceived % 50 === 0) {
      debugLog(
        `live:audio recv=${audioChunksReceived} sent=${audioChunksSent} bytes=${Math.floor((base64Pcm16k?.length || 0) * 0.75)} liveReady=${Boolean(liveClient?.ready)}`
      );
    }
  });
  ipcMain.on("live:video", (_evt, base64Jpeg) => {
    liveClient?.sendVideoFrame(base64Jpeg);
  });
  ipcMain.handle("live:text", async (_evt, text) => {
    const clean = String(text || "").trim();
    if (!clean) return { ok: false };

    // 1. Instant zero-key local command & saved routine execution (<100ms).
    const local = parseLocalCommand(clean, memoryStore);
    if (local && !liveClient) {
      const exec = toolDispatcher();
      emitToHud({ type: "inputTranscript", text: clean });
      emitToHud({ type: "toolStart", name: local.tool, args: local.args });
      const res = await exec(local.tool, local.args);
      emitToHud({ type: "toolDone", name: local.tool, result: res });
      emitToHud({
        type: "outputTranscript",
        text: res.ok ? (res.message || local.reply) : `Error: ${res.error}`,
      });
      return { ok: res.ok, local: true, result: res };
    }

    // 2. Active Gemini Live session (attach fresh screen snapshot for ordered turn!).
    if (liveClient && liveClient.ready) {
      emitToHud({ type: "inputTranscript", text: clean });
      const snap = await captureScreenJpegBase64(960, 540, 55).catch(() => null);
      liveClient.sendText(clean, snap);
      return { ok: true, live: true };
    }

    // 3. Fallback brain (OpenRouter :free / OpenAI / DeepSeek Flash) if configured!
    const fbKey = settingsStore.getFallbackApiKey();
    if (fbKey) {
      emitToHud({ type: "inputTranscript", text: clean });
      emitToHud({ type: "state", state: "thinking" });
      try {
        const res = await runFallbackChatTurn({
          provider: settingsStore.data.fallbackProvider,
          apiKey: fbKey,
          model: settingsStore.data.fallbackModel,
          systemInstruction: buildSystemInstruction(settingsStore.data, memoryStore?.formatForPrompt() || ""),
          userText: clean,
          geminiDeclarations: FUNCTION_DECLARATIONS,
          onToolCall: toolDispatcher(),
        });
        emitToHud({ type: "outputTranscript", text: res.text });
        emitToHud({ type: "state", state: "idle" });
        return { ok: true, fallback: true };
      } catch (err) {
        emitToHud({ type: "error", text: `Fallback error: ${err.message}` });
        emitToHud({ type: "state", state: "error" });
        return { ok: false, error: err.message };
      }
    }

    return {
      ok: false,
      error: "Add a Gemini key (for Live voice) or an OpenRouter :free / DeepSeek / OpenAI fallback key in Settings. Local commands like 'PC khol de' work free!",
    };
  });

  ipcMain.handle("screen:frame", async () => captureScreenJpegBase64());
  ipcMain.handle("screen:save", async () => saveScreenshotPng());

  ipcMain.on("approval:reply", (_evt, { id, approved }) => {
    const fn = pendingApprovals.get(id);
    if (fn) {
      pendingApprovals.delete(id);
      fn(approved);
    }
  });

  ipcMain.on("ui:setExpanded", (_evt, expanded) => {
    hudExpanded = Boolean(expanded);
    positionHud(hudExpanded);
  });
  ipcMain.on("ui:openSettings", () => openSettingsWindow());
  ipcMain.on("ui:hideHud", () => hudWindow?.hide());
  ipcMain.on("ui:quit", () => {
    isQuitting = true;
    app.quit();
  });

  ipcMain.handle("settings:get", () => settingsStore.getPublicSettings());
  ipcMain.handle("settings:save", (_evt, patch) => {
    const updated = settingsStore.update(patch);
    registerToggleShortcut();
    syncWakeWord();
    emitToHud({ type: "settingsUpdated", settings: updated });
    return updated;
  });
  ipcMain.handle("settings:testKey", (_evt, { apiKey, model }) => {
    return new Promise((resolve) => {
      const key = String(apiKey || "").trim() || settingsStore.getGeminiApiKey();
      if (!key) return resolve({ ok: false, message: "No Gemini API key provided." });
      const testClient = new GeminiLiveClient({
        apiKey: key,
        model: model || settingsStore.data.geminiModel || "gemini-live-1",
        voiceName: settingsStore.data.voiceName || "Puck",
        systemInstruction: "Test connection.",
      });
      const timer = setTimeout(() => {
        testClient.disconnect();
        resolve({ ok: false, message: "Timed out connecting to Gemini Live." });
      }, 9000);
      testClient.once("ready", () => {
        clearTimeout(timer);
        testClient.disconnect();
        resolve({ ok: true, message: "Connected to Gemini Live successfully!" });
      });
      testClient.once("error", (err) => {
        clearTimeout(timer);
        testClient.disconnect();
        resolve({ ok: false, message: err.message || "Connection failed." });
      });
      testClient.once("close", ({ code, reason }) => {
        clearTimeout(timer);
        if (code && code !== 1000) {
          resolve({ ok: false, message: `Closed (${code}): ${reason || "Check API key or model."}` });
        }
      });
      try {
        testClient.connect();
      } catch (err) {
        clearTimeout(timer);
        resolve({ ok: false, message: err.message });
      }
    });
  });
}

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on("second-instance", () => {
    if (hudWindow) {
      hudWindow.show();
      hudWindow.focus();
    }
  });

  app.whenReady().then(() => {
    const userData = app.getPath("userData");
    settingsStore = new SettingsStore(userData, safeStorage);
    memoryStore = new MemoryStore(userData);
    scheduler = new ReminderScheduler((evt) => {
      if (evt.type === "research") {
        const body = evt.result?.ok ? evt.result.summary : evt.result?.error || "Research done.";
        emitToHud({ type: "outputTranscript", text: `Research (${evt.topic}): ${body}` });
        if (Notification.isSupported()) {
          new Notification({ title: `SkyDesk Research: ${evt.topic}`, body: body.slice(0, 180) }).show();
        }
      } else {
        emitToHud({ type: "notice", text: `Reminder: ${evt.message}` });
        if (Notification.isSupported()) {
          new Notification({ title: "SkyDesk Reminder", body: evt.message }).show();
        }
      }
      hudWindow?.show();
    });

    const ses = require("electron").session.defaultSession;
    ses.setPermissionCheckHandler((_wc, permission) => {
      return permission === "media" || permission === "audioCapture" || permission === "display-capture";
    });
    ses.setPermissionRequestHandler((_wc, permission, callback) => {
      callback(permission === "media" || permission === "audioCapture" || permission === "display-capture");
    });

    wireIpc();
    createHudWindow();
    createTray();
    registerToggleShortcut();
    syncWakeWord();
  });

  app.on("before-quit", () => {
    isQuitting = true;
    stopLiveSession();
    scheduler?.cancelAll();
    wakeWatcher?.stop();
    if (overlayHideTimer) clearTimeout(overlayHideTimer);
    if (overlayWindow && !overlayWindow.isDestroyed()) overlayWindow.destroy();
    globalShortcut.unregisterAll();
  });

  app.on("window-all-closed", () => {
    if (process.platform !== "darwin" && isQuitting) app.quit();
  });
}
