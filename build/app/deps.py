"""Dependencias de autenticación y autorización para FastAPI."""
from __future__ import annotations

from fastapi import Depends, HTTPException, Request

from .db import get_db
from .security import COOKIE_NAME, get_user_by_session


def get_current_user(request: Request) -> dict:
    token = request.cookies.get(COOKIE_NAME)
    if not token:
        raise HTTPException(status_code=401, detail="No has iniciado sesión")
    with get_db() as db:
        row = get_user_by_session(db, token)
        if row is None:
            raise HTTPException(status_code=401, detail="La sesión ha caducado. Vuelve a iniciar sesión.")
        return dict(row)


def require_admin(user: dict = Depends(get_current_user)) -> dict:
    if user.get("role") != "admin":
        raise HTTPException(status_code=403, detail="Solo un administrador puede hacer esto")
    return user
