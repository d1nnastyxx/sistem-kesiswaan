import type { DatabaseCapabilities, DatabaseHealth, MemoryDatabaseAdapter } from '../contracts.js';

export interface MemoryAdapterOptions {
  prefix?: string;
}

type StoreEntry =
  | { type: 'str'; val: string; exp: number }
  | { type: 'hash'; val: Map<string, string>; exp: number }
  | { type: 'list'; val: string[]; exp: number };

function safeParse<T>(val: unknown, fallback: T): T {
  if (val === null || val === undefined) return fallback;
  if (typeof val === 'object') return val as T;
  if (typeof val === 'string') {
    try {
      return JSON.parse(val) as T;
    } catch {
      return fallback;
    }
  }
  return val as T;
}

function serialize(val: unknown): string {
  return typeof val === 'string' ? val : JSON.stringify(val);
}

/**
 * Meniru perilaku Upstash Redis: nilai disimpan sebagai string terserialisasi lalu
 * di-parse otomatis saat dibaca (termasuk konversi string numerik polos ke number),
 * agar perlindungan angka 0 di depan NISN (`{ nisn }`) benar-benar teruji.
 */
function upstashLikeParse(raw: string | undefined): unknown {
  if (raw === undefined) return null;
  try {
    return JSON.parse(raw) as unknown;
  } catch {
    return raw;
  }
}

function globToRegExp(pattern: string): RegExp {
  const esc = pattern
    .replace(/[.+^${}()|[\]\\]/g, '\\$&')
    .replace(/\*/g, '.*')
    .replace(/\?/g, '.');
  return new RegExp(`^${esc}$`);
}

const MEMORY_CAPABILITIES: DatabaseCapabilities = {
  ttl: true,
  atomicIncr: true,
  atomicSetNX: true,
  patternScan: true,
  transactions: false
};

/**
 * DRIVER 2: IN-MEMORY (khusus `npm test` / demo offline).
 * Mempertahankan isolasi prefix `DB_PREFIX` dan semantik identik dengan Redis adapter.
 */
