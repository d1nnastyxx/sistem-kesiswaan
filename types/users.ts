import type { SanctionStatus } from './auth.js';

export type MemberType = 'siswa' | 'guru';

/**
 * Data master anggota tersimpan di koleksi `members`.
 * KRITIS: `nisn` WAJIB bertipe `string` untuk menjaga angka 0 di depan (leading zero).
 */
export interface Member {
  nisn: string;
  name: string;
  kelas: string;
  type: MemberType;
  uid: string;
  pinHash: string;
  points: number;
  inviteCode?: string;
  registeredAt?: string;
}

export interface Student extends Member {
  type: 'siswa';
}

export interface Teacher extends Member {
  type: 'guru';
}

export interface PublicMember {
  nisn: string;
  name: string;
  kelas: string;
  type: MemberType;
  uid: string;
  points: number;
  sanction: SanctionStatus;
}

export interface PendingMember extends Member {
  inviteCode: string;
  registeredAt: string;
}

export type PublicPendingMember = Omit<PendingMember, 'pinHash'>;

/**
 * Struktur nilai pada koleksi `rfid_map`:
 * Disimpan sebagai objek `{ nisn }` agar Upstash Redis tidak mengonversi string numerik
 * menjadi number dan menghilangkan angka 0 di depan.
 */
export interface RfidMapping {
  nisn: string;
}

export interface RegistrationInvite {
  code: string;
  kelas: string;
  quota: number;
  used: number;
  active: boolean;
  createdAtMs: number;
  expiresAt: number;
  createdBy: string;
}

export interface PublicInviteInfo {
  code: string;
  kelas: string;
  remaining: number;
  expiresAt: number;
}

export interface BulkImportRow {
  nisn?: unknown;
  name?: unknown;
  kelas?: unknown;
  uid?: unknown;
  pin?: unknown;
  type?: unknown;
}

export interface BulkImportSkipped {
  nisn: string;
  reason: string;
}
