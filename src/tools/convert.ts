import { PDFDocument } from '@cantoo/pdf-lib';
import { baseName, loadImage, pdfOut, safeName, zipOutputs, type InputFile, type Output } from '../lib/files';
import { selectPages } from '../lib/ranges';
import { canvasToBytes, renderPage } from '../lib/pdfjs';
import { savePdf, throwIfAborted, UserError, yieldUI } from './common';
import { I } from './icons';
import { PAGE_MODES } from './organize';
import { openForRender, rasterizePdf } from './raster';
import type { Tool } from './types';

const PAGE_SIZES: Record<string, [number, number]> = {
  a4: [595.28, 841.89],
  letter: [612, 792],
  legal: [612, 1008],
};
const MARGINS: Record<string, number> = { none: 0, small: 18, large: 42 };

/** JPEG EXIF orientation (1 = upright). Returns 1 if absent/unknown. */
function jpegOrientation(b: Uint8Array): number {
  if (b[0] !== 0xff || b[1] !== 0xd8) return 1;
  let i = 2;
  while (i + 4 < b.length) {
    if (b[i] !== 0xff) return 1;
    const marker = b[i + 1];
    const len = (b[i + 2] << 8) | b[i + 3];
    if (marker === 0xe1 && b[i + 4] === 0x45 && b[i + 5] === 0x78) { // "Exif"
      const t = i + 10;
      const le = b[t] === 0x49;
      const u16 = (o: number) => (le ? b[o] | (b[o + 1] << 8) : (b[o] << 8) | b[o + 1]);
      const u32 = (o: number) => (le ? (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0 : ((b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]) >>> 0);
      const ifd = t + u32(t + 4);
      const n = u16(ifd);
      for (let k = 0; k < n; k++) {
        const e = ifd + 2 + k * 12;
        if (u16(e) === 0x0112) return u16(e + 8);
      }
      return 1;
    }
    if (marker === 0xda) return 1;
    i += 2 + len;
  }
  return 1;
}

async function imageForPdf(doc: PDFDocument, f: InputFile) {
  const bytes = await f.bytes();
  const type = f.file.type || '';
  const isJpg = type === 'image/jpeg' || (bytes[0] === 0xff && bytes[1] === 0xd8);
  const isPng = type === 'image/png' || (bytes[0] === 0x89 && bytes[1] === 0x50);
  if (isJpg && jpegOrientation(bytes) <= 1) return doc.embedJpg(bytes);
  if (isPng) return doc.embedPng(bytes);
  // Rotated JPEGs, HEIC, WebP, GIF, BMP...: decode through the WebView (which
  // applies EXIF orientation) and re-encode as high quality JPEG.
  const img = await loadImage(f.file);
  const c = document.createElement('canvas');
  const max = 4096;
  const k = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
  c.width = Math.round(img.naturalWidth * k);
  c.height = Math.round(img.naturalHeight * k);
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.drawImage(img, 0, 0, c.width, c.height);
  return doc.embedJpg(await canvasToBytes(c, 'image/jpeg', 0.92));
}

export const imagesToPdf: Tool = {
  id: 'jpg-to-pdf', name: 'Images to PDF', category: 'convert', icon: I.image, color: '#ca8a04',
  desc: 'Turn photos, scans and screenshots (JPG, PNG, HEIC…) into a PDF.',
  input: 'image', multiple: true, sortable: true, action: 'Create PDF', keywords: 'jpg jpeg png photo picture scan convert heic webp',
  fields: [
    { type: 'select', key: 'size', label: 'Page size', default: 'fit', options: [['fit', 'Same as image'], ['a4', 'A4'], ['letter', 'US Letter'], ['legal', 'US Legal']] },
    { type: 'segmented', key: 'orient', label: 'Orientation', default: 'auto', options: [['auto', 'Auto'], ['portrait', 'Portrait'], ['landscape', 'Landscape']], showIf: (o) => o.size !== 'fit' },
    { type: 'segmented', key: 'margin', label: 'Margin', default: 'none', options: [['none', 'None'], ['small', 'Small'], ['large', 'Large']] },
  ],
  async run({ files, opts, progress, signal }) {
    const doc = await PDFDocument.create();
    for (let i = 0; i < files.length; i++) {
      throwIfAborted(signal);
      progress(i / files.length, `Adding ${files[i].name}`);
      let img;
      try { img = await imageForPdf(doc, files[i]); }
      catch { throw new UserError(`"${files[i].name}" is not a supported image.`); }
      const m = MARGINS[opts.margin] ?? 0;
      let pw: number, ph: number;
      if (opts.size === 'fit') { pw = img.width * 0.75 + 2 * m; ph = img.height * 0.75 + 2 * m; }
      else {
        const [a, b] = PAGE_SIZES[opts.size];
        const land = opts.orient === 'landscape' || (opts.orient === 'auto' && img.width > img.height);
        [pw, ph] = land ? [b, a] : [a, b];
      }
      const page = doc.addPage([pw, ph]);
      const s = Math.min((pw - 2 * m) / img.width, (ph - 2 * m) / img.height);
      const w = img.width * s, hh = img.height * s;
      page.drawImage(img, { x: (pw - w) / 2, y: (ph - hh) / 2, width: w, height: hh });
      await yieldUI();
    }
    const name = files.length === 1 ? baseName(files[0].name) : 'images';
    return [pdfOut(name, await savePdf(doc))];
  },
};

export const pdfToImages: Tool = {
  id: 'pdf-to-jpg', name: 'PDF to images', category: 'convert', icon: I.toImage, color: '#d97706',
  desc: 'Save each page as a JPG or PNG image.',
  input: 'pdf', action: 'Convert to images', keywords: 'jpg jpeg png picture export convert',
  fields: [
    { type: 'segmented', key: 'format', label: 'Format', default: 'jpg', options: [['jpg', 'JPG'], ['png', 'PNG']] },
    { type: 'segmented', key: 'dpi', label: 'Quality', default: '150', options: [['72', 'Screen'], ['150', 'Standard'], ['300', 'Print']] },
    { type: 'segmented', key: 'pages', label: 'Pages', default: 'all', options: PAGE_MODES },
    { type: 'text', key: 'custom', label: 'Page numbers', default: '1', placeholder: 'e.g. 1, 3-5', showIf: (o) => o.pages === 'custom' },
  ],
  async run({ files, opts, progress, signal }) {
    const doc = await openForRender(files[0]);
    try {
      const pages = selectPages(opts.pages, opts.custom, doc.numPages);
      const base = baseName(files[0].name);
      const mime = opts.format === 'png' ? 'image/png' : 'image/jpeg';
      const outs: Output[] = [];
      for (let k = 0; k < pages.length; k++) {
        throwIfAborted(signal);
        progress(k / pages.length, `Page ${k + 1} of ${pages.length}`);
        const c = await renderPage(doc, pages[k] + 1, parseInt(opts.dpi, 10) / 72);
        outs.push({ name: safeName(`${base}_page${pages[k] + 1}.${opts.format}`), mime, bytes: await canvasToBytes(c, mime, 0.9) });
        c.width = c.height = 0;
        await yieldUI();
      }
      return outs.length === 1 ? outs : [zipOutputs(outs, `${base}_images`)];
    } finally { doc.loadingTask.destroy(); }
  },
};

export const pdfToText: Tool = {
  id: 'pdf-to-text', name: 'PDF to text', category: 'convert', icon: I.text, color: '#4f46e5',
  desc: 'Pull out all the text as a plain .txt file.',
  input: 'pdf', action: 'Extract text', keywords: 'txt copy words export convert',
  fields: [{ type: 'checkbox', key: 'markers', label: 'Add page separators', default: true }],
  note: 'For scanned documents with no text layer, use OCR PDF instead.',
  async run({ files, opts, progress, signal }) {
    const doc = await openForRender(files[0]);
    try {
      const parts: string[] = [];
      let chars = 0;
      for (let i = 1; i <= doc.numPages; i++) {
        throwIfAborted(signal);
        progress(i / doc.numPages, `Page ${i} of ${doc.numPages}`);
        const page = await doc.getPage(i);
        const tc = await page.getTextContent();
        let line = '', text = '';
        let lastY: number | null = null;
        for (const it of tc.items as any[]) {
          if (!('str' in it)) continue;
          const y = it.transform?.[5];
          if (lastY !== null && y !== undefined && Math.abs(y - lastY) > 2) { text += line.trimEnd() + '\n'; line = ''; }
          line += it.str + (it.hasEOL ? '\n' : '');
          if (y !== undefined) lastY = y;
        }
        text += line;
        text = text.replace(/\n{3,}/g, '\n\n').trim();
        chars += text.length;
        parts.push(opts.markers ? `--- Page ${i} ---\n${text}` : text);
      }
      const bytes = new TextEncoder().encode(parts.join('\n\n') + '\n');
      return [{
        name: safeName(`${baseName(files[0].name)}.txt`), mime: 'text/plain', bytes,
        note: chars ? `${chars.toLocaleString()} characters extracted` : 'No text found — this looks like a scan. Try OCR PDF.',
      }];
    } finally { doc.loadingTask.destroy(); }
  },
};

export const grayscale: Tool = {
  id: 'grayscale', name: 'Grayscale PDF', category: 'convert', icon: I.grayscale, color: '#52525b',
  desc: 'Convert all colours to black & white shades for printing.',
  input: 'pdf', action: 'Convert to grayscale', keywords: 'black white monochrome print',
  fields: [{ type: 'segmented', key: 'dpi', label: 'Quality', default: '150', options: [['110', 'Smaller'], ['150', 'Standard'], ['220', 'High']] }],
  note: 'Pages are re-drawn as images, so text is no longer selectable.',
  async run({ files, opts, progress, signal }) {
    const doc = await openForRender(files[0]);
    try {
      const bytes = await rasterizePdf(doc, { dpi: parseInt(opts.dpi, 10), quality: 0.8, gray: true }, progress, signal);
      return [pdfOut(`${baseName(files[0].name)}_grayscale`, bytes)];
    } finally { doc.loadingTask.destroy(); }
  },
};
