import { PDFDocument, concatTransformationMatrix, degrees, popGraphicsState, pushGraphicsState, rgb, type PDFPage } from '@cantoo/pdf-lib';
import { zipSync } from 'fflate';
import { baseName, formatBytesPlain, pdfOut, safeName, zipOutputs, type Output } from '../lib/files';
import { readPageText } from '../lib/pdftext';
import { loadPdf, pageFrame, savePdf, throwIfAborted, UserError, yieldUI } from './common';
import { I } from './icons';
import { subset } from './organize';
import { openForRender } from './raster';
import type { Tool } from './types';

const zipOrOne = (outs: Output[], name: string) => (outs.length === 1 ? outs : [zipOutputs(outs, name)]);
const range = (a: number, b: number) => Array.from({ length: b - a + 1 }, (_, i) => a + i);

export const alternate: Tool = {
  id: 'alternate', name: 'Alternate & mix', category: 'organize', icon: I.alternate, color: '#7c3aed',
  desc: 'Interleave pages from two or more PDFs, one page from each in turn.',
  input: 'pdf', multiple: true, minFiles: 2, sortable: true, action: 'Mix PDFs',
  keywords: 'interleave shuffle collate duplex odd even scan front back combine',
  fields: [{ type: 'checkbox', key: 'reverse', label: 'Reverse the second file (back sides scanned last page first)', default: false }],
  async run({ files, opts, progress, signal }) {
    const docs: PDFDocument[] = [];
    for (const f of files) docs.push(await loadPdf(f));
    const orders = docs.map((d, i) => { const p = d.getPageIndices(); return opts.reverse && i === 1 ? p.reverse() : p; });
    const out = await PDFDocument.create();
    const max = Math.max(...orders.map((o) => o.length));
    for (let k = 0; k < max; k++) {
      throwIfAborted(signal);
      progress(k / max, `Page ${k + 1} of ${max}`);
      for (let d = 0; d < docs.length; d++) {
        if (k >= orders[d].length) continue;
        const [p] = await out.copyPages(docs[d], [orders[d][k]]);
        out.addPage(p);
      }
      if (k % 20 === 0) await yieldUI();
    }
    return [{ ...pdfOut('mixed', await savePdf(out)), note: `${out.getPageCount()} pages from ${files.length} files` }];
  },
};

export const splitText: Tool = {
  id: 'split-text', name: 'Split by text', category: 'organize', icon: I.scissors, color: '#ea580c',
  desc: 'Start a new file at every page that contains a word or phrase you choose.',
  input: 'pdf', action: 'Split PDF', keywords: 'separate invoice statement keyword phrase search split',
  fields: [{ type: 'text', key: 'phrase', label: 'Text to look for', default: '', placeholder: 'e.g. Invoice No.', required: true, help: 'Not case-sensitive. Pages before the first match stay together in the first file.' }],
  async run({ files, opts, progress, signal }) {
    const phrase = String(opts.phrase).trim().toLowerCase().replace(/\s+/g, ' ');
    if (!phrase) throw new UserError('Enter the text to look for.');
    const r = await openForRender(files[0]);
    const starts: number[] = [];
    try {
      for (let i = 1; i <= r.numPages; i++) {
        throwIfAborted(signal);
        progress((i / r.numPages) * 0.6, `Reading page ${i} of ${r.numPages}`);
        const t = await readPageText(await r.getPage(i));
        if (t.text.toLowerCase().replace(/\s+/g, ' ').includes(phrase)) starts.push(i - 1);
      }
    } finally { r.loadingTask.destroy(); }
    if (!starts.length) throw new UserError(`"${opts.phrase}" was not found. Scanned pages need OCR first.`);
    if (starts[0] !== 0) starts.unshift(0);
    const src = await loadPdf(files[0]);
    const base = baseName(files[0].name);
    const outs: Output[] = [];
    for (let k = 0; k < starts.length; k++) {
      progress(0.6 + (k / starts.length) * 0.4, `Creating file ${k + 1} of ${starts.length}`);
      const end = (starts[k + 1] ?? src.getPageCount()) - 1;
      outs.push(pdfOut(`${base}_part${k + 1}_p${starts[k] + 1}-${end + 1}`, await subset(src, range(starts[k], end))));
      await yieldUI();
    }
    const res = zipOrOne(outs, `${base}_split`);
    return [{ ...res[0], note: `${outs.length} file${outs.length === 1 ? '' : 's'} created` }];
  },
};

