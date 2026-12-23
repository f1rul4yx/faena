"""Planificador en segundo plano: materializa apariciones, recordatorios y resumen diario."""
from __future__ import annotations

import asyncio
import logging
from datetime import date, datetime, timedelta, timezone
from zoneinfo import ZoneInfo

from . import config, logic, photos
from .db import get_db, get_settings
from .notifications import notify_user

log = logging.getLogger("faena.scheduler")

_last_horizon_date: date | None = None


def reset_horizon_cache() -> None:
    global _last_horizon_date
    _last_horizon_date = None


def tick(now_utc: datetime | None = None) -> dict:
    """Una pasada del planificador. Es idempotente y segura de ejecutar en bucle."""
    global _last_horizon_date
    now_utc = (now_utc or datetime.now(timezone.utc)).astimezone(timezone.utc)
    summary = {"materialized": 0, "notifications": 0, "photos_purged": 0}
    with get_db() as db:
        settings = get_settings(db)
        tz = ZoneInfo(settings["timezone"])
        now_local = now_utc.astimezone(tz)
        today = now_local.date()
        if _last_horizon_date != today:
            summary["materialized"] = logic.materialize_horizon(db, today)
            _last_horizon_date = today
        db.commit()
        summary["notifications"] += send_reminders(db, today, now_utc, now_local, tz)
        summary["notifications"] += send_daily_summary(db, settings, today, now_local, tz)
        summary["photos_purged"] = photos.purge_expired_photos(db, now_utc)
    return summary


def send_reminders(
    db,
    today: date,
    now_utc: datetime,
    now_local: datetime,
    tz: ZoneInfo,
) -> int:
    grace = timedelta(minutes=config.REMINDER_GRACE_MINUTES)
    sent = 0
    tasks = db.execute(
        "SELECT * FROM tasks WHERE active = 1 AND (reminder_time IS NOT NULL OR reminder_time_2 IS NOT NULL)"
    ).fetchall()
    for row in tasks:
        spec = logic.spec_from_row(row)
        for field_name, kind in (("reminder_time", "reminder"), ("reminder_time_2", "reminder2")):
            hhmm = getattr(spec, field_name)
            if not hhmm:
                continue
            scheduled_local = datetime.combine(today, logic.parse_hhmm(hhmm), tzinfo=tz)
            scheduled_utc = scheduled_local.astimezone(timezone.utc)
            if not (scheduled_utc <= now_utc < scheduled_utc + grace):
                continue
            occurrences = db.execute(
                "SELECT o.id, o.created_at, o.assignee_id, u.active AS user_active "
                "FROM occurrences o JOIN users u ON u.id = o.assignee_id "
                "WHERE o.task_id = ? AND o.due_date = ? AND o.status = 'pending'",
                (spec.id, today.isoformat()),
            ).fetchall()
            for occ in occurrences:
                if not occ["user_active"]:
                    continue
                created_at = logic.parse_utc(occ["created_at"])
                if created_at is None or created_at > scheduled_utc:
                    # La tarea se creó o modificó después de la hora del recordatorio: no se envía
                    continue
                if kind == "reminder":
                    title = f"{spec.emoji} Te toca: {spec.title}".strip()
                    body = "Es tu turno. Márcala como hecha cuando termines."
                    if spec.points:
                        body += f" (+{spec.points} pts)"
                else:
                    title = f"🔔 Sigue pendiente: {spec.title}"
                    body = "Aún no la has marcado como hecha. ¡No se te olvide!"
                result = notify_user(
                    db,
                    occ["assignee_id"],
                    kind,
                    title,
                    body,
                    url="/#/hoy",
                    dedupe_key=str(occ["id"]),
                    occurrence_id=occ["id"],
                )
                if result is not None:
                    sent += 1
    return sent


def _summary_texts(db, today: date) -> tuple[str, str] | None:
    rows = db.execute(
        "SELECT o.status, o.assignee_id, u.name, t.title "
        "FROM occurrences o JOIN tasks t ON t.id = o.task_id JOIN users u ON u.id = o.assignee_id "
        "WHERE o.due_date = ? ORDER BY u.id, t.id",
        (today.isoformat(),),
    ).fetchall()
    if not rows:
        return None
    counts: dict[int, dict] = {}
    pending: list[tuple[str, str]] = []
    for r in rows:
        if r["status"] == "skipped":
            continue
        entry = counts.setdefault(r["assignee_id"], {"name": r["name"], "done": 0, "total": 0})
        entry["total"] += 1
        if r["status"] == "done":
            entry["done"] += 1
        else:
            pending.append((r["name"], r["title"]))
    total_due = sum(c["total"] for c in counts.values())
    if total_due == 0:
        return None
    total_done = sum(c["done"] for c in counts.values())
    parts = " · ".join(f"{c['name']} {c['done']}/{c['total']}" for c in counts.values())
    overdue = db.execute(
        "SELECT COUNT(*) FROM occurrences WHERE status = 'pending' AND due_date < ?",
        (today.isoformat(),),
    ).fetchone()[0]
    if pending:
        listed = ", ".join(f"{title} ({name})" for name, title in pending[:5])
        if len(pending) > 5:
            listed += f" y {len(pending) - 5} más"
        title = "📋 Resumen del día"
        body = f"Hecho: {total_done}/{total_due}. {parts}. Pendientes: {listed}."
        if overdue:
            body += f" Atrasadas de días anteriores: {overdue}."
    else:
        title = "🎉 ¡Todo hecho hoy!"
        body = f"Se han completado las {total_due} tareas de hoy. {parts}."
    return title, body[:480]


def send_daily_summary(db, settings: dict, today: date, now_local: datetime, tz: ZoneInfo) -> int:
    hhmm = (settings.get("daily_summary_time") or "").strip()
    if not hhmm:
        return 0
    scheduled_local = datetime.combine(today, logic.parse_hhmm(hhmm), tzinfo=tz)
    if now_local < scheduled_local:
        return 0
    texts = _summary_texts(db, today)
    if texts is None:
        return 0
    title, body = texts
    recipients = db.execute(
        "SELECT id FROM users WHERE active = 1 AND role IN ('admin', 'viewer') ORDER BY id"
    ).fetchall()
    sent = 0
    for user in recipients:
        result = notify_user(
            db,
            user["id"],
            "summary",
            title,
            body,
            url="/#/hoy",
            dedupe_key=today.isoformat(),
        )
        if result is not None:
            sent += 1
    return sent


async def run_scheduler(stop_event: asyncio.Event, interval: float) -> None:
    while not stop_event.is_set():
        try:
            await asyncio.to_thread(tick)
        except Exception:
            log.exception("Error en una pasada del planificador")
        try:
            await asyncio.wait_for(stop_event.wait(), timeout=interval)
        except asyncio.TimeoutError:
            pass
