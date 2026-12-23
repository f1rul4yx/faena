#!/bin/sh
set -e

mkdir -p /app/data "${UPLOADS_DIR:-/app/data/photos}"

exec "$@"
