"use strict";

const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { execFile, spawn } = require("node:child_process");

const IS_WIN = process.platform === "win32";

const KNOWN_FOLDERS = {
  home: () => os.homedir(),
  desktop: () => path.join(os.homedir(), "Desktop"),
  documents: () => path.join(os.homedir(), "Documents"),
  docs: () => path.join(os.homedir(), "Documents"),
  downloads: () => path.join(os.homedir(), "Downloads"),
  pictures: () => path.join(os.homedir(), "Pictures"),
  photos: () => path.join(os.homedir(), "Pictures"),
  videos: () => path.join(os.homedir(), "Videos"),
  music: () => path.join(os.homedir(), "Music"),
};

const WINDOWS_APPS = {
  chrome: "chrome",
  "google chrome": "chrome",
  edge: "msedge",
  firefox: "firefox",
  notepad: "notepad.exe",
  calc: "calc.exe",
  calculator: "calc.exe",
  paint: "mspaint.exe",
  explorer: "explorer.exe",
  "file explorer": "explorer.exe",
  "this pc": "explorer.exe shell:MyComputerFolder",
  vscode: "code",
  "vs code": "code",
  code: "code",
  terminal: "wt.exe",
  cmd: "cmd.exe",
  powershell: "powershell.exe",
  settings: "ms-settings:",
  "task manager": "taskmgr.exe",
  whatsapp: "whatsapp:",
  spotify: "spotify:",
  vlc: "vlc",
};

