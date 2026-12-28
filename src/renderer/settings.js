"use strict";

const api = window.skydesk;

const ids = [
  "geminiApiKey",
  "geminiModel",
  "voiceName",
  "languageMode",
  "honorific",
  "voiceReplyEnabled",
  "wakeWordEnabled",
  "wakePhrase",
  "toggleHotkey",
  "fallbackProvider",
  "fallbackModel",
  "fallbackApiKey",
  "projectsDir",
  "confirmHighRisk",
  "allowShellCommands",
];
const els = Object.fromEntries(ids.map((id) => [id, document.getElementById(id)]));
const keyBadge = document.getElementById("keyBadge");
const testStatus = document.getElementById("testStatus");
const saveStatus = document.getElementById("saveStatus");
const micStatus = document.getElementById("micStatus");
const meterFill = document.getElementById("meterFill");

function updateKeyBadge(s) {
  if (s.hasGeminiKey) {
    keyBadge.textContent = s.keyEncrypted ? `Saved (Encrypted) ${s.maskedGeminiKey}` : `Saved ${s.maskedGeminiKey}`;
    keyBadge.classList.add("ok");
  } else {
    keyBadge.textContent = s.hasFallbackKey ? `Fallback (${s.fallbackProvider})` : "No API Key";
    keyBadge.classList.toggle("ok", Boolean(s.hasFallbackKey));
  }
}

async function load() {
  const s = await api.getSettings();
  els.geminiModel.value = s.geminiModel || "gemini-live-1";
  els.voiceName.value = s.voiceName || "Puck";
  els.languageMode.value = s.languageMode || "hinglish";
  els.honorific.value = s.honorific || "sir";
  els.voiceReplyEnabled.checked = s.voiceReplyEnabled !== false;
  els.wakeWordEnabled.checked = Boolean(s.wakeWordEnabled);
  els.wakePhrase.value = s.wakePhrase || "hey sky";
  els.toggleHotkey.value = s.toggleHotkey || "CommandOrControl+Space";
  els.fallbackProvider.value = s.fallbackProvider || "openrouter";
  els.fallbackModel.value = s.fallbackModel || "meta-llama/llama-3.3-70b-instruct:free";
  els.projectsDir.value = s.projectsDir || "";
  els.confirmHighRisk.checked = Boolean(s.confirmHighRisk);
  els.allowShellCommands.checked = Boolean(s.allowShellCommands);
  updateKeyBadge(s);
}

document.getElementById("saveBtn").addEventListener("click", async () => {
  const patch = {
    geminiModel: els.geminiModel.value,
    voiceName: els.voiceName.value,
    languageMode: els.languageMode.value,
    honorific: els.honorific.value.trim() || "sir",
    voiceReplyEnabled: els.voiceReplyEnabled.checked,
    wakeWordEnabled: els.wakeWordEnabled.checked,
    wakePhrase: els.wakePhrase.value.trim() || "hey sky",
    toggleHotkey: els.toggleHotkey.value.trim() || "CommandOrControl+Space",
    fallbackProvider: els.fallbackProvider.value,
    fallbackModel: els.fallbackModel.value.trim() || "meta-llama/llama-3.3-70b-instruct:free",
    projectsDir: els.projectsDir.value.trim(),
    confirmHighRisk: els.confirmHighRisk.checked,
    allowShellCommands: els.allowShellCommands.checked,
  };
  const rawKey = els.geminiApiKey.value.trim();
  if (rawKey) patch.geminiApiKey = rawKey;
  const rawFbKey = els.fallbackApiKey.value.trim();
  if (rawFbKey) patch.fallbackApiKey = rawFbKey;

  const updated = await api.saveSettings(patch);
  els.geminiApiKey.value = "";
  els.fallbackApiKey.value = "";
  updateKeyBadge(updated);
  saveStatus.textContent = "Saved!";
  saveStatus.className = "status-inline ok";
  setTimeout(() => { saveStatus.textContent = ""; }, 2500);
});

document.getElementById("clearKeyBtn").addEventListener("click", async () => {
  const updated = await api.saveSettings({ clearGeminiKey: true });
  els.geminiApiKey.value = "";
  updateKeyBadge(updated);
  testStatus.textContent = "Key cleared.";
  testStatus.className = "status-inline";
});

document.getElementById("testKeyBtn").addEventListener("click", async () => {
  testStatus.textContent = "Testing…";
  testStatus.className = "status-inline";
  const res = await api.testGeminiKey(els.geminiApiKey.value.trim(), els.geminiModel.value);
  testStatus.textContent = res.message;
  testStatus.className = `status-inline ${res.ok ? "ok" : "err"}`;
});

document.getElementById("micTestBtn").addEventListener("click", async () => {
  micStatus.textContent = "Listening (5s)… speak!";
  micStatus.className = "status-inline";
  let stream;
  let ctx;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    ctx = new AudioCtx();
    const src = ctx.createMediaStreamSource(stream);
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 512;
    src.connect(analyser);
    const data = new Uint8Array(analyser.frequencyBinCount);
    let peak = 0;
    const end = Date.now() + 5000;

    const tick = () => {
      analyser.getByteTimeDomainData(data);
      let maxDev = 0;
      for (const v of data) maxDev = Math.max(maxDev, Math.abs(v - 128));
      const pct = Math.min(100, Math.round((maxDev / 64) * 100));
      peak = Math.max(peak, pct);
      meterFill.style.width = `${pct}%`;
      if (Date.now() < end) {
        requestAnimationFrame(tick);
      } else {
        stream.getTracks().forEach((t) => t.stop());
        ctx.close().catch(() => {});
        meterFill.style.width = "0%";
        if (peak >= 12) {
          micStatus.textContent = `Mic OK! (peak ${peak}%)`;
          micStatus.className = "status-inline ok";
        } else {
          micStatus.textContent = "Very quiet — check Windows mic settings.";
          micStatus.className = "status-inline err";
        }
      }
    };
    tick();
  } catch (err) {
    micStatus.textContent = `Mic error: ${err.message}`;
    micStatus.className = "status-inline err";
    if (stream) stream.getTracks().forEach((t) => t.stop());
    if (ctx) ctx.close().catch(() => {});
  }
});

load();
