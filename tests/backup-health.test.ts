import { call, resetDb, sessionFor, addMember, addStaff, dataStore, ADMIN_PASS, DEVICE_KEY, isStdError } from './_helpers.js';
import { test, beforeEach, describe } from 'node:test';
import assert from 'node:assert/strict';
import backup, { validateSnapshot } from '../api/backup.js';
import health from '../api/health.js';
import attendance from '../api/attendance.js';
import device from '../api/device.js';
import { getWibNow } from '../api/_core.js';
import { wibFullToMs } from '../api/_db.js';
import type {
  BackupCounts,
  BackupSnapshot,
  HealthResponse,
  StoredConfig
} from '../types/index.js';

beforeEach(resetDb);

async function seed(): Promise<void> {
  await addMember('0011111111', { uid: 'AA01', points: 30 });
  await addMember('0022222222', { uid: 'BB02' });
  await addStaff('waka', 'super_admin', 'waka-pass');
  await dataStore.invites.create({
    code: 'X1-ABCD',
    kelas: 'X-1',
    quota: 10,
    used: 0,
    active: true,
    createdAtMs: Date.now(),
    expiresAt: Date.now() + 86_400_000,
    createdBy: 'Admin'
  });
  await dataStore.appConfig.set('config', { lateLimit: '06:45', checkoutStart: '15:00' });
  await call(attendance, {
    method: 'POST',
    headers: { 'x-device-key': DEVICE_KEY },
    body: { action: 'tap', uid: 'AA01', offlineTime: '2026-11-27 07:00:00' }
  });
  await call(attendance, {
    method: 'POST',
    headers: { 'x-device-key': DEVICE_KEY },
    body: { action: 'tap', uid: 'BB02', offlineTime: '2026-11-28 06:30:00' }
  });
}

describe('Backup & Restore', () => {
  test('GET wajib root_admin + konfirmasi password, tercatat di audit', async () => {
    await seed();
    const root = await sessionFor('root_admin');
    assert.ok(isStdError(await call(backup, { token: root }), 403, 'PASSWORD_CONFIRM_FAILED'));
    assert.ok(isStdError(await call(backup, { token: root, headers: { 'x-confirm-password': 'salah' } }), 403, 'PASSWORD_CONFIRM_FAILED'));
    for (const role of ['super_admin', 'tatib', 'viewer', 'user'] as const) {
      assert.ok(
        isStdError(
          await call(backup, { token: await sessionFor(role), headers: { 'x-confirm-password': ADMIN_PASS } }),
          403,
          'FORBIDDEN'
        ),
        role
      );
    }

    const r = await call<BackupSnapshot>(backup, { token: root, headers: { 'x-confirm-password': ADMIN_PASS } });
    assert.equal(r.statusCode, 200);
    const s = r.body;
    assert.equal(s.schema, 'kesiswaan-smada/backup');
    assert.equal(s.data.members['0011111111']?.nisn, '0011111111');
    assert.ok(s.data.staff.waka);
    assert.ok(s.data.invites['X1-ABCD']);
    assert.deepEqual(Object.keys(s.data.attendance).sort(), ['2026-11-27', '2026-11-28']);
    assert.equal(s.data.violations.length, 1, 'terlambat 15 menit menghasilkan 1 pelanggaran');
    assert.equal(s.data.config?.lateLimit, '06:45');
    assert.ok(Array.isArray(s.data.audit_staff));
    assert.ok((s.data.attendance_user['0011111111']?.length ?? 0) >= 1);
    assert.equal((s.data as unknown as Record<string, unknown>).sess, undefined, 'sesi tidak ikut dibackup');
    assert.equal(validateSnapshot(s).length, 0);
    const audits = await dataStore.auditLogs.list();
    assert.equal(audits[0]?.action, 'DOWNLOAD_BACKUP');

    const scoped = await call<BackupSnapshot>(backup, {
      token: root,
      headers: { 'x-confirm-password': ADMIN_PASS },
      query: { attFrom: '2026-11-28' }
    });
    assert.deepEqual(Object.keys(scoped.body.data.attendance), ['2026-11-28']);
  });

  test('POST restore mode replace memulihkan data persis & menghapus data setelah snapshot', async () => {
    await seed();
    const root = await sessionFor('root_admin');
    const snap = (await call<BackupSnapshot>(backup, { token: root, headers: { 'x-confirm-password': ADMIN_PASS } })).body;

    // Kerusakan setelah backup
    await dataStore.members.deleteAll();
    await dataStore.attendance.deleteByDate('2026-11-27');
    await addMember('0099999999', { name: 'Penyusup' });
    await dataStore.attendance.upsertTap({
      date: '2026-12-01',
      nisn: '0099999999',
      name: 'Penyusup',
      kelas: 'XII-A',
      status: 'HADIR',
      checkIn: '06:40:00',
      checkOut: '',
      lateMinutes: 0,
      method: 'RFID',
      notes: ''
    });

    assert.ok(
      isStdError(
        await call(backup, { method: 'POST', token: root, body: { snapshot: snap, confirmPassword: 'salah' } }),
        403,
        'PASSWORD_CONFIRM_FAILED'
      )
    );
    const r = await call<{ ok: true; mode: string; restored: BackupCounts }>(backup, {
      method: 'POST',
      token: root,
      body: { snapshot: snap, confirmPassword: ADMIN_PASS }
    });
    assert.equal(r.statusCode, 200, JSON.stringify(r.body));
    assert.equal(r.body.mode, 'replace');
    assert.equal(r.body.restored.members, 2);

    assert.equal((await dataStore.members.getByNisn('0011111111'))?.points, snap.data.members['0011111111']?.points);
    assert.equal(await dataStore.members.getByNisn('0099999999'), null);
    assert.equal((await dataStore.members.getByUid('AA01'))?.nisn, '0011111111');
    assert.ok(await dataStore.attendance.getByDateAndNisn('2026-11-27', '0011111111'));
    assert.deepEqual(await dataStore.attendance.listDaily('2026-12-01'), []);
    const audits = await dataStore.auditLogs.list();
    assert.equal(audits[0]?.action, 'RESTORE_BACKUP');
    assert.equal((await dataStore.appConfig.get<StoredConfig>('config'))?.lateLimit, '06:45');
  });

  test('POST restore mode merge tidak menghapus data lain', async () => {
    await seed();
    const root = await sessionFor('root_admin');
    const snap = (await call<BackupSnapshot>(backup, { token: root, headers: { 'x-confirm-password': ADMIN_PASS } })).body;
    await addMember('0099999999', { name: 'Baru' });
    const r = await call(backup, {
      method: 'POST',
      token: root,
      body: { snapshot: snap, mode: 'merge', confirmPassword: ADMIN_PASS }
    });
    assert.equal(r.statusCode, 200);
    assert.ok(await dataStore.members.getByNisn('0099999999'));
  });

  test('restore menolak struktur tidak valid TANPA menulis apa pun', async () => {
    await seed();
    const root = await sessionFor('root_admin');
    const before = await dataStore.members.list();
    const invalid: unknown[] = [
      null,
      { schema: 'lain', version: 1, data: {} },
      { schema: 'kesiswaan-smada/backup', version: 1, data: { members: { '0011': { nisn: '11', name: 'X' } } } },
      { schema: 'kesiswaan-smada/backup', version: 1, data: { members: { abc: { nisn: 'abc', name: 'X' } } } },
      { schema: 'kesiswaan-smada/backup', version: 1, data: { violations: 'bukan array' } },
      { schema: 'kesiswaan-smada/backup', version: 1, data: { attendance: { kemarin: {} } } },
      { schema: 'kesiswaan-smada/backup', version: 1, data: { staff: { bob: { role: 'root_admin', passHash: 'x' } } } },
      { schema: 'kesiswaan-smada/backup', version: 1, data: { rfid_map: { AA: '81234567' } } },
      { schema: 'kesiswaan-smada/backup', version: 2, data: {} }
    ];
    for (const snapshot of invalid) {
      const r = await call<{ ok: false; code: string; details?: string[] }>(backup, {
        method: 'POST',
        token: root,
        body: { snapshot, confirmPassword: ADMIN_PASS }
      });
      assert.ok(isStdError(r, 400, 'INVALID_BACKUP'), JSON.stringify(snapshot));
      assert.ok(Array.isArray(r.body.details) && r.body.details.length > 0);
    }
    assert.deepEqual(await dataStore.members.list(), before);
  });

  test('dryRun hanya memvalidasi', async () => {
    await seed();
    const root = await sessionFor('root_admin');
    const snap = (await call<BackupSnapshot>(backup, { token: root, headers: { 'x-confirm-password': ADMIN_PASS } })).body;
    await dataStore.members.deleteAll();
    const r = await call<{ ok: true; dryRun: boolean }>(backup, {
      method: 'POST',
      token: root,
      body: { snapshot: snap, dryRun: true, confirmPassword: ADMIN_PASS }
    });
    assert.equal(r.body.dryRun, true);
    assert.deepEqual(await dataStore.members.list(), []);
  });
});

