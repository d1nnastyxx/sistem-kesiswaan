# PROGRESS & HANDOFF — Kesiswaan SMADA v4.0

Terakhir diperbarui: **2026-12-01**  
Versi Rilis: **v4.0.0**  
Status Keseluruhan: **Rilis v4.0 Lengkap & Terverifikasi (Multi-Database SQL + React 19 PWA + Release Polish Selesai — Siap UAT Lapangan & Deployment Supabase/Produksi)**

---

## 1. Ringkasan Evolusi Arsitektur (`v1.0 -> v2.x -> v3.0 -> v4.0`)

| Versi | Tonggak Utama | Stack & Karakteristik |
|---|---|---|
| **v1.0 – v2.x** | Fondasi Sistem Absensi & Kesiswaan | JavaScript backend, penyimpanan Upstash Redis Key-Value, frontend statis HTML/CSS/JS di `public/`, integrasi awal hardware ESP32 & Backup v1. |
| **v3.0** | Modernisasi Frontend React + Strict TypeScript + Security Hardening | Backend dimigrasikan ke Strict TypeScript ESM (`NodeNext`); frontend dimigrasikan penuh dari `public/*.html` ke `frontend/` (React 19 + Vite 6 + Tailwind CSS v4 + shadcn/ui + React Router v7 + TanStack Query v5 + Zod + PWA safe SW); penghapusan CDN eksternal (`qrcode`/`jsqr` dibundle lokal); security hardening (`scrypt` + lazy rehash, revokasi sesi instan, allowlist MIME + inspeksi bytes, NAT-aware rate limit, zero `window.confirm`/`window.prompt`). |
| **v4.0** | **Multi-Database SQL (Drizzle ORM) + Optional Redis + Multi-Cloud** | Migrasi penuh database utama dari Redis KV menjadi **Multi-Database SQL (PostgreSQL/Supabase + SQLite WAL `node:sqlite`)** melalui **Drizzle ORM** & **15 Domain Repositories**; transaksi ACID menggantikan app-level mutex; `attendance_records` sebagai Single Source of Truth; **Optional Redis Cache** (`REDIS_ENABLED=false` default + fail-open circuit breaker); **Supabase Storage** Private Bucket + Signed URL & **RLS Deny-All Lockdown** 15 tabel; dukungan adapter **Netlify** + **Docker Compose PostgreSQL 17**; pembersihan rilis v4.0 (versi `4.0.0`, konsolidasi dokumentasi 3 file root, 0 warning `PSScriptAnalyzer`). |

---

## 2. Perbandingan Arsitektur Lama vs Baru

| Aspek | Arsitektur Pra-Migrasi (v2.x / v3.0 Awal) | Arsitektur Final v4.0 |
|---|---|---|
| **Database Utama** | Upstash Redis Key-Value + In-Memory adapter (`api/_db/adapters/*`) | **SQL via Drizzle ORM**: **PostgreSQL** (`drizzle-orm/postgres-js`) untuk produksi & **SQLite** (built-in `node:sqlite` + `drizzle-orm/sqlite-proxy`) untuk lokal/offline/test |
| **Akses Database dari API** | `DatabaseAdapter` generik (`getItem`/`setItem`/`getAll`/`pushLog`/`withLock`) | **Domain Repository Pattern** (`DataStore` dengan 15 repositori domain eksplisit di `api/_db/repositories/*`) |
| **Riwayat Absensi Siswa** | Duplikasi `att:<date>` + `att_user:<nisn>` | **Single Source of Truth** pada tabel `attendance_records` (`UNIQUE (date, nisn)`, index `(nisn, date DESC)`) |
| **Lookup RFID** | Hash terpisah `rfid_map` + `members` | Partial unique index `idx_members_uid_unique (uid) WHERE uid IS NOT NULL` pada tabel `members` |
| **Concurrency & ACID** | App-level mutex `withLock` (`SET NX`) | **Transaksi SQL ACID** + conditional `UPDATE ... WHERE ... RETURNING` + `INSERT ... ON CONFLICT DO NOTHING` |
| **Redis** | Wajib sebagai database utama | **Optional Cache Layer** (`REDIS_ENABLED=false` default → `noopCache`, Upstash REST / TCP `ioredis` lazy import + fail-open circuit breaker) |
| **Evidence Storage** | Vercel Blob / inline DataURL + Google Drive | **Vercel Blob / inline** + **Supabase Storage** (server-side Private Bucket + Signed URL) + **Google Drive** |
| **Keamanan Supabase** | Tidak berlaku | **RLS Deny-All Lockdown** (`drizzle/supabase_rls_lockdown.sql`) pada seluruh 15 tabel (`REVOKE ALL FROM anon, authenticated, PUBLIC`) |
| **Frontend** | HTML/CSS/JS statis (`public/*.html`, `public/app.js`, CDN `qrcodejs`) | Workspace terisolasi `frontend/` (57 file TS/TSX: React 19, Vite 6, Tailwind v4, shadcn/ui, TanStack Query v5, Zod, zero CDN, PWA SW `v4.0`) → `dist/client/` |

