import { call, createRes, resetDb, sessionFor, addMember, dataStore, ADMIN_PASS, isStdError } from './_helpers.js';
import { test, beforeEach, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, type ChildProcess } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';
import path from 'node:path';
import auth from '../api/auth.js';
import users from '../api/users.js';
import violations from '../api/violations.js';
import { rateLimit, cleanStr, getBody, sendError, HttpError, cleanInt } from '../api/_core.js';
import type { ApiRequest, RegistrationInvite } from '../types/index.js';

beforeEach(resetDb);

describe('Rate limiting', () => {
  test('helper rateLimit(key, max, window) berbasis SQL', async () => {
    for (let i = 1; i <= 3; i++) assert.equal((await rateLimit('unit', 3, 60)).allowed, true);
    const blocked = await rateLimit('unit', 3, 60);
    assert.equal(blocked.allowed, false);
    assert.equal(blocked.remaining, 0);
    assert.equal((await rateLimit('unit', 3, 60, { consume: false })).allowed, false);
    assert.equal((await rateLimit('other', 3, 60, { consume: false })).allowed, true);
  });

  test('login: maks 10 percobaan gagal / 15 menit per username', async () => {
    for (let i = 0; i < 10; i++) {
      const r = await call(auth, {
        method: 'POST',
        ip: `1.1.1.${i}`,
        body: { action: 'login', identifier: 'admin', secret: 'salah' }
      });
      assert.equal(r.statusCode, 401);
    }
    // percobaan ke-11 dari IP lain pun ditolak, walau password benar
    const r = await call(auth, {
      method: 'POST',
      ip: '9.9.9.9',
      body: { action: 'login', identifier: 'admin', secret: ADMIN_PASS }
    });
    assert.ok(isStdError(r, 429, 'RATE_LIMITED'));
    assert.equal(r.headers['retry-after'], '900');
  });

  test('login: maks 10 percobaan gagal / 15 menit per IP (username berganti)', async () => {
    for (let i = 0; i < 10; i++) {
      await call(auth, {
        method: 'POST',
        ip: '7.7.7.7',
        body: { action: 'login', identifier: `user${i}`, secret: 'x' }
      });
    }
    const r = await call(auth, {
      method: 'POST',
      ip: '7.7.7.7',
      body: { action: 'login', identifier: 'admin', secret: ADMIN_PASS }
    });
    assert.equal(r.statusCode, 429);
    const other = await call(auth, {
      method: 'POST',
      ip: '8.8.8.8',
      body: { action: 'login', identifier: 'admin', secret: ADMIN_PASS }
    });
    assert.equal(other.statusCode, 200);
  });

  test('login sukses tidak menghabiskan kuota & mereset counter username', async () => {
    for (let i = 0; i < 9; i++) {
      await call(auth, { method: 'POST', ip: `2.2.2.${i}`, body: { action: 'login', identifier: 'admin', secret: 'x' } });
    }
    assert.equal(
      (await call(auth, { method: 'POST', ip: '3.3.3.3', body: { action: 'login', identifier: 'admin', secret: ADMIN_PASS } })).statusCode,
      200
    );
    for (let i = 0; i < 9; i++) {
      await call(auth, { method: 'POST', ip: `4.4.4.${i}`, body: { action: 'login', identifier: 'admin', secret: 'x' } });
    }
    assert.equal(
      (await call(auth, { method: 'POST', ip: '3.3.3.4', body: { action: 'login', identifier: 'admin', secret: ADMIN_PASS } })).statusCode,
      200
    );
  });

  test('self_register: maks 5 / 15 menit per IP', async () => {
    const t = await sessionFor('super_admin');
    const inv = await call<{ ok: true; invite: RegistrationInvite }>(users, {
      method: 'POST',
      token: t,
      body: { action: 'create_invite', kelas: 'X-1', quota: 50, hours: 1 }
    });
    const code = inv.body.invite.code;
    for (let i = 0; i < 5; i++) {
      const r = await call(users, {
        method: 'POST',
        ip: '5.5.5.5',
        body: { action: 'self_register', code, nisn: `00000000${10 + i}`, name: 'Pendaftar', pin: '1234' }
      });
      assert.equal(r.statusCode, 200, JSON.stringify(r.body));
    }
    const blocked = await call(users, {
      method: 'POST',
      ip: '5.5.5.5',
      body: { action: 'self_register', code, nisn: '0000000099', name: 'Pendaftar', pin: '1234' }
    });
    assert.ok(isStdError(blocked, 429, 'RATE_LIMITED'));
    const pend = await dataStore.pendingMembers.getByNisn('0000000010');
    assert.equal(pend?.nisn, '0000000010');
    const okOtherIp = await call(users, {
      method: 'POST',
      ip: '6.6.6.6',
      body: { action: 'self_register', code, nisn: '0000000099', name: 'Pendaftar', pin: '1234' }
    });
    assert.equal(okOtherIp.statusCode, 200);
  });
});

