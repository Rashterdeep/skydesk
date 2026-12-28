@echo off
title SkyDesk AI Assistant - One-Click Launcher
cd /d "%~dp0"

echo ========================================================
echo   SkyDesk v0.2.2 - Hindi / Haryanvi / English Voice AI
echo ========================================================
echo.

where python >nul 2>nul
if errorlevel 1 (
    echo [ERROR] Python 3.10-3.12 not found on your PC.
    echo         Install Python 3.12 from https://www.python.org/downloads/
    echo         IMPORTANT: Check "Add python.exe to PATH" during install.
    pause
    exit /b 1
)

python --version
echo.

if not exist ".venv\Scripts\python.exe" (
    echo [1/4] Creating virtual environment (.venv)...
    python -m venv .venv
    if errorlevel 1 (
        echo [ERROR] Failed to create virtual environment.
        pause
        exit /b 1
    )
)

set "VENV_PY=.venv\Scripts\python.exe"

echo [2/4] Installing core SkyDesk + GUI dependencies (PySide6)...
"%VENV_PY%" -m pip install --upgrade pip
"%VENV_PY%" -m pip install "httpx>=0.27.0" "python-dotenv>=1.0.0" "PySide6>=6.7.0" "pillow>=10.3.0" "psutil>=5.9.8"
if errorlevel 1 (
    echo.
    echo [ERROR] Core GUI dependency install failed (likely PySide6).
    echo         If your Python version above is 3.13/3.14 or 32-bit, install Python 3.12 64-bit.
    pause
    exit /b 1
)

echo [3/4] Installing SkyDesk package and optional voice/Windows extras...
"%VENV_PY%" -m pip install --no-deps -e .
"%VENV_PY%" -m pip install "edge-tts>=6.1.12" "sounddevice>=0.4.6" "numpy>=1.26.0" "pyttsx3>=2.90"
if errorlevel 1 echo [WARN] Some voice packages failed to install. Text mode & Gemini STT still work.

"%VENV_PY%" -m pip install "faster-whisper>=1.0.3"
if errorlevel 1 echo [WARN] faster-whisper skipped (optional for offline STT; Gemini STT still works).

"%VENV_PY%" -m pip install "pywinauto>=0.6.8" "pywin32>=306" "keyboard>=0.13.5" "pyautogui>=0.9.54"
if errorlevel 1 echo [WARN] Some Windows automation extras skipped.

if not exist ".env" (
    copy ".env.example" ".env" >nul
    echo.
    echo [TIP] Created .env file. Click "Settings" inside SkyDesk to add your
    echo       Gemini/OpenAI key OR keep using free local Ollama!
)

echo [4/4] Verifying PySide6 and launching SkyDesk...
"%VENV_PY%" -c "import PySide6.QtWidgets; print('PySide6 OK')"
if errorlevel 1 (
    echo [ERROR] PySide6 failed to import. See error above.
    pause
    exit /b 1
)

start "" ".venv\Scripts\pythonw.exe" -m skydesk
exit /b 0
