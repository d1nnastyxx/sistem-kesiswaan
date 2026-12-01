import {
  dataStore, getWibNow, genId, requireRole, getConfig, MAX_POINTS, runIdempotent, HttpError,
  sendError, handleError, methodNotAllowed, getBody, cleanStr, cleanInt, BODY_LIMITS,
  isPlainObject, headerStr
} from './_core.js';
import { monotonicNowMs, resolveAcademicYear } from './_db.js';
import {
  ALLOWED_EVIDENCE_MIMES,
  UPSTREAM_TIMEOUT_MS,
  detectStorageProviderFromUrl,
  inspectEvidenceBufferSafety,
  isAllowedEvidenceMime,
  isAllowedHttpsEvidenceUrl,
  uploadToSupabaseStorage
} from './_storage/index.js';
import type {
  AnonymousReportRecord,
  ApiErrorResponse,
  ApiRequest,
  ApiResponse,
  Evidence,
  IdempotentResult,
  ReportRecord
} from '../types/index.js';
import type { ReportEvidenceCreateInput } from '../types/database.js';

export { ALLOWED_EVIDENCE_MIMES };

interface GoogleTokenResponse {
  access_token?: string;
}

interface VercelBlobResponse {
  url?: string;
}

type SubmitReportOutcome = { ok: true; reportId: string } | ApiErrorResponse;

async function getDriveAccessToken(): Promise<string> {
  const clientId = process.env.GDRIVE_CLIENT_ID;
  const clientSecret = process.env.GDRIVE_CLIENT_SECRET;
  const refreshToken = process.env.GDRIVE_REFRESH_TOKEN;
  if (!clientId || !clientSecret || !refreshToken) {
    throw new HttpError(
      500,
      'STORAGE_NOT_CONFIGURED',
      'Konfigurasi Google Drive API (GDRIVE_*) belum diisi.'
    );
  }

  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      refresh_token: refreshToken,
      grant_type: 'refresh_token'
    }),
    signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS)
  });
  const data = (await res.json().catch(() => ({}))) as GoogleTokenResponse;
  if (!res.ok || !data.access_token) {
    throw new HttpError(502, 'UPSTREAM_ERROR', 'Gagal mendapatkan token Google Drive');
  }
  return data.access_token;
}

const safeFileName = (v: unknown): string =>
  cleanStr(v || 'bukti', 120).replace(/[^a-zA-Z0-9._-]/g, '_') || 'bukti';

const safeMime = (v: unknown): string => {
  const m = cleanStr(v, 100).toLowerCase();
  return /^[a-z]+\/[a-z0-9.+-]+$/.test(m) ? m : '';
};

function cleanEvidences(list: unknown): Evidence[] {
  if (!Array.isArray(list)) return [];
  const out: Evidence[] = [];
  for (const e of list.slice(0, 5)) {
    if (!isPlainObject(e)) continue;
    const url = typeof e.url === 'string' ? e.url : '';
    if (!url || url.length > 2_100_000) continue;

    let resolvedMime = safeMime(e.type);
    if (url.startsWith('data:')) {
      const m = /^data:([a-z]+\/[a-z0-9.+-]+);base64,/i.exec(url);
      const dataMime = (m?.[1] ?? '').toLowerCase();
      if (!dataMime || !isAllowedEvidenceMime(dataMime)) continue;
      const base64Part = url.split(',')[1] ?? '';
      const buf = Buffer.from(base64Part, 'base64');
      if (!inspectEvidenceBufferSafety(buf, dataMime)) continue;
      resolvedMime = dataMime;
    } else if (url.startsWith('https://')) {
      if (!isAllowedHttpsEvidenceUrl(url)) continue;
      if (resolvedMime && !isAllowedEvidenceMime(resolvedMime)) continue;
      if (!resolvedMime) resolvedMime = 'application/pdf';
    } else {
      continue;
    }

    const item: Evidence = {
      name: safeFileName(e.name),
      type: resolvedMime,
      url
    };
    if (e.driveId) item.driveId = cleanStr(e.driveId, 100);
    out.push(item);
  }
  return out;
}

