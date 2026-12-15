# ============================================================
#  MedResearch-AI 一键同步到【老师仓库】
#  目标远程：teacher -> https://github.com/ruichangli66/medresearch.git
#  用法：双击根目录的「同步到老师仓库.bat」，或在本目录运行：
#        powershell -ExecutionPolicy Bypass -File scripts\sync-teacher.ps1
#  说明：只推送到老师仓库（teacher），不影响你自己的 origin 仓库。
#        若想同时更新自己的仓库，请用「同步到GitHub.bat」。
# ============================================================

$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$OutputEncoding = [System.Text.Encoding]::UTF8

$RepoRoot = Split-Path -Parent $PSScriptRoot
Set-Location $RepoRoot

function Write-Title($t) { Write-Host "`n========== $t ==========" -ForegroundColor Cyan }
function Write-Ok($t)    { Write-Host "[OK] $t" -ForegroundColor Green }
function Write-Warn2($t) { Write-Host "[!]  $t" -ForegroundColor Yellow }
function Write-Err2($t)  { Write-Host "[X]  $t" -ForegroundColor Red }

# ---------- 0. 环境检查 ----------
Write-Title "同步到老师仓库 ruichangli66/medresearch"

$gitCmd = Get-Command git -ErrorAction SilentlyContinue
if (-not $gitCmd) {
    Write-Err2 "未找到 git，请先安装 Git for Windows：https://git-scm.com/download/win"
    Read-Host "按回车退出"; exit 1
}

if (-not (Test-Path (Join-Path $RepoRoot '.git'))) {
    Write-Err2 "当前目录不是 Git 仓库：$RepoRoot"
    Read-Host "按回车退出"; exit 1
}

# 确保 teacher 远程存在（不存在则自动添加）
$teacherUrl = 'https://github.com/ruichangli66/medresearch.git'
$teacherExists = git remote 2>$null | Where-Object { $_ -eq 'teacher' }
if (-not $teacherExists) {
    git remote add teacher $teacherUrl
    Write-Warn2 "未发现 teacher 远程，已自动添加：$teacherUrl"
} else {
    $curUrl = (git remote get-url teacher 2>$null)
    if ($curUrl -ne $teacherUrl) {
        git remote set-url teacher $teacherUrl
        Write-Warn2 "teacher 地址已修正为：$teacherUrl"
    }
}
Write-Ok "teacher 远程就绪：$teacherUrl"

# ---------- 1. 网络：GitHub 代理端口探测（SakuraCat 开着就走代理，否则直连） ----------
$proxyHost = '127.0.0.1'; $proxyPort = 12450
$proxyUp = $false
try {
    $tcp = New-Object System.Net.Sockets.TcpClient
    $iar = $tcp.BeginConnect($proxyHost, $proxyPort, $null, $null)
    if ($iar.AsyncWaitHandle.WaitOne(700)) { $tcp.EndConnect($iar); $proxyUp = $true }
    $tcp.Close()
} catch { $proxyUp = $false }

# 用 -c 临时覆盖：代理在就走代理，不在就显式置空（绕过全局 github 专属代理）
$gitNet = @('-c', 'http.sslBackend=openssl')
if ($proxyUp) {
    $gitNet += @('-c', "http.proxy=http://${proxyHost}:$proxyPort")
    Write-Ok "检测到本地代理 $proxyPort，本次走代理连接 GitHub"
} else {
    $gitNet += @('-c', 'http.proxy=', '-c', 'http.https://github.com/.proxy=')
    Write-Warn2 "未检测到代理 $proxyPort，本次直连 GitHub（若失败请先打开 SakuraCat 再试）"
}

# ---------- 2. 查看状态 ----------
Write-Title "当前改动"
$status = git status --porcelain
if ($status) {
    $status | ForEach-Object { Write-Host "  $_" }
} else {
    Write-Host "  工作区干净，没有未提交的改动。"
}

