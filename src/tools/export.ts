import { strToU8, zipSync } from 'fflate';
import { baseName, safeName, zipOutputs, type Output } from '../lib/files';
import { canvasToBytes, pdfjs, renderPage, type PdfJsDoc } from '../lib/pdfjs';
import { itemQuad, pageLines, paragraphs, quadToRect, readPageText, type Line, type Para } from '../lib/pdftext';
import { selectPages } from '../lib/ranges';
import { encodeTiff, tiffPage, type TiffPage } from '../lib/tiff';
import { encodeXlsx, toCsv } from '../lib/xlsx';
import { throwIfAborted, UserError, yieldUI } from './common';
import { I } from './icons';
import { PAGE_MODES } from './organize';
import { openForRender } from './raster';
import type { RunContext, Tool } from './types';

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));

/** Open with pdf.js, run fn, always release the document. */
async function withDoc<T>(ctx: RunContext, fn: (doc: PdfJsDoc) => Promise<T>): Promise<T> {
  const doc = await openForRender(ctx.files[0]);
  try { return await fn(doc); } finally { doc.loadingTask.destroy(); }
}

export const pdfToTiff: Tool = {
  id: 'pdf-to-tiff', name: 'PDF to TIFF', category: 'convert', icon: I.stack, color: '#a16207',
  desc: 'Turn every page into one multi-page TIFF image for fax and archiving systems.',
  input: 'pdf', action: 'Convert to TIFF', keywords: 'tif tiff fax archive image multipage scan',
  fields: [
    { type: 'segmented', key: 'dpi', label: 'Resolution', default: '200', options: [['150', '150 dpi'], ['200', '200 dpi'], ['300', '300 dpi']] },
    { type: 'segmented', key: 'color', label: 'Colour', default: 'color', options: [['color', 'Colour'], ['gray', 'Grayscale']] },
    { type: 'segmented', key: 'pages', label: 'Pages', default: 'all', options: PAGE_MODES },
    { type: 'text', key: 'custom', label: 'Page numbers', default: '1', placeholder: 'e.g. 1, 3-5', showIf: (o) => o.pages === 'custom' },
  ],
  run: (ctx) => withDoc(ctx, async (doc) => {
    const { opts, progress, signal } = ctx;
    const pages = selectPages(opts.pages, opts.custom, doc.numPages);
    const dpi = parseInt(opts.dpi, 10);
    const out: TiffPage[] = [];
    for (let k = 0; k < pages.length; k++) {
      throwIfAborted(signal);
      progress(k / pages.length, `Page ${k + 1} of ${pages.length}`);
      const c = await renderPage(doc, pages[k] + 1, dpi / 72);
      const data = c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data;
      // Very large pages are rendered smaller to fit phone memory; record the real resolution.
      const widthPt = (await doc.getPage(pages[k] + 1)).getViewport({ scale: 1 }).width;
      out.push(tiffPage(data, c.width, c.height, opts.color === 'gray', c.width / (widthPt / 72)));
      c.width = c.height = 0;
      await yieldUI();
    }
    progress(0.98, 'Writing TIFF');
    return [{ name: safeName(`${baseName(ctx.files[0].name)}.tif`), mime: 'image/tiff', bytes: encodeTiff(out), note: `${out.length} page${out.length === 1 ? '' : 's'} at ${dpi} dpi` }];
  }),
};

