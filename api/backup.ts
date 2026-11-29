import {
  db, getWibNow, requireRole, verifyCallerPassword, writeAudit, APP_VERSION, SCHOOL_NAME,
  sendError, handleError, methodNotAllowed, getBody, BODY_LIMITS, isPlainObject, cleanStr,
  headerStr, queryStr
} from './_core.js';
import type {
  ApiRequest,
  ApiResponse,
  AttendanceRecord,
  AuditLog,
  BackupCounts,
  BackupData,
  BackupMode,
  BackupSnapshot,
  DeviceInfo,
  Member,
  PendingMember,
  RegistrationInvite,
  ReportRecord,
  RfidMapping,
  Session,
  StaffRecord,
  StaffRole,
  StoredConfig,
  UnknownUidLog,
  ViolationRecord,
  WifiConfig
} from '../types/index.js';

// =========================================================
// BACKUP & RESTORE FULL SNAPSHOT (KHUSUS ROOT ADMIN)
// =========================================================
export const BACKUP_SCHEMA = 'kesiswaan-smada/backup' as const;
export const BACKUP_VERSION = 1 as const;

// Koleksi bertipe HASH (id -> objek)
const HASH_COLLECTIONS = [
  'members',
  'pending_members',
  'staff',
  'invites',
  'devices',
  'rfid_map'
] as const;

// Koleksi bertipe LIST (array objek, urutan terbaru di depan) + batas panjang
const LIST_COLLECTIONS = {
  violations: 1000,
  reports: 500,
  audit_staff: 200,
  unknown_logs: 200
} as const;

// Nilai tunggal (objek)
const VALUE_KEYS = ['config', 'device_wifi'] as const;

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const NISN_RE = /^\d{1,18}$/;
const STAFF_ROLES: readonly StaffRole[] = ['super_admin', 'tatib', 'viewer'];

interface SnapshotScopeOptions {
  attFrom?: string;
  attTo?: string;
}

async function buildSnapshot(
  sess: Session,
  { attFrom = '', attTo = '' }: SnapshotScopeOptions = {}
): Promise<BackupSnapshot> {
  const [
    members,
    pending_members,
    staff,
    invites,
    devices,
    rfid_map,
    violations,
    reports,
    audit_staff,
    unknown_logs,
    config,
    device_wifi,
    attKeys,
    attUserKeys
  ] = await Promise.all([
    db.getAll<Member>('members'),
    db.getAll<PendingMember>('pending_members'),
    db.getAll<StaffRecord>('staff'),
    db.getAll<RegistrationInvite>('invites'),
    db.getAll<DeviceInfo>('devices'),
    db.getAll<RfidMapping>('rfid_map'),
    db.getLogs<ViolationRecord>('violations', LIST_COLLECTIONS.violations),
    db.getLogs<ReportRecord>('reports', LIST_COLLECTIONS.reports),
    db.getLogs<AuditLog>('audit_staff', LIST_COLLECTIONS.audit_staff),
    db.getLogs<UnknownUidLog>('unknown_logs', LIST_COLLECTIONS.unknown_logs),
    db.get<StoredConfig>('config'),
    db.get<WifiConfig>('device_wifi'),
    db.keys('att:*'),
    db.keys('att_user:*')
  ]);

  const dates = attKeys
    .map(k => k.slice(4))
    .filter(d => DATE_RE.test(d))
    .filter(d => (!attFrom || d >= attFrom) && (!attTo || d <= attTo));
  const attVals = await Promise.all(dates.map(d => db.getAll<AttendanceRecord>(`att:${d}`)));
  const attendance: Record<string, Record<string, AttendanceRecord>> = {};
  dates.forEach((d, i) => {
    attendance[d] = attVals[i] ?? {};
  });

  const nisns = attUserKeys.map(k => k.slice(9)).filter(n => NISN_RE.test(n));
  const userVals = await Promise.all(nisns.map(n => db.getLogs<AttendanceRecord>(`att_user:${n}`, 90)));
  const attendance_user: Record<string, AttendanceRecord[]> = {};
  nisns.forEach((n, i) => {
    attendance_user[n] = userVals[i] ?? [];
  });

  const data: BackupData = {
    members,
    pending_members,
    staff,
    invites,
    devices,
    rfid_map,
    violations,
    reports,
    audit_staff,
    unknown_logs,
    config: config ?? null,
    device_wifi: device_wifi ?? null,
    attendance,
    attendance_user
  };

  return {
    schema: BACKUP_SCHEMA,
    version: BACKUP_VERSION,
    appVersion: APP_VERSION,
    schoolName: SCHOOL_NAME,
    createdAt: getWibNow().full,
    createdBy: `${sess.fullName} (${sess.id})`,
    scope: { attFrom: attFrom || null, attTo: attTo || null },
    counts: {
      members: Object.keys(data.members).length,
      staff: Object.keys(data.staff).length,
      attendanceDays: dates.length,
      violations: data.violations.length,
      reports: data.reports.length
    },
    data
  };
}