---

## 3. Keputusan Arsitektur Kunci

1. **SQLite Driver Compatibility Gate (`node:sqlite` + `drizzle-orm/sqlite-proxy`):** Dipilih dibandingkan `better-sqlite3` (butuh `node-gyp` C++), `@libsql/client` (tidak ada binary `@libsql/android-arm64` untuk Termux), dan `sql.js` (RAM-only tanpa WAL sejati). Mendukung Windows x64, Termux ARM64, Linux, macOS, dan Docker Alpine dengan verifikasi read-back `PRAGMA` (`WAL`, `synchronous = FULL`, `busy_timeout = 5000`, `foreign_keys = ON`) serta `AsyncLocalStorage` FIFO transaction queue.
2. **PostgreSQL Serverless-Safe (`drizzle-orm/postgres-js`):** `prepare: false` wajib untuk Supabase Transaction Pooler (`:6543`), `DB_POOL_MAX <= 5`, dan pemisahan `DIRECT_URL` (`:5432`) khusus migrasi CLI.
3. **Preservasi Leading Zero NISN:** Seluruh kolom `nisn` dan `reported_nisn` memakai `VARCHAR(18)` (PG) / `TEXT` (SQLite) — tipe numerik dilarang keras di DB maupun parsing CSV frontend.
4. **FK Enforced vs Relasi Logis:** Hanya `report_evidences.report_id -> reports.id (ON DELETE CASCADE)` yang memakai FK database; relasi historis (`attendance_records`, `violations`, `reports`, `pending_members`, `unknown_uid_logs`) sengaja dibuat logis agar data sejarah tetap utuh saat anggota dihapus atau backup mode `merge` dijalankan.
5. **Kontrak Beku & Backward Compatibility Penuh:**
   - Seluruh endpoint `/api/*`, struktur respons error `{ ok: false, code, error }`, dan kontrak hardware ESP32 (`GET /api/device?action=sync`, `POST /api/device` heartbeat, `GET`/`POST /api/attendance`) **tidak mengalami breaking change**.
   - Versi skema `BACKUP_VERSION = 1` (`kesiswaan-smada/backup`) dan `kesiswaan-smada/year-archive` (`version: 1`) tetap dipertahankan 100% backward-compatible.
   - Key `localStorage` (`v2_token`, `v2_user`, `v2_offline_queue`) dan `DB_PREFIX` (`v2`) tetap dipertahankan agar sesi dan antrean offline lama tidak rusak.
6. **Service Worker PWA Aman (`kesiswaan-smada-v4.0-static`):** Hanya men-cache aset statis shell/hashed assets; selalu melewati `/api/*` dan tidak pernah menyimpan token auth atau data pribadi di Cache Storage. Kenaikan `CACHE_NAME` ke `v4.0` otomatis membersihkan cache `v3.0` saat aktivasi.

---

## 4. Matriks Paritas Fitur Lengkap (Frontend React 19 + Backend SQL v4.0)

Definisi Status:
- `VERIFIED`: Implementasi lengkap, lolos strict TypeScript + build produksi, serta alur kontrak HTTP/API/SPA/routing-nya teruji langsung pada server produksi (`dist/server.js`) dan/atau test suite `npm test`.
- `IMPLEMENTED`: Implementasi lengkap dan lolos typecheck/build, menunggu pengujian manual interaktif pada perangkat fisik/browser nyata (kamera QR HTTPS, clipboard browser, atau tap kartu ESP32 fisik).

### 4.1 Role Permission Matrix (RBAC)

