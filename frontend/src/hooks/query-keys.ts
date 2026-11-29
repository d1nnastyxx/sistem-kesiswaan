export const queryKeys = {
  auth: {
    all: ['auth'] as const,
    session: () => [...queryKeys.auth.all, 'session'] as const
  },
  users: {
    all: ['users'] as const,
    staffList: () => [...queryKeys.users.all, 'staff-list'] as const,
    studentProfile: () => [...queryKeys.users.all, 'student-profile'] as const,
    invite: (code: string) => [...queryKeys.users.all, 'invite', code] as const
  },
  attendance: {
    all: ['attendance'] as const,
    recap: (date: string, kelas: string) => [...queryKeys.attendance.all, 'recap', date, kelas] as const,
    history: () => [...queryKeys.attendance.all, 'history'] as const
  },
  violations: {
    all: ['violations'] as const,
    staff: () => [...queryKeys.violations.all, 'staff'] as const,
    student: () => [...queryKeys.violations.all, 'student'] as const
  },
  reports: {
    all: ['reports'] as const,
    admin: () => [...queryKeys.reports.all, 'admin'] as const,
    student: () => [...queryKeys.reports.all, 'student'] as const
  },
  devices: {
    all: ['devices'] as const,
    status: () => [...queryKeys.devices.all, 'status'] as const,
    uidPoll: () => [...queryKeys.devices.all, 'uid-poll'] as const
  },
  health: {
    all: ['health'] as const
  }
} as const;
