import * as React from 'react';
import {
  Cpu,
  CreditCard,
  Loader2,
  RefreshCw,
  Trash2,
  Wifi
} from 'lucide-react';
import { toast } from 'sonner';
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
import { EmptyState, ErrorState, TableSkeleton } from '@/components/feedback/FeedbackStates';
import { ConfirmDialog } from '@/components/shared/ConfirmDialog';
import {
  useClearUnknownLogsMutation,
  useDeviceStatusQuery,
  useSaveWifiMutation
} from '@/hooks/use-api-queries';
import { isDeviceOnline } from '@/lib/utils';
import { wifiConfigSchema, type WifiConfigInput } from '@/schemas';

interface Esp32DeviceSectionProps {
  isRoot: boolean;
  onUseUid: (uid: string) => void;
}

const EMPTY_WIFI: WifiConfigInput = {
  p1_ssid: '',
  p1_pass: '',
  p2_ssid: '',
  p2_pass: '',
  b1_ssid: '',
  b1_pass: '',
  b2_ssid: '',
  b2_pass: '',
  b3_ssid: '',
  b3_pass: ''
};

export function Esp32DeviceSection({ isRoot, onUseUid }: Esp32DeviceSectionProps) {
  const deviceQuery = useDeviceStatusQuery(true, true);
  const saveWifiMutation = useSaveWifiMutation();
  const clearUnknownMutation = useClearUnknownLogsMutation();

  const devices = deviceQuery.data?.devices ?? [];
  const unknownLogs = deviceQuery.data?.unknownLogs ?? [];

  const [wifiForm, setWifiForm] = React.useState<WifiConfigInput>(EMPTY_WIFI);
  const [wifiHydrated, setWifiHydrated] = React.useState(false);
  const [clearUnknownOpen, setClearUnknownOpen] = React.useState(false);

  React.useEffect(() => {
    if (isRoot && deviceQuery.data?.wifi && !wifiHydrated) {
      const w = deviceQuery.data.wifi;
      setWifiForm({
        p1_ssid: w.p1_ssid || '',
        p1_pass: w.p1_pass || '',
        p2_ssid: w.p2_ssid || '',
        p2_pass: w.p2_pass || '',
        b1_ssid: w.b1_ssid || '',
        b1_pass: w.b1_pass || '',
        b2_ssid: w.b2_ssid || '',
        b2_pass: w.b2_pass || '',
        b3_ssid: w.b3_ssid || '',
        b3_pass: w.b3_pass || ''
      });
      setWifiHydrated(true);
    }
  }, [isRoot, deviceQuery.data?.wifi, wifiHydrated]);

  const handleSaveWifi = async (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = wifiConfigSchema.safeParse(wifiForm);
    if (!parsed.success) {
      toast.error(parsed.error.issues[0]?.message || 'Konfigurasi WiFi tidak valid.');
      return;
    }
    try {
      await saveWifiMutation.mutateAsync(parsed.data);
      toast.success('Konfigurasi Multi-WiFi tersimpan! ESP32 akan menyinkronkan otomatis.');
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Gagal menyimpan Multi-WiFi.');
    }
  };

  const handleClearUnknown = async () => {
    await clearUnknownMutation.mutateAsync();
    toast.success('Log kartu tidak dikenal berhasil dibersihkan.');
  };

  const wifiSlots: Array<{
    label: string;
    ssidKey: keyof WifiConfigInput;
    passKey: keyof WifiConfigInput;
    placeholder: string;
  }> = [
    { label: 'Prioritas 1', ssidKey: 'p1_ssid', passKey: 'p1_pass', placeholder: 'WiFi Utama 1' },
    { label: 'Prioritas 2', ssidKey: 'p2_ssid', passKey: 'p2_pass', placeholder: 'WiFi Utama 2' },
    { label: 'Cadangan 1', ssidKey: 'b1_ssid', passKey: 'b1_pass', placeholder: 'WiFi Cadangan 1' },
    { label: 'Cadangan 2', ssidKey: 'b2_ssid', passKey: 'b2_pass', placeholder: 'WiFi Cadangan 2' },
    { label: 'Cadangan 3', ssidKey: 'b3_ssid', passKey: 'b3_pass', placeholder: 'WiFi Cadangan 3' }
  ];

  return (
    <div className="min-w-0 space-y-4">
      {/* Multi-Device Monitoring */}
      <Card className="min-w-0">
        <CardHeader>
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center gap-2">
              <Cpu className="h-5 w-5 text-sky-600 dark:text-sky-400" />
              <div>
                <CardTitle>Monitoring Alat ESP32 (Multi-Device)</CardTitle>
                <CardDescription>
                  Diperbarui otomatis setiap 15 detik. Alat dianggap online jika sinkronisasi &le;
                  10 menit terakhir.
                </CardDescription>
              </div>
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => void deviceQuery.refetch()}
              disabled={deviceQuery.isFetching}
            >
              <RefreshCw className={`h-4 w-4 ${deviceQuery.isFetching ? 'animate-spin' : ''}`} />
              Refresh Alat
            </Button>
          </div>
        </CardHeader>
        <CardContent>
          {deviceQuery.isLoading ? (
            <TableSkeleton rows={3} cols={6} />
          ) : deviceQuery.isError ? (
            <ErrorState
              message={deviceQuery.error.message}
              onRetry={() => void deviceQuery.refetch()}
            />
          ) : devices.length === 0 ? (
            <EmptyState
              title="Belum ada alat ESP32 terhubung"
              description="Perangkat akan muncul otomatis setelah melakukan sync atau heartbeat."
            />
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Device ID</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>IP Lokal</TableHead>
                  <TableHead>Antrean Offline</TableHead>
                  <TableHead>UID Terakhir</TableHead>
                  <TableHead>Terakhir Sync</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {devices.map((d) => {
                  const online = isDeviceOnline(d.lastSeen);
                  return (
                    <TableRow key={d.deviceId}>
                      <TableCell className="font-mono text-xs font-semibold">
                        {d.deviceId}
                      </TableCell>
                      <TableCell>
                        <Badge variant={online ? 'success' : 'muted'}>
                          {online ? 'Online' : 'Offline'}
                        </Badge>
                      </TableCell>
                      <TableCell className="font-mono text-xs">{d.ip || '-'}</TableCell>
                      <TableCell>
                        <Badge variant={d.bufferCount > 0 ? 'warning' : 'secondary'}>
                          {Number(d.bufferCount || 0)} data
                        </Badge>
                      </TableCell>
                      <TableCell className="font-mono text-xs">{d.lastUid || '-'}</TableCell>
                      <TableCell className="font-mono text-xs text-muted-foreground">
                        {d.lastSeen || '-'}
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      {/* Multi-WiFi Config (Root Only) */}
      {isRoot && (
        <Card className="min-w-0">
          <CardHeader>
            <div className="flex items-center gap-2">
              <Wifi className="h-5 w-5 text-emerald-600 dark:text-emerald-400" />
              <div>
                <CardTitle>Pengaturan Multi-WiFi ESP32 (Khusus Root Admin)</CardTitle>
                <CardDescription>
                  2 jaringan prioritas &amp; 3 cadangan. ESP32 menarik daftar ini saat boot atau
                  sinkronisasi berkala.
                </CardDescription>
              </div>
            </div>
          </CardHeader>
          <CardContent>
            <form onSubmit={(e) => void handleSaveWifi(e)} className="space-y-4">
              <div className="grid min-w-0 gap-3 md:grid-cols-2">
                {wifiSlots.map((slot) => (
                  <React.Fragment key={slot.ssidKey}>
                    <div className="space-y-1.5">
                      <Label htmlFor={`wifi-${slot.ssidKey}`}>{slot.label} — SSID</Label>
                      <Input
                        id={`wifi-${slot.ssidKey}`}
                        maxLength={32}
                        value={wifiForm[slot.ssidKey]}
                        onChange={(e) =>
                          setWifiForm((prev) => ({ ...prev, [slot.ssidKey]: e.target.value }))
                        }
                        placeholder={slot.placeholder}
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor={`wifi-${slot.passKey}`}>{slot.label} — Password</Label>
                      <Input
                        id={`wifi-${slot.passKey}`}
                        type="password"
                        maxLength={64}
                        value={wifiForm[slot.passKey]}
                        onChange={(e) =>
                          setWifiForm((prev) => ({ ...prev, [slot.passKey]: e.target.value }))
                        }
                        placeholder={`Password ${slot.label}`}
                      />
                    </div>
                  </React.Fragment>
                ))}
              </div>
              <Button type="submit" className="w-full sm:w-auto" disabled={saveWifiMutation.isPending}>
                {saveWifiMutation.isPending && <Loader2 className="h-4 w-4 animate-spin" />}
                Simpan Konfigurasi Multi-WiFi
              </Button>
            </form>
          </CardContent>
        </Card>
      )}

      {/* Unknown Card Logs */}
      <Card className="min-w-0">
        <CardHeader>
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center gap-2">
              <CreditCard className="h-5 w-5 text-amber-600 dark:text-amber-400" />
              <div>
                <CardTitle>Log Kartu Tidak Dikenal</CardTitle>
                <CardDescription>
                  Kartu RFID yang ditap tetapi belum terdaftar. Klik &ldquo;Pakai UID&rdquo; untuk
                  mengisi otomatis ke formulir siswa.
                </CardDescription>
              </div>
            </div>
            <Button
              type="button"
              variant="destructive"
              size="sm"
              disabled={unknownLogs.length === 0 || clearUnknownMutation.isPending}
              onClick={() => setClearUnknownOpen(true)}
            >
              <Trash2 className="h-4 w-4" />
              Bersihkan Log Asing
            </Button>
          </div>
        </CardHeader>
        <CardContent>
          {deviceQuery.isLoading ? (
            <TableSkeleton rows={3} cols={4} />
          ) : unknownLogs.length === 0 ? (
            <EmptyState
              title="Belum ada kartu tidak dikenal"
              description="Tap kartu RFID baru yang belum terhubung akan tercatat di sini."
            />
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Waktu</TableHead>
                  <TableHead>Alat</TableHead>
                  <TableHead>UID Kartu</TableHead>
                  <TableHead className="text-right">Aksi</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {unknownLogs.map((u, idx) => (
                  <TableRow key={`${u.uid}-${u.time}-${idx}`}>
                    <TableCell className="font-mono text-xs text-muted-foreground">
                      {u.time}
                    </TableCell>
                    <TableCell className="font-mono text-xs">{u.deviceId || '-'}</TableCell>
                    <TableCell className="font-mono text-xs font-semibold">{u.uid}</TableCell>
                    <TableCell className="text-right">
                      <Button
                        type="button"
                        size="sm"
                        onClick={() => {
                          onUseUid(u.uid);
                          toast.info(`UID ${u.uid} dimasukkan ke formulir anggota.`);
                        }}
                      >
                        Pakai UID
                      </Button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      {/* Clear unknown logs — non-critical, NO password required per backend contract */}
      <ConfirmDialog
        open={clearUnknownOpen}
        onOpenChange={setClearUnknownOpen}
        risk="warning"
        title="Bersihkan Log Kartu Tidak Dikenal?"
        description="Seluruh catatan tap kartu RFID yang tidak dikenal akan dihapus."
        confirmLabel="Ya, Bersihkan"
        onConfirm={handleClearUnknown}
      />
    </div>
  );
}
