"use strict";

const { spawn } = require("node:child_process");

// Local Windows Speech Recognition wake-word watcher ("Hey Sky" or custom phrase).
// Zero audio leaves the PC until the wake phrase is heard.
class WakeWordWatcher {
  constructor(phrase = "hey sky", onWake = () => {}, onStatus = () => {}) {
    this.phrase = String(phrase || "hey sky").trim().toLowerCase();
    this.onWake = onWake;
    this.onStatus = onStatus;
    this.proc = null;
  }

  start() {
    this.stop();
    if (process.platform !== "win32") {
      this.onStatus({ ok: false, message: "Local wake word currently uses Windows Speech Recognition (Windows 10/11)." });
      return false;
    }

    const safePhrase = this.phrase.replace(/'/g, "''");
    const ps = `
Add-Type -AssemblyName System.Speech
$rec = New-Object System.Speech.Recognition.SpeechRecognitionEngine
$choices = New-Object System.Speech.Recognition.Choices
$choices.Add('${safePhrase}')
$choices.Add('hello sky')
$gb = New-Object System.Speech.Recognition.GrammarBuilder
$gb.Append($choices)
$grammar = New-Object System.Speech.Recognition.Grammar($gb)
$rec.LoadGrammar($grammar)
$rec.SetInputToDefaultAudioDevice()
$rec.add_SpeechRecognized({
  param($s, $e)
  if ($e.Result.Confidence -ge 0.55) {
    Write-Output ('WAKE:' + $e.Result.Text)
    [Console]::Out.Flush()
  }
})
$rec.RecognizeAsync([System.Speech.Recognition.RecognizeMode]::Multiple)
Write-Output 'WAKE_READY'
[Console]::Out.Flush()
while ($true) { Start-Sleep -Seconds 1 }
`;
    const encoded = Buffer.from(ps, "utf16le").toString("base64");
    const proc = spawn(
      "powershell.exe",
      ["-NoProfile", "-WindowStyle", "Hidden", "-EncodedCommand", encoded],
      { stdio: ["ignore", "pipe", "pipe"] }
    );
    this.proc = proc;
    proc.stdout.on("data", (buf) => {
      const text = buf.toString("utf8");
      if (text.includes("WAKE_READY")) {
        this.onStatus({ ok: true, message: `Listening locally for "${this.phrase}"` });
      }
      if (text.includes("WAKE:")) {
        this.onWake(this.phrase);
      }
    });
    proc.stderr.on("data", (buf) => {
      const msg = buf.toString("utf8").trim();
      if (msg) this.onStatus({ ok: false, message: msg.slice(0, 200) });
    });
    proc.on("exit", () => {
      if (this.proc === proc) this.proc = null;
    });
    return true;
  }

  stop() {
    if (this.proc) {
      try {
        this.proc.kill();
      } catch {
        // Ignore.
      }
      this.proc = null;
    }
  }
}

module.exports = { WakeWordWatcher };
