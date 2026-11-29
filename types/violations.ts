import type { Member } from './users.js';

export type ViolationCategory = 'Sikap Perilaku' | 'Kerajinan' | 'Kerapian';

export interface ViolationRule {
  readonly id: string;
  readonly category: ViolationCategory;
  readonly title: string;
  readonly points: number;
}

export type RewardGroup = 'Prestasi' | 'Pembinaan (>75 pt)';

export interface RewardRule {
  readonly id: string;
  readonly group: RewardGroup;
  readonly title: string;
  readonly points: number;
  readonly minPoints: number;
}

export type ViolationEntryType = 'violation' | 'reward';
export type ViolationStatus = 'pending' | 'approved' | 'rejected';

export interface ViolationRecord {
  id: string;
  type: ViolationEntryType;
  nisn: string;
  name: string;
  kelas: string;
  ruleTitle: string;
  points: number;
  notes: string;
  status: ViolationStatus;
  submittedBy: string;
  reviewedBy: string;
  reviewedAt?: string;
  createdAt: string;
}

export interface YearArchiveTicket {
  by: string;
  createdAt: string;
  members: number;
}

export interface YearArchive {
  schema: 'kesiswaan-smada/year-archive';
  version: 1;
  archiveId: string;
  schoolName: string;
  createdAt: string;
  createdBy: string;
  members: Array<Omit<Member, 'pinHash'>>;
  violations: ViolationRecord[];
}
