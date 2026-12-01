import { asc, eq, sql } from 'drizzle-orm';
import type { StaffRole } from '../../../types/index.js';
import type {
  StaffCreateInput,
  StaffPatchInput,
  StaffRepository,
  StoredStaffRow
} from '../contracts.js';
import { pgStaff } from '../schema/pg.js';
import { sqliteStaff } from '../schema/sqlite.js';
import type { SqlContext } from '../transaction.js';
import { monotonicNowMs } from '../academic-year.js';
import { STAFF_ROLES, validateEnumAllowlist } from '../validation.js';

interface RawStaffRow {
  username: string;
  fullName: string;
  role: string;
  active: boolean;
  passHash: string;
  tokenVersion: number;
  revokedAt: number | null;
  createdAt: number;
  updatedAt: number;
}

function mapStaffRow(row: RawStaffRow): StoredStaffRow {
  return {
    username: row.username,
    fullName: row.fullName,
    role: row.role as StaffRole,
    active: Boolean(row.active),
    passHash: row.passHash,
    tokenVersion: Number(row.tokenVersion ?? 1),
    revokedAt: row.revokedAt ?? null,
    createdAt: Number(row.createdAt),
    updatedAt: Number(row.updatedAt)
  };
}

function prepareStaffValues(input: StaffCreateInput) {
  const role = validateEnumAllowlist(input.role, STAFF_ROLES, 'staff.role');
  const now = monotonicNowMs();
  return {
    username: input.username.trim().toLowerCase(),
    fullName: input.fullName,
    role,
    active: input.active !== false,
    passHash: input.passHash,
    tokenVersion: Math.max(1, Math.trunc(input.tokenVersion ?? 1)),
    revokedAt: input.revokedAt ?? null,
    createdAt: input.createdAt ?? now,
    updatedAt: input.updatedAt ?? now
  };
}

