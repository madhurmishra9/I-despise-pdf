import { PDFDocument, degrees } from '@cantoo/pdf-lib';
import { baseName, pdfOut, zipOutputs, type Output } from '../lib/files';
import { parseRanges, selectPages } from '../lib/ranges';
import { pagePanel } from '../ui/pagegrid';
import { loadPdf, savePdf, throwIfAborted, UserError, yieldUI } from './common';
import { I } from './icons';
import type { Tool } from './types';

const PAGE_MODES: [string, string][] = [['all', 'All pages'], ['odd', 'Odd'], ['even', 'Even'], ['custom', 'Custom']];

export async function subset(src: PDFDocument, pages: number[]): Promise<Uint8Array> {
  const out = await PDFDocument.create();
  const copied = await out.copyPages(src, pages);
  copied.forEach((p) => out.addPage(p));
  return savePdf(out);
}

export const merge: Tool = {
  id: 'merge', name: 'Merge PDF', category: 'organize', icon: I.merge, color: '#e5322d',
  desc: 'Combine several PDFs into one, in the order you choose.',
  input: 'pdf', multiple: true, minFiles: 2, sortable: true, action: 'Merge PDFs',
  keywords: 'combine join append',
  async run({ files, progress, signal }) {
    const out = await PDFDocument.create();
    for (let i = 0; i < files.length; i++) {
      throwIfAborted(signal);
      progress(i / files.length, `Adding ${files[i].name}`);
      const src = await loadPdf(files[i]);
      const pages = await out.copyPages(src, src.getPageIndices());
      pages.forEach((p) => out.addPage(p));
      await yieldUI();
    }
    progress(0.95, 'Saving');
    return [pdfOut('merged', await savePdf(out))];
  },
};

export const split: Tool = {
  id: 'split', name: 'Split PDF', category: 'organize', icon: I.split, color: '#f07c1b',
  desc: 'Split into single pages, fixed-size chunks or custom ranges.',
  input: 'pdf', action: 'Split PDF', keywords: 'separate divide break',
  fields: [
    { type: 'segmented', key: 'mode', label: 'Split by', default: 'ranges',
      options: [['ranges', 'Ranges'], ['every', 'Every page'], ['chunk', 'Every N pages']] },
    { type: 'text', key: 'ranges', label: 'Ranges', default: '1-2, 3-', placeholder: 'e.g. 1-3, 4-6, 7-',
      help: 'Each range becomes its own PDF.', showIf: (o) => o.mode === 'ranges' },
    { type: 'number', key: 'n', label: 'Pages per file', default: 2, min: 1, max: 500, showIf: (o) => o.mode === 'chunk' },
  ],
  async run({ files, opts, progress, signal }) {
    const src = await loadPdf(files[0]);
    const count = src.getPageCount();
    let groups: number[][];
    if (opts.mode === 'every') groups = src.getPageIndices().map((i) => [i]);
    else if (opts.mode === 'chunk') {
      const n = Math.max(1, Math.floor(opts.n));
      groups = [];
      for (let i = 0; i < count; i += n) groups.push(Array.from({ length: Math.min(n, count - i) }, (_, k) => i + k));
    } else groups = parseRanges(opts.ranges, count);
    const base = baseName(files[0].name);
    const outs: Output[] = [];
    for (let i = 0; i < groups.length; i++) {
      throwIfAborted(signal);
      progress(i / groups.length, `Creating file ${i + 1} of ${groups.length}`);
      const g = groups[i];
      const label = g.length === 1 ? `${g[0] + 1}` : `${g[0] + 1}-${g[g.length - 1] + 1}`;
      outs.push(pdfOut(`${base}_p${label}`, await subset(src, g)));
      await yieldUI();
    }
    return outs.length === 1 ? outs : [zipOutputs(outs, `${base}_split`)];
  },
};

