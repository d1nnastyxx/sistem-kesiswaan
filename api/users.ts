import {
  db, hashSecret, genId, getWibNow, requireRole, getSanction,
  sendError, handleError, methodNotAllowed, getBody, cleanStr, cleanInt, BODY_LIMITS,
  rateLimit, getClientIp, queryStr, isPlainObject
} from './_core.js';
import type {
  ApiRequest,
  ApiResponse,
  BulkImportSkipped,
  Member,
  MemberType,
  PendingMember,
  PublicInviteInfo,
  PublicMember,
  PublicPendingMember,
  RegistrationInvite,
  RfidMapping
} from '../types/index.js';

const REGISTER_WINDOW_SEC = 15 * 60;
const REGISTER_MAX_PER_IP = Number(process.env.RL_REGISTER_IP_MAX || 5);
const MAX_IMPORT_ROWS = 2000;

const cleanNisn = (v: unknown): string => cleanStr(v, 18).replace(/\s/g, '');
// Harus identik dengan normalisasi UID di attendance.ts (trim + uppercase)
const cleanUid = (v: unknown): string => cleanStr(v, 32).toUpperCase();
const cleanKelas = (v: unknown): string => cleanStr(v, 20).toUpperCase();

export default async function handler(req: ApiRequest, res: ApiResponse): Promise<unknown> {
  try {
    const inviteQuery = queryStr(req.query?.invite);
    if (req.method === 'GET' && inviteQuery) {
      const code = cleanStr(inviteQuery, 32).toUpperCase();
      const inv = await db.getItem<RegistrationInvite>('invites', code);
      if (!inv || !inv.active) {
        return sendError(res, 404, 'NOT_FOUND', 'Link pendaftaran tidak valid atau sudah dicabut.');
      }
      if (Date.now() > Number(inv.expiresAt)) {
        return sendError(res, 410, 'GONE', 'Masa aktif link pendaftaran sudah habis.');
      }
      if (Number(inv.used || 0) >= Number(inv.quota || 0)) {
        return sendError(res, 410, 'GONE', 'Kuota pendaftaran kelas ini sudah penuh.');
      }
      const info: PublicInviteInfo = {
        code: inv.code,
        kelas: inv.kelas,
        remaining: inv.quota - inv.used,
        expiresAt: inv.expiresAt
      };
      return res.status(200).json(info);
    }

    if (req.method === 'GET') {
      const sess = await requireRole(req, res, ['super_admin', 'tatib', 'viewer', 'user']);
      if (!sess) return;

      if (sess.role === 'user') {
        const me = await db.getItem<Member>('members', sess.id);
        if (!me) return sendError(res, 404, 'NOT_FOUND', 'Profil tidak ditemukan');
        const pts = Number(me.points || 0);
        const profile: PublicMember = {
          nisn: String(me.nisn),
          name: me.name,
          kelas: me.kelas,
          type: me.type,
          uid: me.uid,
          points: pts,
          sanction: getSanction(pts)
        };
        return res.status(200).json({ me: profile });
      }

      const [memMap, pendMap, invMap] = await Promise.all([
        db.getAll<Member>('members'),
        db.getAll<PendingMember>('pending_members'),
        db.getAll<RegistrationInvite>('invites')
      ]);

      const members: PublicMember[] = Object.values(memMap)
        .map((m): PublicMember => {
          const pts = Number(m.points || 0);
          return {
            nisn: String(m.nisn),
            name: m.name,
            kelas: m.kelas || '',
            type: m.type || 'siswa',
            uid: m.uid || '',
            points: pts,
            sanction: getSanction(pts)
          };
        })
        .sort((a, b) => `${a.kelas}${a.name}`.localeCompare(`${b.kelas}${b.name}`));

      const pending: PublicPendingMember[] = Object.values(pendMap).map(({ pinHash: _pinHash, ...p }) => p);
      const invites = Object.values(invMap).sort((a, b) => b.createdAtMs - a.createdAtMs);
      return res.status(200).json({ members, pending, invites });
    }

    if (req.method !== 'POST') return methodNotAllowed(res);
    const body = getBody(req, BODY_LIMITS.medium);
    const action = cleanStr(body.action || 'save', 40);

    if (action === 'self_register') {
      const rl = await rateLimit(`register:ip:${getClientIp(req)}`, REGISTER_MAX_PER_IP, REGISTER_WINDOW_SEC);
      if (!rl.allowed) {
        res.setHeader('Retry-After', String(REGISTER_WINDOW_SEC));
        return sendError(
          res,
          429,
          'RATE_LIMITED',
          'Terlalu banyak percobaan pendaftaran. Coba lagi dalam 15 menit.'
        );
      }

      const code = cleanStr(body.code, 32).toUpperCase();
      const nisn = cleanNisn(body.nisn);
      const name = cleanStr(body.name, 80);
      const pin = cleanStr(body.pin, 6);

      if (!/^\d{10}$/.test(nisn)) {
        return sendError(res, 400, 'VALIDATION_ERROR', 'NISN harus tepat 10 digit angka.');
      }
      if (name.length < 3) {
        return sendError(res, 400, 'VALIDATION_ERROR', 'Nama lengkap minimal 3 karakter.');
      }
      if (!/^\d{4,6}$/.test(pin)) {
        return sendError(res, 400, 'VALIDATION_ERROR', 'PIN harus berupa 4 sampai 6 digit angka.');
      }

      const inv = code ? await db.getItem<RegistrationInvite>('invites', code) : null;
      if (!inv || !inv.active) {
        return sendError(res, 403, 'INVITE_INVALID', 'Link pendaftaran tidak valid atau sudah ditutup.');
      }
      if (Date.now() > Number(inv.expiresAt)) {
        return sendError(res, 403, 'INVITE_EXPIRED', 'Masa aktif link pendaftaran telah berakhir.');
      }
      if (Number(inv.used || 0) >= Number(inv.quota || 0)) {
        return sendError(res, 403, 'INVITE_FULL', 'Kuota pendaftaran kelas ini sudah penuh.');
      }

      const [existsMember, existsPending] = await Promise.all([
        db.getItem<Member>('members', nisn),
        db.getItem<PendingMember>('pending_members', nisn)
      ]);
      if (existsMember) return sendError(res, 409, 'CONFLICT', 'NISN ini sudah terdaftar aktif di sistem.');
      if (existsPending) {
        return sendError(res, 409, 'CONFLICT', 'NISN ini sudah mendaftar dan menunggu verifikasi.');
      }

      const record: PendingMember = {
        nisn,
        name,
        kelas: inv.kelas,
        type: 'siswa',
        uid: '',
        pinHash: hashSecret(pin),
        points: 0,
        inviteCode: code,
        registeredAt: getWibNow().full
      };

      await Promise.all([
        db.setItem<PendingMember>('pending_members', nisn, record),
        db.setItem<RegistrationInvite>('invites', code, { ...inv, used: Number(inv.used || 0) + 1 })
      ]);
      return res.status(200).json({
        ok: true,
        message: 'Pendaftaran berhasil! Tunggu verifikasi Waka Kesiswaan/Tatib.'
      });
    }

    const sess = await requireRole(req, res, ['super_admin', 'tatib']);
    if (!sess) return;

    if (action === 'create_invite') {
      const kelas = cleanKelas(body.kelas);
      const quota = cleanInt(body.quota, 1, 100, 36);
      const hours = cleanInt(body.hours, 1, 168, 24);
      if (!kelas) return sendError(res, 400, 'VALIDATION_ERROR', 'Nama kelas wajib diisi.');
      const code = `${kelas.replace(/[^A-Z0-9]/g, '').slice(0, 5)}-${genId(2).toUpperCase()}`;
      const inv: RegistrationInvite = {
        code,
        kelas,
        quota,
        used: 0,
        active: true,
        createdAtMs: Date.now(),
        expiresAt: Date.now() + hours * 3600 * 1000,
        createdBy: sess.fullName
      };
      await db.setItem<RegistrationInvite>('invites', code, inv);
      return res.status(200).json({ ok: true, invite: inv });
    }

    if (action === 'revoke_invite') {
      const code = cleanStr(body.code, 32).toUpperCase();
      const inv = code ? await db.getItem<RegistrationInvite>('invites', code) : null;
      if (inv) await db.setItem<RegistrationInvite>('invites', code, { ...inv, active: false });
      return res.status(200).json({ ok: true });
    }

    if (action === 'approve_pending') {
      const nisn = cleanNisn(body.nisn);
      const pend = nisn ? await db.getItem<PendingMember>('pending_members', nisn) : null;
      if (!pend) return sendError(res, 404, 'NOT_FOUND', 'Data antrean tidak ditemukan');
      await Promise.all([
        db.setItem<Member>('members', nisn, { ...pend, nisn }),
        db.delItem('pending_members', nisn)
      ]);
      return res.status(200).json({ ok: true });
    }

    if (action === 'approve_all_pending') {
      const pendMap = await db.getAll<PendingMember>('pending_members');
      const count = Object.keys(pendMap).length;
      if (count > 0) {
        const batch: Record<string, Member> = {};
        for (const [nisn, p] of Object.entries(pendMap)) {
          batch[nisn] = { ...p, nisn };
        }
        await db.setItems<Member>('members', batch);
        await db.del('pending_members');
      }
      return res.status(200).json({ ok: true, count });
    }

    if (action === 'reject_pending') {
      const nisn = cleanNisn(body.nisn);
      if (nisn) await db.delItem('pending_members', nisn);
      return res.status(200).json({ ok: true });
    }

    if (action === 'save') {
      const nisn = cleanNisn(body.nisn);
      const name = cleanStr(body.name, 80);
      const kelas = cleanKelas(body.kelas);
      const type: MemberType = body.type === 'guru' ? 'guru' : 'siswa';
      const uid = cleanUid(body.uid);
      const pin = cleanStr(body.pin, 6);

      if (!nisn || !name) {
        return sendError(res, 400, 'VALIDATION_ERROR', 'NISN/NIP dan Nama wajib diisi.');
      }
      if (!/^\d{1,18}$/.test(nisn)) {
        return sendError(res, 400, 'VALIDATION_ERROR', 'NISN/NIP hanya boleh berisi angka.');
      }
      if (pin && !/^\d{4,6}$/.test(pin)) {
        return sendError(res, 400, 'VALIDATION_ERROR', 'PIN harus berupa 4 sampai 6 digit angka.');
      }

      if (uid) {
        const allMembers = await db.getAll<Member>('members');
        const dup = Object.values(allMembers).find(m => m.uid === uid && String(m.nisn) !== nisn);
        if (dup) {
          return sendError(
            res,
            409,
            'UID_CONFLICT',
            `UID ${uid} sudah terdaftar pada ${dup.name} (NISN: ${dup.nisn}).`
          );
        }
      }

      const existing = await db.getItem<Member>('members', nisn);
      if (existing?.uid && existing.uid !== uid) await db.delItem('rfid_map', existing.uid);

      const record: Member = {
        ...(existing ?? {}),
        nisn,
        name,
        kelas,
        type,
        uid,
        pinHash: pin ? hashSecret(pin) : (existing?.pinHash || hashSecret(nisn.slice(-6))),
        points: Number(existing?.points || 0)
      };
      const tasks: Array<Promise<unknown>> = [db.setItem<Member>('members', nisn, record)];
      // Simpan sebagai objek { nisn } agar Upstash Redis tidak menghapus angka 0 di depan
      if (uid) tasks.push(db.setItem<RfidMapping>('rfid_map', uid, { nisn }));
      await Promise.all(tasks);
      return res.status(200).json({ ok: true });
    }

    if (action === 'bulk_import') {
      const rows = Array.isArray(body.rows) ? body.rows.slice(0, MAX_IMPORT_ROWS) : [];
      const allMembers = await db.getAll<Member>('members');
      const uidOwner = new Map<string, string>();
      for (const m of Object.values(allMembers)) {
        if (m.uid) uidOwner.set(m.uid, String(m.nisn));
      }

      const memberBatch: Record<string, Member> = {};
      const rfidBatch: Record<string, RfidMapping> = {};
      const staleUids: string[] = [];
      const skipped: BulkImportSkipped[] = [];
      let imported = 0;

      for (const r of rows) {
        if (!isPlainObject(r)) continue;
        const nisn = cleanNisn(r.nisn);
        const name = cleanStr(r.name, 80);
        if (!nisn || !name || !/^\d{1,18}$/.test(nisn)) {
          skipped.push({ nisn, reason: 'Data tidak valid' });
          continue;
        }
        const uid = cleanUid(r.uid);
        if (uid && uidOwner.has(uid) && uidOwner.get(uid) !== nisn) {
          skipped.push({ nisn, reason: `UID ${uid} dipakai NISN ${uidOwner.get(uid)}` });
          continue;
        }
        const existing = allMembers[nisn] ?? null;
        const pinRaw = cleanStr(r.pin, 6);
        const pin = /^\d{4,6}$/.test(pinRaw) ? pinRaw : '';
        if (existing?.uid && existing.uid !== uid) {
          staleUids.push(existing.uid);
          uidOwner.delete(existing.uid);
        }
        memberBatch[nisn] = {
          ...(existing ?? {}),
          nisn,
          name,
          kelas: cleanKelas(r.kelas),
          type: r.type === 'guru' ? 'guru' : 'siswa',
          uid,
          pinHash: pin ? hashSecret(pin) : (existing?.pinHash || hashSecret(nisn.slice(-6))),
          points: Number(existing?.points || 0)
        };
        if (uid) {
          rfidBatch[uid] = { nisn };
          uidOwner.set(uid, nisn);
        }
        imported++;
      }
      if (imported > 0) {
        await Promise.all(staleUids.filter(u => !rfidBatch[u]).map(u => db.delItem('rfid_map', u)));
        await db.setItems<Member>('members', memberBatch);
        if (Object.keys(rfidBatch).length > 0) await db.setItems<RfidMapping>('rfid_map', rfidBatch);
      }
      return res.status(200).json({ ok: true, imported, skipped });
    }

    if (action === 'delete') {
      const nisn = cleanNisn(body.nisn);
      if (!nisn) return sendError(res, 400, 'VALIDATION_ERROR', 'NISN wajib diisi.');
      const existing = await db.getItem<Member>('members', nisn);
      if (existing?.uid) await db.delItem('rfid_map', existing.uid);
      await db.delItem('members', nisn);
      return res.status(200).json({ ok: true });
    }

    return sendError(res, 400, 'UNKNOWN_ACTION', 'Action tidak valid');
  } catch (err: unknown) {
    return handleError(res, err);
  }
}
