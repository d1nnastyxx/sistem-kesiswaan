import * as React from 'react';
import { Award, Check, Loader2, RotateCcw, Search, X } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow
} from '@/components/ui/table';
import { EmptyState, ErrorState, TableSkeleton } from '@/components/feedback/FeedbackStates';
import { ConfirmDialog } from '@/components/shared/ConfirmDialog';
import { ViolationStatusBadge } from '@/components/shared/StatusBadge';
import {
  useAddRewardMutation,
  useExportYearArchiveMutation,
  useResetYearPointsMutation,
  useReviewViolationMutation,
  useStaffUsersQuery,
  useStaffViolationsQuery
} from '@/hooks/use-api-queries';
import { downloadJsonFile } from '@/lib/utils';
import { rewardSubmitSchema } from '@/schemas';
import type { YearArchive } from '@shared/violations';

interface ViolationsTabProps {
  isAdmin: boolean;
}

export function ViolationsTab({ isAdmin }: ViolationsTabProps) {
  const violationsQuery = useStaffViolationsQuery();
  const usersQuery = useStaffUsersQuery();
  const addRewardMutation = useAddRewardMutation();
  const reviewMutation = useReviewViolationMutation();
  const exportArchiveMutation = useExportYearArchiveMutation();
  const resetYearMutation = useResetYearPointsMutation();

  const members = usersQuery.data?.members ?? [];
  const rewards = violationsQuery.data?.rewards ?? [];
  const violations = violationsQuery.data?.violations ?? [];

  const [selectedNisn, setSelectedNisn] = React.useState('');
  const [selectedRewardId, setSelectedRewardId] = React.useState('');
  const [rewardNotes, setRewardNotes] = React.useState('');
  const [searchQuery, setSearchQuery] = React.useState('');

  // Reset year 2-step flow: Step 1 -> download archive -> Step 2 -> confirm reset
  const [resetStep1Open, setResetStep1Open] = React.useState(false);
  const [pendingArchive, setPendingArchive] = React.useState<YearArchive | null>(null);

  React.useEffect(() => {
    if (!selectedNisn && members[0]) setSelectedNisn(members[0].nisn);
  }, [members, selectedNisn]);

  React.useEffect(() => {
    if (!selectedRewardId && rewards[0]) setSelectedRewardId(rewards[0].id);
  }, [rewards, selectedRewardId]);

  const filteredViolations = React.useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return violations;
    return violations.filter(
      (v) =>
        v.name.toLowerCase().includes(q) ||
        v.kelas.toLowerCase().includes(q) ||
        v.ruleTitle.toLowerCase().includes(q) ||
        v.status.toLowerCase().includes(q)
    );
  }, [violations, searchQuery]);

  const handleRewardSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = rewardSubmitSchema.safeParse({
      nisn: selectedNisn,
      rewardId: selectedRewardId,
      notes: rewardNotes
    });
    if (!parsed.success) {
      toast.error(parsed.error.issues[0]?.message || 'Lengkapi data penghargaan.');
      return;
    }
    try {
      const res = await addRewardMutation.mutateAsync(parsed.data);
      if ('offlineQueued' in res) {
        toast.info(res.message);
      } else {
        toast.success(`Penghargaan dicatat! Poin siswa kini menjadi ${res.nextPoints} pt.`);
      }
      setRewardNotes('');
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Gagal mencatat penghargaan.');
    }
  };

  const handleReview = async (id: string, decision: 'approved' | 'rejected') => {
    try {
      await reviewMutation.mutateAsync({ id, decision });
      toast.success(
        decision === 'approved'
          ? 'Pelanggaran disetujui (ACC) & poin siswa diperbarui.'
          : 'Pengajuan pelanggaran ditolak.'
      );
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Gagal memproses persetujuan.');
    }
  };

  const handleStartArchiveDownload = async () => {
    const archive = await exportArchiveMutation.mutateAsync();
    const datePart = String(archive.createdAt || '').slice(0, 10) || 'export';
    downloadJsonFile(archive, `arsip-tahun-ajaran-${datePart}.json`);
    toast.success('Arsip JSON tahun ajaran berhasil diunduh.');
    setPendingArchive(archive);
  };

  const handleConfirmFinalReset = async () => {
    if (!pendingArchive) return;
    const res = await resetYearMutation.mutateAsync(pendingArchive.archiveId);
    toast.success(`Arsip tersimpan & berhasil reset poin ${res.resetCount} anggota ke 0.`);
    setPendingArchive(null);
  };

  return (
    <div className="space-y-4">
      {isAdmin && (
        <Card>
          <CardHeader>
            <div className="flex items-center gap-2">
              <Award className="h-5 w-5 text-emerald-600 dark:text-emerald-400" />
              <div>
                <CardTitle>Beri Penghargaan (Pengurangan Poin)</CardTitle>
                <CardDescription>
                  Kategori Pembinaan (N01–N03) khusus untuk siswa dengan total poin di atas 75.
                </CardDescription>
              </div>
            </div>
          </CardHeader>
          <CardContent>
            <form onSubmit={(e) => void handleRewardSubmit(e)} className="grid gap-3 md:grid-cols-12">
              <div className="space-y-1.5 md:col-span-4">
                <Label htmlFor="rw-student">Siswa</Label>
                <select
                  id="rw-student"
                  value={selectedNisn}
                  onChange={(e) => setSelectedNisn(e.target.value)}
                  className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  required
                >
                  {members.length === 0 && <option value="">Belum ada siswa</option>}
                  {members.map((m) => (
                    <option key={m.nisn} value={m.nisn}>
                      {m.name} ({m.kelas || '-'} • {m.points} pt)
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1.5 md:col-span-4">
                <Label htmlFor="rw-type">Jenis Penghargaan</Label>
                <select
                  id="rw-type"
                  value={selectedRewardId}
                  onChange={(e) => setSelectedRewardId(e.target.value)}
                  className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  required
                >
                  {rewards.map((r) => (
                    <option key={r.id} value={r.id}>
                      [{r.group}] {r.title} (-{r.points} pt)
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1.5 md:col-span-2">
                <Label htmlFor="rw-notes">Catatan (opsional)</Label>
                <Input
                  id="rw-notes"
                  value={rewardNotes}
                  onChange={(e) => setRewardNotes(e.target.value)}
                  placeholder="Keterangan..."
                />
              </div>

              <div className="flex items-end md:col-span-2">
                <Button
                  type="submit"
                  className="w-full"
                  disabled={addRewardMutation.isPending || members.length === 0}
                >
                  {addRewardMutation.isPending && <Loader2 className="h-4 w-4 animate-spin" />}
                  Kurangi Poin
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader className="gap-3">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <CardTitle>Riwayat Pelanggaran &amp; Persetujuan Waka</CardTitle>
              <CardDescription>
                {isAdmin
                  ? 'Tinjau pengajuan pelanggaran dari Tim Tatib atau reset poin saat kenaikan kelas.'
                  : 'Mode baca — Kepala Sekolah (Viewer).'}
              </CardDescription>
            </div>
            {isAdmin && (
              <Button
                type="button"
                variant="destructive"
                size="sm"
                onClick={() => setResetStep1Open(true)}
              >
                <RotateCcw className="h-4 w-4" />
                Reset Poin Kenaikan Kelas
              </Button>
            )}
          </div>
          <div className="relative max-w-sm">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              placeholder="Cari siswa, kelas, pelanggaran..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="pl-8"
            />
          </div>
        </CardHeader>

        <CardContent>
          {violationsQuery.isLoading ? (
            <TableSkeleton rows={5} cols={6} />
          ) : violationsQuery.isError ? (
            <ErrorState
              message={violationsQuery.error.message}
              onRetry={() => void violationsQuery.refetch()}
            />
          ) : filteredViolations.length === 0 ? (
            <EmptyState
              title="Belum ada catatan pelanggaran"
              description="Riwayat pelanggaran dan penghargaan siswa akan muncul di sini."
            />
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Waktu</TableHead>
                  <TableHead>Siswa</TableHead>
                  <TableHead>Keterangan</TableHead>
                  <TableHead>Poin</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="text-right">Aksi</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filteredViolations.map((v) => (
                  <TableRow key={v.id}>
                    <TableCell className="whitespace-nowrap font-mono text-xs text-muted-foreground">
                      {v.createdAt}
                    </TableCell>
                    <TableCell>
                      <div className="font-medium">{v.name}</div>
                      <div className="text-xs text-muted-foreground">{v.kelas || '-'}</div>
                    </TableCell>
                    <TableCell>
                      <div>{v.ruleTitle}</div>
                      {v.notes && <div className="text-xs text-muted-foreground">{v.notes}</div>}
                    </TableCell>
                    <TableCell>
                      <span
                        className={
                          v.points > 0
                            ? 'font-mono font-semibold text-red-600 dark:text-red-400'
                            : 'font-mono font-semibold text-emerald-600 dark:text-emerald-400'
                        }
                      >
                        {v.points > 0 ? `+${v.points}` : v.points}
                      </span>
                    </TableCell>
                    <TableCell>
                      <ViolationStatusBadge status={v.status} />
                    </TableCell>
                    <TableCell className="text-right">
                      {isAdmin && v.status === 'pending' ? (
                        <div className="inline-flex items-center gap-1.5">
                          <Button
                            type="button"
                            size="sm"
                            disabled={reviewMutation.isPending}
                            onClick={() => void handleReview(v.id, 'approved')}
                          >
                            <Check className="h-3.5 w-3.5" />
                            ACC
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            variant="destructive"
                            disabled={reviewMutation.isPending}
                            onClick={() => void handleReview(v.id, 'rejected')}
                          >
                            <X className="h-3.5 w-3.5" />
                            Tolak
                          </Button>
                        </div>
                      ) : (
                        <span className="text-xs text-muted-foreground">
                          {v.reviewedBy || '-'}
                        </span>
                      )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      {/* Step 1: Mandatory JSON archive download before reset */}
      <ConfirmDialog
        open={resetStep1Open}
        onOpenChange={setResetStep1Open}
        risk="warning"
        title="Unduh Arsip Tahun Ajaran Terlebih Dahulu"
        description={
          'Sebelum mereset seluruh poin siswa ke 0, sistem WAJIB mengunduh arsip JSON tahun ajaran sebagai bukti cadangan.\n\nJika proses pengarsipan gagal, reset poin tidak akan dijalankan.'
        }
        confirmLabel="Unduh Arsip JSON & Lanjutkan"
        onConfirm={handleStartArchiveDownload}
      />

      {/* Step 2: Final reset confirmation using the issued archiveId ticket */}
      <ConfirmDialog
        open={Boolean(pendingArchive)}
        onOpenChange={(open) => {
          if (!open) setPendingArchive(null);
        }}
        risk="danger"
        title="Konfirmasi Final Reset Poin Kenaikan Kelas"
        description={
          pendingArchive
            ? `Arsip tahun ajaran telah berhasil diunduh (${pendingArchive.members.length} anggota, ${pendingArchive.violations.length} catatan pelanggaran).\n\nLanjutkan mereset seluruh poin siswa menjadi 0 sekarang?`
            : ''
        }
        confirmLabel="Ya, Reset Poin ke 0"
        onConfirm={handleConfirmFinalReset}
      />
    </div>
  );
}
