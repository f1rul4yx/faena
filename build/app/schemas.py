"""Esquemas de entrada de la API (validación con Pydantic)."""
from __future__ import annotations

import re
from datetime import date
from typing import Literal
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from pydantic import BaseModel, Field, field_validator, model_validator

COLOR_RE = re.compile(r"^#[0-9a-fA-F]{6}$")
TIME_RE = re.compile(r"^([01]\d|2[0-3]):[0-5]\d$")
USERNAME_RE = re.compile(r"^[a-z0-9_.-]{2,32}$")
NTFY_RE = re.compile(r"^[A-Za-z0-9_-]{0,64}$")


def _clean_time(value):
    if value is None:
        return None
    if isinstance(value, str):
        value = value.strip()
        if value == "":
            return None
    if not isinstance(value, str) or not TIME_RE.match(value):
        raise ValueError("Hora inválida, usa el formato HH:MM")
    return value


def _clean_username(value) -> str:
    if not isinstance(value, str):
        raise ValueError("Usuario inválido")
    value = value.strip().lower().lstrip("@")
    if not USERNAME_RE.match(value):
        raise ValueError("El usuario debe tener entre 2 y 32 caracteres: letras minúsculas, números, punto, guion o guion bajo")
    return value


def _clean_color(value, default: str = "#6366f1") -> str:
    if value is None or value == "":
        return default
    if not isinstance(value, str) or not COLOR_RE.match(value):
        raise ValueError("Color inválido, usa formato #RRGGBB")
    return value.lower()


def _non_empty(value, label: str) -> str:
    if isinstance(value, str):
        value = value.strip()
    if not value:
        raise ValueError(f"{label} no puede estar vacío")
    return value


# ---------------------------------------------------------------------------
# Autenticación y usuarios
# ---------------------------------------------------------------------------

class SetupIn(BaseModel):
    household_name: str = Field(min_length=1, max_length=60)
    timezone: str = "Europe/Madrid"
    week_start: int = Field(default=0, ge=0, le=6)
    name: str = Field(min_length=1, max_length=40)
    username: str
    password: str = Field(min_length=8, max_length=128)
    color: str = "#4f46e5"
    emoji: str = ""

    @field_validator("household_name", "name", mode="before")
    @classmethod
    def _strip_required(cls, v, info):
        return _non_empty(v, "Este campo")

    @field_validator("username", mode="before")
    @classmethod
    def _username(cls, v):
        return _clean_username(v)

    @field_validator("color", mode="before")
    @classmethod
    def _color(cls, v):
        return _clean_color(v, "#4f46e5")

    @field_validator("emoji", mode="before")
    @classmethod
    def _emoji(cls, v):
        return (v or "").strip()[:8]

    @field_validator("timezone")
    @classmethod
    def _timezone(cls, v):
        try:
            ZoneInfo(v)
        except (ZoneInfoNotFoundError, ValueError, KeyError):
            raise ValueError("Zona horaria no válida")
        return v


class LoginIn(BaseModel):
    username: str
    password: str


class PasswordChangeIn(BaseModel):
    current_password: str
    new_password: str = Field(min_length=8, max_length=128)


class UserCreate(BaseModel):
    name: str = Field(min_length=1, max_length=40)
    username: str
    password: str = Field(min_length=8, max_length=128)
    role: Literal["admin", "member", "viewer"] = "member"
    color: str = "#6366f1"
    emoji: str = ""

    @field_validator("name", mode="before")
    @classmethod
    def _name(cls, v):
        return _non_empty(v, "El nombre")

    @field_validator("username", mode="before")
    @classmethod
    def _username(cls, v):
        return _clean_username(v)

    @field_validator("color", mode="before")
    @classmethod
    def _color(cls, v):
        return _clean_color(v)

    @field_validator("emoji", mode="before")
    @classmethod
    def _emoji(cls, v):
        return (v or "").strip()[:8]


class UserUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=40)
    username: str | None = None
    password: str | None = None
    role: Literal["admin", "member", "viewer"] | None = None
    color: str | None = None
    emoji: str | None = None
    active: bool | None = None

    @field_validator("name", mode="before")
    @classmethod
    def _name(cls, v):
        if v is None:
            return None
        return _non_empty(v, "El nombre")

    @field_validator("username", mode="before")
    @classmethod
    def _username(cls, v):
        if v is None:
            return None
        return _clean_username(v)

    @field_validator("password", mode="before")
    @classmethod
    def _password(cls, v):
        if v is None or v == "":
            return None
        if not isinstance(v, str) or len(v) < 8:
            raise ValueError("La contraseña debe tener al menos 8 caracteres")
        if len(v) > 128:
            raise ValueError("La contraseña es demasiado larga")
        return v

    @field_validator("color", mode="before")
    @classmethod
    def _color(cls, v):
        if v is None:
            return None
        return _clean_color(v)

    @field_validator("emoji", mode="before")
    @classmethod
    def _emoji(cls, v):
        if v is None:
            return None
        return v.strip()[:8]


class ProfileUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=40)
    color: str | None = None
    emoji: str | None = None
    ntfy_topic: str | None = None

    @field_validator("name", mode="before")
    @classmethod
    def _name(cls, v):
        if v is None:
            return None
        return _non_empty(v, "El nombre")

    @field_validator("color", mode="before")
    @classmethod
    def _color(cls, v):
        if v is None:
            return None
        return _clean_color(v)

    @field_validator("emoji", mode="before")
    @classmethod
    def _emoji(cls, v):
        if v is None:
            return None
        return v.strip()[:8]

    @field_validator("ntfy_topic", mode="before")
    @classmethod
    def _ntfy(cls, v):
        if v is None:
            return None
        v = str(v).strip()
        if not NTFY_RE.match(v):
            raise ValueError("El tema de ntfy solo puede tener letras, números, guiones y guiones bajos (máx. 64)")
        return v


