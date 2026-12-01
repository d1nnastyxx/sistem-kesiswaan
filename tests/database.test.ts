import './_setup.js';
import { test, describe, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import {
  dataStore,
  createDataStore,
  resolveDatabaseDriver,
  UnsupportedDriverError,
  DatabaseConfigError,
  computeAcademicYearFromDate,
  resolveAcademicYear
} from '../api/_db.js';
import { claimTx, runIdempotent } from '../api/_core.js';

beforeEach(async () => {
  if (dataStore._resetForTests) await dataStore._resetForTests();
});

describe('Drizzle Multi-Database SQL Architecture (PostgreSQL & SQLite)', () => {
  test('1-3. Driver resolution: produksi default postgres, lokal default sqlite, DB_DRIVER eksplisit', () => {
    assert.equal(resolveDatabaseDriver({}), 'sqlite');
    assert.equal(resolveDatabaseDriver({ NODE_ENV: 'production' }), 'postgres');
    assert.equal(resolveDatabaseDriver({ VERCEL_ENV: 'production' }), 'postgres');
    assert.equal(resolveDatabaseDriver({ DB_DRIVER: '  POSTGRES ' }), 'postgres');
    assert.equal(resolveDatabaseDriver({ NODE_ENV: 'production', DB_DRIVER: 'sqlite' }), 'sqlite');
  });

  test('4-5. SQLite :memory: Drizzle repository CRUD & leading-zero NISN string integrity', async () => {
    const memStore = createDataStore({ driver: 'sqlite', databaseUrl: ':memory:' });
    try {
      assert.equal(memStore.driver, 'sqlite');
      assert.equal(await memStore.ping(), 'PONG');

      await memStore.appConfig.set('cfg', { a: 1, b: 'ok' });
      assert.deepEqual(await memStore.appConfig.get('cfg'), { a: 1, b: 'ok' });

      await memStore.members.create({
        nisn: '0012345678',
        name: 'Ani',
        kelas: 'XII-A',
        type: 'siswa',
        uid: 'UID001'
      });
      const loaded = await memStore.members.getByNisn('0012345678');
      assert.equal(loaded?.nisn, '0012345678');
      assert.equal(typeof loaded?.nisn, 'string');

      await memStore.auditLogs.create({ actor: 'A', role: 'root_admin', action: 'ONE' });
      await memStore.auditLogs.create({ actor: 'A', role: 'root_admin', action: 'TWO' });
      await memStore.auditLogs.create({ actor: 'A', role: 'root_admin', action: 'THREE' });
      const logs = await memStore.auditLogs.list({ limit: 2 });
      assert.deepEqual(logs.map(l => l.action), ['THREE', 'TWO']);
    } finally {
      await memStore.close();
    }
  });

  test('6. Academic year resolution (WIB Juli-Juni & override ACADEMIC_YEAR)', () => {
    assert.equal(computeAcademicYearFromDate('2026-06-30'), '2025/2026');
    assert.equal(computeAcademicYearFromDate('2026-07-01'), '2026/2027');
    assert.equal(resolveAcademicYear({ date: '2026-06-15', env: {} }), '2025/2026');
    assert.equal(resolveAcademicYear({ date: '2026-07-15', env: {} }), '2026/2027');
    assert.equal(
      resolveAcademicYear({ date: '2026-06-15', env: { ACADEMIC_YEAR: '2027/2028' } }),
      '2027/2028'
    );
  });

  test('7-8. Atomic rate limit increment, idempotency claimTx, dan duplicate txId protection', async () => {
    const first = await dataStore.rateLimits.increment('counter:1', 60);
    const second = await dataStore.rateLimits.increment('counter:1', 60);
    assert.equal(first.count, 1);
    assert.equal(second.count, 2);

    const c1 = await claimTx('tx-db-1');
    const c2 = await claimTx('tx-db-1');
    assert.equal(c1.state, 'new');
    assert.equal(c2.state, 'pending');

    let runs = 0;
    const [r1, r2] = await Promise.all([
      runIdempotent('tx-db-2', async () => {
        runs++;
        return { status: 200, body: { ok: true, runs } };
      }),
      runIdempotent('tx-db-2', async () => {
        runs++;
        return { status: 200, body: { ok: true, runs } };
      })
    ]);
    assert.equal(runs, 1);
    assert.ok([r1.status, r2.status].includes(200));
  });

  test('9. Leading-zero NISN preservation melalui lookup UID di tabel members', async () => {
    await dataStore.members.create({
      nisn: '0012345678',
      name: 'Nol Depan',
      kelas: 'X-1',
      uid: 'UID001'
    });
    const mapped = await dataStore.members.findSummaryByUid('UID001');
    assert.equal(mapped?.nisn, '0012345678');
    assert.notEqual(mapped?.nisn, '12345678');
  });

  test('10. Database healthCheck()', async () => {
    const health = await dataStore.healthCheck();
    assert.equal(health.ok, true);
    assert.equal(health.driver, 'sqlite');
    assert.equal(typeof health.latencyMs, 'number');
  });

  test('11. Unsupported drivers melempar UnsupportedDriverError tanpa silent fallback', () => {
    for (const d of ['redis', 'memory', 'oracle-xyz', 'mysql']) {
      assert.throws(
        () => createDataStore({ driver: d }),
        (err: unknown) => err instanceof UnsupportedDriverError && err.driver === d,
        d
      );
    }
  });

  test('12. Error propagation: PostgreSQL tanpa DATABASE_URL melempar DatabaseConfigError (tanpa fallback SQLite)', () => {
    assert.throws(
      () => createDataStore({ driver: 'postgres', env: { DATABASE_URL: '' } }),
      (err: unknown) => err instanceof DatabaseConfigError && err.code === 'DB_CONFIG_ERROR'
    );
  });
});
