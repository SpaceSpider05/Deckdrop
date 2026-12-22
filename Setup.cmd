@echo off
setlocal
cd /d "%~dp0"
where node.exe >nul 2>&1 || (echo Install Node.js 24 LTS with npm, then run Setup again. & pause & exit /b 1)
if not exist "node_modules\@ffmpeg-installer\win32-x64\ffmpeg.exe" if not exist ffmpeg.exe (
  call npm.cmd install --ignore-scripts --no-audit --no-fund
  if errorlevel 1 goto fail
)
if not exist yt-dlp.exe (
  curl.exe -q -fSL --proto "=https" https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp.exe -o yt-dlp.exe.download
  if errorlevel 1 goto fail
  ren yt-dlp.exe.download yt-dlp.exe
  if errorlevel 1 goto fail
)
echo Setup complete. Open Deckdrop.exe to start.
pause
exit /b 0
:fail
echo Setup failed. Check your internet connection and try again.
pause
exit /b 1
