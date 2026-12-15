"""本地邮箱 / 用户名账号路由（SQLite + PBKDF2 + 随机 Token）。

为什么有这套：
- 未关联 uniCloud 云空间、或云函数尚未上传时，云端 user-co 不可用；
- 本地 Python 服务（127.0.0.1:8765）提供一套零外部依赖的账号体系，
  让“邮箱注册 → 登录 → 刷新保持 → 退出”在本机即可完整跑通。
- 账号数据保存在 python-service/data/mr_auth.db，不出本机；
  以后关联并部署 uniCloud 后，可平滑切换到云端 user-co（前端已保留云端方法）。

安全说明：
- 密码使用 PBKDF2-HMAC-SHA256（20 万次迭代 + 随机盐）加盐哈希，绝不存明文；
- 登录 Token 为随机串，数据库只存其 SHA256 哈希，有效期 30 天；
- 服务仅绑定 127.0.0.1，不对外暴露。
"""
from __future__ import annotations

import hashlib
import hmac
import secrets
import sqlite3
import time
from contextlib import closing
from typing import Any

from fastapi import APIRouter, HTTPException, Request

from ..config import BASE_DIR

router = APIRouter(prefix="/api/auth", tags=["auth"])

AUTH_DB = BASE_DIR / "data" / "mr_auth.db"
TOKEN_TTL_MS = 30 * 24 * 3600 * 1000
PBKDF2_ITERATIONS = 200_000

USERNAME_RE = r"^[a-z0-9_@.\-]{3,64}$"
EMAIL_RE = r"^[^@\s]+@[^@\s]+\.[^@\s]+$"


def now_ms() -> int:
    return int(time.time() * 1000)


def _connect() -> sqlite3.Connection:
    AUTH_DB.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(str(AUTH_DB), timeout=10)
    conn.row_factory = sqlite3.Row
    try:
        conn.execute("PRAGMA journal_mode=WAL;")
    except sqlite3.Error:
        pass
    return conn


