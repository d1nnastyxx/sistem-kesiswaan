# API CONTRACT — Kesiswaan SMADA v2.4 (FROZEN)

> Dokumen resmi untuk **Tim UI/Layout** dan **Tim Hardware ESP32**.
> Kontrak ini **dibekukan**: perubahan breaking wajib menaikkan versi mayor & disepakati semua tim.
> Implementasi backend: **Strict TypeScript ESM (`NodeNext`)**, terkompilasi ke `dist/` untuk standalone/VPS/Termux dan native `api/*.ts` untuk Vercel Serverless. Kontrak eksternal **100% kompatibel** dengan v2.4 JS sebelumnya.
> Sumber kebenaran perilaku: `tests/*.test.ts` (`npm test`).

### Menjalankan & Membangun Backend (TypeScript)
- `npm run typecheck` — validasi strict TypeScript (`strict: true`, `noUncheckedIndexedAccess: true`)
- `npm run build` — kompilasi ke `dist/` (`dist/server.js`, `dist/api/*.js`, `dist/tests/*.js`)
- `npm start` — menjalankan standalone server produksi (`node dist/server.js`)
- `npm run dev` — mode pengembangan hot-reload (`tsx watch server.ts`)
- `npm test` — build otomatis + menjalankan seluruh test suite via `node --test dist/tests`
- Vercel Serverless: mengeksekusi `api/*.ts` secara langsung tanpa membutuhkan `dist/server.js`.

---

## 0. Konvensi Umum

| Hal | Ketentuan |
|---|---|
| Base URL | `https://<domain>/api/<endpoint>` (Vercel) atau `http://<host>:3000/api/<endpoint>` (`server.js`) |
| Format | JSON UTF-8 (`Content-Type: application/json`), kecuali `GET /api/device` (ESP32, `text/plain`) dan CSV absensi |
| Auth web | Header `x-auth-token: <token>` dari `POST /api/auth` (berlaku 24 jam) |
| Auth ESP32 | Header `x-device-key: <DEVICE_KEY>` |
| Zona waktu | Semua waktu bisnis dalam **WIB (UTC+7)**: `YYYY-MM-DD HH:MM:SS` |
| Ukuran body | auth/attendance/device/violations ≤ 16 KB · users ≤ 1 MB · reports ≤ 3 MB · backup ≤ 4,5 MB |
| Idempotensi | Field `txId` (string ≤ 64) pada aksi tulis yang bisa di-retry. txId sama dalam 24 jam → respons **identik dari cache**, tanpa efek ganda |

### 0.1 Peran (RBAC)

| Role | Deskripsi |
|---|---|
| `root_admin` | Akun induk (`admin` + `ADMIN_PASS`). Otomatis lolos semua cek yang mengizinkan `super_admin`. Satu-satunya yang boleh: kelola akun `super_admin`, WiFi ESP32, hapus log penting, backup/restore |
| `super_admin` | Waka Kesiswaan. Kelola siswa, staff non-super_admin, ACC pelanggaran, laporan rahasia, reset tahun ajaran |
| `tatib` | Tim Tatib/UKS. Input pelanggaran (status `pending`), absensi manual, kelola siswa/undangan |
| `viewer` | Kepala Sekolah. Hanya baca absensi, pelanggaran, daftar siswa |
| `user` | Siswa/guru (login NISN + PIN). Hanya data milik sendiri |

### 0.2 Format Error Baku

Semua error JSON (status ≥ 400) memakai bentuk:

```json
{ "ok": false, "code": "VALIDATION_ERROR", "error": "Pesan untuk ditampilkan ke pengguna" }
```

`error` selalu string yang aman ditampilkan. Frontend lama yang membaca `data.error` tetap kompatibel. UI sebaiknya bercabang berdasarkan `code`.

