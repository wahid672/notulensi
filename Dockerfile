# ==============================================================================
# Stage 1: Build React + Vite Frontend
# ==============================================================================
FROM node:22-alpine AS web-builder

WORKDIR /src/web
COPY web/package.json web/package-lock.json* ./
RUN npm ci || npm install
COPY web/ ./
RUN npm run build

# ==============================================================================
# Stage 2: Build Go Core Engine (embeds web/dist & Chrome Extension)
# ==============================================================================
FROM golang:1.24-alpine AS go-builder

WORKDIR /src
COPY go.mod go.sum* ./
RUN go mod download

COPY cmd/ ./cmd/
COPY internal/ ./internal/
COPY migrations/ ./migrations/
COPY --from=web-builder /src/web/dist ./internal/api/webdist/dist

RUN CGO_ENABLED=0 GOOS=linux go build -ldflags="-s -w" -o /out/notulensi ./cmd/server

# ==============================================================================
# Stage 3: Minimal Alpine Runtime (Go Binary + FFmpeg only, ~70MB)
# ==============================================================================
FROM alpine:3.21

RUN apk add --no-cache ffmpeg ca-certificates tzdata \
    && mkdir -p /data/audio

ENV AUDIO_DIR=/data/audio \
    PORT=8080

WORKDIR /app
COPY --from=go-builder /out/notulensi /app/notulensi
COPY entrypoint.sh /app/entrypoint.sh
RUN chmod +x /app/entrypoint.sh /app/notulensi

EXPOSE 8080

ENTRYPOINT ["/app/entrypoint.sh"]
