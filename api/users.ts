import {
  dataStore, hashSecret, genId, requireRole, getSanction, HttpError,
  sendError, handleError, methodNotAllowed, getBody, cleanStr, cleanInt, BODY_LIMITS,
  rateLimit, getClientIp, queryStr, isPlainObject, invalidateMemberCaches
} from './_core.js';
import { UniqueConstraintError, wibFullToMs } from './_db.js';
import type {
  ApiRequest,
  ApiResponse,
  BulkImportSkipped,
  MemberType,
  PublicInviteInfo,
  PublicMember,
  PublicPendingMember,
  RegistrationInvite
} from '../types/index.js';
import type { MemberCreateInput } from '../types/database.js';

const REGISTER_WINDOW_SEC = 15 * 60;
// Default 50/15 menit per IP agar 1 kelas (36+ siswa) di WiFi NAT sekolah bisa mendaftar serentak.
const REGISTER_MAX_PER_IP = Number(process.env.RL_REGISTER_IP_MAX || 50);
const MAX_IMPORT_ROWS = 2000;

const cleanNisn = (v: unknown): string => cleanStr(v, 18).replace(/\s/g, '');
const cleanUid = (v: unknown): string => cleanStr(v, 32).toUpperCase();
const cleanKelas = (v: unknown): string => cleanStr(v, 20).toUpperCase();

