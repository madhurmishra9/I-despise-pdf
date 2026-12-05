import { degrees, rgb, type PDFFont, type PDFPage } from '@cantoo/pdf-lib';
import { baseName, pdfOut, zipOutputs, type Output } from '../lib/files';
import { encodable, helvetica, hexToRgb, loadPdf, pageFrame, savePdf, throwIfAborted, UserError, yieldUI } from './common';
import { I } from './icons';
import { openForRender, mapPixels, rasterizePdf } from './raster';
import type { Field, Tool } from './types';

const POSITIONS: [string, string][] = [
  ['br', 'Bottom right'], ['bc', 'Bottom center'], ['bl', 'Bottom left'], ['tr', 'Top right'], ['tc', 'Top center'], ['tl', 'Top left'],
];

/** Draw a label at a corner/edge of the page as the reader sees it. */
function stampAt(page: PDFPage, text: string, pos: string, font: PDFFont, size: number, margin: number, color: string, box = false) {
  const fr = pageFrame(page);
  const tw = font.widthOfTextAtSize(text, size);
  const x = pos[1] === 'l' ? margin : pos[1] === 'r' ? fr.width - margin - tw : (fr.width - tw) / 2;
  const y = pos[0] === 'b' ? margin : fr.height - margin - size;
  if (box) {
    const o = fr.toPage(x - 3, y - size * 0.3);
    page.drawRectangle({ x: o.x, y: o.y, width: tw + 6, height: size * 1.3, color: rgb(1, 1, 1), rotate: degrees(fr.angle) });
  }
  const o = fr.toPage(x, y);
  page.drawText(text, { x: o.x, y: o.y, size, font, color: hexToRgb(color), rotate: degrees(fr.angle) });
}

export const bates: Tool = {
  id: 'bates', name: 'Bates numbering', category: 'edit', icon: I.bates, color: '#7e22ce',
  desc: 'Stamp sequential Bates numbers across one or more documents, continuing from file to file.',
  input: 'pdf', multiple: true, sortable: true, action: 'Add Bates numbers',
  keywords: 'legal discovery production exhibit numbering stamp court',
  fields: [
    { type: 'text', key: 'prefix', label: 'Prefix', default: 'DOC', placeholder: 'e.g. ACME' },
    { type: 'number', key: 'start', label: 'Start at', default: 1, min: 0, max: 999999999 },
    { type: 'number', key: 'digits', label: 'Digits', default: 6, min: 1, max: 12, help: 'Numbers are padded with zeros, e.g. 6 digits → 000001.' },
    { type: 'text', key: 'suffix', label: 'Suffix', default: '' },
    { type: 'select', key: 'pos', label: 'Position', default: 'br', options: POSITIONS },
    { type: 'range', key: 'size', label: 'Font size', default: 10, min: 6, max: 24, format: (v) => `${v} pt` },
    { type: 'color', key: 'color', label: 'Colour', default: '#000000' },
    { type: 'checkbox', key: 'box', label: 'White box behind the number', default: true },
  ],
  note: 'Prefix and suffix support Latin characters only.',
  async run({ files, opts, progress, signal }) {
    let n = Math.max(0, Math.floor(Number(opts.start) || 0));
    const digits = Math.min(12, Math.max(1, Math.floor(Number(opts.digits) || 6)));
    const first = n;
    const outs: Output[] = [];
    for (let fi = 0; fi < files.length; fi++) {
      throwIfAborted(signal);
      progress(fi / files.length, `Numbering ${files[fi].name}`);
      const doc = await loadPdf(files[fi]);
      const font = await helvetica(doc, true);
      for (const page of doc.getPages()) {
        const label = encodable(font, `${opts.prefix ?? ''}${String(n++).padStart(digits, '0')}${opts.suffix ?? ''}`);
        stampAt(page, label, opts.pos, font, Number(opts.size), 24, opts.color, !!opts.box);
      }
      outs.push(pdfOut(`${baseName(files[fi].name)}_bates`, await savePdf(doc)));
      await yieldUI();
    }
    const fmt = (v: number) => `${opts.prefix ?? ''}${String(v).padStart(digits, '0')}${opts.suffix ?? ''}`;
    const res = outs.length === 1 ? outs : [zipOutputs(outs, 'bates_numbered')];
    return [{ ...res[0], note: `${fmt(first)} – ${fmt(n - 1)}` }];
  },
};

const HF_FIELDS: Field[] = [
  { type: 'text', key: 'hl', label: 'Header left', default: '', placeholder: '{file}', help: 'Use {page}, {total}, {date} and {file} to insert the page number, page count, today’s date and the file name.' },
  { type: 'text', key: 'hc', label: 'Header center', default: '' },
  { type: 'text', key: 'hr', label: 'Header right', default: '', placeholder: '{date}' },
  { type: 'text', key: 'fl', label: 'Footer left', default: '' },
  { type: 'text', key: 'fc', label: 'Footer center', default: 'Page {page} of {total}' },
  { type: 'text', key: 'fr', label: 'Footer right', default: '' },
];

