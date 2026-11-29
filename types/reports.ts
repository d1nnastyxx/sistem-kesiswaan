import type { UserRole } from './auth.js';

export interface Evidence {
  name: string;
  type: string;
  url: string;
  driveId?: string;
}

export type ReportStatus = 'pending' | 'valid' | 'rejected';

export interface ReportRecord {
  id: string;
  reporterId: string;
  reporterName: string;
  reporterRole: UserRole;
  reportedNisn: string;
  reportedName: string;
  reportedKelas: string;
  chronology: string;
  evidences: Evidence[];
  status: ReportStatus;
  reviewNote?: string;
  reviewedBy?: string;
  reviewedAt?: string;
  createdAt: string;
}

export type AnonymousReportRecord = Omit<ReportRecord, 'reporterId' | 'reporterName'>;
