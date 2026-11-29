import crypto from 'node:crypto';
import { db } from './_db.js';
import type {
  ApiRequest,
  ApiResponse,
  AppConfig,
  AuditLog,
  AuthUser,
  ErrorCode,
  IdempotentResult,
  RateLimitResult,
  SanctionRule,
  SanctionStatus,
  Session,
  StaffRecord,
  StoredConfig,
  TxClaimResult,
  TxPendingMarker,
  UserRole,
  WibTimestamp
} from '../types/index.js';

export { db };

export const APP_VERSION = '2.4.0';
export const SCHOOL_NAME = process.env.SCHOOL_NAME || 'SMA Negeri 2 Pare';
export const MAX_POINTS = Number(process.env.MAX_POINTS || 250);

// Batas ukuran body (bytes) — selaras dengan batas payload Vercel (4.5 MB).
export const BODY_LIMITS = {
  small: 16 * 1024,
  medium: 1024 * 1024,
  upload: 3 * 1024 * 1024,
  backup: Math.floor(4.5 * 1024 * 1024)
} as const;

export const OFFICIAL_SANCTIONS: readonly SanctionRule[] = [
  { min: 10,  max: 35,  level: 'Ringan', label: 'Pembinaan Ketertiban' },
  { min: 36,  max: 75,  level: 'Sedang', label: 'Panggilan Orang Tua ke-I (Wali Kelas)' },
  { min: 76,  max: 95,  level: 'Sedang', label: 'Panggilan Orang Tua ke-II (Guru BK)' },
  { min: 96,  max: 150, level: 'Sedang', label: 'Panggilan Orang Tua ke-III (Koord. BK)' },
  { min: 151, max: 249, level: 'Berat',  label: 'Skorsing (Wakasek Kesiswaan)' },
  { min: 250, max: 999, level: 'Berat',  label: 'Dikembalikan ke Orang Tua (Kepala Sekolah)' }
] as const;

export function getSanction(points: unknown): SanctionStatus {
  const p = Number(points || 0);
  if (p < 10) return { level: 'Aman', label: 'Tertib' };
  const matched = OFFICIAL_SANCTIONS.find(s => p >= s.min && p <= s.max);
  return matched ?? OFFICIAL_SANCTIONS[OFFICIAL_SANCTIONS.length - 1]!;
}

export function clampPoints(n: unknown): number {
  return Math.min(MAX_POINTS, Math.max(0, Math.round(Number(n) || 0)));
}

export function getWibNow(): WibTimestamp {
  const now = new Date(Date.now() + 7 * 3600 * 1000);
  const iso = now.toISOString();
  return {
    full: iso.replace('T', ' ').substring(0, 19),
    date: iso.substring(0, 10),
    time: iso.substring(11, 19),
    hhmm: iso.substring(11, 16)
  };
}

export function hashSecret(str: string): string {
  const salt = process.env.AUTH_SALT || 'smada-kesiswaan-v2';
  return crypto.createHash('sha256').update(`${salt}:${String(str)}`).digest('hex');
}

export function genId(bytes = 8): string {
  return crypto.randomBytes(bytes).toString('hex');
}

// Perbandingan string konstan-waktu (anti timing attack).
export function safeEqual(a: unknown, b: unknown): boolean {
  const sa = String(a ?? '');
  const sb = String(b ?? '');
  const ha = crypto.createHash('sha256').update(sa).digest();
  const hb = crypto.createHash('sha256').update(sb).digest();
  return crypto.timingSafeEqual(ha, hb) && sa.length === sb.length;
}

export function headerStr(val: string | string[] | undefined): string {
  if (Array.isArray(val)) return val[0] ?? '';
  return typeof val === 'string' ? val : '';
}

export function queryStr(val: string | string[] | undefined): string {
  if (Array.isArray(val)) return val[0] ?? '';
  return typeof val === 'string' ? val : '';
}

export function isDevice(req: ApiRequest): boolean {
  const key = headerStr(req.headers?.['x-device-key']);
  const expected = process.env.DEVICE_KEY || process.env.device_key || 'dinn-esp32';
  return Boolean(key) && safeEqual(key, expected);
}

// =========================================================
// FORMAT ERROR BAKU: { ok: false, code, error }
// Field `error` tetap dipertahankan karena dibaca frontend (app.js).
// =========================================================
export class HttpError extends Error {
  public readonly status: number;
  public readonly code: ErrorCode;

  constructor(status: number, code: ErrorCode, message: string) {
    super(message);
    this.name = 'HttpError';
    this.status = status;
    this.code = code;
  }
}

export function sendError(res: ApiResponse, status: number, code: ErrorCode, message: string): unknown {
  return res.status(status).json({ ok: false, code, error: message });
}

export function handleError(res: ApiResponse, err: unknown): unknown {
  if (err instanceof HttpError) return sendError(res, err.status, err.code, err.message);
  console.error('[API ERROR]', err);
  return sendError(res, 500, 'INTERNAL_ERROR', 'Terjadi kesalahan internal pada server.');
}

