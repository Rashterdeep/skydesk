"use strict";

const { execFile } = require("node:child_process");
const desktop = require("./desktop-win");
const { researchTopic } = require("./scheduler");
const uia = require("./uia-win");
const web = require("./web-builder");

const HIGH_RISK_TOOLS = new Set(["delete_path", "whatsapp_send_message", "whatsapp_call", "run_shell_command"]);

const FUNCTION_DECLARATIONS = [
  { name: "open_this_pc", description: "Open This PC / File Explorer.", parameters: { type: "OBJECT", properties: {} } },
  {
    name: "set_voice_reply",
    description: "Turn SkyDesk spoken voice replies ON or OFF (silent text-only mode when false).",
    parameters: { type: "OBJECT", properties: { enabled: { type: "BOOLEAN" } }, required: ["enabled"] },
  },
  {
    name: "launch_app",
    description: "Open any desktop app (Chrome, Notepad, VS Code, Calculator, WhatsApp, Spotify, Terminal, Settings).",
    parameters: { type: "OBJECT", properties: { app_name: { type: "STRING" } }, required: ["app_name"] },
  },
  {
    name: "open_url",
    description: "Open a website URL in the default browser.",
    parameters: { type: "OBJECT", properties: { url: { type: "STRING" } }, required: ["url"] },
  },
  { name: "list_windows", description: "List currently open application windows.", parameters: { type: "OBJECT", properties: {} } },
  {
    name: "arrange_windows",
    description: "Arrange windows side by side, snap left/right, maximize, minimize, or restore. Set keepFocus=true in background.",
    parameters: {
      type: "OBJECT",
      properties: {
        mode: { type: "STRING", enum: ["side_by_side", "left", "right", "maximize", "minimize", "restore"] },
        appA: { type: "STRING" },
        appB: { type: "STRING" },
        keepFocus: { type: "BOOLEAN" },
      },
      required: ["mode"],
    },
  },
  {
    name: "close_window",
    description: "Close an application window by name (or 'active' for the foreground window).",
    parameters: { type: "OBJECT", properties: { app_name: { type: "STRING" } } },
  },
  {
    name: "swap_windows",
    description: "Swap the left and right positions of two windows.",
    parameters: { type: "OBJECT", properties: { appA: { type: "STRING" }, appB: { type: "STRING" } } },
  },
  { name: "undo_layout", description: "Restore the previous window layout.", parameters: { type: "OBJECT", properties: {} } },
  {
    name: "find_ui_elements",
    description: "Find visible buttons, links, tabs, or inputs by accessible name (DPI-safe UI Automation) and highlight them.",
    parameters: {
      type: "OBJECT",
      properties: { query: { type: "STRING" }, windowTitle: { type: "STRING" } },
      required: ["query"],
    },
  },
  {
    name: "click_element_by_name",
    description: "Hover or click a visible UI element by name. Supports selector ('left wala', 'right wala', '1', '2').",
    parameters: {
      type: "OBJECT",
      properties: {
        name: { type: "STRING" },
        selector: { type: "STRING" },
        action: { type: "STRING", enum: ["click", "hover"] },
        windowTitle: { type: "STRING" },
      },
      required: ["name"],
    },
  },
  {
    name: "follow_up_pointer",
    description: "Follow up on the last hovered/matched UI element ('right wala', 'left wala', '2', 'ab ispe click kar do').",
    parameters: {
      type: "OBJECT",
      properties: { selector: { type: "STRING" }, action: { type: "STRING", enum: ["click", "hover"] } },
      required: ["action"],
    },
  },
  {
    name: "move_mouse",
    description: "Smoothly glide the cursor to screen coordinates (x, y).",
    parameters: { type: "OBJECT", properties: { x: { type: "NUMBER" }, y: { type: "NUMBER" } }, required: ["x", "y"] },
  },
  {
    name: "click_mouse",
    description: "Click the mouse (optionally at x, y, left/right, single/double click).",
    parameters: {
      type: "OBJECT",
      properties: {
        x: { type: "NUMBER" },
        y: { type: "NUMBER" },
        button: { type: "STRING", enum: ["left", "right"] },
        doubleClick: { type: "BOOLEAN" },
      },
    },
  },
  {
    name: "scroll_screen",
    description: "Scroll the active window up or down.",
    parameters: {
      type: "OBJECT",
      properties: { direction: { type: "STRING", enum: ["up", "down"] }, amount: { type: "NUMBER" } },
      required: ["direction"],
    },
  },
  {
    name: "type_text",
    description: "Type or paste text (supports Hindi/English/Unicode) into the focused input.",
    parameters: { type: "OBJECT", properties: { text: { type: "STRING" } }, required: ["text"] },
  },
  {
    name: "press_hotkey",
    description: "Press a keyboard shortcut such as 'ctrl+t', 'ctrl+w', 'ctrl+r', 'alt+left', 'enter', 'esc'.",
    parameters: { type: "OBJECT", properties: { keys: { type: "STRING" } }, required: ["keys"] },
  },
  { name: "take_screenshot", description: "Capture and save a screenshot PNG to Pictures/SkyDesk.", parameters: { type: "OBJECT", properties: {} } },
  {
    name: "list_folder",
    description: "List files and folders inside a path or shortcut ('desktop', 'documents', 'downloads').",
    parameters: { type: "OBJECT", properties: { path: { type: "STRING" } }, required: ["path"] },
  },
  {
    name: "open_path",
    description: "Open a folder or file with the default app.",
    parameters: { type: "OBJECT", properties: { path: { type: "STRING" } }, required: ["path"] },
  },
  {
    name: "read_file",
    description: "Read text from a file.",
    parameters: { type: "OBJECT", properties: { path: { type: "STRING" } }, required: ["path"] },
  },
  {
    name: "write_file",
    description: "Create, overwrite, or append text to a file.",
    parameters: {
      type: "OBJECT",
      properties: { path: { type: "STRING" }, content: { type: "STRING" }, append: { type: "BOOLEAN" } },
      required: ["path", "content"],
    },
  },
  {
    name: "edit_file",
    description: "Replace exact text inside an existing file.",
    parameters: {
      type: "OBJECT",
      properties: { path: { type: "STRING" }, old_text: { type: "STRING" }, new_text: { type: "STRING" } },
      required: ["path", "old_text", "new_text"],
    },
  },
  {
    name: "delete_path",
    description: "Delete a file or folder (asks user approval if enabled).",
    parameters: { type: "OBJECT", properties: { path: { type: "STRING" } }, required: ["path"] },
  },
  {
    name: "remember_preference",
    description: "Save a personal preference in local memory (e.g. browser=Edge, project=SkyDesk).",
    parameters: { type: "OBJECT", properties: { key: { type: "STRING" }, value: { type: "STRING" } }, required: ["key", "value"] },
  },
  {
    name: "recall_preference",
    description: "Recall a saved user preference from local memory.",
    parameters: { type: "OBJECT", properties: { key: { type: "STRING" } }, required: ["key"] },
  },
  {
    name: "forget_preference",
    description: "Forget a saved user preference.",
    parameters: { type: "OBJECT", properties: { key: { type: "STRING" } }, required: ["key"] },
  },
  {
    name: "search_memory",
    description: "Search recent local conversation history.",
    parameters: { type: "OBJECT", properties: { query: { type: "STRING" } }, required: ["query"] },
  },
  {
    name: "save_routine",
    description: "Save a reusable voice routine name mapped to a command.",
    parameters: { type: "OBJECT", properties: { name: { type: "STRING" }, command: { type: "STRING" } }, required: ["name", "command"] },
  },
  { name: "list_routines", description: "List all saved voice routines.", parameters: { type: "OBJECT", properties: {} } },
  {
    name: "schedule_reminder",
    description: "Schedule a one-time reminder (or delayed research) in minutes.",
    parameters: {
      type: "OBJECT",
      properties: {
        minutes: { type: "NUMBER" },
        message: { type: "STRING" },
        topic: { type: "STRING" },
      },
      required: ["minutes"],
    },
  },
  {
    name: "research_topic",
    description: "Fetch a concise Wikipedia summary (auto-selects Hindi Wikipedia for Devanagari queries).",
    parameters: { type: "OBJECT", properties: { topic: { type: "STRING" } }, required: ["topic"] },
  },
  {
    name: "whatsapp_save_contact",
    description: "Save a WhatsApp contact name and phone number with country code.",
    parameters: { type: "OBJECT", properties: { name: { type: "STRING" }, phone: { type: "STRING" } }, required: ["name", "phone"] },
  },
  {
    name: "whatsapp_send_message",
    description: "Send a WhatsApp message to a contact or phone number.",
    parameters: { type: "OBJECT", properties: { contact: { type: "STRING" }, message: { type: "STRING" } }, required: ["contact", "message"] },
  },
  {
    name: "whatsapp_call",
    description: "Place a WhatsApp voice or video call to a contact or phone number.",
    parameters: { type: "OBJECT", properties: { contact: { type: "STRING" }, video: { type: "BOOLEAN" } }, required: ["contact"] },
  },
  {
    name: "create_website_project",
    description: "Scaffold a responsive HTML/CSS/JS website project.",
    parameters: {
      type: "OBJECT",
      properties: {
        name: { type: "STRING" },
        title: { type: "STRING" },
        subtitle: { type: "STRING" },
        template: { type: "STRING", enum: ["landing", "portfolio", "saas", "blog"] },
      },
      required: ["name"],
    },
  },
  {
    name: "write_project_file",
    description: "Write or update a file inside a SkyDesk website project.",
    parameters: {
      type: "OBJECT",
      properties: { project_name: { type: "STRING" }, relative_path: { type: "STRING" }, content: { type: "STRING" } },
      required: ["project_name", "relative_path", "content"],
    },
  },
  {
    name: "preview_website_project",
    description: "Start a local preview server for a website project and open it in the browser.",
    parameters: { type: "OBJECT", properties: { project_name: { type: "STRING" } }, required: ["project_name"] },
  },
  {
    name: "video_edit",
    description: "Edit a video with FFmpeg (trim, resize to 9:16/16:9/1:1, extract_audio, subtitles).",
    parameters: {
      type: "OBJECT",
      properties: {
        action: { type: "STRING", enum: ["trim", "resize", "extract_audio", "subtitles"] },
        input_path: { type: "STRING" },
        start: { type: "STRING" },
        end: { type: "STRING" },
        preset: { type: "STRING", enum: ["16:9", "9:16", "1:1", "4:5"] },
        srt_path: { type: "STRING" },
        format: { type: "STRING", enum: ["mp3", "wav"] },
        output_path: { type: "STRING" },
      },
      required: ["action", "input_path"],
    },
  },
  {
    name: "run_shell_command",
    description: "Run a shell command (disabled unless allowed in Settings; requires approval).",
    parameters: { type: "OBJECT", properties: { command: { type: "STRING" } }, required: ["command"] },
  },
];