| Role | `/` | `/admin` (Tab 1–2) | `/admin` (Tab 3–5) | Root-Only Controls | `/tatib` | `/portal` |
|---|---|---|---|---|---|---|
| `root_admin` | Redirect `/admin` | Full R/W | Full R/W | Ya (Kelola `super_admin`, Multi-WiFi, Clear Critical Log, Backup/Restore) | Ya | Tidak |
| `super_admin` | Redirect `/admin` | Full R/W | Full R/W | Tidak (`super_admin` staff dilindungi, WiFi & Backup/Clear disembunyikan) | Ya | Tidak |
| `viewer` | Redirect `/admin` | Read-Only | Tersembunyi | Tidak | Tidak | Tidak |
| `tatib` | Redirect `/tatib` | Tidak | Tidak | Tidak | Full R/W | Tidak |
| `user` | Redirect `/portal` | Tidak | Tidak | Tidak | Tidak | Full (milik sendiri) |

### 4.2 Login (`/`)

| Fitur | Implementasi | Status |
|---|---|---|
| Staff Login (Username + Password) | `LoginPage.tsx` + `staffLoginSchema` + `POST /api/auth` | VERIFIED |
| Student Login (NISN + PIN) | `LoginPage.tsx` + `studentLoginSchema` + `POST /api/auth` | VERIFIED |
| Token `x-auth-token` & Session Restore | `AuthContext.tsx` + `apiClient` + `GET /api/auth` | VERIFIED |
| Auto-redirect berdasarkan role (`root_admin`, `super_admin`, `viewer`, `tatib`, `user`) | `getHomeRouteForRole()` + `ProtectedRoute.tsx` | IMPLEMENTED |
| Centralized Logout | `AppShell.tsx` + `AuthContext.logout()` (`POST /api/auth` `logout`) | VERIFIED |

### 4.3 Admin Dashboard (`/admin`)

