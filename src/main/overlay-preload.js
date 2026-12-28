"use strict";

const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("overlayApi", {
  onTargets: (cb) => ipcRenderer.on("overlay:targets", (_evt, items) => cb(items)),
  onCursor: (cb) => ipcRenderer.on("overlay:cursor", (_evt, data) => cb(data)),
  onClear: (cb) => ipcRenderer.on("overlay:clear", () => cb()),
});
