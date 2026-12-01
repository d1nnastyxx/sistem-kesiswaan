import { call, resetDb, sessionFor, addMember, dataStore, DEVICE_KEY } from './_helpers.js';
import { test, beforeEach, describe } from 'node:test';
import assert from 'node:assert/strict';
import attendance from '../api/attendance.js';
import violations from '../api/violations.js';
import reports from '../api/reports.js';
import type { TapResponse, ViolationRecord } from '../types/index.js';

beforeEach(resetDb);
const dev = { 'x-device-key': DEVICE_KEY };

describe('Anti-duplikat txId', () => {
  test('attendance.ts: tap ulang dengan txId sama tidak membuat poin/record ganda', async () => {
    await addMember('0081234567', { uid: 'AABBCCDD' });
    const body = { action: 'tap', uid: 'AABBCCDD', txId: 'esp-tx-001', offlineTime: '2026-11-28 07:20:00', deviceId: 'ESP32-1' };
    const a = await call<TapResponse>(attendance, { method: 'POST', headers: dev, body });
    const b = await call<TapResponse>(attendance, { method: 'POST', headers: dev, body });
    assert.equal(a.body.status, 'OK');
    assert.deepEqual(b.body, a.body, 'respons kedua harus identik (dari cache)');
    assert.equal((await dataStore.members.getByNisn('0081234567'))?.points, 10, 'poin terlambat hanya sekali');
    assert.equal((await dataStore.violations.list()).length, 1);
    assert.equal((await dataStore.attendance.getStudentHistory('0081234567')).length, 1);
  });

  test('attendance.ts: request paralel dengan txId sama tetap diproses sekali', async () => {
    await addMember('0081234567', { uid: 'AABBCCDD' });
    const body = { action: 'tap', uid: 'AABBCCDD', txId: 'esp-par-1', offlineTime: '2026-11-28 07:30:00' };
    const out = await Promise.all([1, 2, 3].map(() => call(attendance, { method: 'POST', headers: dev, body })));
    assert.ok(out.every(r => r.statusCode === 200));
    assert.equal((await dataStore.violations.list()).length, 1);
    assert.equal((await dataStore.members.getByNisn('0081234567'))?.points, 10);
  });

  test('violations.ts: submit & add_reward dengan txId sama hanya tercatat sekali', async () => {
    await addMember('0011111111', { points: 100 });
    const t = await sessionFor('super_admin');
    const sub = { action: 'submit', nisn: '0011111111', ruleTitle: 'Menyontek', points: 10, txId: 'web-tx-1' };
    const a = await call<{ ok: true; violation: ViolationRecord }>(violations, { method: 'POST', token: t, body: sub });
    const b = await call<{ ok: true; violation: ViolationRecord }>(violations, { method: 'POST', token: t, body: sub });
    assert.equal(a.statusCode, 200);
    assert.equal(b.body.violation.id, a.body.violation.id);
    assert.equal((await dataStore.members.getByNisn('0011111111'))?.points, 110);

    const rw = { action: 'add_reward', nisn: '0011111111', rewardId: 'P04', txId: 'web-tx-2' };
    await call(violations, { method: 'POST', token: t, body: rw });
    await call(violations, { method: 'POST', token: t, body: rw });
    assert.equal((await dataStore.members.getByNisn('0011111111'))?.points, 85);
    assert.equal((await dataStore.violations.list()).length, 2);
  });

  test('violations.ts: request gagal validasi tidak "mengunci" txId', async () => {
    const t = await sessionFor('super_admin');
    const body = { action: 'submit', nisn: '0011111111', ruleTitle: 'X', txId: 'retry-me' };
    const first = await call(violations, { method: 'POST', token: t, body });
    assert.equal(first.statusCode, 404);
    await addMember('0011111111');
    const second = await call(violations, { method: 'POST', token: t, body });
    assert.equal(second.statusCode, 200);
  });

  test('reports.ts: submit dengan txId sama hanya 1 laporan & kuota harian terpakai 1', async () => {
    const t = await sessionFor('user');
    const body = { action: 'submit', reportedName: 'Budi', chronology: 'Kejadian di kantin saat istirahat.', txId: 'rep-tx-1' };
    const a = await call<{ ok: true; reportId: string }>(reports, { method: 'POST', token: t, body });
    const b = await call<{ ok: true; reportId: string }>(reports, { method: 'POST', token: t, body });
    assert.equal(a.statusCode, 200);
    assert.equal(b.body.reportId, a.body.reportId);
    assert.equal((await dataStore.reports.list()).length, 1);
    const limitRows = await dataStore.rateLimits.listByPrefix('rep_limit:');
    assert.equal(limitRows.length, 1);
    assert.equal(limitRows[0]?.count, 1);
  });

  test('reports.ts: batas laporan harian siswa tetap berlaku (429 DAILY_LIMIT)', async () => {
    const t = await sessionFor('user');
    for (let i = 0; i < 3; i++) {
      const r = await call(reports, {
        method: 'POST',
        token: t,
        body: { action: 'submit', reportedName: 'Budi', chronology: `Kronologi nomor ${i} lengkap`, txId: `r-${i}` }
      });
      assert.equal(r.statusCode, 200);
    }
    const over = await call<{ ok: false; code: string }>(reports, {
      method: 'POST',
      token: t,
      body: { action: 'submit', reportedName: 'Budi', chronology: 'Kronologi ke empat lengkap', txId: 'r-4' }
    });
    assert.equal(over.statusCode, 429);
    assert.equal(over.body.code, 'DAILY_LIMIT');
  });
});
