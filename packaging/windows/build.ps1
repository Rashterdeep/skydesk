# One-command Windows build script for SkyDesk.exe + SkyDesk-Setup-x64.exe
$ErrorActionPreference = "Stop"

Write-Host "==> Checking Python version..." -ForegroundColor Cyan
python --version

Write-Host "==> Creating virtual environment (.venv)..." -ForegroundColor Cyan
if (-not (Test-Path ".venv")) {
    python -m venv .venv
}
. .\.venv\Scripts\Activate.ps1

Write-Host "==> Installing core GUI dependencies..." -ForegroundColor Cyan
python -m pip install --upgrade pip
pip install "httpx>=0.27.0" "python-dotenv>=1.0.0" "PySide6>=6.7.0" "pillow>=10.3.0" "psutil>=5.9.8" "edge-tts>=6.1.12"
pip install --no-deps -e .
pip install pyinstaller pytest

Write-Host "==> Installing optional voice & Windows automation extras..." -ForegroundColor Cyan
foreach ($pkg in @("sounddevice>=0.4.6", "numpy>=1.26.0", "pyttsx3>=2.90", "faster-whisper>=1.0.3", "pywinauto>=0.6.8", "pywin32>=306", "keyboard>=0.13.5", "pyautogui>=0.9.54")) {
    try {
        pip install $pkg
    } catch {
        Write-Host "[WARN] Optional package skipped: $pkg" -ForegroundColor Yellow
    }
}

Write-Host "==> Verifying PySide6 GUI import..." -ForegroundColor Cyan
python -c "import PySide6.QtWidgets, edge_tts, httpx; print('Core GUI & voice imports OK')"

Write-Host "==> Running tests..." -ForegroundColor Cyan
pytest

Write-Host "==> Building standalone SkyDesk folder with PyInstaller..." -ForegroundColor Cyan
pyinstaller --clean --noconfirm packaging\windows\skydesk.spec

$iscc = "C:\Program Files (x86)\Inno Setup 6\ISCC.exe"
if (Test-Path $iscc) {
    Write-Host "==> Compiling Windows installer (SkyDesk-Setup-x64.exe)..." -ForegroundColor Cyan
    & $iscc packaging\windows\installer.iss
    Write-Host "Done! Installer saved to Output\SkyDesk-Setup-x64.exe" -ForegroundColor Green
} else {
    Write-Host "Inno Setup 6 not found. App bundle is ready at dist\SkyDesk\SkyDesk.exe" -ForegroundColor Yellow
    Write-Host "Install Inno Setup with: winget install JRSoftware.InnoSetup" -ForegroundColor Yellow
}
