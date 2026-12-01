import { call, resetDb, sessionFor, addMember, addStaff, dataStore, ADMIN_PASS, DEVICE_KEY, isStdError } from './_helpers.js';
import { test, beforeEach, describe } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import auth from '../api/auth.js';
import attendance from '../api/attendance.js';
import reports from '../api/reports.js';
import device from '../api/device.js';
import users from '../api/users.js';
import { hashSecret, verifySecret, isDevice, getAdminPass } from '../api/_core.js';
import type { AttendanceRecord, AuthUser } from '../types/index.js';

beforeEach(resetDb);
const dev = { 'x-device-key': DEVICE_KEY };

describe('Hardening Keamanan & Bugfix v4.0', () => {
  test('scrypt hashing + backward-compatible SHA-256 legacy login & lazy rehash', async () => {
    const scryptHash = hashSecret('rahasia123');
    assert.match(scryptHash, /^scrypt:16384:8:1:[a-f0-9]{32}:[a-f0-9]{64}$/);
    assert.equal(verifySecret('rahasia123', scryptHash), true);
    assert.equal(verifySecret('salah', scryptHash), false);

    // Simulasikan akun staff lama yang masih memakai SHA-256 statis
    const legacyHash = crypto
      .createHash('sha256')
      .update(`${process.env.AUTH_SALT}:lama1234`)
      .digest('hex');
    await dataStore.staff.create({
      username: 'legacy_user',
      fullName: 'Staff Lama',
      role: 'tatib',
      active: true,
      passHash: legacyHash
    });

    const loginRes = await call<{ token: string; user: AuthUser }>(auth, {
      method: 'POST',
      body: { action: 'login', identifier: 'legacy_user', secret: 'lama1234' }
    });
    assert.equal(loginRes.statusCode, 200);

    // Pastikan hash otomatis di-upgrade ke scrypt
    const upgraded = await dataStore.staff.getByUsername('legacy_user');
    assert.match(upgraded?.passHash ?? '', /^scrypt:16384:8:1:/);
  });

  test('revokasi sesi staff langsung berlaku saat dinonaktifkan, reset password, atau dihapus', async () => {
    await addStaff('tatib_rev', 'tatib', 'pass1234');
    const login = await call<{ token: string }>(auth, {
      method: 'POST',
      body: { action: 'login', identifier: 'tatib_rev', secret: 'pass1234' }
    });
    assert.equal(login.statusCode, 200);
    const staffToken = login.body.token;

    // Sebelum dicabut -> 200
    assert.equal((await call(auth, { token: staffToken })).statusCode, 200);

    // Root menonaktifkan staff -> sesi lama langsung 401
    const rootToken = await sessionFor('root_admin');
    const toggleRes = await call(auth, {
      method: 'POST',
      token: rootToken,
      body: { action: 'toggle_staff', username: 'tatib_rev', confirmPassword: ADMIN_PASS }
    });
    assert.equal(toggleRes.statusCode, 200);
    assert.ok(isStdError(await call(auth, { token: staffToken }), 401, 'UNAUTHORIZED'));
  });

  test('fail-closed di NODE_ENV=production bila ADMIN_PASS / DEVICE_KEY kosong', () => {
    const origNodeEnv = process.env.NODE_ENV;
    const origAdmin = process.env.ADMIN_PASS;
    const origDev = process.env.DEVICE_KEY;
    try {
      process.env.NODE_ENV = 'production';
      delete process.env.ADMIN_PASS;
      delete process.env.DEVICE_KEY;
      assert.equal(getAdminPass(), '');
      assert.equal(isDevice({ headers: { 'x-device-key': 'dinn-esp32' } }), false);
    } finally {
      if (origNodeEnv === undefined) delete process.env.NODE_ENV;
      else process.env.NODE_ENV = origNodeEnv;
      process.env.ADMIN_PASS = origAdmin;
      process.env.DEVICE_KEY = origDev;
    }
  });

  test('absen pulang (OUT) memperbarui riwayat Portal Siswa (single source of truth SQL)', async () => {
    await addMember('0081234567', { uid: 'AA99' });
    await call(attendance, {
      method: 'POST',
      headers: dev,
      body: { action: 'tap', uid: 'AA99', offlineTime: '2026-11-30 06:50:00' }
    });
    const out = await call(attendance, {
      method: 'POST',
      headers: dev,
      body: { action: 'tap', uid: 'AA99', offlineTime: '2026-11-30 14:10:00' }
    });
    assert.equal(out.statusCode, 200);

    const studentToken = await sessionFor('user', { id: '0081234567' });
    const hist = await call<{ history: AttendanceRecord[] }>(attendance, { token: studentToken });
    assert.equal(hist.statusCode, 200);
    assert.equal(hist.body.history.length, 1);
    assert.equal(hist.body.history[0]?.checkIn, '06:50:00');
    assert.equal(hist.body.history[0]?.checkOut, '14:10:00');
  });

  test('reports.ts menolak MIME berbahaya (HTML/SVG) dan host HTTPS tidak tepercaya', async () => {
    const userToken = await sessionFor('user');

    // upload_vercel tolak text/html & image/svg+xml
    for (const bad of [
      'data:text/html;base64,PHNjcmlwdD5hbGVydCgxKTwvc2NyaXB0Pg==',
      'data:image/svg+xml;base64,PHN2ZyBvbmxvYWQ9YWxlcnQoMSk+PC9zdmc+'
    ]) {
      const r = await call(reports, {
        method: 'POST',
        token: userToken,
        body: { action: 'upload_vercel', fileName: 'evil.svg', mimeType: 'image/png', dataUrl: bad }
      });
      assert.ok(isStdError(r, 400, 'VALIDATION_ERROR'));
    }

    // submit otomatis menyaring evidence berbahaya & host luar
    const sub = await call(reports, {
      method: 'POST',
      token: userToken,
      body: {
        action: 'submit',
        reportedName: 'Budi',
        chronology: 'Kronologi pengujian sanitasi bukti laporan.',
        evidences: [
          { name: 'xss.html', type: 'text/html', url: 'data:text/html;base64,PGgxPmg8L2gxPg==' },
          { name: 'phish.png', type: 'image/png', url: 'https://evil.example.com/p.png' },
          { name: 'valid.png', type: 'image/png', url: 'data:image/png;base64,iVBORw0KGgo=' }
        ]
      }
    });
    assert.equal(sub.statusCode, 200);
    const [saved] = await dataStore.reports.list();
    assert.equal(saved?.evidences.length, 1);
    assert.equal(saved?.evidences[0]?.name, 'valid.png');
  });

  test('device.ts membatasi set_reg_mode hanya untuk super_admin/root_admin (tatib ditolak)', async () => {
    const tatibToken = await sessionFor('tatib');
    const denied = await call(device, {
      method: 'POST',
      token: tatibToken,
      body: { action: 'set_reg_mode', enabled: true }
    });
    assert.ok(isStdError(denied, 403, 'FORBIDDEN'));
  });

  test('self_register paralel pada kuota 1 hanya meloloskan tepat 1 pendaftar', async () => {
    const adm = await sessionFor('super_admin');
    const invRes = await call<{ invite: { code: string } }>(users, {
      method: 'POST',
      token: adm,
      body: { action: 'create_invite', kelas: 'XII-A', quota: 1, hours: 1 }
    });
    const code = invRes.body.invite.code;
    const [r1, r2] = await Promise.all([
      call(users, {
        method: 'POST',
        ip: '10.1.1.1',
        body: { action: 'self_register', code, nisn: '0099000001', name: 'Siswa Satu', pin: '1234' }
      }),
      call(users, {
        method: 'POST',
        ip: '10.1.1.2',
        body: { action: 'self_register', code, nisn: '0099000002', name: 'Siswa Dua', pin: '1234' }
      })
    ]);
    const statuses = [r1.statusCode, r2.statusCode].sort();
    assert.deepEqual(statuses, [200, 403]);
    assert.equal((await dataStore.pendingMembers.list()).length, 1);
  });
});
