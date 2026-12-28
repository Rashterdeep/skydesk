"use strict";

// Instant zero-key local command parser for Hindi, Hinglish, Haryanvi, and English.
// Executes common desktop actions in <100ms even with no Gemini API key configured.

function parseLocalCommand(rawText) {
  const text = String(rawText || "").trim();
  if (!text) return null;
  const lower = text.toLowerCase();

  // Open This PC / My Computer
  if (/(^|\b)(open|khol|kholo|khol de)\s+(this pc|my computer|pc|computer)(\b|$)/.test(lower) ||
      /^(this pc|my computer|pc khol de|pc khol|computer khol de)$/.test(lower)) {
    return { tool: "open_this_pc", args: {}, reply: "Ji sir, This PC khol diya." };
  }

  // Known apps (English + Hindi/Hinglish/Haryanvi phrasing)
  const appMap = [
    ["chrome", "chrome", "Chrome"],
    ["google chrome", "chrome", "Google Chrome"],
    ["notepad", "notepad", "Notepad"],
    ["calculator", "calculator", "Calculator"],
    ["calc", "calculator", "Calculator"],
    ["paint", "paint", "Paint"],
    ["vs code", "vscode", "VS Code"],
    ["vscode", "vscode", "VS Code"],
    ["terminal", "terminal", "Terminal"],
    ["whatsapp", "whatsapp", "WhatsApp"],
    ["spotify", "spotify", "Spotify"],
    ["settings", "settings", "Settings"],
    ["task manager", "task manager", "Task Manager"],
    ["downloads", "downloads", "Downloads"],
    ["documents", "documents", "Documents"],
    ["desktop", "desktop", "Desktop"],
  ];

  for (const [alias, target, label] of appMap) {
    const patterns = [
      new RegExp(`^(?:open|launch|start|khol|kholo)\\s+${alias}$`),
      new RegExp(`^${alias}\\s+(?:khol|kholo|khol de|open kar|open kar de|chalu kar|laga de)$`),
    ];
    if (patterns.some((re) => re.test(lower))) {
      if (["downloads", "documents", "desktop"].includes(target)) {
        return { tool: "open_path", args: { path: target }, reply: `Ho gaya sir, ${label} folder khol diya.` };
      }
      return { tool: "launch_app", args: { app_name: target }, reply: `Ji sir, ${label} khol raha hoon.` };
    }
  }

  // Side by side window arrangement
  const sbs = lower.match(/^(.+?)\s+(?:aur|and)\s+(.+?)\s+(?:side by side|saath mein|barabar)/);
  if (sbs) {
    return {
      tool: "arrange_windows",
      args: { mode: "side_by_side", appA: sbs[1].trim(), appB: sbs[2].trim() },
      reply: `Thik hai sir, ${sbs[1].trim()} aur ${sbs[2].trim()} side by side laga diye.`,
    };
  }

  // Scroll commands
  if (/(scroll down|neeche scroll|niche scroll|page neeche)/.test(lower)) {
    return { tool: "scroll_screen", args: { direction: "down", amount: 6 }, reply: "Ok sir, neeche scroll kar diya." };
  }
  if (/(scroll up|upar scroll|page upar)/.test(lower)) {
    return { tool: "scroll_screen", args: { direction: "up", amount: 6 }, reply: "Ok sir, upar scroll kar diya." };
  }

  // Screenshot
  if (/(take screenshot|screenshot lo|screenshot le|capture screen)/.test(lower)) {
    return { tool: "take_screenshot", args: {}, reply: "Ho gaya sir, screenshot Pictures/SkyDesk mein save kar diya." };
  }

  // Quick URL sites
  if (/(youtube khol|open youtube)/.test(lower)) {
    return { tool: "open_url", args: { url: "https://www.youtube.com" }, reply: "Ji sir, YouTube khol diya." };
  }
  if (/(gmail khol|open gmail)/.test(lower)) {
    return { tool: "open_url", args: { url: "https://mail.google.com" }, reply: "Ji sir, Gmail khol diya." };
  }

  return null;
}

module.exports = { parseLocalCommand };