export default async function handler(req: ApiRequest, res: ApiResponse): Promise<unknown> {
  try {
    const inviteQuery = queryStr(req.query?.invite);
    if (req.method === 'GET' && inviteQuery) {
      const code = cleanStr(inviteQuery, 32).toUpperCase();
      const inv = await dataStore.invites.getByCode(code);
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
        const me = await dataStore.members.getByNisn(sess.id);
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

      const [memList, pendList, invList] = await Promise.all([
        dataStore.members.list({ limit: 5000 }),
        dataStore.pendingMembers.list({ limit: 2000 }),
        dataStore.invites.list()
      ]);

      const members: PublicMember[] = memList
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

      const pending: PublicPendingMember[] = pendList.map(({ pinHash: _pinHash, ...p }) => p);
      const invites = [...invList].sort((a, b) => b.createdAtMs - a.createdAtMs);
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
      if (!code) {
        return sendError(res, 403, 'INVITE_INVALID', 'Link pendaftaran tidak valid atau sudah ditutup.');
      }

      const pinHash = hashSecret(pin);
      const nowMs = Date.now();

      await dataStore.transaction(async (tx) => {
        const [existsMember, existsPending] = await Promise.all([
          tx.members.getByNisn(nisn),
          tx.pendingMembers.getByNisn(nisn)
        ]);
        if (existsMember) throw new HttpError(409, 'CONFLICT', 'NISN ini sudah terdaftar aktif di sistem.');
        if (existsPending) {
          throw new HttpError(409, 'CONFLICT', 'NISN ini sudah mendaftar dan menunggu verifikasi.');
        }

        const consumed = await tx.invites.consumeQuotaAtomically(code, nowMs);
        if (!consumed) {
          const inv = await tx.invites.getByCode(code);
          if (!inv || !inv.active) {
            throw new HttpError(403, 'INVITE_INVALID', 'Link pendaftaran tidak valid atau sudah ditutup.');
          }
          if (nowMs > Number(inv.expiresAt)) {
            throw new HttpError(403, 'INVITE_EXPIRED', 'Masa aktif link pendaftaran telah berakhir.');
          }
          throw new HttpError(403, 'INVITE_FULL', 'Kuota pendaftaran kelas ini sudah penuh.');
        }

        try {
          await tx.pendingMembers.create({
            nisn,
            name,
            kelas: consumed.kelas,
            type: 'siswa',
            uid: null,
            pinHash,
            points: 0,
            inviteCode: code,
            registeredAt: nowMs
          });
        } catch (err) {
          if (err instanceof UniqueConstraintError) {
            throw new HttpError(409, 'CONFLICT', 'NISN ini sudah mendaftar dan menunggu verifikasi.');
          }
          throw err;
        }
      });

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
      const nowMs = Date.now();
      const inv: RegistrationInvite = await dataStore.invites.create({
        code,
        kelas,
        quota,
        used: 0,
        active: true,
        createdAtMs: nowMs,
        expiresAt: nowMs + hours * 3600 * 1000,
        createdBy: sess.fullName
      });
      return res.status(200).json({ ok: true, invite: inv });
    }

    if (action === 'revoke_invite') {
      const code = cleanStr(body.code, 32).toUpperCase();
      if (code) {
        await dataStore.invites.update(code, { active: false });
      }
      return res.status(200).json({ ok: true });
    }

    if (action === 'approve_pending') {
      const nisn = cleanNisn(body.nisn);
      if (!nisn || !/^\d{1,18}$/.test(nisn)) {
        return sendError(res, 404, 'NOT_FOUND', 'Data antrean tidak ditemukan');
      }
      const approvedUid = await dataStore.transaction(async (tx) => {
        const pend = await tx.pendingMembers.getByNisn(nisn);
        if (!pend) throw new HttpError(404, 'NOT_FOUND', 'Data antrean tidak ditemukan');
        await tx.members.upsert({
          nisn: pend.nisn,
          name: pend.name,
          kelas: pend.kelas,
          type: pend.type,
          uid: pend.uid || null,
          pinHash: pend.pinHash || null,
          points: pend.points,
          inviteCode: pend.inviteCode || null,
          registeredAt: pend.registeredAt ? wibFullToMs(pend.registeredAt) : null
        });
        await tx.pendingMembers.delete(nisn);
        return pend.uid;
      });
      await invalidateMemberCaches([approvedUid]);
      return res.status(200).json({ ok: true });
    }

    if (action === 'approve_all_pending') {
      const { count, uids } = await dataStore.transaction(async (tx) => {
        const pendList = await tx.pendingMembers.list({ limit: 2000 });
        const total = pendList.length;
        const affectedUids: string[] = [];
        if (total > 0) {
          const batch: MemberCreateInput[] = pendList.map((p) => {
            if (p.uid) affectedUids.push(p.uid);
            return {
              nisn: p.nisn,
              name: p.name,
              kelas: p.kelas,
              type: p.type,
              uid: p.uid || null,
              pinHash: p.pinHash || null,
              points: p.points,
              inviteCode: p.inviteCode || null,
              registeredAt: p.registeredAt ? wibFullToMs(p.registeredAt) : null
            };
          });
          await tx.members.bulkImport(batch);
          await tx.pendingMembers.deleteAll();
        }
        return { count: total, uids: affectedUids };
      });
      if (count > 0) await invalidateMemberCaches(uids);
      return res.status(200).json({ ok: true, count });
    }

    if (action === 'reject_pending') {
      const nisn = cleanNisn(body.nisn);
      if (nisn && /^\d{1,18}$/.test(nisn)) await dataStore.pendingMembers.delete(nisn);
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

      const staleUid = await dataStore.transaction(async (tx) => {
        if (uid) {
          const dup = await tx.members.getByUid(uid);
          if (dup && String(dup.nisn) !== nisn) {
            throw new HttpError(
              409,
              'UID_CONFLICT',
              `UID ${uid} sudah terdaftar pada ${dup.name} (NISN: ${dup.nisn}).`
            );
          }
        }

        const existing = await tx.members.getByNisn(nisn);
        const oldUid = existing?.uid || '';
        const pinHash = pin ? hashSecret(pin) : (existing?.pinHash || hashSecret(nisn.slice(-6)));

        try {
          await tx.members.upsert({
            nisn,
            name,
            kelas,
            type,
            uid: uid || null,
            pinHash,
            points: Number(existing?.points || 0),
            inviteCode: existing?.inviteCode ?? null,
            registeredAt: existing?.registeredAt ? wibFullToMs(existing.registeredAt) : null
          });
        } catch (err) {
          if (err instanceof UniqueConstraintError) {
            throw new HttpError(409, 'UID_CONFLICT', `UID ${uid} sudah terdaftar pada siswa lain.`);
          }
          throw err;
        }
        return oldUid;
      });

      await invalidateMemberCaches([staleUid, uid]);
      return res.status(200).json({ ok: true });
    }

    if (action === 'bulk_import') {
      const rows = Array.isArray(body.rows) ? body.rows.slice(0, MAX_IMPORT_ROWS) : [];

      const { imported, skipped, touchedUids } = await dataStore.transaction(async (tx) => {
        const allMembers = await tx.members.list({ limit: 5000 });
        const byNisn = new Map(allMembers.map((m) => [String(m.nisn), m]));
        const uidOwner = new Map<string, string>();
        for (const m of allMembers) {
          if (m.uid) uidOwner.set(m.uid, String(m.nisn));
        }

        const toImport: MemberCreateInput[] = [];
        const skippedRows: BulkImportSkipped[] = [];
        const uidsToInvalidate: string[] = [];
        let importedCount = 0;

        // scrypt cost ringan (N=1024) saat bulk import agar 1000+ baris tidak timeout,
        // lalu auto-upgrade ke N=16384 secara transparan saat siswa login pertama kali.
        for (const r of rows) {
          if (!isPlainObject(r)) continue;
          const nisn = cleanNisn(r.nisn);
          const name = cleanStr(r.name, 80);
          if (!nisn || !name || !/^\d{1,18}$/.test(nisn)) {
            skippedRows.push({ nisn, reason: 'Data tidak valid' });
            continue;
          }
          const uid = cleanUid(r.uid);
          if (uid && uidOwner.has(uid) && uidOwner.get(uid) !== nisn) {
            skippedRows.push({ nisn, reason: `UID ${uid} dipakai NISN ${uidOwner.get(uid)}` });
            continue;
          }
          const existing = byNisn.get(nisn) ?? null;
          const pinRaw = cleanStr(r.pin, 6);
          const pin = /^\d{4,6}$/.test(pinRaw) ? pinRaw : '';
          if (existing?.uid && existing.uid !== uid) {
            uidsToInvalidate.push(existing.uid);
            uidOwner.delete(existing.uid);
          }

          toImport.push({
            nisn,
            name,
            kelas: cleanKelas(r.kelas),
            type: r.type === 'guru' ? 'guru' : 'siswa',
            uid: uid || null,
            pinHash: pin ? hashSecret(pin, 1024) : (existing?.pinHash || hashSecret(nisn.slice(-6), 1024)),
            points: Number(existing?.points || 0),
            inviteCode: existing?.inviteCode ?? null,
            registeredAt: existing?.registeredAt ? wibFullToMs(existing.registeredAt) : null
          });

          if (uid) {
            uidOwner.set(uid, nisn);
            uidsToInvalidate.push(uid);
          }
          importedCount++;
        }

        if (toImport.length > 0) {
          await tx.members.bulkImport(toImport);
        }

        return { imported: importedCount, skipped: skippedRows, touchedUids: uidsToInvalidate };
      });

      if (imported > 0) await invalidateMemberCaches(touchedUids);
      return res.status(200).json({ ok: true, imported, skipped });
    }

    if (action === 'delete') {
      const nisn = cleanNisn(body.nisn);
      if (!nisn) return sendError(res, 400, 'VALIDATION_ERROR', 'NISN wajib diisi.');
      const deletedUid = await dataStore.transaction(async (tx) => {
        const existing = await tx.members.getByNisn(nisn);
        if (existing) await tx.members.delete(nisn);
        return existing?.uid || '';
      });
      await invalidateMemberCaches([deletedUid]);
      return res.status(200).json({ ok: true });
    }

    return sendError(res, 400, 'UNKNOWN_ACTION', 'Action tidak valid');
  } catch (err: unknown) {
    return handleError(res, err);
  }
}
