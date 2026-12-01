import * as React from 'react';
import {
  Copy,
  KeyRound,
  Loader2,
  Power,
  ScrollText,
  Shield,
  Trash2,
  UserPlus
} from 'lucide-react';
import { toast } from 'sonner';
import type { StaffRole, StaffSummary } from '@shared/auth';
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
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow
} from '@/components/ui/table';
import { EmptyState, ErrorState, TableSkeleton } from '@/components/feedback/FeedbackStates';
import { ConfirmPasswordDialog } from '@/components/shared/ConfirmPasswordDialog';
import {
  useAuthSessionQuery,
  useDeleteStaffMutation,
  useResetStaffPasswordMutation,
  useSaveStaffMutation,
  useToggleStaffMutation
} from '@/hooks/use-api-queries';
import { ROLE_LABELS } from '@/lib/constants';
import { copyTextToClipboard } from '@/lib/utils';
import { resetStaffPasswordSchema, staffCreateSchema } from '@/schemas';

interface StaffManagementSectionProps {
  isRoot: boolean;
}

type PendingStaffAction =
  | {
      type: 'create';
      data: { username: string; fullName: string; role: StaffRole; password: string };
    }
  | { type: 'toggle'; staff: StaffSummary }
  | { type: 'delete'; staff: StaffSummary };

