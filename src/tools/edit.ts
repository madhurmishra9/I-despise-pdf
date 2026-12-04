import { PDFName, degrees } from '@cantoo/pdf-lib';
import { baseName, pdfOut } from '../lib/files';
import { selectPages } from '../lib/ranges';
import { encodable, helvetica, hexToRgb, loadPdf, pageFrame, rotateVec, savePdf, UserError } from './common';
import { I } from './icons';
import { PAGE_MODES } from './organize';
import type { Tool } from './types';

export const watermark: Tool = {
  id: 'watermark', name: 'Add watermark', category: 'edit', icon: I.watermark, color: '#2563eb',
  desc: 'Stamp text like CONFIDENTIAL or DRAFT over your pages.',
  input: 'pdf', action: 'Add watermark', keywords: 'stamp confidential draft text overlay',
  fields: [
    { type: 'text', key: 'text', label: 'Watermark text', default: 'CONFIDENTIAL', required: true },
    { type: 'segmented', key: 'layout', label: 'Layout', default: 'center', options: [['center', 'Center'], ['tile', 'Tiled'], ['top', 'Top'], ['bottom', 'Bottom']] },
    { type: 'segmented', key: 'angle', label: 'Angle', default: '45', options: [['0', '0°'], ['45', '45°'], ['-45', '−45°'], ['90', '90°']] },
    { type: 'range', key: 'size', label: 'Font size', default: 54, min: 10, max: 140, step: 2, format: (v) => `${v} pt` },
    { type: 'range', key: 'opacity', label: 'Opacity', default: 0.25, min: 0.05, max: 1, step: 0.05, format: (v) => `${Math.round(v * 100)}%` },
    { type: 'color', key: 'color', label: 'Colour', default: '#e5322d' },
    { type: 'checkbox', key: 'bold', label: 'Bold', default: true },
    { type: 'segmented', key: 'pages', label: 'Pages', default: 'all', options: PAGE_MODES },
    { type: 'text', key: 'custom', label: 'Page numbers', default: '1', placeholder: 'e.g. 1, 3-5', showIf: (o) => o.pages === 'custom' },
  ],
  note: 'Only Latin characters are supported in watermark text.',
  async run({ files, opts }) {
    const doc = await loadPdf(files[0]);
    const font = await helvetica(doc, opts.bold);
    const text = encodable(font, String(opts.text).trim());
    if (!text) throw new UserError('Enter the watermark text.');
    const size = Number(opts.size);
    const rot = opts.layout === 'top' || opts.layout === 'bottom' ? 0 : Number(opts.angle);
    const tw = font.widthOfTextAtSize(text, size);
    const color = hexToRgb(opts.color);
    for (const i of selectPages(opts.pages, opts.custom, doc.getPageCount())) {
      const page = doc.getPage(i);
      const fr = pageFrame(page);
      const centers: [number, number][] = [];
      if (opts.layout === 'tile') {
        const sx = tw + size * 2, sy = size * 4;
        for (let y = sy / 2; y < fr.height + sy; y += sy)
          for (let x = (Math.round(y / sy) % 2) * sx / 2; x < fr.width + sx; x += sx) centers.push([x, y]);
      } else if (opts.layout === 'top') centers.push([fr.width / 2, fr.height - size * 1.2]);
      else if (opts.layout === 'bottom') centers.push([fr.width / 2, size * 1.2]);
      else centers.push([fr.width / 2, fr.height / 2]);
      for (const [cx, cy] of centers) {
        const off = rotateVec(tw / 2, size * 0.35, rot);
        const o = fr.toPage(cx - off.x, cy - off.y);
        page.drawText(text, { x: o.x, y: o.y, size, font, color, opacity: Number(opts.opacity), rotate: degrees(fr.angle + rot) });
      }
    }
    return [pdfOut(`${baseName(files[0].name)}_watermarked`, await savePdf(doc))];
  },
};

export const pageNumbers: Tool = {
  id: 'page-numbers', name: 'Page numbers', category: 'edit', icon: I.numbers, color: '#9333ea',
  desc: 'Number your pages, with position and style options.',
  input: 'pdf', action: 'Add page numbers', keywords: 'paginate numbering footer header',
  fields: [
    { type: 'select', key: 'pos', label: 'Position', default: 'bc', options: [
      ['bc', 'Bottom center'], ['br', 'Bottom right'], ['bl', 'Bottom left'], ['tc', 'Top center'], ['tr', 'Top right'], ['tl', 'Top left']] },
    { type: 'select', key: 'format', label: 'Format', default: '{n}', options: [
      ['{n}', '1'], ['Page {n}', 'Page 1'], ['Page {n} of {total}', 'Page 1 of 9'], ['{n} / {total}', '1 / 9'], ['- {n} -', '- 1 -']] },
    { type: 'number', key: 'start', label: 'First number', default: 1, min: 0, max: 99999 },
    { type: 'checkbox', key: 'skipFirst', label: "Don't number the first page (cover)", default: false },
    { type: 'range', key: 'size', label: 'Font size', default: 11, min: 6, max: 36, format: (v) => `${v} pt` },
    { type: 'segmented', key: 'margin', label: 'Margin', default: '28', options: [['16', 'Small'], ['28', 'Medium'], ['48', 'Large']] },
    { type: 'color', key: 'color', label: 'Colour', default: '#333333' },
  ],
  async run({ files, opts }) {
    const doc = await loadPdf(files[0]);
    const font = await helvetica(doc);
    const size = Number(opts.size), m = Number(opts.margin);
    const pages = doc.getPages();
    const numbered = opts.skipFirst ? pages.length - 1 : pages.length;
    const start = Math.floor(Number(opts.start) || 0);
    pages.forEach((page, i) => {
      if (opts.skipFirst && i === 0) return;
      const n = start + i - (opts.skipFirst ? 1 : 0);
      const label = String(opts.format).replace('{n}', String(n)).replace('{total}', String(start + numbered - 1));
      const fr = pageFrame(page);
      const tw = font.widthOfTextAtSize(label, size);
      const x = opts.pos[1] === 'l' ? m : opts.pos[1] === 'r' ? fr.width - m - tw : (fr.width - tw) / 2;
      const y = opts.pos[0] === 'b' ? m : fr.height - m - size;
      const o = fr.toPage(x, y);
      page.drawText(label, { x: o.x, y: o.y, size, font, color: hexToRgb(opts.color), rotate: degrees(fr.angle) });
    });
    return [pdfOut(`${baseName(files[0].name)}_numbered`, await savePdf(doc))];
  },
};

