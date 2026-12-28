"use strict";

const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const DEFAULT_SETTINGS = {
  geminiModel: "gemini-live-1",
  voiceName: "Puck",
  languageMode: "hinglish",
  honorific: "sir",
  wakeWordEnabled: false,
  wakePhrase: "hey sky",
  toggleHotkey: "CommandOrControl+Space",
  shareScreenFps: 1,
  autoSendInitialGreeting: false,
  confirmHighRisk: true,
  allowShellCommands: false,
  aiCursorEnabled: true,
  voiceReplyEnabled: true,
  projectsDir: path.join(os.homedir(), "SkyDeskProjects"),
  whatsappContacts: {},
  encryptedGeminiKey: "",
  plainGeminiKeyFallback: "",
  fallbackProvider: "openrouter",
  fallbackModel: "meta-llama/llama-3.3-70b-instruct:free",
  encryptedFallbackKey: "",
  plainFallbackKeyFallback: "",
};

function sanitizeSettings(raw = {}) {
  return {
    ...DEFAULT_SETTINGS,
    ...raw,
    whatsappContacts: {
      ...(DEFAULT_SETTINGS.whatsappContacts || {}),
      ...(raw.whatsappContacts && typeof raw.whatsappContacts === "object"
        ? raw.whatsappContacts
        : {}),
    },
  };
}

class SettingsStore {
  constructor(userDataDir, safeStorage = null) {
    this.userDataDir = userDataDir;
    this.safeStorage = safeStorage;
    this.filePath = path.join(userDataDir, "settings.json");
    this.data = this._load();
  }

  _load() {
    try {
      if (fs.existsSync(this.filePath)) {
        const parsed = JSON.parse(fs.readFileSync(this.filePath, "utf8"));
        return sanitizeSettings(parsed);
      }
    } catch {
      // Fall back to defaults on corrupt JSON.
    }
    return sanitizeSettings();
  }

  _persist() {
    fs.mkdirSync(this.userDataDir, { recursive: true });
    fs.writeFileSync(this.filePath, JSON.stringify(this.data, null, 2), "utf8");
  }

  _canEncrypt() {
    return Boolean(
      this.safeStorage &&
        typeof this.safeStorage.isEncryptionAvailable === "function" &&
        this.safeStorage.isEncryptionAvailable()
    );
  }

  getGeminiApiKey() {
    if (process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY.trim()) {
      return process.env.GEMINI_API_KEY.trim();
    }
    if (this.data.encryptedGeminiKey && this._canEncrypt()) {
      try {
        const buf = Buffer.from(this.data.encryptedGeminiKey, "base64");
        return this.safeStorage.decryptString(buf).trim();
      } catch {
        return "";
      }
    }
    return (this.data.plainGeminiKeyFallback || "").trim();
  }

  setGeminiApiKey(apiKey) {
    const clean = String(apiKey || "").trim();
    if (!clean) {
      this.data.encryptedGeminiKey = "";
      this.data.plainGeminiKeyFallback = "";
      this._persist();
      return;
    }
    if (this._canEncrypt()) {
      this.data.encryptedGeminiKey = this.safeStorage.encryptString(clean).toString("base64");
      this.data.plainGeminiKeyFallback = "";
    } else {
      this.data.encryptedGeminiKey = "";
      this.data.plainGeminiKeyFallback = clean;
    }
    this._persist();
  }

  getFallbackApiKey() {
    if (this.data.encryptedFallbackKey && this._canEncrypt()) {
      try {
        const buf = Buffer.from(this.data.encryptedFallbackKey, "base64");
        return this.safeStorage.decryptString(buf).trim();
      } catch {
        return "";
      }
    }
    return (this.data.plainFallbackKeyFallback || "").trim();
  }

  setFallbackApiKey(apiKey) {
    const clean = String(apiKey || "").trim();
    if (!clean) {
      this.data.encryptedFallbackKey = "";
      this.data.plainFallbackKeyFallback = "";
      this._persist();
      return;
    }
    if (this._canEncrypt()) {
      this.data.encryptedFallbackKey = this.safeStorage.encryptString(clean).toString("base64");
      this.data.plainFallbackKeyFallback = "";
    } else {
      this.data.encryptedFallbackKey = "";
      this.data.plainFallbackKeyFallback = clean;
    }
    this._persist();
  }

  getPublicSettings() {
    const apiKey = this.getGeminiApiKey();
    const fbKey = this.getFallbackApiKey();
    return {
      geminiModel: this.data.geminiModel,
      voiceName: this.data.voiceName,
      languageMode: this.data.languageMode,
      honorific: this.data.honorific,
      wakeWordEnabled: Boolean(this.data.wakeWordEnabled),
      wakePhrase: this.data.wakePhrase,
      toggleHotkey: this.data.toggleHotkey,
      shareScreenFps: Number(this.data.shareScreenFps) || 1,
      confirmHighRisk: Boolean(this.data.confirmHighRisk),
      allowShellCommands: Boolean(this.data.allowShellCommands),
      aiCursorEnabled: this.data.aiCursorEnabled !== false,
      voiceReplyEnabled: this.data.voiceReplyEnabled !== false,
      projectsDir: this.data.projectsDir,
      whatsappContacts: { ...this.data.whatsappContacts },
      hasGeminiKey: Boolean(apiKey),
      keyEncrypted: Boolean(this.data.encryptedGeminiKey),
      maskedGeminiKey: apiKey ? `${apiKey.slice(0, 6)}••••${apiKey.slice(-4)}` : "",
      fallbackProvider: this.data.fallbackProvider,
      fallbackModel: this.data.fallbackModel,
      hasFallbackKey: Boolean(fbKey),
      maskedFallbackKey: fbKey ? `${fbKey.slice(0, 5)}••••${fbKey.slice(-4)}` : "",
    };
  }

  update(patch = {}) {
    const allowed = [
      "geminiModel",
      "voiceName",
      "languageMode",
      "honorific",
      "wakeWordEnabled",
      "wakePhrase",
      "toggleHotkey",
      "shareScreenFps",
      "confirmHighRisk",
      "allowShellCommands",
      "aiCursorEnabled",
      "voiceReplyEnabled",
      "projectsDir",
      "whatsappContacts",
      "fallbackProvider",
      "fallbackModel",
    ];
    for (const key of allowed) {
      if (patch[key] !== undefined) {
        this.data[key] =
          key === "whatsappContacts" && patch[key] && typeof patch[key] === "object"
            ? { ...patch[key] }
            : patch[key];
      }
    }
    if (patch.geminiApiKey !== undefined && String(patch.geminiApiKey).trim() !== "") {
      this.setGeminiApiKey(patch.geminiApiKey);
    } else if (patch.clearGeminiKey === true) {
      this.setGeminiApiKey("");
    }
    if (patch.fallbackApiKey !== undefined && String(patch.fallbackApiKey).trim() !== "") {
      this.setFallbackApiKey(patch.fallbackApiKey);
    } else if (patch.clearFallbackKey === true) {
      this.setFallbackApiKey("");
    }
    this._persist();
    return this.getPublicSettings();
  }

  saveWhatsappContact(name, phone) {
    const cleanName = String(name || "").trim();
    const cleanPhone = String(phone || "").trim();
    if (!cleanName || !cleanPhone) {
      throw new Error("Both contact name and phone number are required.");
    }
    this.data.whatsappContacts[cleanName] = cleanPhone;
    this._persist();
    return { name: cleanName, phone: cleanPhone };
  }
}

module.exports = { DEFAULT_SETTINGS, SettingsStore };
