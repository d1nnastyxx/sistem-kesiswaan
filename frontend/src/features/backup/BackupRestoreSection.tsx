import * as React from 'react';
import { DatabaseBackup, Download, FileCheck2, Upload } from 'lucide-react';
import { toast } from 'sonner';
import type { BackupMode } from '@shared/api';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { ConfirmPasswordDialog } from '@/components/shared/ConfirmPasswordDialog';
import { useDownloadBackupMutation, useRestoreBackupMutation } from '@/hooks/use-api-queries';
import { downloadJsonFile } from '@/lib/utils';

interface ParsedSnapshotPreview {
  raw: Record<string, unknown>;
  fileName: string;
  createdAt: string;
  createdBy: string;
  schema: string;
  counts?: {
    members?: number;
    staff?: number;
    attendanceDays?: number;
    violations?: number;
    reports?: number;
  };
}

export function BackupRestoreSection() {
  const downloadMutation = useDownloadBackupMutation();
  const restoreMutation = useRestoreBackupMutation();

  const [attFrom, setAttFrom] = React.useState('');
  const [attTo, setAttTo] = React.useState('');
  const [restoreMode, setRestoreMode] = React.useState<BackupMode>('replace');

  const [downloadDialogOpen, setDownloadDialogOpen] = React.useState(false);
  const [pendingRestore, setPendingRestore] = React.useState<ParsedSnapshotPreview | null>(null);
  const fileInputRef = React.useRef<HTMLInputElement>(null);

  const handleDownloadConfirm = async (confirmPassword: string) => {
    const snapshot = await downloadMutation.mutateAsync({
      confirmPassword,
      attFrom: attFrom || undefined,
      attTo: attTo || undefined
    });
    const datePart = String(snapshot.createdAt || '').slice(0, 10) || 'snapshot';
    downloadJsonFile(snapshot, `backup-kesiswaan-${datePart}.json`);
    toast.success(
      `Backup diunduh (${snapshot.counts.members} anggota, ${snapshot.counts.attendanceDays} hari absensi).`
    );
  };

  const handleSelectBackupFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const parsed: unknown = JSON.parse(await file.text());
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        toast.error('File backup bukan objek JSON yang valid.');
        return;
      }
      const obj = parsed as Record<string, unknown>;
      setPendingRestore({
        raw: obj,
        fileName: file.name,
        createdAt: String(obj.createdAt ?? '-'),
        createdBy: String(obj.createdBy ?? '-'),
        schema: String(obj.schema ?? '-'),
        counts:
          obj.counts && typeof obj.counts === 'object'
            ? (obj.counts as ParsedSnapshotPreview['counts'])
            : undefined
      });
    } catch {
      toast.error('Gagal membaca file: bukan format JSON yang valid.');
    } finally {
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleRestoreConfirm = async (confirmPassword: string) => {
    if (!pendingRestore) return;
    const res = await restoreMutation.mutateAsync({
      snapshot: pendingRestore.raw,
      mode: restoreMode,
      confirmPassword
    });
    toast.success(
      `Restore berhasil (${res.mode}): ${res.restored.members} anggota, ${res.restored.staff} staff, ${res.restored.attendanceDays} hari absensi.`
    );
    setPendingRestore(null);
  };

  return (
    <Card className="min-w-0">
      <CardHeader>
        <div className="flex items-center gap-2">
          <DatabaseBackup className="h-5 w-5 text-sky-600 dark:text-sky-400" />
          <div>
            <CardTitle>Backup &amp; Restore Database (Khusus Root Admin)</CardTitle>
            <CardDescription>
              Snapshot JSON berisi seluruh data (siswa, staff, undangan, absensi, pelanggaran,
              laporan, alat, konfigurasi, audit). Wajib konfirmasi password Root Admin &amp;
              tercatat di Audit Log.
            </CardDescription>
          </div>
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="space-y-1.5">
            <Label htmlFor="bk-from">Absensi Dari Tanggal (Opsional)</Label>
            <Input
              id="bk-from"
              type="date"
              value={attFrom}
              onChange={(e) => setAttFrom(e.target.value)}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="bk-to">Absensi Sampai Tanggal (Opsional)</Label>
            <Input
              id="bk-to"
              type="date"
              value={attTo}
              onChange={(e) => setAttTo(e.target.value)}
            />
          </div>
          <div className="flex items-end sm:col-span-2">
            <Button
              type="button"
              className="w-full sm:w-auto"
              onClick={() => setDownloadDialogOpen(true)}
            >
              <Download className="h-4 w-4" />
              Download Backup Snapshot JSON
            </Button>
          </div>
        </div>

        <div className="flex flex-col gap-3 rounded-lg border border-border bg-muted/40 p-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="space-y-1">
            <div className="flex items-center gap-2 text-sm font-medium">
              <FileCheck2 className="h-4 w-4 text-muted-foreground" />
              Restore dari Snapshot JSON
            </div>
            <label className="flex cursor-pointer items-center gap-2 text-xs text-muted-foreground">
              <input
                type="checkbox"
                checked={restoreMode === 'merge'}
                onChange={(e) => setRestoreMode(e.target.checked ? 'merge' : 'replace')}
                className="h-4 w-4 rounded border-input accent-primary"
              />
              <span>
                Mode gabung (<strong>merge</strong> — menimpa data yang sama tanpa menghapus data
                lain)
              </span>
            </label>
          </div>

          <div>
            <input
              ref={fileInputRef}
              type="file"
              accept=".json,application/json"
              className="hidden"
              onChange={(e) => void handleSelectBackupFile(e)}
            />
            <Button
              type="button"
              variant="destructive"
              className="w-full sm:w-auto"
              onClick={() => fileInputRef.current?.click()}
            >
              <Upload className="h-4 w-4" />
              Pilih File &amp; Restore
            </Button>
          </div>
        </div>
      </CardContent>

      <ConfirmPasswordDialog
        open={downloadDialogOpen}
        onOpenChange={setDownloadDialogOpen}
        risk="warning"
        title="Download Backup Snapshot JSON"
        description="Snapshot berisi data sensitif termasuk hash password dan konfigurasi WiFi. Simpan di lokasi yang aman."
        passwordLabel="Password Root Admin"
        confirmLabel="Unduh Snapshot"
        onConfirm={handleDownloadConfirm}
      />

      <ConfirmPasswordDialog
        open={Boolean(pendingRestore)}
        onOpenChange={(open) => {
          if (!open) setPendingRestore(null);
        }}
        risk="danger"
        title={`Restore Snapshot (${restoreMode.toUpperCase()})`}
        description={
          pendingRestore
            ? `${
                restoreMode === 'replace'
                  ? 'PERINGATAN: Mode REPLACE akan MENGHAPUS seluruh data saat ini lalu menggantinya dengan isi backup.'
                  : 'Mode MERGE akan menimpa data yang sama tanpa menghapus koleksi lain.'
              }\n\nFile: ${pendingRestore.fileName}\nDibuat: ${pendingRestore.createdAt} oleh ${pendingRestore.createdBy}${
                pendingRestore.counts
                  ? `\nIsi: ${pendingRestore.counts.members ?? 0} anggota, ${pendingRestore.counts.staff ?? 0} staff, ${pendingRestore.counts.attendanceDays ?? 0} hari absensi`
                  : ''
              }`
            : ''
        }
        passwordLabel="Password Root Admin"
        requireAcknowledgment={
          restoreMode === 'replace'
            ? 'Saya mengerti mode REPLACE akan menimpa seluruh database produksi.'
            : 'Saya ingin melanjutkan restore mode MERGE pada database produksi.'
        }
        confirmLabel="Jalankan Restore"
        onConfirm={handleRestoreConfirm}
      />
    </Card>
  );
}