export function StaffManagementSection({ isRoot }: StaffManagementSectionProps) {
  const sessionQuery = useAuthSessionQuery();
  const saveStaffMutation = useSaveStaffMutation();
  const resetPasswordMutation = useResetStaffPasswordMutation();
  const toggleStaffMutation = useToggleStaffMutation();
  const deleteStaffMutation = useDeleteStaffMutation();

  const staffList = sessionQuery.data?.staff ?? [];
  const auditLogs = sessionQuery.data?.auditLogs ?? [];

  const [username, setUsername] = React.useState('');
  const [fullName, setFullName] = React.useState('');
  const [role, setRole] = React.useState<StaffRole>('tatib');
  const [password, setPassword] = React.useState('');
  const [lastCredentials, setLastCredentials] = React.useState<{
    username: string;
    password: string;
  } | null>(null);

  const [pendingAction, setPendingAction] = React.useState<PendingStaffAction | null>(null);

  // Reset password dialog (collects both newPassword & caller confirmPassword)
  const [resetTarget, setResetTarget] = React.useState<StaffSummary | null>(null);
  const [newPasswordInput, setNewPasswordInput] = React.useState('');
  const [callerPassInput, setCallerPassInput] = React.useState('');
  const [resetErr, setResetErr] = React.useState('');

  const handleCreateSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = staffCreateSchema.safeParse({ username, fullName, role, password });
    if (!parsed.success) {
      toast.error(parsed.error.issues[0]?.message || 'Data staff tidak valid.');
      return;
    }
    if (!isRoot && parsed.data.role === 'super_admin') {
      toast.error('Hanya Root Admin yang dapat membuat akun Super Admin.');
      return;
    }
    setPendingAction({ type: 'create', data: parsed.data });
  };

  const handleConfirmPendingAction = async (confirmPassword: string) => {
    if (!pendingAction) return;
    if (pendingAction.type === 'create') {
      const { data } = pendingAction;
      await saveStaffMutation.mutateAsync({ ...data, confirmPassword });
      toast.success(`Akun staff ${data.username} berhasil disimpan.`);
      setLastCredentials({ username: data.username, password: data.password });
      setUsername('');
      setFullName('');
      setRole('tatib');
      setPassword('');
    } else if (pendingAction.type === 'toggle') {
      await toggleStaffMutation.mutateAsync({
        username: pendingAction.staff.username,
        confirmPassword
      });
      toast.success(`Status akun ${pendingAction.staff.username} diperbarui.`);
    } else if (pendingAction.type === 'delete') {
      await deleteStaffMutation.mutateAsync({
        username: pendingAction.staff.username,
        confirmPassword
      });
      toast.success(`Akun staff ${pendingAction.staff.username} berhasil dihapus.`);
    }
  };

  const handleResetPasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resetTarget) return;
    setResetErr('');

    const parsed = resetStaffPasswordSchema.safeParse({ newPassword: newPasswordInput });
    if (!parsed.success) {
      setResetErr(parsed.error.issues[0]?.message || 'Password baru tidak valid.');
      return;
    }
    if (!callerPassInput) {
      setResetErr('Password akun Anda sendiri wajib diisi.');
      return;
    }

    try {
      await resetPasswordMutation.mutateAsync({
        username: resetTarget.username,
        newPassword: parsed.data.newPassword,
        confirmPassword: callerPassInput
      });
      toast.success(`Password ${resetTarget.username} berhasil direset.`);
      setLastCredentials({ username: resetTarget.username, password: parsed.data.newPassword });
      setResetTarget(null);
      setNewPasswordInput('');
      setCallerPassInput('');
    } catch (err: unknown) {
      setResetErr(err instanceof Error ? err.message : 'Gagal mereset password.');
    }
  };

  const handleCopyCredentials = async () => {
    if (!lastCredentials) return;
    const text = `Username: ${lastCredentials.username}\nPassword: ${lastCredentials.password}`;
    try {
      await copyTextToClipboard(text);
      toast.success('Kredensial disalin ke clipboard!');
    } catch {
      toast.error('Gagal menyalin kredensial.');
    }
  };

  const confirmDialogConfig = React.useMemo(() => {
    if (!pendingAction) return null;
    if (pendingAction.type === 'create') {
      return {
        title: `Simpan Akun Staff "${pendingAction.data.username}"`,
        description: `Konfirmasi password akun Anda sendiri untuk membuat/memperbarui akun ${pendingAction.data.fullName} (${ROLE_LABELS[pendingAction.data.role]}).`,
        confirmLabel: 'Simpan Staff',
        risk: 'warning' as const
      };
    }
    if (pendingAction.type === 'toggle') {
      const nextLabel = pendingAction.staff.active ? 'Nonaktifkan' : 'Aktifkan';
      return {
        title: `${nextLabel} Akun "${pendingAction.staff.username}"?`,
        description: `Masukkan password akun Anda sendiri untuk mengubah status aktif ${pendingAction.staff.fullName}.`,
        confirmLabel: nextLabel,
        risk: 'warning' as const
      };
    }
    return {
      title: `Hapus Akun Staff "${pendingAction.staff.username}"?`,
      description: `Akun ${pendingAction.staff.fullName} akan dihapus permanen dan tercatat di Audit Log.`,
      confirmLabel: 'Hapus Akun',
      risk: 'danger' as const
    };
  }, [pendingAction]);

  return (
    <div className="min-w-0 space-y-4">
      <div className="grid min-w-0 gap-4 lg:grid-cols-12">
        <Card className="min-w-0 lg:col-span-5">
          <CardHeader>
            <div className="flex items-center gap-2">
              <UserPlus className="h-5 w-5 text-sky-600 dark:text-sky-400" />
              <div>
                <CardTitle>Tambah Akun Staff</CardTitle>
                <CardDescription>
                  Semua perubahan akun staff memerlukan konfirmasi password Anda dan tercatat di
                  Audit Log.
                </CardDescription>
              </div>
            </div>
          </CardHeader>
          <CardContent className="space-y-4">
            <form onSubmit={handleCreateSubmit} className="space-y-3">
              <div className="space-y-1.5">
                <Label htmlFor="s-user">Username</Label>
                <Input
                  id="s-user"
                  value={username}
                  onChange={(e) => setUsername(e.target.value.toLowerCase())}
                  placeholder="mis. tatib1 / kepsek"
                  required
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="s-name">Nama Lengkap</Label>
                <Input
                  id="s-name"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="Nama staff"
                  required
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="s-role">Peran</Label>
                <select
                  id="s-role"
                  value={role}
                  onChange={(e) => setRole(e.target.value as StaffRole)}
                  className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <option value="tatib">Tim Tatib / UKS</option>
                  <option value="viewer">Kepala Sekolah (Viewer)</option>
                  <option value="super_admin" disabled={!isRoot}>
                    {isRoot
                      ? 'Super Admin / Waka Kesiswaan (Khusus Root Admin)'
                      : 'Super Admin (Terkunci — Khusus Root Admin)'}
                  </option>
                </select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="s-pass">Password Staff Baru (min. 4 karakter)</Label>
                <Input
                  id="s-pass"
                  type="password"
                  minLength={4}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Minimal 4 karakter"
                  required
                />
              </div>
              <Button type="submit" className="w-full">
                Simpan Staff
              </Button>
            </form>

            {lastCredentials && (
              <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-3.5 text-xs space-y-2">
                <div className="font-semibold text-emerald-700 dark:text-emerald-300">
                  Kredensial Siap Salin
                </div>
                <div className="break-all font-mono text-foreground">
                  Username: {lastCredentials.username}
                  <br />
                  Password: {lastCredentials.password}
                </div>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => void handleCopyCredentials()}
                >
                  <Copy className="h-3.5 w-3.5" />
                  Salin Kredensial
                </Button>
              </div>
            )}
          </CardContent>
        </Card>

        <Card className="min-w-0 lg:col-span-7">
          <CardHeader>
            <div className="flex items-center gap-2">
              <Shield className="h-5 w-5 text-sky-600 dark:text-sky-400" />
              <div>
                <CardTitle>Daftar Akun Staff</CardTitle>
                <CardDescription>
                  Password disimpan terenkripsi (SHA-256). Akun Super Admin dilindungi oleh Root
                  Admin.
                </CardDescription>
              </div>
            </div>
          </CardHeader>
          <CardContent>
            {sessionQuery.isLoading ? (
              <TableSkeleton rows={4} cols={5} />
            ) : sessionQuery.isError ? (
              <ErrorState
                message={sessionQuery.error.message}
                onRetry={() => void sessionQuery.refetch()}
              />
            ) : staffList.length === 0 ? (
              <EmptyState
                title="Belum ada akun staff tambahan"
                description="Tambahkan akun Tim Tatib, Viewer, atau Super Admin melalui formulir di samping."
              />
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Username</TableHead>
                    <TableHead>Nama</TableHead>
                    <TableHead>Peran</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead className="text-right">Aksi</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {staffList.map((s) => {
                    const canManage = isRoot || s.role !== 'super_admin';
                    return (
                      <TableRow key={s.username}>
                        <TableCell className="font-mono text-xs">{s.username}</TableCell>
                        <TableCell className="font-medium">{s.fullName}</TableCell>
                        <TableCell>
                          <Badge variant="outline">{ROLE_LABELS[s.role]}</Badge>
                        </TableCell>
                        <TableCell>
                          <Badge variant={s.active ? 'success' : 'muted'}>
                            {s.active ? 'Aktif' : 'Nonaktif'}
                          </Badge>
                        </TableCell>
                        <TableCell className="text-right">
                          {canManage ? (
                            <div className="inline-flex flex-wrap justify-end gap-1.5">
                              <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                onClick={() => {
                                  setResetTarget(s);
                                  setNewPasswordInput('');
                                  setCallerPassInput('');
                                  setResetErr('');
                                }}
                              >
                                <KeyRound className="h-3.5 w-3.5" />
                                Reset Pass
                              </Button>
                              <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                onClick={() => setPendingAction({ type: 'toggle', staff: s })}
                              >
                                <Power className="h-3.5 w-3.5" />
                                {s.active ? 'Nonaktifkan' : 'Aktifkan'}
                              </Button>
                              <Button
                                type="button"
                                size="sm"
                                variant="destructive"
                                onClick={() => setPendingAction({ type: 'delete', staff: s })}
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                                Hapus
                              </Button>
                            </div>
                          ) : (
                            <span className="text-xs text-muted-foreground">Dilindungi Root</span>
                          )}
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Audit Log */}
      <Card className="min-w-0">
        <CardHeader>
          <div className="flex items-center gap-2">
            <ScrollText className="h-5 w-5 text-muted-foreground" />
            <div>
              <CardTitle>Audit Log Aktivitas Administratif</CardTitle>
              <CardDescription>
                Riwayat 50 aktivitas terbaru pengelolaan akun staff, konfigurasi, backup, dan
                pembersihan log.
              </CardDescription>
            </div>
          </div>
        </CardHeader>
        <CardContent>
          {sessionQuery.isLoading ? (
            <TableSkeleton rows={4} cols={5} />
          ) : auditLogs.length === 0 ? (
            <EmptyState
              title="Belum ada aktivitas audit"
              description="Aktivitas administratif akan tercatat otomatis di sini."
            />
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Waktu</TableHead>
                  <TableHead>Pelaku</TableHead>
                  <TableHead>Aksi</TableHead>
                  <TableHead>Target</TableHead>
                  <TableHead>Detail</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {auditLogs.map((a, idx) => (
                  <TableRow key={`${a.time}-${a.action}-${idx}`}>
                    <TableCell className="whitespace-nowrap font-mono text-xs text-muted-foreground">
                      {a.time}
                    </TableCell>
                    <TableCell className="text-xs">{a.actor}</TableCell>
                    <TableCell>
                      <Badge variant="secondary" className="font-mono text-[11px]">
                        {a.action}
                      </Badge>
                    </TableCell>
                    <TableCell className="font-mono text-xs">{a.target}</TableCell>
                    <TableCell className="text-xs text-muted-foreground">{a.detail}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      {/* Confirm Password for create / toggle / delete */}
      {confirmDialogConfig && (
        <ConfirmPasswordDialog
          open={Boolean(pendingAction)}
          onOpenChange={(open) => {
            if (!open) setPendingAction(null);
          }}
          title={confirmDialogConfig.title}
          description={confirmDialogConfig.description}
          confirmLabel={confirmDialogConfig.confirmLabel}
          risk={confirmDialogConfig.risk}
          onConfirm={handleConfirmPendingAction}
        />
      )}

      {/* Reset Staff Password Dialog */}
      <Dialog
        open={Boolean(resetTarget)}
        onOpenChange={(open) => {
          if (!open && !resetPasswordMutation.isPending) setResetTarget(null);
        }}
      >
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Reset Password Staff</DialogTitle>
            <DialogDescription>
              Atur password baru untuk <strong>{resetTarget?.fullName}</strong> (
              <code className="font-mono">{resetTarget?.username}</code>).
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={(e) => void handleResetPasswordSubmit(e)} className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="rst-new-pass">Password Baru Staff (min. 4 karakter)</Label>
              <Input
                id="rst-new-pass"
                type="password"
                minLength={4}
                value={newPasswordInput}
                onChange={(e) => setNewPasswordInput(e.target.value)}
                placeholder="Masukkan password baru"
                required
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="rst-caller-pass">Password Akun Anda Sendiri (Konfirmasi)</Label>
              <Input
                id="rst-caller-pass"
                type="password"
                value={callerPassInput}
                onChange={(e) => setCallerPassInput(e.target.value)}
                placeholder="Masukkan password akun Anda"
                required
              />
            </div>
            {resetErr && (
              <div
                role="alert"
                className="rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs text-destructive"
              >
                {resetErr}
              </div>
            )}
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                disabled={resetPasswordMutation.isPending}
                onClick={() => setResetTarget(null)}
              >
                Batal
              </Button>
              <Button type="submit" disabled={resetPasswordMutation.isPending}>
                {resetPasswordMutation.isPending && <Loader2 className="h-4 w-4 animate-spin" />}
                Reset Password
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
