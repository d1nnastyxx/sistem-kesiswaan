import { ADMIN_PASS, call, resetDb, sessionFor, addStaff, addMember, isStdError, db } from './_helpers.js';
import { test, beforeEach, describe } from 'node:test';
import assert from 'node:assert/strict';
import auth from '../api/auth.js';
import users from '../api/users.js';
import attendance from '../api/attendance.js';
import violations from '../api/violations.js';
import reports from '../api/reports.js';
import device from '../api/device.js';
import backup from '../api/backup.js';
import type {
  AuditLog,
  AuthUser,
  Member,
  PublicMember,
  ReportRecord,
  StaffRecord,
  UserRole,
  ViolationRecord
} from '../types/index.js';

beforeEach(resetDb);

describe('Autentikasi dasar', () => {
  test('tanpa token -> 401 UNAUTHORIZED dengan format error baku', async () => {
    for (const h of [users, attendance, violations, reports]) {
      const r = await call(h);
      assert.ok(isStdError(r, 401, 'UNAUTHORIZED'), JSON.stringify(r.body));
    }
  });

  test('login root admin, staff, dan siswa (NISN dengan 0 di depan)', async () => {
    await addStaff('waka', 'super_admin', 'waka-pass');
    await addMember('0081234567', { pin: '654321' });

    const root = await call<{ token: string; user: AuthUser }>(auth, {
      method: 'POST',
      body: { action: 'login', identifier: 'admin', secret: ADMIN_PASS }
    });
    assert.equal(root.statusCode, 200);
    assert.equal(root.body.user.role, 'root_admin');

    const st = await call<{ token: string; user: AuthUser }>(auth, {
      method: 'POST',
      body: { action: 'login', identifier: 'WAKA', secret: 'waka-pass' }
    });
    assert.equal(st.body.user.role, 'super_admin');

    const sis = await call<{ token: string; user: AuthUser }>(auth, {
      method: 'POST',
      body: { action: 'login', identifier: '0081234567', secret: '654321' }
    });
    assert.equal(sis.statusCode, 200);
    assert.equal(sis.body.user.role, 'user');
    assert.equal(sis.body.user.id, '0081234567');

    const bad = await call(auth, {
      method: 'POST',
      body: { action: 'login', identifier: 'admin', secret: 'salah' }
    });
    assert.ok(isStdError(bad, 401, 'INVALID_CREDENTIALS'));
  });

  test('staff nonaktif tidak bisa login', async () => {
    await db.setItem<StaffRecord>('staff', 'mati', {
      fullName: 'X',
      role: 'tatib',
      active: false,
      passHash: 'x'
    });
    const r = await call(auth, {
      method: 'POST',
      body: { action: 'login', identifier: 'mati', secret: 'x' }
    });
    assert.equal(r.statusCode, 401);
  });
});

