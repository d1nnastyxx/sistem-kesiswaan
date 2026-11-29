# MIGRATION AUDIT — Kesiswaan SMADA v2.4

Tanggal Audit: 2026-11-29  
Scope: Migrasi penuh lapisan frontend (`public/*.html`, `public/app.js`, `public/app.css`, `public/sw.js`) menuju arsitektur modern React 19 + TypeScript Strict + Vite + Tailwind CSS + shadcn/ui + React Router + TanStack Query + Zod di `frontend/` dengan build output `dist/client`.

---

## 1. Baseline Verification (Pre-Migration)

| Pemeriksaan | Perintah | Status | Detail |
|---|---|---|---|
| Backend TypeScript Check | `npm run typecheck` | **PASS** | 0 errors (`strict: true`, `noUncheckedIndexedAccess: true`) |
| Backend Build | `npm run build` | **PASS** | Kompilasi `dist/server.js`, `dist/api/*.js`, `dist/tests/*.js` sukses |
| Automated Test Suite | `npm test` | **PASS 100%** | **84/84 tests passed** (16 suites, 0 failed, 0 skipped, ~223ms) |

---

## 2. Existing Architecture (LOCKED)

- **Runtime & Module System**: Node.js ESM (`"type": "module"`), TypeScript strict (`module: "NodeNext"`).
- **Deployment Targets**:
  1. **Vercel Serverless**: `/api/*.ts` dieksekusi langsung; static output di `vercel.json` (`outputDirectory`).
  2. **Standalone / VPS / Termux**: `server.ts` → `dist/server.js` (native `node:http`), melayani `/api/*` dan static assets.
  3. **Docker**: Multi-stage `Dockerfile` (`node:22-alpine`) + `docker-compose.yml`.
- **Database Layer**: Hexagonal Ports & Adapters di `api/_db.ts` (`Upstash Redis` produksi, `memory` test). Tidak diubah.
- **Security Headers**: `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy: camera=(self), microphone=(), geolocation=()`, serta `Cache-Control: no-store` untuk `/api/*`.
- **Test Contract**: `tests/security.test.ts` menjalankan `dist/server.js` dan menguji `GET /api/health`, `GET /index.html`, body limit `413`, `INVALID_JSON` `400`, serta penolakan path traversal `/..%2Fpackage.json` → `404`.

---

## 3. Existing Frontend Inventory & Feature Mapping

### 3.1 File Lama (`public/`)
- `public/index.html` — Halaman Login (Staff & Siswa/Guru)
- `public/admin.html` — Dashboard Admin (5 tab lengkap + modal bukti + modal prompt)
- `public/tatib.html` — Portal Tim Tatib & UKS
- `public/portal.html` — Portal Siswa/Guru (Profil, QR Absen, Laporan Rahasia, Riwayat)
- `public/register.html` — Pendaftaran Mandiri Siswa via `?code=`
- `public/app.js` — Helper DOM, `localStorage` auth (`v2_token`, `v2_user`), API client, Offline Queue & Auto-Sync (`v2_offline_queue`), upload bukti (Vercel Blob / DataURL fallback / Google Drive resumable), SW registration
- `public/app.css` — Dark minimal styling
- `public/sw.js` — Service Worker network-first untuk static shell, melewati `/api/*`

### 3.2 CDN External Dependencies yang Harus Dihilangkan
- `https://cdnjs.cloudflare.com/ajax/libs/qrcodejs/1.0.0/qrcode.min.js` di `admin.html` dan `portal.html` → diganti package npm lokal (`qrcode`).

### 3.3 Feature Inventory

