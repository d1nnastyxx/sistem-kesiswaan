import {
  dataStore, getWibNow, genId, requireRole, getConfig, MAX_POINTS, SCHOOL_NAME, runIdempotent,
  HttpError, sendError, handleError, methodNotAllowed, getBody, cleanStr, cleanInt, BODY_LIMITS,
  writeAudit, queryStr
} from './_core.js';
import { monotonicNowMs, resolveAcademicYear } from './_db.js';
import type {
  ApiErrorResponse,
  ApiRequest,
  ApiResponse,
  IdempotentResult,
  RewardRule,
  ViolationRecord,
  ViolationRule,
  YearArchive,
  YearArchiveTicket
} from '../types/index.js';

export const OFFICIAL_RULES: readonly ViolationRule[] = [
  // A. SIKAP PERILAKU (33)
  { id: 'A01', category: 'Sikap Perilaku', title: 'Tidak membawa buku sesuai jadwal', points: 10 },
  { id: 'A02', category: 'Sikap Perilaku', title: 'Membuat kegaduhan di kelas atau di sekolah', points: 10 },
  { id: 'A03', category: 'Sikap Perilaku', title: 'Mencoret-coret / mengotori dinding, pintu, meja, kursi, pagar', points: 10 },
  { id: 'A04', category: 'Sikap Perilaku', title: 'Membawa atau bermain kartu remi / domino di sekolah', points: 10 },
  { id: 'A05', category: 'Sikap Perilaku', title: 'Memarkir sepeda/motor tidak pada tempatnya', points: 10 },
  { id: 'A06', category: 'Sikap Perilaku', title: 'Bermain bola di koridor dan di dalam kelas', points: 10 },
  { id: 'A07', category: 'Sikap Perilaku', title: 'Menyontek', points: 10 },
  { id: 'A08', category: 'Sikap Perilaku', title: 'Melindungi teman yang bersalah', points: 15 },
  { id: 'A09', category: 'Sikap Perilaku', title: 'Menghidupkan handphone waktu KBM', points: 20 },
  { id: 'A10', category: 'Sikap Perilaku', title: 'Berpacaran di sekolah', points: 20 },
  { id: 'A11', category: 'Sikap Perilaku', title: 'Berperilaku jorok atau asusila di dalam maupun di luar sekolah', points: 20 },
  { id: 'A12', category: 'Sikap Perilaku', title: 'Merayakan ulang tahun berlebihan', points: 20 },
  { id: 'A13', category: 'Sikap Perilaku', title: 'Menyalahgunakan uang SPP atau uang sekolah', points: 25 },
  { id: 'A14', category: 'Sikap Perilaku', title: 'Membawa atau membunyikan petasan', points: 30 },
  { id: 'A15', category: 'Sikap Perilaku', title: 'Membuat surat izin palsu', points: 40 },
  { id: 'A16', category: 'Sikap Perilaku', title: 'Meloncat jendela dan pagar sekolah', points: 40 },
  { id: 'A17', category: 'Sikap Perilaku', title: 'Merusak sarana dan prasarana sekolah', points: 40 },
  { id: 'A18', category: 'Sikap Perilaku', title: 'Bertindak tidak sopan / melecehkan Kepala Sekolah, guru, karyawan', points: 50 },
  { id: 'A19', category: 'Sikap Perilaku', title: 'Mengancam / mengintimidasi teman sekelas / teman sekolah', points: 75 },
  { id: 'A20', category: 'Sikap Perilaku', title: 'Mengancam / mengintimidasi Kepala Sekolah, guru, karyawan', points: 100 },
  { id: 'A21', category: 'Sikap Perilaku', title: 'Membawa / merokok saat masih mengenakan seragam sekolah', points: 100 },
  { id: 'A22', category: 'Sikap Perilaku', title: 'Berjudi dalam bentuk apapun di sekolah (Tingkat I)', points: 100 },
  { id: 'A23', category: 'Sikap Perilaku', title: 'Berjudi dalam bentuk apapun di sekolah (Berulang / Berat)', points: 150 },
  { id: 'A24', category: 'Sikap Perilaku', title: 'Membawa senjata tajam / senjata api di sekolah', points: 150 },
  { id: 'A25', category: 'Sikap Perilaku', title: 'Mengikuti aliran/geng terlarang, komunitas LGBT, radikalisme', points: 150 },
  { id: 'A26', category: 'Sikap Perilaku', title: 'Perkelahian / tawuran di sekolah maupun di luar sekolah', points: 150 },
  { id: 'A27', category: 'Sikap Perilaku', title: 'Membawa, menggunakan, atau mengedarkan miras dan narkoba', points: 250 },
  { id: 'A28', category: 'Sikap Perilaku', title: 'Membawa/membuat media pornografi atau pornoaksi', points: 250 },
  { id: 'A29', category: 'Sikap Perilaku', title: 'Mencuri di sekolah dan di luar sekolah', points: 200 },
  { id: 'A30', category: 'Sikap Perilaku', title: 'Memalsukan stempel, edaran, atau tanda tangan sekolah/guru', points: 250 },
  { id: 'A31', category: 'Sikap Perilaku', title: 'Terlibat tindakan kriminal / mencemarkan nama baik sekolah', points: 250 },
  { id: 'A32', category: 'Sikap Perilaku', title: 'Terbukti hamil atau menghamili', points: 250 },
  { id: 'A33', category: 'Sikap Perilaku', title: 'Terbukti menikah', points: 250 },

  // B. KERAJINAN (17)
  { id: 'B01', category: 'Kerajinan', title: 'Datang terlambat', points: 10 },
  { id: 'B02', category: 'Kerajinan', title: 'Tidak mengikuti pelajaran tanpa izin', points: 10 },
  { id: 'B03', category: 'Kerajinan', title: 'Meninggalkan kelas tanpa izin', points: 10 },
  { id: 'B04', category: 'Kerajinan', title: 'Di kantin saat jam pelajaran', points: 10 },
  { id: 'B05', category: 'Kerajinan', title: 'Tidak mengikuti dan melaksanakan piket 7K', points: 10 },
  { id: 'B06', category: 'Kerajinan', title: 'Tidur di kelas saat pelajaran berlangsung', points: 10 },
  { id: 'B07', category: 'Kerajinan', title: 'Tidak membawa buku yang berkaitan dengan pelajaran', points: 10 },
  { id: 'B08', category: 'Kerajinan', title: 'Pulang sebelum waktunya tanpa izin dari sekolah', points: 20 },
  { id: 'B09', category: 'Kerajinan', title: 'Tidak masuk sekolah tanpa keterangan (Alfa)', points: 20 },
  { id: 'B10', category: 'Kerajinan', title: 'Tidak mengikuti upacara', points: 20 },
  { id: 'B11', category: 'Kerajinan', title: 'Tidak mengikuti kegiatan sekolah', points: 20 },
  { id: 'B12', category: 'Kerajinan', title: 'Tidak mengikuti kegiatan ekstrakurikuler', points: 20 },
  { id: 'B13', category: 'Kerajinan', title: 'Ijin 2 (dua) hari', points: 20 },
  { id: 'B14', category: 'Kerajinan', title: 'Ijin 3 (tiga) hari', points: 30 },
  { id: 'B15', category: 'Kerajinan', title: 'Ijin 4 (empat) hari', points: 40 },
  { id: 'B16', category: 'Kerajinan', title: 'Ijin 5 (lima) hari', points: 50 },
  { id: 'B17', category: 'Kerajinan', title: 'Ijin diatas 5 (lima) hari', points: 100 },

  // C. KERAPIAN (13)
  { id: 'C01', category: 'Kerapian', title: 'Tidak berseragam sesuai ketentuan', points: 10 },
  { id: 'C02', category: 'Kerapian', title: 'Tidak memasukkan baju', points: 10 },
  { id: 'C03', category: 'Kerapian', title: 'Melipat lengan baju / baju tidak dikancingkan', points: 10 },
  { id: 'C04', category: 'Kerapian', title: 'Seragam yang dicoret-coret', points: 10 },
  { id: 'C05', category: 'Kerapian', title: 'Celana atau rok bawah tidak dikelim', points: 10 },
  { id: 'C06', category: 'Kerapian', title: 'Celana atau rok sobek', points: 10 },
  { id: 'C07', category: 'Kerapian', title: 'Tidak memakai kaos kaki', points: 10 },
  { id: 'C08', category: 'Kerapian', title: 'Kaos kaki tidak sesuai ketentuan (Senin-Kamis putih, Jumat hitam)', points: 10 },
  { id: 'C09', category: 'Kerapian', title: 'Tidak memakai ikat pinggang', points: 10 },
  { id: 'C10', category: 'Kerapian', title: 'Ikat pinggang tidak sesuai ketentuan (hitam)', points: 10 },
  { id: 'C11', category: 'Kerapian', title: 'Seragam atribut tidak lengkap', points: 10 },
  { id: 'C12', category: 'Kerapian', title: 'Tidak memakai sepatu hitam (selain olahraga)', points: 10 },
  { id: 'C13', category: 'Kerapian', title: 'Berambut panjang terurai (peserta didik putri)', points: 10 }
] as const;

