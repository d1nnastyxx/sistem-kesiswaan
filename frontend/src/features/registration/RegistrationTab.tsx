import * as React from 'react';
import {
  Ban,
  Check,
  CheckCheck,
  Copy,
  Link2,
  Loader2,
  QrCode,
  UserCheck,
  X
} from 'lucide-react';
import { toast } from 'sonner';
import type { RegistrationInvite } from '@shared/users';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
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
import { QrCodeDisplay } from '@/components/shared/QrCodeDisplay';
import {
  useApproveAllPendingMutation,
  useCreateInviteMutation,
  usePendingReviewMutation,
  useRevokeInviteMutation,
  useStaffUsersQuery
} from '@/hooks/use-api-queries';
import { copyTextToClipboard } from '@/lib/utils';
import { createInviteSchema } from '@/schemas';

function buildInviteUrl(code: string): string {
  return `${window.location.origin}/register?code=${encodeURIComponent(code)}`;
}

function getInviteStatus(inv: RegistrationInvite): {
  label: string;
  variant: 'success' | 'warning' | 'muted' | 'destructive';
} {
  if (!inv.active) return { label: 'Dicabut', variant: 'destructive' };
  if (Date.now() > inv.expiresAt) return { label: 'Kedaluwarsa', variant: 'muted' };
  if (inv.used >= inv.quota) return { label: 'Penuh', variant: 'warning' };
  return { label: 'Aktif', variant: 'success' };
}

