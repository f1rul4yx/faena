"""Aplicación FastAPI: API + PWA estática + planificador en segundo plano."""
from __future__ import annotations

import asyncio
import logging
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles

from . import config, scheduler
from . import photos as photo_store
from .db import get_db, init_db
from .notifications import ensure_vapid
from .routes import auth, notifications, occurrences, photos, settings, stats, tasks, users

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s %(levelname)s %(name)s: %(message)s",
)
log = logging.getLogger("faena")

CSP = (
    "default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; "
    "script-src 'self'; connect-src 'self'; worker-src 'self'; manifest-src 'self'; "
    "base-uri 'self'; form-action 'self'; frame-ancestors 'none'"
)


@asynccontextmanager
async def lifespan(app: FastAPI):
    init_db()
    with get_db() as db:
        ensure_vapid(db)
        purged = photo_store.purge_expired_photos(db)
        if purged:
            log.info("Fotos caducadas eliminadas al arrancar: %s", purged)
    stop_event = asyncio.Event()
    scheduler_task: asyncio.Task | None = None
    if config.scheduler_enabled():
        scheduler.reset_horizon_cache()
        scheduler_task = asyncio.create_task(
            scheduler.run_scheduler(stop_event, config.scheduler_interval())
        )
        log.info("Planificador iniciado (cada %ss)", config.scheduler_interval())
    try:
        yield
    finally:
        if scheduler_task is not None:
            stop_event.set()
            try:
                await asyncio.wait_for(scheduler_task, timeout=10)
            except (asyncio.TimeoutError, asyncio.CancelledError):
                scheduler_task.cancel()


app = FastAPI(
    title="Faena",
    version="1.0.0",
    lifespan=lifespan,
    docs_url="/api/docs",
    openapi_url="/api/openapi.json",
    redoc_url=None,
)


@app.middleware("http")
async def headers_middleware(request: Request, call_next):
    response = await call_next(request)
    path = request.url.path
    response.headers.setdefault("X-Content-Type-Options", "nosniff")
    response.headers.setdefault("Referrer-Policy", "same-origin")
    response.headers.setdefault("X-Frame-Options", "DENY")
    is_docs = path.startswith("/api/docs") or path.startswith("/api/openapi.json")
    if not is_docs:
        response.headers.setdefault("Content-Security-Policy", CSP)
    if path.startswith("/api/"):
        response.headers.setdefault("Cache-Control", "no-store")
    elif path == "/" or path.startswith("/static/") or path in (
        "/sw.js",
        "/manifest.webmanifest",
        "/favicon.ico",
        "/apple-touch-icon.png",
    ):
        response.headers.setdefault("Cache-Control", "no-cache")
    return response


for module in (auth, users, tasks, occurrences, photos, stats, notifications, settings):
    app.include_router(module.router, prefix="/api")


@app.get("/api/health")
def health():
    return {"status": "ok"}


app.mount("/static", StaticFiles(directory=str(config.STATIC_DIR)), name="static")


def _index():
    return FileResponse(
        config.STATIC_DIR / "index.html",
        media_type="text/html; charset=utf-8",
        headers={"Cache-Control": "no-cache"},
    )


@app.get("/")
def index_page():
    return _index()


@app.get("/sw.js")
def service_worker():
    return FileResponse(
        config.STATIC_DIR / "sw.js",
        media_type="application/javascript",
        headers={"Cache-Control": "no-cache", "Service-Worker-Allowed": "/"},
    )


@app.get("/manifest.webmanifest")
def manifest():
    return FileResponse(
        config.STATIC_DIR / "manifest.webmanifest",
        media_type="application/manifest+json",
        headers={"Cache-Control": "no-cache"},
    )


@app.get("/favicon.ico")
def favicon():
    return FileResponse(config.STATIC_DIR / "icons" / "icon-192.png", media_type="image/png")


@app.get("/apple-touch-icon.png")
def apple_touch_icon():
    return FileResponse(
        config.STATIC_DIR / "icons" / "apple-touch-icon.png", media_type="image/png"
    )


@app.get("/{full_path:path}")
def spa_fallback(full_path: str):
    if full_path.startswith("api/") or full_path == "api":
        return JSONResponse({"detail": "No encontrado"}, status_code=404)
    return _index()
