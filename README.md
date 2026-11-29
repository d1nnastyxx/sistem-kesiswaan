# Kesiswaan-SMADA / Absensi-SMADA v2.4 (Strict TypeScript)

Sistem manajemen kesiswaan, absensi RFID/QR (integrasi ESP32), poin pelanggaran/penghargaan, laporan rahasia, dan backup/restore.

- **Backend:** Strict TypeScript ESM (`NodeNext`), native Node.js tanpa framework berat.
- **Database:** Database-agnostic via `api/_db.ts` (aktif: **Upstash Redis** + **in-memory** untuk test/demo; siap diperluas ke MySQL, PostgreSQL, MongoDB, SQLite).
- **Frontend:** Static HTML/CSS/JS di `public/` (PWA offline-ready).
- **Deployment:** **Vercel Free Tier** (8/12 Serverless Functions), **VPS Linux**, **Docker**, **Termux Android**, **Windows**, dan **macOS**.

---

## Persiapan Awal (Semua Platform)

1. Buat database Redis gratis di [Upstash](https://upstash.com/) (atau Vercel KV) untuk mendapatkan `UPSTASH_REDIS_REST_URL` dan `UPSTASH_REDIS_REST_TOKEN`.
2. Salin `.env.example` menjadi `.env.local` (script setup juga otomatis membuatkannya) lalu isi:
   - `UPSTASH_REDIS_REST_URL` & `UPSTASH_REDIS_REST_TOKEN`
   - `ADMIN_PASS` (password Root Admin `admin`)
   - `DEVICE_KEY` (harus sama dengan firmware ESP32)
   - `SCHOOL_NAME`

> **Ingin coba cepat tanpa Redis?** Set `DB_PROVIDER=memory` di `.env.local` (data tersimpan sementara di RAM dan hilang saat server dimatikan).

---

## Cara Setup di Berbagai Sistem

### 1. Vercel Serverless (Free / Hobby Tier — Paling Praktis)

Proyek ini hanya memakai **8 dari 12** batas Serverless Functions Vercel Free (`api/_db.ts`, `api/_core.ts`, dan `api/_db/*` otomatis diabaikan Vercel).

1. Push repo ke GitHub/GitLab/Bitbucket.
2. Import proyek di [Vercel](https://vercel.com/new) (Framework Preset: **Other** — `vercel.json` sudah mengatur `outputDirectory: "public"` & `buildCommand: ""`).
3. Masukkan Environment Variables di Vercel Project Settings:
   - `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN` (atau hubungkan integrasi Upstash/KV)
   - `ADMIN_PASS`, `AUTH_SALT`, `DEVICE_KEY`, `SCHOOL_NAME`, `DB_PREFIX=v2`
4. Klik **Deploy**. Selesai — cek `https://<domain-anda>/api/health`.

---

### 2. Windows (Lokal / Server Sekolah)

**Cara 1 (Paling mudah — klik dua kali):**
1. Pasang [Node.js LTS](https://nodejs.org/) (minimal v18.17).
2. Klik dua kali **`setup-windows.bat`** (otomatis melewati batasan ExecutionPolicy PowerShell, membuat `.env.local`, install, build, dan menyalakan server).

**Cara 2 (PowerShell):**
```powershell
powershell -ExecutionPolicy Bypass -File .\setup-windows.ps1
```
Buka `http://localhost:3000`.

---

### 3. Termux Android

```sh
pkg update -y && pkg install -y nodejs-lts git
cd kesiswaan-smada
sh setup-termux.sh
```
Buka `http://localhost:3000` di browser HP.

---

### 4. Linux / macOS / VPS (Ubuntu, Debian, CentOS, dll.)

**Setup & jalankan langsung:**
```sh
sh setup-termux.sh
```

**Jalankan permanen di latar belakang (PM2):**
```sh
sh setup-termux.sh --no-start
npm install -g pm2
pm2 start dist/server.js --name kesiswaan-smada
pm2 save
```

**Atau dengan `systemd` (contoh `/etc/systemd/system/kesiswaan.service`):**
```ini
[Unit]
Description=Kesiswaan SMADA Server
After=network.target

[Service]
Type=simple
WorkingDirectory=/opt/kesiswaan-smada
ExecStart=/usr/bin/node /opt/kesiswaan-smada/dist/server.js
Restart=on-failure
Environment=NODE_ENV=production

[Install]
WantedBy=multi-user.target
```

---

### 5. Docker / Docker Compose (VPS, Coolify, Railway, Render, Fly.io)

Pastikan `.env.local` sudah diisi, lalu:

```sh
docker compose up -d --build
```
Atau tanpa Compose:
```sh
docker build -t kesiswaan-smada .
docker run -d --name kesiswaan-smada -p 3000:3000 --env-file .env.local --restart unless-stopped kesiswaan-smada
```
Container menggunakan image `node:22-alpine` non-root dengan `HEALTHCHECK` otomatis ke `/api/health`.

---

## Perintah Pengembang (Development & QA)

| Perintah | Fungsi |
|---|---|
| `npm run dev` | Mode development hot-reload (`tsx watch server.ts`) |
| `npm run typecheck` | Validasi TypeScript ketat (`tsc --noEmit`) |
| `npm run build` | Kompilasi produksi ke `dist/` |
| `npm start` | Menjalankan server produksi (`node dist/server.js`) |
| `npm test` | Build + menjalankan seluruh automated test suite (offline, tanpa Redis) |

---

## Dokumentasi Teknis

- [API_CONTRACT.md](API_CONTRACT.md) — Kontrak resmi API & protokol ESP32 (frozen)
- [DATABASE_ARCHITECTURE.md](DATABASE_ARCHITECTURE.md) — Arsitektur Ports & Adapters multi-database
