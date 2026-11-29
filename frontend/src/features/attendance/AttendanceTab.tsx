import * as React from 'react';
import { Copy, Download, RefreshCw, Search } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow
} from '@/components/ui/table';
import { EmptyState, ErrorState, TableSkeleton } from '@/components/feedback/FeedbackStates';
import { AttendanceStatusBadge } from '@/components/shared/StatusBadge';
import { useAttendanceRecapQuery } from '@/hooks/use-api-queries';
import { apiClient } from '@/lib/api-client';
import { copyTextToClipboard, downloadBlobFile } from '@/lib/utils';

interface AttendanceTabProps {
  selectedDate: string;
  onDateChange: (date: string) => void;
}

export function AttendanceTab({ selectedDate, onDateChange }: AttendanceTabProps) {
  const [kelasFilter, setKelasFilter] = React.useState('');
  const [appliedKelas, setAppliedKelas] = React.useState('');
  const [searchQuery, setSearchQuery] = React.useState('');
  const [downloadingCsv, setDownloadingCsv] = React.useState(false);

  const recapQuery = useAttendanceRecapQuery(selectedDate, appliedKelas);
  const records = recapQuery.data?.records ?? [];
  const activeDate = recapQuery.data?.date || selectedDate;

  React.useEffect(() => {
    if (recapQuery.data?.date && !selectedDate) {
      onDateChange(recapQuery.data.date);
    }
  }, [recapQuery.data?.date, selectedDate, onDateChange]);

  const filteredRecords = React.useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return records;
    return records.filter(
      (r) =>
        r.name.toLowerCase().includes(q) ||
        r.nisn.toLowerCase().includes(q) ||
        r.kelas.toLowerCase().includes(q) ||
        r.status.toLowerCase().includes(q)
    );
  }, [records, searchQuery]);

  const stats = React.useMemo(() => {
    let hadir = 0;
    let terlambat = 0;
    let sakitIzin = 0;
    let belumAlfa = 0;
    for (const r of records) {
      if (r.status === 'HADIR') hadir++;
      else if (r.status === 'TERLAMBAT') terlambat++;
      else if (r.status === 'SAKIT' || r.status === 'IZIN') sakitIzin++;
      else belumAlfa++;
    }
    return { total: records.length, hadir, terlambat, sakitIzin, belumAlfa };
  }, [records]);

  const handleApplyFilter = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = kelasFilter.trim();
    if (trimmed === appliedKelas) {
      void recapQuery.refetch();
    } else {
      setAppliedKelas(trimmed);
    }
  };

  const handleCopyWhatsApp = async () => {
    const kls = appliedKelas.trim().toUpperCase() || kelasFilter.trim().toUpperCase() || 'SEMUA KELAS';
    const hadir = records.filter((r) => r.status === 'HADIR').length;
    const telat = records.filter((r) => r.status === 'TERLAMBAT');
    const sakitIzin = records.filter((r) => r.status === 'SAKIT' || r.status === 'IZIN');
    const belum = records.filter((r) => r.status === 'BELUM_TAP' || r.status === 'ALFA');

    const text =
      `*REKAP ABSENSI ${kls}*\n` +
      `Tanggal: ${activeDate}\n` +
      `Hadir Tepat Waktu: ${hadir}\n` +
      `Terlambat (${telat.length}): ${telat.map((x) => x.name).join(', ') || '-'}\n` +
      `Sakit/Izin (${sakitIzin.length}): ${sakitIzin.map((x) => `${x.name} (${x.status})`).join(', ') || '-'}\n` +
      `Belum Tap/Alfa (${belum.length}): ${belum.map((x) => x.name).join(', ') || '-'}`;

    try {
      await copyTextToClipboard(text);
      toast.success('Format rekap WhatsApp disalin ke clipboard!');
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Gagal menyalin ke clipboard.');
    }
  };

  const handleDownloadCsv = async () => {
    setDownloadingCsv(true);
    try {
      const qs = new URLSearchParams({
        format: 'csv',
        date: activeDate,
        kelas: appliedKelas.trim()
      });
      const { blob } = await apiClient.downloadBlob(`/attendance?${qs.toString()}`);
      const safeKelas = appliedKelas.trim().toUpperCase().replace(/[^A-Z0-9-]/g, '');
      downloadBlobFile(blob, `rekap-${activeDate}${safeKelas ? `-${safeKelas}` : ''}.csv`);
      toast.success('File CSV rekap absensi berhasil diunduh.');
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Gagal mengunduh CSV.');
    } finally {
      setDownloadingCsv(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Card>
          <CardContent className="p-4">
            <div className="text-xs text-muted-foreground">Hadir Tepat Waktu</div>
            <div className="mt-1 text-2xl font-bold text-emerald-600 dark:text-emerald-400">
              {stats.hadir}
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4">
            <div className="text-xs text-muted-foreground">Terlambat</div>
            <div className="mt-1 text-2xl font-bold text-amber-600 dark:text-amber-400">
              {stats.terlambat}
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4">
            <div className="text-xs text-muted-foreground">Sakit / Izin</div>
            <div className="mt-1 text-2xl font-bold text-sky-600 dark:text-sky-400">
              {stats.sakitIzin}
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4">
            <div className="text-xs text-muted-foreground">Belum Tap / Alfa</div>
            <div className="mt-1 text-2xl font-bold text-red-600 dark:text-red-400">
              {stats.belumAlfa}
            </div>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader className="gap-4">
          <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
            <div>
              <CardTitle>Rekap Absensi Harian</CardTitle>
              <CardDescription>
                Menampilkan {filteredRecords.length} dari {records.length} siswa pada tanggal{' '}
                {activeDate || '-'}.
              </CardDescription>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => void handleCopyWhatsApp()}
                disabled={recapQuery.isLoading}
              >
                <Copy className="h-4 w-4" />
                Salin Format WA
              </Button>
              <Button
                type="button"
                size="sm"
                onClick={() => void handleDownloadCsv()}
                disabled={downloadingCsv || recapQuery.isLoading}
              >
                <Download className="h-4 w-4" />
                {downloadingCsv ? 'Mengunduh...' : 'Download CSV'}
              </Button>
            </div>
          </div>

          <form onSubmit={handleApplyFilter} className="flex flex-wrap items-center gap-2">
            <Input
              type="date"
              aria-label="Tanggal absensi"
              value={activeDate}
              onChange={(e) => onDateChange(e.target.value)}
              className="w-full sm:w-44"
            />
            <Input
              placeholder="Filter Kelas (mis. XII-A)"
              aria-label="Filter kelas"
              value={kelasFilter}
              onChange={(e) => setKelasFilter(e.target.value)}
              className="w-full sm:w-44"
            />
            <Button type="submit" variant="secondary" disabled={recapQuery.isFetching}>
              <RefreshCw className={`h-4 w-4 ${recapQuery.isFetching ? 'animate-spin' : ''}`} />
              Muat
            </Button>
            <div className="relative flex-1 min-w-[180px]">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                placeholder="Cari nama / NISN / status..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="pl-8"
              />
            </div>
          </form>
        </CardHeader>

        <CardContent>
          {recapQuery.isLoading ? (
            <TableSkeleton rows={6} cols={6} />
          ) : recapQuery.isError ? (
            <ErrorState
              message={recapQuery.error.message}
              onRetry={() => void recapQuery.refetch()}
            />
          ) : filteredRecords.length === 0 ? (
            <EmptyState
              title="Belum ada data absensi"
              description="Tidak ditemukan data siswa yang cocok dengan filter tanggal atau kelas saat ini."
            />
          ) : (
            <>
              {/* Desktop Table */}
              <div className="hidden md:block">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>NISN</TableHead>
                      <TableHead>Nama</TableHead>
                      <TableHead>Kelas</TableHead>
                      <TableHead>Status</TableHead>
                      <TableHead>Masuk</TableHead>
                      <TableHead>Pulang</TableHead>
                      <TableHead>Catatan</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {filteredRecords.map((r) => (
                      <TableRow key={r.nisn}>
                        <TableCell className="font-mono text-xs">{r.nisn}</TableCell>
                        <TableCell className="font-medium">{r.name}</TableCell>
                        <TableCell>{r.kelas}</TableCell>
                        <TableCell>
                          <AttendanceStatusBadge status={r.status} />
                        </TableCell>
                        <TableCell className="font-mono text-xs">{r.checkIn}</TableCell>
                        <TableCell className="font-mono text-xs">{r.checkOut}</TableCell>
                        <TableCell className="text-xs text-muted-foreground">
                          {r.notes || (r.lateMinutes > 0 ? `Terlambat ${r.lateMinutes} mnt` : '-')}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>

              {/* Mobile Card List */}
              <div className="space-y-2.5 md:hidden">
                {filteredRecords.map((r) => (
                  <div
                    key={r.nisn}
                    className="rounded-lg border border-border bg-card p-3.5 shadow-2xs"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="font-medium text-sm">{r.name}</div>
                        <div className="font-mono text-xs text-muted-foreground">
                          {r.nisn} • {r.kelas}
                        </div>
                      </div>
                      <AttendanceStatusBadge status={r.status} />
                    </div>
                    <div className="mt-2.5 flex items-center gap-4 text-xs text-muted-foreground">
                      <span>
                        Masuk: <strong className="font-mono text-foreground">{r.checkIn}</strong>
                      </span>
                      <span>
                        Pulang: <strong className="font-mono text-foreground">{r.checkOut}</strong>
                      </span>
                    </div>
                    {r.notes && (
                      <p className="mt-1.5 text-xs text-muted-foreground">{r.notes}</p>
                    )}
                  </div>
                ))}
              </div>
            </>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
