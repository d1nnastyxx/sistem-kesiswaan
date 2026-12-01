import { call, resetDb, sessionFor, addMember, addStaff, dataStore, DEVICE_KEY, ADMIN_PASS } from '../_helpers.js';
import { test, beforeEach, afterEach, describe } from 'node:test';
import assert from 'node:assert/strict';
import {
  CACHE_KEYS,
  CacheCircuitBreaker,
  createCacheStore,
  createTcpRedisCache,
  createUpstashCache,
  noopCache,
  setCacheStore,
  type TcpRedisClientLike,
  type UpstashClientLike
} from '../../api/_cache/index.js';
import auth from '../../api/auth.js';
import device from '../../api/device.js';
import attendance from '../../api/attendance.js';
import users from '../../api/users.js';

beforeEach(resetDb);
afterEach(() => {
  setCacheStore(noopCache);
});

describe('Optional Redis Cache Layer & Fail-Open Circuit Breaker', () => {
  test('Noop mode: default REDIS_ENABLED=false menggunakan noopCache tanpa memuat driver Redis', async () => {
    const c1 = createCacheStore({ env: {} });
    assert.equal(c1.provider, 'noop');
    assert.equal(await c1.get('any'), null);
    await c1.set('any', { a: 1 }, 60);
    assert.equal(await c1.get('any'), null);

    // REDIS_ENABLED=true tanpa URL/token -> warning + fallback noopCache
    const c2 = createCacheStore({ env: { REDIS_ENABLED: 'true' } });
    assert.equal(c2.provider, 'noop');
  });

  test('Upstash REST cache: hit, miss, TTL, delete, deleteMany', async () => {
    const store = new Map<string, { val: string; ex?: number }>();
    const mockClient: UpstashClientLike = {
      async get<T>(key: string) {
        return (store.get(key)?.val ?? null) as unknown as T | null;
      },
      async set(key: string, val: string, opts?: { ex?: number }) {
        store.set(key, { val, ex: opts?.ex });
        return 'OK';
      },
      async del(...keys: string[]) {
        let n = 0;
        for (const k of keys) if (store.delete(k)) n++;
        return n;
      }
    };

    const cache = createUpstashCache({
      url: 'https://mock.upstash.io',
      token: 'tok',
      prefix: 'test',
      clientFactory: async () => mockClient
    });

    assert.equal(cache.provider, 'upstash');
    assert.equal(await cache.get('k1'), null);
    await cache.set('k1', { lateLimit: '07:00' }, 60);
    assert.deepEqual(await cache.get('k1'), { lateLimit: '07:00' });
    assert.equal(store.get('test:k1')?.ex, 60);

    await cache.set('k2', 'hello', 30);
    await cache.delete('k1');
    assert.equal(await cache.get('k1'), null);
    await cache.deleteMany(['k2']);
    assert.equal(await cache.get('k2'), null);
    await cache.close();
  });

  test('TCP Redis cache: hit, miss, TTL EX, delete, deleteMany, close', async () => {
    const store = new Map<string, { val: string; ttl: number }>();
    let closed = false;
    const mockTcp: TcpRedisClientLike = {
      async get(key: string) {
        return store.get(key)?.val ?? null;
      },
      async set(key: string, val: string, mode: 'EX', ttl: number) {
        assert.equal(mode, 'EX');
        store.set(key, { val, ttl });
        return 'OK';
      },
      async del(...keys: string[]) {
        let n = 0;
        for (const k of keys) if (store.delete(k)) n++;
        return n;
      },
      async quit() {
        closed = true;
        return 'OK';
      }
    };

    const cache = createTcpRedisCache({
      redisUrl: 'redis://127.0.0.1:6379',
      prefix: 'tcp',
      clientFactory: async () => mockTcp
    });

    assert.equal(cache.provider, 'tcp');
    assert.equal(await cache.get('rfid_uid:AA01'), null);
    await cache.set('rfid_uid:AA01', { nisn: '0012345678' }, 300);
    assert.deepEqual(await cache.get('rfid_uid:AA01'), { nisn: '0012345678' });
    assert.equal(store.get('tcp:rfid_uid:AA01')?.ttl, 300);

    await cache.deleteMany(['rfid_uid:AA01']);
    assert.equal(await cache.get('rfid_uid:AA01'), null);
    await cache.close();
    assert.equal(closed, true);
  });

  test('Circuit breaker: timeout & exception -> OPEN -> bypass during cooldown -> HALF_OPEN recovery -> CLOSED', async () => {
    let fakeTime = 1_000_000;
    const transitions: string[] = [];
    const breaker = new CacheCircuitBreaker({
      timeoutMs: 60,
      cooldownMs: 30_000,
      failureThreshold: 1,
      now: () => fakeTime,
      onStateChange: (st) => transitions.push(st)
    });

    assert.equal(breaker.getState(), 'CLOSED');

    // 1. Timeout triggers OPEN
    const timedOut = await breaker.execute(
      () => new Promise<string>(resolve => setTimeout(() => resolve('late'), 250)),
      null
    );
    assert.equal(timedOut, null);
    assert.equal(breaker.getState(), 'OPEN');

    // 2. While OPEN, op is NOT executed (fail-open immediately)
    let calledWhileOpen = 0;
    const bypassed = await breaker.execute(async () => {
      calledWhileOpen++;
      return 'should-not-run';
    }, null);
    assert.equal(bypassed, null);
    assert.equal(calledWhileOpen, 0);

    // 3. After cooldown elapsed -> HALF_OPEN -> probe succeeds -> CLOSED
    fakeTime += 31_000;
    assert.equal(breaker.getState(), 'HALF_OPEN');
    const recovered = await breaker.execute(async () => 'healthy', null);
    assert.equal(recovered, 'healthy');
    assert.equal(breaker.getState(), 'CLOSED');
    assert.deepEqual(transitions, ['OPEN', 'HALF_OPEN', 'CLOSED']);

    // 4. Exception triggers OPEN again
    const failed = await breaker.execute(async () => {
      throw new Error('ECONNREFUSED');
    }, null);
    assert.equal(failed, null);
    assert.equal(breaker.getState(), 'OPEN');
  });

  test('Cache invalidation setelah commit & fail-open end-to-end: Redis mati tidak mengganggu endpoint SQL', async () => {
    const map = new Map<string, string>();
    const workingCache = createUpstashCache({
      url: 'https://mock.upstash.io',
      token: 'tok',
      prefix: 'e2e',
      clientFactory: async () => ({
        async get<T>(key: string) {
          return (map.get(key) ?? null) as unknown as T | null;
        },
        async set(key: string, val: string) {
          map.set(key, val);
          return 'OK';
        },
        async del(...keys: string[]) {
          for (const k of keys) map.delete(k);
          return keys.length;
        }
      })
    });
    setCacheStore(workingCache);

    await addMember('0081234567', { uid: 'AA01', name: 'Budi' });
    const sa = await sessionFor('super_admin');

    // Warm device_sync_payload & config cache
    const sync1 = await call(device, { headers: { 'x-device-key': DEVICE_KEY }, query: { action: 'sync' } });
    assert.equal(sync1.statusCode, 200);
    assert.ok(map.has(`e2e:${CACHE_KEYS.deviceSyncPayload()}`));
    assert.ok(map.has(`e2e:${CACHE_KEYS.config()}`));

    // Save config -> invalidates config & device_sync_payload after commit
    await call(auth, {
      method: 'POST',
      token: sa,
      body: { action: 'save_config', lateLimit: '07:15' }
    });
    assert.equal(map.has(`e2e:${CACHE_KEYS.config()}`), false);
    assert.equal(map.has(`e2e:${CACHE_KEYS.deviceSyncPayload()}`), false);

    const sync2 = await call(device, { headers: { 'x-device-key': DEVICE_KEY }, query: { action: 'sync' } });
    assert.match(sync2.text ?? '', /LATE=07:15/);

    // Session revocation tetap instan walau sesi ada di cache Redis
    await addStaff('tatib_cache', 'tatib', 'pass1234');
    const login = await call<{ token: string }>(auth, {
      method: 'POST',
      body: { action: 'login', identifier: 'tatib_cache', secret: 'pass1234' }
    });
    const tok = login.body.token;
    assert.ok(map.has(`e2e:${CACHE_KEYS.session(tok)}`));
    const root = await sessionFor('root_admin');
    await call(auth, {
      method: 'POST',
      token: root,
      body: { action: 'toggle_staff', username: 'tatib_cache', confirmPassword: ADMIN_PASS }
    });
    assert.equal((await call(auth, { token: tok })).statusCode, 401);

    // Ganti dengan broken Redis (selalu throw) -> endpoint SQL tetap 200 OK (ZERO HTTP 500!)
    const brokenCache = createUpstashCache({
      url: 'https://down.upstash.io',
      token: 'tok',
      timeoutMs: 100,
      cooldownMs: 30_000,
      clientFactory: async () => ({
        async get() {
          throw new Error('REDIS_CLUSTER_DOWN');
        },
        async set() {
          throw new Error('REDIS_CLUSTER_DOWN');
        },
        async del() {
          throw new Error('REDIS_CLUSTER_DOWN');
        }
      })
    });
    setCacheStore(brokenCache);

    const tapRes = await call<{ status: string }>(attendance, {
      method: 'POST',
      headers: { 'x-device-key': DEVICE_KEY },
      body: { action: 'tap', uid: 'AA01', offlineTime: '2026-11-28 06:45:00' }
    });
    assert.equal(tapRes.statusCode, 200);
    assert.equal(tapRes.body.status, 'OK');
    assert.equal(brokenCache.breaker.getState(), 'OPEN');

    const saveRes = await call(users, {
      method: 'POST',
      token: sa,
      body: { action: 'save', nisn: '0081234567', name: 'Budi Updated', kelas: 'XII-A', uid: 'AA01' }
    });
    assert.equal(saveRes.statusCode, 200);
  });
});
