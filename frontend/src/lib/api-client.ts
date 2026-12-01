import type { ApiErrorResponse, ErrorCode } from '@shared/api';
import type { Evidence } from '@shared/reports';
import type { InitUploadResponse } from '@/types/api-responses';
import { STORAGE_KEYS } from './constants';
import { enqueueOfflineRequest, QUEUEABLE_ACTIONS } from './offline-queue';
import { generateTxId, getWibTimestamp } from './utils';

export class ApiError extends Error {
  public readonly status: number;
  public readonly code: ErrorCode;
  public readonly details?: string[];

  constructor(status: number, code: ErrorCode, message: string, details?: string[]) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

type UnauthorizedHandler = () => void;
let onUnauthorizedHandler: UnauthorizedHandler | null = null;

export function registerUnauthorizedHandler(handler: UnauthorizedHandler | null): void {
  onUnauthorizedHandler = handler;
}

export function getStoredToken(): string {
  try {
    return localStorage.getItem(STORAGE_KEYS.TOKEN) || '';
  } catch {
    return '';
  }
}

export interface ApiRequestOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE' | 'HEAD';
  body?: Record<string, unknown>;
  headers?: Record<string, string>;
  signal?: AbortSignal;
  skipAuth?: boolean;
  skipUnauthorizedRedirect?: boolean;
  allowOfflineQueue?: boolean;
}

const API_BASE_URL = String(import.meta.env.VITE_API_BASE_URL ?? '')
  .trim()
  .replace(/\/+$/, '');

function buildApiUrl(path: string): string {
  const normalized = path.startsWith('/api/')
    ? path
    : path.startsWith('/')
      ? `/api${path}`
      : `/api/${path}`;
  return API_BASE_URL ? `${API_BASE_URL}${normalized}` : normalized;
}

function isApiErrorBody(val: unknown): val is Partial<ApiErrorResponse> {
  return Boolean(val) && typeof val === 'object' && !Array.isArray(val);
}

export async function apiRequest<T>(path: string, options: ApiRequestOptions = {}): Promise<T> {
  const {
    method = 'GET',
    body,
    headers: customHeaders = {},
    signal,
    skipAuth = false,
    skipUnauthorizedRedirect = false,
    allowOfflineQueue = true
  } = options;

  const url = buildApiUrl(path);
  const headers: Record<string, string> = { ...customHeaders };

  if (!skipAuth) {
    const token = getStoredToken();
    if (token) headers['x-auth-token'] = token;
  }

  let preparedBody: Record<string, unknown> | null = null;
  let serializedBody: string | undefined;

  if (body) {
    preparedBody = { ...body };
    const action = String(preparedBody.action || '');
    const isQueueable = allowOfflineQueue && method === 'POST' && QUEUEABLE_ACTIONS.has(action);
    if (isQueueable) {
      if (!preparedBody.txId) preparedBody.txId = generateTxId();
      if (!preparedBody.offlineTime) preparedBody.offlineTime = getWibTimestamp();
    }
    headers['Content-Type'] = 'application/json';
    serializedBody = JSON.stringify(preparedBody);
  }

  try {
    const res = await fetch(url, {
      method,
      headers,
      body: serializedBody,
      signal
    });

    const contentType = res.headers.get('content-type') || '';
    const text = await res.text();
    let parsed: unknown = text;
    if (text && (contentType.includes('application/json') || text.startsWith('{') || text.startsWith('['))) {
      try {
        parsed = JSON.parse(text) as unknown;
      } catch {
        parsed = text;
      }
    }

    if (!res.ok) {
      const errObj = isApiErrorBody(parsed) ? parsed : null;
      const code: ErrorCode = (errObj?.code as ErrorCode) || 'INTERNAL_ERROR';
      const message =
        (typeof errObj?.error === 'string' && errObj.error) ||
        (typeof parsed === 'string' && parsed.trim()) ||
        `Permintaan gagal (HTTP ${res.status})`;
      const details = Array.isArray(errObj?.details) ? errObj.details : undefined;

      if (res.status === 401 && !skipUnauthorizedRedirect && code !== 'INVALID_CREDENTIALS') {
        onUnauthorizedHandler?.();
      }
      throw new ApiError(res.status, code, message, details);
    }

    return parsed as T;
  } catch (err: unknown) {
    if (err instanceof ApiError) throw err;
    if (err instanceof DOMException && err.name === 'AbortError') throw err;

    const isNetworkError = (typeof navigator !== 'undefined' && !navigator.onLine) || err instanceof TypeError;
    const action = preparedBody ? String(preparedBody.action || '') : '';
    if (
      isNetworkError &&
      allowOfflineQueue &&
      preparedBody &&
      method === 'POST' &&
      QUEUEABLE_ACTIONS.has(action)
    ) {
      enqueueOfflineRequest(url, preparedBody);
      return {
        ok: true,
        offlineQueued: true,
        status: 'QUEUED',
        message: 'Offline: data disimpan lokal & akan otomatis sync saat online.'
      } as T;
    }

    throw new ApiError(
      0,
      'NETWORK_ERROR',
      'Tidak dapat terhubung ke server. Periksa koneksi internet Anda.'
    );
  }
}

