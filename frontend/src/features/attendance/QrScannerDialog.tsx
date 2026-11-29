import * as React from 'react';
import jsQR from 'jsqr';
import { Camera, CameraOff, Keyboard } from 'lucide-react';
import { Button } from '@/components/ui/button';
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

interface QrScannerDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onDetected: (nisn: string) => void;
}

export function QrScannerDialog({ open, onOpenChange, onDetected }: QrScannerDialogProps) {
  const videoRef = React.useRef<HTMLVideoElement>(null);
  const canvasRef = React.useRef<HTMLCanvasElement>(null);
  const streamRef = React.useRef<MediaStream | null>(null);
  const rafRef = React.useRef<number>(0);

  const [cameraError, setCameraError] = React.useState('');
  const [manualNisn, setManualNisn] = React.useState('');

  const stopCamera = React.useCallback(() => {
    if (rafRef.current) {
      window.cancelAnimationFrame(rafRef.current);
      rafRef.current = 0;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
  }, []);

  React.useEffect(() => {
    if (!open) {
      stopCamera();
      return;
    }

    let cancelled = false;
    setCameraError('');
    setManualNisn('');

    async function startCamera() {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        setCameraError('Browser tidak mendukung akses kamera. Gunakan input NISN manual di bawah.');
        return;
      }
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: 'environment' } },
          audio: false
        });
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;
        const video = videoRef.current;
        if (!video) return;
        video.srcObject = stream;
        await video.play();

        const scanFrame = () => {
          if (cancelled) return;
          const v = videoRef.current;
          const c = canvasRef.current;
          if (v && c && v.readyState === v.HAVE_ENOUGH_DATA && v.videoWidth > 0) {
            c.width = v.videoWidth;
            c.height = v.videoHeight;
            const ctx = c.getContext('2d', { willReadFrequently: true });
            if (ctx) {
              ctx.drawImage(v, 0, 0, c.width, c.height);
              const imgData = ctx.getImageData(0, 0, c.width, c.height);
              const decoded = jsQR(imgData.data, imgData.width, imgData.height, {
                inversionAttempts: 'dontInvert'
              });
              if (decoded?.data) {
                const cleaned = decoded.data.trim().replace(/\D/g, '');
                if (cleaned.length >= 1) {
                  stopCamera();
                  onDetected(cleaned);
                  onOpenChange(false);
                  return;
                }
              }
            }
          }
          rafRef.current = window.requestAnimationFrame(scanFrame);
        };
        rafRef.current = window.requestAnimationFrame(scanFrame);
      } catch {
        if (!cancelled) {
          setCameraError(
            'Izin kamera ditolak atau tidak tersedia. Pastikan HTTPS aktif atau masukkan NISN secara manual.'
          );
        }
      }
    }

    void startCamera();
    return () => {
      cancelled = true;
      stopCamera();
    };
  }, [open, onDetected, onOpenChange, stopCamera]);

  const handleManualSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = manualNisn.trim().replace(/\D/g, '');
    if (!cleaned) return;
    stopCamera();
    onDetected(cleaned);
    onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Camera className="h-5 w-5 text-sky-500" />
            Scan QR Identitas Siswa
          </DialogTitle>
          <DialogDescription>
            Arahkan kamera ke QR pada Portal Siswa untuk mengisi siswa otomatis.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          {cameraError ? (
            <div className="flex flex-col items-center gap-2 rounded-lg border border-dashed border-border bg-muted/40 p-6 text-center text-xs text-muted-foreground">
              <CameraOff className="h-7 w-7 text-amber-500" />
              <p>{cameraError}</p>
            </div>
          ) : (
            <div className="relative overflow-hidden rounded-xl border border-border bg-black">
              <video
                ref={videoRef}
                playsInline
                muted
                className="aspect-square w-full object-cover"
              />
              <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                <div className="h-48 w-48 rounded-xl border-2 border-sky-400/80 shadow-[0_0_0_9999px_rgba(0,0,0,0.35)]" />
              </div>
              <canvas ref={canvasRef} className="hidden" />
            </div>
          )}

          <form onSubmit={handleManualSubmit} className="space-y-2 border-t border-border pt-3">
            <Label htmlFor="qr-manual-nisn" className="flex items-center gap-1.5 text-xs">
              <Keyboard className="h-3.5 w-3.5" />
              Atau ketik NISN manual
            </Label>
            <div className="flex gap-2">
              <Input
                id="qr-manual-nisn"
                inputMode="numeric"
                maxLength={18}
                value={manualNisn}
                onChange={(e) => setManualNisn(e.target.value.replace(/\D/g, ''))}
                placeholder="Masukkan NISN..."
              />
              <Button type="submit" variant="secondary" disabled={!manualNisn.trim()}>
                Pilih
              </Button>
            </div>
          </form>
        </div>

        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            Tutup
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
