import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';

export function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs));
}

export function getWibTimestamp(date = new Date()): string {
  return new Date(date.getTime() + 7 * 3600 * 1000)
    .toISOString()
    .replace('T', ' ')
    .substring(0, 19);
}

export function getWibDate(date = new Date()): string {
  return getWibTimestamp(date).substring(0, 10);
}

export function generateTxId(prefix = 'tx'): string {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

export function downloadJsonFile(data: unknown, filename: string): void {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  downloadBlobFile(blob, filename);
}

export function downloadBlobFile(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 5000);
}

export function parseWibDateTimeMs(wibStr: string | undefined | null): number {
  if (!wibStr) return Number.NaN;
  const m = /^(\d{4}-\d{2}-\d{2}) (\d{2}:\d{2}:\d{2})$/.exec(wibStr.trim());
  if (!m) return Number.NaN;
  return Date.parse(`${m[1]}T${m[2]}+07:00`);
}

export function isDeviceOnline(lastSeen: string | undefined | null, windowMs = 10 * 60 * 1000): boolean {
  const ms = parseWibDateTimeMs(lastSeen);
  if (Number.isNaN(ms)) return false;
  return Date.now() - ms <= windowMs;
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export async function copyTextToClipboard(text: string): Promise<void> {
  if (navigator.clipboard && window.isSecureContext) {
    await navigator.clipboard.writeText(text);
    return;
  }
  const ta = document.createElement('textarea');
  ta.value = text;
  ta.style.position = 'fixed';
  ta.style.opacity = '0';
  document.body.appendChild(ta);
  ta.focus();
  ta.select();
  const ok = document.execCommand('copy');
  ta.remove();
  if (!ok) {
    throw new Error('Gagal menyalin ke clipboard');
  }
}