describe('Validasi body & sanitasi', () => {
  test('cleanStr membuang karakter kontrol, trim & batasi panjang', () => {
    assert.equal(cleanStr('  Ab\u0000c\u0007 \r\n d  ', 50), 'Abc d');
    assert.equal(cleanStr('x'.repeat(500), 10).length, 10);
    assert.equal(cleanStr({ a: 1 }), '');
    assert.equal(cleanStr('a\nb', 10, { multiline: true }), 'a\nb');
    assert.equal(cleanInt('abc', 1, 10, 5), 5);
    assert.equal(cleanInt('99', 1, 10, 5), 10);
  });

  test('getBody menolak array, JSON rusak, payload terlalu besar & membuang __proto__', () => {
    const reqOf = (body: unknown): ApiRequest => ({ headers: {}, body });
    assert.throws(() => getBody(reqOf([1, 2])), (e: unknown) => e instanceof HttpError && e.code === 'INVALID_PAYLOAD');
    assert.throws(() => getBody(reqOf('{rusak')), (e: unknown) => e instanceof HttpError && e.code === 'INVALID_JSON');
    assert.throws(
      () => getBody(reqOf({ a: 'x'.repeat(2000) }), 1000),
      (e: unknown) => e instanceof HttpError && e.status === 413
    );
    const root: Record<string, unknown> = {};
    let deep = root;
    for (let i = 0; i < 20; i++) {
      const next: Record<string, unknown> = {};
      deep.n = next;
      deep = next;
    }
    assert.throws(() => getBody(reqOf(root)), (e: unknown) => e instanceof HttpError && e.code === 'INVALID_PAYLOAD');
    const clean = getBody(reqOf(JSON.parse('{"a":1,"__proto__":{"polluted":true},"n":{"constructor":{"x":1}}}') as unknown));
    assert.equal(clean.a, 1);
    assert.equal(({} as Record<string, unknown>).polluted, undefined);
    assert.equal(Object.prototype.hasOwnProperty.call(clean, '__proto__'), false);
    assert.equal(Object.prototype.hasOwnProperty.call(clean.n as object, 'constructor'), false);
    assert.deepEqual(getBody(reqOf(undefined)), {});
  });

  test('handler mengembalikan 400 baku untuk body bukan objek', async () => {
    const t = await sessionFor('super_admin');
    const r = await call(violations, { method: 'POST', token: t, body: ['submit'] });
    assert.ok(isStdError(r, 400, 'INVALID_PAYLOAD'));
    const r2 = await call(auth, { method: 'POST', body: 'bukan json' });
    assert.ok(isStdError(r2, 400, 'INVALID_JSON'));
  });

  test('nama siswa disanitasi sebelum disimpan', async () => {
    const t = await sessionFor('super_admin');
    await call(users, {
      method: 'POST',
      token: t,
      body: { action: 'save', nisn: '0011111111', name: '  Budi\u0000\r\nSantoso ', kelas: ' xii-a ' }
    });
    const m = await dataStore.members.getByNisn('0011111111');
    assert.equal(m?.name, 'Budi Santoso');
    assert.equal(m?.kelas, 'XII-A');
  });

  test('sendError format baku { ok:false, code, error } & 405', async () => {
    const res = createRes();
    sendError(res, 418, 'TEAPOT', 'Saya teko');
    assert.deepEqual(res.body, { ok: false, code: 'TEAPOT', error: 'Saya teko' });
    assert.equal(res.statusCode, 418);
    const r = await call(users, { method: 'DELETE' });
    assert.ok(isStdError(r, 405, 'METHOD_NOT_ALLOWED'));
  });

  test('error internal tidak membocorkan pesan asli', async () => {
    await addMember('0011111111');
    const orig = dataStore.members.list;
    dataStore.members.list = async () => {
      throw new Error('POSTGRES SECRET CREDENTIAL abc123');
    };
    try {
      const r = await call<{ ok: false; code: string; error: string }>(users, { token: await sessionFor('super_admin') });
      assert.ok(isStdError(r, 500, 'INTERNAL_ERROR'));
      assert.doesNotMatch(r.body.error, /SECRET|abc123/);
    } finally {
      dataStore.members.list = orig;
    }
  });
});

