import * as React from 'react';
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  ClipboardCheck,
  Loader2,
  QrCode,
  Search
} from 'lucide-react';
import { toast } from 'sonner';
import type { AttendanceStatus } from '@shared/attendance';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { ErrorState, TableSkeleton } from '@/components/feedback/FeedbackStates';
import { AppShell } from '@/layouts/AppShell';
import { QrScannerDialog } from '@/features/attendance/QrScannerDialog';
import { useAuth } from '@/contexts/AuthContext';
import {
  useAttendanceTapMutation,
  useManualAttendanceMutation,
  useStaffUsersQuery,
  useStaffViolationsQuery,
  useSubmitViolationMutation
} from '@/hooks/use-api-queries';
import { ROLE_LABELS } from '@/lib/constants';
import { violationSubmitSchema } from '@/schemas';

type QuickAttendanceAction = 'TAP_QR' | 'SAKIT' | 'IZIN' | 'ALFA';

const QUICK_ACTIONS: Array<{
  id: QuickAttendanceAction;
  label: string;
  desc: string;
  colorClass: string;
}> = [
  {
    id: 'TAP_QR',
    label: 'Absen QR (Masuk/Pulang)',
    desc: 'Alternatif lupa kartu RFID',
    colorClass: 'border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
  },
  {
    id: 'SAKIT',
    label: 'Sakit (UKS / Surat)',
    desc: 'Tandai izin sakit harian',
    colorClass: 'border-sky-500/40 bg-sky-500/10 text-sky-700 dark:text-sky-300'
  },
  {
    id: 'IZIN',
    label: 'Izin Resmi',
    desc: 'Izin keluarga / kegiatan',
    colorClass: 'border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300'
  },
  {
    id: 'ALFA',
    label: 'Alfa (Tanpa Ket.)',
    desc: 'Tidak hadir tanpa izin',
    colorClass: 'border-red-500/40 bg-red-500/10 text-red-700 dark:text-red-300'
  }
];

