import { call, resetDb, sessionFor, isStdError } from '../_helpers.js';
import { test, beforeEach, describe } from 'node:test';
import assert from 'node:assert/strict';
import {
  deleteFromSupabaseStorage,
  inspectEvidenceBufferSafety,
  isAllowedEvidenceMime,
  isAllowedHttpsEvidenceUrl,
  uploadToSupabaseStorage
} from '../../api/_storage/index.js';
import { HttpError } from '../../api/_core.js';
import reports from '../../api/reports.js';

beforeEach(resetDb);

const MOCK_ENV = {
  SUPABASE_URL: 'https://demo-smada.supabase.co',
  SUPABASE_SERVICE_ROLE_KEY: 'srv-secret-key-never-leak',
  SUPABASE_STORAGE_BUCKET: 'report-evidences'
};

const VALID_PNG_BYTES = Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex');

describe('Supabase Storage & Evidence Host/MIME Hardening', () => {
  test('successful upload & signed URL generation (server-side private bucket)', async () => {
    const calls: Array<{ url: string; method: string; auth?: string }> = [];
    const mockFetch: typeof fetch = async (input, init) => {
      const url = String(input);
      const headers = new Headers(init?.headers);
      calls.push({ url, method: init?.method ?? 'GET', auth: headers.get('authorization') ?? undefined });

      if (url.includes('/storage/v1/object/sign/')) {
        return new Response(
          JSON.stringify({ signedURL: '/object/sign/report-evidences/evidences/file.png?token=sig123' }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return new Response(JSON.stringify({ Key: 'report-evidences/evidences/file.png' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' }
      });
    };

    const res = await uploadToSupabaseStorage({
      buffer: VALID_PNG_BYTES,
      fileName: 'bukti foto.png',
      mimeType: 'image/png',
      ownerId: '0081234567',
      env: MOCK_ENV,
      fetchImpl: mockFetch
    });

    assert.equal(calls.length, 2);
    assert.equal(calls[0]?.method, 'POST');
    assert.equal(calls[0]?.auth, 'Bearer srv-secret-key-never-leak');
    assert.match(res.signedUrl, /^https:\/\/demo-smada\.supabase\.co\/storage\/v1\/object\/sign\//);
    assert.doesNotMatch(res.signedUrl, /srv-secret-key/);
  });

  test('failed upload & delete menangani error upstream tanpa membocorkan service role key', async () => {
    const failFetch: typeof fetch = async () => new Response('Forbidden', { status: 403 });

    await assert.rejects(
      () =>
        uploadToSupabaseStorage({
          buffer: VALID_PNG_BYTES,
          fileName: 'bukti.png',
          mimeType: 'image/png',
          ownerId: '0081234567',
          env: MOCK_ENV,
          fetchImpl: failFetch
        }),
      (err: unknown) =>
        err instanceof HttpError &&
        err.status === 502 &&
        err.code === 'UPSTREAM_ERROR' &&
        !err.message.includes('srv-secret-key')
    );

    // Delete success
    let deletedUrl = '';
    const okDelete: typeof fetch = async (input, init) => {
      deletedUrl = String(input);
      assert.equal(init?.method, 'DELETE');
      return new Response('', { status: 200 });
    };
    assert.equal(
      await deleteFromSupabaseStorage('evidences/test.png', { env: MOCK_ENV, fetchImpl: okDelete }),
      true
    );
    assert.match(deletedUrl, /\/storage\/v1\/object\/report-evidences\/evidences\/test\.png$/);

    // Delete failure
    await assert.rejects(
      () => deleteFromSupabaseStorage('evidences/test.png', { env: MOCK_ENV, fetchImpl: failFetch }),
      (err: unknown) => err instanceof HttpError && err.status === 502
    );
  });

  test('missing SUPABASE_SERVICE_ROLE_KEY -> 500 STORAGE_NOT_CONFIGURED', async () => {
    await assert.rejects(
      () =>
        uploadToSupabaseStorage({
          buffer: VALID_PNG_BYTES,
          fileName: 'bukti.png',
          mimeType: 'image/png',
          ownerId: '0081234567',
          env: { SUPABASE_URL: 'https://demo-smada.supabase.co' }
        }),
      (err: unknown) => err instanceof HttpError && err.status === 500 && err.code === 'STORAGE_NOT_CONFIGURED'
    );
  });

  test('MIME allowlist & content inspection menolak HTML, SVG, dan MIME tidak diizinkan (termasuk spoofing)', () => {
    assert.equal(isAllowedEvidenceMime('image/png'), true);
    assert.equal(isAllowedEvidenceMime('application/pdf'), true);
    assert.equal(isAllowedEvidenceMime('text/html'), false);
    assert.equal(isAllowedEvidenceMime('image/svg+xml'), false);
    assert.equal(isAllowedEvidenceMime('application/javascript'), false);

    // Konten HTML/SVG menyamar sebagai image/png wajib ditolak!
    assert.equal(inspectEvidenceBufferSafety(Buffer.from('<!DOCTYPE html><script>alert(1)</script>'), 'image/png'), false);
    assert.equal(inspectEvidenceBufferSafety(Buffer.from('<html lang="en"><body>x</body></html>'), 'image/jpeg'), false);
    assert.equal(inspectEvidenceBufferSafety(Buffer.from('<svg onload="alert(1)"></svg>'), 'image/png'), false);
    assert.equal(inspectEvidenceBufferSafety(Buffer.from('<?xml version="1.0"?><svg></svg>'), 'application/pdf'), false);
    assert.equal(inspectEvidenceBufferSafety(VALID_PNG_BYTES, 'image/png'), true);
  });

  test('HTTPS evidence host validation menolak arbitrary host, suffix spoofing, userinfo bypass, dan HTTP downgrade', () => {
    // Valid hosts
    assert.equal(isAllowedHttpsEvidenceUrl('https://blob.vercel-storage.com/bukti/a.png', MOCK_ENV), true);
    assert.equal(isAllowedHttpsEvidenceUrl('https://abc.blob.vercel-storage.com/bukti/a.png', MOCK_ENV), true);
    assert.equal(isAllowedHttpsEvidenceUrl('https://drive.google.com/file/d/123/view', MOCK_ENV), true);
    assert.equal(
      isAllowedHttpsEvidenceUrl('https://demo-smada.supabase.co/storage/v1/object/sign/report-evidences/a.png?token=x', MOCK_ENV),
      true
    );

    // Rejected hosts & bypass attempts
    const badUrls = [
      'http://blob.vercel-storage.com/bukti/a.png',
      'http://demo-smada.supabase.co/storage/v1/object/sign/report-evidences/a.png',
      'https://evil.example.com/a.png',
      'https://evil-blob.vercel-storage.com/a.png',
      'https://other-project.supabase.co/storage/v1/object/sign/report-evidences/a.png',
      'https://demo-smada.supabase.co/rest/v1/members',
      'https://blob.vercel-storage.com@evil.com/a.png',
      'https://user:pass@demo-smada.supabase.co/storage/v1/object/sign/a.png',
      'javascript:alert(1)'
    ];
    for (const u of badUrls) {
      assert.equal(isAllowedHttpsEvidenceUrl(u, MOCK_ENV), false, `URL berbahaya harus ditolak: ${u}`);
    }

    // Supabase host ditolak bila SUPABASE_URL tidak dikonfigurasi
    assert.equal(
      isAllowedHttpsEvidenceUrl('https://demo-smada.supabase.co/storage/v1/object/sign/report-evidences/a.png', {}),
      false
    );
  });

  test('API /api/reports menolak disguised HTML/SVG upload & mendukung init_upload provider=supabase', async () => {
    const userToken = await sessionFor('user');
    const origProvider = process.env.STORAGE_PROVIDER;
    try {
      process.env.STORAGE_PROVIDER = 'supabase';
      const init = await call<{ provider: string }>(reports, {
        method: 'POST',
        token: userToken,
        body: { action: 'init_upload', fileName: 'foto.png', mimeType: 'image/png' }
      });
      assert.equal(init.statusCode, 200);
      assert.equal(init.body.provider, 'supabase');

      // Disguised SVG inside data:image/png;base64,...
      const fakePngSvg = `data:image/png;base64,${Buffer.from('<svg onload=alert(1)></svg>').toString('base64')}`;
      const r = await call(reports, {
        method: 'POST',
        token: userToken,
        body: { action: 'upload_vercel', fileName: 'fake.png', mimeType: 'image/png', dataUrl: fakePngSvg }
      });
      assert.ok(isStdError(r, 400, 'VALIDATION_ERROR'));
    } finally {
      if (origProvider === undefined) delete process.env.STORAGE_PROVIDER;
      else process.env.STORAGE_PROVIDER = origProvider;
    }
  });
});
