#!/usr/bin/env bash
set -euo pipefail

# Ensure runtime directories exist
mkdir -p "${AUDIO_DIR:-/data/audio}" /tmp/meet-profiles /var/run/dbus

# Start dbus if needed by Chromium
if [ ! -f /var/run/dbus/pid ]; then
  dbus-daemon --system --fork 2>/dev/null || true
fi

# Start PulseAudio daemon for isolated virtual audio sinks per meeting
pulseaudio --kill >/dev/null 2>&1 || true
pulseaudio \
  --start \
  --exit-idle-time=-1 \
  --disallow-exit \
  --log-target=stderr \
  --high-priority=no || true

# Verify PulseAudio is reachable
if command -v pactl >/dev/null 2>&1; then
  pactl info >/dev/null 2>&1 && echo "[entrypoint] PulseAudio ready" || echo "[entrypoint] WARNING: PulseAudio did not respond to pactl"
fi

echo "[entrypoint] Starting Notulensi Go Engine on port ${PORT:-8080}..."
exec /app/notulensi
