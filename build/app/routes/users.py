"""Rutas de gestión de integrantes (solo administradores)."""
from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, Request

from .. import logic
from ..db import get_db, get_settings
from ..deps import require_admin
from ..schemas import UserCreate, UserUpdate
from ..security import COOKIE_NAME, delete_user_sessions, hash_password, now_iso
from ..services import public_user

router = APIRouter(prefix="/users", tags=["users"])


def _get_user(db, user_id: int):
    row = db.execute("SELECT * FROM users WHERE id = ?", (user_id,)).fetchone()
    if row is None:
        raise HTTPException(status_code=404, detail="Integrante no encontrado")
    return row


@router.get("")
def list_users(admin: dict = Depends(require_admin)):
    with get_db() as db:
        rows = db.execute("SELECT * FROM users ORDER BY active DESC, name COLLATE NOCASE").fetchall()
        return {"users": [public_user(r, private=True) for r in rows]}


@router.post("", status_code=201)
def create_user(data: UserCreate, admin: dict = Depends(require_admin)):
    with get_db() as db:
        exists = db.execute("SELECT 1 FROM users WHERE username = ?", (data.username,)).fetchone()
        if exists:
            raise HTTPException(status_code=409, detail="Ese nombre de usuario ya está en uso")
        cur = db.execute(
            "INSERT INTO users (name, username, password_hash, role, color, emoji, active, created_at) "
            "VALUES (?, ?, ?, ?, ?, ?, 1, ?)",
            (
                data.name,
                data.username,
                hash_password(data.password),
                data.role,
                data.color,
                data.emoji or "",
                now_iso(),
            ),
        )
        row = _get_user(db, cur.lastrowid)
        return {"user": public_user(row, private=True)}


@router.patch("/{user_id}")
def update_user(
    user_id: int,
    data: UserUpdate,
    request: Request,
    admin: dict = Depends(require_admin),
):
    with get_db() as db:
        target = _get_user(db, user_id)
        fields = data.model_fields_set
        is_self = target["id"] == admin["id"]

        new_role = data.role if ("role" in fields and data.role is not None) else target["role"]
        new_active = bool(data.active) if ("active" in fields and data.active is not None) else bool(target["active"])

        if is_self and (new_role != target["role"] or new_active != bool(target["active"])):
            raise HTTPException(
                status_code=400,
                detail="No puedes cambiar tu propio rol ni desactivar tu propia cuenta.",
            )

        # Siempre debe quedar al menos un administrador activo
        if target["role"] == "admin" and target["active"] and (new_role != "admin" or not new_active):
            others = db.execute(
                "SELECT COUNT(*) FROM users WHERE role = 'admin' AND active = 1 AND id != ?", (user_id,)
            ).fetchone()[0]
            if others == 0:
                raise HTTPException(status_code=400, detail="Debe haber al menos un administrador activo.")

        if "username" in fields and data.username is not None and data.username != target["username"]:
            exists = db.execute(
                "SELECT 1 FROM users WHERE username = ? AND id != ?", (data.username, user_id)
            ).fetchone()
            if exists:
                raise HTTPException(status_code=409, detail="Ese nombre de usuario ya está en uso")

        updates: list[str] = []
        values: list = []
        for field in ("name", "username", "role", "color", "emoji"):
            if field in fields:
                value = getattr(data, field)
                if value is not None:
                    updates.append(f"{field} = ?")
                    values.append(value)
        if "active" in fields and data.active is not None and bool(data.active) != bool(target["active"]):
            updates.append("active = ?")
            values.append(1 if data.active else 0)

        password_changed = bool("password" in fields and data.password)
        if password_changed:
            updates.append("password_hash = ?")
            values.append(hash_password(data.password))

        if updates:
            values.append(user_id)
            db.execute(f"UPDATE users SET {', '.join(updates)} WHERE id = ?", values)

        archived_tasks: list[str] = []
        deactivated = bool(target["active"]) and not new_active

        if password_changed:
            if is_self:
                delete_user_sessions(db, user_id, keep_token=request.cookies.get(COOKIE_NAME))
            else:
                delete_user_sessions(db, user_id)
        if deactivated:
            delete_user_sessions(db, user_id)
            settings = get_settings(db)
            today = logic.local_today(settings)
            archived_tasks = logic.remove_user_from_tasks(db, user_id, today)
        elif target["active"] and target["role"] != "viewer" and new_role == "viewer":
            # Un perfil de solo lectura no puede tener tareas asignadas: las liberamos
            # y regeneramos las pendientes; las que queden vacías se archivan.
            settings = get_settings(db)
            today = logic.local_today(settings)
            archived_tasks = logic.remove_user_from_tasks(db, user_id, today)

        row = _get_user(db, user_id)
        return {
            "user": public_user(row, private=True),
            "deactivated": deactivated,
            "archived_tasks": archived_tasks,
        }
