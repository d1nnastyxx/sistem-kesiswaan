import './_setup.js';
import { test, describe, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import {
  db,
  createDatabaseAdapter,
  resolveDatabaseProvider,
  createMemoryAdapter,
  createRedisAdapter,
  UnsupportedProviderError,
  DatabaseConfigError,
  PLANNED_PROVIDERS
} from '../api/_db.js';
import { claimTx, runIdempotent } from '../api/_core.js';

beforeEach(async () => {
  if (db._reset) await db._reset();
});

describe('Database-Agnostic Architecture (Ports & Adapters)', () => {
  test('1-3. Provider configuration: default Redis, mendukung DB_PROVIDER dan DB_DRIVER', () => {
    assert.equal(resolveDatabaseProvider({}), 'redis');
    assert.equal(resolveDatabaseProvider({ DB_DRIVER: 'memory' }), 'memory');
    assert.equal(resolveDatabaseProvider({ DB_PROVIDER: 'redis', DB_DRIVER: 'memory' }), 'redis');
    assert.equal(resolveDatabaseProvider({ DB_PROVIDER: '  POSTGRES ' }), 'postgres');

    const redisAdapter = createDatabaseAdapter({ env: {} });
    assert.equal(redisAdapter.provider, 'redis');
    assert.equal(redisAdapter.driver, 'redis');
    assert.equal(redisAdapter.capabilities.ttl, true);
    assert.equal(redisAdapter.capabilities.atomicSetNX, true);
    assert.equal(redisAdapter.capabilities.atomicIncr, true);
  });

  test('4-5. In-memory adapter & Upstash-like serialization compatibility', async () => {
    const mem = createMemoryAdapter({ prefix: 'unit' });
    assert.equal(mem.provider, 'memory');
    await mem.connect();
    assert.equal(await mem.ping(), 'PONG');

    await mem.set('cfg', { a: 1, b: 'ok' });
    assert.deepEqual(await mem.get('cfg'), { a: 1, b: 'ok' });

    await mem.setItem('members', '0012345678', { nisn: '0012345678', name: 'Ani' });
    const loaded = await mem.getItem<{ nisn: string; name: string }>('members', '0012345678');
    assert.equal(loaded?.nisn, '0012345678');
    assert.equal(typeof loaded?.nisn, 'string');

    await mem.pushLog('logs', { id: 1 }, 2);
    await mem.pushLog('logs', { id: 2 }, 2);
    await mem.pushLog('logs', { id: 3 }, 2);
    const logs = await mem.getLogs<{ id: number }>('logs', 10);
    assert.deepEqual(logs, [{ id: 3 }, { id: 2 }]);
    await mem.disconnect();
  });

  test('6. DB_PREFIX preservation & key pattern scanning', async () => {
    const a = createMemoryAdapter({ prefix: 'v2' });
    const b = createMemoryAdapter({ prefix: 'staging' });
    await a.set('att:2026-11-28', { ok: true });
    await a.set('att:2026-11-29', { ok: true });
    await a.set('other', { ok: true });
    await b.set('att:2026-11-28', { ok: false });

    assert.deepEqual(await a.keys('att:*'), ['att:2026-11-28', 'att:2026-11-29']);
    assert.deepEqual(await b.keys('att:*'), ['att:2026-11-28']);
  });

  test('7-8. Atomic setNX, incr, dan duplicate txId protection', async () => {
    const first = await db.setNX('lock:1', { owner: 'a' }, 60);
    const second = await db.setNX('lock:1', { owner: 'b' }, 60);
    assert.equal(first, true);
    assert.equal(second, false);

    assert.equal(await db.incr('counter:1', 60), 1);
    assert.equal(await db.incr('counter:1', 60), 2);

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

  test('9. Leading-zero NISN preservation dalam rfid_map ({ nisn })', async () => {
    await db.setItem('rfid_map', 'UID001', { nisn: '0012345678' });
    const mapped = await db.getItem<{ nisn: string }>('rfid_map', 'UID001');
    assert.deepEqual(mapped, { nisn: '0012345678' });
    assert.equal(mapped?.nisn, '0012345678');
    assert.notEqual(mapped?.nisn, '12345678');
  });

  test('10. Database healthCheck()', async () => {
    const health = await db.healthCheck();
    assert.equal(health.ok, true);
    assert.equal(health.provider, 'memory');
    assert.equal(typeof health.latencyMs, 'number');
  });

  test('11. Unsupported / planned providers melempar UnsupportedProviderError tanpa silent fallback', () => {
    for (const p of PLANNED_PROVIDERS) {
      assert.throws(
        () => createDatabaseAdapter({ provider: p }),
        (err: unknown) => err instanceof UnsupportedProviderError && err.planned === true && err.provider === p,
        p
      );
    }
    assert.throws(
      () => createDatabaseAdapter({ provider: 'oracle-xyz' }),
      (err: unknown) => err instanceof UnsupportedProviderError && err.planned === false
    );
  });

  test('12. Error propagation: Redis adapter tanpa URL/token melempar DatabaseConfigError', async () => {
    const unconfiguredRedis = createRedisAdapter({ prefix: 'v2', url: '', token: '' });
    await assert.rejects(
      () => unconfiguredRedis.ping(),
      (err: unknown) => err instanceof DatabaseConfigError && err.code === 'DB_CONFIG_ERROR'
    );
    const health = await unconfiguredRedis.healthCheck();
    assert.equal(health.ok, false);
    assert.equal(health.provider, 'redis');
    assert.equal(health.latencyMs, null);
  });
});
