import * as React from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  AlertCircle,
  CheckCircle2,
  Eye,
  EyeOff,
  Loader2,
  Lock,
  Moon,
  Shield,
  Sun,
  UserPlus
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';
import { useTheme } from '@/contexts/ThemeContext';
import { useInviteInfoQuery, useSelfRegisterMutation } from '@/hooks/use-api-queries';
import { selfRegisterSchema } from '@/schemas';

export function RegisterPage() {
  const [searchParams] = useSearchParams();
  const code = (searchParams.get('code') || '').trim();
  const { theme, toggleTheme } = useTheme();

  const inviteQuery = useInviteInfoQuery(code);
  const registerMutation = useSelfRegisterMutation();

  const [nisn, setNisn] = React.useState('');
  const [name, setName] = React.useState('');
  const [pin, setPin] = React.useState('');
  const [showPin, setShowPin] = React.useState(false);
  const [formError, setFormError] = React.useState('');
  const [successMessage, setSuccessMessage] = React.useState('');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError('');

    const parsed = selfRegisterSchema.safeParse({ code, nisn, name, pin });
    if (!parsed.success) {
      setFormError(parsed.error.issues[0]?.message || 'Periksa kembali data pendaftaran.');
      return;
    }

    try {
      const res = await registerMutation.mutateAsync(parsed.data);
      setSuccessMessage(res.message);
    } catch (err: unknown) {
      setFormError(err instanceof Error ? err.message : 'Gagal mengirim pendaftaran.');
    }
  };

  const expiresFormatted = React.useMemo(() => {
    const ms = inviteQuery.data?.expiresAt;
    if (!ms) return '';
    return new Date(ms).toLocaleString('id-ID', {
      dateStyle: 'medium',
      timeStyle: 'short'
    });
  }, [inviteQuery.data?.expiresAt]);

  return (
    <div className="relative flex min-h-screen flex-col items-center justify-center bg-background px-4 py-10">
      <div className="absolute right-4 top-4">
        <Button
          type="button"
          variant="ghost"
          size="icon"
          onClick={toggleTheme}
          aria-label={theme === 'dark' ? 'Beralih ke mode terang' : 'Beralih ke mode gelap'}
        >
          {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
        </Button>
      </div>

      <div className="w-full max-w-md space-y-5">
        <div className="flex flex-col items-center text-center">
          <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-xl bg-primary text-primary-foreground shadow-sm">
            <Shield className="h-6 w-6" />
          </div>
          <h1 className="text-2xl font-bold tracking-tight">Pendaftaran Siswa Mandiri</h1>
          <p className="mt-1 text-sm text-muted-foreground">Sistem Kesiswaan SMADA</p>
        </div>

        <Card>
          {!code ? (
            <CardContent className="flex flex-col items-center gap-3 p-6 text-center">
              <AlertCircle className="h-8 w-8 text-amber-500" />
              <CardTitle>Kode Undangan Tidak Ditemukan</CardTitle>
              <CardDescription>
                Buka halaman ini menggunakan tautan atau QR Code resmi yang diberikan oleh Waka
                Kesiswaan / wali kelas.
              </CardDescription>
              <Button asChild variant="outline" className="mt-2">
                <Link to="/">Kembali ke Halaman Login</Link>
              </Button>
            </CardContent>
          ) : inviteQuery.isLoading ? (
            <CardContent className="space-y-3 p-6">
              <Skeleton className="h-6 w-2/3" />
              <Skeleton className="h-4 w-full" />
              <Skeleton className="h-10 w-full" />
              <Skeleton className="h-10 w-full" />
            </CardContent>
          ) : inviteQuery.isError ? (
            <CardContent className="flex flex-col items-center gap-3 p-6 text-center">
              <AlertCircle className="h-8 w-8 text-destructive" />
              <CardTitle>Link Pendaftaran Tidak Berlaku</CardTitle>
              <CardDescription>{inviteQuery.error.message}</CardDescription>
              <Button asChild variant="outline" className="mt-2">
                <Link to="/">Ke Halaman Login</Link>
              </Button>
            </CardContent>
          ) : successMessage ? (
            <CardContent className="flex flex-col items-center gap-3 p-6 text-center">
              <CheckCircle2 className="h-10 w-10 text-emerald-500" />
              <CardTitle>Pendaftaran Terkirim</CardTitle>
              <CardDescription className="text-foreground">{successMessage}</CardDescription>
              <Button asChild className="mt-2 w-full">
                <Link to="/">Ke Halaman Login</Link>
              </Button>
            </CardContent>
          ) : inviteQuery.data ? (
            <>
              <CardHeader className="pb-4">
                <div className="flex items-center justify-between gap-2">
                  <CardTitle className="flex items-center gap-2">
                    <UserPlus className="h-5 w-5 text-sky-500" />
                    Kelas {inviteQuery.data.kelas}
                  </CardTitle>
                  <Badge variant="success">Sisa kuota: {inviteQuery.data.remaining}</Badge>
                </div>
                <CardDescription>
                  Berlaku hingga {expiresFormatted}. Isi data sesuai absen sekolah.
                </CardDescription>
              </CardHeader>
              <CardContent>
                <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
                  <div className="space-y-1.5">
                    <Label htmlFor="reg-kelas" className="flex items-center gap-1.5">
                      <Lock className="h-3.5 w-3.5 text-muted-foreground" />
                      Kelas (Terkunci oleh Undangan)
                    </Label>
                    <Input
                      id="reg-kelas"
                      value={inviteQuery.data.kelas}
                      readOnly
                      className="bg-muted/60 font-medium"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <Label htmlFor="reg-nisn">NISN (Tepat 10 Digit Angka)</Label>
                    <Input
                      id="reg-nisn"
                      inputMode="numeric"
                      maxLength={10}
                      value={nisn}
                      onChange={(e) => setNisn(e.target.value.replace(/\D/g, ''))}
                      placeholder="Contoh: 0081234567"
                      disabled={registerMutation.isPending}
                      required
                    />
                  </div>

                  <div className="space-y-1.5">
                    <Label htmlFor="reg-name">Nama Lengkap (Sesuai Absen Sekolah)</Label>
                    <Input
                      id="reg-name"
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      placeholder="Minimal 3 karakter"
                      disabled={registerMutation.isPending}
                      required
                    />
                  </div>

                  <div className="space-y-1.5">
                    <Label htmlFor="reg-pin">Buat PIN Login (4–6 Digit Angka)</Label>
                    <div className="relative">
                      <Input
                        id="reg-pin"
                        type={showPin ? 'text' : 'password'}
                        inputMode="numeric"
                        maxLength={6}
                        value={pin}
                        onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))}
                        placeholder="Contoh: 123456"
                        disabled={registerMutation.isPending}
                        className="pr-10"
                        required
                      />
                      <button
                        type="button"
                        onClick={() => setShowPin((p) => !p)}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground cursor-pointer"
                        aria-label={showPin ? 'Sembunyikan PIN' : 'Tampilkan PIN'}
                      >
                        {showPin ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                      </button>
                    </div>
                  </div>

                  {formError && (
                    <div
                      role="alert"
                      className="rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs text-destructive"
                    >
                      {formError}
                    </div>
                  )}

                  <Button
                    type="submit"
                    className="w-full"
                    size="lg"
                    disabled={registerMutation.isPending}
                  >
                    {registerMutation.isPending && <Loader2 className="h-4 w-4 animate-spin" />}
                    {registerMutation.isPending ? 'Mengirim Pendaftaran...' : 'Daftar Sekarang'}
                  </Button>
                </form>
              </CardContent>
            </>
          ) : null}
        </Card>
      </div>
    </div>
  );
}
