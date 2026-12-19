import { PDFDocument, StandardFonts, type PDFFont } from '@cantoo/pdf-lib';
import { hexToRgb, throwIfAborted, yieldUI } from '../tools/common';
import { canvasToBytes } from './pdfjs';

/**
 * A small typesetter for turning text, Markdown, CSV and e-books into PDF.
 * Two backends draw the same layout: real PDF text with the standard fonts
 * (selectable, Latin only), or canvas pages for any other script.
 */

export type Family = 'sans' | 'serif' | 'mono';
export interface Style { fam: Family; size: number; bold?: boolean; italic?: boolean; color?: string }
export interface Run { text: string; style: Style }

export type Block =
  | { kind: 'text'; runs: Run[]; indent?: number; before?: number; after?: number; bullet?: string; quote?: boolean; shade?: boolean; preserve?: boolean; align?: 'center' }
  | { kind: 'rule' }
  | { kind: 'break' }
  | { kind: 'table'; rows: string[][]; header: boolean; style: Style }
  /** A PNG or JPEG picture, w × h in points (shrunk to fit the column and the page). */
  | { kind: 'image'; bytes: Uint8Array; mime: 'image/png' | 'image/jpeg'; w: number; h: number; align?: 'center' };

export interface PageSetup { width: number; height: number; margin: number }

export const PAGE: Record<string, [number, number]> = {
  a4: [595.28, 841.89], letter: [612, 792], legal: [612, 1008], a5: [419.53, 595.28],
};

export interface Backend {
  measure(text: string, s: Style): number;
  text(str: string, x: number, baseline: number, s: Style): void;
  rect(x: number, y: number, w: number, h: number, fill: string): void;
  line(x1: number, y1: number, x2: number, y2: number, color: string, width: number): void;
  image(bytes: Uint8Array, mime: string, x: number, y: number, w: number, h: number): Promise<void>;
  newPage(): Promise<void>;
  finish(): Promise<Uint8Array>;
}

const STD: Record<Family, [StandardFonts, StandardFonts, StandardFonts, StandardFonts]> = {
  sans: [StandardFonts.Helvetica, StandardFonts.HelveticaBold, StandardFonts.HelveticaOblique, StandardFonts.HelveticaBoldOblique],
  serif: [StandardFonts.TimesRoman, StandardFonts.TimesRomanBold, StandardFonts.TimesRomanItalic, StandardFonts.TimesRomanBoldItalic],
  mono: [StandardFonts.Courier, StandardFonts.CourierBold, StandardFonts.CourierOblique, StandardFonts.CourierBoldOblique],
};

/** True when every character can be drawn with the standard PDF fonts (WinAnsi). */
export async function isLatin(text: string): Promise<boolean> {
  const doc = await PDFDocument.create();
  const f = await doc.embedFont(StandardFonts.Helvetica);
  // This pdf-lib fork maps unsupported characters to "?" (0x3F) instead of throwing.
  for (const ch of new Set(text.replace(/\s/g, ''))) {
    try { if (ch !== '?' && f.encodeText(ch).toString() === '<3F>') return false; } catch { return false; }
  }
  return true;
}

