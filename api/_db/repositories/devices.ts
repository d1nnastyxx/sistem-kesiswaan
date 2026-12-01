import { asc, eq } from 'drizzle-orm';
import type { DeviceHeartbeatInput, DeviceRepository, StoredDeviceRow } from '../contracts.js';
import { pgDevices } from '../schema/pg.js';
import { sqliteDevices } from '../schema/sqlite.js';
import type { SqlContext } from '../transaction.js';
import { msToWibFull } from '../academic-year.js';

interface RawDeviceRow {
  deviceId: string;
  lastSeen: number | null;
  ip: string | null;
  bufferCount: number;
  lastUid: string | null;
}

function mapDeviceRow(row: RawDeviceRow): StoredDeviceRow {
  const out: StoredDeviceRow = {
    deviceId: row.deviceId,
    lastSeen: row.lastSeen !== null && row.lastSeen !== undefined ? msToWibFull(Number(row.lastSeen)) : '',
    lastSeenMs: row.lastSeen !== null && row.lastSeen !== undefined ? Number(row.lastSeen) : null,
    ip: row.ip ?? '',
    bufferCount: Number(row.bufferCount ?? 0)
  };
  if (row.lastUid) out.lastUid = row.lastUid;
  return out;
}

export function createDeviceRepository(ctx: SqlContext): DeviceRepository {
  return {
    async getByDeviceId(deviceId: string): Promise<StoredDeviceRow | null> {
      const cleaned = deviceId.trim().toUpperCase();
      if (!cleaned) return null;
      if (ctx.dialect === 'postgres') {
        const db = await ctx.getExecutor();
        const [row] = await db
          .select()
          .from(pgDevices)
          .where(eq(pgDevices.deviceId, cleaned))
          .limit(1);
        return row ? mapDeviceRow(row) : null;
      }
      const db = await ctx.getExecutor();
      const [row] = await db
        .select()
        .from(sqliteDevices)
        .where(eq(sqliteDevices.deviceId, cleaned))
        .limit(1);
      return row ? mapDeviceRow(row) : null;
    },

    async list(): Promise<StoredDeviceRow[]> {
      if (ctx.dialect === 'postgres') {
        const db = await ctx.getExecutor();
        const rows = await db.select().from(pgDevices).orderBy(asc(pgDevices.deviceId));
        return rows.map(mapDeviceRow);
      }
      const db = await ctx.getExecutor();
      const rows = await db.select().from(sqliteDevices).orderBy(asc(sqliteDevices.deviceId));
      return rows.map(mapDeviceRow);
    },

    async upsertHeartbeat(device: DeviceHeartbeatInput): Promise<StoredDeviceRow> {
      const deviceId = device.deviceId.trim().toUpperCase();
      const existing = await this.getByDeviceId(deviceId);
      const vals = {
        deviceId,
        lastSeen: device.lastSeen !== undefined ? device.lastSeen : Date.now(),
        ip: device.ip && device.ip.trim() ? device.ip.trim() : (existing?.ip || null),
        bufferCount:
          device.bufferCount !== undefined
            ? Math.max(0, Math.trunc(device.bufferCount))
            : (existing?.bufferCount ?? 0),
        lastUid:
          device.lastUid && device.lastUid.trim()
            ? device.lastUid.trim().toUpperCase()
            : (existing?.lastUid || null)
      };

      if (ctx.dialect === 'postgres') {
        const db = await ctx.getExecutor();
        const [row] = await db
          .insert(pgDevices)
          .values(vals)
          .onConflictDoUpdate({
            target: pgDevices.deviceId,
            set: {
              lastSeen: vals.lastSeen,
              ip: vals.ip,
              bufferCount: vals.bufferCount,
              lastUid: vals.lastUid
            }
          })
          .returning();
        return mapDeviceRow(row!);
      }

      const db = await ctx.getExecutor();
      const [row] = await db
        .insert(sqliteDevices)
        .values(vals)
        .onConflictDoUpdate({
          target: sqliteDevices.deviceId,
          set: {
            lastSeen: vals.lastSeen,
            ip: vals.ip,
            bufferCount: vals.bufferCount,
            lastUid: vals.lastUid
          }
        })
        .returning();
      return mapDeviceRow(row!);
    },

    async deleteAll(): Promise<number> {
      if (ctx.dialect === 'postgres') {
        const db = await ctx.getExecutor();
        const rows = await db.delete(pgDevices).returning({ deviceId: pgDevices.deviceId });
        return rows.length;
      }
      const db = await ctx.getExecutor();
      const rows = await db.delete(sqliteDevices).returning({ deviceId: sqliteDevices.deviceId });
      return rows.length;
    }
  };
}
