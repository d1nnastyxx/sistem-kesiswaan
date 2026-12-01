import type { DataStore } from './contracts.js';

export interface CleanupSummary {
  sessions: number;
  idempotency: number;
  rateLimits: number;
  appKv: number;
}

const DEFAULT_MIN_INTERVAL_MS = 60_000;
const DEFAULT_PROBABILITY = 0.05;

let lastCleanupAt = 0;
let cleanupInFlight: Promise<CleanupSummary> | null = null;

/**
 * Menghapus record TTL yang sudah kedaluwarsa (`expires_at <= nowMs`)
 * secara terparameterisasi tanpa menyentuh record yang masih aktif.
 */
export async function cleanupExpiredRecords(
  store: DataStore,
  nowMs: number = Date.now()
): Promise<CleanupSummary> {
  const [sessions, idempotency, rateLimits, appKv] = await Promise.all([
    store.sessions.deleteExpired(nowMs),
    store.idempotency.deleteExpired(nowMs),
    store.rateLimits.deleteExpired(nowMs),
    store.appConfig.deleteExpired(nowMs)
  ]);
  return { sessions, idempotency, rateLimits, appKv };
}

/**
 * Opportunistic TTL cleanup ringan (fire-and-forget):
 * - Tidak dijalankan di setiap request (interval minimum + probabilistic gate).
 * - Aman di serverless multi-instance (SQL DELETE idempotent).
 * - Tidak pernah menghambat attendance tap atau melempar error ke caller.
 */
export function triggerOpportunisticCleanup(
  store: DataStore,
  options: { minIntervalMs?: number; probability?: number; nowMs?: number } = {}
): void {
  const nowMs = options.nowMs ?? Date.now();
  const minIntervalMs = options.minIntervalMs ?? DEFAULT_MIN_INTERVAL_MS;
  const probability = options.probability ?? DEFAULT_PROBABILITY;

  if (cleanupInFlight) return;
  if (nowMs - lastCleanupAt < minIntervalMs) return;
  if (Math.random() > probability) return;

  lastCleanupAt = nowMs;
  cleanupInFlight = cleanupExpiredRecords(store, nowMs)
    .catch((err) => {
      console.warn('[TTL CLEANUP WARNING]', err instanceof Error ? err.message : err);
      return { sessions: 0, idempotency: 0, rateLimits: 0, appKv: 0 };
    })
    .finally(() => {
      cleanupInFlight = null;
    });
}

export function resetCleanupTimerForTests(): void {
  lastCleanupAt = 0;
  cleanupInFlight = null;
}
