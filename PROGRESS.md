# PROGRESS — Migrasi Frontend Kesiswaan SMADA v2.4

Terakhir diperbarui: **2026-11-29**  
Status keseluruhan: **Migrasi Frontend Selesai & Terverifikasi (Siap UAT & Deployment)**

---

## 1. Status Terbaru

Seluruh 6 fase migrasi frontend dari arsitektur HTML/CSS/JS statis ke aplikasi React 19 + TypeScript Strict telah diselesaikan dan folder legacy `public/` di root telah dihapus bersih tanpa menimbulkan error.

| Fase / Area | Status | Ringkasan |
|---|---|---|
| **Phase 1 — Full Audit & Baseline** | Selesai | Audit menyeluruh selesai (`MIGRATION_AUDIT.md`), baseline `typecheck` & 84/84 tests PASS. |
| **Phase 2 — Frontend Foundation** | Selesai | Workspace `frontend/` dengan Vite 6, React 19, TypeScript strict, Tailwind CSS v4, shadcn/ui (Radix UI), PWA manifest & safe Service Worker. |
| **Phase 3 — Core Frontend Layer** | Selesai | `apiClient` terpusat, Offline Queue & Auto-Sync WIB, `AuthContext` + `ProtectedRoute`, Zod schemas, `ConfirmDialog` & `ConfirmPasswordDialog`, TanStack Query hooks, serta polling ESP32 UID scanner (`useEsp32Scanner`). |
| **Phase 4 — Migrasi 5 Halaman** | Selesai | `LoginPage`, `AdminPage` (5 tab lengkap), `TatibPage` (mobile-first + kamera QR scanner), `PortalPage`, dan `RegisterPage` + kompatibilitas route legacy `*.html` (`FEATURE_PARITY_REPORT.md`). |
| **Phase 5 — Production Integration** | Selesai | Integrasi ke `server.ts`, `vercel.json`, `package.json`, `Dockerfile`, `.dockerignore`, dan `scripts/dev.mjs`. |
| **Phase 6 — Verifikasi & QA** | Selesai | `npm run typecheck` PASS, `tsc --noEmit -p frontend/tsconfig.json` PASS, `npm run build` PASS (`dist/client`), `npm test` PASS 100% (84/84 tests), verifikasi live `dist/server.js` PASS (`MIGRATION_FINAL_REPORT.md`). |
| **Cleanup Legacy `public/`** | Selesai | Folder `public/` di root dihapus; referensi di `Dockerfile`, `server.ts`, dan `tsconfig.json` dibersihkan; seluruh test & live server check kembali PASS 100%. |

---

## 2. Keputusan Arsitektur

1. **Backend, Database & Hardware 100% Terkunci (Zero Breaking Changes)**
   - Tidak ada perubahan pada `api/*.ts`, `api/_db/*` (Upstash Redis / in-memory test), `types/*.ts`, maupun `tests/*.ts`.
   - Kontrak hardware ESP32 (`GET /api/device?action=sync` `text/plain`, `POST /api/device` heartbeat, `POST /api/attendance` tap, header `x-device-key`) tetap utuh.

2. **Isolated Frontend Workspace dengan Shared Types (`@shared/*`)**
   - Frontend berdiri di `frontend/` dengan `package.json` dan `tsconfig.json` sendiri agar tidak mengganggu konfigurasi `NodeNext` backend.
   - Shared types backend diakses langsung melalui path alias `@shared/*` → `../types/*` tanpa duplikasi definisi tipe.
   - Output build diarahkan ke `dist/client/` (code-splitting otomatis per halaman via `React.lazy` dan vendor chunks di `vite.config.ts`).

3. **Autentikasi & Keamanan**
   - Mempertahankan kontrak token opaque `x-auth-token` (`localStorage` `v2_token` & `v2_user`) agar kompatibel penuh dengan backend existing dan Offline Queue, ditambah verifikasi sesi otomatis via `GET /api/auth` saat aplikasi dimuat.
   - Seluruh `window.confirm()` dan `window.prompt()` digantikan dialog UI accessible (`ConfirmDialog` & `ConfirmPasswordDialog`).
   - Service Worker (`frontend/public/sw.js`) menggunakan strategi aman: hanya men-cache aset statis UI dan **tidak pernah** men-cache `/api/*` atau request ber-header autentikasi.

