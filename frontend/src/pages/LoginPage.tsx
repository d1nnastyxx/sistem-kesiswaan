import * as React from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import { Eye, EyeOff, GraduationCap, Loader2, Moon, Shield, Sun, UserCog } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useAuth } from '@/contexts/AuthContext';
import { useTheme } from '@/contexts/ThemeContext';
import { getHomeRouteForRole } from '@/lib/constants';
import { staffLoginSchema, studentLoginSchema } from '@/schemas';

export function LoginPage() {
  const { isAuthenticated, isLoading, user, login } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const navigate = useNavigate();

  const [mode, setMode] = React.useState<'staff' | 'student'>('staff');
  const [identifier, setIdentifier] = React.useState('');
  const [secret, setSecret] = React.useState('');
  const [showSecret, setShowSecret] = React.useState(false);
  const [submitting, setSubmitting] = React.useState(false);
  const [error, setError] = React.useState('');

  if (!isLoading && isAuthenticated && user) {
    return <Navigate to={getHomeRouteForRole(user.role)} replace />;
  }

  const handleModeChange = (next: string) => {
    if (next === 'staff' || next === 'student') {
      setMode(next);
      setIdentifier('');
      setSecret('');
      setError('');
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    const schema = mode === 'staff' ? staffLoginSchema : studentLoginSchema;
    const parsed = schema.safeParse({ identifier, secret });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message || 'Periksa kembali input Anda.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await login(parsed.data.identifier, parsed.data.secret);
      toast.success(`Selamat datang, ${res.user.fullName}`);
      navigate(getHomeRouteForRole(res.user.role), { replace: true });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Gagal masuk ke sistem.';
      setError(msg);
    } finally {
      setSubmitting(false);
    }
  };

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

      <div className="w-full max-w-md space-y-6">
        <div className="flex flex-col items-center text-center">
          <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-xl bg-primary text-primary-foreground shadow-sm">
            <Shield className="h-6 w-6" />
          </div>
          <h1 className="text-2xl font-bold tracking-tight">Sistem Kesiswaan SMADA</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Absensi RFID/QR, Poin Tata Tertib &amp; Pelaporan Terpadu
          </p>
        </div>

        <Card>
          <CardHeader className="pb-4">
            <CardTitle>Masuk ke Sistem</CardTitle>
            <CardDescription>
              Pilih jenis akun untuk melanjutkan ke dashboard Anda.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <Tabs value={mode} onValueChange={handleModeChange}>
              <TabsList className="grid w-full grid-cols-2">
                <TabsTrigger value="staff">
                  <UserCog className="h-4 w-4" />
                  Staff / Admin
                </TabsTrigger>
                <TabsTrigger value="student">
                  <GraduationCap className="h-4 w-4" />
                  Siswa / Guru
                </TabsTrigger>
              </TabsList>

              <form onSubmit={(e) => void handleSubmit(e)} className="mt-5 space-y-4">
                <TabsContent value="staff" className="mt-0 space-y-4">
                  <div className="space-y-1.5">
                    <Label htmlFor="staff-username">Username</Label>
                    <Input
                      id="staff-username"
                      value={identifier}
                      onChange={(e) => setIdentifier(e.target.value)}
                      placeholder="admin / username staff"
                      autoComplete="username"
                      disabled={submitting}
                      required
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="staff-password">Password</Label>
                    <div className="relative">
                      <Input
                        id="staff-password"
                        type={showSecret ? 'text' : 'password'}
                        value={secret}
                        onChange={(e) => setSecret(e.target.value)}
                        placeholder="Masukkan password"
                        autoComplete="current-password"
                        disabled={submitting}
                        className="pr-10"
                        required
                      />
                      <button
                        type="button"
                        onClick={() => setShowSecret((p) => !p)}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground cursor-pointer"
                        aria-label={showSecret ? 'Sembunyikan password' : 'Tampilkan password'}
                      >
                        {showSecret ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                      </button>
                    </div>
                  </div>
                </TabsContent>

                <TabsContent value="student" className="mt-0 space-y-4">
                  <div className="space-y-1.5">
                    <Label htmlFor="student-nisn">NISN / NIP</Label>
                    <Input
                      id="student-nisn"
                      inputMode="numeric"
                      maxLength={18}
                      value={identifier}
                      onChange={(e) => setIdentifier(e.target.value.replace(/\D/g, ''))}
                      placeholder="Contoh: 0081234567"
                      autoComplete="username"
                      disabled={submitting}
                      required
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="student-pin">PIN (4–6 Digit)</Label>
                    <div className="relative">
                      <Input
                        id="student-pin"
                        type={showSecret ? 'text' : 'password'}
                        inputMode="numeric"
                        maxLength={6}
                        value={secret}
                        onChange={(e) => setSecret(e.target.value.replace(/\D/g, ''))}
                        placeholder="Masukkan PIN 4–6 digit"
                        autoComplete="current-password"
                        disabled={submitting}
                        className="pr-10"
                        required
                      />
                      <button
                        type="button"
                        onClick={() => setShowSecret((p) => !p)}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground cursor-pointer"
                        aria-label={showSecret ? 'Sembunyikan PIN' : 'Tampilkan PIN'}
                      >
                        {showSecret ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                      </button>
                    </div>
                  </div>
                </TabsContent>

                {error && (
                  <div
                    role="alert"
                    className="rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2.5 text-xs font-medium text-destructive"
                  >
                    {error}
                  </div>
                )}

                <Button type="submit" className="w-full" size="lg" disabled={submitting}>
                  {submitting && <Loader2 className="h-4 w-4 animate-spin" />}
                  {submitting ? 'Memverifikasi...' : 'Masuk'}
                </Button>
              </form>
            </Tabs>
          </CardContent>
        </Card>

        <p className="text-center text-xs text-muted-foreground">
          Kesiswaan SMADA v2.4 • Dilindungi autentikasi berbasis peran
        </p>
      </div>
    </div>
  );
}