export async function pdfBackend(page: PageSetup): Promise<Backend> {
  const doc = await PDFDocument.create();
  const fonts = new Map<string, PDFFont>();
  for (const fam of Object.keys(STD) as Family[]) for (let i = 0; i < 4; i++) fonts.set(`${fam}${i}`, await doc.embedFont(STD[fam][i]));
  const font = (s: Style) => fonts.get(`${s.fam}${(s.bold ? 1 : 0) + (s.italic ? 2 : 0)}`)!;
  const clean = (f: PDFFont, t: string) => { let o = ''; for (const ch of t) { try { f.encodeText(ch); o += ch; } catch { o += '?'; } } return o; };
  let cur = doc.addPage([page.width, page.height]);
  return {
    measure: (t, s) => font(s).widthOfTextAtSize(clean(font(s), t), s.size),
    text: (t, x, y, s) => cur.drawText(clean(font(s), t), { x, y: page.height - y, size: s.size, font: font(s), color: hexToRgb(s.color ?? '#111111') }),
    rect: (x, y, w, h, fill) => cur.drawRectangle({ x, y: page.height - y - h, width: w, height: h, color: hexToRgb(fill) }),
    line: (x1, y1, x2, y2, c, w) => cur.drawLine({ start: { x: x1, y: page.height - y1 }, end: { x: x2, y: page.height - y2 }, thickness: w, color: hexToRgb(c) }),
    image: async (b, mime, x, y, w, h) => { const img = mime === 'image/png' ? await doc.embedPng(b) : await doc.embedJpg(b); cur.drawImage(img, { x, y: page.height - y - h, width: w, height: h }); },
    newPage: async () => { cur = doc.addPage([page.width, page.height]); },
    finish: async () => { doc.setProducer('I-despise-pdf (offline)'); return doc.save({ useObjectStreams: true }); },
  };
}

const CSS_FAMILY: Record<Family, string> = {
  sans: 'system-ui, -apple-system, "Segoe UI", Roboto, "Noto Sans", "Nirmala UI", sans-serif',
  serif: 'Georgia, "Noto Serif", "Times New Roman", serif',
  mono: 'ui-monospace, Menlo, Consolas, "Noto Sans Mono", monospace',
};

export async function canvasBackend(page: PageSetup, scale = 2): Promise<Backend> {
  const doc = await PDFDocument.create();
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(page.width * scale);
  canvas.height = Math.round(page.height * scale);
  const ctx = canvas.getContext('2d')!;
  const css = (s: Style) => `${s.italic ? 'italic ' : ''}${s.bold ? 'bold ' : ''}${s.size}px ${CSS_FAMILY[s.fam]}`;
  const clear = () => { ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, canvas.width, canvas.height); ctx.setTransform(scale, 0, 0, scale, 0, 0); };
  const flush = async () => {
    const img = await doc.embedJpg(await canvasToBytes(canvas, 'image/jpeg', 0.88));
    doc.addPage([page.width, page.height]).drawImage(img, { x: 0, y: 0, width: page.width, height: page.height });
  };
  clear();
  return {
    measure: (t, s) => { ctx.font = css(s); return ctx.measureText(t).width; },
    text: (t, x, y, s) => { ctx.font = css(s); ctx.fillStyle = s.color ?? '#111111'; ctx.textBaseline = 'alphabetic'; ctx.fillText(t, x, y); },
    rect: (x, y, w, h, fill) => { ctx.fillStyle = fill; ctx.fillRect(x, y, w, h); },
    line: (x1, y1, x2, y2, c, w) => { ctx.strokeStyle = c; ctx.lineWidth = w; ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke(); },
    image: async (b, mime, x, y, w, h) => { const bm = await createImageBitmap(new Blob([b as Uint8Array<ArrayBuffer>], { type: mime })); ctx.drawImage(bm, x, y, w, h); bm.close(); },
    newPage: async () => { await flush(); clear(); },
    finish: async () => { await flush(); canvas.width = canvas.height = 0; doc.setProducer('I-despise-pdf (offline)'); return doc.save({ useObjectStreams: true }); },
  };
}

interface Token { text: string; style: Style; space: boolean; w: number }