export const splitBookmarks: Tool = {
  id: 'split-bookmarks', name: 'Split by bookmarks', category: 'organize', icon: I.bookmark, color: '#c2410c',
  desc: 'Save each chapter or bookmarked section as its own PDF.',
  input: 'pdf', action: 'Split PDF', keywords: 'chapters outline sections table of contents toc split',
  fields: [{ type: 'segmented', key: 'level', label: 'Bookmark level', default: '1', options: [['1', 'Top level'], ['2', 'Top two levels']] }],
  async run({ files, opts, progress }) {
    const r = await openForRender(files[0]);
    const marks: { title: string; page: number }[] = [];
    try {
      const outline = await r.getOutline();
      if (!outline?.length) throw new UserError('This PDF has no bookmarks. Use Split PDF to split by page numbers instead.');
      const pageOf = async (dest: unknown): Promise<number | null> => {
        try {
          const d = typeof dest === 'string' ? await r.getDestination(dest) : dest;
          if (!Array.isArray(d) || !d.length) return null;
          return typeof d[0] === 'number' ? d[0] : await r.getPageIndex(d[0]);
        } catch { return null; }
      };
      const walk = async (items: any[], depth: number) => {
        for (const it of items) {
          const p = await pageOf(it.dest);
          if (p !== null) marks.push({ title: String(it.title || 'Section').trim(), page: p });
          if (depth < Number(opts.level) && it.items?.length) await walk(it.items, depth + 1);
        }
      };
      await walk(outline, 1);
    } finally { r.loadingTask.destroy(); }
    const byPage = new Map<number, string>();
    for (const m of marks.sort((a, b) => a.page - b.page)) if (!byPage.has(m.page)) byPage.set(m.page, m.title);
    if (!byPage.size) throw new UserError('None of the bookmarks point to a page in this file.');
    const src = await loadPdf(files[0]);
    const starts = [...byPage.keys()];
    if (starts[0] !== 0) { starts.unshift(0); byPage.set(0, 'Front matter'); }
    const outs: Output[] = [];
    for (let k = 0; k < starts.length; k++) {
      progress(k / starts.length, `Creating file ${k + 1} of ${starts.length}`);
      const end = (starts[k + 1] ?? src.getPageCount()) - 1;
      const title = byPage.get(starts[k])!.replace(/[^\p{L}\p{N} _-]+/gu, ' ').trim().slice(0, 60) || 'Section';
      outs.push(pdfOut(`${String(k + 1).padStart(2, '0')} ${title}`, await subset(src, range(starts[k], end))));
      await yieldUI();
    }
    const res = zipOrOne(outs, `${baseName(files[0].name)}_chapters`);
    return [{ ...res[0], note: `${outs.length} section${outs.length === 1 ? '' : 's'}` }];
  },
};

export const splitHalf: Tool = {
  id: 'split-half', name: 'Split in half', category: 'organize', icon: I.half, color: '#d97706',
  desc: 'Cut a PDF into two files, or slice every page down the middle for book scans.',
  input: 'pdf', action: 'Split in half', keywords: 'two halves book scan double page spread slice cut middle',
  fields: [
    { type: 'segmented', key: 'mode', label: 'What to split', default: 'pages', options: [['pages', 'Each page'], ['file', 'The file']] },
    { type: 'segmented', key: 'dir', label: 'Cut', default: 'v', options: [['v', 'Left | Right'], ['h', 'Top / Bottom']], showIf: (o) => o.mode === 'pages' },
    { type: 'checkbox', key: 'rtl', label: 'Right half first (right-to-left books)', default: false, showIf: (o) => o.mode === 'pages' && o.dir === 'v' },
  ],
  async run({ files, opts, progress, signal }) {
    const src = await loadPdf(files[0]);
    const n = src.getPageCount();
    const base = baseName(files[0].name);
    if (opts.mode === 'file') {
      if (n < 2) throw new UserError('This PDF has only one page.');
      const mid = Math.ceil(n / 2);
      return [zipOutputs([
        pdfOut(`${base}_part1_p1-${mid}`, await subset(src, range(0, mid - 1))),
        pdfOut(`${base}_part2_p${mid + 1}-${n}`, await subset(src, range(mid, n - 1))),
      ], `${base}_halves`)];
    }
    const out = await PDFDocument.create();
    for (let i = 0; i < n; i++) {
      throwIfAborted(signal);
      progress(i / n, `Page ${i + 1} of ${n}`);
      const copies = await out.copyPages(src, [i, i]);
      const fr = pageFrame(copies[0]);
      const halves: [number, number, number, number][] = opts.dir === 'h'
        ? [[0, fr.height / 2, fr.width, fr.height], [0, 0, fr.width, fr.height / 2]]
        : [[0, 0, fr.width / 2, fr.height], [fr.width / 2, 0, fr.width, fr.height]];
      if (opts.dir === 'v' && opts.rtl) halves.reverse();
      copies.forEach((p, k) => {
        const [x0, y0, x1, y1] = halves[k];
        const a = fr.toPage(x0, y0), b = fr.toPage(x1, y1);
        const box = [Math.min(a.x, b.x), Math.min(a.y, b.y), Math.abs(b.x - a.x), Math.abs(b.y - a.y)] as const;
        p.setMediaBox(...box);
        p.setCropBox(...box);
        out.addPage(p);
      });
      if (i % 20 === 0) await yieldUI();
    }
    return [{ ...pdfOut(`${base}_halved`, await savePdf(out)), note: `${n} pages → ${n * 2} pages` }];
  },
};

