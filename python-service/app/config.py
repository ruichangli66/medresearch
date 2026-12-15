"""服务配置：数据落盘目录、监听地址、CORS、本地访问令牌。

目录与端口优先级（便于桌面版打包与多实例调试）：
1. 环境变量 MEDRESEARCH_DATA_DIR / MEDRESEARCH_HOST / MEDRESEARCH_PORT
2. PyInstaller 打包后（sys.frozen）：数据写到当前用户目录，避免安装在
   Program Files 等只读位置；默认 127.0.0.1:8765
3. 开发模式（python run.py）：仍使用项目内 python-service/data，行为不变
"""
from __future__ import annotations

import os
import sys
from pathlib import Path

# python-service/ 根目录（开发模式下的基准目录）
BASE_DIR = Path(__file__).resolve().parent.parent


def _default_data_dir() -> Path:
    # 1) 环境变量优先（桌面外壳 / 调试时可指定）
    env_dir = os.environ.get("MEDRESEARCH_DATA_DIR", "").strip()
    if env_dir:
        return Path(env_dir)

    # 2) PyInstaller 打包后：写到用户可写目录
    if getattr(sys, "frozen", False):
        if sys.platform.startswith("win"):
            base = os.environ.get("APPDATA") or str(Path.home() / "AppData" / "Roaming")
            return Path(base) / "MedResearchAI" / "data"
        if sys.platform == "darwin":
            return Path.home() / "Library" / "Application Support" / "MedResearchAI" / "data"
        return Path.home() / ".local" / "share" / "MedResearchAI" / "data"

    # 3) 开发模式：项目内 data 目录
    return BASE_DIR / "data"


# 上传解析后的数据集以 JSON 落盘，供后续按 datasetId 读取（本地零数据库）
# 保持历史结构：<data根>/datasets
DATA_DIR = _default_data_dir() / "datasets"
DATA_DIR.mkdir(parents=True, exist_ok=True)

# 监听地址：默认仅本机回环，避免把统计服务暴露到局域网/公网
HOST = os.environ.get("MEDRESEARCH_HOST", "127.0.0.1").strip() or "127.0.0.1"
try:
    PORT = int(os.environ.get("MEDRESEARCH_PORT", "8765").strip() or "8765")
except ValueError:
    PORT = 8765

# 桌面外壳启动时注入的本地访问令牌；为空表示不校验（开发模式 / 旧版启动器）
LOCAL_TOKEN = os.environ.get("MEDRESEARCH_TOKEN", "").strip()

# 允许的前端来源（H5 devServer 8080 / 本地文件 / 桌面外壳 / 小程序与 App 由请求方直连）
CORS_ORIGINS = [
    "http://localhost:8080",
    "http://127.0.0.1:8080",
    "http://localhost:5173",
    "http://127.0.0.1:5173",
    "null",  # file:// 等本地来源
    "*",
]

# 上传文件大小上限（字节），默认 50MB
MAX_UPLOAD_BYTES = 50 * 1024 * 1024
