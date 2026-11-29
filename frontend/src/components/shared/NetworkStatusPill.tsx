import * as React from 'react';
import { CheckCircle2, CloudOff, RefreshCw } from 'lucide-react';
import { getStoredToken } from '@/lib/api-client';
import {
  getOfflineQueueState,
  subscribeOfflineQueue,
  syncOfflineQueue,
  type OfflineQueueState
} from '@/lib/offline-queue';

export function NetworkStatusPill() {
  const [state, setState] = React.useState<OfflineQueueState>(() => getOfflineQueueState());

  React.useEffect(() => {
    return subscribeOfflineQueue(setState);
  }, []);

  if (state.online && state.pendingCount === 0 && !state.syncing && !state.lastSyncMessage) {
    return null;
  }

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed bottom-4 right-4 z-40 flex items-center gap-2 rounded-full border border-border bg-card/95 px-3.5 py-2 text-xs font-medium text-card-foreground shadow-lg backdrop-blur-sm"
    >
      {!state.online ? (
        <>
          <CloudOff className="h-3.5 w-3.5 text-amber-500" />
          <span>
            {state.pendingCount > 0
              ? `Offline • ${state.pendingCount} data antre sync`
              : 'Mode Offline'}
          </span>
        </>
      ) : state.syncing || state.pendingCount > 0 ? (
        <>
          <RefreshCw className="h-3.5 w-3.5 animate-spin text-sky-500" />
          <span>Menyinkronkan {state.pendingCount} data...</span>
          <button
            type="button"
            onClick={() => void syncOfflineQueue(getStoredToken)}
            className="ml-1 underline hover:text-primary cursor-pointer"
          >
            Coba sekarang
          </button>
        </>
      ) : (
        <>
          <CheckCircle2 className="h-3.5 w-3.5 text-emerald-500" />
          <span>{state.lastSyncMessage}</span>
        </>
      )}
    </div>
  );
}
