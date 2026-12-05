import { Capacitor } from '@capacitor/core';
import { Directory, Filesystem } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import { zipSync } from 'fflate';

export interface InputFile {
  id: string;
  file: File;
  name: string;
  size: number;
  bytes(): Promise<Uint8Array>;
}

export interface Output {
  name: string;
  mime: string;
  bytes: Uint8Array;
  /** Optional one-line result summary shown to the user. */
  note?: string;
  /** Optional label/value rows shown under the result (reports). */
  details?: [string, string][];
}

let seq = 0;
export function toInputFile(file: File): InputFile {
  let cache: Promise<Uint8Array> | null = null;
  return {
    id: `f${++seq}`,
    file,
    name: file.name || `file-${seq}`,
    size: file.size,
    bytes: () => (cache ??= file.arrayBuffer().then((b) => new Uint8Array(b))),
  };
}

export const isNative = () => Capacitor.isNativePlatform();

interface DesktopBridge {
  platform: string;
  saveFile(name: string, bytes: Uint8Array): Promise<string | null>;
  showInFolder(path: string): Promise<void>;
}
/** Present only in the Windows / macOS / Linux desktop app. */
export const desktop = (globalThis as any).desktop as DesktopBridge | undefined;

/** Whether a system share sheet exists (phones; not desktop). */
export const canShare = () => isNative() || (!desktop && typeof navigator.share === 'function');

export function baseName(name: string): string {
  return name.replace(/\.[^./\\]+$/, '') || 'document';
}

export function safeName(name: string): string {
  return name.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, '_').slice(0, 120) || 'file';
}

export function pdfOut(name: string, bytes: Uint8Array): Output {
  return { name: safeName(name.endsWith('.pdf') ? name : `${name}.pdf`), mime: 'application/pdf', bytes };
}

/** Bundle several outputs into one zip (keeps sharing simple on mobile). */
export function zipOutputs(outputs: Output[], zipName: string): Output {
  const used = new Set<string>();
  const entries: Record<string, Uint8Array> = {};
  for (const o of outputs) {
    let n = o.name, i = 1;
    while (used.has(n)) n = o.name.replace(/(\.[^.]+)?$/, `-${++i}$1`);
    used.add(n);
    entries[n] = o.bytes;
  }
  return { name: safeName(zipName.endsWith('.zip') ? zipName : `${zipName}.zip`), mime: 'application/zip', bytes: zipSync(entries, { level: 0 }) };
}

function toBase64(bytes: Uint8Array): string {
  let s = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) s += String.fromCharCode(...bytes.subarray(i, i + chunk));
  return btoa(s);
}

async function writeNative(o: Output, directory: Directory, folder: string): Promise<string> {
  const res = await Filesystem.writeFile({
    path: `${folder}/${o.name}`,
    data: toBase64(o.bytes),
    directory,
    recursive: true,
  });
  return res.uri;
}

/** Save to the device. Returns a human description of where it went. */
export async function saveOutput(o: Output): Promise<string> {
  if (desktop) {
    const path = await desktop.saveFile(o.name, o.bytes);
    if (!path) throw new Error('cancelled');
    return `Saved to ${path}`;
  }
  if (isNative()) {
    if (Capacitor.getPlatform() === 'android') {
      try {
        await writeNative(o, Directory.Documents, 'I-despise-pdf');
        return 'Saved to Documents/I-despise-pdf';
      } catch {
        // Some devices refuse shared storage; fall back to the share sheet.
        await shareOutput(o);
        return 'Choose where to save it';
      }
    }
    await writeNative(o, Directory.Documents, 'I-despise-pdf');
    return 'Saved to Files › On My iPhone › I-despise-pdf';
  }
  const url = URL.createObjectURL(new Blob([o.bytes as BlobPart], { type: o.mime }));
  const a = document.createElement('a');
  a.href = url;
  a.download = o.name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
  return 'Downloaded';
}

/** Open the system share sheet (Save to Files, Drive, Mail, ...). */
export async function shareOutput(o: Output): Promise<void> {
  if (isNative()) {
    const uri = await writeNative(o, Directory.Cache, 'share');
    await Share.share({ title: o.name, files: [uri], dialogTitle: 'Share or save' });
    return;
  }
  const file = new File([o.bytes as BlobPart], o.name, { type: o.mime });
  if (navigator.canShare?.({ files: [file] })) {
    await navigator.share({ files: [file], title: o.name });
  } else {
    await saveOutput(o);
  }
}

/** Remove temporary share copies left from earlier sessions. */
export async function cleanShareCache(): Promise<void> {
  if (!isNative()) return;
  try {
    await Filesystem.rmdir({ path: 'share', directory: Directory.Cache, recursive: true });
  } catch { /* nothing to clean */ }
}

export function loadImage(file: Blob): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => { resolve(img); setTimeout(() => URL.revokeObjectURL(url), 0); };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error(`Can't read image ${(file as File).name ?? ''}`.trim())); };
    img.src = url;
  });
}

export function formatBytesPlain(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / 1024 / 1024).toFixed(2)} MB`;
}