export async function apiDownloadBlob(
  path: string,
  options: { headers?: Record<string, string>; signal?: AbortSignal } = {}
): Promise<{ blob: Blob; contentDisposition: string | null }> {
  const url = buildApiUrl(path);
  const headers: Record<string, string> = { ...(options.headers ?? {}) };
  const token = getStoredToken();
  if (token) headers['x-auth-token'] = token;

  const res = await fetch(url, {
    method: 'GET',
    headers,
    signal: options.signal
  });

  if (!res.ok) {
    const text = await res.text();
    let parsed: unknown = null;
    try {
      parsed = JSON.parse(text) as unknown;
    } catch {
      parsed = null;
    }
    const errObj = isApiErrorBody(parsed) ? parsed : null;
    const code: ErrorCode = (errObj?.code as ErrorCode) || 'INTERNAL_ERROR';
    const message =
      (typeof errObj?.error === 'string' && errObj.error) ||
      text ||
      `Gagal mengunduh file (HTTP ${res.status})`;

    if (res.status === 401) {
      onUnauthorizedHandler?.();
    }
    throw new ApiError(res.status, code, message);
  }

  const blob = await res.blob();
  return {
    blob,
    contentDisposition: res.headers.get('content-disposition')
  };
}

function fileToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ''));
    reader.onerror = () => reject(new Error(`Gagal membaca file ${file.name}`));
    reader.readAsDataURL(file);
  });
}

export async function uploadEvidenceFile(file: File, signal?: AbortSignal): Promise<Evidence> {
  const mimeType = file.type || 'application/octet-stream';
  const init = await apiRequest<InitUploadResponse>('/reports', {
    method: 'POST',
    body: {
      action: 'init_upload',
      fileName: file.name,
      mimeType
    },
    signal,
    allowOfflineQueue: false
  });

  if (init.provider === 'gdrive' && init.uploadUrl) {
    const putRes = await fetch(init.uploadUrl, {
      method: 'PUT',
      headers: { 'Content-Type': mimeType },
      body: file,
      signal
    });
    if (!putRes.ok) {
      throw new ApiError(putRes.status, 'UPSTREAM_ERROR', `Gagal mengunggah ${file.name} ke Google Drive.`);
    }
    const driveFile = (await putRes.json()) as { id?: string };
    const driveId = String(driveFile.id ?? '');
    return {
      name: file.name,
      type: mimeType,
      driveId,
      url: `https://drive.google.com/file/d/${driveId}/view`
    };
  }

  const dataUrl = await fileToDataUrl(file);
  return apiRequest<Evidence>('/reports', {
    method: 'POST',
    body: {
      action: 'upload_vercel',
      fileName: file.name,
      mimeType,
      dataUrl
    },
    signal,
    allowOfflineQueue: false
  });
}

export const apiClient = {
  get: <T>(path: string, options?: Omit<ApiRequestOptions, 'method' | 'body'>) =>
    apiRequest<T>(path, { ...options, method: 'GET' }),
  post: <T>(
    path: string,
    body?: Record<string, unknown>,
    options?: Omit<ApiRequestOptions, 'method' | 'body'>
  ) => apiRequest<T>(path, { ...options, method: 'POST', body }),
  downloadBlob: apiDownloadBlob,
  uploadEvidence: uploadEvidenceFile
};
