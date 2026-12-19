import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
const vendor = new URL('vendor/pdfjs/', document.baseURI).href;
pdfjs.GlobalWorkerOptions.workerSrc = vendor + 'pdf.worker.min.js';

export type PdfJsDoc = Awaited<ReturnType<typeof pdfjs.getDocument>['promise']>;

export async function openPdf(data: Uint8Array, password?: string): Promise<PdfJsDoc> {
  // pdf.js transfers the buffer to its worker, so always give it a copy.
  const task = pdfjs.getDocument({
    data: data.slice(),
    password,
    cMapUrl: vendor + 'cmaps/',
    cMapPacked: true,
    standardFontDataUrl: vendor + 'standard_fonts/',
    wasmUrl: vendor + 'wasm/',
    iccUrl: vendor + 'iccs/',
    enableXfa: false,
    isOffscreenCanvasSupported: true,
  } as any);
  return task.promise;
}

export function isPasswordError(e: unknown): boolean {
  return !!e && typeof e === 'object' && (e as any).name === 'PasswordException';
}

/** Render one page (1-based) into a new canvas at the given scale. */
export async function renderPage(doc: PdfJsDoc, pageNo: number, scale: number, background = '#ffffff'): Promise<HTMLCanvasElement> {
  const page = await doc.getPage(pageNo);
  const viewport = page.getViewport({ scale });
  const canvas = document.createElement('canvas');
  // Keep canvases within mobile WebView limits (~16.7M pixels on iOS).
  const maxPixels = 16_000_000;
  let w = Math.round(viewport.width), hgt = Math.round(viewport.height);
  let vp = viewport;
  if (w * hgt > maxPixels) {
    const k = Math.sqrt(maxPixels / (w * hgt));
    vp = page.getViewport({ scale: scale * k });
    w = Math.floor(vp.width); hgt = Math.floor(vp.height);
  }
  canvas.width = w;
  canvas.height = hgt;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = background;
  ctx.fillRect(0, 0, w, hgt);
  await page.render({ canvas, canvasContext: ctx, viewport: vp, background } as any).promise;
  page.cleanup();
  return canvas;
}

/** Render a page to fit within a target width (for thumbnails). */
export async function renderThumb(doc: PdfJsDoc, pageNo: number, width: number): Promise<HTMLCanvasElement> {
  const page = await doc.getPage(pageNo);
  const vp = page.getViewport({ scale: 1 });
  const scale = (width * Math.min(window.devicePixelRatio || 1, 2)) / vp.width;
  return renderPage(doc, pageNo, scale);
}

export function canvasToBlob(canvas: HTMLCanvasElement, type: string, quality?: number): Promise<Blob> {
  return new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Could not encode image'))), type, quality),
  );
}

export async function canvasToBytes(canvas: HTMLCanvasElement, type: string, quality?: number): Promise<Uint8Array> {
  return new Uint8Array(await (await canvasToBlob(canvas, type, quality)).arrayBuffer());
}

export { pdfjs };
