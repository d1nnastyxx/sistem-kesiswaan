import { resetDb, dataStore } from '../_helpers.js';
import { test, beforeEach, describe } from 'node:test';
import assert from 'node:assert/strict';
import {
  cleanupExpiredRecords,
  DatabaseConfigError,
  UniqueConstraintError
} from '../../api/_db.js';
import {
  isLocalOrLanHost,
  resolvePostgresConfig
} from '../../api/_db/drivers/postgres.js';

beforeEach(resetDb);

describe('Domain Repositories, TTL Cleanup & PostgreSQL Driver Config', () => {
  test('PostgreSQL driver config: prepare=false, pool max serverless<=5, SSL remote vs local LAN, DIRECT_URL non-runtime', () => {
    // Supabase Transaction Pooler :6543 di Vercel
    const supaCfg = resolvePostgresConfig({
      env: {
        VERCEL: '1',
        DATABASE_URL: 'postgresql://postgres.abc:secret@aws-0-ap-southeast-1.pooler.supabase.com:6543/postgres',
        DIRECT_URL: 'postgresql://postgres:secret@db.abc.supabase.co:5432/postgres',
        DB_POOL_MAX: '20'
      }
    });
    assert.equal(supaCfg.prepare, false);
    assert.equal(supaCfg.port, 6543, 'Runtime wajib pakai DATABASE_URL bukan DIRECT_URL');
    assert.equal(supaCfg.ssl, 'require', 'Remote host wajib SSL require');
    assert.equal(supaCfg.max, 5, 'Pool serverless default/capped maksimum 5');

    // Local Docker / LAN Postgres
    const lanCfg = resolvePostgresConfig({
      env: {
        DATABASE_URL: 'postgresql://kesiswaan:pass@192.168.1.10:5432/kesiswaan'
      }
    });
    assert.equal(lanCfg.isLocalHost, true);
    assert.equal(lanCfg.ssl, false);
    assert.equal(isLocalOrLanHost('localhost'), true);
    assert.equal(isLocalOrLanHost('10.0.0.5'), true);
    assert.equal(isLocalOrLanHost('172.18.0.2'), true);
    assert.equal(isLocalOrLanHost('db.supabase.co'), false);

    // Invalid DB_SSL & missing DATABASE_URL (walau DIRECT_URL diisi!)
    assert.throws(
      () => resolvePostgresConfig({ env: { DIRECT_URL: 'postgresql://a:b@localhost:5432/db' } }),
      (err: unknown) => err instanceof DatabaseConfigError
    );
    assert.throws(
      () =>
        resolvePostgresConfig({
          env: {
            DATABASE_URL: 'postgresql://a:b@db.supabase.co:5432/db',
            DB_SSL: 'invalid-ssl'
          }
        }),
      (err: unknown) => err instanceof DatabaseConfigError
    );
  });

  test('MemberRepository: multiple NULL uid diizinkan, duplicate non-null uid ditolak UniqueConstraintError, sorting & search aman', async () => {
    await dataStore.members.create({ nisn: '0010000001', name: 'Zaki', kelas: 'XII-A', uid: null, points: 10 });
    await dataStore.members.create({ nisn: '0010000002', name: 'Budi', kelas: 'XII-B', uid: '', points: 40 });
    await dataStore.members.create({ nisn: '0010000003', name: 'Citra', kelas: 'XII-A', uid: 'CARD01', points: 20 });

    await assert.rejects(
      () =>
        dataStore.members.create({
          nisn: '0010000004',
          name: 'Dup',
          kelas: 'XII-A',
          uid: 'card01'
        }),
      (err: unknown) => err instanceof UniqueConstraintError
    );

    const byPointsDesc = await dataStore.members.list({ sortBy: 'points', sortDir: 'desc' });
    assert.deepEqual(
      byPointsDesc.map(m => m.nisn),
      ['0010000002', '0010000003', '0010000001']
    );

    const searchCitra = await dataStore.members.list({ search: 'citra' });
    assert.equal(searchCitra.length, 1);
    assert.equal(searchCitra[0]?.nisn, '0010000003');
  });

  test('AttendanceRepository: listByAcademicYear & single source of truth checkOut ke recap + student history', async () => {
    await dataStore.members.create({ nisn: '0081234567', name: 'Rina', kelas: 'XI-A', uid: 'RINA01' });

    await dataStore.attendance.upsertTap({
      date: '2026-06-15',
      nisn: '0081234567',
      name: 'Rina',
      kelas: 'XI-A',
      status: 'HADIR',
      checkIn: '06:45:00',
      checkOut: '',
      lateMinutes: 0,
      method: 'RFID'
    });
    await dataStore.attendance.upsertTap({
      date: '2026-07-15',
      nisn: '0081234567',
      name: 'Rina',
      kelas: 'XI-A',
      status: 'HADIR',
      checkIn: '06:50:00',
      checkOut: '',
      lateMinutes: 0,
      method: 'RFID'
    });

    await dataStore.attendance.checkOut('2026-07-15', '0081234567', '14:05:00');

    const recap = await dataStore.attendance.getDailyRecap('2026-07-15');
    const history = await dataStore.attendance.getStudentHistory('0081234567');
    assert.equal(recap[0]?.checkOut, '14:05:00');
    assert.equal(history[0]?.date, '2026-07-15');
    assert.equal(history[0]?.checkOut, '14:05:00');

    const ay2526 = await dataStore.attendance.listByAcademicYear('2025/2026');
    const ay2627 = await dataStore.attendance.listByAcademicYear('2026/2027');
    assert.equal(ay2526.length, 1);
    assert.equal(ay2627.length, 1);
  });

  test('Opportunistic TTL cleanup: menghapus data kedaluwarsa & mempertahankan data aktif', async () => {
    const now = Date.now();
    // Expired entries
    await dataStore.sessions.create({
      token: 'tok-expired',
      userId: 'u1',
      fullName: 'Expired',
      role: 'user',
      iat: now - 10_000,
      tokenVersion: 0,
      expiresAt: now - 1_000
    });
    await dataStore.idempotency.createPending('tx-expired', now - 1_000, now - 5_000);
    await dataStore.rateLimits.increment('rl-expired', 1, now - 5_000);
    await dataStore.appConfig.set('kv-expired', { ok: true }, now - 1_000);

    // Active entries
    await dataStore.sessions.create({
      token: 'tok-active',
      userId: 'u2',
      fullName: 'Active',
      role: 'user',
      iat: now,
      tokenVersion: 0,
      expiresAt: now + 60_000
    });
    await dataStore.idempotency.createPending('tx-active', now + 60_000, now);
    await dataStore.rateLimits.increment('rl-active', 60, now);
    await dataStore.appConfig.set('kv-permanent', { lateLimit: '07:00' }, null);
    await dataStore.appConfig.set('kv-active', 'still-valid', now + 60_000);

    const summary = await cleanupExpiredRecords(dataStore, now);
    assert.equal(summary.sessions, 1);
    assert.equal(summary.idempotency, 1);
    assert.equal(summary.rateLimits, 1);
    assert.equal(summary.appKv, 1);

    // Pastikan data aktif & permanen TIDAK terhapus
    assert.ok(await dataStore.sessions.getByToken('tok-active', now));
    assert.ok(await dataStore.idempotency.getByTxId('tx-active', now));
    assert.ok(await dataStore.rateLimits.get('rl-active', now));
    assert.deepEqual(await dataStore.appConfig.get('kv-permanent', now), { lateLimit: '07:00' });
    assert.equal(await dataStore.appConfig.get('kv-active', now), 'still-valid');
  });
});