def init_db() -> None:
    with closing(_connect()) as conn:
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS users (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                username TEXT NOT NULL UNIQUE,
                email TEXT,
                nickname TEXT,
                password_hash TEXT NOT NULL,
                password_salt TEXT NOT NULL,
                token_hash TEXT,
                token_expire INTEGER,
                role TEXT NOT NULL DEFAULT 'user',
                status TEXT NOT NULL DEFAULT 'active',
                created_at INTEGER NOT NULL,
                last_login_at INTEGER
            )
            """
        )
        conn.commit()


# 模块导入即建表（CREATE TABLE IF NOT EXISTS 幂等），保证服务启动后即可用
init_db()


def hash_password(password: str, salt: str) -> str:
    return hashlib.pbkdf2_hmac(
        "sha256",
        password.encode("utf-8"),
        salt.encode("utf-8"),
        PBKDF2_ITERATIONS,
    ).hex()


def new_token() -> tuple[str, str, int]:
    raw = secrets.token_urlsafe(32)
    return raw, hashlib.sha256(raw.encode("utf-8")).hexdigest(), now_ms() + TOKEN_TTL_MS


def public_user(row: sqlite3.Row) -> dict[str, Any]:
    """返回给前端的用户资料，字段与云端 user-co / 演示模式保持一致。"""
    return {
        "_id": f"local-user-{row['id']}",
        "username": row["username"],
        "email": row["email"] or "",
        "nickname": row["nickname"] or row["username"],
        "avatar": "",
        "role": row["role"] or "user",
        "status": row["status"] or "active",
        "authProvider": "local",
        "settings": {"privacy": {"deidentify": True}},
        "created_at": row["created_at"],
        "last_login_at": row["last_login_at"],
    }


def _extract_token(request: Request) -> str:
    auth = request.headers.get("authorization", "")
    if auth.lower().startswith("bearer "):
        return auth[7:].strip()
    return request.headers.get("x-mr-token", "").strip()


def require_user(request: Request) -> sqlite3.Row:
    token = _extract_token(request)
    if not token:
        raise HTTPException(status_code=401, detail="未登录或登录已过期，请重新登录")
    token_hash = hashlib.sha256(token.encode("utf-8")).hexdigest()
    with closing(_connect()) as conn:
        row = conn.execute(
            "SELECT * FROM users WHERE token_hash = ? LIMIT 1", (token_hash,)
        ).fetchone()
    if not row:
        raise HTTPException(status_code=401, detail="登录状态无效，请重新登录")
    if row["status"] == "disabled":
        raise HTTPException(status_code=403, detail="账号已被停用")
    if not row["token_expire"] or row["token_expire"] < now_ms():
        raise HTTPException(status_code=401, detail="登录已过期，请重新登录")
    return row


@router.post("/register")
async def register(body: dict | None = None):
    body = body or {}
    username = str(body.get("username", "")).strip().lower()
    password = str(body.get("password", ""))
    nickname = str(body.get("nickname", "")).strip()

    if not username or not __import__("re").match(USERNAME_RE, username):
        raise HTTPException(
            status_code=400,
            detail="账号需为 3-64 位字母、数字或 @ . _ -（建议直接用邮箱注册）",
        )
    if "@" in username and not __import__("re").match(EMAIL_RE, username):
        raise HTTPException(status_code=400, detail="邮箱格式不正确，请检查后重试")
    if len(password) < 8:
        raise HTTPException(status_code=400, detail="密码长度至少 8 位")

    salt = secrets.token_hex(16)
    pw_hash = hash_password(password, salt)
    token, token_hash, expire = new_token()
    ts = now_ms()
    email = username if "@" in username else None

    try:
        with closing(_connect()) as conn:
            cur = conn.execute(
                """
                INSERT INTO users
                    (username, email, nickname, password_hash, password_salt,
                     token_hash, token_expire, role, status, created_at, last_login_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, 'user', 'active', ?, ?)
                """,
                (
                    username,
                    email,
                    nickname or username,
                    pw_hash,
                    salt,
                    token_hash,
                    expire,
                    ts,
                    ts,
                ),
            )
            conn.commit()
            uid = cur.lastrowid
            row = conn.execute("SELECT * FROM users WHERE id = ?", (uid,)).fetchone()
    except sqlite3.IntegrityError:
        raise HTTPException(status_code=409, detail="该账号已注册，请直接登录")

    return {"token": token, "userInfo": public_user(row)}


@router.post("/login")
async def login(body: dict | None = None):
    body = body or {}
    username = str(body.get("username", "")).strip().lower()
    password = str(body.get("password", ""))

    if not username or not password:
        raise HTTPException(status_code=400, detail="请输入账号和密码")

    with closing(_connect()) as conn:
        row = conn.execute(
            "SELECT * FROM users WHERE username = ? LIMIT 1", (username,)
        ).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="账号不存在，请先注册")
        if row["status"] == "disabled":
            raise HTTPException(status_code=403, detail="账号已被停用")
        if not hmac.compare_digest(
            row["password_hash"], hash_password(password, row["password_salt"])
        ):
            raise HTTPException(status_code=401, detail="账号或密码错误")

        token, token_hash, expire = new_token()
        conn.execute(
            "UPDATE users SET token_hash = ?, token_expire = ?, last_login_at = ? WHERE id = ?",
            (token_hash, expire, now_ms(), row["id"]),
        )
        conn.commit()
        row = conn.execute("SELECT * FROM users WHERE id = ?", (row["id"],)).fetchone()

    return {"token": token, "userInfo": public_user(row)}


@router.get("/me")
async def me(request: Request):
    row = require_user(request)
    return {"userInfo": public_user(row)}


@router.post("/logout")
async def logout(request: Request):
    token = _extract_token(request)
    if token:
        token_hash = hashlib.sha256(token.encode("utf-8")).hexdigest()
        with closing(_connect()) as conn:
            conn.execute(
                "UPDATE users SET token_hash = '', token_expire = 0 WHERE token_hash = ?",
                (token_hash,),
            )
            conn.commit()
    return {"success": True}


@router.get("/status")
async def status():
    with closing(_connect()) as conn:
        count = conn.execute("SELECT COUNT(*) AS c FROM users").fetchone()["c"]
    return {"mode": "local", "service": "medresearch-auth", "users": count}
