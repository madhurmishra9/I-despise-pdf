// More PDF tools: page order and layout (duplicate, reverse, remove by range, odd/even, booklet,
// resize, margins), stamping a date, removing watermarks and metadata, passwords and permissions,
// and making PDFs from Word, PowerPoint, Excel and HTML files.
import { PDFArray, PDFDict, PDFDocument, PDFHexString, PDFName, PDFRef, PDFStream, StandardFonts, degrees, type PDFEmbeddedPage, type PDFPage } from '@cantoo/pdf-lib';
import { baseName, formatBytesPlain, pdfOut, zipOutputs, type Output } from '../../lib/files';
import { decodeText, isLatin, PAGE, typeset, type Block as LBlock } from '../../lib/layout';
import { docxToBlocks, drawSlide, htmlToBlocks, OfficeError, readPptx, readXlsx } from '../../lib/office';
import { canvasToBytes } from '../../lib/pdfjs';
import { parseRanges, selectPages } from '../../lib/ranges';
import * as P from '../../lib/pdfobj';
import { encodable, hexToRgb, loadPdf, pageFrame, saveCompact, savePdf, UserError } from '../common';
import { I } from '../icons';
import type { Block, LiveContext, LiveTool } from '../types';
import { fChk, fColor, fDate, fNum, fSel, fSeg, fText, fail, fileTool, note, stats, table, today } from './kit';

type Opts = Record<string, any>;
const S = 'pdf';
const plural = (n: number, w: string) => `${n.toLocaleString('en-US')} ${w}${n === 1 ? '' : 's'}`;
const pdf = (name: string, bytes: Uint8Array, label?: string): Block => ({ t: 'file', output: pdfOut(name, bytes), label });
const ranges = (input: string, n: number) => { try { return parseRanges(String(input ?? ''), n); } catch (e: any) { throw new UserError(e.message); } };
const pageSet = (input: string, n: number) => [...new Set(ranges(input, n).flat())].sort((a, b) => a - b);
async function copyPages(src: PDFDocument, order: number[]): Promise<Uint8Array> {
  const out = await PDFDocument.create(); const uniq = [...new Set(order)]; const copied = await out.copyPages(src, uniq); const by = new Map(uniq.map((p, i) => [p, copied[i]]));
  // A page used twice must be a separate copy, or both entries would be the same object.
  const used = new Set<number>(); for (const p of order) { if (used.has(p)) { const [again] = await out.copyPages(src, [p]); out.addPage(again); } else { out.addPage(by.get(p)!); used.add(p); } }
  return savePdf(out);
}
const MM = 72 / 25.4;

// ---------- organize ----------
const duplicate = fileTool(S, { id: 'duplicate-pages', name: 'Duplicate Pages', desc: 'Copy pages within a PDF — repeat chosen pages right after themselves, add copies at the end, or repeat the whole document', icon: I.copy, group: 'Organize', keywords: 'duplicate pages copy repeat pdf pages clone twice', accept: 'pdf', label: 'PDF', action: 'Duplicate',
  fields: [fSeg('what', 'Duplicate', [['pages', 'Some pages'], ['all', 'The whole document']], 'pages'), fText('pages', 'Pages', '1', { placeholder: 'e.g. 1, 3-4', showIf: (o) => o.what !== 'all' }), fNum('copies', 'Extra copies', 1, { min: 1, max: 50 }),
    fSel('where', 'Put the copies', [['after', 'Right after each page'], ['end', 'At the end']], 'after', { showIf: (o) => o.what !== 'all' }), fSel('collate', 'Order', [['collate', '1 2 3, 1 2 3 (collated)'], ['group', '1 1, 2 2, 3 3']], 'collate', { showIf: (o) => o.what === 'all' })],
  fn: async (ctx) => {
    const src = await loadPdf(ctx.files[0]); const n = src.getPageCount(); const k = Math.max(1, Math.min(50, Math.round(Number(ctx.opts.copies) || 1))); const all = Array.from({ length: n }, (_, i) => i); let order: number[];
    if (ctx.opts.what === 'all') order = ctx.opts.collate === 'group' ? all.flatMap((p) => Array(k + 1).fill(p)) : Array.from({ length: k + 1 }, () => all).flat();
    else { const pick = new Set(pageSet(ctx.opts.pages, n)); order = ctx.opts.where === 'end' ? [...all, ...Array.from({ length: k }, () => [...pick].sort((a, b) => a - b)).flat()] : all.flatMap((p) => (pick.has(p) ? Array(k + 1).fill(p) : [p])); }
    if (order.length > 5000) fail('That would make more than 5,000 pages — choose fewer copies');
    return [pdf(`${baseName(ctx.files[0].name)}-duplicated`, await copyPages(src, order)), stats([['Pages', `${n} → ${order.length}`]])];
  } });
const reverse = fileTool(S, { id: 'reverse-pages', name: 'Reverse Pages', desc: 'Put the pages in reverse order — last page first — for scans fed the wrong way round', icon: I.sort, group: 'Organize', keywords: 'reverse pages order backwards flip order last first scan', accept: 'pdf', label: 'PDF', action: 'Reverse',
  fields: [fSeg('which', 'Reverse', [['all', 'All pages'], ['range', 'Only some pages']], 'all'), fText('range', 'Pages', '1-4', { showIf: (o) => o.which === 'range' })],
  fn: async (ctx) => {
    const src = await loadPdf(ctx.files[0]); const n = src.getPageCount(); let order = Array.from({ length: n }, (_, i) => n - 1 - i);
    if (ctx.opts.which === 'range') { const sel = pageSet(ctx.opts.range, n); const rev = [...sel].reverse(); order = Array.from({ length: n }, (_, i) => i); sel.forEach((p, i) => { order[p] = rev[i]; }); }
    return [pdf(`${baseName(ctx.files[0].name)}-reversed`, await copyPages(src, order)), stats([['Pages', n]])];
  } });