/** Lay out blocks onto pages and return the PDF. `latin` picks the text backend. */
export async function typeset(blocks: Block[], page: PageSetup, latin: boolean, signal?: AbortSignal, progress?: (f: number) => void): Promise<{ bytes: Uint8Array; pages: number }> {
  const be = latin ? await pdfBackend(page) : await canvasBackend(page);
  const left = page.margin, right = page.width - page.margin, bottom = page.height - page.margin;
  let y = page.margin, pages = 1, empty = true;
  const breakPage = async () => { await be.newPage(); pages++; y = page.margin; empty = true; };
  const ensure = async (h: number) => { if (y + h > bottom && !empty) await breakPage(); };

  const tokenize = (runs: Run[], preserve: boolean): Token[] => {
    const out: Token[] = [];
    for (const r of runs) {
      for (const part of r.text.replace(/\t/g, '    ').split(preserve ? /( +|\n)/ : /(\s+)/)) {
        if (!part) continue;
        const space = /^\s+$/.test(part) && part !== '\n';
        const t = !preserve && space ? ' ' : part;
        out.push({ text: t, style: r.style, space, w: t === '\n' ? 0 : be.measure(t, r.style) });
      }
    }
    return out;
  };

  /** Split tokens into lines no wider than `width`; long words are broken by character. */
  const wrap = (tokens: Token[], width: number, preserve: boolean): Token[][] => {
    const lines: Token[][] = [];
    let line: Token[] = [], w = 0;
    const push = () => { while (!preserve && line.length && line[line.length - 1].space) line.pop(); lines.push(line); line = []; w = 0; };
    for (const t of tokens) {
      if (t.text === '\n') { push(); continue; }
      if (t.space && !line.length && !preserve) continue;
      if (w + t.w <= width || (!line.length && t.w <= width)) { line.push(t); w += t.w; continue; }
      if (t.space) { push(); continue; }
      if (t.w > width) {
        let chunk = '';
        for (const ch of t.text) {
          const cw = be.measure(chunk + ch, t.style);
          if (w + cw > width && (chunk || line.length)) {
            if (chunk) line.push({ ...t, text: chunk, w: be.measure(chunk, t.style) });
            push(); chunk = ch;
          } else chunk += ch;
        }
        if (chunk) { const tw = be.measure(chunk, t.style); line.push({ ...t, text: chunk, w: tw }); w += tw; }
        continue;
      }
      push();
      line.push(t); w = t.w;
    }
    if (line.length || !lines.length) push();
    return lines;
  };

  const drawLine = (line: Token[], x: number, baseline: number) => {
    // Draw runs of the same style together so complex scripts shape correctly.
    let i = 0;
    while (i < line.length) {
      let j = i, text = '', w = 0;
      while (j < line.length && line[j].style === line[i].style) { text += line[j].text; w += line[j].w; j++; }
      if (text.trim()) be.text(text, x, baseline, line[i].style);
      x += w; i = j;
    }
  };

  for (let bi = 0; bi < blocks.length; bi++) {
    if (signal) throwIfAborted(signal);
    if (bi % 40 === 0) { progress?.(bi / blocks.length); await yieldUI(); }
    const b = blocks[bi];
    if (b.kind === 'break') { if (!empty) await breakPage(); continue; }
    if (b.kind === 'rule') { await ensure(14); be.line(left, y + 7, right, y + 7, '#c8ccd4', 0.75); y += 14; empty = false; continue; }
    if (b.kind === 'table') { await table(b); continue; }
    if (b.kind === 'image') {
      const k = Math.min(1, (right - left) / b.w, (bottom - page.margin) / b.h); const w = b.w * k, h = b.h * k;
      if (!empty) y += 4; await ensure(h);
      try { await be.image(b.bytes, b.mime, b.align === 'center' ? left + (right - left - w) / 2 : left, y, w, h); } catch { /* an unreadable picture is skipped */ }
      y += h + 6; empty = false; continue;
    }

    const indent = b.indent ?? 0;
    const x0 = left + indent + (b.quote ? 12 : 0) + (b.shade ? 6 : 0);
    const width = right - x0 - (b.shade ? 6 : 0);
    const lines = wrap(tokenize(b.runs, !!b.preserve), width, !!b.preserve);
    if (!empty) y += b.before ?? 0;
    for (let li = 0; li < lines.length; li++) {
      const line = lines[li];
      const size = Math.max(...line.map((t) => t.style.size), ...b.runs.map((r) => r.style.size).slice(0, 1));
      const lh = size * (b.preserve ? 1.3 : 1.4);
      await ensure(lh);
      if (b.shade) be.rect(x0 - 6, y, width + 12, lh, '#f1f3f6');
      if (b.quote) be.rect(left + indent, y, 3, lh, '#c8ccd4');
      if (li === 0 && b.bullet) be.text(b.bullet, x0 - be.measure(b.bullet, b.runs[0].style) - 5, y + size * 1.05, b.runs[0].style);
      const lw = line.reduce((a, t) => a + t.w, 0);
      drawLine(line, b.align === 'center' ? left + (right - left - lw) / 2 : x0, y + size * 1.05);
      y += lh; empty = false;
    }
    y += b.after ?? 0;
  }

  async function table(b: Extract<Block, { kind: 'table' }>) {
    const s = b.style, bold = { ...s, bold: true }, pad = 4;
    const cols = Math.max(...b.rows.map((r) => r.length));
    if (!cols) return;
    const avail = right - left;
    const natural = Array.from({ length: cols }, (_, c) => Math.min(avail * 0.6, Math.max(18, ...b.rows.slice(0, 200).map((r, ri) => be.measure(r[c] ?? "", ri === 0 && b.header ? bold : s) + pad * 2 + 1))));
    const total = natural.reduce((a, v) => a + v, 0);
    let widths = natural;
    if (total > avail) {
      // Shrink wide columns first. Where it fits, keep each column at least as
      // wide as its longest word, so short headers never break mid-word.
      const word = Array.from({ length: cols }, (_, c) => Math.min(natural[c], Math.max(18, ...b.rows.slice(0, 200).flatMap((r, ri) => (r[c] ?? '').split(/\s+/).map((t) => be.measure(t, ri === 0 && b.header ? bold : s) + pad * 2)))));
      const flat = Math.min(avail / cols, 40);
      const mins = word.reduce((a, v) => a + v, 0) <= avail ? word : natural.map(() => flat);
      const minSum = mins.reduce((a, v) => a + v, 0);
      const k = (avail - minSum) / Math.max(1, total - minSum);
      widths = natural.map((w, c) => mins[c] + Math.max(0, w - mins[c]) * k);
    }
    const lh = s.size * 1.3;
    const layoutRow = (r: string[], ri: number) => widths.map((w, c) => wrap(tokenize([{ text: r[c] ?? '', style: ri === 0 && b.header ? bold : s }], false), w - pad * 2, false));
    const drawRow = (cells: Token[][][], shade: string | null) => {
      const h = Math.max(...cells.map((c) => c.length)) * lh + pad * 2;
      if (shade) be.rect(left, y, widths.reduce((a, v) => a + v, 0), h, shade);
      let x = left;
      cells.forEach((lines, c) => {
        lines.forEach((ln, k) => drawLine(ln, x + pad, y + pad + k * lh + s.size * 1.02));
        x += widths[c];
      });
      be.line(left, y + h, x, y + h, '#d5d9e0', 0.5);
      return h;
    };
    const headerCells = b.header ? layoutRow(b.rows[0], 0) : null;
    if (!empty) y += 6;
    for (let ri = 0; ri < b.rows.length; ri++) {
      if (ri % 50 === 0) { if (signal) throwIfAborted(signal); await yieldUI(); }
      const cells = ri === 0 && headerCells ? headerCells : layoutRow(b.rows[ri], ri);
      const h = Math.max(...cells.map((c) => c.length)) * lh + pad * 2;
      if (y + h > bottom && !empty) {
        await breakPage();
        if (headerCells && ri > 0) y += drawRow(headerCells, '#e8ebf0');
      }
      y += drawRow(cells, ri === 0 && headerCells ? '#e8ebf0' : ri % 2 ? null : '#f7f8fa');
      empty = false;
    }
    y += 8;
  }

  progress?.(1);
  return { bytes: await be.finish(), pages };
}

/** Decode text bytes: UTF-8 (default) or UTF-16 with a byte-order mark. */
export function decodeText(b: Uint8Array): string {
  if (b[0] === 0xff && b[1] === 0xfe) return new TextDecoder('utf-16le').decode(b.subarray(2));
  if (b[0] === 0xfe && b[1] === 0xff) return new TextDecoder('utf-16be').decode(b.subarray(2));
  return new TextDecoder('utf-8').decode(b).replace(/^﻿/, '');
}
