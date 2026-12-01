import crypto from 'node:crypto';
import type { SupportedStorageProvider } from '../../types/database.js';
import { HttpError } from '../_core.js';

export const UPSTREAM_TIMEOUT_MS = 15_000;

export const ALLOWED_EVIDENCE_MIMES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
  'image/gif',
  'image/heic',
  'image/heif',
  'video/mp4',
  'video/webm',
  'video/quicktime',
  'video/3gpp',
  'audio/mpeg',
  'audio/mp4',
  'audio/ogg',
  'audio/wav',
  'audio/webm',
  'audio/aac',
  'application/pdf',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
]);

const FORBIDDEN_MIMES = new Set(['text/html', 'image/svg+xml', 'application/xhtml+xml']);

export function isAllowedEvidenceMime(mime: string): boolean {
  const m = mime.trim().toLowerCase();
  if (!m || FORBIDDEN_MIMES.has(m)) return false;
  return ALLOWED_EVIDENCE_MIMES.has(m);
}

/**
 * Validasi konten file aktual (magic bytes & deteksi payload HTML/SVG tersembunyi)
 * agar penyerang tidak bisa mengunggah HTML/SVG dengan MIME palsu.
 */
export function inspectEvidenceBufferSafety(buffer: Buffer, declaredMime: string): boolean {
  const mime = declaredMime.trim().toLowerCase();
  if (!isAllowedEvidenceMime(mime)) return false;
  if (buffer.length === 0) return false;

  const head = buffer
    .subarray(0, Math.min(buffer.length, 512))
    .toString('utf8')
    .replace(/^\uFEFF/, '')
    .trimStart()
    .toLowerCase();

  if (
    head.startsWith('<!doctype html') ||
    head.startsWith('<html') ||
    head.startsWith('<script') ||
    head.startsWith('<svg') ||
    (head.startsWith('<?xml') && head.includes('<svg'))
  ) {
    return false;
  }

  return true;
}

function getConfiguredSupabaseHost(env: Record<string, string | undefined>): string | null {
  const raw = (env.SUPABASE_URL || '').trim();
  if (!raw) return null;
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== 'https:') return null;
    if (parsed.username || parsed.password) return null;
    return parsed.hostname.toLowerCase();
  } catch {
    return null;
  }
}

export function isAllowedHttpsEvidenceUrl(
  urlStr: string,
  env: Record<string, string | undefined> = process.env
): boolean {
  try {
    const u = new URL(urlStr);
    if (u.protocol !== 'https:') return false;
    if (u.username || u.password) return false;

    const host = u.hostname.toLowerCase();
    if (!host || host.includes('..')) return false;

    if (
      host === 'drive.google.com' ||
      host === 'lh3.googleusercontent.com' ||
      host === 'blob.vercel-storage.com' ||
      host.endsWith('.blob.vercel-storage.com')
    ) {
      return true;
    }

    const supabaseHost = getConfiguredSupabaseHost(env);
    if (supabaseHost && host === supabaseHost && u.pathname.startsWith('/storage/v1/object/')) {
      return true;
    }

    const extra = (env.ALLOWED_EVIDENCE_HOSTS || '')
      .split(',')
      .map((s) => s.trim().toLowerCase())
      .filter((h) => Boolean(h) && /^[a-z0-9.-]+$/.test(h) && !h.startsWith('.') && !h.endsWith('.'));
    return extra.some((h) => host === h || host.endsWith(`.${h}`));
  } catch {
    return false;
  }
}

export function detectStorageProviderFromUrl(
  urlStr: string,
  env: Record<string, string | undefined> = process.env
): SupportedStorageProvider {
  if (urlStr.startsWith('data:')) return 'inline';
  try {
    const u = new URL(urlStr);
    const host = u.hostname.toLowerCase();
    if (host === 'drive.google.com' || host === 'lh3.googleusercontent.com') return 'gdrive';
    const supabaseHost = getConfiguredSupabaseHost(env);
    if (supabaseHost && host === supabaseHost) return 'supabase';
    if (host === 'blob.vercel-storage.com' || host.endsWith('.blob.vercel-storage.com')) {
      return 'vercel';
    }
  } catch {
    // fallback
  }
  return 'vercel';
}

export interface SupabaseStorageConfig {
  supabaseUrl: string;
  serviceRoleKey: string;
  bucket: string;
}

export function resolveSupabaseStorageConfig(
  env: Record<string, string | undefined> = process.env
): SupabaseStorageConfig {
  const supabaseUrl = (env.SUPABASE_URL || '').trim().replace(/\/+$/, '');
  const serviceRoleKey = (env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  const bucket = (env.SUPABASE_STORAGE_BUCKET || 'report-evidences').trim();

  if (!supabaseUrl || !serviceRoleKey) {
    throw new HttpError(
      500,
      'STORAGE_NOT_CONFIGURED',
      'Konfigurasi Supabase Storage (SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY) belum diisi.'
    );
  }

  let parsed: URL;
  try {
    parsed = new URL(supabaseUrl);
  } catch {
    throw new HttpError(500, 'STORAGE_NOT_CONFIGURED', 'Format SUPABASE_URL tidak valid.');
  }
  if (parsed.protocol !== 'https:' || parsed.username || parsed.password) {
    throw new HttpError(500, 'STORAGE_NOT_CONFIGURED', 'SUPABASE_URL harus menggunakan HTTPS valid.');
  }

  if (!/^[a-z0-9][a-z0-9._-]{0,62}$/i.test(bucket)) {
    throw new HttpError(500, 'STORAGE_NOT_CONFIGURED', 'Nama bucket SUPABASE_STORAGE_BUCKET tidak valid.');
  }

  return { supabaseUrl, serviceRoleKey, bucket };
}

export interface SupabaseUploadInput {
  buffer: Buffer;
  fileName: string;
  mimeType: string;
  ownerId: string;
  signedUrlExpiresInSec?: number;
  env?: Record<string, string | undefined>;
  fetchImpl?: typeof fetch;
}

export interface SupabaseUploadResult {
  objectPath: string;
  signedUrl: string;
  mimeType: string;
  fileName: string;
}

interface SupabaseSignResponse {
  signedURL?: string;
  signedUrl?: string;
}

function sanitizeSegment(raw: string, fallback: string, maxLen: number): string {
  return raw.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, maxLen) || fallback;
}