export function TatibPage() {
  const { user, isAdmin } = useAuth();
  const usersQuery = useStaffUsersQuery();
  const violationsQuery = useStaffViolationsQuery();
  const tapMutation = useAttendanceTapMutation();
  const manualMutation = useManualAttendanceMutation();
  const submitViolMutation = useSubmitViolationMutation();

  const members = usersQuery.data?.members ?? [];
  const rules = violationsQuery.data?.rules ?? [];

  const [studentSearch, setStudentSearch] = React.useState('');
  const [selectedNisn, setSelectedNisn] = React.useState('');
  const [selectedAction, setSelectedAction] = React.useState<QuickAttendanceAction>('TAP_QR');
  const [attNotes, setAttNotes] = React.useState('');

  const [ruleSearch, setRuleSearch] = React.useState('');
  const [selectedRuleId, setSelectedRuleId] = React.useState('');
  const [violNotes, setViolNotes] = React.useState('');

  const [qrOpen, setQrOpen] = React.useState(false);
  const [lastResultBanner, setLastResultBanner] = React.useState('');

  const filteredMembers = React.useMemo(() => {
    const q = studentSearch.trim().toLowerCase();
    if (!q) return members;
    return members.filter(
      (m) =>
        m.name.toLowerCase().includes(q) ||
        m.nisn.toLowerCase().includes(q) ||
        m.kelas.toLowerCase().includes(q)
    );
  }, [members, studentSearch]);

  const filteredRules = React.useMemo(() => {
    const q = ruleSearch.trim().toLowerCase();
    if (!q) return rules;
    return rules.filter(
      (r) =>
        r.title.toLowerCase().includes(q) ||
        r.category.toLowerCase().includes(q) ||
        r.id.toLowerCase().includes(q)
    );
  }, [rules, ruleSearch]);

  React.useEffect(() => {
    if (!selectedNisn && filteredMembers[0]) {
      setSelectedNisn(filteredMembers[0].nisn);
    }
  }, [filteredMembers, selectedNisn]);

  React.useEffect(() => {
    if (!selectedRuleId && rules[0]) {
      setSelectedRuleId(rules[0].id);
    }
  }, [rules, selectedRuleId]);

  const selectedMember = members.find((m) => m.nisn === selectedNisn);

  const handleQrDetected = (scannedNisn: string) => {
    const match = members.find((m) => m.nisn === scannedNisn);
    if (match) {
      setSelectedNisn(match.nisn);
      setStudentSearch('');
      toast.success(`QR Terbaca: ${match.name} (${match.kelas || '-'})`);
    } else {
      toast.warning(`NISN ${scannedNisn} tidak ditemukan di daftar siswa.`);
    }
  };

  const handleSubmitAttendance = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedNisn) {
      toast.error('Pilih siswa terlebih dahulu.');
      return;
    }
    try {
      if (selectedAction === 'TAP_QR') {
        const res = await tapMutation.mutateAsync({ nisn: selectedNisn });
        if ('offlineQueued' in res) {
          toast.info(res.message);
          setLastResultBanner(res.message);
        } else {
          const detail =
            res.status === 'OK'
              ? `${res.type} • ${res.name} (${res.time}${res.type === 'IN' && res.late ? `, terlambat ${res.lateMinutes} mnt` : ''})`
              : res.status === 'DUP'
                ? `${res.name || ''} — ${res.message}`
                : `Status: ${res.status}`;
          const msg = `QR Absen: ${detail}`;
          toast.success(msg);
          setLastResultBanner(msg);
        }
      } else {
        const res = await manualMutation.mutateAsync({
          nisn: selectedNisn,
          status: selectedAction as AttendanceStatus,
          notes: attNotes.trim() || undefined
        });
        const msg =
          'offlineQueued' in res
            ? res.message
            : `Status ${selectedAction} untuk ${selectedMember?.name ?? selectedNisn} berhasil dicatat.`;
        toast.success(msg);
        setLastResultBanner(msg);
        setAttNotes('');
      }
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Gagal menyimpan absensi.');
    }
  };

  const handleSubmitViolation = async (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = violationSubmitSchema.safeParse({
      nisn: selectedNisn,
      ruleId: selectedRuleId,
      notes: violNotes
    });
    if (!parsed.success) {
      toast.error(parsed.error.issues[0]?.message || 'Lengkapi data pelanggaran.');
      return;
    }
    const rule = rules.find((r) => r.id === parsed.data.ruleId);
    if (!rule) {
      toast.error('Aturan pelanggaran tidak valid.');
      return;
    }
    try {
      const res = await submitViolMutation.mutateAsync({
        nisn: parsed.data.nisn,
        ruleTitle: rule.title,
        points: rule.points,
        notes: parsed.data.notes
      });
      const msg =
        'offlineQueued' in res
          ? res.message
          : isAdmin
            ? `Pelanggaran dicatat & otomatis disetujui (+${rule.points} pt).`
            : `Pelanggaran diajukan ke Waka Kesiswaan untuk ACC (+${rule.points} pt).`;
      toast.success(msg);
      setLastResultBanner(msg);
      setViolNotes('');
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Gagal mengajukan pelanggaran.');
    }
  };

  const isLoading = usersQuery.isLoading || violationsQuery.isLoading;

  return (
    <AppShell
      title="Portal Tim Tatib & UKS"
      subtitle={user ? `${user.fullName} • ${ROLE_LABELS[user.role]}` : undefined}
      maxWidthClass="max-w-5xl"
    >
      <div className="space-y-4">
        {lastResultBanner && (
          <div
            role="status"
            className="flex items-center gap-2.5 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-sm font-medium text-emerald-800 dark:text-emerald-200"
          >
            <CheckCircle2 className="h-5 w-5 shrink-0" />
            <span>{lastResultBanner}</span>
          </div>
        )}

        {/* Quick Student Picker + Scan QR */}
        <Card>
          <CardHeader className="pb-3">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <CardTitle>1. Pilih Siswa Lapangan</CardTitle>
                <CardDescription>
                  Cari cepat berdasarkan nama/NISN/kelas atau scan QR identitas siswa.
                </CardDescription>
              </div>
              <Button
                type="button"
                size="lg"
                className="w-full sm:w-auto"
                onClick={() => setQrOpen(true)}
              >
                <Camera className="h-5 w-5" />
                Scan QR Siswa
              </Button>
            </div>
          </CardHeader>
          <CardContent className="space-y-3">
            {isLoading ? (
              <TableSkeleton rows={2} cols={2} />
            ) : usersQuery.isError ? (
              <ErrorState
                message={usersQuery.error.message}
                onRetry={() => void usersQuery.refetch()}
              />
            ) : (
              <>
                <div className="relative">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                  <Input
                    placeholder="Ketik nama, kelas, atau NISN siswa..."
                    value={studentSearch}
                    onChange={(e) => setStudentSearch(e.target.value)}
                    className="h-11 pl-9 text-base"
                  />
                </div>
                <select
                  aria-label="Pilih siswa"
                  value={selectedNisn}
                  onChange={(e) => setSelectedNisn(e.target.value)}
                  className="flex h-11 w-full rounded-md border border-input bg-background px-3 py-2 text-base text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  {filteredMembers.length === 0 && <option value="">Siswa tidak ditemukan</option>}
                  {filteredMembers.map((m) => (
                    <option key={m.nisn} value={m.nisn}>
                      {m.name} ({m.kelas || '-'}) — {m.nisn} [{m.points} pt]
                    </option>
                  ))}
                </select>
                {selectedMember && (
                  <div className="flex flex-wrap items-center gap-2 rounded-lg bg-muted/50 px-3 py-2 text-xs">
                    <span className="font-semibold text-foreground">{selectedMember.name}</span>
                    <Badge variant="outline">{selectedMember.kelas || '-'}</Badge>
                    <Badge variant="secondary" className="font-mono">
                      {selectedMember.nisn}
                    </Badge>
                    <Badge variant={selectedMember.points >= 76 ? 'destructive' : 'secondary'}>
                      {selectedMember.points} pt ({selectedMember.sanction.label})
                    </Badge>
                  </div>
                )}
              </>
            )}
          </CardContent>
        </Card>

        <div className="grid gap-4 lg:grid-cols-2">
          {/* Manual Attendance & QR Tap */}
          <Card>
            <CardHeader>
              <div className="flex items-center gap-2">
                <ClipboardCheck className="h-5 w-5 text-emerald-600 dark:text-emerald-400" />
                <div>
                  <CardTitle>2A. Absensi Manual / QR Lupa Kartu</CardTitle>
                  <CardDescription>Ketuk tombol status lalu simpan kehadiran.</CardDescription>
                </div>
              </div>
            </CardHeader>
            <CardContent>
              <form onSubmit={(e) => void handleSubmitAttendance(e)} className="space-y-4">
                <div className="grid grid-cols-2 gap-2.5">
                  {QUICK_ACTIONS.map((act) => {
                    const active = selectedAction === act.id;
                    return (
                      <button
                        key={act.id}
                        type="button"
                        onClick={() => setSelectedAction(act.id)}
                        className={`flex flex-col items-start rounded-xl border p-3 text-left transition-all cursor-pointer ${
                          active
                            ? `${act.colorClass} ring-2 ring-ring`
                            : 'border-border bg-card hover:bg-muted/50'
                        }`}
                      >
                        <div className="flex items-center gap-1.5 text-sm font-semibold">
                          {act.id === 'TAP_QR' && <QrCode className="h-4 w-4 shrink-0" />}
                          <span>{act.label}</span>
                        </div>
                        <span className="mt-0.5 text-[11px] opacity-80">{act.desc}</span>
                      </button>
                    );
                  })}
                </div>

                {selectedAction !== 'TAP_QR' && (
                  <div className="space-y-1.5">
                    <Label htmlFor="tatib-att-notes">Keterangan (Opsional)</Label>
                    <Input
                      id="tatib-att-notes"
                      value={attNotes}
                      onChange={(e) => setAttNotes(e.target.value)}
                      placeholder="Misal: surat sakit dititipkan di UKS"
                      className="h-11"
                    />
                  </div>
                )}

                <Button
                  type="submit"
                  size="lg"
                  className="h-12 w-full text-base"
                  disabled={
                    !selectedNisn || tapMutation.isPending || manualMutation.isPending
                  }
                >
                  {(tapMutation.isPending || manualMutation.isPending) && (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  )}
                  Simpan Kehadiran
                </Button>
              </form>
            </CardContent>
          </Card>

          {/* Field Violation Submission */}
          <Card>
            <CardHeader>
              <div className="flex items-center gap-2">
                <AlertTriangle className="h-5 w-5 text-amber-600 dark:text-amber-400" />
                <div>
                  <CardTitle>2B. Input Pelanggaran Lapangan</CardTitle>
                  <CardDescription>
                    {isAdmin
                      ? 'Sebagai Admin, pelanggaran langsung berstatus disetujui.'
                      : 'Pelanggaran masuk antrean ACC Waka Kesiswaan.'}
                  </CardDescription>
                </div>
              </div>
            </CardHeader>
            <CardContent>
              <form onSubmit={(e) => void handleSubmitViolation(e)} className="space-y-3.5">
                <div className="space-y-1.5">
                  <Label htmlFor="tatib-rule-search">Cari Jenis Pelanggaran</Label>
                  <Input
                    id="tatib-rule-search"
                    value={ruleSearch}
                    onChange={(e) => setRuleSearch(e.target.value)}
                    placeholder="Cari kata kunci (seragam, HP, terlambat...)"
                    className="h-10"
                  />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="tatib-rule">Aturan Pelanggaran</Label>
                  <select
                    id="tatib-rule"
                    value={selectedRuleId}
                    onChange={(e) => setSelectedRuleId(e.target.value)}
                    className="flex h-11 w-full rounded-md border border-input bg-background px-3 py-2 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    required
                  >
                    {filteredRules.map((r) => (
                      <option key={r.id} value={r.id}>
                        [{r.category}] {r.title} (+{r.points} pt)
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="tatib-viol-notes">Catatan Lapangan</Label>
                  <Textarea
                    id="tatib-viol-notes"
                    rows={3}
                    value={violNotes}
                    onChange={(e) => setViolNotes(e.target.value)}
                    placeholder="Lokasi, waktu, atau kronologi singkat..."
                  />
                </div>

                <Button
                  type="submit"
                  size="lg"
                  variant="destructive"
                  className="h-12 w-full text-base"
                  disabled={!selectedNisn || submitViolMutation.isPending}
                >
                  {submitViolMutation.isPending && <Loader2 className="h-4 w-4 animate-spin" />}
                  {isAdmin ? 'Catat Pelanggaran' : 'Ajukan ke Waka Kesiswaan'}
                </Button>
              </form>
            </CardContent>
          </Card>
        </div>
      </div>

      <QrScannerDialog
        open={qrOpen}
        onOpenChange={setQrOpen}
        onDetected={handleQrDetected}
      />
    </AppShell>
  );
}
