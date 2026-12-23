"""Rutas de apariciones: vista diaria, calendario y acciones sobre tareas."""
from __future__ import annotations

import re
from datetime import date
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Depends, HTTPException

from .. import logic
from ..db import get_db, get_settings
from ..deps import get_current_user, require_admin
from ..photos import delete_photo_file
from ..schemas import CompleteIn, ReassignIn, SkipIn
from ..security import now_iso

router = APIRouter(tags=["occurrences"])

MONTH_RE = re.compile(r"^\d{4}-(0[1-9]|1[0-2])$")


def _ctx(db):
    settings = get_settings(db)
    tz = ZoneInfo(settings["timezone"])
    today = logic.local_today(settings)
    return settings, tz, today


@router.get("/overview")
def overview(date: str | None = None, user: dict = Depends(get_current_user)):
    with get_db() as db:
        settings, tz, today = _ctx(db)
        if date:
            try:
                selected = logic.parse_date(date)
            except ValueError:
                raise HTTPException(status_code=422, detail="Fecha inválida")
        else:
            selected = today

        items = logic.fetch_occurrences(
            db, user, today, tz, "WHERE o.due_date = ?", (selected.isoformat(),)
        )
        overdue: list[dict] = []
        if selected == today:
            overdue = logic.fetch_occurrences(
                db,
                user,
                today,
                tz,
                "WHERE o.status = 'pending' AND o.due_date < ?",
                (today.isoformat(),),
                order=" ORDER BY o.due_date ASC, o.id",
            )

        member_map: dict[int, dict] = {}
        for u in db.execute("SELECT * FROM users WHERE active = 1 ORDER BY id").fetchall():
            member_map[u["id"]] = {
                "user_id": u["id"],
                "name": u["name"],
                "color": u["color"],
                "emoji": u["emoji"] or "",
                "assigned": 0,
                "done": 0,
                "points": 0,
            }
        for it in items:
            member = member_map.get(it["assignee_id"])
            if member is None:
                member = {
                    "user_id": it["assignee_id"],
                    "name": it["assignee_name"],
                    "color": it["assignee_color"],
                    "emoji": it["assignee_emoji"] or "",
                    "assigned": 0,
                    "done": 0,
                    "points": 0,
                }
                member_map[it["assignee_id"]] = member
            if it["status"] != "skipped":
                member["assigned"] += 1
                if it["status"] == "done":
                    member["done"] += 1
                    member["points"] += it["points_awarded"]

        return {
            "date": selected.isoformat(),
            "today": today.isoformat(),
            "items": items,
            "overdue": overdue,
            "members": list(member_map.values()),
        }


@router.get("/calendar")
def calendar(month: str | None = None, user: dict = Depends(get_current_user)):
    with get_db() as db:
        settings, tz, today = _ctx(db)
        if month:
            if not MONTH_RE.match(month):
                raise HTTPException(status_code=422, detail="Mes inválido, usa el formato YYYY-MM")
            first = date(int(month[:4]), int(month[5:7]), 1)
        else:
            first = today.replace(day=1)
        last = date(first.year, first.month, logic.last_day_of_month(first.year, first.month))
        rows = logic.fetch_occurrences(
            db,
            user,
            today,
            tz,
            "WHERE o.due_date >= ? AND o.due_date <= ?",
            (first.isoformat(), last.isoformat()),
        )
        days: dict[str, list[dict]] = {}
        for it in rows:
            days.setdefault(it["due_date"], []).append(it)
        return {
            "month": first.strftime("%Y-%m"),
            "today": today.isoformat(),
            "days": days,
        }


def _load_occurrence(db, occurrence_id: int):
    row = db.execute(logic.OCCURRENCE_SELECT + " WHERE o.id = ?", (occurrence_id,)).fetchone()
    if row is None:
        raise HTTPException(status_code=404, detail="Tarea no encontrada")
    return row


def _clear_photos(db, occurrence_id: int) -> None:
    rows = db.execute(
        "SELECT filename FROM occurrence_photos WHERE occurrence_id = ?", (occurrence_id,)
    ).fetchall()
    if rows:
        db.execute("DELETE FROM occurrence_photos WHERE occurrence_id = ?", (occurrence_id,))
        for r in rows:
            delete_photo_file(r["filename"])


@router.get("/occurrences/{occurrence_id}")
def get_occurrence(occurrence_id: int, user: dict = Depends(get_current_user)):
    with get_db() as db:
        settings, tz, today = _ctx(db)
        view = logic.fetch_occurrence_view(db, occurrence_id, user, today, tz)
        if view is None:
            raise HTTPException(status_code=404, detail="Tarea no encontrada")
        return {"occurrence": view}