const removeRange = fileTool(S, { id: 'remove-pages-by-range', name: 'Remove Pages by Range', desc: 'Delete pages by typing them — like “2, 5-8, 12-” — without tapping through thumbnails', icon: I.remove, group: 'Organize', keywords: 'remove pages by range delete pages numbers 1-3 type pages', accept: 'pdf', label: 'PDF', action: 'Remove pages',
  fields: [fText('ranges', 'Pages to remove', '2', { placeholder: 'e.g. 2, 5-8, 12-' })],
  fn: async (ctx) => {
    const src = await loadPdf(ctx.files[0]); const n = src.getPageCount(); const drop = new Set(pageSet(ctx.opts.ranges, n)); if (drop.size >= n) fail('That would remove every page — leave at least one');
    const keep = Array.from({ length: n }, (_, i) => i).filter((i) => !drop.has(i)); return [pdf(`${baseName(ctx.files[0].name)}-removed`, await copyPages(src, keep)), stats([['Removed', drop.size], ['Pages left', keep.length]])];
  } });
const oddEven = fileTool(S, { id: 'extract-odd-or-even-pages', name: 'Extract Odd or Even Pages', desc: 'Save just the odd pages, just the even pages, or both as two files — handy for manual double-sided printing', icon: I.alternate, group: 'Organize', keywords: 'extract odd even pages split duplex manual double sided printing front back', accept: 'pdf', label: 'PDF', action: 'Extract',
  fields: [fSeg('which', 'Pages', [['odd', 'Odd (1, 3, 5…)'], ['even', 'Even (2, 4, 6…)'], ['both', 'Both, as two files']], 'odd'), fChk('rev', 'Reverse the even pages (for printing the backs)', false, { showIf: (o) => o.which !== 'odd' })],
  fn: async (ctx) => {
    const src = await loadPdf(ctx.files[0]); const n = src.getPageCount(); const base = baseName(ctx.files[0].name); const odd = selectPages('odd', '', n); let even = selectPages('even', '', n); if (ctx.opts.rev) even = even.reverse();
    if (ctx.opts.which === 'even' && !even.length) fail('This PDF has only one page, so it has no even pages');
    if (ctx.opts.which === 'both') { const outs: Output[] = [pdfOut(`${base}-odd`, await copyPages(src, odd))]; if (even.length) outs.push(pdfOut(`${base}-even`, await copyPages(src, even))); return [{ t: 'file', output: zipOutputs(outs, `${base}-odd-even`), label: 'Odd and even pages (ZIP)' }, ...outs.map((o): Block => ({ t: 'file', output: o })), stats([['Odd pages', odd.length], ['Even pages', even.length]])]; }
    const list = ctx.opts.which === 'even' ? even : odd; return [pdf(`${base}-${ctx.opts.which}`, await copyPages(src, list)), stats([['Pages', `${n} → ${list.length}`]])];
  } });

/** Draw an embedded page the way it appears (its /Rotate applied) with its visual bottom-left at (x, y). */
function drawUpright(target: PDFPage, emb: PDFEmbeddedPage, angle: number, x: number, y: number, k: number) {
  const W = emb.width * k, H = emb.height * k;
  if (angle === 90) target.drawPage(emb, { x, y: y + W, xScale: k, yScale: k, rotate: degrees(-90) });
  else if (angle === 180) target.drawPage(emb, { x: x + W, y: y + H, xScale: k, yScale: k, rotate: degrees(-180) });
  else if (angle === 270) target.drawPage(emb, { x: x + H, y, xScale: k, yScale: k, rotate: degrees(90) });
  else target.drawPage(emb, { x, y, xScale: k, yScale: k });
}
async function embedAll(out: PDFDocument, src: PDFDocument) {
  const pages = src.getPages(); const emb = await out.embedPages(pages, pages.map((p) => { const b = p.getCropBox(); return { left: b.x, bottom: b.y, right: b.x + b.width, top: b.y + b.height }; }));
  return pages.map((p, i) => { const a = (((p.getRotation().angle % 360) + 360) % 360); const fr = pageFrame(p); return { emb: emb[i], angle: a, w: fr.width, h: fr.height }; });
}
const SHEETS: [string, string][] = [['auto', 'Twice the page size'], ['a4', 'A4 landscape'], ['letter', 'US Letter landscape'], ['a3', 'A3 landscape'], ['tabloid', 'Tabloid landscape']];
const SHEET_SIZE: Record<string, [number, number]> = { a4: [841.89, 595.28], letter: [792, 612], a3: [1190.55, 841.89], tabloid: [1224, 792] };
export function bookletOrder(n: number): [number, number][] { const m = Math.ceil(n / 4) * 4; const out: [number, number][] = []; for (let s = 0; s < m / 4; s++) { out.push([m - 1 - 2 * s, 2 * s]); out.push([2 * s + 1, m - 2 - 2 * s]); } return out; }
const booklet = fileTool(S, { id: 'pdf-booklet-maker', name: 'PDF Booklet Maker', desc: 'Arrange pages for a folded booklet: print double-sided, fold the stack in half and staple — pages come out in order', icon: I.bookOpen, group: 'Organize', keywords: 'pdf booklet maker imposition saddle stitch fold zine brochure 2-up print booklet', accept: 'pdf', label: 'PDF', action: 'Make booklet',
  fields: [fSel('sheet', 'Sheet', SHEETS, 'auto'), fSeg('bind', 'Binding', [['left', 'Left (most languages)'], ['right', 'Right (Arabic, Hebrew, Japanese)']], 'left'), fChk('fold', 'Faint fold line', false)],
  note: 'Print double-sided, flipping on the short edge. Blank pages are added at the end to make a multiple of 4.',
  fn: async (ctx) => {
    const src = await loadPdf(ctx.files[0]); const n = src.getPageCount(); if (n < 2) fail('A booklet needs at least 2 pages'); const out = await PDFDocument.create(); const pages = await embedAll(out, src);
    const pw = Math.max(...pages.map((p) => p.w)), ph = Math.max(...pages.map((p) => p.h)); const [SW, SH] = ctx.opts.sheet === 'auto' ? [pw * 2, ph] : SHEET_SIZE[ctx.opts.sheet];
    const order = bookletOrder(n);
    for (const pair of order) {
      const sheet = out.addPage([SW, SH]); const [l, r] = ctx.opts.bind === 'right' ? [pair[1], pair[0]] : pair;
      [l, r].forEach((pi, side) => { const p = pages[pi]; if (!p) return; const k = Math.min(SW / 2 / p.w, SH / p.h); const x = side * (SW / 2) + (SW / 2 - p.w * k) / 2, y = (SH - p.h * k) / 2; drawUpright(sheet, p.emb, p.angle, x, y, k); });
      if (ctx.opts.fold) sheet.drawLine({ start: { x: SW / 2, y: 0 }, end: { x: SW / 2, y: SH }, thickness: 0.3, color: hexToRgb('#c8ccd4'), dashArray: [3, 3] });
    }
    const blanks = Math.ceil(n / 4) * 4 - n;
    return [pdf(`${baseName(ctx.files[0].name)}-booklet`, await savePdf(out)), stats([['Pages', n], ['Sheets of paper', order.length / 2], ['Printed sides', order.length], ['Blank pages added', blanks]])];
  } });