export function methodNotAllowed(res: ApiResponse): unknown {
  return sendError(res, 405, 'METHOD_NOT_ALLOWED', 'Method Not Allowed');
}

// =========================================================
// VALIDASI BODY & SANITASI STRING
// =========================================================
const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

function scrub(val: unknown, depth = 0): unknown {
  if (depth > 12) throw new HttpError(400, 'INVALID_PAYLOAD', 'Struktur payload terlalu dalam.');
  if (Array.isArray(val)) return val.map(v => scrub(v, depth + 1));
  if (val && typeof val === 'object') {
    const out: Record<string, unknown> = {};
    for (const [key, v] of Object.entries(val as Record<string, unknown>)) {
      if (FORBIDDEN_KEYS.has(key)) continue;
      out[key] = scrub(v, depth + 1);
    }
    return out;
  }
  return val;
}

export function isPlainObject(v: unknown): v is Record<string, unknown> {
  return Boolean(v) && typeof v === 'object' && !Array.isArray(v);
}

// Ambil body JSON secara aman: wajib objek, dibatasi ukuran, bebas prototype pollution.
export function getBody(req: ApiRequest, maxBytes: number = BODY_LIMITS.medium): Record<string, unknown> {
  let raw: unknown;
  try {
    raw = req.body;
  } catch {
    throw new HttpError(400, 'INVALID_JSON', 'Body JSON tidak valid.');
  }
  if (raw === undefined || raw === null || raw === '') return {};
  if (typeof raw === 'string') {
    if (Buffer.byteLength(raw) > maxBytes) {
      throw new HttpError(413, 'PAYLOAD_TOO_LARGE', 'Ukuran payload melebihi batas.');
    }
    try {
      raw = JSON.parse(raw) as unknown;
    } catch {
      throw new HttpError(400, 'INVALID_JSON', 'Body JSON tidak valid.');
    }
  }
  if (!isPlainObject(raw)) {
    throw new HttpError(400, 'INVALID_PAYLOAD', 'Body harus berupa objek JSON.');
  }
  const size = Number(req.rawBodyLength) || Buffer.byteLength(JSON.stringify(raw));
  if (size > maxBytes) {
    throw new HttpError(
      413,
      'PAYLOAD_TOO_LARGE',
      `Ukuran payload melebihi batas ${Math.round(maxBytes / 1024)} KB.`
    );
  }
  return scrub(raw) as Record<string, unknown>;
}

export interface CleanStrOptions {
  multiline?: boolean;
}

// Sanitasi string dasar: buang karakter kontrol, trim, batasi panjang.
export function cleanStr(val: unknown, max = 200, { multiline = false }: CleanStrOptions = {}): string {
  if (val === null || val === undefined) return '';
  if (typeof val === 'object') return '';
  let s = String(val).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '');
  s = multiline ? s.replace(/\r\n?/g, '\n') : s.replace(/\s+/g, ' ');
  return s.trim().slice(0, max);
}

export function cleanInt(val: unknown, min: number, max: number, fallback: number): number {
  const n = Number(val);
  if (val === '' || val === null || val === undefined || !Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, Math.round(n)));
}

// =========================================================
// RATE LIMIT berbasis db (fixed window, atomik via INCR)
// =========================================================
export function getClientIp(req: ApiRequest): string {
  const h = req.headers ?? {};
  const raw =
    headerStr(h['x-vercel-forwarded-for']) ||
    headerStr(h['x-real-ip']) ||
    headerStr(h['x-forwarded-for']);
  const fwd = (raw.split(',')[0] ?? '').trim();
  return (fwd || req.socket?.remoteAddress || 'unknown').slice(0, 64);
}

export interface RateLimitOptions {
  consume?: boolean;
}

/**
 * rateLimit(key, maxReq, windowSec, { consume = true })
 * consume=true  -> hitung 1 percobaan lalu cek.
 * consume=false -> hanya mengintip apakah sudah melewati batas.
 * Return { allowed, count, remaining, retryAfter }
 */
export async function rateLimit(
  key: string,
  maxReq: number,
  windowSec: number,
  { consume = true }: RateLimitOptions = {}
): Promise<RateLimitResult> {
  const k = `rl:${String(key).slice(0, 160)}`;
  const count = consume ? await db.incr(k, windowSec) : Number((await db.get<number>(k)) || 0);
  const allowed = consume ? count <= maxReq : count < maxReq;
  return { allowed, count, remaining: Math.max(0, maxReq - count), retryAfter: windowSec };
}

export async function resetRateLimit(key: string): Promise<void> {
  await db.del(`rl:${String(key).slice(0, 160)}`);
}

// =========================================================
// SESI, RBAC, KONFIRMASI PASSWORD & AUDIT
// =========================================================
export async function getSession(req: ApiRequest): Promise<Session | null> {
  const token = headerStr(req.headers?.['x-auth-token']);
  if (!token || token.length > 128) return null;
  const sess = await db.get<AuthUser>(`sess:${token}`);
  return sess ? { ...sess, token } : null;
}

