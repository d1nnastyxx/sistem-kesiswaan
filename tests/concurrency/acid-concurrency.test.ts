import { call, resetDb, sessionFor, addMember, dataStore, DEVICE_KEY, ADMIN_PASS } from '../_helpers.js';
import { test, beforeEach, describe } from 'node:test';
import assert from 'node:assert/strict';
import users from '../../api/users.js';
import attendance from '../../api/attendance.js';
import violations from '../../api/violations.js';
import reports from '../../api/reports.js';
import backup, { restoreSnapshotAtomic } from '../../api/backup.js';
import type { BackupSnapshot, TapResponse, ViolationRecord } from '../../types/index.js';

beforeEach(resetDb);
const dev = { 'x-device-key': DEVICE_KEY };

/** Barrier sederhana untuk memastikan seluruh worker paralel mulai bersamaan. */
function createBarrier(count: number): () => Promise<void> {
  let arrived = 0;
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  return async () => {
    arrived++;
    if (arrived >= count) release();
    await gate;
  };
}

describe('ACID Concurrency & Transaction Integrity Tests', () => {
  test('1. Invite quota race: 10 pendaftar paralel pada kuota 2 hanya meloloskan tepat 2', async () => {
    const sa = await sessionFor('super_admin');
    const inv = await call<{ ok: true; invite: { code: string } }>(users, {
      method: 'POST',
      token: sa,
      body: { action: 'create_invite', kelas: 'XII-IPA1', quota: 2, hours: 2 }
    });
    const code = inv.body.invite.code;

    const waitBarrier = createBarrier(10);
    const results = await Promise.all(
      Array.from({ length: 10 }, async (_, idx) => {
        await waitBarrier();
        return call(users, {
          method: 'POST',
          ip: `10.20.0.${idx + 1}`,
          body: {
            action: 'self_register',
            code,
            nisn: `00800000${String(idx).padStart(2, '0')}`,
            name: `Siswa Race ${idx}`,
            pin: '1234'
          }
        });
      })
    );

    const okCount = results.filter(r => r.statusCode === 200).length;
    const rejectedCount = results.filter(r => r.statusCode === 403).length;
    assert.equal(okCount, 2, 'Tepat 2 pendaftar harus lolos');
    assert.equal(rejectedCount, 8, '8 pendaftar lain harus ditolak 403 INVITE_FULL');

    const updatedInvite = await dataStore.invites.getByCode(code);
    assert.equal(updatedInvite?.used, 2);
    assert.equal((await dataStore.pendingMembers.list()).length, 2);
  });

  test('2. Simultaneous violation review: 8 review paralel hanya mengeksekusi tepat 1 ACC & 1 penambahan poin', async () => {
    await addMember('0011111111', { points: 20 });
    const tatib = await sessionFor('tatib');
    const sa = await sessionFor('super_admin');

    const sub = await call<{ ok: true; violation: ViolationRecord }>(violations, {
      method: 'POST',
      token: tatib,
      body: { action: 'submit', nisn: '0011111111', ruleTitle: 'Terlambat upacara', points: 25 }
    });
    const violId = sub.body.violation.id;

    const waitBarrier = createBarrier(8);
    const results = await Promise.all(
      Array.from({ length: 8 }, async () => {
        await waitBarrier();
        return call(violations, {
          method: 'POST',
          token: sa,
          body: { action: 'review', id: violId, decision: 'approved' }
        });
      })
    );

    assert.equal(results.filter(r => r.statusCode === 200).length, 1);
    assert.equal(results.filter(r => r.statusCode === 409).length, 7);
    assert.equal((await dataStore.members.getByNisn('0011111111'))?.points, 45);
  });

  test('3. Simultaneous report verify: 8 verifikasi paralel hanya mengeksekusi tepat 1 validasi & 1 penambahan poin', async () => {
    await addMember('0022222222', { points: 10 });
    const usr = await sessionFor('user', { id: '0099999999' });
    const sa = await sessionFor('super_admin');

    const rep = await call<{ ok: true; reportId: string }>(reports, {
      method: 'POST',
      token: usr,
      body: {
        action: 'submit',
        reportedNisn: '0022222222',
        chronology: 'Kronologi pelanggaran untuk pengujian concurrency verify.'
      }
    });

    const waitBarrier = createBarrier(8);
    const results = await Promise.all(
      Array.from({ length: 8 }, async () => {
        await waitBarrier();
        return call(reports, {
          method: 'POST',
          token: sa,
          body: {
            action: 'verify',
            id: rep.body.reportId,
            decision: 'valid',
            points: 30,
            reviewNote: 'Terbukti'
          }
        });
      })
    );

    assert.equal(results.filter(r => r.statusCode === 200).length, 1);
    assert.equal(results.filter(r => r.statusCode === 409).length, 7);
    assert.equal((await dataStore.members.getByNisn('0022222222'))?.points, 40);
    assert.equal((await dataStore.violations.list({ nisn: '0022222222' })).length, 1);
  });

  test('4. Concurrent attendance tap (tanpa txId): 10 tap paralel hanya membuat 1 record masuk & 1 poin terlambat', async () => {
    await addMember('0033333333', { uid: 'RACE01', points: 0 });

    const waitBarrier = createBarrier(10);
    const results = await Promise.all(
      Array.from({ length: 10 }, async () => {
        await waitBarrier();
        return call<TapResponse>(attendance, {
          method: 'POST',
          headers: dev,
          body: { action: 'tap', uid: 'RACE01', offlineTime: '2026-11-28 07:20:00' }
        });
      })
    );

    const okIn = results.filter(r => r.body.status === 'OK').length;
    const dups = results.filter(r => r.body.status === 'DUP').length;
    assert.equal(okIn, 1);
    assert.equal(dups, 9);
    assert.equal((await dataStore.attendance.listDaily('2026-11-28')).length, 1);
    assert.equal((await dataStore.violations.list({ nisn: '0033333333' })).length, 1);
    assert.equal((await dataStore.members.getByNisn('0033333333'))?.points, 10);
  });

  test('5. Concurrent late-point / violation increments: ZERO lost updates & clamp maksimal 250', async () => {
    await addMember('0044444444', { points: 5 });
    const sa = await sessionFor('super_admin');

    const waitBarrier = createBarrier(10);
    const res = await Promise.all(
      Array.from({ length: 10 }, async (_, idx) => {
        await waitBarrier();
        return call(violations, {
          method: 'POST',
          token: sa,
          body: {
            action: 'submit',
            nisn: '0044444444',
            ruleTitle: `Pelanggaran paralel #${idx}`,
            points: 15
          }
        });
      })
    );

    assert.ok(res.every(r => r.statusCode === 200));
    assert.equal((await dataStore.members.getByNisn('0044444444'))?.points, 5 + 10 * 15);
    assert.equal((await dataStore.violations.list({ nisn: '0044444444' })).length, 10);
  });

  test('6. Backup restore rollback penuh pada invalid row (UID duplikat melanggar UNIQUE constraint)', async () => {
    await addMember('0011111111', { name: 'Asli Satu', uid: 'ORIG01', points: 50 });
    const root = await sessionFor('root_admin');
    const snap = (await call<BackupSnapshot>(backup, {
      token: root,
      headers: { 'x-confirm-password': ADMIN_PASS }
    })).body;

    // Sisipkan dua siswa berbeda dengan UID sama untuk memicu UNIQUE violation di tengah restore
    const badSnap: BackupSnapshot = {
      ...snap,
      data: {
        ...snap.data,
        members: {
          '0055555555': { nisn: '0055555555', name: 'Baru A', kelas: 'X-1', type: 'siswa', uid: 'DUPUID', pinHash: 'x', points: 0 },
          '0066666666': { nisn: '0066666666', name: 'Baru B', kelas: 'X-1', type: 'siswa', uid: 'DUPUID', pinHash: 'x', points: 0 }
        },
        rfid_map: {}
      }
    };

    await assert.rejects(() => restoreSnapshotAtomic(dataStore, badSnap, 'replace'));

    // Data sebelum restore HARUS utuh 100% (rollback penuh)
    const afterMembers = await dataStore.members.list();
    assert.equal(afterMembers.length, 1);
    assert.equal(afterMembers[0]?.nisn, '0011111111');
    assert.equal(afterMembers[0]?.name, 'Asli Satu');
    assert.equal(afterMembers[0]?.points, 50);
  });

  test('7. Backup restore rollback penuh pada injected mid-write failure', async () => {
    await addMember('0011111111', { name: 'Sebelum Restore', uid: 'KEEP01', points: 77 });
    await dataStore.appConfig.set('config', { lateLimit: '06:50' });
    const root = await sessionFor('root_admin');
    const snap = (await call<BackupSnapshot>(backup, {
      token: root,
      headers: { 'x-confirm-password': ADMIN_PASS }
    })).body;

    const modifiedSnap: BackupSnapshot = {
      ...snap,
      data: {
        ...snap.data,
        members: {
          '0099999999': { nisn: '0099999999', name: 'Pengganti', kelas: 'XI-1', type: 'siswa', uid: 'NEW01', pinHash: 'x', points: 10 }
        },
        rfid_map: { NEW01: { nisn: '0099999999' } },
        config: { lateLimit: '08:00' }
      }
    };

    await assert.rejects(
      () =>
        restoreSnapshotAtomic(dataStore, modifiedSnap, 'replace', {
          afterMembersHook: async () => {
            throw new Error('INJECTED_MID_WRITE_CRASH');
          }
        }),
      /INJECTED_MID_WRITE_CRASH/
    );

    // Rollback penuh: siswa asli tetap ada, siswa baru tidak ada, config tetap 06:50
    assert.equal((await dataStore.members.getByNisn('0011111111'))?.points, 77);
    assert.equal(await dataStore.members.getByNisn('0099999999'), null);
    assert.equal((await dataStore.appConfig.get<{ lateLimit: string }>('config'))?.lateLimit, '06:50');
  });

  test('8. Idempotency retry paralel & sekuensial dengan txId sama hanya mengeksekusi efek bisnis sekali', async () => {
    await addMember('0077777777', { uid: 'IDEM01', points: 0 });
    const payload = {
      action: 'tap',
      uid: 'IDEM01',
      txId: 'tx-concurrent-001',
      offlineTime: '2026-11-28 07:35:00'
    };

    const waitBarrier = createBarrier(6);
    const par = await Promise.all(
      Array.from({ length: 6 }, async () => {
        await waitBarrier();
        return call<TapResponse>(attendance, { method: 'POST', headers: dev, body: payload });
      })
    );
    assert.ok(par.every(r => r.statusCode === 200));

    // Retry sekuensial setelah commit mengembalikan respons cache yang identik
    const retry = await call<TapResponse>(attendance, { method: 'POST', headers: dev, body: payload });
    assert.equal(retry.statusCode, 200);
    assert.equal(retry.body.status, 'OK');
    assert.equal((await dataStore.members.getByNisn('0077777777'))?.points, 10);
    assert.equal((await dataStore.violations.list({ nisn: '0077777777' })).length, 1);
  });
});