const TARGETS: [string, string][] = [['a4', 'A4'], ['letter', 'US Letter'], ['legal', 'US Legal'], ['a3', 'A3'], ['a5', 'A5'], ['custom', 'Custom size']];
const TARGET_PT: Record<string, [number, number]> = { a4: [595.28, 841.89], letter: [612, 792], legal: [612, 1008], a3: [841.89, 1190.55], a5: [419.53, 595.28] };
const resize = fileTool(S, { id: 'resize-pdf-pages', name: 'Resize PDF Pages', desc: 'Change the page size — to A4, Letter or any size — scaling the content to fit, or put pages of mixed sizes on one size', icon: I.ruler, group: 'Organize', keywords: 'resize pdf pages change page size scale a4 letter fit paper size convert', accept: 'pdf', label: 'PDF', action: 'Resize pages',
  fields: [fSel('size', 'New size', TARGETS, 'a4'), fNum('cw', 'Width (mm)', 210, { min: 10, max: 5000, showIf: (o) => o.size === 'custom' }), fNum('ch', 'Height (mm)', 297, { min: 10, max: 5000, showIf: (o) => o.size === 'custom' }),
    fSeg('orient', 'Orientation', [['auto', 'Same as each page'], ['portrait', 'Portrait'], ['landscape', 'Landscape']], 'auto'), fSel('fit', 'Content', [['fit', 'Scale to fit (keep proportions)'], ['fill', 'Scale to fill (may crop edges)'], ['none', 'Don’t scale (centre it)']], 'fit')],
  fn: async (ctx) => {
    const o = ctx.opts; const [bw, bh] = o.size === 'custom' ? [Number(o.cw) * MM, Number(o.ch) * MM] : TARGET_PT[o.size]; if (!(bw > 5 && bh > 5)) fail('Enter a width and height');
    const src = await loadPdf(ctx.files[0]); const out = await PDFDocument.create(); const pages = await embedAll(out, src); let scaled = 0;
    for (const p of pages) {
      const land = o.orient === 'landscape' || (o.orient === 'auto' && p.w > p.h); const W = land ? Math.max(bw, bh) : Math.min(bw, bh), H = land ? Math.min(bw, bh) : Math.max(bw, bh);
      const k = o.fit === 'none' ? 1 : o.fit === 'fill' ? Math.max(W / p.w, H / p.h) : Math.min(W / p.w, H / p.h); if (Math.abs(k - 1) > 0.01) scaled++;
      const pg = out.addPage([W, H]); drawUpright(pg, p.emb, p.angle, (W - p.w * k) / 2, (H - p.h * k) / 2, k);
    }
    return [pdf(`${baseName(ctx.files[0].name)}-resized`, await savePdf(out)), stats([['Pages', pages.length], ['New size', `${(bw / MM).toFixed(0)} × ${(bh / MM).toFixed(0)} mm`], ['Scaled', scaled]]), note('Links and form fields don’t survive resizing; the page content does.')];
  } });

