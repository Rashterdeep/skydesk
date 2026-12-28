"use strict";

// Instant zero-key local command parser for Hindi, Hinglish, Haryanvi, and English.
// Covers app launches, browser tabs, scrolling, window close/swap/undo, UI pointer follow-ups,
// voice math, reminders, research, memory, routines, and safety guards.

function evalVoiceMath(lower) {
  const m =
    lower.match(/(?:multiply|guna)\s+(-?\d+(?:\.\d+)?)\s+(?:by|x|×|and|se)?\s*(-?\d+(?:\.\d+)?)/) ||
    lower.match(/(-?\d+(?:\.\d+)?)\s+(?:multiply by|times|guna|into|\*|×)\s+(-?\d+(?:\.\d+)?)/);
  if (m) {
    const val = Number((Number(m[1]) * Number(m[2])).toFixed(6));
    return { tool: "instant_answer", args: { answer: String(val) }, reply: `Sir, jawab hai ${val}.` };
  }
  const add = lower.match(/(-?\d+(?:\.\d+)?)\s+(?:plus|add|\+|aur|jama)\s+(-?\d+(?:\.\d+)?)/);
  if (add) {
    const val = Number((Number(add[1]) + Number(add[2])).toFixed(6));
    return { tool: "instant_answer", args: { answer: String(val) }, reply: `Sir, jawab hai ${val}.` };
  }
  const sub = lower.match(/(-?\d+(?:\.\d+)?)\s+(?:minus|-|ghata)\s+(-?\d+(?:\.\d+)?)/);
  if (sub) {
    const val = Number((Number(sub[1]) - Number(sub[2])).toFixed(6));
    return { tool: "instant_answer", args: { answer: String(val) }, reply: `Sir, jawab hai ${val}.` };
  }
  const div = lower.match(/(-?\d+(?:\.\d+)?)\s+(?:divided by|divide by|\/|bhaag)\s+(-?\d+(?:\.\d+)?)/);
  if (div && Number(div[2]) !== 0) {
    const val = Number((Number(div[1]) / Number(div[2])).toFixed(6));
    return { tool: "instant_answer", args: { answer: String(val) }, reply: `Sir, jawab hai ${val}.` };
  }
  return null;
}

