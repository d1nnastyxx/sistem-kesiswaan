import * as React from 'react';
import QRCode from 'qrcode';
import { Skeleton } from '@/components/ui/skeleton';

interface QrCodeDisplayProps {
  value: string;
  size?: number;
  label?: string;
}

export function QrCodeDisplay({ value, size = 180, label }: QrCodeDisplayProps) {
  const [dataUrl, setDataUrl] = React.useState<string>('');
  const [error, setError] = React.useState<string>('');

  React.useEffect(() => {
    let active = true;
    if (!value) {
      setDataUrl('');
      return;
    }
    QRCode.toDataURL(value, {
      width: size,
      margin: 2,
      color: {
        dark: '#0f172a',
        light: '#ffffff'
      }
    })
      .then((url) => {
        if (active) {
          setDataUrl(url);
          setError('');
        }
      })
      .catch(() => {
        if (active) setError('Gagal membuat QR Code');
      });
    return () => {
      active = false;
    };
  }, [value, size]);

  if (error) {
    return (
      <div className="rounded-lg border border-destructive/30 bg-destructive/5 p-4 text-xs text-destructive">
        {error}
      </div>
    );
  }

  if (!dataUrl) {
    return <Skeleton className="rounded-xl" style={{ width: size, height: size }} />;
  }

  return (
    <div className="inline-flex flex-col items-center gap-2 rounded-xl border border-border bg-white p-3 shadow-xs">
      <img
        src={dataUrl}
        alt={label ?? `QR Code ${value}`}
        width={size}
        height={size}
        className="block rounded"
      />
      {label && <span className="font-mono text-xs text-slate-600">{label}</span>}
    </div>
  );
}
