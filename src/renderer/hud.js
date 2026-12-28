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
  voiceReplyBtn: document.getElementById("voiceReplyBtn"),
  voiceOnIcon: document.getElementById("voiceOnIcon"),
  voiceOffIcon: document.getElementById("voiceOffIcon"),
  expandBtn: document.getElementById("expandBtn"),
  settingsBtn: document.getElementById("settingsBtn"),
};

let isLive = false;
let isSharingScreen = false;
let isExpanded = false;
let aiCursorEnabled = true;
let voiceReplyEnabled = true;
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

let micGain = null;
let micChunkCount = 0;
let startingMic = null;
let micWatchdog = null;

function logDebug(msg) {
  try {
    if (api && typeof api.logDebug === "function") api.logDebug(msg);
  } catch {
    // Ignore.
  }
}

function clearMicWatchdog() {
  if (micWatchdog) {
    clearTimeout(micWatchdog);
    micWatchdog = null;
  }
}

function scheduleMicWatchdog() {
  clearMicWatchdog();
  micWatchdog = setTimeout(() => {
    if (isLive && micChunkCount === 0) {
      logDebug("watchdog: 0 mic chunks after 3s of live session");
      addMessage(
        "error",
        "Mic audio not detected — check Windows Microphone privacy permissions or run Settings → Test Microphone."
      );
    }
  }, 3000);
}

function handlePcmChunk(pcmBuffer, rms) {
  const now = performance.now();
  if (now - lastRmsUpdate > 50) {
    lastRmsUpdate = now;
    const scale = 1 + Math.min(0.55, rms * 5.5);
    const opacity = Math.min(0.9, 0.3 + rms * 4);
    el.orbRing.style.transform = `scale(${scale.toFixed(2)})`;
    el.orbRing.style.opacity = opacity.toFixed(2);
  }
  if (isLive) {
    micChunkCount++;
    if (micChunkCount === 1) {
      clearMicWatchdog();
      logDebug(`first mic chunk sent rms=${rms.toFixed(4)} bytes=${pcmBuffer.byteLength}`);
    }
    api.sendAudio(arrayBufferToBase64(pcmBuffer));
  }
}

async function openMicStream() {
  try {
    return await navigator.mediaDevices.getUserMedia({
      audio: {
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
        channelCount: 1,
      },
    });
  } catch (err) {
    logDebug(`constrained getUserMedia failed (${err.message}), retrying plain audio:true`);
    return navigator.mediaDevices.getUserMedia({ audio: true });
  }
}

async function startMic() {
  if (micStream) return;
  if (startingMic) return startingMic;
  startingMic = (async () => {
    micChunkCount = 0;
    const stream = await openMicStream();
    micStream = stream;
    const track = stream.getAudioTracks()[0];
    if (track) {
      logDebug(`mic track opened: "${track.label || "default"}" state=${track.readyState} muted=${track.muted}`);
      track.onended = () => {
        logDebug("mic track ended unexpectedly");
        if (isLive) {
          addMessage("error", "Microphone disconnected — reconnect mic and restart Live.");
        }
      };
    }

    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    micCtx = new AudioCtx();
    if (micCtx.state === "suspended") {
      await micCtx.resume().catch(() => {});
    }
    logDebug(`micCtx ready: sampleRate=${micCtx.sampleRate} state=${micCtx.state}`);
    const source = micCtx.createMediaStreamSource(micStream);
    // Silent sink keeps Chromium/Electron pulling audio frames without echoing mic to speakers.
    micGain = micCtx.createGain();
    micGain.gain.value = 0;
    micGain.connect(micCtx.destination);

    try {
      await micCtx.audioWorklet.addModule("audio-processor.js");
      micNode = new AudioWorkletNode(micCtx, "pcm-16k-processor");
      micNode.port.onmessage = (evt) => handlePcmChunk(evt.data.pcm, evt.data.rms);
      source.connect(micNode);
      micNode.connect(micGain);
      logDebug("mic pipeline: AudioWorkletNode active");
    } catch (err) {
      // Fallback for packaged file:// / app.asar environments where AudioWorklet loading fails.
      logDebug(`AudioWorklet failed (${err.message}), using ScriptProcessorNode fallback`);
      const ratio = micCtx.sampleRate / 16000;
      let buf = [];
      let readPos = 0;
      const proc = micCtx.createScriptProcessor(4096, 1, 1);
      proc.onaudioprocess = (evt) => {
        const ch = evt.inputBuffer.getChannelData(0);
        let sumSq = 0;
        let count = 0;
        while (readPos < ch.length) {
          const s = Math.max(-1, Math.min(1, ch[Math.floor(readPos)]));
          sumSq += s * s;
          count++;
          buf.push(s < 0 ? s * 0x8000 : s * 0x7fff);
          readPos += ratio;
        }
        readPos -= ch.length;
        if (buf.length >= 1600) {
          const out = new Int16Array(buf);
          buf = [];
          handlePcmChunk(out.buffer, Math.sqrt(sumSq / Math.max(1, count)));
        }
      };
      source.connect(proc);
      proc.connect(micGain);
      micNode = proc;
    }
  })();
  try {
    await startingMic;
  } catch (err) {
    stopMic();
    throw err;
  } finally {
    startingMic = null;
  }
}

