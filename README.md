# Notulensi — AI Meeting Note Taker (Go + Google Meet + Groq Whisper)

Aplikasi AI Meeting Note Taker *self-hosted* ala MeetingChai dalam **1 single Docker image** (`ghcr.io`), siap dideploy di VPS hanya dengan `docker compose`.

## Fitur Utama
- **Google Meet Auto-Join Bot:** Bergabung ke Google Meet via Chromium Playwright, merekam audio terisolasi per meeting (PulseAudio Virtual Sink + FFmpeg 16kHz Opus), mendeteksi pembicara aktif dari DOM Meet, dan keluar otomatis saat meeting berakhir.
- **Groq Whisper Gratis (`whisper-large-v3-turbo` / `whisper-large-v3`):** Otomatis kompres/pecah audio di bawah batas 25 MB Groq Free Tier dan menggabungkan *timestamp* Groq dengan *speaker timeline* dari bot.
- **AI Summary & Action Items:** Ringkasan eksekutif, poin pembahasan, keputusan, dan daftar *action items* terstruktur.
- **Ask AI (Per-Meeting & Second Brain):** Tanya-jawab isi satu meeting atau lintas seluruh riwayat meeting (PostgreSQL Full-Text Search + opsional `pgvector`).
- **Google Calendar Sync:** OAuth2 sinkronisasi jadwal & auto-join otomatis sebelum meeting dimulai.
- **Audio Upload:** Upload file audio/video (MP3, WAV, M4A, OGG, MP4, WebM) untuk transkrip & ringkasan langsung.

---

## Arsitektur 1 Docker Image
Seluruh komponen berjalan dalam **1 image Docker** yang dibangun otomatis oleh GitHub Actions ke **GHCR**:
1. **Stage 1 (`web/`):** React + Vite + Tailwind di-compile ke aset statis.
2. **Stage 2 (`cmd/`, `internal/`):** Go Core Engine meng-embed hasil build Web UI menjadi 1 binary.
3. **Stage 3 (`runtime`):** Base `mcr.microsoft.com/playwright` + `pulseaudio` + `ffmpeg` + binary Go + skrip `bot/meet-bot.mjs`.

---

## Deploy di Server VPS (GHCR + Docker Compose)

### 1. Push ke GitHub & Build Image Otomatis
1. Buat repository GitHub baru lalu push seluruh kode ini ke branch `main`.
2. GitHub Actions workflow `.github/workflows/docker-publish.yml` akan otomatis mem-build image dan push ke:
   ```text
   ghcr.io/<username-github-anda>/notulensi:latest
   ```
   *(Jika repo bersifat private, aktifkan atau set visibility package di GitHub Packages ke Public, atau jalankan `docker login ghcr.io` di VPS).*

### 2. Siapkan di Server VPS
Pastikan network eksternal `caddy_net` sudah ada (jika belum: `docker network create caddy_net`).

Buat folder di VPS, salin `docker-compose.yml` dan buat `.env`:

```bash
mkdir -p notulensi && cd notulensi
cp .env.example .env
```

Edit `.env` minimal pada bagian berikut:
```env
APP_IMAGE=ghcr.io/wahid672/notulensi:latest
POSTGRES_PASSWORD=ganti_password_postgres_yang_kuat
JWT_SECRET=ganti_dengan_string_acak_minimal_32_karakter
APP_BASE_URL=https://notulensi.wahidalimudin.web.id
GROQ_API_KEY=gsk_xxxxxxxxxxxxxxxxxxxxxxxx
```

Tambahkan konfigurasi reverse proxy dari [Caddyfile.example](Caddyfile.example) ke `Caddyfile` Anda, lalu jalankan:
```bash
docker compose pull
docker compose up -d
```

Akses aplikasi melalui domain Caddy Anda (`https://notulensi.wahidalimudin.web.id`).

---

## Catatan Operasional VPS
- **`shm_size: "2gb"`** pada `docker-compose.yml` wajib dipertahankan agar Chromium tidak crash saat masuk Google Meet.
- **Kapasitas RAM:** Setiap bot Google Meet aktif memakan ±400–600 MB RAM. Atur `MAX_CONCURRENT_BOTS=2` (untuk VPS 2–4 GB RAM) atau sesuaikan dengan spesifikasi server Anda.
- **Google Meet Guest Admission:** Bot bergabung sebagai guest (atau akun jika profil digunakan). Pastikan host Google Meet mengizinkan peserta masuk dari *waiting room* (*Ask to join*).
- **Google Calendar OAuth2 (Opsional):** Jika ingin auto-join dari kalender, buat OAuth Client ID di Google Cloud Console dengan Authorized Redirect URI:
  `https://notulensi.wahidalimudin.web.id/api/calendar/callback`
  lalu isi `GOOGLE_CLIENT_ID` dan `GOOGLE_CLIENT_SECRET` di `.env`.