| Modul / Route | Fitur Existing | Target Route | Legacy Compat |
|---|---|---|---|
| **Login** | Login Staff (username + password), Login Siswa/Guru (NISN + PIN), simpan sesi, auto-redirect sesuai role | `/` | `/index.html` → `/` |
| **Admin — Tab 1: Rekap Absensi** | Filter tanggal, filter kelas, muat data, tabel status (`HADIR`, `TERLAMBAT`, `SAKIT`, `IZIN`, `ALFA`, `BELUM_TAP`), salin format WA persis format lama, download CSV | `/admin` | `/admin.html` → `/admin` |
| **Admin — Tab 2: Pelanggaran & Penghargaan** | Form pemberian penghargaan (pengurangan poin), daftar riwayat pelanggaran, ACC/Tolak pengajuan `pending`, Reset Poin Kenaikan Kelas (wajib unduh arsip JSON dulu + konfirmasi 2 tahap) | `/admin` | — |
| **Admin — Tab 3: Laporan Rahasia** | Tabel laporan lengkap dengan identitas pelapor (khusus admin), preview modal lampiran (gambar/video/audio/dokumen/link eksternal) + download, validasi laporan (+poin via dialog), tolak laporan | `/admin` | — |
| **Admin — Tab 4: Link Register & ACC** | Form buat link/QR per kelas (kuota 1–100, durasi 1–168 jam), preview QR, salin link, tutup/revoke link, daftar antrean pendaftar, ACC satuan, Tolak satuan, ACC Semua | `/admin` | — |
| **Admin — Tab 5: Master, Staff, ESP32 & System** | Tambah/Edit siswa & guru (NISN numerik 1–18 digit dengan leading zero, PIN 4–6 digit, UID RFID, jenis `siswa`/`guru`), Scan ESP32 UID (polling 1500ms, auto-expire 2 menit), Import Massal CSV, Manajemen Staff (tambah, reset password, aktif/nonaktif, hapus, konfirmasi password pelaku, kotak salin kredensial, proteksi `super_admin` khusus root, audit log), Monitoring Multi-Device ESP32, Multi-WiFi (2 prioritas + 3 cadangan, khusus root), Unknown Card Logs (Pakai UID + Bersihkan Log Asing tanpa password), Critical Log Cleanup (4 target, khusus root + konfirmasi password), Backup & Restore JSON (`replace`/`merge`, khusus root + konfirmasi password), Daftar Siswa & Status Sanksi (0–250 poin, edit, hapus), Konfigurasi Sistem (`save_config`) | `/admin` | — |
| **Portal Tatib / UKS** | Input absensi manual (`SAKIT`, `IZIN`, `ALFA`, `TAP_QR`), Scan QR identitas siswa (kamera + fallback manual), input pelanggaran lapangan (`pending` untuk tatib) | `/tatib` | `/tatib.html` → `/tatib` |
| **Portal Siswa** | Profil siswa, total poin (0–250) & status sanksi, QR identitas siswa (`me.nisn`), riwayat pelanggaran saya, riwayat absensi saya, form laporan rahasia + upload maks 5 bukti (`init_upload` → `gdrive` / `upload_vercel`), riwayat status laporan saya | `/portal` | `/portal.html` → `/portal` |
| **Pendaftaran Mandiri** | Validasi kode `?code=`, tampilkan kelas terkunci & sisa kuota, form NISN (tepat 10 digit), Nama (≥3), PIN (4–6 digit), submit `self_register` | `/register` | `/register.html?code=...` → `/register?code=...` |
| **Offline Queue & PWA** | Antrean offline (`v2_offline_queue`) untuk aksi tulis (`tap`, `manual`, `submit`, `add_reward`) dengan `txId` + `offlineTime` WIB, auto-sync saat online, indikator status jaringan, manifest PWA, Service Worker aman (tidak cache `/api/*`) | Global | — |

---

## 4. API Contract Mapping

| Endpoint | Method | Auth | Request / Query | Response |
|---|---|---|---|---|
| `/api/auth` | `GET` | `x-auth-token` | — | `{ user, config, staff, auditLogs }` |
| `/api/auth` | `POST` | Public / Staff / Root | `action`: `login`, `logout`, `save_staff`, `reset_staff_password`, `toggle_staff`, `delete_staff`, `save_config`, `clear_critical_log` | JSON (`{ token, user }` / `{ ok: true }`) |
| `/api/users` | `GET` | Public (`?invite=`) / Token | `?invite=CODE` atau tanpa query | `PublicInviteInfo` / `{ me }` / `{ members, pending, invites }` |
| `/api/users` | `POST` | Public (`self_register`) / Admin & Tatib | `action`: `self_register`, `create_invite`, `revoke_invite`, `approve_pending`, `approve_all_pending`, `reject_pending`, `save`, `bulk_import`, `delete` | JSON |
| `/api/attendance` | `GET` | `x-device-key` / Token | `?date=YYYY-MM-DD&kelas=...&format=csv` | `{ date, records }` / `{ date, history }` / `text/csv` |
| `/api/attendance` | `POST` | `x-device-key` / Admin & Tatib | `action`: `tap` (FROZEN), `manual` | `TapResponse` / `{ ok: true, record }` |
| `/api/violations` | `GET` | Token | `?export=archive` (admin) atau default | `YearArchive` / `{ rules, rewards, violations, sanctions, maxPoints }` |
| `/api/violations` | `POST` | Admin / Tatib | `action`: `submit`, `add_reward`, `review`, `reset_year` | JSON |
| `/api/reports` | `GET` | Admin / User | — | `{ reports }` (tanpa reporterId/Name untuk user) |
| `/api/reports` | `POST` | User / Tatib / Admin | `action`: `init_upload`, `upload_vercel`, `submit`, `verify` | JSON |
| `/api/device` | `GET` | `x-device-key` (FROZEN) / Admin | `?action=sync&...` (`text/plain`) / `?action=poll_uid` / default | `text/plain` / `{ pending }` / `{ devices, wifi, unknownLogs, regModeActive }` |
| `/api/device` | `POST` | `x-device-key` (FROZEN) / Admin / Root | `action`: `heartbeat`, `save_wifi`, `set_reg_mode`, `clear_unknown` | JSON |
| `/api/backup` | `GET` | `root_admin` + `x-confirm-password` | `?attFrom=&attTo=` | `BackupSnapshot` JSON |
| `/api/backup` | `POST` | `root_admin` | `{ snapshot, mode, confirmPassword, dryRun? }` | `{ ok: true, mode, restored }` |
| `/api/health` | `GET` / `HEAD` | Public | — | `HealthResponse` |

