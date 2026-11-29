import { STORAGE_KEYS } from './constants';

export interface OfflineQueueItem {
  url: string;
  body: Record<string, unknown>;
  queuedAt: number;
}

export interface OfflineQueueState {
  online: boolean;
  pendingCount: number;
  syncing: boolean;
  lastSyncMessage: string;
}

export const QUEUEABLE_ACTIONS = new Set(['tap', 'manual', 'submit', 'add_reward']);

type Listener = (state: OfflineQueueState) => void;

const listeners = new Set<Listener>();
let syncing = false;
let lastSyncMessage = '';
let clearMsgTimer: number | null = null;

export function readOfflineQueue(): OfflineQueueItem[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.OFFLINE_QUEUE);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as OfflineQueueItem[]) : [];
  } catch {
    return [];
  }
}

function writeOfflineQueue(items: OfflineQueueItem[]): void {
  try {
    localStorage.setItem(STORAGE_KEYS.OFFLINE_QUEUE, JSON.stringify(items));
  } catch {
    // ignore quota error
  }
  emit();
}

export function enqueueOfflineRequest(url: string, body: Record<string, unknown>): void {
  const queue = readOfflineQueue();
  queue.push({ url, body, queuedAt: Date.now() });
  writeOfflineQueue(queue);
}

export function getOfflineQueueState(): OfflineQueueState {
  return {
    online: typeof navigator !== 'undefined' ? navigator.onLine : true,
    pendingCount: readOfflineQueue().length,
    syncing,
    lastSyncMessage
  };
}

function emit(): void {
  const snapshot = getOfflineQueueState();
  listeners.forEach((fn) => fn(snapshot));
}

export function subscribeOfflineQueue(listener: Listener): () => void {
  listeners.add(listener);
  listener(getOfflineQueueState());
  return () => {
    listeners.delete(listener);
  };
}

export async function syncOfflineQueue(getToken: () => string): Promise<number> {
  if (syncing || (typeof navigator !== 'undefined' && !navigator.onLine)) return 0;
  const queue = readOfflineQueue();
  if (queue.length === 0) return 0;

  syncing = true;
  lastSyncMessage = '';
  emit();

  const remaining: OfflineQueueItem[] = [];
  let synced = 0;

  for (let i = 0; i < queue.length; i++) {
    const item = queue[i];
    if (!item) continue;
    try {
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      const token = getToken();
      if (token) headers['x-auth-token'] = token;

      const res = await fetch(item.url, {
        method: 'POST',
        headers,
        body: JSON.stringify(item.body)
      });

      if (res.ok || (res.status >= 400 && res.status < 500 && res.status !== 401 && res.status !== 429)) {
        synced++;
      } else {
        remaining.push(item, ...queue.slice(i + 1));
        break;
      }
    } catch {
      remaining.push(item, ...queue.slice(i + 1));
      break;
    }
  }

  syncing = false;
  writeOfflineQueue(remaining);

  if (synced > 0 && remaining.length === 0) {
    lastSyncMessage = `Sync selesai (${synced} data tersimpan)`;
    emit();
    if (clearMsgTimer) window.clearTimeout(clearMsgTimer);
    clearMsgTimer = window.setTimeout(() => {
      lastSyncMessage = '';
      emit();
    }, 3500);
  }

  return synced;
}

let initialized = false;

export function initOfflineListeners(getToken: () => string): void {
  if (initialized || typeof window === 'undefined') return;
  initialized = true;
  window.addEventListener('online', () => {
    emit();
    void syncOfflineQueue(getToken);
  });
  window.addEventListener('offline', () => {
    emit();
  });
}
