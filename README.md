# SkyDesk v0.2.0

**Open-source, voice-first Hindi / Haryanvi / Hinglish / English AI desktop assistant for Windows.**  
Speak naturally — SkyDesk replies in a warm Indian neural voice (*"Ji sir"*, *"Ok sir"*, *"Thik hai sir"*, *"Ho gaya sir"*), **watches your screen** to give smart ideas (*"Aisa nahi hoga sir, hum aise kar sakte hain..."*), opens folders, edits files, places WhatsApp voice/video calls, builds websites, and edits videos with FFmpeg.

## One-Click Start on Windows

1. Unzip `SkyDesk-v0.2.0-Windows.zip` on your Windows 10/11 PC.
2. Double-click **`START_WINDOWS.bat`** (auto-creates `.venv`, installs deps, creates `.env`, and opens the floating Voice HUD).
3. Want a real `.exe` installer (`SkyDesk-Setup-x64.exe`)? Double-click **`BUILD_INSTALLER.bat`** (or push to GitHub so [build-windows.yml](.github/workflows/build-windows.yml) builds it automatically).

> **Best setup for Hindi / Haryanvi + Screen Vision + Speed:**  
> Open **Settings** inside SkyDesk, add a free/paid **Gemini API key** (`gemini-2.5-flash`), pick `Language: hinglish` or `haryanvi`, `STT: gemini`, and `TTS: edge-tts` (`hi-IN-MadhurNeural` male or `hi-IN-SwaraNeural` female).  
> Want 100% offline/free? Keep **Ollama** (`qwen2.5:7b` + `qwen2.5vl:7b` for vision) + `faster-whisper` (`small`/`medium`/`large-v3-turbo`).

## What’s New in v0.2.0

- **Hindi, Hinglish & Haryanvi Voice Understanding:**
  - **Gemini Multimodal Audio STT** understands Indian accents, code-switching, and Haryanvi words much better than basic offline STT.
  - **Whisper Prompt Biasing:** Local `faster-whisper` & OpenAI Whisper are biased with Hindi/Hinglish/Haryanvi command vocabulary (`khol de`, `lagade`, `karde`, `ib`, `thik se`, `sir`).
  - **Pre-Speech Ring Buffer:** Never clips the first word when you start talking; snappy `0.85s` endpointing.
- **Natural Indian Neural Voice + Instant Acknowledgements:**
  - Free Microsoft Neural voices via **`edge-tts`** (`hi-IN-MadhurNeural`, `hi-IN-SwaraNeural`, `en-IN-PrabhatNeural`, `en-IN-NeerjaNeural`) played silently via Windows MCI with instant barge-in stop.
  - Speaks quick acknowledgements (*"Ji sir"*, *"Ok sir"*, *"Thik hai sir, abhi karta hoon"*) in parallel while running tools.
- **Live Screen Vision Advisor (`see_screen` + HUD "See Screen" button):**
  - Captures your screen (hiding SkyDesk briefly so it sees your real work), analyzes what's going on, spots mistakes, and speaks practical ideas in natural Hinglish (*"Aisa nahi hoga sir, hum is tarah kar sakte hain..."*).
  - Works with **Gemini**, **OpenAI GPT-4o/mini**, **Anthropic Claude**, or local **Ollama Vision** (`qwen2.5vl:7b`).

## All Built-in Tools (33 Tools)

- **Files & Folders:** `list_folder`, `search_files`, `open_folder`, `open_file`, `read_file`, `write_file`, `edit_file`, `copy_or_move_file`, `delete_path` (confirmed)
- **System:** `open_this_pc`, `launch_app`, `open_url`, `get_system_info`, `take_screenshot`, `run_shell_command` (disabled by default + confirmed)
- **Vision:** `see_screen`
- **WhatsApp Desktop:** `whatsapp_save_contact`, `whatsapp_send_message`, `whatsapp_voice_call`, `whatsapp_video_call`
- **Website Builder:** `create_website_project`, `write_project_file`, `list_website_projects`, `preview_website_project`
- **Video Editor (FFmpeg):** `video_probe`, `video_trim`, `video_resize` (`16:9`, `9:16` Reels/Shorts, `1:1`), `video_add_subtitles`, `video_extract_audio`, `video_change_speed`, `video_concat`
- **Android Bridge (v2 ADB stub):** `android_list_devices`, `android_open_url`

## Example Voice Commands (Hindi / Haryanvi / Hinglish)

- *"PC khol de aur Downloads dikha."*
- *"WhatsApp pe Rahul ko video call laga de."*
- *"Screen dekh ke batao kya galti ho rahi hai aur kya idea hai."*
- *"Ek portfolio website bana de Alex Dev naam se."*
- *"Is video ko 00:05 se 00:25 tak cut karke 9:16 Reels bana de."*

## License

MIT — see [LICENSE](LICENSE).
