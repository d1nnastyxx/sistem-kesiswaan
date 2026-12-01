import * as React from 'react';
import { Loader2, Settings2, ShieldAlert, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { ConfirmPasswordDialog } from '@/components/shared/ConfirmPasswordDialog';
import {
  useAuthSessionQuery,
  useClearCriticalLogMutation,
  useSaveConfigMutation
} from '@/hooks/use-api-queries';
import { getWibDate } from '@/lib/utils';
import { systemConfigSchema } from '@/schemas';

interface SystemConfigSectionProps {
  isRoot: boolean;
  attendanceDate: string;
}

type CriticalLogTarget = 'attendance' | 'violations' | 'reports' | 'audit_staff';

const CRITICAL_TARGETS: Array<{
  target: CriticalLogTarget;
  label: string;
  description: string;
}> = [
  {
    target: 'attendance',
    label: 'Hapus Absensi (Tanggal Terpilih)',
    description: 'Menghapus seluruh catatan absensi pada tanggal yang dipilih.'
  },
  {
    target: 'violations',
    label: 'Hapus Log Pelanggaran',
    description: 'Menghapus seluruh riwayat pelanggaran & penghargaan dari database.'
  },
  {
    target: 'reports',
    label: 'Hapus Log Laporan Rahasia',
    description: 'Menghapus seluruh laporan rahasia beserta referensi buktinya.'
  },
  {
    target: 'audit_staff',
    label: 'Hapus Audit Log',
    description: 'Membersihkan seluruh riwayat audit staff (aksi penghapusan ini tetap dicatat).'
  }
];

export function SystemConfigSection({ isRoot, attendanceDate }: SystemConfigSectionProps) {
  const sessionQuery = useAuthSessionQuery();
  const saveConfigMutation = useSaveConfigMutation();
  const clearCriticalMutation = useClearCriticalLogMutation();

  const [lateLimit, setLateLimit] = React.useState('07:00');
  const [checkoutStart, setCheckoutStart] = React.useState('14:00');
  const [duplicateGapMin, setDuplicateGapMin] = React.useState('5');
  const [latePoints, setLatePoints] = React.useState('10');
  const [maxReportsPerDay, setMaxReportsPerDay] = React.useState('3');
  const [hydrated, setHydrated] = React.useState(false);

  const [logDate, setLogDate] = React.useState(() => attendanceDate || getWibDate());
  const [pendingClear, setPendingClear] = React.useState<CriticalLogTarget | null>(null);

  React.useEffect(() => {
    if (attendanceDate) setLogDate(attendanceDate);
  }, [attendanceDate]);

  React.useEffect(() => {
    const cfg = sessionQuery.data?.config;
    if (cfg && !hydrated) {
      setLateLimit(cfg.lateLimit);
      setCheckoutStart(cfg.checkoutStart);
      setDuplicateGapMin(String(cfg.duplicateGapMin));
      setLatePoints(String(cfg.latePoints));
      setMaxReportsPerDay(String(cfg.maxReportsPerDay));
      setHydrated(true);
    }
  }, [sessionQuery.data?.config, hydrated]);

  const handleSaveConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = systemConfigSchema.safeParse({
      lateLimit,
      checkoutStart,
      duplicateGapMin,
      latePoints,
      maxReportsPerDay
    });
    if (!parsed.success) {
      toast.error(parsed.error.issues[0]?.message || 'Konfigurasi tidak valid.');
      return;
    }
    try {
      await saveConfigMutation.mutateAsync(parsed.data);
      toast.success('Pengaturan absensi & sistem berhasil disimpan.');
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Gagal menyimpan pengaturan.');
    }
  };

  const handleConfirmClearLog = async (confirmPassword: string) => {
    if (!pendingClear) return;
    await clearCriticalMutation.mutateAsync({
      target: pendingClear,
      date: pendingClear === 'attendance' ? logDate : undefined,
      confirmPassword
    });
    toast.success(`Log ${pendingClear} berhasil dibersihkan.`);
  };

  const activeTargetInfo = CRITICAL_TARGETS.find((c) => c.target === pendingClear);

  return (
    <div className="min-w-0 space-y-4">
      <Card className="min-w-0">
        <CardHeader>
          <div className="flex items-center gap-2">
            <Settings2 className="h-5 w-5 text-sky-600 dark:text-sky-400" />
            <div>
              <CardTitle>Pengaturan Jam Absensi &amp; Batasan Sistem</CardTitle>
              <CardDescription>
                Parameter ini juga disinkronkan ke perangkat ESP32 pada siklus sync berikutnya.
              </CardDescription>
            </div>
          </div>
        </CardHeader>
        <CardContent>
          <form onSubmit={(e) => void handleSaveConfig(e)} className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
            <div className="space-y-1.5">
              <Label htmlFor="cfg-late">Batas Jam Masuk (WIB)</Label>
              <Input
                id="cfg-late"
                type="time"
                value={lateLimit}
                onChange={(e) => setLateLimit(e.target.value)}
                required
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="cfg-out">Mulai Jam Pulang (WIB)</Label>
              <Input
                id="cfg-out"
                type="time"
                value={checkoutStart}
                onChange={(e) => setCheckoutStart(e.target.value)}
                required
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="cfg-gap">Jeda Tap Duplikat (Menit)</Label>
              <Input
                id="cfg-gap"
                type="number"
                min={0}
                max={120}
                value={duplicateGapMin}
                onChange={(e) => setDuplicateGapMin(e.target.value)}
                required
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="cfg-pts">Poin Terlambat Otomatis</Label>
              <Input
                id="cfg-pts"
                type="number"
                min={0}
                max={100}
                value={latePoints}
                onChange={(e) => setLatePoints(e.target.value)}
                required
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="cfg-maxrep">Maks Laporan / Hari</Label>
              <Input
                id="cfg-maxrep"
                type="number"
                min={0}
                max={50}
                value={maxReportsPerDay}
                onChange={(e) => setMaxReportsPerDay(e.target.value)}
                required
              />
            </div>
            <div className="sm:col-span-2 lg:col-span-5">
              <Button type="submit" className="w-full sm:w-auto" disabled={saveConfigMutation.isPending}>
                {saveConfigMutation.isPending && <Loader2 className="h-4 w-4 animate-spin" />}
                Simpan Pengaturan Sistem
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>

      {isRoot && (
        <Card className="min-w-0 border-destructive/30">
          <CardHeader>
            <div className="flex items-center gap-2">
              <ShieldAlert className="h-5 w-5 text-destructive" />
              <div>
                <CardTitle>Pembersihan Log Penting (Khusus Root Admin)</CardTitle>
                <CardDescription>
                  Operasi destruktif. Memerlukan persetujuan eksplisit, konfirmasi password Root
                  Admin, dan tercatat di Audit Log.
                </CardDescription>
              </div>
            </div>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="flex flex-wrap items-end gap-3">
              <div className="w-full space-y-1.5 sm:w-auto">
                <Label htmlFor="clog-date">Tanggal Target (untuk Hapus Absensi)</Label>
                <Input
                  id="clog-date"
                  type="date"
                  value={logDate}
                  onChange={(e) => setLogDate(e.target.value)}
                  className="w-full sm:w-48"
                />
              </div>
            </div>
            <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
              {CRITICAL_TARGETS.map((item) => (
                <Button
                  key={item.target}
                  type="button"
                  variant="destructive"
                  className="justify-start"
                  onClick={() => setPendingClear(item.target)}
                >
                  <Trash2 className="h-4 w-4 shrink-0" />
                  <span className="truncate">{item.label}</span>
                </Button>
              ))}
            </div>
          </CardContent>
        </Card>
      )}

      <ConfirmPasswordDialog
        open={Boolean(pendingClear)}
        onOpenChange={(open) => {
          if (!open) setPendingClear(null);
        }}
        risk="danger"
        title={activeTargetInfo?.label || 'Hapus Log Penting'}
        description={
          pendingClear === 'attendance'
            ? `Seluruh catatan absensi pada tanggal ${logDate} akan dihapus permanen.\nPastikan Anda sudah mengunduh backup terlebih dahulu.`
            : `${activeTargetInfo?.description ?? ''}\nPastikan Anda sudah mengunduh backup terlebih dahulu.`
        }
        passwordLabel="Password Root Admin"
        requireAcknowledgment="Saya memahami data yang dihapus tidak dapat dikembalikan tanpa file backup."
        confirmLabel="Hapus Permanen"
        onConfirm={handleConfirmClearLog}
      />
    </div>
  );
}
