import {
  dataStore, getWibNow, genId, isDevice, requireRole, getConfig, MAX_POINTS, runIdempotent,
  sendError, handleError, methodNotAllowed, getBody, cleanStr, BODY_LIMITS, queryStr
} from './_core.js';
import {
  isValidCalendarDate,
  monotonicNowMs,
  resolveAcademicYear,
  wibFullToMs
} from './_db.js';
import { CACHE_KEYS, CACHE_TTL, getCacheStore } from './_cache/index.js';
import type {
  ApiRequest,
  ApiResponse,
  AttendanceRecord,
  AttendanceStatus,
  IdempotentResult,
  PendingUidCapture,
  RegModeState,
  TapResponse
} from '../types/index.js';
import type { MemberSummary } from '../types/database.js';

const MANUAL_STATUSES: readonly AttendanceStatus[] = ['HADIR', 'TERLAMBAT', 'SAKIT', 'IZIN', 'ALFA'];

function isManualStatus(status: string): status is AttendanceStatus {
  return (MANUAL_STATUSES as readonly string[]).includes(status);
}

function diffMinutes(hhmmA: string, hhmmB: string): number {
  const partsA = String(hhmmA || '00:00').split(':');
  const partsB = String(hhmmB || '00:00').split(':');
  const h1 = Number(partsA[0] ?? 0);
  const m1 = Number(partsA[1] ?? 0);
  const h2 = Number(partsB[0] ?? 0);
  const m2 = Number(partsB[1] ?? 0);
  return h1 * 60 + m1 - (h2 * 60 + m2);
}

function ok(payload: TapResponse, cache = true): IdempotentResult<TapResponse> {
  return { status: 200, body: payload, cache };
}

async function resolveMemberForTap(uid: string, nisnInput: string): Promise<MemberSummary | null> {
  const cache = getCacheStore();

  if (nisnInput && /^\d{1,18}$/.test(nisnInput)) {
    const m = await dataStore.members.getByNisn(nisnInput);
    if (m) {
      return {
        nisn: m.nisn,
        name: m.name,
        kelas: m.kelas,
        type: m.type,
        uid: m.uid,
        points: m.points
      };
    }
  }

  if (uid) {
    const cached = await cache.get<MemberSummary>(CACHE_KEYS.rfidUid(uid));
    if (cached && cached.nisn) return cached;

    const summary = await dataStore.members.findSummaryByUid(uid);
    if (summary) {
      await cache.set(CACHE_KEYS.rfidUid(uid), summary, CACHE_TTL.RFID_UID);
      return summary;
    }
  }

  return null;
}

