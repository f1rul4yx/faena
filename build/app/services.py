"""Utilidades compartidas por las rutas."""
from __future__ import annotations

import sqlite3

from . import config, logic
from .db import get_settings
from .notifications import ensure_vapid


def public_user(row: sqlite3.Row | dict, private: bool = False) -> dict:
    data = {
        "id": row["id"],
        "name": row["name"],
        "role": row["role"],
        "color": row["color"],
        "emoji": row["emoji"] or "",
        "active": bool(row["active"]),
    }
    if private:
        data["username"] = row["username"]
        data["ntfy_topic"] = row["ntfy_topic"] or ""
    return data


def household_payload(settings: dict[str, str]) -> dict:
    return {
        "name": settings["household_name"],
        "timezone": settings["timezone"],
        "week_start": int(settings["week_start"]),
        "daily_summary_time": settings.get("daily_summary_time") or None,
    }


def features_payload(db: sqlite3.Connection) -> dict:
    _, public_key = ensure_vapid(db)
    return {
        "push_enabled": True,
        "push_public_key": public_key,
        "ntfy_enabled": bool(config.get_ntfy_server()),
        "max_photos_per_task": config.MAX_PHOTOS_PER_OCCURRENCE,
        "max_photo_bytes": config.MAX_PHOTO_BYTES,
        "photo_retention_days": config.photo_retention_days(),
    }


def build_session_payload(db: sqlite3.Connection, user_row: sqlite3.Row | dict) -> dict:
    settings = get_settings(db)
    today = logic.local_today(settings)
    users = db.execute("SELECT * FROM users ORDER BY id").fetchall()
    push_count = db.execute(
        "SELECT COUNT(*) FROM push_subscriptions WHERE user_id = ?", (user_row["id"],)
    ).fetchone()[0]
    unread = db.execute(
        "SELECT COUNT(*) FROM notifications WHERE user_id = ? AND read_at IS NULL", (user_row["id"],)
    ).fetchone()[0]
    return {
        "user": public_user(user_row, private=True),
        "household": household_payload(settings),
        "users": [public_user(u) for u in users],
        "today": today.isoformat(),
        "features": features_payload(db),
        "push_count": int(push_count),
        "unread": int(unread),
    }
