"use strict";

const assert = require("node:assert/strict");
const { test } = require("node:test");
const { pickElement } = require("../src/main/uia-win");
const { toOpenAiTools, runFallbackChatTurn } = require("../src/main/fallback-agent");
const { parseLocalCommand } = require("../src/main/local-commands");

test("pickElement disambiguates Hindi/English spatial and ordinal selectors", () => {
  const buttons = [
    { name: "Review", x: 100, y: 200, w: 80, h: 30 },
    { name: "Review", x: 500, y: 200, w: 80, h: 30 },
    { name: "Review", x: 300, y: 600, w: 80, h: 30 },
  ];
  assert.equal(pickElement(buttons, "left wala").index, 0);
  assert.equal(pickElement(buttons, "right wala").index, 1);
  assert.equal(pickElement(buttons, "neeche wala").index, 2);
  assert.equal(pickElement(buttons, "doosra").index, 1);
  assert.equal(pickElement(buttons, "3").index, 2);
});

test("expanded local commands handle new tab, half scroll, background snap, and button clicks", () => {
  assert.equal(parseLocalCommand("naye tab mein YouTube kholo").args.url, "https://www.youtube.com");
  assert.equal(parseLocalCommand("tab band karo").args.keys, "ctrl+w");
  assert.equal(parseLocalCommand("aadha page neeche scroll karo").args.amount, 12);
  assert.equal(parseLocalCommand("in the background snap notepad left").args.keepFocus, true);
  assert.equal(parseLocalCommand("Review button par mouse le jao").tool, "click_element_by_name");
  assert.equal(parseLocalCommand("Review button par mouse le jao").args.action, "hover");
  assert.equal(parseLocalCommand("Save button pe click karo").args.action, "click");
});

test("fallback-agent converts Gemini schemas and runs OpenRouter/DeepSeek tool loop", async () => {
  const converted = toOpenAiTools([
    { name: "open_this_pc", description: "Open PC", parameters: { type: "OBJECT", properties: {} } },
  ]);
  assert.equal(converted[0].function.parameters.type, "object");

  let callNum = 0;
  const fakeFetch = async () => {
    callNum++;
    if (callNum === 1) {
      return {
        ok: true,
        json: async () => ({
          choices: [
            {
              message: {
                role: "assistant",
                tool_calls: [{ id: "tc1", function: { name: "open_this_pc", arguments: "{}" } }],
              },
            },
          ],
        }),
      };
    }
    return {
      ok: true,
      json: async () => ({ choices: [{ message: { role: "assistant", content: "Ho gaya sir!" } }] }),
    };
  };

  let ran = false;
  const res = await runFallbackChatTurn({
    provider: "openrouter",
    apiKey: "or-test",
    userText: "PC khol de",
    geminiDeclarations: [{ name: "open_this_pc", description: "Open PC" }],
    onToolCall: async () => {
      ran = true;
      return { ok: true };
    },
    fetchImpl: fakeFetch,
  });

  assert.equal(ran, true);
  assert.equal(res.text, "Ho gaya sir!");
});