export function RegistrationTab() {
  const usersQuery = useStaffUsersQuery();
  const createInviteMutation = useCreateInviteMutation();
  const revokeInviteMutation = useRevokeInviteMutation();
  const pendingReviewMutation = usePendingReviewMutation();
  const approveAllMutation = useApproveAllPendingMutation();

  const pending = usersQuery.data?.pending ?? [];
  const invites = usersQuery.data?.invites ?? [];

  const [kelas, setKelas] = React.useState('');
  const [quota, setQuota] = React.useState('36');
  const [hours, setHours] = React.useState('24');
  const [latestInvite, setLatestInvite] = React.useState<RegistrationInvite | null>(null);
  const [qrModalInvite, setQrModalInvite] = React.useState<RegistrationInvite | null>(null);
  const [revokeTarget, setRevokeTarget] = React.useState<RegistrationInvite | null>(null);
  const [accAllOpen, setAccAllOpen] = React.useState(false);

  const handleCreateInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = createInviteSchema.safeParse({ kelas, quota, hours });
    if (!parsed.success) {
      toast.error(parsed.error.issues[0]?.message || 'Periksa kembali input undangan.');
      return;
    }
    try {
      const res = await createInviteMutation.mutateAsync(parsed.data);
      setLatestInvite(res.invite);
      setKelas('');
      toast.success(`Link pendaftaran kelas ${res.invite.kelas} berhasil dibuat!`);
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Gagal membuat link undangan.');
    }
  };

  const handleCopyUrl = async (url: string) => {
    try {
      await copyTextToClipboard(url);
      toast.success('Link undangan disalin ke clipboard!');
    } catch {
      toast.error('Gagal menyalin link.');
    }
  };

  const handlePendingAction = async (
    action: 'approve_pending' | 'reject_pending',
    nisn: string
  ) => {
    try {
      await pendingReviewMutation.mutateAsync({ action, nisn });
      toast.success(
        action === 'approve_pending' ? `Pendaftar ${nisn} disetujui.` : `Pendaftar ${nisn} ditolak.`
      );
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Gagal memproses pendaftar.');
    }
  };

  const handleApproveAll = async () => {
    const res = await approveAllMutation.mutateAsync();
    toast.success(`${res.count} pendaftar berhasil disetujui.`);
  };

  const handleRevokeConfirm = async () => {
    if (!revokeTarget) return;
    await revokeInviteMutation.mutateAsync(revokeTarget.code);
    toast.success(`Link undangan ${revokeTarget.code} telah ditutup.`);
  };

  return (
    <div className="space-y-4">
      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <div className="flex items-center gap-2">
              <Link2 className="h-5 w-5 text-sky-600 dark:text-sky-400" />
              <div>
                <CardTitle>Buat Link &amp; QR Register per Kelas</CardTitle>
                <CardDescription>
                  Kelas terkunci otomatis sesuai undangan dan dibatasi kuota serta masa aktif.
                </CardDescription>
              </div>
            </div>
          </CardHeader>
          <CardContent className="space-y-4">
            <form onSubmit={(e) => void handleCreateInvite(e)} className="space-y-3">
              <div className="space-y-1.5">
                <Label htmlFor="inv-kelas">Nama Kelas</Label>
                <Input
                  id="inv-kelas"
                  value={kelas}
                  onChange={(e) => setKelas(e.target.value)}
                  placeholder="Contoh: XII-A"
                  required
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label htmlFor="inv-quota">Batas Kuota Siswa (1–100)</Label>
                  <Input
                    id="inv-quota"
                    type="number"
                    min={1}
                    max={100}
                    value={quota}
                    onChange={(e) => setQuota(e.target.value)}
                    required
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="inv-hours">Masa Aktif (1–168 Jam)</Label>
                  <Input
                    id="inv-hours"
                    type="number"
                    min={1}
                    max={168}
                    value={hours}
                    onChange={(e) => setHours(e.target.value)}
                    required
                  />
                </div>
              </div>
              <Button type="submit" className="w-full" disabled={createInviteMutation.isPending}>
                {createInviteMutation.isPending && <Loader2 className="h-4 w-4 animate-spin" />}
                Buat Link &amp; QR Kelas
              </Button>
            </form>

            {latestInvite && (
              <div className="flex flex-col items-center gap-3 rounded-xl border border-border bg-muted/40 p-4 text-center">
                <QrCodeDisplay
                  value={buildInviteUrl(latestInvite.code)}
                  size={168}
                  label={`${latestInvite.kelas} • ${latestInvite.code}`}
                />
                <p className="break-all font-mono text-xs text-muted-foreground">
                  {buildInviteUrl(latestInvite.code)}
                </p>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => void handleCopyUrl(buildInviteUrl(latestInvite.code))}
                >
                  <Copy className="h-3.5 w-3.5" />
                  Salin Link Undangan
                </Button>
              </div>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <UserCheck className="h-5 w-5 text-emerald-600 dark:text-emerald-400" />
                <div>
                  <CardTitle>Antrean Verifikasi Pendaftar</CardTitle>
                  <CardDescription>{pending.length} pendaftar menunggu persetujuan.</CardDescription>
                </div>
              </div>
              <Button
                type="button"
                size="sm"
                disabled={pending.length === 0 || approveAllMutation.isPending}
                onClick={() => setAccAllOpen(true)}
              >
                <CheckCheck className="h-4 w-4" />
                ACC Semua
              </Button>
            </div>
          </CardHeader>
          <CardContent>
            {usersQuery.isLoading ? (
              <TableSkeleton rows={4} cols={3} />
            ) : usersQuery.isError ? (
              <ErrorState
                message={usersQuery.error.message}
                onRetry={() => void usersQuery.refetch()}
              />
            ) : pending.length === 0 ? (
              <EmptyState
                title="Tidak ada antrean pendaftar"
                description="Siswa yang mendaftar lewat link undangan akan muncul di sini untuk diverifikasi."
              />
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>NISN</TableHead>
                    <TableHead>Nama &amp; Kelas</TableHead>
                    <TableHead className="text-right">Aksi</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {pending.map((p) => (
                    <TableRow key={p.nisn}>
                      <TableCell className="font-mono text-xs">{p.nisn}</TableCell>
                      <TableCell>
                        <div className="font-medium">{p.name}</div>
                        <div className="text-xs text-muted-foreground">
                          {p.kelas} • {p.registeredAt}
                        </div>
                      </TableCell>
                      <TableCell className="text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <Button
                            type="button"
                            size="sm"
                            disabled={pendingReviewMutation.isPending}
                            onClick={() => void handlePendingAction('approve_pending', p.nisn)}
                          >
                            <Check className="h-3.5 w-3.5" />
                            ACC
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            variant="destructive"
                            disabled={pendingReviewMutation.isPending}
                            onClick={() => void handlePendingAction('reject_pending', p.nisn)}
                          >
                            <X className="h-3.5 w-3.5" />
                            Tolak
                          </Button>
                        </div>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Daftar Link Undangan</CardTitle>
          <CardDescription>Kelola kuota, salin tautan, lihat QR, atau tutup link aktif.</CardDescription>
        </CardHeader>
        <CardContent>
          {usersQuery.isLoading ? (
            <TableSkeleton rows={3} cols={5} />
          ) : invites.length === 0 ? (
            <EmptyState
              title="Belum ada link undangan"
              description="Buat link undangan kelas baru menggunakan formulir di atas."
            />
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Kode</TableHead>
                  <TableHead>Kelas</TableHead>
                  <TableHead>Terpakai / Kuota</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="text-right">Aksi</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {invites.map((inv) => {
                  const st = getInviteStatus(inv);
                  const url = buildInviteUrl(inv.code);
                  return (
                    <TableRow key={inv.code}>
                      <TableCell className="font-mono text-xs font-medium">{inv.code}</TableCell>
                      <TableCell>{inv.kelas}</TableCell>
                      <TableCell className="font-mono text-xs">
                        {inv.used} / {inv.quota}
                      </TableCell>
                      <TableCell>
                        <Badge variant={st.variant}>{st.label}</Badge>
                      </TableCell>
                      <TableCell className="text-right">
                        <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={() => setQrModalInvite(inv)}
                          >
                            <QrCode className="h-3.5 w-3.5" />
                            QR
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={() => void handleCopyUrl(url)}
                          >
                            <Copy className="h-3.5 w-3.5" />
                            Salin
                          </Button>
                          {inv.active && (
                            <Button
                              type="button"
                              size="sm"
                              variant="destructive"
                              onClick={() => setRevokeTarget(inv)}
                            >
                              <Ban className="h-3.5 w-3.5" />
                              Tutup
                            </Button>
                          )}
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

      <Dialog
        open={Boolean(qrModalInvite)}
        onOpenChange={(open) => {
          if (!open) setQrModalInvite(null);
        }}
      >
        <DialogContent className="max-w-sm text-center">
          <DialogHeader>
            <DialogTitle>QR Pendaftaran Kelas {qrModalInvite?.kelas}</DialogTitle>
            <DialogDescription>
              Kode: <span className="font-mono">{qrModalInvite?.code}</span>
            </DialogDescription>
          </DialogHeader>
          {qrModalInvite && (
            <div className="flex flex-col items-center gap-3 py-2">
              <QrCodeDisplay value={buildInviteUrl(qrModalInvite.code)} size={210} />
              <p className="break-all font-mono text-xs text-muted-foreground">
                {buildInviteUrl(qrModalInvite.code)}
              </p>
              <Button
                type="button"
                variant="outline"
                className="w-full"
                onClick={() => void handleCopyUrl(buildInviteUrl(qrModalInvite.code))}
              >
                <Copy className="h-4 w-4" />
                Salin Link
              </Button>
            </div>
          )}
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={accAllOpen}
        onOpenChange={setAccAllOpen}
        risk="info"
        title={`ACC Semua (${pending.length} Pendaftar)?`}
        description="Seluruh pendaftar dalam antrean akan dipindahkan menjadi siswa aktif."
        confirmLabel="Ya, ACC Semua"
        onConfirm={handleApproveAll}
      />

      <ConfirmDialog
        open={Boolean(revokeTarget)}
        onOpenChange={(open) => {
          if (!open) setRevokeTarget(null);
        }}
        risk="warning"
        title="Tutup Link Undangan?"
        description={`Link ${revokeTarget?.code} (${revokeTarget?.kelas}) akan dicabut dan tidak bisa dipakai lagi untuk pendaftaran.`}
        confirmLabel="Tutup Link"
        onConfirm={handleRevokeConfirm}
      />
    </div>
  );
}
