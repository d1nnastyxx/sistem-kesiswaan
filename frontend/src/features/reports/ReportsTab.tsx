import * as React from 'react';
import { Check, Download, ExternalLink, Eye, FileText, Loader2, ShieldCheck, X } from 'lucide-react';
import { toast } from 'sonner';
import type { Evidence, ReportRecord } from '@shared/reports';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from '@/components/ui/dialog';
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
import { ReportStatusBadge } from '@/components/shared/StatusBadge';
import { useAdminReportsQuery, useVerifyReportMutation } from '@/hooks/use-api-queries';
import { verifyReportSchema } from '@/schemas';

export function ReportsTab() {
  const reportsQuery = useAdminReportsQuery();
  const verifyMutation = useVerifyReportMutation();
  const reports = reportsQuery.data?.reports ?? [];

  const [previewEvidence, setPreviewEvidence] = React.useState<Evidence | null>(null);
  const [validatingReport, setValidatingReport] = React.useState<ReportRecord | null>(null);
  const [rejectingReport, setRejectingReport] = React.useState<ReportRecord | null>(null);

  const [pointsInput, setPointsInput] = React.useState('20');
  const [ruleTitleInput, setRuleTitleInput] = React.useState('');
  const [reviewNoteInput, setReviewNoteInput] = React.useState('');
  const [verifyError, setVerifyError] = React.useState('');

  const openValidateDialog = (report: ReportRecord) => {
    setValidatingReport(report);
    setPointsInput('20');
    setRuleTitleInput('');
    setReviewNoteInput('');
    setVerifyError('');
  };

  const handleValidateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!validatingReport) return;
    setVerifyError('');

    const parsed = verifyReportSchema.safeParse({
      points: pointsInput,
      ruleTitle: ruleTitleInput,
      reviewNote: reviewNoteInput
    });
    if (!parsed.success) {
      setVerifyError(parsed.error.issues[0]?.message || 'Input poin tidak valid.');
      return;
    }

    try {
      await verifyMutation.mutateAsync({
        id: validatingReport.id,
        decision: 'valid',
        points: parsed.data.points,
        ruleTitle: parsed.data.ruleTitle || undefined,
        reviewNote: parsed.data.reviewNote || undefined
      });
      toast.success('Laporan divalidasi sebagai valid & poin diterapkan.');
      setValidatingReport(null);
    } catch (err: unknown) {
      setVerifyError(err instanceof Error ? err.message : 'Gagal memvalidasi laporan.');
    }
  };

  const handleRejectConfirm = async () => {
    if (!rejectingReport) return;
    await verifyMutation.mutateAsync({
      id: rejectingReport.id,
      decision: 'rejected',
      points: 0
    });
    toast.success('Laporan ditolak.');
  };

  const renderMediaViewer = (ev: Evidence) => {
    const mime = String(ev.type || '').toLowerCase();
    const isImage = mime.startsWith('image/') || ev.url.startsWith('data:image/');
    const isVideo = mime.startsWith('video/') || ev.url.startsWith('data:video/');
    const isAudio = mime.startsWith('audio/') || ev.url.startsWith('data:audio/');

    if (isImage) {
      return (
        <img
          src={ev.url}
          alt={ev.name}
          className="mx-auto max-h-[60vh] w-auto rounded-lg border border-border object-contain"
        />
      );
    }
    if (isVideo) {
      return (
        <video
          src={ev.url}
          controls
          className="mx-auto max-h-[60vh] w-full rounded-lg border border-border bg-black"
        />
      );
    }
    if (isAudio) {
      return <audio src={ev.url} controls className="w-full" />;
    }
    return (
      <div className="flex flex-col items-center gap-2 rounded-lg border border-dashed border-border p-6 text-center text-sm text-muted-foreground">
        <FileText className="h-8 w-8" />
        <p>Pratinjau langsung tidak tersedia untuk tipe file ini ({ev.type || 'dokumen'}).</p>
        <p className="text-xs">Gunakan tombol Download atau Buka Tautan di bawah.</p>
      </div>
    );
  };

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader>
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-5 w-5 text-sky-600 dark:text-sky-400" />
            <div>
              <CardTitle>Laporan Rahasia &amp; Bukti (Khusus Admin)</CardTitle>
              <CardDescription>
                Identitas pelapor dan lampiran bukti hanya dapat diakses oleh Waka Kesiswaan &amp;
                Root Admin.
              </CardDescription>
            </div>
          </div>
        </CardHeader>
        <CardContent>
          {reportsQuery.isLoading ? (
            <TableSkeleton rows={4} cols={5} />
          ) : reportsQuery.isError ? (
            <ErrorState
              message={reportsQuery.error.message}
              onRetry={() => void reportsQuery.refetch()}
            />
          ) : reports.length === 0 ? (
            <EmptyState
              title="Belum ada laporan rahasia"
              description="Laporan pelanggaran yang dikirim oleh siswa/staff akan muncul di sini."
            />
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Waktu</TableHead>
                  <TableHead>Pelapor (Rahasia)</TableHead>
                  <TableHead>Terlapor</TableHead>
                  <TableHead>Kronologi &amp; Bukti</TableHead>
                  <TableHead className="text-right">Status / Aksi</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {reports.map((r) => (
                  <TableRow key={r.id}>
                    <TableCell className="whitespace-nowrap font-mono text-xs text-muted-foreground">
                      {r.createdAt}
                    </TableCell>
                    <TableCell>
                      <div className="font-medium">{r.reporterName}</div>
                      <div className="font-mono text-xs text-muted-foreground">{r.reporterId}</div>
                    </TableCell>
                    <TableCell>
                      <div className="font-medium">{r.reportedName || '-'}</div>
                      <div className="font-mono text-xs text-muted-foreground">
                        {r.reportedNisn || '-'} {r.reportedKelas ? `• ${r.reportedKelas}` : ''}
                      </div>
                    </TableCell>
                    <TableCell className="max-w-md">
                      <p className="whitespace-pre-line text-sm">{r.chronology}</p>
                      <div className="mt-2 flex flex-wrap gap-1.5">
                        {r.evidences.length === 0 ? (
                          <span className="text-xs text-muted-foreground">Tanpa lampiran</span>
                        ) : (
                          r.evidences.map((ev, idx) => (
                            <Button
                              key={`${r.id}-ev-${idx}`}
                              type="button"
                              variant="outline"
                              size="sm"
                              className="h-7 px-2 text-xs"
                              onClick={() => setPreviewEvidence(ev)}
                            >
                              <Eye className="h-3.5 w-3.5" />
                              {ev.name}
                            </Button>
                          ))
                        )}
                      </div>
                    </TableCell>
                    <TableCell className="text-right">
                      {r.status === 'pending' ? (
                        <div className="inline-flex items-center gap-1.5">
                          <Button
                            type="button"
                            size="sm"
                            onClick={() => openValidateDialog(r)}
                          >
                            <Check className="h-3.5 w-3.5" />
                            Valid (+Poin)
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            variant="destructive"
                            onClick={() => setRejectingReport(r)}
                          >
                            <X className="h-3.5 w-3.5" />
                            Tolak
                          </Button>
                        </div>
                      ) : (
                        <div className="inline-flex flex-col items-end gap-1">
                          <ReportStatusBadge status={r.status} />
                          {r.reviewedBy && (
                            <span className="text-[11px] text-muted-foreground">
                              oleh {r.reviewedBy}
                            </span>
                          )}
                        </div>
                      )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      {/* Media Preview Modal */}
      <Dialog
        open={Boolean(previewEvidence)}
        onOpenChange={(open) => {
          if (!open) setPreviewEvidence(null);
        }}
      >
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle className="break-all">
              {previewEvidence?.name || 'Pratinjau Bukti'}
            </DialogTitle>
            <DialogDescription>
              Lampiran bukti rahasia ({previewEvidence?.type || 'file'}). Hanya untuk verifikasi
              internal admin.
            </DialogDescription>
          </DialogHeader>
          {previewEvidence && (
            <div className="space-y-4">
              {renderMediaViewer(previewEvidence)}
              <DialogFooter className="gap-2">
                {previewEvidence.url.startsWith('https://') && (
                  <Button asChild variant="outline">
                    <a href={previewEvidence.url} target="_blank" rel="noopener noreferrer">
                      <ExternalLink className="h-4 w-4" />
                      Buka di Tab Baru
                    </a>
                  </Button>
                )}
                <Button asChild>
                  <a href={previewEvidence.url} download={previewEvidence.name || 'bukti'}>
                    <Download className="h-4 w-4" />
                    Download Lampiran
                  </a>
                </Button>
              </DialogFooter>
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* Verify Valid (+Points) Dialog */}
      <Dialog
        open={Boolean(validatingReport)}
        onOpenChange={(open) => {
          if (!open && !verifyMutation.isPending) setValidatingReport(null);
        }}
      >
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Validasi Laporan &amp; Beri Poin</DialogTitle>
            <DialogDescription>
              Terlapor: <strong>{validatingReport?.reportedName || '-'}</strong> (
              {validatingReport?.reportedNisn || 'NISN tidak diisi'})
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={(e) => void handleValidateSubmit(e)} className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="rep-points">Jumlah Poin Pelanggaran (0–250)</Label>
              <Input
                id="rep-points"
                type="number"
                min={0}
                max={250}
                value={pointsInput}
                onChange={(e) => setPointsInput(e.target.value)}
                required
              />
              {!validatingReport?.reportedNisn && (
                <p className="text-xs text-amber-600 dark:text-amber-400">
                  Catatan: NISN terlapor tidak diisi pelapor, sehingga poin tidak otomatis ditambahkan
                  ke profil siswa.
                </p>
              )}
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="rep-rule-title">Judul Pelanggaran (opsional)</Label>
              <Input
                id="rep-rule-title"
                value={ruleTitleInput}
                onChange={(e) => setRuleTitleInput(e.target.value)}
                placeholder="Default: Pelanggaran Terverifikasi dari Laporan"
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="rep-review-note">Catatan Verifikasi (opsional)</Label>
              <Input
                id="rep-review-note"
                value={reviewNoteInput}
                onChange={(e) => setReviewNoteInput(e.target.value)}
                placeholder="Catatan internal admin..."
              />
            </div>

            {verifyError && (
              <div
                role="alert"
                className="rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs text-destructive"
              >
                {verifyError}
              </div>
            )}

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                disabled={verifyMutation.isPending}
                onClick={() => setValidatingReport(null)}
              >
                Batal
              </Button>
              <Button type="submit" disabled={verifyMutation.isPending}>
                {verifyMutation.isPending && <Loader2 className="h-4 w-4 animate-spin" />}
                Simpan Validasi
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Reject Report ConfirmDialog */}
      <ConfirmDialog
        open={Boolean(rejectingReport)}
        onOpenChange={(open) => {
          if (!open) setRejectingReport(null);
        }}
        risk="danger"
        title="Tolak Laporan Rahasia?"
        description={`Laporan terhadap ${rejectingReport?.reportedName || 'terlapor'} akan ditandai sebagai ditolak tanpa pemberian poin.`}
        confirmLabel="Ya, Tolak Laporan"
        onConfirm={handleRejectConfirm}
      />
    </div>
  );
}
