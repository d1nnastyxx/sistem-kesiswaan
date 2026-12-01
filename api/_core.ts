import crypto from 'node:crypto';
import {
  dataStore,
  monotonicNowMs,
  triggerOpportunisticCleanup
} from './_db.js';
import { CACHE_KEYS, CACHE_TTL, getCacheStore } from './_cache/index.js';
import type {
  ApiRequest,
  ApiResponse,
  AppConfig,
  AuthUser,
  ErrorCode,
  IdempotentResult,
  RateLimitResult,
  SanctionRule,
  SanctionStatus,
  Session,
  StoredConfig,
  TxClaimResult,
  UserRole,
  WibTimestamp
} from '../types/index.js';

export { dataStore };

export const APP_VERSION = '4.0.0';
export const SCHOOL_NAME = process.env.SCHOOL_NAME || 'SMA Negeri 2 Pare';
export const MAX_POINTS = Number(process.env.MAX_POINTS || 250);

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

export function isProdEnv(): boolean {
  return process.env.NODE_ENV === 'production' || process.env.VERCEL_ENV === 'production';
}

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

// =========================================================
// KRIPTOGRAFI PASSWORD & PIN: scrypt + per-user random salt
// Backward-compatible dengan hash SHA-256 lama (lazy rehash saat login)
// =========================================================
const SCRYPT_DEFAULT_N = 16384;
const SCRYPT_R = 8;
const SCRYPT_P = 1;
const SCRYPT_KEYLEN = 32;
const SCRYPT_MAXMEM = 64 * 1024 * 1024;
const LEGACY_SHA256_RE = /^[a-f0-9]{64}$/;
const SCRYPT_HASH_RE = /^scrypt:(\d{3,6}):(\d{1,2}):(\d{1,2}):([a-f0-9]{32}):([a-f0-9]{64})$/;

function isPowerOfTwo(n: number): boolean {
  return n > 0 && (n & (n - 1)) === 0;
}

function hashLegacySha256(str: string): string {
  const salt = process.env.AUTH_SALT || 'smada-kesiswaan-v2';
  return crypto.createHash('sha256').update(`${salt}:${String(str)}`).digest('hex');
}

export function hashSecret(str: string, cost: number = SCRYPT_DEFAULT_N): string {
  const N = cost >= 1024 && cost <= 65536 && isPowerOfTwo(cost) ? cost : SCRYPT_DEFAULT_N;
  const salt = crypto.randomBytes(16);
  const derived = crypto.scryptSync(String(str), salt, SCRYPT_KEYLEN, {
    N,
    r: SCRYPT_R,
    p: SCRYPT_P,
    maxmem: SCRYPT_MAXMEM
  });
  return `scrypt:${N}:${SCRYPT_R}:${SCRYPT_P}:${salt.toString('hex')}:${derived.toString('hex')}`;
}

export function verifySecret(plain: string, stored: unknown): boolean {
  if (typeof stored !== 'string' || !stored || !plain) return false;
  const m = SCRYPT_HASH_RE.exec(stored);
  if (m) {
    const N = Number(m[1]);
    const r = Number(m[2]);
    const p = Number(m[3]);
    const saltHex = m[4]!;
    const hashHex = m[5]!;
    if (N < 1024 || N > 65536 || !isPowerOfTwo(N) || r < 1 || r > 16 || p < 1 || p > 4) {
      return false;
    }
    try {
      const derived = crypto.scryptSync(plain, Buffer.from(saltHex, 'hex'), SCRYPT_KEYLEN, {
        N,
        r,
        p,
        maxmem: SCRYPT_MAXMEM
      });
      const expected = Buffer.from(hashHex, 'hex');
      return derived.length === expected.length && crypto.timingSafeEqual(derived, expected);
    } catch {
      return false;
    }
  }
  if (LEGACY_SHA256_RE.test(stored)) {
    return safeEqual(hashLegacySha256(plain), stored);
  }
  return false;
}