const margins = fileTool(S, { id: 'add-margins-to-pdf', name: 'Add Margins to PDF', desc: 'Add white space around pages — for binding, notes or printers that cut off the edges — by enlarging the page or shrinking the content', icon: I.frame, group: 'Organize', keywords: 'add margins pdf white space border padding binding gutter enlarge page', accept: 'pdf', label: 'PDF', action: 'Add margins',
  fields: [fSeg('mode', 'How', [['grow', 'Make pages bigger'], ['shrink', 'Keep page size, shrink content']], 'grow'), fNum('all', 'Margin on every side (mm)', 10, { min: 0, max: 200, step: 0.5 }), fChk('each', 'Set each side separately', false),
    ...(['top', 'right', 'bottom', 'left'] as const).map((k) => fNum(k, `${k[0].toUpperCase()}${k.slice(1)} (mm)`, 10, { min: 0, max: 200, step: 0.5, showIf: (o) => !!o.each })), fChk('mirror', 'Mirror left and right on even pages (for binding)', false)],
  fn: async (ctx) => {
    const o = ctx.opts; const v = (k: string) => (o.each ? Number(o[k]) : Number(o.all)) * MM; const base = { top: v('top'), right: v('right'), bottom: v('bottom'), left: v('left') }; if (Object.values(base).some((x) => !(x >= 0))) fail('Margins must be 0 or more');
    if (Object.values(base).every((x) => x === 0)) fail('Set a margin bigger than 0');
    const src = await loadPdf(ctx.files[0]); const sideOf = (i: number) => (o.mirror && i % 2 === 1 ? { ...base, left: base.right, right: base.left } : base);
    if (o.mode === 'grow') {
      src.getPages().forEach((p, i) => {
        const m = sideOf(i); const a = (((p.getRotation().angle % 360) + 360) % 360); const b = p.getCropBox();
        // Visual sides → the unrotated box's sides.
        const [L, T, R, B] = a === 90 ? [m.top, m.right, m.bottom, m.left] : a === 180 ? [m.right, m.bottom, m.left, m.top] : a === 270 ? [m.bottom, m.left, m.top, m.right] : [m.left, m.top, m.right, m.bottom];
        const nb = { x: b.x - L, y: b.y - B, w: b.width + L + R, h: b.height + T + B }; p.setMediaBox(nb.x, nb.y, nb.w, nb.h); p.setCropBox(nb.x, nb.y, nb.w, nb.h); p.node.delete(PDFName.of('TrimBox')); p.node.delete(PDFName.of('BleedBox')); p.node.delete(PDFName.of('ArtBox'));
      });
      const f = src.getPages()[0]; const fr = pageFrame(f);
      return [pdf(`${baseName(ctx.files[0].name)}-margins`, await savePdf(src)), stats([['Pages', src.getPageCount()], ['Page 1 now', `${(fr.width / MM).toFixed(1)} × ${(fr.height / MM).toFixed(1)} mm`]]), note('The content is untouched (links and text stay as they were); only the pages grew.', 'ok')];
    }
    const out = await PDFDocument.create(); const pages = await embedAll(out, src);
    pages.forEach((p, i) => { const m = sideOf(i); const aw = p.w - m.left - m.right, ah = p.h - m.top - m.bottom; if (aw < 10 || ah < 10) fail('The margins are bigger than the page'); const k = Math.min(aw / p.w, ah / p.h); const pg = out.addPage([p.w, p.h]); drawUpright(pg, p.emb, p.angle, m.left + (aw - p.w * k) / 2, m.bottom + (ah - p.h * k) / 2, k); });
    return [pdf(`${baseName(ctx.files[0].name)}-margins`, await savePdf(out)), stats([['Pages', pages.length], ['Content scaled to', `${Math.round(Math.min((pages[0].w - sideOf(0).left - sideOf(0).right) / pages[0].w, (pages[0].h - sideOf(0).top - sideOf(0).bottom) / pages[0].h) * 100)}%`]])];
  } });

// ---------- edit ----------
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
export function formatDate(iso: string, f: string): string {
  const m = String(iso).match(/^(\d{4})-(\d{2})-(\d{2})/); if (!m) throw new UserError('Choose a date'); const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])]; const p = (n: number) => String(n).padStart(2, '0');
  return f === 'dmy' ? `${p(d)}/${p(mo)}/${y}` : f === 'mdy' ? `${p(mo)}/${p(d)}/${y}` : f === 'long' ? `${d} ${MONTHS[mo - 1]} ${y}` : f === 'us-long' ? `${MONTHS[mo - 1]} ${d}, ${y}` : f === 'dot' ? `${p(d)}.${p(mo)}.${y}` : `${y}-${p(mo)}-${p(d)}`;
}
const addDate = fileTool(S, { id: 'add-date-to-pdf', name: 'Add Date to PDF', desc: 'Stamp a date on the pages — today or any date, in the format you like, in any corner', icon: I.calendar, group: 'Edit', keywords: 'add date to pdf stamp date received signed dated today timestamp', accept: 'pdf', label: 'PDF', action: 'Add date',
  fields: [fDate('date', 'Date', today()), fSel('fmt', 'Format', [['iso', '2025-01-31'], ['dmy', '31/01/2025'], ['mdy', '01/31/2025'], ['dot', '31.01.2025'], ['long', '31 January 2025'], ['us-long', 'January 31, 2025']], 'iso'), fText('prefix', 'Text before the date', 'Date: '),
    fSel('pos', 'Position', [['tr', 'Top right'], ['tc', 'Top centre'], ['tl', 'Top left'], ['br', 'Bottom right'], ['bc', 'Bottom centre'], ['bl', 'Bottom left']], 'tr'), fNum('size', 'Text size (pt)', 11, { min: 5, max: 72 }), fColor('color', 'Colour', '#1a1918'),
    fSeg('pages', 'Pages', [['all', 'All'], ['first', 'First'], ['last', 'Last'], ['custom', 'Custom']], 'all'), fText('custom', 'Page numbers', '1', { showIf: (o) => o.pages === 'custom' }), fNum('margin', 'Distance from the edge (mm)', 10, { min: 0, max: 100 })],
  fn: async (ctx) => {
    const o = ctx.opts; const label = `${o.prefix ?? ''}${formatDate(o.date, o.fmt)}`; const doc = await loadPdf(ctx.files[0]); const font = await doc.embedFont(StandardFonts.Helvetica); const text = encodable(font, label); const size = Number(o.size); const m = Number(o.margin) * MM;
    const list = o.pages === 'custom' ? pageSet(o.custom, doc.getPageCount()) : selectPages(o.pages, '', doc.getPageCount());
    for (const i of list) {
      const p = doc.getPage(i); const fr = pageFrame(p); const w = font.widthOfTextAtSize(text, size); const pos = String(o.pos);
      const vx = pos[1] === 'l' ? m : pos[1] === 'r' ? fr.width - m - w : (fr.width - w) / 2; const vy = pos[0] === 't' ? fr.height - m - size * 0.8 : m; const at = fr.toPage(vx, vy);
      p.drawText(text, { x: at.x, y: at.y, size, font, color: hexToRgb(o.color), rotate: degrees(fr.angle) });
    }
    return [pdf(`${baseName(ctx.files[0].name)}-dated`, await savePdf(doc)), stats([['Stamped', label], ['Pages', list.length]]), ...(text !== label ? [note('Some characters can’t be drawn with the built-in font and were replaced with “?”.', 'warn')] : [])];
  } });