# ---------------------------------------------------------------------------
# Tareas
# ---------------------------------------------------------------------------

class TaskData(BaseModel):
    title: str = Field(min_length=1, max_length=80)
    description: str = Field(default="", max_length=300)
    emoji: str = Field(default="", max_length=8)
    color: str = "#6366f1"
    points: int = Field(default=5, ge=0, le=100)
    schedule_type: Literal["daily", "weekly", "monthly", "once"] = "daily"
    interval_days: int = Field(default=1, ge=1, le=365)
    weekdays: list[int] = Field(default_factory=list)
    day_of_month: int | None = Field(default=None, ge=1, le=31)
    start_date: date
    end_date: date | None = None
    rotation_mode: Literal["fixed", "rotate"] = "rotate"
    rotation_turns: int = Field(default=1, ge=1, le=52)
    assignee_ids: list[int] = Field(default_factory=list)
    reminder_time: str | None = None
    reminder_time_2: str | None = None

    @field_validator("title", mode="before")
    @classmethod
    def _title(cls, v):
        return _non_empty(v, "El título")

    @field_validator("description", "emoji", mode="before")
    @classmethod
    def _text(cls, v):
        return (v or "").strip() if isinstance(v, str) else (v or "")

    @field_validator("emoji")
    @classmethod
    def _emoji(cls, v):
        return v[:8]

    @field_validator("color", mode="before")
    @classmethod
    def _color(cls, v):
        return _clean_color(v)

    @field_validator("reminder_time", "reminder_time_2", mode="before")
    @classmethod
    def _time(cls, v):
        return _clean_time(v)

    @field_validator("weekdays", mode="before")
    @classmethod
    def _weekdays(cls, v):
        if v is None:
            return []
        if not isinstance(v, list):
            raise ValueError("Días de la semana inválidos")
        days: list[int] = []
        for item in v:
            try:
                day = int(item)
            except (TypeError, ValueError):
                raise ValueError("Días de la semana inválidos")
            if day < 0 or day > 6:
                raise ValueError("Días de la semana inválidos")
            if day not in days:
                days.append(day)
        return sorted(days)

    @field_validator("assignee_ids", mode="before")
    @classmethod
    def _assignees(cls, v):
        if v is None:
            return []
        if not isinstance(v, list):
            raise ValueError("Integrantes inválidos")
        result: list[int] = []
        for item in v:
            try:
                uid = int(item)
            except (TypeError, ValueError):
                raise ValueError("Integrantes inválidos")
            if uid not in result:
                result.append(uid)
        return result

    @model_validator(mode="after")
    def _check(self):
        if self.schedule_type == "weekly" and not self.weekdays:
            raise ValueError("Selecciona al menos un día de la semana")
        if self.schedule_type == "monthly" and self.day_of_month is None:
            raise ValueError("Indica el día del mes")
        if self.schedule_type == "once":
            self.end_date = None
        if self.end_date is not None and self.end_date < self.start_date:
            raise ValueError("La fecha de fin no puede ser anterior a la de inicio")
        if self.rotation_mode == "fixed":
            self.rotation_turns = 1
            if self.assignee_ids:
                self.assignee_ids = self.assignee_ids[:1]
        return self


class TaskActiveIn(BaseModel):
    active: bool


# ---------------------------------------------------------------------------
# Apariciones (occurrences)
# ---------------------------------------------------------------------------

class CompleteIn(BaseModel):
    note: str = Field(default="", max_length=300)

    @field_validator("note", mode="before")
    @classmethod
    def _note(cls, v):
        return (v or "").strip() if isinstance(v, str) else ""


class SkipIn(BaseModel):
    skipped: bool


class ReassignIn(BaseModel):
    assignee_id: int


# ---------------------------------------------------------------------------
# Ajustes de la casa
# ---------------------------------------------------------------------------

class SettingsUpdate(BaseModel):
    household_name: str | None = Field(default=None, min_length=1, max_length=60)
    timezone: str | None = None
    week_start: int | None = Field(default=None, ge=0, le=6)
    daily_summary_time: str | None = None

    @field_validator("household_name", mode="before")
    @classmethod
    def _name(cls, v):
        if v is None:
            return None
        return _non_empty(v, "El nombre de la casa")

    @field_validator("daily_summary_time", mode="before")
    @classmethod
    def _summary_time(cls, v):
        return _clean_time(v)

    @field_validator("timezone")
    @classmethod
    def _timezone(cls, v):
        if v is None:
            return None
        try:
            ZoneInfo(v)
        except (ZoneInfoNotFoundError, ValueError, KeyError):
            raise ValueError("Zona horaria no válida")
        return v


# ---------------------------------------------------------------------------
# Notificaciones y Web Push
# ---------------------------------------------------------------------------

class PushKeysIn(BaseModel):
    p256dh: str = Field(min_length=10, max_length=255)
    auth: str = Field(min_length=8, max_length=255)


class PushSubscribeIn(BaseModel):
    endpoint: str = Field(min_length=10, max_length=1000)
    keys: PushKeysIn
    user_agent: str = Field(default="", max_length=300)

    @field_validator("endpoint")
    @classmethod
    def _endpoint(cls, v):
        v = v.strip()
        if not v.startswith("https://"):
            raise ValueError("Endpoint de notificaciones inválido")
        return v


class PushUnsubscribeIn(BaseModel):
    endpoint: str = Field(min_length=5, max_length=1000)


class NotificationsReadIn(BaseModel):
    ids: list[int] = Field(default_factory=list)
    all: bool = False
