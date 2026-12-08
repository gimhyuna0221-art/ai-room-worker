@echo off
setlocal EnableExtensions
chcp 65001 >nul
cd /d "%~dp0"

set "NO_PAUSE=0"
set "HAS_CONFIG=0"
set "WATCH_ARGS="

:parse_args
if "%~1"=="" goto args_done
if /I "%~1"=="--no-pause" (
  set "NO_PAUSE=1"
  shift
  goto parse_args
)
if /I "%~1"=="--config" set "HAS_CONFIG=1"
set "WATCH_ARGS=%WATCH_ARGS% "%~1""
shift
goto parse_args

:args_done
where node >nul 2>nul
if errorlevel 1 (
  echo [오류 / Error] Node.js 18 이상이 설치되어 있지 않습니다.
  echo Node.js 18 or later is required: https://nodejs.org/
  if "%NO_PAUSE%"=="0" pause
  exit /b 1
)

if "%HAS_CONFIG%"=="0" (
  if not exist "config.json" (
    echo config.json이 없어 설치 마법사를 실행합니다...
    echo config.json not found. Running setup wizard...
    node setup.mjs
    if errorlevel 1 (
      if "%NO_PAUSE%"=="0" pause
      exit /b 1
    )
    if not exist "config.json" (
      if "%NO_PAUSE%"=="0" pause
      exit /b 1
    )
  )
)

echo ai-room-worker를 시작합니다. 종료하려면 Ctrl+C를 누르세요.
echo Starting ai-room-worker. Press Ctrl+C to stop.
node watch.mjs %WATCH_ARGS%
set "EXIT_CODE=%ERRORLEVEL%"

if not "%EXIT_CODE%"=="0" (
  echo.
  echo [안내] 오류가 발생했습니다. "node doctor.mjs" 로 상태를 진단해 보세요.
  echo [Hint] Worker exited with an error. Run "node doctor.mjs" to diagnose.
)

if "%NO_PAUSE%"=="0" pause
exit /b %EXIT_CODE%