export const OFFICIAL_REWARDS: readonly RewardRule[] = [
  { id: 'P01', group: 'Prestasi', title: 'Kejuaraan / Kompetisi Tingkat Nasional', points: 100, minPoints: 0 },
  { id: 'P02', group: 'Prestasi', title: 'Kejuaraan / Kompetisi Tingkat Provinsi', points: 75, minPoints: 0 },
  { id: 'P03', group: 'Prestasi', title: 'Kejuaraan / Kompetisi Tingkat Kota/Kabupaten', points: 50, minPoints: 0 },
  { id: 'P04', group: 'Prestasi', title: 'Kejuaraan / Kompetisi Tingkat Kecamatan', points: 25, minPoints: 0 },
  { id: 'P05', group: 'Prestasi', title: 'Mengikuti lomba sebagai peserta (tidak juara)', points: 15, minPoints: 0 },
  { id: 'P06', group: 'Prestasi', title: 'Mengikuti pelatihan LDKMS', points: 10, minPoints: 0 },
  { id: 'P07', group: 'Prestasi', title: 'Diangkat menjadi Ketua OSIS', points: 25, minPoints: 0 },
  { id: 'P08', group: 'Prestasi', title: 'Diangkat menjadi Pengurus OSIS', points: 20, minPoints: 0 },
  { id: 'N01', group: 'Pembinaan (>75 pt)', title: 'Tidak pernah alpa (khusus poin > 75)', points: 25, minPoints: 76 },
  { id: 'N02', group: 'Pembinaan (>75 pt)', title: 'Tidak pernah terlambat 1 bulan berturut-turut (khusus poin > 75)', points: 15, minPoints: 76 },
  { id: 'N03', group: 'Pembinaan (>75 pt)', title: 'Menunjukkan catatan pelajaran lengkap tepat waktu (khusus poin > 75)', points: 30, minPoints: 76 }
] as const;

