"""Rutas de autenticación, configuración inicial y perfil propio."""
from __future__ import annotations

import time

from fastapi import APIRouter, Depends, HTTPException, Request, Response

from .. import config
from ..db import count_users, get_db, set_setting
from ..deps import get_current_user
from ..schemas import LoginIn, PasswordChangeIn, ProfileUpdate, SetupIn
from ..security import (
    COOKIE_NAME,
    cookie_is_secure,
    create_session,
    delete_session,
    delete_user_sessions,
    get_user_by_session,
    hash_password,
    now_iso,
    verify_password,
)
from ..services import build_session_payload

router = APIRouter(prefix="/auth", tags=["auth"])

_failed_attempts: dict[str, list[float]] = {}
FAIL_LIMIT = 10
FAIL_WINDOW = 600.0


def _throttle_key(request: Request, username: str) -> str:
    host = request.client.host if request.client else "unknown"
    return f"{host}:{username.strip().lower()}"


def _check_throttle(key: str) -> None:
    now = time.monotonic()
    attempts = [t for t in _failed_attempts.get(key, []) if now - t < FAIL_WINDOW]
    _failed_attempts[key] = attempts
    if len(attempts) >= FAIL_LIMIT:
        raise HTTPException(
            status_code=429,
            detail="Demasiados intentos fallidos. Espera unos minutos e inténtalo de nuevo.",
        )


def _record_failure(key: str) -> None:
    _failed_attempts.setdefault(key, []).append(time.monotonic())


def _set_cookie(response: Response, request: Request, token: str) -> None:
    response.set_cookie(
        key=COOKIE_NAME,
        value=token,
        max_age=config.SESSION_DAYS * 86400,
        httponly=True,
        samesite="lax",
        secure=cookie_is_secure(request),
        path="/",
    )


def _clear_cookie(response: Response) -> None:
    response.delete_cookie(key=COOKIE_NAME, path="/", httponly=True, samesite="lax")


@router.get("/me")
def auth_me(request: Request):
    token = request.cookies.get(COOKIE_NAME)
    with get_db() as db:
        setup_required = count_users(db) == 0
        row = get_user_by_session(db, token) if token else None
        if row is None:
            raise HTTPException(
                status_code=401,
                detail={"code": "unauthorized", "setup_required": setup_required},
            )
        return build_session_payload(db, row)


@router.post("/setup")
def auth_setup(data: SetupIn, request: Request, response: Response):
    with get_db() as db:
        if count_users(db) > 0:
            raise HTTPException(status_code=403, detail="La aplicación ya está configurada.")
        now = now_iso()
        cur = db.execute(
            "INSERT INTO users (name, username, password_hash, role, color, emoji, active, created_at) "
            "VALUES (?, ?, ?, 'admin', ?, ?, 1, ?)",
            (data.name, data.username, hash_password(data.password), data.color, data.emoji or "🏠", now),
        )
        user_id = cur.lastrowid
        set_setting(db, "household_name", data.household_name)
        set_setting(db, "timezone", data.timezone)
        set_setting(db, "week_start", str(data.week_start))
        token = create_session(db, user_id)
        row = db.execute("SELECT * FROM users WHERE id = ?", (user_id,)).fetchone()
        payload = build_session_payload(db, row)
    _set_cookie(response, request, token)
    return payload


@router.post("/login")
def auth_login(data: LoginIn, request: Request, response: Response):
    username = data.username.strip().lower().lstrip("@")
    key = _throttle_key(request, username)
    _check_throttle(key)
    with get_db() as db:
        row = db.execute("SELECT * FROM users WHERE username = ?", (username,)).fetchone()
        if row is None or not verify_password(data.password, row["password_hash"]):
            _record_failure(key)
            raise HTTPException(status_code=401, detail="Usuario o contraseña incorrectos")
        if not row["active"]:
            raise HTTPException(status_code=403, detail="Tu cuenta está desactivada. Habla con un administrador.")
        _failed_attempts.pop(key, None)
        token = create_session(db, row["id"])
        payload = build_session_payload(db, row)
    _set_cookie(response, request, token)
    return payload


@router.post("/logout")
def auth_logout(request: Request, response: Response):
    token = request.cookies.get(COOKIE_NAME)
    with get_db() as db:
        delete_session(db, token)
    _clear_cookie(response)
    return {"ok": True}


@router.patch("/me")
def update_me(data: ProfileUpdate, user: dict = Depends(get_current_user)):
    with get_db() as db:
        fields = data.model_fields_set
        updates: list[str] = []
        values: list = []
        for field in ("name", "color", "emoji", "ntfy_topic"):
            if field in fields:
                value = getattr(data, field)
                if value is None:
                    continue
                updates.append(f"{field} = ?")
                values.append(value)
        if updates:
            values.append(user["id"])
            db.execute(f"UPDATE users SET {', '.join(updates)} WHERE id = ?", values)
        row = db.execute("SELECT * FROM users WHERE id = ?", (user["id"],)).fetchone()
        return build_session_payload(db, row)


@router.post("/password")
def change_password(data: PasswordChangeIn, request: Request, user: dict = Depends(get_current_user)):
    with get_db() as db:
        row = db.execute("SELECT * FROM users WHERE id = ?", (user["id"],)).fetchone()
        if not verify_password(data.current_password, row["password_hash"]):
            raise HTTPException(status_code=400, detail="La contraseña actual no es correcta")
        db.execute(
            "UPDATE users SET password_hash = ? WHERE id = ?",
            (hash_password(data.new_password), user["id"]),
        )
        delete_user_sessions(db, user["id"], keep_token=request.cookies.get(COOKIE_NAME))
    return {"ok": True}
