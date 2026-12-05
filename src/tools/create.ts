import { strFromU8, unzipSync } from 'fflate';
import { baseName, loadImage, pdfOut, safeName } from '../lib/files';
import { canvasToBytes } from '../lib/pdfjs';
import { decodeText, isLatin, PAGE, typeset, type Block, type Family, type Run, type Style } from '../lib/layout';
import { markdownToBlocks } from '../lib/markdown';
import { parseCsv } from '../lib/xlsx';
import { UserError } from './common';
import { I } from './icons';
import type { Field, RunContext, Tool } from './types';

const PAGE_FIELD: Field = { type: 'select', key: 'page', label: 'Page size', default: 'a4', options: [['a4', 'A4'], ['letter', 'US Letter'], ['legal', 'US Legal'], ['a5', 'A5']] };
const MARGIN: Record<string, number> = { narrow: 36, normal: 56, wide: 80 };
const MARGIN_FIELD: Field = { type: 'segmented', key: 'margin', label: 'Margins', default: 'normal', options: [['narrow', 'Narrow'], ['normal', 'Normal'], ['wide', 'Wide']] };
const sizeField = (d: number): Field => ({ type: 'range', key: 'size', label: 'Font size', default: d, min: 7, max: 20, step: 0.5, format: (v) => `${v} pt` });

/** Typeset blocks, picking real PDF text when every character allows it. */
async function render(ctx: RunContext, blocks: Block[], plain: string, name: string, landscape = false) {
  if (!blocks.length) throw new UserError('This file is empty.');
  const [w, h] = PAGE[ctx.opts.page] ?? PAGE.a4;
  const latin = await isLatin(plain);
  const res = await typeset(blocks, { width: landscape ? h : w, height: landscape ? w : h, margin: MARGIN[ctx.opts.margin] ?? 56 }, latin, ctx.signal, (f) => ctx.progress(f * 0.95, 'Laying out pages'));
  return [{
    ...pdfOut(name, res.bytes),
    note: `${res.pages} page${res.pages === 1 ? '' : 's'}${latin ? '' : ' · non-Latin text was drawn as images, so it is not selectable'}`,
  }];
}

export const txtToPdf: Tool = {
  id: 'txt-to-pdf', name: 'Text to PDF', category: 'convert', icon: I.fileText, color: '#4338ca',
  desc: 'Turn a plain-text file into a clean PDF, in any language.',
  input: 'text', action: 'Create PDF', keywords: 'txt text notes plain log convert',
  fields: [
    { type: 'segmented', key: 'font', label: 'Font', default: 'serif', options: [['serif', 'Serif'], ['sans', 'Sans'], ['mono', 'Monospace']] },
    sizeField(11), PAGE_FIELD, MARGIN_FIELD,
  ],
  async run(ctx) {
    const text = decodeText(await ctx.files[0].bytes()).replace(/\r\n?/g, '\n');
    if (!text.trim()) throw new UserError('This file is empty.');
    const style: Style = { fam: ctx.opts.font as Family, size: Number(ctx.opts.size) };
    const blocks: Block[] = [{ kind: 'text', runs: [{ text, style }], preserve: true }];
    return render(ctx, blocks, text, baseName(ctx.files[0].name));
  },
};

export const mdToPdf: Tool = {
  id: 'md-to-pdf', name: 'Markdown to PDF', category: 'convert', icon: I.markdown, color: '#1f2937',
  desc: 'Turn a Markdown document into a neatly formatted PDF with headings, lists, tables and code.',
  input: 'markdown', action: 'Create PDF', keywords: 'md markdown readme notes github document convert',
  fields: [
    { type: 'segmented', key: 'font', label: 'Body font', default: 'sans', options: [['sans', 'Sans'], ['serif', 'Serif']] },
    sizeField(11), PAGE_FIELD, MARGIN_FIELD,
  ],
  async run(ctx) {
    const md = decodeText(await ctx.files[0].bytes());
    if (!md.trim()) throw new UserError('This file is empty.');
    return render(ctx, markdownToBlocks(md, Number(ctx.opts.size), ctx.opts.font as Family), md, baseName(ctx.files[0].name));
  },
};

