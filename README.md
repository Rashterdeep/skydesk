# SkyDesk v1.0.0 — Electron + Gemini Live

**Open-source real-time voice & desktop AI assistant for Windows** in Hindi, Haryanvi, Hinglish, and English — built on **Electron + Gemini Live** (two-way streaming audio, instant barge-in, live screen sharing, local wake word, mouse/keyboard/window control).

## Download

- **Windows Installer (`SkyDesk-Setup-x64.exe`):** [Latest Release](https://github.com/Rashterdeep/skydesk/releases/latest)
- **Portable ZIP (`SkyDesk-Portable-x64.zip`):** [Latest Release](https://github.com/Rashterdeep/skydesk/releases/latest)

## Features (v1.0.0)

- **Real-Time Gemini Live Voice (`BidiGenerateContent` WebSocket):**
  - Continuous 16 kHz PCM16 mic stream (`AudioWorklet`) + gapless 24 kHz PCM16 speaker playback.
  - **Instant barge-in** — start speaking anytime and SkyDesk stops talking immediately.
  - Live user & AI transcripts inside the floating Dynamic Island HUD.
  - Models: `gemini-live-1` (Free + Paid), `gemini-3.8-live`, `gemini-2.5-flash-native-audio-preview-12-2025`.
- **Live Screen Sharing (1 FPS):**
  - Click **Share Screen** so Gemini sees your live screen while you talk and gives practical advice (*"Aisa nahi hoga sir — hum aise kar sakte hain..."*).
- **Local Wake Word (*"Hey Sky"*):**
  - Uses native **Windows Speech Recognition** — zero cloud audio leaves your PC until woken.
- **Zero-Key Local Commands (Free, `<100ms`):**
  - Works even without an API key: *"PC khol de"*, *"Chrome kholo"*, *"Notepad kholo"*, *"Chrome aur Notepad side by side laga do"*, *"neeche scroll karo"*, *"screenshot lo"*.
- **Full Desktop Automation (Native Win32 / PowerShell — zero Python needed):**
  - Open apps, URLs, folders, *This PC*
  - Move/click/right-click/double-click mouse, scroll, type Unicode/Hindi text, press hotkeys
  - Snap & arrange windows (`side_by_side`, `left`, `right`, `maximize`, `minimize`, `restore`)
  - Files & folders (`list`, `read`, `write`, `edit`, `delete` with approval card)
  - WhatsApp Desktop (`save_contact`, `send_message`, voice/video `call` with approval card)
  - Website Builder (`create_website_project`, `write_project_file`, live local preview)
  - FFmpeg Video Editor (`trim`, `resize` `9:16` / `16:9` / `1:1`, `extract_audio`, `subtitles`)
- **Encrypted API Key Storage:**
  - Gemini API key is encrypted locally using Windows DPAPI (`safeStorage`).
- **Crisp Dark Settings Window:**
  - Readable high-contrast dark theme, **Test Connection** button, and **5-second on-device microphone test** with live level bar.

## Shortcuts

- **`Ctrl + Space`** — Show / hide floating SkyDesk HUD
- **`Esc`** — Stop active Live session immediately (only bound while Live is active)

## Build from Source

```bash
git clone https://github.com/Rashterdeep/skydesk.git
cd skydesk
npm install
npm test
npm start          # Run locally
npm run build:win  # Build dist/SkyDesk-Setup-x64.exe & SkyDesk-Portable-x64.zip
```

## License

MIT — see [LICENSE](LICENSE).
