import * as React from 'react';
import {
  AlertTriangle,
  CalendarDays,
  FileUp,
  Loader2,
  Paperclip,
  QrCode,
  Send,
  ShieldAlert,
  X
} from 'lucide-react';
import { toast } from 'sonner';
import type { Evidence } from '@shared/reports';
import { Badge } from '@/components/ui/badge';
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
import { Textarea } from '@/components/ui/textarea';
import { EmptyState, ErrorState, TableSkeleton } from '@/components/feedback/FeedbackStates';
import { QrCodeDisplay } from '@/components/shared/QrCodeDisplay';
import {
  AttendanceStatusBadge,
  ReportStatusBadge,
  SanctionBadge
} from '@/components/shared/StatusBadge';
import { AppShell } from '@/layouts/AppShell';
import {
  useStudentAttendanceQuery,
  useStudentProfileQuery,
  useStudentReportsQuery,
  useStudentViolationsQuery,
  useSubmitReportMutation
} from '@/hooks/use-api-queries';
import { apiClient } from '@/lib/api-client';
import { APP_CONSTANTS } from '@/lib/constants';
import { formatBytes } from '@/lib/utils';
import { secretReportSchema } from '@/schemas';

export function PortalPage() {
  const profileQuery = useStudentProfileQuery();
  const violationsQuery = useStudentViolationsQuery();
  const attendanceQuery = useStudentAttendanceQuery();
  const reportsQuery = useStudentReportsQuery();
  const submitReportMutation = useSubmitReportMutation();

  const me = profileQuery.data?.me;
  const maxPoints = violationsQuery.data?.maxPoints ?? APP_CONSTANTS.MAX_POINTS;
  const violations = violationsQuery.data?.violations ?? [];
  const history = attendanceQuery.data?.history ?? [];
  const myReports = reportsQuery.data?.reports ?? [];

  const [reportedNisn, setReportedNisn] = React.useState('');
  const [reportedName, setReportedName] = React.useState('');
  const [reportedKelas, setReportedKelas] = React.useState('');
  const [chronology, setChronology] = React.useState('');
  const [files, setFiles] = React.useState<File[]>([]);
  const [uploadProgress, setUploadProgress] = React.useState('');
  const [submitting, setSubmitting] = React.useState(false);

  const fileInputRef = React.useRef<HTMLInputElement>(null);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const picked = Array.from(e.target.files ?? []);
    if (picked.length === 0) return;
    const combined = [...files, ...picked].slice(0, APP_CONSTANTS.MAX_EVIDENCE_FILES);
    if (files.length + picked.length > APP_CONSTANTS.MAX_EVIDENCE_FILES) {
      toast.warning(`Maksimal ${APP_CONSTANTS.MAX_EVIDENCE_FILES} file lampiran bukti.`);
    }
    setFiles(combined);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const removeFile = (idx: number) => {
    setFiles((prev) => prev.filter((_, i) => i !== idx));
  };

  const handleReportSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = secretReportSchema.safeParse({
      reportedNisn,
      reportedName,
      reportedKelas,
      chronology
    });
    if (!parsed.success) {
      toast.error(parsed.error.issues[0]?.message || 'Lengkapi laporan Anda.');
      return;
    }

    setSubmitting(true);
    setUploadProgress('');
    try {
      const evidences: Evidence[] = [];
      for (let i = 0; i < files.length; i++) {
        const f = files[i];
        if (!f) continue;
        setUploadProgress(`Mengunggah lampiran ${i + 1}/${files.length}: ${f.name}...`);
        const uploaded = await apiClient.uploadEvidence(f);
        evidences.push(uploaded);
      }

      setUploadProgress('Mengirim laporan rahasia...');
      const res = await submitReportMutation.mutateAsync({
        reportedNisn: parsed.data.reportedNisn || undefined,
        reportedName: parsed.data.reportedName || undefined,
        reportedKelas: parsed.data.reportedKelas || undefined,
        chronology: parsed.data.chronology,
        evidences
      });

      if ('offlineQueued' in res) {
        toast.info(res.message);
      } else {
        toast.success('Laporan rahasia berhasil dikirim ke Waka Kesiswaan.');
      }

      setReportedNisn('');
      setReportedName('');
      setReportedKelas('');
      setChronology('');
      setFiles([]);
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Gagal mengirim laporan.');
    } finally {
      setSubmitting(false);
      setUploadProgress('');
    }
  };

  const pointPct = me ? Math.min(100, Math.round((me.points / maxPoints) * 100)) : 0;

  return (
    <AppShell
      title="Portal Siswa / Guru"
      subtitle={me ? `${me.name} • ${me.kelas || '-'}` : 'Memuat profil...'}
      maxWidthClass="max-w-5xl"
    >
      <div className="space-y-5">
        {/* Profile Summary Card */}
        {profileQuery.isLoading ? (
          <TableSkeleton rows={2} cols={3} />
        ) : profileQuery.isError ? (
          <ErrorState
            message={profileQuery.error.message}
            onRetry={() => void profileQuery.refetch()}
          />
        ) : me ? (
          <Card>
            <CardContent className="flex flex-col gap-4 p-5 sm:flex-row sm:items-center sm:justify-between">
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-xl font-bold">{me.name}</h2>
                  <Badge variant="outline">{me.type === 'guru' ? 'Guru' : 'Siswa'}</Badge>
                </div>
                <p className="text-sm text-muted-foreground">
                  NISN / NIP: <span className="font-mono text-foreground">{me.nisn}</span> • Kelas:{' '}
                  <span className="font-medium text-foreground">{me.kelas || '-'}</span>
                </p>
              </div>
              <div className="flex flex-col items-start gap-2 sm:items-end">
                <div className="flex items-center gap-2">
                  <span className="font-mono text-lg font-bold">
                    {me.points} / {maxPoints} Poin
                  </span>
                  <SanctionBadge level={me.sanction.level} label={me.sanction.label} />
                </div>
                <div className="h-2 w-52 overflow-hidden rounded-full bg-muted">
                  <div
                    className={
                      me.points >= 151
                        ? 'h-full bg-red-500'
                        : me.points >= 36
                          ? 'h-full bg-amber-500'
                          : 'h-full bg-emerald-500'
                    }
                    style={{ width: `${pointPct}%` }}
                  />
                </div>
              </div>
            </CardContent>
          </Card>
        ) : null}

        <div className="grid gap-5 lg:grid-cols-12">
          {/* QR Identity Card */}
          <Card className="lg:col-span-5">
            <CardHeader>
              <div className="flex items-center gap-2">
                <QrCode className="h-5 w-5 text-sky-600 dark:text-sky-400" />
                <div>
                  <CardTitle>QR Identitas &amp; Absen</CardTitle>
                  <CardDescription>
                    Tunjukkan QR ini ke petugas gerbang atau Tim Tatib jika lupa kartu RFID.
                  </CardDescription>
                </div>
              </div>
            </CardHeader>
            <CardContent className="flex flex-col items-center justify-center py-4">
              {me ? (
                <QrCodeDisplay value={me.nisn} size={196} label={`NISN: ${me.nisn}`} />
              ) : (
                <TableSkeleton rows={2} cols={1} />
              )}
            </CardContent>
          </Card>

          {/* Secret Report Form */}
          <Card className="lg:col-span-7">
            <CardHeader>
              <div className="flex items-center gap-2">
                <ShieldAlert className="h-5 w-5 text-amber-600 dark:text-amber-400" />
                <div>
                  <CardTitle>Lapor Pelanggaran (Rahasia)</CardTitle>
                  <CardDescription>
                    Identitas pelapor dirahasiakan dan hanya dapat dilihat oleh Waka Kesiswaan.
                  </CardDescription>
                </div>
              </div>
            </CardHeader>
            <CardContent>
              <form onSubmit={(e) => void handleReportSubmit(e)} className="space-y-3.5">
                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <Label htmlFor="rep-nisn">NISN Terlapor (Opsional)</Label>
                    <Input
                      id="rep-nisn"
                      inputMode="numeric"
                      maxLength={18}
                      value={reportedNisn}
                      onChange={(e) => setReportedNisn(e.target.value.replace(/\D/g, ''))}
                      placeholder="Kosongkan jika tidak hafal"
                      disabled={submitting}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="rep-kelas">Kelas Terlapor (Opsional)</Label>
                    <Input
                      id="rep-kelas"
                      value={reportedKelas}
                      onChange={(e) => setReportedKelas(e.target.value)}
                      placeholder="Contoh: XI-A"
                      disabled={submitting}
                    />
                  </div>
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="rep-name">Nama Terlapor</Label>
                  <Input
                    id="rep-name"
                    value={reportedName}
                    onChange={(e) => setReportedName(e.target.value)}
                    placeholder="Contoh: Budi - XI-A"
                    disabled={submitting}
                    required={!reportedNisn}
                  />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="rep-chrono">Kronologi Kejadian (min. 10 karakter)</Label>
                  <Textarea
                    id="rep-chrono"
                    rows={3}
                    value={chronology}
                    onChange={(e) => setChronology(e.target.value)}
                    placeholder="Jelaskan waktu, tempat, dan kronologi kejadian secara jelas..."
                    disabled={submitting}
                    required
                  />
                </div>

                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <Label>
                      Lampiran Bukti (Maks {APP_CONSTANTS.MAX_EVIDENCE_FILES} file: Foto, Video,
                      Audio, Dokumen)
                    </Label>
                    <input
                      ref={fileInputRef}
                      type="file"
                      multiple
                      accept="image/*,video/*,audio/*,.pdf,.doc,.docx"
                      className="hidden"
                      onChange={handleFileChange}
                    />
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={submitting || files.length >= APP_CONSTANTS.MAX_EVIDENCE_FILES}
                      onClick={() => fileInputRef.current?.click()}
                    >
                      <FileUp className="h-3.5 w-3.5" />
                      Tambah Bukti
                    </Button>
                  </div>
                  <p className="text-[11px] text-muted-foreground">
                    Catatan: Tanpa penyimpanan eksternal (Vercel Blob / Google Drive), batas per
                    file adalah 1,5 MB.
                  </p>
                  {files.length > 0 && (
                    <ul className="space-y-1.5">
                      {files.map((f, idx) => (
                        <li
                          key={`${f.name}-${idx}`}
                          className="flex items-center justify-between gap-2 rounded-md border border-border bg-muted/40 px-2.5 py-1.5 text-xs"
                        >
                          <div className="flex min-w-0 items-center gap-1.5">
                            <Paperclip className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                            <span className="truncate font-medium">{f.name}</span>
                            <span className="shrink-0 text-muted-foreground">
                              ({formatBytes(f.size)})
                            </span>
                          </div>
                          <button
                            type="button"
                            onClick={() => removeFile(idx)}
                            disabled={submitting}
                            className="text-muted-foreground hover:text-destructive cursor-pointer"
                            aria-label={`Hapus ${f.name}`}
                          >
                            <X className="h-3.5 w-3.5" />
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>

                {uploadProgress && (
                  <div className="flex items-center gap-2 rounded-md bg-muted px-3 py-2 text-xs text-muted-foreground">
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    <span>{uploadProgress}</span>
                  </div>
                )}

                <Button type="submit" className="w-full" disabled={submitting}>
                  {submitting ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Send className="h-4 w-4" />
                  )}
                  {submitting ? 'Mengirim...' : 'Kirim Laporan Rahasia'}
                </Button>
              </form>
            </CardContent>
          </Card>
        </div>

        {/* My Violations */}
        <Card>
          <CardHeader>
            <div className="flex items-center gap-2">
              <AlertTriangle className="h-5 w-5 text-amber-600 dark:text-amber-400" />
              <div>
                <CardTitle>Riwayat Pelanggaran &amp; Penghargaan Saya</CardTitle>
                <CardDescription>Catatan resmi yang telah disetujui.</CardDescription>
              </div>
            </div>
          </CardHeader>
          <CardContent>
            {violationsQuery.isLoading ? (
              <TableSkeleton rows={3} cols={3} />
            ) : violationsQuery.isError ? (
              <ErrorState
                message={violationsQuery.error.message}
                onRetry={() => void violationsQuery.refetch()}
              />
            ) : violations.length === 0 ? (
              <EmptyState
                title="Bersih — belum ada catatan pelanggaran"
                description="Pertahankan kedisiplinan dan ketertiban Anda di sekolah."
              />
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Waktu</TableHead>
                    <TableHead>Keterangan</TableHead>
                    <TableHead className="text-right">Poin</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {violations.map((v) => (
                    <TableRow key={v.id}>
                      <TableCell className="whitespace-nowrap font-mono text-xs text-muted-foreground">
                        {v.createdAt}
                      </TableCell>
                      <TableCell>
                        <div className="font-medium">{v.ruleTitle}</div>
                        {v.notes && <div className="text-xs text-muted-foreground">{v.notes}</div>}
                      </TableCell>
                      <TableCell className="text-right font-mono font-semibold">
                        <span
                          className={
                            v.points > 0
                              ? 'text-red-600 dark:text-red-400'
                              : 'text-emerald-600 dark:text-emerald-400'
                          }
                        >
                          {v.points > 0 ? `+${v.points}` : v.points}
                        </span>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </CardContent>
        </Card>

        {/* My Attendance History */}
        <Card>
          <CardHeader>
            <div className="flex items-center gap-2">
              <CalendarDays className="h-5 w-5 text-sky-600 dark:text-sky-400" />
              <div>
                <CardTitle>Riwayat Absensi Saya</CardTitle>
                <CardDescription>Maksimal 60 riwayat kehadiran terbaru.</CardDescription>
              </div>
            </div>
          </CardHeader>
          <CardContent>
            {attendanceQuery.isLoading ? (
              <TableSkeleton rows={4} cols={4} />
            ) : attendanceQuery.isError ? (
              <ErrorState
                message={attendanceQuery.error.message}
                onRetry={() => void attendanceQuery.refetch()}
              />
            ) : history.length === 0 ? (
              <EmptyState
                title="Belum ada riwayat absensi"
                description="Tap kartu RFID atau QR Anda di gerbang sekolah untuk mulai mencatat kehadiran."
              />
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Tanggal</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead>Masuk</TableHead>
                    <TableHead>Pulang</TableHead>
                    <TableHead>Keterangan</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {history.map((a, idx) => (
                    <TableRow key={`${a.date}-${idx}`}>
                      <TableCell className="font-mono text-xs">{a.date}</TableCell>
                      <TableCell>
                        <AttendanceStatusBadge status={a.status} />
                      </TableCell>
                      <TableCell className="font-mono text-xs">{a.checkIn}</TableCell>
                      <TableCell className="font-mono text-xs">{a.checkOut || '-'}</TableCell>
                      <TableCell className="text-xs text-muted-foreground">
                        {a.notes || '-'}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </CardContent>
        </Card>

        {/* My Submitted Reports Status */}
        {myReports.length > 0 && (
          <Card>
            <CardHeader>
              <CardTitle>Status Laporan Rahasia Saya</CardTitle>
              <CardDescription>
                Riwayat laporan yang pernah Anda kirimkan (identitas pelapor tidak ditampilkan).
              </CardDescription>
            </CardHeader>
            <CardContent>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Waktu</TableHead>
                    <TableHead>Terlapor</TableHead>
                    <TableHead>Kronologi</TableHead>
                    <TableHead className="text-right">Status</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {myReports.map((r) => (
                    <TableRow key={r.id}>
                      <TableCell className="whitespace-nowrap font-mono text-xs text-muted-foreground">
                        {r.createdAt}
                      </TableCell>
                      <TableCell className="text-sm font-medium">
                        {r.reportedName || r.reportedNisn || '-'}
                      </TableCell>
                      <TableCell className="max-w-md text-xs text-muted-foreground">
                        {r.chronology}
                      </TableCell>
                      <TableCell className="text-right">
                        <ReportStatusBadge status={r.status} />
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        )}
      </div>
    </AppShell>
  );
}
