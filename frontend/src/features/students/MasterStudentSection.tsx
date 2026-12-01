import * as React from 'react';
import {
  CreditCard,
  Loader2,
  Pencil,
  Radio,
  Search,
  Trash2,
  Upload,
  UserPlus
} from 'lucide-react';
import { toast } from 'sonner';
import type { BulkImportRow, MemberType, PublicMember } from '@shared/users';
import { Badge } from '@/components/ui/badge';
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
import { Separator } from '@/components/ui/separator';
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
import { SanctionBadge } from '@/components/shared/StatusBadge';
import {
  useBulkImportMembersMutation,
  useDeleteMemberMutation,
  useSaveMemberMutation,
  useStaffUsersQuery
} from '@/hooks/use-api-queries';
import { useEsp32Scanner } from '@/hooks/use-esp32-scanner';
import { APP_CONSTANTS } from '@/lib/constants';
import { memberSchema } from '@/schemas';

interface MasterStudentSectionProps {
  externalUidRequest: { uid: string; seq: number } | null;
}

export function MasterStudentSection({ externalUidRequest }: MasterStudentSectionProps) {
  const usersQuery = useStaffUsersQuery();
  const saveMemberMutation = useSaveMemberMutation();
  const bulkImportMutation = useBulkImportMembersMutation();
  const deleteMemberMutation = useDeleteMemberMutation();

  const members = usersQuery.data?.members ?? [];

  const [nisn, setNisn] = React.useState('');
  const [name, setName] = React.useState('');
  const [kelas, setKelas] = React.useState('');
  const [memberType, setMemberType] = React.useState<MemberType>('siswa');
  const [uid, setUid] = React.useState('');
  const [pin, setPin] = React.useState('');
  const [isEditing, setIsEditing] = React.useState(false);

  const [searchQuery, setSearchQuery] = React.useState('');
  const [filterType, setFilterType] = React.useState<'all' | MemberType>('all');
  const [deleteTarget, setDeleteTarget] = React.useState<PublicMember | null>(null);
  const [scanDialogOpen, setScanDialogOpen] = React.useState(false);

  const nisnInputRef = React.useRef<HTMLInputElement>(null);
  const csvInputRef = React.useRef<HTMLInputElement>(null);

  const scanner = useEsp32Scanner({
    onCaptured: (capture) => {
      setUid(capture.uid);
      setScanDialogOpen(false);
      toast.success(
        `UID ${capture.uid} tertangkap dari ${capture.deviceId}! Silakan lengkapi NISN & Nama.`
      );
      window.setTimeout(() => nisnInputRef.current?.focus(), 100);
    },
    onExpired: () => {
      setScanDialogOpen(false);
      toast.warning('Waktu tunggu scan ESP32 (2 menit) berakhir.');
    },
    onError: (msg) => {
      setScanDialogOpen(false);
      toast.error(msg);
    }
  });

  React.useEffect(() => {
    if (externalUidRequest?.uid) {
      setUid(externalUidRequest.uid);
      nisnInputRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      window.setTimeout(() => nisnInputRef.current?.focus(), 200);
    }
  }, [externalUidRequest]);

  const handleOpenScanner = async () => {
    setScanDialogOpen(true);
    await scanner.startScan();
  };

  const handleCloseScanner = async (open: boolean) => {
    if (!open) {
      setScanDialogOpen(false);
      if (scanner.isScanning) {
        await scanner.stopScan(true);
      }
    }
  };

  const resetForm = () => {
    setNisn('');
    setName('');
    setKelas('');
    setMemberType('siswa');
    setUid('');
    setPin('');
    setIsEditing(false);
  };

  const handleEditMember = (m: PublicMember) => {
    setNisn(m.nisn);
    setName(m.name);
    setKelas(m.kelas);
    setMemberType(m.type);
    setUid(m.uid);
    setPin('');
    setIsEditing(true);
    nisnInputRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  };

  const handleSaveMember = async (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = memberSchema.safeParse({
      nisn,
      name,
      kelas,
      type: memberType,
      uid,
      pin
    });
    if (!parsed.success) {
      toast.error(parsed.error.issues[0]?.message || 'Periksa kembali data anggota.');
      return;
    }
    try {
      await saveMemberMutation.mutateAsync(parsed.data);
      toast.success(`Data ${parsed.data.type === 'guru' ? 'guru' : 'siswa'} berhasil disimpan.`);
      resetForm();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Gagal menyimpan anggota.');
    }
  };

  const handleCsvImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const lines = text.split(/\r?\n/).filter((l) => l.trim().length > 0);
      if (lines.length < 2) {
        toast.error('File CSV harus memiliki baris header dan minimal 1 baris data.');
        return;
      }
      const rows: BulkImportRow[] = lines.slice(1).map((line) => {
        const cols = line.split(',').map((cell) => cell.replace(/^"|"$/g, '').trim());
        return {
          nisn: cols[0] ?? '',
          name: cols[1] ?? '',
          kelas: cols[2] ?? '',
          uid: cols[3] ?? '',
          pin: cols[4] ?? '',
          type: cols[5] === 'guru' ? 'guru' : 'siswa'
        };
      });
      const res = await bulkImportMutation.mutateAsync(rows);
      if (res.skipped.length > 0) {
        toast.warning(
          `Import selesai: ${res.imported} berhasil, ${res.skipped.length} dilewati (${res.skipped[0]?.reason ?? ''}).`
        );
      } else {
        toast.success(`Berhasil import ${res.imported} data dari CSV.`);
      }
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Gagal import CSV.');
    } finally {
      if (csvInputRef.current) csvInputRef.current.value = '';
    }
  };

  const handleDeleteConfirm = async () => {
    if (!deleteTarget) return;
    await deleteMemberMutation.mutateAsync(deleteTarget.nisn);
    toast.success(`Data ${deleteTarget.name} (${deleteTarget.nisn}) telah dihapus.`);
  };

  const filteredMembers = React.useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return members.filter((m) => {
      if (filterType !== 'all' && m.type !== filterType) return false;
      if (!q) return true;
      return (
        m.name.toLowerCase().includes(q) ||
        m.nisn.toLowerCase().includes(q) ||
        m.kelas.toLowerCase().includes(q) ||
        m.uid.toLowerCase().includes(q)
      );
    });
  }, [members, searchQuery, filterType]);

  return (
    <div className="min-w-0 space-y-4">
      <Card className="min-w-0">
        <CardHeader>
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <UserPlus className="h-5 w-5 text-sky-600 dark:text-sky-400" />
              <div>
                <CardTitle>
                  {isEditing ? 'Edit Data Siswa / Guru' : 'Tambah / Edit Siswa & Guru'}
                </CardTitle>
                <CardDescription>
                  NISN disimpan sebagai string untuk menjaga angka 0 di depan. Gunakan Scan ESP32
                  untuk auto-fill UID kartu RFID.
                </CardDescription>
              </div>
            </div>
            {isEditing && (
              <Button type="button" variant="ghost" size="sm" onClick={resetForm}>
                Batal Edit
              </Button>
            )}
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          <form onSubmit={(e) => void handleSaveMember(e)} className="grid min-w-0 gap-3 md:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="m-nisn">NISN / NIP (Hanya Angka, 1–18 Digit)</Label>
              <Input
                ref={nisnInputRef}
                id="m-nisn"
                inputMode="numeric"
                maxLength={18}
                value={nisn}
                onChange={(e) => setNisn(e.target.value.replace(/\D/g, ''))}
                placeholder="Contoh: 0081234567"
                required
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="m-name">Nama Lengkap</Label>
              <Input
                id="m-name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Nama lengkap sesuai absen"
                required
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="m-type">Kategori Anggota</Label>
              <select
                id="m-type"
                value={memberType}
                onChange={(e) => setMemberType(e.target.value === 'guru' ? 'guru' : 'siswa')}
                className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <option value="siswa">Siswa</option>
                <option value="guru">Guru / Tenaga Pendidik</option>
              </select>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="m-kelas">Kelas / Unit</Label>
              <Input
                id="m-kelas"
                value={kelas}
                onChange={(e) => setKelas(e.target.value)}
                placeholder={memberType === 'guru' ? 'Opsional (mis. GURU)' : 'Contoh: XII-A'}
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="m-uid">UID Kartu RFID (Opsional)</Label>
              <div className="flex min-w-0 gap-2">
                <Input
                  id="m-uid"
                  value={uid}
                  onChange={(e) => setUid(e.target.value.toUpperCase())}
                  placeholder="Ketik UID atau klik Scan"
                  className="min-w-0 flex-1 font-mono"
                />
                <Button
                  type="button"
                  variant="secondary"
                  className="shrink-0"
                  onClick={() => void handleOpenScanner()}
                  disabled={scanner.isStarting}
                >
                  <Radio className="h-4 w-4" />
                  Scan ESP32
                </Button>
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="m-pin">PIN Login (4–6 Digit Angka, kosongkan jika tetap)</Label>
              <Input
                id="m-pin"
                type="password"
                inputMode="numeric"
                maxLength={6}
                value={pin}
                onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))}
                placeholder="4–6 digit angka"
              />
            </div>

            <div className="flex items-center gap-2 pt-1 md:col-span-2">
              <Button type="submit" disabled={saveMemberMutation.isPending}>
                {saveMemberMutation.isPending && <Loader2 className="h-4 w-4 animate-spin" />}
                {isEditing ? 'Perbarui Data' : 'Simpan Anggota'}
              </Button>
              {isEditing && (
                <Button type="button" variant="outline" onClick={resetForm}>
                  Reset Form
                </Button>
              )}
            </div>
          </form>

          <Separator />

          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <p className="text-sm font-medium">Import Massal CSV</p>
              <p className="text-xs text-muted-foreground">
                Format kolom: <code className="font-mono">nisn,nama,kelas,uid[,pin,type]</code>{' '}
                (baris pertama header, maks 2000 baris). Import ulang tidak mereset poin atau PIN.
              </p>
            </div>
            <div>
              <input
                ref={csvInputRef}
                type="file"
                accept=".csv,text/csv"
                className="hidden"
                onChange={(e) => void handleCsvImport(e)}
              />
              <Button
                type="button"
                variant="outline"
                className="w-full sm:w-auto"
                disabled={bulkImportMutation.isPending}
                onClick={() => csvInputRef.current?.click()}
              >
                {bulkImportMutation.isPending ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Upload className="h-4 w-4" />
                )}
                Pilih File CSV
              </Button>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Student Management List */}
      <Card className="min-w-0">
        <CardHeader className="gap-3">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <CardTitle>Daftar Siswa &amp; Guru (0–{APP_CONSTANTS.MAX_POINTS} Poin)</CardTitle>
              <CardDescription>
                Total {filteredMembers.length} dari {members.length} anggota terdaftar.
              </CardDescription>
            </div>
            <div className="flex w-full flex-col gap-2 sm:w-auto sm:flex-row sm:items-center">
              <select
                aria-label="Filter tipe anggota"
                value={filterType}
                onChange={(e) =>
                  setFilterType(
                    e.target.value === 'siswa' || e.target.value === 'guru' ? e.target.value : 'all'
                  )
                }
                className="h-9 w-full sm:w-auto rounded-md border border-input bg-background px-2.5 text-sm text-foreground"
              >
                <option value="all">Semua Tipe</option>
                <option value="siswa">Siswa</option>
                <option value="guru">Guru</option>
              </select>
              <div className="relative w-full sm:w-64">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  placeholder="Cari NISN, nama, kelas, UID..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="pl-8"
                />
              </div>
            </div>
          </div>
        </CardHeader>
        <CardContent>
          {usersQuery.isLoading ? (
            <TableSkeleton rows={6} cols={4} />
          ) : usersQuery.isError ? (
            <ErrorState
              message={usersQuery.error.message}
              onRetry={() => void usersQuery.refetch()}
            />
          ) : filteredMembers.length === 0 ? (
            <EmptyState
              title="Tidak ada anggota ditemukan"
              description="Tambahkan data siswa/guru secara manual atau import melalui CSV."
            />
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>NISN / NIP</TableHead>
                  <TableHead>Nama &amp; Identitas</TableHead>
                  <TableHead>Poin &amp; Status Sanksi</TableHead>
                  <TableHead className="text-right">Aksi</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filteredMembers.map((m) => {
                  const pct = Math.min(100, Math.round((m.points / APP_CONSTANTS.MAX_POINTS) * 100));
                  return (
                    <TableRow key={m.nisn}>
                      <TableCell className="font-mono text-xs">{m.nisn}</TableCell>
                      <TableCell>
                        <div className="flex items-center gap-2">
                          <span className="font-medium">{m.name}</span>
                          {m.type === 'guru' && <Badge variant="info">Guru</Badge>}
                        </div>
                        <div className="text-xs text-muted-foreground">
                          {m.kelas || '-'} • UID:{' '}
                          <span className="font-mono">{m.uid || 'Belum terpasang'}</span>
                        </div>
                      </TableCell>
                      <TableCell>
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-xs font-semibold">
                            {m.points} / {APP_CONSTANTS.MAX_POINTS} pt
                          </span>
                          <SanctionBadge level={m.sanction.level} label={m.sanction.label} />
                        </div>
                        <div className="mt-1.5 h-1.5 w-36 overflow-hidden rounded-full bg-muted">
                          <div
                            className={
                              m.points >= 151
                                ? 'h-full bg-red-500'
                                : m.points >= 36
                                  ? 'h-full bg-amber-500'
                                  : 'h-full bg-emerald-500'
                            }
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                      </TableCell>
                      <TableCell className="text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={() => handleEditMember(m)}
                          >
                            <Pencil className="h-3.5 w-3.5" />
                            Edit
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            variant="destructive"
                            onClick={() => setDeleteTarget(m)}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                            Hapus
                          </Button>
                        </div>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      {/* ESP32 UID Scanner Dialog */}
      <Dialog open={scanDialogOpen} onOpenChange={(o) => void handleCloseScanner(o)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <CreditCard className="h-5 w-5 text-sky-500" />
              Mode Scan Kartu RFID (ESP32)
            </DialogTitle>
            <DialogDescription>
              Tempelkan kartu RFID baru pada pembaca ESP32. UID akan terisi otomatis tanpa mencatat
              absensi.
            </DialogDescription>
          </DialogHeader>

          <div className="flex flex-col items-center gap-3 rounded-xl border border-border bg-muted/40 px-4 py-8 text-center">
            <div className="flex h-14 w-14 items-center justify-center rounded-full bg-sky-500/15 text-sky-500">
              <Radio className="h-7 w-7 animate-pulse" />
            </div>
            <div className="space-y-1">
              <p className="text-sm font-semibold">
                {scanner.isStarting ? 'Mengaktifkan mode scan...' : 'Menunggu tap kartu di ESP32...'}
              </p>
              <p className="font-mono text-xs text-muted-foreground">
                Sisa waktu: {scanner.remainingSeconds} detik (polling tiap 1,5 detik)
              </p>
            </div>
          </div>

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => void handleCloseScanner(false)}
            >
              Batalkan Scan
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Delete Student ConfirmDialog */}
      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(null);
        }}
        risk="danger"
        title="Hapus Data Anggota?"
        description={`Anggota ${deleteTarget?.name} (NISN: ${deleteTarget?.nisn}) beserta pemetaan kartu RFID-nya akan dihapus permanen.`}
        confirmLabel="Ya, Hapus"
        onConfirm={handleDeleteConfirm}
      />
    </div>
  );
}
