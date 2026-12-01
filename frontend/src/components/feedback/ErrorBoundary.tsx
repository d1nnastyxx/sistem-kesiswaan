import * as React from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';
import { Button } from '@/components/ui/button';

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  public state: ErrorBoundaryState = { hasError: false, message: '' };

  public static getDerivedStateFromError(error: unknown): ErrorBoundaryState {
    return {
      hasError: true,
      message: error instanceof Error ? error.message : 'Terjadi kesalahan tampilan tak terduga.'
    };
  }

  public componentDidCatch(error: unknown, info: React.ErrorInfo): void {
    console.error('[UI ERROR BOUNDARY]', error, info.componentStack);
  }

  private handleReload = (): void => {
    window.location.reload();
  };

  private handleGoHome = (): void => {
    window.location.assign('/');
  };

  public render(): React.ReactNode {
    if (!this.state.hasError) return this.props.children;
    return (
      <div className="flex min-h-dvh flex-col items-center justify-center bg-background px-4 py-10 text-foreground">
        <div className="w-full max-w-md space-y-4 rounded-xl border border-border bg-card p-6 text-center shadow-sm">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-destructive/10 text-destructive">
            <AlertTriangle className="h-6 w-6" />
          </div>
          <div className="space-y-1.5">
            <h1 className="text-lg font-semibold">Terjadi Gangguan Tampilan</h1>
            <p className="text-sm text-muted-foreground">
              Aplikasi mengalami kesalahan tak terduga. Data Anda di server tetap aman.
            </p>
            {this.state.message && (
              <p className="break-words rounded-md bg-muted px-3 py-2 font-mono text-xs text-muted-foreground">
                {this.state.message}
              </p>
            )}
          </div>
          <div className="flex flex-col gap-2 sm:flex-row sm:justify-center">
            <Button type="button" onClick={this.handleReload}>
              <RotateCcw className="h-4 w-4" />
              Muat Ulang Halaman
            </Button>
            <Button type="button" variant="outline" onClick={this.handleGoHome}>
              Kembali ke Beranda
            </Button>
          </div>
        </div>
      </div>
    );
  }
}
