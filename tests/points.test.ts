import { call, resetDb, sessionFor, addMember, db, DEVICE_KEY, isStdError } from './_helpers.js';
import { test, beforeEach, describe } from 'node:test';
import assert from 'node:assert/strict';
import violations from '../api/violations.js';
import attendance from '../api/attendance.js';
import reports from '../api/reports.js';
import { getSanction, MAX_POINTS } from '../api/_core.js';
import type { AuditLog, Member, ReportRecord, ViolationRecord, YearArchive } from '../types/index.js';

beforeEach(resetDb);

describe('Batas maksimal 250 poin', () => {
  test('MAX_POINTS default 250 & sanksi tertinggi', () => {
    assert.equal(MAX_POINTS, 250);
    assert.equal(getSanction(250).label, 'Dikembalikan ke Orang Tua (Kepala Sekolah)');
    assert.equal(getSanction(9).level, 'Aman');
    assert.equal(getSanction(76).label, 'Panggilan Orang Tua ke-II (Guru BK)');
  });

  test('pelanggaran langsung (super_admin) dibatasi 250', async () => {
    await addMember('0011111111', { points: 245 });
    const t = await sessionFor('super_admin');
    await call(violations, {
      method: 'POST',
      token: t,
      body: { action: 'submit', nisn: '0011111111', ruleTitle: 'Narkoba', points: 250 }
    });
    assert.equal((await db.getItem<Member>('members', '0011111111'))?.points, 250);
  });

  test('poin input tidak valid / berlebih di-clamp (tidak NaN)', async () => {
    await addMember('0011111111');
    const t = await sessionFor('super_admin');
    const r = await call<{ ok: true; violation: ViolationRecord }>(violations, {
      method: 'POST',
      token: t,
      body: { action: 'submit', nisn: '0011111111', ruleTitle: 'X', points: 'abc' }
    });
    assert.equal(r.body.violation.points, 10);
    const r2 = await call<{ ok: true; violation: ViolationRecord }>(violations, {
      method: 'POST',
      token: t,
      body: { action: 'submit', nisn: '0011111111', ruleTitle: 'X', points: 99999 }
    });
    assert.equal(r2.body.violation.points, 250);
    assert.equal((await db.getItem<Member>('members', '0011111111'))?.points, 250);
  });

  test('ACC pengajuan tatib dibatasi 250', async () => {
    await addMember('0011111111', { points: 240 });
    const sub = await call<{ ok: true; violation: ViolationRecord }>(violations, {
      method: 'POST',
      token: await sessionFor('tatib'),
      body: { action: 'submit', nisn: '0011111111', ruleTitle: 'X', points: 50 }
    });
    await call(violations, {
      method: 'POST',
      token: await sessionFor('super_admin'),
      body: { action: 'review', id: sub.body.violation.id, decision: 'approved' }
    });
    assert.equal((await db.getItem<Member>('members', '0011111111'))?.points, 250);
  });

  test('poin terlambat otomatis dibatasi 250', async () => {
    await addMember('0011111111', { uid: 'AA01', points: 248 });
    await call(attendance, {
      method: 'POST',
      headers: { 'x-device-key': DEVICE_KEY },
      body: { action: 'tap', uid: 'AA01', offlineTime: '2026-11-28 08:00:00' }
    });
    assert.equal((await db.getItem<Member>('members', '0011111111'))?.points, 250);
  });

  test('verifikasi laporan valid dibatasi 250', async () => {
    await addMember('0011111111', { points: 200 });
    const u = await sessionFor('user');
    await call(reports, {
      method: 'POST',
      token: u,
      body: { action: 'submit', reportedNisn: '0011111111', chronology: 'Kronologi lengkap kejadian.' }
    });
    const [rep] = await db.getLogs<ReportRecord>('reports');
    assert.ok(rep);
    const sa = await sessionFor('super_admin');
    const r = await call(reports, {
      method: 'POST',
      token: sa,
      body: { action: 'verify', id: rep.id, decision: 'valid', points: 100 }
    });
    assert.equal(r.statusCode, 200);
    assert.equal((await db.getItem<Member>('members', '0011111111'))?.points, 250);
    const again = await call(reports, {
      method: 'POST',
      token: sa,
      body: { action: 'verify', id: rep.id, decision: 'valid', points: 100 }
    });
    assert.ok(isStdError(again, 409, 'ALREADY_REVIEWED'));
  });
});

