import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiClient } from '@/lib/api-client';
import { APP_CONSTANTS } from '@/lib/constants';
import type {
  AddRewardResponse,
  AdminReportsResponse,
  ApproveAllPendingResponse,
  AttendanceHistoryResponse,
  AttendanceRecapResponse,
  AuthSessionResponse,
  BackupSnapshot,
  BulkImportResponse,
  CreateInviteResponse,
  DeviceStatusResponse,
  HealthResponse,
  ManualAttendanceResponse,
  OfflineQueuedResponse,
  PublicInviteInfo,
  ResetYearResponse,
  RestoreBackupResponse,
  SaveConfigResponse,
  SaveWifiResponse,
  SelfRegisterResponse,
  StaffUsersResponse,
  StaffViolationsResponse,
  StudentProfileResponse,
  StudentReportsResponse,
  StudentViolationsResponse,
  SubmitReportResponse,
  SubmitViolationResponse,
  TapResponse,
  VerifyReportResponse,
  YearArchive
} from '@/types/api-responses';
import type { AttendanceStatus } from '@shared/attendance';
import type { BackupMode } from '@shared/api';
import type { StaffRole } from '@shared/auth';
import type { Evidence } from '@shared/reports';
import type { BulkImportRow, MemberType } from '@shared/users';
import { queryKeys } from './query-keys';

export function useAuthSessionQuery(enabled = true) {
  return useQuery({
    queryKey: queryKeys.auth.session(),
    queryFn: ({ signal }) => apiClient.get<AuthSessionResponse>('/auth', { signal }),
    enabled
  });
}

export function useHealthQuery(enabled = true) {
  return useQuery({
    queryKey: queryKeys.health.all,
    queryFn: ({ signal }) => apiClient.get<HealthResponse>('/health', { signal, skipAuth: true }),
    enabled,
    refetchInterval: 30_000
  });
}

export function useAttendanceRecapQuery(date: string, kelas: string, enabled = true) {
  return useQuery({
    queryKey: queryKeys.attendance.recap(date, kelas),
    queryFn: ({ signal }) => {
      const qs = new URLSearchParams();
      if (date) qs.set('date', date);
      if (kelas.trim()) qs.set('kelas', kelas.trim());
      return apiClient.get<AttendanceRecapResponse>(`/attendance?${qs.toString()}`, { signal });
    },
    enabled
  });
}

export function useStudentAttendanceQuery(enabled = true) {
  return useQuery({
    queryKey: queryKeys.attendance.history(),
    queryFn: ({ signal }) => apiClient.get<AttendanceHistoryResponse>('/attendance', { signal }),
    enabled
  });
}

export function useStaffUsersQuery(enabled = true) {
  return useQuery({
    queryKey: queryKeys.users.staffList(),
    queryFn: ({ signal }) => apiClient.get<StaffUsersResponse>('/users', { signal }),
    enabled
  });
}

export function useStudentProfileQuery(enabled = true) {
  return useQuery({
    queryKey: queryKeys.users.studentProfile(),
    queryFn: ({ signal }) => apiClient.get<StudentProfileResponse>('/users', { signal }),
    enabled
  });
}

export function useInviteInfoQuery(code: string) {
  return useQuery({
    queryKey: queryKeys.users.invite(code),
    queryFn: ({ signal }) =>
      apiClient.get<PublicInviteInfo>(`/users?invite=${encodeURIComponent(code)}`, {
        signal,
        skipAuth: true,
        skipUnauthorizedRedirect: true
      }),
    enabled: Boolean(code.trim()),
    retry: false
  });
}

export function useStaffViolationsQuery(enabled = true) {
  return useQuery({
    queryKey: queryKeys.violations.staff(),
    queryFn: ({ signal }) => apiClient.get<StaffViolationsResponse>('/violations', { signal }),
    enabled
  });
}

export function useStudentViolationsQuery(enabled = true) {
  return useQuery({
    queryKey: queryKeys.violations.student(),
    queryFn: ({ signal }) => apiClient.get<StudentViolationsResponse>('/violations', { signal }),
    enabled
  });
}

export function useAdminReportsQuery(enabled = true) {
  return useQuery({
    queryKey: queryKeys.reports.admin(),
    queryFn: ({ signal }) => apiClient.get<AdminReportsResponse>('/reports', { signal }),
    enabled
  });
}

export function useStudentReportsQuery(enabled = true) {
  return useQuery({
    queryKey: queryKeys.reports.student(),
    queryFn: ({ signal }) => apiClient.get<StudentReportsResponse>('/reports', { signal }),
    enabled
  });
}

