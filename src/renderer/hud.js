"use strict";

const api = window.skydesk;
const player = new window.LiveAudioPlayer(24000);

const el = {
  drawer: document.getElementById("drawer"),
  drawerStatus: document.getElementById("drawerStatus"),
  langBadge: document.getElementById("langBadge"),
  transcript: document.getElementById("transcript"),
  emptyHint: document.getElementById("emptyHint"),
  clearChatBtn: document.getElementById("clearChatBtn"),
  approvalCard: document.getElementById("approvalCard"),
  approvalBody: document.getElementById("approvalBody"),
  allowBtn: document.getElementById("allowBtn"),
  denyBtn: document.getElementById("denyBtn"),
  orbBtn: document.getElementById("orbBtn"),
  orbRing: document.getElementById("orbRing"),
  textForm: document.getElementById("textForm"),
  textInput: document.getElementById("textInput"),
  liveBtn: document.getElementById("liveBtn"),
  screenBtn: document.getElementById("screenBtn"),
  cursorBtn: document.getElementById("cursorBtn"),
  expandBtn: document.getElementById("expandBtn"),
  settingsBtn: document.getElementById("settingsBtn"),
};

let isLive = false;
let isSharingScreen = false;
let isExpanded = false;
let aiCursorEnabled = true;
let screenTimer = null;
let micStream = null;
let micCtx = null;
let micNode = null;
let activeUserBubble = null;
let activeAiBubble = null;
let currentApprovalId = null;
let lastRmsUpdate = 0;

function setExpanded(next) {
  const target = Boolean(next);
  if (target === isExpanded) return;
  isExpanded = target;
  el.drawer.classList.toggle("hidden", !isExpanded);
  el.expandBtn.classList.toggle("rotated", isExpanded);
  api.setExpanded(isExpanded);
  if (isExpanded) {
    el.transcript.scrollTop = el.transcript.scrollHeight;
  }
}

function setState(state) {
  el.orbBtn.className = `orb-btn ${state}`;
  const labels = {
    idle: "Ready · Ctrl+Space",
    connecting: "Connecting Gemini Live…",
    listening: isSharingScreen ? "Listening + Screen live…" : "Sun raha hoon sir…",
    thinking: "Action chala raha hoon…",
    speaking: "Bol raha hoon sir…",
    error: "Check message below",
  };
  el.drawerStatus.textContent = labels[state] || state;
  if (state === "listening") {
    el.textInput.placeholder = isSharingScreen ? "Live + Screen ON — boliye sir…" : "Listening… boliye sir";
  } else if (state === "speaking") {
    el.textInput.placeholder = "Speaking… interrupt anytime";
  } else {
    el.textInput.placeholder = "Ask SkyDesk…  (Ctrl+Space)";
  }
}

function addMessage(kind, text) {
  if (!isExpanded) setExpanded(true);
  if (el.emptyHint) el.emptyHint.remove();
  const div = document.createElement("div");
  div.className = `msg ${kind}`;
  div.textContent = text;
  el.transcript.appendChild(div);
  el.transcript.scrollTop = el.transcript.scrollHeight;
  return div;
}

function arrayBufferToBase64(buf) {
  const bytes = new Uint8Array(buf);
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

async function startMic() {
  if (micStream) return;
  micStream = await navigator.mediaDevices.getUserMedia({
    audio: {
      echoCancellation: true,
      noiseSuppression: true,
      autoGainControl: true,
      channelCount: 1,
    },
  });
  const AudioCtx = window.AudioContext || window.webkitAudioContext;
  micCtx = new AudioCtx();
  await micCtx.audioWorklet.addModule("audio-processor.js");
  const source = micCtx.createMediaStreamSource(micStream);
  micNode = new AudioWorkletNode(micCtx, "pcm-16k-processor");
  micNode.port.onmessage = (evt) => {
    const { pcm, rms } = evt.data;
    const now = performance.now();
    // Throttle visual halo updates to ~20fps so the UI stays silky and zero-lag.
    if (now - lastRmsUpdate > 50) {
      lastRmsUpdate = now;
      const scale = 1 + Math.min(0.55, rms * 5.5);
      const opacity = Math.min(0.9, 0.3 + rms * 4);
      el.orbRing.style.transform = `scale(${scale.toFixed(2)})`;
      el.orbRing.style.opacity = opacity.toFixed(2);
    }
    if (isLive) {
      api.sendAudio(arrayBufferToBase64(pcm));
    }
  };
  source.connect(micNode);
}

function stopMic() {
  if (micNode) { micNode.disconnect(); micNode = null; }
  if (micCtx) { micCtx.close().catch(() => {}); micCtx = null; }
  if (micStream) { micStream.getTracks().forEach((t) => t.stop()); micStream = null; }
  el.orbRing.style.transform = "scale(1)";
  el.orbRing.style.opacity = "0.45";
}

function stopScreenShare() {
  isSharingScreen = false;
  el.screenBtn.classList.remove("screen-on");
  if (screenTimer) { clearInterval(screenTimer); screenTimer = null; }
}

async function toggleScreenShare() {
  if (isSharingScreen) {
    stopScreenShare();
    setState(isLive ? "listening" : "idle");
    return;
  }
  if (!isLive) {
    const started = await toggleLive();
    if (!started) return;
  }
  isSharingScreen = true;
  el.screenBtn.classList.add("screen-on");
  const sendFrame = async () => {
    if (!isLive || !isSharingScreen) return;
    const jpegB64 = await api.captureScreenFrame();
    if (jpegB64) api.sendVideo(jpegB64);
  };
  await sendFrame();
  screenTimer = setInterval(sendFrame, 1200);
  setState("listening");
  addMessage("notice", "Screen sharing ON — pucho 'Screen pe kya chal raha hai?'");
}

async function toggleLive() {
  if (isLive) {
    stopScreenShare();
    stopMic();
    player.interrupt();
    await api.stopLive();
    return false;
  }
  try {
    await startMic();
    player.ensureContext();
  } catch (err) {
    addMessage("error", `Mic error: ${err.message}`);
    setState("error");
    return false;
  }
  const res = await api.startLive();
  if (!res || !res.ok) {
    stopMic();
    return false;
  }
  return true;
}

el.orbBtn.addEventListener("click", () => toggleLive());
el.liveBtn.addEventListener("click", () => toggleLive());
el.screenBtn.addEventListener("click", () => toggleScreenShare());
el.expandBtn.addEventListener("click", () => setExpanded(!isExpanded));
el.settingsBtn.addEventListener("click", () => api.openSettings());

el.cursorBtn.addEventListener("click", async () => {
  aiCursorEnabled = !aiCursorEnabled;
  el.cursorBtn.classList.toggle("active-subtle", aiCursorEnabled);
  await api.saveSettings({ aiCursorEnabled });
  if (isExpanded) {
    addMessage("notice", aiCursorEnabled ? "AI Cursor ON" : "AI Cursor OFF");
  }
});

el.clearChatBtn.addEventListener("click", () => {
  el.transcript.innerHTML = "";
  activeUserBubble = null;
  activeAiBubble = null;
});

el.textForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  const text = el.textInput.value.trim();
  if (!text) return;
  el.textInput.value = "";
  const res = await api.sendText(text);
  if (!res.ok && res.error) addMessage("notice", res.error);
});