export async function requireRole(
  req: ApiRequest,
  res: ApiResponse,
  roles: readonly UserRole[] = ['super_admin']
): Promise<Session | null> {
  const sess = await getSession(req);
  if (!sess) {
    sendError(res, 401, 'UNAUTHORIZED', 'Sesi tidak valid. Silakan login.');
    return null;
  }
  const effectiveAllowed: readonly UserRole[] = roles.includes('super_admin')
    ? [...roles, 'root_admin']
    : roles;
  if (!effectiveAllowed.includes(sess.role)) {
    sendError(res, 403, 'FORBIDDEN', `Akses ditolak untuk peran: ${sess.role}`);
    return null;
  }
  return sess;
}

export function getAdminPass(): string {
  return process.env.ADMIN_PASS || process.env.admin_pass || 'admin123';
}

export async function verifyCallerPassword(sess: Session, confirmPassword: unknown): Promise<boolean> {
  const pass = typeof confirmPassword === 'string' ? confirmPassword : '';
  if (!pass || pass.length > 200) return false;
  if (sess.role === 'root_admin' && sess.id === 'admin') return safeEqual(pass, getAdminPass());
  const st = await db.getItem<StaffRecord>('staff', sess.id);
  return Boolean(st && st.active !== false && safeEqual(st.passHash, hashSecret(pass)));
}

export async function writeAudit(
  actor: Pick<AuthUser, 'id' | 'fullName' | 'role'>,
  action: string,
  target: string,
  detail = ''
): Promise<void> {
  const entry: AuditLog = {
    time: getWibNow().full,
    actor: `${actor.fullName} (${actor.id})`,
    role: actor.role,
    action,
    target,
    detail
  };
  await db.pushLog<AuditLog>('audit_staff', entry, 200);
}

export async function getConfig(): Promise<AppConfig> {
  const c = (await db.get<StoredConfig>('config')) ?? {};
  return {
    schoolName: SCHOOL_NAME,
    lateLimit: c.lateLimit || '07:00',
    checkoutStart: c.checkoutStart || '14:00',
    duplicateGapMin: Number(c.duplicateGapMin ?? 5),
    latePoints: Number(c.latePoints ?? 10),
    maxReportsPerDay: Number(c.maxReportsPerDay ?? 3),
    sanctions: OFFICIAL_SANCTIONS
  };
}

// =========================================================
// IDEMPOTENSI txId (anti-duplikat sinkronisasi offline / retry ESP32)
// =========================================================
function txKey(txId: unknown): string | null {
  if (!txId || typeof txId !== 'string') return null;
  const id = txId.trim().slice(0, 64);
  return id ? `tx:${id}` : null;
}

function isPendingMarker(v: unknown): v is TxPendingMarker {
  return isPlainObject(v) && v.__pending === true;
}

export async function checkTx<T = unknown>(txId: unknown): Promise<T | null> {
  const key = txKey(txId);
  if (!key) return null;
  const v = await db.get<T | TxPendingMarker>(key);
  if (!v || isPendingMarker(v)) return null;
  return v;
}

export async function saveTx<T = unknown>(txId: unknown, payload: T): Promise<void> {
  const key = txKey(txId);
  if (!key) return;
  await db.set(key, payload, 86400);
}

export async function releaseTx(txId: unknown): Promise<void> {
  const key = txKey(txId);
  if (key) await db.del(key);
}

/**
 * Klaim txId secara atomik.
 * Return { state: 'none' } jika tanpa txId, 'new' jika boleh diproses,
 * 'cached' (+ result) jika sudah pernah selesai, 'pending' jika sedang diproses request lain.
 */
export async function claimTx<T = unknown>(txId: unknown): Promise<TxClaimResult<T>> {
  const key = txKey(txId);
  if (!key) return { state: 'none' };
  const claimed = await db.setNX<TxPendingMarker>(key, { __pending: true }, 60);
  if (claimed) return { state: 'new' };
  const v = await db.get<T | TxPendingMarker>(key);
  if (v && !isPendingMarker(v)) return { state: 'cached', result: v };
  return { state: 'pending' };
}

export interface RunIdempotentOptions<T> {
  pendingResponse?: IdempotentResult<T>;
}

/** Jalankan fn() sekali per txId. fn mengembalikan { status, body, cache? }. */
export async function runIdempotent<T>(
  txId: unknown,
  fn: () => Promise<IdempotentResult<T>>,
  { pendingResponse }: RunIdempotentOptions<T> = {}
): Promise<IdempotentResult<T>> {
  const tx = await claimTx<T>(txId);
  if (tx.state === 'cached') return { status: 200, body: tx.result };
  if (tx.state === 'pending') {
    return (
      pendingResponse ??
      ({
        status: 409,
        body: {
          ok: false,
          code: 'TX_IN_PROGRESS',
          error: 'Transaksi dengan txId ini sedang diproses.'
        } as unknown as T
      })
    );
  }
  try {
    const out = await fn();
    if (tx.state === 'new') {
      if (out.status < 300 && out.cache !== false) await saveTx(txId, out.body);
      else await releaseTx(txId);
    }
    return out;
  } catch (err: unknown) {
    if (tx.state === 'new') await releaseTx(txId);
    throw err;
  }
}