const removeWm = fileTool(S, { id: 'remove-pdf-watermark', name: 'Remove PDF Watermark', desc: 'Take out watermarks that were added as text or as a marked layer — “DRAFT”, “CONFIDENTIAL”, a company stamp — while keeping the page content', icon: I.eraser, group: 'Edit', keywords: 'remove pdf watermark delete watermark draft confidential stamp layer clean', accept: 'pdf', label: 'PDF', action: 'Remove watermark',
  fields: [fText('words', 'Watermark text (optional)', '', { placeholder: 'e.g. CONFIDENTIAL, DRAFT', help: 'Text objects containing these words are removed. Separate several with commas.' }), fChk('marked', 'Remove content marked as a watermark (and watermark layers)', true), fChk('annots', 'Remove watermark annotations', true), fChk('stamps', 'Remove stamps that repeat on every page (logos, overlays)', false)],
  note: 'Watermarks that are part of a scanned picture can’t be separated from it, so they stay.',
  fn: async (ctx) => {
    const o = ctx.opts; const doc = await loadPdf(ctx.files[0]); const words = String(o.words ?? '').split(',').map((s) => s.trim()).filter(Boolean); const counts = new Map<string, number>(); const bump = (k: string, n = 1) => counts.set(k, (counts.get(k) ?? 0) + n);
    // Layers whose name says watermark.
    const layers = new Set<string>(); const ocp = P.dictGet(doc, doc.catalog, 'OCProperties') as PDFDict | undefined; const wmLayerRefs = new Set<any>();
    if (o.marked && ocp instanceof PDFDict) { const g = P.dictGet(doc, ocp, 'OCGs'); if (g instanceof PDFArray) for (let i = 0; i < g.size(); i++) { const ref = g.get(i); const d = P.look<PDFDict>(doc, ref); if (d instanceof PDFDict && /watermark|wasserzeichen|filigrane|draft|confidential/i.test(P.strOf(P.look(doc, d.get(P.N('Name')))))) wmLayerRefs.add(ref); } }
    const pages = doc.getPages();
    // XObjects drawn on every page (the same object): candidates for stamps.
    let common = new Map<string, any>();
    if (o.stamps && pages.length > 1) pages.forEach((p, i) => { const res = P.resourcesOf(doc, p.node); const xo = res ? P.dictGet(doc, res, 'XObject') : undefined; const here = new Map<string, any>(); if (xo instanceof PDFDict) for (const [k, v] of xo.entries()) here.set(k.decodeText(), v); common = i === 0 ? here : new Map([...common].filter(([k, v]) => here.get(k) === v)); });
    const doneForms = new Set<any>();
    const clean = (bytes: Uint8Array, res: PDFDict | undefined, where: (b: Uint8Array) => void, top: boolean) => {
      layers.clear(); const props = res ? P.dictGet(doc, res, 'Properties') : undefined; if (props instanceof PDFDict) for (const [k, v] of props.entries()) if (wmLayerRefs.has(v)) layers.add(k.decodeText());
      const { ranges: r, kinds } = P.watermarkRanges(bytes, { layers, words, xobjects: top ? new Set(common.keys()) : new Set() }); if (!o.marked) { const keep = r.filter((_, i) => kinds[i] !== 'marked watermark'); kinds.splice(0, kinds.length, ...kinds.filter((k) => k !== 'marked watermark')); r.splice(0, r.length, ...keep); }
      kinds.forEach((k) => bump(k)); if (r.length) where(P.cut(bytes, r));
      // Watermarks often live inside a form XObject on the page.
      const xo = res ? P.dictGet(doc, res, 'XObject') : undefined; if (xo instanceof PDFDict) for (const [, v] of xo.entries()) { const s = P.look(doc, v); if (!(s instanceof PDFStream) || P.nameOf(s.dict.get(P.N('Subtype'))) !== 'Form' || doneForms.has(v)) continue; doneForms.add(v); const b = P.streamBytes(s); if (!b) continue; clean(b, P.dictGet(doc, s.dict, 'Resources') as PDFDict | undefined, (nb) => { const ns = doc.context.flateStream(nb, Object.fromEntries([...s.dict.entries()].filter(([k]) => !['Length', 'Filter', 'DecodeParms'].includes(k.decodeText())).map(([k, val]) => [k.decodeText(), val]))); if (v instanceof PDFRef) doc.context.assign(v, ns); }, false); }
    };
    pages.forEach((p) => {
      clean(P.pageContent(doc, p.node), P.resourcesOf(doc, p.node), (nb) => P.setPageContent(doc, p.node, nb), true);
      if (o.annots) { const an = P.dictGet(doc, p.node, 'Annots'); if (an instanceof PDFArray) { for (let i = an.size() - 1; i >= 0; i--) { const a = P.look<PDFDict>(doc, an.get(i)); if (a instanceof PDFDict && P.nameOf(a.get(P.N('Subtype'))) === 'Watermark') { an.remove(i); bump('watermark annotation'); } } } }
    });
    if (wmLayerRefs.size) bump('watermark layer', wmLayerRefs.size);
    const total = [...counts.values()].reduce((a, b) => a + b, 0) - (counts.get('watermark layer') ?? 0);
    if (!total) return [note(words.length ? `No text containing “${words.join('”, “')}” was found, and nothing is marked as a watermark. If the watermark is part of a picture or drawn as shapes, it can’t be removed safely.` : 'Nothing in this PDF is marked as a watermark. Type the watermark’s text above to remove it by its words.', 'warn')];
    return [pdf(`${baseName(ctx.files[0].name)}-no-watermark`, await savePdf(doc)), stats([['Removed', total], ['Pages', pages.length]]), table(['What', 'Count'], [...counts].map(([k, v]) => [k[0].toUpperCase() + k.slice(1), v]))];
  } });

