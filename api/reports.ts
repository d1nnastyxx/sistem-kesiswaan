import {
  db, getWibNow, genId, requireRole, getConfig, MAX_POINTS, runIdempotent, HttpError,
  sendError, handleError, methodNotAllowed, getBody, cleanStr, cleanInt, BODY_LIMITS,
  isPlainObject, headerStr
} from './_core.js';
import type {
  AnonymousReportRecord,
  ApiErrorResponse,
  ApiRequest,
  ApiResponse,
  Evidence,
  IdempotentResult,
  Member,
  ReportRecord,
  ReportStatus,
  ViolationRecord
} from '../types/index.js';

interface GoogleTokenResponse {
  access_token?: string;
}

interface VercelBlobResponse {
  url?: string;
}

type SubmitReportOutcome = { ok: true; reportId: string } | ApiErrorResponse;

// ==========================================
// STANDBY: GOOGLE DRIVE API (Aktif jika STORAGE_PROVIDER=gdrive)
// ==========================================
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
    })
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
  const m = cleanStr(v, 100);
  return /^[a-z]+\/[a-z0-9.+-]+$/i.test(m) ? m : 'application/octet-stream';
};

function cleanEvidences(list: unknown): Evidence[] {
  if (!Array.isArray(list)) return [];
  const out: Evidence[] = [];
  for (const e of list.slice(0, 5)) {
    if (!isPlainObject(e)) continue;
    const url = typeof e.url === 'string' ? e.url : '';
    const okUrl = (url.startsWith('https://') || url.startsWith('data:')) && url.length <= 2_100_000;
    if (!okUrl) continue;
    const item: Evidence = {
      name: safeFileName(e.name),
      type: safeMime(e.type),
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

      const all = await db.getLogs<ReportRecord>('reports', 300);

      if (sess.role === 'super_admin' || sess.role === 'root_admin') {
        return res.status(200).json({ reports: all });
      }

      const mine: AnonymousReportRecord[] = all
        .filter(r => r.reporterId === sess.id)
        .map(({ reporterId: _rid, reporterName: _rname, ...safe }) => safe);
      return res.status(200).json({ reports: mine });
    }

    if (req.method !== 'POST') return methodNotAllowed(res);
    const body = getBody(req, BODY_LIMITS.upload);
    const action = cleanStr(body.action || 'submit', 30);

    // 1. CEK PROVIDER UPLOAD (Default: vercel | Standby: gdrive)
    if (action === 'init_upload') {
      const sess = await requireRole(req, res, ['user', 'tatib', 'super_admin']);
      if (!sess) return;

      const provider = (process.env.STORAGE_PROVIDER || 'vercel').toLowerCase();
      if (provider !== 'gdrive') {
        return res.status(200).json({ provider: 'vercel' });
      }

      const fileName = safeFileName(body.fileName);
      const mimeType = safeMime(body.mimeType);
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
            'X-Upload-Content-Type': mimeType,
            Origin: origin
          },
          body: JSON.stringify(metadata)
        }
      );

      const uploadUrl = initRes.headers.get('location');
      if (!initRes.ok || !uploadUrl) {
        return sendError(res, 502, 'UPSTREAM_ERROR', 'Gagal inisialisasi upload Google Drive.');
      }

      return res.status(200).json({ provider: 'gdrive', uploadUrl });
    }

    // 2. UPLOAD BAWAAN VERCEL (Vercel Blob jika aktif, atau fallback Data URL untuk file kecil)
    if (action === 'upload_vercel') {
      const sess = await requireRole(req, res, ['user', 'tatib', 'super_admin']);
      if (!sess) return;

      const fileName = safeFileName(body.fileName);
      const mimeType = safeMime(body.mimeType);
      const dataUrl = typeof body.dataUrl === 'string' ? body.dataUrl : '';
      if (!/^data:[a-z]+\/[a-z0-9.+-]+;base64,/i.test(dataUrl)) {
        return sendError(res, 400, 'VALIDATION_ERROR', 'Format file tidak valid');
      }

      const base64Part = dataUrl.split(',')[1] ?? '';
      const buffer = Buffer.from(base64Part, 'base64');

      const blobToken = process.env.BLOB_READ_WRITE_TOKEN;
      if (blobToken) {
        const blobRes = await fetch(
          `https://blob.vercel-storage.com/bukti/${Date.now()}_${sess.id}_${fileName}`,
          {
            method: 'PUT',
            headers: {
              Authorization: `Bearer ${blobToken}`,
              'x-content-type': mimeType,
              'x-add-random-suffix': '1'
            },
            body: buffer
          }
        );
        const blobData = (await blobRes.json().catch(() => ({}))) as VercelBlobResponse;
        if (!blobRes.ok || !blobData.url) {
          return sendError(res, 502, 'UPSTREAM_ERROR', 'Gagal upload ke Vercel Blob');
        }
        return res.status(200).json({ name: fileName, type: mimeType, url: blobData.url });
      }

      // Fallback tanpa setup: simpan Data URL langsung (maks 1.5 MB)
      if (buffer.length > 1.5 * 1024 * 1024) {
        return sendError(
          res,
          413,
          'PAYLOAD_TOO_LARGE',
          'Ukuran file melebihi 1,5 MB. Aktifkan Vercel Blob atau Google Drive untuk file besar.'
        );
      }
      return res.status(200).json({ name: fileName, type: mimeType, url: dataUrl });
    }

    // 3. KIRIM LAPORAN RAHASIA + BUKTI (ANTI-SPAM + ANTI-DUPLIKAT txId)
    if (action === 'submit') {
      const sess = await requireRole(req, res, ['user', 'tatib', 'super_admin']);
      if (!sess) return;

      const out = await runIdempotent<SubmitReportOutcome>(
        body.txId,
        async (): Promise<IdempotentResult<SubmitReportOutcome>> => {
          const now = getWibNow();
          const config = await getConfig();
          const limitKey = `rep_limit:${now.date}:${sess.id}`;
          const todayCount = Number((await db.get<number>(limitKey)) || 0);

          if (sess.role === 'user' && todayCount >= config.maxReportsPerDay) {
            return {
              status: 429,
              body: {
                ok: false,
                code: 'DAILY_LIMIT',
                error: `Batas maksimal ${config.maxReportsPerDay} laporan per hari tercapai.`
              }
            };
          }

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

          const targetMember = reportedNisn ? await db.getItem<Member>('members', reportedNisn) : null;
          const report: ReportRecord = {
            id: genId(8),
            reporterId: sess.id,
            reporterName: sess.fullName,
            reporterRole: sess.role,
            reportedNisn: targetMember ? String(targetMember.nisn) : reportedNisn,
            reportedName: targetMember?.name || reportedName,
            reportedKelas: targetMember?.kelas || cleanStr(body.reportedKelas, 20),
            chronology,
            evidences,
            status: 'pending',
            createdAt: now.full
          };

          await Promise.all([
            db.pushLog<ReportRecord>('reports', report, 500),
            db.set<number>(limitKey, todayCount + 1, 86400)
          ]);
          return { status: 200, body: { ok: true, reportId: report.id } };
        }
      );
      return res.status(out.status).json(out.body);
    }

    // 4. VERIFIKASI LAPORAN (KHUSUS SUPER ADMIN)
    if (action === 'verify') {
      const sess = await requireRole(req, res, ['super_admin']);
      if (!sess) return;

      const id = cleanStr(body.id, 40);
      const decision: ReportStatus = body.decision === 'valid' ? 'valid' : 'rejected';
      const reviewNote = cleanStr(body.reviewNote, 200);
      const ruleTitle = cleanStr(body.ruleTitle, 200) || 'Pelanggaran Terverifikasi dari Laporan';
      const points = cleanInt(body.points, 0, MAX_POINTS, 0);

      const list = await db.getLogs<ReportRecord>('reports', 500);
      const idx = list.findIndex(r => r.id === id);
      const target = idx >= 0 ? list[idx] : undefined;
      if (!id || !target) return sendError(res, 404, 'NOT_FOUND', 'Laporan tidak ditemukan');

      if (target.status !== 'pending') {
        return sendError(res, 409, 'ALREADY_REVIEWED', 'Laporan sudah diverifikasi sebelumnya');
      }

      const updated: ReportRecord = {
        ...target,
        status: decision,
        reviewNote,
        reviewedBy: sess.fullName,
        reviewedAt: getWibNow().full
      };
      list[idx] = updated;
      await db.replaceLogs<ReportRecord>('reports', list);

      if (decision === 'valid' && target.reportedNisn && points > 0) {
        const member = await db.getItem<Member>('members', target.reportedNisn);
        if (member) {
          const nextPoints = Math.min(MAX_POINTS, Number(member.points || 0) + points);
          const autoViol: ViolationRecord = {
            id: genId(8),
            type: 'violation',
            nisn: String(member.nisn),
            name: member.name,
            kelas: member.kelas || '',
            ruleTitle,
            points,
            notes: `Dari Laporan Terverifikasi #${target.id}`,
            status: 'approved',
            submittedBy: 'Laporan Rahasia (Terverifikasi)',
            reviewedBy: sess.fullName,
            createdAt: getWibNow().full
          };
          await Promise.all([
            db.setItem<Member>('members', String(member.nisn), { ...member, points: nextPoints }),
            db.pushLog<ViolationRecord>('violations', autoViol, 1000)
          ]);
        }
      }

      return res.status(200).json({ ok: true, report: updated });
    }

    return sendError(res, 400, 'UNKNOWN_ACTION', 'Action tidak valid');
  } catch (err: unknown) {
    return handleError(res, err);
  }
}
