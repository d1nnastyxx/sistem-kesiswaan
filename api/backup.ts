import {
  dataStore, getWibNow, requireRole, verifyCallerPassword, writeAudit, APP_VERSION, SCHOOL_NAME,
  sendError, handleError, methodNotAllowed, getBody, BODY_LIMITS, isPlainObject, cleanStr,
  headerStr, queryStr, invalidateConfigCaches, invalidateMemberCaches
} from './_core.js';
import {
  isValidCalendarDate,
  resolveAcademicYear,
  wibFullToMs
} from './_db.js';
import { detectStorageProviderFromUrl } from './_storage/index.js';
import type {
  ApiRequest,
  ApiResponse,
  AttendanceMethod,
  AttendanceRecord,
  AttendanceStatus,
  BackupCounts,
  BackupData,
  BackupMode,
  BackupSnapshot,
  DeviceInfo,
  Member,
  PendingMember,
  RegistrationInvite,
  ReportRecord,
  ReportStatus,
  RfidMapping,
  Session,
  StaffRecord,
  StaffRole,
  StoredConfig,
  UserRole,
  ViolationEntryType,
  ViolationStatus,
  WifiConfig
} from '../types/index.js';
import type { DataStore, ReportEvidenceCreateInput } from '../types/database.js';

export const BACKUP_SCHEMA = 'kesiswaan-smada/backup' as const;
export const BACKUP_VERSION = 1 as const;

const HASH_COLLECTIONS = [
  'members',
  'pending_members',
  'staff',
  'invites',
  'devices',
  'rfid_map'
] as const;

const LIST_COLLECTIONS = {
  violations: 1000,
  reports: 500,
  audit_staff: 200,
  unknown_logs: 200
} as const;

const VALUE_KEYS = ['config', 'device_wifi'] as const;

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const NISN_RE = /^\d{1,18}$/;
const STAFF_ROLES: readonly StaffRole[] = ['super_admin', 'tatib', 'viewer'];
const USER_ROLES: readonly UserRole[] = ['root_admin', 'super_admin', 'tatib', 'viewer', 'user'];
const ATTENDANCE_STATUSES: readonly AttendanceStatus[] = ['HADIR', 'TERLAMBAT', 'SAKIT', 'IZIN', 'ALFA'];
const ATTENDANCE_METHODS: readonly AttendanceMethod[] = ['RFID', 'QR', 'MANUAL'];
const VIOLATION_TYPES: readonly ViolationEntryType[] = ['violation', 'reward'];
const VIOLATION_STATUSES: readonly ViolationStatus[] = ['pending', 'approved', 'rejected'];
const REPORT_STATUSES: readonly ReportStatus[] = ['pending', 'valid', 'rejected'];
const PASS_HASH_RE = /^(?:[a-f0-9]{64}|scrypt:\d{3,6}:\d{1,2}:\d{1,2}:[a-f0-9]{32}:[a-f0-9]{64})$/;

interface SnapshotScopeOptions {
  attFrom?: string;
  attTo?: string;
}

