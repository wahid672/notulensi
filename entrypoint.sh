#!/bin/sh
set -eu

mkdir -p "${AUDIO_DIR:-/data/audio}"
echo "[entrypoint] Starting Notulensi Server on port ${PORT:-8080}..."
exec /app/notulensi
