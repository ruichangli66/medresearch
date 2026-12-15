"""
MedResearch AI 本地统计服务入口。

启动：python run.py  或  uvicorn app.main:app --host 127.0.0.1 --port 8765
健康检查：GET http://127.0.0.1:8765/health
交互式文档：http://127.0.0.1:8765/docs
"""
from __future__ import annotations

import time

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from .config import CORS_ORIGINS, HOST, PORT, LOCAL_TOKEN
from .routers import auth, datasets, statistics

STARTED_AT = time.time()

app = FastAPI(
    title="MedResearch AI 统计服务",
    description="医学科研数据真实统计计算服务（本地运行，数据不出本机）",
    version="1.0.0",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=CORS_ORIGINS,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.middleware("http")
async def strip_pyapi_prefix(request: Request, call_next):
    # 兼容：部分前端 / 旧版 devServer 代理未做 pathRewrite，会把 /pyapi 前缀
    # 原样转发到本服务（例如 /pyapi/health、/pyapi/api/auth/register）。
    # 这里统一剥掉 /pyapi 前缀，使“带前缀直连”和“经代理重写”两种方式都能命中路由。
    path = request.scope.get("path", "")
    if path.startswith("/pyapi"):
        new_path = path[len("/pyapi"):]
        request.scope["path"] = new_path if new_path.startswith("/") else "/" + new_path
    return await call_next(request)


@app.middleware("http")
async def local_token_guard(request: Request, call_next):
    # 桌面版安全加固：外壳启动时通过 MEDRESEARCH_TOKEN 注入随机令牌，
    # 仅允许携带正确 X-MR-Token 的本机请求访问 /api/*，防止本机其他网页/进程
    # 跨站调用统计接口。未配置令牌（开发模式 / 旧启动器）时完全放行。
    if LOCAL_TOKEN and request.url.path.startswith("/api/"):
        provided = request.headers.get("x-mr-token", "")
        if provided != LOCAL_TOKEN:
            return JSONResponse(status_code=403, content={"detail": "本地统计服务令牌校验失败"})
    return await call_next(request)


app.include_router(auth.router)
app.include_router(datasets.router)
app.include_router(statistics.router)


@app.get("/health", tags=["meta"])
async def health():
    return {
        "status": "ok",
        "service": "medresearch-stats",
        "version": "1.0.0",
        "host": HOST,
        "port": PORT,
        "uptimeSec": int(time.time() - STARTED_AT),
    }


@app.get("/", tags=["meta"])
async def root():
    return {
        "service": "MedResearch AI Statistics",
        "docs": "/docs",
        "health": "/health",
        "endpoints": [
            "POST /api/auth/register",
            "POST /api/auth/login",
            "GET  /api/auth/me",
            "POST /api/auth/logout",
            "GET  /api/auth/status",
            "POST /api/datasets/upload",
            "GET  /api/datasets/{id}/quality",
            "POST /api/datasets/{id}/descriptive",
            "POST /api/statistics/test",
            "POST /api/statistics/assumptions",
            "POST /api/statistics/chart",
            "POST /api/statistics/patterns",
        ],
    }


@app.exception_handler(Exception)
async def unhandled_exception_handler(request: Request, exc: Exception):  # noqa: ARG001
    return JSONResponse(status_code=500, content={"detail": f"服务内部错误：{exc}"})
