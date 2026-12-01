const ACADEMIC_YEAR_RE = /^(\d{4})\/(\d{4})$/;
const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const WIB_FULL_RE = /^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}:\d{2})/;
const WIB_OFFSET_MS = 7 * 3600 * 1000;

let lastMonotonicMs = 0;

/**
 * Menghasilkan timestamp epoch ms yang selalu menaik secara monotonik
 * di dalam satu proses agar urutan log/record deterministik meski terjadi di ms yang sama.
 */
export function monotonicNowMs(): number {
  const now = Date.now();
  lastMonotonicMs = now > lastMonotonicMs ? now : lastMonotonicMs + 1;
  return lastMonotonicMs;
}

/**
 * Mengonversi epoch milliseconds menjadi string waktu WIB (`YYYY-MM-DD HH:MM:SS`).
 */
export function msToWibFull(ms: number): string {
  const safe = Number.isFinite(ms) ? ms : Date.now();
  const d = new Date(safe + WIB_OFFSET_MS);
  return d.toISOString().replace('T', ' ').substring(0, 19);
}

/**
 * Mengonversi epoch milliseconds menjadi string tanggal WIB (`YYYY-MM-DD`).
 */
export function msToWibDate(ms: number): string {
  const safe = Number.isFinite(ms) ? ms : Date.now();
  const d = new Date(safe + WIB_OFFSET_MS);
  return d.toISOString().substring(0, 10);
}

/**
 * Mengonversi string waktu WIB (`YYYY-MM-DD HH:MM:SS`) atau epoch ms ke integer epoch ms.
 */
export function wibFullToMs(
  val: string | number | null | undefined,
  fallbackMs: number = Date.now()
): number {
  if (typeof val === 'number' && Number.isFinite(val)) return Math.trunc(val);
  if (typeof val !== 'string' || !val.trim()) return fallbackMs;
  const trimmed = val.trim();
  const m = WIB_FULL_RE.exec(trimmed);
  if (m) {
    const parsed = Date.parse(`${m[1]}T${m[2]}+07:00`);
    if (Number.isFinite(parsed)) return parsed;
  }
  const iso = Date.parse(trimmed);
  return Number.isFinite(iso) ? iso : fallbackMs;
}

/**
 * Memvalidasi format tahun ajaran `YYYY/YYYY` (tahun kedua = tahun pertama + 1).
 */
export function isValidAcademicYear(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  const m = ACADEMIC_YEAR_RE.exec(value.trim());
  if (!m) return false;
  const startYear = Number(m[1]);
  const endYear = Number(m[2]);
  return Number.isInteger(startYear) && endYear === startYear + 1 && startYear >= 2000 && startYear <= 2100;
}

/**
 * Menghitung tahun ajaran berdasarkan tanggal `YYYY-MM-DD` (atau tanggal WIB saat ini).
 * Tahun ajaran dimulai bulan Juli (07) dan berakhir bulan Juni (06).
 * Contoh:
 * - Juni 2026 -> `2025/2026`
 * - Juli 2026 -> `2026/2027`
 */
export function computeAcademicYearFromDate(dateStr: string): string {
  const m = DATE_RE.exec(dateStr.trim());
  if (!m) {
    return computeAcademicYearFromMs(Date.now());
  }
  const year = Number(m[1]);
  const month = Number(m[2]);
  return month >= 7 ? `${year}/${year + 1}` : `${year - 1}/${year}`;
}

export function computeAcademicYearFromMs(ms: number, timezone = process.env.TIMEZONE || 'Asia/Jakarta'): string {
  try {
    const fmt = new Intl.DateTimeFormat('en-CA', {
      timeZone: timezone,
      year: 'numeric',
      month: '2-digit'
    });
    const parts = fmt.formatToParts(new Date(ms));
    const year = Number(parts.find(p => p.type === 'year')?.value ?? 0);
    const month = Number(parts.find(p => p.type === 'month')?.value ?? 0);
    if (year >= 2000 && month >= 1 && month <= 12) {
      return month >= 7 ? `${year}/${year + 1}` : `${year - 1}/${year}`;
    }
  } catch {
    // Fallback ke offset WIB +07:00 bila Intl timeZone tidak valid
  }
  const wibDate = msToWibDate(ms);
  return computeAcademicYearFromDate(wibDate);
}

/**
 * Resolusi tahun ajaran terpusat:
 * 1. Gunakan env `ACADEMIC_YEAR` jika valid (`YYYY/YYYY` dengan selisih +1).
 * 2. Jika tidak diisi/tidak valid, hitung otomatis berdasarkan tanggal atau waktu WIB saat ini.
 */
export function resolveAcademicYear(options: {
  date?: string;
  nowMs?: number;
  env?: Record<string, string | undefined>;
} = {}): string {
  const env = options.env ?? process.env;
  const configured = env.ACADEMIC_YEAR?.trim();
  if (configured && isValidAcademicYear(configured)) {
    return configured;
  }
  if (options.date && DATE_RE.test(options.date.trim())) {
    return computeAcademicYearFromDate(options.date);
  }
  return computeAcademicYearFromMs(options.nowMs ?? Date.now(), env.TIMEZONE || 'Asia/Jakarta');
}
