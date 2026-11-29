# FEATURE PARITY REPORT — Kesiswaan SMADA v2.4

Perbandingan menyeluruh antara frontend lama (`public/*.html`, `public/app.js`) dan frontend modern React 19 + TypeScript (`frontend/`).

Definisi Status:
- `VERIFIED`: Implementasi lengkap, lolos strict TypeScript + Vite build, serta alur kontrak HTTP/API/SPA/routing-nya telah diuji langsung terhadap server produksi (`dist/server.js`) dan/atau test suite `npm test` (84/84 PASS).
- `IMPLEMENTED`: Implementasi lengkap, lolos strict TypeScript + Vite build, namun memerlukan interaksi perangkat fisik / UI browser interaktif (seperti kamera QR fisik, clipboard browser, atau tap kartu ESP32 fisik) untuk pengujian manual akhir.
- `BLOCKED`: Terhalang kendala eksternal.

---

## 1. Login (`/`)

| Fitur | Implementasi Baru | Status |
|---|---|---|
| Staff Login (Username + Password) | `LoginPage.tsx` + `staffLoginSchema` + `POST /api/auth` | VERIFIED |
| Student Login (NISN + PIN) | `LoginPage.tsx` + `studentLoginSchema` + `POST /api/auth` | VERIFIED |
| Token `x-auth-token` & Session Restore | `AuthContext.tsx` + `apiClient` + `GET /api/auth` | VERIFIED |
| Auto-redirect berdasarkan role (`root_admin`, `super_admin`, `viewer`, `tatib`, `user`) | `getHomeRouteForRole()` + `ProtectedRoute.tsx` | IMPLEMENTED |
| Centralized Logout | `AppShell.tsx` + `AuthContext.logout()` (`POST /api/auth` `logout`) | VERIFIED |

## 2. Admin Dashboard (`/admin`)

| Tab / Modul | Fitur | Implementasi Baru | Status |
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
| **Tab 3: Laporan Rahasia** | Modal preview gambar, video, audio, dokumen + download lampiran | `ReportsTab.tsx` `Dialog` media viewer | IMPLEMENTED |
| **Tab 3: Laporan Rahasia** | Validasi laporan (+poin via dialog) & Tolak laporan | `ReportsTab.tsx` + `verifyReportSchema` + `ConfirmDialog` | VERIFIED |
| **Tab 4: Link Register & ACC** | Buat invitation link per kelas + kuota + masa aktif + QR Code (bundled `qrcode`) | `RegistrationTab.tsx` + `QrCodeDisplay` | VERIFIED |
| **Tab 4: Link Register & ACC** | Daftar invitation link, Salin link, Preview QR, Tutup/Revoke link | `RegistrationTab.tsx` + `ConfirmDialog` | VERIFIED |
| **Tab 4: Link Register & ACC** | Antrean verifikasi pendaftar: ACC satuan, Tolak, ACC Semua | `RegistrationTab.tsx` + `usePendingReviewMutation` + `useApproveAllPendingMutation` | VERIFIED |
| **Tab 5A: Master Siswa & Guru** | Tambah/Edit siswa & guru, NISN numerik (leading zero terjaga), PIN 4–6 digit, Import massal CSV | `MasterStudentSection.tsx` + `memberSchema` | VERIFIED |
| **Tab 5B: ESP32 UID Scanner** | Polling `/api/device?action=poll_uid` via TanStack Query (1500ms, auto-expire 2 menit, stop saat tutup/selesai, tanpa duplikasi) | `useEsp32Scanner.ts` + Scan Dialog di `MasterStudentSection.tsx` | VERIFIED |
| **Tab 5C: Staff Management** | Tambah akun, Reset password, Aktif/Nonaktif, Hapus, `ConfirmPasswordDialog`, kotak salin kredensial, Audit Log, proteksi `super_admin` khusus `root_admin` | `StaffManagementSection.tsx` | VERIFIED |
| **Tab 5D: Multi-Device Monitoring** | Monitoring perangkat ESP32, status Online/Offline, antrean offline, IP, terakhir sync | `Esp32DeviceSection.tsx` (`refetchInterval: 15000`) | VERIFIED |
| **Tab 5E: Multi-WiFi Config** | 2 prioritas + 3 cadangan WiFi (khusus `root_admin`) | `Esp32DeviceSection.tsx` + `wifiConfigSchema` | VERIFIED |
| **Tab 5F: Unknown Card Logs** | Daftar kartu asing, Pakai UID (auto-fill form siswa), Bersihkan Log Asing (tanpa password) | `Esp32DeviceSection.tsx` + `AdminPage.tsx` | VERIFIED |
| **Tab 5G: Critical Log Cleanup** | Hapus log absensi/pelanggaran/laporan/audit (khusus `root_admin`, konfirmasi bertingkat + password) | `SystemConfigSection.tsx` + `ConfirmPasswordDialog` | VERIFIED |
| **Tab 5H: Backup & Restore** | Download Snapshot JSON (opsional rentang tanggal) + Restore JSON (`replace`/`merge`, khusus `root_admin`, konfirmasi bertingkat + password) | `BackupRestoreSection.tsx` + `ConfirmPasswordDialog` | VERIFIED |
| **Tab 5I: Student Management** | Daftar siswa & guru, poin 0–250, status sanksi, Edit, Hapus (`ConfirmDialog`) | `MasterStudentSection.tsx` | VERIFIED |
| **Tab 5 (System Config)** | Pengaturan batas terlambat, jam pulang, jeda tap, poin telat, maks laporan/hari | `SystemConfigSection.tsx` + `useSaveConfigMutation` | VERIFIED |

