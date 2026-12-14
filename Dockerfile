# ==============================================================================
# Stage 1: Build React + Vite Frontend
# ==============================================================================
FROM node:22-bookworm-slim AS web-builder

WORKDIR /src/web
COPY web/package.json web/package-lock.json* ./
RUN npm ci || npm install
COPY web/ ./
RUN npm run build

# ==============================================================================
# Stage 2: Build Go Core Engine (embeds web/dist into binary)
# ==============================================================================
FROM golang:1.24-bookworm AS go-builder

WORKDIR /src
COPY go.mod go.sum* ./
RUN go mod download || true

COPY cmd/ ./cmd/
COPY internal/ ./internal/
COPY migrations/ ./migrations/
COPY --from=web-builder /src/web/dist ./internal/api/webdist/dist

RUN CGO_ENABLED=0 GOOS=linux go build -ldflags="-s -w" -o /out/notulensi ./cmd/server

# ==============================================================================
# Stage 3: Single Runtime Image (Playwright Chromium + Node + PulseAudio + FFmpeg + Go)
# ==============================================================================
FROM mcr.microsoft.com/playwright:v1.52.0-noble

ENV DEBIAN_FRONTEND=noninteractive \
    NODE_ENV=production \
    AUDIO_DIR=/data/audio \
    BOT_SCRIPT_PATH=/app/bot/meet-bot.mjs \
    PORT=8080

RUN apt-get update && apt-get install -y --no-install-recommends \
    pulseaudio \
    pulseaudio-utils \
    ffmpeg \
    dbus \
    ca-certificates \
    tzdata \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app

# Install Bot Node.js dependencies (Playwright uses pre-installed browsers in base image)
COPY bot/package.json bot/package-lock.json* ./bot/
RUN cd /app/bot && (npm ci --omit=dev || npm install --omit=dev)
COPY bot/ ./bot/

# Copy compiled Go binary & entrypoint
COPY --from=go-builder /out/notulensi /app/notulensi
COPY entrypoint.sh /app/entrypoint.sh
RUN chmod +x /app/entrypoint.sh /app/notulensi \
    && mkdir -p /data/audio /tmp/meet-profiles \
    && chmod 777 /data/audio /tmp/meet-profiles

EXPOSE 8080

ENTRYPOINT ["/app/entrypoint.sh"]