describe('server.ts standalone (dist/server.js): security headers & batas body', () => {
  let proc: ChildProcess | undefined;
  let base = '';
  const here = path.dirname(fileURLToPath(import.meta.url));
  const candidateDistServer = path.resolve(here, '..', 'server.js');
  const serverEntry = fs.existsSync(candidateDistServer)
    ? candidateDistServer
    : path.resolve(here, '..', 'dist', 'server.js');
  const projectRoot = path.basename(path.dirname(serverEntry)) === 'dist'
    ? path.resolve(path.dirname(serverEntry), '..')
    : path.dirname(serverEntry);

  before(async () => {
    proc = spawn(process.execPath, [serverEntry], {
      cwd: projectRoot,
      env: {
        ...process.env,
        PORT: '0',
        DB_DRIVER: 'sqlite',
        DATABASE_URL: ':memory:',
        REDIS_ENABLED: 'false',
        MAX_BODY_MB: '0.05'
      },
      stdio: ['ignore', 'pipe', 'pipe']
    });
    base = await new Promise<string>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('dist/server.js tidak start dalam 10 detik')), 10000);
      proc?.stdout?.on('data', (d: Buffer) => {
        const m = /localhost:(\d+)/.exec(String(d));
        if (m?.[1]) {
          clearTimeout(timer);
          resolve(`http://127.0.0.1:${m[1]}`);
        }
      });
      proc?.on('exit', (c) => {
        clearTimeout(timer);
        reject(new Error(`dist/server.js exit ${String(c)}`));
      });
    });
  });

  after(() => {
    proc?.kill();
  });

  test('header keamanan ada di respons API & file statis', async () => {
    for (const p of ['/api/health', '/index.html']) {
      const r = await fetch(base + p);
      assert.equal(r.status, 200, p);
      assert.equal(r.headers.get('x-content-type-options'), 'nosniff', p);
      assert.equal(r.headers.get('x-frame-options'), 'DENY', p);
      assert.equal(r.headers.get('referrer-policy'), 'strict-origin-when-cross-origin', p);
    }
    const h = (await (await fetch(base + '/api/health')).json()) as { ok: boolean };
    assert.equal(h.ok, true);
  });

  test('JSON rusak -> 400 INVALID_JSON, body > limit -> 413', async () => {
    const bad = await fetch(base + '/api/auth', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{"action":'
    });
    assert.equal(bad.status, 400);
    assert.equal(((await bad.json()) as { code: string }).code, 'INVALID_JSON');
    const big = await fetch(base + '/api/auth', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ x: 'a'.repeat(200 * 1024) })
    });
    assert.equal(big.status, 413);
  });

  test('endpoint privat _core/_db & path traversal tidak bisa diakses', async () => {
    assert.equal((await fetch(base + '/api/_core')).status, 404);
    assert.equal((await fetch(base + '/api/_db')).status, 404);
    const trav = await fetch(base + '/..%2Fpackage.json');
    assert.equal(trav.status, 404);
  });
});
