"use strict";

const assert = require("node:assert/strict");
const { test } = require("node:test");
const { buildSystemInstruction } = require("../src/main/prompts");

test("buildSystemInstruction includes Hindi/Haryanvi style and custom honorific", () => {
  const text = buildSystemInstruction({
    languageMode: "haryanvi",
    honorific: "boss",
    projectsDir: "C:\\SkyDeskProjects",
  });
  assert.match(text, /boss/);
  assert.match(text, /khol de/i);
  assert.match(text, /arrange_windows/);
});
