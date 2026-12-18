import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage, type RGB } from '@cantoo/pdf-lib';
import type { InputFile } from '../lib/files';

export class UserError extends Error {}

export async function loadPdf(f: InputFile | Uint8Array, opts: { password?: string; lenient?: boolean } = {}): Promise<PDFDocument> {
  const bytes = f instanceof Uint8Array ? f : await f.bytes();
  const name = f instanceof Uint8Array ? 'This file' : `"${f.name}"`;
  try {
    const doc = await PDFDocument.load(bytes, {
      password: opts.password,
      ignoreEncryption: false,
      throwOnInvalidObject: false,
      updateMetadata: false,
      capNumbers: true,
    } as any);
    return doc;
  } catch (e: any) {
    const msg = String(e?.message || e);
    if (/encrypt|password/i.test(msg)) {
      throw new UserError(opts.password !== undefined
        ? 'That password is not correct.'
        : `${name} is password-protected. Open it with "Unlock PDF" first.`);
    }
    if (opts.lenient) throw e;
    throw new UserError(`${name} could not be read as a PDF. Try "Repair PDF".`);
  }
}

export async function savePdf(doc: PDFDocument): Promise<Uint8Array> {
  doc.setProducer('I-despise-pdf (offline)');
  doc.setModificationDate(new Date());
  return saveCompact(doc);
}

/** Save with object streams (smaller files), except where the file claims
 *  PDF/A-1, which forbids them: those keep a classic cross-reference table. */
export async function saveCompact(doc: PDFDocument, opts: { updateFieldAppearances?: boolean } = {}): Promise<Uint8Array> {
  try {
    return await doc.save({ ...opts, useObjectStreams: true });
  } catch (e) {
    if (e instanceof Error && /PDF\/A-1/.test(e.message)) return doc.save({ ...opts, useObjectStreams: false });
    throw e;
  }
}

export function hexToRgb(hex: string): RGB {
  const m = hex.replace('#', '').match(/^([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i);
  if (!m) return rgb(0, 0, 0);
  return rgb(parseInt(m[1], 16) / 255, parseInt(m[2], 16) / 255, parseInt(m[3], 16) / 255);
}

/**
 * Standard PDF fonts only cover Latin (WinAnsi) characters. Replace anything
 * the font can't encode so drawing never throws.
 */
export function encodable(font: PDFFont, text: string): string {
  let out = '';
  for (const ch of text) {
    try { font.encodeText(ch); out += ch; } catch { out += ch.trim() ? '?' : ' '; }
  }
  return out;
}

export async function helvetica(doc: PDFDocument, bold = false): Promise<PDFFont> {
  return doc.embedFont(bold ? StandardFonts.HelveticaBold : StandardFonts.Helvetica);
}

export function throwIfAborted(signal: AbortSignal) {
  if (signal.aborted) throw new UserError('Cancelled');
}

export const yieldUI = () => new Promise((r) => setTimeout(r, 0));

/**
 * The visible frame of a page (CropBox with /Rotate applied) plus a mapping
 * from "visual" coordinates (origin bottom-left as the reader sees the page)
 * to PDF user space. Draw with rotate = degrees(frame.angle + yourAngle).
 */
export function pageFrame(page: PDFPage) {
  const box = page.getCropBox();
  const a = (((page.getRotation().angle % 360) + 360) % 360) as 0 | 90 | 180 | 270;
  const W = box.width, H = box.height;
  const sideways = a === 90 || a === 270;
  const toPage = (vx: number, vy: number) => {
    let x = vx, y = vy;
    if (a === 90) { x = W - vy; y = vx; }
    else if (a === 180) { x = W - vx; y = H - vy; }
    else if (a === 270) { x = vy; y = H - vx; }
    return { x: x + box.x, y: y + box.y };
  };
  return { width: sideways ? H : W, height: sideways ? W : H, angle: a, toPage };
}

/** Rotate a vector (dx, dy) counter-clockwise by deg degrees. */
export function rotateVec(dx: number, dy: number, deg: number) {
  const r = (deg * Math.PI) / 180;
  return { x: dx * Math.cos(r) - dy * Math.sin(r), y: dx * Math.sin(r) + dy * Math.cos(r) };
}