| Tab / Modul | Fitur | Implementasi | Status |
|---|---|---|---|
| **Tab 1: Rekap Absensi** | Filter tanggal & filter kelas | `AttendanceTab.tsx` + `useAttendanceRecapQuery` | VERIFIED |
| **Tab 1: Rekap Absensi** | Tabel desktop + tampilan card mobile | `AttendanceTab.tsx` (responsive `md:block` / `md:hidden`) | IMPLEMENTED |
| **Tab 1: Rekap Absensi** | Status badges (`HADIR`, `TERLAMBAT`, `SAKIT`, `IZIN`, `ALFA`, `BELUM_TAP`) | `AttendanceStatusBadge` | IMPLEMENTED |
| **Tab 1: Rekap Absensi** | Salin Format Rekap WhatsApp (format identik lama) | `handleCopyWhatsApp` | IMPLEMENTED |
| **Tab 1: Rekap Absensi** | Download CSV (`GET /api/attendance?format=csv`) | `handleDownloadCsv` + `apiClient.downloadBlob` | VERIFIED |
| **Tab 2: Pelanggaran & Penghargaan** | Form pemberian penghargaan & pengurangan poin | `ViolationsTab.tsx` + `useAddRewardMutation` | VERIFIED |
| **Tab 2: Pelanggaran & Penghargaan** | Riwayat pelanggaran + ACC / Tolak (khusus admin) | `ViolationsTab.tsx` + `useReviewViolationMutation` | VERIFIED |
| **Tab 2: Pelanggaran & Penghargaan** | Reset Poin Kenaikan Kelas (wajib download JSON arsip terlebih dahulu, batal jika gagal) | 2-tahap `ConfirmDialog` + `useExportYearArchiveMutation` + `useResetYearPointsMutation` | VERIFIED |
| **Tab 3: Laporan Rahasia** | Tabel laporan khusus Admin (`viewer` tidak punya akses) | `ReportsTab.tsx` + `useAdminReportsQuery` | VERIFIED |
| **Tab 3: Laporan Rahasia** | Modal preview gambar, video, audio, dokumen + download lampiran (kompatibel Vercel Blob / Supabase Storage / GDrive) | `ReportsTab.tsx` `Dialog` media viewer + HTTPS URL safety allowlist | IMPLEMENTED |
| **Tab 3: Laporan Rahasia** | Validasi laporan (+poin via dialog) & Tolak laporan | `ReportsTab.tsx` + `verifyReportSchema` + `ConfirmDialog` | VERIFIED |
| **Tab 4: Link Register & ACC** | Buat invitation link per kelas + kuota + masa aktif + QR Code (bundled `qrcode`) | `RegistrationTab.tsx` + `QrCodeDisplay` | VERIFIED |
| **Tab 4: Link Register & ACC** | Daftar invitation link, Salin link, Preview QR, Tutup/Revoke link | `RegistrationTab.tsx` + `ConfirmDialog` | VERIFIED |
| **Tab 4: Link Register & ACC** | Antrean verifikasi pendaftar: ACC satuan, Tolak, ACC Semua | `RegistrationTab.tsx` + `usePendingReviewMutation` + `useApproveAllPendingMutation` | VERIFIED |
| **Tab 5A: Master Siswa & Guru** | Tambah/Edit siswa & guru, NISN numerik (leading zero terjaga), PIN 4–6 digit, Import massal CSV | `MasterStudentSection.tsx` + `memberSchema` | VERIFIED |
| **Tab 5B: ESP32 UID Scanner** | Polling `/api/device?action=poll_uid` via TanStack Query (1500ms, auto-expire 2 menit, cancel via `AbortSignal`, zero duplicate polling) | `useEsp32Scanner.ts` + Scan Dialog di `MasterStudentSection.tsx` | VERIFIED |
| **Tab 5C: Staff Management** | Tambah akun, Reset password, Aktif/Nonaktif, Hapus, `ConfirmPasswordDialog`, kotak salin kredensial, Audit Log, proteksi `super_admin` khusus `root_admin` | `StaffManagementSection.tsx` | VERIFIED |
| **Tab 5D: Multi-Device Monitoring** | Monitoring perangkat ESP32, status Online/Offline, antrean offline, IP, terakhir sync | `Esp32DeviceSection.tsx` (`refetchInterval: 15000`) | VERIFIED |
| **Tab 5E: Multi-WiFi Config** | WiFi prioritas + 3 cadangan (khusus `root_admin`) | `Esp32DeviceSection.tsx` + `wifiConfigSchema` | VERIFIED |
| **Tab 5F: Unknown Card Logs** | Daftar kartu asing, Pakai UID (auto-fill form siswa), Bersihkan Log Asing (tanpa password) | `Esp32DeviceSection.tsx` + `AdminPage.tsx` | VERIFIED |
| **Tab 5G: Critical Log Cleanup** | Hapus log absensi/pelanggaran/laporan/audit (khusus `root_admin`, konfirmasi bertingkat + password) | `SystemConfigSection.tsx` + `ConfirmPasswordDialog` | VERIFIED |
| **Tab 5H: Backup & Restore** | Download Snapshot JSON (opsional rentang tanggal) + Restore JSON (`replace`/`merge`, khusus `root_admin`, konfirmasi bertingkat + password) | `BackupRestoreSection.tsx` + `ConfirmPasswordDialog` | VERIFIED |
| **Tab 5I: Student Management** | Daftar siswa & guru, poin 0–250, status sanksi, Edit, Hapus (`ConfirmDialog`) | `MasterStudentSection.tsx` | VERIFIED |
| **Tab 5 (System Config)** | Pengaturan batas terlambat, jam pulang, jeda tap, poin telat, maks laporan/hari | `SystemConfigSection.tsx` + `useSaveConfigMutation` | VERIFIED |

### 4.4 Portal Tatib / UKS (`/tatib`)

| Fitur | Implementasi | Status |
|---|---|---|
| Akses `tatib`, `super_admin`, `root_admin` | `ProtectedRoute` + `TatibPage.tsx` | VERIFIED |
| Input absensi manual (`TAP_QR`, `SAKIT`, `IZIN`, `ALFA`) dengan tombol besar mobile-first | `TatibPage.tsx` | VERIFIED |
| Scan QR identitas siswa (kamera real-time `jsqr` + fallback NISN manual) | `QrScannerDialog.tsx` | IMPLEMENTED |
| Input pelanggaran lapangan + pencarian cepat aturan resmi | `TatibPage.tsx` + `useSubmitViolationMutation` | VERIFIED |

### 4.5 Portal Siswa (`/portal`)

