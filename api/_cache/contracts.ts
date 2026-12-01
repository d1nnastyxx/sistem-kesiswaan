import type { CacheStore } from '../../types/database.js';

export type { CacheStore };

export type CacheProvider = 'noop' | 'upstash' | 'tcp';
export type CircuitState = 'CLOSED' | 'OPEN' | 'HALF_OPEN';

export interface CircuitBreakerOptions {
  timeoutMs?: number;
  cooldownMs?: number;
  failureThreshold?: number;
  now?: () => number;
  onStateChange?: (state: CircuitState, reason?: string) => void;
}

export interface CacheFactoryOptions {
  enabled?: boolean;
  upstashUrl?: string;
  upstashToken?: string;
  redisUrl?: string;
  timeoutMs?: number;
  circuitBreakerMs?: number;
  prefix?: string;
  env?: Record<string, string | undefined>;
}

export const CACHE_TTL = {
  CONFIG: 60,
  RFID_UID: 300,
  DEVICE_SYNC: 60,
  SESSION: 300,
  REVOKED_STAFF: 86_400
} as const;

export const CACHE_KEYS = {
  config: (): string => 'config',
  rfidUid: (uid: string): string => `rfid_uid:${uid.trim().toUpperCase()}`,
  deviceSyncPayload: (): string => 'device_sync_payload',
  session: (token: string): string => `sess:${token}`,
  revokedStaff: (username: string): string => `revoked_staff:${username.trim().toLowerCase()}`
} as const;

export function safeSerializeCacheValue<T>(value: T): string {
  return JSON.stringify({ v: value });
}

export function safeDeserializeCacheValue<T>(raw: unknown): T | null {
  if (raw === null || raw === undefined) return null;
  if (typeof raw === 'string') {
    try {
      const parsed = JSON.parse(raw) as unknown;
      if (parsed && typeof parsed === 'object' && 'v' in (parsed as Record<string, unknown>)) {
        return (parsed as { v: T }).v;
      }
      return parsed as T;
    } catch {
      return null;
    }
  }
  if (typeof raw === 'object' && 'v' in (raw as Record<string, unknown>)) {
    return (raw as { v: T }).v;
  }
  return raw as T;
}
