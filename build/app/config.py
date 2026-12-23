"""Configuración leída de variables de entorno."""
from __future__ import annotations

import os
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent
PROJECT_DIR = BASE_DIR.parent
STATIC_DIR = PROJECT_DIR / "public"

SESSION_DAYS = 30
HORIZON_DAYS = 60
REMINDER_GRACE_MINUTES = 120
SUBSCRIBE_ACTIONS = ("complete", "uncomplete", "skip", "reassign", "archive", "active")

# Fotos de verificación
MAX_PHOTOS_PER_OCCURRENCE = 6
MAX_PHOTO_BYTES = 10 * 1024 * 1024
PHOTO_MAX_DIMENSION = 1920
PHOTO_JPEG_QUALITY = 82
PHOTO_MAX_PIXELS = 40_000_000
DEFAULT_PHOTO_RETENTION_DAYS = 30


def get_database_path() -> str:
    return os.environ.get("DATABASE_PATH", str(PROJECT_DIR / "data" / "faena.db"))


def get_uploads_dir() -> Path:
    explicit = os.environ.get("UPLOADS_DIR", "").strip()
    if explicit:
        return Path(explicit).expanduser()
    return Path(get_database_path()).expanduser().resolve().parent / "photos"


def photo_file_path(filename: str) -> Path:
    """Ruta absoluta y segura de una foto almacenada (solo el nombre base)."""
    return get_uploads_dir() / Path(str(filename)).name


def photo_retention_days() -> int:
    """Días que se conservan las fotos antes de borrarlas (0 = no borrar nunca)."""
    raw = os.environ.get("PHOTO_RETENTION_DAYS", "").strip()
    if not raw:
        return DEFAULT_PHOTO_RETENTION_DAYS
    try:
        return max(0, int(raw))
    except ValueError:
        return DEFAULT_PHOTO_RETENTION_DAYS


def get_vapid_subject() -> str:
    value = os.environ.get("VAPID_SUBJECT", "").strip()
    return value or "mailto:admin@faena.local"


def get_ntfy_server() -> str:
    return os.environ.get("NTFY_SERVER", "").strip().rstrip("/")


def get_ntfy_topic_prefix() -> str:
    return os.environ.get("NTFY_TOPIC_PREFIX", "").strip().strip("-").lower()


def get_public_url() -> str:
    return os.environ.get("PUBLIC_URL", "").strip().rstrip("/")


def scheduler_enabled() -> bool:
    return os.environ.get("SCHEDULER_ENABLED", "1").strip().lower() not in ("0", "false", "no", "off")


def scheduler_interval() -> float:
    try:
        return max(2.0, float(os.environ.get("SCHEDULER_INTERVAL", "20")))
    except ValueError:
        return 20.0
