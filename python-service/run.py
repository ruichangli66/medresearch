"""开发/本地启动入口：python run.py"""
import uvicorn

from app.config import HOST, PORT

if __name__ == "__main__":
    print(f"[MedResearch AI] 统计服务启动中：http://{HOST}:{PORT}")
    print(f"[MedResearch AI] 接口文档：http://{HOST}:{PORT}/docs")
    uvicorn.run("app.main:app", host=HOST, port=PORT, reload=False, log_level="info")