describe('Penghargaan & kategori pembinaan (> 75 poin)', () => {
  test('kategori pembinaan ditolak untuk poin <= 75', async () => {
    const t = await sessionFor('super_admin');
    for (const pts of [0, 50, 75]) {
      await addMember('0011111111', { points: pts });
      const r = await call(violations, {
        method: 'POST',
        token: t,
        body: { action: 'add_reward', nisn: '0011111111', rewardId: 'N01' }
      });
      assert.ok(isStdError(r, 400, 'REWARD_NOT_ELIGIBLE'), `poin ${pts}`);
      assert.equal((await db.getItem<Member>('members', '0011111111'))?.points, pts);
    }
  });

  test('kategori pembinaan diterima untuk poin > 75', async () => {
    await addMember('0011111111', { points: 76 });
    const t = await sessionFor('super_admin');
    const r = await call<{ ok: true; nextPoints: number }>(violations, {
      method: 'POST',
      token: t,
      body: { action: 'add_reward', nisn: '0011111111', rewardId: 'N03' }
    });
    assert.equal(r.statusCode, 200);
    assert.equal(r.body.nextPoints, 46);
    const [entry] = await db.getLogs<ViolationRecord>('violations');
    assert.equal(entry?.type, 'reward');
    assert.equal(entry?.points, -30);
  });

  test('penghargaan prestasi tidak membuat poin negatif', async () => {
    await addMember('0011111111', { points: 30 });
    const t = await sessionFor('super_admin');
    const r = await call<{ ok: true; nextPoints: number }>(violations, {
      method: 'POST',
      token: t,
      body: { action: 'add_reward', nisn: '0011111111', rewardId: 'P01' }
    });
    assert.equal(r.body.nextPoints, 0);
  });

  test('rewardId tidak dikenal ditolak', async () => {
    await addMember('0011111111', { points: 100 });
    const r = await call(violations, {
      method: 'POST',
      token: await sessionFor('super_admin'),
      body: { action: 'add_reward', nisn: '0011111111', rewardId: 'ZZZ' }
    });
    assert.ok(isStdError(r, 400, 'VALIDATION_ERROR'));
  });
});

describe('Reset poin kenaikan kelas (arsip wajib)', () => {
  test('reset tanpa arsip ditolak 412 ARCHIVE_REQUIRED', async () => {
    await addMember('0011111111', { points: 100 });
    const r = await call(violations, {
      method: 'POST',
      token: await sessionFor('super_admin'),
      body: { action: 'reset_year' }
    });
    assert.ok(isStdError(r, 412, 'ARCHIVE_REQUIRED'));
    assert.equal((await db.getItem<Member>('members', '0011111111'))?.points, 100);
  });

  test('unduh arsip lalu reset -> poin 0, arsip berisi poin lama, tiket sekali pakai', async () => {
    await addMember('0011111111', { points: 100 });
    await addMember('0022222222', { points: 35 });
    const t = await sessionFor('super_admin');
    const arc = await call<YearArchive>(violations, { token: t, query: { export: 'archive' } });
    assert.equal(arc.statusCode, 200);
    assert.equal(arc.body.schema, 'kesiswaan-smada/year-archive');
    assert.match(String(arc.headers['content-disposition']), /attachment/);
    const m1 = arc.body.members.find(m => m.nisn === '0011111111');
    assert.equal(m1?.points, 100);
    assert.equal((m1 as { pinHash?: unknown })?.pinHash, undefined, 'arsip tidak boleh memuat hash PIN');

    const r = await call<{ ok: true; resetCount: number }>(violations, {
      method: 'POST',
      token: t,
      body: { action: 'reset_year', archiveId: arc.body.archiveId }
    });
    assert.equal(r.statusCode, 200);
    assert.equal(r.body.resetCount, 2);
    assert.equal((await db.getItem<Member>('members', '0011111111'))?.points, 0);
    assert.equal((await db.getItem<Member>('members', '0022222222'))?.points, 0);

    const reuse = await call(violations, {
      method: 'POST',
      token: t,
      body: { action: 'reset_year', archiveId: arc.body.archiveId }
    });
    assert.equal(reuse.statusCode, 412);
    const audit = (await db.getLogs<AuditLog>('audit_staff')).map(a => a.action);
    assert.ok(audit.includes('RESET_YEAR_POINTS') && audit.includes('EXPORT_YEAR_ARCHIVE'));
  });

  test('tatib/viewer tidak bisa mengunduh arsip', async () => {
    for (const role of ['tatib', 'viewer'] as const) {
      const r = await call(violations, { token: await sessionFor(role), query: { export: 'archive' } });
      assert.equal(r.statusCode, 403);
    }
  });
});
