@echo off
chcp 65001 >nul
setlocal enabledelayedexpansion
cd /d "%~dp0"

rem 0) 若 8765 已在监听，说明服务已在运行（后台实例或另一个窗口），避免重复启动报端口占用
netstat -ano | findstr "LISTENING" | findstr /C:":8765 " >nul 2>nul
if not errorlevel 1 (
    echo.
    echo [提示] Python 统计服务已在运行（端口 8765 已被占用），无需重复启动。
    echo        接口文档：http://127.0.0.1:8765/docs
    echo        如需重启：请先关闭之前运行本服务的黑色窗口，或在任务管理器结束 python.exe。
    echo.
    pause
    exit /b 0
)

echo ============================================================
echo   MedResearch AI - Python Statistics Service Launcher
echo ============================================================

set "PYEXE="
rem 1) prefer py launcher with Python 3.11
py -3.11 -c "import sys" >nul 2>nul
if not errorlevel 1 (
  for /f "delims=" %%i in ('py -3.11 -c "import sys;print(sys.executable)"') do set "PYEXE=%%i"
)
rem 2) fallback to common per-user install path
if not defined PYEXE if exist "%LOCALAPPDATA%\Programs\Python\Python311\python.exe" (
  set "PYEXE=%LOCALAPPDATA%\Programs\Python\Python311\python.exe"
)
rem 3) fallback to any python
if not defined PYEXE (
  where python >nul 2>nul && set "PYEXE=python"
)
if not defined PYEXE (
  echo [ERROR] Python 3.11 not found. Please install Python 3.11 and tick "Add to PATH".
  pause
  exit /b 1
)
echo Using Python: %PYEXE%

if not exist ".venv\Scripts\python.exe" (
  echo [1/3] Creating virtual environment .venv ...
  "%PYEXE%" -m venv .venv
  if errorlevel 1 ( echo [ERROR] venv creation failed & pause & exit /b 1 )
)

call ".venv\Scripts\activate.bat"

echo [2/3] Installing / checking dependencies (first run may take a few minutes)...
python -m pip install --upgrade pip -i https://pypi.tuna.tsinghua.edu.cn/simple
python -m pip install -r requirements.txt -i https://pypi.tuna.tsinghua.edu.cn/simple
if errorlevel 1 (
  echo [WARN] Tsinghua mirror failed, retrying with official PyPI...
  python -m pip install -r requirements.txt
)
if errorlevel 1 ( echo [ERROR] Dependency installation failed & pause & exit /b 1 )

echo [3/3] Starting service at http://127.0.0.1:8765 ...
echo        API docs: http://127.0.0.1:8765/docs
echo        Press Ctrl+C to stop.
python run.py
pause
