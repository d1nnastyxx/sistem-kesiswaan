import type { MemberType } from './users.js';

export type StaffRole = 'super_admin' | 'tatib' | 'viewer';
export type UserRole = 'root_admin' | StaffRole | 'user';

export interface StaffRecord {
  fullName: string;
  role: StaffRole;
  active: boolean;
  passHash: string;
  tokenVersion?: number;
}

export interface StaffSummary {
  username: string;
  fullName: string;
  role: StaffRole;
  active: boolean;
}

export interface AuthUser {
  id: string;
  fullName: string;
  role: UserRole;
  kelas?: string;
  type?: MemberType;
  iat?: number;
  tokenVersion?: number;
}

export interface Session extends AuthUser {
  token: string;
}

export interface AuditLog {
  time: string;
  actor: string;
  role: UserRole;
  action: string;
  target: string;
  detail: string;
}

export type SanctionLevel = 'Aman' | 'Ringan' | 'Sedang' | 'Berat';

export interface SanctionRule {
  readonly min: number;
  readonly max: number;
  readonly level: Exclude<SanctionLevel, 'Aman'>;
  readonly label: string;
}

export interface SanctionStatus {
  readonly level: SanctionLevel;
  readonly label: string;
  readonly min?: number;
  readonly max?: number;
}

export interface StoredConfig {
  lateLimit?: string;
  checkoutStart?: string;
  duplicateGapMin?: number;
  latePoints?: number;
  maxReportsPerDay?: number;
}

export interface AppConfig {
  schoolName: string;
  lateLimit: string;
  checkoutStart: string;
  duplicateGapMin: number;
  latePoints: number;
  maxReportsPerDay: number;
  sanctions: readonly SanctionRule[];
}

export interface WibTimestamp {
  full: string;
  date: string;
  time: string;
  hhmm: string;
}