export const splitSize: Tool = {
  id: 'split-size', name: 'Split by size', category: 'organize', icon: I.package, color: '#b45309',
  desc: 'Break a large PDF into parts that each stay under a file-size limit.',
  input: 'pdf', action: 'Split PDF', keywords: 'upload limit email attachment mb portal gst size large',
  fields: [{ type: 'number', key: 'mb', label: 'Maximum size per file', default: 5, min: 0.1, max: 500, step: 0.1, suffix: 'MB', help: 'Common limits: email 20–25 MB, GST portal 5 MB.' }],
  async run({ files, opts, progress, signal }) {
    const limit = Math.max(0.05, Number(opts.mb) || 5) * 1024 * 1024;
    const src = await loadPdf(files[0]);
    const n = src.getPageCount();
    const base = baseName(files[0].name);
    const outs: Output[] = [];
    let start = 0, oversize = 0;
    while (start < n) {
      throwIfAborted(signal);
      progress(start / n, `Packing from page ${start + 1}`);
      let best = await subset(src, [start]);
      let good = start;
      if (best.length > limit) oversize++;
      else {
        // Grow the part quickly, then narrow down to the largest end page that fits.
        let step = 1, bad = n;
        while (good + 1 < n) {
          const cand = Math.min(n - 1, good + step);
          const bytes = await subset(src, range(start, cand));
          if (bytes.length <= limit) { good = cand; best = bytes; step *= 2; } else { bad = cand; break; }
          await yieldUI();
        }
        while (bad - good > 1) {
          const mid = (good + bad) >> 1;
          const bytes = await subset(src, range(start, mid));
          if (bytes.length <= limit) { good = mid; best = bytes; } else bad = mid;
          await yieldUI();
        }
      }
      outs.push(pdfOut(`${base}_part${outs.length + 1}_p${start + 1}-${good + 1}`, best));
      start = good + 1;
    }
    const sizes = outs.map((o) => formatBytesPlain(o.bytes.length)).join(', ');
    const res = zipOrOne(outs, `${base}_parts`);
    return [{ ...res[0], note: `${outs.length} part${outs.length === 1 ? '' : 's'}: ${sizes}${oversize ? ` · ${oversize} single page(s) are larger than the limit on their own — try Compress PDF first` : ''}` }];
  },
};

export const flip: Tool = {
  id: 'flip', name: 'Flip PDF', category: 'organize', icon: I.flip, color: '#0d9488',
  desc: 'Mirror pages horizontally, vertically or both.',
  input: 'pdf', action: 'Flip pages', keywords: 'mirror reflect reverse upside down transfer iron-on',
  fields: [{ type: 'segmented', key: 'mode', label: 'Flip', default: 'h', options: [['h', 'Horizontal'], ['v', 'Vertical'], ['both', 'Both']] }],
  note: 'Links and form fields keep their original positions.',
  async run({ files, opts }) {
    const doc = await loadPdf(files[0]);
    for (const page of doc.getPages()) {
      const cb = page.getCropBox();
      const sideways = page.getRotation().angle % 180 !== 0;
      let h = opts.mode !== 'v', v = opts.mode !== 'h';
      if (sideways) [h, v] = [v, h];
      const ctx = doc.context;
      const start = ctx.register(ctx.contentStream([pushGraphicsState(), concatTransformationMatrix(h ? -1 : 1, 0, 0, v ? -1 : 1, h ? 2 * cb.x + cb.width : 0, v ? 2 * cb.y + cb.height : 0)]));
      const end = ctx.register(ctx.contentStream([popGraphicsState()]));
      page.node.normalize();
      if (!page.node.wrapContentStreams(start, end)) throw new UserError('This PDF has a page layout that cannot be flipped.');
    }
    return [pdfOut(`${baseName(files[0].name)}_flipped`, await savePdf(doc))];
  },
};

const NUP: Record<string, [cols: number, rows: number, landscape: boolean]> = {
  '2': [2, 1, true], '4': [2, 2, false], '6': [3, 2, true], '9': [3, 3, false], '16': [4, 4, false],
};

