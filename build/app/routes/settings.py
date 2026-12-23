"""Rutas de ajustes de la casa (solo administradores)."""
from __future__ import annotations

from fastapi import APIRouter, Depends

from ..db import get_db, set_setting
from ..deps import require_admin
from ..schemas import SettingsUpdate
from ..services import build_session_payload

router = APIRouter(prefix="/settings", tags=["settings"])


@router.patch("")
def update_settings(data: SettingsUpdate, admin: dict = Depends(require_admin)):
    with get_db() as db:
        fields = data.model_fields_set
        if "household_name" in fields and data.household_name is not None:
            set_setting(db, "household_name", data.household_name)
        if "timezone" in fields and data.timezone is not None:
            set_setting(db, "timezone", data.timezone)
        if "week_start" in fields and data.week_start is not None:
            set_setting(db, "week_start", str(data.week_start))
        if "daily_summary_time" in fields:
            set_setting(db, "daily_summary_time", data.daily_summary_time or "")
        row = db.execute("SELECT * FROM users WHERE id = ?", (admin["id"],)).fetchone()
        return build_session_payload(db, row)