function createToolDispatcher({
  settingsStore,
  memoryStore = null,
  scheduler = null,
  requestApproval,
  captureScreenshot,
  onShowOverlay,
  onCursor,
  onSettingsUpdated,
}) {
  return async function executeTool(name, args = {}) {
    const settings = settingsStore.data;
    const cursorCb = settings.aiCursorEnabled !== false ? onCursor || null : null;
    if (name === "run_shell_command" && !settings.allowShellCommands) {
      return { ok: false, error: "Shell commands are disabled in Settings." };
    }
    if (HIGH_RISK_TOOLS.has(name) && settings.confirmHighRisk && requestApproval) {
      const approved = await requestApproval(name, args);
      if (!approved) return { ok: false, cancelled: true, error: `User cancelled ${name}.` };
    }

    switch (name) {
      case "instant_answer":
        return { ok: true, answer: args.answer };
      case "set_voice_reply": {
        const updated = settingsStore.update({ voiceReplyEnabled: Boolean(args.enabled) });
        if (onSettingsUpdated) onSettingsUpdated(updated);
        return { ok: true, voiceReplyEnabled: updated.voiceReplyEnabled };
      }
      case "open_this_pc":
        return desktop.openThisPc();
      case "launch_app":
        return desktop.launchApp(args.app_name);
      case "open_url": {
        const raw = String(args.url || "").trim();
        const url = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;
        desktop.openExternalTarget(url);
        return { ok: true, url };
      }
      case "list_windows":
        return desktop.listWindows();
      case "arrange_windows": {
        if (args.mode === "side_by_side" && args.appA && args.appB) {
          desktop.setLastLayout({ mode: "side_by_side", appA: args.appA, appB: args.appB });
        }
        return desktop.arrangeWindows(args);
      }
      case "close_window":
        return desktop.closeWindow(args.app_name || "active");
      case "swap_windows":
        return desktop.swapWindows(args.appA, args.appB);
      case "undo_layout":
        return desktop.undoLayout();
      case "find_ui_elements": {
        const res = await uia.findUiElements({ query: args.query, windowTitle: args.windowTitle });
        if (res.ok && res.elements.length > 0 && onShowOverlay) onShowOverlay(res.elements);
        return res;
      }
      case "click_element_by_name":
        return uia.clickElementByName({
          name: args.name,
          selector: args.selector,
          action: args.action || "click",
          windowTitle: args.windowTitle,
          onMatches: onShowOverlay || null,
          onCursor: cursorCb,
        });
      case "follow_up_pointer":
        return uia.followUpPointer({
          selector: args.selector || "",
          action: args.action || "click",
          onMatches: onShowOverlay || null,
          onCursor: cursorCb,
        });
      case "move_mouse":
        return desktop.moveMouse(args.x, args.y, cursorCb);
      case "click_mouse":
        return desktop.clickMouse({ ...args, onCursor: cursorCb });
      case "scroll_screen":
        return desktop.scrollScreen(args.direction, args.amount);
      case "type_text":
        return desktop.typeText(args.text);
      case "press_hotkey":
        return desktop.pressHotkey(args.keys);
      case "take_screenshot":
        return captureScreenshot ? captureScreenshot() : { ok: false, error: "Screenshot handler unavailable." };
      case "list_folder":
        return desktop.listFolder(args.path);
      case "open_path": {
        const target = desktop.resolveUserPath(args.path);
        desktop.openExternalTarget(target);
        return { ok: true, path: target };
      }
      case "read_file":
        return desktop.readFile(args.path);
      case "write_file":
        return desktop.writeFile(args.path, args.content, Boolean(args.append));
      case "edit_file":
        return desktop.editFile(args.path, args.old_text, args.new_text);
      case "delete_path":
        return desktop.deletePath(args.path);
      case "remember_preference":
        return memoryStore ? memoryStore.setPreference(args.key, args.value) : { ok: false, error: "Memory unavailable." };
      case "recall_preference": {
        if (!memoryStore) return { ok: false, error: "Memory unavailable." };
        const res = memoryStore.getPreference(args.key);
        return res.ok ? { ...res, message: `Sir, ${res.key} = ${res.value}.` } : res;
      }
      case "forget_preference":
        return memoryStore ? memoryStore.forgetPreference(args.key) : { ok: false, error: "Memory unavailable." };
      case "search_memory":
        return memoryStore ? { ok: true, matches: memoryStore.searchHistory(args.query) } : { ok: false, error: "Memory unavailable." };
      case "save_routine":
        return memoryStore ? memoryStore.saveRoutine(args.name, args.command) : { ok: false, error: "Memory unavailable." };
      case "list_routines":
        return memoryStore ? { ok: true, routines: memoryStore.listRoutines() } : { ok: false, error: "Memory unavailable." };
      case "schedule_reminder":
        return scheduler
          ? scheduler.schedule({ minutes: args.minutes, message: args.message || "", topic: args.topic || "" })
          : { ok: false, error: "Scheduler unavailable." };
      case "research_topic": {
        const r = await researchTopic(args.topic);
        return r.ok ? { ...r, message: `${r.topic}: ${r.summary}` } : r;
      }
      case "whatsapp_save_contact": {
        const saved = settingsStore.saveWhatsappContact(args.name, args.phone);
        return { ok: true, saved };
      }
      case "whatsapp_send_message":
        return desktop.whatsappSendMessage(args.contact, args.message, settings.whatsappContacts);
      case "whatsapp_call":
        return desktop.whatsappCall(args.contact, Boolean(args.video), settings.whatsappContacts);
      case "create_website_project":
        return web.createWebsiteProject(settings.projectsDir, args);
      case "write_project_file":
        return web.writeProjectFile(settings.projectsDir, args);
      case "preview_website_project": {
        const res = await web.previewWebsiteProject(settings.projectsDir, args.project_name);
        if (res.ok) desktop.openExternalTarget(res.url);
        return res;
      }
      case "video_edit": {
        const built = desktop.buildFfmpegArgs({
          action: args.action,
          inputPath: args.input_path,
          start: args.start,
          end: args.end,
          preset: args.preset,
          outputPath: args.output_path,
          srtPath: args.srt_path,
          format: args.format,
        });
        return desktop.runFfmpeg(built.args, built.output);
      }
      case "run_shell_command":
        return new Promise((resolve) => {
          execFile(
            process.platform === "win32" ? "cmd.exe" : "sh",
            process.platform === "win32" ? ["/c", args.command] : ["-c", args.command],
            { timeout: 30000 },
            (err, stdout, stderr) => {
              resolve({ ok: !err, stdout: String(stdout || "").slice(0, 3000), stderr: String(stderr || "").slice(0, 1500) });
            }
          );
        });
      default:
        return { ok: false, error: `Unknown tool: ${name}` };
    }
  };
}

module.exports = { FUNCTION_DECLARATIONS, HIGH_RISK_TOOLS, createToolDispatcher };