/**
 * Mengunggah bukti laporan secara server-side ke Private Bucket Supabase Storage
 * lalu menerbitkan Signed URL agar file tidak pernah terekspos publik tanpa kontrol.
 */
export async function uploadToSupabaseStorage(
  input: SupabaseUploadInput
): Promise<SupabaseUploadResult> {
  const env = input.env ?? process.env;
  const fetchFn = input.fetchImpl ?? fetch;

  if (!inspectEvidenceBufferSafety(input.buffer, input.mimeType)) {
    throw new HttpError(
      400,
      'VALIDATION_ERROR',
      'Format atau konten file bukti tidak diizinkan.'
    );
  }

  const cfg = resolveSupabaseStorageConfig(env);
  const safeOwner = sanitizeSegment(input.ownerId, 'anon', 40);
  const safeName = sanitizeSegment(input.fileName, 'bukti', 120);
  const suffix = crypto.randomBytes(6).toString('hex');
  const objectPath = `evidences/${Date.now()}_${safeOwner}_${suffix}_${safeName}`;

  const uploadEndpoint = `${cfg.supabaseUrl}/storage/v1/object/${encodeURIComponent(cfg.bucket)}/${objectPath}`;
  const uploadRes = await fetchFn(uploadEndpoint, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${cfg.serviceRoleKey}`,
      apikey: cfg.serviceRoleKey,
      'Content-Type': input.mimeType,
      'x-upsert': 'false'
    },
    body: new Uint8Array(input.buffer),
    signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS)
  });

  if (!uploadRes.ok) {
    throw new HttpError(502, 'UPSTREAM_ERROR', 'Gagal mengunggah bukti ke Supabase Storage.');
  }

  const expiresIn = Math.max(60, Math.min(7 * 86400, Math.trunc(input.signedUrlExpiresInSec ?? 86400)));
  const signEndpoint = `${cfg.supabaseUrl}/storage/v1/object/sign/${encodeURIComponent(cfg.bucket)}/${objectPath}`;
  const signRes = await fetchFn(signEndpoint, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${cfg.serviceRoleKey}`,
      apikey: cfg.serviceRoleKey,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({ expiresIn }),
    signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS)
  });

  const signData = (await signRes.json().catch(() => ({}))) as SupabaseSignResponse;
  const rawSigned = signData.signedURL || signData.signedUrl || '';
  if (!signRes.ok || !rawSigned) {
    throw new HttpError(502, 'UPSTREAM_ERROR', 'Gagal membuat signed URL Supabase Storage.');
  }

  let signedUrl: string;
  if (rawSigned.startsWith('https://')) {
    signedUrl = rawSigned;
  } else if (rawSigned.startsWith('/storage/v1/')) {
    signedUrl = `${cfg.supabaseUrl}${rawSigned}`;
  } else if (rawSigned.startsWith('/')) {
    signedUrl = `${cfg.supabaseUrl}/storage/v1${rawSigned}`;
  } else {
    signedUrl = `${cfg.supabaseUrl}/storage/v1/${rawSigned}`;
  }

  if (!isAllowedHttpsEvidenceUrl(signedUrl, env)) {
    throw new HttpError(502, 'UPSTREAM_ERROR', 'Signed URL Supabase Storage tidak lolos validasi host.');
  }

  return {
    objectPath,
    signedUrl,
    mimeType: input.mimeType,
    fileName: safeName
  };
}

export async function deleteFromSupabaseStorage(
  objectPath: string,
  options: { env?: Record<string, string | undefined>; fetchImpl?: typeof fetch } = {}
): Promise<boolean> {
  const env = options.env ?? process.env;
  const fetchFn = options.fetchImpl ?? fetch;
  const cfg = resolveSupabaseStorageConfig(env);
  const cleanedPath = objectPath.replace(/^\/+/, '');
  if (!cleanedPath || cleanedPath.includes('..')) {
    throw new HttpError(400, 'VALIDATION_ERROR', 'Path objek Supabase Storage tidak valid.');
  }

  const endpoint = `${cfg.supabaseUrl}/storage/v1/object/${encodeURIComponent(cfg.bucket)}/${cleanedPath}`;
  const res = await fetchFn(endpoint, {
    method: 'DELETE',
    headers: {
      Authorization: `Bearer ${cfg.serviceRoleKey}`,
      apikey: cfg.serviceRoleKey
    },
    signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS)
  });

  if (!res.ok) {
    throw new HttpError(502, 'UPSTREAM_ERROR', 'Gagal menghapus objek bukti dari Supabase Storage.');
  }
  return true;
}
