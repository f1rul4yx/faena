"""Lógica de negocio: calendario de repetición, rotaciones, materialización y estadísticas base."""
from __future__ import annotations

import json
import sqlite3
from dataclasses import dataclass, field
from datetime import date, datetime, time, timedelta, timezone
from typing import Iterator
from zoneinfo import ZoneInfo

from . import config
from .security import now_iso, now_utc

VALID_SCHEDULE_TYPES = ("daily", "weekly", "monthly", "once")
VALID_ROTATION_MODES = ("fixed", "rotate")


# ---------------------------------------------------------------------------
# Fechas y horas
# ---------------------------------------------------------------------------

def parse_date(value: str | date) -> date:
    if isinstance(value, date) and not isinstance(value, datetime):
        return value
    return date.fromisoformat(str(value))


def parse_utc(value: str | None) -> datetime | None:
    if not value:
        return None
    dt = datetime.fromisoformat(value)
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


def parse_hhmm(value: str) -> time:
    hour, minute = value.split(":")
    return time(int(hour), int(minute))


def local_today(settings: dict[str, str]) -> date:
    return now_utc().astimezone(ZoneInfo(settings["timezone"])).date()


def local_date_of(dt_utc: datetime, tz: ZoneInfo) -> date:
    return dt_utc.astimezone(tz).date()


def last_day_of_month(year: int, month: int) -> int:
    if month == 12:
        return 31
    return (date(year, month + 1, 1) - timedelta(days=1)).day


# ---------------------------------------------------------------------------
# Tareas
# ---------------------------------------------------------------------------

@dataclass
class TaskSpec:
    id: int | None = None
    title: str = ""
    description: str = ""
    emoji: str = ""
    color: str = "#6366f1"
    points: int = 5
    schedule_type: str = "daily"
    interval_days: int = 1
    weekdays: list[int] = field(default_factory=list)
    day_of_month: int | None = None
    start_date: date = field(default_factory=date.today)
    end_date: date | None = None
    rotation_mode: str = "rotate"
    rotation_turns: int = 1
    assignee_ids: list[int] = field(default_factory=list)
    reminder_time: str | None = None
    reminder_time_2: str | None = None
    active: bool = True


def _json_list(value: str | None) -> list[int]:
    try:
        data = json.loads(value or "[]")
        if isinstance(data, list):
            return [int(x) for x in data]
    except (ValueError, TypeError):
        pass
    return []


def spec_from_row(row: sqlite3.Row) -> TaskSpec:
    return TaskSpec(
        id=row["id"],
        title=row["title"],
        description=row["description"],
        emoji=row["emoji"],
        color=row["color"],
        points=int(row["points"]),
        schedule_type=row["schedule_type"],
        interval_days=int(row["interval_days"] or 1),
        weekdays=_json_list(row["weekdays"]),
        day_of_month=int(row["day_of_month"]) if row["day_of_month"] is not None else None,
        start_date=parse_date(row["start_date"]),
        end_date=parse_date(row["end_date"]) if row["end_date"] else None,
        rotation_mode=row["rotation_mode"],
        rotation_turns=int(row["rotation_turns"] or 1),
        assignee_ids=_json_list(row["assignee_ids"]),
        reminder_time=row["reminder_time"] or None,
        reminder_time_2=row["reminder_time_2"] or None,
        active=bool(row["active"]),
    )


def spec_from_data(data, task_id: int | None = None) -> TaskSpec:
    """Convierte un objeto TaskData (pydantic) en TaskSpec normalizado."""
    weekdays = sorted({int(w) for w in (data.weekdays or []) if 0 <= int(w) <= 6})
    assignees: list[int] = []
    for uid in data.assignee_ids or []:
        if int(uid) not in assignees:
            assignees.append(int(uid))
    rotation_mode = data.rotation_mode
    rotation_turns = max(1, int(data.rotation_turns or 1))
    if rotation_mode == "fixed":
        rotation_turns = 1
        assignees = assignees[:1]
    return TaskSpec(
        id=task_id,
        title=data.title.strip(),
        description=(data.description or "").strip(),
        emoji=(data.emoji or "").strip(),
        color=data.color,
        points=int(data.points),
        schedule_type=data.schedule_type,
        interval_days=max(1, int(data.interval_days or 1)),
        weekdays=weekdays,
        day_of_month=data.day_of_month if data.schedule_type == "monthly" else None,
        start_date=parse_date(data.start_date),
        end_date=parse_date(data.end_date) if (data.end_date and data.schedule_type != "once") else None,
        rotation_mode=rotation_mode,
        rotation_turns=rotation_turns,
        assignee_ids=assignees,
        reminder_time=data.reminder_time or None,
        reminder_time_2=data.reminder_time_2 or None,
        active=True,
    )