function parseLocalCommand(rawText, routines = null) {
  const text = String(rawText || "").trim();
  if (!text) return null;
  const lower = text.toLowerCase();

  // Safety guard: never misinterpret questions about the Delete key as a destructive action.
  if (/(where is|kahan hai|what does).*(delete key|delete button)/.test(lower)) {
    return null;
  }

  // Toggle voice output ON / OFF
  if (/^(mute|voice off|mute voice|chup ho jao|chup|awaaz band|awaaz band karo|bolna band karo|bolna band|silent mode)$/.test(lower)) {
    return { tool: "set_voice_reply", args: { enabled: false }, reply: "Thik hai sir, awaaz band kar di (ab sirf text reply)." };
  }
  if (/^(unmute|voice on|unmute voice|awaaz chalu|awaaz chalu karo|bolna chalu karo|bolna chalu|speak again)$/.test(lower)) {
    return { tool: "set_voice_reply", args: { enabled: true }, reply: "Ji sir, awaaz chalu kar di." };
  }

  // Exact match for saved user routine (e.g. "Work mode")
  if (routines && typeof routines.getRoutine === "function") {
    const routine = routines.getRoutine(lower);
    if (routine) {
      return parseLocalCommand(routine.command, null) || {
        tool: "instant_answer",
        args: { answer: routine.command },
        reply: `Running routine "${routine.name}"…`,
      };
    }
  }

  // Voice math ("multiply 23 by 7", "23 guna 7")
  const math = evalVoiceMath(lower);
  if (math) return math;

  // Save routine ("save routine Work mode as open Chrome and Notepad side by side")
  const saveRt = text.match(/^save routine\s+(.+?)\s+as\s+(.+)$/i);
  if (saveRt) {
    return {
      tool: "save_routine",
      args: { name: saveRt[1].trim(), command: saveRt[2].trim() },
      reply: `Ho gaya sir, "${saveRt[1].trim()}" routine save kar diya.`,
    };
  }

  // Memory preferences ("remember my browser is Edge", "what is my browser?", "forget my browser")
  const rem = text.match(/^remember(?:\s+my)?\s+([a-z0-9 _-]+?)\s+(?:is|=)\s+(.+)$/i);
  if (rem) {
    return {
      tool: "remember_preference",
      args: { key: rem[1].trim(), value: rem[2].trim() },
      reply: `Yaad rakh liya sir — ${rem[1].trim()} = ${rem[2].trim()}.`,
    };
  }
  const recall = text.match(/^what(?:'s| is)\s+my\s+([a-z0-9 _-]+?)\??$/i);
  if (recall) {
    return {
      tool: "recall_preference",
      args: { key: recall[1].trim() },
      reply: `Check kar raha hoon sir…`,
    };
  }
  const forget = text.match(/^forget(?:\s+my)?\s+([a-z0-9 _-]+)$/i);
  if (forget) {
    return {
      tool: "forget_preference",
      args: { key: forget[1].trim() },
      reply: `Thik hai sir, ${forget[1].trim()} bhula diya.`,
    };
  }

  // Reminders ("remind me in 10 minutes to stretch" / "10 minute baad yaad dilana chai")
  const remEn = lower.match(/^remind me in\s+(\d+(?:\.\d+)?)\s*(?:min|mins|minute|minutes)\s+(?:to\s+)?(.+)$/);
  if (remEn) {
    return {
      tool: "schedule_reminder",
      args: { minutes: Number(remEn[1]), message: remEn[2].trim() },
      reply: `Thik hai sir, ${remEn[1]} minute mein yaad dila dunga: ${remEn[2].trim()}.`,
    };
  }
  const remHi = lower.match(/^(\d+(?:\.\d+)?)\s*(?:min|minute)\s+(?:baad|mein)\s+yaad\s+(?:dilana|dila dena)\s+(.+)$/);
  if (remHi) {
    return {
      tool: "schedule_reminder",
      args: { minutes: Number(remHi[1]), message: remHi[2].trim() },
      reply: `Ji sir, ${remHi[1]} minute baad yaad dila dunga: ${remHi[2].trim()}.`,
    };
  }

  // Research ("research Mars in the background" / "search about Mars")
  const resTopic = lower.match(/^research\s+(.+?)(?:\s+in the background|\s+background mein)?$/);
  if (resTopic) {
    return {
      tool: "research_topic",
      args: { topic: resTopic[1].trim() },
      reply: `Ji sir, "${resTopic[1].trim()}" ke baare mein research kar raha hoon.`,
    };
  }

  // Follow-up pointer commands ("right wala", "left wala", "upar wala", "neeche wala", "ab ispe click kar do")
  if (/^(ab\s+)?(ispe|iss? pe|uspe|it)\s*(click|click kar|click karo|click kar de|click kar do|daba do)$/.test(lower) ||
      /^(click it|click this|ab click karo|ab click kar do)$/.test(lower)) {
    return {
      tool: "follow_up_pointer",
      args: { action: "click", selector: "" },
      reply: "Ji sir, us button par click kar raha hoon.",
    };
  }
  const pickSel = lower.match(/^(right|left|top|bottom|upar|neeche|niche|first|second|third|pehla|doosra|dusra|teesra)\s*(?:wala|wali|one)?$/);
  if (pickSel) {
    return {
      tool: "follow_up_pointer",
      args: { action: "hover", selector: pickSel[1] },
      reply: `Ok sir, ${pickSel[1]} wale par pointer le gaya.`,
    };
  }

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

  // Undo layout & swap windows
  if (/^(undo layout|layout undo|pehle jaisa kar|pehle jaisa karo)$/.test(lower)) {
    return { tool: "undo_layout", args: {}, reply: "Ho gaya sir, pichla layout wapas laga diya." };
  }
  const swapMatch = lower.match(/^swap\s+(.+?)\s+(?:and|aur)\s+(.+)$/);
  if (swapMatch) {
    return {
      tool: "swap_windows",
      args: { appA: swapMatch[1].trim(), appB: swapMatch[2].trim() },
      reply: `Thik hai sir, ${swapMatch[1].trim()} aur ${swapMatch[2].trim()} swap kar diye.`,
    };
  }

  // Close window ("Chrome band kar de", "close Notepad")
  const closeMatch =
    lower.match(/^([a-z0-9 ]+?)\s+(?:band kar|band karo|band kar de|band kr de|close kar)$/) ||
    lower.match(/^close\s+([a-z0-9 ]+)$/);
  if (closeMatch && !/\btab\b/.test(closeMatch[1])) {
    const app = closeMatch[1].trim();
    return { tool: "close_window", args: { app_name: app }, reply: `Thik hai sir, ${app} band kar diya.` };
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
      maps: "https://maps.google.com",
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

  // Background window snap / minimize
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

  // Direct UI button hover / click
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

  // Scroll commands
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

module.exports = { evalVoiceMath, parseLocalCommand };