el.allowBtn.addEventListener("click", () => {
  if (currentApprovalId !== null) api.replyApproval(currentApprovalId, true);
  currentApprovalId = null;
  el.approvalCard.classList.add("hidden");
});

el.denyBtn.addEventListener("click", () => {
  if (currentApprovalId !== null) api.replyApproval(currentApprovalId, false);
  currentApprovalId = null;
  el.approvalCard.classList.add("hidden");
});

window.addEventListener("keydown", (e) => {
  if (e.key === "Escape") {
    if (isLive) toggleLive();
    else if (isExpanded) setExpanded(false);
    else api.hideHud();
  }
});

api.onEvent((evt) => {
  switch (evt.type) {
    case "focusInput":
      el.textInput.focus();
      break;
    case "session":
      isLive = Boolean(evt.active);
      el.liveBtn.classList.toggle("live-on", isLive);
      if (!isLive) {
        stopScreenShare();
        stopMic();
        player.interrupt();
        activeUserBubble = null;
        activeAiBubble = null;
      }
      break;
    case "wakeAutoStart":
      startMic().catch(() => {});
      player.ensureContext();
      break;
    case "state":
      setState(evt.state);
      break;
    case "audio":
      player.enqueueBase64(evt.data);
      break;
    case "interrupted":
      player.interrupt();
      activeAiBubble = null;
      break;
    case "inputTranscript":
      if (!activeUserBubble) activeUserBubble = addMessage("user", evt.text);
      else activeUserBubble.textContent += evt.text;
      el.transcript.scrollTop = el.transcript.scrollHeight;
      break;
    case "outputTranscript":
      activeUserBubble = null;
      if (!activeAiBubble) activeAiBubble = addMessage("ai", evt.text);
      else activeAiBubble.textContent += evt.text;
      el.transcript.scrollTop = el.transcript.scrollHeight;
      break;
    case "turnComplete":
      activeUserBubble = null;
      activeAiBubble = null;
      break;
    case "toolStart":
      activeAiBubble = null;
      addMessage("tool", `Running ${evt.name}…`);
      break;
    case "toolDone":
      addMessage("tool", `${evt.name}: ${evt.result?.ok === false ? evt.result.error || "cancelled" : "done"}`);
      break;
    case "approval":
      if (!isExpanded) setExpanded(true);
      currentApprovalId = evt.id;
      el.approvalBody.textContent = `Allow "${evt.tool}"? ${JSON.stringify(evt.args || {})}`;
      el.approvalCard.classList.remove("hidden");
      break;
    case "notice":
      addMessage("notice", evt.text);
      break;
    case "error":
      addMessage("error", evt.text);
      setState("error");
      break;
    case "settingsUpdated":
      if (evt.settings?.languageMode) el.langBadge.textContent = evt.settings.languageMode.toUpperCase();
      if (typeof evt.settings?.aiCursorEnabled === "boolean") {
        aiCursorEnabled = evt.settings.aiCursorEnabled;
        el.cursorBtn.classList.toggle("active-subtle", aiCursorEnabled);
      }
      break;
  }
});

api.getSettings().then((s) => {
  if (s?.languageMode) el.langBadge.textContent = s.languageMode.toUpperCase();
  if (typeof s?.aiCursorEnabled === "boolean") {
    aiCursorEnabled = s.aiCursorEnabled;
    el.cursorBtn.classList.toggle("active-subtle", aiCursorEnabled);
  }
});