export default async function handler(req: ApiRequest, res: ApiResponse): Promise<unknown> {
  try {
    if (req.method === 'GET') {
      const sess = await requireRole(req, res, ['super_admin', 'user']);
      if (!sess) return;

      if (sess.role === 'super_admin' || sess.role === 'root_admin') {
        const all = await dataStore.reports.list({ limit: 300 });
        return res.status(200).json({ reports: all });
      }

      const mineRaw = await dataStore.reports.list({ reporterId: sess.id, limit: 300 });
      const mine: AnonymousReportRecord[] = mineRaw.map(
        ({ reporterId: _rid, reporterName: _rname, ...safe }) => safe
      );
      return res.status(200).json({ reports: mine });
    }

    if (req.method !== 'POST') return methodNotAllowed(res);
    const body = getBody(req, BODY_LIMITS.upload);
    const action = cleanStr(body.action || 'submit', 30);

    // 1. CEK PROVIDER UPLOAD (vercel | supabase | gdrive)
    if (action === 'init_upload') {
      const sess = await requireRole(req, res, ['user', 'tatib', 'super_admin']);
      if (!sess) return;

      const mimeType = safeMime(body.mimeType);
      if (mimeType && !isAllowedEvidenceMime(mimeType)) {
        return sendError(res, 400, 'VALIDATION_ERROR', 'Tipe file bukti tidak diizinkan.');
      }

      const provider = (process.env.STORAGE_PROVIDER || 'vercel').trim().toLowerCase();
      if (provider === 'supabase') {
        return res.status(200).json({ provider: 'supabase' });
      }
      if (provider !== 'gdrive') {
        return res.status(200).json({ provider: 'vercel' });
      }

      const fileName = safeFileName(body.fileName);
      const effectiveMime = mimeType || 'application/pdf';
      const folderId = process.env.GDRIVE_FOLDER_ID || '';
      const accessToken = await getDriveAccessToken();

      const metadata: { name: string; parents?: string[] } = {
        name: `${Date.now()}_${sess.id}_${fileName}`
      };
      if (folderId) metadata.parents = [folderId];

      const origin = headerStr(req.headers.origin) || `https://${headerStr(req.headers.host)}`;
      const initRes = await fetch(
        'https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable',
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${accessToken}`,
            'Content-Type': 'application/json; charset=UTF-8',
            'X-Upload-Content-Type': effectiveMime,
            Origin: origin
          },
          body: JSON.stringify(metadata),
          signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS)
        }
      );

      const uploadUrl = initRes.headers.get('location');
      if (!initRes.ok || !uploadUrl) {
        return sendError(res, 502, 'UPSTREAM_ERROR', 'Gagal inisialisasi upload Google Drive.');
      }

      return res.status(200).json({ provider: 'gdrive', uploadUrl });
    }

    // 2. UPLOAD SERVER-SIDE (VERCEL BLOB / SUPABASE STORAGE / DATAURL FALLBACK)
    if (action === 'upload_vercel' || action === 'upload_supabase') {
      const sess = await requireRole(req, res, ['user', 'tatib', 'super_admin']);
      if (!sess) return;

      const fileName = safeFileName(body.fileName);
      const dataUrl = typeof body.dataUrl === 'string' ? body.dataUrl : '';
      const dataMatch = /^data:([a-z]+\/[a-z0-9.+-]+);base64,/i.exec(dataUrl);
      const embeddedMime = (dataMatch?.[1] ?? '').toLowerCase();
      const declaredMime = safeMime(body.mimeType) || embeddedMime;

      if (!embeddedMime || !isAllowedEvidenceMime(embeddedMime) || !isAllowedEvidenceMime(declaredMime)) {
        return sendError(
          res,
          400,
          'VALIDATION_ERROR',
          'Format file tidak diizinkan (hanya foto, video, audio, PDF, atau dokumen Word).'
        );
      }

      const base64Part = dataUrl.split(',')[1] ?? '';
      const buffer = Buffer.from(base64Part, 'base64');
      if (!inspectEvidenceBufferSafety(buffer, embeddedMime)) {
        return sendError(
          res,
          400,
          'VALIDATION_ERROR',
          'Konten file bukti mengandung format tidak aman dan ditolak.'
        );
      }

      const configuredProvider = (process.env.STORAGE_PROVIDER || 'vercel').trim().toLowerCase();
      if (action === 'upload_supabase' || configuredProvider === 'supabase') {
        const uploaded = await uploadToSupabaseStorage({
          buffer,
          fileName,
          mimeType: embeddedMime,
          ownerId: sess.id
        });
        return res.status(200).json({
          name: uploaded.fileName,
          type: uploaded.mimeType,
          url: uploaded.signedUrl
        });
      }

      const blobToken = process.env.BLOB_READ_WRITE_TOKEN;
      if (blobToken) {
        const blobRes = await fetch(
          `https://blob.vercel-storage.com/bukti/${Date.now()}_${sess.id}_${fileName}`,
          {
            method: 'PUT',
            headers: {
              Authorization: `Bearer ${blobToken}`,
              'x-content-type': embeddedMime,
              'x-add-random-suffix': '1'
            },
            body: buffer,
            signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS)
          }
        );
        const blobData = (await blobRes.json().catch(() => ({}))) as VercelBlobResponse;
        if (!blobRes.ok || !blobData.url) {
          return sendError(res, 502, 'UPSTREAM_ERROR', 'Gagal upload ke Vercel Blob');
        }
        return res.status(200).json({ name: fileName, type: embeddedMime, url: blobData.url });
      }

      if (buffer.length > 1.5 * 1024 * 1024) {
        return sendError(
          res,
          413,
          'PAYLOAD_TOO_LARGE',
          'Ukuran file melebihi 1,5 MB. Aktifkan Vercel Blob, Supabase Storage, atau Google Drive untuk file besar.'
        );
      }
      return res.status(200).json({ name: fileName, type: embeddedMime, url: dataUrl });
    }

    // 3. KIRIM LAPORAN RAHASIA + BUKTI (ANTI-SPAM ATOMIK + ANTI-DUPLIKAT txId)
    if (action === 'submit') {
      const sess = await requireRole(req, res, ['user', 'tatib', 'super_admin']);
      if (!sess) return;

      const out = await runIdempotent<SubmitReportOutcome>(
        body.txId,
        async (): Promise<IdempotentResult<SubmitReportOutcome>> => {
          const reportedNisn = cleanStr(body.reportedNisn, 18);
          const reportedName = cleanStr(body.reportedName, 80);
          const chronology = cleanStr(body.chronology, 1000, { multiline: true });
          const evidences = cleanEvidences(body.evidences);

          if ((!reportedNisn && !reportedName) || chronology.length < 10) {
            return {
              status: 400,
              body: {
                ok: false,
                code: 'VALIDATION_ERROR',
                error: 'Identitas terlapor dan kronologi (minimal 10 karakter) wajib diisi.'
              }
            };
          }

          const now = getWibNow();
          const config = await getConfig();
          const limitKey = `rep_limit:${now.date}:${sess.id}`;

          if (sess.role === 'user') {
            if (config.maxReportsPerDay <= 0) {
              return {
                status: 429,
                body: { ok: false, code: 'DAILY_LIMIT', error: 'Pengiriman laporan sedang dibatasi.' }
              };
            }
            const rlRow = await dataStore.rateLimits.increment(limitKey, 86_400);
            if (rlRow.count > config.maxReportsPerDay) {
              return {
                status: 429,
                body: {
                  ok: false,
                  code: 'DAILY_LIMIT',
                  error: `Batas maksimal ${config.maxReportsPerDay} laporan per hari tercapai.`
                }
              };
            }
          }

          const reportId = genId(8);
          const created = await dataStore.transaction(async (tx) => {
            const targetMember =
              reportedNisn && /^\d{1,18}$/.test(reportedNisn)
                ? await tx.members.getByNisn(reportedNisn)
                : null;

            const evidenceInputs: ReportEvidenceCreateInput[] = evidences.map((ev, idx) => ({
              reportId,
              name: ev.name,
              mimeType: ev.type,
              url: ev.url,
              driveId: ev.driveId ?? null,
              storageProvider: detectStorageProviderFromUrl(ev.url),
              sortOrder: idx
            }));

            return tx.reports.create({
              id: reportId,
              reporterId: sess.id,
              reporterName: sess.fullName,
              reporterRole: sess.role,
              reportedNisn: targetMember ? String(targetMember.nisn) : (reportedNisn || null),
              reportedName: targetMember?.name || reportedName || null,
              reportedKelas: targetMember?.kelas || cleanStr(body.reportedKelas, 20) || null,
              chronology,
              status: 'pending',
              createdAt: monotonicNowMs(),
              evidences: evidenceInputs
            });
          });

          return { status: 200, body: { ok: true, reportId: created.id } };
        }
      );
      return res.status(out.status).json(out.body);
    }

    // 4. VERIFIKASI LAPORAN (KHUSUS SUPER ADMIN, ATOMIK DALAM TRANSAKSI SQL)
    if (action === 'verify') {
      const sess = await requireRole(req, res, ['super_admin']);
      if (!sess) return;

      const id = cleanStr(body.id, 40);
      const decision: 'valid' | 'rejected' = body.decision === 'valid' ? 'valid' : 'rejected';
      const reviewNote = cleanStr(body.reviewNote, 200);
      const ruleTitle = cleanStr(body.ruleTitle, 200) || 'Pelanggaran Terverifikasi dari Laporan';
      const points = cleanInt(body.points, 0, MAX_POINTS, 0);

      if (!id) return sendError(res, 404, 'NOT_FOUND', 'Laporan tidak ditemukan');

      const updated: ReportRecord = await dataStore.transaction(async (tx) => {
        const nowMs = monotonicNowMs();
        const result = await tx.reports.verifyAtomically(
          id,
          decision,
          sess.fullName,
          reviewNote,
          nowMs
        );
        if (!result.updated || !result.report) {
          const exists = await tx.reports.getById(id);
          if (!exists) throw new HttpError(404, 'NOT_FOUND', 'Laporan tidak ditemukan');
          throw new HttpError(409, 'ALREADY_REVIEWED', 'Laporan sudah diverifikasi sebelumnya');
        }

        const verified = result.report;
        if (decision === 'valid' && verified.reportedNisn && /^\d{1,18}$/.test(verified.reportedNisn) && points > 0) {
          const member = await tx.members.getByNisn(verified.reportedNisn);
          if (member) {
            await tx.members.adjustPointsAtomically(member.nisn, points, MAX_POINTS);
            await tx.violations.create({
              id: genId(8),
              type: 'violation',
              nisn: String(member.nisn),
              academicYear: resolveAcademicYear({ nowMs }),
              name: member.name,
              kelas: member.kelas || '',
              ruleTitle,
              points,
              notes: `Dari Laporan Terverifikasi #${verified.id}`,
              status: 'approved',
              submittedBy: 'Laporan Rahasia (Terverifikasi)',
              reviewedBy: sess.fullName,
              reviewedAt: nowMs,
              createdAt: nowMs
            });
          }
        }
        return verified;
      });

      return res.status(200).json({ ok: true, report: updated });
    }

    return sendError(res, 400, 'UNKNOWN_ACTION', 'Action tidak valid');
  } catch (err: unknown) {
    return handleError(res, err);
  }
}
