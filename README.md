# Kesiswaan-SMADA / Absensi-SMADA v4.0

Sistem manajemen kesiswaan terpadu untuk sekolah: **Absensi RFID/QR** (terintegrasi dengan 4–6 unit hardware ESP32 di gerbang sekolah), **Poin Pelanggaran & Penghargaan (0–250)**, **Laporan Rahasia** dengan lampiran bukti, **RBAC 5 Peran**, **Pendaftaran Mandiri Siswa berbasis QR/Undangan**, serta **Backup/Restore & Arsip Tahun Ajaran Atomik**.

Dirancang untuk skala operasional sekolah (~1.200 siswa, ~2.400 tap RFID/QR per hari, *peak burst* 120–180 tap/menit) dengan dukungan berjalan **100% offline di LAN sekolah** maupun **cloud serverless**.

---

## Fitur Lengkap per Peran (RBAC)

| Peran | Akses Route | Kemampuan Utama |
|---|---|---|
| **`root_admin`** (Akun Induk `admin`) | `/admin`, `/tatib` | Seluruh kemampuan `super_admin` ditambah hak eksklusif: kelola akun `super_admin`, konfigurasi Multi-WiFi ESP32 (prioritas & cadangan), hapus log kritis (`attendance`, `violations`, `reports`, `audit_staff`), dan **Backup / Restore JSON** (`replace`, `merge`, `dryRun`) dengan konfirmasi password berlapis. |
| **`super_admin`** (Waka Kesiswaan) | `/admin`, `/tatib` | Rekap absensi harian/kelas + salin format WhatsApp + ekspor CSV (anti formula-injection); ACC/Tolak pelanggaran, pemberian penghargaan/pembinaan, **Reset Poin Kenaikan Kelas** (wajib unduh arsip JSON terlebih dahulu); baca & verifikasi **Laporan Rahasia** (dengan identitas pelapor & preview media); buat/revoke link & QR pendaftaran mandiri + ACC antrean; kelola Master Siswa & Guru (termasuk import massal CSV & Scan Kartu ESP32 real-time); kelola staff (`tatib`/`viewer`) + Audit Log; monitoring Multi-Device ESP32 & log kartu asing; pengaturan jam masuk/pulang & aturan sistem. |
| **`tatib`** (Tim Tatib / UKS) | `/tatib` | Portal mobile-first untuk input absensi manual (`HADIR`, `TERLAMBAT`, `SAKIT`, `IZIN`, `ALFA`), scan QR identitas siswa (kamera real-time + fallback NISN), pengajuan pelanggaran lapangan (status `pending` menunggu ACC Waka), serta bantuan pengelolaan siswa & undangan. |
| **`viewer`** (Kepala Sekolah) | `/admin` (Read-Only) | Hanya baca Rekap Absensi, daftar Pelanggaran/Penghargaan, dan Master Siswa (tanpa akses Laporan Rahasia maupun kontrol ubah data). |
| **`user`** (Siswa / Guru) | `/portal` | Login NISN + PIN; lihat profil, total poin (0–250) & status sanksi; tampilkan **QR Identitas Siswa**; pantau riwayat absensi & pelanggaran pribadi; kirim **Laporan Rahasia** dengan maks 5 lampiran bukti (foto/video/audio/PDF/dokumen) serta pantau status laporan secara anonim. |
| **Publik (Pendaftaran Mandiri)** | `/register?code=...` | Validasi kode undangan per kelas (kuota & masa aktif), input NISN 10 digit (angka nol di depan terjaga), nama, dan PIN 4–6 digit untuk masuk antrean persetujuan admin. Kompatibel dengan tautan lama `/register.html?code=...`. |

> **Offline Queue & PWA:** Aksi tulis kritis di frontend (`tap`, `manual`, `submit`, `add_reward`) mendukung antrean offline otomatis (`v2_offline_queue`) dengan `txId` idempoten dan timestamp WIB, serta Service Worker aman yang tidak pernah men-cache `/api/*` atau header autentikasi.

---

## Tech Stack v4.0