/** Draw a pdf.js decoded image object into a canvas. */
function imageToCanvas(img: any): HTMLCanvasElement | null {
  if (!img?.width || !img?.height) return null;
  const c = document.createElement('canvas');
  c.width = img.width; c.height = img.height;
  const g = c.getContext('2d')!;
  if (img.bitmap) { g.drawImage(img.bitmap, 0, 0); return c; }
  if (!img.data) return null;
  const out = g.createImageData(img.width, img.height);
  const d = out.data, src: Uint8Array = img.data;
  const n = img.width * img.height;
  if (img.kind === 3) d.set(src.subarray(0, n * 4));
  else if (img.kind === 2) for (let i = 0; i < n; i++) { d[i * 4] = src[i * 3]; d[i * 4 + 1] = src[i * 3 + 1]; d[i * 4 + 2] = src[i * 3 + 2]; d[i * 4 + 3] = 255; }
  else if (img.kind === 1) {
    const row = (img.width + 7) >> 3;
    for (let y = 0; y < img.height; y++) for (let x = 0; x < img.width; x++) {
      const v = src[y * row + (x >> 3)] & (128 >> (x & 7)) ? 255 : 0;
      const o = (y * img.width + x) * 4;
      d[o] = d[o + 1] = d[o + 2] = v; d[o + 3] = 255;
    }
  } else return null;
  g.putImageData(out, 0, 0);
  return c;
}

export const extractImages: Tool = {
  id: 'extract-images', name: 'Extract images', category: 'convert', icon: I.images, color: '#c026d3',
  desc: 'Pull the photos and graphics out of a PDF at their original resolution.',
  input: 'pdf', action: 'Extract images', keywords: 'pictures photos graphics save export images from pdf',
  fields: [
    { type: 'segmented', key: 'format', label: 'Save as', default: 'png', options: [['png', 'PNG (lossless)'], ['jpg', 'JPG (smaller)']] },
    { type: 'checkbox', key: 'skipSmall', label: 'Skip tiny images (icons, lines)', default: true },
  ],
  run: (ctx) => withDoc(ctx, async (doc) => {
    const { opts, progress, signal } = ctx;
    const OPS = pdfjs.OPS as Record<string, number>;
    const seen = new Set<string>();
    const outs: Output[] = [];
    const mime = opts.format === 'jpg' ? 'image/jpeg' : 'image/png';
    const base = baseName(ctx.files[0].name);
    for (let p = 1; p <= doc.numPages; p++) {
      throwIfAborted(signal);
      progress(p / doc.numPages, `Page ${p} of ${doc.numPages}`);
      const page: any = await doc.getPage(p);
      const ops = await page.getOperatorList();
      let k = 0;
      for (let i = 0; i < ops.fnArray.length; i++) {
        const fn = ops.fnArray[i];
        let img: any = null;
        if (fn === OPS.paintImageXObject || fn === OPS.paintImageXObjectRepeat) {
          const id = String(ops.argsArray[i][0]);
          if (seen.has(id)) continue;
          seen.add(id);
          const store = id.startsWith('g_') ? page.commonObjs : page.objs;
          img = await new Promise((res) => { try { store.get(id, res); } catch { res(null); } setTimeout(() => res(null), 5000); });
        } else if (fn === OPS.paintInlineImageXObject) img = ops.argsArray[i][0];
        else continue;
        if (opts.skipSmall && (img?.width < 32 || img?.height < 32)) continue;
        const c = imageToCanvas(img);
        if (!c) continue;
        if (mime === 'image/jpeg') { const g = c.getContext('2d')!; g.globalCompositeOperation = 'destination-over'; g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); }
        outs.push({ name: safeName(`${base}_p${p}_${++k}.${opts.format}`), mime, bytes: await canvasToBytes(c, mime, 0.92) });
        c.width = c.height = 0;
      }
      page.cleanup();
      await yieldUI();
    }
    if (!outs.length) throw new UserError('No images were found in this PDF.');
    const res = outs.length === 1 ? outs[0] : zipOutputs(outs, `${base}_images`);
    return [{ ...res, note: `${outs.length} image${outs.length === 1 ? '' : 's'} extracted` }];
  }),
};

