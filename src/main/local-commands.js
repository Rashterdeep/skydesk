"use strict";

// Instant zero-key local command parser for Hindi, Hinglish, Haryanvi, and English.
// Executes common desktop, browser, window-snapping, and named button-click actions in <100ms.

function parseLocalCommand(rawText) {
  const text = String(rawText || "").trim();
  if (!text) return null;
  const lower = text.toLowerCase();

  // Open This PC / My Computer
  if (
    /(^|\b)(open|khol|kholo|khol de)\s+(this pc|my computer|pc|computer)(\b|$)/.test(lower) ||
    /^(this pc|my computer|pc khol de|pc khol|computer khol de)$/.test(lower)
  ) {
    return { tool: "open_this_pc", args: {}, reply: "Ji sir, This PC khol diya." };
  }

  // Quick AI cursor test / center
  if (/^(test cursor|cursor test|mouse center|cursor center|cursor dikhao)$/.test(lower)) {
    return { tool: "move_mouse", args: { x: 640, y: 360 }, reply: "Ji sir, SkyDesk AI Cursor ready hai!" };
  }

  // Open site in a new tab ("naye tab mein youtube kholo" / "open youtube in new tab")
  const newTabSite =
    lower.match(/(?:naye tab mein|new tab mein|new tab me)\s+([a-z0-9.-]+)\s+(?:khol|kholo|open)/) ||
    lower.match(/open\s+([a-z0-9.-]+)\s+in\s+(?:a\s+)?new tab/);
  if (newTabSite) {
    const site = newTabSite[1].trim();
    const urlMap = {
      youtube: "https://www.youtube.com",
      gmail: "https://mail.google.com",
      google: "https://www.google.com",
      github: "https://github.com",
      whatsapp: "https://web.whatsapp.com",
      instagram: "https://www.instagram.com",
      chatgpt: "https://chatgpt.com",
    };
    const url = urlMap[site] || (site.includes(".") ? `https://${site}` : `https://www.google.com/search?q=${encodeURIComponent(site)}`);
    return { tool: "open_url", args: { url }, reply: `Ji sir, naye tab mein ${site} khol diya.` };
  }

  // Browser tab & navigation shortcuts
  if (/^(new tab|naya tab|naye tab kholo|tab kholo)$/.test(lower)) {
    return { tool: "press_hotkey", args: { keys: "ctrl+t" }, reply: "Ji sir, naya tab khol diya." };
  }
  if (/^(close tab|tab band|tab band karo|band karo tab)$/.test(lower)) {
    return { tool: "press_hotkey", args: { keys: "ctrl+w" }, reply: "Ok sir, tab band kar diya." };
  }
  if (/^(refresh|reload|page refresh|refresh karo|refresh kar)$/.test(lower)) {
    return { tool: "press_hotkey", args: { keys: "ctrl+r" }, reply: "Ho gaya sir, refresh kar diya." };
  }
  if (/^(go back|back|peeche jao|piche jao|back jao)$/.test(lower)) {
    return { tool: "press_hotkey", args: { keys: "alt+left" }, reply: "Ji sir, peeche aa gaye." };
  }
  if (/^(go forward|forward|aage jao)$/.test(lower)) {
    return { tool: "press_hotkey", args: { keys: "alt+right" }, reply: "Ji sir, aage aa gaye." };
  }

  // Background window snap / minimize ("in the background, snap notepad left" / "background mein chrome minimize")
  const keepFocus = /(in the background|background mein|background me|bina focus)/.test(lower);
  const minMatch = lower.match(/(?:minimize|chhota kar|neeche kar)\s+([a-z0-9 ]+?)(?:\s*$|\s+ko)/);
  if (minMatch && !/chrome aur|notepad aur/.test(lower)) {
    const app = minMatch[1].replace(/in the background|background mein|background me/g, "").trim();
    if (app) {
      return {
        tool: "arrange_windows",
        args: { mode: "minimize", appA: app, keepFocus: true },
        reply: `Thik hai sir, ${app} minimize kar diya.`,
      };
    }
  }
  const snapLeft = lower.match(/(?:snap|laga|move)\s+([a-z0-9 ]+?)\s+(?:left|baayen)/);
  if (snapLeft) {
    const app = snapLeft[1].trim();
    return {
      tool: "arrange_windows",
      args: { mode: "left", appA: app, keepFocus },
      reply: `Ji sir, ${app} left side laga diya.`,
    };
  }
  const snapRight = lower.match(/(?:snap|laga|move)\s+([a-z0-9 ]+?)\s+(?:right|daayen)/);
  if (snapRight) {
    const app = snapRight[1].trim();
    return {
      tool: "arrange_windows",
      args: { mode: "right", appA: app, keepFocus },
      reply: `Ji sir, ${app} right side laga diya.`,
    };
  }

  // Side by side window arrangement
  const sbs = lower.match(/^(.+?)\s+(?:aur|and)\s+(.+?)\s+(?:side by side|saath mein|barabar)/);
  if (sbs) {
    return {
      tool: "arrange_windows",
      args: { mode: "side_by_side", appA: sbs[1].trim(), appB: sbs[2].trim(), keepFocus },
      reply: `Thik hai sir, ${sbs[1].trim()} aur ${sbs[2].trim()} side by side laga diye.`,
    };
  }

  // Direct UI button hover / click ("Review button par mouse le jao" / "Click Save button")
  const hoverBtn = lower.match(/^(.+?)\s+(?:button|link)?\s*(?:par|pe)\s+mouse\s+(?:le jao|lejao|rakh|rakho)/);
  if (hoverBtn) {
    const name = hoverBtn[1].replace(/\b(button|link)\b/g, "").trim();
    return {
      tool: "click_element_by_name",
      args: { name, action: "hover" },
      reply: `Ji sir, "${name}" par mouse le ja raha hoon.`,
    };
  }
  const clickBtn =
    lower.match(/^click\s+(?:on\s+)?(?:the\s+)?(.+?)(?:\s+button|\s+link)?$/) ||
    lower.match(/^(.+?)\s+(?:button|link)\s*(?:par|pe)?\s*(?:click kar|click karo|daba do|daba de)$/);
  if (clickBtn) {
    const name = clickBtn[1].trim();
    return {
      tool: "click_element_by_name",
      args: { name, action: "click" },
      reply: `Ho gaya sir, "${name}" pe click kar diya.`,
    };
  }

  // Known apps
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

  // Scroll commands (including "aadha page neeche scroll karo")
  if (/(aadha page|half page).*(neeche|niche|down)/.test(lower)) {
    return { tool: "scroll_screen", args: { direction: "down", amount: 12 }, reply: "Ok sir, aadha page neeche scroll kar diya." };
  }
  if (/(aadha page|half page).*(upar|up)/.test(lower)) {
    return { tool: "scroll_screen", args: { direction: "up", amount: 12 }, reply: "Ok sir, aadha page upar scroll kar diya." };
  }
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
