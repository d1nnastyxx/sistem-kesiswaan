import {
  db, hashSecret, genId, getWibNow, getSession, requireRole, getConfig,
  sendError, handleError, methodNotAllowed, getBody, cleanStr, cleanInt, BODY_LIMITS,
  rateLimit, resetRateLimit, getClientIp, safeEqual, getAdminPass, verifyCallerPassword,
  writeAudit, headerStr
} from './_core.js';
import type {
  ApiRequest,
  ApiResponse,
  AuditLog,
  AuthUser,
  Member,
  StaffRecord,
  StaffRole,
  StaffSummary,
  StoredConfig
} from '../types/index.js';

const LOGIN_WINDOW_SEC = 15 * 60;
const LOGIN_MAX_PER_USER = Number(process.env.RL_LOGIN_USER_MAX || 10);
const LOGIN_MAX_PER_IP = Number(process.env.RL_LOGIN_IP_MAX || 10);
const STAFF_ROLES: readonly StaffRole[] = ['super_admin', 'tatib', 'viewer'];

function isStaffRole(role: string): role is StaffRole {
  return (STAFF_ROLES as readonly string[]).includes(role);
}

export default async function handler(req: ApiRequest, res: ApiResponse): Promise<unknown> {
  try {
    if (req.method === 'GET') {
      const sess = await getSession(req);
      if (!sess) return sendError(res, 401, 'UNAUTHORIZED', 'Belum login');
      const config = await getConfig();
      let staff: StaffSummary[] = [];
      let auditLogs: AuditLog[] = [];

      if (sess.role === 'root_admin' || sess.role === 'super_admin') {
        const [map, logs] = await Promise.all([
          db.getAll<StaffRecord>('staff'),
          db.getLogs<AuditLog>('audit_staff', 50)
        ]);
        staff = Object.entries(map)
          .map(([username, u]): StaffSummary => ({
            username,
            fullName: u.fullName,
            role: u.role,
            active: u.active !== false
          }))
          .sort((a, b) => a.username.localeCompare(b.username));
        auditLogs = logs;
      }

      return res.status(200).json({ user: sess, config, staff, auditLogs });
    }

    if (req.method !== 'POST') return methodNotAllowed(res);
    const body = getBody(req, BODY_LIMITS.small);
    const action = cleanStr(body.action || 'login', 40);

    if (action === 'login') {
      const identifier = cleanStr(body.identifier, 64);
      const secret = typeof body.secret === 'string' ? body.secret.slice(0, 200) : '';
      if (!identifier || !secret) {
        return sendError(res, 400, 'VALIDATION_ERROR', 'ID dan Password/PIN wajib diisi');
      }

      // Rate limit: maks percobaan gagal per username & per IP dalam 15 menit
      const ip = getClientIp(req);
      const userKey = `login:user:${identifier.toLowerCase()}`;
      const ipKey = `login:ip:${ip}`;
      const [userRl, ipRl] = await Promise.all([
        rateLimit(userKey, LOGIN_MAX_PER_USER, LOGIN_WINDOW_SEC, { consume: false }),
        rateLimit(ipKey, LOGIN_MAX_PER_IP, LOGIN_WINDOW_SEC, { consume: false })
      ]);
      if (!userRl.allowed || !ipRl.allowed) {
        res.setHeader('Retry-After', String(LOGIN_WINDOW_SEC));
        return sendError(
          res,
          429,
          'RATE_LIMITED',
          'Terlalu banyak percobaan login. Coba lagi dalam 15 menit.'
        );
      }

      let userObj: AuthUser | null = null;
      if (identifier.toLowerCase() === 'admin' && safeEqual(secret, getAdminPass())) {
        userObj = { id: 'admin', fullName: 'Root Admin (Induk)', role: 'root_admin' };
      }
      if (!userObj) {
        const st = await db.getItem<StaffRecord>('staff', identifier.toLowerCase());
        if (st && st.active !== false && safeEqual(st.passHash, hashSecret(secret))) {
          userObj = { id: identifier.toLowerCase(), fullName: st.fullName, role: st.role };
        }
      }
      if (!userObj && /^\d{1,18}$/.test(identifier)) {
        const m = await db.getItem<Member>('members', identifier);
        if (m && safeEqual(m.pinHash, hashSecret(secret))) {
          userObj = {
            id: String(m.nisn),
            fullName: m.name,
            kelas: m.kelas || '',
            type: m.type || 'siswa',
            role: 'user'
          };
        }
      }

      if (!userObj) {
        await Promise.all([
          rateLimit(userKey, LOGIN_MAX_PER_USER, LOGIN_WINDOW_SEC),
          rateLimit(ipKey, LOGIN_MAX_PER_IP, LOGIN_WINDOW_SEC)
        ]);
        return sendError(res, 401, 'INVALID_CREDENTIALS', 'Username/NISN atau Password/PIN salah');
      }

      await resetRateLimit(userKey);
      const token = genId(24);
      await db.set<AuthUser>(`sess:${token}`, userObj, 86400);
      return res.status(200).json({ token, user: userObj });
    }

    if (action === 'logout') {
      const token = headerStr(req.headers['x-auth-token']);
      if (token && token.length <= 128) await db.del(`sess:${token}`);
      return res.status(200).json({ ok: true });
    }

    if (['save_staff', 'reset_staff_password', 'toggle_staff', 'delete_staff'].includes(action)) {
      const sess = await requireRole(req, res, ['super_admin']);
      if (!sess) return;
      if (!(await verifyCallerPassword(sess, body.confirmPassword))) {
        return sendError(res, 403, 'PASSWORD_CONFIRM_FAILED', 'Konfirmasi password Anda salah.');
      }

      const username = cleanStr(body.username, 40).toLowerCase().replace(/[^a-z0-9._-]/g, '');
      if (!username || username === 'admin') {
        return sendError(res, 400, 'VALIDATION_ERROR', 'Username tidak valid');
      }
      const existing = await db.getItem<StaffRecord>('staff', username);

      if (action === 'save_staff') {
        const fullName = cleanStr(body.fullName, 80);
        const roleRaw = cleanStr(body.role || 'tatib', 20);
        const password = typeof body.password === 'string' ? body.password.slice(0, 200) : '';
        if (!fullName || !isStaffRole(roleRaw)) {
          return sendError(res, 400, 'VALIDATION_ERROR', 'Data staff tidak valid');
        }
        const role: StaffRole = roleRaw;
        if (sess.role !== 'root_admin' && (role === 'super_admin' || existing?.role === 'super_admin')) {
          return sendError(res, 403, 'ROOT_ONLY', 'Hanya Root Admin yang dapat mengelola akun Super Admin.');
        }
        if (!existing && password.length < 4) {
          return sendError(res, 400, 'VALIDATION_ERROR', 'Password minimal 4 karakter');
        }
        if (password && password.length < 4) {
          return sendError(res, 400, 'VALIDATION_ERROR', 'Password minimal 4 karakter');
        }

        const record: StaffRecord = {
          fullName,
          role,
          active: existing ? existing.active !== false : true,
          passHash: password ? hashSecret(password) : existing!.passHash
        };
        await db.setItem<StaffRecord>('staff', username, record);
        await writeAudit(sess, existing ? 'EDIT_STAFF' : 'CREATE_STAFF', username, `Role: ${role}`);
        return res.status(200).json({ ok: true });
      }

      if (!existing) return sendError(res, 404, 'NOT_FOUND', 'Akun staff tidak ditemukan');
      if (sess.role !== 'root_admin' && existing.role === 'super_admin') {
        return sendError(res, 403, 'ROOT_ONLY', 'Hanya Root Admin yang dapat mengubah akun Super Admin.');
      }

      if (action === 'reset_staff_password') {
        const newPassword = typeof body.newPassword === 'string' ? body.newPassword.slice(0, 200) : '';
        if (newPassword.length < 4) {
          return sendError(res, 400, 'VALIDATION_ERROR', 'Password baru minimal 4 karakter');
        }
        await db.setItem<StaffRecord>('staff', username, { ...existing, passHash: hashSecret(newPassword) });
        await writeAudit(sess, 'RESET_PASSWORD', username, `Role: ${existing.role}`);
      } else if (action === 'toggle_staff') {
        const nextActive = !(existing.active !== false);
        await db.setItem<StaffRecord>('staff', username, { ...existing, active: nextActive });
        await writeAudit(sess, nextActive ? 'ENABLE_STAFF' : 'DISABLE_STAFF', username, `Role: ${existing.role}`);
      } else if (action === 'delete_staff') {
        await db.delItem('staff', username);
        await writeAudit(sess, 'DELETE_STAFF', username, `Role: ${existing.role}`);
      }
      return res.status(200).json({ ok: true });
    }

    if (action === 'save_config') {
      const sess = await requireRole(req, res, ['super_admin']);
      if (!sess) return;
      const cur = await getConfig();
      const hhmm = (v: unknown, fb: string): string =>
        typeof v === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(v) ? v : fb;
      const next: StoredConfig = {
        lateLimit: hhmm(body.lateLimit, cur.lateLimit),
        checkoutStart: hhmm(body.checkoutStart, cur.checkoutStart),
        duplicateGapMin: cleanInt(body.duplicateGapMin, 0, 120, cur.duplicateGapMin),
        latePoints: cleanInt(body.latePoints, 0, 100, cur.latePoints),
        maxReportsPerDay: cleanInt(body.maxReportsPerDay, 0, 50, cur.maxReportsPerDay)
      };
      await db.set<StoredConfig>('config', next);
      await writeAudit(sess, 'SAVE_CONFIG', 'config', JSON.stringify(next));
      return res.status(200).json({ ok: true, config: { ...cur, ...next } });
    }

    if (action === 'clear_critical_log') {
      const sess = await requireRole(req, res, ['root_admin']);
      if (!sess) return;
      if (!(await verifyCallerPassword(sess, body.confirmPassword))) {
        return sendError(res, 403, 'PASSWORD_CONFIRM_FAILED', 'Konfirmasi password Root Admin salah.');
      }
      const target = cleanStr(body.target, 30);
      const date = cleanStr(body.date || getWibNow().date, 10);
      if (target === 'attendance') {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
          return sendError(res, 400, 'VALIDATION_ERROR', 'Format tanggal salah');
        }
        await db.del(`att:${date}`);
        await writeAudit(sess, 'CLEAR_LOG', `att:${date}`, 'Hapus log absensi harian');
      } else if (target === 'violations') {
        await db.del('violations');
        await writeAudit(sess, 'CLEAR_LOG', 'violations', 'Hapus seluruh log pelanggaran');
      } else if (target === 'reports') {
        await db.del('reports');
        await writeAudit(sess, 'CLEAR_LOG', 'reports', 'Hapus seluruh log laporan rahasia');
      } else if (target === 'audit_staff') {
        await db.del('audit_staff');
        await writeAudit(sess, 'CLEAR_LOG', 'audit_staff', 'Audit log dibersihkan oleh Root Admin');
      } else {
        return sendError(res, 400, 'VALIDATION_ERROR', 'Target log tidak valid');
      }
      return res.status(200).json({ ok: true });
    }

    return sendError(res, 400, 'UNKNOWN_ACTION', 'Action tidak dikenal');
  } catch (err: unknown) {
    return handleError(res, err);
  }
}
