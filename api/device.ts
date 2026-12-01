import {
  dataStore, isDevice, requireRole, getConfig,
  sendError, handleError, methodNotAllowed, getBody, cleanStr, cleanInt, BODY_LIMITS,
  writeAudit, queryStr
} from './_core.js';
import { CACHE_KEYS, CACHE_TTL, getCacheStore } from './_cache/index.js';
import type {
  ApiRequest,
  ApiResponse,
  DeviceInfo,
  PendingUidCapture,
  RegModeState,
  WifiConfig
} from '../types/index.js';

const cleanDeviceId = (v: unknown): string =>
  cleanStr(v || 'ESP32-1', 32).toUpperCase().replace(/[^A-Z0-9 ._-]/g, '') || 'ESP32-1';

const cleanIp = (v: unknown): string => cleanStr(v, 45).replace(/[^0-9a-fA-F.:]/g, '');

async function getCachedSyncBodyLines(): Promise<string[]> {
  const cache = getCacheStore();
  const cached = await cache.get<string[]>(CACHE_KEYS.deviceSyncPayload());
  if (Array.isArray(cached)) return cached;

  const [config, wifiCfg, membersWithUid] = await Promise.all([
    getConfig(),
    dataStore.appConfig.get<WifiConfig>('device_wifi'),
    dataStore.members.list({ hasUid: true, limit: 5000 })
  ]);

  const w: Partial<WifiConfig> = wifiCfg ?? {};
  const lines: string[] = [
    `LATE=${config.lateLimit}`,
    `OUT=${config.checkoutStart}`
  ];

  // WiFi Prioritas + WiFi Cadangan
  if (w.p1_ssid) lines.push(`WP1=${w.p1_ssid}\t${w.p1_pass || ''}`);
  if (w.p2_ssid) lines.push(`WP2=${w.p2_ssid}\t${w.p2_pass || ''}`);
  if (w.p3_ssid) lines.push(`WP3=${w.p3_ssid}\t${w.p3_pass || ''}`);
  if (w.b1_ssid) lines.push(`WB1=${w.b1_ssid}\t${w.b1_pass || ''}`);
  if (w.b2_ssid) lines.push(`WB2=${w.b2_ssid}\t${w.b2_pass || ''}`);
  if (w.b3_ssid) lines.push(`WB3=${w.b3_ssid}\t${w.b3_pass || ''}`);

  // Cache ringan UID -> Nama untuk mode offline total
  for (const m of membersWithUid) {
    if (m.uid) {
      lines.push(`U=${m.uid}\t${String(m.name || '').replace(/[\r\n\t]/g, ' ').slice(0, 24)}`);
    }
  }

  await cache.set(CACHE_KEYS.deviceSyncPayload(), lines, CACHE_TTL.DEVICE_SYNC);
  return lines;
}

