import {
  db, getWibNow, genId, isDevice, requireRole, getConfig, MAX_POINTS, runIdempotent,
  sendError, handleError, methodNotAllowed, getBody, cleanStr, BODY_LIMITS, queryStr
} from './_core.js';
import type {
  ApiRequest,
  ApiResponse,
  AttendanceRecapRow,
  AttendanceRecord,
  AttendanceStatus,
  IdempotentResult,
  Member,
  PendingUidCapture,
  RegModeState,
  RfidMapping,
  TapResponse,
  UnknownUidLog,
  ViolationRecord
} from '../types/index.js';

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

// Logika inti tap kartu / QR. Kontrak respons ESP32 (OK / DUP / UNKNOWN / REG_CAPTURE) DIBEKUKAN.
async function processTap(body: Record<string, unknown>): Promise<IdempotentResult<TapResponse>> {
  const uid = cleanStr(body.uid, 32).toUpperCase();
  const deviceId = cleanStr(body.deviceId || 'ESP32', 32).toUpperCase() || 'ESP32';

  // Cek apakah Admin sedang mengaktifkan Mode Scan Daftar Kartu
  if (uid) {
    const regMode = await db.get<RegModeState>('reg_mode');
    if (regMode && regMode.active) {
      const pendingCapture: PendingUidCapture = { uid, deviceId, time: getWibNow().full };
      await Promise.all([
        db.set<PendingUidCapture>('pending_uid', pendingCapture, 120),
        db.del('reg_mode')
      ]);
      return ok({ status: 'REG_CAPTURE', uid });
    }
  }

  let nisn = cleanStr(body.nisn, 18);
  let member: Member | null = null;
  if (!nisn && uid) {
    const mapped = await db.getItem<RfidMapping | string | number>('rfid_map', uid);
    if (mapped && typeof mapped === 'object') {
      nisn = String(mapped.nisn || '');
    } else if (mapped !== null && mapped !== undefined) {
      nisn = String(mapped);
    }
  }
  if (nisn) member = await db.getItem<Member>('members', nisn);

  // Fallback & auto-heal jika rfid_map lama kehilangan angka 0 di depan
  if (!member && uid) {
    const allMembers = await db.getAll<Member>('members');
    const found = Object.values(allMembers).find(m => m.uid === uid);
    if (found) {
      member = found;
      nisn = String(found.nisn);
      await db.setItem<RfidMapping>('rfid_map', uid, { nisn });
    }
  }
  if (!member) {
    if (uid) {
      const unknownEntry: UnknownUidLog = { uid, deviceId, time: getWibNow().full };
      await db.pushLog<UnknownUidLog>('unknown_logs', unknownEntry, 200);
    }
    return ok({ status: 'UNKNOWN', uid }, false);
  }

  const now = getWibNow();
  const offlineTime = cleanStr(body.offlineTime, 19);
  const isValidOffline = /^\d{4}-\d{2}-\d{2} ([01]\d|2[0-3]):[0-5]\d:[0-5]\d$/.test(offlineTime);
  const date = isValidOffline ? offlineTime.substring(0, 10) : now.date;
  const time = isValidOffline ? offlineTime.substring(11, 19) : now.time;
  const hhmm = time.substring(0, 5);

  const config = await getConfig();
  const existing = await db.getItem<AttendanceRecord>(`att:${date}`, nisn);

  if (!existing) {
    const lateMinutes = Math.max(0, diffMinutes(hhmm, config.lateLimit));
    const isLate = lateMinutes > 0;
    const record: AttendanceRecord = {
      date,
      nisn,
      name: member.name,
      kelas: member.kelas || '',
      status: isLate ? 'TERLAMBAT' : 'HADIR',
      checkIn: time,
      checkOut: '',
      lateMinutes,
      method: uid ? 'RFID' : 'QR',
      notes: isLate ? `Terlambat ${lateMinutes} menit` : ''
    };

    const tasks: Array<Promise<unknown>> = [
      db.setItem<AttendanceRecord>(`att:${date}`, nisn, record),
      db.pushLog<AttendanceRecord>(`att_user:${nisn}`, record, 90)
    ];

    if (isLate && config.latePoints > 0) {
      const nextPoints = Math.min(MAX_POINTS, Number(member.points || 0) + config.latePoints);
      const autoViol: ViolationRecord = {
        id: genId(8),
        type: 'violation',
        nisn,
        name: member.name,
        kelas: member.kelas || '',
        ruleTitle: `Datang terlambat (${lateMinutes} menit)`,
        points: config.latePoints,
        notes: `Otomatis dari absensi ${date} ${time}`,
        status: 'approved',
        submittedBy: 'Sistem Absensi',
        reviewedBy: 'Sistem Otomatis',
        createdAt: `${date} ${time}`
      };
      tasks.push(
        db.setItem<Member>('members', nisn, { ...member, points: nextPoints }),
        db.pushLog<ViolationRecord>('violations', autoViol, 1000)
      );
    }

    await Promise.all(tasks);
    return ok({ status: 'OK', type: 'IN', name: member.name, time, late: isLate, lateMinutes });
  }

  if (existing.checkOut) {
    return ok({ status: 'DUP', name: member.name, message: 'Sudah absen masuk & pulang' });
  }
  if (Math.abs(diffMinutes(hhmm, String(existing.checkIn || '00:00').substring(0, 5))) < config.duplicateGapMin) {
    return ok({ status: 'DUP', name: member.name, message: 'Tap duplikat diabaikan' });
  }
  if (diffMinutes(hhmm, config.checkoutStart) >= 0) {
    await db.setItem<AttendanceRecord>(`att:${date}`, nisn, { ...existing, checkOut: time });
    return ok({ status: 'OK', type: 'OUT', name: member.name, time });
  }
  return ok({ status: 'DUP', name: member.name, message: `Belum jam pulang (${config.checkoutStart})` }, false);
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
      const date = /^\d{4}-\d{2}-\d{2}$/.test(dateQuery) ? dateQuery : now.date;
      const filterKelas = cleanStr(queryStr(req.query?.kelas), 20).toUpperCase();

      if (sess.role === 'user') {
        const history = await db.getLogs<AttendanceRecord>(`att_user:${sess.id}`, 60);
        return res.status(200).json({ date, history });
      }

      const [attObj, membersMap] = await Promise.all([
        db.getAll<AttendanceRecord>(`att:${date}`),
        db.getAll<Member>('members')
      ]);
      const members = Object.values(membersMap)
        .filter(m => m.type !== 'guru')
        .filter(m => !filterKelas || m.kelas === filterKelas)
        .sort((a, b) => `${a.kelas}${a.name}`.localeCompare(`${b.kelas}${b.name}`));

      const records: AttendanceRecapRow[] = members.map((m): AttendanceRecapRow => {
        const rec = attObj[m.nisn] ?? null;
        return {
          nisn: String(m.nisn),
          name: m.name,
          kelas: m.kelas || '-',
          status: rec?.status || 'BELUM_TAP',
          checkIn: rec?.checkIn || '-',
          checkOut: rec?.checkOut || '-',
          lateMinutes: Number(rec?.lateMinutes || 0),
          notes: rec?.notes || ''
        };
      });

      if (queryStr(req.query?.format) === 'csv') {
        // Cegah CSV/Formula injection di Excel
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
      const date = /^\d{4}-\d{2}-\d{2}$/.test(dateRaw) ? dateRaw : now.date;
      if (!isManualStatus(statusRaw)) {
        return sendError(res, 400, 'VALIDATION_ERROR', 'Status tidak valid');
      }

      const member = nisn ? await db.getItem<Member>('members', nisn) : null;
      if (!member) return sendError(res, 404, 'NOT_FOUND', 'Siswa tidak ditemukan');

      const record: AttendanceRecord = {
        date,
        nisn,
        name: member.name,
        kelas: member.kelas || '',
        status: statusRaw,
        checkIn: statusRaw === 'HADIR' || statusRaw === 'TERLAMBAT' ? now.time : '-',
        checkOut: '-',
        lateMinutes: 0,
        method: 'MANUAL',
        notes: notes || `Diinput oleh ${sess.fullName}`
      };
      await Promise.all([
        db.setItem<AttendanceRecord>(`att:${date}`, nisn, record),
        db.pushLog<AttendanceRecord>(`att_user:${nisn}`, record, 90)
      ]);
      return res.status(200).json({ ok: true, record });
    }

    return sendError(res, 400, 'UNKNOWN_ACTION', 'Action tidak valid');
  } catch (err: unknown) {
    return handleError(res, err);
  }
}
