"""Rutas de fotos de verificación: subir, servir y eliminar."""
from __future__ import annotations

import logging
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Depends, File, HTTPException, UploadFile
from fastapi.responses import FileResponse

from .. import config, logic
from ..db import get_db, get_settings
from ..deps import get_current_user
from ..photos import PhotoError, delete_photo_file, process_photo, safe_original_name, save_photo_bytes
from ..security import now_iso

router = APIRouter(tags=["photos"])
log = logging.getLogger("faena.photos")


@router.post("/occurrences/{occurrence_id}/photos", status_code=201)
def upload_photos(
    occurrence_id: int,
    files: list[UploadFile] = File(...),
    user: dict = Depends(get_current_user),
):
    if not files:
        raise HTTPException(status_code=422, detail="Selecciona al menos una foto")
    if len(files) > config.MAX_PHOTOS_PER_OCCURRENCE:
        raise HTTPException(
            status_code=422,
            detail=f"Máximo {config.MAX_PHOTOS_PER_OCCURRENCE} fotos por tarea",
        )
    max_mb = config.MAX_PHOTO_BYTES // (1024 * 1024)
    with get_db() as db:
        settings = get_settings(db)
        tz = ZoneInfo(settings["timezone"])
        today = logic.local_today(settings)
        row = db.execute(logic.OCCURRENCE_SELECT + " WHERE o.id = ?", (occurrence_id,)).fetchone()
        if row is None:
            raise HTTPException(status_code=404, detail="Tarea no encontrada")
        if row["status"] != "done":
            raise HTTPException(
                status_code=409,
                detail="Primero marca la tarea como hecha para poder añadir fotos",
            )
        if not logic.can_add_photo(row, user, today, tz):
            raise HTTPException(
                status_code=403,
                detail="Solo la persona asignada (o un administrador) puede añadir fotos a esta tarea",
            )
        existing = int(
            db.execute(
                "SELECT COUNT(*) FROM occurrence_photos WHERE occurrence_id = ?", (occurrence_id,)
            ).fetchone()[0]
        )
        if existing + len(files) > config.MAX_PHOTOS_PER_OCCURRENCE:
            raise HTTPException(
                status_code=422,
                detail=(
                    f"Máximo {config.MAX_PHOTOS_PER_OCCURRENCE} fotos por tarea "
                    f"(ya hay {existing})"
                ),
            )

        processed: list[tuple[bytes, str]] = []
        for upload in files:
            name = safe_original_name(upload.filename)
            raw = upload.file.read(config.MAX_PHOTO_BYTES + 1)
            if len(raw) > config.MAX_PHOTO_BYTES:
                raise HTTPException(
                    status_code=413,
                    detail=f"«{name}» supera el tamaño máximo de {max_mb} MB",
                )
            if not raw:
                raise HTTPException(status_code=422, detail=f"«{name}» está vacío")
            try:
                jpeg = process_photo(raw)
            except PhotoError as exc:
                raise HTTPException(status_code=422, detail=f"«{name}»: {exc}")
            processed.append((jpeg, name))

        saved_files: list[str] = []
        now = now_iso()
        try:
            for jpeg, name in processed:
                filename = save_photo_bytes(jpeg)
                saved_files.append(filename)
                db.execute(
                    "INSERT INTO occurrence_photos "
                    "(occurrence_id, uploader_id, filename, original_name, content_type, size, created_at) "
                    "VALUES (?, ?, ?, ?, 'image/jpeg', ?, ?)",
                    (occurrence_id, user["id"], filename, name, len(jpeg), now),
                )
        except Exception:
            for filename in saved_files:
                delete_photo_file(filename)
            log.exception("No se pudieron guardar las fotos de la ocurrencia %s", occurrence_id)
            raise HTTPException(
                status_code=500,
                detail=(
                    "No se pudieron guardar las fotos en el servidor. "
                    "Comprueba el espacio libre y los permisos de UPLOADS_DIR."
                ),
            )
        view = logic.fetch_occurrence_view(db, occurrence_id, user, today, tz)
        return {"occurrence": view}


@router.get("/photos/{photo_id}")
def get_photo(photo_id: int, user: dict = Depends(get_current_user)):
    with get_db() as db:
        row = db.execute(
            "SELECT filename, content_type FROM occurrence_photos WHERE id = ?", (photo_id,)
        ).fetchone()
    if row is None:
        raise HTTPException(status_code=404, detail="Foto no encontrada")
    path = config.photo_file_path(row["filename"])
    if not path.is_file():
        raise HTTPException(status_code=404, detail="Foto no encontrada")
    return FileResponse(
        path,
        media_type=row["content_type"] or "image/jpeg",
        headers={"Cache-Control": "private, max-age=86400", "Content-Disposition": "inline"},
    )


@router.delete("/occurrences/{occurrence_id}/photos/{photo_id}")
def delete_photo(
    occurrence_id: int,
    photo_id: int,
    user: dict = Depends(get_current_user),
):
    with get_db() as db:
        settings = get_settings(db)
        tz = ZoneInfo(settings["timezone"])
        today = logic.local_today(settings)
        row = db.execute(logic.OCCURRENCE_SELECT + " WHERE o.id = ?", (occurrence_id,)).fetchone()
        if row is None:
            raise HTTPException(status_code=404, detail="Tarea no encontrada")
        photo = db.execute(
            "SELECT id, filename, uploader_id FROM occurrence_photos WHERE id = ? AND occurrence_id = ?",
            (photo_id, occurrence_id),
        ).fetchone()
        if photo is None:
            raise HTTPException(status_code=404, detail="Foto no encontrada")
        allowed = user["role"] == "admin" or (
            photo["uploader_id"] == user["id"] and logic.can_add_photo(row, user, today, tz)
        )
        if not allowed:
            raise HTTPException(status_code=403, detail="No puedes eliminar esta foto")
        db.execute("DELETE FROM occurrence_photos WHERE id = ?", (photo_id,))
        view = logic.fetch_occurrence_view(db, occurrence_id, user, today, tz)
    delete_photo_file(photo["filename"])
    return {"occurrence": view}
