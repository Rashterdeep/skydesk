"use strict";

const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("overlayApi", {
  onTargets: (cb) => ipcRenderer.on("overlay:targets", (_evt, items) => cb(items)),
});
