"use strict";

const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("skydesk", {
  // Live session lifecycle
  startLive: () => ipcRenderer.invoke("live:start"),
  stopLive: () => ipcRenderer.invoke("live:stop"),
  sendAudio: (base64Pcm16k) => ipcRenderer.send("live:audio", base64Pcm16k),
  sendVideo: (base64Jpeg) => ipcRenderer.send("live:video", base64Jpeg),
  sendText: (text) => ipcRenderer.invoke("live:text", text),
  captureScreenFrame: () => ipcRenderer.invoke("screen:frame"),
  takeScreenshot: () => ipcRenderer.invoke("screen:save"),

  // Approval card responses
  replyApproval: (id, approved) => ipcRenderer.send("approval:reply", { id, approved }),

  // Windows & UI
  setExpanded: (expanded) => ipcRenderer.send("ui:setExpanded", Boolean(expanded)),
  openSettings: () => ipcRenderer.send("ui:openSettings"),
  hideHud: () => ipcRenderer.send("ui:hideHud"),
  quitApp: () => ipcRenderer.send("ui:quit"),

  // Settings
  getSettings: () => ipcRenderer.invoke("settings:get"),
  saveSettings: (patch) => ipcRenderer.invoke("settings:save", patch),
  testGeminiKey: (apiKey, model) => ipcRenderer.invoke("settings:testKey", { apiKey, model }),
  logDebug: (msg) => ipcRenderer.send("debug:log", String(msg || "")),

  // Events from main process
  onEvent: (callback) => {
    const handler = (_event, payload) => callback(payload);
    ipcRenderer.on("skydesk:event", handler);
    return () => ipcRenderer.removeListener("skydesk:event", handler);
  },
});