const removeMeta = fileTool(S, { id: 'remove-pdf-metadata', name: 'Remove PDF Metadata', desc: 'Strip hidden information — title, author, software, dates, XMP, edit history and comment authors — and see exactly what was removed', icon: I.shield, group: 'Edit', keywords: 'remove pdf metadata strip author privacy clean exif xmp properties anonymize', accept: 'pdf', label: 'PDF', action: 'Remove metadata',
  fields: [fChk('xmp', 'XMP metadata (document and pages)', true), fChk('piece', 'Editing app data (PieceInfo)', true), fChk('authors', 'Names on comments and annotations', true), fChk('thumbs', 'Embedded page thumbnails', true), fChk('id', 'Give the file a new ID', true)],
  fn: async (ctx) => {
    const o = ctx.opts; const doc = await loadPdf(ctx.files[0]); const removed: [string, string][] = [];
    const info = P.look<PDFDict>(doc, doc.context.trailerInfo.Info as any); if (info instanceof PDFDict) for (const [k, v] of info.entries()) { const t = P.strOf(P.look(doc, v)); removed.push([`Info: ${k.decodeText()}`, t.length > 80 ? t.slice(0, 77) + '…' : t || '(empty)']); }
    if (doc.context.trailerInfo.Info) { doc.context.delete(doc.context.trailerInfo.Info as any); doc.context.trailerInfo.Info = undefined; }
    let xmp = 0, piece = 0, authors = 0, thumbs = 0;
    for (const [ref, obj] of doc.context.enumerateIndirectObjects()) {
      const d = obj instanceof PDFStream ? obj.dict : obj instanceof PDFDict ? obj : null; if (!d) continue;
      if (o.xmp && d.get(P.N('Metadata'))) { d.delete(P.N('Metadata')); xmp++; }
      if (o.xmp && P.nameOf(d.get(P.N('Type'))) === 'Metadata') { doc.context.delete(ref); }
      if (o.piece && d.get(P.N('PieceInfo'))) { d.delete(P.N('PieceInfo')); piece++; }
      if (o.thumbs && d.get(P.N('Thumb'))) { d.delete(P.N('Thumb')); thumbs++; }
      if (o.authors && d.get(P.N('Rect')) && d.get(P.N('T'))) { d.delete(P.N('T')); authors++; }
    }
    if (o.xmp && doc.catalog.get(P.N('Metadata'))) { doc.catalog.delete(P.N('Metadata')); xmp++; }
    if (xmp) removed.push(['XMP metadata', plural(xmp, 'block')]); if (piece) removed.push(['Editing app data', plural(piece, 'entry')]); if (authors) removed.push(['Comment authors', plural(authors, 'name')]); if (thumbs) removed.push(['Thumbnails', plural(thumbs, 'picture')]);
    if (o.id) { const id = new Uint8Array(16); crypto.getRandomValues(id); const hex = [...id].map((b) => b.toString(16).padStart(2, '0')).join(''); doc.context.trailerInfo.ID = doc.context.obj([PDFHexString.of(hex), PDFHexString.of(hex)]); removed.push(['File ID', 'replaced with a random one']); }
    const bytes = await saveCompact(doc, { updateFieldAppearances: false });
    return [pdf(`${baseName(ctx.files[0].name)}-clean`, bytes), stats([['Items removed', removed.length], ['File', `${formatBytesPlain(ctx.files[0].size)} → ${formatBytesPlain(bytes.length)}`]]),
      removed.length ? table(['Removed', 'Value'], removed) : note('This PDF had no metadata to remove.', 'ok'), note('Text and pictures on the pages can still identify you — use “Privacy Scan” to check them.')];
  } });

// ---------- security ----------
const PERMS = [fSel('print', 'Printing', [['high', 'Allowed'], ['low', 'Low quality only'], ['none', 'Not allowed']], 'high'), fChk('copy', 'Copying text and pictures', false), fChk('modify', 'Editing the content', false), fChk('annot', 'Adding comments', true), fChk('forms', 'Filling in forms', true), fChk('assemble', 'Inserting, rotating or deleting pages', false)];
const permsOf = (o: Opts) => ({ printing: o.print === 'high' ? 'highResolution' as const : o.print === 'low' ? 'lowResolution' as const : false as const, copying: !!o.copy, modifying: !!o.modify, annotating: !!o.annot, fillingForms: !!o.forms, contentAccessibility: true, documentAssembly: !!o.assemble });
const randomPw = () => { const b = new Uint8Array(18); crypto.getRandomValues(b); return [...b].map((x) => x.toString(16).padStart(2, '0')).join(''); };
const changePw = fileTool(S, { id: 'change-pdf-password', name: 'Change PDF Password', desc: 'Give a password-protected PDF a new password — enter the current one, choose a new one', icon: I.key, group: 'Security', keywords: 'change pdf password new password update reset re-encrypt', accept: 'pdf', label: 'PDF', action: 'Change password',
  fields: [{ type: 'password', key: 'old', label: 'Current password', default: '' }, { type: 'password', key: 'pw', label: 'New password', default: '' }, { type: 'password', key: 'pw2', label: 'Repeat the new password', default: '' }, fSel('alg', 'Encryption', [['AES-256', 'AES-256 (recommended)'], ['AES-128', 'AES-128 (older readers)']], 'AES-256'), ...PERMS.map((f) => ({ ...f, default: f.type === 'checkbox' ? true : f.default }) as typeof f)],
  note: 'Keep the new password safe — it can’t be recovered.',
  fn: async (ctx) => {
    const o = ctx.opts; if (!o.pw) fail('Enter a new password'); if (o.pw !== o.pw2) fail('The new passwords don’t match'); if (String(o.pw).length < 4) fail('Use at least 4 characters'); if (o.pw === o.old) fail('The new password is the same as the current one');
    const probe = await PDFDocument.load(await ctx.files[0].bytes(), { ignoreEncryption: true }).catch(() => null); if (probe && !probe.isEncrypted) fail('This PDF has no password yet — use “Protect PDF” to add one');
    const doc = await loadPdf(ctx.files[0], { password: o.old ?? '' }); doc.encrypt({ userPassword: o.pw, ownerPassword: randomPw(), algorithm: o.alg, permissions: permsOf(o) } as any);
    return [pdf(`${baseName(ctx.files[0].name)}-new-password`, await doc.save({ useObjectStreams: false })), stats([['Encryption', o.alg], ['Pages', doc.getPageCount()]]), note('Done — the old password no longer opens the new file.', 'ok')];
  } });