| HTTP | `code` | Arti |
|---|---|---|
| 400 | `VALIDATION_ERROR` | Input tidak valid |
| 400 | `INVALID_JSON` | Body bukan JSON valid |
| 400 | `INVALID_PAYLOAD` | Body bukan objek / terlalu dalam |
| 400 | `UNKNOWN_ACTION` | `action` tidak dikenal |
| 400 | `REWARD_NOT_ELIGIBLE` | Penghargaan kategori pembinaan untuk poin ≤ 75 |
| 400 | `INVALID_BACKUP` | Struktur snapshot salah (+ field `details: string[]`) |
| 401 | `UNAUTHORIZED` | Token tidak ada / kedaluwarsa |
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
| 409 | `TX_IN_PROGRESS` | txId sama sedang diproses request lain (aman di-drop / retry) |
| 410 | `GONE` | Undangan kedaluwarsa / penuh (GET invite) |
| 412 | `ARCHIVE_REQUIRED` | Reset tahun ajaran tanpa arsip |
| 413 | `PAYLOAD_TOO_LARGE` | Body melebihi batas |
| 429 | `RATE_LIMITED` | Terlalu banyak percobaan (header `Retry-After` detik) |
| 429 | `DAILY_LIMIT` | Batas laporan harian siswa |
| 500 | `INTERNAL_ERROR` | Kesalahan server (detail tidak dibocorkan) |
| 502 | `UPSTREAM_ERROR` | Gagal ke Google Drive / Vercel Blob |
| 503 | `DB_UNAVAILABLE` | Database tidak terjangkau (health) |

### 0.3 Rate Limit

| Aksi | Batas | Kunci |
|---|---|---|
| `POST /api/auth` `login` | 10 percobaan **gagal** / 15 menit | per username **dan** per IP (env `RL_LOGIN_USER_MAX`, `RL_LOGIN_IP_MAX`). Login sukses mereset counter username |
| `POST /api/users` `self_register` | 5 percobaan / 15 menit | per IP (env `RL_REGISTER_IP_MAX`) |

> Catatan: jika seluruh sekolah memakai satu IP NAT, naikkan `RL_LOGIN_IP_MAX`.

### 0.4 Security Headers (semua respons)

`X-Content-Type-Options: nosniff` · `X-Frame-Options: DENY` · `Referrer-Policy: strict-origin-when-cross-origin` · `Permissions-Policy: camera=(self), microphone=(), geolocation=()` · `/api/*` juga `Cache-Control: no-store`.

---

## 1. `/api/auth`

### `GET /api/auth` — profil sesi · semua role login
```json
{ "user": { "id": "waka", "fullName": "Waka", "role": "super_admin", "token": "…" },
  "config": { "schoolName": "…", "lateLimit": "07:00", "checkoutStart": "14:00", "duplicateGapMin": 5, "latePoints": 10, "maxReportsPerDay": 3, "sanctions": [ … ] },
  "staff": [ { "username": "tatib1", "fullName": "…", "role": "tatib", "active": true } ],
  "auditLogs": [ { "time": "…", "actor": "…", "role": "…", "action": "CREATE_STAFF", "target": "…", "detail": "…" } ] }
```
`staff` & `auditLogs` hanya terisi untuk `root_admin`/`super_admin`.

### `POST /api/auth` (body `action`)

| action | Role | Body | Respons 200 |
|---|---|---|---|
| `login` (default) | publik | `{ identifier, secret }` — `admin`/username staff/NISN | `{ token, user: { id, fullName, role, kelas?, type? } }` |
| `logout` | publik | – (header token) | `{ ok: true }` |
| `save_staff` | super_admin\* | `{ username, fullName, role: super_admin\|tatib\|viewer, password?, confirmPassword }` | `{ ok: true }` |
| `reset_staff_password` | super_admin\* | `{ username, newPassword, confirmPassword }` | `{ ok: true }` |
| `toggle_staff` | super_admin\* | `{ username, confirmPassword }` | `{ ok: true }` |
| `delete_staff` | super_admin\* | `{ username, confirmPassword }` | `{ ok: true }` |
| `save_config` | super_admin | `{ lateLimit?: "HH:MM", checkoutStart?: "HH:MM", duplicateGapMin?, latePoints?, maxReportsPerDay? }` | `{ ok: true, config }` |
| `clear_critical_log` | root_admin | `{ target: attendance\|violations\|reports\|audit_staff, date?: "YYYY-MM-DD", confirmPassword }` | `{ ok: true }` |

