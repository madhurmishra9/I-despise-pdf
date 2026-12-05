import { PDFDocument } from '@cantoo/pdf-lib';
import type { InputFile } from '../lib/files';
import { canvasToBytes, openPdf, renderPage, isPasswordError, type PdfJsDoc } from '../lib/pdfjs';
import { throwIfAborted, UserError, yieldUI } from './common';

export async function openForRender(file: InputFile, password?: string): Promise<PdfJsDoc> {
  try { return await openPdf(await file.bytes(), password); }
  catch (e) {
    if (isPasswordError(e)) throw new UserError(password ? 'That password is not correct.' : `"${file.name}" is password-protected. Open it with "Unlock PDF" first.`);
    throw new UserError(`"${file.name}" could not be read as a PDF.`);
  }
}

export function toGray(canvas: HTMLCanvasElement) {
  mapPixels(canvas, (r, g, b) => { const y = 0.2126 * r + 0.7152 * g + 0.0722 * b; return [y, y, y]; });
}

/** Replace every pixel's RGB with fn(r, g, b). */
export function mapPixels(canvas: HTMLCanvasElement, fn: (r: number, g: number, b: number) => [number, number, number]) {
  const ctx = canvas.getContext('2d')!;
  const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    const [r, g, b] = fn(d[i], d[i + 1], d[i + 2]);
    d[i] = r; d[i + 1] = g; d[i + 2] = b;
  }
  ctx.putImageData(img, 0, 0);
}

/**
 * Re-draw every page as a JPEG image. Shrinks scanned / image-heavy PDFs a lot
 * but makes text unselectable, so tools that use it say so.
 */
export async function rasterizePdf(
  doc: PdfJsDoc,
  o: { dpi: number; quality: number; gray?: boolean; pages?: number[]; filter?: (canvas: HTMLCanvasElement) => void },
  progress: (f: number, l?: string) => void,
  signal: AbortSignal,
): Promise<Uint8Array> {
  const out = await PDFDocument.create();
  const pages = o.pages ?? Array.from({ length: doc.numPages }, (_, i) => i);
  for (let k = 0; k < pages.length; k++) {
    throwIfAborted(signal);
    progress(k / pages.length, `Page ${k + 1} of ${pages.length}`);
    const page = await doc.getPage(pages[k] + 1);
    const vp = page.getViewport({ scale: 1 });
    const canvas = await renderPage(doc, pages[k] + 1, o.dpi / 72);
    if (o.gray) toGray(canvas);
    o.filter?.(canvas);
    const jpg = await out.embedJpg(await canvasToBytes(canvas, 'image/jpeg', o.quality));
    canvas.width = canvas.height = 0;
    const p = out.addPage([vp.width, vp.height]);
    p.drawImage(jpg, { x: 0, y: 0, width: vp.width, height: vp.height });
    await yieldUI();
  }
  out.setProducer('I-despise-pdf (offline)');
  return out.save({ useObjectStreams: true });
}
