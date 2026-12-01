import { and, eq, gt, lte } from 'drizzle-orm';
import type { MemberType, UserRole } from '../../../types/index.js';
import type { SessionCreateInput, SessionRecord, SessionRepository } from '../contracts.js';
import { pgSessions } from '../schema/pg.js';
import { sqliteSessions } from '../schema/sqlite.js';
import type { SqlContext } from '../transaction.js';
import { USER_ROLES, validateEnumAllowlist } from '../validation.js';

interface RawSessionRow {
  token: string;
  userId: string;
  fullName: string;
  role: string;
  kelas: string | null;
  memberType: string | null;
  iat: number;
  tokenVersion: number;
  expiresAt: number;
}

function mapSessionRow(row: RawSessionRow): SessionRecord {
  const out: SessionRecord = {
    token: row.token,
    id: row.userId,
    fullName: row.fullName,
    role: row.role as UserRole,
    iat: Number(row.iat),
    tokenVersion: Number(row.tokenVersion ?? 0),
    expiresAt: Number(row.expiresAt)
  };
  if (row.kelas !== null && row.kelas !== undefined) out.kelas = row.kelas;
  if (row.memberType === 'siswa' || row.memberType === 'guru') {
    out.type = row.memberType as MemberType;
  }
  return out;
}

export function createSessionRepository(ctx: SqlContext): SessionRepository {
  return {
    async create(session: SessionCreateInput): Promise<SessionRecord> {
      const role = validateEnumAllowlist(session.role, USER_ROLES, 'session.role');
      const vals = {
        token: session.token.slice(0, 128),
        userId: session.userId,
        fullName: session.fullName,
        role,
        kelas: session.kelas ?? null,
        memberType: session.memberType ?? null,
        iat: Math.trunc(session.iat),
        tokenVersion: Math.max(0, Math.trunc(session.tokenVersion)),
        expiresAt: Math.trunc(session.expiresAt)
      };

      if (ctx.dialect === 'postgres') {
        const db = await ctx.getExecutor();
        const [row] = await db
          .insert(pgSessions)
          .values(vals)
          .onConflictDoUpdate({
            target: pgSessions.token,
            set: {
              userId: vals.userId,
              fullName: vals.fullName,
              role: vals.role,
              kelas: vals.kelas,
              memberType: vals.memberType,
              iat: vals.iat,
              tokenVersion: vals.tokenVersion,
              expiresAt: vals.expiresAt
            }
          })
          .returning();
        return mapSessionRow(row!);
      }

      const db = await ctx.getExecutor();
      const [row] = await db
        .insert(sqliteSessions)
        .values(vals)
        .onConflictDoUpdate({
          target: sqliteSessions.token,
          set: {
            userId: vals.userId,
            fullName: vals.fullName,
            role: vals.role,
            kelas: vals.kelas,
            memberType: vals.memberType,
            iat: vals.iat,
            tokenVersion: vals.tokenVersion,
            expiresAt: vals.expiresAt
          }
        })
        .returning();
      return mapSessionRow(row!);
    },

    async getByToken(token: string, nowMs: number = Date.now()): Promise<SessionRecord | null> {
      if (!token || token.length > 128) return null;
      if (ctx.dialect === 'postgres') {
        const db = await ctx.getExecutor();
        const [row] = await db
          .select()
          .from(pgSessions)
          .where(and(eq(pgSessions.token, token), gt(pgSessions.expiresAt, nowMs)))
          .limit(1);
        return row ? mapSessionRow(row) : null;
      }

      const db = await ctx.getExecutor();
      const [row] = await db
        .select()
        .from(sqliteSessions)
        .where(and(eq(sqliteSessions.token, token), gt(sqliteSessions.expiresAt, nowMs)))
        .limit(1);
      return row ? mapSessionRow(row) : null;
    },

    async deleteByToken(token: string): Promise<boolean> {
      if (!token || token.length > 128) return false;
      if (ctx.dialect === 'postgres') {
        const db = await ctx.getExecutor();
        const rows = await db
          .delete(pgSessions)
          .where(eq(pgSessions.token, token))
          .returning({ token: pgSessions.token });
        return rows.length > 0;
      }
      const db = await ctx.getExecutor();
      const rows = await db
        .delete(sqliteSessions)
        .where(eq(sqliteSessions.token, token))
        .returning({ token: sqliteSessions.token });
      return rows.length > 0;
    },

    async deleteByUserId(userId: string): Promise<number> {
      if (!userId.trim()) return 0;
      if (ctx.dialect === 'postgres') {
        const db = await ctx.getExecutor();
        const rows = await db
          .delete(pgSessions)
          .where(eq(pgSessions.userId, userId))
          .returning({ token: pgSessions.token });
        return rows.length;
      }
      const db = await ctx.getExecutor();
      const rows = await db
        .delete(sqliteSessions)
        .where(eq(sqliteSessions.userId, userId))
        .returning({ token: sqliteSessions.token });
      return rows.length;
    },

    async deleteExpired(nowMs: number): Promise<number> {
      if (ctx.dialect === 'postgres') {
        const db = await ctx.getExecutor();
        const rows = await db
          .delete(pgSessions)
          .where(lte(pgSessions.expiresAt, nowMs))
          .returning({ token: pgSessions.token });
        return rows.length;
      }
      const db = await ctx.getExecutor();
      const rows = await db
        .delete(sqliteSessions)
        .where(lte(sqliteSessions.expiresAt, nowMs))
        .returning({ token: sqliteSessions.token });
      return rows.length;
    }
  };
}
