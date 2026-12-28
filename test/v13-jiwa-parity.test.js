"use strict";

const assert = require("node:assert/strict");
const { EventEmitter } = require("node:events");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { test } = require("node:test");

const { GeminiLiveClient, buildSetupMessage } = require("../src/main/gemini-live");
const { parseLocalCommand } = require("../src/main/local-commands");
const { MemoryStore } = require("../src/main/memory");
const { isDevanagari, researchTopic, ReminderScheduler } = require("../src/main/scheduler");

class MockWs extends EventEmitter {
  constructor() { super(); this.readyState = 1; this.sent = []; }
  send(data) { this.sent.push(JSON.parse(data)); }
  close() { this.readyState = 3; }
}

test("GeminiLive setup includes 450ms VAD, compression, resumption, and screen feedback", async () => {
  const setup = buildSetupMessage({ model: "gemini-live-1", resumeHandle: "hdl_123" });
  assert.equal(setup.setup.realtimeInputConfig.activityHandling, "START_OF_ACTIVITY_INTERRUPTS");
  assert.equal(setup.setup.realtimeInputConfig.automaticActivityDetection.silenceDurationMs, 450);
  assert.deepEqual(setup.setup.contextWindowCompression, { slidingWindow: {} });
  assert.deepEqual(setup.setup.sessionResumption, { handle: "hdl_123" });

  let ws;
  const client = new GeminiLiveClient({
    apiKey: "k",
    wsFactory: () => (ws = new MockWs()),
    onToolCall: async () => ({ ok: true }),
    captureAfterTool: async () => "FRESH_JPEG_B64",
  });
  client.connect();
  ws.emit("open");
  ws.emit("message", JSON.stringify({ setupComplete: {} }));
  ws.emit("message", JSON.stringify({ sessionResumptionUpdate: { newHandle: "hdl_456" } }));
  assert.equal(client.resumeHandle, "hdl_456");

  // Ordered clientContent turn when screen snapshot is supplied
  client.sendText("Screen dekho", "SNAP_B64");
  const lastTurn = ws.sent.at(-1);
  assert.ok(lastTurn.clientContent);
  assert.equal(lastTurn.clientContent.turns[0].parts[0].inlineData.data, "SNAP_B64");

  // toolCall cancellation skips cancelled call
  ws.emit("message", JSON.stringify({ toolCallCancellation: { ids: ["skip_me"] } }));
  await client._handleMessage(
    JSON.stringify({
      toolCall: {
        functionCalls: [
          { id: "skip_me", name: "open_this_pc", args: {} },
          { id: "run_me", name: "open_this_pc", args: {} },
        ],
      },
    })
  );
  const toolResp = ws.sent.at(-1).toolResponse.functionResponses;
  assert.equal(toolResp.length, 1);
  assert.equal(toolResp[0].id, "run_me");
  assert.equal(toolResp[0].parts[0].inlineData.data, "FRESH_JPEG_B64");
});

test("MemoryStore persists preferences, routines, and history", () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "skydesk-mem-"));
  const mem = new MemoryStore(tmp);
  mem.setPreference("browser", "Edge");
  mem.saveRoutine("Work mode", "Chrome aur Notepad side by side laga do");
  mem.recordHistory("user", "We talked about Mars rover");

  const reloaded = new MemoryStore(tmp);
  assert.equal(reloaded.getPreference("browser").value, "Edge");
  assert.equal(reloaded.getRoutine("work mode").command, "Chrome aur Notepad side by side laga do");
  assert.equal(reloaded.searchHistory("mars").length, 1);
  assert.match(reloaded.formatForPrompt(), /browser=Edge/);

  // Routine resolves cleanly in parseLocalCommand
  const cmd = parseLocalCommand("Work mode", reloaded);
  assert.equal(cmd.tool, "arrange_windows");

  reloaded.clearAll();
  assert.equal(reloaded.listRoutines().length, 0);
  fs.rmSync(tmp, { recursive: true, force: true });
});

test("ReminderScheduler, Hindi Wikipedia detection, and v1.3 local commands", async () => {
  assert.equal(isDevanagari("मंगल ग्रह"), true);
  assert.equal(isDevanagari("Mars"), false);

  let seenUrl = "";
  const r = await researchTopic("मंगल", async (url) => {
    seenUrl = url;
    return { ok: true, json: async () => ({ title: "मंगल", extract: "लाल ग्रह" }) };
  });
  assert.equal(r.lang, "hi");
  assert.match(seenUrl, /hi\.wikipedia\.org/);

  const sched = new ReminderScheduler();
  const job = sched.schedule({ minutes: 5, message: "Drink water" });
  assert.equal(job.ok, true);
  assert.equal(sched.list().length, 1);
  sched.cancelAll();
  assert.equal(sched.list().length, 0);

  // Voice math & follow-up pointer & close/swap/undo & Delete-key guard
  assert.equal(parseLocalCommand("multiply 23 by 7").args.answer, "161");
  assert.equal(parseLocalCommand("23 guna 7").args.answer, "161");
  assert.equal(parseLocalCommand("right wala").tool, "follow_up_pointer");
  assert.equal(parseLocalCommand("ab ispe click kar do").args.action, "click");
  assert.equal(parseLocalCommand("Chrome band kar de").tool, "close_window");
  assert.equal(parseLocalCommand("swap Chrome and Notepad").tool, "swap_windows");
  assert.equal(parseLocalCommand("undo layout").tool, "undo_layout");
  assert.equal(parseLocalCommand("remind me in 10 minutes to stretch").tool, "schedule_reminder");
  assert.equal(parseLocalCommand("10 minute baad yaad dilana chai").tool, "schedule_reminder");
  assert.equal(parseLocalCommand("where is the delete key?"), null);
  assert.equal(parseLocalCommand("awaaz band karo").tool, "set_voice_reply");
  assert.equal(parseLocalCommand("chup ho jao").args.enabled, false);
  assert.equal(parseLocalCommand("unmute").args.enabled, true);
});

test("Voice mic lifecycle regression: startLiveSession never emits session:false and HUD auto-starts mic", () => {
  const mainSrc = fs.readFileSync(path.join(__dirname, "..", "src", "main", "main.js"), "utf8");
  const hudSrc = fs.readFileSync(path.join(__dirname, "..", "src", "renderer", "hud.js"), "utf8");

  assert.match(mainSrc, /stopLiveSession\(!useResumeHandle,\s*false\)/);
  assert.match(mainSrc, /function stopLiveSession\(clearResume = true,\s*emitInactive = true\)/);
  assert.match(mainSrc, /ipcMain\.on\("debug:log"/);
  assert.match(hudSrc, /if \(isLive\) \{[\s\S]{0,260}if \(!micStream && !startingMic\) \{[\s\S]{0,80}startMic\(\)/);
  assert.match(hudSrc, /scheduleMicWatchdog\(\)/);
});
