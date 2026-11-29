import * as React from 'react';
import { Eye, EyeOff, Loader2, ShieldAlert, AlertTriangle } from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import type { RiskLevel } from './ConfirmDialog';

export interface ConfirmPasswordDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description: string;
  passwordLabel?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  risk?: RiskLevel;
  requireAcknowledgment?: string;
  onConfirm: (password: string) => Promise<void> | void;
}

export function ConfirmPasswordDialog({
  open,
  onOpenChange,
  title,
  description,
  passwordLabel = 'Password Akun Anda',
  confirmLabel = 'Konfirmasi & Lanjutkan',
  cancelLabel = 'Batal',
  risk = 'danger',
  requireAcknowledgment,
  onConfirm
}: ConfirmPasswordDialogProps) {
  const [password, setPassword] = React.useState('');
  const [showPass, setShowPass] = React.useState(false);
  const [acknowledged, setAcknowledged] = React.useState(false);
  const [submitting, setSubmitting] = React.useState(false);
  const [error, setError] = React.useState('');

  React.useEffect(() => {
    if (open) {
      setPassword('');
      setShowPass(false);
      setAcknowledged(false);
      setSubmitting(false);
      setError('');
    }
  }, [open]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!password) {
      setError('Password konfirmasi wajib diisi.');
      return;
    }
    if (requireAcknowledgment && !acknowledged) {
      setError('Centang kotak persetujuan terlebih dahulu.');
      return;
    }
    setSubmitting(true);
    setError('');
    try {
      await onConfirm(password);
      onOpenChange(false);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Konfirmasi gagal.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(next) => !submitting && onOpenChange(next)}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <div className="flex items-start gap-3">
            <div
              className={
                risk === 'danger'
                  ? 'flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-red-500/10 text-red-600 dark:text-red-400'
                  : 'flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-amber-500/10 text-amber-600 dark:text-amber-400'
              }
            >
              {risk === 'danger' ? (
                <ShieldAlert className="h-5 w-5" />
              ) : (
                <AlertTriangle className="h-5 w-5" />
              )}
            </div>
            <div className="space-y-1">
              <DialogTitle>{title}</DialogTitle>
              <DialogDescription className="whitespace-pre-line">{description}</DialogDescription>
            </div>
          </div>
        </DialogHeader>

        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
          {requireAcknowledgment && (
            <label className="flex cursor-pointer items-start gap-2.5 rounded-lg border border-destructive/30 bg-destructive/5 p-3 text-xs text-foreground">
              <input
                type="checkbox"
                checked={acknowledged}
                onChange={(e) => setAcknowledged(e.target.checked)}
                className="mt-0.5 h-4 w-4 rounded border-input accent-destructive"
              />
              <span>{requireAcknowledgment}</span>
            </label>
          )}

          <div className="space-y-1.5">
            <Label htmlFor="confirm-actor-password">{passwordLabel}</Label>
            <div className="relative">
              <Input
                id="confirm-actor-password"
                type={showPass ? 'text' : 'password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Masukkan password Anda untuk verifikasi"
                autoComplete="current-password"
                autoFocus
                disabled={submitting}
                className="pr-10"
              />
              <button
                type="button"
                onClick={() => setShowPass((prev) => !prev)}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground cursor-pointer"
                aria-label={showPass ? 'Sembunyikan password' : 'Tampilkan password'}
              >
                {showPass ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
          </div>

          {error && (
            <div
              role="alert"
              className="rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs text-destructive"
            >
              {error}
            </div>
          )}

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              disabled={submitting}
              onClick={() => onOpenChange(false)}
            >
              {cancelLabel}
            </Button>
            <Button
              type="submit"
              variant={risk === 'danger' ? 'destructive' : 'default'}
              disabled={submitting || !password || (Boolean(requireAcknowledgment) && !acknowledged)}
            >
              {submitting && <Loader2 className="h-4 w-4 animate-spin" />}
              {confirmLabel}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
