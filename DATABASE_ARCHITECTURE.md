# Arsitektur Database-Agnostic & Panduan Portabilitas Adapter

> Dokumen teknis untuk pengembang backend Kesiswaan-SMADA v2.4 (TypeScript).

## 1. Pola Ports & Adapters (Hexagonal Architecture)

Seluruh akses database di aplikasi **wajib** melalui satu pintu gerbang (`api/_db.ts`). Handler di `api/*.ts` dan utilitas di `api/_core.ts` tidak boleh mengimpor driver database secara langsung (`@upstash/redis`, `mysql2`, `pg`, `mongodb`, `better-sqlite3`, dll.).

```text
api/
├── _db.ts                    # Gateway tunggal: mengekspor `db: DatabaseAdapter`
└── _db/
    ├── contracts.ts          # Kontrak DatabaseAdapter, DatabaseProvider, DatabaseCapabilities
    ├── errors.ts             # DatabaseError, DatabaseConfigError, UnsupportedProviderError, UnsupportedOperationError
    ├── factory.ts            # resolveDatabaseProvider() & createDatabaseAdapter()
    └── adapters/
        ├── redis.ts          # Adapter produksi aktif (Upstash Redis, lazy import)
        └── memory.ts         # Adapter in-memory (testing offline, meniru serialisasi Upstash)
```

### Konfigurasi Provider

| Env Var | Prioritas | Default | Nilai Aktif | Nilai Planned (Future) |
|---|---|---|---|---|
| `DB_PROVIDER` | 1 | `redis` | `redis`, `memory` | `mysql`, `postgres`, `mongodb`, `sqlite` |
| `DB_DRIVER` | 2 (legacy alias) | `redis` | `redis`, `memory` | — |
| `DB_PREFIX` | — | `v2` | string prefix key | tabel/collection prefix opsional |

- Provider yang belum diimplementasikan (`mysql`, `postgres`, `mongodb`, `sqlite`) atau tidak dikenal akan **gagal cepat** dengan `UnsupportedProviderError` — **tidak ada fallback diam-diam** ke Redis.

---

## 2. Semantic Guarantees yang Wajib Dipenuhi Setiap Adapter Baru

Setiap adapter masa depan (SQL maupun NoSQL) **wajib** mempertahankan jaminan perilaku berikut, terlepas dari struktur penyimpanan internalnya:

| Operasi Kritis | Redis (Saat Ini) | Persyaratan Adapter SQL (MySQL/PostgreSQL/SQLite) | Persyaratan Adapter MongoDB |
|---|---|---|---|
| **NISN leading zero** | `members` & `rfid_map` (`{ nisn }`) disimpan string | Kolom `nisn VARCHAR(18) PRIMARY KEY` (DILARANG `BIGINT`/`INT`) | Field `nisn: string` dengan JSON Schema validation |
| **UID uniqueness** | Cek duplikasi + hash `rfid_map[uid]` | `UNIQUE INDEX idx_members_uid (uid)` (partial/filtered index untuk non-empty) | Unique sparse/partial index `{ uid: 1 }` |
| **Idempotensi `txId`** | `SET tx:<id> ... NX EX 86400` atomik | Tabel `tx_locks(tx_id VARCHAR(64) PRIMARY KEY, payload JSON, expires_at TIMESTAMP)` + `INSERT ... ON CONFLICT DO NOTHING` | Collection `tx_locks` dengan unique index `_id: txId` + TTL index `expiresAt` |
| **Rate limiting** | `INCR rl:<key>` + `EXPIRE` | Atomic `INSERT ... ON CONFLICT DO UPDATE SET count = count + 1` per window | `findOneAndUpdate(..., { $inc: { count: 1 } }, { upsert: true })` + TTL index |
| **Poin & pelanggaran** | Read-modify-write + `clamp(0..250)` | Transaksi SQL `SELECT ... FOR UPDATE` atau `UPDATE ... SET points = LEAST(250, GREATEST(0, points + ?))` | `findOneAndUpdate` dalam multi-document session / aggregation pipeline |
| **Kuota pendaftaran** | Hash `invites` + `used + 1` | `UPDATE invites SET used = used + 1 WHERE code = ? AND active = 1 AND used < quota` | `findOneAndUpdate({ code, active: true, $expr: { $lt: ["$used", "$quota"] } }, { $inc: { used: 1 } })` |
| **TTL (sesi, reg_mode, pending_uid, txId)** | Native Redis `EX` | Kolom `expires_at` + filter `expires_at > NOW()` pada query baca + job cleanup periodik | MongoDB TTL index pada `expiresAt` |
| **Audit log & riwayat** | Redis `LPUSH` + `LTRIM` | Tabel append-only berindeks `(created_at DESC)` | Capped collection atau indeks `{ createdAt: -1 }` |
| **Timezone & timestamp** | String WIB `YYYY-MM-DD HH:MM:SS` (`UTC+7`) | Simpan string WIB atau konversi eksplisit ke WIB saat serialisasi agar kontrak API & ESP32 identik | Sama |
| **Backup snapshot** | `GET/POST /api/backup` (`schema: kesiswaan-smada/backup`, `v1`) | Mapper export/import harus menghasilkan & menerima format `BackupSnapshot` yang persis sama | Sama |