export function createMemoryAdapter(options: MemoryAdapterOptions = {}): MemoryDatabaseAdapter {
  const prefix = options.prefix ?? process.env.DB_PREFIX ?? 'v2';
  const store = new Map<string, StoreEntry>();

  const k = (name: string): string => `${prefix}:${name}`;

  const alive = (fullKey: string): StoreEntry | null => {
    const e = store.get(fullKey);
    if (!e) return null;
    if (e.exp > 0 && e.exp <= Date.now()) {
      store.delete(fullKey);
      return null;
    }
    return e;
  };

  const ensureHash = (fullKey: string): Map<string, string> => {
    const existing = alive(fullKey);
    if (!existing) {
      const val = new Map<string, string>();
      store.set(fullKey, { type: 'hash', val, exp: 0 });
      return val;
    }
    if (existing.type !== 'hash') throw new Error(`WRONGTYPE ${fullKey}`);
    return existing.val;
  };

  const ensureList = (fullKey: string): string[] => {
    const existing = alive(fullKey);
    if (!existing) {
      const val: string[] = [];
      store.set(fullKey, { type: 'list', val, exp: 0 });
      return val;
    }
    if (existing.type !== 'list') throw new Error(`WRONGTYPE ${fullKey}`);
    return existing.val;
  };

  const adapter: MemoryDatabaseAdapter = {
    provider: 'memory',
    driver: 'memory',
    capabilities: MEMORY_CAPABILITIES,

    async connect(): Promise<void> {
      // In-memory siap langsung tanpa koneksi jaringan.
    },

    async disconnect(): Promise<void> {
      // Tidak ada resource eksternal.
    },

    async ping(): Promise<string> {
      return 'PONG';
    },

    async healthCheck(): Promise<DatabaseHealth> {
      const t0 = performance.now();
      await adapter.ping();
      return { ok: true, provider: 'memory', latencyMs: Math.round(performance.now() - t0) };
    },

    async get<T = unknown>(key: string): Promise<T | null> {
      const e = alive(k(key));
      if (!e || e.type !== 'str') return null;
      return safeParse<T | null>(upstashLikeParse(e.val), null);
    },

    async set<T = unknown>(key: string, val: T, ttlSec = 0): Promise<string> {
      store.set(k(key), {
        type: 'str',
        val: serialize(val),
        exp: ttlSec > 0 ? Date.now() + ttlSec * 1000 : 0
      });
      return 'OK';
    },

    async setNX<T = unknown>(key: string, val: T, ttlSec = 60): Promise<boolean> {
      const fullKey = k(key);
      if (alive(fullKey)) return false;
      store.set(fullKey, {
        type: 'str',
        val: serialize(val),
        exp: Date.now() + Math.max(1, ttlSec) * 1000
      });
      return true;
    },

    async incr(key: string, ttlSec = 0): Promise<number> {
      const fullKey = k(key);
      const e = alive(fullKey);
      const current = e && e.type === 'str' ? Number(e.val) || 0 : 0;
      const next = current + 1;
      store.set(fullKey, {
        type: 'str',
        val: String(next),
        exp: e ? e.exp : (ttlSec > 0 ? Date.now() + ttlSec * 1000 : 0)
      });
      return next;
    },

    async del(key: string): Promise<number> {
      return store.delete(k(key)) ? 1 : 0;
    },

    async keys(pattern: string): Promise<string[]> {
      const re = globToRegExp(pattern);
      const prefixHead = `${prefix}:`;
      const out: string[] = [];
      for (const fullKey of store.keys()) {
        if (!fullKey.startsWith(prefixHead)) continue;
        if (!alive(fullKey)) continue;
        const stripped = fullKey.slice(prefixHead.length);
        if (re.test(stripped)) out.push(stripped);
      }
      return out.sort();
    },

    async getItem<T = unknown>(col: string, id: string): Promise<T | null> {
      const e = alive(k(col));
      if (!e || e.type !== 'hash') return null;
      return safeParse<T | null>(upstashLikeParse(e.val.get(String(id))), null);
    },

    async setItem<T = unknown>(col: string, id: string, obj: T): Promise<void> {
      ensureHash(k(col)).set(String(id), JSON.stringify(obj));
    },

    async setItems<T = unknown>(col: string, mapObj: Record<string, T>): Promise<void> {
      const entries = Object.entries(mapObj);
      if (entries.length === 0) return;
      const h = ensureHash(k(col));
      for (const [id, val] of entries) {
        h.set(String(id), serialize(val));
      }
    },

    async delItem(col: string, id: string): Promise<void> {
      const e = alive(k(col));
      if (e && e.type === 'hash') e.val.delete(String(id));
    },

    async getAll<T = unknown>(col: string): Promise<Record<string, T>> {
      const e = alive(k(col));
      const out: Record<string, T> = {};
      if (!e || e.type !== 'hash') return out;
      for (const [id, raw] of e.val.entries()) {
        out[id] = safeParse<T>(upstashLikeParse(raw), {} as T);
      }
      return out;
    },

    async pushLog<T = unknown>(col: string, obj: T, maxLen = 500): Promise<void> {
      const l = ensureList(k(col));
      l.unshift(JSON.stringify(obj));
      if (l.length > maxLen) l.length = maxLen;
    },

    async getLogs<T = unknown>(col: string, limit = 300): Promise<T[]> {
      const e = alive(k(col));
      if (!e || e.type !== 'list') return [];
      return e.val.slice(0, limit).map(v => safeParse<T>(upstashLikeParse(v), {} as T));
    },

    async replaceLogs<T = unknown>(col: string, arr: T[]): Promise<void> {
      const fullKey = k(col);
      store.delete(fullKey);
      if (arr.length > 0) {
        store.set(fullKey, { type: 'list', val: arr.map(v => JSON.stringify(v)), exp: 0 });
      }
    },

    async _reset(): Promise<void> {
      store.clear();
    },

    async _rawHashSet(col: string, id: string, raw: string): Promise<void> {
      ensureHash(k(col)).set(String(id), String(raw));
    }
  };

  return adapter;
}
