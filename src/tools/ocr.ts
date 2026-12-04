import { createWorker, OEM, type Worker } from 'tesseract.js';
import { baseName, pdfOut, safeName } from '../lib/files';
import { selectPages } from '../lib/ranges';
import { renderPage } from '../lib/pdfjs';
import { encodable, helvetica, loadPdf, pageFrame, savePdf, throwIfAborted, yieldUI } from './common';
import { I } from './icons';
import { PAGE_MODES } from './organize';
import { openForRender } from './raster';
import type { Tool } from './types';
import { degrees, rgb } from '@cantoo/pdf-lib';

const vendor = () => new URL('vendor/tesseract/', document.baseURI).href;

let workerP: Promise<Worker> | null = null;
let onProgress: ((p: number) => void) | null = null;

/** Bundled, offline Tesseract (English). Created once and reused. */
function getWorker(): Promise<Worker> {
  workerP ??= createWorker('eng', OEM.LSTM_ONLY, {
    workerPath: vendor() + 'worker.min.js',
    corePath: vendor() + 'core',
    langPath: vendor() + 'lang',
    gzip: false,
    cacheMethod: 'none',
    workerBlobURL: false,
    logger: (m) => { if (m.status === 'recognizing text') onProgress?.(m.progress); },
  }).catch((e) => { workerP = null; throw e; });
  return workerP;
}

export const ocr: Tool = {
  id: 'ocr', name: 'OCR PDF', category: 'convert', icon: I.ocr, color: '#059669',
  desc: 'Make scanned PDFs searchable and copyable (English).',
  input: 'pdf', action: 'Run OCR', keywords: 'scan recognize text searchable optical character recognition',
  fields: [
    { type: 'segmented', key: 'output', label: 'Output', default: 'pdf', options: [['pdf', 'Searchable PDF'], ['txt', 'Text file']] },
    { type: 'segmented', key: 'pages', label: 'Pages', default: 'all', options: PAGE_MODES },
    { type: 'text', key: 'custom', label: 'Page numbers', default: '1', placeholder: 'e.g. 1, 3-5', showIf: (o) => o.pages === 'custom' },
  ],
  note: 'OCR runs on your phone. Large documents can take a while.',
  async run({ files, opts, progress, signal }) {
    const f = files[0];
    const render = await openForRender(f);
    const target = opts.output === 'pdf' ? await loadPdf(f) : null;
    const font = target ? await helvetica(target) : null;
    progress(0.02, 'Starting OCR engine');
    const worker = await getWorker();
    try {
      const pages = selectPages(opts.pages, opts.custom, render.numPages);
      const texts: string[] = [];
      let words = 0;
      for (let k = 0; k < pages.length; k++) {
        throwIfAborted(signal);
        const label = `Reading page ${k + 1} of ${pages.length}`;
        progress(k / pages.length, label);
        onProgress = (p) => progress((k + p) / pages.length, label);
        const scale = 2.2; // ≈160 DPI: good accuracy/speed balance on phones
        const canvas = await renderPage(render, pages[k] + 1, scale);
        const { data } = await worker.recognize(canvas, {}, { text: true, blocks: !!target });
        texts.push(`--- Page ${pages[k] + 1} ---\n${data.text.trim()}`);
        if (target && font && data.blocks) {
          const page = target.getPage(pages[k]);
          const fr = pageFrame(page);
          const kx = fr.width / canvas.width, ky = fr.height / canvas.height;
          for (const b of data.blocks) for (const p of b.paragraphs) for (const l of p.lines) for (const w of l.words) {
            const t = encodable(font, w.text.trim());
            if (!t || w.confidence < 30) continue;
            const bw = (w.bbox.x1 - w.bbox.x0) * kx;
            const bh = (l.bbox.y1 - l.bbox.y0) * ky;
            const size = Math.max(1, Math.min(bh * 0.9, bw / Math.max(0.01, font.widthOfTextAtSize(t, 1))));
            const vx = w.bbox.x0 * kx;
            const vy = fr.height - l.bbox.y1 * ky + bh * 0.2;
            const o = fr.toPage(vx, vy);
            // Invisible text layer: selectable and searchable, not visible.
            page.drawText(t, { x: o.x, y: o.y, size, font, color: rgb(0, 0, 0), opacity: 0, rotate: degrees(fr.angle) });
            words++;
          }
        }
        canvas.width = canvas.height = 0;
        await yieldUI();
      }
      onProgress = null;
      if (target) {
        return [{ ...pdfOut(`${baseName(f.name)}_ocr`, await savePdf(target)), note: `${words.toLocaleString()} words recognised` }];
      }
      return [{ name: safeName(`${baseName(f.name)}_ocr.txt`), mime: 'text/plain', bytes: new TextEncoder().encode(texts.join('\n\n') + '\n') }];
    } finally {
      onProgress = null;
      render.loadingTask.destroy();
    }
  },
};
