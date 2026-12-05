import { PDFArray, PDFDict, PDFDocument, PDFName, PDFRef, PDFStream } from '@cantoo/pdf-lib';
import { baseName, formatBytesPlain, pdfOut, safeName } from '../lib/files';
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

const FILTERS: Record<string, string> = {
  DCTDecode: 'JPEG', JPXDecode: 'JPEG 2000', FlateDecode: 'lossless', CCITTFaxDecode: 'fax', JBIG2Decode: 'JBIG2', LZWDecode: 'LZW', RunLengthDecode: 'RLE',
};

export const pdfSize: Tool = {
  id: 'pdf-size', name: 'Why is my PDF so big?', category: 'optimize', icon: I.chart, color: '#15803d',
  desc: 'See what takes up the space in a PDF — images, fonts, pages — and what would shrink it.',
  input: 'pdf', action: 'Analyse size', keywords: 'size analysis large heavy breakdown images fonts space audit',
  async run({ files }) {
    const f = files[0];
    const total = f.size;
    const doc = await loadPdf(f);
    const ctx = doc.context;
    const fontFiles = new Map<string, string>();
    const contentRefs = new Set<string>();
    for (const page of doc.getPages()) {
      const c = page.node.get(PDFName.of('Contents'));
      if (c instanceof PDFRef) contentRefs.add(c.toString());
      if (c instanceof PDFArray) c.asArray().forEach((r) => r instanceof PDFRef && contentRefs.add(r.toString()));
    }
    for (const [, obj] of ctx.enumerateIndirectObjects()) {
      if (!(obj instanceof PDFDict) || obj.get(PDFName.of('Type')) !== PDFName.of('FontDescriptor')) continue;
      const name = String(obj.get(PDFName.of('FontName')) ?? '').replace(/^\/([A-Z]{6}\+)?/, '') || 'Font';
      for (const k of ['FontFile', 'FontFile2', 'FontFile3']) {
        const r = obj.get(PDFName.of(k));
        if (r instanceof PDFRef) fontFiles.set(r.toString(), name);
      }
    }
    const sums: Record<string, number> = { Images: 0, Fonts: 0, 'Page content': 0, Attachments: 0, Metadata: 0, 'Other data': 0 };
    const images: { w: number; h: number; kind: string; size: number }[] = [];
    const fonts = new Map<string, number>();
    let streams = 0;
    for (const [ref, obj] of ctx.enumerateIndirectObjects()) {
      if (!(obj instanceof PDFStream)) continue;
      const d = obj.dict;
      const type = d.get(PDFName.of('Type')), sub = d.get(PDFName.of('Subtype'));
      if (type === PDFName.of('ObjStm') || type === PDFName.of('XRef')) continue;
      const size = obj.getContentsSize();
      streams += size;
      const key = ref.toString();
      if (sub === PDFName.of('Image')) {
        sums.Images += size;
        const filt = d.get(PDFName.of('Filter'));
        const fname = filt instanceof PDFName ? filt.decodeText() : filt instanceof PDFArray && filt.size() ? String(filt.get(filt.size() - 1)).slice(1) : '';
        images.push({ w: Number(String(d.get(PDFName.of('Width')))), h: Number(String(d.get(PDFName.of('Height')))), kind: FILTERS[fname] ?? (fname || 'raw'), size });
      } else if (fontFiles.has(key)) {
        sums.Fonts += size;
        fonts.set(fontFiles.get(key)!, (fonts.get(fontFiles.get(key)!) ?? 0) + size);
      } else if (contentRefs.has(key) || sub === PDFName.of('Form')) sums['Page content'] += size;
      else if (type === PDFName.of('EmbeddedFile')) sums.Attachments += size;
      else if (type === PDFName.of('Metadata')) sums.Metadata += size;
      else sums['Other data'] += size;
    }
    sums['Other data'] += Math.max(0, total - streams);
    const pct = (n: number) => `${Math.round((n / total) * 100)}%`;
    const ranked = Object.entries(sums).filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]);
    const details: [string, string][] = ranked.map(([k, v]) => [k, `${formatBytesPlain(v)} (${pct(v)})${k === 'Images' ? ` · ${images.length} image${images.length === 1 ? '' : 's'}` : k === 'Fonts' ? ` · ${fonts.size} font${fonts.size === 1 ? '' : 's'}` : ''}`]);
    const pages = doc.getPageCount();
    details.unshift(['File', `${formatBytesPlain(total)} · ${pages} page${pages === 1 ? '' : 's'} · ${formatBytesPlain(total / Math.max(1, pages))} per page`]);
    const big = images.sort((a, b) => b.size - a.size).slice(0, 3);
    if (big.length) details.push(['Largest images', big.map((i) => `${i.w}×${i.h} ${i.kind}, ${formatBytesPlain(i.size)}`).join('\n')]);
    const topFonts = [...fonts].sort((a, b) => b[1] - a[1]).slice(0, 3);
    if (topFonts.length) details.push(['Largest fonts', topFonts.map(([n, s]) => `${n}, ${formatBytesPlain(s)}`).join('\n')]);

    const tips: string[] = [];
    if (sums.Images / total > 0.4) tips.push(`Images are ${pct(sums.Images)} of the file. Compress PDF (Recommended) should shrink it a lot.`);
    if (big.some((i) => i.w * i.h > 12e6)) tips.push('Some images have more than 12 megapixels — far more detail than a page needs.');
    if (sums.Fonts / total > 0.3) tips.push(`Fonts are ${pct(sums.Fonts)}. They are probably embedded in full; re-exporting with "subset fonts" helps.`);
    if (sums.Attachments > 0) tips.push(`Attached files take ${formatBytesPlain(sums.Attachments)}.`);
    if (sums['Other data'] / total > 0.4) tips.push('Much of the file is structure or leftover data. Compress PDF (Lossless) rebuilds it without changing the content.');
    if (!tips.length) tips.push('Nothing stands out: this PDF is already reasonably lean.');
    details.push(['What would help', tips.join('\n')]);
    const report = [`Size report: ${f.name}`, '', ...details.map(([k, v]) => `${k}:\n  ${v.replace(/\n/g, '\n  ')}`)].join('\n');
    return [{ name: safeName(`${baseName(f.name)}_size_report.txt`), mime: 'text/plain', bytes: new TextEncoder().encode(report + '\n'), note: `${ranked[0][0]} ${/s$/.test(ranked[0][0]) ? 'take' : 'takes'} up the most space (${pct(ranked[0][1])}).`, details }];
  },
};