const restrict = fileTool(S, { id: 'restrict-pdf-permissions', name: 'Restrict PDF Permissions', desc: 'Let people open a PDF without a password, but stop printing, copying or editing in readers that respect the settings', icon: I.protect, group: 'Security', keywords: 'restrict pdf permissions prevent printing copying editing owner password no copy no print', accept: 'pdf', label: 'PDF', action: 'Apply restrictions',
  fields: [...PERMS, { type: 'password', key: 'owner', label: 'Permissions password (optional)', default: '', help: 'Needed to lift the restrictions later. Leave empty for a random one.' }, fSel('alg', 'Encryption', [['AES-256', 'AES-256'], ['AES-128', 'AES-128 (older readers)']], 'AES-256')],
  note: 'Restrictions are honoured by most readers, but they aren’t strong protection: the content can still be read. Use “Protect PDF” to require a password to open it.',
  fn: async (ctx) => {
    const o = ctx.opts; const doc = await loadPdf(ctx.files[0]); const owner = String(o.owner || '') || randomPw(); doc.encrypt({ userPassword: '', ownerPassword: owner, algorithm: o.alg, permissions: permsOf(o) } as any);
    const p = permsOf(o); const rows: [string, string][] = [['Printing', o.print === 'high' ? 'allowed' : o.print === 'low' ? 'low quality only' : 'not allowed'], ['Copying', p.copying ? 'allowed' : 'not allowed'], ['Editing', p.modifying ? 'allowed' : 'not allowed'], ['Comments', p.annotating ? 'allowed' : 'not allowed'], ['Forms', p.fillingForms ? 'allowed' : 'not allowed'], ['Page changes', p.documentAssembly ? 'allowed' : 'not allowed']];
    return [pdf(`${baseName(ctx.files[0].name)}-restricted`, await doc.save({ useObjectStreams: false })), table(['Permission', 'Now'], rows), ...(o.owner ? [] : [note('A random permissions password was used, so the restrictions can only be lifted with a tool like “Unlock PDF”.')])];
  } });

// ---------- convert to PDF ----------
const PAGE_F = fSel('page', 'Page size', [['a4', 'A4'], ['letter', 'US Letter'], ['legal', 'US Legal'], ['a5', 'A5']], 'a4');
const MARGIN_F = fSeg('margin', 'Margins', [['narrow', 'Narrow'], ['normal', 'Normal'], ['wide', 'Wide']], 'normal');
const MARGINS: Record<string, number> = { narrow: 36, normal: 56, wide: 80 };
async function lay(ctx: LiveContext, blocks: LBlock[], plain: string, landscape = false) {
  if (!blocks.length) fail('This file has no content to put in a PDF'); const [w, h] = PAGE[ctx.opts.page] ?? PAGE.a4; const latin = await isLatin(plain);
  const r = await typeset(blocks, { width: landscape ? h : w, height: landscape ? w : h, margin: MARGINS[ctx.opts.margin] ?? 56 }, latin, ctx.signal, (f) => ctx.progress(0.2 + f * 0.75, 'Laying out pages'));
  return { ...r, latin };
}
const office = async <T,>(f: () => Promise<T> | T): Promise<T> => { try { return await f(); } catch (e) { if (e instanceof OfficeError) throw new UserError(e.message); throw e; } };
const wordToPdf = fileTool(S, { id: 'word-to-pdf', name: 'Word to PDF', desc: 'Turn a Word document (.docx) into a PDF on your device — headings, lists, tables, pictures and page breaks', icon: I.fileText, group: 'Convert', keywords: 'word to pdf docx to pdf convert document office microsoft word', accept: 'docx', label: 'Word document', action: 'Convert to PDF',
  fields: [PAGE_F, MARGIN_F, fNum('size', 'Base text size (pt)', 11, { min: 7, max: 18, step: 0.5 })],
  note: 'Layout is rebuilt here, so complex designs (text boxes, columns, headers and footers) come out simplified.',
  fn: async (ctx) => {
    const r = await office(async () => docxToBlocks(await ctx.files[0].bytes(), Number(ctx.opts.size))); ctx.progress(0.2, 'Laying out pages'); const t = await lay(ctx, r.blocks, r.text);
    return [pdf(baseName(ctx.files[0].name), t.bytes), stats([['Pages', t.pages], ['Words', r.words], ['Pictures', r.images]]), ...(r.skipped ? [note(`${plural(r.skipped, 'picture')} in a format this device can’t draw (such as EMF) ${r.skipped === 1 ? 'was' : 'were'} left out.`, 'warn')] : []), ...(!t.latin ? [note('Some text uses characters outside the built-in PDF fonts, so pages were drawn as pictures (the text can’t be selected).')] : [])];
  } });
