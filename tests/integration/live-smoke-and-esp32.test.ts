import '../_setup.js';
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, type ChildProcess } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

describe('Live Production Build Smoke Test (dist/server.js) + ESP32 & CORS Contracts', () => {
  let proc: ChildProcess | undefined;
  let base = '';
  let tmpDir = '';

  const ADMIN_PASS = 'smoke-root-pass-999';
  const DEVICE_KEY = 'smoke-esp32-key-888';
  const ALLOWED_ORIGIN = 'https://portal-static.smada.sch.id';

  const here = path.dirname(fileURLToPath(import.meta.url));
  const candidateA = path.resolve(here, '..', '..', 'server.js');
  const candidateB = path.resolve(here, '..', '..', 'dist', 'server.js');
  const serverEntry = fs.existsSync(candidateA) ? candidateA : candidateB;
  const projectRoot =
    path.basename(path.dirname(serverEntry)) === 'dist'
      ? path.resolve(path.dirname(serverEntry), '..')
      : path.dirname(serverEntry);

  before(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'smada-smoke-'));
    const dbPath = path.join(tmpDir, 'smoke.db');

    proc = spawn(process.execPath, [serverEntry], {
      cwd: projectRoot,
      env: {
        ...process.env,
        NODE_ENV: 'production',
        PORT: '0',
        DB_DRIVER: 'sqlite',
        DATABASE_URL: `file:${dbPath}`,
        REDIS_ENABLED: 'false',
        ADMIN_PASS,
        DEVICE_KEY,
        CORS_ORIGINS: ALLOWED_ORIGIN
      },
      stdio: ['ignore', 'pipe', 'pipe']
    });

    base = await new Promise<string>((resolve, reject) => {
      const stderrChunks: string[] = [];
      const timer = setTimeout(
        () => reject(new Error(`dist/server.js timeout. stderr: ${stderrChunks.join('')}`)),
        12_000
      );
      proc?.stderr?.on('data', (d: Buffer) => stderrChunks.push(String(d)));
      proc?.stdout?.on('data', (d: Buffer) => {
        const m = /localhost:(\d+)/.exec(String(d));
        if (m?.[1]) {
          clearTimeout(timer);
          resolve(`http://127.0.0.1:${m[1]}`);
        }
      });
      proc?.on('exit', (code) => {
        clearTimeout(timer);
        reject(new Error(`dist/server.js exited ${String(code)}. stderr: ${stderrChunks.join('')}`));
      });
    });
  });

  after(async () => {
    if (proc && !proc.killed) {
      proc.kill();
      await new Promise((r) => setTimeout(r, 150));
    }
    if (tmpDir) {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  test('GET /api/health, SPA routes, static assets, security headers & CORS exact allowlist', async () => {
    const healthRes = await fetch(`${base}/api/health`);
    assert.equal(healthRes.status, 200);
    assert.equal(healthRes.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(healthRes.headers.get('x-frame-options'), 'DENY');
    assert.equal(healthRes.headers.get('cache-control'), 'no-store');
    const healthBody = (await healthRes.json()) as { ok: boolean; status: string };
    assert.equal(healthBody.ok, true);
    assert.equal(healthBody.status, 'ok');

    // SPA routes & legacy HTML compatibility
    for (const route of ['/', '/admin', '/portal', '/tatib', '/register', '/admin.html']) {
      const r = await fetch(`${base}${route}`);
      assert.equal(r.status, 200, route);
      const html = await r.text();
      assert.match(html, /<!doctype html>/i, route);
    }

    // CORS exact allowlist vs disallowed origin
    const corsOk = await fetch(`${base}/api/health`, {
      method: 'OPTIONS',
      headers: { Origin: ALLOWED_ORIGIN }
    });
    assert.equal(corsOk.status, 204);
    assert.equal(corsOk.headers.get('access-control-allow-origin'), ALLOWED_ORIGIN);

    const corsBad = await fetch(`${base}/api/health`, {
      method: 'OPTIONS',
      headers: { Origin: 'https://evil.example.com' }
    });
    assert.equal(corsBad.status, 403);
    assert.equal(corsBad.headers.get('access-control-allow-origin'), null);
  });

  test('Full E2E flow: root login -> create student -> ESP32 sync/heartbeat/clock/tap IN & OUT -> student history', async () => {
    // 1. Login root_admin
    const loginRes = await fetch(`${base}/api/auth`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'login', identifier: 'admin', secret: ADMIN_PASS })
    });
    assert.equal(loginRes.status, 200);
    const { token } = (await loginRes.json()) as { token: string };
    assert.ok(token.length > 20);

    // 2. Create student with leading-zero NISN & UID
    const saveRes = await fetch(`${base}/api/users`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-auth-token': token },
      body: JSON.stringify({
        action: 'save',
        nisn: '0009876543',
        name: 'Siswa Smoke Test',
        kelas: 'XII-IPA1',
        uid: 'SMOKE001',
        pin: '654321'
      })
    });
    assert.equal(saveRes.status, 200);

    // 3. Save WiFi config (root_admin)
    const wifiRes = await fetch(`${base}/api/device`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-auth-token': token },
      body: JSON.stringify({
        action: 'save_wifi',
        p1_ssid: 'SMADA-GATE',
        p1_pass: 'secretwifi',
        p2_ssid: '',
        p2_pass: '',
        b1_ssid: 'BACKUP-1',
        b1_pass: 'bakpass',
        b2_ssid: '',
        b2_pass: '',
        b3_ssid: '',
        b3_pass: ''
      })
    });
    assert.equal(wifiRes.status, 200);

    // 4. ESP32 GET /api/device?action=sync (text/plain frozen contract)
    const syncRes = await fetch(`${base}/api/device?action=sync&deviceId=ESP32-GATE1&ip=192.168.10.2&buf=0`, {
      headers: { 'x-device-key': DEVICE_KEY }
    });
    assert.equal(syncRes.status, 200);
    assert.match(syncRes.headers.get('content-type') ?? '', /^text\/plain; charset=utf-8/i);
    const syncText = await syncRes.text();
    const lines = syncText.split('\n');
    assert.match(lines[0] ?? '', /^EPOCH=\d+$/);
    assert.equal(lines[1], 'LATE=07:00');
    assert.equal(lines[2], 'OUT=14:00');
    assert.ok(lines.includes('WP1=SMADA-GATE\tsecretwifi'));
    assert.ok(lines.includes('WB1=BACKUP-1\tbakpass'));
    assert.ok(lines.includes('U=SMOKE001\tSiswa Smoke Test'));

    // 5. ESP32 POST /api/device heartbeat
    const hbRes = await fetch(`${base}/api/device`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-device-key': DEVICE_KEY },
      body: JSON.stringify({ action: 'heartbeat', deviceId: 'ESP32-GATE1', ip: '192.168.10.2', bufferCount: 1, lastUid: 'SMOKE001' })
    });
    assert.equal(hbRes.status, 200);
    assert.deepEqual(await hbRes.json(), { ok: true });

    // 6. ESP32 GET /api/attendance clock
    const clkRes = await fetch(`${base}/api/attendance`, {
      headers: { 'x-device-key': DEVICE_KEY }
    });
    assert.equal(clkRes.status, 200);
    const clk = (await clkRes.json()) as { ok: boolean; date: string; time: string };
    assert.equal(clk.ok, true);
    assert.match(clk.date, /^\d{4}-\d{2}-\d{2}$/);
    assert.match(clk.time, /^\d{2}:\d{2}:\d{2}$/);

    // 7. ESP32 POST /api/attendance tap IN (late) -> DUP -> OUT
    const tapInRes = await fetch(`${base}/api/attendance`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-device-key': DEVICE_KEY },
      body: JSON.stringify({
        action: 'tap',
        uid: 'SMOKE001',
        deviceId: 'ESP32-GATE1',
        txId: 'smoke-tx-in-1',
        offlineTime: '2026-11-28 07:15:00'
      })
    });
    assert.equal(tapInRes.status, 200);
    const tapIn = (await tapInRes.json()) as { status: string; type: string; late: boolean; lateMinutes: number };
    assert.equal(tapIn.status, 'OK');
    assert.equal(tapIn.type, 'IN');
    assert.equal(tapIn.late, true);
    assert.equal(tapIn.lateMinutes, 15);

    const tapOutRes = await fetch(`${base}/api/attendance`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-device-key': DEVICE_KEY },
      body: JSON.stringify({
        action: 'tap',
        uid: 'SMOKE001',
        deviceId: 'ESP32-GATE1',
        txId: 'smoke-tx-out-1',
        offlineTime: '2026-11-28 14:10:00'
      })
    });
    assert.equal(tapOutRes.status, 200);
    assert.deepEqual(await tapOutRes.json(), {
      status: 'OK',
      type: 'OUT',
      name: 'Siswa Smoke Test',
      time: '14:10:00'
    });

    // 8. Student login & verify checkOut immediately appears in Student Portal history
    const studentLoginRes = await fetch(`${base}/api/auth`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'login', identifier: '0009876543', secret: '654321' })
    });
    assert.equal(studentLoginRes.status, 200);
    const { token: studentToken } = (await studentLoginRes.json()) as { token: string };

    const histRes = await fetch(`${base}/api/attendance`, {
      headers: { 'x-auth-token': studentToken }
    });
    assert.equal(histRes.status, 200);
    const histBody = (await histRes.json()) as { history: Array<{ date: string; checkIn: string; checkOut: string }> };
    assert.equal(histBody.history.length, 1);
    assert.equal(histBody.history[0]?.checkIn, '07:15:00');
    assert.equal(histBody.history[0]?.checkOut, '14:10:00');

    // 9. Unauthorized error contract format check
    const unauth = await fetch(`${base}/api/users`);
    assert.equal(unauth.status, 401);
    const unauthBody = (await unauth.json()) as { ok: boolean; code: string; error: string };
    assert.equal(unauthBody.ok, false);
    assert.equal(unauthBody.code, 'UNAUTHORIZED');
    assert.equal(typeof unauthBody.error, 'string');
  });
});