export const metadata: Tool = {
  id: 'metadata', name: 'Edit metadata', category: 'edit', icon: I.metadata, color: '#0f766e',
  desc: 'Change or remove title, author, subject and keywords.',
  input: 'pdf', action: 'Save metadata', keywords: 'properties info title author privacy',
  fields: [
    { type: 'checkbox', key: 'wipe', label: 'Remove all metadata (privacy)', default: false },
    { type: 'text', key: 'title', label: 'Title', default: '', showIf: (o) => !o.wipe },
    { type: 'text', key: 'author', label: 'Author', default: '', showIf: (o) => !o.wipe },
    { type: 'text', key: 'subject', label: 'Subject', default: '', showIf: (o) => !o.wipe },
    { type: 'text', key: 'keywords', label: 'Keywords', default: '', placeholder: 'comma, separated', showIf: (o) => !o.wipe },
    { type: 'text', key: 'creator', label: 'Creator app', default: '', showIf: (o) => !o.wipe },
  ],
  async prefill(file) {
    const doc = await loadPdf(file);
    return {
      title: doc.getTitle() ?? '', author: doc.getAuthor() ?? '', subject: doc.getSubject() ?? '',
      keywords: doc.getKeywords() ?? '', creator: doc.getCreator() ?? '',
    };
  },
  async run({ files, opts }) {
    const doc = await loadPdf(files[0]);
    if (opts.wipe) {
      const info = doc.context.trailerInfo.Info;
      if (info) doc.context.delete(info as any);
      doc.context.trailerInfo.Info = undefined;
      doc.catalog.delete(PDFName.of('Metadata'));
      return [pdfOut(`${baseName(files[0].name)}_clean`, await doc.save({ useObjectStreams: true, updateFieldAppearances: false }))];
    }
    doc.setTitle(opts.title);
    doc.setAuthor(opts.author);
    doc.setSubject(opts.subject);
    doc.setKeywords(String(opts.keywords).split(',').map((s: string) => s.trim()).filter(Boolean));
    doc.setCreator(opts.creator);
    return [pdfOut(baseName(files[0].name), await savePdf(doc))];
  },
};

const MM = 72 / 25.4;
export const crop: Tool = {
  id: 'crop', name: 'Crop PDF', category: 'edit', icon: I.crop, color: '#be185d',
  desc: 'Trim the margins of your pages.',
  input: 'pdf', action: 'Crop', keywords: 'trim margins cut',
  fields: [
    { type: 'number', key: 'top', label: 'Top', default: 10, min: 0, max: 500, suffix: 'mm' },
    { type: 'number', key: 'bottom', label: 'Bottom', default: 10, min: 0, max: 500, suffix: 'mm' },
    { type: 'number', key: 'left', label: 'Left', default: 10, min: 0, max: 500, suffix: 'mm' },
    { type: 'number', key: 'right', label: 'Right', default: 10, min: 0, max: 500, suffix: 'mm' },
    { type: 'segmented', key: 'pages', label: 'Pages', default: 'all', options: PAGE_MODES },
    { type: 'text', key: 'custom', label: 'Page numbers', default: '1', placeholder: 'e.g. 1, 3-5', showIf: (o) => o.pages === 'custom' },
  ],
  async run({ files, opts }) {
    const doc = await loadPdf(files[0]);
    const [t, b, l, r] = ['top', 'bottom', 'left', 'right'].map((k) => Math.max(0, Number(opts[k]) || 0) * MM);
    for (const i of selectPages(opts.pages, opts.custom, doc.getPageCount())) {
      const page = doc.getPage(i);
      const fr = pageFrame(page);
      if (l + r >= fr.width - 10 || t + b >= fr.height - 10) throw new UserError(`Margins are larger than page ${i + 1}.`);
      const a = fr.toPage(l, b), c = fr.toPage(fr.width - r, fr.height - t);
      page.setCropBox(Math.min(a.x, c.x), Math.min(a.y, c.y), Math.abs(c.x - a.x), Math.abs(c.y - a.y));
    }
    return [pdfOut(`${baseName(files[0].name)}_cropped`, await savePdf(doc))];
  },
};

export const flatten: Tool = {
  id: 'flatten', name: 'Flatten PDF', category: 'edit', icon: I.flatten, color: '#475569',
  desc: 'Lock form fields into the page so they can’t be changed.',
  input: 'pdf', action: 'Flatten', keywords: 'form fields lock fillable',
  async run({ files }) {
    const doc = await loadPdf(files[0]);
    const form = doc.getForm();
    const n = form.getFields().length;
    form.flatten();
    return [{ ...pdfOut(`${baseName(files[0].name)}_flat`, await savePdf(doc)), note: n ? `${n} form field(s) flattened` : 'No form fields found — saved unchanged.' }];
  },
};