---

## 3. Pemetaan Koleksi Redis → Relational & Document

| Key Redis (`<DB_PREFIX>:*`) | Tipe Redis | Tabel Relasional (SQL) | Collection (MongoDB) | Indeks Wajib |
|---|---|---|---|---|
| `members` | Hash (`nisn -> Member`) | `members` | `members` | PK `nisn`, UNIQUE `uid` (non-null), `kelas` |
| `pending_members` | Hash (`nisn -> PendingMember`) | `pending_members` | `pending_members` | PK `nisn`, `invite_code` |
| `rfid_map` | Hash (`uid -> { nisn }`) | Opsional (tercakup oleh `members.uid`) | Opsional (tercakup oleh `members.uid`) | UNIQUE `uid` |
| `staff` | Hash (`username -> StaffRecord`) | `staff` | `staff` | PK `username` |
| `invites` | Hash (`code -> RegistrationInvite`) | `invites` | `invites` | PK `code`, `active`, `expires_at` |
| `devices` | Hash (`deviceId -> DeviceInfo`) | `devices` | `devices` | PK `device_id`, `last_seen` |
| `att:<YYYY-MM-DD>` | Hash (`nisn -> AttendanceRecord`) | `attendance` | `attendance` | UNIQUE `(date, nisn)`, `(date, kelas)` |
| `att_user:<nisn>` | List (`AttendanceRecord[]`) | Query `attendance WHERE nisn = ? ORDER BY date DESC` | Query `{ nisn }` sort `{ date: -1 }` | `(nisn, date DESC)` |
| `violations` | List (`ViolationRecord[]`) | `violations` | `violations` | PK `id`, `(nisn, status)`, `created_at DESC` |
| `reports` | List (`ReportRecord[]`) | `reports` | `reports` | PK `id`, `reporter_id`, `status`, `created_at DESC` |
| `audit_staff` | List (`AuditLog[]`) | `audit_logs` | `audit_logs` | `time DESC`, `action` |
| `unknown_logs` | List (`UnknownUidLog[]`) | `unknown_uid_logs` | `unknown_uid_logs` | `time DESC`, `uid` |
| `config`, `device_wifi` | String JSON | `kv_settings (key PK, value JSON)` | `settings` | PK `key` |
| `sess:*`, `tx:*`, `rl:*`, `reg_mode`, `pending_uid`, `rep_limit:*`, `year_archive_ticket:*` | String + TTL | `ephemeral_kv (key PK, value JSON, expires_at)` | `ephemeral_kv` (TTL index) | PK `key`, `expires_at` |

---

## 4. Cara Menambahkan Adapter Baru di Masa Depan

1. Buat file `api/_db/adapters/<provider>.ts` yang mengimplementasikan `DatabaseAdapter` dari `api/_db/contracts.ts`.
2. Deklarasikan `capabilities` secara jujur (jangan mengklaim dukungan transaksi/TTL jika tidak tersedia).
3. Daftarkan provider di `api/_db/factory.ts`.
4. Jalankan seluruh suite pengujian (`npm test`) terhadap adapter baru tersebut — seluruh 80+ test harus lulus tanpa mengubah satu baris pun di `api/*.ts` maupun `API_CONTRACT.md`.
