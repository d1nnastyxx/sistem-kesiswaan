# DOKUMENTASI TEKNIS LENGKAP — Kesiswaan SMADA v4.0

> Dokumen referensi teknis resmi untuk **Tim Backend**, **Tim UI/Frontend**, **Tim Hardware ESP32**, dan **Tim Operasional/DevOps**.
> Mencakup seluruh **Kontrak API & Hardware ESP32 (FROZEN)**, **Arsitektur Multi-Database SQL (Drizzle ORM PostgreSQL/Supabase + SQLite WAL)**, **Mermaid ERD & Kamus Data 15 Tabel**, **Optional Redis Cache Layer**, **Multi-Provider Evidence Storage**, **Matriks Keamanan**, serta **Operasi Migrasi & Backup/Recovery**.
>
> Implementasi backend: **Node.js 22.5+, Strict TypeScript ESM (`NodeNext`)**, terkompilasi ke `dist/` untuk standalone/VPS/Termux/Docker, native `api/*.ts` untuk Vercel Serverless, dan adapter `netlify/functions/api.ts` untuk Netlify.
> Sumber kebenaran perilaku: `tests/**/*.test.ts` (`npm test` — 127 tests).

---

## Daftar Isi

- [BAGIAN I — KONTRAK API & HARDWARE ESP32 (FROZEN)](#bagian-i--kontrak-api--hardware-esp32-frozen)
  - [0. Konvensi Umum, RBAC, Error Baku, Rate Limit & Security Headers](#0-konvensi-umum)
  - [1. `/api/auth`](#1-apiauth)
  - [2. `/api/users`](#2-apiusers)
  - [3. `/api/attendance` (Termasuk Kontrak Tap ESP32)](#3-apiattendance)
  - [4. `/api/violations` (Termasuk Year Archive v1)](#4-apiviolations)
  - [5. `/api/reports` (Laporan Rahasia & Bukti)](#5-apireports-laporan-rahasia)
  - [6. `/api/device` (Termasuk Kontrak Sync & Heartbeat ESP32)](#6-apidevice)
  - [7. `/api/backup` (Snapshot v1 — Root Admin)](#7-apibackup--root_admin-saja-tercatat-di-audit-log)
  - [8. `/api/health`](#8-apihealth--publik)
- [BAGIAN II — ARSITEKTUR MULTI-DATABASE SQL (DRIZZLE ORM)](#bagian-ii--arsitektur-multi-database-sql-drizzle-orm)
  - [9. Overview & SQLite Driver Compatibility Gate](#9-overview--sqlite-driver-compatibility-gate)
  - [10. Diagram Arsitektur Sistem](#10-diagram-arsitektur-sistem)
  - [11. Entity-Relationship Diagram (Full 15 Tables)](#11-entity-relationship-diagram-full-15-tables)
  - [12. Kamus Tabel & Indeks (Seluruh 15 Tabel)](#12-kamus-tabel--indeks-seluruh-15-tabel)
  - [13. Integritas Data NISN (Leading Zeros Preservation)](#13-integritas-data-nisn-leading-zeros-preservation)
  - [14. Strategi Performa Operasional](#14-strategi-performa-1200-siswa--2400-taphari--120180-tapmenit--46-esp32)
  - [15. File Migrasi SQL & Operasi Migrasi Database](#15-file-migrasi-sql--operasi-migrasi-database)
- [BAGIAN III — OPTIONAL REDIS CACHE & MULTI-PROVIDER STORAGE](#bagian-iii--optional-redis-cache--multi-provider-storage)
  - [16. Arsitektur Optional Redis Cache Layer](#16-arsitektur-optional-redis-cache-layer)
  - [17. Storage Bukti Laporan Multi-Provider](#17-storage-bukti-laporan-multi-provider)
- [BAGIAN IV — MATRIKS KEAMANAN, BACKUP/RECOVERY & KONFIGURASI](#bagian-iv--matriks-keamanan-backuprecovery--konfigurasi)
  - [18. Matriks Keamanan Menyeluruh](#18-matriks-keamanan-menyeluruh)
  - [19. Backup & Disaster Recovery](#19-backup--disaster-recovery)
  - [20. Referensi Lengkap Variabel Lingkungan](#20-referensi-lengkap-variabel-lingkungan)

---

# BAGIAN I — KONTRAK API & HARDWARE ESP32 (FROZEN)

> Kontrak eksternal `/api/*`, kontrak hardware ESP32, serta versi skema `kesiswaan-smada/backup` (`version: 1`) dan `kesiswaan-smada/year-archive` (`version: 1`) bersifat **DIBEKUKAN (FROZEN)** agar 100% kompatibel dengan frontend React v4.0, firmware ESP32 existing, dan file arsip/backup sebelumnya.

### Menjalankan & Membangun Backend (TypeScript)
- `npm run typecheck` — validasi strict TypeScript (`strict: true`, `noUncheckedIndexedAccess: true`)
- `npm run build` — kompilasi backend ke `dist/` (`dist/server.js`, `dist/api/*.js`, `dist/tests/*.js`) dan frontend ke `dist/client/`
- `npm start` — menjalankan standalone server produksi (`node dist/server.js`)
- `npm run dev` — mode pengembangan paralel (Backend `tsx watch server.ts` + Frontend Vite HMR)
- `npm test` — build otomatis + menjalankan seluruh test suite via `node --test dist/tests`
- **Vercel Serverless:** mengeksekusi `api/*.ts` secara langsung tanpa membutuhkan `dist/server.js`.
- **Netlify Functions:** mengeksekusi adapter `netlify/functions/api.ts` yang memetakan `/api/*` ke handler yang sama.

---

## 0. Konvensi Umum

| Hal | Ketentuan |
|---|---|
| Base URL | `https://<domain>/api/<endpoint>` (Vercel/Netlify) atau `http://<host>:3000/api/<endpoint>` (`dist/server.js`) |
| Format | JSON UTF-8 (`Content-Type: application/json`), kecuali `GET /api/device?action=sync` (ESP32, `text/plain; charset=utf-8`) dan ekspor CSV absensi (`text/csv`) |
| Auth web | Header `x-auth-token: <token>` dari `POST /api/auth` (berlaku 24 jam, diverifikasi authoritative terhadap SQL `sessions` & revokasi staff) |
| Auth konfirmasi sensitif | Header `x-confirm-password: <password>` (untuk `GET /api/backup`) atau body `confirmPassword` (aksi staff/cleanup/restore) |
| Auth ESP32 | Header `x-device-key: <DEVICE_KEY>` |
| Zona waktu | Semua waktu bisnis dalam **WIB (UTC+7)**: `YYYY-MM-DD HH:MM:SS` |
| Ukuran body | auth/attendance/device/violations ≤ 16 KB · users ≤ 1 MB · reports ≤ 3 MB · backup ≤ 4,5 MB |
| Idempotensi | Field `txId` (string ≤ 64) pada aksi tulis yang bisa di-retry. `txId` sama dalam 24 jam → respons **identik dari SQL `idempotency_tx`**, tanpa efek ganda |

### 0.1 Peran (RBAC)

| Role | Deskripsi |
|---|---|
| `root_admin` | Akun induk (`admin` + `ADMIN_PASS`). Otomatis lolos semua cek yang mengizinkan `super_admin`. Satu-satunya yang boleh: kelola akun `super_admin`, WiFi ESP32, hapus log kritis, backup/restore |
| `super_admin` | Waka Kesiswaan. Kelola siswa, staff non-`super_admin`, ACC pelanggaran, laporan rahasia, reset tahun ajaran |
| `tatib` | Tim Tatib/UKS. Input pelanggaran (status `pending`), absensi manual, kelola siswa/undangan |
| `viewer` | Kepala Sekolah. Hanya baca absensi, pelanggaran, daftar siswa |
| `user` | Siswa/guru (login NISN + PIN). Hanya data milik sendiri |

### 0.2 Format Error Baku

Semua error JSON (status ≥ 400) memakai bentuk:

```json
{ "ok": false, "code": "VALIDATION_ERROR", "error": "Pesan untuk ditampilkan ke pengguna" }
```

`error` selalu string yang aman ditampilkan. Frontend yang membaca `data.error` tetap kompatibel; UI direkomendasikan bercabang berdasarkan `code`.

| HTTP | `code` | Arti |
|---|---|---|
| 400 | `VALIDATION_ERROR` | Input tidak valid / tipe file bukti tidak diizinkan / konten tidak aman |
| 400 | `INVALID_JSON` | Body bukan JSON valid |
| 400 | `INVALID_PAYLOAD` | Body bukan objek / terlalu dalam (> 12 tingkat) |
| 400 | `UNKNOWN_ACTION` | `action` tidak dikenal |
| 400 | `REWARD_NOT_ELIGIBLE` | Penghargaan kategori pembinaan (`N01–N03`) untuk poin ≤ 75 |
| 400 | `INVALID_BACKUP` | Struktur snapshot salah (+ field `details: string[]`) |
| 401 | `UNAUTHORIZED` | Token tidak ada / kedaluwarsa / sesi dicabut |
| 401 | `INVALID_CREDENTIALS` | Login gagal |
| 401 | `DEVICE_UNAUTHORIZED` | `x-device-key` salah pada heartbeat |
| 403 | `FORBIDDEN` | Role tidak diizinkan |
| 403 | `ROOT_ONLY` | Aksi atas akun `super_admin` oleh non-root |
| 403 | `PASSWORD_CONFIRM_FAILED` | Konfirmasi password ulang salah |
| 403 | `INVITE_INVALID` / `INVITE_EXPIRED` / `INVITE_FULL` | Link pendaftaran tidak bisa dipakai |
| 404 | `NOT_FOUND` | Data/endpoint tidak ditemukan |
| 405 | `METHOD_NOT_ALLOWED` | Method HTTP salah |
| 409 | `CONFLICT` | NISN sudah terdaftar / antre |
| 409 | `UID_CONFLICT` | UID kartu sudah dipakai siswa lain |
| 409 | `ALREADY_REVIEWED` | Pelanggaran/laporan sudah diputuskan |
| 409 | `TX_IN_PROGRESS` | `txId` sama sedang diproses request lain (aman di-drop / retry) |
| 410 | `GONE` | Undangan kedaluwarsa / penuh (`GET ?invite=`) |
| 412 | `ARCHIVE_REQUIRED` | Reset tahun ajaran tanpa arsip valid |
| 413 | `PAYLOAD_TOO_LARGE` | Body melebihi batas |
| 429 | `RATE_LIMITED` | Terlalu banyak percobaan (header `Retry-After` detik) |
| 429 | `DAILY_LIMIT` | Batas laporan harian siswa |
| 500 | `INTERNAL_ERROR` | Kesalahan server (detail internal tidak dibocorkan) |
| 500 | `STORAGE_NOT_CONFIGURED` | Konfigurasi provider storage (`GDRIVE_*` / `SUPABASE_*`) belum lengkap |
| 502 | `UPSTREAM_ERROR` | Gagal menghubungi Google Drive / Vercel Blob / Supabase Storage |
| 503 | `DB_UNAVAILABLE` | Database tidak terjangkau (`/api/health`) |

### 0.3 Rate Limit (NAT-Aware WiFi Sekolah)

| Aksi | Batas Default (v4.0) | Kunci |
|---|---|---|
| `POST /api/auth` `login` | **10** gagal / 15 menit per username · **60** gagal / 15 menit per IP | `login:user:<id>` & `login:ip:<ip>` (env `RL_LOGIN_USER_MAX`, `RL_LOGIN_IP_MAX`). Login sukses mereset counter username |
| `POST /api/users` `self_register` | **50** percobaan / 15 menit per IP | `register:ip:<ip>` (env `RL_REGISTER_IP_MAX`) |
| `POST /api/reports` `submit` | `maxReportsPerDay` (default **3**) laporan / hari per siswa | `rep_limit:<nisn>:<YYYY-MM-DD>` (TTL 24 jam) |

> Catatan: Default per-IP dinaikkan (`60` login, `50` register) agar satu kelas (36+ siswa) di belakang satu IP NAT WiFi sekolah dapat login atau mendaftar serentak tanpa terkunci massal. Jika berjalan di belakang reverse proxy (Nginx/Cloudflare), aktifkan `TRUST_PROXY=1`.

### 0.4 Security Headers (Semua Respons)

- `X-Content-Type-Options: nosniff`
- `X-Frame-Options: DENY`
- `Referrer-Policy: strict-origin-when-cross-origin`
- `Permissions-Policy: camera=(self), microphone=(), geolocation=()`
- Seluruh `/api/*` juga menambahkan `Cache-Control: no-store`.

---

## 1. `/api/auth`

### `GET /api/auth` — profil sesi · semua role login
```json
{
  "user": { "id": "waka", "fullName": "Waka", "role": "super_admin", "token": "…" },
  "config": {
    "schoolName": "…",
    "lateLimit": "07:00",
    "checkoutStart": "14:00",
    "duplicateGapMin": 5,
    "latePoints": 10,
    "maxReportsPerDay": 3,
    "sanctions": [ "…" ]
  },
  "staff": [ { "username": "tatib1", "fullName": "…", "role": "tatib", "active": true } ],
  "auditLogs": [ { "time": "…", "actor": "…", "role": "…", "action": "CREATE_STAFF", "target": "…", "detail": "…" } ]
}
```
`staff` & `auditLogs` (maks 50 terbaru) hanya terisi untuk `root_admin`/`super_admin`.

### `POST /api/auth` (body `action`)

| `action` | Role | Body | Respons 200 |
|---|---|---|---|
| `login` (default) | publik | `{ identifier, secret }` — `admin` / username staff / NISN | `{ token, user: { id, fullName, role, kelas?, type? } }` |
| `logout` | publik | – (header `x-auth-token`) | `{ ok: true }` |
| `save_staff` | `super_admin`\* | `{ username, fullName, role: super_admin\|tatib\|viewer, password?, confirmPassword }` | `{ ok: true }` |
| `reset_staff_password` | `super_admin`\* | `{ username, newPassword, confirmPassword }` | `{ ok: true }` |
| `toggle_staff` | `super_admin`\* | `{ username, confirmPassword }` | `{ ok: true }` |
| `delete_staff` | `super_admin`\* | `{ username, confirmPassword }` | `{ ok: true }` |
| `save_config` | `super_admin` | `{ lateLimit?: "HH:MM", checkoutStart?: "HH:MM", duplicateGapMin?, latePoints?, maxReportsPerDay? }` | `{ ok: true, config }` |
| `clear_critical_log` | `root_admin` | `{ target: attendance\|violations\|reports\|audit_staff, date?: "YYYY-MM-DD", confirmPassword }` | `{ ok: true }` |

\* `confirmPassword` = password akun pemanggil sendiri (`root_admin`: `ADMIN_PASS`). Membuat/mengubah/menghapus/mereset akun `super_admin` oleh non-root → `403 ROOT_ONLY`. Reset password, perubahan role, penonaktifan, atau penghapusan staff secara instan menaikkan `token_version`, mencatat `revoked_at`, dan menghapus sesi SQL serta cache terkait. Semua aksi staff & cleanup tercatat di `audit_logs`.

---

## 2. `/api/users`

### `GET /api/users?invite=<CODE>` — publik
`{ code, kelas, remaining, expiresAt }` · Error `404 NOT_FOUND` (tidak valid/dicabut), `410 GONE` (kedaluwarsa/penuh).

### `GET /api/users`
- `user` → `{ me: { nisn, name, kelas, type, uid, points, sanction: { level, label } } }`
- `super_admin`/`tatib`/`viewer` → `{ members: [ { nisn, name, kelas, type, uid, points, sanction } ], pending: [ … tanpa pinHash ], invites: [ … ] }`

### `POST /api/users`

| `action` | Role | Body | Respons 200 |
|---|---|---|---|
| `self_register` | publik (rate limit) | `{ code, nisn: 10 digit, name ≥3, pin: 4–6 digit }` | `{ ok: true, message }` |
| `create_invite` | `super_admin`, `tatib` | `{ kelas, quota: 1–100, hours: 1–168 }` | `{ ok: true, invite }` |
| `revoke_invite` | `super_admin`, `tatib` | `{ code }` | `{ ok: true }` |
| `approve_pending` / `reject_pending` | `super_admin`, `tatib` | `{ nisn }` | `{ ok: true }` |
| `approve_all_pending` | `super_admin`, `tatib` | – | `{ ok: true, count }` |
| `save` (default) | `super_admin`, `tatib` | `{ nisn: 1–18 digit, name, kelas?, type?: siswa\|guru, uid?, pin?: 4–6 digit }` | `{ ok: true }` |
| `bulk_import` | `super_admin`, `tatib` | `{ rows: [ { nisn, name, kelas?, uid?, pin?, type? } ] }` (maks 2000) | `{ ok: true, imported, skipped: [ { nisn, reason } ] }` |
| `delete` | `super_admin`, `tatib` | `{ nisn }` | `{ ok: true }` |

Aturan data:
- **NISN selalu string** (`VARCHAR(18)`/`TEXT`); angka 0 di depan dipertahankan mutlak.
- Pemetaan UID kartu ditegakkan di SQL melalui partial unique index `idx_members_uid_unique (uid) WHERE uid IS NOT NULL` (dan direkonstruksi otomatis sebagai `rfid_map: { "<UID>": { "nisn": "..." } }` pada Backup v1).
- UID dinormalisasi `trim + UPPERCASE`. UID yang sudah dimiliki siswa lain → `409 UID_CONFLICT` (`save`) / masuk `skipped` (`bulk_import`).
- Import ulang **tidak** mereset poin maupun PIN yang sudah ada.
- `self_register` mengonsumsi kuota undangan secara atomik dalam transaksi SQL (`UPDATE invites SET used = used + 1 WHERE used < quota`).

---

## 3. `/api/attendance`

### `GET /api/attendance` + header `x-device-key` — jam server untuk ESP32 (FROZEN)
```json
{ "ok": true, "date": "2026-11-28", "time": "06:59:12" }
```

### `GET /api/attendance?date=YYYY-MM-DD&kelas=XII-A[&format=csv]`
- `super_admin`/`tatib`/`viewer` → `{ date, records: [ { nisn, name, kelas, status, checkIn, checkOut, lateMinutes, notes } ] }`; `status ∈ HADIR|TERLAMBAT|SAKIT|IZIN|ALFA|BELUM_TAP`. `format=csv` → file CSV dengan proteksi anti formula-injection (prefix `'` untuk sel yang diawali `=`, `+`, `-`, `@`, `\t`, `\r`).
- `user` → `{ date, history: [ record … maks 60 ] }` (dibaca langsung dari `attendance_records` via index `(nisn, date DESC)`).

### `POST /api/attendance` `action: "tap"` (default) — **KONTRAK ESP32 (FROZEN)**
Auth: `x-device-key` **atau** token `super_admin`/`tatib`.

Request:
```json
{ "action": "tap", "uid": "AABBCCDD", "deviceId": "ESP32-1", "txId": "esp1-1732760000-42", "offlineTime": "2026-11-28 07:12:05" }
```
(`nisn` boleh menggantikan `uid` untuk QR.) `offlineTime` opsional; bila format salah diabaikan dan memakai waktu server WIB.

Respons (selalu HTTP 200):

| `status` | Contoh | Makna |
|---|---|---|
| `OK` (`IN`) | `{ "status":"OK","type":"IN","name":"Ani","time":"07:12:05","late":true,"lateMinutes":12 }` | Absen masuk. Terlambat (> `lateLimit`) → +`latePoints` (default 10) otomatis, dibatasi 0–250 dalam transaksi ACID |
| `OK` (`OUT`) | `{ "status":"OK","type":"OUT","name":"Ani","time":"14:01:00" }` | Absen pulang (≥ `checkoutStart`) |
| `DUP` | `{ "status":"DUP","name":"Ani","message":"Tap duplikat diabaikan" }` | Tap ulang < `duplicateGapMin` (5 menit) |
| `DUP` | `{ …,"message":"Belum jam pulang (14:00)" }` | Tap ≥ 5 menit tapi sebelum jam pulang |
| `DUP` | `{ …,"message":"Sudah absen masuk & pulang" }` | Sudah lengkap masuk & pulang |
| `DUP` | `{ "status":"DUP","message":"Transaksi sedang diproses" }` | `txId` sama sedang diproses paralel |
| `UNKNOWN` | `{ "status":"UNKNOWN","uid":"FFFF9999" }` | Kartu belum terdaftar (dicatat di `unknown_uid_logs`) |
| `REG_CAPTURE` | `{ "status":"REG_CAPTURE","uid":"EEEE8888" }` | Admin sedang mode Scan Kartu; UID ditangkap di `pending_uid`, tidak dicatat absen |

**Retry ESP32:** kirim ulang dengan `txId` yang sama → respons identik dari `idempotency_tx`, tidak ada poin/record ganda. Buffer ESP32 boleh dihapus untuk semua status di atas.

### `POST /api/attendance` `action: "manual"` · `super_admin`, `tatib`
`{ nisn, status: HADIR|TERLAMBAT|SAKIT|IZIN|ALFA, date?, notes? }` → `{ ok: true, record }`

---

## 4. `/api/violations`

### `GET /api/violations`
- staff (`super_admin`, `tatib`, `viewer`) → `{ rules: [ { id, category, title, points } ], rewards: [ { id, group, title, points, minPoints } ], violations: [ … ], sanctions, maxPoints: 250 }`
- `user` → `{ violations: [ approved milik sendiri ], sanctions, maxPoints }`

### `GET /api/violations?export=archive` · `super_admin` — Arsip Tutup Tahun Ajaran (FROZEN v1)
```json
{
  "schema": "kesiswaan-smada/year-archive",
  "version": 1,
  "archiveId": "a1b2…",
  "schoolName": "…",
  "createdAt": "…",
  "createdBy": "…",
  "members": [ { "nisn": "0081234567", "name": "…", "kelas": "…", "points": 120, "uid": "…" } ],
  "violations": [ "…" ]
}
```
Menerbitkan tiket `archiveId` di `app_kv` (`year_archive_ticket:<id>`, berlaku 30 menit, sekali pakai). Tidak memuat hash PIN.

### `POST /api/violations`

| `action` | Role | Body | Respons 200 |
|---|---|---|---|
| `submit` | `super_admin` (langsung `approved`), `tatib` (`pending`) | `{ nisn, ruleTitle, points: 1–250, notes?, txId? }` | `{ ok: true, violation }` |
| `add_reward` | `super_admin` | `{ nisn, rewardId, notes?, txId? }` | `{ ok: true, nextPoints }` |
| `review` | `super_admin` | `{ id, decision: approved\|rejected }` | `{ ok: true }` |
| `reset_year` | `super_admin` | `{ archiveId }` | `{ ok: true, resetCount, archiveId }` |

Aturan poin:
- Total poin siswa **dibatasi 0–250** secara atomik di SQL pada semua jalur (`submit`, `review`, terlambat otomatis, laporan terverifikasi, `add_reward`).
- Reward grup *Pembinaan* (`N01–N03`, `minPoints: 76`) hanya untuk siswa dengan poin **> 75** → selain itu `400 REWARD_NOT_ELIGIBLE`.
- `review` dieksekusi kondisional (`WHERE id = $1 AND status = 'pending'`) satu transaksi dengan pembaruan poin agar tidak bisa di-ACC ganda → jika sudah diputuskan `409 ALREADY_REVIEWED`.
- `reset_year` tanpa tiket arsip valid → `412 ARCHIVE_REQUIRED`.

---

## 5. `/api/reports` (Laporan Rahasia)

### `GET /api/reports`
- `super_admin`/`root_admin` → `{ reports: [ semua, termasuk reporterId/reporterName & evidences[] ] }`
- `user` → `{ reports: [ milik sendiri, tanpa reporterId/reporterName ] }`

### `POST /api/reports`

| `action` | Role | Body | Respons 200 |
|---|---|---|---|
| `init_upload` | `user`, `tatib`, `super_admin` | `{ fileName, mimeType }` | `{ provider: "vercel" }` \| `{ provider: "supabase" }` \| `{ provider: "gdrive", uploadUrl }` |
| `upload_vercel` / `upload_supabase` | `user`, `tatib`, `super_admin` | `{ fileName, mimeType, dataUrl: "data:<mime>;base64,…" }` (≤ 1,5 MB untuk fallback inline DataURL) | `{ name, type, url }` |
| `submit` (default) | `user`, `tatib`, `super_admin` | `{ reportedNisn?, reportedName?, reportedKelas?, chronology ≥10, evidences?: [ {name,type,url} ≤5 ], txId? }` | `{ ok: true, reportId }` |
| `verify` | `super_admin` | `{ id, decision: valid\|rejected, points?: 0–250, ruleTitle?, reviewNote? }` | `{ ok: true, report }` |

Aturan:
- Siswa maks `maxReportsPerDay` (default 3) laporan/hari → `429 DAILY_LIMIT`.
- Semua lampiran bukti wajib lolos allowlist MIME, inspeksi magic-bytes/HTML-SVG spoofing, dan allowlist host HTTPS tanpa userinfo.

---

## 6. `/api/device`

### `GET /api/device?action=sync&deviceId=ESP32-1&ip=192.168.1.5&buf=3` + `x-device-key` — **KONTRAK ESP32 (FROZEN)**
Respons `Content-Type: text/plain; charset=utf-8`, satu entri per baris, pemisah nilai `\t`:
```text
EPOCH=1732760000
LATE=07:00
OUT=14:00
WP1=<ssid>	<pass>
WP2=<ssid>	<pass>
WP3=<ssid>	<pass>
WB1=<ssid>	<pass>
WB2=<ssid>	<pass>
WB3=<ssid>	<pass>
U=<UID>	<Nama maks 24 char>
```
Baris `WP1..WP3` / `WB1..WB3` hanya muncul bila SSID diisi. Juga memperbarui `last_seen`, `ip`, `buffer_count` alat pada tabel `devices`. Nilai `EPOCH` selalu dihitung segar per request meskipun bagian statis di-cache oleh Redis opsional.

### `GET /api/device` · `super_admin`
`{ devices: [ { deviceId, ip, bufferCount, lastUid, lastSeen } ], wifi: { p1_ssid, p1_pass, … }, unknownLogs: [ { uid, deviceId, time } ], regModeActive }` — seluruh nilai `*_pass` disamarkan (`********`) untuk non-root.

### `GET /api/device?action=poll_uid` · `super_admin`
`{ pending: { uid, deviceId, time } | null }` (membaca dan mengonsumsi `pending_uid` secara atomik).

### `POST /api/device`

| `action` | Auth | Body | Respons 200 |
|---|---|---|---|
| `heartbeat` | `x-device-key` | `{ deviceId, ip?, bufferCount?, lastUid? }` | `{ ok: true }` |
| `save_wifi` | `root_admin` | `{ p1_ssid, p1_pass, p2_ssid, p2_pass, p3_ssid?, p3_pass?, b1_ssid, b1_pass, b2_ssid, b2_pass, b3_ssid, b3_pass }` | `{ ok: true, wifi }` |
| `set_reg_mode` | `super_admin` | `{ enabled: boolean }` (TTL 2 menit) | `{ ok: true, enabled }` |
| `clear_unknown` | `super_admin` | – | `{ ok: true }` |

---

## 7. `/api/backup` · **root_admin saja** (tercatat di Audit Log)

### `GET /api/backup[?attFrom=YYYY-MM-DD&attTo=YYYY-MM-DD]` — **FROZEN Schema v1**
Header wajib: `x-auth-token`, `x-confirm-password: <ADMIN_PASS>`.

```json
{
  "schema": "kesiswaan-smada/backup",
  "version": 1,
  "appVersion": "4.0.0",
  "schoolName": "…",
  "createdAt": "2026-12-01 10:00:00",
  "createdBy": "Root Admin (Induk) (admin)",
  "scope": { "attFrom": null, "attTo": null },
  "counts": { "members": 1000, "staff": 5, "attendanceDays": 120, "violations": 800, "reports": 40 },
  "data": {
    "members": { "<nisn>": { "…" } },
    "pending_members": {},
    "staff": { "<username>": { "fullName": "…", "role": "…", "active": true, "passHash": "…" } },
    "invites": {},
    "devices": {},
    "rfid_map": { "<UID>": { "nisn": "…" } },
    "attendance": { "YYYY-MM-DD": { "<nisn>": { "…record" } } },
    "attendance_user": { "<nisn>": [ "…record" ] },
    "violations": [],
    "reports": [],
    "audit_staff": [],
    "unknown_logs": [],
    "config": {},
    "device_wifi": {}
  }
}
```
Data sementara (sesi, rate limit, `txId`, mode scan) **tidak** ikut. Snapshot berisi hash password & password WiFi → simpan di tempat aman. Untuk data absensi besar (> 4,5 MB batas Vercel) gunakan `attFrom`/`attTo` per rentang.

### `POST /api/backup`
```json
{ "snapshot": { "…hasil GET…" }, "mode": "replace", "confirmPassword": "…", "dryRun": false }
```
- `mode: "replace"` (default): hapus semua koleksi di atas lalu tulis snapshot dalam **satu transaksi SQL ACID**.
- `mode: "merge"`: timpa/upsert tanpa menghapus data lain (cocok untuk restore bertahap per rentang absensi).
- Struktur divalidasi **sebelum** menulis apa pun → `400 INVALID_BACKUP` + `details[]`.
- `dryRun: true` hanya memvalidasi tanpa menulis ke database.
- Pemetaan UID (`rfid_map` / `members.uid`) dibangun ulang otomatis dari `members[].uid`.

Respons:
```json
{ "ok": true, "mode": "replace", "restored": { "members": 1000, "staff": 5, "attendanceDays": 120, "violations": 800, "reports": 40 } }
```

---

## 8. `/api/health` · publik

`GET /api/health` (atau `HEAD`)
```json
{ "ok": true, "status": "ok", "dbLatencyMs": 12, "activeDevices": 2, "version": "4.0.0", "timestamp": "2026-12-01T03:00:00.000Z" }
```
- `status`: `ok` | `degraded` (latensi DB > 1500 ms) | `down` (HTTP 503, `code: DB_UNAVAILABLE`).
- `activeDevices`: jumlah perangkat ESP32 dengan sync/heartbeat ≤ 10 menit terakhir.
- Tidak memuat kredensial, URL database, maupun konfigurasi.

---

# BAGIAN II — ARSITEKTUR MULTI-DATABASE SQL (DRIZZLE ORM)

## 9. Overview & SQLite Driver Compatibility Gate

Kesiswaan SMADA v4.0 menggunakan arsitektur **Multi-Database SQL berbasis Drizzle ORM** dengan **Domain Repository Pattern**:

- **SQL sebagai satu-satunya sumber kebenaran (*Single Source of Truth*):** Seluruh data master, transaksi absensi, poin pelanggaran/penghargaan, laporan rahasia, sesi, idempotensi `txId`, dan *rate limit* disimpan pada database relasional SQL dengan transaksi ACID.
- **PostgreSQL sebagai database utama produksi:** Mendukung Supabase (termasuk Transaction Pooler port `6543` dengan `prepare: false`), PostgreSQL VPS, dan PostgreSQL 17 Docker melalui driver `drizzle-orm/postgres-js` + `postgres`.
- **SQLite sebagai database lokal, offline, dan pengujian:** Menggunakan modul built-in **`node:sqlite` (`DatabaseSync`)** yang dibungkus dengan **`drizzle-orm/sqlite-proxy`**. Keputusan ini dipilih setelah evaluasi kompatibilitas lintas platform (*SQLite Driver Compatibility Gate*):
  - **`better-sqlite3`**: Membutuhkan kompilasi native C++ (`node-gyp`), rawan gagal pada Termux Android ARM64 dan Node.js versi baru.
  - **`@libsql/client`**: Paket native `libsql` tidak menyediakan prebuilt binary `@libsql/android-arm64`, sehingga gagal untuk mode file lokal di Termux ARM64.
  - **`sql.js`**: Berjalan murni di RAM WASM tanpa WAL mode sejati, tanpa *locking* file konkuren, dan tanpa jaminan durabilitas mati listrik.
  - **`node:sqlite` + `drizzle-orm/sqlite-proxy`**: Terintegrasi langsung di Node.js 22.5+ tanpa *native addon* tambahan, bekerja identik di **Windows x64**, **Termux Android ARM64**, **Linux**, **macOS**, dan **Docker Alpine**, mendukung file persisten (`file:./data/kesiswaan.db`) maupun `:memory:`, serta mendukung WAL mode, `synchronous = FULL`, `busy_timeout = 5000`, dan `foreign_keys = ON` yang diverifikasi melalui pembacaan ulang (*read-back*) nilai `PRAGMA`.
- **Domain Repository Pattern:** Seluruh 8 API handler (`api/*.ts`) dan `api/_core.ts` **hanya** mengakses `dataStore` melalui 15 repositori domain eksplisit di `api/_db/repositories/`. Handler tidak mengetahui dialect SQL maupun driver yang aktif, dan tidak ada `executeRawQuery` terbuka untuk API handler.

---

## 10. Diagram Arsitektur Sistem

```mermaid
flowchart TB
  FE["React 19 Frontend (Vite 6 / PWA)"] --> API["Node.js API Handlers (api/*.ts)"]
  ESP["4-6 ESP32 Hardware Units (RFID/QR)"] --> API

  API --> CORE["Shared Core (api/_core.ts)"]
  API --> STORAGE["Evidence Storage (api/_storage/index.ts)"]
  CORE --> REPO["15 Domain Repositories (api/_db/repositories/)"]
  CORE --> CACHE["Optional Cache Interface (api/_cache/)"]

  REPO --> FACTORY["Database Factory (api/_db/factory.ts)"]
  FACTORY --> PGDRV["PostgreSQL Driver (drizzle-orm/postgres-js)"]
  FACTORY --> SQDRV["SQLite Driver (node:sqlite + drizzle-orm/sqlite-proxy)"]

  PGDRV --> PGDB[("PostgreSQL / Supabase Pooler :6543")]
  SQDRV --> SQDB[("SQLite Local File WAL / :memory:")]

  CACHE --> NOOP["Noop Cache (Default: REDIS_ENABLED=false)"]
  CACHE --> CB["Fail-Open Circuit Breaker (1500ms / 30s)"]
  CB --> UPSTASH[("Upstash REST Redis")]
  CB --> TCPREDIS[("TCP Redis (ioredis lazy)")]

  STORAGE --> VBLOB["Vercel Blob / Inline <= 1.5MB"]
  STORAGE --> SSTOR["Supabase Storage Private Bucket"]
  STORAGE --> GDRV["Google Drive API"]
```

---

## 11. Entity-Relationship Diagram (Full 15 Tables)

> **Catatan Relasi Foreign Key:**
> - **FK Enforced oleh Database:** `report_evidences.report_id -> reports.id (ON DELETE CASCADE)`.
> - **Relasi Logis (Non-FK Enforced secara sengaja):** `attendance_records.nisn`, `violations.nisn`, `reports.reported_nisn`, `pending_members.invite_code`, `sessions.user_id`, dan `unknown_uid_logs.device_id` tidak dikunci dengan FK agar catatan historis absensi/pelanggaran/laporan/log tetap utuh saat anggota dihapus atau arsip tahun ajaran dipulihkan dalam mode parsial (`merge`), serta untuk menjaga kompatibilitas penuh dengan kontrak Backup v1.

```mermaid
erDiagram
  members {
    varchar18 nisn PK
    varchar120 name
    varchar32 kelas
    varchar16 type
    varchar32 uid UK
    text pin_hash
    integer points
    varchar32 invite_code
    bigint registered_at
    bigint created_at
    bigint updated_at
  }

  pending_members {
    varchar18 nisn PK
    text name
    text kelas
    text type
    text uid
    text pin_hash
    integer points
    varchar32 invite_code
    bigint registered_at
  }

  staff {
    varchar40 username PK
    text full_name
    text role
    boolean active
    text pass_hash
    integer token_version
    bigint revoked_at
    bigint created_at
    bigint updated_at
  }

  invites {
    varchar32 code PK
    text kelas
    integer quota
    integer used
    boolean active
    bigint created_at_ms
    bigint expires_at
    text created_by
  }

  attendance_records {
    bigserial id PK
    varchar10 date UK
    varchar18 nisn UK
    varchar16 academic_year
    text name
    text kelas
    text status
    text check_in
    text check_out
    integer late_minutes
    text method
    text notes
    bigint updated_at
  }

  violations {
    varchar32 id PK
    text type
    varchar18 nisn
    varchar16 academic_year
    text name
    text kelas
    text rule_title
    integer points
    text notes
    text status
    text submitted_by
    text reviewed_by
    bigint reviewed_at
    bigint created_at
  }

  reports {
    varchar32 id PK
    text reporter_id
    text reporter_name
    text reporter_role
    varchar18 reported_nisn
    text reported_name
    text reported_kelas
    text chronology
    text status
    text review_note
    text reviewed_by
    bigint reviewed_at
    bigint created_at
  }

  report_evidences {
    bigserial id PK
    varchar32 report_id FK
    text name
    text mime_type
    text url
    text drive_id
    text storage_provider
    integer sort_order
  }

  devices {
    varchar32 device_id PK
    bigint last_seen
    text ip
    integer buffer_count
    text last_uid
  }

  unknown_uid_logs {
    bigserial id PK
    text uid
    varchar32 device_id
    bigint logged_at
  }

  audit_logs {
    bigserial id PK
    bigint logged_at
    text actor
    text role
    text action
    text target
    text detail
  }

  app_kv {
    varchar160 key PK
    text value
    text value_type
    bigint updated_at
    bigint expires_at
  }

  sessions {
    varchar128 token PK
    text user_id
    text full_name
    text role
    text kelas
    text member_type
    bigint iat
    integer token_version
    bigint expires_at
  }

  idempotency_tx {
    varchar64 tx_id PK
    text status
    text response_json
    bigint expires_at
  }

  rate_limits {
    varchar160 rl_key PK
    integer count
    bigint expires_at
  }

  reports ||--o{ report_evidences : "FK ON DELETE CASCADE"
  members ||..o{ attendance_records : "logical (nisn, non-FK)"
  members ||..o{ violations : "logical (nisn, non-FK)"
  members ||..o{ reports : "logical (reported_nisn, non-FK)"
  invites ||..o{ pending_members : "logical (invite_code, non-FK)"
  devices ||..o{ unknown_uid_logs : "logical (device_id, non-FK)"
```

---

## 12. Kamus Tabel & Indeks (Seluruh 15 Tabel)

### 12.1 `members`
- **Tujuan:** Data master siswa & guru; menggantikan hash Redis `members` dan `rfid_map`.
- **Kolom:** `nisn` (`VARCHAR(18)`/`TEXT` PK), `name` (`VARCHAR(120)`/`TEXT` NOT NULL), `kelas` (`VARCHAR(32)`/`TEXT` NOT NULL DEFAULT `''`), `type` (`VARCHAR(16)`/`TEXT` NOT NULL DEFAULT `'siswa'`), `uid` (`VARCHAR(32)`/`TEXT` NULL), `pin_hash` (`TEXT` NULL), `points` (`INTEGER` NOT NULL DEFAULT `0`), `invite_code` (`VARCHAR(32)`/`TEXT` NULL), `registered_at` (`BIGINT`/`INTEGER` NULL), `created_at` (`BIGINT`/`INTEGER` NOT NULL), `updated_at` (`BIGINT`/`INTEGER` NOT NULL).
- **Constraints:** `CHECK (points >= 0 AND points <= 250)`, `CHECK (type IN ('siswa', 'guru'))`.
- **Indexes:** Partial unique index `idx_members_uid_unique (uid) WHERE uid IS NOT NULL`, `idx_members_kelas (kelas)`.
- **Query Pattern:** Lookup cepat by `nisn` (login/profil), lookup by `uid` (tap ESP32), listing per `kelas`, atomic update poin (`LEAST`/`GREATEST` di PostgreSQL atau `MIN`/`MAX` di SQLite).
- **Retention:** Permanen (poin direset ke 0 saat tutup tahun ajaran setelah arsip diunduh).

### 12.2 `pending_members`
- **Tujuan:** Antrean pendaftaran mandiri siswa dari tautan undangan sebelum disetujui Waka Kesiswaan/Tatib.
- **Kolom:** `nisn` (`VARCHAR(18)`/`TEXT` PK), `name`, `kelas`, `type`, `uid` (NULL), `pin_hash` (NULL), `points` (DEFAULT `0`), `invite_code` (NULL), `registered_at` (NULL).
- **Constraints:** `CHECK (points >= 0 AND points <= 250)`, `CHECK (type IN ('siswa', 'guru'))`.
- **Indexes:** `idx_pending_members_invite (invite_code)`.
- **Query Pattern:** Insert atomik bersama konsumsi kuota invite; pindah atomik ke `members` saat approve.

### 12.3 `staff`
- **Tujuan:** Akun pengelola aplikasi (`super_admin`, `tatib`, `viewer`) beserta versi token untuk revokasi instan.
- **Kolom:** `username` (`VARCHAR(40)`/`TEXT` PK), `full_name`, `role`, `active` (`BOOLEAN`/`INTEGER` DEFAULT TRUE), `pass_hash` (`TEXT` NOT NULL), `token_version` (`INTEGER` DEFAULT `1`), `revoked_at` (`BIGINT`/`INTEGER` NULL), `created_at`, `updated_at`.
- **Constraints:** `CHECK (role IN ('super_admin', 'tatib', 'viewer'))`, `CHECK (token_version >= 1)`.
- **Query Pattern:** Lookup by `username` saat login dan verifikasi sesi (`token_version`, `active`, `revoked_at`).

### 12.4 `invites`
- **Tujuan:** Kode undangan pendaftaran mandiri per kelas dengan kuota dan masa berlaku.
- **Kolom:** `code` (`VARCHAR(32)`/`TEXT` PK), `kelas`, `quota` (`INTEGER`), `used` (`INTEGER` DEFAULT `0`), `active` (`BOOLEAN`/`INTEGER` DEFAULT TRUE), `created_at_ms` (`BIGINT`), `expires_at` (`BIGINT`), `created_by`.
- **Constraints:** `CHECK (quota >= 0)`, `CHECK (used >= 0)`, `CHECK (used <= quota)`.
- **Indexes:** `idx_invites_active_expires (active, expires_at)`.
- **Query Pattern:** Conditional atomic update `UPDATE invites SET used = used + 1 WHERE code = $1 AND active = TRUE AND expires_at > $2 AND used < quota RETURNING *`.

### 12.5 `attendance_records`
- **Tujuan:** **Single Source of Truth** untuk absensi harian, rekap kelas, riwayat Portal Siswa, check-in, dan check-out (menghilangkan duplikasi `att_user:<nisn>`).
- **Kolom:** `id` (`BIGSERIAL`/`INTEGER AUTOINCREMENT` PK), `date` (`VARCHAR(10)`/`TEXT`), `nisn` (`VARCHAR(18)`/`TEXT`), `academic_year` (`VARCHAR(16)`/`TEXT`), `name`, `kelas`, `status`, `check_in` (NULL), `check_out` (NULL), `late_minutes` (`INTEGER` DEFAULT `0`), `method`, `notes` (NULL), `updated_at` (`BIGINT`).
- **Constraints:** `UNIQUE (date, nisn)`, `CHECK (status IN ('HADIR','TERLAMBAT','SAKIT','IZIN','ALFA'))`, `CHECK (method IN ('RFID','QR','MANUAL'))`, `CHECK (late_minutes >= 0)`.
- **Indexes:** `uq_attendance_date_nisn (date, nisn)`, `idx_attendance_nisn_date (nisn, date DESC)`, `idx_attendance_year_date (academic_year, date)`.
- **Query Pattern:** Atomic `INSERT ... ON CONFLICT (date, nisn) DO NOTHING` saat tap masuk, atomic conditional `UPDATE ... WHERE check_out IS NULL OR check_out = ''` saat tap pulang, query rekap per `date`, query riwayat per `nisn ORDER BY date DESC`.

### 12.6 `violations`
- **Tujuan:** Catatan pelanggaran (positif poin) dan penghargaan/pembinaan (negatif poin), termasuk pelanggaran terlambat otomatis dan dari laporan terverifikasi.
- **Kolom:** `id` (`VARCHAR(32)` PK), `type`, `nisn` (`VARCHAR(18)`/`TEXT`), `academic_year` (`VARCHAR(16)`/`TEXT`), `name`, `kelas`, `rule_title`, `points`, `notes` (NULL), `status`, `submitted_by`, `reviewed_by` (NULL), `reviewed_at` (`BIGINT` NULL), `created_at` (`BIGINT`).
- **Constraints:** `CHECK (type IN ('violation','reward'))`, `CHECK (status IN ('pending','approved','rejected'))`.
- **Indexes:** `idx_violations_nisn_status (nisn, status)`, `idx_violations_status_created (status, created_at DESC)`, `idx_violations_academic_year (academic_year)`.
- **Query Pattern:** Conditional atomic review `WHERE id = $1 AND status = 'pending'` satu transaksi dengan update poin `members`.

### 12.7 `reports`
- **Tujuan:** Laporan rahasia pelanggaran (dilindungi RBAC: identitas pelapor disembunyikan dari siswa dan hanya dapat dilihat `super_admin` / `root_admin`).
- **Kolom:** `id` (`VARCHAR(32)` PK), `reporter_id`, `reporter_name`, `reporter_role`, `reported_nisn` (`VARCHAR(18)`/`TEXT` NULL), `reported_name` (NULL), `reported_kelas` (NULL), `chronology`, `status` (DEFAULT `'pending'`), `review_note` (NULL), `reviewed_by` (NULL), `reviewed_at` (`BIGINT` NULL), `created_at` (`BIGINT`).
- **Constraints:** `CHECK (status IN ('pending','valid','rejected'))`.
- **Indexes:** `idx_reports_reporter_created (reporter_id, created_at DESC)`, `idx_reports_status_created (status, created_at DESC)`.

### 12.8 `report_evidences`
- **Tujuan:** Lampiran bukti (foto/video/audio/PDF/dokumen) milik laporan rahasia.
- **Kolom:** `id` (`BIGSERIAL`/`INTEGER AUTOINCREMENT` PK), `report_id` (`VARCHAR(32)` FK -> `reports(id) ON DELETE CASCADE`), `name`, `mime_type`, `url`, `drive_id` (NULL), `storage_provider`, `sort_order` (DEFAULT `0`).
- **Constraints:** Foreign Key `ON DELETE CASCADE`, `CHECK (storage_provider IN ('vercel','supabase','gdrive','inline'))`.
- **Indexes:** `idx_report_evidences_report (report_id, sort_order)`.

### 12.9 `devices`
- **Tujuan:** Status perangkat ESP32 di gerbang sekolah (`last_seen`, IP, jumlah buffer offline, UID terakhir).
- **Kolom:** `device_id` (`VARCHAR(32)` PK), `last_seen` (`BIGINT` NULL), `ip` (NULL), `buffer_count` (`INTEGER` DEFAULT `0`), `last_uid` (NULL).
- **Query Pattern:** Upsert pada `GET /api/device?action=sync` dan `POST /api/device` (`heartbeat`), serta pembacaan active window 10 menit oleh `GET /api/health`.

### 12.10 `unknown_uid_logs`
- **Tujuan:** Log kartu RFID tidak terdaftar yang di-tap pada reader ESP32.
- **Kolom:** `id` (PK auto-increment), `uid`, `device_id` (NULL), `logged_at` (`BIGINT`).
- **Indexes:** `idx_unknown_uid_logged (logged_at DESC)`.

### 12.11 `audit_logs`
- **Tujuan:** Jejak audit aksi sensitif (manajemen staff, perubahan konfigurasi/WiFi, ekspor arsip, reset tahun ajaran, backup/restore, penghapusan log kritis).
- **Kolom:** `id` (PK auto-increment), `logged_at` (`BIGINT`), `actor`, `role`, `action`, `target` (NULL), `detail` (NULL).
- **Indexes:** `idx_audit_logged_at (logged_at DESC)`, `idx_audit_actor (actor, logged_at DESC)`.

### 12.12 `app_kv`
- **Tujuan:** Penyimpanan terstruktur key-value untuk konfigurasi dan state sementara bertipe (`config`, `device_wifi`, `reg_mode`, `pending_uid`, `year_archive_ticket:*`, `revoked_staff:*`).
- **Kolom:** `key` (`VARCHAR(160)` PK), `value` (`TEXT`), `value_type` (`TEXT`), `updated_at` (`BIGINT`), `expires_at` (`BIGINT` NULL).
- **Constraints:** `CHECK (value_type IN ('json','string','number','boolean'))`.
- **Indexes:** `idx_app_kv_expires (expires_at)`.
- **Retention/TTL:** Baris dengan `expires_at IS NOT NULL` otomatis disaring saat baca (`expires_at > now`) dan dibersihkan oleh *opportunistic TTL cleanup*.

### 12.13 `sessions`
- **Tujuan:** Penyimpanan sesi autentikasi (`x-auth-token`) secara authoritative di SQL.
- **Kolom:** `token` (`VARCHAR(128)` PK), `user_id`, `full_name`, `role`, `kelas` (NULL), `member_type` (NULL), `iat` (`BIGINT`), `token_version` (`INTEGER` DEFAULT `0`), `expires_at` (`BIGINT`).
- **Indexes:** `idx_sessions_expires (expires_at)`, `idx_sessions_user (user_id)`.
- **Retention/TTL:** Default 24 jam (`86400s`), dibersihkan otomatis saat logout, revokasi staff, atau *opportunistic TTL cleanup*.

### 12.14 `idempotency_tx`
- **Tujuan:** Proteksi anti-duplikasi transaksi (`txId`) untuk retry offline ESP32 dan antrean offline frontend.
- **Kolom:** `tx_id` (`VARCHAR(64)` PK), `status` (`pending` | `done`), `response_json` (`TEXT` NULL), `expires_at` (`BIGINT`).
- **Constraints:** `CHECK (status IN ('pending','done'))`.
- **Indexes:** `idx_idempotency_expires (expires_at)`.
- **Retention/TTL:** `pending` 60 detik; `done` 24 jam (`86400s`).

### 12.15 `rate_limits`
- **Tujuan:** Penghitung *rate limit* authoritative (login per user/IP, self-register per IP, batas laporan harian siswa `rep_limit:*`).
- **Kolom:** `rl_key` (`VARCHAR(160)` PK), `count` (`INTEGER`), `expires_at` (`BIGINT`).
- **Constraints:** `CHECK (count >= 0)`.
- **Indexes:** `idx_rate_limits_expires (expires_at)`.
- **Retention/TTL:** Sesuai window (15 menit untuk login/register; 24 jam untuk `rep_limit:*`).

---

## 13. Integritas Data NISN (*Leading Zeros Preservation*)

NISN siswa di Indonesia sering diawali angka nol, misalnya:

```text
0081234567
0000000123
```

Jika disimpan sebagai `INTEGER` atau `BIGINT`, database dan JavaScript akan menghilangkan angka nol di depan (`0081234567` rusak menjadi `81234567` dan `0000000123` rusak menjadi `123`), yang mengakibatkan kegagalan login siswa, pencarian data, dan sinkronisasi kartu RFID.

**Kebijakan wajib di Kesiswaan SMADA v4.0:**
1. Seluruh kolom `nisn` dan `reported_nisn` menggunakan tipe **`VARCHAR(18)`** (PostgreSQL) dan **`TEXT`** (SQLite) — tipe numerik (`INT`/`BIGINT`) **dilarang keras**.
2. Validasi ketat sebelum masuk repositori: regex `^\d{1,18}$` bertipe `string`.
3. Seluruh serialisasi JSON, Backup v1, Year Archive v1, CSV import, dan CSV export mempertahankan NISN sebagai string utuh.

---

## 14. Strategi Performa (1.200 Siswa · 2.400 Tap/Hari · 120–180 Tap/Menit · 4–6 ESP32)

- **Composite & Partial Indexes:**
  - `idx_members_uid_unique (uid) WHERE uid IS NOT NULL` mempercepat lookup tap RFID dalam `O(log N)` tanpa memindai baris tanpa kartu.
  - `uq_attendance_date_nisn (date, nisn)` sekaligus berfungsi sebagai proteksi anti-duplikasi tap paralel dan mempercepat pencarian absensi harian.
  - `idx_attendance_nisn_date (nisn, date DESC)` membuat riwayat Portal Siswa dibaca langsung dari satu tabel tanpa tabel duplikat.
  - `idx_attendance_year_date (academic_year, date)` dan `idx_violations_academic_year (academic_year)` mempercepat agregasi laporan per tahun ajaran.
- **Atomic Upsert & Conditional Updates:** Menghilangkan pola *read-then-write* yang rentan konflik dan memangkas jumlah *round-trip* SQL per tap.
- **PostgreSQL Connection Pooling (Serverless):**
  - `prepare: false` wajib aktif untuk kompatibilitas penuh dengan Supabase Transaction Pooler (PgBouncer port `6543`).
  - `DB_POOL_MAX` dibatasi kecil (default & maksimum `5` pada lingkungan serverless Vercel/Netlify) agar *fan-out* antar lambda tidak menghabiskan slot koneksi PostgreSQL.
  - `DIRECT_URL` hanya digunakan untuk operasi migrasi CLI, tidak pernah dipakai oleh runtime request.
- **SQLite WAL & Concurrency (Lokal LAN Sekolah):**
  - Mode `PRAGMA journal_mode = WAL` memungkinkan pembacaan (rekap admin/dashboard) berjalan bersamaan tanpa memblokir penulisan tap dari 4–6 ESP32.
  - `PRAGMA busy_timeout = 5000` mencegah error `SQLITE_BUSY` saat *burst* 120–180 tap/menit.
  - `AsyncLocalStorage` + FIFO async transaction queue pada driver SQLite memastikan transaksi `BEGIN IMMEDIATE` paralel dalam satu proses Node.js tidak saling menabrak.
- **Catatan Pengukuran:** Arsitektur ini didesain secara struktural untuk beban puncak sekolah (~3 tap/detik), namun angka latensi aktual sangat bergantung pada spesifikasi mesin/region jaringan sehingga disarankan tetap melakukan uji beban lokal sebelum *rollout* penuh.

---

## 15. File Migrasi SQL & Operasi Migrasi Database

### Daftar File Migrasi SQL Versioned

| File | Dialect | Fungsi |
|---|---|---|
| `drizzle/0000_initial_schema.sql` | PostgreSQL | Pembuatan seluruh 15 tabel relasional PostgreSQL |
| `drizzle/0001_indexes.sql` | PostgreSQL | Pembuatan seluruh partial unique index & composite performance indexes |
| `drizzle/0002_constraints.sql` | PostgreSQL | Penegakan CHECK constraints (poin 0–250, status/role/type enum, kuota invite) |
| `drizzle/supabase_rls_lockdown.sql` | PostgreSQL / Supabase | Mengaktifkan Row Level Security (RLS) deny-all pada seluruh 15 tabel + `REVOKE ALL FROM anon, authenticated, PUBLIC` |
| `drizzle/sqlite/0000_initial_schema.sql` | SQLite | Skema penuh 15 tabel, CHECK constraints, FK `ON DELETE CASCADE`, dan seluruh indexes dengan paritas penuh terhadap PostgreSQL |

### Perintah Operasi Migrasi

| Perintah | Kegunaan | Lingkungan |
|---|---|---|
| `npm run db:generate` | Menghasilkan migrasi SQL Drizzle Kit dari perubahan schema `api/_db/schema/*.ts` | Development |
| `npm run db:migrate` | Menjalankan file migrasi SQL versioned secara idempotent dan mencatatnya di `_kesiswaan_migrations` | Development & **Production** |
| `npm run db:migrate -- --supabase-rls` | Menjalankan migrasi PostgreSQL + menerapkan `drizzle/supabase_rls_lockdown.sql` | **Production Supabase** |
| `npm run db:push` | Sinkronisasi skema cepat tanpa file migrasi (`drizzle-kit push`) | **Khusus Development lokal saja** — dilarang dipakai untuk produksi tanpa review migrasi |

Verifikasi role runtime & RLS pada SQL Editor Supabase pasca-migrasi:
```sql
SELECT current_user, rolbypassrls FROM pg_roles WHERE rolname = current_user;
SELECT tablename, rowsecurity FROM pg_tables WHERE schemaname = 'public' ORDER BY tablename;
```
Pastikan seluruh 15 tabel memiliki `rowsecurity = true` dan role koneksi backend adalah pemilik tabel (`postgres`) atau role server dengan `BYPASSRLS` (bukan `anon`/`authenticated`).

---

# BAGIAN III — OPTIONAL REDIS CACHE & MULTI-PROVIDER STORAGE

## 16. Arsitektur Optional Redis Cache Layer

Redis tidak lagi menjadi database utama. Secara default `REDIS_ENABLED=false` menggunakan `noopCache` tanpa memuat paket Redis apa pun.

| Mode | Environment Variables | Perilaku |
|---|---|---|
| **Disabled (Default)** | `REDIS_ENABLED=false` | Menggunakan `noopCache`; tidak ada paket Redis yang dimuat saat runtime. |
| **Upstash REST** | `REDIS_ENABLED=true`, `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN` | Prioritas #1, cocok untuk Vercel/Netlify serverless. Lazy import `@upstash/redis`. |
| **TCP Redis** | `REDIS_ENABLED=true`, `REDIS_URL=redis://...` | Prioritas #2 jika Upstash tidak diisi, cocok untuk Docker/VPS/LAN. Lazy import `ioredis`. |
| **Fail-Open Circuit Breaker** | `REDIS_TIMEOUT_MS=1500`, `REDIS_CIRCUIT_BREAKER_MS=30000` | Jika Redis lambat/error, circuit breaker berpindah `CLOSED` → `OPEN` selama 30 detik; seluruh request dilayani langsung oleh SQL tanpa HTTP 500, lalu otomatis mencoba pemulihan (`HALF_OPEN` → `CLOSED`). |

- **Hot Paths yang Di-cache:** `config` (60s), `rfid_uid:<uid>` (300s), `device_sync_payload` (60s; `EPOCH` selalu dihitung segar), `sess:<token>` (300s; revokasi staff tetap diverifikasi secara authoritative), `revoked_staff:<username>` (86400s).
- **Data Transaksional:** Tap absensi, konsumsi kuota invite, review pelanggaran, verifikasi laporan, backup restore, idempotensi `txId`, dan saldo poin **tidak pernah** mengandalkan Redis sebagai sumber kebenaran.

---

## 17. Storage Bukti Laporan Multi-Provider

Diimplementasikan di `api/_storage/index.ts` dan `api/reports.ts`:

| Provider (`STORAGE_PROVIDER`) | Mekanisme | Batasan & Keamanan |
|---|---|---|
| **`vercel`** (default) | Upload server-side ke Vercel Blob (`BLOB_READ_WRITE_TOKEN`) atau fallback inline Base64 DataURL jika token tidak diset | Fallback inline DataURL dibatasi ≤ 1,5 MB. |
| **`supabase`** | Upload server-side via REST API menggunakan `SUPABASE_SERVICE_ROLE_KEY` ke **Private Bucket** (`SUPABASE_STORAGE_BUCKET`, default `report-evidences`), lalu mengembalikan **Signed URL** berbatas waktu | Kredensial service role hanya di server (tidak pernah diekspos ke browser). |
| **`gdrive`** | `init_upload` membuat sesi **resumable upload** Google Drive OAuth2 menggunakan `GDRIVE_*` dan mengembalikan `uploadUrl` | Timeout upstream terkontrol (`UPSTREAM_TIMEOUT_MS`). |

**Perlindungan Keamanan Lampiran Bukti:**
- **Allowlist MIME ketat:** Hanya mengizinkan foto (`image/jpeg`, `image/png`, `image/webp`, `image/gif`), video (`video/mp4`, `video/webm`, `video/quicktime`), audio (`audio/mpeg`, `audio/mp4`, `audio/ogg`, `audio/wav`, `audio/webm`), PDF (`application/pdf`), dan dokumen Word (`.doc`/`.docx`). `text/html`, `image/svg+xml`, dan tipe executable ditolak keras.
- **Inspeksi konten aktual (magic bytes / payload scan):** Menolak file yang menyamar dengan ekstensi/MIME aman tetapi berisi markup `<html`, `<svg`, `<script`, atau payload berbahaya.
- **Validasi URL HTTPS:** Hanya mengizinkan host yang dipercaya (Vercel Blob, Supabase Storage, Google Drive, atau `ALLOWED_EVIDENCE_HOSTS`), wajib `https://`, dan melarang userinfo (`user:pass@host`) untuk mencegah SSRF/open redirect/XSS.

---

# BAGIAN IV — MATRIKS KEAMANAN, BACKUP/RECOVERY & KONFIGURASI

## 18. Matriks Keamanan Menyeluruh

| Ancaman (Threat) | Pertahanan (Defense) | Titik Penegakan (Enforcement) |
|---|---|---|
| **SQL Injection** | Drizzle parameterized queries + allowlist kolom sort + validasi input ketat + tanpa raw query terbuka untuk API handler | `api/_db/repositories/*` & `api/_db/validation.ts` |
| **Akses Database Publik** | Row Level Security (RLS) deny-all pada seluruh 15 tabel + `REVOKE ALL FROM anon, authenticated, PUBLIC` | Supabase (`drizzle/supabase_rls_lockdown.sql`) |
| **Kredensial Lemah / Bocor** | Fail-closed di produksi (`ADMIN_PASS`, `DEVICE_KEY` wajib), secret khusus server, `/api/health` bersih dari kredensial/URL DB | Environment, `api/_core.ts`, `api/health.ts` |
| **Cracking Password / PIN** | Hashing `scrypt` (`N=16384, r=8, p=1`) + random 16-byte salt per pengguna; backward-compatible lazy rehash dari SHA-256 lama saat login | `api/_core.ts` (`hashSecret`, `verifySecret`, `needsRehash`) |
| **Session Theft / Revokasi Tertunda** | Opaque token 24-byte + `token_version` + `revoked_at` + penghapusan sesi SQL & cache seketika saat staff dinonaktifkan/dihapus/reset/ubah role | `api/_core.ts`, `api/auth.ts`, `sessions` |
| **Transaksi Ganda / Replay** | `idempotency_tx` + `INSERT ... ON CONFLICT DO NOTHING` + `runIdempotent` (24 jam) | SQL (`idempotency.ts`) |
| **Invite Quota Race** | Conditional `UPDATE invites SET used = used + 1 WHERE used < quota` dalam transaksi SQL ACID | Transaction (`invites.ts`, `api/users.ts`) |
| **Lost Points Update** | Atomic SQL `LEAST(250, GREATEST(0, points + delta))` / `MIN(250, MAX(0, ...))` dalam transaksi | Transaction (`members.ts`, `violations.ts`) |
| **Evidence Spoofing / XSS** | Allowlist MIME ketat + inspeksi konten bytes (tolak HTML/SVG tersamar) + allowlist host HTTPS tanpa userinfo | `api/_storage/index.ts`, `api/reports.ts`, `ReportsTab.tsx` |
| **CSV Formula Injection** | Prefix single quote `'` untuk karakter awal `= + - @ \t \r` | `api/attendance.ts` |
| **Prototype Pollution** | Rekursif `scrub()` membuang `__proto__`, `constructor`, `prototype` + batas kedalaman JSON 12 | `api/_core.ts` |
| **Rate-Limit Bypass & WiFi NAT Lockout** | SQL authoritative atomic upsert counter (`rate_limits`) dengan ambang batas NAT-aware (`RL_LOGIN_IP_MAX=60`, `RL_REGISTER_IP_MAX=50`) | `api/_db/repositories/rate-limits.ts`, `api/auth.ts`, `api/users.ts` |
| **Path Traversal & Static Leakage** | Normalisasi path, penolakan segmen `..` (`404`), pembatasan method GET/HEAD (`405`), dan Service Worker yang melewati `/api/*` | `server.ts`, `frontend/public/sw.js` |

---

## 19. Backup & Disaster Recovery

1. **Backup Aplikasi v1 (`GET /api/backup` & `POST /api/backup`):**
   - Mempertahankan skema penuh `kesiswaan-smada/backup` `version: 1` (khusus `root_admin` + `x-confirm-password`).
   - Mode `dryRun: true` memvalidasi seluruh struktur snapshot tanpa menyentuh database.
   - Mode `replace` dan `merge` dijalankan di dalam **satu transaksi SQL ACID penuh** — kegagalan pada satu baris atau error di tengah penulisan otomatis memicu `ROLLBACK` total.
   - Invalidasi cache Redis hanya dieksekusi setelah transaksi SQL selesai commit.
2. **Backup File SQLite (LAN Offline):**
   - Karena SQLite berjalan dalam mode WAL (`kesiswaan.db`, `kesiswaan.db-wal`, `kesiswaan.db-shm`), hentikan server terlebih dahulu atau jalankan `PRAGMA wal_checkpoint(TRUNCATE);` sebelum menyalin file `data/kesiswaan.db` secara langsung.
3. **Backup PostgreSQL (`pg_dump`):**
   ```sh
   pg_dump "$DIRECT_URL" --format=custom --no-owner --no-acl -f backup-smada-$(date +%F).dump
   ```
4. **Verifikasi Pemulihan:**
   - Uji hasil backup secara berkala pada database uji terisolasi (atau `dryRun: true` untuk snapshot JSON) dan pastikan jumlah `members`, `attendance_records`, `violations`, serta keutuhan NISN berawalan nol tetap sesuai.

---

## 20. Referensi Lengkap Variabel Lingkungan

| Variabel | Default | Keterangan |
|---|---|---|
| `NODE_ENV` | `development` | `development` \| `production` \| `test` |
| `DB_DRIVER` | `sqlite` (dev) / `postgres` (prod) | Driver SQL aktif (`sqlite` \| `postgres`). Alias legacy `DB_PROVIDER` tetap dikenali |
| `DATABASE_URL` | `file:./data/kesiswaan.db` | Connection string runtime (`file:...`, `:memory:`, atau PostgreSQL Pooler `:6543`) |
| `DIRECT_URL` | – | Direct connection PostgreSQL (`:5432`) khusus CLI migrasi |
| `DB_POOL_MAX` / `DB_IDLE_TIMEOUT` / `DB_CONNECT_TIMEOUT` | `5` / `20` / `10` | Parameter connection pool PostgreSQL |
| `DB_SSL` | *(otomatis)* | `require` \| `prefer` \| `verify-full` \| `disable` |
| `SQLITE_SYNCHRONOUS` | `FULL` | Durabilitas SQLite (`FULL` tahan mati listrik \| `NORMAL`) |
| `DB_PREFIX` | `v2` | Prefix namespace kompatibilitas |
| `ADMIN_PASS` | *(wajib di prod)* | Password `root_admin` (`admin`) — **wajib diganti** |
| `AUTH_SALT` | `smada-kesiswaan-v2` | Salt kompatibilitas legacy SHA-256 (jangan ubah setelah ada data) |
| `DEVICE_KEY` | *(wajib di prod)* | Kunci `x-device-key` ESP32 — **wajib diganti**; harus sama dengan firmware |
| `SCHOOL_NAME` | `SMA Negeri 2 Pare` | Nama sekolah |
| `ACADEMIC_YEAR` / `TIMEZONE` | *(otomatis WIB)* / `Asia/Jakarta` | Tahun ajaran (`YYYY/YYYY`) & zona waktu |
| `MAX_POINTS` | `250` | Batas maksimum poin siswa |
| `REDIS_ENABLED` | `false` | Optional Redis Cache (`false` = `noopCache`) |
| `UPSTASH_REDIS_REST_URL` / `UPSTASH_REDIS_REST_TOKEN` | – | Endpoint & token Upstash REST Redis (prioritas #1 jika `REDIS_ENABLED=true`) |
| `REDIS_URL` | – | URL TCP Redis (prioritas #2 jika `REDIS_ENABLED=true`) |
| `REDIS_TIMEOUT_MS` / `REDIS_CIRCUIT_BREAKER_MS` | `1500` / `30000` | Parameter fail-open circuit breaker Redis |
| `STORAGE_PROVIDER` | `vercel` | `vercel` \| `supabase` \| `gdrive` |
| `SUPABASE_URL` / `SUPABASE_SERVICE_ROLE_KEY` / `SUPABASE_STORAGE_BUCKET` | `report-evidences` | Konfigurasi Private Bucket Supabase Storage (server-only) |
| `BLOB_READ_WRITE_TOKEN` | – | Token Vercel Blob (opsional) |
| `GDRIVE_CLIENT_ID` / `GDRIVE_CLIENT_SECRET` / `GDRIVE_REFRESH_TOKEN` / `GDRIVE_FOLDER_ID` | – | Kredensial Google Drive API |
| `ALLOWED_EVIDENCE_HOSTS` | – | Allowlist host HTTPS tambahan untuk bukti laporan |
| `RL_LOGIN_USER_MAX` / `RL_LOGIN_IP_MAX` / `RL_REGISTER_IP_MAX` | `10` / `60` / `50` | Rate limit percobaan per 15 menit |
| `CORS_ORIGINS` / `VITE_API_BASE_URL` | – | Dukungan static hosting frontend terpisah |
| `PORT` / `MAX_BODY_MB` / `TRUST_PROXY` | `3000` / `4.5` / `0` | Konfigurasi standalone server (`server.ts`) |
| `POSTGRES_PASSWORD` | – | Password PostgreSQL untuk `docker-compose.yml` |
