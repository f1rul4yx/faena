# faena

Web autoalojada para organizar las tareas del hogar: rotaciones, calendario, estadísticas, fotos de verificación y notificaciones.

## Qué es

Aplicación web con sistema de usuarios y roles (administrador, integrante y solo lectura) donde cada persona puede:

- Ver en **Hoy** sus tareas, las del resto de la casa, las atrasadas y el progreso del día.
- Completar sus tareas con una nota y **fotos de verificación**, y añadir fotos después.
- Consultar el **Calendario** mensual y el detalle de cada día.
- Revisar **Estadísticas** por semana, mes o todo el historial: ranking, cumplimiento, puntos y gráfico diario.
- Recibir **recordatorios** y el **resumen diario** en la campana interna, por Web Push y opcionalmente por ntfy.
- Instalar la aplicación como **PWA** en Android, iPhone/iPad o escritorio.

Los administradores gestionan las tareas (recurrencia, rotaciones, puntos, recordatorios), los integrantes y los ajustes de la casa.

## Instalación

```bash
git clone https://github.com/f1rul4yx/faena.git
cd faena
```

No requiere configuración adicional: las notificaciones internas y Web Push funcionan sin variables de entorno (las claves VAPID se generan solas la primera vez y se guardan en la base de datos).

Opcionalmente puedes crear un `.env` a partir de `.env.example` (todas las variables tienen valores por defecto):

```bash
cp .env.example .env
```

Variables de entorno disponibles:

| Variable | Por defecto | Descripción |
|---|---|---|
| `APP_PORT` | `3000` | Puerto del host donde escucha la aplicación (el contenedor usa el 3000). |
| `PUBLIC_URL` | vacío | URL pública completa; se usa para los enlaces `click` de ntfy. |
| `VAPID_SUBJECT` | `mailto:admin@faena.local` | Contacto VAPID para Web Push (`mailto:tu@correo`). |
| `NTFY_SERVER` | vacío | Servidor ntfy para publicar, p. ej. `https://ntfy.sh`. Vacío = ntfy desactivado. |
| `NTFY_TOPIC_PREFIX` | vacío | Prefijo común para los temas de ntfy. |
| `COOKIE_SECURE` | `auto` | `auto`, `true` o `false`. En `auto` la cookie de sesión es `Secure` cuando la petición llega por HTTPS (`X-Forwarded-Proto`). |
| `SCHEDULER_ENABLED` | `1` | `0`/`false` desactiva el planificador en segundo plano. |
| `SCHEDULER_INTERVAL` | `20` | Segundos entre pasadas del planificador (mínimo 2). |
| `DATABASE_PATH` | `/app/data/faena.db` | Ruta del archivo SQLite (en local: `build/data/faena.db`). |
| `UPLOADS_DIR` | `/app/data/photos` | Carpeta de las fotos de verificación (en local: `build/data/photos`). |
| `PHOTO_RETENTION_DAYS` | `30` | Días que se conservan las fotos antes de borrarlas automáticamente. `0` = no borrar nunca. |

El **Web Push** del navegador necesita HTTPS (o `localhost`). El resto de funciones (campana interna, ntfy, fotos, PWA) funcionan por HTTP.

## Uso

```bash
docker compose up -d
```

Accede a `http://TU_IP:3000` y completa el asistente inicial: nombre de la casa, zona horaria, inicio de semana, tu nombre, usuario y contraseña. El primer usuario es administrador. Después entra en **Integrantes** para crear al resto de personas y en **Tareas** para crear las tareas y sus rotaciones.

Las notificaciones de la campana funcionan directamente. Para Web Push, cada persona activa los avisos en **Ajustes → Notificaciones** (en iPhone/iPad hay que instalar antes la web en la pantalla de inicio). ntfy es opcional: si configuras `NTFY_SERVER`, cada persona indica su tema en **Ajustes → Mi perfil**.

```bash
docker compose down       # Parar
docker compose restart    # Reiniciar
docker compose logs -f    # Ver logs
```

Todo el estado (base de datos SQLite, fotos y claves VAPID) vive en `./data`, montado como `/app/data`.

## Build

```bash
docker build -t f1rul4yx/faena:latest ./build
docker push f1rul4yx/faena:latest
```