function allPlainObjects(obj: Record<string, unknown>): boolean {
  return Object.values(obj).every(isPlainObject);
}

/** Validasi struktur snapshot. Return array pesan error (kosong = valid). */
export function validateSnapshot(snap: unknown): string[] {
  const errors: string[] = [];
  const push = (m: string): void => {
    if (errors.length < 25) errors.push(m);
  };
  if (!isPlainObject(snap)) return ['Snapshot harus berupa objek JSON.'];
  if (snap.schema !== BACKUP_SCHEMA) push(`schema harus "${BACKUP_SCHEMA}".`);
  if (snap.version !== BACKUP_VERSION) push(`version tidak didukung (harus ${BACKUP_VERSION}).`);
  const d = snap.data;
  if (!isPlainObject(d)) {
    push('Field data wajib berupa objek.');
    return errors;
  }

  for (const c of HASH_COLLECTIONS) {
    const col = d[c];
    if (col === undefined) continue;
    if (!isPlainObject(col) || !allPlainObjects(col)) {
      push(`data.${c} harus objek { id: objek }.`);
    }
  }
  if (isPlainObject(d.members)) {
    for (const [id, rawM] of Object.entries(d.members)) {
      const m = isPlainObject(rawM) ? rawM : null;
      if (!NISN_RE.test(id) || String(m?.nisn) !== id) {
        push(`members["${id}"]: nisn tidak valid/tidak cocok dengan key.`);
        continue;
      }
      if (typeof m?.name !== 'string' || !m.name.trim()) {
        push(`members["${id}"]: name wajib diisi.`);
      }
      if (m?.points !== undefined && !Number.isFinite(Number(m.points))) {
        push(`members["${id}"]: points harus angka.`);
      }
    }
  }
  if (isPlainObject(d.staff)) {
    for (const [id, rawS] of Object.entries(d.staff)) {
      const s = isPlainObject(rawS) ? rawS : null;
      if (!/^[a-z0-9._-]{1,40}$/.test(id) || id === 'admin') {
        push(`staff["${id}"]: username tidak valid.`);
      }
      if (!(STAFF_ROLES as readonly string[]).includes(String(s?.role ?? ''))) {
        push(`staff["${id}"]: role tidak valid.`);
      }
      if (!/^[a-f0-9]{64}$/.test(String(s?.passHash || ''))) {
        push(`staff["${id}"]: passHash tidak valid.`);
      }
    }
  }
  if (isPlainObject(d.rfid_map)) {
    for (const [uid, rawV] of Object.entries(d.rfid_map)) {
      const v = isPlainObject(rawV) ? rawV : null;
      if (!NISN_RE.test(String(v?.nisn ?? ''))) {
        push(`rfid_map["${uid}"]: harus berbentuk { nisn: "<string angka>" }.`);
      }
    }
  }
  for (const [c, max] of Object.entries(LIST_COLLECTIONS)) {
    const listVal = d[c];
    if (listVal === undefined) continue;
    if (!Array.isArray(listVal) || !listVal.every(isPlainObject)) {
      push(`data.${c} harus array objek.`);
    } else if (listVal.length > max) {
      push(`data.${c} melebihi ${max} item.`);
    }
  }
  for (const k of VALUE_KEYS) {
    const val = d[k];
    if (val !== undefined && val !== null && !isPlainObject(val)) {
      push(`data.${k} harus objek atau null.`);
    }
  }
  if (d.attendance !== undefined) {
    if (!isPlainObject(d.attendance)) {
      push('data.attendance harus objek { "YYYY-MM-DD": { nisn: record } }.');
    } else {
      for (const [date, recs] of Object.entries(d.attendance)) {
        if (!DATE_RE.test(date)) push(`attendance["${date}"]: format tanggal salah.`);
        else if (!isPlainObject(recs) || !allPlainObjects(recs)) {
          push(`attendance["${date}"]: harus objek { nisn: record }.`);
        }
      }
    }
  }
  if (d.attendance_user !== undefined) {
    if (!isPlainObject(d.attendance_user)) {
      push('data.attendance_user harus objek { nisn: [record] }.');
    } else {
      for (const [nisn, arr] of Object.entries(d.attendance_user)) {
        if (!NISN_RE.test(nisn)) push(`attendance_user["${nisn}"]: nisn tidak valid.`);
        else if (!Array.isArray(arr) || !arr.every(isPlainObject)) {
          push(`attendance_user["${nisn}"]: harus array objek.`);
        }
      }
    }
  }
  return errors;
}

