import { dataStore, APP_VERSION, handleError, methodNotAllowed } from './_core.js';
import type { ApiRequest, ApiResponse, HealthResponse, HealthStatus } from '../types/index.js';

const ACTIVE_WINDOW_MS = 10 * 60 * 1000; // alat dianggap aktif jika sync < 10 menit terakhir
const SLOW_DB_MS = 1500;

// GET /api/health — publik, tanpa membocorkan kredensial / konfigurasi.
export default async function handler(req: ApiRequest, res: ApiResponse): Promise<unknown> {
  try {
    if (req.method !== 'GET' && req.method !== 'HEAD') return methodNotAllowed(res);
    res.setHeader('Cache-Control', 'no-store');
    const timestamp = new Date().toISOString();

    let dbLatencyMs: number | null = null;
    let activeDevices = 0;
    try {
      const t0 = performance.now();
      await dataStore.ping();
      dbLatencyMs = Math.round(performance.now() - t0);
      const devices = await dataStore.devices.list();
      const now = Date.now();
      activeDevices = devices.filter(
        d => d.lastSeenMs !== null && now - d.lastSeenMs <= ACTIVE_WINDOW_MS
      ).length;
    } catch {
      const downPayload: HealthResponse = {
        ok: false,
        status: 'down',
        code: 'DB_UNAVAILABLE',
        error: 'Database tidak dapat dihubungi.',
        dbLatencyMs: null,
        activeDevices: 0,
        version: APP_VERSION,
        timestamp
      };
      return res.status(503).json(downPayload);
    }

    const status: HealthStatus = dbLatencyMs > SLOW_DB_MS ? 'degraded' : 'ok';
    const payload: HealthResponse = {
      ok: true,
      status,
      dbLatencyMs,
      activeDevices,
      version: APP_VERSION,
      timestamp
    };
    return res.status(200).json(payload);
  } catch (err: unknown) {
    return handleError(res, err);
  }
}
