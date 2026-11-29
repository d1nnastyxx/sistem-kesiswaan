import { call, resetDb, sessionFor, addMember, db, DEVICE_KEY, isStdError } from './_helpers.js';
import { test, beforeEach, describe } from 'node:test';
import assert from 'node:assert/strict';
import users from '../api/users.js';
import attendance from '../api/attendance.js';
import device from '../api/device.js';
import type {
  DeviceInfo,
  Member,
  PendingUidCapture,
  RfidMapping,
  TapOkInResponse,
  TapOkOutResponse,
  TapResponse,
  UnknownUidLog
} from '../types/index.js';

beforeEach(resetDb);
const dev = { 'x-device-key': DEVICE_KEY };

describe('rfid_map & keutuhan NISN berawalan 0', () => {
  test('save menyimpan rfid_map sebagai objek { nisn } string dengan 0 di depan', async () => {
    const t = await sessionFor('super_admin');
    const r = await call(users, {
      method: 'POST',
      token: t,
      body: { action: 'save', nisn: '0012345678', name: 'Ani', kelas: 'x-1', uid: 'deadbeef' }
    });
    assert.equal(r.statusCode, 200);
    const map = await db.getItem<RfidMapping>('rfid_map', 'DEADBEEF');
    assert.deepEqual(map, { nisn: '0012345678' });
    assert.equal(typeof map?.nisn, 'string');
    assert.notEqual(map?.nisn, '12345678');
    const m = await db.getItem<Member>('members', '0012345678');
    assert.equal(m?.nisn, '0012345678');
    assert.equal(m?.kelas, 'X-1');
  });

  test('tap kartu menemukan siswa dengan NISN berawalan 0', async () => {
    const t = await sessionFor('super_admin');
    await call(users, {
      method: 'POST',
      token: t,
      body: { action: 'save', nisn: '0000000123', name: 'Nol Banyak', uid: '11223344' }
    });
    const r = await call<TapOkInResponse>(attendance, {
      method: 'POST',
      headers: dev,
      body: { action: 'tap', uid: '11223344', offlineTime: '2026-11-28 06:45:00' }
    });
    assert.equal(r.body.status, 'OK');
    assert.equal(r.body.name, 'Nol Banyak');
    assert.ok(await db.getItem('att:2026-11-28', '0000000123'));
  });

  test('auto-heal: rfid_map lama (angka tanpa 0) diperbaiki menjadi { nisn } saat tap', async () => {
    await db.setItem<Member>('members', '0081234567', {
      nisn: '0081234567',
      name: 'Legacy',
      kelas: 'XII-A',
      type: 'siswa',
      uid: 'CAFEBABE',
      pinHash: 'x',
      points: 0
    });
    assert.ok(db._rawHashSet);
    await db._rawHashSet('rfid_map', 'CAFEBABE', '81234567'); // data lama yang sudah rusak
    const r = await call<TapOkInResponse>(attendance, {
      method: 'POST',
      headers: dev,
      body: { action: 'tap', uid: 'CAFEBABE', offlineTime: '2026-11-28 06:50:00' }
    });
    assert.equal(r.body.status, 'OK');
    assert.deepEqual(await db.getItem('rfid_map', 'CAFEBABE'), { nisn: '0081234567' });
  });

  test('UID duplikat antar siswa ditolak (409 UID_CONFLICT)', async () => {
    const t = await sessionFor('super_admin');
    await call(users, { method: 'POST', token: t, body: { action: 'save', nisn: '0011111111', name: 'Satu', uid: 'AAAA0001' } });
    const dup = await call(users, { method: 'POST', token: t, body: { action: 'save', nisn: '0022222222', name: 'Dua', uid: 'aaaa0001' } });
    assert.ok(isStdError(dup, 409, 'UID_CONFLICT'));
    assert.equal(await db.getItem('members', '0022222222'), null);
    assert.deepEqual(await db.getItem('rfid_map', 'AAAA0001'), { nisn: '0011111111' });
  });

  test('siswa yang sama boleh menyimpan ulang UID miliknya & ganti UID menghapus map lama', async () => {
    const t = await sessionFor('super_admin');
    await call(users, { method: 'POST', token: t, body: { action: 'save', nisn: '0011111111', name: 'Satu', uid: 'AAAA0001' } });
    assert.equal(
      (await call(users, { method: 'POST', token: t, body: { action: 'save', nisn: '0011111111', name: 'Satu Edit', uid: 'AAAA0001' } })).statusCode,
      200
    );
    await call(users, { method: 'POST', token: t, body: { action: 'save', nisn: '0011111111', name: 'Satu Edit', uid: 'BBBB0002' } });
    assert.equal(await db.getItem('rfid_map', 'AAAA0001'), null);
    assert.deepEqual(await db.getItem('rfid_map', 'BBBB0002'), { nisn: '0011111111' });
  });

  test('bulk_import menolak UID yang sudah dipakai siswa lain & menjaga 0 di depan', async () => {
    const t = await sessionFor('super_admin');
    await addMember('0011111111', { uid: 'AAAA0001', points: 40 });
    const r = await call<{ ok: true; imported: number; skipped: Array<{ nisn: string; reason: string }> }>(users, {
      method: 'POST',
      token: t,
      body: {
        action: 'bulk_import',
        rows: [
          { nisn: '0033333333', name: 'Tiga', kelas: 'x-2', uid: 'AAAA0001' },
          { nisn: '0044444444', name: 'Empat', kelas: 'x-2', uid: 'CCCC0003' },
          { nisn: '0055555555', name: 'Lima', kelas: 'x-2', uid: 'cccc0003' },
          { nisn: '0011111111', name: 'Satu', kelas: 'x-2', uid: 'AAAA0001' }
        ]
      }
    });
    assert.equal(r.statusCode, 200);
    assert.equal(r.body.imported, 2);
    assert.equal(r.body.skipped.length, 2);
    assert.deepEqual(await db.getItem('rfid_map', 'CCCC0003'), { nisn: '0044444444' });
    assert.equal(await db.getItem('members', '0033333333'), null);
    assert.equal((await db.getItem<Member>('members', '0011111111'))?.points, 40, 'import ulang tidak boleh mereset poin');
  });

  test('UID tidak dikenal -> UNKNOWN + tercatat di unknown_logs; mode REG_CAPTURE', async () => {
    const r = await call<TapResponse>(attendance, {
      method: 'POST',
      headers: dev,
      body: { action: 'tap', uid: 'FFFF9999', deviceId: 'esp32-2' }
    });
    assert.deepEqual(r.body, { status: 'UNKNOWN', uid: 'FFFF9999' });
    const unknownLogs = await db.getLogs<UnknownUidLog>('unknown_logs');
    assert.equal(unknownLogs[0]?.deviceId, 'ESP32-2');

    const t = await sessionFor('super_admin');
    await call(device, { method: 'POST', token: t, body: { action: 'set_reg_mode', enabled: true } });
    const cap = await call<TapResponse>(attendance, {
      method: 'POST',
      headers: dev,
      body: { action: 'tap', uid: 'EEEE8888' }
    });
    assert.deepEqual(cap.body, { status: 'REG_CAPTURE', uid: 'EEEE8888' });
    const poll = await call<{ pending: PendingUidCapture | null }>(device, {
      token: t,
      query: { action: 'poll_uid' }
    });
    assert.equal(poll.body.pending?.uid, 'EEEE8888');
  });
});

