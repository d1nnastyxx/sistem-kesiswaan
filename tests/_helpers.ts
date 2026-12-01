import './_setup.js';
import { dataStore } from '../api/_db.js';
import { createSession, hashSecret } from '../api/_core.js';
import { noopCache, setCacheStore } from '../api/_cache/index.js';
import type {
  ApiErrorResponse,
  ApiHandler,
  ApiRequest,
  ApiResponse,
  AuthUser,
  ErrorCode,
  Member,
  MemberType,
  QueryParams,
  StaffRole,
  UserRole
} from '../types/index.js';

export { dataStore };
export const ADMIN_PASS = process.env.ADMIN_PASS ?? 'root-secret-123';
export const DEVICE_KEY = process.env.DEVICE_KEY ?? 'test-device-key';

export interface MockApiResponse<T = Record<string, unknown>> extends ApiResponse {
  headers: Record<string, string | number | readonly string[]>;
  body: T;
  text: string | undefined;
  ended: boolean;
}

/** Mock response object kompatibel dengan adapter Vercel / server.ts */
export function createRes<T = Record<string, unknown>>(): MockApiResponse<T> {
  const res: MockApiResponse<T> = {
    statusCode: 200,
    headers: {},
    body: undefined as unknown as T,
    text: undefined,
    ended: false,
    status(code: number) {
      this.statusCode = code;
      return this;
    },
    json(obj: unknown) {
      this.body = JSON.parse(JSON.stringify(obj)) as T;
      this.ended = true;
      return this;
    },
    send(txt: string | Buffer) {
      this.text = String(txt);
      this.ended = true;
      return this;
    },
    setHeader(k: string, v: string | number | readonly string[]) {
      this.headers[String(k).toLowerCase()] = v;
    },
    getHeader(k: string) {
      const val = this.headers[String(k).toLowerCase()];
      if (Array.isArray(val)) return [...val];
      return val as string | number | undefined;
    }
  };
  return res;
}

export interface CallOptions {
  method?: string;
  body?: unknown;
  query?: QueryParams;
  headers?: Record<string, string | undefined>;
  token?: string;
  ip?: string;
}

/** Panggil handler API dengan request tiruan. */
export async function call<T = Record<string, unknown>>(
  handler: ApiHandler,
  { method = 'GET', body, query = {}, headers = {}, token, ip = '10.0.0.1' }: CallOptions = {}
): Promise<MockApiResponse<T>> {
  const h: Record<string, string | undefined> = { 'x-forwarded-for': ip, ...headers };
  if (token) h['x-auth-token'] = token;
  const req: ApiRequest = { method, headers: h, query, body, socket: { remoteAddress: ip } };
  const res = createRes<T>();
  await handler(req, res);
  return res;
}

export async function resetDb(): Promise<void> {
  setCacheStore(noopCache);
  if (dataStore._resetForTests) await dataStore._resetForTests();
}

/** Buat sesi langsung di SQL untuk role tertentu. Return token. */
export async function sessionFor(role: UserRole, extra: Partial<AuthUser> = {}): Promise<string> {
  const defaults: Record<UserRole, Omit<AuthUser, 'role'>> = {
    root_admin: { id: 'admin', fullName: 'Root Admin (Induk)' },
    super_admin: { id: 'waka', fullName: 'Waka Kesiswaan' },
    tatib: { id: 'tatib1', fullName: 'Tim Tatib' },
    viewer: { id: 'kepsek', fullName: 'Kepala Sekolah' },
    user: { id: '0081234567', fullName: 'Siswa Satu', kelas: 'XII-A', type: 'siswa' }
  };
  const token = `tok_${role}_${Math.random().toString(36).slice(2)}`;
  await createSession(token, { ...defaults[role], ...extra, role }, 3600);
  return token;
}

export async function addStaff(username: string, role: StaffRole, password: string): Promise<void> {
  await dataStore.staff.upsert({
    username,
    fullName: `Staff ${username}`,
    role,
    active: true,
    passHash: hashSecret(password),
    tokenVersion: 1
  });
}

export interface AddMemberOptions {
  name?: string;
  kelas?: string;
  uid?: string;
  points?: number;
  pin?: string;
  type?: MemberType;
}

export async function addMember(
  nisn: string,
  {
    name = `Siswa ${nisn}`,
    kelas = 'XII-A',
    uid = '',
    points = 0,
    pin = '123456',
    type = 'siswa'
  }: AddMemberOptions = {}
): Promise<Member> {
  return dataStore.members.upsert({
    nisn,
    name,
    kelas,
    type,
    uid: uid || null,
    pinHash: hashSecret(pin),
    points
  });
}

/** Standar kontrak error: { ok:false, code, error } */
export function isStdError(res: MockApiResponse<unknown>, status: number, code?: ErrorCode): boolean {
  const b = res.body as Partial<ApiErrorResponse> | undefined;
  return (
    res.statusCode === status &&
    Boolean(b) &&
    b?.ok === false &&
    typeof b.error === 'string' &&
    b.error.length > 0 &&
    (code ? b.code === code : typeof b.code === 'string')
  );
}