/** Draw an embedded page so it appears upright (honouring its /Rotate) inside a box. */
function placeUpright(sheet: PDFPage, src: PDFPage, emb: Awaited<ReturnType<PDFDocument['embedPage']>>, x: number, y: number, w: number, h: number) {
  const angle = ((src.getRotation().angle % 360) + 360) % 360;
  const sideways = angle === 90 || angle === 270;
  const vw = sideways ? emb.height : emb.width, vh = sideways ? emb.width : emb.height;
  const s = Math.min(w / vw, h / vh);
  const px = x + (w - vw * s) / 2, py = y + (h - vh * s) / 2;
  const W = emb.width * s, H = emb.height * s;
  const at: Record<number, [number, number]> = { 0: [px, py], 90: [px, py + W], 180: [px + W, py + H], 270: [px + H, py] };
  sheet.drawPage(emb, { x: at[angle][0], y: at[angle][1], xScale: s, yScale: s, rotate: degrees(-angle) });
  return { x: px, y: py, w: vw * s, h: vh * s };
}

export const nUp: Tool = {
  id: 'n-up', name: 'Pages per sheet', category: 'organize', icon: I.nup, color: '#4f46e5',
  desc: 'Place 2, 4, 6, 9 or 16 pages on one sheet to save paper.',
  input: 'pdf', action: 'Create sheets', keywords: 'n-up nup multiple pages per sheet handout print booklet 2-up 4-up',
  fields: [
    { type: 'segmented', key: 'n', label: 'Pages per sheet', default: '2', options: [['2', '2'], ['4', '4'], ['6', '6'], ['9', '9'], ['16', '16']] },
    { type: 'select', key: 'sheet', label: 'Sheet size', default: 'a4', options: [['a4', 'A4'], ['letter', 'US Letter']] },
    { type: 'segmented', key: 'order', label: 'Order', default: 'row', options: [['row', 'Across, then down'], ['col', 'Down, then across']] },
    { type: 'checkbox', key: 'border', label: 'Draw a border around each page', default: true },
  ],
  async run({ files, opts, progress, signal }) {
    const src = await loadPdf(files[0]);
    const [cols, rows, land] = NUP[opts.n];
    const [a, b] = opts.sheet === 'letter' ? [612, 792] : [595.28, 841.89];
    const [W, H] = land ? [b, a] : [a, b];
    const m = 20, g = 10;
    const cw = (W - 2 * m - (cols - 1) * g) / cols, ch = (H - 2 * m - (rows - 1) * g) / rows;
    const per = cols * rows;
    const pages = src.getPages();
    const out = await PDFDocument.create();
    for (let s = 0; s < pages.length; s += per) {
      throwIfAborted(signal);
      progress(s / pages.length, `Sheet ${s / per + 1} of ${Math.ceil(pages.length / per)}`);
      const group = pages.slice(s, s + per);
      const embedded = await out.embedPages(group, group.map((p) => { const c = p.getCropBox(); return { left: c.x, bottom: c.y, right: c.x + c.width, top: c.y + c.height }; }));
      const sheet = out.addPage([W, H]);
      group.forEach((p, k) => {
        const c = opts.order === 'col' ? Math.floor(k / rows) : k % cols;
        const r = opts.order === 'col' ? k % rows : Math.floor(k / cols);
        const box = placeUpright(sheet, p, embedded[k], m + c * (cw + g), H - m - (r + 1) * ch - r * g, cw, ch);
        if (opts.border) sheet.drawRectangle({ x: box.x, y: box.y, width: box.w, height: box.h, borderColor: rgb(0.6, 0.62, 0.66), borderWidth: 0.6 });
      });
      await yieldUI();
    }
    return [{ ...pdfOut(`${baseName(files[0].name)}_${opts.n}-up`, await savePdf(out)), note: `${pages.length} pages on ${out.getPageCount()} sheet${out.getPageCount() === 1 ? '' : 's'}` }];
  },
};

export const toZip: Tool = {
  id: 'pdf-to-zip', name: 'PDFs to ZIP', category: 'organize', icon: I.zip, color: '#57534e',
  desc: 'Bundle several PDFs into one compressed ZIP archive.',
  input: 'pdf', multiple: true, action: 'Create ZIP', keywords: 'archive bundle compress zip package',
  async run({ files, progress }) {
    const entries: Record<string, Uint8Array> = {};
    let total = 0;
    for (let i = 0; i < files.length; i++) {
      progress(i / files.length, `Adding ${files[i].name}`);
      let name = safeName(files[i].name), k = 1;
      while (entries[name]) name = safeName(files[i].name).replace(/(\.[^.]+)?$/, `-${++k}$1`);
      const b = await files[i].bytes();
      entries[name] = b;
      total += b.length;
    }
    const bytes = zipSync(entries, { level: 6 });
    const name = files.length === 1 ? baseName(files[0].name) : 'pdfs';
    return [{ name: safeName(`${name}.zip`), mime: 'application/zip', bytes, note: `${files.length} file${files.length === 1 ? '' : 's'} · ${formatBytesPlain(total)} → ${formatBytesPlain(bytes.length)}` }];
  },
};
