import * as React from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { PendingUidCapture } from '@shared/device';
import { apiClient } from '@/lib/api-client';
import { APP_CONSTANTS } from '@/lib/constants';
import type { PollUidResponse, SetRegModeResponse } from '@/types/api-responses';
import { queryKeys } from './query-keys';

export interface UseEsp32ScannerOptions {
  onCaptured: (capture: PendingUidCapture) => void;
  onExpired?: () => void;
  onError?: (message: string) => void;
}

export function useEsp32Scanner({ onCaptured, onExpired, onError }: UseEsp32ScannerOptions) {
  const qc = useQueryClient();
  const [isScanning, setIsScanning] = React.useState(false);
  const [isStarting, setIsStarting] = React.useState(false);
  const [remainingSeconds, setRemainingSeconds] = React.useState(
    Math.floor(APP_CONSTANTS.UID_SCAN_TIMEOUT_MS / 1000)
  );
  const deadlineRef = React.useRef<number>(0);
  const handledCaptureRef = React.useRef<boolean>(false);

  const stopScan = React.useCallback(
    async (notifyServer = true) => {
      setIsScanning(false);
      deadlineRef.current = 0;
      void qc.cancelQueries({ queryKey: queryKeys.devices.uidPoll() });
      qc.removeQueries({ queryKey: queryKeys.devices.uidPoll() });
      if (notifyServer) {
        await apiClient
          .post<SetRegModeResponse>(
            '/device',
            { action: 'set_reg_mode', enabled: false },
            { allowOfflineQueue: false }
          )
          .catch(() => {});
      }
    },
    [qc]
  );

  const startScan = React.useCallback(async () => {
    if (isScanning || isStarting) return;
    setIsStarting(true);
    handledCaptureRef.current = false;
    try {
      await apiClient.post<SetRegModeResponse>(
        '/device',
        { action: 'set_reg_mode', enabled: true },
        { allowOfflineQueue: false }
      );
      deadlineRef.current = Date.now() + APP_CONSTANTS.UID_SCAN_TIMEOUT_MS;
      setRemainingSeconds(Math.floor(APP_CONSTANTS.UID_SCAN_TIMEOUT_MS / 1000));
      setIsScanning(true);
    } catch (err: unknown) {
      onError?.(err instanceof Error ? err.message : 'Gagal mengaktifkan mode scan ESP32.');
    } finally {
      setIsStarting(false);
    }
  }, [isScanning, isStarting, onError]);

  const pollQuery = useQuery({
    queryKey: queryKeys.devices.uidPoll(),
    queryFn: ({ signal }) =>
      apiClient.get<PollUidResponse>('/device?action=poll_uid', {
        signal
      }),
    enabled: isScanning,
    refetchInterval: isScanning ? APP_CONSTANTS.UID_POLL_INTERVAL_MS : false,
    refetchIntervalInBackground: false,
    staleTime: 0,
    gcTime: 0,
    retry: false
  });

  React.useEffect(() => {
    const pending = pollQuery.data?.pending;
    if (isScanning && pending?.uid && !handledCaptureRef.current) {
      handledCaptureRef.current = true;
      void stopScan(false);
      onCaptured(pending);
    }
  }, [isScanning, pollQuery.data, stopScan, onCaptured]);

  React.useEffect(() => {
    if (!isScanning) return;
    const intervalId = window.setInterval(() => {
      const msLeft = deadlineRef.current - Date.now();
      if (msLeft <= 0) {
        setRemainingSeconds(0);
        void stopScan(true);
        onExpired?.();
      } else {
        setRemainingSeconds(Math.ceil(msLeft / 1000));
      }
    }, 500);

    return () => {
      window.clearInterval(intervalId);
    };
  }, [isScanning, stopScan, onExpired]);

  React.useEffect(() => {
    return () => {
      if (deadlineRef.current > 0) {
        void apiClient
          .post<SetRegModeResponse>(
            '/device',
            { action: 'set_reg_mode', enabled: false },
            { allowOfflineQueue: false }
          )
          .catch(() => {});
      }
    };
  }, []);

  return {
    isScanning,
    isStarting,
    remainingSeconds,
    startScan,
    stopScan
  };
}