# ---------- 3. 提交（如有改动） ----------
if ($status) {
    Write-Title "提交改动"
    $msg = Read-Host "请输入本次更新说明（直接回车默认：更新代码）"
    if ([string]::IsNullOrWhiteSpace($msg)) { $msg = '更新代码' }

    # 敏感文件拦截（只拦截将被加入暂存区的文件）
    git add -A
    $staged = git diff --cached --name-only
    $sensitive = $staged | Where-Object {
        $_ -match '(^|/)\.env($|\.)' -or
        $_ -match 'config\.local\.json$' -or
        $_ -match 'mr_auth\.db$' -or
        $_ -match '\.(pem|key|p12|pfx)$' -or
        $_ -match 'id_rsa' -or
        $_ -match '(accessKey|secretKey|private_key)'
    }
    if ($sensitive) {
        Write-Err2 "检测到疑似密钥/本地凭据文件，已中止提交，请先确认 .gitignore："
        $sensitive | ForEach-Object { Write-Host "    $_" }
        git reset -q
        Read-Host "按回车退出"; exit 1
    }

    # 大文件拦截（>50MB）
    $big = @()
    foreach ($f in $staged) {
        if (Test-Path -LiteralPath $f -PathType Leaf) {
            $len = (Get-Item -LiteralPath $f).Length
            if ($len -gt 50MB) { $big += ("{0} ({1:N1} MB)" -f $f, ($len/1MB)) }
        }
    }
    if ($big) {
        Write-Err2 "以下文件超过 50MB，GitHub 不允许直接推送，请先移除或用 Git LFS："
        $big | ForEach-Object { Write-Host "    $_" }
        git reset -q
        Read-Host "按回车退出"; exit 1
    }

    # 用 UTF-8 无 BOM 临时文件传递提交信息，避免中文乱码
    $msgFile = Join-Path $env:TEMP ("mr-commit-{0}.txt" -f ([guid]::NewGuid().ToString('N').Substring(0,8)))
    [System.IO.File]::WriteAllText($msgFile, $msg, (New-Object System.Text.UTF8Encoding($false)))
    git commit -F $msgFile
    $commitExit = $LASTEXITCODE
    Remove-Item $msgFile -ErrorAction SilentlyContinue
    if ($commitExit -ne 0) {
        Write-Err2 "提交失败（可能没有需要提交的内容）。"
        Read-Host "按回车退出"; exit 1
    }
    Write-Ok "提交完成：$msg"
} else {
    Write-Host "`n没有新改动需要提交，直接推送当前 main。"
}

# ---------- 4. 推送到老师仓库 ----------
Write-Title "推送到老师仓库 teacher/main"
& git @gitNet push teacher main:main
$pushExit = $LASTEXITCODE

if ($pushExit -ne 0) {
    Write-Host ""
    Write-Err2 "推送到老师仓库失败（退出码 $pushExit）。常见原因与处理："
    Write-Host "  1) 网络连不上 GitHub：打开 SakuraCat 后重新双击本脚本；或确认代理端口为 12450。"
    Write-Host "  2) 权限不足 403：请老师在仓库 Settings -> Collaborators 确认已把"
    Write-Host "     komelo324125-cmyk 加为 Write，且你已在 GitHub 邮件/通知里接受邀请。"
    Write-Host "  3) 老师仓库已有新提交（non-fast-forward）：不要强推，先执行"
    Write-Host "     git fetch teacher  然后  git merge teacher/main  解决冲突后再推。"
    Write-Host "  4) 若弹出登录窗口，请用 komelo324125-cmyk 账号完成授权。"
    Read-Host "`n按回车退出"; exit 1
}

Write-Host ""
Write-Ok "已成功同步到老师仓库：https://github.com/ruichangli66/medresearch"
Write-Host "  提交：$(git rev-parse --short HEAD)" -ForegroundColor Gray
Write-Host "  提示：本脚本只更新老师仓库；要同时更新你自己的仓库，请运行「同步到GitHub.bat」。" -ForegroundColor Gray
Read-Host "`n按回车退出"
