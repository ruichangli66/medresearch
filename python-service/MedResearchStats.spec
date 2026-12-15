# -*- mode: python ; coding: utf-8 -*-
"""PyInstaller 打包配置：把 FastAPI 统计引擎打成 onedir 目录。

构建（在 python-service 目录、使用 .venv）：
    .venv\\Scripts\\python.exe -m PyInstaller --noconfirm --clean MedResearchStats.spec

产物：
    dist\\MedResearchStats\\MedResearchStats.exe   （Electron 会把整个目录作为资源内置）
"""
from PyInstaller.utils.hooks import collect_all, collect_submodules

datas = []
binaries = []
hiddenimports = []

# 科学计算 / 统计库存在动态导入与自带数据文件，整包收集最稳妥
for pkg in [
    "uvicorn",
    "fastapi",
    "starlette",
    "pandas",
    "numpy",
    "scipy",
    "statsmodels",
    "lifelines",
    "sklearn",
    "openpyxl",
    "xlrd",
    "multipart",
]:
    try:
        d, b, h = collect_all(pkg)
        datas += d
        binaries += b
        hiddenimports += h
    except Exception as e:  # noqa: BLE001
        print(f"[spec] collect_all({pkg}) 跳过：{e}")

# 本项目 app 包及其全部子模块（routers / services）
hiddenimports += collect_submodules("app")

a = Analysis(
    ["desktop_entry.py"],
    pathex=[],
    binaries=binaries,
    datas=datas,
    hiddenimports=hiddenimports,
    hookspath=[],
    hooksconfig={},
    runtime_hooks=[],
    excludes=[
        # 用不到的大件，减小体积
        "tkinter",
        "matplotlib",
        "PyQt5",
        "PySide2",
        "PySide6",
        "pytest",
        "IPython",
        "notebook",
    ],
    noarchive=False,
)

pyz = PYZ(a.pure)

exe = EXE(
    pyz,
    a.scripts,
    [],
    exclude_binaries=True,
    name="MedResearchStats",
    debug=False,
    bootloader_ignore_signals=False,
    strip=False,
    upx=False,
    console=True,  # 保留控制台：Electron 以管道方式捕获日志；正式版可改 False
    disable_windowed_traceback=False,
    argv_emulation=False,
    target_arch=None,
    codesign_identity=None,
    entitlements_file=None,
)

coll = COLLECT(
    exe,
    a.binaries,
    a.datas,
    strip=False,
    upx=False,
    upx_exclude=[],
    name="MedResearchStats",
)
