"use strict";

const assert = require("node:assert/strict");
const { EventEmitter } = require("node:events");
const { test } = require("node:test");
const { GeminiLiveClient, buildSetupMessage } = require("../src/main/gemini-live");

class MockWebSocket extends EventEmitter {
  constructor(url) {
    super();
    this.url = url;
    this.readyState = 1;
    this.sent = [];
  }
  send(data) {
    this.sent.push(JSON.parse(data));
  }
  close(code, reason) {
    this.readyState = 3;
    this.emit("close", code, Buffer.from(reason || ""));
  }
}

test("buildSetupMessage formats official BidiGenerateContent payload", () => {
  const msg = buildSetupMessage({
    model: "gemini-live-1",
    voiceName: "Puck",
    systemInstruction: "Be warm.",
    functionDeclarations: [{ name: "open_this_pc", description: "Open PC" }],
  });
  assert.equal(msg.setup.model, "models/gemini-live-1");
  assert.deepEqual(msg.setup.generationConfig.responseModalities, ["AUDIO"]);
  assert.equal(msg.setup.generationConfig.speechConfig.voiceConfig.prebuiltVoiceConfig.voiceName, "Puck");
  assert.equal(msg.setup.tools[0].functionDeclarations[0].name, "open_this_pc");
});

test("GeminiLiveClient streams audio/video/text, handles barge-in and tool calls", async () => {
  let ws;
  const events = [];
  const client = new GeminiLiveClient({
    apiKey: "test-key",
    model: "gemini-live-1",
    wsFactory: (url) => {
      ws = new MockWebSocket(url);
      return ws;
    },
    onToolCall: async (name, args) => ({ ok: true, name, args }),
  });

  client.on("interrupted", () => events.push("interrupted"));
  client.on("inputTranscript", (t) => events.push(`in:${t}`));
  client.on("outputTranscript", (t) => events.push(`out:${t}`));
  client.on("audio", (a) => events.push(`audio:${a.data}`));

  client.connect();
  assert.match(ws.url, /BidiGenerateContent\?key=test-key/);
  ws.emit("open");
  assert.equal(ws.sent[0].setup.model, "models/gemini-live-1");

  ws.emit("message", JSON.stringify({ setupComplete: {} }));
  assert.equal(client.ready, true);

  assert.equal(client.sendAudioChunk("AQID"), true);
  assert.equal(ws.sent.at(-1).realtimeInput.audio.mimeType, "audio/pcm;rate=16000");

  assert.equal(client.sendVideoFrame("AAAA"), true);
  assert.equal(ws.sent.at(-1).realtimeInput.video.mimeType, "image/jpeg");

  assert.equal(client.sendText("PC khol de"), true);
  assert.equal(ws.sent.at(-1).realtimeInput.text, "PC khol de");

  ws.emit(
    "message",
    JSON.stringify({
      serverContent: {
        interrupted: true,
        inputTranscription: { text: "PC khol de" },
        outputTranscription: { text: "Ji sir!" },
        modelTurn: { parts: [{ inlineData: { data: "PCM24", mimeType: "audio/pcm;rate=24000" } }] },
      },
    })
  );

  await client._handleMessage(
    JSON.stringify({ toolCall: { functionCalls: [{ id: "tc1", name: "open_this_pc", args: {} }] } })
  );
  assert.equal(ws.sent.at(-1).toolResponse.functionResponses[0].id, "tc1");
  assert.equal(ws.sent.at(-1).toolResponse.functionResponses[0].response.result.ok, true);

  assert.ok(events.includes("interrupted"));
  assert.ok(events.includes("in:PC khol de"));
  assert.ok(events.includes("out:Ji sir!"));
  assert.ok(events.includes("audio:PCM24"));
});
