"""Rutas de tareas y vista previa de rotaciones."""
from __future__ import annotations

import json

from fastapi import APIRouter, Depends, HTTPException

from .. import logic
from ..db import get_db, get_settings
from ..deps import get_current_user, require_admin
from ..photos import delete_photo_file
from ..schemas import TaskActiveIn, TaskData
from ..security import now_iso

router = APIRouter(prefix="/tasks", tags=["tasks"])


def _today(db):
    settings = get_settings(db)
    return logic.local_today(settings)


def _get_task(db, task_id: int):
    row = db.execute("SELECT * FROM tasks WHERE id = ?", (task_id,)).fetchone()
    if row is None:
        raise HTTPException(status_code=404, detail="Tarea no encontrada")
    return row


def _validate_assignees(db, ids: list[int]) -> None:
    if not ids:
        raise HTTPException(status_code=422, detail="Selecciona al menos un integrante para la tarea")
    placeholders = ",".join("?" for _ in ids)
    rows = db.execute(
        f"SELECT id, active, role FROM users WHERE id IN ({placeholders})", ids
    ).fetchall()
    eligible_ids = {r["id"] for r in rows if r["active"] and r["role"] != "viewer"}
    if any(uid not in eligible_ids for uid in ids):
        raise HTTPException(
            status_code=422,
            detail="Algún integrante seleccionado no existe, está desactivado o es de solo lectura",
        )


def _task_row_to_db(spec: logic.TaskSpec) -> tuple:
    return (
        spec.title,
        spec.description,
        spec.emoji,
        spec.color,
        spec.points,
        spec.schedule_type,
        spec.interval_days,
        json.dumps(spec.weekdays),
        spec.day_of_month,
        spec.start_date.isoformat(),
        spec.end_date.isoformat() if spec.end_date else None,
        spec.rotation_mode,
        spec.rotation_turns,
        json.dumps(spec.assignee_ids),
        spec.reminder_time,
        spec.reminder_time_2,
    )


@router.get("")
def list_tasks(user: dict = Depends(get_current_user)):
    with get_db() as db:
        today = _today(db)
        if user["role"] == "admin":
            rows = db.execute("SELECT * FROM tasks ORDER BY active DESC, title COLLATE NOCASE").fetchall()
        else:
            rows = db.execute(
                "SELECT * FROM tasks WHERE active = 1 ORDER BY title COLLATE NOCASE"
            ).fetchall()
        return {"tasks": [logic.task_to_dict(row, today) for row in rows]}


@router.post("/preview")
def preview_task(data: TaskData, user: dict = Depends(get_current_user)):
    with get_db() as db:
        today = _today(db)
        spec = logic.spec_from_data(data)
        return {"preview": logic.task_preview(spec, today, 6) if spec.assignee_ids else []}


@router.post("", status_code=201)
def create_task(data: TaskData, admin: dict = Depends(require_admin)):
    with get_db() as db:
        today = _today(db)
        spec = logic.spec_from_data(data)
        _validate_assignees(db, spec.assignee_ids)
        if spec.start_date < today:
            raise HTTPException(status_code=422, detail="La fecha de inicio no puede ser anterior a hoy")
        now = now_iso()
        cur = db.execute(
            "INSERT INTO tasks (title, description, emoji, color, points, schedule_type, interval_days, "
            "weekdays, day_of_month, start_date, end_date, rotation_mode, rotation_turns, assignee_ids, "
            "reminder_time, reminder_time_2, active, created_at, updated_at) "
            "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)",
            _task_row_to_db(spec) + (now, now),
        )
        spec.id = cur.lastrowid
        logic.upsert_future_occurrences(db, spec, today, from_date=today)
        row = _get_task(db, spec.id)
        return {"task": logic.task_to_dict(row, today)}


@router.put("/{task_id}")
def update_task(task_id: int, data: TaskData, admin: dict = Depends(require_admin)):
    with get_db() as db:
        today = _today(db)
        existing = _get_task(db, task_id)
        spec = logic.spec_from_data(data, task_id=task_id)
        spec.active = bool(existing["active"])
        _validate_assignees(db, spec.assignee_ids)
        db.execute(
            "UPDATE tasks SET title = ?, description = ?, emoji = ?, color = ?, points = ?, "
            "schedule_type = ?, interval_days = ?, weekdays = ?, day_of_month = ?, start_date = ?, "
            "end_date = ?, rotation_mode = ?, rotation_turns = ?, assignee_ids = ?, reminder_time = ?, "
            "reminder_time_2 = ?, updated_at = ? WHERE id = ?",
            _task_row_to_db(spec) + (now_iso(), task_id),
        )
        logic.upsert_future_occurrences(db, spec, today, from_date=today)
        row = _get_task(db, task_id)
        return {"task": logic.task_to_dict(row, today)}


@router.post("/{task_id}/active")
def set_task_active(task_id: int, data: TaskActiveIn, admin: dict = Depends(require_admin)):
    with get_db() as db:
        today = _today(db)
        existing = _get_task(db, task_id)
        spec = logic.spec_from_row(existing)
        if data.active:
            if not spec.assignee_ids:
                raise HTTPException(
                    status_code=400,
                    detail="La tarea no tiene integrantes activos. Edítala y asígnale al menos uno.",
                )
            placeholders = ",".join("?" for _ in spec.assignee_ids)
            active_ids = {
                r["id"]
                for r in db.execute(
                    f"SELECT id FROM users WHERE active = 1 AND role != 'viewer' AND id IN ({placeholders})",
                    spec.assignee_ids,
                ).fetchall()
            }
            if any(uid not in active_ids for uid in spec.assignee_ids):
                raise HTTPException(
                    status_code=400,
                    detail="La tarea tiene integrantes desactivados o de solo lectura. Edítala antes de reactivarla.",
                )
        spec.active = bool(data.active)
        db.execute(
            "UPDATE tasks SET active = ?, updated_at = ? WHERE id = ?",
            (1 if spec.active else 0, now_iso(), task_id),
        )
        logic.upsert_future_occurrences(db, spec, today, from_date=today)
        row = _get_task(db, task_id)
        return {"task": logic.task_to_dict(row, today)}


@router.delete("/{task_id}")
def delete_task(task_id: int, admin: dict = Depends(require_admin)):
    with get_db() as db:
        _get_task(db, task_id)
        photo_rows = db.execute(
            "SELECT p.filename FROM occurrence_photos p "
            "JOIN occurrences o ON o.id = p.occurrence_id WHERE o.task_id = ?",
            (task_id,),
        ).fetchall()
        occurrence_ids = [
            row["id"]
            for row in db.execute(
                "SELECT id FROM occurrences WHERE task_id = ?", (task_id,)
            ).fetchall()
        ]
        if occurrence_ids:
            placeholders = ",".join("?" for _ in occurrence_ids)
            db.execute(
                f"UPDATE notifications SET occurrence_id = NULL "
                f"WHERE occurrence_id IN ({placeholders})",
                occurrence_ids,
            )
            db.execute(
                f"DELETE FROM occurrence_photos WHERE occurrence_id IN ({placeholders})",
                occurrence_ids,
            )
            db.execute(
                f"DELETE FROM occurrences WHERE id IN ({placeholders})",
                occurrence_ids,
            )
        db.execute("DELETE FROM tasks WHERE id = ?", (task_id,))
    for row in photo_rows:
        delete_photo_file(row["filename"])
    return {"ok": True}