export const csvToPdf: Tool = {
  id: 'csv-to-pdf', name: 'CSV to PDF', category: 'convert', icon: I.table, color: '#047857',
  desc: 'Print a CSV or TSV spreadsheet as a tidy table, with the header repeated on every page.',
  input: 'csv', action: 'Create PDF', keywords: 'csv tsv spreadsheet table excel data export print',
  fields: [
    { type: 'checkbox', key: 'header', label: 'First row is a header', default: true },
    { type: 'segmented', key: 'orient', label: 'Orientation', default: 'auto', options: [['auto', 'Auto'], ['portrait', 'Portrait'], ['landscape', 'Landscape']] },
    { ...sizeField(9), min: 6, max: 14 } as Field, PAGE_FIELD,
    { ...MARGIN_FIELD, default: 'narrow' } as Field,
  ],
  async run(ctx) {
    const rows = parseCsv(decodeText(await ctx.files[0].bytes()));
    if (!rows.length) throw new UserError('No rows found in this file.');
    const cols = Math.max(...rows.map((r) => r.length));
    const landscape = ctx.opts.orient === 'landscape' || (ctx.opts.orient === 'auto' && cols > 6);
    const title: Block = { kind: 'text', runs: [{ text: baseName(ctx.files[0].name), style: { fam: 'sans', size: 13, bold: true } }], after: 4 };
    const blocks: Block[] = [title, { kind: 'table', rows, header: !!ctx.opts.header, style: { fam: 'sans', size: Number(ctx.opts.size) } }];
    const res = await render(ctx, blocks, rows.flat().join(' '), baseName(ctx.files[0].name), landscape);
    res[0].note = `${rows.length} row${rows.length === 1 ? '' : 's'} · ${res[0].note}`;
    return res;
  },
};

const BLOCK_TAGS = new Set(['p', 'div', 'section', 'article', 'main', 'header', 'footer', 'aside', 'nav', 'body', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6',
  'ul', 'ol', 'li', 'blockquote', 'pre', 'hr', 'table', 'figure', 'figcaption', 'dl', 'dt', 'dd', 'center']);
const H_SCALE: Record<string, number> = { h1: 1.9, h2: 1.55, h3: 1.3, h4: 1.15, h5: 1.05, h6: 1 };

/** Convert one XHTML chapter of an e-book into layout blocks. */
function htmlBlocks(root: Element, base: Style): Block[] {
  const out: Block[] = [];
  const inline = (n: Node, s: Style, runs: Run[]) => {
    if (n.nodeType === 3) { runs.push({ text: n.nodeValue ?? '', style: s }); return; }
    if (n.nodeType !== 1) return;
    const el = n as Element, tag = el.localName.toLowerCase();
    if (tag === 'script' || tag === 'style') return;
    if (tag === 'br') { runs.push({ text: ' ', style: s }); return; }
    if (tag === 'img') { const alt = el.getAttribute('alt'); if (alt) runs.push({ text: `[${alt}]`, style: { ...s, italic: true, color: '#646a78' } }); return; }
    let t = s;
    if (tag === 'b' || tag === 'strong') t = { ...s, bold: true };
    else if (tag === 'i' || tag === 'em' || tag === 'cite') t = { ...s, italic: true };
    else if (tag === 'code' || tag === 'tt' || tag === 'kbd') t = { ...s, fam: 'mono', size: s.size * 0.92 };
    else if (tag === 'sup' || tag === 'sub' || tag === 'small') t = { ...s, size: s.size * 0.8 };
    el.childNodes.forEach((c) => inline(c, t, runs));
  };
  const para = (runs: Run[], extra: Partial<Extract<Block, { kind: 'text' }>> = {}) => {
    if (runs.some((r) => r.text.trim())) out.push({ kind: 'text', runs, after: base.size * 0.55, ...extra });
  };
  const block = (el: Element, depth: number) => {
    const tag = el.localName.toLowerCase();
    if (tag === 'hr') { out.push({ kind: 'rule' }); return; }
    if (H_SCALE[tag]) { const r: Run[] = []; inline(el, { ...base, bold: true, size: base.size * H_SCALE[tag] }, r); para(r, { before: base.size * 0.9, after: base.size * 0.4 }); return; }
    if (tag === 'pre') { out.push({ kind: 'text', runs: [{ text: el.textContent ?? '', style: { fam: 'mono', size: base.size * 0.85 } }], preserve: true, shade: true, after: base.size * 0.6 }); return; }
    if (tag === 'table') {
      const rows = [...el.querySelectorAll('tr')].map((tr) => [...tr.children].map((c) => (c.textContent ?? '').replace(/\s+/g, ' ').trim()));
      if (rows.length) out.push({ kind: 'table', rows, header: !!el.querySelector('th'), style: { ...base, size: base.size * 0.85 } });
      return;
    }
    const quote = tag === 'blockquote';
    const li = tag === 'li';
    let runs: Run[] = [];
    let first = true;
    const flush = () => {
      if (li && first) para(runs, { indent: 18 + depth * 14, bullet: el.parentElement?.localName.toLowerCase() === 'ol' ? `${[...el.parentElement.children].indexOf(el) + 1}.` : '•', after: base.size * 0.2 });
      else para(runs, quote ? { quote: true } : li ? { indent: 18 + depth * 14 } : {});
      runs = []; first = false;
    };
    for (const c of el.childNodes) {
      if (c.nodeType === 1 && BLOCK_TAGS.has((c as Element).localName.toLowerCase())) {
        flush();
        block(c as Element, depth + (tag === 'ul' || tag === 'ol' ? 1 : 0));
      } else inline(c, quote ? { ...base, italic: true } : base, runs);
    }
    flush();
  };
  block(root, -1);
  return out;
}