export function useDeviceStatusQuery(enabled = true, poll = false) {
  return useQuery({
    queryKey: queryKeys.devices.status(),
    queryFn: ({ signal }) => apiClient.get<DeviceStatusResponse>('/device', { signal }),
    enabled,
    refetchInterval: poll ? APP_CONSTANTS.DEVICE_MONITOR_POLL_MS : false
  });
}

// ==========================================
// MUTATIONS
// ==========================================

export function useAttendanceTapMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (payload: { nisn?: string; uid?: string }) =>
      apiClient.post<TapResponse | OfflineQueuedResponse>('/attendance', {
        action: 'tap',
        ...payload
      }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: queryKeys.attendance.all });
    }
  });
}

export function useManualAttendanceMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (payload: { nisn: string; status: AttendanceStatus; date?: string; notes?: string }) =>
      apiClient.post<ManualAttendanceResponse | OfflineQueuedResponse>('/attendance', {
        action: 'manual',
        ...payload
      }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: queryKeys.attendance.all });
    }
  });
}

export function useSubmitViolationMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (payload: { nisn: string; ruleTitle: string; points: number; notes?: string }) =>
      apiClient.post<SubmitViolationResponse | OfflineQueuedResponse>('/violations', {
        action: 'submit',
        ...payload
      }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: queryKeys.violations.all });
      void qc.invalidateQueries({ queryKey: queryKeys.users.all });
    }
  });
}

export function useAddRewardMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (payload: { nisn: string; rewardId: string; notes?: string }) =>
      apiClient.post<AddRewardResponse | OfflineQueuedResponse>('/violations', {
        action: 'add_reward',
        ...payload
      }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: queryKeys.violations.all });
      void qc.invalidateQueries({ queryKey: queryKeys.users.all });
    }
  });
}

export function useReviewViolationMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (payload: { id: string; decision: 'approved' | 'rejected' }) =>
      apiClient.post<{ ok: true }>('/violations', { action: 'review', ...payload }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: queryKeys.violations.all });
      void qc.invalidateQueries({ queryKey: queryKeys.users.all });
    }
  });
}

export function useExportYearArchiveMutation() {
  return useMutation({
    mutationFn: () => apiClient.get<YearArchive>('/violations?export=archive')
  });
}

export function useResetYearPointsMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (archiveId: string) =>
      apiClient.post<ResetYearResponse>('/violations', { action: 'reset_year', archiveId }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: queryKeys.users.all });
      void qc.invalidateQueries({ queryKey: queryKeys.violations.all });
      void qc.invalidateQueries({ queryKey: queryKeys.auth.all });
    }
  });
}

export function useSubmitReportMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (payload: {
      reportedNisn?: string;
      reportedName?: string;
      reportedKelas?: string;
      chronology: string;
      evidences: Evidence[];
    }) =>
      apiClient.post<SubmitReportResponse | OfflineQueuedResponse>('/reports', {
        action: 'submit',
        ...payload
      }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: queryKeys.reports.all });
    }
  });
}

export function useVerifyReportMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (payload: {
      id: string;
      decision: 'valid' | 'rejected';
      points?: number;
      ruleTitle?: string;
      reviewNote?: string;
    }) => apiClient.post<VerifyReportResponse>('/reports', { action: 'verify', ...payload }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: queryKeys.reports.all });
      void qc.invalidateQueries({ queryKey: queryKeys.violations.all });
      void qc.invalidateQueries({ queryKey: queryKeys.users.all });
    }
  });
}

export function useCreateInviteMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (payload: { kelas: string; quota: number; hours: number }) =>
      apiClient.post<CreateInviteResponse>('/users', { action: 'create_invite', ...payload }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: queryKeys.users.all });
    }
  });
}

export function useRevokeInviteMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (code: string) =>
      apiClient.post<{ ok: true }>('/users', { action: 'revoke_invite', code }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: queryKeys.users.all });
    }
  });
}

export function usePendingReviewMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (payload: { action: 'approve_pending' | 'reject_pending'; nisn: string }) =>
      apiClient.post<{ ok: true }>('/users', payload),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: queryKeys.users.all });
      void qc.invalidateQueries({ queryKey: queryKeys.attendance.all });
    }
  });
}

export function useApproveAllPendingMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () =>
      apiClient.post<ApproveAllPendingResponse>('/users', { action: 'approve_all_pending' }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: queryKeys.users.all });
      void qc.invalidateQueries({ queryKey: queryKeys.attendance.all });
    }
  });
}

