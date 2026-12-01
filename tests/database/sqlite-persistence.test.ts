import '../_setup.js';
import { test, describe, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createDataStore, DatabaseConfigError } from '../../api/_db.js';
import { createSqliteDriver } from '../../api/_db/drivers/sqlite.js';

const tempDirs: string[] = [];

function makeTempDbPath(name = 'kesiswaan-persist.db'): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'smada-sqlite-test-'));
  tempDirs.push(dir);
  return path.join(dir, name);
}

after(() => {
  for (const dir of tempDirs) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe('SQLite File Persistence, PRAGMA Verification & Foreign Keys', () => {
  test('file database: migrasi, insert, close, reopen, leading-zero NISN & FK cascade terverifikasi', async () => {
    const dbFile = makeTempDbPath('persist-full.db');
    const url = `file:${dbFile}`;

    // 1. Buka & verifikasi PRAGMA aktual lewat read-back (bukan asumsi)
    const driver1 = createSqliteDriver({ databaseUrl: url, synchronous: 'FULL', autoMigrate: true });
    const pragmas = await driver1.getPragmaState();
    assert.equal(pragmas.journalMode, 'wal', 'PRAGMA journal_mode harus WAL');
    assert.equal(pragmas.synchronous, 2, 'PRAGMA synchronous=FULL harus bernilai 2');
    assert.equal(pragmas.synchronousName, 'FULL');
    assert.equal(pragmas.busyTimeout, 5000, 'PRAGMA busy_timeout harus 5000ms');
    assert.equal(pragmas.foreignKeys, 1, 'PRAGMA foreign_keys harus aktif (1)');
    await driver1.close();

    // 2. Insert data melalui DataStore
    const store1 = createDataStore({ driver: 'sqlite', databaseUrl: url, sqliteSynchronous: 'FULL' });
    await store1.members.create({
      nisn: '0000000123',
      name: 'Siswa Nol Banyak',
      kelas: 'XII-IPA1',
      type: 'siswa',
      uid: 'PERSIST01',
      points: 25
    });
    await store1.members.create({
      nisn: '0081234567',
      name: 'Siswa Kedua',
      kelas: 'XII-IPA2',
      type: 'siswa',
      uid: null,
      points: 0
    });
    await store1.reports.create({
      id: 'rep-fk-1',
      reporterId: '0000000123',
      reporterName: 'Siswa Nol Banyak',
      reporterRole: 'user',
      reportedNisn: '0081234567',
      reportedName: 'Siswa Kedua',
      reportedKelas: 'XII-IPA2',
      chronology: 'Pengujian persistensi file SQLite dan relasi FK evidence.',
      evidences: [
        {
          reportId: 'rep-fk-1',
          name: 'foto.png',
          mimeType: 'image/png',
          url: 'data:image/png;base64,iVBORw0KGgo=',
          storageProvider: 'inline'
        }
      ]
    });

    // FK enforcement: insert orphan evidence ke report_id yang tidak ada wajib gagal!
    await assert.rejects(() =>
      store1.reportEvidences.createMany([
        {
          reportId: 'non-existent-report-id',
          name: 'orphan.png',
          mimeType: 'image/png',
          url: 'data:image/png;base64,iVBORw0KGgo=',
          storageProvider: 'inline'
        }
      ])
    );

    await store1.close();
    assert.equal(fs.existsSync(dbFile), true, 'File database SQLite harus tersimpan di disk');

    // 3. Reopen database yang sama dan verifikasi seluruh data masih utuh
    const store2 = createDataStore({ driver: 'sqlite', databaseUrl: url });
    try {
      const m1 = await store2.members.getByNisn('0000000123');
      assert.ok(m1);
      assert.equal(m1.nisn, '0000000123');
      assert.equal(m1.uid, 'PERSIST01');
      assert.equal(m1.points, 25);

      const m2 = await store2.members.getByNisn('0081234567');
      assert.ok(m2);
      assert.equal(m2.nisn, '0081234567');
      assert.equal(m2.uid, '');

      const rep = await store2.reports.getById('rep-fk-1');
      assert.ok(rep);
      assert.equal(rep.evidences.length, 1);
      assert.equal(rep.evidences[0]?.name, 'foto.png');

      // ON DELETE CASCADE: menghapus reports otomatis menghapus report_evidences
      await store2.reports.deleteAll();
      const remainingEvs = await store2.reportEvidences.listByReportId('rep-fk-1');
      assert.equal(remainingEvs.length, 0);

      // Proteksi anti-destructive: _resetForTests wajib menolak file database non-:memory:
      await assert.rejects(
        () => store2._resetForTests!(),
        (err: unknown) => err instanceof DatabaseConfigError
      );
    } finally {
      await store2.close();
    }
  });

  test('SQLITE_SYNCHRONOUS mendukung NORMAL dan menolak nilai tidak valid', async () => {
    const dbFile = makeTempDbPath('persist-normal.db');
    const driver = createSqliteDriver({
      databaseUrl: `file:${dbFile}`,
      synchronous: 'NORMAL',
      autoMigrate: false
    });
    try {
      const p = await driver.getPragmaState();
      assert.equal(p.synchronous, 1, 'NORMAL harus bernilai 1');
      assert.equal(p.synchronousName, 'NORMAL');
      assert.equal(p.journalMode, 'wal');
    } finally {
      await driver.close();
    }

    assert.throws(
      () => createSqliteDriver({ databaseUrl: ':memory:', env: { SQLITE_SYNCHRONOUS: 'OFF' } }),
      (err: unknown) => err instanceof DatabaseConfigError
    );
  });
});