def task_matches_date(spec: TaskSpec, day: date) -> bool:
    if day < spec.start_date:
        return False
    if spec.end_date is not None and day > spec.end_date:
        return False
    if spec.schedule_type == "once":
        return day == spec.start_date
    if spec.schedule_type == "daily":
        interval = max(1, spec.interval_days)
        return (day - spec.start_date).days % interval == 0
    if spec.schedule_type == "weekly":
        return day.weekday() in set(spec.weekdays)
    if spec.schedule_type == "monthly":
        if spec.day_of_month is None:
            return False
        target = min(spec.day_of_month, last_day_of_month(day.year, day.month))
        return day.day == target
    return False


def iter_scheduled(spec: TaskSpec, to_date: date) -> Iterator[tuple[date, int]]:
    """Genera (fecha, índice) de todas las apariciones programadas desde start_date hasta to_date."""
    if spec.start_date > to_date:
        return
    end = min(to_date, spec.end_date) if spec.end_date is not None else to_date
    day = spec.start_date
    index = 0
    while day <= end:
        if task_matches_date(spec, day):
            yield day, index
            index += 1
        day += timedelta(days=1)


def assignee_for_index(spec: TaskSpec, index: int) -> int | None:
    if not spec.assignee_ids:
        return None
    if spec.rotation_mode == "fixed":
        return spec.assignee_ids[0]
    turns = max(1, spec.rotation_turns)
    return spec.assignee_ids[(index // turns) % len(spec.assignee_ids)]


def task_preview(spec: TaskSpec, today: date, count: int = 6) -> list[dict]:
    if not spec.assignee_ids:
        return []
    start = max(today, spec.start_date)
    if spec.end_date is not None and spec.end_date < start:
        return []
    limit = start + timedelta(days=366 * 3)
    out: list[dict] = []
    for day, index in iter_scheduled(spec, limit):
        if day < start:
            continue
        assignee = assignee_for_index(spec, index)
        if assignee is None:
            continue
        out.append({"date": day.isoformat(), "assignee_id": assignee})
        if len(out) >= count:
            break
    return out


# ---------------------------------------------------------------------------
# Materialización de apariciones
# ---------------------------------------------------------------------------

def upsert_future_occurrences(
    db: sqlite3.Connection,
    spec: TaskSpec,
    today: date,
    from_date: date | None = None,
    horizon_days: int | None = None,
) -> int:
    """Elimina pendientes desde from_date y las regenera según la configuración actual.

    Las apariciones completadas u omitidas nunca se tocan: son el historial.
    """
    assert spec.id is not None
    start = from_date or today
    db.execute(
        "DELETE FROM occurrences WHERE task_id = ? AND status = 'pending' AND due_date >= ?",
        (spec.id, start.isoformat()),
    )
    if not spec.active or not spec.assignee_ids:
        return 0
    horizon = horizon_days if horizon_days is not None else config.HORIZON_DAYS
    limit = today + timedelta(days=horizon)
    now = now_iso()
    created = 0
    for day, index in iter_scheduled(spec, limit):
        if day < start:
            continue
        assignee = assignee_for_index(spec, index)
        if assignee is None:
            continue
        cur = db.execute(
            "INSERT OR IGNORE INTO occurrences "
            "(task_id, assignee_id, due_date, status, created_at, updated_at) "
            "VALUES (?, ?, ?, 'pending', ?, ?)",
            (spec.id, assignee, day.isoformat(), now, now),
        )
        created += cur.rowcount
    return created


def materialize_horizon(db: sqlite3.Connection, today: date, horizon_days: int | None = None) -> int:
    """Asegura que todas las tareas activas tienen apariciones hasta today + horizonte."""
    horizon = horizon_days if horizon_days is not None else config.HORIZON_DAYS
    limit = today + timedelta(days=horizon)
    now = now_iso()
    created = 0
    rows = db.execute("SELECT * FROM tasks WHERE active = 1").fetchall()
    for row in rows:
        spec = spec_from_row(row)
        if not spec.assignee_ids:
            continue
        for day, index in iter_scheduled(spec, limit):
            if day < today:
                continue
            assignee = assignee_for_index(spec, index)
            if assignee is None:
                continue
            cur = db.execute(
                "INSERT OR IGNORE INTO occurrences "
                "(task_id, assignee_id, due_date, status, created_at, updated_at) "
                "VALUES (?, ?, ?, 'pending', ?, ?)",
                (spec.id, assignee, day.isoformat(), now, now),
            )
            created += cur.rowcount
    return created


def remove_user_from_tasks(db: sqlite3.Connection, user_id: int, today: date) -> list[str]:
    """Quita a un integrante desactivado de todas las tareas y regenera las futuras.

    Devuelve los títulos de las tareas que se han archivado por quedarse sin integrantes.
    """
    archived: list[str] = []
    changed = False
    now = now_iso()
    for row in db.execute("SELECT * FROM tasks").fetchall():
        spec = spec_from_row(row)
        if user_id not in spec.assignee_ids:
            continue
        spec.assignee_ids = [uid for uid in spec.assignee_ids if uid != user_id]
        if not spec.assignee_ids and spec.active:
            spec.active = False
            archived.append(spec.title)
            upsert_future_occurrences(db, spec, today)
        elif spec.active:
            upsert_future_occurrences(db, spec, today)
        db.execute(
            "UPDATE tasks SET assignee_ids = ?, active = ?, updated_at = ? WHERE id = ?",
            (json.dumps(spec.assignee_ids), 1 if spec.active else 0, now, spec.id),
        )
        changed = True
    return archived


# ---------------------------------------------------------------------------
# Serialización de tareas y apariciones
# ---------------------------------------------------------------------------

def task_to_dict(
    row: sqlite3.Row,
    today: date,
    preview_count: int = 4,
) -> dict:
    spec = spec_from_row(row)
    return {
        "id": spec.id,
        "title": spec.title,
        "description": spec.description,
        "emoji": spec.emoji,
        "color": spec.color,
        "points": spec.points,
        "schedule_type": spec.schedule_type,
        "interval_days": spec.interval_days,
        "weekdays": spec.weekdays,
        "day_of_month": spec.day_of_month,
        "start_date": spec.start_date.isoformat(),
        "end_date": spec.end_date.isoformat() if spec.end_date else None,
        "rotation_mode": spec.rotation_mode,
        "rotation_turns": spec.rotation_turns,
        "assignee_ids": spec.assignee_ids,
        "reminder_time": spec.reminder_time,
        "reminder_time_2": spec.reminder_time_2,
        "active": spec.active,
        "preview": task_preview(spec, today, preview_count),
    }


OCCURRENCE_SELECT = """
SELECT
    o.id, o.task_id, o.assignee_id, o.due_date, o.status, o.completed_at,
    o.completed_by, o.note, o.points_awarded, o.created_at, o.updated_at,
    t.title AS task_title, t.emoji AS task_emoji, t.color AS task_color,
    t.description AS task_description, t.points AS task_points, t.active AS task_active,
    u.name AS assignee_name, u.color AS assignee_color, u.emoji AS assignee_emoji,
    u.active AS assignee_active,
    c.name AS completed_by_name
FROM occurrences o
JOIN tasks t ON t.id = o.task_id
JOIN users u ON u.id = o.assignee_id
LEFT JOIN users c ON c.id = o.completed_by
"""


def can_add_photo(row: sqlite3.Row, current_user, today: date, tz: ZoneInfo) -> bool:
    """Quién puede subir fotos a una aparición ya completada."""
    if row["status"] != "done":
        return False
    uid = current_user["id"]
    role = current_user["role"]
    if role == "admin":
        return True
    if role == "viewer" or row["assignee_id"] != uid:
        return False
    if parse_date(row["due_date"]) >= today:
        return True
    # También puede añadir la foto el mismo día en que completó una tarea atrasada
    completed_at = parse_utc(row["completed_at"])
    return (
        row["completed_by"] == uid
        and completed_at is not None
        and local_date_of(completed_at, tz) == today
    )


def fetch_photos_for_occurrences(
    db: sqlite3.Connection, occurrence_ids: list[int]
) -> dict[int, list[dict]]:
    ids = list(dict.fromkeys(int(i) for i in occurrence_ids))
    if not ids:
        return {}
    placeholders = ",".join("?" for _ in ids)
    rows = db.execute(
        "SELECT p.id, p.occurrence_id, p.uploader_id, p.original_name, p.size, p.created_at, "
        "u.name AS uploader_name "
        "FROM occurrence_photos p LEFT JOIN users u ON u.id = p.uploader_id "
        f"WHERE p.occurrence_id IN ({placeholders}) ORDER BY p.id",
        ids,
    ).fetchall()
    grouped: dict[int, list[dict]] = {}
    for r in rows:
        grouped.setdefault(r["occurrence_id"], []).append(
            {
                "id": r["id"],
                "url": f"/api/photos/{r['id']}",
                "uploader_id": r["uploader_id"],
                "uploader_name": r["uploader_name"] or "—",
                "original_name": r["original_name"] or "",
                "size": int(r["size"] or 0),
                "created_at": r["created_at"],
            }
        )
    return grouped


def occurrence_to_dict(row: sqlite3.Row, current_user: sqlite3.Row | dict, today: date, tz: ZoneInfo) -> dict:
    status = row["status"]
    due = parse_date(row["due_date"])
    completed_at = parse_utc(row["completed_at"])
    completed_date = local_date_of(completed_at, tz) if completed_at else None
    late = status == "done" and completed_date is not None and completed_date > due
    overdue = status == "pending" and due < today
    uid = current_user["id"]
    role = current_user["role"]
    is_admin = role == "admin"
    is_assignee = row["assignee_id"] == uid and role != "viewer"
    completed_by = None
    if row["completed_by"] is not None:
        completed_by = {"id": row["completed_by"], "name": row["completed_by_name"] or "—"}
    return {
        "id": row["id"],
        "task_id": row["task_id"],
        "task_title": row["task_title"],
        "task_emoji": row["task_emoji"],
        "task_color": row["task_color"],
        "task_description": row["task_description"],
        "task_active": bool(row["task_active"]),
        "points": int(row["task_points"]),
        "assignee_id": row["assignee_id"],
        "assignee_name": row["assignee_name"],
        "assignee_color": row["assignee_color"],
        "assignee_emoji": row["assignee_emoji"],
        "assignee_active": bool(row["assignee_active"]),
        "due_date": row["due_date"],
        "status": status,
        "completed_at": row["completed_at"],
        "completed_by": completed_by,
        "note": row["note"] or "",
        "points_awarded": int(row["points_awarded"] or 0),
        "late": bool(late),
        "overdue": bool(overdue),
        "can_complete": status == "pending" and (is_assignee or is_admin),
        "can_undo": status == "done" and (is_admin or (is_assignee and due >= today)),
        "can_add_photo": can_add_photo(row, current_user, today, tz),
        "can_skip": is_admin and status in ("pending", "skipped"),
        "can_reassign": is_admin and status in ("pending", "skipped"),
        "photos": [],
        "created_at": row["created_at"],
    }


def fetch_occurrence_view(db: sqlite3.Connection, occurrence_id: int, current_user, today: date, tz: ZoneInfo) -> dict | None:
    row = db.execute(OCCURRENCE_SELECT + " WHERE o.id = ?", (occurrence_id,)).fetchone()
    if row is None:
        return None
    item = occurrence_to_dict(row, current_user, today, tz)
    item["photos"] = fetch_photos_for_occurrences(db, [item["id"]]).get(item["id"], [])
    return item


def fetch_occurrences(
    db: sqlite3.Connection,
    current_user,
    today: date,
    tz: ZoneInfo,
    where: str = "",
    params: tuple = (),
    order: str = " ORDER BY o.due_date, o.id",
) -> list[dict]:
    rows = db.execute(OCCURRENCE_SELECT + " " + where + order, params).fetchall()
    items = [occurrence_to_dict(r, current_user, today, tz) for r in rows]
    photos = fetch_photos_for_occurrences(db, [it["id"] for it in items])
    for item in items:
        item["photos"] = photos.get(item["id"], [])
    return items


# ---------------------------------------------------------------------------
# Estadísticas
# ---------------------------------------------------------------------------

def _rate(done: int, overdue: int) -> float | None:
    denominator = done + overdue
    if denominator <= 0:
        return None
    return round(done / denominator, 4)


def compute_stats(
    db: sqlite3.Connection,
    date_from: date,
    date_to: date,
    today: date,
    tz: ZoneInfo,
    period: str,
) -> dict:
    rows = db.execute(
        OCCURRENCE_SELECT + " WHERE o.due_date >= ? AND o.due_date <= ?",
        (date_from.isoformat(), date_to.isoformat()),
    ).fetchall()

    members: dict[int, dict] = {}
    tasks: dict[int, dict] = {}
    daily: dict[str, dict] = {}

    for row in rows:
        status = row["status"]
        due = parse_date(row["due_date"])
        completed_at = parse_utc(row["completed_at"])
        late = False
        if status == "done" and completed_at is not None:
            late = local_date_of(completed_at, tz) > due
        overdue = status == "pending" and due < today
        points = int(row["points_awarded"] or 0) if status == "done" else 0

        m = members.setdefault(
            row["assignee_id"],
            {
                "user_id": row["assignee_id"],
                "name": row["assignee_name"],
                "color": row["assignee_color"],
                "emoji": row["assignee_emoji"],
                "active": bool(row["assignee_active"]),
                "done": 0,
                "on_time": 0,
                "late": 0,
                "pending": 0,
                "overdue": 0,
                "skipped": 0,
                "points": 0,
                "total": 0,
            },
        )
        t = tasks.setdefault(
            row["task_id"],
            {
                "task_id": row["task_id"],
                "title": row["task_title"],
                "emoji": row["task_emoji"],
                "color": row["task_color"],
                "points": int(row["task_points"]),
                "active": bool(row["task_active"]),
                "done": 0,
                "late": 0,
                "pending": 0,
                "overdue": 0,
                "skipped": 0,
                "total": 0,
            },
        )

        m["total"] += 1
        t["total"] += 1
        day = daily.setdefault(row["due_date"], {"date": row["due_date"], "done": 0, "total": 0, "points": 0})
        if status == "done":
            m["done"] += 1
            m["points"] += points
            if late:
                m["late"] += 1
            else:
                m["on_time"] += 1
            t["done"] += 1
            if late:
                t["late"] += 1
            day["done"] += 1
            day["total"] += 1
            day["points"] += points
        elif status == "pending":
            m["pending"] += 1
            m["overdue"] += 1 if overdue else 0
            t["pending"] += 1
            t["overdue"] += 1 if overdue else 0
            day["total"] += 1
        else:  # skipped
            m["skipped"] += 1
            t["skipped"] += 1

    for m in members.values():
        m["rate"] = _rate(m["done"], m["overdue"])
    for t in tasks.values():
        t["rate"] = _rate(t["done"], t["overdue"])

    member_list = sorted(
        members.values(),
        key=lambda m: (-m["points"], -m["done"], m["name"].lower()),
    )
    task_list = sorted(tasks.values(), key=lambda t: (-t["overdue"], -t["done"], t["title"].lower()))

    totals = {
        "done": sum(m["done"] for m in members.values()),
        "late": sum(m["late"] for m in members.values()),
        "pending": sum(m["pending"] for m in members.values()),
        "overdue": sum(m["overdue"] for m in members.values()),
        "skipped": sum(m["skipped"] for m in members.values()),
        "points": sum(m["points"] for m in members.values()),
    }
    totals["rate"] = _rate(totals["done"], totals["overdue"])

    # Barras diarias: como máximo los últimos 30 días del periodo
    chart_from = max(date_from, date_to - timedelta(days=29))
    daily_list = [
        daily[d]
        for d in sorted(daily.keys())
        if parse_date(d) >= chart_from
    ]

    return {
        "period": period,
        "from": date_from.isoformat(),
        "to": date_to.isoformat(),
        "today": today.isoformat(),
        "members": member_list,
        "tasks": task_list,
        "daily": daily_list,
        "totals": totals,
    }
