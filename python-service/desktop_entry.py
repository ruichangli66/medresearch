"""桌面版（PyInstaller）打包入口。

与开发入口 run.py 的区别：
- 直接传入 app 对象（而非 "app.main:app" 字符串），PyInstaller 可静态追踪依赖；
- 监听地址 / 端口 / 数据目录 / 令牌均由 app.config 从环境变量读取，
  桌面外壳（Electron）启动时通过环境变量注入；
- 打包后由 Electron 主进程拉起本进程，退出时一并结束。

本地调试（不打包）也可运行：
    set MEDRESEARCH_PORT=8766 && python desktop_entry.py
"""
from __future__ import annotations

import uvicorn

from app.config import HOST, PORT
from app.main import app

if __name__ == "__main__":
    print(f"[MedResearch AI] 桌面统计引擎启动中：http://{HOST}:{PORT}")
    print(f"[MedResearch AI] 接口文档：http://{HOST}:{PORT}/docs")
    uvicorn.run(app, host=HOST, port=PORT, reload=False, log_level="info")