async function restoreSnapshot(snap: BackupSnapshot, mode: BackupMode): Promise<BackupCounts> {
  const d = snap.data;
  if (mode === 'replace') {
    const [attKeys, attUserKeys] = await Promise.all([db.keys('att:*'), db.keys('att_user:*')]);
    const toDelete = [
      ...HASH_COLLECTIONS,
      ...Object.keys(LIST_COLLECTIONS),
      ...VALUE_KEYS,
      ...attKeys,
      ...attUserKeys
    ];
    await Promise.all(toDelete.map(k => db.del(k)));
  }

  // rfid_map selalu dibangun ulang dari members (sumber kebenaran) dalam format { nisn } string
  const rfid: Record<string, RfidMapping> = {};
  if (isPlainObject(d.rfid_map)) {
    for (const [uid, v] of Object.entries(d.rfid_map)) {
      rfid[uid] = { nisn: String(v.nisn) };
    }
  }
  for (const m of Object.values(d.members ?? {})) {
    if (m.uid) rfid[String(m.uid)] = { nisn: String(m.nisn) };
  }

  const tasks: Array<Promise<unknown>> = [];
  for (const c of HASH_COLLECTIONS) {
    const src: unknown = c === 'rfid_map' ? rfid : d[c];
    if (isPlainObject(src) && Object.keys(src).length > 0) {
      tasks.push(db.setItems<unknown>(c, src));
    }
  }
  for (const c of Object.keys(LIST_COLLECTIONS) as Array<keyof typeof LIST_COLLECTIONS>) {
    const listVal: unknown = d[c];
    if (Array.isArray(listVal)) tasks.push(db.replaceLogs<unknown>(c, listVal));
  }
  for (const k of VALUE_KEYS) {
    const val = d[k];
    if (isPlainObject(val)) tasks.push(db.set(k, val));
  }
  for (const [date, recs] of Object.entries(d.attendance ?? {})) {
    if (Object.keys(recs).length > 0) tasks.push(db.setItems(`att:${date}`, recs));
  }
  for (const [nisn, arr] of Object.entries(d.attendance_user ?? {})) {
    tasks.push(db.replaceLogs(`att_user:${nisn}`, arr.slice(0, 90)));
  }
  await Promise.all(tasks);

  return {
    members: Object.keys(d.members ?? {}).length,
    staff: Object.keys(d.staff ?? {}).length,
    attendanceDays: Object.keys(d.attendance ?? {}).length,
    violations: (d.violations ?? []).length,
    reports: (d.reports ?? []).length
  };
}

export default async function handler(req: ApiRequest, res: ApiResponse): Promise<unknown> {
  try {
    if (req.method === 'GET') {
      const sess = await requireRole(req, res, ['root_admin']);
      if (!sess) return;
      if (!(await verifyCallerPassword(sess, headerStr(req.headers['x-confirm-password'])))) {
        return sendError(res, 403, 'PASSWORD_CONFIRM_FAILED', 'Konfirmasi password Root Admin salah.');
      }
      const fromRaw = queryStr(req.query?.attFrom);
      const toRaw = queryStr(req.query?.attTo);
      const attFrom = DATE_RE.test(fromRaw) ? fromRaw : '';
      const attTo = DATE_RE.test(toRaw) ? toRaw : '';
      const snapshot = await buildSnapshot(sess, { attFrom, attTo });
      await writeAudit(
        sess,
        'DOWNLOAD_BACKUP',
        'snapshot',
        `${snapshot.counts.members} anggota, ${snapshot.counts.attendanceDays} hari absensi`
      );
      res.setHeader(
        'Content-Disposition',
        `attachment; filename=backup-kesiswaan-${getWibNow().date}.json`
      );
      res.setHeader('Cache-Control', 'no-store');
      return res.status(200).json(snapshot);
    }

    if (req.method !== 'POST') return methodNotAllowed(res);
    const body = getBody(req, BODY_LIMITS.backup);
    const sess = await requireRole(req, res, ['root_admin']);
    if (!sess) return;
    if (!(await verifyCallerPassword(sess, body.confirmPassword))) {
      return sendError(res, 403, 'PASSWORD_CONFIRM_FAILED', 'Konfirmasi password Root Admin salah.');
    }

    const mode: BackupMode = body.mode === 'merge' ? 'merge' : 'replace';
    const errors = validateSnapshot(body.snapshot);
    if (errors.length > 0) {
      return res.status(400).json({
        ok: false,
        code: 'INVALID_BACKUP',
        error: `Struktur backup tidak valid: ${errors[0]}`,
        details: errors
      });
    }
    const snapshot = body.snapshot as BackupSnapshot;
    if (body.dryRun === true) {
      return res.status(200).json({ ok: true, dryRun: true, mode, counts: snapshot.counts ?? null });
    }

    const restored = await restoreSnapshot(snapshot, mode);
    await writeAudit(
      sess,
      'RESTORE_BACKUP',
      cleanStr(snapshot.createdAt, 30) || 'snapshot',
      `Mode ${mode}: ${restored.members} anggota, ${restored.staff} staff, ${restored.attendanceDays} hari absensi`
    );
    return res.status(200).json({ ok: true, mode, restored });
  } catch (err: unknown) {
    return handleError(res, err);
  }
}