export default async function handler(req: ApiRequest, res: ApiResponse): Promise<unknown> {
  try {
    // 1. ENDPOINT KHUSUS ESP32: SYNC CONFIG, MULTI-WIFI, JAM & CACHE RINGAN (HEMAT RAM)
    //    Kontrak DIBEKUKAN: text/plain baris KEY=VALUE.
    if (req.method === 'GET' && isDevice(req)) {
      const deviceId = cleanDeviceId(queryStr(req.query?.deviceId));
      const ip = cleanIp(queryStr(req.query?.ip));
      const rawBuf = queryStr(req.query?.buf);
      const parsedBuf = rawBuf !== '' ? cleanInt(rawBuf, 0, 100000, 0) : undefined;

      const [staticLines] = await Promise.all([
        getCachedSyncBodyLines(),
        dataStore.devices.upsertHeartbeat({
          deviceId,
          lastSeen: Date.now(),
          ip: ip || undefined,
          bufferCount: parsedBuf
        })
      ]);

      const lines = [`EPOCH=${Math.floor(Date.now() / 1000)}`, ...staticLines];
      res.setHeader('Content-Type', 'text/plain; charset=utf-8');
      return res.status(200).send(lines.join('\n'));
    }

    // 2. ENDPOINT WEB ADMIN: LIHAT DAFTAR ALAT & SETTING MULTI-WIFI
    if (req.method === 'GET') {
      const sess = await requireRole(req, res, ['super_admin']);
      if (!sess) return;
      if (queryStr(req.query?.action) === 'poll_uid') {
        const pending = await dataStore.transaction(async (tx) => {
          const cap = await tx.appConfig.get<PendingUidCapture>('pending_uid');
          if (cap) await tx.appConfig.delete('pending_uid');
          return cap;
        });
        return res.status(200).json({ pending: pending ?? null });
      }
      const [devicesList, wifiCfg, unknownLogs, regMode] = await Promise.all([
        dataStore.devices.list(),
        dataStore.appConfig.get<WifiConfig>('device_wifi'),
        dataStore.unknownUidLogs.list({ limit: 100 }),
        dataStore.appConfig.get<RegModeState>('reg_mode')
      ]);

      const devices: DeviceInfo[] = devicesList.map(({ lastSeenMs: _ms, ...d }) => d);
      // Password WiFi hanya dikirim utuh ke Root Admin
      const wifi: Record<string, string> = {};
      if (wifiCfg) {
        for (const [key, value] of Object.entries(wifiCfg)) {
          const strVal = typeof value === 'string' ? value : '';
          wifi[key] = sess.role !== 'root_admin' && key.endsWith('_pass')
            ? (strVal ? '********' : '')
            : strVal;
        }
      }
      return res.status(200).json({
        devices,
        wifi,
        unknownLogs,
        regModeActive: Boolean(regMode && regMode.active)
      });
    }

    if (req.method !== 'POST') return methodNotAllowed(res);
    const body = getBody(req, BODY_LIMITS.small);
    const action = cleanStr(body.action, 30);

    // 3. ESP32 LAPOR STATUS (HEARTBEAT)
    if (action === 'heartbeat' && isDevice(req)) {
      const deviceId = cleanDeviceId(body.deviceId);
      const ip = cleanIp(body.ip);
      const bufferCount =
        body.bufferCount !== undefined ? cleanInt(body.bufferCount, 0, 100000, 0) : undefined;
      const lastUid = cleanStr(body.lastUid, 32).toUpperCase();

      await dataStore.devices.upsertHeartbeat({
        deviceId,
        ip: ip || undefined,
        bufferCount,
        lastUid: lastUid || undefined,
        lastSeen: Date.now()
      });
      return res.status(200).json({ ok: true });
    }
    if (action === 'heartbeat') {
      return sendError(res, 401, 'DEVICE_UNAUTHORIZED', 'x-device-key tidak valid.');
    }

    // 4. SIMPAN MULTI-WIFI (KHUSUS ROOT ADMIN)
    if (action === 'save_wifi') {
      const sess = await requireRole(req, res, ['root_admin']);
      if (!sess) return;
      const ssid = (v: unknown): string => cleanStr(v, 32);
      const pass = (v: unknown): string =>
        typeof v === 'string' ? v.replace(/[\r\n\t]/g, '').slice(0, 64) : '';
      const wifiData: WifiConfig = {
        p1_ssid: ssid(body.p1_ssid),
        p1_pass: pass(body.p1_pass),
        p2_ssid: ssid(body.p2_ssid),
        p2_pass: pass(body.p2_pass),
        b1_ssid: ssid(body.b1_ssid),
        b1_pass: pass(body.b1_pass),
        b2_ssid: ssid(body.b2_ssid),
        b2_pass: pass(body.b2_pass),
        b3_ssid: ssid(body.b3_ssid),
        b3_pass: pass(body.b3_pass)
      };
      if (body.p3_ssid !== undefined || body.p3_pass !== undefined) {
        wifiData.p3_ssid = ssid(body.p3_ssid);
        wifiData.p3_pass = pass(body.p3_pass);
      }
      await dataStore.appConfig.set<WifiConfig>('device_wifi', wifiData);
      await getCacheStore().delete(CACHE_KEYS.deviceSyncPayload());
      await writeAudit(sess, 'SAVE_WIFI', 'device_wifi', 'Konfigurasi Multi-WiFi diperbarui');
      return res.status(200).json({ ok: true, wifi: wifiData });
    }

    // 5. AKTIFKAN / MATIKAN MODE SCAN KARTU BARU (TTL 2 MENIT)
    if (action === 'set_reg_mode') {
      const sess = await requireRole(req, res, ['super_admin']);
      if (!sess) return;
      await dataStore.transaction(async (tx) => {
        if (body.enabled) {
          await tx.appConfig.set<RegModeState>(
            'reg_mode',
            { active: true, by: sess.id },
            Date.now() + 120_000
          );
          await tx.appConfig.delete('pending_uid');
        } else {
          await tx.appConfig.delete('reg_mode');
          await tx.appConfig.delete('pending_uid');
        }
      });
      return res.status(200).json({ ok: true, enabled: Boolean(body.enabled) });
    }

    // 6. HAPUS LOG KARTU TIDAK DIKENAL (NON-KRITIS, LANGSUNG HAPUS)
    if (action === 'clear_unknown') {
      const sess = await requireRole(req, res, ['super_admin']);
      if (!sess) return;
      await dataStore.unknownUidLogs.deleteAll();
      return res.status(200).json({ ok: true });
    }

    return sendError(res, 400, 'UNKNOWN_ACTION', 'Action tidak valid');
  } catch (err: unknown) {
    return handleError(res, err);
  }
}