| Fitur | Implementasi | Status |
|---|---|---|
| Profil siswa, total poin (0–250) & status sanksi | `PortalPage.tsx` + `useStudentProfileQuery` | VERIFIED |
| QR identitas siswa (`me.nisn`, bundled `qrcode`) | `PortalPage.tsx` + `QrCodeDisplay` | IMPLEMENTED |
| Riwayat pelanggaran & riwayat absensi saya | `PortalPage.tsx` | VERIFIED |
| Form laporan rahasia + upload maks 5 lampiran bukti (`init_upload` → `gdrive` / `upload_vercel` / `upload_supabase`) | `PortalPage.tsx` + `apiClient.uploadEvidence` | VERIFIED |
| Riwayat status laporan saya (anonim) | `PortalPage.tsx` + `useStudentReportsQuery` | VERIFIED |

### 4.6 Pendaftaran Mandiri (`/register` & `/register.html?code=...`)

| Fitur | Implementasi | Status |
|---|---|---|
| Validasi invitation code (`GET /api/users?invite=`) + info sisa kuota & masa aktif | `RegisterPage.tsx` + `useInviteInfoQuery` | VERIFIED |
| Kelas terkunci, NISN tepat 10 digit, Nama ≥ 3, PIN 4–6 digit | `RegisterPage.tsx` + `selfRegisterSchema` | VERIFIED |
| Kompatibilitas `/register.html?code=...` mempertahankan query parameter `code` | `LegacyRedirect` di `router.tsx` + `server.ts` + `vercel.json` | VERIFIED |

### 4.7 Cross-Cutting Parity & Improvements

| Fitur | Implementasi | Status |
|---|---|---|
| Legacy routes (`/admin.html`, `/portal.html`, `/tatib.html`, `/register.html`, `/index.html`) | `router.tsx` + `server.ts` + `vercel.json` | VERIFIED |
| Offline Queue & Auto-Sync (`v2_offline_queue`, `txId`, `offlineTime` WIB, `NetworkStatusPill`) | `offline-queue.ts` + `api-client.ts` + `NetworkStatusPill.tsx` | IMPLEMENTED |
| Zero `window.confirm()` / `window.prompt()` | `ConfirmDialog` + `ConfirmPasswordDialog` | VERIFIED |
| Zero CDN runtime dependency | `qrcode` & `jsqr` dibundle lokal via Vite | VERIFIED |
| PWA Manifest & Safe Service Worker (`kesiswaan-smada-v4.0-static`, never caches `/api/*` or auth headers) | `frontend/public/manifest.json` + `frontend/public/sw.js` | VERIFIED |
| Optional Static Hosting Split (`VITE_API_BASE_URL` + `CORS_ORIGINS`) | `frontend/src/lib/api-client.ts` + `server.ts` + `netlify/` | VERIFIED |

---

## 5. Inventaris Arsitektur & File Utama

### 5.1 Backend SQL, Cache, Storage & Migrations
- **Schema & Drivers:** `api/_db/schema/pg.ts`, `api/_db/schema/sqlite.ts`, `api/_db/drivers/postgres.ts`, `api/_db/drivers/sqlite.ts`, `api/_db/{index,factory,contracts,errors,transaction,academic-year,validation,cleanup,migrations}.ts`
- **15 Domain Repositories:** `api/_db/repositories/{members,pending-members,staff,invites,attendance,violations,reports,report-evidences,devices,unknown-uid-logs,audit-logs,app-config,sessions,idempotency,rate-limits}.ts`
- **Optional Redis Cache:** `api/_cache/{contracts,circuit-breaker,noop,upstash,tcp,index}.ts`
- **Evidence Storage:** `api/_storage/index.ts`
- **API Handlers (8 endpoints + core):** `api/_core.ts`, `api/{auth,users,attendance,violations,reports,device,backup,health}.ts`, `server.ts`
- **Migrations & Hosting:** `drizzle/{0000_initial_schema,0001_indexes,0002_constraints,supabase_rls_lockdown}.sql`, `drizzle/sqlite/0000_initial_schema.sql`, `drizzle.config.ts`, `scripts/migrate.ts`, `vercel.json`, `netlify.toml`, `netlify/functions/api.ts`, `Dockerfile`, `docker-compose.yml`
- **File Lama yang Dihapus:** `public/` (seluruh frontend statis lama), `api/_db/adapters/{redis,memory}.ts` (adapter Redis KV lama), serta 5 file Markdown lama di root yang telah dilebur ke `README.md`, `DOCUMENTATION.md`, dan `PROGRESS.md`.