---

## 5. Role Permission Matrix (RBAC)

| Role | `/` | `/admin` (Tab 1–2) | `/admin` (Tab 3–5) | Root-Only Controls | `/tatib` | `/portal` |
|---|---|---|---|---|---|---|
| `root_admin` | Redirect `/admin` | Full R/W | Full R/W | Ya (Kelola `super_admin`, Multi-WiFi, Clear Critical Log, Backup/Restore) | Ya | Tidak |
| `super_admin` | Redirect `/admin` | Full R/W | Full R/W | Tidak (`super_admin` staff dilindungi, WiFi & Backup/Clear disembunyikan) | Ya | Tidak |
| `viewer` | Redirect `/admin` | Read-Only | Tersembunyi | Tidak | Tidak | Tidak |
| `tatib` | Redirect `/tatib` | Tidak | Tidak | Tidak | Full R/W | Tidak |
| `user` | Redirect `/portal` | Tidak | Tidak | Tidak | Tidak | Full (milik sendiri) |

---

## 6. Hardware ESP32 Contract — FROZEN

Tidak ada modifikasi apa pun pada:
- `GET /api/device?action=sync` (`text/plain`, `\t` delimiter, `EPOCH`, `LATE`, `OUT`, `WP*`, `WB*`, `U=`)
- `POST /api/device` (`action: "heartbeat"`, `x-device-key`)
- `POST /api/attendance` (`action: "tap"`, `x-device-key`, `txId`, `offlineTime`, response `OK`/`DUP`/`UNKNOWN`/`REG_CAPTURE`)
- `GET /api/attendance` (`x-device-key`, server clock)
- `GET /api/device?action=poll_uid` & `POST /api/device` `set_reg_mode` (integrasi UI scanner dengan polling 1500ms, auto-expire 2 menit).

---

## 7. Security & Risk Assessment

1. **Auth Token Model**: Backend menggunakan opaque session token 24-byte (`sess:<token>`, TTL 24 jam) melalui header `x-auth-token` (tanpa cookie `HttpOnly` karena backend terkunci). Frontend baru mempertahankan penyimpanan `localStorage` (`v2_token`, `v2_user`) sesuai model existing agar kompatibel penuh dengan sesi existing dan offline queue, ditambah verifikasi sesi otomatis via `GET /api/auth` saat bootstrap agar token kedaluwarsa segera dibersihkan.
2. **Service Worker Caching**: SW baru hanya boleh men-cache aset statis UI (network-first untuk HTML, stale-while-revalidate/cache-first untuk hashed `/assets/*`), dan **wajib melewati `/api/*`** serta tidak pernah menyimpan data pribadi siswa atau token auth di Cache Storage.
3. **Leading Zero NISN**: Semua input & parsing CSV wajib memperlakukan NISN sebagai `string` (tidak pernah dikonversi ke `number`).
4. **SPA Fallback & Path Traversal (`server.ts`)**: `tests/security.test.ts` mewajibkan `/..%2Fpackage.json` mengembalikan `404` dan `/index.html` mengembalikan `200` dengan security headers. SPA fallback hanya berlaku untuk metode `GET`/`HEAD`, tanpa segmen `..`, bukan `/api/*`, dan bukan permintaan file statis berekstensi yang tidak ditemukan (kecuali route legacy `*.html` yang di-handle SPA/redirect).
5. **Konfirmasi Aksi Berisiko**: Seluruh `window.confirm()` dan `window.prompt()` di `admin.html` digantikan oleh komponen accessible `ConfirmDialog` dan `ConfirmPasswordDialog`.
6. **Reset Tahun Ajaran**: Wajib menyelesaikan unduhan arsip JSON (`GET /api/violations?export=archive`) sebelum memanggil `reset_year`. Jika unduhan gagal, reset dibatalkan.

---

## 8. Migration Strategy

1. **Phase 2**: Setup `frontend/` (Vite + React 19 + TypeScript Strict + Tailwind CSS v4/v3 + shadcn/ui primitives + React Router v7 + TanStack Query v5 + Zod + Lucide + Sonner + `qrcode` + `html5-qrcode`), output ke `../dist/client`, alias `@/*` dan `@shared/*` → `../types/*`, PWA manifest & SW aman.
2. **Phase 3**: Implementasi Core Layer (`apiClient`, Offline Queue Engine, `AuthContext`, `ProtectedRoute`, Zod schemas, `ConfirmDialog` & `ConfirmPasswordDialog`, Query Keys & Hooks).
3. **Phase 4**: Migrasi penuh 5 halaman (`LoginPage`, `AdminPage` 5 tab, `TatibPage`, `PortalPage`, `RegisterPage`) + legacy routes + `FEATURE_PARITY_REPORT.md`.
4. **Phase 5**: Integrasi produksi (`server.ts`, `vercel.json`, `package.json`, `Dockerfile`).
5. **Phase 6**: Verifikasi penuh (typecheck backend & frontend, build produksi, 100% `npm test`, functional & deployment audit, `MIGRATION_FINAL_REPORT.md`).
