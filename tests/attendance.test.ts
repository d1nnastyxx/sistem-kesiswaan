import { call, resetDb, sessionFor, addMember, dataStore, DEVICE_KEY } from './_helpers.js';
import { test, beforeEach, describe } from 'node:test';
import assert from 'node:assert/strict';
import attendance from '../api/attendance.js';
import type {
  AttendanceRecapRow,
  AttendanceRecord,
  TapDupResponse,
  TapOkInResponse,
  TapOkOutResponse
} from '../types/index.js';

beforeEach(resetDb);
const dev = { 'x-device-key': DEVICE_KEY };
const tap = <T = TapOkInResponse>(uid: string, offlineTime: string, extra: Record<string, unknown> = {}) =>
  call<T>(attendance, { method: 'POST', headers: dev, body: { action: 'tap', uid, offlineTime, ...extra } });

describe('Logika absensi', () => {
  test('tepat waktu -> HADIR tanpa poin', async () => {
    await addMember('0081234567', { uid: 'AA01' });
    const r = await tap<TapOkInResponse>('AA01', '2026-11-28 06:59:00');
    assert.deepEqual(r.body, { status: 'OK', type: 'IN', name: 'Siswa 0081234567', time: '06:59:00', late: false, lateMinutes: 0 });
    const rec = await dataStore.attendance.getByDateAndNisn('2026-11-28', '0081234567');
    assert.equal(rec?.status, 'HADIR');
    assert.equal((await dataStore.members.getByNisn('0081234567'))?.points, 0);
  });

  test('tepat pada batas jam (07:00) masih dianggap tepat waktu', async () => {
    await addMember('0081234567', { uid: 'AA01' });
    const r = await tap<TapOkInResponse>('AA01', '2026-11-28 07:00:59');
    assert.equal(r.body.late, false);
  });

  test('terlambat -> TERLAMBAT + 10 poin otomatis + catatan pelanggaran approved', async () => {
    await addMember('0081234567', { uid: 'AA01', points: 5 });
    const r = await tap<TapOkInResponse>('AA01', '2026-11-28 07:25:00');
    assert.equal(r.body.status, 'OK');
    assert.equal(r.body.late, true);
    assert.equal(r.body.lateMinutes, 25);
    assert.equal((await dataStore.members.getByNisn('0081234567'))?.points, 15);
    const [v] = await dataStore.violations.list();
    assert.equal(v?.points, 10);
    assert.equal(v?.status, 'approved');
    assert.equal(v?.nisn, '0081234567');
    assert.equal((await dataStore.attendance.getByDateAndNisn('2026-11-28', '0081234567'))?.status, 'TERLAMBAT');
  });

  test('latePoints mengikuti config', async () => {
    await dataStore.appConfig.set('config', { latePoints: 0 });
    await addMember('0081234567', { uid: 'AA01' });
    await tap('AA01', '2026-11-28 07:30:00');
    assert.equal((await dataStore.members.getByNisn('0081234567'))?.points, 0);
    assert.equal((await dataStore.violations.list()).length, 0);
  });

  test('tap ulang < 5 menit -> DUP "Tap duplikat diabaikan"', async () => {
    await addMember('0081234567', { uid: 'AA01' });
    await tap('AA01', '2026-11-28 06:50:00');
    const r = await tap<TapDupResponse>('AA01', '2026-11-28 06:54:00');
    assert.equal(r.body.status, 'DUP');
    assert.match(r.body.message, /duplikat/i);
  });

  test('tap >= 5 menit tapi sebelum jam pulang -> DUP "Belum jam pulang"', async () => {
    await addMember('0081234567', { uid: 'AA01' });
    await tap('AA01', '2026-11-28 06:50:00');
    const r = await tap<TapDupResponse>('AA01', '2026-11-28 13:59:00');
    assert.equal(r.body.status, 'DUP');
    assert.match(r.body.message, /Belum jam pulang \(14:00\)/);
    assert.equal((await dataStore.attendance.getByDateAndNisn('2026-11-28', '0081234567'))?.checkOut, '');
  });

  test('absen pulang >= jam pulang -> OK OUT, lalu tap berikutnya DUP', async () => {
    await addMember('0081234567', { uid: 'AA01' });
    await tap('AA01', '2026-11-28 06:50:00');
    const out = await tap<TapOkOutResponse>('AA01', '2026-11-28 14:00:00');
    assert.deepEqual(out.body, { status: 'OK', type: 'OUT', name: 'Siswa 0081234567', time: '14:00:00' });
    assert.equal((await dataStore.attendance.getByDateAndNisn('2026-11-28', '0081234567'))?.checkOut, '14:00:00');
    const again = await tap<TapDupResponse>('AA01', '2026-11-28 15:00:00');
    assert.equal(again.body.status, 'DUP');
    assert.match(again.body.message, /masuk & pulang/);
  });

  test('offlineTime tidak valid diabaikan (pakai waktu server)', async () => {
    await addMember('0081234567', { uid: 'AA01' });
    const r = await tap<TapOkInResponse>('AA01', '2026-11-28 25:99:00');
    assert.equal(r.body.status, 'OK');
    assert.match(r.body.time, /^\d{2}:\d{2}:\d{2}$/);
  });

  test('GET device clock & rekap harian + CSV aman dari formula injection', async () => {
    const clock = await call<{ ok: true; date: string; time: string }>(attendance, { headers: dev });
    assert.equal(clock.body.ok, true);
    assert.match(clock.body.date, /^\d{4}-\d{2}-\d{2}$/);

    await addMember('0081234567', { uid: 'AA01', name: '=HYPERLINK("x")' });
    await tap('AA01', '2026-11-28 06:40:00');
    const t = await sessionFor('viewer');
    const rek = await call<{ date: string; records: AttendanceRecapRow[] }>(attendance, {
      token: t,
      query: { date: '2026-11-28' }
    });
    assert.equal(rek.body.records[0]?.status, 'HADIR');
    const csv = await call(attendance, { token: t, query: { date: '2026-11-28', format: 'csv' } });
    assert.match(csv.text ?? '', /"'=HYPERLINK\(""x""\)"/);
  });

  test('absensi manual & QR oleh tatib', async () => {
    await addMember('0081234567');
    const t = await sessionFor('tatib');
    const r = await call<{ ok: true; record: AttendanceRecord }>(attendance, {
      method: 'POST',
      token: t,
      body: { action: 'manual', nisn: '0081234567', status: 'sakit', date: '2026-11-28' }
    });
    assert.equal(r.statusCode, 200);
    assert.equal(r.body.record.status, 'SAKIT');

    const bad = await call<{ ok: false; code: string }>(attendance, {
      method: 'POST',
      token: t,
      body: { action: 'manual', nisn: '0081234567', status: 'LIBUR' }
    });
    assert.equal(bad.statusCode, 400);
    assert.equal(bad.body.code, 'VALIDATION_ERROR');

    // QR attendance oleh tatib pada hari lain
    const qr = await call<TapOkInResponse>(attendance, {
      method: 'POST',
      token: t,
      body: { action: 'tap', nisn: '0081234567', offlineTime: '2026-11-29 06:45:00' }
    });
    assert.equal(qr.body.status, 'OK');
    assert.equal((await dataStore.attendance.getByDateAndNisn('2026-11-29', '0081234567'))?.method, 'QR');
  });
});