async function buildSnapshot(
  sess: Session,
  { attFrom = '', attTo = '' }: SnapshotScopeOptions = {}
): Promise<BackupSnapshot> {
  const [
    memberList,
    pendingList,
    staffList,
    inviteList,
    deviceList,
    violations,
    reports,
    audit_staff,
    unknown_logs,
    config,
    device_wifi,
    scopedAttRows,
    allAttRows
  ] = await Promise.all([
    dataStore.members.list({ limit: 5000 }),
    dataStore.pendingMembers.list({ limit: 2000 }),
    dataStore.staff.list(),
    dataStore.invites.list(),
    dataStore.devices.list(),
    dataStore.violations.list({ limit: LIST_COLLECTIONS.violations }),
    dataStore.reports.list({ limit: LIST_COLLECTIONS.reports }),
    dataStore.auditLogs.list({ limit: LIST_COLLECTIONS.audit_staff }),
    dataStore.unknownUidLogs.list({ limit: LIST_COLLECTIONS.unknown_logs }),
    dataStore.appConfig.get<StoredConfig>('config'),
    dataStore.appConfig.get<WifiConfig>('device_wifi'),
    dataStore.attendance.listByDateRange(attFrom || undefined, attTo || undefined),
    dataStore.attendance.listByDateRange()
  ]);

  const members: Record<string, Member> = {};
  const rfid_map: Record<string, RfidMapping> = {};
  for (const m of memberList) {
    members[m.nisn] = m;
    if (m.uid) rfid_map[m.uid] = { nisn: m.nisn };
  }

  const pending_members: Record<string, PendingMember> = {};
  for (const p of pendingList) pending_members[p.nisn] = p;

  const staff: Record<string, StaffRecord> = {};
  for (const s of staffList) {
    staff[s.username] = {
      fullName: s.fullName,
      role: s.role,
      active: s.active,
      passHash: s.passHash,
      tokenVersion: s.tokenVersion
    };
  }

  const invites: Record<string, RegistrationInvite> = {};
  for (const inv of inviteList) invites[inv.code] = inv;

  const devices: Record<string, DeviceInfo> = {};
  for (const { lastSeenMs: _ms, ...d } of deviceList) devices[d.deviceId] = d;

  const attendance: Record<string, Record<string, AttendanceRecord>> = {};
  for (const row of scopedAttRows) {
    const rec: AttendanceRecord = {
      date: row.date,
      nisn: row.nisn,
      name: row.name,
      kelas: row.kelas,
      status: row.status,
      checkIn: row.checkIn,
      checkOut: row.checkOut,
      lateMinutes: row.lateMinutes,
      method: row.method,
      notes: row.notes
    };
    const byDay = attendance[row.date] ?? {};
    byDay[row.nisn] = rec;
    attendance[row.date] = byDay;
  }

  // Single source of truth: attendance_user diturunkan langsung dari attendance_records
  const attendance_user: Record<string, AttendanceRecord[]> = {};
  const sortedDesc = [...allAttRows].sort((a, b) => b.date.localeCompare(a.date));
  for (const row of sortedDesc) {
    const list = attendance_user[row.nisn] ?? [];
    if (list.length < 90) {
      list.push({
        date: row.date,
        nisn: row.nisn,
        name: row.name,
        kelas: row.kelas,
        status: row.status,
        checkIn: row.checkIn,
        checkOut: row.checkOut,
        lateMinutes: row.lateMinutes,
        method: row.method,
        notes: row.notes
      });
      attendance_user[row.nisn] = list;
    }
  }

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
      attendanceDays: Object.keys(attendance).length,
      violations: data.violations.length,
      reports: data.reports.length
    },
    data
  };
}