async function docParas(doc: PdfJsDoc, ctx: RunContext): Promise<{ paras: Para[][]; lines: Line[][] }> {
  const paras: Para[][] = [], lines: Line[][] = [];
  for (let p = 1; p <= doc.numPages; p++) {
    throwIfAborted(ctx.signal);
    ctx.progress((p / doc.numPages) * 0.8, `Reading page ${p} of ${doc.numPages}`);
    const l = pageLines((await readPageText(await doc.getPage(p))).items);
    lines.push(l);
    paras.push(paragraphs(l));
    if (p % 10 === 0) await yieldUI();
  }
  if (!lines.some((l) => l.length)) throw new UserError('This PDF has no text layer (it looks scanned). Run OCR PDF first.');
  return { paras, lines };
}

const paraHtml = (p: Para) => (p.heading ? `<h${p.heading + 1}>${esc(p.text)}</h${p.heading + 1}>` : `<p>${esc(p.text)}</p>`);

export const pdfToHtml: Tool = {
  id: 'pdf-to-html', name: 'PDF to HTML', category: 'convert', icon: I.code, color: '#0891b2',
  desc: 'Convert a PDF into a web page — an exact copy of each page, or clean reflowing text.',
  input: 'pdf', action: 'Convert to HTML', keywords: 'web page html website convert export',
  fields: [{ type: 'segmented', key: 'mode', label: 'Style', default: 'layout', options: [['layout', 'Looks like the PDF'], ['text', 'Clean text']] }],
  run: (ctx) => withDoc(ctx, async (doc) => {
    const title = esc(baseName(ctx.files[0].name));
    let body = '';
    let css = 'body{margin:0;background:#e9ebef;font-family:system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}';
    if (ctx.opts.mode === 'text') {
      const { paras } = await docParas(doc, ctx);
      css = 'body{max-width:44em;margin:2em auto;padding:0 1em;font:17px/1.6 Georgia,serif;color:#1d1f24}h2,h3,h4{font-family:system-ui,sans-serif;line-height:1.25}hr{border:0;border-top:1px solid #ddd;margin:2em 0}';
      body = paras.map((pp, i) => `<section id="page-${i + 1}">\n${pp.map(paraHtml).join('\n')}\n</section>`).join('\n<hr>\n');
    } else {
      css += '.page{position:relative;margin:16px auto;box-shadow:0 2px 10px rgba(0,0,0,.2);background:#fff}.page img{display:block;width:100%;height:100%}.t{position:absolute;white-space:pre;color:transparent;line-height:1;transform-origin:0 0}.t::selection{background:rgba(0,100,255,.3)}';
      const pages: string[] = [];
      for (let p = 1; p <= doc.numPages; p++) {
        throwIfAborted(ctx.signal);
        ctx.progress(p / doc.numPages, `Page ${p} of ${doc.numPages}`);
        const page = await doc.getPage(p);
        const vp = page.getViewport({ scale: 1 });
        const c = await renderPage(doc, p, 1.6);
        const jpg = await canvasToBytes(c, 'image/jpeg', 0.82);
        c.width = c.height = 0;
        let b64 = '';
        for (let i = 0; i < jpg.length; i += 0x8000) b64 += String.fromCharCode(...jpg.subarray(i, i + 0x8000));
        const spans = (await readPageText(page)).items.filter((it) => it.str.trim()).map((it) => {
          const r = quadToRect(vp, itemQuad(it), 0);
          return `<span class="t" style="left:${r.x.toFixed(1)}px;top:${r.y.toFixed(1)}px;font-size:${(it.size * 0.95).toFixed(1)}px">${esc(it.str)}</span>`;
        });
        pages.push(`<div class="page" id="page-${p}" style="width:${vp.width.toFixed(0)}px;height:${vp.height.toFixed(0)}px"><img alt="Page ${p}" src="data:image/jpeg;base64,${btoa(b64)}">${spans.join('')}</div>`);
        await yieldUI();
      }
      body = pages.join('\n');
    }
    const html = `<!doctype html>\n<html lang="en">\n<head>\n<meta charset="utf-8">\n<meta name="viewport" content="width=device-width, initial-scale=1">\n<title>${title}</title>\n<style>${css}</style>\n</head>\n<body>\n${body}\n</body>\n</html>\n`;
    return [{ name: safeName(`${baseName(ctx.files[0].name)}.html`), mime: 'text/html', bytes: strToU8(html), note: `${doc.numPages} page${doc.numPages === 1 ? '' : 's'} converted` }];
  }),
};

