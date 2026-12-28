"use strict";

const api = window.skydesk;
const player = new window.LiveAudioPlayer(24000);

const el = {
  orb: document.getElementById("orbBtn"),
  halo: document.getElementById("orbHalo"),
  dot: document.getElementById("statusDot"),
  status: document.getElementById("statusText"),
  langBadge: document.getElementById("langBadge"),
  transcript: document.getElementById("transcript"),
  emptyHint: document.getElementById("emptyHint"),
  textForm: document.getElementById("textForm"),
  textInput: document.getElementById("textInput"),
  liveBtn: document.getElementById("liveBtn"),
  screenBtn: document.getElementById("screenBtn"),
  shotBtn: document.getElementById("shotBtn"),
  settingsBtn: document.getElementById("settingsBtn"),
  hideBtn: document.getElementById("hideBtn"),
  approvalCard: document.getElementById("approvalCard"),
  approvalBody: document.getElementById("approvalBody"),
  allowBtn: document.getElementById("allowBtn"),
  denyBtn: document.getElementById("denyBtn"),
};

let isLive = false;
let isSharingScreen = false;
let screenTimer = null;
let micStream = null;
let micCtx = null;
let micNode = null;
let activeUserBubble = null;
let activeAiBubble = null;
let currentApprovalId = null;

function setState(state) {
  el.orb.className = `orb ${state}`;
  const labels = {
    idle: "Ready · Ctrl+Space",
    connecting: "Connecting to Gemini Live…",
    listening: isSharingScreen ? "Sun raha hoon + Screen live…" : "Sun raha hoon sir… boliye",
    thinking: "Ji sir, action chala raha hoon…",
    speaking: "Bol raha hoon sir… (bole toh ruk jaunga)",
    error: "Connection / setup issue — check below",
  };
  el.status.textContent = labels[state] || state;
}

function addMessage(kind, text) {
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
    const scale = 1 + Math.min(0.6, rms * 6);
    el.halo.style.transform = `scale(${scale.toFixed(2)})`;
    if (isLive) {
      api.sendAudio(arrayBufferToBase64(pcm));
    }
  };
  source.connect(micNode);
}

function stopMic() {
  if (micNode) {
    micNode.disconnect();
    micNode = null;
  }
  if (micCtx) {
    micCtx.close().catch(() => {});
    micCtx = null;
  }
  if (micStream) {
    micStream.getTracks().forEach((t) => t.stop());
    micStream = null;
  }
  el.halo.style.transform = "scale(1)";
}

function stopScreenShare() {
  isSharingScreen = false;
  el.screenBtn.classList.remove("active");
  el.screenBtn.textContent = "Share Screen";
  if (screenTimer) {
    clearInterval(screenTimer);
    screenTimer = null;
  }
}

async function toggleScreenShare() {
  if (isSharingScreen) {
    stopScreenShare();
    return;
  }
  if (!isLive) {
    const started = await toggleLive();
    if (!started) return;
  }
  isSharingScreen = true;
  el.screenBtn.classList.add("active");
  el.screenBtn.textContent = "Screen ON";

  const sendFrame = async () => {
    if (!isLive || !isSharingScreen) return;
    const jpegB64 = await api.captureScreenFrame();
    if (jpegB64) api.sendVideo(jpegB64);
  };
  await sendFrame();
  screenTimer = setInterval(sendFrame, 1200);
  addMessage("notice", "Live screen sharing ON — ab pucho: 'Screen pe kya chal raha hai?'");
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
    addMessage("error", `Microphone access failed: ${err.message}`);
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

el.liveBtn.addEventListener("click", () => toggleLive());
el.orb.addEventListener("click", () => toggleLive());
el.screenBtn.addEventListener("click", () => toggleScreenShare());
el.settingsBtn.addEventListener("click", () => api.openSettings());
el.hideBtn.addEventListener("click", () => api.hideHud());

el.shotBtn.addEventListener("click", async () => {
  const res = await api.takeScreenshot();
  if (res.ok) addMessage("notice", `Screenshot saved: ${res.path}`);
  else addMessage("error", res.error || "Screenshot failed.");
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

api.onEvent((evt) => {
  switch (evt.type) {
    case "session":
      isLive = Boolean(evt.active);
      el.liveBtn.classList.toggle("active", isLive);
      el.liveBtn.textContent = isLive ? "Stop Live" : "Go Live";
      el.dot.classList.toggle("live", isLive);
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
      currentApprovalId = evt.id;
      el.approvalBody.textContent = `Allow "${evt.tool}"?\n${JSON.stringify(evt.args || {})}`;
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
      if (evt.settings?.languageMode) {
        el.langBadge.textContent = evt.settings.languageMode.toUpperCase();
      }
      break;
  }
});

api.getSettings().then((s) => {
  if (s?.languageMode) el.langBadge.textContent = s.languageMode.toUpperCase();
  if (!s?.hasGeminiKey) {
    addMessage(
      "notice",
      "Free local commands work now! For real-time Gemini Live voice + screen vision, click Settings and add your Gemini API key."
    );
  }
});
