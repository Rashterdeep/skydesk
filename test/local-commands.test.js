"use strict";

const assert = require("node:assert/strict");
const { test } = require("node:test");
const { parseLocalCommand } = require("../src/main/local-commands");

test("parses Hindi, Hinglish, Haryanvi, and English zero-key local commands", () => {
  assert.equal(parseLocalCommand("PC khol de").tool, "open_this_pc");
  assert.equal(parseLocalCommand("Open This PC").tool, "open_this_pc");
  assert.equal(parseLocalCommand("Chrome kholo").args.app_name, "chrome");
  assert.equal(parseLocalCommand("open notepad").args.app_name, "notepad");
  assert.equal(parseLocalCommand("downloads khol de").tool, "open_path");
  assert.deepEqual(parseLocalCommand("Chrome aur Notepad side by side laga do").args, {
    mode: "side_by_side",
    appA: "chrome",
    appB: "notepad",
    keepFocus: false,
  });
  assert.equal(parseLocalCommand("neeche scroll karo").args.direction, "down");
  assert.equal(parseLocalCommand("screenshot lo").tool, "take_screenshot");
  assert.equal(parseLocalCommand("What is the weather in Delhi?"), null);
});
