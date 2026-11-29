import { db, APP_VERSION, handleError, methodNotAllowed } from './_core.js';
import type { ApiRequest, ApiResponse, DeviceInfo, HealthResponse, HealthStatus } from '../types/index.js';

const ACTIVE_WINDOW_MS = 10 * 60 * 1000; // alat dianggap aktif jika sync < 10 menit terakhir
const SLOW_DB_MS = 1500;

function wibToMs(str: unknown): number {
  const m = /^(\d{4}-\d{2}-\d{2}) (\d{2}:\d{2}:\d{2})$/.exec(String(str || ''));
  return m ? Date.parse(`${m[1]}T${m[2]}+07:00`) : NaN;
}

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
      await db.ping();
      dbLatencyMs = Math.round(performance.now() - t0);
      const devices = await db.getAll<DeviceInfo>('devices');
      const now = Date.now();
      activeDevices = Object.values(devices).filter(
        d => now - wibToMs(d.lastSeen) <= ACTIVE_WINDOW_MS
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
