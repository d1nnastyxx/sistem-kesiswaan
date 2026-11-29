import { z } from 'zod';

export const staffLoginSchema = z.object({
  identifier: z.string().trim().min(1, 'Username wajib diisi').max(64, 'Username terlalu panjang'),
  secret: z.string().min(1, 'Password wajib diisi').max(200, 'Password terlalu panjang')
});

export const studentLoginSchema = z.object({
  identifier: z
    .string()
    .trim()
    .regex(/^\d{1,18}$/, 'NISN / NIP harus berupa angka (1–18 digit)'),
  secret: z
    .string()
    .trim()
    .regex(/^\d{4,6}$/, 'PIN harus berupa 4–6 digit angka')
});

export const memberSchema = z.object({
  nisn: z
    .string()
    .trim()
    .regex(/^\d{1,18}$/, 'NISN / NIP harus berupa angka (1–18 digit)'),
  name: z.string().trim().min(2, 'Nama lengkap minimal 2 karakter').max(80, 'Nama maksimal 80 karakter'),
  kelas: z.string().trim().max(20, 'Kelas maksimal 20 karakter').optional().default(''),
  type: z.enum(['siswa', 'guru']).default('siswa'),
  uid: z.string().trim().max(32, 'UID maksimal 32 karakter').optional().default(''),
  pin: z
    .string()
    .trim()
    .refine((v) => v === '' || /^\d{4,6}$/.test(v), 'PIN harus 4–6 digit angka (atau kosongkan)')
    .optional()
    .default('')
});

export const selfRegisterSchema = z.object({
  code: z.string().trim().min(1, 'Kode undangan wajib ada'),
  nisn: z
    .string()
    .trim()
    .regex(/^\d{10}$/, 'NISN harus tepat 10 digit angka'),
  name: z.string().trim().min(3, 'Nama lengkap minimal 3 karakter').max(80, 'Nama maksimal 80 karakter'),
  pin: z
    .string()
    .trim()
    .regex(/^\d{4,6}$/, 'PIN harus berupa 4 sampai 6 digit angka')
});

export const createInviteSchema = z.object({
  kelas: z.string().trim().min(1, 'Nama kelas wajib diisi').max(20, 'Nama kelas maksimal 20 karakter'),
  quota: z.coerce.number().int().min(1, 'Kuota minimal 1').max(100, 'Kuota maksimal 100'),
  hours: z.coerce.number().int().min(1, 'Durasi minimal 1 jam').max(168, 'Durasi maksimal 168 jam (7 hari)')
});

export const staffCreateSchema = z.object({
  username: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z0-9._-]{2,40}$/, 'Username hanya boleh huruf kecil, angka, titik, garis bawah, atau strip (2–40 karakter)')
    .refine((v) => v !== 'admin', 'Username "admin" dicadangkan untuk Root Admin'),
  fullName: z.string().trim().min(2, 'Nama lengkap minimal 2 karakter').max(80, 'Nama maksimal 80 karakter'),
  role: z.enum(['tatib', 'viewer', 'super_admin']),
  password: z.string().min(4, 'Password minimal 4 karakter').max(200, 'Password terlalu panjang')
});

export const resetStaffPasswordSchema = z.object({
  newPassword: z.string().min(4, 'Password baru minimal 4 karakter').max(200, 'Password terlalu panjang')
});

export const wifiConfigSchema = z.object({
  p1_ssid: z.string().trim().max(32, 'SSID maksimal 32 karakter').default(''),
  p1_pass: z.string().max(64, 'Password maksimal 64 karakter').default(''),
  p2_ssid: z.string().trim().max(32, 'SSID maksimal 32 karakter').default(''),
  p2_pass: z.string().max(64, 'Password maksimal 64 karakter').default(''),
  b1_ssid: z.string().trim().max(32, 'SSID maksimal 32 karakter').default(''),
  b1_pass: z.string().max(64, 'Password maksimal 64 karakter').default(''),
  b2_ssid: z.string().trim().max(32, 'SSID maksimal 32 karakter').default(''),
  b2_pass: z.string().max(64, 'Password maksimal 64 karakter').default(''),
  b3_ssid: z.string().trim().max(32, 'SSID maksimal 32 karakter').default(''),
  b3_pass: z.string().max(64, 'Password maksimal 64 karakter').default('')
});

