# AGENTS.md

Faena es una PWA autoalojada para organizar las tareas del hogar. Backend FastAPI + SQLite + Pillow en `build/app/` y frontend en JavaScript vanilla (módulos ES) en `build/public/`. No hay build de frontend, tests, CI ni linters en el repositorio; no reintroduzcas `tests/`, `scripts/` ni `requirements-dev.txt` sin que se pida.

## Verificación

```bash
.venv/bin/python -m compileall -q build/app
git diff --check
```

No hay Node/npm instalado en el entorno habitual: valida los cambios de JS con el navegador (o el motor disponible). Si necesitas pruebas manuales de API, usa `DATABASE_PATH` y `UPLOADS_DIR` temporales y `SCHEDULER_ENABLED=0` con `TestClient`; no dejes archivos de prueba en el repo. No hay Docker en el entorno de desarrollo habitual, así que no intentes construir la imagen como verificación obligatoria.

## Estructura

- `build/app/main.py`: crea FastAPI, registra los routers bajo `/api`, monta `/static` desde `build/public` y sirve el fallback de la SPA.
- `build/app/routes/`: una ruta por recurso (`auth`, `users`, `tasks`, `occurrences`, `photos`, `notifications`, `settings`, `stats`).
- `build/app/logic.py`: fechas locales, recurrencias, rotaciones, materialización de apariciones, permisos de fotos y estadísticas. Reutiliza estas funciones en vez de duplicar reglas de negocio.
- `build/app/db.py`: esquema SQLite y conexión (`get_db()`). `PRAGMA foreign_keys = ON`. No hay framework de migraciones: `CREATE TABLE IF NOT EXISTS` no actualiza tablas ya desplegadas; si cambias columnas existentes, añade una migración idempotente o mantén compatibilidad con las bases antiguas (p. ej. `users.ntfy_topic` puede seguir existiendo aunque ya no se use).
- `build/public/js/views/`: pantallas (`hoy`, `calendario`, `estadisticas`, `tareas`, `integrantes`, `ajustes`, `auth`). Componentes compartidos en `components.js`, HTTP en `api.js`, iconos/modales/fechas en `ui.js`.
- `build/public/sw.js` y `manifest.webmanifest`: PWA. Si añades un JS nuevo a la app, inclúyelo en `ASSETS` de `sw.js`; si cambias la estrategia de caché, sube `CACHE`.
- `Dockerfile`, `docker-entrypoint.sh`, `requirements.txt` y `.dockerignore` viven en `build/`; `docker-compose.yml`, `.env.example`, `.gitignore` y `README.md` en la raíz.
- Mantén `README.md`, `.env.example` y `docker-compose.yml` sincronizados con los cambios de configuración o funcionamiento.

## Backend

- Las fechas se guardan como ISO UTC (`now_iso()`); «hoy», recordatorios, resumen diario y días de calendario se calculan con la zona horaria de la casa (`get_settings()` + `ZoneInfo`). No uses fechas locales ingenuas.
- Roles: `admin`, `member`, `viewer`. Los administradores gestionan tareas, integrantes y ajustes; los integrantes completan lo asignado; los viewers son solo lectura. Usa `require_admin` para rutas de administración.
- La cookie de sesión se llama `tc_session` por compatibilidad histórica; no la renombres sin motivo porque invalida las sesiones existentes.
- Archivar una tarea (`POST /tasks/{id}/active` con `active: false`) conserva historial. Eliminarla definitivamente (`DELETE /tasks/{id}`) es solo para administradores y debe borrar tarea, apariciones, filas de fotos, archivos de fotos del disco y poner a `NULL` el `occurrence_id` de las notificaciones. El borrado en cascada de SQLite no borra los archivos de `UPLOADS_DIR`.
- Fotos: máximo 6 por aparición y 10 MB por archivo en el servidor; se aceptan JPG/PNG/WebP, se redimensionan a 1920 px, se convierten a JPEG (calidad 82) y se les quitan metadatos. El navegador ya comprime/redimensiona antes de subir. Cualquier ruta nueva de subida debe pasar por `process_photo`/`save_photo_bytes`, respetar los límites de `config.py` y limpiar archivos si falla la inserción en BD. La retención (`PHOTO_RETENTION_DAYS`, 30 por defecto, 0 = nunca) se ejecuta al arrancar y en el planificador.
- Notificaciones: solo bandeja interna y Web Push. Las claves VAPID se generan y guardan solas en la tabla `settings`; no las borres ni las regeneres si hay suscripciones activas. No hay ntfy; no añadas variables ni código de ntfy. Web Push requiere HTTPS (o localhost). El planificador (`scheduler.py`) materializa el horizonte, envía recordatorios y resumen diario.
- No hay endpoint de subida de archivos genérico: las fotos solo se sirven autenticadas desde `/api/photos/{id}`.

## Frontend

- JavaScript vanilla con módulos ES, sin bundler ni dependencias npm. Todo el texto visible va en español.
- Escapa siempre los datos interpolados con `esc()` y usa los helpers de `ui.js` (`icon`, `toast`, `openModal`, `confirmDialog`, `setButtonLoading`).
- La CSP no permite scripts inline ni atributos `onclick`/`on*`: enlaza eventos con `addEventListener` y delegación desde el contenedor.
- Los inputs de fotos usan `accept="image/*"` y `capture="environment"` para abrir la cámara; antes de subir se preparan en el navegador (`prepareUploadFormData`) y se reintenta sin perder fotos si falla la subida.
- Los archivos estáticos se sirven bajo `/static/...` aunque en disco estén en `build/public/` (no existe `build/app/static`).

## Configuración y despliegue

- Imagen Docker `f1rul4yx/faena:latest`, contenedor `faena`. `docker-compose.yml` monta `./data` en `/app/data`; ahí viven SQLite, fotos y claves VAPID. Los datos sobreviven a reconstrucciones.
- Todas las variables de entorno tienen valores por defecto; `.env` está gitignored y `.env.example` documenta las disponibles (`APP_PORT`, `VAPID_SUBJECT`, `COOKIE_SECURE`, `SCHEDULER_ENABLED`, `SCHEDULER_INTERVAL`, `DATABASE_PATH`, `UPLOADS_DIR`, `PHOTO_RETENTION_DAYS`). `VAPID_SUBJECT` es opcional (por defecto `mailto:admin@faena.local`).
- Para desplegar cambios hay que reconstruir y subir la imagen (o construir en el servidor) y recrear el contenedor con `docker compose up -d --force-recreate`; no basta con hacer `git pull` si el contenedor usa la imagen publicada.

## Git y convenciones

- El usuario suele pedir un commit por cada cambio con `git commit -m "..."`; no mezcles cambios no relacionados en el mismo commit. Mensajes de commit claros, en español.
- Nunca commitees `.env`, `data/`, bases SQLite, fotos subidas, `.venv/`, logs ni `__pycache__`.
- Al cambiar comportamiento visible o configuración, actualiza `README.md` y/o `.env.example` en el mismo cambio.