## 3. Portal Tatib / UKS (`/tatib`)

| Fitur | Implementasi Baru | Status |
|---|---|---|
| Akses `tatib`, `super_admin`, `root_admin` | `ProtectedRoute` + `TatibPage.tsx` | VERIFIED |
| Input absensi manual (`TAP_QR`, `SAKIT`, `IZIN`, `ALFA`) dengan tombol besar mobile-first | `TatibPage.tsx` | VERIFIED |
| Scan QR identitas siswa (kamera real-time `jsqr` + fallback NISN manual) | `QrScannerDialog.tsx` | IMPLEMENTED |
| Input pelanggaran lapangan + pencarian cepat aturan resmi | `TatibPage.tsx` + `useSubmitViolationMutation` | VERIFIED |

## 4. Portal Siswa (`/portal`)

| Fitur | Implementasi Baru | Status |
|---|---|---|
| Profil siswa, total poin (0–250) & status sanksi | `PortalPage.tsx` + `useStudentProfileQuery` | VERIFIED |
| QR identitas siswa (`me.nisn`, bundled `qrcode`) | `PortalPage.tsx` + `QrCodeDisplay` | IMPLEMENTED |
| Riwayat pelanggaran & riwayat absensi saya | `PortalPage.tsx` | VERIFIED |
| Form laporan rahasia + upload maks 5 lampiran bukti (`init_upload` → `gdrive` / `upload_vercel`) | `PortalPage.tsx` + `apiClient.uploadEvidence` | VERIFIED |
| Riwayat status laporan saya (anonim) | `PortalPage.tsx` + `useStudentReportsQuery` | VERIFIED |

## 5. Pendaftaran Mandiri (`/register` & `/register.html?code=...`)

| Fitur | Implementasi Baru | Status |
|---|---|---|
| Validasi invitation code (`GET /api/users?invite=`) + info sisa kuota & masa aktif | `RegisterPage.tsx` + `useInviteInfoQuery` | VERIFIED |
| Kelas terkunci, NISN tepat 10 digit, Nama ≥ 3, PIN 4–6 digit | `RegisterPage.tsx` + `selfRegisterSchema` | VERIFIED |
| Kompatibilitas `/register.html?code=...` mempertahankan query parameter `code` | `LegacyRedirect` di `router.tsx` + `server.ts` + `vercel.json` | VERIFIED |

## 6. Cross-Cutting Parity & Improvements

| Fitur | Implementasi Baru | Status |
|---|---|---|
| Legacy routes (`/admin.html`, `/portal.html`, `/tatib.html`, `/register.html`, `/index.html`) | `router.tsx` + `server.ts` + `vercel.json` | VERIFIED |
| Offline Queue & Auto-Sync (`v2_offline_queue`, `txId`, `offlineTime` WIB, `NetworkStatusPill`) | `offline-queue.ts` + `api-client.ts` + `NetworkStatusPill.tsx` | IMPLEMENTED |
| Zero `window.confirm()` / `window.prompt()` | `ConfirmDialog` + `ConfirmPasswordDialog` | VERIFIED |
| Zero CDN runtime dependency | `qrcode` & `jsqr` dibundle lokal via Vite | VERIFIED |
| PWA Manifest & Safe Service Worker (never caches `/api/*` or auth headers) | `frontend/public/manifest.json` + `frontend/public/sw.js` | VERIFIED |
