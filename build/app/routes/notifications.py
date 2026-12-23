"""Rutas de notificaciones: bandeja interna, suscripciones Web Push y prueba."""
from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, Request

from ..db import get_db
from ..deps import get_current_user
from ..notifications import send_test
from ..schemas import NotificationsReadIn, PushSubscribeIn, PushUnsubscribeIn
from ..security import now_iso

router = APIRouter(tags=["notifications"])

MAX_PUSH_PER_USER = 10


def _unread_count(db, user_id: int) -> int:
    return int(
        db.execute(
            "SELECT COUNT(*) FROM notifications WHERE user_id = ? AND read_at IS NULL", (user_id,)
        ).fetchone()[0]
    )


def _push_count(db, user_id: int) -> int:
    return int(
        db.execute(
            "SELECT COUNT(*) FROM push_subscriptions WHERE user_id = ?", (user_id,)
        ).fetchone()[0]
    )


@router.get("/notifications")
def list_notifications(user: dict = Depends(get_current_user)):
    with get_db() as db:
        rows = db.execute(
            "SELECT * FROM notifications WHERE user_id = ? ORDER BY id DESC LIMIT 50",
            (user["id"],),
        ).fetchall()
        notifications = [
            {
                "id": r["id"],
                "kind": r["kind"],
                "occurrence_id": r["occurrence_id"],
                "title": r["title"],
                "body": r["body"],
                "url": r["url"],
                "created_at": r["created_at"],
                "read": r["read_at"] is not None,
            }
            for r in rows
        ]
        return {"notifications": notifications, "unread": _unread_count(db, user["id"])}


@router.post("/notifications/read")
def mark_notifications_read(data: NotificationsReadIn, user: dict = Depends(get_current_user)):
    with get_db() as db:
        now = now_iso()
        if data.all:
            db.execute(
                "UPDATE notifications SET read_at = ? WHERE user_id = ? AND read_at IS NULL",
                (now, user["id"]),
            )
        elif data.ids:
            placeholders = ",".join("?" for _ in data.ids)
            db.execute(
                f"UPDATE notifications SET read_at = ? WHERE user_id = ? AND read_at IS NULL "
                f"AND id IN ({placeholders})",
                [now, user["id"], *data.ids],
            )
        return {"ok": True, "unread": _unread_count(db, user["id"])}


@router.post("/notifications/test")
def test_notification(user: dict = Depends(get_current_user)):
    with get_db() as db:
        result = send_test(db, user)
        result["unread"] = _unread_count(db, user["id"])
        result["push_subscriptions"] = _push_count(db, user["id"])
        return result


@router.post("/push/subscribe")
def push_subscribe(
    data: PushSubscribeIn, request: Request, user: dict = Depends(get_current_user)
):
    with get_db() as db:
        user_agent = (data.user_agent or request.headers.get("user-agent", ""))[:300]
        db.execute(
            "INSERT INTO push_subscriptions (user_id, endpoint, p256dh, auth, user_agent, created_at) "
            "VALUES (?, ?, ?, ?, ?, ?) "
            "ON CONFLICT(endpoint) DO UPDATE SET user_id = excluded.user_id, p256dh = excluded.p256dh, "
            "auth = excluded.auth, user_agent = excluded.user_agent, created_at = excluded.created_at",
            (
                user["id"],
                data.endpoint,
                data.keys.p256dh,
                data.keys.auth,
                user_agent,
                now_iso(),
            ),
        )
        # Como máximo guardamos las 10 suscripciones más recientes por persona
        db.execute(
            "DELETE FROM push_subscriptions WHERE user_id = ? AND id NOT IN "
            "(SELECT id FROM push_subscriptions WHERE user_id = ? ORDER BY id DESC LIMIT ?)",
            (user["id"], user["id"], MAX_PUSH_PER_USER),
        )
        return {"ok": True, "push_count": _push_count(db, user["id"])}


@router.post("/push/unsubscribe")
def push_unsubscribe(data: PushUnsubscribeIn, user: dict = Depends(get_current_user)):
    endpoint = data.endpoint.strip()
    if len(endpoint) < 5:
        raise HTTPException(status_code=422, detail="Endpoint inválido")
    with get_db() as db:
        db.execute(
            "DELETE FROM push_subscriptions WHERE user_id = ? AND endpoint = ?",
            (user["id"], endpoint),
        )
        return {"ok": True, "push_count": _push_count(db, user["id"])}