export const epubToPdf: Tool = {
  id: 'epub-to-pdf', name: 'eBook to PDF', category: 'convert', icon: I.book, color: '#7c2d12',
  desc: 'Convert a DRM-free EPUB e-book into a typeset PDF for printing or reading anywhere.',
  input: 'epub', action: 'Create PDF', keywords: 'epub ebook e-book book novel kindle convert print',
  fields: [{ ...PAGE_FIELD, default: 'a5' } as Field, sizeField(11), MARGIN_FIELD],
  note: 'Text and tables are kept; pictures are left out. DRM-protected books cannot be opened.',
  async run(ctx) {
    let zip: Record<string, Uint8Array>;
    try { zip = unzipSync(await ctx.files[0].bytes()); } catch { throw new UserError('This is not a valid EPUB file.'); }
    const read = (p: string) => { const b = zip[p] ?? zip[decodeURIComponent(p)]; return b ? strFromU8(b) : null; };
    const xml = (s: string, type: DOMParserSupportedType = 'application/xml') => new DOMParser().parseFromString(s, type);
    const container = read('META-INF/container.xml');
    const opfPath = container ? xml(container).querySelector('rootfile')?.getAttribute('full-path') : null;
    const opfText = opfPath ? read(opfPath) : null;
    if (!opfPath || !opfText) throw new UserError('This EPUB is missing its table of contents.');
    if (zip['META-INF/encryption.xml'] && /EncryptedData/.test(read('META-INF/encryption.xml') ?? '') && !/obfuscation/i.test(read('META-INF/encryption.xml') ?? '')) {
      throw new UserError('This e-book is DRM-protected and cannot be converted.');
    }
    const opf = xml(opfText);
    const dir = opfPath.includes('/') ? opfPath.slice(0, opfPath.lastIndexOf('/') + 1) : '';
    const manifest = new Map([...opf.querySelectorAll('manifest > item')].map((i) => [i.getAttribute('id'), i.getAttribute('href') ?? '']));
    const spine = [...opf.querySelectorAll('spine > itemref')].map((r) => manifest.get(r.getAttribute('idref'))).filter(Boolean) as string[];
    const bookTitle = opf.getElementsByTagNameNS('*', 'title')[0]?.textContent?.trim() || baseName(ctx.files[0].name);
    const author = opf.getElementsByTagNameNS('*', 'creator')[0]?.textContent?.trim();
    const size = Number(ctx.opts.size);
    const base: Style = { fam: 'serif', size };
    const blocks: Block[] = [
      { kind: 'text', runs: [{ text: bookTitle, style: { fam: 'serif', size: size * 2.2, bold: true } }], align: 'center', before: 0, after: size },
      ...(author ? [{ kind: 'text', runs: [{ text: author, style: { fam: 'serif', size: size * 1.2, italic: true } }], align: 'center' } as Block] : []),
    ];
    for (const href of spine) {
      const path = (dir + href.split('#')[0]).replace(/[^/]+\/\.\.\//g, '');
      const src = read(path);
      if (!src) continue;
      let doc = xml(src, 'application/xhtml+xml');
      if (doc.querySelector('parsererror')) doc = xml(src, 'text/html');
      const body = doc.body ?? doc.getElementsByTagNameNS('*', 'body')[0];
      if (!body) continue;
      const chapter = htmlBlocks(body, base);
      if (chapter.length) blocks.push({ kind: 'break' }, ...chapter);
    }
    if (blocks.length <= 2) throw new UserError('No readable text was found in this e-book.');
    const plain = blocks.map((b) => (b.kind === 'text' ? b.runs.map((r) => r.text).join('') : b.kind === 'table' ? b.rows.flat().join(' ') : '')).join(' ');
    return render(ctx, blocks, plain, baseName(ctx.files[0].name));
  },
};

export const thumbmark: Tool = {
  id: 'thumbmark', name: 'Thumbmark maker', category: 'edit', icon: I.fingerprint, color: '#1e3a8a',
  desc: 'Photograph a thumb impression and get a clean, transparent PNG to place on forms.',
  input: 'image', action: 'Make thumbmark', keywords: 'thumb impression fingerprint left thumb signature illiterate form transparent png',
  fields: [
    { type: 'segmented', key: 'ink', label: 'Ink colour', default: '#1e3a8a', options: [['#1e3a8a', 'Blue'], ['#7f1d1d', 'Purple-red'], ['#111111', 'Black']] },
    { type: 'range', key: 'strength', label: 'Clean-up', default: 10, min: 2, max: 30, format: (v) => (v < 8 ? 'Light' : v < 18 ? 'Medium' : 'Strong') },
  ],
  note: 'Works best with an ink impression on plain white paper, photographed straight-on in good light.',
  async run({ files, opts }) {
    let img: HTMLImageElement;
    try { img = await loadImage(files[0].file); } catch { throw new UserError('This image could not be opened.'); }
    const k = Math.min(1, 1400 / Math.max(img.naturalWidth, img.naturalHeight));
    const w = Math.max(1, Math.round(img.naturalWidth * k)), h = Math.max(1, Math.round(img.naturalHeight * k));
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    const g = c.getContext('2d', { willReadFrequently: true })!;
    g.fillStyle = '#fff'; g.fillRect(0, 0, w, h);
    g.drawImage(img, 0, 0, w, h);
    const px = g.getImageData(0, 0, w, h);
    const d = px.data;
    // Adaptive threshold: a pixel is ink when darker than its neighbourhood.
    const L = new Float32Array(w * h);
    for (let i = 0; i < w * h; i++) L[i] = 0.2126 * d[i * 4] + 0.7152 * d[i * 4 + 1] + 0.0722 * d[i * 4 + 2];
    const S = new Float64Array((w + 1) * (h + 1));
    for (let y = 0; y < h; y++) { let row = 0; for (let x = 0; x < w; x++) { row += L[y * w + x]; S[(y + 1) * (w + 1) + x + 1] = S[y * (w + 1) + x + 1] + row; } }
    const r = Math.max(6, Math.round(Math.min(w, h) / 40));
    const C = Number(opts.strength);
    const alpha = new Uint8ClampedArray(w * h);
    const rowInk = new Uint32Array(h), colInk = new Uint32Array(w);
    for (let y = 0; y < h; y++) {
      const y0 = Math.max(0, y - r), y1 = Math.min(h, y + r + 1);
      for (let x = 0; x < w; x++) {
        const x0 = Math.max(0, x - r), x1 = Math.min(w, x + r + 1);
        const mean = (S[y1 * (w + 1) + x1] - S[y0 * (w + 1) + x1] - S[y1 * (w + 1) + x0] + S[y0 * (w + 1) + x0]) / ((x1 - x0) * (y1 - y0));
        const a = Math.max(0, Math.min(255, ((mean - C - L[y * w + x]) / 12) * 255));
        alpha[y * w + x] = a;
        if (a > 128) { rowInk[y]++; colInk[x]++; }
      }
    }
    // Crop to the dense part of the print, ignoring specks.
    const span = (arr: Uint32Array, len: number, other: number) => {
      const min = Math.max(2, other * 0.03);
      let a = 0, b = len - 1;
      while (a < len && arr[a] < min) a++;
      while (b > a && arr[b] < min) b--;
      return [a, b];
    };
    const [top, bottom] = span(rowInk, h, w), [left, right] = span(colInk, w, h);
    if (bottom - top < 10 || right - left < 10) throw new UserError('No thumb impression was found. Try a sharper photo on white paper.');
    const pad = Math.round(Math.max(right - left, bottom - top) * 0.05);
    const cx0 = Math.max(0, left - pad), cy0 = Math.max(0, top - pad), cw = Math.min(w, right + pad + 1) - cx0, ch = Math.min(h, bottom + pad + 1) - cy0;
    const [ir, ig, ib] = [1, 3, 5].map((i) => parseInt(String(opts.ink).slice(i, i + 2), 16));
    const out = document.createElement('canvas');
    out.width = cw; out.height = ch;
    const og = out.getContext('2d')!;
    const o = og.createImageData(cw, ch);
    for (let y = 0; y < ch; y++) for (let x = 0; x < cw; x++) {
      const j = (y * cw + x) * 4;
      o.data[j] = ir; o.data[j + 1] = ig; o.data[j + 2] = ib; o.data[j + 3] = alpha[(y + cy0) * w + x + cx0];
    }
    og.putImageData(o, 0, 0);
    const bytes = await canvasToBytes(out, 'image/png');
    c.width = c.height = out.width = out.height = 0;
    return [{ name: safeName(`${baseName(files[0].name)}_thumbmark.png`), mime: 'image/png', bytes, note: 'Transparent PNG — place it with Sign PDF › Image.' }];
  },
};
