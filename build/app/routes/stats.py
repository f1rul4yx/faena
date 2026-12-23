"""Rutas de estadísticas."""
from __future__ import annotations

from datetime import timedelta
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Depends, HTTPException

from .. import logic
from ..db import get_db, get_settings
from ..deps import get_current_user

router = APIRouter(tags=["stats"])


@router.get("/stats")
def get_stats(period: str = "week", user: dict = Depends(get_current_user)):
    if period not in ("week", "month", "all"):
        raise HTTPException(status_code=422, detail="Periodo inválido")
    with get_db() as db:
        settings = get_settings(db)
        tz = ZoneInfo(settings["timezone"])
        today = logic.local_today(settings)
        week_start = int(settings["week_start"])
        if period == "week":
            date_from = today - timedelta(days=(today.weekday() - week_start) % 7)
        elif period == "month":
            date_from = today.replace(day=1)
        else:
            row = db.execute(
                "SELECT MIN(due_date) AS m FROM occurrences WHERE due_date <= ?", (today.isoformat(),)
            ).fetchone()
            date_from = logic.parse_date(row["m"]) if row and row["m"] else today
        return logic.compute_stats(db, date_from, today, today, tz, period)
