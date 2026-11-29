import { Badge, type BadgeProps } from '@/components/ui/badge';
import type { AttendanceDisplayStatus } from '@shared/attendance';
import type { SanctionLevel } from '@shared/auth';
import type { ReportStatus } from '@shared/reports';
import type { ViolationStatus } from '@shared/violations';

const ATTENDANCE_VARIANT: Record<AttendanceDisplayStatus, BadgeProps['variant']> = {
  HADIR: 'success',
  TERLAMBAT: 'warning',
  SAKIT: 'info',
  IZIN: 'info',
  ALFA: 'destructive',
  BELUM_TAP: 'muted'
};

export function AttendanceStatusBadge({ status }: { status: AttendanceDisplayStatus }) {
  return <Badge variant={ATTENDANCE_VARIANT[status] ?? 'muted'}>{status.replace('_', ' ')}</Badge>;
}

const VIOLATION_VARIANT: Record<ViolationStatus, BadgeProps['variant']> = {
  approved: 'success',
  pending: 'warning',
  rejected: 'destructive'
};

const VIOLATION_LABEL: Record<ViolationStatus, string> = {
  approved: 'Disetujui',
  pending: 'Menunggu ACC',
  rejected: 'Ditolak'
};

export function ViolationStatusBadge({ status }: { status: ViolationStatus }) {
  return <Badge variant={VIOLATION_VARIANT[status]}>{VIOLATION_LABEL[status]}</Badge>;
}

const REPORT_VARIANT: Record<ReportStatus, BadgeProps['variant']> = {
  valid: 'success',
  pending: 'warning',
  rejected: 'destructive'
};

const REPORT_LABEL: Record<ReportStatus, string> = {
  valid: 'Valid',
  pending: 'Menunggu Verifikasi',
  rejected: 'Ditolak'
};

export function ReportStatusBadge({ status }: { status: ReportStatus }) {
  return <Badge variant={REPORT_VARIANT[status]}>{REPORT_LABEL[status]}</Badge>;
}

const SANCTION_VARIANT: Record<SanctionLevel, BadgeProps['variant']> = {
  Aman: 'success',
  Ringan: 'info',
  Sedang: 'warning',
  Berat: 'destructive'
};

export function SanctionBadge({ level, label }: { level: SanctionLevel; label: string }) {
  return <Badge variant={SANCTION_VARIANT[level]}>{label}</Badge>;
}
