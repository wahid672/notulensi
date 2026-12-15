# Notulensi — AI Meeting Note Taker SaaS

Platform notulensi rapat berbasis AI dengan arsitektur ringan (1 Docker image Alpine ~70 MB), menggunakan **Chrome Extension** untuk merekam audio Google Meet/rapat tanpa bot masuk room, **Groq Whisper** untuk transkrip, dan **LLM + PostgreSQL FTS/pgvector** untuk ringkasan serta fitur **Ask AI**.

## Fitur Utama
- **Multi-Tenant SaaS & Super Admin:** Setiap user mendaftar/login masing-masing dan mengatur **Groq API Key** pribadi di menu Settings. Tersedia akun **Super Admin** dari `.env` untuk mengelola user lain (tambah, aktif/nonaktifkan, reset password, ubah role, hapus).
- **Chrome Extension Built-in:** Download langsung dari dashboard (`notulensi-extension.zip`), merekam audio tab rapat + mikrofon Anda serta mendeteksi pembicara aktif Google Meet.
- **Audio Upload & Auto-Chunking:** Upload rekaman MP3/WAV/M4A/OGG/MP4/WebM; sistem otomatis mengonversi ke 16kHz Opus dan memecah audio agar muat di batas 25 MB Groq Whisper.
- **Ringkasan Terstruktur & Ask AI:** Ringkasan eksekutif, poin pembahasan, keputusan, *action items*, serta tanya-jawab AI per-meeting maupun lintas semua meeting.
- **Keamanan Login:** Rate limiter per IP + CAPTCHA matematika ringan pada halaman `/login` dan registrasi.

---

## Deploy di Server VPS (GHCR + Caddy)

### 1. Siapkan Network & `.env`
Pastikan network eksternal `caddy_net` sudah dibuat (`docker network create caddy_net`).

Salin `.env.example` ke `.env` dan sesuaikan minimal variabel berikut:
```env
APP_IMAGE=ghcr.io/wahid672/notulensi:latest
POSTGRES_PASSWORD=ganti_password_postgres_yang_kuat
JWT_SECRET=ganti_dengan_string_acak_minimal_32_karakter
APP_BASE_URL=https://notulensi.wahidalimudin.web.id
SUPER_ADMIN_EMAIL=admin@wahidalimudin.web.id
SUPER_ADMIN_PASSWORD=password_admin_kuat
```

### 2. Reverse Proxy Caddy & Jalankan
Tambahkan isi [Caddyfile.example](Caddyfile.example) ke `Caddyfile` Anda, lalu jalankan:
```bash
docker compose pull
docker compose up -d
```

Akses `https://notulensi.wahidalimudin.web.id` (landing page) dan `/login` untuk masuk.