const ARCHIVE_TICKET_TTL_MS = 30 * 60 * 1000;

type SubmitViolationOutcome = { ok: true; violation: ViolationRecord } | ApiErrorResponse;
type AddRewardOutcome = { ok: true; nextPoints: number } | ApiErrorResponse;

export default async function handler(req: ApiRequest, res: ApiResponse): Promise<unknown> {
  try {
    if (req.method === 'GET') {
      if (queryStr(req.query?.export) === 'archive') {
        const sess = await requireRole(req, res, ['super_admin']);
        if (!sess) return;
        const [membersList, violations] = await Promise.all([
          dataStore.members.list({ limit: 5000 }),
          dataStore.violations.list({ limit: 1000 })
        ]);
        const archiveId = genId(12);
        const now = getWibNow();
        const archive: YearArchive = {
          schema: 'kesiswaan-smada/year-archive',
          version: 1,
          archiveId,
          schoolName: SCHOOL_NAME,
          createdAt: now.full,
          createdBy: `${sess.fullName} (${sess.id})`,
          members: membersList.map(({ pinHash: _pinHash, ...m }) => ({
            ...m,
            nisn: String(m.nisn),
            points: Number(m.points || 0)
          })),
          violations
        };
        const ticket: YearArchiveTicket = {
          by: sess.id,
          createdAt: now.full,
          members: archive.members.length
        };
        await dataStore.appConfig.set<YearArchiveTicket>(
          `year_archive_ticket:${archiveId}`,
          ticket,
          Date.now() + ARCHIVE_TICKET_TTL_MS
        );
        await writeAudit(
          sess,
          'EXPORT_YEAR_ARCHIVE',
          archiveId,
          `${archive.members.length} anggota, ${violations.length} catatan`
        );
        res.setHeader('Content-Disposition', `attachment; filename=arsip-tahun-ajaran-${now.date}.json`);
        return res.status(200).json(archive);
      }

      const sess = await requireRole(req, res, ['super_admin', 'tatib', 'viewer', 'user']);
      if (!sess) return;

      const config = await getConfig();

      if (sess.role === 'user') {
        const mine = await dataStore.violations.list({
          nisn: sess.id,
          status: 'approved',
          limit: 500
        });
        return res.status(200).json({ violations: mine, sanctions: config.sanctions, maxPoints: MAX_POINTS });
      }

      const violations = await dataStore.violations.list({ limit: 500 });
      return res.status(200).json({
        rules: OFFICIAL_RULES,
        rewards: OFFICIAL_REWARDS,
        violations,
        sanctions: config.sanctions,
        maxPoints: MAX_POINTS
      });
    }

    if (req.method !== 'POST') return methodNotAllowed(res);
    const body = getBody(req, BODY_LIMITS.small);
    const action = cleanStr(body.action, 30);

    // 1. AJUKAN / CATAT PELANGGARAN
    if (action === 'submit') {
      const sess = await requireRole(req, res, ['super_admin', 'tatib']);
      if (!sess) return;

      const out = await runIdempotent<SubmitViolationOutcome>(
        body.txId,
        async (): Promise<IdempotentResult<SubmitViolationOutcome>> => {
          const nisn = cleanStr(body.nisn, 18);
          const ruleTitle = cleanStr(body.ruleTitle, 200);
          const points = cleanInt(body.points, 1, MAX_POINTS, 10);
          const notes = cleanStr(body.notes, 300, { multiline: true });

          if (!nisn || !ruleTitle) {
            return {
              status: 400,
              body: { ok: false, code: 'VALIDATION_ERROR', error: 'Siswa dan pelanggaran wajib diisi' }
            };
          }
          if (!/^\d{1,18}$/.test(nisn)) {
            return { status: 404, body: { ok: false, code: 'NOT_FOUND', error: 'Siswa tidak ditemukan' } };
          }

          return dataStore.transaction(async (tx) => {
            const member = await tx.members.getByNisn(nisn);
            if (!member) {
              return { status: 404, body: { ok: false, code: 'NOT_FOUND', error: 'Siswa tidak ditemukan' } };
            }

            const autoApprove = sess.role === 'super_admin' || sess.role === 'root_admin';
            const nowMs = monotonicNowMs();
            const entry = await tx.violations.create({
              id: genId(8),
              type: 'violation',
              nisn,
              academicYear: resolveAcademicYear({ nowMs }),
              name: member.name,
              kelas: member.kelas || '',
              ruleTitle,
              points,
              notes,
              status: autoApprove ? 'approved' : 'pending',
              submittedBy: sess.fullName,
              reviewedBy: autoApprove ? sess.fullName : '',
              reviewedAt: autoApprove ? nowMs : null,
              createdAt: nowMs
            });

            if (autoApprove) {
              await tx.members.adjustPointsAtomically(nisn, points, MAX_POINTS);
            }
            return { status: 200, body: { ok: true, violation: entry } };
          });
        }
      );
      return res.status(out.status).json(out.body);
    }

    // 2. BERI PENGHARGAAN / PENGURANGAN POIN (KHUSUS SUPER ADMIN)
    if (action === 'add_reward') {
      const sess = await requireRole(req, res, ['super_admin']);
      if (!sess) return;

      const out = await runIdempotent<AddRewardOutcome>(
        body.txId,
        async (): Promise<IdempotentResult<AddRewardOutcome>> => {
          const nisn = cleanStr(body.nisn, 18);
          const rewardId = cleanStr(body.rewardId, 10);
          const notes = cleanStr(body.notes, 200, { multiline: true });
          const reward = OFFICIAL_REWARDS.find(r => r.id === rewardId);
          if (!reward) {
            return {
              status: 400,
              body: { ok: false, code: 'VALIDATION_ERROR', error: 'Jenis penghargaan tidak valid' }
            };
          }
          if (!nisn || !/^\d{1,18}$/.test(nisn)) {
            return { status: 404, body: { ok: false, code: 'NOT_FOUND', error: 'Siswa tidak ditemukan' } };
          }

          return dataStore.transaction(async (tx) => {
            const member = await tx.members.getByNisn(nisn);
            if (!member) {
              return { status: 404, body: { ok: false, code: 'NOT_FOUND', error: 'Siswa tidak ditemukan' } };
            }

            const currentPts = Number(member.points || 0);
            if (reward.minPoints > 0 && currentPts < reward.minPoints) {
              return {
                status: 400,
                body: {
                  ok: false,
                  code: 'REWARD_NOT_ELIGIBLE',
                  error: `Pengurangan ini hanya untuk siswa dengan poin di atas 75 (poin saat ini: ${currentPts}).`
                }
              };
            }

            const nowMs = monotonicNowMs();
            const nextPoints =
              (await tx.members.adjustPointsAtomically(nisn, -reward.points, MAX_POINTS)) ?? 0;

            await tx.violations.create({
              id: genId(8),
              type: 'reward',
              nisn,
              academicYear: resolveAcademicYear({ nowMs }),
              name: member.name,
              kelas: member.kelas || '',
              ruleTitle: `[PENGHARGAAN] ${reward.title}`,
              points: -reward.points,
              notes,
              status: 'approved',
              submittedBy: sess.fullName,
              reviewedBy: sess.fullName,
              reviewedAt: nowMs,
              createdAt: nowMs
            });

            return { status: 200, body: { ok: true, nextPoints } };
          });
        }
      );
      return res.status(out.status).json(out.body);
    }

    // 3. ACC / TOLAK PENGAJUAN TATIB (ATOMIK DALAM TRANSAKSI SQL)
    if (action === 'review') {
      const sess = await requireRole(req, res, ['super_admin']);
      if (!sess) return;

      const id = cleanStr(body.id, 40);
      const decision: 'approved' | 'rejected' = body.decision === 'approved' ? 'approved' : 'rejected';
      if (!id) return sendError(res, 404, 'NOT_FOUND', 'Data tidak ditemukan');

      await dataStore.transaction(async (tx) => {
        const resReview = await tx.violations.reviewAtomically(
          id,
          decision,
          sess.fullName,
          monotonicNowMs(),
          MAX_POINTS
        );
        if (!resReview.updated) {
          const exists = await tx.violations.getById(id);
          if (!exists) throw new HttpError(404, 'NOT_FOUND', 'Data tidak ditemukan');
          throw new HttpError(409, 'ALREADY_REVIEWED', 'Sudah ditinjau sebelumnya');
        }
      });

      return res.status(200).json({ ok: true });
    }

    // 4. RESET POIN KENAIKAN KELAS (wajib arsip JSON diunduh lebih dulu)
    if (action === 'reset_year') {
      const sess = await requireRole(req, res, ['super_admin']);
      if (!sess) return;

      const archiveId = cleanStr(body.archiveId, 40);
      if (!archiveId) {
        return sendError(
          res,
          412,
          'ARCHIVE_REQUIRED',
          'Unduh arsip tahun ajaran terlebih dahulu (GET /api/violations?export=archive).'
        );
      }

      const resetCount = await dataStore.transaction(async (tx) => {
        const ticket = await tx.appConfig.get<YearArchiveTicket>(`year_archive_ticket:${archiveId}`);
        if (!ticket) {
          throw new HttpError(
            412,
            'ARCHIVE_REQUIRED',
            'Unduh arsip tahun ajaran terlebih dahulu (GET /api/violations?export=archive).'
          );
        }
        const count = await tx.members.resetAllPoints();
        await tx.appConfig.delete(`year_archive_ticket:${archiveId}`);
        return count;
      });

      await writeAudit(sess, 'RESET_YEAR_POINTS', archiveId, `${resetCount} anggota direset ke 0`);
      return res.status(200).json({ ok: true, resetCount, archiveId });
    }

    return sendError(res, 400, 'UNKNOWN_ACTION', 'Action tidak valid');
  } catch (err: unknown) {
    return handleError(res, err);
  }
}
