// Image basics shared by the image tools: decode, draw, encode (PNG, JPEG, WebP, BMP, ICO, GIF)
// and a few pixel algorithms. Everything runs on the device with canvas.
import { UserError } from '../tools/common';

export type Cnv = { c: HTMLCanvasElement; g: CanvasRenderingContext2D };
export function canvasOf(w: number, h: number): Cnv {
  const W = Math.max(1, Math.round(w)), H = Math.max(1, Math.round(h));
  if (W * H > 120e6 || W > 32767 || H > 32767) throw new UserError(`That would be ${W}×${H} pixels — too big for this device. Try a smaller size.`);
  const c = document.createElement('canvas'); c.width = W; c.height = H; return { c, g: c.getContext('2d', { willReadFrequently: true })! };
}
export type Src = ImageBitmap | HTMLCanvasElement;

/** Decode an image file (JPEG, PNG, WebP, GIF, BMP, AVIF, and HEIC where the device supports it). */
export async function decode(file: Blob, name = 'image'): Promise<ImageBitmap> {
  try { return await createImageBitmap(file, { imageOrientation: 'from-image' } as ImageBitmapOptions); } catch { /* try an <img> next */ }
  try {
    const url = URL.createObjectURL(file);
    try { const im = new Image(); im.src = url; await im.decode(); return await createImageBitmap(im); } finally { URL.revokeObjectURL(url); }
  } catch {
    if (/\.(heic|heif)$/i.test(name) || /hei[cf]/.test(file.type)) throw new UserError('This device can’t open HEIC photos. iPhone, iPad and Mac can; elsewhere, share the photo as “Most compatible” (JPEG) first.');
    throw new UserError(`Couldn’t open ${name} — it may not be an image, or the format isn’t supported here`);
  }
}
export function draw(src: Src, w = src.width, h = src.height, smooth = true): Cnv {
  const k = canvasOf(w, h); k.g.imageSmoothingEnabled = smooth; k.g.imageSmoothingQuality = 'high'; k.g.drawImage(src, 0, 0, k.c.width, k.c.height); return k;
}
/** Resize in halving steps for a sharp, alias-free downscale. */
export function resample(src: Src, w: number, h: number): HTMLCanvasElement {
  let cur: Src = src; let cw = src.width, ch = src.height;
  while (cw / 2 >= w && ch / 2 >= h) { cw = Math.round(cw / 2); ch = Math.round(ch / 2); cur = draw(cur, cw, ch).c; }
  return draw(cur, w, h).c;
}
/** Exact cell averages (area sampling): RGBA means of a cols × rows grid laid over the image. */
export function cellMeans(src: Src, cols: number, rows: number): Uint8ClampedArray {
  // Big pictures are first scaled to 8 × 8 pixels a cell, so each cell is still averaged exactly.
  const pre = src.width > cols * 16 || src.height > rows * 16 ? resample(src, cols * 8, rows * 8) : draw(src).c;
  const d = data(pre); const W = d.width, H = d.height, p = d.data; const out = new Uint8ClampedArray(cols * rows * 4);
  for (let cy = 0; cy < rows; cy++) for (let cx = 0; cx < cols; cx++) {
    const x0 = Math.floor((cx * W) / cols), x1 = Math.max(x0 + 1, Math.floor(((cx + 1) * W) / cols)), y0 = Math.floor((cy * H) / rows), y1 = Math.max(y0 + 1, Math.floor(((cy + 1) * H) / rows));
    let r = 0, g = 0, b = 0, a = 0, n = 0; for (let y = y0; y < y1 && y < H; y++) for (let x = x0; x < x1 && x < W; x++) { const i = (y * W + x) * 4; r += p[i]; g += p[i + 1]; b += p[i + 2]; a += p[i + 3]; n++; }
    out.set([r / n, g / n, b / n, a / n], (cy * cols + cx) * 4);
  }
  return out;
}
export const data = (c: HTMLCanvasElement) => c.getContext('2d', { willReadFrequently: true })!.getImageData(0, 0, c.width, c.height);
export function fromData(d: ImageData): HTMLCanvasElement { const k = canvasOf(d.width, d.height); k.g.putImageData(d, 0, 0); return k.c; }
export function hasAlpha(c: HTMLCanvasElement) { const d = data(c).data; for (let i = 3; i < d.length; i += 4) if (d[i] < 255) return true; return false; }

