"use strict";

const { EventEmitter } = require("node:events");
const WebSocket = require("ws");

const DEFAULT_WS_ENDPOINT =
  "wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent";

function buildSetupMessage({
  model = "gemini-live-1",
  voiceName = "Puck",
  systemInstruction = "",
  functionDeclarations = [],
}) {
  const normalizedModel = model.startsWith("models/") ? model : `models/${model}`;
  const setup = {
    model: normalizedModel,
    generationConfig: {
      responseModalities: ["AUDIO"],
      speechConfig: {
        voiceConfig: {
          prebuiltVoiceConfig: { voiceName },
        },
      },
    },
    inputAudioTranscription: {},
    outputAudioTranscription: {},
  };

  if (systemInstruction) {
    setup.systemInstruction = { parts: [{ text: systemInstruction }] };
  }
  if (functionDeclarations.length > 0) {
    setup.tools = [{ functionDeclarations }];
  }
  return { setup };
}

class GeminiLiveClient extends EventEmitter {
  constructor({
    apiKey,
    model = "gemini-live-1",
    voiceName = "Puck",
    systemInstruction = "",
    functionDeclarations = [],
    onToolCall = null,
    wsFactory = null,
    endpoint = DEFAULT_WS_ENDPOINT,
  }) {
    super();
    this.apiKey = apiKey;
    this.model = model;
    this.voiceName = voiceName;
    this.systemInstruction = systemInstruction;
    this.functionDeclarations = functionDeclarations;
    this.onToolCall = onToolCall;
    this.endpoint = endpoint;
    this.wsFactory = wsFactory || ((url) => new WebSocket(url));
    this.ws = null;
    this.ready = false;
    this.closedByUser = false;
  }

  connect() {
    if (!this.apiKey) {
      throw new Error("Gemini API key is missing. Add it in Settings.");
    }
    this.closedByUser = false;
    this.ready = false;
    const url = `${this.endpoint}?key=${encodeURIComponent(this.apiKey)}`;
    const ws = this.wsFactory(url);
    this.ws = ws;

    this.emit("state", "connecting");

    ws.on("open", () => {
      const setup = buildSetupMessage({
        model: this.model,
        voiceName: this.voiceName,
        systemInstruction: this.systemInstruction,
        functionDeclarations: this.functionDeclarations,
      });
      this._sendJson(setup);
    });

    ws.on("message", (data) => {
      this._handleMessage(data).catch((err) => {
        this.emit("error", err);
      });
    });

    ws.on("error", (err) => {
      this.emit("error", err);
    });

    ws.on("close", (code, reasonBuf) => {
      const reason = Buffer.isBuffer(reasonBuf) ? reasonBuf.toString("utf8") : String(reasonBuf || "");
      this.ready = false;
      this.ws = null;
      this.emit("close", { code, reason, closedByUser: this.closedByUser });
      this.emit("state", "idle");
    });
  }

  disconnect() {
    this.closedByUser = true;
    this.ready = false;
    if (this.ws) {
      try {
        this.ws.close(1000, "User stopped session");
      } catch {
        // Ignore close errors.
      }
      this.ws = null;
    }
    this.emit("state", "idle");
  }

  _sendJson(obj) {
    if (!this.ws || this.ws.readyState !== 1) return false;
    this.ws.send(JSON.stringify(obj));
    return true;
  }

  sendAudioChunk(base64Pcm16k) {
    if (!this.ready || !base64Pcm16k) return false;
    return this._sendJson({
      realtimeInput: {
        audio: {
          data: base64Pcm16k,
          mimeType: "audio/pcm;rate=16000",
        },
      },
    });
  }

  sendVideoFrame(base64Jpeg, mimeType = "image/jpeg") {
    if (!this.ready || !base64Jpeg) return false;
    return this._sendJson({
      realtimeInput: {
        video: {
          data: base64Jpeg,
          mimeType,
        },
      },
    });
  }

  sendText(text) {
    const clean = String(text || "").trim();
    if (!this.ready || !clean) return false;
    return this._sendJson({
      realtimeInput: { text: clean },
    });
  }

  sendToolResponse(functionResponses) {
    return this._sendJson({
      toolResponse: { functionResponses },
    });
  }

  async _handleMessage(rawData) {
    const text = Buffer.isBuffer(rawData) ? rawData.toString("utf8") : String(rawData);
    let msg;
    try {
      msg = JSON.parse(text);
    } catch {
      return;
    }

    if (msg.setupComplete) {
      this.ready = true;
      this.emit("ready");
      this.emit("state", "listening");
      return;
    }

    if (msg.goAway) {
      this.emit("goAway", msg.goAway);
      return;
    }

    if (msg.serverContent) {
      const sc = msg.serverContent;

      if (sc.interrupted) {
        this.emit("interrupted");
        this.emit("state", "listening");
      }

      if (sc.inputTranscription && sc.inputTranscription.text) {
        this.emit("inputTranscript", sc.inputTranscription.text);
      }

      if (sc.outputTranscription && sc.outputTranscription.text) {
        this.emit("outputTranscript", sc.outputTranscription.text);
      }

      const parts = sc.modelTurn && Array.isArray(sc.modelTurn.parts) ? sc.modelTurn.parts : [];
      for (const part of parts) {
        if (part.inlineData && part.inlineData.data) {
          this.emit("state", "speaking");
          this.emit("audio", {
            data: part.inlineData.data,
            mimeType: part.inlineData.mimeType || "audio/pcm;rate=24000",
          });
        } else if (part.text) {
          this.emit("outputTranscript", part.text);
        }
      }

      if (sc.turnComplete) {
        this.emit("turnComplete");
        this.emit("state", "listening");
      }
    }

    if (msg.toolCall && Array.isArray(msg.toolCall.functionCalls)) {
      this.emit("state", "thinking");
      const responses = [];
      for (const fc of msg.toolCall.functionCalls) {
        this.emit("toolStart", { id: fc.id, name: fc.name, args: fc.args || {} });
        let result;
        try {
          if (!this.onToolCall) {
            result = { ok: false, error: "No tool handler configured." };
          } else {
            result = await this.onToolCall(fc.name, fc.args || {});
          }
        } catch (err) {
          result = { ok: false, error: err.message || String(err) };
        }
        this.emit("toolDone", { id: fc.id, name: fc.name, result });
        responses.push({
          id: fc.id,
          name: fc.name,
          response: { result },
        });
      }
      this.sendToolResponse(responses);
    }
  }
}

module.exports = {
  DEFAULT_WS_ENDPOINT,
  GeminiLiveClient,
  buildSetupMessage,
};