const excelToPdf = fileTool(S, { id: 'excel-to-pdf', name: 'Excel to PDF', desc: 'Print an Excel workbook (.xlsx) or CSV as tidy PDF tables — every sheet, with headers repeated on each page', icon: I.table, group: 'Convert', keywords: 'excel to pdf xlsx to pdf spreadsheet convert sheets table print', accept: 'xlsx', label: 'Spreadsheet', action: 'Convert to PDF',
  fields: [fSeg('sheets', 'Sheets', [['visible', 'Visible sheets'], ['all', 'All sheets'], ['first', 'First sheet']], 'visible'), fChk('header', 'First row is a header', true), fSeg('orient', 'Orientation', [['auto', 'Auto'], ['portrait', 'Portrait'], ['landscape', 'Landscape']], 'auto'), PAGE_F, { ...MARGIN_F, default: 'narrow' } as typeof MARGIN_F, fNum('size', 'Text size (pt)', 9, { min: 6, max: 14 })],
  fn: async (ctx) => {
    const f = ctx.files[0]; const bytes = await f.bytes(); let sheets;
    if (/\.csv$/i.test(f.name) || bytes[0] !== 0x50) { const { parseCsv } = await import('../../lib/xlsx'); sheets = [{ name: baseName(f.name), rows: parseCsv(decodeText(bytes)), hidden: false }]; } else sheets = await office(() => readXlsx(bytes));
    const list = ctx.opts.sheets === 'first' ? sheets.slice(0, 1) : ctx.opts.sheets === 'visible' ? sheets.filter((s) => !s.hidden) : sheets; const withRows = list.filter((s) => s.rows.length); if (!withRows.length) fail('The sheets are empty');
    const blocks: LBlock[] = []; withRows.forEach((s, i) => { if (i) blocks.push({ kind: 'break' }); blocks.push({ kind: 'text', runs: [{ text: s.name, style: { fam: 'sans', size: 13, bold: true } }], after: 4 }, { kind: 'table', rows: s.rows, header: !!ctx.opts.header, style: { fam: 'sans', size: Number(ctx.opts.size) } }); });
    const cols = Math.max(...withRows.map((s) => Math.max(0, ...s.rows.map((r) => r.length)))); const landscape = ctx.opts.orient === 'landscape' || (ctx.opts.orient === 'auto' && cols > 6);
    const t = await lay(ctx, blocks, withRows.flatMap((s) => s.rows.flat()).join(' '), landscape);
    return [pdf(baseName(f.name), t.bytes), stats([['Pages', t.pages], ['Sheets', withRows.length], ['Rows', withRows.reduce((a, s) => a + s.rows.length, 0)], ['Orientation', landscape ? 'Landscape' : 'Portrait']]), table(['Sheet', 'Rows', 'Columns'], withRows.map((s) => [s.name, s.rows.length, Math.max(0, ...s.rows.map((r) => r.length))]))];
  } });
const pptToPdf = fileTool(S, { id: 'powerpoint-to-pdf', name: 'PowerPoint to PDF', desc: 'Turn a PowerPoint presentation (.pptx) into a PDF with one slide per page — text, shapes, pictures and tables', icon: I.monitor, group: 'Convert', keywords: 'powerpoint to pdf pptx to pdf slides presentation convert office keynote', accept: 'pptx', label: 'Presentation', action: 'Convert to PDF',
  fields: [fSeg('q', 'Quality', [['1600', 'Standard'], ['2400', 'High']], '1600'), fChk('notes', 'Add speaker notes after each slide', false)],
  note: 'Slides are rebuilt on this device, so animations, charts, SmartArt and some effects are simplified. Slides become pictures (the text isn’t selectable).',
  fn: async (ctx) => {
    const deck = await office(async () => readPptx(await ctx.files[0].bytes())); const out = await PDFDocument.create(); const W = deck.w / 12700, H = deck.h / 12700; let notes = 0;
    const font = await out.embedFont(StandardFonts.Helvetica);
    for (const [i, s] of deck.slides.entries()) {
      ctx.progress(i / deck.slides.length, `Slide ${i + 1} of ${deck.slides.length}`); const c = await drawSlide(deck, s, Number(ctx.opts.q)); const img = await out.embedJpg(await canvasToBytes(c, 'image/jpeg', 0.9)); c.width = 0;
      out.addPage([W, H]).drawImage(img, { x: 0, y: 0, width: W, height: H });
      if (ctx.opts.notes && s.notes) { notes++; const pg = out.addPage([W, H]); const size = Math.max(10, H / 30); let y = H - 40; pg.drawText(encodable(font, `Notes — slide ${i + 1}`), { x: 40, y, size: size * 1.2, font }); y -= size * 2; for (const para of s.notes.split('\n')) { const words = encodable(font, para).split(' '); let line = ''; for (const w of words) { const t = line ? `${line} ${w}` : w; if (font.widthOfTextAtSize(t, size) > W - 80 && line) { pg.drawText(line, { x: 40, y, size, font }); y -= size * 1.35; line = w; } else line = t; } pg.drawText(line, { x: 40, y, size, font }); y -= size * 1.8; if (y < 40) break; } }
    }
    return [pdf(baseName(ctx.files[0].name), await savePdf(out)), stats([['Slides', deck.slides.length], ['Page size', `${(W / MM).toFixed(0)} × ${(H / MM).toFixed(0)} mm`], ...(ctx.opts.notes ? [['Notes pages', notes] as [string, number]] : [])])];
  } });
const htmlToPdf = fileTool(S, { id: 'html-to-pdf', name: 'HTML to PDF', desc: 'Turn a saved web page or HTML file into a clean, readable PDF — headings, lists, tables, code and embedded pictures', icon: I.code, group: 'Convert', keywords: 'html to pdf web page to pdf convert htm save page print', accept: 'html', label: 'HTML file', action: 'Convert to PDF',
  fields: [PAGE_F, MARGIN_F, fNum('size', 'Text size (pt)', 11, { min: 7, max: 18, step: 0.5 })],
  note: 'Scripts never run and nothing is downloaded: pictures are included only if they’re inside the file itself. Styling is simplified to a clean reading layout.',
  fn: async (ctx) => {
    const r = await htmlToBlocks(decodeText(await ctx.files[0].bytes()), Number(ctx.opts.size)); const blocks: LBlock[] = r.title && !r.blocks.some((b) => b.kind === 'text' && b.runs.some((x) => x.text.trim() === r.title)) ? [{ kind: 'text', runs: [{ text: r.title, style: { fam: 'sans', size: Number(ctx.opts.size) * 1.9, bold: true } }], after: 8 }, ...r.blocks] : r.blocks;
    if (!r.text.trim() && !r.images) fail('This HTML file has no readable content'); const t = await lay(ctx, blocks, r.text);
    return [pdf(baseName(ctx.files[0].name), t.bytes), stats([['Pages', t.pages], ['Pictures', r.images]]), ...(r.skipped ? [note(`${plural(r.skipped, 'picture')} pointed to files outside this HTML (or the web), so ${r.skipped === 1 ? 'it was' : 'they were'} left out.`)] : [])];
  } });

export const PDF_MORE: LiveTool[] = [duplicate, reverse, removeRange, oddEven, booklet, resize, margins, addDate, removeWm, removeMeta, changePw, restrict, wordToPdf, pptToPdf, excelToPdf, htmlToPdf];