// ---------- encoding ----------
export type Fmt = 'png' | 'jpg' | 'webp' | 'bmp' | 'gif' | 'ico';
export const MIME: Record<Fmt, string> = { png: 'image/png', jpg: 'image/jpeg', webp: 'image/webp', bmp: 'image/bmp', gif: 'image/gif', ico: 'image/x-icon' };
export const extOfType = (t: string): Fmt | null => (/jpe?g/.test(t) ? 'jpg' : /png/.test(t) ? 'png' : /webp/.test(t) ? 'webp' : /bmp/.test(t) ? 'bmp' : /gif/.test(t) ? 'gif' : /icon/.test(t) ? 'ico' : null);
export function flatten(c: HTMLCanvasElement, bg = '#ffffff') { const k = canvasOf(c.width, c.height); k.g.fillStyle = bg; k.g.fillRect(0, 0, c.width, c.height); k.g.drawImage(c, 0, 0); return k.c; }
const blobOf = (c: HTMLCanvasElement, type: string, q?: number) => new Promise<Blob>((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new UserError('Couldn’t encode the image'))), type, q));

/** Encode a canvas. JPEG gets a white (or chosen) background; quality is 0–100. */
export async function encode(c: HTMLCanvasElement, fmt: Fmt, quality = 90, bg = '#ffffff'): Promise<{ blob: Blob; ext: Fmt }> {
  if (fmt === 'bmp') return { blob: new Blob([bmp(data(c)) as Uint8Array<ArrayBuffer>], { type: MIME.bmp }), ext: 'bmp' };
  if (fmt === 'ico') return { blob: new Blob([(await ico([c])) as Uint8Array<ArrayBuffer>], { type: MIME.ico }), ext: 'ico' };
  if (fmt === 'gif') return { blob: new Blob([(await gif([{ c, delay: 0 }])) as Uint8Array<ArrayBuffer>], { type: MIME.gif }), ext: 'gif' };
  const src = fmt === 'jpg' ? flatten(c, bg) : c;
  const b = await blobOf(src, MIME[fmt], fmt === 'png' ? undefined : Math.max(0.01, Math.min(1, quality / 100)));
  if (b.type !== MIME[fmt]) throw new UserError(`This device can’t save ${fmt.toUpperCase()} images — choose another format`);
  return { blob: b, ext: fmt };
}

/** Uncompressed BMP: 24-bit, or 32-bit with alpha (BITMAPV4 header) when the image has transparency. */
export function bmp(d: ImageData): Uint8Array {
  const { width: w, height: h, data: px } = d; let alpha = false; for (let i = 3; i < px.length; i += 4) if (px[i] < 255) { alpha = true; break; }
  const bpp = alpha ? 4 : 3; const row = alpha ? w * 4 : (w * 3 + 3) & ~3; const head = alpha ? 108 : 40; const off = 14 + head; const size = off + row * h;
  const b = new Uint8Array(size); const v = new DataView(b.buffer);
  b[0] = 0x42; b[1] = 0x4d; v.setUint32(2, size, true); v.setUint32(10, off, true);
  v.setUint32(14, head, true); v.setInt32(18, w, true); v.setInt32(22, h, true); v.setUint16(26, 1, true); v.setUint16(28, bpp * 8, true); v.setUint32(30, alpha ? 3 : 0, true); v.setUint32(34, row * h, true);
  v.setInt32(38, 2835, true); v.setInt32(42, 2835, true);
  if (alpha) { v.setUint32(54, 0x00ff0000, true); v.setUint32(58, 0x0000ff00, true); v.setUint32(62, 0x000000ff, true); v.setUint32(66, 0xff000000, true); v.setUint32(70, 0x73524742, true); }
  for (let y = 0; y < h; y++) { let o = off + (h - 1 - y) * row; for (let x = 0; x < w; x++) { const i = (y * w + x) * 4; b[o++] = px[i + 2]; b[o++] = px[i + 1]; b[o++] = px[i]; if (alpha) b[o++] = px[i + 3]; } }
  return b;
}
/** ICO holding PNG images (Windows Vista+ and every browser read these). */
export async function ico(cs: HTMLCanvasElement[]): Promise<Uint8Array> {
  const pngs = await Promise.all(cs.map(async (c) => new Uint8Array(await (await blobOf(c, 'image/png')).arrayBuffer())));
  const n = cs.length; const head = 6 + 16 * n; const total = head + pngs.reduce((a, p) => a + p.length, 0);
  const b = new Uint8Array(total); const v = new DataView(b.buffer); v.setUint16(2, 1, true); v.setUint16(4, n, true);
  let off = head;
  cs.forEach((c, i) => { const e = 6 + 16 * i; b[e] = c.width >= 256 ? 0 : c.width; b[e + 1] = c.height >= 256 ? 0 : c.height; v.setUint16(e + 4, 1, true); v.setUint16(e + 6, 32, true); v.setUint32(e + 8, pngs[i].length, true); v.setUint32(e + 12, off, true); b.set(pngs[i], off); off += pngs[i].length; });
  return b;
}
/** Animated (or still) GIF. Each frame gets its own 256-colour palette; transparency is kept. */
export async function gif(frames: { c: HTMLCanvasElement; delay: number }[], o: { loop?: number; colors?: number; dither?: boolean } = {}): Promise<Uint8Array> {
  const { GIFEncoder, quantize, applyPalette } = await import('gifenc');
  const enc = GIFEncoder();
  for (const [i, f] of frames.entries()) {
    const d = data(f.c); const px = d.data; let trans = false; for (let k = 3; k < px.length; k += 4) if (px[k] < 128) { trans = true; break; }
    const palette = quantize(px, o.colors ?? 256, { format: trans ? 'rgba4444' : 'rgb565', oneBitAlpha: trans });
    const index = applyPalette(px, palette, trans ? 'rgba4444' : 'rgb565');
    const ti = trans ? palette.findIndex((p: number[]) => p[3] === 0) : -1;
    enc.writeFrame(index, d.width, d.height, { palette, delay: f.delay, repeat: i === 0 ? (o.loop ?? 0) : undefined, transparent: ti >= 0, transparentIndex: Math.max(0, ti), dispose: trans ? 2 : -1 });
  }
  enc.finish(); return enc.bytes();
}

