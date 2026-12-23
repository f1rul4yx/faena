"""Notificaciones: bandeja interna, Web Push (VAPID) y ntfy."""
from __future__ import annotations

import base64
import json
import logging
import sqlite3
import uuid

import requests
from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric import ec
from pywebpush import WebPushException, webpush

from . import config
from .db import get_settings, set_setting
from .security import now_iso

log = logging.getLogger("faena.notifications")


def _b64url(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode("ascii")


def _generate_vapid() -> tuple[str, str]:
    private_key = ec.generate_private_key(ec.SECP256R1())
    der = private_key.private_bytes(
        serialization.Encoding.DER,
        serialization.PrivateFormat.PKCS8,
        serialization.NoEncryption(),
    )
    public_raw = private_key.public_key().public_bytes(
        serialization.Encoding.X962,
        serialization.PublicFormat.UncompressedPoint,
    )
    return _b64url(der), _b64url(public_raw)


def ensure_vapid(db: sqlite3.Connection) -> tuple[str, str]:
    """Devuelve (clave privada, clave pública) generándolas si no existen."""
    settings = get_settings(db)
    private = settings.get("vapid_private", "").strip()
    public = settings.get("vapid_public", "").strip()
    if not private or not public:
        private, public = _generate_vapid()
        set_setting(db, "vapid_private", private)
        set_setting(db, "vapid_public", public)
        db.commit()
    return private, public


def deliver_push(db: sqlite3.Connection, user_id: int, payload: dict) -> list[dict]:
    subs = db.execute(
        "SELECT id, endpoint, p256dh, auth FROM push_subscriptions WHERE user_id = ? ORDER BY id",
        (user_id,),
    ).fetchall()
    if not subs:
        return []
    private, _ = ensure_vapid(db)
    data = json.dumps(payload, ensure_ascii=False)
    results: list[dict] = []
    for sub in subs:
        try:
            webpush(
                subscription_info={
                    "endpoint": sub["endpoint"],
                    "keys": {"p256dh": sub["p256dh"], "auth": sub["auth"]},
                },
                data=data,
                vapid_private_key=private,
                vapid_claims={"sub": config.get_vapid_subject()},
                ttl=3600,
                timeout=10,
            )
            results.append({"ok": True})
        except WebPushException as exc:
            status = getattr(getattr(exc, "response", None), "status_code", None)
            if status in (404, 410):
                # Suscripción caducada: se elimina para no seguir intentándolo
                db.execute("DELETE FROM push_subscriptions WHERE id = ?", (sub["id"],))
                db.commit()
            log.warning("Error enviando Web Push (status=%s): %s", status, str(exc)[:200])
            results.append({"ok": False, "status": status, "error": str(exc)[:200]})
        except Exception as exc:  # red caída, DNS, etc.
            log.warning("Error inesperado enviando Web Push: %s", str(exc)[:200])
            results.append({"ok": False, "error": str(exc)[:200]})
    return results


def ntfy_topic_for(user_row: sqlite3.Row | dict) -> str:
    topic = (user_row["ntfy_topic"] or "").strip()
    if not topic:
        return ""
    prefix = config.get_ntfy_topic_prefix()
    return f"{prefix}-{topic}" if prefix else topic


def deliver_ntfy(user_row: sqlite3.Row | dict, payload: dict) -> dict | None:
    server = config.get_ntfy_server()
    topic = ntfy_topic_for(user_row)
    if not server or not topic:
        return None
    message: dict = {
        "topic": topic,
        "title": payload["title"],
        "message": payload["body"],
    }
    public_url = config.get_public_url()
    if public_url:
        message["click"] = public_url + payload["url"]
    try:
        resp = requests.post(server, json=message, timeout=10)
        if 200 <= resp.status_code < 300:
            return {"ok": True}
        log.warning("ntfy respondió %s: %s", resp.status_code, resp.text[:200])
        return {"ok": False, "status": resp.status_code, "error": resp.text[:200]}
    except Exception as exc:
        log.warning("Error enviando a ntfy: %s", str(exc)[:200])
        return {"ok": False, "error": str(exc)[:200]}


def notify_user(
    db: sqlite3.Connection,
    user_id: int,
    kind: str,
    title: str,
    body: str,
    url: str = "/",
    dedupe_key: str = "",
    occurrence_id: int | None = None,
) -> dict | None:
    """Crea la notificación interna y la envía por los canales disponibles.

    Es idempotente por (usuario, tipo, dedupe_key): si ya se creó, devuelve None.
    """
    user = db.execute("SELECT * FROM users WHERE id = ?", (user_id,)).fetchone()
    if user is None or not user["active"]:
        return None
    cur = db.execute(
        "INSERT OR IGNORE INTO notifications "
        "(user_id, kind, occurrence_id, dedupe_key, title, body, url, created_at) "
        "VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
        (user_id, kind, occurrence_id, dedupe_key, title, body, url, now_iso()),
    )
    if cur.rowcount == 0:
        return None
    notification_id = cur.lastrowid
    # Confirmamos antes de salir a la red para no retener el bloqueo de escritura
    db.commit()

    payload = {"title": title, "body": body, "url": url, "tag": f"{kind}-{dedupe_key}"}
    push_results = deliver_push(db, user_id, payload)
    ntfy_result = deliver_ntfy(user, payload)
    log.info(
        "Notificación #%s (%s) para usuario %s: push=%s ntfy=%s",
        notification_id,
        kind,
        user_id,
        f"{sum(1 for r in push_results if r.get('ok'))}/{len(push_results)}",
        "no configurado" if ntfy_result is None else ("ok" if ntfy_result.get("ok") else "error"),
    )
    return {
        "notification_id": notification_id,
        "push": push_results,
        "ntfy": ntfy_result,
        "ntfy_configured": bool(config.get_ntfy_server() and (user["ntfy_topic"] or "").strip()),
    }


def send_test(db: sqlite3.Connection, user_row: sqlite3.Row | dict) -> dict:
    result = notify_user(
        db,
        user_row["id"],
        "test",
        "Notificación de prueba ✅",
        "Si ves esto, las notificaciones funcionan correctamente.",
        "/#/ajustes",
        f"test-{uuid.uuid4().hex}",
    )
    return result or {"notification_id": None, "push": [], "ntfy": None, "ntfy_configured": False}
