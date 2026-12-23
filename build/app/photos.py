"""Procesado y almacenamiento de fotos de verificación de tareas."""
from __future__ import annotations

import io
import os
import uuid
import warnings
from pathlib import Path

from PIL import Image, ImageOps, UnidentifiedImageError

from . import config

# Si una imagen supera este límite de píxeles se rechaza antes de descomprimirla.
Image.MAX_IMAGE_PIXELS = config.PHOTO_MAX_PIXELS


class PhotoError(ValueError):
    """La imagen no es válida o no se puede procesar."""


def process_photo(raw: bytes) -> bytes:
    """Valida una imagen, corrige su orientación EXIF, la redimensiona y la pasa a JPEG.

    Devolver siempre JPEG reduce el peso de las fotos de móvil y elimina metadatos
    (incluida la ubicación GPS) antes de guardarlas en el servidor.
    """
    if not raw:
        raise PhotoError("El archivo está vacío")
    if len(raw) > config.MAX_PHOTO_BYTES:
        raise PhotoError("La imagen supera el tamaño máximo permitido")

    try:
        with warnings.catch_warnings():
            warnings.simplefilter("error", Image.DecompressionBombWarning)
            with Image.open(io.BytesIO(raw)) as opened:
                if opened.width <= 0 or opened.height <= 0:
                    raise PhotoError("La imagen no es válida")
                if opened.width * opened.height > config.PHOTO_MAX_PIXELS:
                    raise PhotoError("La imagen tiene demasiados píxeles")
                opened.load()
                img = ImageOps.exif_transpose(opened)
    except PhotoError:
        raise
    except (UnidentifiedImageError, Image.DecompressionBombError, Image.DecompressionBombWarning,
            OSError, ValueError, SyntaxError):
        raise PhotoError("Formato de imagen no compatible (usa JPG, PNG o WebP)")

    try:
        if img.mode in ("RGBA", "LA") or (img.mode == "P" and "transparency" in img.info):
            rgba = img.convert("RGBA")
            background = Image.new("RGB", rgba.size, (255, 255, 255))
            background.paste(rgba, mask=rgba.getchannel("A"))
            img = background
        elif img.mode != "RGB":
            img = img.convert("RGB")

        img.thumbnail(
            (config.PHOTO_MAX_DIMENSION, config.PHOTO_MAX_DIMENSION),
            Image.Resampling.LANCZOS,
        )
        out = io.BytesIO()
        img.save(out, format="JPEG", quality=config.PHOTO_JPEG_QUALITY, optimize=True)
        return out.getvalue()
    except (OSError, ValueError) as exc:
        raise PhotoError("No se pudo procesar la imagen") from exc


def save_photo_bytes(data: bytes) -> str:
    """Guarda la imagen JPEG en el directorio de fotos y devuelve su nombre de archivo."""
    uploads_dir = config.get_uploads_dir()
    uploads_dir.mkdir(parents=True, exist_ok=True)
    filename = f"{uuid.uuid4().hex}.jpg"
    target = uploads_dir / filename
    tmp = uploads_dir / f".{filename}.tmp"
    tmp.write_bytes(data)
    os.replace(tmp, target)
    return filename


def delete_photo_file(filename: str) -> None:
    try:
        config.photo_file_path(filename).unlink(missing_ok=True)
    except OSError:
        pass


def safe_original_name(name: str | None) -> str:
    base = Path(str(name or "")).name.strip()
    return base[:120] or "foto.jpg"


def purge_expired_photos(db, now_utc=None) -> int:
    """Borra las fotos más antiguas que el periodo de retención configurado.

    Elimina primero las filas y después los archivos para que una caída a mitad
    nunca deje una foto visible en la base de datos sin archivo (o al revés).
    Devuelve cuántas fotos se han borrado.
    """
    from datetime import datetime, timedelta, timezone

    days = config.photo_retention_days()
    if days <= 0:
        return 0
    now = (now_utc or datetime.now(timezone.utc)).astimezone(timezone.utc)
    cutoff = (now - timedelta(days=days)).isoformat(timespec="seconds")
    rows = db.execute(
        "SELECT id, filename FROM occurrence_photos WHERE created_at < ?", (cutoff,)
    ).fetchall()
    if not rows:
        return 0
    db.executemany("DELETE FROM occurrence_photos WHERE id = ?", [(r["id"],) for r in rows])
    db.commit()
    for row in rows:
        delete_photo_file(row["filename"])
    return len(rows)