\* `confirmPassword` = password akun pemanggil sendiri (root: `ADMIN_PASS`). Membuat/mengubah akun `super_admin` → `403 ROOT_ONLY` bila bukan root. Semua aksi staff tercatat di audit log.

---

## 2. `/api/users`

### `GET /api/users?invite=<CODE>` — publik
`{ code, kelas, remaining, expiresAt }` · Error `404 NOT_FOUND`, `410 GONE`.

### `GET /api/users`
- `user` → `{ me: { nisn, name, kelas, type, uid, points, sanction: { level, label } } }`
- `super_admin`/`tatib`/`viewer` → `{ members: [ { nisn, name, kelas, type, uid, points, sanction } ], pending: [ … tanpa pinHash ], invites: [ … ] }`

### `POST /api/users`

| action | Role | Body | Respons 200 |
|---|---|---|---|
| `self_register` | publik (rate limit) | `{ code, nisn: 10 digit, name ≥3, pin: 4–6 digit }` | `{ ok: true, message }` |
| `create_invite` | super_admin, tatib | `{ kelas, quota: 1–100, hours: 1–168 }` | `{ ok: true, invite }` |
| `revoke_invite` | super_admin, tatib | `{ code }` | `{ ok: true }` |
| `approve_pending` / `reject_pending` | super_admin, tatib | `{ nisn }` | `{ ok: true }` |
| `approve_all_pending` | super_admin, tatib | – | `{ ok: true, count }` |
| `save` (default) | super_admin, tatib | `{ nisn: 1–18 digit, name, kelas?, type?: siswa\|guru, uid?, pin?: 4–6 digit }` | `{ ok: true }` |
| `bulk_import` | super_admin, tatib | `{ rows: [ { nisn, name, kelas?, uid?, pin?, type? } ] }` (maks 2000) | `{ ok: true, imported, skipped: [ { nisn, reason } ] }` |
| `delete` | super_admin, tatib | `{ nisn }` | `{ ok: true }` |

Aturan data:
- **NISN selalu string** (angka 0 di depan dipertahankan).
- `rfid_map` disimpan sebagai `{ "<UID>": { "nisn": "0081234567" } }`.
- UID dinormalisasi `trim + UPPERCASE`. UID yang sudah dimiliki siswa lain → `409 UID_CONFLICT` (save) / masuk `skipped` (bulk_import).
- Import ulang **tidak** mereset poin maupun PIN yang sudah ada.

---

## 3. `/api/attendance`

### `GET /api/attendance` + header `x-device-key` — jam server untuk ESP32
`{ "ok": true, "date": "2026-11-28", "time": "06:59:12" }`

### `GET /api/attendance?date=YYYY-MM-DD&kelas=XII-A[&format=csv]`
- `super_admin`/`tatib`/`viewer` → `{ date, records: [ { nisn, name, kelas, status, checkIn, checkOut, lateMinutes, notes } ] }`; `status ∈ HADIR|TERLAMBAT|SAKIT|IZIN|ALFA|BELUM_TAP`. `format=csv` → file CSV (anti formula-injection).
- `user` → `{ date, history: [ record … maks 60 ] }`

### `POST /api/attendance` `action: "tap"` (default) — **KONTRAK ESP32 (FROZEN)**
Auth: `x-device-key` **atau** token `super_admin`/`tatib`.