@router.post("/occurrences/{occurrence_id}/complete")
def complete_occurrence(
    occurrence_id: int, data: CompleteIn, user: dict = Depends(get_current_user)
):
    with get_db() as db:
        settings, tz, today = _ctx(db)
        row = _load_occurrence(db, occurrence_id)
        if row["status"] == "done":
            raise HTTPException(status_code=409, detail="Esta tarea ya está completada")
        if row["status"] == "skipped":
            raise HTTPException(
                status_code=409,
                detail="Esta tarea está omitida; pide a un administrador que la reactive",
            )
        if user["role"] == "viewer" or not (
            user["role"] == "admin" or row["assignee_id"] == user["id"]
        ):
            raise HTTPException(
                status_code=403,
                detail="Solo la persona asignada (o un administrador) puede completar esta tarea",
            )
        now = now_iso()
        db.execute(
            "UPDATE occurrences SET status = 'done', completed_at = ?, completed_by = ?, note = ?, "
            "points_awarded = ?, updated_at = ? WHERE id = ?",
            (now, user["id"], data.note, int(row["task_points"]), now, occurrence_id),
        )
        view = logic.fetch_occurrence_view(db, occurrence_id, user, today, tz)
        return {"occurrence": view}


@router.post("/occurrences/{occurrence_id}/uncomplete")
def uncomplete_occurrence(occurrence_id: int, user: dict = Depends(get_current_user)):
    with get_db() as db:
        settings, tz, today = _ctx(db)
        row = _load_occurrence(db, occurrence_id)
        if row["status"] != "done":
            raise HTTPException(status_code=409, detail="Esta tarea no está completada")
        due = logic.parse_date(row["due_date"])
        allowed = user["role"] == "admin" or (
            user["role"] != "viewer" and row["assignee_id"] == user["id"] and due >= today
        )
        if not allowed:
            raise HTTPException(
                status_code=403,
                detail="Solo puedes desmarcar tareas de hoy o futuras; pide a un administrador si necesitas corregir un día anterior",
            )
        now = now_iso()
        _clear_photos(db, occurrence_id)
        db.execute(
            "UPDATE occurrences SET status = 'pending', completed_at = NULL, completed_by = NULL, "
            "note = '', points_awarded = 0, updated_at = ? WHERE id = ?",
            (now, occurrence_id),
        )
        view = logic.fetch_occurrence_view(db, occurrence_id, user, today, tz)
        return {"occurrence": view}


@router.post("/occurrences/{occurrence_id}/skip")
def skip_occurrence(occurrence_id: int, data: SkipIn, admin: dict = Depends(require_admin)):
    with get_db() as db:
        settings, tz, today = _ctx(db)
        row = _load_occurrence(db, occurrence_id)
        if row["status"] == "done":
            raise HTTPException(status_code=409, detail="Primero desmarca la tarea como hecha.")
        new_status = "skipped" if data.skipped else "pending"
        now = now_iso()
        if data.skipped:
            _clear_photos(db, occurrence_id)
        db.execute(
            "UPDATE occurrences SET status = ?, completed_at = NULL, completed_by = NULL, "
            "note = '', points_awarded = 0, updated_at = ? WHERE id = ?",
            (new_status, now, occurrence_id),
        )
        view = logic.fetch_occurrence_view(db, occurrence_id, admin, today, tz)
        return {"occurrence": view}


@router.post("/occurrences/{occurrence_id}/reassign")
def reassign_occurrence(occurrence_id: int, data: ReassignIn, admin: dict = Depends(require_admin)):
    with get_db() as db:
        settings, tz, today = _ctx(db)
        row = _load_occurrence(db, occurrence_id)
        if row["status"] == "done":
            raise HTTPException(status_code=409, detail="Primero desmarca la tarea para poder reasignarla.")
        target = db.execute(
            "SELECT id, active, role FROM users WHERE id = ?", (data.assignee_id,)
        ).fetchone()
        if target is None or not target["active"] or target["role"] == "viewer":
            raise HTTPException(
                status_code=422,
                detail="El integrante seleccionado no está activo o es de solo lectura",
            )
        db.execute(
            "UPDATE occurrences SET assignee_id = ?, updated_at = ? WHERE id = ?",
            (data.assignee_id, now_iso(), occurrence_id),
        )
        view = logic.fetch_occurrence_view(db, occurrence_id, admin, today, tz)
        return {"occurrence": view}