export const secretReportSchema = z
  .object({
    reportedNisn: z
      .string()
      .trim()
      .refine((v) => v === '' || /^\d{1,18}$/.test(v), 'NISN terlapor harus berupa angka')
      .optional()
      .default(''),
    reportedName: z.string().trim().max(80, 'Nama maksimal 80 karakter').optional().default(''),
    reportedKelas: z.string().trim().max(20, 'Kelas maksimal 20 karakter').optional().default(''),
    chronology: z
      .string()
      .trim()
      .min(10, 'Kronologi kejadian minimal 10 karakter')
      .max(1000, 'Kronologi maksimal 1000 karakter')
  })
  .refine((data) => Boolean(data.reportedNisn || data.reportedName), {
    message: 'Isi minimal NISN atau Nama Terlapor',
    path: ['reportedName']
  });

export const verifyReportSchema = z.object({
  points: z.coerce.number().int().min(0, 'Poin minimal 0').max(250, 'Poin maksimal 250'),
  ruleTitle: z.string().trim().max(200, 'Judul aturan maksimal 200 karakter').optional().default(''),
  reviewNote: z.string().trim().max(200, 'Catatan maksimal 200 karakter').optional().default('')
});

export const manualAttendanceSchema = z.object({
  nisn: z.string().trim().min(1, 'Pilih siswa terlebih dahulu'),
  actionType: z.enum(['TAP_QR', 'HADIR', 'TERLAMBAT', 'SAKIT', 'IZIN', 'ALFA']),
  notes: z.string().trim().max(200, 'Keterangan maksimal 200 karakter').optional().default('')
});

export const violationSubmitSchema = z.object({
  nisn: z.string().trim().min(1, 'Pilih siswa terlebih dahulu'),
  ruleId: z.string().trim().min(1, 'Pilih jenis pelanggaran'),
  notes: z.string().trim().max(300, 'Catatan maksimal 300 karakter').optional().default('')
});

export const rewardSubmitSchema = z.object({
  nisn: z.string().trim().min(1, 'Pilih siswa terlebih dahulu'),
  rewardId: z.string().trim().min(1, 'Pilih jenis penghargaan'),
  notes: z.string().trim().max(200, 'Catatan maksimal 200 karakter').optional().default('')
});

const hhmmRegex = /^([01]\d|2[0-3]):[0-5]\d$/;

export const systemConfigSchema = z.object({
  lateLimit: z.string().regex(hhmmRegex, 'Format jam batas terlambat harus HH:MM'),
  checkoutStart: z.string().regex(hhmmRegex, 'Format jam mulai pulang harus HH:MM'),
  duplicateGapMin: z.coerce.number().int().min(0).max(120),
  latePoints: z.coerce.number().int().min(0).max(100),
  maxReportsPerDay: z.coerce.number().int().min(0).max(50)
});

export type StaffLoginInput = z.infer<typeof staffLoginSchema>;
export type StudentLoginInput = z.infer<typeof studentLoginSchema>;
export type MemberFormInput = z.infer<typeof memberSchema>;
export type SelfRegisterInput = z.infer<typeof selfRegisterSchema>;
export type CreateInviteInput = z.infer<typeof createInviteSchema>;
export type StaffCreateInput = z.infer<typeof staffCreateSchema>;
export type WifiConfigInput = z.infer<typeof wifiConfigSchema>;
export type SecretReportInput = z.infer<typeof secretReportSchema>;
export type VerifyReportInput = z.infer<typeof verifyReportSchema>;
export type SystemConfigInput = z.infer<typeof systemConfigSchema>;