- **Backend:** Node.js 22.5+, Strict TypeScript ESM (`NodeNext`), 8 API endpoints native (`api/*.ts`) + standalone server (`server.ts`) tanpa framework berat.
- **Database Utama (Multi-Database SQL via Drizzle ORM + Domain Repository Pattern):**
  - **Produksi:** **PostgreSQL** (`drizzle-orm/postgres-js`), mendukung Supabase Transaction Pooler (`:6543`, `prepare: false`), PostgreSQL VPS, dan PostgreSQL 17 Docker.
  - **Lokal / Offline / Test:** **SQLite** menggunakan modul built-in **`node:sqlite`** + **`drizzle-orm/sqlite-proxy`** (`WAL` mode + `synchronous = FULL` tahan mati listrik, tanpa kompilasi native `node-gyp`, jalan mulus di Windows x64, Termux Android ARM64, Linux, macOS, dan Docker Alpine).
  - **15 Tabel Relasional & 15 Domain Repositories** dengan transaksi ACID, preservasi leading zero NISN (`VARCHAR(18)`/`TEXT`), dan RLS Deny-All Lockdown untuk Supabase.
- **Optional Caching Layer:** **Optional Redis Cache** (`REDIS_ENABLED=false` secara default menggunakan `noopCache`; mendukung Upstash REST & TCP Redis `ioredis` dengan *fail-open circuit breaker* 1500ms / 30s).
- **Evidence Storage Multi-Provider:** Mendukung **Vercel Blob** (dengan fallback inline DataURL ≤ 1,5 MB), **Supabase Storage** (server-side Private Bucket + Signed URL), dan **Google Drive** (resumable upload) lengkap dengan *MIME allowlist* & inspeksi konten bytes.
- **Frontend:** Workspace terisolasi di `frontend/` (**React 19**, **Vite 6**, **TypeScript strict**, **Tailwind CSS v4**, **shadcn/ui** / Radix UI, **React Router v7**, **TanStack Query v5**, **Zod**, **Lucide React**, **Sonner**, bundled `qrcode` & `jsqr` tanpa ketergantungan CDN eksternal) → output `dist/client/`.

---

## Persiapan Awal (Semua Platform)

1. Pastikan **Node.js 22.5+** terpasang (`node -v`).
2. Salin `.env.example` menjadi `.env.local` (skrip setup otomatis membuatkannya jika belum ada):
   - **Mode Lokal / LAN Offline (default):** `DB_DRIVER=sqlite`, `DATABASE_URL=file:./data/kesiswaan.db`, `SQLITE_SYNCHRONOUS=FULL`, `REDIS_ENABLED=false`.
   - **Mode Produksi (Supabase / PostgreSQL):** `DB_DRIVER=postgres`, `DATABASE_URL=<pooler :6543>`, `DIRECT_URL=<direct :5432>`, `DB_SSL=require`.
   - **Wajib diganti di produksi (*fail-closed*):** `ADMIN_PASS`, `DEVICE_KEY`, `SCHOOL_NAME`.

---

## Panduan Instalasi & Deployment per Platform

### 1. Termux (Android ARM64 — SQLite Lokal Tanpa Kompilasi Native)

Karena driver SQLite memakai built-in `node:sqlite`, Termux ARM64 **tidak memerlukan** `clang`, `python`, `node-gyp`, maupun binary eksternal `@libsql/android-arm64`.

```sh
pkg update -y && pkg install -y nodejs-lts git
cd ~/kesiswaan-smada
bash setup-termux.sh
```

Pastikan `node -v` menunjukkan **v22.5+**. Setelah setup & migrasi selesai, buka `http://localhost:3000` di browser HP.

### 2. Windows (x64 — Lokal / Server LAN Sekolah SQLite WAL)