export const pdfToEpub: Tool = {
  id: 'pdf-to-epub', name: 'PDF to EPUB', category: 'convert', icon: I.bookOpen, color: '#9333ea',
  desc: 'Turn a PDF into a reflowable e-book for Kindle, Apple Books and other readers.',
  input: 'pdf', action: 'Create e-book', keywords: 'ebook e-book kindle kobo reader epub book reflow',
  fields: [
    { type: 'text', key: 'title', label: 'Book title', default: '' },
    { type: 'text', key: 'author', label: 'Author', default: '' },
  ],
  note: 'Text only: images and the exact page layout are not carried over.',
  async prefill(file) {
    return { title: baseName(file.name).replace(/[_-]+/g, ' '), author: '' };
  },
  run: (ctx) => withDoc(ctx, async (doc) => {
    const { paras } = await docParas(doc, ctx);
    // Chapters follow the top-level bookmarks when there are any, else 10 pages each.
    let starts: { page: number; title: string }[] = [];
    try {
      for (const it of (await doc.getOutline()) ?? []) {
        const d = typeof it.dest === 'string' ? await doc.getDestination(it.dest) : it.dest;
        if (!Array.isArray(d) || !d.length) continue;
        const page = typeof d[0] === 'number' ? d[0] : await doc.getPageIndex(d[0]);
        if (!starts.some((s) => s.page === page)) starts.push({ page, title: it.title || 'Chapter' });
      }
    } catch { starts = []; }
    starts.sort((a, b) => a.page - b.page);
    if (!starts.length) for (let p = 0; p < doc.numPages; p += 10) starts.push({ page: p, title: `Pages ${p + 1}–${Math.min(doc.numPages, p + 10)}` });
    else if (starts[0].page > 0) starts.unshift({ page: 0, title: 'Opening' });
    const title = String(ctx.opts.title || baseName(ctx.files[0].name)).trim();
    const author = String(ctx.opts.author ?? '').trim();
    const id = `urn:uuid:${crypto.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(16).slice(2)}`}`;
    const xhtml = (t: string, body: string) => `<?xml version="1.0" encoding="utf-8"?>\n<!DOCTYPE html>\n<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" lang="en">\n<head><meta charset="utf-8"/><title>${esc(t)}</title><link rel="stylesheet" href="style.css"/></head>\n<body>\n${body}\n</body>\n</html>\n`;
    const files: Record<string, Uint8Array | [Uint8Array, { level: 0 }]> = {
      mimetype: [strToU8('application/epub+zip'), { level: 0 }],
      'META-INF/container.xml': strToU8('<?xml version="1.0" encoding="UTF-8"?>\n<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>\n'),
      'OEBPS/style.css': strToU8('body{font-family:serif;line-height:1.5;margin:0 4%}h1,h2,h3,h4{font-family:sans-serif;line-height:1.25}p{margin:0 0 .8em;text-indent:0}'),
    };
    const chapters = starts.map((s, k) => {
      const end = (starts[k + 1]?.page ?? doc.numPages) - 1;
      const body = paras.slice(s.page, end + 1).flat().map(paraHtml).join('\n');
      files[`OEBPS/c${k + 1}.xhtml`] = strToU8(xhtml(s.title, `<h1>${esc(s.title)}</h1>\n${body}`));
      return { file: `c${k + 1}.xhtml`, title: s.title };
    });
    files['OEBPS/nav.xhtml'] = strToU8(xhtml('Contents', `<nav epub:type="toc" id="toc"><h1>Contents</h1><ol>${chapters.map((c) => `<li><a href="${c.file}">${esc(c.title)}</a></li>`).join('')}</ol></nav>`));
    files['OEBPS/content.opf'] = strToU8(`<?xml version="1.0" encoding="UTF-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="bookid">
<metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="bookid">${id}</dc:identifier><dc:title>${esc(title)}</dc:title>${author ? `<dc:creator>${esc(author)}</dc:creator>` : ''}<dc:language>en</dc:language><meta property="dcterms:modified">${new Date().toISOString().replace(/\.\d+Z$/, 'Z')}</meta></metadata>
<manifest><item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/><item id="css" href="style.css" media-type="text/css"/>${chapters.map((c, k) => `<item id="c${k + 1}" href="${c.file}" media-type="application/xhtml+xml"/>`).join('')}</manifest>
<spine>${chapters.map((_, k) => `<itemref idref="c${k + 1}"/>`).join('')}</spine>
</package>
`);
    return [{ name: safeName(`${baseName(ctx.files[0].name)}.epub`), mime: 'application/epub+zip', bytes: zipSync(files, { level: 6 }), note: `${chapters.length} chapter${chapters.length === 1 ? '' : 's'}` }];
  }),
};