4. **Server State, Polling & Offline Sync**
   - Seluruh data fetching dan mutasi dikelola melalui TanStack Query v5 dengan query key factory terstruktur (`query-keys.ts`).
   - Polling UID scanner ESP32 (`/api/device?action=poll_uid`) berjalan via TanStack Query dengan `refetchInterval: 1500ms`, auto-expire 2 menit, pembatalan via `AbortSignal`, dan berhenti otomatis saat modal ditutup atau UID tertangkap.
   - Offline Queue (`v2_offline_queue`) dipertahankan untuk aksi tulis (`tap`, `manual`, `submit`, `add_reward`) dengan `txId` idempoten dan timestamp WIB.

5. **Zero CDN Runtime Dependencies**
   - Library `qrcode` (pembuatan QR undangan & QR identitas siswa) dan `jsqr` (pemindai QR kamera di Portal Tatib) dibundle langsung melalui npm/Vite, menggantikan script CDN eksternal.

6. **Hosting-Agnostic Static Serving & Legacy Compatibility**
   - `server.ts` melayani `dist/client/` dengan SPA fallback terbatas pada `GET`/`HEAD` tanpa ekstensi serta route legacy (`/*.html`), menolak metode non-GET (`405`), menolak path traversal (`404`), dan mempertahankan seluruh security headers.
   - `vercel.json` menyediakan redirect legacy `.html` (dengan query string `?code=...` terjaga) dan SPA rewrite yang mengecualikan `/api/*`.

---

## 3. Hal yang Belum Selesai / Belum Diuji di Lingkungan Nyata

1. **UAT Interaktif di Browser Nyata (Desktop & Mobile)**
   - Verifikasi visual dan interaksi penuh di browser (Chrome/Safari mobile) untuk seluruh alur: login, 5 tab Admin, salin format WA ke clipboard, modal preview gambar/video/audio, mode gelap/terang, serta tampilan responsif mobile.
2. **Pengujian Perangkat Fisik**
   - Uji langsung pemindai kamera QR di `/tatib` pada HP melalui HTTPS (akses kamera pada browser mobile mewajibkan origin HTTPS atau `localhost`).
   - Uji langsung tap kartu RFID fisik dari perangkat ESP32 ke mode `Scan ESP32` dan verifikasi auto-fill UID serta log kartu tidak dikenal.
3. **Verifikasi Build & Deploy Target Cloud/Container**
   - Eksekusi `docker compose up --build` pada mesin dengan Docker daemon aktif.
   - Uji deployment preview di Vercel untuk memastikan `installCommand`, `buildCommand`, `outputDirectory: "dist/client"`, serverless `/api/*.ts`, dan redirect `/register.html?code=...` berjalan sesuai ekspektasi.
4. **Penyelarasan Script Setup & Dokumentasi Umum**
   - `setup-termux.sh` dan `setup-windows.ps1` saat ini menjalankan `npm install` di root sebelum `npm run build`; perlu ditambahkan `npm --prefix frontend install` pada kedua script agar instalasi dari nol (fresh clone) otomatis memasang dependensi frontend.
   - `README.md` masih mencantumkan deskripsi frontend statis lama dan perlu diperbarui agar mencerminkan arsitektur React/Vite baru.

---

## 4. Langkah Berikutnya

1. **Update Script Setup & README**
   - Tambahkan instalasi dependensi `frontend/` (`npm --prefix frontend install`) di `setup-termux.sh` dan `setup-windows.ps1`, serta perbarui `README.md`.
2. **Jalankan UAT Lokal di Browser**
   - Jalankan `npm run build && npm start` (atau `npm run dev` untuk mode pengembangan) lalu uji langsung seluruh 5 peran (`root_admin`, `super_admin`, `viewer`, `tatib`, `user`) dan alur `/register.html?code=...`.
3. **Uji Integrasi Hardware & Penyimpanan Bukti**
   - Uji dengan perangkat ESP32 nyata (`sync`, `heartbeat`, `tap`, `Scan ESP32` `REG_CAPTURE`) dan uji upload bukti laporan (DataURL fallback, Vercel Blob, atau Google Drive bila diaktifkan).
4. **Verifikasi Deployment Produksi**
   - Lakukan deploy staging/preview di Vercel dan/atau uji `docker compose up --build` di VPS/Docker, pastikan seluruh variabel lingkungan produksi (`UPSTASH_REDIS_*`, `ADMIN_PASS`, `AUTH_SALT`, `DEVICE_KEY`) terkonfigurasi aman sebelum go-live.
