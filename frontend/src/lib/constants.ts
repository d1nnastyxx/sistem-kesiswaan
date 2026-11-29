import type { UserRole } from '@shared/auth';

export const STORAGE_KEYS = {
  TOKEN: 'v2_token',
  USER: 'v2_user',
  OFFLINE_QUEUE: 'v2_offline_queue',
  THEME: 'smada_theme'
} as const;

export const APP_CONSTANTS = {
  MAX_POINTS: 250,
  UID_POLL_INTERVAL_MS: 1500,
  UID_SCAN_TIMEOUT_MS: 120_000,
  DEVICE_MONITOR_POLL_MS: 15_000,
  DEVICE_ONLINE_WINDOW_MS: 10 * 60 * 1000,
  MAX_EVIDENCE_FILES: 5,
  FALLBACK_MAX_FILE_BYTES: 1.5 * 1024 * 1024
} as const;

export const ROLE_LABELS: Record<UserRole, string> = {
  root_admin: 'Root Admin',
  super_admin: 'Waka Kesiswaan',
  tatib: 'Tim Tatib / UKS',
  viewer: 'Kepala Sekolah (Viewer)',
  user: 'Siswa / Guru'
};

export function getHomeRouteForRole(role: UserRole): string {
  switch (role) {
    case 'user':
      return '/portal';
    case 'tatib':
      return '/tatib';
    case 'root_admin':
    case 'super_admin':
    case 'viewer':
      return '/admin';
  }
}

export function expandAllowedRoles(allowed: readonly UserRole[]): UserRole[] {
  return allowed.includes('super_admin') && !allowed.includes('root_admin')
    ? [...allowed, 'root_admin']
    : [...allowed];
}

export function hasRoleAccess(role: UserRole | undefined | null, allowed: readonly UserRole[]): boolean {
  if (!role) return false;
  return expandAllowedRoles(allowed).includes(role);
}