describe('Kontrak Hardware ESP32 (FROZEN)', () => {
  test('GET /api/device?action=sync menghasilkan text/plain dengan seluruh field & delimiter tab', async () => {
    const root = await sessionFor('root_admin');
    await call(device, {
      method: 'POST',
      token: root,
      body: {
        action: 'save_wifi',
        p1_ssid: 'SMADA-1', p1_pass: 'pass1',
        p2_ssid: 'SMADA-2', p2_pass: 'pass2',
        p3_ssid: 'SMADA-3', p3_pass: 'pass3',
        b1_ssid: 'BAK-1', b1_pass: 'bpass1',
        b2_ssid: 'BAK-2', b2_pass: 'bpass2',
        b3_ssid: 'BAK-3', b3_pass: 'bpass3'
      }
    });
    await addMember('0012345678', { uid: 'AAAA0001', name: 'Satu\tTab' });

    const r = await call(device, {
      headers: dev,
      query: { action: 'sync', deviceId: 'esp32-1', ip: '192.168.1.5', buf: '3' }
    });
    assert.equal(r.statusCode, 200);
    assert.match(String(r.headers['content-type']), /^text\/plain/);
    assert.equal(r.body, undefined, 'sync ESP32 tidak boleh mengembalikan JSON');
    assert.ok(typeof r.text === 'string');

    const lines = r.text.split('\n');
    assert.match(lines[0] ?? '', /^EPOCH=\d+$/);
    assert.equal(lines[1], 'LATE=07:00');
    assert.equal(lines[2], 'OUT=14:00');
    assert.ok(lines.includes('WP1=SMADA-1\tpass1'));
    assert.ok(lines.includes('WP2=SMADA-2\tpass2'));
    assert.ok(lines.includes('WP3=SMADA-3\tpass3'));
    assert.ok(lines.includes('WB1=BAK-1\tbpass1'));
    assert.ok(lines.includes('WB2=BAK-2\tbpass2'));
    assert.ok(lines.includes('WB3=BAK-3\tbpass3'));
    assert.ok(lines.includes('U=AAAA0001\tSatu Tab'));

    const d = await db.getItem<DeviceInfo>('devices', 'ESP32-1');
    assert.equal(d?.ip, '192.168.1.5');
    assert.equal(d?.bufferCount, 3);
  });

  test('POST /api/device heartbeat membutuhkan x-device-key valid', async () => {
    const bad = await call(device, {
      method: 'POST',
      headers: { 'x-device-key': 'wrong' },
      body: { action: 'heartbeat', deviceId: 'ESP32-1' }
    });
    assert.ok(isStdError(bad, 401, 'DEVICE_UNAUTHORIZED'));

    const ok = await call<{ ok: true }>(device, {
      method: 'POST',
      headers: dev,
      body: { action: 'heartbeat', deviceId: 'ESP32-1', ip: '10.0.0.5', bufferCount: 2, lastUid: 'AA01' }
    });
    assert.equal(ok.statusCode, 200);
    assert.equal(ok.body.ok, true);
    const info = await db.getItem<DeviceInfo>('devices', 'ESP32-1');
    assert.equal(info?.lastUid, 'AA01');
  });

  test('POST /api/attendance mempertahankan kontrak status OK (IN/OUT, late boolean), DUP, UNKNOWN, REG_CAPTURE', async () => {
    await addMember('0012345678', { uid: 'AA01', name: 'Budi' });

    const tapIn = await call<TapOkInResponse>(attendance, {
      method: 'POST',
      headers: dev,
      body: { action: 'tap', uid: 'AA01', offlineTime: '2026-11-28 06:55:00' }
    });
    assert.equal(tapIn.body.status, 'OK');
    assert.equal(tapIn.body.type, 'IN');
    assert.equal(typeof tapIn.body.late, 'boolean');
    assert.equal(tapIn.body.late, false);
    assert.equal(tapIn.body.name, 'Budi');

    const tapDup = await call<TapResponse>(attendance, {
      method: 'POST',
      headers: dev,
      body: { action: 'tap', uid: 'AA01', offlineTime: '2026-11-28 06:56:00' }
    });
    assert.equal(tapDup.body.status, 'DUP');

    const tapOut = await call<TapOkOutResponse>(attendance, {
      method: 'POST',
      headers: dev,
      body: { action: 'tap', uid: 'AA01', offlineTime: '2026-11-28 14:05:00' }
    });
    assert.equal(tapOut.body.status, 'OK');
    assert.equal(tapOut.body.type, 'OUT');
    assert.equal(tapOut.body.name, 'Budi');
  });
});