// Logika inti tap kartu / QR. Kontrak respons ESP32 (OK / DUP / UNKNOWN / REG_CAPTURE) DIBEKUKAN.
async function processTap(body: Record<string, unknown>): Promise<IdempotentResult<TapResponse>> {
  const uid = cleanStr(body.uid, 32).toUpperCase();
  const deviceId = cleanStr(body.deviceId || 'ESP32', 32).toUpperCase() || 'ESP32';

  if (uid) {
    const regMode = await dataStore.appConfig.get<RegModeState>('reg_mode');
    if (regMode && regMode.active) {
      const pendingCapture: PendingUidCapture = { uid, deviceId, time: getWibNow().full };
      await dataStore.transaction(async (tx) => {
        await tx.appConfig.set<PendingUidCapture>(
          'pending_uid',
          pendingCapture,
          Date.now() + 120_000
        );
        await tx.appConfig.delete('reg_mode');
      });
      return ok({ status: 'REG_CAPTURE', uid });
    }
  }

  const nisnInput = cleanStr(body.nisn, 18);
  const member = await resolveMemberForTap(uid, nisnInput);

  if (!member) {
    if (uid) {
      await dataStore.unknownUidLogs.create({
        uid,
        deviceId,
        loggedAt: monotonicNowMs()
      });
    }
    return ok({ status: 'UNKNOWN', uid }, false);
  }

  const nisn = String(member.nisn);
  const now = getWibNow();
  const offlineTime = cleanStr(body.offlineTime, 19);
  const offlineMatch = /^(\d{4}-\d{2}-\d{2}) ([01]\d|2[0-3]):[0-5]\d:[0-5]\d$/.exec(offlineTime);
  const isValidOffline = Boolean(offlineMatch && isValidCalendarDate(offlineMatch[1]));
  const date = isValidOffline ? offlineTime.substring(0, 10) : now.date;
  const time = isValidOffline ? offlineTime.substring(11, 19) : now.time;
  const hhmm = time.substring(0, 5);
  const academicYear = resolveAcademicYear({ date });

  const config = await getConfig();

  return dataStore.transaction(async (tx): Promise<IdempotentResult<TapResponse>> => {
    let existing = await tx.attendance.getByDateAndNisn(date, nisn);

    if (!existing) {
      const lateMinutes = Math.max(0, diffMinutes(hhmm, config.lateLimit));
      const isLate = lateMinutes > 0;
      const inserted = await tx.attendance.insertFirstTapIfAbsent({
        date,
        nisn,
        academicYear,
        name: member.name,
        kelas: member.kelas || '',
        status: isLate ? 'TERLAMBAT' : 'HADIR',
        checkIn: time,
        checkOut: '',
        lateMinutes,
        method: uid ? 'RFID' : 'QR',
        notes: isLate ? `Terlambat ${lateMinutes} menit` : '',
        updatedAt: monotonicNowMs()
      });

      if (inserted) {
        if (isLate && config.latePoints > 0) {
          await tx.members.adjustPointsAtomically(nisn, config.latePoints, MAX_POINTS);
          await tx.violations.create({
            id: genId(8),
            type: 'violation',
            nisn,
            academicYear,
            name: member.name,
            kelas: member.kelas || '',
            ruleTitle: `Datang terlambat (${lateMinutes} menit)`,
            points: config.latePoints,
            notes: `Otomatis dari absensi ${date} ${time}`,
            status: 'approved',
            submittedBy: 'Sistem Absensi',
            reviewedBy: 'Sistem Otomatis',
            createdAt: wibFullToMs(`${date} ${time}`, monotonicNowMs())
          });
        }
        return ok({ status: 'OK', type: 'IN', name: member.name, time, late: isLate, lateMinutes });
      }

      // Concurrent first tap baru saja menyisipkan record -> baca ulang untuk evaluasi DUP/OUT
      existing = await tx.attendance.getByDateAndNisn(date, nisn);
      if (!existing) {
        return ok({ status: 'DUP', name: member.name, message: 'Tap duplikat diabaikan' });
      }
    }

    if (existing.checkOut) {
      return ok({ status: 'DUP', name: member.name, message: 'Sudah absen masuk & pulang' });
    }
    if (Math.abs(diffMinutes(hhmm, String(existing.checkIn || '00:00').substring(0, 5))) < config.duplicateGapMin) {
      return ok({ status: 'DUP', name: member.name, message: 'Tap duplikat diabaikan' });
    }
    if (diffMinutes(hhmm, config.checkoutStart) >= 0) {
      const checkedOut = await tx.attendance.checkOut(date, nisn, time);
      if (!checkedOut) {
        return ok({ status: 'DUP', name: member.name, message: 'Sudah absen masuk & pulang' });
      }
      return ok({ status: 'OK', type: 'OUT', name: member.name, time });
    }
    return ok({ status: 'DUP', name: member.name, message: `Belum jam pulang (${config.checkoutStart})` }, false);
  });
}