Request:
```json
{ "action": "tap", "uid": "AABBCCDD", "deviceId": "ESP32-1", "txId": "esp1-1732760000-42", "offlineTime": "2026-11-28 07:12:05" }
```
(`nisn` boleh menggantikan `uid` untuk QR.) `offlineTime` opsional; bila format salah diabaikan dan memakai waktu server.

Respons (selalu HTTP 200):

| status | Contoh | Makna |
|---|---|---|
| `OK` (IN) | `{ "status":"OK","type":"IN","name":"Ani","time":"07:12:05","late":true,"lateMinutes":12 }` | Absen masuk. Terlambat (> `lateLimit`) → +`latePoints` (default 10) otomatis, dibatasi 250 |
| `OK` (OUT) | `{ "status":"OK","type":"OUT","name":"Ani","time":"14:01:00" }` | Absen pulang (≥ `checkoutStart`) |
| `DUP` | `{ "status":"DUP","name":"Ani","message":"Tap duplikat diabaikan" }` | Tap ulang < `duplicateGapMin` (5 menit) |
| `DUP` | `{ …,"message":"Belum jam pulang (14:00)" }` | Tap ≥ 5 menit tapi sebelum jam pulang |
| `DUP` | `{ …,"message":"Sudah absen masuk & pulang" }` | Sudah lengkap |
| `DUP` | `{ "status":"DUP","message":"Transaksi sedang diproses" }` | txId sama sedang diproses paralel |
| `UNKNOWN` | `{ "status":"UNKNOWN","uid":"FFFF9999" }` | Kartu belum terdaftar (dicatat di log kartu asing) |
| `REG_CAPTURE` | `{ "status":"REG_CAPTURE","uid":"EEEE8888" }` | Admin sedang mode Scan Kartu; UID ditangkap, tidak dicatat absen |

**Retry ESP32**: kirim ulang dengan `txId` yang sama → respons identik, tidak ada poin/record ganda. Buffer boleh dihapus untuk semua status di atas.

### `POST /api/attendance` `action: "manual"` · super_admin, tatib
`{ nisn, status: HADIR|TERLAMBAT|SAKIT|IZIN|ALFA, date?, notes? }` → `{ ok: true, record }`

---

## 4. `/api/violations`

### `GET /api/violations`
- staff → `{ rules: [ { id, category, title, points } ], rewards: [ { id, group, title, points, minPoints } ], violations: [ … ], sanctions, maxPoints: 250 }`
- `user` → `{ violations: [ approved milik sendiri ], sanctions, maxPoints }`

### `GET /api/violations?export=archive` · super_admin — arsip tutup tahun ajaran
```json
{ "schema": "kesiswaan-smada/year-archive", "version": 1, "archiveId": "a1b2…", "schoolName": "…", "createdAt": "…", "createdBy": "…",
  "members": [ { "nisn": "0081234567", "name": "…", "kelas": "…", "points": 120, "uid": "…" } ],
  "violations": [ … ] }
```
Menerbitkan tiket `archiveId` (berlaku 30 menit, sekali pakai). Tidak memuat hash PIN.

### `POST /api/violations`

| action | Role | Body | Respons 200 |
|---|---|---|---|
| `submit` | super_admin (langsung `approved`), tatib (`pending`) | `{ nisn, ruleTitle, points: 1–250, notes?, txId? }` | `{ ok: true, violation }` |
| `add_reward` | super_admin | `{ nisn, rewardId, notes?, txId? }` | `{ ok: true, nextPoints }` |
| `review` | super_admin | `{ id, decision: approved\|rejected }` | `{ ok: true }` |
| `reset_year` | super_admin | `{ archiveId }` | `{ ok: true, resetCount, archiveId }` |

