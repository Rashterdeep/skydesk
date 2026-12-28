"use strict";

const { execFile } = require("node:child_process");
const desktop = require("./desktop-win");
const web = require("./web-builder");

const HIGH_RISK_TOOLS = new Set(["delete_path", "whatsapp_send_message", "whatsapp_call", "run_shell_command"]);

const FUNCTION_DECLARATIONS = [
  { name: "open_this_pc", description: "Open This PC / File Explorer.", parameters: { type: "OBJECT", properties: {} } },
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
    description: "Arrange windows side by side, snap left/right, maximize, minimize, or restore.",
    parameters: {
      type: "OBJECT",
      properties: {
        mode: { type: "STRING", enum: ["side_by_side", "left", "right", "maximize", "minimize", "restore"] },
        appA: { type: "STRING", description: "First window name (optional, defaults to active window)." },
        appB: { type: "STRING", description: "Second window name for side_by_side." },
      },
      required: ["mode"],
    },
  },
  {
    name: "move_mouse",
    description: "Move the mouse cursor to screen coordinates (x, y).",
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
      properties: {
        direction: { type: "STRING", enum: ["up", "down"] },
        amount: { type: "NUMBER" },
      },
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
    description: "Press a keyboard shortcut such as 'ctrl+t', 'ctrl+l', 'alt+tab', 'enter', 'esc'.",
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

function createToolDispatcher({ settingsStore, requestApproval, captureScreenshot }) {
  return async function executeTool(name, args = {}) {
    const settings = settingsStore.data;
    if (name === "run_shell_command" && !settings.allowShellCommands) {
      return { ok: false, error: "Shell commands are disabled in Settings." };
    }
    if (HIGH_RISK_TOOLS.has(name) && settings.confirmHighRisk && requestApproval) {
      const approved = await requestApproval(name, args);
      if (!approved) return { ok: false, cancelled: true, error: `User cancelled ${name}.` };
    }

    switch (name) {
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
      case "arrange_windows":
        return desktop.arrangeWindows(args);
      case "move_mouse":
        return desktop.moveMouse(args.x, args.y);
      case "click_mouse":
        return desktop.clickMouse(args);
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