/** Turn the lines of one page into table rows, aligning cells to shared column positions. */
function tableRows(lines: Line[], tablesOnly: boolean): string[][] {
  const xs = lines.filter((l) => l.cells.length > 1).flatMap((l) => l.cells.map((c) => c.x)).sort((a, b) => a - b);
  const cols: number[] = [];
  for (const x of xs) if (!cols.length || x - cols[cols.length - 1] > 12) cols.push(x);
  const rows: string[][] = [];
  for (const l of lines) {
    if (l.cells.length < 2) { if (!tablesOnly) rows.push([l.text]); continue; }
    const row: string[] = new Array(Math.max(1, cols.length)).fill('');
    for (const c of l.cells) {
      let best = 0;
      for (let k = 1; k < cols.length; k++) if (Math.abs(cols[k] - c.x) < Math.abs(cols[best] - c.x)) best = k;
      row[best] = row[best] ? `${row[best]} ${c.text}` : c.text;
    }
    while (row.length > 1 && !row[row.length - 1]) row.pop();
    rows.push(row);
  }
  return rows;
}

export const pdfToExcel: Tool = {
  id: 'pdf-to-excel', name: 'PDF to Excel', category: 'convert', icon: I.table, color: '#15803d',
  desc: 'Extract tables from a PDF into an editable Excel (.xlsx) or CSV file.',
  input: 'pdf', action: 'Extract tables', keywords: 'xlsx excel spreadsheet csv table extract statement data sheets',
  fields: [
    { type: 'segmented', key: 'format', label: 'Save as', default: 'xlsx', options: [['xlsx', 'Excel (.xlsx)'], ['csv', 'CSV']] },
    { type: 'checkbox', key: 'tablesOnly', label: 'Only rows that look like tables', default: false },
  ],
  note: 'Works on PDFs with real text, such as bank statements and reports. Scanned pages need OCR PDF first.',
  run: (ctx) => withDoc(ctx, async (doc) => {
    const { lines } = await docParas(doc, ctx);
    const sheets = lines.map((l, i) => ({ name: `Page ${i + 1}`, rows: tableRows(l, !!ctx.opts.tablesOnly) })).filter((s) => s.rows.length);
    if (!sheets.length) throw new UserError('No table-like rows were found.');
    const base = baseName(ctx.files[0].name);
    const rowCount = sheets.reduce((a, s) => a + s.rows.length, 0);
    const note = `${rowCount} row${rowCount === 1 ? '' : 's'} from ${sheets.length} page${sheets.length === 1 ? '' : 's'}`;
    if (ctx.opts.format === 'csv') {
      const rows = sheets.flatMap((s, i) => (i ? [[''], ...s.rows] : s.rows));
      return [{ name: safeName(`${base}.csv`), mime: 'text/csv', bytes: strToU8('﻿' + toCsv(rows)), note }];
    }
    return [{ name: safeName(`${base}.xlsx`), mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', bytes: encodeXlsx(sheets), note }];
  }),
};