export function needsRehash(stored: unknown, targetN: number = SCRYPT_DEFAULT_N): boolean {
  if (typeof stored !== 'string') return true;
  const m = SCRYPT_HASH_RE.exec(stored);
  if (!m) return true;
  return Number(m[1]) < targetN;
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
  const configured = process.env.DEVICE_KEY || process.env.device_key || '';
  const expected = configured || (isProdEnv() ? '' : 'dinn-esp32');
  return Boolean(key && expected) && safeEqual(key, expected);
}

// =========================================================
// FORMAT ERROR BAKU: { ok: false, code, error }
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

export function scrub(val: unknown, depth = 0): unknown {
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
// RATE LIMIT & CLIENT IP (authoritative di SQL rate_limits)
// =========================================================
export function getClientIp(req: ApiRequest): string {
  const trustProxy = Boolean(process.env.VERCEL) || process.env.TRUST_PROXY === '1';
  if (trustProxy) {
    const h = req.headers ?? {};
    const raw =
      headerStr(h['x-vercel-forwarded-for']) ||
      headerStr(h['x-real-ip']) ||
      headerStr(h['x-forwarded-for']);
    const fwd = (raw.split(',')[0] ?? '').trim();
    if (fwd) return fwd.slice(0, 64);
  }
  return (req.socket?.remoteAddress || 'unknown').slice(0, 64);
}

export interface RateLimitOptions {
  consume?: boolean;
}

export async function rateLimit(
  key: string,
  maxReq: number,
  windowSec: number,
  { consume = true }: RateLimitOptions = {}
): Promise<RateLimitResult> {
  const k = `rl:${String(key).slice(0, 156)}`;
  const now = Date.now();
  let count: number;
  if (consume) {
    const row = await dataStore.rateLimits.increment(k, windowSec, now);
    count = row.count;
  } else {
    const row = await dataStore.rateLimits.get(k, now);
    count = row?.count ?? 0;
  }
  triggerOpportunisticCleanup(dataStore);
  const allowed = consume ? count <= maxReq : count < maxReq;
  return { allowed, count, remaining: Math.max(0, maxReq - count), retryAfter: windowSec };
}

export async function resetRateLimit(key: string): Promise<void> {
  await dataStore.rateLimits.delete(`rl:${String(key).slice(0, 156)}`);
}

// =========================================================
// SESI, REVOKASI STAFF, RBAC, KONFIRMASI PASSWORD & AUDIT
// =========================================================
const STAFF_ROLES_SET = new Set<UserRole>(['super_admin', 'tatib', 'viewer']);

export async function createSession(
  token: string,
  user: AuthUser,
  ttlSec = 86_400
): Promise<Session> {
  const now = Date.now();
  const iat = user.iat ?? now;
  const tokenVersion = user.tokenVersion ?? 0;
  const expiresAt = now + ttlSec * 1000;

  await dataStore.sessions.create({
    token,
    userId: user.id,
    fullName: user.fullName,
    role: user.role,
    kelas: user.kelas ?? null,
    memberType: user.type ?? null,
    iat,
    tokenVersion,
    expiresAt
  });

  const sess: Session = { ...user, iat, token };
  if (user.tokenVersion !== undefined) sess.tokenVersion = user.tokenVersion;

  await getCacheStore().set(
    CACHE_KEYS.session(token),
    {
      ...user,
      iat,
      tokenVersion,
      expiresAt
    },
    Math.min(ttlSec, CACHE_TTL.SESSION)
  );

  return sess;
}

export async function deleteSession(token: string): Promise<void> {
  if (!token || token.length > 128) return;
  await dataStore.sessions.deleteByToken(token);
  await getCacheStore().delete(CACHE_KEYS.session(token));
}

export async function revokeStaffSessions(username: string): Promise<void> {
  const cleanUser = cleanStr(username, 40).toLowerCase();
  if (!cleanUser) return;
  const revokedAt = Date.now();
  await dataStore.transaction(async (tx) => {
    await tx.staff.revokeSessions(cleanUser, revokedAt);
    await tx.sessions.deleteByUserId(cleanUser);
    await tx.appConfig.set(`revoked_staff:${cleanUser}`, revokedAt, revokedAt + 86_400_000);
  });
  await getCacheStore().set(
    CACHE_KEYS.revokedStaff(cleanUser),
    revokedAt,
    CACHE_TTL.REVOKED_STAFF
  );
}

interface CachedSessionPayload extends AuthUser {
  iat: number;
  tokenVersion: number;
  expiresAt: number;
}

export async function getSession(req: ApiRequest): Promise<Session | null> {
  const token = headerStr(req.headers?.['x-auth-token']);
  if (!token || token.length > 128) return null;

  const now = Date.now();
  const cache = getCacheStore();

  let sessData = await cache.get<CachedSessionPayload>(CACHE_KEYS.session(token));
  if (sessData && sessData.expiresAt <= now) {
    sessData = null;
  }

  if (!sessData) {
    const row = await dataStore.sessions.getByToken(token, now);
    if (!row) return null;
    sessData = {
      id: row.id,
      fullName: row.fullName,
      role: row.role,
      kelas: row.kelas,
      type: row.type,
      iat: row.iat,
      tokenVersion: row.tokenVersion,
      expiresAt: row.expiresAt
    };
    const remainingSec = Math.max(1, Math.floor((row.expiresAt - now) / 1000));
    await cache.set(
      CACHE_KEYS.session(token),
      sessData,
      Math.min(remainingSec, CACHE_TTL.SESSION)
    );
  }

  if (STAFF_ROLES_SET.has(sessData.role)) {
    const cachedRevoked = await cache.get<number>(CACHE_KEYS.revokedStaff(sessData.id));
    if (cachedRevoked && (!sessData.iat || sessData.iat <= cachedRevoked)) {
      await deleteSession(token).catch(() => {});
      return null;
    }

    const [st, kvRevoked] = await Promise.all([
      dataStore.staff.getByUsername(sessData.id),
      dataStore.appConfig.get<number>(`revoked_staff:${sessData.id}`, now)
    ]);

    const effectiveRevoked = Math.max(Number(kvRevoked ?? 0), Number(st?.revokedAt ?? 0));
    if (effectiveRevoked > 0 && (!sessData.iat || sessData.iat <= effectiveRevoked)) {
      await deleteSession(token).catch(() => {});
      return null;
    }

    if (sessData.tokenVersion > 0) {
      if (!st || !st.active || st.tokenVersion !== sessData.tokenVersion) {
        await deleteSession(token).catch(() => {});
        return null;
      }
    } else if (st && !st.active) {
      await deleteSession(token).catch(() => {});
      return null;
    }
  }

  const out: Session = {
    id: sessData.id,
    fullName: sessData.fullName,
    role: sessData.role,
    iat: sessData.iat,
    token
  };
  if (sessData.kelas !== undefined) out.kelas = sessData.kelas;
  if (sessData.type !== undefined) out.type = sessData.type;
  if (sessData.tokenVersion > 0) out.tokenVersion = sessData.tokenVersion;

  return out;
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
  const configured = process.env.ADMIN_PASS || process.env.admin_pass || '';
  if (configured) return configured;
  return isProdEnv() ? '' : 'admin123';
}

export async function verifyCallerPassword(sess: Session, confirmPassword: unknown): Promise<boolean> {
  const pass = typeof confirmPassword === 'string' ? confirmPassword : '';
  if (!pass || pass.length > 200) return false;
  if (sess.role === 'root_admin' && sess.id === 'admin') {
    const adminPass = getAdminPass();
    return Boolean(adminPass) && safeEqual(pass, adminPass);
  }
  const st = await dataStore.staff.getByUsername(sess.id);
  return Boolean(st && st.active && verifySecret(pass, st.passHash));
}

export async function writeAudit(
  actor: Pick<AuthUser, 'id' | 'fullName' | 'role'>,
  action: string,
  target: string,
  detail = ''
): Promise<void> {
  await dataStore.auditLogs.create({
    loggedAt: monotonicNowMs(),
    actor: `${actor.fullName} (${actor.id})`,
    role: actor.role,
    action,
    target,
    detail
  });
}

export async function getConfig(): Promise<AppConfig> {
  const cache = getCacheStore();
  let stored = await cache.get<StoredConfig>(CACHE_KEYS.config());
  if (!stored) {
    stored = (await dataStore.appConfig.get<StoredConfig>('config')) ?? {};
    await cache.set(CACHE_KEYS.config(), stored, CACHE_TTL.CONFIG);
  }
  return {
    schoolName: SCHOOL_NAME,
    lateLimit: stored.lateLimit || '07:00',
    checkoutStart: stored.checkoutStart || '14:00',
    duplicateGapMin: Number(stored.duplicateGapMin ?? 5),
    latePoints: Number(stored.latePoints ?? 10),
    maxReportsPerDay: Number(stored.maxReportsPerDay ?? 3),
    sanctions: OFFICIAL_SANCTIONS
  };
}

export async function invalidateConfigCaches(): Promise<void> {
  await getCacheStore().deleteMany([CACHE_KEYS.config(), CACHE_KEYS.deviceSyncPayload()]);
}

export async function invalidateMemberCaches(uids: readonly (string | null | undefined)[]): Promise<void> {
  const keys: string[] = [CACHE_KEYS.deviceSyncPayload()];
  for (const uid of uids) {
    if (uid && uid.trim()) {
      keys.push(CACHE_KEYS.rfidUid(uid));
    }
  }
  await getCacheStore().deleteMany(keys);
}

// =========================================================
// IDEMPOTENSI txId (SQL authoritative idempotency_tx)
// =========================================================
const TX_PENDING_TTL_MS = 60_000;
const TX_DONE_TTL_MS = 86_400_000;

function cleanTxId(txId: unknown): string | null {
  if (!txId || typeof txId !== 'string') return null;
  const id = txId.trim().slice(0, 64);
  return id || null;
}

export async function checkTx<T = unknown>(txId: unknown): Promise<T | null> {
  const id = cleanTxId(txId);
  if (!id) return null;
  const row = await dataStore.idempotency.getByTxId(id);
  if (!row || row.status !== 'done' || row.responseJson === null) return null;
  try {
    return JSON.parse(row.responseJson) as T;
  } catch {
    return null;
  }
}

export async function saveTx<T = unknown>(txId: unknown, payload: T): Promise<void> {
  const id = cleanTxId(txId);
  if (!id) return;
  await dataStore.idempotency.complete(id, JSON.stringify(payload), Date.now() + TX_DONE_TTL_MS);
}

export async function releaseTx(txId: unknown): Promise<void> {
  const id = cleanTxId(txId);
  if (id) await dataStore.idempotency.deleteByTxId(id);
}

export async function claimTx<T = unknown>(txId: unknown): Promise<TxClaimResult<T>> {
  const id = cleanTxId(txId);
  if (!id) return { state: 'none' };
  const now = Date.now();
  const claimed = await dataStore.idempotency.createPending(id, now + TX_PENDING_TTL_MS, now);
  if (claimed) return { state: 'new' };

  const row = await dataStore.idempotency.getByTxId(id, now);
  if (row && row.status === 'done' && row.responseJson !== null) {
    try {
      return { state: 'cached', result: JSON.parse(row.responseJson) as T };
    } catch {
      return { state: 'pending' };
    }
  }
  return { state: 'pending' };
}

export interface RunIdempotentOptions<T> {
  pendingResponse?: IdempotentResult<T>;
}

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
