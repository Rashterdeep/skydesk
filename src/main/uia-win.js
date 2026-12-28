"use strict";

// Native Windows UI Automation (UIAutomationClient) element finder,
// position disambiguator ("left wala" / "right wala" / "1st" / "2nd"), and direct invoker/clicker.
// Works accurately even on 125% / 150% / 200% Windows DPI scaling.

const { execFile } = require("node:child_process");

const IS_WIN = process.platform === "win32";

function escapePsSingle(s) {
  return String(s || "").replace(/'/g, "''");
}

function runPs(script, timeoutMs = 15000) {
  return new Promise((resolve) => {
    if (!IS_WIN) {
      return resolve({ ok: false, stdout: "", stderr: "UI Automation requires Windows." });
    }
    const encoded = Buffer.from(script, "utf16le").toString("base64");
    execFile(
      "powershell.exe",
      ["-NoProfile", "-NonInteractive", "-WindowStyle", "Hidden", "-EncodedCommand", encoded],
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

/**
 * Pure helper to pick the best element match from a list given a Hindi/English selector.
 * Supports: "left" / "left wala", "right" / "right wala", "top", "bottom", "first"/"1", "second"/"2", etc.
 */
function pickElement(elements, selector = "") {
  if (!Array.isArray(elements) || elements.length === 0) return null;
  if (elements.length === 1) return { element: elements[0], index: 0 };

  const q = String(selector || "").trim().toLowerCase();
  if (!q) return { element: elements[0], index: 0 };

  // Numeric selection (1-based: "1", "2", "pehla", "doosra", "first", "second")
  const ordMap = { first: 1, pehla: 1, "1st": 1, second: 2, doosra: 2, dusra: 2, "2nd": 2, third: 3, teesra: 3, "3rd": 3, last: elements.length, aakhri: elements.length };
  for (const [word, pos] of Object.entries(ordMap)) {
    if (q.includes(word)) {
      const idx = Math.max(0, Math.min(elements.length - 1, pos - 1));
      return { element: elements[idx], index: idx };
    }
  }
  const numMatch = q.match(/\b(\d+)\b/);
  if (numMatch) {
    const idx = Math.max(0, Math.min(elements.length - 1, Number(numMatch[1]) - 1));
    return { element: elements[idx], index: idx };
  }

  // Spatial selection
  const cx = (e) => (e.x || 0) + (e.w || 0) / 2;
  const cy = (e) => (e.y || 0) + (e.h || 0) / 2;

  if (/\b(right|daayen|dahina|seedha)\b/.test(q)) {
    let best = 0;
    for (let i = 1; i < elements.length; i++) if (cx(elements[i]) > cx(elements[best])) best = i;
    return { element: elements[best], index: best };
  }
  if (/\b(left|baayen|baya|ulta)\b/.test(q)) {
    let best = 0;
    for (let i = 1; i < elements.length; i++) if (cx(elements[i]) < cx(elements[best])) best = i;
    return { element: elements[best], index: best };
  }
  if (/\b(top|upar|upper)\b/.test(q)) {
    let best = 0;
    for (let i = 1; i < elements.length; i++) if (cy(elements[i]) < cy(elements[best])) best = i;
    return { element: elements[best], index: best };
  }
  if (/\b(bottom|neeche|niche|lower)\b/.test(q)) {
    let best = 0;
    for (let i = 1; i < elements.length; i++) if (cy(elements[i]) > cy(elements[best])) best = i;
    return { element: elements[best], index: best };
  }

  return { element: elements[0], index: 0 };
}

/**
 * Find visible interactive UI elements matching `query` in the foreground (or named) window.
 */
async function findUiElements({ query = "", windowTitle = "", maxResults = 12 } = {}) {
  const safeQ = escapePsSingle(query);
  const safeW = escapePsSingle(windowTitle);
  const limit = Math.max(1, Math.min(30, Number(maxResults) || 12));

  const ps = `
Add-Type -AssemblyName UIAutomationClient
Add-Type @'
using System;
using System.Runtime.InteropServices;
public class FgWin {
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
}
'@
$target = $null
if ('${safeW}' -ne '') {
  $p = Get-Process | Where-Object { $_.MainWindowHandle -ne 0 -and ($_.ProcessName -like '*${safeW}*' -or $_.MainWindowTitle -like '*${safeW}*') } | Select-Object -First 1
  if ($p) { $target = [System.Windows.Automation.AutomationElement]::FromHandle($p.MainWindowHandle) }
}
if (-not $target) {
  $target = [System.Windows.Automation.AutomationElement]::FromHandle([FgWin]::GetForegroundWindow())
}
if (-not $target) { Write-Output '[]'; exit 0 }

$cond = [System.Windows.Automation.Condition]::TrueCondition
$all = $target.FindAll([System.Windows.Automation.TreeScope]::Descendants, $cond)
$allowedTypes = @('Button','Hyperlink','MenuItem','TabItem','Edit','CheckBox','RadioButton','ComboBox','ListItem')
$q = '${safeQ}'.ToLower()
$out = New-Object System.Collections.ArrayList

foreach ($el in $all) {
  try {
    $rect = $el.Current.BoundingRectangle
    if ($rect.IsEmpty -or $rect.Width -lt 4 -or $rect.Height -lt 4) { continue }
    if ($el.Current.IsOffscreen) { continue }
    $ct = $el.Current.ControlType.ProgrammaticName -replace '^ControlType\\.',''
    if ($allowedTypes -notcontains $ct) { continue }
    $name = [string]$el.Current.Name
    if ([string]::IsNullOrWhiteSpace($name)) { continue }
    if ($q -ne '' -and (-not $name.ToLower().Contains($q))) { continue }
    [void]$out.Add([PSCustomObject]@{
      name = $name.Trim()
      type = $ct
      x = [int]$rect.Left
      y = [int]$rect.Top
      w = [int]$rect.Width
      h = [int]$rect.Height
      cx = [int]($rect.Left + $rect.Width / 2)
      cy = [int]($rect.Top + $rect.Height / 2)
    })
    if ($out.Count -ge ${limit}) { break }
  } catch {}
}
$out | ConvertTo-Json -Compress
`;
  const res = await runPs(ps);
  if (!res.ok) return { ok: false, error: res.stderr, elements: [] };
  try {
    const parsed = res.stdout ? JSON.parse(res.stdout) : [];
    const list = Array.isArray(parsed) ? parsed : [parsed];
    return { ok: true, query, count: list.length, elements: list };
  } catch {
    return { ok: true, query, count: 0, elements: [] };
  }
}

let lastPointerState = {
  matches: [],
  target: null,
  windowTitle: "",
  expiresAt: 0,
};

function rememberPointer({ matches = [], target = null, windowTitle = "", ttlMs = 20000 }) {
  lastPointerState = {
    matches: Array.isArray(matches) ? matches : [],
    target: target || null,
    windowTitle: windowTitle || "",
    expiresAt: Date.now() + ttlMs,
  };
}

function getLastPointerState() {
  if (!lastPointerState.expiresAt || Date.now() > lastPointerState.expiresAt) {
    return null;
  }
  return lastPointerState;
}

function clearPointerState() {
  lastPointerState = { matches: [], target: null, windowTitle: "", expiresAt: 0 };
}

/**
 * Click or hover a visible UI element directly by its accessible name.
 */
async function clickElementByName({
  name,
  selector = "",
  action = "click", // click | hover
  windowTitle = "",
  onMatches = null,
  onCursor = null,
} = {}) {
  const found = await findUiElements({ query: name, windowTitle, maxResults: 12 });
  if (!found.ok) return found;
  if (found.elements.length === 0) {
    return { ok: false, error: `No visible button/control matching "${name}" found on the active window.` };
  }

  // If multiple matches and no disambiguator was given for a hover, show numbered overlay & remember!
  if (found.elements.length > 1 && !selector && action === "hover") {
    rememberPointer({ matches: found.elements, target: null, windowTitle });
    if (onMatches) onMatches(found.elements);
    return {
      ok: true,
      ambiguous: true,
      count: found.elements.length,
      elements: found.elements,
      message: `Found ${found.elements.length} matches for "${name}" — numbered on screen! Say "left wala", "right wala", or the number.`,
    };
  }

  const picked = pickElement(found.elements, selector);
  if (!picked) return { ok: false, error: "Could not select target element." };
  return actOnElement(picked.element, {
    action,
    matches: found.elements,
    matchIndex: picked.index + 1,
    windowTitle,
    onMatches,
    onCursor,
  });
}

async function actOnElement(
  target,
  { action = "click", matches = null, matchIndex = 1, windowTitle = "", onMatches = null, onCursor = null } = {}
) {
  rememberPointer({ matches: matches || [target], target, windowTitle });
  if (onMatches) onMatches([target]);
  if (onCursor) {
    onCursor({
      x: target.cx,
      y: target.cy,
      label: `${action === "hover" ? "Pointing" : "Clicking"} · ${String(target.name || "").slice(0, 18)}`,
      click: action === "click",
    });
  }

  const glideSteps = `
$cur = [System.Windows.Forms.Cursor]::Position
$steps = 14
for ($i = 1; $i -le $steps; $i++) {
  $t = $i / $steps
  $ease = 1 - [Math]::Pow(1 - $t, 3)
  $nx = [int]($cur.X + (${target.cx} - $cur.X) * $ease)
  $ny = [int]($cur.Y + (${target.cy} - $cur.Y) * $ease)
  [System.Windows.Forms.Cursor]::Position = New-Object System.Drawing.Point($nx, $ny)
  Start-Sleep -Milliseconds 12
}
`;
  const clickPart =
    action === "hover"
      ? ""
      : `
Start-Sleep -Milliseconds 40
[SkyDeskUiaMouse]::mouse_event(0x02, 0, 0, 0, 0)
Start-Sleep -Milliseconds 35
[SkyDeskUiaMouse]::mouse_event(0x04, 0, 0, 0, 0)
`;

  const ps = `
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
Add-Type -MemberDefinition '[DllImport("user32.dll")] public static extern void mouse_event(int f, int dx, int dy, int d, int i);' -Name SkyDeskUiaMouse -Namespace SkyDesk
${glideSteps}
${clickPart}
`;
  const res = await runPs(ps);
  return res.ok
    ? { ok: true, action, target, matchIndex, totalMatches: matches ? matches.length : 1 }
    : { ok: false, error: res.stderr };
}

/**
 * Follow-up pointer command: "right wala" / "left wala" / "2" / "ab ispe click kar do".
 */
async function followUpPointer({ selector = "", action = "hover", onMatches = null, onCursor = null } = {}) {
  const state = getLastPointerState();
  if (!state) {
    return { ok: false, error: "Koi active button yaad nahi hai sir — pehle button ka naam bolein." };
  }
  if (action === "click" && !selector && state.target) {
    return actOnElement(state.target, {
      action: "click",
      matches: state.matches,
      windowTitle: state.windowTitle,
      onMatches,
      onCursor,
    });
  }
  if (!state.matches.length) {
    return { ok: false, error: "No remembered matches — please name the button again." };
  }
  const picked = pickElement(state.matches, selector);
  if (!picked) return { ok: false, error: "Could not pick match." };
  return actOnElement(picked.element, {
    action,
    matches: state.matches,
    matchIndex: picked.index + 1,
    windowTitle: state.windowTitle,
    onMatches,
    onCursor,
  });
}

module.exports = {
  pickElement,
  findUiElements,
  clickElementByName,
  followUpPointer,
  rememberPointer,
  getLastPointerState,
  clearPointerState,
};