### 5.2 Frontend Modern (`frontend/` — 57 file TS/TSX + PWA)
- Konfigurasi & PWA: `frontend/{package.json,tsconfig.json,vite.config.ts,index.html}`, `frontend/public/{manifest.json,sw.js,icons/icon.svg}`
- App & Routing: `frontend/src/{main.tsx,index.css,vite-env.d.ts}`, `frontend/src/app/{App,providers,router}.tsx`
- Layouts & Contexts: `frontend/src/layouts/AppShell.tsx`, `frontend/src/contexts/{AuthContext,ThemeContext}.tsx`
- Core Lib, Schemas, Types & Hooks: `frontend/src/lib/{api-client,offline-queue,query-client,constants,utils}.ts`, `frontend/src/schemas/index.ts`, `frontend/src/types/api-responses.ts`, `frontend/src/hooks/{query-keys,use-api-queries,use-esp32-scanner}.ts`
- UI Primitives (`frontend/src/components/ui/`), Shared & Feedback Components (`ConfirmDialog`, `ConfirmPasswordDialog`, `NetworkStatusPill`, `ProtectedRoute`, `QrCodeDisplay`, `StatusBadge`, `ErrorBoundary`, `FeedbackStates`)
- Feature Modules (`frontend/src/features/`): `attendance`, `violations`, `reports`, `registration`, `students`, `staff`, `devices`, `settings`, `backup`
- Pages (`frontend/src/pages/`): `LoginPage.tsx`, `AdminPage.tsx`, `TatibPage.tsx`, `PortalPage.tsx`, `RegisterPage.tsx`

### 5.3 Automated Test Suites (127 Tests — 25 Suites)
- **91 Existing Contract & Security Hardening Tests** (direfaktor berjalan penuh di atas SQLite `:memory:` via `dataStore`): `tests/{auth,attendance,backup-health,device-reports,hardening,rfid,security,users,violations}.test.ts`
- **36 New SQL, Concurrency, Cache, Storage & Integration Tests:**
  - `tests/security/sql-injection.test.ts` (5 tests)
  - `tests/concurrency/acid-concurrency.test.ts` (8 tests)
  - `tests/cache/redis-cache.test.ts` (5 tests)
  - `tests/storage/supabase-storage.test.ts` (6 tests)
  - `tests/database/sqlite-persistence.test.ts` (2 tests)
  - `tests/repositories/repositories.test.ts` (4 tests)
  - `tests/migration/migration-schema-parity.test.ts` (4 tests)
  - `tests/integration/live-smoke-and-esp32.test.ts` (2 tests)

---

## 6. Hasil Audit & Verifikasi Otomatis Terbaru (v4.0)

| Gate Verifikasi | Status | Bukti |
|---|---|---|
| Backend TypeScript (`npm run typecheck`) | **PASS** | `0 errors` (`strict: true`, `noUncheckedIndexedAccess: true`) |
| Extra Scripts/Adapters TypeScript | **PASS** | `0 errors` (`scripts/migrate.ts`, `netlify/functions/api.ts`, `drizzle.config.ts`) |
| Frontend TypeScript (`npm run typecheck:frontend`) | **PASS** | `0 errors` (`0 any`, `0 @ts-ignore`, `0 window.confirm/prompt`) |
| Production Build (`npm run build`) | **PASS** | `dist/server.js` & `dist/client/` terbentuk bersih tanpa warning chunk |
| Automated Tests (`npm test`) | **PASS** | **127/127 tests PASS** (91 existing + 36 new, 25 suites, 0 failed, 0 skipped), termasuk verifikasi `APP_VERSION === '4.0.0'` |
| SQLite CLI Migration (`npm run db:migrate`) | **PASS** | 15 tabel + index terbuat; read-back `WAL=wal`, `sync=FULL`, `FK=1`, `busy_timeout=5000ms` |
| Drizzle Kit Config Check (`drizzle-kit check`) | **PASS** | PostgreSQL & SQLite config valid (`Everything's fine`) |
| Live Smoke Test (`dist/server.js`) | **PASS** | `/api/health`, login, ESP32 sync/heartbeat/clock/tap IN & OUT, Portal Siswa `checkOut`, SPA & legacy `.html` routes, path traversal `404`, non-GET `405`, CORS allowlist |
| PowerShell Setup Script (`setup-windows.ps1`) | **PASS** | 100% ASCII, 0 parse error, seluruh fungsi memakai approved PowerShell verbs, 0 unused variable warning |
| Konsolidasi Dokumentasi Root | **PASS** | Tepat 3 file `.md` di root (`README.md`, `DOCUMENTATION.md`, `PROGRESS.md`) dengan 0 broken links |
| Live PostgreSQL / Supabase Migration Execution | **PENDING UAT** | Mesin uji tidak memiliki Docker/PostgreSQL lokal; migrasi PG, schema parity, RLS SQL, & driver config sudah lolos verifikasi statis + unit test — wajib dijalankan saat provisioning target |

