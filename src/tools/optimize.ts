import { PDFDocument } from '@cantoo/pdf-lib';
import { baseName, formatBytesPlain, pdfOut } from '../lib/files';
import { loadPdf, savePdf, UserError } from './common';
import { I } from './icons';
import { openForRender, rasterizePdf } from './raster';
import type { Tool } from './types';

const LEVELS: Record<string, { dpi: number; q: number }> = {
  low: { dpi: 150, q: 0.75 },
  medium: { dpi: 110, q: 0.6 },
  high: { dpi: 72, q: 0.45 },
};

export const compress: Tool = {
  id: 'compress', name: 'Compress PDF', category: 'optimize', icon: I.compress, color: '#16a34a',
  desc: 'Make PDFs smaller for email and sharing.',
  input: 'pdf', action: 'Compress', keywords: 'reduce size shrink smaller optimize',
  fields: [
    { type: 'select', key: 'level', label: 'Compression', default: 'medium', options: [
      ['lossless', 'Lossless — keeps text, small savings'],
      ['low', 'Light — high quality images'],
      ['medium', 'Recommended — good quality'],
      ['high', 'Strong — smallest file'],
    ] },
    { type: 'checkbox', key: 'gray', label: 'Also convert to grayscale', default: false, showIf: (o) => o.level !== 'lossless' },
  ],
  note: 'Light, Recommended and Strong turn each page into an image, so text is no longer selectable. Use Lossless to keep text.',
  async run({ files, opts, progress, signal }) {
    const f = files[0];
    const original = await f.bytes();
    let bytes: Uint8Array;
    if (opts.level === 'lossless') {
      // Re-save with object streams, and also try a clean rebuild that drops
      // unreferenced objects; keep whichever is smaller.
      const doc = await loadPdf(f);
      const resaved = await savePdf(doc);
      const fresh = await PDFDocument.create();
      (await fresh.copyPages(doc, doc.getPageIndices())).forEach((p) => fresh.addPage(p));
      const t = doc.getTitle(), a = doc.getAuthor();
      if (t) fresh.setTitle(t);
      if (a) fresh.setAuthor(a);
      const rebuilt = await savePdf(fresh);
      bytes = rebuilt.length < resaved.length * 0.97 ? rebuilt : resaved;
    } else {
      const lv = LEVELS[opts.level];
      const doc = await openForRender(f);
      try { bytes = await rasterizePdf(doc, { dpi: lv.dpi, quality: lv.q, gray: opts.gray }, progress, signal); }
      finally { doc.loadingTask.destroy(); }
    }
    const name = `${baseName(f.name)}_compressed`;
    if (bytes.length >= original.length) {
      return [{ ...pdfOut(name, original), note: 'This PDF is already well optimized — the original is kept.' }];
    }
    const pct = Math.round((1 - bytes.length / original.length) * 100);
    return [{ ...pdfOut(name, bytes), note: `${formatBytesPlain(original.length)} → ${formatBytesPlain(bytes.length)} (−${pct}%)` }];
  },
};

export const repair: Tool = {
  id: 'repair', name: 'Repair PDF', category: 'optimize', icon: I.repair, color: '#0891b2',
  desc: 'Recover a damaged or corrupted PDF.',
  input: 'pdf', action: 'Repair', keywords: 'fix broken corrupt recover damaged',
  async run({ files, progress, signal }) {
    const f = files[0];
    // 1) Structural rebuild with pdf-lib (keeps text and vector content).
    try {
      const src = await loadPdf(f, { lenient: true });
      const out = await PDFDocument.create();
      const pages = await out.copyPages(src, src.getPageIndices());
      pages.forEach((p) => out.addPage(p));
      if (pages.length) return [{ ...pdfOut(`${baseName(f.name)}_repaired`, await savePdf(out)), note: `Rebuilt ${pages.length} page(s).` }];
    } catch (e) {
      if (e instanceof UserError) throw e;
    }
    // 2) Fall back to pdf.js, which tolerates more damage, and re-render pages.
    progress(0.1, 'Trying deep recovery');
    const doc = await openForRender(f).catch(() => { throw new UserError('This file is too damaged to recover.'); });
    try {
      const bytes = await rasterizePdf(doc, { dpi: 150, quality: 0.85 }, progress, signal);
      return [{ ...pdfOut(`${baseName(f.name)}_repaired`, bytes), note: 'Recovered as images (text is not selectable).' }];
    } finally { doc.loadingTask.destroy(); }
  },
};
