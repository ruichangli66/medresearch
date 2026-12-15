# =====================================================================
# MedResearch AI · 一键提交并推送到 GitHub
# 由项目根目录的「同步到GitHub.bat」双击调用，也可在 PowerShell 中运行。
# 流程：检查环境 -> 显示改动 -> 输入提交说明 -> add -> 安全检查 ->
#       commit（UTF-8，避免中文乱码）-> push -> 显示结果
# =====================================================================

$ErrorActionPreference = 'Continue'
try { [Console]::OutputEncoding = [System.Text.Encoding]::UTF8 } catch {}
$OutputEncoding = [System.Text.Encoding]::UTF8

# 项目根目录 = 本脚本所在目录（scripts）的上一级
$ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$Root = Split-Path -Parent $ScriptDir
Set-Location $Root

function Write-Title($t) { Write-Host ""; Write-Host "==== $t ====" -ForegroundColor Cyan }
function Write-Ok($t)    { Write-Host "[OK] $t" -ForegroundColor Green }
function Write-Warn2($t) { Write-Host "[!] $t" -ForegroundColor Yellow }
function Write-Err2($t)  { Write-Host "[X] $t" -ForegroundColor Red }

Write-Host "============================================================" -ForegroundColor Green
Write-Host "   MedResearch AI · 一键同步到 GitHub" -ForegroundColor Green
Write-Host "   项目目录: $Root" -ForegroundColor Gray
Write-Host "============================================================" -ForegroundColor Green

# 1. 检查 git
if (-not (Get-Command git -ErrorAction SilentlyContinue)) {
    Write-Err2 "未检测到 git 命令，请先安装 Git for Windows：https://git-scm.com/download/win"
    exit 1
}

# 2. 检查是否为 Git 仓库
if (-not (Test-Path (Join-Path $Root '.git'))) {
    Write-Err2 "当前目录不是 Git 仓库（缺少 .git 文件夹）。请确认本脚本位于项目的 scripts 目录内。"
    exit 1
}

# 3. 检查远程 origin
$remotes = @(git remote 2>$null | ForEach-Object { $_.Trim() } | Where-Object { $_ })
if ($remotes -notcontains 'origin') {
    Write-Err2 "尚未配置远程仓库 origin。请先完成首次推送配置（git remote add origin <仓库地址>）。"
    exit 1
}
$originUrl = (git remote get-url origin 2>$null)
$branch    = (git rev-parse --abbrev-ref HEAD 2>$null)
Write-Ok "远程仓库 : $originUrl"
Write-Ok "当前分支 : $branch"

# 统一中文显示与提交编码（仓库级，幂等）
git config i18n.commitEncoding utf-8 | Out-Null
git config i18n.logOutputEncoding utf-8 | Out-Null
git config core.quotepath false | Out-Null

# 4. 显示当前改动
Write-Title "当前改动（git status）"
$status = @(git status --porcelain)
if ($status.Count -gt 0) {
    $status | ForEach-Object { Write-Host "  $_" }
} else {
    Write-Host "  （工作区干净，没有未提交的改动）" -ForegroundColor Gray
}

# 5. 决定是否提交
$hasChanges = $status.Count -gt 0
$msg = ''
if ($hasChanges) {
    Write-Host ""
    $inputMsg = Read-Host "请输入本次提交说明（直接回车则使用默认：更新代码）"
    if ([string]::IsNullOrWhiteSpace($inputMsg)) { $msg = '更新代码' } else { $msg = $inputMsg.Trim() }
} else {
    Write-Host ""
    $ans = Read-Host "没有新的改动。是否仍要把本地已有的提交推送到 GitHub？(Y/N，默认 Y)"
    if ($ans -match '^[Nn]') {
        Write-Host "已取消，未做任何改动。" -ForegroundColor Gray
        exit 0
    }
}

# 6. add + 安全检查 + commit
if ($hasChanges) {
    Write-Title "暂存改动（git add -A）"
    git add -A
    if ($LASTEXITCODE -ne 0) { Write-Err2 "git add 失败，请检查上方报错。"; exit 1 }

    # 6.1 敏感文件拦截（密钥 / 本地账号库 / 证书 / 环境变量）
    $staged = @(git diff --cached --name-only)
    $badPattern = '(?i)(^\.env($|\.)|config\.local\.json$|mr_auth\.db$|\.pem$|\.p12$|\.key$|id_rsa|accessKey|secretKey)'
    $bad = @($staged | Where-Object { $_ -match $badPattern })
    if ($bad.Count -gt 0) {
        Write-Err2 "暂存区检测到可能包含密钥或本地数据的敏感文件，已中止提交："
        $bad | ForEach-Object { Write-Host "    $_" -ForegroundColor Red }
        Write-Host "请确认这些文件已写入 .gitignore（或从暂存区移除）后重试。" -ForegroundColor Yellow
        exit 1
    }

    # 6.2 大文件拦截（>50MB，防止误传安装包 / 依赖 / 构建产物）
    $big = @()
    foreach ($f in $staged) {
        if ($f -and (Test-Path -LiteralPath $f -PathType Leaf)) {
            $len = (Get-Item -LiteralPath $f).Length
            if ($len -gt 50MB) { $big += ("{0}  ({1} MB)" -f $f, [math]::Round($len / 1MB, 1)) }
        }
    }
    if ($big.Count -gt 0) {
        Write-Err2 "暂存区包含超过 50MB 的大文件，已中止提交（请确认 .gitignore 已排除安装包、node_modules、构建产物）："
        $big | ForEach-Object { Write-Host "    $_" -ForegroundColor Red }
        exit 1
    }

    # 6.3 用 UTF-8 无 BOM 临时文件传递提交信息，避免中文乱码
    Write-Title "提交（git commit）"
    $tmpMsg = Join-Path $env:TEMP ("mr-commit-" + [Guid]::NewGuid().ToString('N') + ".txt")
    [System.IO.File]::WriteAllText($tmpMsg, $msg, (New-Object System.Text.UTF8Encoding($false)))
    git commit -F $tmpMsg
    $commitCode = $LASTEXITCODE
    Remove-Item -LiteralPath $tmpMsg -Force -ErrorAction SilentlyContinue
    if ($commitCode -ne 0) {
        Write-Warn2 "提交未成功（可能没有实际变化），将继续尝试推送已有提交。"
    } else {
        Write-Ok "已提交：$msg"
    }
}

# 7. push
Write-Title "推送到 GitHub（首次可能弹出登录窗口，请在浏览器中完成授权）"
git push
$pushCode = $LASTEXITCODE
if ($pushCode -ne 0) {
    Write-Host ""
    Write-Err2 "推送失败（退出码 $pushCode）。常见原因与处理："
    Write-Host "  1) 网络超时 / Failed to connect：请先打开代理软件（如 SakuraCat），再重新双击本脚本；"
    Write-Host "  2) 弹出 GitHub 登录窗口：请在浏览器用你的 GitHub 账号完成授权；"
    Write-Host "  3) 提示 rejected / non-fast-forward：说明远程有新提交，先在项目目录执行 git pull 合并后再推；"
    Write-Host "  4) 其他报错：请把本窗口上方的完整红色信息截图反馈。" -ForegroundColor Gray
    exit $pushCode
}

# 8. 成功
Write-Host ""
Write-Host "============================================================" -ForegroundColor Green
Write-Ok "同步完成！最新提交："
git log --oneline -1
Write-Host "仓库地址：$originUrl" -ForegroundColor Cyan
Write-Host "============================================================" -ForegroundColor Green
exit 0