---

## 7. Hal yang Tersisa untuk UAT Lapangan & Provisioning Produksi

1. **Provisioning & Uji Live PostgreSQL / Supabase:**
   - Jalankan `DB_DRIVER=postgres DIRECT_URL=... npm run db:migrate -- --supabase-rls` pada proyek Supabase/PostgreSQL target.
   - Verifikasi via SQL Editor Supabase: `SELECT current_user, rolbypassrls FROM pg_roles WHERE rolname = current_user;` dan `SELECT tablename, rowsecurity FROM pg_tables WHERE schemaname = 'public' ORDER BY tablename;` (pastikan 15 tabel `rowsecurity = true`).
   - Verifikasi `GET https://<domain>/api/health` (`200 OK`, `"version": "4.0.0"`).
2. **Uji Docker Build & Compose:** Jalankan `docker compose up -d --build` (dan `--profile redis` bila memakai Redis lokal) di host yang memiliki Docker Engine.
3. **Uji Perangkat Fisik Termux ARM64 & Hardware ESP32:**
   - Pastikan perangkat Termux memiliki Node.js **v22.5+** dan jalankan `bash setup-termux.sh` + `npm test`.
   - Uji fisik 4–6 unit ESP32 (sync `text/plain`, heartbeat, tap kartu masuk/pulang, retry `txId` offline, dan mode `Scan ESP32` UID capture).
4. **Uji Interaktif Browser Mobile:**
   - Uji kamera QR scanner (`QrScannerDialog` memerlukan konteks HTTPS di perangkat mobile non-localhost).
   - Uji fitur salin rekap WhatsApp, unduh CSV/Backup JSON, preview media lampiran laporan, dan sinkronisasi antrean offline (`v2_offline_queue`).

---

## 8. Panduan Handoff untuk Sesi AI / Tim Berikutnya

Sesi AI maupun engineer berikutnya cukup membaca **2 dokumen utama** untuk memahami seluruh sistem secara lengkap:
1. **[PROGRESS.md](PROGRESS.md)** (dokumen ini) — status rilis, riwayat evolusi, keputusan arsitektur, matriks paritas, dan daftar item UAT tersisa.
2. **[DOCUMENTATION.md](DOCUMENTATION.md)** — kontrak API & hardware ESP32 (frozen), arsitektur Multi-Database SQL, ERD & kamus 15 tabel, Optional Redis Cache, Storage bukti, dan matriks keamanan.
3. *(Untuk setup/deploy cepat)* **[README.md](README.md)**.

**Aturan Emas Saat Mengembangkan Fitur Baru di v4.0+:**
- **Jangan merusak kontrak beku:** `/api/*`, protokol ESP32 (`GET /api/device?action=sync`, `POST /api/device`, `POST /api/attendance`), `BACKUP_VERSION = 1`, `kesiswaan-smada/year-archive` `version: 1`, `localStorage` keys (`v2_token`, `v2_user`, `v2_offline_queue`), dan `DB_PREFIX`.
- **Akses database hanya lewat Domain Repositories (`api/_db/repositories/*`):** Dilarang menulis raw SQL atau mengakses driver PG/SQLite langsung dari API handler.
- **Pertahankan paritas PostgreSQL & SQLite:** Setiap perubahan skema wajib diperbarui di `api/_db/schema/pg.ts`, `api/_db/schema/sqlite.ts`, serta migrasi SQL di `drizzle/` dan `drizzle/sqlite/`.
- **Gerbang verifikasi wajib sebelum rilis:**
  ```sh
  npm run typecheck && npm run typecheck:frontend && npm run build && npm test
  ```
