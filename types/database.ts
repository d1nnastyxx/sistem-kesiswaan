export type DatabaseProvider =
  | 'redis'
  | 'mysql'
  | 'postgres'
  | 'mongodb'
  | 'sqlite'
  | 'memory';

export interface DatabaseCapabilities {
  readonly ttl: boolean;
  readonly atomicIncr: boolean;
  readonly atomicSetNX: boolean;
  readonly patternScan: boolean;
  readonly transactions: boolean;
}

export interface DatabaseHealth {
  readonly ok: boolean;
  readonly provider: DatabaseProvider;
  readonly latencyMs: number | null;
  readonly error?: string;
}

/**
 * Kontrak Port Database (Hexagonal Architecture).
 * Seluruh business logic & API handler hanya boleh bergantung pada kontrak ini,
 * bukan pada driver database spesifik (Redis/SQL/MongoDB).
 */
export interface DatabaseAdapter {
  readonly provider: DatabaseProvider;
  /** Alias backward-compatible untuk properti `driver` sebelumnya. */
  readonly driver: DatabaseProvider;
  readonly capabilities: DatabaseCapabilities;

  connect(): Promise<void>;
  disconnect(): Promise<void>;
  ping(): Promise<string>;
  healthCheck(): Promise<DatabaseHealth>;

  get<T = unknown>(key: string): Promise<T | null>;
  set<T = unknown>(key: string, val: T, ttlSec?: number): Promise<unknown>;
  /** Set atomik hanya jika key belum ada. Return true jika berhasil diklaim. */
  setNX<T = unknown>(key: string, val: T, ttlSec?: number): Promise<boolean>;
  /** Increment atomik + set TTL pada hit pertama (rate limiting). */
  incr(key: string, ttlSec?: number): Promise<number>;
  del(key: string): Promise<number>;
  /** Daftar key (tanpa prefix) yang cocok dengan pola glob, mis. 'att:*'. */
  keys(pattern: string): Promise<string[]>;

  getItem<T = unknown>(col: string, id: string): Promise<T | null>;
  setItem<T = unknown>(col: string, id: string, obj: T): Promise<unknown>;
  setItems<T = unknown>(col: string, mapObj: Record<string, T>): Promise<void>;
  delItem(col: string, id: string): Promise<unknown>;
  getAll<T = unknown>(col: string): Promise<Record<string, T>>;

  pushLog<T = unknown>(col: string, obj: T, maxLen?: number): Promise<void>;
  getLogs<T = unknown>(col: string, limit?: number): Promise<T[]>;
  replaceLogs<T = unknown>(col: string, arr: T[]): Promise<void>;

  /** Opsional — hanya tersedia pada in-memory test adapter. */
  _reset?(): Promise<void>;
  _rawHashSet?(col: string, id: string, raw: string): Promise<void>;
}

export interface MemoryDatabaseAdapter extends DatabaseAdapter {
  readonly provider: 'memory';
  readonly driver: 'memory';
  _reset(): Promise<void>;
  _rawHashSet(col: string, id: string, raw: string): Promise<void>;
}
