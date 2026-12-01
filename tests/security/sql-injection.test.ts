import { call, resetDb, sessionFor, addMember, addStaff, dataStore, DEVICE_KEY, isStdError, ADMIN_PASS } from '../_helpers.js';
import { test, beforeEach, describe } from 'node:test';
import assert from 'node:assert/strict';
import auth from '../../api/auth.js';
import users from '../../api/users.js';
import attendance from '../../api/attendance.js';
import violations from '../../api/violations.js';
import reports from '../../api/reports.js';
import backup from '../../api/backup.js';
import {
  assertValidDate,
  assertValidNisn,
  normalizePagination,
  resolveAllowedSortKey
} from '../../api/_db.js';

beforeEach(resetDb);

const SQLI_PAYLOADS = [
  "' OR '1'='1",
  "' OR 1=1 --",
  '"; DROP TABLE members; --',
  "' UNION SELECT username, pass_hash FROM staff --",
  "admin'--",
  "%27%20OR%201%3D1--",
  "1; DELETE FROM attendance_records; --"
];

describe('SQL Injection & Input Validation Hardening', () => {
  test('login menolak seluruh SQLi payload tanpa bypass autentikasi atau merusak tabel', async () => {
    await addStaff('waka', 'super_admin', 'rahasia-kuat');
    await addMember('0081234567', { name: 'Siswa Aman', pin: '123456' });

    for (let i = 0; i < SQLI_PAYLOADS.length; i++) {
      const payload = SQLI_PAYLOADS[i]!;
      const r = await call(auth, {
        method: 'POST',
        ip: `10.10.0.${i + 1}`,
        body: { action: 'login', identifier: payload, secret: payload }
      });
      assert.ok(isStdError(r, 401, 'INVALID_CREDENTIALS'), `Payload lolos login: ${payload}`);
    }

    // Pastikan tabel masih utuh
    assert.ok(await dataStore.members.getByNisn('0081234567'));
    assert.ok(await dataStore.staff.getByUsername('waka'));
  });

  test('search repository tahan SQLi payload dan tidak membocorkan baris lain', async () => {
    await addMember('0081234567', { name: 'Budi Santoso', kelas: 'XII-A' });
    await addMember('0089999999', { name: 'Siti Rahma', kelas: 'XII-B' });

    for (const payload of SQLI_PAYLOADS) {
      const found = await dataStore.members.list({ search: payload });
      assert.equal(found.length, 0, `SQLi search tidak boleh mengembalikan data: ${payload}`);
    }
    assert.equal((await dataStore.members.list()).length, 2);
  });

  test('attendance, violations, reports, backup, dan CSV export tahan SQLi & formula injection', async () => {
    await addMember('0081234567', { name: '=CMD("calc")', kelas: 'XII-A', uid: 'AA01' });
    const sa = await sessionFor('super_admin');
    const root = await sessionFor('root_admin');
    const usr = await sessionFor('user', { id: '0081234567' });

    for (const payload of SQLI_PAYLOADS) {
      // Attendance GET query params
      const attGet = await call(attendance, {
        token: sa,
        query: { date: payload, kelas: payload }
      });
      assert.equal(attGet.statusCode, 200);

      // Attendance tap with SQLi UID
      const tapRes = await call<{ status: string }>(attendance, {
        method: 'POST',
        headers: { 'x-device-key': DEVICE_KEY },
        body: { action: 'tap', uid: payload, deviceId: payload }
      });
      assert.equal(tapRes.statusCode, 200);
      assert.equal(tapRes.body.status, 'UNKNOWN');

      // Violations submit with SQLi NISN
      const violRes = await call(violations, {
        method: 'POST',
        token: sa,
        body: { action: 'submit', nisn: payload, ruleTitle: payload, points: 10 }
      });
      assert.equal(violRes.statusCode, 404);

      // Reports submit with SQLi chronology/name -> tersimpan aman sebagai literal string
      const repRes = await call<{ ok: true; reportId: string }>(reports, {
        method: 'POST',
        token: usr,
        body: {
          action: 'submit',
          reportedName: payload,
          chronology: `Kronologi uji SQLi aman: ${payload}`
        }
      });
      assert.ok([200, 429].includes(repRes.statusCode));

      // Backup restore with malformed SQLi snapshot -> ditolak 400 INVALID_BACKUP
      const bakRes = await call(backup, {
        method: 'POST',
        token: root,
        body: {
          confirmPassword: ADMIN_PASS,
          snapshot: {
            schema: 'kesiswaan-smada/backup',
            version: 1,
            data: { members: { [payload]: { nisn: payload, name: 'Evil' } } }
          }
        }
      });
      assert.ok(isStdError(bakRes, 400, 'INVALID_BACKUP'));
    }

    // CSV export tetap escape formula injection
    const csv = await call(attendance, {
      token: sa,
      query: { date: '2026-11-28', format: 'csv' }
    });
    assert.equal(csv.statusCode, 200);
    assert.match(csv.text ?? '', /"'=CMD\(""calc""\)"/);

    // Pastikan seluruh tabel tetap utuh
    assert.equal((await dataStore.members.list()).length, 1);
  });

  test('dynamic sort injection, pagination abuse, invalid calendar date, dan malformed NISN ditolak', async () => {
    // Dynamic sort injection
    assert.throws(() =>
      resolveAllowedSortKey('nisn; DROP TABLE members;--', ['nisn', 'name', 'kelas', 'points'], 'nisn')
    );
    await assert.rejects(() =>
      dataStore.members.list({ sortBy: 'points DESC; DROP TABLE members;--' as unknown as 'points' })
    );

    // Pagination abuse (NaN, Infinity, negative, float)
    for (const bad of [
      { limit: NaN },
      { limit: Infinity },
      { limit: -1 },
      { limit: 0 },
      { limit: 1.5 },
      { offset: -1 },
      { offset: Infinity },
      { offset: NaN }
    ]) {
      assert.throws(() => normalizePagination(bad), JSON.stringify(bad));
    }

    // Invalid calendar dates
    for (const badDate of ['2026-02-30', '2025-02-29', '2026-13-01', '2026-00-10', "2026-11-28' OR 1=1"]) {
      assert.throws(() => assertValidDate(badDate), badDate);
    }
    assert.equal(assertValidDate('2024-02-29'), '2024-02-29'); // tahun kabisat sah

    // Malformed NISN
    for (const badNisn of ['', 'abc', '0081234567890123456', '-123', "' OR '1'='1"]) {
      assert.throws(() => assertValidNisn(badNisn), badNisn);
    }
    assert.equal(assertValidNisn('0000000123'), '0000000123');
  });

  test('nested object & prototype pollution payload dibersihkan sebelum masuk repository', async () => {
    const sa = await sessionFor('super_admin');
    const pollutedBody = JSON.parse(
      '{"action":"save","nisn":"0077777777","name":"Aman","kelas":"XI-A","__proto__":{"isAdmin":true},"constructor":{"prototype":{"polluted":true}}}'
    ) as unknown;

    const r = await call(users, { method: 'POST', token: sa, body: pollutedBody });
    assert.equal(r.statusCode, 200);
    assert.equal(({} as Record<string, unknown>).isAdmin, undefined);
    assert.equal(({} as Record<string, unknown>).polluted, undefined);
    assert.ok(await dataStore.members.getByNisn('0077777777'));
  });
});