function resolveUserPath(rawPath = "") {
  const cleaned = String(rawPath).trim().replace(/^["']|["']$/g, "");
  if (!cleaned) return os.homedir();
  const lower = cleaned.toLowerCase();
  if (KNOWN_FOLDERS[lower]) return KNOWN_FOLDERS[lower]();
  for (const [key, fn] of Object.entries(KNOWN_FOLDERS)) {
    if (lower.startsWith(`${key}/`) || lower.startsWith(`${key}\\`)) {
      return path.resolve(fn(), cleaned.slice(key.length + 1));
    }
  }
  return path.resolve(cleaned.replace(/^~(?=$|[\\/])/, os.homedir()));
}

function runPowerShell(script, timeoutMs = 15000) {
  return new Promise((resolve, reject) => {
    if (!IS_WIN) {
      return resolve({ ok: false, stdout: "", stderr: "PowerShell automation requires Windows." });
    }
    const encoded = Buffer.from(script, "utf16le").toString("base64");
    execFile(
      "powershell.exe",
      ["-STA", "-NoProfile", "-NonInteractive", "-WindowStyle", "Hidden", "-EncodedCommand", encoded],
      { timeout: timeoutMs, maxBuffer: 4 * 1024 * 1024 },
      (err, stdout, stderr) => {
        if (err) {
          resolve({ ok: false, stdout: String(stdout || ""), stderr: String(stderr || err.message) });
        } else {
          resolve({ ok: true, stdout: String(stdout || "").trim(), stderr: String(stderr || "").trim() });
        }
      }
    );
  });
}

function escapePsSingle(s) {
  return String(s).replace(/'/g, "''");
}

function normalizePhone(raw) {
  const cleaned = String(raw || "").trim();
  const hasPlus = cleaned.startsWith("+");
  const digits = cleaned.replace(/\D/g, "");
  if (!digits) return "";
  return hasPlus ? `+${digits}` : digits;
}

function resolveContact(contact, contacts = {}) {
  const query = String(contact || "").trim();
  if (!query) return { name: "", phone: null };
  const entries = Object.entries(contacts);
  const exact = entries.find(([k]) => k.toLowerCase() === query.toLowerCase());
  if (exact) return { name: exact[0], phone: normalizePhone(exact[1]).replace(/^\+/, "") };
  const partial = entries.filter(([k]) => k.toLowerCase().includes(query.toLowerCase()));
  if (partial.length === 1) {
    return { name: partial[0][0], phone: normalizePhone(partial[0][1]).replace(/^\+/, "") };
  }
  const digits = query.replace(/\D/g, "");
  if (digits.length >= 7) return { name: query, phone: digits };
  return { name: query, phone: null };
}

function buildFfmpegArgs({ action, inputPath, start, end, preset, outputPath, srtPath, format }) {
  const src = resolveUserPath(inputPath);
  const ext = path.extname(src) || ".mp4";
  const base = path.basename(src, ext);
  const dir = path.dirname(src);

  if (action === "trim") {
    const out = outputPath ? resolveUserPath(outputPath) : path.join(dir, `${base}_trimmed${ext}`);
    const args = ["-y", "-ss", String(start || "0"), "-i", src];
    if (end) args.push("-to", String(end));
    args.push("-c", "copy", out);
    return { args, output: out };
  }
  if (action === "resize") {
    const presets = { "16:9": [1920, 1080], "9:16": [1080, 1920], "1:1": [1080, 1080], "4:5": [1080, 1350] };
    const [w, h] = presets[preset] || presets["9:16"];
    const tag = String(preset || "9:16").replace(":", "x");
    const out = outputPath ? resolveUserPath(outputPath) : path.join(dir, `${base}_${tag}${ext}`);
    const vf = `scale=${w}:${h}:force_original_aspect_ratio=decrease,pad=${w}:${h}:(ow-iw)/2:(oh-ih)/2`;
    return { args: ["-y", "-i", src, "-vf", vf, "-c:a", "copy", out], output: out };
  }
  if (action === "extract_audio") {
    const fmt = String(format || "mp3").toLowerCase().replace(/^\./, "");
    const out = outputPath ? resolveUserPath(outputPath) : path.join(dir, `${base}_audio.${fmt}`);
    return {
      args: ["-y", "-i", src, "-vn", ...(fmt === "wav" ? ["-acodec", "pcm_s16le"] : ["-acodec", "libmp3lame", "-q:a", "2"]), out],
      output: out,
    };
  }
  if (action === "subtitles") {
    const srt = resolveUserPath(srtPath || "");
    const out = outputPath ? resolveUserPath(outputPath) : path.join(dir, `${base}_captioned${ext}`);
    const esc = srt.replace(/\\/g, "/").replace(/:/g, "\\:");
    return { args: ["-y", "-i", src, "-vf", `subtitles='${esc}'`, "-c:a", "copy", out], output: out };
  }
  throw new Error(`Unsupported FFmpeg action: ${action}`);
}

function runFfmpeg(args, output) {
  return new Promise((resolve) => {
    execFile("ffmpeg", args, { timeout: 180000 }, (err, _stdout, stderr) => {
      if (err) {
        const hint = /ENOENT/i.test(err.message)
          ? "FFmpeg not installed. Install on Windows with: winget install Gyan.FFmpeg"
          : String(stderr || err.message).slice(-600);
        return resolve({ ok: false, error: hint });
      }
      resolve({ ok: true, output });
    });
  });
}

function openExternalTarget(target) {
  if (IS_WIN) {
    spawn("cmd.exe", ["/c", "start", "", target], { detached: true, stdio: "ignore" }).unref();
  } else if (process.platform === "darwin") {
    spawn("open", [target], { detached: true, stdio: "ignore" }).unref();
  } else {
    spawn("xdg-open", [target], { detached: true, stdio: "ignore" }).unref();
  }
}

async function openThisPc() {
  if (IS_WIN) {
    spawn("explorer.exe", ["shell:MyComputerFolder"], { detached: true, stdio: "ignore" }).unref();
    return { ok: true, message: "Opened This PC." };
  }
  openExternalTarget(os.homedir());
  return { ok: true, message: "Opened home folder." };
}

async function launchApp(appName) {
  const key = String(appName || "").trim().toLowerCase();
  if (!key) return { ok: false, error: "Application name is empty." };
  if (key === "this pc" || key === "my computer") return openThisPc();

  if (IS_WIN) {
    const mapped = WINDOWS_APPS[key] || appName.trim();
    if (mapped.startsWith("explorer.exe ")) {
      const parts = mapped.split(" ");
      spawn(parts[0], parts.slice(1), { detached: true, stdio: "ignore" }).unref();
    } else {
      openExternalTarget(mapped);
    }
    return { ok: true, app: appName, launched: mapped };
  }
  spawn(key, [], { detached: true, stdio: "ignore" }).on("error", () => {}).unref();
  return { ok: true, app: appName };
}

async function moveMouse(x, y, onCursor = null, label = "Pointing") {
  const xi = Math.round(Number(x));
  const yi = Math.round(Number(y));
  if (onCursor) onCursor({ x: xi, y: yi, label, click: false });
  const ps = `
Add-Type -AssemblyName System.Windows.Forms
$cur = [System.Windows.Forms.Cursor]::Position
$steps = 12
for ($i = 1; $i -le $steps; $i++) {
  $t = $i / $steps
  $ease = 1 - [Math]::Pow(1 - $t, 3)
  $nx = [int]($cur.X + (${xi} - $cur.X) * $ease)
  $ny = [int]($cur.Y + (${yi} - $cur.Y) * $ease)
  [System.Windows.Forms.Cursor]::Position = New-Object System.Drawing.Point($nx, $ny)
  Start-Sleep -Milliseconds 12
}
`;
  const res = await runPowerShell(ps);
  return res.ok ? { ok: true, x: xi, y: yi } : { ok: false, error: res.stderr };
}

async function clickMouse({ x, y, button = "left", doubleClick = false, onCursor = null } = {}) {
  if (onCursor && x !== undefined && y !== undefined) {
    onCursor({
      x: Math.round(Number(x)),
      y: Math.round(Number(y)),
      label: doubleClick ? "Double click" : button === "right" ? "Right click" : "Clicking",
      click: true,
    });
  }
  const moveCmd =
    x !== undefined && y !== undefined
      ? `
$cur = [System.Windows.Forms.Cursor]::Position
$steps = 12
for ($i = 1; $i -le $steps; $i++) {
  $t = $i / $steps
  $ease = 1 - [Math]::Pow(1 - $t, 3)
  $nx = [int]($cur.X + (${Math.round(x)} - $cur.X) * $ease)
  $ny = [int]($cur.Y + (${Math.round(y)} - $cur.Y) * $ease)
  [System.Windows.Forms.Cursor]::Position = New-Object System.Drawing.Point($nx, $ny)
  Start-Sleep -Milliseconds 12
}
Start-Sleep -Milliseconds 40;`
      : "";
  const isRight = String(button).toLowerCase() === "right";
  const down = isRight ? "0x08" : "0x02";
  const up = isRight ? "0x10" : "0x04";
  const clicks = doubleClick ? 2 : 1;
  const ps = `
Add-Type -AssemblyName System.Windows.Forms
Add-Type -MemberDefinition '[DllImport("user32.dll")] public static extern void mouse_event(int f, int dx, int dy, int d, int i);' -Name Win32Mouse -Namespace SkyDesk
${moveCmd}
for ($i=0; $i -lt ${clicks}; $i++) {
  [SkyDesk.Win32Mouse]::mouse_event(${down}, 0, 0, 0, 0)
  Start-Sleep -Milliseconds 35
  [SkyDesk.Win32Mouse]::mouse_event(${up}, 0, 0, 0, 0)
  Start-Sleep -Milliseconds 50
}
`;
  const res = await runPowerShell(ps);
  return res.ok ? { ok: true, button, doubleClick, x, y } : { ok: false, error: res.stderr };
}

async function scrollScreen(direction = "down", amount = 5) {
  const dir = String(direction).toLowerCase();
  const delta = (dir === "up" ? 1 : -1) * Math.max(1, Math.min(20, Math.round(Number(amount) || 5))) * 120;
  const ps = `
Add-Type -MemberDefinition '[DllImport("user32.dll")] public static extern void mouse_event(int f, int dx, int dy, int d, int i);' -Name Win32Wheel -Namespace SkyDesk
[SkyDesk.Win32Wheel]::mouse_event(0x0800, 0, 0, ${delta}, 0)
`;
  const res = await runPowerShell(ps);
  return res.ok ? { ok: true, direction: dir, amount } : { ok: false, error: res.stderr };
}

async function typeText(text) {
  const clean = String(text || "");
  if (!clean) return { ok: false, error: "Text is empty." };
  const ps = `
Add-Type -AssemblyName System.Windows.Forms
Set-Clipboard -Value '${escapePsSingle(clean)}'
Start-Sleep -Milliseconds 40
[System.Windows.Forms.SendKeys]::SendWait('^v')
`;
  const res = await runPowerShell(ps);
  return res.ok ? { ok: true, length: clean.length } : { ok: false, error: res.stderr };
}

async function pressHotkey(keys) {
  // Accept simple combos like "ctrl+t", "alt+tab", "enter", "esc", "ctrl+l"
  const raw = String(keys || "").trim().toLowerCase();
  if (!raw) return { ok: false, error: "Keys cannot be empty." };
  const tokens = raw.split("+").map((t) => t.trim()).filter(Boolean);
  const special = {
    enter: "{ENTER}",
    return: "{ENTER}",
    esc: "{ESC}",
    escape: "{ESC}",
    tab: "{TAB}",
    space: " ",
    backspace: "{BACKSPACE}",
    delete: "{DELETE}",
    up: "{UP}",
    down: "{DOWN}",
    left: "{LEFT}",
    right: "{RIGHT}",
    home: "{HOME}",
    end: "{END}",
    pgup: "{PGUP}",
    pgdn: "{PGDN}",
  };
  let prefix = "";
  let mainKey = "";
  for (const t of tokens) {
    if (t === "ctrl" || t === "control") prefix += "^";
    else if (t === "alt") prefix += "%";
    else if (t === "shift") prefix += "+";
    else mainKey = special[t] || t;
  }
  const sendStr = `${prefix}${mainKey}`;
  const ps = `
Add-Type -AssemblyName System.Windows.Forms
[System.Windows.Forms.SendKeys]::SendWait('${escapePsSingle(sendStr)}')
`;
  const res = await runPowerShell(ps);
  return res.ok ? { ok: true, keys: raw } : { ok: false, error: res.stderr };
}

async function listWindows() {
  const ps = `
Get-Process | Where-Object { $_.MainWindowTitle -ne "" } |
  Select-Object ProcessName, MainWindowTitle, Id |
  ConvertTo-Json -Compress
`;
  const res = await runPowerShell(ps);
  if (!res.ok) return { ok: false, error: res.stderr };
  try {
    const parsed = res.stdout ? JSON.parse(res.stdout) : [];
    const list = Array.isArray(parsed) ? parsed : [parsed];
    return { ok: true, windows: list };
  } catch {
    return { ok: true, windows: [] };
  }
}

async function arrangeWindows({ mode = "side_by_side", appA = "", appB = "", keepFocus = false } = {}) {
  const safeA = escapePsSingle(appA);
  const safeB = escapePsSingle(appB);
  const safeMode = String(mode).toLowerCase();
  const restoreFocusFlag = keepFocus ? "$true" : "$false";
  const ps = `
Add-Type -AssemblyName System.Windows.Forms
Add-Type @'
using System;
using System.Runtime.InteropServices;
public class WinMove {
  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h, int cmd);
  [DllImport("user32.dll")] public static extern bool MoveWindow(IntPtr h, int x, int y, int w, int ht, bool r);
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
}
'@
function Find-Win($q) {
  if (-not $q) { return [WinMove]::GetForegroundWindow() }
  $p = Get-Process | Where-Object { $_.MainWindowHandle -ne 0 -and ($_.ProcessName -like "*$q*" -or $_.MainWindowTitle -like "*$q*") } | Select-Object -First 1
  if ($p) { return $p.MainWindowHandle }
  return [IntPtr]::Zero
}
$prevFg = [WinMove]::GetForegroundWindow()
$wa = [System.Windows.Forms.Screen]::PrimaryScreen.WorkingArea
$half = [int]($wa.Width / 2)
$mode = '${escapePsSingle(safeMode)}'
$hA = Find-Win '${safeA}'
if ($hA -eq [IntPtr]::Zero) { throw "Window not found: ${safeA}" }

if ($mode -eq 'side_by_side') {
  $hB = Find-Win '${safeB}'
  [WinMove]::ShowWindow($hA, 9) | Out-Null
  [WinMove]::MoveWindow($hA, $wa.Left, $wa.Top, $half, $wa.Height, $true) | Out-Null
  if ($hB -ne [IntPtr]::Zero) {
    [WinMove]::ShowWindow($hB, 9) | Out-Null
    [WinMove]::MoveWindow($hB, $wa.Left + $half, $wa.Top, $half, $wa.Height, $true) | Out-Null
  }
} elseif ($mode -eq 'left') {
  [WinMove]::ShowWindow($hA, 9) | Out-Null
  [WinMove]::MoveWindow($hA, $wa.Left, $wa.Top, $half, $wa.Height, $true) | Out-Null
} elseif ($mode -eq 'right') {
  [WinMove]::ShowWindow($hA, 9) | Out-Null
  [WinMove]::MoveWindow($hA, $wa.Left + $half, $wa.Top, $half, $wa.Height, $true) | Out-Null
} elseif ($mode -eq 'maximize') {
  [WinMove]::ShowWindow($hA, 3) | Out-Null
} elseif ($mode -eq 'minimize') {
  [WinMove]::ShowWindow($hA, 6) | Out-Null
} elseif ($mode -eq 'restore') {
  [WinMove]::ShowWindow($hA, 9) | Out-Null
}
if (${restoreFocusFlag} -and $prevFg -ne [IntPtr]::Zero -and $mode -ne 'minimize') {
  Start-Sleep -Milliseconds 30
  [WinMove]::SetForegroundWindow($prevFg) | Out-Null
}
if (${restoreFocusFlag} -and $prevFg -ne [IntPtr]::Zero -and $prevFg -ne $hA) {
  Start-Sleep -Milliseconds 30
  [WinMove]::SetForegroundWindow($prevFg) | Out-Null
}
`;
  const res = await runPowerShell(ps);
  return res.ok ? { ok: true, mode: safeMode, appA, appB, keepFocus } : { ok: false, error: res.stderr };
}

function listFolder(targetPath = "home") {
  const target = resolveUserPath(targetPath);
  if (!fs.existsSync(target)) return { ok: false, error: `Folder not found: ${target}` };
  const entries = fs.readdirSync(target, { withFileTypes: true }).slice(0, 100);
  return {
    ok: true,
    path: target,
    items: entries.map((e) => ({ name: e.name, type: e.isDirectory() ? "folder" : "file" })),
  };
}

function readFile(targetPath) {
  const target = resolveUserPath(targetPath);
  if (!fs.existsSync(target)) return { ok: false, error: `File not found: ${target}` };
  const text = fs.readFileSync(target, "utf8");
  return { ok: true, path: target, truncated: text.length > 12000, content: text.slice(0, 12000) };
}

function writeFile(targetPath, content, append = false) {
  const target = resolveUserPath(targetPath);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  if (append) fs.appendFileSync(target, String(content || ""), "utf8");
  else fs.writeFileSync(target, String(content || ""), "utf8");
  return { ok: true, path: target };
}

function editFile(targetPath, oldText, newText) {
  const target = resolveUserPath(targetPath);
  if (!fs.existsSync(target)) return { ok: false, error: `File not found: ${target}` };
  const raw = fs.readFileSync(target, "utf8");
  if (!raw.includes(oldText)) return { ok: false, error: "Target text not found in file." };
  fs.writeFileSync(target, raw.replace(oldText, newText), "utf8");
  return { ok: true, path: target };
}

function deletePath(targetPath) {
  const target = resolveUserPath(targetPath);
  if (!fs.existsSync(target)) return { ok: false, error: `Path not found: ${target}` };
  fs.rmSync(target, { recursive: true, force: true });
  return { ok: true, deleted: target };
}

async function whatsappSendMessage(contact, message, contacts = {}) {
  const { name, phone } = resolveContact(contact, contacts);
  if (!phone) {
    return {
      ok: false,
      error: `No phone number saved for '${name}'. Save it with whatsapp_save_contact or give number with country code.`,
    };
  }
  const uri = `whatsapp://send?phone=${phone}&text=${encodeURIComponent(String(message || ""))}`;
  openExternalTarget(uri);
  if (IS_WIN) {
    await new Promise((r) => setTimeout(r, 1500));
    await pressHotkey("enter");
  }
  return { ok: true, contact: name, uri };
}

async function whatsappCall(contact, video = false, contacts = {}) {
  const { name, phone } = resolveContact(contact, contacts);
  const uri = phone ? `whatsapp://send?phone=${phone}` : "whatsapp:";
  openExternalTarget(uri);
  if (!IS_WIN) return { ok: true, contact: name, video, uri, note: "Opened WhatsApp URI." };
  const kw = video ? "video" : "voice|audio";
  const ps = `
Start-Sleep -Milliseconds 1800
Add-Type -AssemblyName UIAutomationClient
$root = [System.Windows.Automation.AutomationElement]::RootElement
$cond = New-Object System.Windows.Automation.PropertyCondition([System.Windows.Automation.AutomationElement]::ControlTypeProperty, [System.Windows.Automation.ControlType]::Window)
$win = $root.FindAll([System.Windows.Automation.TreeScope]::Children, $cond) | Where-Object { $_.Current.Name -match 'WhatsApp' } | Select-Object -First 1
if (-not $win) { Write-Output 'NO_WIN'; exit 0 }
$btnCond = New-Object System.Windows.Automation.PropertyCondition([System.Windows.Automation.AutomationElement]::ControlTypeProperty, [System.Windows.Automation.ControlType]::Button)
$btn = $win.FindAll([System.Windows.Automation.TreeScope]::Descendants, $btnCond) | Where-Object { $_.Current.Name -match '${kw}' -and $_.Current.Name -match 'call' } | Select-Object -First 1
if ($btn) {
  $inv = $btn.GetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern)
  $inv.Invoke()
  Write-Output ('CLICKED:' + $btn.Current.Name)
} else {
  Write-Output 'BTN_NOT_FOUND'
}
`;
  const res = await runPowerShell(ps);
  const ok = res.ok && res.stdout.includes("CLICKED:");
  return {
    ok: true,
    contact: name,
    callType: video ? "video" : "voice",
    uri,
    autoClicked: ok,
    note: ok ? res.stdout : "Opened WhatsApp chat — click the call button if WhatsApp UI didn't expose it.",
  };
}

let lastWindowArrangement = null;

async function closeWindow(appName = "") {
  const safeQ = escapePsSingle(appName);
  const ps = `
$q = '${safeQ}'
if (-not $q -or $q -eq 'active') {
  Add-Type -AssemblyName System.Windows.Forms
  [System.Windows.Forms.SendKeys]::SendWait('%{F4}')
  Write-Output 'CLOSED_ACTIVE'
  exit 0
}
$p = Get-Process | Where-Object { $_.MainWindowHandle -ne 0 -and ($_.ProcessName -like "*$q*" -or $_.MainWindowTitle -like "*$q*") } | Select-Object -First 1
if (-not $p) { throw "Window not found: $q" }
$p.CloseMainWindow() | Out-Null
Write-Output ('CLOSED:' + $p.ProcessName)
`;
  const res = await runPowerShell(ps);
  return res.ok ? { ok: true, closed: appName || "active" } : { ok: false, error: res.stderr };
}

async function swapWindows(appA = "", appB = "") {
  const a = appA || lastWindowArrangement?.appA || "";
  const b = appB || lastWindowArrangement?.appB || "";
  if (!a || !b) {
    return { ok: false, error: "Need two window names to swap (or arrange them side by side first)." };
  }
  // Swap left and right!
  const prev = { mode: "side_by_side", appA: a, appB: b };
  const res = await arrangeWindows({ mode: "side_by_side", appA: b, appB: a });
  if (res.ok) lastWindowArrangement = prev;
  return res.ok ? { ok: true, swapped: [a, b] } : res;
}

async function undoLayout() {
  if (!lastWindowArrangement) {
    return { ok: false, error: "No previous window layout to undo." };
  }
  const prev = lastWindowArrangement;
  lastWindowArrangement = null;
  const res = await arrangeWindows(prev);
  return res.ok ? { ok: true, restored: prev } : res;
}

module.exports = {
  IS_WIN,
  resolveUserPath,
  normalizePhone,
  resolveContact,
  buildFfmpegArgs,
  runFfmpeg,
  openExternalTarget,
  openThisPc,
  launchApp,
  moveMouse,
  clickMouse,
  scrollScreen,
  typeText,
  pressHotkey,
  listWindows,
  arrangeWindows,
  closeWindow,
  swapWindows,
  undoLayout,
  setLastLayout: (layout) => { lastWindowArrangement = layout; },
  listFolder,
  readFile,
  writeFile,
  editFile,
  deletePath,
  whatsappSendMessage,
  whatsappCall,
};