describe('Health check', () => {
  test('GET /api/health mengembalikan field kontrak tanpa kredensial', async () => {
    await call(device, { headers: { 'x-device-key': DEVICE_KEY }, query: { action: 'sync', deviceId: 'ESP32-A' } });
    await dataStore.devices.upsertHeartbeat({
      deviceId: 'ESP32-OLD',
      lastSeen: wibFullToMs('2020-01-01 00:00:00')
    });
    const r = await call<HealthResponse>(health);
    assert.equal(r.statusCode, 200);
    assert.equal(r.body.ok, true);
    assert.equal(r.body.status, 'ok');
    assert.equal(r.body.version, '4.0.0');
    assert.equal(typeof r.body.dbLatencyMs, 'number');
    assert.equal(r.body.activeDevices, 1);
    assert.ok(!Number.isNaN(Date.parse(r.body.timestamp)));
    const raw = JSON.stringify(r.body);
    assert.doesNotMatch(raw, new RegExp(`${ADMIN_PASS}|${DEVICE_KEY}|postgres|supabase|token`, 'i'));
    assert.equal(getWibNow().date.length, 10);
  });

  test('health 503 saat database tidak bisa dihubungi', async () => {
    const orig = dataStore.ping;
    dataStore.ping = async () => {
      throw new Error('ECONNREFUSED postgresql://secret:pass@db.supabase.co:6543/postgres');
    };
    try {
      const r = await call<HealthResponse>(health);
      assert.equal(r.statusCode, 503);
      assert.equal(r.body.ok, false);
      assert.equal(r.body.status, 'down');
      assert.equal(r.body.code, 'DB_UNAVAILABLE');
      assert.doesNotMatch(JSON.stringify(r.body), /supabase|postgres|secret/);
    } finally {
      dataStore.ping = orig;
    }
  });

  test('POST /api/health -> 405', async () => {
    const r = await call(health, { method: 'POST' });
    assert.ok(isStdError(r, 405, 'METHOD_NOT_ALLOWED'));
  });
});