describe('Matriks RBAC endpoint data', () => {
  test('viewer: boleh baca absensi & pelanggaran, dilarang menulis & membaca laporan', async () => {
    const t = await sessionFor('viewer');
    assert.equal((await call(attendance, { token: t })).statusCode, 200);
    assert.equal((await call(violations, { token: t })).statusCode, 200);
    assert.ok(isStdError(await call(reports, { token: t }), 403, 'FORBIDDEN'));
    assert.ok(
      isStdError(
        await call(violations, { method: 'POST', token: t, body: { action: 'submit', nisn: '1', ruleTitle: 'x' } }),
        403,
        'FORBIDDEN'
      )
    );
    assert.ok(
      isStdError(
        await call(users, { method: 'POST', token: t, body: { action: 'save', nisn: '1', name: 'A' } }),
        403,
        'FORBIDDEN'
      )
    );
  });

  test('tatib: pelanggaran masuk status pending, tidak boleh review/reward/reset/laporan', async () => {
    await addMember('0011111111');
    const t = await sessionFor('tatib');
    const r = await call<{ ok: true; violation: ViolationRecord }>(violations, {
      method: 'POST',
      token: t,
      body: { action: 'submit', nisn: '0011111111', ruleTitle: 'Tidak memakai sepatu hitam', points: 10 }
    });
    assert.equal(r.statusCode, 200);
    assert.equal(r.body.violation.status, 'pending');
    assert.equal((await db.getItem<Member>('members', '0011111111'))?.points, 0, 'poin belum bertambah sebelum ACC');

    for (const body of [
      { action: 'review', id: r.body.violation.id, decision: 'approved' },
      { action: 'add_reward', nisn: '0011111111', rewardId: 'P01' },
      { action: 'reset_year' }
    ]) {
      assert.ok(
        isStdError(await call(violations, { method: 'POST', token: t, body }), 403, 'FORBIDDEN'),
        body.action
      );
    }
    assert.ok(isStdError(await call(reports, { token: t }), 403));
    assert.ok(isStdError(await call(device, { token: t }), 403));
  });

  test('super_admin: ACC pengajuan tatib menambah poin', async () => {
    await addMember('0011111111');
    const tat = await sessionFor('tatib');
    const sub = await call<{ ok: true; violation: ViolationRecord }>(violations, {
      method: 'POST',
      token: tat,
      body: { action: 'submit', nisn: '0011111111', ruleTitle: 'X', points: 20 }
    });
    const adm = await sessionFor('super_admin');
    const rev = await call(violations, {
      method: 'POST',
      token: adm,
      body: { action: 'review', id: sub.body.violation.id, decision: 'approved' }
    });
    assert.equal(rev.statusCode, 200);
    assert.equal((await db.getItem<Member>('members', '0011111111'))?.points, 20);
    const again = await call(violations, {
      method: 'POST',
      token: adm,
      body: { action: 'review', id: sub.body.violation.id, decision: 'approved' }
    });
    assert.ok(isStdError(again, 409, 'ALREADY_REVIEWED'));
  });

  test('user (siswa): hanya melihat profil & data milik sendiri', async () => {
    await addMember('0081234567', { points: 15 });
    await addMember('0099999999');
    const t = await sessionFor('user');
    const me = await call<{ me: PublicMember; members?: unknown }>(users, { token: t });
    assert.equal(me.statusCode, 200);
    assert.equal(me.body.me.nisn, '0081234567');
    assert.equal(me.body.members, undefined, 'siswa tidak boleh melihat daftar siswa lain');
    assert.ok(isStdError(await call(users, { method: 'POST', token: t, body: { action: 'save', nisn: '1', name: 'A' } }), 403));
    assert.ok(
      isStdError(
        await call(attendance, { method: 'POST', token: t, body: { action: 'manual', nisn: '0081234567', status: 'HADIR' } }),
        403
      )
    );
  });

  test('laporan rahasia: siswa tidak bisa melihat identitas pelapor, super_admin bisa', async () => {
    await addMember('0099999999');
    const u = await sessionFor('user');
    await call(reports, {
      method: 'POST',
      token: u,
      body: { action: 'submit', reportedNisn: '0099999999', chronology: 'Kronologi kejadian lengkap.' }
    });
    const mine = await call<{ reports: Array<Partial<ReportRecord>> }>(reports, { token: u });
    assert.equal(mine.body.reports.length, 1);
    assert.equal(mine.body.reports[0]?.reporterId, undefined);
    assert.equal(mine.body.reports[0]?.reporterName, undefined);
    const adm = await call<{ reports: ReportRecord[] }>(reports, { token: await sessionFor('super_admin') });
    assert.equal(adm.body.reports[0]?.reporterId, '0081234567');
  });

  test('device sync & save_wifi: hanya ESP32 berkunci / root_admin', async () => {
    const noKey = await call(device, { query: { action: 'sync' }, headers: { 'x-device-key': 'salah' } });
    assert.equal(noKey.statusCode, 401);
    const sa = await sessionFor('super_admin');
    assert.ok(isStdError(await call(device, { method: 'POST', token: sa, body: { action: 'save_wifi', p1_ssid: 'X' } }), 403));
    const root = await sessionFor('root_admin');
    assert.equal(
      (await call(device, { method: 'POST', token: root, body: { action: 'save_wifi', p1_ssid: 'X', p1_pass: 'y' } })).statusCode,
      200
    );
  });
});