export const headerFooter: Tool = {
  id: 'header-footer', name: 'Headers & footers', category: 'edit', icon: I.headerFooter, color: '#6d28d9',
  desc: 'Add text, dates and page numbers to the top and bottom of every page.',
  input: 'pdf', action: 'Add headers & footers', keywords: 'header footer running title date page number letterhead',
  fields: [
    ...HF_FIELDS,
    { type: 'range', key: 'size', label: 'Font size', default: 9, min: 6, max: 20, format: (v) => `${v} pt` },
    { type: 'segmented', key: 'margin', label: 'Distance from edge', default: '24', options: [['14', 'Small'], ['24', 'Medium'], ['40', 'Large']] },
    { type: 'color', key: 'color', label: 'Colour', default: '#444444' },
    { type: 'checkbox', key: 'skipFirst', label: 'Leave the first page (cover) blank', default: false },
  ],
  note: 'Header and footer text supports Latin characters only.',
  async run({ files, opts }) {
    const slots = HF_FIELDS.map((f) => [f.key, String(opts[f.key] ?? '').trim()] as const).filter(([, v]) => v);
    if (!slots.length) throw new UserError('Type something into at least one header or footer box.');
    const doc = await loadPdf(files[0]);
    const font = await helvetica(doc);
    const total = doc.getPageCount();
    const date = new Date().toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
    const file = baseName(files[0].name);
    doc.getPages().forEach((page, i) => {
      if (opts.skipFirst && i === 0) return;
      for (const [key, tpl] of slots) {
        const text = encodable(font, tpl.replace(/\{page\}/g, String(i + 1)).replace(/\{total\}/g, String(total)).replace(/\{date\}/g, date).replace(/\{file\}/g, file));
        stampAt(page, text, `${key[0] === 'h' ? 't' : 'b'}${key[1] === 'l' ? 'l' : key[1] === 'r' ? 'r' : 'c'}`, font, Number(opts.size), Number(opts.margin), opts.color);
      }
    });
    return [pdfOut(`${file}_header_footer`, await savePdf(doc))];
  },
};

const clamp = (v: number) => (v < 0 ? 0 : v > 255 ? 255 : v);
const FILTERS: Record<string, (r: number, g: number, b: number) => [number, number, number]> = {
  // Invert brightness but keep hues (invert, then rotate hue 180°), on a soft black.
  dark: (r, g, b) => {
    r = 255 - r; g = 255 - g; b = 255 - b;
    const R = -0.574 * r + 1.43 * g + 0.144 * b, G = 0.426 * r + 0.43 * g + 0.144 * b, B = 0.426 * r + 1.43 * g - 0.856 * b;
    return [18 + clamp(R) * 0.87, 18 + clamp(G) * 0.87, 20 + clamp(B) * 0.87];
  },
  invert: (r, g, b) => [255 - r, 255 - g, 255 - b],
  sepia: (r, g, b) => [clamp(0.393 * r + 0.769 * g + 0.189 * b), clamp(0.349 * r + 0.686 * g + 0.168 * b), clamp(0.272 * r + 0.534 * g + 0.131 * b)],
  contrast: (r, g, b) => { const y = clamp((0.2126 * r + 0.7152 * g + 0.0722 * b - 110) * 2.4); return [y, y, y]; },
};

export const invert: Tool = {
  id: 'invert', name: 'Invert colours', category: 'edit', icon: I.invert, color: '#334155',
  desc: 'Dark mode, negative, sepia or high-contrast versions of a PDF for easier reading.',
  input: 'pdf', action: 'Convert colours', keywords: 'dark mode night negative sepia high contrast reading eye strain invert colors',
  fields: [
    { type: 'segmented', key: 'mode', label: 'Style', default: 'dark', options: [['dark', 'Dark mode'], ['invert', 'Negative'], ['sepia', 'Sepia'], ['contrast', 'High contrast']] },
    { type: 'segmented', key: 'dpi', label: 'Quality', default: '150', options: [['110', 'Smaller'], ['150', 'Standard'], ['220', 'High']] },
  ],
  note: 'Pages are re-drawn as images, so text is no longer selectable.',
  async run({ files, opts, progress, signal }) {
    const doc = await openForRender(files[0]);
    try {
      const f = FILTERS[opts.mode];
      const bytes = await rasterizePdf(doc, { dpi: parseInt(opts.dpi, 10), quality: 0.82, filter: (c) => mapPixels(c, f) }, progress, signal);
      return [pdfOut(`${baseName(files[0].name)}_${opts.mode}`, bytes)];
    } finally { doc.loadingTask.destroy(); }
  },
};