function allPlainObjects(obj: Record<string, unknown>): boolean {
  return Object.values(obj).every(isPlainObject);
}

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
      if (!PASS_HASH_RE.test(String(s?.passHash || ''))) {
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
        if (!DATE_RE.test(date) || !isValidCalendarDate(date)) {
          push(`attendance["${date}"]: format tanggal salah.`);
        } else if (!isPlainObject(recs) || !allPlainObjects(recs)) {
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

export async function restoreSnapshotAtomic(
  store: DataStore,
  snap: BackupSnapshot,
  mode: BackupMode,
  options: { afterMembersHook?: (tx: DataStore) => Promise<void> } = {}
): Promise<{ counts: BackupCounts; affectedUids: string[] }> {
  const d = snap.data;

  // Bangun peta UID -> NISN dari rfid_map + members agar konsisten sebelum transaksi
  const uidByNisn = new Map<string, string>();
  if (isPlainObject(d.rfid_map)) {
    for (const [uid, v] of Object.entries(d.rfid_map)) {
      const cleanUid = uid.trim().toUpperCase();
      if (cleanUid && v?.nisn) uidByNisn.set(String(v.nisn), cleanUid);
    }
  }
  for (const [nisn, m] of Object.entries(d.members ?? {})) {
    const cleanUid = String(m.uid || '').trim().toUpperCase();
    if (cleanUid) uidByNisn.set(nisn, cleanUid);
  }

  const affectedUids = new Set<string>();

  const counts = await store.transaction(async (tx): Promise<BackupCounts> => {
    const existingMembers = await tx.members.list({ limit: 5000 });
    for (const m of existingMembers) {
      if (m.uid) affectedUids.add(m.uid);
    }

    if (mode === 'replace') {
      // Hapus dalam urutan aman terhadap Foreign Key (report_evidences -> reports -> ...)
      await tx.reportEvidences.deleteAll();
      await tx.reports.deleteAll();
      await tx.violations.deleteAll();
      await tx.attendance.deleteAll();
      await tx.pendingMembers.deleteAll();
      await tx.members.deleteAll();
      await tx.invites.deleteAll();
      await tx.staff.deleteAll();
      await tx.devices.deleteAll();
      await tx.unknownUidLogs.deleteAll();
      await tx.auditLogs.deleteAll();
      await tx.appConfig.delete('config');
      await tx.appConfig.delete('device_wifi');
    }

    // 1. members
    const memberEntries = Object.entries(d.members ?? {});
    for (const [nisn, m] of memberEntries) {
      const resolvedUid = uidByNisn.get(nisn) ?? (m.uid ? String(m.uid).trim().toUpperCase() : null);
      if (resolvedUid) affectedUids.add(resolvedUid);
      await tx.members.upsert({
        nisn,
        name: String(m.name),
        kelas: String(m.kelas ?? ''),
        type: m.type === 'guru' ? 'guru' : 'siswa',
        uid: resolvedUid || null,
        pinHash: m.pinHash ?? null,
        points: Number(m.points ?? 0),
        inviteCode: m.inviteCode ?? null,
        registeredAt: m.registeredAt ? wibFullToMs(m.registeredAt) : null
      });
    }

    if (options.afterMembersHook) {
      await options.afterMembersHook(tx);
    }

    // 2. pending_members
    for (const [nisn, p] of Object.entries(d.pending_members ?? {})) {
      await tx.pendingMembers.upsert({
        nisn,
        name: String(p.name),
        kelas: String(p.kelas ?? ''),
        type: p.type === 'guru' ? 'guru' : 'siswa',
        uid: p.uid ? String(p.uid).trim().toUpperCase() : null,
        pinHash: p.pinHash ?? null,
        points: Number(p.points ?? 0),
        inviteCode: p.inviteCode ?? null,
        registeredAt: p.registeredAt ? wibFullToMs(p.registeredAt) : null
      });
    }

    // 3. staff
    for (const [username, s] of Object.entries(d.staff ?? {})) {
      await tx.staff.upsert({
        username,
        fullName: String(s.fullName || username),
        role: s.role,
        active: s.active !== false,
        passHash: String(s.passHash),
        tokenVersion: Math.max(1, Number(s.tokenVersion ?? 1))
      });
    }

    // 4. invites
    for (const [code, inv] of Object.entries(d.invites ?? {})) {
      const now = Date.now();
      await tx.invites.upsert({
        code,
        kelas: String(inv.kelas ?? ''),
        quota: Math.max(0, Number(inv.quota ?? 0)),
        used: Math.max(0, Number(inv.used ?? 0)),
        active: inv.active !== false,
        createdAtMs: Number(inv.createdAtMs ?? now),
        expiresAt: Number(inv.expiresAt ?? now + 86_400_000),
        createdBy: String(inv.createdBy ?? 'Backup Restore')
      });
    }

    // 5. devices
    for (const [deviceId, dev] of Object.entries(d.devices ?? {})) {
      await tx.devices.upsertHeartbeat({
        deviceId,
        lastSeen: dev.lastSeen ? wibFullToMs(dev.lastSeen) : null,
        ip: dev.ip ?? null,
        bufferCount: Number(dev.bufferCount ?? 0),
        lastUid: dev.lastUid ?? null
      });
    }

    // 6. violations (urutkan dari yang terlama ke terbaru agar timestamp rapi)
    if (Array.isArray(d.violations)) {
      if (mode === 'merge') await tx.violations.deleteAll();
      for (const v of d.violations) {
        const vType = (VIOLATION_TYPES as readonly string[]).includes(String(v.type))
          ? v.type
          : 'violation';
        const vStatus = (VIOLATION_STATUSES as readonly string[]).includes(String(v.status))
          ? v.status
          : 'approved';
        const createdMs = wibFullToMs(v.createdAt);
        await tx.violations.create({
          id: String(v.id),
          type: vType,
          nisn: String(v.nisn),
          academicYear: resolveAcademicYear({ nowMs: createdMs }),
          name: String(v.name ?? ''),
          kelas: String(v.kelas ?? ''),
          ruleTitle: String(v.ruleTitle ?? ''),
          points: Number(v.points ?? 0),
          notes: String(v.notes ?? ''),
          status: vStatus,
          submittedBy: String(v.submittedBy ?? ''),
          reviewedBy: v.reviewedBy ?? '',
          reviewedAt: v.reviewedAt ? wibFullToMs(v.reviewedAt) : null,
          createdAt: createdMs
        });
      }
    }

    // 7. reports + report_evidences (parent sebelum child karena FK)
    if (Array.isArray(d.reports)) {
      if (mode === 'merge') {
        await tx.reportEvidences.deleteAll();
        await tx.reports.deleteAll();
      }
      for (const r of d.reports as ReportRecord[]) {
        const rRole = (USER_ROLES as readonly string[]).includes(String(r.reporterRole))
          ? r.reporterRole
          : 'user';
        const rStatus = (REPORT_STATUSES as readonly string[]).includes(String(r.status))
          ? r.status
          : 'pending';
        const evInputs: ReportEvidenceCreateInput[] = Array.isArray(r.evidences)
          ? r.evidences.map((ev, idx) => ({
              reportId: String(r.id),
              name: String(ev.name ?? 'bukti'),
              mimeType: String(ev.type ?? 'application/octet-stream'),
              url: String(ev.url ?? ''),
              driveId: ev.driveId ?? null,
              storageProvider: detectStorageProviderFromUrl(String(ev.url ?? '')),
              sortOrder: idx
            }))
          : [];
        await tx.reports.create({
          id: String(r.id),
          reporterId: String(r.reporterId ?? ''),
          reporterName: String(r.reporterName ?? ''),
          reporterRole: rRole,
          reportedNisn: r.reportedNisn ? String(r.reportedNisn) : null,
          reportedName: r.reportedName ?? null,
          reportedKelas: r.reportedKelas ?? null,
          chronology: String(r.chronology ?? ''),
          status: rStatus,
          reviewNote: r.reviewNote ?? null,
          reviewedBy: r.reviewedBy ?? null,
          reviewedAt: r.reviewedAt ? wibFullToMs(r.reviewedAt) : null,
          createdAt: wibFullToMs(r.createdAt),
          evidences: evInputs
        });
      }
    }

    // 8. audit_logs
    if (Array.isArray(d.audit_staff)) {
      if (mode === 'merge') await tx.auditLogs.deleteAll();
      for (const a of [...d.audit_staff].reverse()) {
        const role = (USER_ROLES as readonly string[]).includes(String(a.role)) ? a.role : 'root_admin';
        await tx.auditLogs.create({
          loggedAt: wibFullToMs(a.time),
          actor: String(a.actor ?? ''),
          role,
          action: String(a.action ?? ''),
          target: String(a.target ?? ''),
          detail: String(a.detail ?? '')
        });
      }
    }

    // 9. unknown_uid_logs
    if (Array.isArray(d.unknown_logs)) {
      if (mode === 'merge') await tx.unknownUidLogs.deleteAll();
      for (const u of [...d.unknown_logs].reverse()) {
        await tx.unknownUidLogs.create({
          uid: String(u.uid ?? ''),
          deviceId: String(u.deviceId ?? 'ESP32'),
          loggedAt: wibFullToMs(u.time)
        });
      }
    }

    // 10. config & device_wifi
    if (isPlainObject(d.config)) {
      await tx.appConfig.set('config', d.config);
    }
    if (isPlainObject(d.device_wifi)) {
      await tx.appConfig.set('device_wifi', d.device_wifi);
    }

    // 11. attendance_records (gabungkan data.attendance + data.attendance_user ke single source of truth)
    const mergedAtt = new Map<string, AttendanceRecord>();
    for (const [nisn, arr] of Object.entries(d.attendance_user ?? {})) {
      for (const rec of arr) {
        const recDate = String(rec.date || '');
        if (!isValidCalendarDate(recDate)) continue;
        mergedAtt.set(`${recDate}::${nisn}`, { ...rec, date: recDate, nisn });
      }
    }
    const attEntries = Object.entries(d.attendance ?? {});
    for (const [date, recs] of attEntries) {
      if (!isValidCalendarDate(date)) continue;
      for (const [nisn, rec] of Object.entries(recs)) {
        if (!NISN_RE.test(nisn)) continue;
        mergedAtt.set(`${date}::${nisn}`, { ...rec, date, nisn });
      }
    }

    for (const rec of mergedAtt.values()) {
      const status = (ATTENDANCE_STATUSES as readonly string[]).includes(String(rec.status))
        ? rec.status
        : 'HADIR';
      const method = (ATTENDANCE_METHODS as readonly string[]).includes(String(rec.method))
        ? rec.method
        : 'RFID';
      await tx.attendance.upsertTap({
        date: rec.date,
        nisn: rec.nisn,
        academicYear: resolveAcademicYear({ date: rec.date }),
        name: String(rec.name ?? ''),
        kelas: String(rec.kelas ?? ''),
        status,
        checkIn: rec.checkIn ?? '',
        checkOut: rec.checkOut ?? '',
        lateMinutes: Math.max(0, Number(rec.lateMinutes ?? 0)),
        method,
        notes: rec.notes ?? ''
      });
    }

    return {
      members: memberEntries.length,
      staff: Object.keys(d.staff ?? {}).length,
      attendanceDays: attEntries.length,
      violations: (d.violations ?? []).length,
      reports: (d.reports ?? []).length
    };
  });

  return { counts, affectedUids: [...affectedUids] };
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
      const attFrom = DATE_RE.test(fromRaw) && isValidCalendarDate(fromRaw) ? fromRaw : '';
      const attTo = DATE_RE.test(toRaw) && isValidCalendarDate(toRaw) ? toRaw : '';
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

    const { counts: restored, affectedUids } = await restoreSnapshotAtomic(dataStore, snapshot, mode);

    // Invalidasi cache HANYA setelah transaksi SQL berhasil commit
    await Promise.all([
      invalidateConfigCaches(),
      invalidateMemberCaches(affectedUids)
    ]);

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