export default async function handler(req: ApiRequest, res: ApiResponse): Promise<unknown> {
  try {
    if (req.method === 'GET' && isDevice(req)) {
      const now = getWibNow();
      return res.status(200).json({ ok: true, date: now.date, time: now.time });
    }

    if (req.method === 'GET') {
      const sess = await requireRole(req, res, ['super_admin', 'tatib', 'viewer', 'user']);
      if (!sess) return;

      const now = getWibNow();
      const dateQuery = queryStr(req.query?.date);
      const date = isValidCalendarDate(dateQuery) ? dateQuery : now.date;
      const filterKelas = cleanStr(queryStr(req.query?.kelas), 20).toUpperCase();

      if (sess.role === 'user') {
        const history = await dataStore.attendance.getStudentHistory(sess.id, { limit: 60 });
        return res.status(200).json({ date, history });
      }

      const records = await dataStore.attendance.getDailyRecap(date, filterKelas || undefined);

      if (queryStr(req.query?.format) === 'csv') {
        const cell = (v: unknown): string => {
          let s = String(v ?? '');
          if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
          return `"${s.replace(/"/g, '""')}"`;
        };
        let csv = 'Tanggal,NISN,Nama,Kelas,Status,Masuk,Pulang,Telat(Menit),Keterangan\r\n';
        for (const r of records) {
          csv +=
            [date, r.nisn, r.name, r.kelas, r.status, r.checkIn, r.checkOut].map(cell).join(',') +
            `,${r.lateMinutes},${cell(r.notes)}\r\n`;
        }
        const safeKelas = filterKelas.replace(/[^A-Z0-9-]/g, '');
        res.setHeader('Content-Type', 'text/csv; charset=utf-8');
        res.setHeader(
          'Content-Disposition',
          `attachment; filename=rekap-${date}${safeKelas ? '-' + safeKelas : ''}.csv`
        );
        return res.status(200).send(csv);
      }

      return res.status(200).json({ date, records });
    }

    if (req.method !== 'POST') return methodNotAllowed(res);
    const body = getBody(req, BODY_LIMITS.small);
    const action = cleanStr(body.action || 'tap', 20);

    if (action === 'tap') {
      if (!isDevice(req)) {
        const sess = await requireRole(req, res, ['super_admin', 'tatib']);
        if (!sess) return;
      }
      const out = await runIdempotent<TapResponse>(body.txId, () => processTap(body), {
        pendingResponse: { status: 200, body: { status: 'DUP', message: 'Transaksi sedang diproses' } }
      });
      return res.status(out.status).json(out.body);
    }

    if (action === 'manual') {
      const sess = await requireRole(req, res, ['super_admin', 'tatib']);
      if (!sess) return;
      const nisn = cleanStr(body.nisn, 18);
      const statusRaw = cleanStr(body.status, 20).toUpperCase();
      const notes = cleanStr(body.notes, 200);
      const now = getWibNow();
      const dateRaw = typeof body.date === 'string' ? body.date : '';
      const date = isValidCalendarDate(dateRaw) ? dateRaw : now.date;
      if (!isManualStatus(statusRaw)) {
        return sendError(res, 400, 'VALIDATION_ERROR', 'Status tidak valid');
      }

      const member = /^\d{1,18}$/.test(nisn) ? await dataStore.members.getByNisn(nisn) : null;
      if (!member) return sendError(res, 404, 'NOT_FOUND', 'Siswa tidak ditemukan');

      const record: AttendanceRecord = await dataStore.attendance.upsertTap({
        date,
        nisn,
        academicYear: resolveAcademicYear({ date }),
        name: member.name,
        kelas: member.kelas || '',
        status: statusRaw,
        checkIn: statusRaw === 'HADIR' || statusRaw === 'TERLAMBAT' ? now.time : '-',
        checkOut: '-',
        lateMinutes: 0,
        method: 'MANUAL',
        notes: notes || `Diinput oleh ${sess.fullName}`,
        updatedAt: monotonicNowMs()
      });
      return res.status(200).json({ ok: true, record });
    }

    return sendError(res, 400, 'UNKNOWN_ACTION', 'Action tidak valid');
  } catch (err: unknown) {
    return handleError(res, err);
  }
}