**Cara 1 (1 Klik):**
1. Pasang [Node.js 22+ LTS](https://nodejs.org/).
2. Klik dua kali **`setup-windows.bat`**.

**Cara 2 (PowerShell Auto-Setup):**
```powershell
powershell -ExecutionPolicy Bypass -File .\setup-windows.ps1
# Atau mode otomatis tanpa menjalankan server langsung:
powershell -ExecutionPolicy Bypass -File .\setup-windows.ps1 -NoStart
```

**Cara 3 (Manual di PowerShell):**
```powershell
Copy-Item .env.example .env.local
npm.cmd install
npm.cmd --prefix frontend install
npm.cmd run db:migrate
npm.cmd run build
npm.cmd start
```

Buka `http://localhost:3000`. Untuk server LAN sekolah yang rentan mati listrik, pertahankan `SQLITE_SYNCHRONOUS=FULL`, gunakan UPS, dan jadwalkan backup rutin via `GET /api/backup`.

> **Menu Interaktif Setup (`setup-termux.sh` & `setup-windows.ps1`):** Kedua skrip menyediakan menu kontrol lengkap: mode development (`1`), build + migrasi + start produksi (`2`–`4`), typecheck & tests (`5`), edit `.env.local` (`6`), migrasi DB (`7`), GitHub auto-uploader (`8`–`9`), serta **`10) Arsipkan Project (.zip bersih)`** untuk membuat arsip portabel lintas OS (`kesiswaan-smada-v4.0-YYYYMMDD-HHMM.zip` ke Root / Folder yang sama / Custom folder) yang otomatis mengecualikan `node_modules/`, `dist/`, `data/` (`*.db*`), `.env.local`, `.git/`, dan `*.zip` sembari menjaga `.env.example` tetap disertakan.

### 3. Linux / VPS (Standalone Node.js + Reverse Proxy)

```sh
# 1. Instal dependensi root & frontend
npm install
npm --prefix frontend install

# 2. Konfigurasi environment (.env.local)
cp .env.example .env.local
nano .env.local
# Set NODE_ENV=production, ADMIN_PASS, DEVICE_KEY, DB_DRIVER (sqlite atau postgres)
# Set TRUST_PROXY=1 jika berjalan di belakang Nginx / Caddy / Cloudflare

# 3. Migrasi database, build produksi & jalankan server
npm run db:migrate
npm run build
npm start
```

Server berjalan di `PORT` (default `3000`) dan langsung melayani `/api/*` serta SPA `dist/client/`. Jalankan melalui `systemd` atau `pm2` di belakang reverse proxy HTTPS (wajib HTTPS agar fitur kamera QR scanner pada perangkat mobile dapat aktif).

### 4. Docker Compose (LAN Lokal Offline — PostgreSQL 17 + Optional Redis)

Siapkan `.env.local` dengan mengisi `POSTGRES_PASSWORD`, `ADMIN_PASS`, dan `DEVICE_KEY`, lalu jalankan:

```sh
# Mode standar: Aplikasi + PostgreSQL 17 (tanpa Redis)
docker compose up -d --build
docker compose exec kesiswaan-smada npx tsx scripts/migrate.ts

# Mode opsional: Aktifkan Redis cache lokal dengan Docker profile
docker compose --profile redis up -d --build
```

Verifikasi dengan `curl -i http://localhost:3000/api/health`.

### 5. Vercel Serverless + Supabase PostgreSQL (Produksi Cloud — Direkomendasikan)

Proyek ini memakai **8 dari 12** batas Serverless Functions Vercel Free (`api/_*` otomatis diabaikan Vercel).

1. Buat proyek di [Supabase](https://supabase.com/) dan catat dua connection string:
   - **Transaction Pooler (port `6543`)** → untuk `DATABASE_URL` (runtime Vercel).
   - **Direct Connection (port `5432`)** → untuk `DIRECT_URL` (migrasi CLI).
2. Jalankan migrasi SQL & **RLS Deny-All Lockdown** untuk seluruh 15 tabel:
   ```sh
   DB_DRIVER=postgres \
   DIRECT_URL="postgresql://postgres:<PASS>@db.<REF>.supabase.co:5432/postgres" \
   DATABASE_URL="postgresql://postgres.<REF>:<PASS>@aws-0-<REGION>.pooler.supabase.com:6543/postgres" \
   npm run db:migrate -- --supabase-rls
   ```
3. Import repository ke [Vercel](https://vercel.com/new) (`vercel.json` sudah mengatur `installCommand`, `buildCommand`, `outputDirectory: "dist/client"`, redirect legacy `.html`, dan security headers).
4. Isi Environment Variables di Vercel Project Settings:
   - `NODE_ENV=production`, `DB_DRIVER=postgres`
   - `DATABASE_URL` (Supabase **Transaction Pooler port `6543`**)
   - `DB_POOL_MAX=5`, `DB_SSL=require`, `REDIS_ENABLED=false`
   - `ADMIN_PASS`, `AUTH_SALT`, `DEVICE_KEY`, `SCHOOL_NAME`
   - *(Opsional bukti laporan)* `STORAGE_PROVIDER=supabase`, `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_STORAGE_BUCKET=report-evidences` (Private Bucket).
5. Deploy dan verifikasi `https://<domain-anda>/api/health`.

### 6. Netlify (Static Frontend + Functions Adapter)

Repository telah menyertakan `netlify.toml` dan `netlify/functions/api.ts` tanpa mengubah konfigurasi Vercel:
- **Fullstack di Netlify:** Hubungkan repo ke Netlify (`netlify.toml` otomatis membangun backend + `dist/client/` dan mengarahkan `/api/*` ke function adapter), lalu pasang Environment Variables yang sama seperti deployment PostgreSQL/Supabase.
- **Static Frontend Terpisah:** Jika frontend di-host di Netlify/Cloudflare Pages dan backend berada di domain terpisah, set build-time variable `VITE_API_BASE_URL=https://api.domain-anda.sch.id` di frontend dan daftarkan origin frontend pada `CORS_ORIGINS` di backend (tanpa wildcard `*`).

---

## Daftar Lengkap Environment Variables

Lihat template lengkap di [.env.example](.env.example).

| Kategori | Variabel | Default | Keterangan |
|---|---|---|---|
| **Database Utama** | `NODE_ENV` | `development` | `development` \| `production` \| `test` |
| | `DB_DRIVER` | `sqlite` (dev) / `postgres` (prod) | Driver SQL aktif: `sqlite` atau `postgres`. Alias lama `DB_PROVIDER` tetap dikenali. |
| | `DATABASE_URL` | `file:./data/kesiswaan.db` | URL koneksi runtime (`file:...`, `:memory:`, atau `postgresql://...` Pooler `:6543`). |
| | `DIRECT_URL` | *(kosong)* | Direct connection PostgreSQL (`:5432`) **khusus migrasi CLI** (`npm run db:migrate`). |
| | `DB_POOL_MAX` | `5` | Jumlah maksimum koneksi pool PostgreSQL (serverless maks `5`). |
| | `DB_IDLE_TIMEOUT` | `20` | Idle timeout koneksi pool PostgreSQL (detik). |
| | `DB_CONNECT_TIMEOUT` | `10` | Connect timeout PostgreSQL (detik). |
| | `DB_SSL` | *(otomatis)* | `require` \| `prefer` \| `verify-full` \| `disable` (default otomatis `require` untuk host remote, off untuk localhost/LAN). |
| | `SQLITE_SYNCHRONOUS` | `FULL` | `FULL` (tahan mati listrik, default) \| `NORMAL`. |
| | `POSTGRES_PASSWORD` | – | Password PostgreSQL khusus `docker-compose.yml`. |
| **Aplikasi & Frontend** | `SCHOOL_NAME` | `SMA Negeri 2 Pare` | Nama sekolah pada UI, arsip, dan backup. |
| | `ACADEMIC_YEAR` | *(otomatis WIB)* | Opsional override tahun ajaran (`YYYY/YYYY`, default otomatis Juli–Juni WIB). |
| | `TIMEZONE` | `Asia/Jakarta` | Zona waktu operasional (WIB UTC+7). |
| | `CORS_ORIGINS` | *(kosong)* | Allowlist exact origin dipisahkan koma (tanpa `*`) untuk frontend terpisah. |
| | `VITE_API_BASE_URL` | *(kosong)* | Build-time variable workspace `frontend/`; kosong = relative `/api` (same-origin). |
| **Keamanan & Auth** | `ADMIN_PASS` | *(wajib di prod)* | Password akun induk `root_admin` (`admin`). **Fail-closed di produksi.** |
| | `AUTH_SALT` | `smada-kesiswaan-v2` | Salt kompatibilitas legacy SHA-256 (password baru memakai `scrypt` + random salt). Jangan ubah setelah ada data lama. |
| | `DEVICE_KEY` | *(wajib di prod)* | Kunci `x-device-key` ESP32 (harus sama dengan firmware). **Fail-closed di produksi.** |
| | `DB_PREFIX` | `v2` | Prefix namespace legacy/cache (dipertahankan untuk kompatibilitas). |
| **Optional Redis Cache** | `REDIS_ENABLED` | `false` | Default `false` (`noopCache`). Set `true` untuk mengaktifkan akselerasi baca hot-path. |
| | `UPSTASH_REDIS_REST_URL` / `UPSTASH_REDIS_REST_TOKEN` | *(kosong)* | Prioritas #1 saat `REDIS_ENABLED=true` (cocok untuk Vercel/Netlify serverless). |
| | `REDIS_URL` | *(kosong)* | Prioritas #2 TCP Redis (`redis://...`, cocok untuk Docker/VPS/LAN). |
| | `REDIS_TIMEOUT_MS` | `1500` | Timeout fail-open operasi Redis (ms). |
| | `REDIS_CIRCUIT_BREAKER_MS` | `30000` | Durasi cooldown circuit breaker `OPEN` sebelum mencoba pemulihan (ms). |
| **Storage Bukti Laporan** | `STORAGE_PROVIDER` | `vercel` | `vercel` (Vercel Blob / fallback DataURL ≤ 1,5 MB) \| `supabase` \| `gdrive`. |
| | `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_STORAGE_BUCKET` | `report-evidences` | Server-only untuk Private Bucket Supabase Storage (jangan ekspos ke browser). |
| | `BLOB_READ_WRITE_TOKEN` | *(kosong)* | Token Vercel Blob (opsional saat `STORAGE_PROVIDER=vercel`). |
| | `GDRIVE_CLIENT_ID`, `GDRIVE_CLIENT_SECRET`, `GDRIVE_REFRESH_TOKEN`, `GDRIVE_FOLDER_ID` | *(kosong)* | Kredensial OAuth Google Drive (saat `STORAGE_PROVIDER=gdrive`). |
| | `ALLOWED_EVIDENCE_HOSTS` | *(kosong)* | Daftar tambahan hostname HTTPS yang dipercaya untuk tautan bukti (pisahkan koma). |
| **Rate Limit & Server** | `RL_LOGIN_USER_MAX` / `RL_LOGIN_IP_MAX` / `RL_REGISTER_IP_MAX` | `10` / `60` / `50` | Batas percobaan per 15 menit (default NAT-aware untuk WiFi sekolah). |
| | `PORT` | `3000` | Port server standalone (`server.ts` / `dist/server.js`). |
| | `MAX_POINTS` | `250` | Batas maksimum poin pelanggaran siswa. |
| | `MAX_BODY_MB` | `4.5` | Batas ukuran body HTTP server standalone. |
| | `TRUST_PROXY` | `0` | Set `1` hanya bila berjalan di belakang reverse proxy terpercaya agar pembacaan IP klien akurat. |

---

## Perintah Pengembang (`npm scripts`)

| Perintah | Fungsi |
|---|---|
| `npm run dev` | Mode development paralel (Backend `tsx watch server.ts` di `:3000` + Frontend Vite HMR di `:5173`) |
| `npm run dev:backend` | Menjalankan backend development saja (`tsx watch server.ts`) |
| `npm run dev:frontend` | Menjalankan Vite dev server di `frontend/` saja |
| `npm run db:generate` | Generate file migrasi SQL Drizzle Kit dari perubahan schema `api/_db/schema/*.ts` |
| `npm run db:migrate` | Menjalankan migrasi SQL versioned (`sqlite` / `postgres`; tambahkan `-- --supabase-rls` untuk menerapkan RLS lockdown Supabase) |
| `npm run db:push` | Sinkronisasi skema cepat via Drizzle Kit (**khusus development lokal**, jangan dipakai langsung di produksi) |
| `npm run typecheck` | Validasi strict TypeScript backend (`tsc --noEmit -p tsconfig.json`) |
| `npm run typecheck:frontend` | Validasi strict TypeScript frontend (`frontend/tsconfig.json`) |
| `npm run build:backend` | Kompilasi backend ke `dist/` (`dist/server.js`, `dist/api/*.js`, `dist/tests/*.js`) |
| `npm run build:frontend` | Build produksi frontend React + Vite ke `dist/client/` |
| `npm run build` | Build penuh backend & frontend (`build:backend && build:frontend`) |
| `npm start` | Menjalankan server produksi standalone (`node dist/server.js`) |
| `npm test` | Build otomatis (`pretest`) + menjalankan seluruh test suite offline (`node --test dist/tests`) |

---

## Dokumentasi Lanjutan

- **[DOCUMENTATION.md](DOCUMENTATION.md)** — Dokumentasi Teknis Lengkap: Kontrak API `/api/*` (Frozen), Protokol Hardware ESP32, Arsitektur Multi-Database SQL (PostgreSQL/Supabase & SQLite WAL), Mermaid ERD 15 Tabel, Kamus Data & Indeks, Migrasi SQL, Optional Redis Cache, Storage Bukti, Matriks Keamanan, serta Backup & Recovery.
- **[PROGRESS.md](PROGRESS.md)** — Status Rilis v4.0, Riwayat Evolusi (`v1.0 -> v2.x -> v3.0 -> v4.0`), Matriks Paritas Fitur Lengkap, Keputusan Arsitektur Kunci, Hasil Audit & Verifikasi Terbaru, Catatan UAT Lapangan, dan Panduan Handoff Tim/AI.