export const remove: Tool = {
  id: 'remove', name: 'Remove pages', category: 'organize', icon: I.remove, color: '#d9365a',
  desc: 'Tap the pages you want to delete.',
  input: 'pdf', action: 'Remove selected pages', keywords: 'delete pages',
  panel: (files) => pagePanel(files[0], { mode: 'select', hint: 'Tap pages to mark them for removal.', selectTone: 'danger' }),
  async run({ files, custom }) {
    const src = await loadPdf(files[0]);
    const drop = new Set<number>(custom.selected);
    if (!drop.size) throw new UserError('Select at least one page to remove.');
    const keep = src.getPageIndices().filter((i) => !drop.has(i));
    if (!keep.length) throw new UserError("You can't remove every page.");
    return [pdfOut(`${baseName(files[0].name)}_edited`, await subset(src, keep))];
  },
};

export const extract: Tool = {
  id: 'extract', name: 'Extract pages', category: 'organize', icon: I.extract, color: '#c2410c',
  desc: 'Pick pages and save them as a new PDF.',
  input: 'pdf', action: 'Extract pages', keywords: 'select pick pages save',
  fields: [{ type: 'checkbox', key: 'separate', label: 'Save each page as its own PDF', default: false }],
  panel: (files) => pagePanel(files[0], { mode: 'select', hint: 'Tap the pages to keep.' }),
  async run({ files, custom, opts }) {
    const src = await loadPdf(files[0]);
    const pages: number[] = [...custom.selected].sort((a: number, b: number) => a - b);
    if (!pages.length) throw new UserError('Select at least one page to extract.');
    const base = baseName(files[0].name);
    if (!opts.separate) return [pdfOut(`${base}_extract`, await subset(src, pages))];
    const outs: Output[] = [];
    for (const p of pages) outs.push(pdfOut(`${base}_p${p + 1}`, await subset(src, [p])));
    return outs.length === 1 ? outs : [zipOutputs(outs, `${base}_pages`)];
  },
};

export const organize: Tool = {
  id: 'organize', name: 'Organize PDF', category: 'organize', icon: I.organize, color: '#7c3aed',
  desc: 'Reorder, rotate, delete and insert blank pages visually.',
  input: 'pdf', action: 'Save changes', keywords: 'reorder sort arrange move pages blank insert',
  panel: (files) => pagePanel(files[0], { mode: 'organize', hint: 'Drag to reorder. Use the buttons on each page to rotate or delete.' }),
  async run({ files, custom }) {
    const src = await loadPdf(files[0]);
    const items: { index: number; rotate: number; blank?: boolean }[] = custom.pages;
    if (!items.some((i) => !i.blank)) throw new UserError('Keep at least one page.');
    const out = await PDFDocument.create();
    const real = items.filter((i) => !i.blank).map((i) => i.index);
    const copied = await out.copyPages(src, real);
    let k = 0;
    let lastSize: [number, number] = [595.28, 841.89];
    for (const it of items) {
      if (it.blank) { const p = out.addPage(lastSize); p.setRotation(degrees(it.rotate)); continue; }
      const p = out.addPage(copied[k++]);
      const s = p.getSize();
      lastSize = [s.width, s.height];
      p.setRotation(degrees((p.getRotation().angle + it.rotate) % 360));
    }
    return [pdfOut(`${baseName(files[0].name)}_organized`, await savePdf(out))];
  },
};

export const rotate: Tool = {
  id: 'rotate', name: 'Rotate PDF', category: 'organize', icon: I.rotate, color: '#0d9488',
  desc: 'Turn all or some pages by 90°, 180° or 270°.',
  input: 'pdf', action: 'Rotate', keywords: 'turn orientation landscape portrait',
  fields: [
    { type: 'segmented', key: 'angle', label: 'Rotation', default: '90', options: [['90', '90° ↻'], ['180', '180°'], ['270', '90° ↺']] },
    { type: 'segmented', key: 'pages', label: 'Pages', default: 'all', options: PAGE_MODES },
    { type: 'text', key: 'custom', label: 'Page numbers', default: '1', placeholder: 'e.g. 1, 3-5', showIf: (o) => o.pages === 'custom' },
  ],
  async run({ files, opts }) {
    const doc = await loadPdf(files[0]);
    const pages = selectPages(opts.pages, opts.custom, doc.getPageCount());
    const angle = parseInt(opts.angle, 10);
    for (const i of pages) {
      const p = doc.getPage(i);
      p.setRotation(degrees((p.getRotation().angle + angle) % 360));
    }
    return [pdfOut(`${baseName(files[0].name)}_rotated`, await savePdf(doc))];
  },
};

export { PAGE_MODES };