export function createStaffRepository(ctx: SqlContext): StaffRepository {
  return {
    async getByUsername(username: string): Promise<StoredStaffRow | null> {
      const normalized = username.trim().toLowerCase();
      if (!normalized) return null;
      if (ctx.dialect === 'postgres') {
        const db = await ctx.getExecutor();
        const [row] = await db
          .select()
          .from(pgStaff)
          .where(eq(pgStaff.username, normalized))
          .limit(1);
        return row ? mapStaffRow(row) : null;
      }
      const db = await ctx.getExecutor();
      const [row] = await db
        .select()
        .from(sqliteStaff)
        .where(eq(sqliteStaff.username, normalized))
        .limit(1);
      return row ? mapStaffRow(row) : null;
    },

    async list(): Promise<StoredStaffRow[]> {
      if (ctx.dialect === 'postgres') {
        const db = await ctx.getExecutor();
        const rows = await db.select().from(pgStaff).orderBy(asc(pgStaff.username));
        return rows.map(mapStaffRow);
      }
      const db = await ctx.getExecutor();
      const rows = await db.select().from(sqliteStaff).orderBy(asc(sqliteStaff.username));
      return rows.map(mapStaffRow);
    },

    async create(staff: StaffCreateInput): Promise<StoredStaffRow> {
      const vals = prepareStaffValues(staff);
      if (ctx.dialect === 'postgres') {
        const db = await ctx.getExecutor();
        const [row] = await db.insert(pgStaff).values(vals).returning();
        return mapStaffRow(row!);
      }
      const db = await ctx.getExecutor();
      const [row] = await db.insert(sqliteStaff).values(vals).returning();
      return mapStaffRow(row!);
    },

    async update(username: string, patch: StaffPatchInput): Promise<StoredStaffRow | null> {
      const normalized = username.trim().toLowerCase();
      if (!normalized) return null;
      const setObj: Record<string, unknown> = { updatedAt: patch.updatedAt ?? monotonicNowMs() };
      if (patch.fullName !== undefined) setObj.fullName = patch.fullName;
      if (patch.role !== undefined) {
        setObj.role = validateEnumAllowlist(patch.role, STAFF_ROLES, 'staff.role');
      }
      if (patch.active !== undefined) setObj.active = Boolean(patch.active);
      if (patch.passHash !== undefined) setObj.passHash = patch.passHash;
      if (patch.tokenVersion !== undefined) {
        setObj.tokenVersion = Math.max(1, Math.trunc(patch.tokenVersion));
      }
      if (patch.revokedAt !== undefined) setObj.revokedAt = patch.revokedAt;

      if (ctx.dialect === 'postgres') {
        const db = await ctx.getExecutor();
        const [row] = await db
          .update(pgStaff)
          .set(setObj)
          .where(eq(pgStaff.username, normalized))
          .returning();
        return row ? mapStaffRow(row) : null;
      }
      const db = await ctx.getExecutor();
      const [row] = await db
        .update(sqliteStaff)
        .set(setObj)
        .where(eq(sqliteStaff.username, normalized))
        .returning();
      return row ? mapStaffRow(row) : null;
    },

    async upsert(staff: StaffCreateInput): Promise<StoredStaffRow> {
      const vals = prepareStaffValues(staff);
      if (ctx.dialect === 'postgres') {
        const db = await ctx.getExecutor();
        const [row] = await db
          .insert(pgStaff)
          .values(vals)
          .onConflictDoUpdate({
            target: pgStaff.username,
            set: {
              fullName: vals.fullName,
              role: vals.role,
              active: vals.active,
              passHash: vals.passHash,
              tokenVersion: vals.tokenVersion,
              revokedAt: vals.revokedAt,
              updatedAt: vals.updatedAt
            }
          })
          .returning();
        return mapStaffRow(row!);
      }
      const db = await ctx.getExecutor();
      const [row] = await db
        .insert(sqliteStaff)
        .values(vals)
        .onConflictDoUpdate({
          target: sqliteStaff.username,
          set: {
            fullName: vals.fullName,
            role: vals.role,
            active: vals.active,
            passHash: vals.passHash,
            tokenVersion: vals.tokenVersion,
            revokedAt: vals.revokedAt,
            updatedAt: vals.updatedAt
          }
        })
        .returning();
      return mapStaffRow(row!);
    },

    async delete(username: string): Promise<boolean> {
      const normalized = username.trim().toLowerCase();
      if (!normalized) return false;
      if (ctx.dialect === 'postgres') {
        const db = await ctx.getExecutor();
        const rows = await db
          .delete(pgStaff)
          .where(eq(pgStaff.username, normalized))
          .returning({ username: pgStaff.username });
        return rows.length > 0;
      }
      const db = await ctx.getExecutor();
      const rows = await db
        .delete(sqliteStaff)
        .where(eq(sqliteStaff.username, normalized))
        .returning({ username: sqliteStaff.username });
      return rows.length > 0;
    },

    async deleteAll(): Promise<number> {
      if (ctx.dialect === 'postgres') {
        const db = await ctx.getExecutor();
        const rows = await db.delete(pgStaff).returning({ username: pgStaff.username });
        return rows.length;
      }
      const db = await ctx.getExecutor();
      const rows = await db.delete(sqliteStaff).returning({ username: sqliteStaff.username });
      return rows.length;
    },

    async incrementTokenVersion(username: string): Promise<number | null> {
      const normalized = username.trim().toLowerCase();
      if (!normalized) return null;
      const now = monotonicNowMs();
      if (ctx.dialect === 'postgres') {
        const db = await ctx.getExecutor();
        const [row] = await db
          .update(pgStaff)
          .set({
            tokenVersion: sql`${pgStaff.tokenVersion} + 1`,
            updatedAt: now
          })
          .where(eq(pgStaff.username, normalized))
          .returning({ tokenVersion: pgStaff.tokenVersion });
        return row ? Number(row.tokenVersion) : null;
      }
      const db = await ctx.getExecutor();
      const [row] = await db
        .update(sqliteStaff)
        .set({
          tokenVersion: sql`${sqliteStaff.tokenVersion} + 1`,
          updatedAt: now
        })
        .where(eq(sqliteStaff.username, normalized))
        .returning({ tokenVersion: sqliteStaff.tokenVersion });
      return row ? Number(row.tokenVersion) : null;
    },

    async revokeSessions(username: string, revokedAt: number): Promise<boolean> {
      const normalized = username.trim().toLowerCase();
      if (!normalized) return false;
      const now = monotonicNowMs();
      if (ctx.dialect === 'postgres') {
        const db = await ctx.getExecutor();
        const rows = await db
          .update(pgStaff)
          .set({
            revokedAt,
            updatedAt: now
          })
          .where(eq(pgStaff.username, normalized))
          .returning({ username: pgStaff.username });
        return rows.length > 0;
      }
      const db = await ctx.getExecutor();
      const rows = await db
        .update(sqliteStaff)
        .set({
          revokedAt,
          updatedAt: now
        })
        .where(eq(sqliteStaff.username, normalized))
        .returning({ username: sqliteStaff.username });
      return rows.length > 0;
    }
  };
}