export function useSelfRegisterMutation() {
  return useMutation({
    mutationFn: (payload: { code: string; nisn: string; name: string; pin: string }) =>
      apiClient.post<SelfRegisterResponse>(
        '/users',
        { action: 'self_register', ...payload },
        { skipAuth: true, skipUnauthorizedRedirect: true, allowOfflineQueue: false }
      )
  });
}

export function useSaveMemberMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (payload: {
      nisn: string;
      name: string;
      kelas?: string;
      type?: MemberType;
      uid?: string;
      pin?: string;
    }) => apiClient.post<{ ok: true }>('/users', { action: 'save', ...payload }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: queryKeys.users.all });
      void qc.invalidateQueries({ queryKey: queryKeys.attendance.all });
    }
  });
}

export function useBulkImportMembersMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (rows: BulkImportRow[]) =>
      apiClient.post<BulkImportResponse>('/users', { action: 'bulk_import', rows }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: queryKeys.users.all });
      void qc.invalidateQueries({ queryKey: queryKeys.attendance.all });
    }
  });
}

export function useDeleteMemberMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (nisn: string) =>
      apiClient.post<{ ok: true }>('/users', { action: 'delete', nisn }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: queryKeys.users.all });
      void qc.invalidateQueries({ queryKey: queryKeys.attendance.all });
    }
  });
}

export function useSaveStaffMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (payload: {
      username: string;
      fullName: string;
      role: StaffRole;
      password: string;
      confirmPassword: string;
    }) => apiClient.post<{ ok: true }>('/auth', { action: 'save_staff', ...payload }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: queryKeys.auth.all });
    }
  });
}

export function useResetStaffPasswordMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (payload: { username: string; newPassword: string; confirmPassword: string }) =>
      apiClient.post<{ ok: true }>('/auth', { action: 'reset_staff_password', ...payload }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: queryKeys.auth.all });
    }
  });
}

export function useToggleStaffMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (payload: { username: string; confirmPassword: string }) =>
      apiClient.post<{ ok: true }>('/auth', { action: 'toggle_staff', ...payload }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: queryKeys.auth.all });
    }
  });
}

export function useDeleteStaffMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (payload: { username: string; confirmPassword: string }) =>
      apiClient.post<{ ok: true }>('/auth', { action: 'delete_staff', ...payload }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: queryKeys.auth.all });
    }
  });
}

export function useSaveConfigMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (payload: {
      lateLimit: string;
      checkoutStart: string;
      duplicateGapMin: number;
      latePoints: number;
      maxReportsPerDay: number;
    }) => apiClient.post<SaveConfigResponse>('/auth', { action: 'save_config', ...payload }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: queryKeys.auth.all });
    }
  });
}

export function useClearCriticalLogMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (payload: {
      target: 'attendance' | 'violations' | 'reports' | 'audit_staff';
      date?: string;
      confirmPassword: string;
    }) => apiClient.post<{ ok: true }>('/auth', { action: 'clear_critical_log', ...payload }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: queryKeys.attendance.all });
      void qc.invalidateQueries({ queryKey: queryKeys.violations.all });
      void qc.invalidateQueries({ queryKey: queryKeys.reports.all });
      void qc.invalidateQueries({ queryKey: queryKeys.auth.all });
    }
  });
}

export function useSaveWifiMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (payload: Record<string, string>) =>
      apiClient.post<SaveWifiResponse>('/device', { action: 'save_wifi', ...payload }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: queryKeys.devices.all });
      void qc.invalidateQueries({ queryKey: queryKeys.auth.all });
    }
  });
}

export function useClearUnknownLogsMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => apiClient.post<{ ok: true }>('/device', { action: 'clear_unknown' }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: queryKeys.devices.all });
    }
  });
}

export function useDownloadBackupMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (payload: { confirmPassword: string; attFrom?: string; attTo?: string }) => {
      const qs = new URLSearchParams();
      if (payload.attFrom) qs.set('attFrom', payload.attFrom);
      if (payload.attTo) qs.set('attTo', payload.attTo);
      const suffix = qs.toString() ? `?${qs.toString()}` : '';
      return apiClient.get<BackupSnapshot>(`/backup${suffix}`, {
        headers: { 'x-confirm-password': payload.confirmPassword }
      });
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: queryKeys.auth.all });
    }
  });
}

export function useRestoreBackupMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (payload: {
      snapshot: unknown;
      mode: BackupMode;
      confirmPassword: string;
      dryRun?: boolean;
    }) =>
      apiClient.post<RestoreBackupResponse>('/backup', payload, {
        allowOfflineQueue: false
      }),
    onSuccess: (res) => {
      if (!res.dryRun) {
        void qc.invalidateQueries();
      }
    }
  });
}