// ---------- pixels ----------
/** Apply fn to every pixel's r, g, b (alpha untouched). */
export function mapRgb(d: ImageData, fn: (r: number, g: number, b: number, i: number) => [number, number, number]) {
  const p = d.data; for (let i = 0; i < p.length; i += 4) { const [r, g, b] = fn(p[i], p[i + 1], p[i + 2], i); p[i] = r; p[i + 1] = g; p[i + 2] = b; } return d;
}
export const lum = (r: number, g: number, b: number) => 0.2126 * r + 0.7152 * g + 0.0722 * b;
/** 3×3 (or any odd size) convolution on RGB; edges clamp. */
export function convolve(d: ImageData, k: number[], opts: { divisor?: number; offset?: number; mix?: number } = {}): ImageData {
  const n = Math.sqrt(k.length) | 0, r = n >> 1, { width: w, height: h, data: s } = d; const out = new ImageData(w, h); const o = out.data;
  const div = opts.divisor ?? (k.reduce((a, b) => a + b, 0) || 1), off = opts.offset ?? 0, mix = opts.mix ?? 1;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let ar = 0, ag = 0, ab = 0;
    for (let j = 0; j < n; j++) { const yy = Math.min(h - 1, Math.max(0, y + j - r)); for (let i = 0; i < n; i++) { const xx = Math.min(w - 1, Math.max(0, x + i - r)); const q = (yy * w + xx) * 4, kv = k[j * n + i]; ar += s[q] * kv; ag += s[q + 1] * kv; ab += s[q + 2] * kv; } }
    const p = (y * w + x) * 4; o[p] = s[p] + (ar / div + off - s[p]) * mix; o[p + 1] = s[p + 1] + (ag / div + off - s[p + 1]) * mix; o[p + 2] = s[p + 2] + (ab / div + off - s[p + 2]) * mix; o[p + 3] = s[p + 3];
  }
  return out;
}
/** Fast box blur (three passes ≈ Gaussian), radius in pixels, on all four channels. */
export function boxBlur(d: ImageData, radius: number): ImageData {
  const r = Math.max(0, Math.round(radius)); if (!r) return d;
  const { width: w, height: h } = d; let a = new Float32Array(d.data); let b = new Float32Array(a.length);
  const pass = (src: Float32Array, dst: Float32Array, horiz: boolean) => {
    const len = horiz ? w : h, lines = horiz ? h : w, step = horiz ? 4 : w * 4;
    for (let l = 0; l < lines; l++) {
      const base = horiz ? l * w * 4 : l * 4;
      for (let c = 0; c < 4; c++) {
        let acc = 0; for (let i = -r; i <= r; i++) acc += src[base + Math.min(len - 1, Math.max(0, i)) * step + c];
        for (let i = 0; i < len; i++) { dst[base + i * step + c] = acc / (2 * r + 1); acc += src[base + Math.min(len - 1, i + r + 1) * step + c] - src[base + Math.max(0, i - r) * step + c]; }
      }
    }
  };
  for (let k = 0; k < 3; k++) { pass(a, b, true); pass(b, a, false); }
  const out = new ImageData(w, h); out.data.set(a); return out;
}
/** Dominant colours by k-means++ on a sample of opaque pixels (sorted by share). */
export function kmeans(d: ImageData, k: number, seed = 1): { rgb: [number, number, number]; share: number }[] {
  const p = d.data; const pts: number[][] = []; const step = Math.max(1, Math.floor(p.length / 4 / 40000));
  for (let i = 0; i < p.length; i += 4 * step) if (p[i + 3] > 127) pts.push([p[i], p[i + 1], p[i + 2]]);
  if (!pts.length) return [];
  let s = seed; const rnd = () => ((s = (s * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
  const dist = (a: number[], b: number[]) => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2;
  const cs: number[][] = [pts[Math.floor(rnd() * pts.length)]];
  while (cs.length < k) {
    const ds = pts.map((q) => Math.min(...cs.map((c) => dist(q, c)))); const tot = ds.reduce((a, b) => a + b, 0); if (!tot) break;
    let t = rnd() * tot, i = 0; while ((t -= ds[i]) > 0 && i < ds.length - 1) i++; cs.push(pts[i]);
  }
  const lab = new Int32Array(pts.length);
  for (let it = 0; it < 12; it++) {
    pts.forEach((q, i) => { let best = 0, bd = Infinity; cs.forEach((c, j) => { const dd = dist(q, c); if (dd < bd) { bd = dd; best = j; } }); lab[i] = best; });
    const sum = cs.map(() => [0, 0, 0, 0]); pts.forEach((q, i) => { const t = sum[lab[i]]; t[0] += q[0]; t[1] += q[1]; t[2] += q[2]; t[3]++; });
    sum.forEach((t, j) => { if (t[3]) cs[j] = [t[0] / t[3], t[1] / t[3], t[2] / t[3]]; });
  }
  const count = cs.map(() => 0); lab.forEach((l) => count[l]++);
  return cs.map((c, j) => ({ rgb: c.map(Math.round) as [number, number, number], share: count[j] / pts.length })).filter((x) => x.share > 0).sort((a, b) => b.share - a.share);
}
export const kb = (n: number) => (n < 1024 ? `${n} B` : n < 1024 * 1024 ? `${(n / 1024).toFixed(1)} KB` : `${(n / 1024 / 1024).toFixed(2)} MB`);
export const baseName = (n: string) => n.replace(/\.[^.]+$/, '') || 'image';

// ---------- PNG-8 (palette) encoder: the big win for screenshots and graphics ----------
const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
const crc32 = (b: Uint8Array) => { let c = 0xffffffff; for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
function chunk(type: string, body: Uint8Array) {
  const b = new Uint8Array(12 + body.length); const v = new DataView(b.buffer); v.setUint32(0, body.length);
  for (let i = 0; i < 4; i++) b[4 + i] = type.charCodeAt(i); b.set(body, 8); v.setUint32(8 + body.length, crc32(b.subarray(4, 8 + body.length))); return b;
}
/** Quantise to at most `colors` colours (alpha kept) and write an indexed PNG. */
export async function png8(d: ImageData, colors = 256): Promise<{ bytes: Uint8Array; colors: number }> {
  const [{ quantize, applyPalette }, { zlibSync }] = await Promise.all([import('gifenc'), import('fflate')]);
  const px = d.data; let alpha = false; for (let i = 3; i < px.length; i += 4) if (px[i] < 255) { alpha = true; break; }
  const fmt = alpha ? 'rgba4444' : 'rgb565';
  const pal = quantize(px, Math.max(2, Math.min(256, colors)), { format: fmt }); const idx = applyPalette(px, pal, fmt);
  const { width: w, height: h } = d; const raw = new Uint8Array((w + 1) * h);
  for (let y = 0; y < h; y++) { raw[y * (w + 1)] = 0; raw.set(idx.subarray(y * w, y * w + w), y * (w + 1) + 1); }
  const ihdr = new Uint8Array(13); const v = new DataView(ihdr.buffer); v.setUint32(0, w); v.setUint32(4, h); ihdr[8] = 8; ihdr[9] = 3;
  const plte = new Uint8Array(pal.length * 3); pal.forEach((p, i) => { plte[i * 3] = p[0]; plte[i * 3 + 1] = p[1]; plte[i * 3 + 2] = p[2]; });
  let last = -1; if (alpha) pal.forEach((p, i) => { if ((p[3] ?? 255) < 255) last = i; });
  const trns = last >= 0 ? Uint8Array.from(pal.slice(0, last + 1).map((p) => p[3] ?? 255)) : null;
  const parts = [Uint8Array.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('PLTE', plte), ...(trns ? [chunk('tRNS', trns)] : []), chunk('IDAT', zlibSync(raw, { level: 9 })), chunk('IEND', new Uint8Array(0))];
  const out = new Uint8Array(parts.reduce((a, p) => a + p.length, 0)); let o = 0; for (const p of parts) { out.set(p, o); o += p.length; }
  return { bytes: out, colors: pal.length };
}