Aturan poin: total poin siswa **dibatasi 0–250** di semua jalur (submit, review, terlambat otomatis, laporan terverifikasi). Reward grup *Pembinaan* (`N01–N03`, `minPoints: 76`) hanya untuk siswa dengan poin **> 75** → selain itu `400 REWARD_NOT_ELIGIBLE`. `reset_year` tanpa arsip → `412 ARCHIVE_REQUIRED`.

---

## 5. `/api/reports` (Laporan Rahasia)

### `GET /api/reports`
- super_admin → `{ reports: [ semua, termasuk reporterId/reporterName ] }`
- user → `{ reports: [ milik sendiri, tanpa identitas pelapor ] }`

### `POST /api/reports`

| action | Role | Body | Respons 200 |
|---|---|---|---|
| `init_upload` | user, tatib, super_admin | `{ fileName, mimeType }` | `{ provider: "vercel" }` atau `{ provider: "gdrive", uploadUrl }` |
| `upload_vercel` | user, tatib, super_admin | `{ fileName, mimeType, dataUrl: "data:<mime>;base64,…" }` (≤ 1,5 MB tanpa Blob) | `{ name, type, url }` |
| `submit` (default) | user, tatib, super_admin | `{ reportedNisn? , reportedName?, reportedKelas?, chronology ≥10, evidences?: [ {name,type,url} ≤5 ], txId? }` | `{ ok: true, reportId }` |
| `verify` | super_admin | `{ id, decision: valid\|rejected, points?: 0–250, ruleTitle?, reviewNote? }` | `{ ok: true, report }` |

Siswa maks `maxReportsPerDay` (default 3) laporan/hari → `429 DAILY_LIMIT`.

---

## 6. `/api/device`

### `GET /api/device?action=sync&deviceId=ESP32-1&ip=192.168.1.5&buf=3` + `x-device-key` — **KONTRAK ESP32 (FROZEN)**
Respons `text/plain`, satu entri per baris, pemisah nilai `\t`:
```
EPOCH=1732760000
LATE=07:00
OUT=14:00
WP1=<ssid>\t<pass>
WP2=<ssid>\t<pass>
WB1=<ssid>\t<pass>
WB2=<ssid>\t<pass>
WB3=<ssid>\t<pass>
U=<UID>\t<Nama maks 24 char>
```
Baris `WP*/WB*` hanya muncul bila diisi. Juga memperbarui `lastSeen`, `ip`, `bufferCount` alat.

### `GET /api/device` · super_admin
`{ devices: [ { deviceId, ip, bufferCount, lastUid, lastSeen } ], wifi: { p1_ssid, p1_pass, … }, unknownLogs: [ { uid, deviceId, time } ], regModeActive }` — password WiFi disamarkan untuk non-root.

### `GET /api/device?action=poll_uid` · super_admin → `{ pending: { uid, deviceId, time } | null }`

### `POST /api/device`

| action | Auth | Body | Respons 200 |
|---|---|---|---|
| `heartbeat` | `x-device-key` | `{ deviceId, ip?, bufferCount?, lastUid? }` | `{ ok: true }` |
| `save_wifi` | root_admin | `{ p1_ssid, p1_pass, p2_ssid, p2_pass, b1_ssid, b1_pass, b2_ssid, b2_pass, b3_ssid, b3_pass }` | `{ ok: true, wifi }` |
| `set_reg_mode` | super_admin, tatib | `{ enabled: boolean }` (TTL 2 menit) | `{ ok: true, enabled }` |
| `clear_unknown` | super_admin | – | `{ ok: true }` |

---

## 7. `/api/backup` · **root_admin saja** (tercatat di Audit Log)