function stopMic() {
  clearMicWatchdog();
  if (micNode) { micNode.disconnect(); micNode = null; }
  if (micGain) { micGain.disconnect(); micGain = null; }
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

function applyVoiceReplyUi() {
  el.voiceOnIcon.classList.toggle("hidden", !voiceReplyEnabled);
  el.voiceOffIcon.classList.toggle("hidden", voiceReplyEnabled);
  el.voiceReplyBtn.classList.toggle("active-subtle", voiceReplyEnabled);
  el.voiceReplyBtn.classList.toggle("muted-on", !voiceReplyEnabled);
  el.voiceReplyBtn.title = voiceReplyEnabled
    ? "Voice reply ON — click to mute (text only)"
    : "Voice reply OFF (text only) — click to unmute";
}

el.cursorBtn.addEventListener("click", async () => {
  aiCursorEnabled = !aiCursorEnabled;
  el.cursorBtn.classList.toggle("active-subtle", aiCursorEnabled);
  await api.saveSettings({ aiCursorEnabled });
  if (isExpanded) {
    addMessage("notice", aiCursorEnabled ? "AI Cursor ON" : "AI Cursor OFF");
  }
});

el.voiceReplyBtn.addEventListener("click", async () => {
  voiceReplyEnabled = !voiceReplyEnabled;
  applyVoiceReplyUi();
  if (!voiceReplyEnabled) {
    player.interrupt();
  }
  await api.saveSettings({ voiceReplyEnabled });
  if (isExpanded) {
    addMessage("notice", voiceReplyEnabled ? "Voice reply ON" : "Voice reply OFF (text only)");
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
      if (isLive) {
        micChunkCount = 0;
        scheduleMicWatchdog();
        if (!micStream && !startingMic) {
          startMic().catch((err) => {
            logDebug(`auto startMic on session:true failed: ${err.message}`);
            addMessage("error", `Mic error: ${err.message}`);
          });
        }
      } else {
        stopScreenShare();
        stopMic();
        player.interrupt();
        activeUserBubble = null;
        activeAiBubble = null;
      }
      break;
    case "wakeAutoStart":
      startMic().catch((err) => {
        logDebug(`wakeAutoStart mic failed: ${err.message}`);
        addMessage("error", `Mic error: ${err.message}`);
      });
      player.ensureContext();
      break;
    case "state":
      setState(evt.state);
      break;
    case "audio":
      if (voiceReplyEnabled) player.enqueueBase64(evt.data);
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
      if (typeof evt.settings?.voiceReplyEnabled === "boolean") {
        voiceReplyEnabled = evt.settings.voiceReplyEnabled;
        applyVoiceReplyUi();
        if (!voiceReplyEnabled) player.interrupt();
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
  if (typeof s?.voiceReplyEnabled === "boolean") {
    voiceReplyEnabled = s.voiceReplyEnabled;
    applyVoiceReplyUi();
  }
});
