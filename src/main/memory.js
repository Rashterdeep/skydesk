"use strict";

// Local persistent memory for user preferences, saved voice routines, and recent conversation search.
const fs = require("node:fs");
const path = require("node:path");

class MemoryStore {
  constructor(userDataDir) {
    this.filePath = path.join(userDataDir, "memory.json");
    this.data = this._load();
  }

  _default() {
    return { preferences: {}, routines: {}, history: [] };
  }

  _load() {
    try {
      if (fs.existsSync(this.filePath)) {
        const parsed = JSON.parse(fs.readFileSync(this.filePath, "utf8"));
        return {
          preferences: parsed.preferences && typeof parsed.preferences === "object" ? parsed.preferences : {},
          routines: parsed.routines && typeof parsed.routines === "object" ? parsed.routines : {},
          history: Array.isArray(parsed.history) ? parsed.history.slice(-24) : [],
        };
      }
    } catch {
      // Ignore corrupt memory file.
    }
    return this._default();
  }

  _save() {
    try {
      fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
      fs.writeFileSync(this.filePath, JSON.stringify(this.data, null, 2), "utf8");
    } catch {
      // Ignore write failure.
    }
  }

  setPreference(key, value) {
    const k = String(key || "").trim().toLowerCase();
    const v = String(value || "").trim();
    if (!k || !v) throw new Error("Preference key and value are required.");
    this.data.preferences[k] = v;
    this._save();
    return { ok: true, key: k, value: v };
  }

  getPreference(key) {
    const k = String(key || "").trim().toLowerCase();
    const val = this.data.preferences[k];
    return val !== undefined ? { ok: true, key: k, value: val } : { ok: false, error: `Nothing remembered for "${key}".` };
  }

  forgetPreference(key) {
    const k = String(key || "").trim().toLowerCase();
    const existed = k in this.data.preferences;
    delete this.data.preferences[k];
    this._save();
    return { ok: existed, key: k };
  }

  saveRoutine(name, command) {
    const n = String(name || "").trim();
    const cmd = String(command || "").trim();
    if (!n || !cmd) throw new Error("Routine name and command are required.");
    this.data.routines[n.toLowerCase()] = { name: n, command: cmd, updatedAt: Date.now() };
    this._save();
    return { ok: true, name: n, command: cmd };
  }

  getRoutine(name) {
    const key = String(name || "").trim().toLowerCase();
    return this.data.routines[key] || null;
  }

  listRoutines() {
    return Object.values(this.data.routines).map((r) => ({ name: r.name, command: r.command }));
  }

  deleteRoutine(name) {
    const key = String(name || "").trim().toLowerCase();
    const existed = key in this.data.routines;
    delete this.data.routines[key];
    this._save();
    return { ok: existed, name };
  }

  recordHistory(role, text) {
    const clean = String(text || "").trim();
    if (!clean) return;
    this.data.history.push({ role, text: clean.slice(0, 400), ts: Date.now() });
    if (this.data.history.length > 24) this.data.history = this.data.history.slice(-24);
    this._save();
  }

  searchHistory(query) {
    const q = String(query || "").trim().toLowerCase();
    if (!q) return this.data.history.slice(-8);
    return this.data.history.filter((item) => item.text.toLowerCase().includes(q)).slice(-8);
  }

  formatForPrompt() {
    const prefs = Object.entries(this.data.preferences);
    const routines = this.listRoutines();
    const lines = [];
    if (prefs.length) {
      lines.push("Saved user preferences: " + prefs.map(([k, v]) => `${k}=${v}`).join(", "));
    }
    if (routines.length) {
      lines.push("Saved routines: " + routines.map((r) => `"${r.name}" -> ${r.command}`).join("; "));
    }
    return lines.join("\n");
  }

  clearAll() {
    this.data = this._default();
    this._save();
    return { ok: true };
  }
}

module.exports = { MemoryStore };