### `GET /api/backup[?attFrom=YYYY-MM-DD&attTo=YYYY-MM-DD]`
Header wajib: `x-auth-token`, `x-confirm-password: <ADMIN_PASS>`.
```json
{ "schema": "kesiswaan-smada/backup", "version": 1, "appVersion": "2.4.0", "schoolName": "…",
  "createdAt": "2026-11-28 10:00:00", "createdBy": "Root Admin (Induk) (admin)",
  "scope": { "attFrom": null, "attTo": null },
  "counts": { "members": 1000, "staff": 5, "attendanceDays": 120, "violations": 800, "reports": 40 },
  "data": {
    "members": { "<nisn>": { … } }, "pending_members": { }, "staff": { "<username>": { fullName, role, active, passHash } },
    "invites": { }, "devices": { }, "rfid_map": { "<UID>": { "nisn": "…" } },
    "attendance": { "YYYY-MM-DD": { "<nisn>": { …record } } },
    "attendance_user": { "<nisn>": [ …record ] },
    "violations": [ ], "reports": [ ], "audit_staff": [ ], "unknown_logs": [ ],
    "config": { } , "device_wifi": { }
  } }
```
Data sementara (sesi, rate limit, txId, mode scan) **tidak** ikut. Snapshot berisi hash password & password WiFi → simpan di tempat aman. Untuk data absensi besar (> 4,5 MB batas Vercel) gunakan `attFrom/attTo` per rentang.

### `POST /api/backup`
```json
{ "snapshot": { …hasil GET… }, "mode": "replace", "confirmPassword": "…", "dryRun": false }
```
- `mode: "replace"` (default): hapus semua koleksi di atas lalu tulis snapshot. `"merge"`: timpa tanpa menghapus data lain (cocok untuk restore bertahap per rentang absensi).
- Struktur divalidasi **sebelum** menulis apa pun → `400 INVALID_BACKUP` + `details[]`.
- `dryRun: true` hanya memvalidasi.
- `rfid_map` dibangun ulang otomatis dari `members[].uid`.

Respons: `{ "ok": true, "mode": "replace", "restored": { "members": 1000, "staff": 5, "attendanceDays": 120, "violations": 800, "reports": 40 } }`

---

## 8. `/api/health` · publik

`GET /api/health` (atau `HEAD`)
```json
{ "ok": true, "status": "ok", "dbLatencyMs": 12, "activeDevices": 2, "version": "2.4.0", "timestamp": "2026-11-28T03:00:00.000Z" }
```
- `status`: `ok` | `degraded` (latensi DB > 1500 ms) | `down` (HTTP 503, `code: DB_UNAVAILABLE`).
- `activeDevices`: alat dengan sync/heartbeat ≤ 10 menit terakhir.
- Tidak memuat kredensial, URL database, maupun konfigurasi.

---

## 9. Variabel Lingkungan

| Variabel | Default | Keterangan |
|---|---|---|
| `UPSTASH_REDIS_REST_URL` / `KV_REST_API_URL` | – | Endpoint Redis |
| `UPSTASH_REDIS_REST_TOKEN` / `KV_REST_API_TOKEN` | – | Token Redis |
| `DB_PREFIX` | `v2` | Prefix semua key (`v2:*`) |
| `DB_PROVIDER` | `redis` | Provider database aktif (`redis` produksi, `memory` test; planned: `mysql`, `postgres`, `mongodb`, `sqlite`). Alias lama `DB_DRIVER` tetap didukung |
| `ADMIN_PASS` | `admin123` | **Wajib diganti** di produksi |
| `AUTH_SALT` | `smada-kesiswaan-v2` | Salt hash password/PIN (jangan diubah setelah ada data) |
| `DEVICE_KEY` | `dinn-esp32` | **Wajib diganti**; harus sama dengan firmware ESP32 |
| `MAX_POINTS` | `250` | Batas poin |
| `RL_LOGIN_USER_MAX` / `RL_LOGIN_IP_MAX` / `RL_REGISTER_IP_MAX` | `10` / `10` / `5` | Rate limit |
| `MAX_BODY_MB` | `4.5` | Batas body `server.js` |
| `STORAGE_PROVIDER`, `GDRIVE_*`, `BLOB_READ_WRITE_TOKEN` | – | Penyimpanan bukti laporan |
