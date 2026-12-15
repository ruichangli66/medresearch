@echo off
chcp 65001 >nul
title MedResearch AI 本地启动器
cd /d "%~dp0"

echo ============================================================
echo   MedResearch AI 一键启动（本地 H5 + Python 统计服务）
echo ============================================================
echo.

where node >nul 2>nul
if errorlevel 1 (
  echo [错误] 未检测到 Node.js，请先安装 Node.js 18 或以上版本：
  echo        https://nodejs.org/zh-cn
  echo.
  pause
  exit /b 1
)

if not exist "node_modules\@dcloudio\vite-plugin-uni\bin\uni.js" (
  echo [首次运行] 正在安装前端依赖（npm install），可能需要几分钟...
  call npm install
  if errorlevel 1 (
    echo [错误] 前端依赖安装失败，请检查网络后重新双击本文件。
    pause
    exit /b 1
  )
)

echo [启动] 正在拉起 Python 统计服务与 H5 开发服务器，就绪后会自动打开浏览器...
echo        浏览器地址：http://127.0.0.1:8080/
echo        登录页可点「免登录本地演示」直接进入。
echo        关闭本窗口即停止全部本地服务。
echo.

node scripts\start-all.mjs

echo.
echo 服务已停止。
pause