describe('Manajemen staff: proteksi super_admin & konfirmasi password ulang', () => {
  test('super_admin tidak bisa membuat akun super_admin baru', async () => {
    await addStaff('waka', 'super_admin', 'waka-pass');
    const t = await sessionFor('super_admin');
    const r = await call(auth, {
      method: 'POST',
      token: t,
      body: { action: 'save_staff', username: 'sa2', fullName: 'SA 2', role: 'super_admin', password: 'abcd', confirmPassword: 'waka-pass' }
    });
    assert.ok(isStdError(r, 403, 'ROOT_ONLY'));
    assert.equal(await db.getItem('staff', 'sa2'), null);
  });

  test('super_admin tidak bisa reset/toggle/hapus akun super_admin lain', async () => {
    await addStaff('waka', 'super_admin', 'waka-pass');
    await addStaff('waka2', 'super_admin', 'other-pass');
    const t = await sessionFor('super_admin');
    for (const action of ['reset_staff_password', 'toggle_staff', 'delete_staff']) {
      const r = await call(auth, {
        method: 'POST',
        token: t,
        body: { action, username: 'waka2', newPassword: 'zzzz', confirmPassword: 'waka-pass' }
      });
      assert.ok(isStdError(r, 403, 'ROOT_ONLY'), action);
    }
    assert.ok(await db.getItem('staff', 'waka2'));
  });

  test('konfirmasi password salah/kosong ditolak walau role benar', async () => {
    await addStaff('waka', 'super_admin', 'waka-pass');
    const t = await sessionFor('super_admin');
    for (const confirmPassword of [undefined, '', 'salah', { $ne: 1 }]) {
      const r = await call(auth, {
        method: 'POST',
        token: t,
        body: { action: 'save_staff', username: 'tt', fullName: 'T', role: 'tatib', password: 'abcd', confirmPassword }
      });
      assert.ok(isStdError(r, 403, 'PASSWORD_CONFIRM_FAILED'), String(confirmPassword));
    }
    const ok = await call(auth, {
      method: 'POST',
      token: t,
      body: { action: 'save_staff', username: 'tt', fullName: 'T', role: 'tatib', password: 'abcd', confirmPassword: 'waka-pass' }
    });
    assert.equal(ok.statusCode, 200);
    const logs = await db.getLogs<AuditLog>('audit_staff', 10);
    assert.equal(logs[0]?.action, 'CREATE_STAFF');
  });

  test('root_admin bisa membuat & mengelola super_admin dengan password root', async () => {
    const t = await sessionFor('root_admin');
    const r = await call(auth, {
      method: 'POST',
      token: t,
      body: { action: 'save_staff', username: 'sa2', fullName: 'SA 2', role: 'super_admin', password: 'abcd', confirmPassword: ADMIN_PASS }
    });
    assert.equal(r.statusCode, 200);
    const rs = await call(auth, {
      method: 'POST',
      token: t,
      body: { action: 'reset_staff_password', username: 'sa2', newPassword: 'efgh', confirmPassword: ADMIN_PASS }
    });
    assert.equal(rs.statusCode, 200);
    const wrong = await call(auth, {
      method: 'POST',
      token: t,
      body: { action: 'delete_staff', username: 'sa2', confirmPassword: 'bukan' }
    });
    assert.ok(isStdError(wrong, 403, 'PASSWORD_CONFIRM_FAILED'));
  });

  test('tatib & viewer tidak bisa mengelola staff sama sekali', async () => {
    const roles: readonly UserRole[] = ['tatib', 'viewer', 'user'];
    for (const role of roles) {
      const t = await sessionFor(role);
      const r = await call(auth, {
        method: 'POST',
        token: t,
        body: { action: 'save_staff', username: 'x', fullName: 'X', role: 'tatib', password: 'abcd', confirmPassword: 'abcd' }
      });
      assert.ok(isStdError(r, 403, 'FORBIDDEN'), role);
    }
  });

  test('clear_critical_log & backup: khusus root_admin', async () => {
    await addStaff('waka', 'super_admin', 'waka-pass');
    const sa = await sessionFor('super_admin');
    assert.ok(
      isStdError(
        await call(auth, { method: 'POST', token: sa, body: { action: 'clear_critical_log', target: 'violations', confirmPassword: 'waka-pass' } }),
        403,
        'FORBIDDEN'
      )
    );
    assert.ok(
      isStdError(await call(backup, { token: sa, headers: { 'x-confirm-password': 'waka-pass' } }), 403, 'FORBIDDEN')
    );
    const root = await sessionFor('root_admin');
    assert.ok(
      isStdError(
        await call(auth, { method: 'POST', token: root, body: { action: 'clear_critical_log', target: 'violations', confirmPassword: 'x' } }),
        403,
        'PASSWORD_CONFIRM_FAILED'
      )
    );
    assert.equal(
      (await call(auth, { method: 'POST', token: root, body: { action: 'clear_critical_log', target: 'violations', confirmPassword: ADMIN_PASS } })).statusCode,
      200
    );
  });
});
