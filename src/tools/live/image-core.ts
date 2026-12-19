// Image tools, part 1: the shared tool factory plus resize, crop, rotate, compress, convert,
// batch jobs and image information.
import type { InputFile } from '../../lib/files';
import { zipOutputs } from '../../lib/files';
import { baseName, canvasOf, data, decode, draw, encode, extOfType, flatten, hasAlpha, kb, kmeans, lum, png8, resample, type Fmt, type Src } from '../../lib/img';
import { toHex, fmtRgb, fmtHsl, rgbToOklch } from '../../lib/color';
import { I } from '../icons';
import type { Block, Field, LiveContext, LiveTool } from '../types';
import { fChk, fColor, fNum, fRange, fSel, fSeg, fText, fail, fileTool, note, num, stats, table } from './kit';
import { exifRemover, exifViewer } from './privacy';
import { lineChart } from './util-money';

type Opts = Record<string, any>;
export const S = 'image' as const;

// ---------- output format ----------
const LOSSY = new Set(['jpg', 'webp', 'same']);
export const fmtFields = (def = 'same', extra: [string, string][] = []): Field[] => [
  fSel('fmt', 'Save as', [['same', 'Same as original'], ['png', 'PNG'], ['jpg', 'JPG'], ['webp', 'WebP'], ...extra], def),
  { ...fRange('q', 'Quality', 90, 10, 100, 1, (v) => `${v}%`), showIf: (o: Opts) => LOSSY.has(o.fmt) } as Field,
];
export const srcFmt = (f: InputFile): Fmt => { const e = extOfType(f.file.type) ?? (/\.jpe?g$/i.test(f.name) ? 'jpg' : /\.webp$/i.test(f.name) ? 'webp' : 'png'); return e === 'jpg' || e === 'webp' ? e : 'png'; };
export function pickFmt(o: Opts, f: InputFile, c: HTMLCanvasElement): Fmt {
  const want = (o.fmt === 'same' || !o.fmt ? srcFmt(f) : o.fmt) as Fmt;
  return want === 'jpg' && o.fmt === 'same' && hasAlpha(c) ? 'png' : want; // keep transparency when the user didn't ask for JPG
}

export type ImgCtx = { f: InputFile; o: Opts; ctx: LiveContext; i: number };
type Op = (src: Src, x: ImgCtx) => HTMLCanvasElement | Promise<HTMLCanvasElement>;
export interface ImgToolDef {
  id: string; name: string; desc: string; icon: string; group: string; keywords: string; fields?: Field[]; multiple?: boolean; note?: string; action?: string;
  /** Default output format, or a fixed one (no format field). */
  fmt?: string; fixed?: Fmt; suffix: string; op: Op; extra?: (out: HTMLCanvasElement, src: Src, x: ImgCtx) => Block[] | Promise<Block[]>;
}
/** One image (or many) in, one image each out — with a preview, sizes, and a ZIP for batches. */
export function imgTool(d: ImgToolDef): LiveTool {
  const fields = [...(d.fields ?? []), ...(d.fixed ? (LOSSY.has(d.fixed) ? [fRange('q', 'Quality', 90, 10, 100, 1, (v) => `${v}%`)] : []) : fmtFields(d.fmt))];
  return fileTool(S, { id: d.id, name: d.name, desc: d.desc, icon: d.icon, group: d.group, keywords: d.keywords, note: d.note, action: d.action, accept: 'image', multiple: d.multiple, label: d.multiple ? undefined : 'Image', fields,
    fn: async (ctx) => {
      const outs: { name: string; mime: string; bytes: Uint8Array; blob: Blob; w: number; h: number; from: InputFile; sw: number; sh: number }[] = []; let extra: Block[] = []; let flattened = false;
      for (const [i, f] of ctx.files.entries()) {
        if (ctx.files.length > 1) ctx.progress(i / ctx.files.length, f.name);
        const src = await decode(f.file, f.name); const x = { f, o: ctx.opts, ctx, i };
        const out = await d.op(src, x);
        const fmt = d.fixed ?? pickFmt(ctx.opts, f, out); if (fmt === 'jpg' && hasAlpha(out)) flattened = true;
        const { blob, ext } = await encode(out, fmt, Number(ctx.opts.q) || 90, ctx.opts.bg && /^#/.test(ctx.opts.bg) ? ctx.opts.bg : '#ffffff');
        outs.push({ name: `${baseName(f.name)}${d.suffix ? `-${d.suffix}` : ''}.${ext}`, mime: blob.type, bytes: new Uint8Array(await blob.arrayBuffer()), blob, w: out.width, h: out.height, from: f, sw: src.width, sh: src.height });
        if (d.extra && i === 0) extra = await d.extra(out, src, x);
        if (src instanceof ImageBitmap) src.close();
      }
      const tot = (k: 'before' | 'after') => outs.reduce((a, x) => a + (k === 'before' ? x.from.size : x.bytes.length), 0);
      const change = (a: number, b: number) => (a ? `${b <= a ? '−' : '+'}${Math.abs(Math.round((1 - b / a) * 100))}%` : '');
      const blocks: Block[] = [];
      if (outs.length === 1) {
        const x = outs[0];
        blocks.push({ t: 'image', blob: x.blob, name: x.name, label: `${x.w}×${x.h} · ${kb(x.bytes.length)}`, width: x.w, height: x.h, checker: x.mime !== 'image/jpeg' },
          stats([['Size', x.sw === x.w && x.sh === x.h ? `${x.w} × ${x.h}` : `${x.sw} × ${x.sh} → ${x.w} × ${x.h}`], ['File', `${kb(x.from.size)} → ${kb(x.bytes.length)}`], ['Change', change(x.from.size, x.bytes.length)], ['Format', x.name.split('.').pop()!.toUpperCase()]]));
      } else {
        blocks.push({ t: 'file', output: zipOutputs(outs, `images-${d.suffix || d.id}.zip`), label: `${outs.length} images (ZIP)` },
          stats([['Images', outs.length], ['Before', kb(tot('before'))], ['After', kb(tot('after'))], ['Change', change(tot('before'), tot('after'))]]),
          table(['File', 'Size', 'Before', 'After'], outs.map((x) => [x.name, `${x.w}×${x.h}`, kb(x.from.size), kb(x.bytes.length)])),
          ...outs.slice(0, 8).map((x): Block => ({ t: 'image', blob: x.blob, name: x.name, label: x.name, width: x.w, height: x.h, checker: x.mime !== 'image/jpeg' })));
        if (outs.length > 8) blocks.push(note(`Showing 8 of ${outs.length} — the ZIP has them all.`));
      }
      if (flattened) blocks.push(note('JPG has no transparency, so see-through areas were filled with white.'));
      return [...blocks, ...extra];
    } });
}

// ---------- geometry helpers ----------
export function rotate(src: Src, deg: number, expand = true, bg = 'transparent'): HTMLCanvasElement {
  const r = (((deg % 360) + 360) % 360) * (Math.PI / 180); const q = Math.abs(((deg % 360) + 360) % 90) < 1e-9;
  const cos = Math.abs(Math.cos(r)), sin = Math.abs(Math.sin(r));
  const w = expand ? Math.round(src.width * cos + src.height * sin) : src.width, h = expand ? Math.round(src.width * sin + src.height * cos) : src.height;
  const k = canvasOf(q ? (Math.round(deg / 90) % 2 ? src.height : src.width) : w, q ? (Math.round(deg / 90) % 2 ? src.width : src.height) : h);
  if (bg !== 'transparent') { k.g.fillStyle = bg; k.g.fillRect(0, 0, k.c.width, k.c.height); }
  k.g.translate(k.c.width / 2, k.c.height / 2); k.g.rotate(r); k.g.drawImage(src, -src.width / 2, -src.height / 2); return k.c;
}
export function flip(src: Src, h: boolean, v: boolean): HTMLCanvasElement {
  const k = canvasOf(src.width, src.height); k.g.translate(h ? src.width : 0, v ? src.height : 0); k.g.scale(h ? -1 : 1, v ? -1 : 1); k.g.drawImage(src, 0, 0); return k.c;
}
export function crop(src: Src, x: number, y: number, w: number, h: number): HTMLCanvasElement {
  const X = Math.max(0, Math.round(x)), Y = Math.max(0, Math.round(y)); const W = Math.min(src.width - X, Math.round(w)), H = Math.min(src.height - Y, Math.round(h));
  if (W < 1 || H < 1) fail('The crop area is empty'); const k = canvasOf(W, H); k.g.drawImage(src, X, Y, W, H, 0, 0, W, H); return k.c;
}
export const RATIOS: [string, string][] = [['1:1', 'Square 1:1'], ['4:5', 'Portrait 4:5'], ['3:4', '3:4'], ['2:3', '2:3'], ['9:16', 'Story 9:16'], ['4:3', '4:3'], ['3:2', '3:2'], ['16:9', 'Wide 16:9'], ['1.91:1', 'Link 1.91:1'], ['21:9', 'Cinema 21:9'], ['custom', 'Custom…']];
export function ratioOf(o: Opts) {
  if (o.ratio === 'custom') { const a = Number(o.rw), b = Number(o.rh); if (!(a > 0 && b > 0)) fail('Enter both parts of the ratio'); return a / b; }
  const [a, b] = String(o.ratio).split(':').map(Number); return a / b;
}
/** The largest crop of a ratio, placed by px/py (0–100) and scaled by size (%). */
export function ratioRect(w: number, h: number, ratio: number, px = 50, py = 50, size = 100) {
  let cw = w, ch = w / ratio; if (ch > h) { ch = h; cw = h * ratio; }
  cw *= size / 100; ch *= size / 100; return { x: (w - cw) * (px / 100), y: (h - ch) * (py / 100), w: cw, h: ch };
}
const ratioFields = (def = '1:1'): Field[] => [fSel('ratio', 'Aspect ratio', RATIOS, def), fNum('rw', 'Ratio width', 5, { min: 0.01, showIf: (o) => o.ratio === 'custom' }), fNum('rh', 'Ratio height', 4, { min: 0.01, showIf: (o) => o.ratio === 'custom' }),
  fRange('px', 'Position: left ↔ right', 50, 0, 100, 1, (v) => `${v}%`), fRange('py', 'Position: top ↔ bottom', 50, 0, 100, 1, (v) => `${v}%`)];

// ---------- edit ----------
function resizeTo(src: Src, o: Opts) {
  const W = src.width, H = src.height; let w: number, h: number;
  if (o.mode === 'percent') { const p = Number(o.pct); if (!(p > 0)) fail('Enter a percentage above 0'); w = (W * p) / 100; h = (H * p) / 100; }
  else if (o.mode === 'long') { const L = Number(o.long); if (!(L > 0)) fail('Enter the length of the longest side'); const s = L / Math.max(W, H); w = W * s; h = H * s; }
  else {
    const tw = Number(o.w) || 0, th = Number(o.h) || 0; if (!tw && !th) fail('Enter a width, a height, or both');
    if (!tw || !th) { const s = tw ? tw / W : th / H; w = W * s; h = H * s; }
    else if (o.fit === 'stretch') { w = tw; h = th; }
    else if (o.fit === 'cover') { const s = Math.max(tw / W, th / H); const sw = tw / s, sh = th / s; const k = canvasOf(tw, th); k.g.imageSmoothingQuality = 'high'; const mid = resample(crop(src, (W - sw) / 2, (H - sh) / 2, sw, sh), tw, th); k.g.drawImage(mid, 0, 0); return k.c; }
    else if (o.fit === 'pad') { const s = Math.min(tw / W, th / H); const k = canvasOf(tw, th); if (o.padColor !== 'transparent') { k.g.fillStyle = o.bg || '#ffffff'; k.g.fillRect(0, 0, tw, th); } const r = resample(src, Math.max(1, Math.round(W * s)), Math.max(1, Math.round(H * s))); k.g.drawImage(r, Math.round((tw - r.width) / 2), Math.round((th - r.height) / 2)); return k.c; }
    else { const s = Math.min(tw / W, th / H); w = W * s; h = H * s; }
  }
  if (!o.upscale && (w > W || h > H) && o.mode !== 'px') { const s = Math.min(W / w, H / h); w *= s; h *= s; }
  return resample(src, Math.max(1, Math.round(w)), Math.max(1, Math.round(h)));
}
const resizeFields: Field[] = [fSeg('mode', 'Resize by', [['px', 'Pixels'], ['percent', 'Percent'], ['long', 'Longest side']], 'px'),
  fNum('w', 'Width (px)', 1200, { min: 0, max: 20000, showIf: (o) => o.mode === 'px', help: 'Leave one blank to keep the proportions' }), fNum('h', 'Height (px)', 0, { min: 0, max: 20000, showIf: (o) => o.mode === 'px' }),
  fSeg('fit', 'When both are set', [['contain', 'Fit inside'], ['cover', 'Fill & crop'], ['pad', 'Fit & pad'], ['stretch', 'Stretch']], 'contain', { showIf: (o) => o.mode === 'px' && Number(o.w) > 0 && Number(o.h) > 0 }),
  { ...fColor('bg', 'Padding colour', '#ffffff'), showIf: (o: Opts) => o.mode === 'px' && o.fit === 'pad' } as Field,
  fNum('pct', 'Percent', 50, { min: 1, max: 1000, showIf: (o) => o.mode === 'percent' }), fNum('long', 'Longest side (px)', 1920, { min: 1, max: 20000, showIf: (o) => o.mode === 'long' }),
  fChk('upscale', 'Allow making it bigger', false, { showIf: (o) => o.mode !== 'px' })];
const resizer = imgTool({ id: 'image-resizer', name: 'Image Resizer', desc: 'Resize to exact pixels, a percentage or a longest side — sharp downscaling, optional crop or padding', icon: I.ruler, group: 'Edit', keywords: 'image resizer resize photo picture pixels width height scale shrink enlarge', suffix: 'resized', fields: resizeFields, op: (s, x) => resizeTo(s, x.o) });
const batchResize = imgTool({ id: 'batch-resize', name: 'Batch Resize', desc: 'Resize many images at once to the same size — download them all as a ZIP', icon: I.images, group: 'Batch', keywords: 'batch resize bulk images multiple photos resize all zip', multiple: true, suffix: 'resized', fields: resizeFields.map((f) => (f.key === 'mode' ? ({ ...f, default: 'long' } as Field) : f)), op: (s, x) => resizeTo(s, x.o) });

const cropper = imgTool({ id: 'image-cropper', name: 'Image Cropper', desc: 'Crop to an aspect ratio (square, 4:5, 16:9…) or to exact pixels, with a preview of the crop', icon: I.crop, group: 'Edit', keywords: 'image cropper crop photo picture aspect ratio square trim', suffix: 'cropped',
  fields: [fSeg('by', 'Crop by', [['ratio', 'Aspect ratio'], ['px', 'Pixels']], 'ratio'), ...ratioFields().map((f) => ({ ...f, showIf: (o: Opts) => o.by === 'ratio' && (!f.showIf || f.showIf(o)) })),
    { ...fRange('size', 'Crop size', 100, 10, 100, 1, (v) => `${v}%`), showIf: (o: Opts) => o.by === 'ratio' } as Field,
    ...(['x', 'y', 'cw', 'ch'] as const).map((k, i) => fNum(k, ['Left (px)', 'Top (px)', 'Width (px)', 'Height (px)'][i], [0, 0, 800, 600][i], { min: 0, showIf: (o) => o.by === 'px' }))],
  op: (s, { o }) => { const r = o.by === 'px' ? { x: Number(o.x) || 0, y: Number(o.y) || 0, w: Number(o.cw), h: Number(o.ch) } : ratioRect(s.width, s.height, ratioOf(o), Number(o.px), Number(o.py), Number(o.size)); if (o.by === 'px' && (r.x >= s.width || r.y >= s.height)) fail(`The crop starts outside the ${s.width}×${s.height} image`); return crop(s, r.x, r.y, r.w, r.h); },
  extra: async (_out, s, { o }) => {
    const r = o.by === 'px' ? { x: Number(o.x) || 0, y: Number(o.y) || 0, w: Number(o.cw), h: Number(o.ch) } : ratioRect(s.width, s.height, ratioOf(o), Number(o.px), Number(o.py), Number(o.size));
    const sc = Math.min(1, 900 / Math.max(s.width, s.height)); const k = draw(s, s.width * sc, s.height * sc);
    k.g.fillStyle = 'rgba(0,0,0,0.55)'; k.g.beginPath(); k.g.rect(0, 0, k.c.width, k.c.height); k.g.rect(r.x * sc, r.y * sc, r.w * sc, r.h * sc); k.g.fill('evenodd');
    k.g.strokeStyle = '#fff'; k.g.lineWidth = 2; k.g.strokeRect(r.x * sc, r.y * sc, r.w * sc, r.h * sc);
    return [{ t: 'image', blob: (await encode(k.c, 'jpg', 80)).blob, name: 'crop-preview.jpg', label: `Crop area on the original (${s.width}×${s.height})` }];
  } });
const rotator = imgTool({ id: 'image-rotator', name: 'Image Rotator', desc: 'Rotate by 90°, 180° or any angle — the canvas grows so nothing is cut off', icon: I.rotate, group: 'Edit', keywords: 'image rotator rotate photo picture angle turn straighten', suffix: 'rotated',
  fields: [fSeg('angle', 'Rotate', [['90', '90° ↻'], ['180', '180°'], ['270', '90° ↺'], ['custom', 'Any angle']], '90'), { ...fRange('deg', 'Angle', 5, -180, 180, 0.5, (v) => `${v}°`), showIf: (o: Opts) => o.angle === 'custom' } as Field,
    fChk('expand', 'Grow the canvas to fit', true, { showIf: (o) => o.angle === 'custom' }), { ...fSeg('fill', 'Corners', [['transparent', 'Transparent'], ['color', 'Colour']], 'transparent'), showIf: (o: Opts) => o.angle === 'custom' } as Field, { ...fColor('bg', 'Corner colour', '#ffffff'), showIf: (o: Opts) => o.angle === 'custom' && o.fill === 'color' } as Field],
  op: (s, { o }) => rotate(s, o.angle === 'custom' ? Number(o.deg) : Number(o.angle), o.angle !== 'custom' || !!o.expand, o.angle === 'custom' && o.fill === 'color' ? o.bg : 'transparent') });
const flipper = imgTool({ id: 'image-flipper', name: 'Image Flipper', desc: 'Mirror an image left-to-right or upside down', icon: I.flip, group: 'Edit', keywords: 'image flipper flip mirror horizontal vertical reverse photo selfie', suffix: 'flipped',
  fields: [fSeg('dir', 'Flip', [['h', 'Horizontal ↔'], ['v', 'Vertical ↕'], ['both', 'Both']], 'h')], op: (s, { o }) => flip(s, o.dir !== 'v', o.dir !== 'h') });
const batchRotate = imgTool({ id: 'batch-rotate', name: 'Batch Rotate', desc: 'Rotate many images by the same amount — and fix sideways phone photos for good', icon: I.rotate, group: 'Batch', keywords: 'batch rotate images bulk multiple photos orientation exif fix sideways', multiple: true, suffix: 'rotated',
  fields: [fSeg('angle', 'Rotate', [['0', 'Just fix orientation'], ['90', '90° ↻'], ['180', '180°'], ['270', '90° ↺']], '90')], op: (s, { o }) => rotate(s, Number(o.angle)),
  note: 'Phone photos store “which way up” separately; saving them here bakes it in, so they show the right way everywhere.' });
const batchCrop = imgTool({ id: 'batch-crop-to-ratio', name: 'Batch Crop to Ratio', desc: 'Crop many images to the same aspect ratio — square for a shop, 4:5 for a feed, 16:9 for slides', icon: I.crop, group: 'Batch', keywords: 'batch crop ratio bulk square images multiple photos aspect', multiple: true, suffix: 'cropped',
  fields: ratioFields(), op: (s, { o }) => { const r = ratioRect(s.width, s.height, ratioOf(o), Number(o.px), Number(o.py)); return crop(s, r.x, r.y, r.w, r.h); } });
const rfc = imgTool({ id: 'rotate-flip-and-crop-batch', name: 'Rotate, Flip & Crop (Batch)', desc: 'Rotate, mirror and crop a whole set of images in one go', icon: I.sliders, group: 'Batch', keywords: 'rotate flip crop batch bulk images multiple transform', multiple: true, suffix: 'edited',
  fields: [fSeg('angle', 'Rotate', [['0', 'None'], ['90', '90° ↻'], ['180', '180°'], ['270', '90° ↺']], '0'), fSeg('dir', 'Flip', [['none', 'None'], ['h', 'Horizontal'], ['v', 'Vertical']], 'none'), fSel('ratio', 'Crop to', [['none', 'Don’t crop'], ...RATIOS.filter(([k]) => k !== 'custom')], 'none')],
  op: (s, { o }) => { let c: Src = rotate(s, Number(o.angle)); if (o.dir !== 'none') c = flip(c, o.dir === 'h', o.dir === 'v'); if (o.ratio !== 'none') { const r = ratioRect(c.width, c.height, ratioOf(o)); c = crop(c, r.x, r.y, r.w, r.h); } return c as HTMLCanvasElement; } });

// ---------- compress & convert ----------
async function compressTo(c: HTMLCanvasElement, f: InputFile, o: Opts): Promise<{ blob: Blob; ext: string; q?: number; colors?: number }> {
  const target = o.fmt === 'auto' ? (srcFmt(f) === 'png' ? 'png8' : srcFmt(f)) : o.fmt;
  if (target === 'png8') { const r = await png8(data(c), Number(o.colors) || 256); return { blob: new Blob([r.bytes as Uint8Array<ArrayBuffer>], { type: 'image/png' }), ext: 'png', colors: r.colors }; }
  const fmt = target as Fmt;
  if (o.how === 'size') {
    const goal = Number(o.kb) * 1024; if (!(goal > 0)) fail('Enter a target size in KB');
    let lo = 5, hi = 95, best: { blob: Blob; ext: Fmt; q: number } | null = null;
    for (let k = 0; k < 7; k++) { const q = Math.round((lo + hi) / 2); const r = await encode(c, fmt, q); if (r.blob.size <= goal) { best = { ...r, q }; lo = q + 1; } else hi = q - 1; if (lo > hi) break; }
    if (best) return best; const r = await encode(c, fmt, 5); return { ...r, q: 5 };
  }
  const q = Number(o.q) || 75; return { ...(await encode(c, fmt, q)), q };
}
const compressFields: Field[] = [fSel('fmt', 'Format', [['auto', 'Keep format (PNG → 256-colour PNG)'], ['jpg', 'JPG'], ['webp', 'WebP'], ['png8', 'PNG, fewer colours']], 'auto'),
  fSeg('how', 'Aim for', [['quality', 'A quality'], ['size', 'A file size']], 'quality', { showIf: (o) => o.fmt === 'jpg' || o.fmt === 'webp' || o.fmt === 'auto' }),
  { ...fRange('q', 'Quality', 75, 5, 100, 1, (v) => `${v}%`), showIf: (o: Opts) => o.how !== 'size' } as Field, fNum('kb', 'Target size (KB)', 200, { min: 1, showIf: (o) => o.how === 'size' }),
  fNum('colors', 'Colours (PNG)', 256, { min: 2, max: 256, showIf: (o) => o.fmt === 'png8' || o.fmt === 'auto' }), fNum('max', 'Shrink if wider or taller than (px, 0 = no)', 0, { min: 0, max: 20000 })];
function compressTool(id: string, name: string, desc: string, multiple: boolean, group: string): LiveTool {
  return fileTool(S, { id, name, desc, icon: I.compress, group, keywords: 'image compressor compress reduce photo size kb mb jpg png webp optimize smaller', accept: 'image', multiple, label: multiple ? undefined : 'Image', fields: compressFields,
    fn: async (ctx) => {
      const o = ctx.opts; const rows: string[][] = []; const outs = []; const blocks: Block[] = []; let before = 0, after = 0;
      for (const [i, f] of ctx.files.entries()) {
        ctx.progress(i / ctx.files.length, f.name); const src = await decode(f.file, f.name); const M = Number(o.max) || 0;
        const c = M && Math.max(src.width, src.height) > M ? resample(src, Math.round((src.width * M) / Math.max(src.width, src.height)), Math.round((src.height * M) / Math.max(src.width, src.height))) : draw(src).c;
        let r = await compressTo(c, f, o); let kept = false;
        if (r.blob.size >= f.size && !M && extOfType(f.file.type) === r.ext) { r = { blob: f.file, ext: r.ext }; kept = true; }
        const name = `${baseName(f.name)}-compressed.${r.ext}`; before += f.size; after += r.blob.size;
        outs.push({ name, mime: r.blob.type, bytes: new Uint8Array(await r.blob.arrayBuffer()) });
        rows.push([f.name, `${c.width}×${c.height}`, kb(f.size), kb(r.blob.size), kept ? 'kept original' : `−${Math.round((1 - r.blob.size / f.size) * 100)}%`]);
        if (i < 8) blocks.push({ t: 'image', blob: r.blob, name, label: `${name} · ${kb(r.blob.size)}${r.q ? ` · quality ${r.q}%` : ''}${r.colors ? ` · ${r.colors} colours` : ''}`, width: c.width, height: c.height });
        if (o.how === 'size' && r.blob.size > Number(o.kb) * 1024 && !kept) blocks.push(note(`${f.name}: couldn’t reach ${o.kb} KB even at the lowest quality — try a smaller size too.`, 'warn'));
      }
      const saved = before ? Math.round((1 - after / before) * 100) : 0;
      return [...(outs.length > 1 ? [{ t: 'file', output: zipOutputs(outs, 'compressed-images.zip'), label: `${outs.length} images (ZIP)` } as Block] : []),
        stats([['Before', kb(before)], ['After', kb(after)], ['Saved', `${saved}%`]]), ...(outs.length > 1 ? [table(['File', 'Size', 'Before', 'After', 'Saved'], rows)] : []), ...blocks];
    } });
}
const compressor = compressTool('image-compressor', 'Image Compressor', 'Make photos and screenshots smaller — pick a quality or a target size in KB, and see the saving', false, 'Optimise & convert');
const batchCompressor = compressTool('batch-compressor', 'Batch Compressor', 'Compress many images at once and download them as a ZIP', true, 'Batch');

const CONV: [string, string][] = [['png', 'PNG'], ['jpg', 'JPG'], ['webp', 'WebP'], ['bmp', 'BMP'], ['gif', 'GIF'], ['ico', 'ICO (icon)']];
const convFields = (def = 'png'): Field[] => [fSel('to', 'Convert to', CONV, def), { ...fRange('q', 'Quality', 90, 10, 100, 1, (v) => `${v}%`), showIf: (o: Opts) => o.to === 'jpg' || o.to === 'webp' } as Field, { ...fColor('bg', 'Background for transparent areas', '#ffffff'), showIf: (o: Opts) => o.to === 'jpg' || o.to === 'bmp' } as Field];
const toIcoSize = (s: Src) => { const n = Math.min(256, Math.max(s.width, s.height)); const k = canvasOf(n, n); const sc = Math.min(n / s.width, n / s.height); k.g.imageSmoothingQuality = 'high'; k.g.drawImage(resample(s, Math.max(1, Math.round(s.width * sc)), Math.max(1, Math.round(s.height * sc))), (n - s.width * sc) / 2, (n - s.height * sc) / 2); return k.c; };
function convertTool(d: { id: string; name: string; desc: string; to?: Fmt; keywords: string; group?: string; multiple?: boolean; note?: string }): LiveTool {
  return fileTool(S, { id: d.id, name: d.name, desc: d.desc, icon: I.toImage, group: d.group ?? 'Convert', keywords: d.keywords, accept: 'image', multiple: d.multiple ?? true, note: d.note,
    fields: d.to ? [...(d.to === 'jpg' || d.to === 'webp' ? [fRange('q', 'Quality', 90, 10, 100, 1, (v) => `${v}%`)] : []), ...(d.to === 'jpg' ? [fColor('bg', 'Background for transparent areas', '#ffffff')] : [])] : convFields(),
    fn: async (ctx) => {
      const o = ctx.opts; const to = (d.to ?? o.to) as Fmt; const outs = []; const blocks: Block[] = []; const rows: string[][] = []; let trans = false;
      for (const [i, f] of ctx.files.entries()) {
        ctx.progress(i / ctx.files.length, f.name); const src = await decode(f.file, f.name); let c = draw(src).c;
        if (to === 'ico') c = toIcoSize(src); if ((to === 'jpg' || to === 'bmp') && hasAlpha(c)) { trans = true; c = flatten(c, o.bg || '#ffffff'); }
        const { blob, ext } = await encode(c, to, Number(o.q) || 90, o.bg || '#ffffff'); const name = `${baseName(f.name)}.${ext}`;
        outs.push({ name, mime: blob.type, bytes: new Uint8Array(await blob.arrayBuffer()) }); rows.push([f.name, name, `${c.width}×${c.height}`, kb(f.size), kb(blob.size)]);
        if (i < 8) blocks.push(to === 'ico' || to === 'bmp' ? { t: 'file', output: outs[outs.length - 1], label: `${name} · ${c.width}×${c.height}` } : { t: 'image', blob, name, label: `${name} · ${kb(blob.size)}`, width: c.width, height: c.height, checker: to !== 'jpg' });
      }
      return [...(outs.length > 1 ? [{ t: 'file', output: zipOutputs(outs, `converted-${to}.zip`), label: `${outs.length} files (ZIP)` } as Block, table(['From', 'To', 'Size', 'Before', 'After'], rows)] : [stats([['Format', to.toUpperCase()], ['Size', rows[0][2]], ['File', `${rows[0][3]} → ${rows[0][4]}`]])]), ...blocks,
        ...(trans ? [note(`${to.toUpperCase()} has no transparency, so see-through areas were filled with ${o.bg || '#ffffff'}.`)] : [])];
    } });
}
const converter = convertTool({ id: 'image-converter', name: 'Image Converter', desc: 'Convert between PNG, JPG, WebP, BMP, GIF and ICO — one image or many', keywords: 'image converter convert format png jpg jpeg webp bmp gif ico change', group: 'Optimise & convert', multiple: false });
const batchConverter = convertTool({ id: 'batch-converter', name: 'Batch Converter', desc: 'Convert a whole folder of images to one format and download a ZIP', keywords: 'batch converter bulk convert images format multiple png jpg webp zip', group: 'Batch' });
const pair = (from: string, to: Fmt, id: string, extra = '') => convertTool({ id, name: `${from} to ${to === 'jpg' ? 'JPG' : to.toUpperCase()}`, to, desc: `Convert ${from} images to ${to === 'jpg' ? 'JPG' : to.toUpperCase()} on your device — one or many at once${extra}`, keywords: `${from.toLowerCase()} to ${to} convert converter ${from.toLowerCase()}2${to}` });
const conversions = [pair('JPG', 'png', 'jpg-to-png'), pair('PNG', 'jpg', 'png-to-jpg', ', with a background colour for transparency'), pair('JPG', 'webp', 'jpg-to-webp'), pair('PNG', 'webp', 'png-to-webp', ', keeping transparency'),
  pair('WebP', 'jpg', 'webp-to-jpg'), pair('WebP', 'png', 'webp-to-png'), pair('AVIF', 'jpg', 'avif-to-jpg'), pair('AVIF', 'png', 'avif-to-png'), pair('BMP', 'png', 'bmp-to-png'),
  convertTool({ id: 'heic-to-jpg', name: 'HEIC to JPG', to: 'jpg', desc: 'Convert iPhone HEIC photos to JPG so they open anywhere', keywords: 'heic to jpg convert iphone photo heif jpeg', note: 'HEIC opens on devices that support it (iPhone, iPad and Mac). On other devices, choose “Most compatible” in the iPhone’s camera settings, or share the photo as JPEG.' })];

/** GIF frames, where the device can decode them; otherwise the first frame. */
async function gifFrames(f: InputFile): Promise<{ c: HTMLCanvasElement; delay: number }[]> {
  const ID = (globalThis as any).ImageDecoder;
  if (ID) {
    try {
      const dec = new ID({ data: await f.bytes(), type: 'image/gif' }); await dec.tracks.ready; const n = dec.tracks.selectedTrack.frameCount; const out = [];
      for (let i = 0; i < Math.min(n, 500); i++) { const { image } = await dec.decode({ frameIndex: i }); const k = canvasOf(image.displayWidth, image.displayHeight); k.g.drawImage(image, 0, 0); out.push({ c: k.c, delay: (image.duration ?? 100000) / 1000 }); image.close(); }
      dec.close(); if (out.length) return out;
    } catch { /* fall back to the first frame */ }
  }
  return [{ c: draw(await decode(f.file, f.name)).c, delay: 0 }];
}
const gifToPng = fileTool(S, { id: 'gif-to-png', name: 'GIF to PNG', desc: 'Save a GIF as PNG — the first frame, or every frame of an animation as separate PNGs', icon: I.toImage, group: 'Convert', keywords: 'gif to png convert frames extract animation still', accept: 'image', label: 'GIF',
  fields: [fSeg('which', 'Frames', [['first', 'First frame'], ['all', 'Every frame (ZIP)']], 'first')],
  fn: async (ctx) => {
    const f = ctx.files[0]; const frames = ctx.opts.which === 'all' ? await gifFrames(f) : [{ c: draw(await decode(f.file, f.name)).c, delay: 0 }];
    const outs = await Promise.all(frames.map(async (x, i) => { const { blob } = await encode(x.c, 'png'); return { name: frames.length > 1 ? `${baseName(f.name)}-frame-${String(i + 1).padStart(3, '0')}.png` : `${baseName(f.name)}.png`, mime: 'image/png', bytes: new Uint8Array(await blob.arrayBuffer()), blob }; }));
    const c0 = frames[0].c;
    return [...(outs.length > 1 ? [{ t: 'file', output: zipOutputs(outs, `${baseName(f.name)}-frames.zip`), label: `${outs.length} frames (ZIP)` } as Block] : []),
      stats([['Frames', outs.length], ['Size', `${c0.width} × ${c0.height}`], ...(outs.length > 1 ? [['Length', `${(frames.reduce((a, x) => a + x.delay, 0) / 1000).toFixed(2)} s`] as [string, string]] : [])]),
      ...outs.slice(0, 6).map((x): Block => ({ t: 'image', blob: x.blob, name: x.name, label: x.name, checker: true })),
      ...(ctx.opts.which === 'all' && outs.length === 1 ? [note('Only one frame could be read here — either the GIF isn’t animated, or this device can’t split animations.')] : [])];
  } });

const optimizer = fileTool(S, { id: 'image-optimizer', name: 'Image Optimizer', desc: 'Tries every sensible format and setting, then keeps the smallest file that still looks good — great for websites', icon: I.zap, group: 'Optimise & convert', keywords: 'image optimizer optimise web performance smallest format webp png jpg lighthouse', accept: 'image', label: 'Image',
  fields: [fNum('max', 'Largest side for the web (px, 0 = keep)', 2560, { min: 0, max: 20000 }), fChk('change', 'Allow a different format', true), fRange('q', 'Quality for photos', 82, 50, 95, 1, (v) => `${v}%`)],
  fn: async (ctx) => {
    const f = ctx.files[0]; const o = ctx.opts; const src = await decode(f.file, f.name); const M = Number(o.max) || 0;
    const c = M && Math.max(src.width, src.height) > M ? resample(src, Math.round((src.width * M) / Math.max(src.width, src.height)), Math.round((src.height * M) / Math.max(src.width, src.height))) : draw(src).c;
    const alpha = hasAlpha(c); const orig = srcFmt(f); const q = Number(o.q) || 82;
    const tries: { label: string; blob: Blob; ext: string }[] = [];
    const add = async (label: string, fn: () => Promise<{ blob: Blob; ext: string }>) => { try { tries.push({ label, ...(await fn()) }); } catch { /* format not available here */ } };
    const allowed = (e: string) => o.change || e === orig;
    if (allowed('webp')) await add(`WebP ${q}%`, () => encode(c, 'webp', q));
    if (allowed('webp')) await add('WebP lossless', () => encode(c, 'webp', 100));
    if (allowed('jpg') && !alpha) await add(`JPG ${q}%`, () => encode(c, 'jpg', q));
    if (allowed('png')) { await add('PNG', () => encode(c, 'png')); await add('PNG, 256 colours', async () => ({ blob: new Blob([(await png8(data(c))).bytes as Uint8Array<ArrayBuffer>], { type: 'image/png' }), ext: 'png' })); }
    if (!tries.length) fail('No format could be saved on this device');
    // 256 colours is only fair for flat graphics: skip it for photos.
    const colours = new Set<number>(); const p = data(c).data; for (let i = 0; i < p.length && colours.size <= 4096; i += 4 * 7) colours.add((p[i] << 16) | (p[i + 1] << 8) | p[i + 2]);
    const photo = colours.size > 4096; const fair = tries.filter((t) => !(photo && t.label.includes('256')));
    const best = fair.reduce((a, b) => (b.blob.size < a.blob.size ? b : a));
    const name = `${baseName(f.name)}-optimized.${best.ext}`;
    return [{ t: 'image', blob: best.blob, name, label: `${best.label} · ${kb(best.blob.size)}`, width: c.width, height: c.height, checker: alpha },
      stats([['Best', best.label], ['Before', kb(f.size)], ['After', kb(best.blob.size)], ['Saved', `${Math.max(0, Math.round((1 - best.blob.size / f.size) * 100))}%`]]),
      table(['Tried', 'Size', ''], tries.sort((a, b) => a.blob.size - b.blob.size).map((t) => [t.label, kb(t.blob.size), t === best ? '✓ smallest' : photo && t.label.includes('256') ? 'too few colours for a photo' : ''])),
      ...(best.blob.size >= f.size ? [note('Your original is already as small as these — keep it.', 'ok')] : [])];
  } });

// ---------- info ----------
async function dpiOf(f: InputFile): Promise<string> {
  const b = new Uint8Array(await f.file.slice(0, 65536).arrayBuffer());
  if (b[0] === 0xff && b[1] === 0xd8) { for (let i = 2; i < b.length - 16; i++) if (b[i] === 0xff && b[i + 1] === 0xe0 && String.fromCharCode(...b.subarray(i + 4, i + 9)) === 'JFIF\0') { const u = b[i + 11], x = (b[i + 12] << 8) | b[i + 13], y = (b[i + 14] << 8) | b[i + 15]; return u === 1 ? `${x}×${y} dpi` : u === 2 ? `${Math.round(x * 2.54)}×${Math.round(y * 2.54)} dpi` : '—'; } }
  if (b[0] === 0x89 && b[1] === 0x50) { for (let i = 8; i < b.length - 21; i++) if (b[i] === 0x70 && b[i + 1] === 0x48 && b[i + 2] === 0x59 && b[i + 3] === 0x73) { const v = new DataView(b.buffer, b.byteOffset + i + 4); if (b[i + 12] === 1) return `${Math.round(v.getUint32(0) * 0.0254)}×${Math.round(v.getUint32(4) * 0.0254)} dpi`; } }
  return '—';
}
const gcd = (a: number, b: number): number => (b ? gcd(b, a % b) : a);
export const aspect = (w: number, h: number) => { const k = gcd(w, h); return w / k <= 50 && h / k <= 50 ? `${w / k}:${h / k}` : `${(w / h).toFixed(3)}:1`; };
const dims = fileTool(S, { id: 'image-dimensions', name: 'Image Dimensions', desc: 'Width, height, aspect ratio, megapixels, DPI and print size of one image or a whole batch', icon: I.ruler, group: 'Info', keywords: 'image dimensions size width height resolution aspect ratio megapixels dpi pixels', accept: 'image', multiple: true,
  fn: async (ctx) => {
    const rows: string[][] = [];
    for (const f of ctx.files) { const s = await decode(f.file, f.name); const dpi = await dpiOf(f); const d = Number(dpi.split('×')[0]) || 0; rows.push([f.name, `${s.width} × ${s.height}`, aspect(s.width, s.height), `${((s.width * s.height) / 1e6).toFixed(2)} MP`, dpi, d ? `${((s.width / d) * 2.54).toFixed(1)} × ${((s.height / d) * 2.54).toFixed(1)} cm` : `${((s.width / 300) * 2.54).toFixed(1)} × ${((s.height / 300) * 2.54).toFixed(1)} cm at 300 dpi`, (extOfType(f.file.type) ?? f.name.split('.').pop() ?? '').toUpperCase(), kb(f.size)]); s.close(); }
    const one = rows[0];
    return [...(rows.length === 1 ? [stats([['Width', one[1].split(' × ')[0] + ' px'], ['Height', one[1].split(' × ')[1] + ' px'], ['Aspect', one[2]], ['Megapixels', one[3]], ['DPI', one[4]], ['Print size', one[5]]])] : []),
      table(['File', 'Pixels', 'Aspect', 'Megapixels', 'DPI', 'Print size', 'Type', 'File size'], rows, { name: 'image-dimensions.csv' })];
  } });
function histogram(c: HTMLCanvasElement) {
  const d = data(c).data; const bins = new Array(32).fill(0); let n = 0, sum = 0;
  for (let i = 0; i < d.length; i += 4 * Math.max(1, Math.floor(d.length / 4 / 500000))) { if (d[i + 3] < 8) continue; const l = lum(d[i], d[i + 1], d[i + 2]); bins[Math.min(31, Math.floor(l / 8))]++; n++; sum += l; }
  return { bins: bins.map((b) => (n ? (b / n) * 100 : 0)), mean: n ? sum / n : 0 };
}
const viewer = fileTool(S, { id: 'image-viewer', name: 'Image Viewer', desc: 'Open any image to see it full size, with its dimensions, file details, brightness histogram and main colours', icon: I.eye, group: 'Info', keywords: 'image viewer open view photo picture preview histogram details', accept: 'image', label: 'Image',
  fn: async (ctx) => {
    const f = ctx.files[0]; const s = await decode(f.file, f.name); const c = draw(s).c; const hst = histogram(c); const pal = kmeans(data(Math.max(c.width, c.height) > 400 ? resample(c, Math.round((c.width * 400) / Math.max(c.width, c.height)), Math.round((c.height * 400) / Math.max(c.width, c.height))) : c), 5);
    return [{ t: 'image', blob: f.file, name: f.name, label: `${f.name} · ${s.width}×${s.height}`, width: s.width, height: s.height, checker: true },
      stats([['Size', `${s.width} × ${s.height}`], ['Aspect', aspect(s.width, s.height)], ['File', `${(extOfType(f.file.type) ?? '?').toUpperCase()} · ${kb(f.size)}`], ['Transparency', hasAlpha(c) ? 'Yes' : 'No'], ['Average brightness', `${Math.round((hst.mean / 255) * 100)}%`]]),
      lineChart(hst.bins.map((_, i) => String(i * 8)), [{ name: 'Pixels (%)', values: hst.bins }], 'Brightness histogram (dark → light)', 'bar'),
      table(['Main colours', 'Share'], pal.map((p) => [toHex(p.rgb), `${Math.round(p.share * 100)}%`]))];
  } });

const toB64 = fileTool(S, { id: 'image-to-base64', name: 'Image to Base64', desc: 'Turn an image into a Base64 data URI, ready for CSS, HTML, Markdown or JSON', icon: I.binary, group: 'Info', keywords: 'image to base64 data uri url encode css html embed inline', accept: 'image', label: 'Image',
  fields: [fSel('re', 'Re-encode first', [['none', 'No — keep the file as it is'], ['webp', 'WebP (smaller)'], ['png', 'PNG'], ['jpg', 'JPG']], 'none'), fNum('max', 'Shrink to at most (px, 0 = no)', 0, { min: 0, max: 8192 })],
  fn: async (ctx) => {
    const f = ctx.files[0]; const o = ctx.opts; let blob: Blob = f.file; let type = f.file.type || 'image/png';
    if (o.re !== 'none' || Number(o.max)) { const s = await decode(f.file, f.name); const M = Number(o.max) || 0; const c = M && Math.max(s.width, s.height) > M ? resample(s, Math.round((s.width * M) / Math.max(s.width, s.height)), Math.round((s.height * M) / Math.max(s.width, s.height))) : draw(s).c; const r = await encode(c, (o.re === 'none' ? srcFmt(f) : o.re) as Fmt, 85); blob = r.blob; type = r.blob.type; }
    const bytes = new Uint8Array(await blob.arrayBuffer()); let bin = ''; for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    const b64 = btoa(bin); const uri = `data:${type};base64,${b64}`;
    return [stats([['Original', kb(f.size)], ['Base64', kb(uri.length)], ['Overhead', `+${Math.round((uri.length / bytes.length - 1) * 100)}%`]]),
      { t: 'text', value: uri, label: 'Data URI', mono: true, rows: 4, wrap: true, name: `${baseName(f.name)}.txt` }, { t: 'text', value: `background-image: url("${uri}");`, label: 'CSS', mono: true, rows: 2, wrap: true },
      { t: 'text', value: `<img src="${uri}" alt="">`, label: 'HTML', mono: true, rows: 2, wrap: true }, { t: 'text', value: `![image](${uri})`, label: 'Markdown', mono: true, rows: 2, wrap: true }, { t: 'text', value: b64, label: 'Base64 only', mono: true, rows: 3, wrap: true },
      ...(uri.length > 100 * 1024 ? [note('Over 100 KB — a separate image file usually loads faster than inline Base64.', 'warn')] : [])];
  } });

// ---------- colours ----------
const swatches = (cols: { rgb: [number, number, number]; share: number }[]) => cols.map((c) => `<div style="flex:${Math.max(0.6, c.share * 10)};background:${toHex(c.rgb)};min-height:64px;border-radius:8px;display:flex;align-items:flex-end;padding:6px;color:${lum(...c.rgb) > 140 ? '#111' : '#fff'};font:600 12px ui-monospace,monospace">${toHex(c.rgb)}</div>`).join('');
const small = (s: Src) => { const m = Math.max(s.width, s.height); return m > 320 ? resample(s, Math.max(1, Math.round((s.width * 320) / m)), Math.max(1, Math.round((s.height * 320) / m))) : draw(s).c; };
const colorExtractor = fileTool(S, { id: 'color-extractor', name: 'Color Extractor', desc: 'Find the main colours in an image and how much of it each one covers — with HEX, RGB, HSL and OKLCH', icon: I.palette, group: 'Colour', keywords: 'color extractor colour picker from image dominant colors hex rgb eyedropper', accept: 'image', label: 'Image',
  fields: [fNum('k', 'How many colours', 6, { min: 2, max: 16 })],
  fn: async (ctx) => {
    const k = Math.max(2, Math.min(16, Number(ctx.opts.k) || 6)); const cols = kmeans(data(small(await decode(ctx.files[0].file, ctx.files[0].name))), k);
    return [{ t: 'html', html: `<div style="display:flex;gap:6px;width:100%">${swatches(cols)}</div>`, label: 'Colours by area' },
      table(['HEX', 'RGB', 'HSL', 'OKLCH', 'Share'], cols.map((c) => { const [L, C, H] = rgbToOklch(c.rgb); return [toHex(c.rgb), fmtRgb(c.rgb), fmtHsl(c.rgb), `oklch(${(L * 100).toFixed(1)}% ${C.toFixed(3)} ${Math.round(H)})`, `${(c.share * 100).toFixed(1)}%`]; }), { name: 'colors.csv' })];
  } });
const paletteFromImage = fileTool(S, { id: 'palette-from-image', name: 'Palette from Image', desc: 'Build a colour palette from a photo — sorted light to dark, as a swatch image, CSS variables and JSON', icon: I.palette, group: 'Colour', keywords: 'palette from image color palette generator photo swatches css variables theme', accept: 'image', label: 'Image',
  fields: [fNum('k', 'Colours', 5, { min: 2, max: 12 }), fSeg('sort', 'Order', [['light', 'Light → dark'], ['share', 'Most used first'], ['hue', 'By hue']], 'light'), fText('prefix', 'CSS variable name', 'palette')],
  fn: async (ctx) => {
    const o = ctx.opts; let cols = kmeans(data(small(await decode(ctx.files[0].file, ctx.files[0].name))), Math.max(2, Math.min(12, Number(o.k) || 5)));
    if (o.sort === 'light') cols = [...cols].sort((a, b) => lum(...b.rgb) - lum(...a.rgb)); else if (o.sort === 'hue') cols = [...cols].sort((a, b) => rgbToOklch(a.rgb)[2] - rgbToOklch(b.rgb)[2]);
    const W = 200; const k = canvasOf(W * cols.length, 260); cols.forEach((c, i) => { k.g.fillStyle = toHex(c.rgb); k.g.fillRect(i * W, 0, W, 200); k.g.fillStyle = '#fff'; k.g.fillRect(i * W, 200, W, 60); k.g.fillStyle = '#111'; k.g.font = '600 22px ui-monospace, Menlo, monospace'; k.g.textAlign = 'center'; k.g.fillText(toHex(c.rgb).toUpperCase(), i * W + W / 2, 240); });
    const name = String(o.prefix || 'palette').replace(/[^\w-]/g, '-');
    return [{ t: 'image', blob: (await encode(k.c, 'png')).blob, name: 'palette.png', label: 'Swatches' },
      { t: 'text', value: `:root {\n${cols.map((c, i) => `  --${name}-${i + 1}: ${toHex(c.rgb)};`).join('\n')}\n}`, label: 'CSS', mono: true, name: 'palette.css' },
      { t: 'text', value: JSON.stringify(cols.map((c) => toHex(c.rgb)), null, 2), label: 'JSON', mono: true, name: 'palette.json' }];
  } });

// ---------- compare ----------
const compare = fileTool(S, { id: 'image-compare', name: 'Image Compare', desc: 'Compare two images pixel by pixel: see what changed highlighted, and how different they are', icon: I.diff, group: 'Info', keywords: 'image compare diff difference two images pixel visual regression changes', accept: 'image', multiple: true, minFiles: 2, label: 'Two images',
  fields: [fRange('tol', 'Ignore differences below', 16, 0, 128, 1), fSeg('view', 'Show', [['diff', 'Changes in red'], ['side', 'Side by side']], 'diff')],
  fn: async (ctx) => {
    const [fa, fb] = ctx.files.slice(-2); const a = await decode(fa.file, fa.name), b = await decode(fb.file, fb.name); const w = Math.max(a.width, b.width), h = Math.max(a.height, b.height);
    const A = canvasOf(w, h), Bc = canvasOf(w, h); A.g.drawImage(a, 0, 0); Bc.g.drawImage(b, 0, 0); const da = A.g.getImageData(0, 0, w, h).data, db = Bc.g.getImageData(0, 0, w, h).data;
    const out = canvasOf(w, h); const od = out.g.createImageData(w, h); const tol = Number(ctx.opts.tol) || 0; let diff = 0, se = 0, maxd = 0; let x0 = w, y0 = h, x1 = -1, y1 = -1;
    for (let i = 0, p = 0; i < da.length; i += 4, p++) {
      const d = Math.max(Math.abs(da[i] - db[i]), Math.abs(da[i + 1] - db[i + 1]), Math.abs(da[i + 2] - db[i + 2]), Math.abs(da[i + 3] - db[i + 3]));
      se += ((da[i] - db[i]) ** 2 + (da[i + 1] - db[i + 1]) ** 2 + (da[i + 2] - db[i + 2]) ** 2) / 3; maxd = Math.max(maxd, d);
      const g = lum(da[i], da[i + 1], da[i + 2]) * 0.35 + 166;
      if (d > tol) { diff++; od.data[i] = 255; od.data[i + 1] = 0; od.data[i + 2] = 40; const x = p % w, y = (p / w) | 0; if (x < x0) x0 = x; if (y < y0) y0 = y; if (x > x1) x1 = x; if (y > y1) y1 = y; } else { od.data[i] = od.data[i + 1] = od.data[i + 2] = g; }
      od.data[i + 3] = 255;
    }
    out.g.putImageData(od, 0, 0); if (x1 >= 0) { out.g.strokeStyle = '#ff0028'; out.g.lineWidth = Math.max(2, Math.round(Math.min(w, h) / 200)); out.g.strokeRect(x0 - 4, y0 - 4, x1 - x0 + 9, y1 - y0 + 9); }
    const mse = se / (w * h); const psnr = mse ? 10 * Math.log10((255 * 255) / mse) : Infinity; const pct = (diff / (w * h)) * 100;
    let view = out.c; if (ctx.opts.view === 'side') { const k = canvasOf(w * 2 + 16, h); k.g.fillStyle = '#888'; k.g.fillRect(0, 0, k.c.width, h); k.g.drawImage(a, 0, 0); k.g.drawImage(b, w + 16, 0); view = k.c; }
    return [stats([['Different pixels', `${pct < 0.01 && diff ? '<0.01' : Number(pct.toFixed(2))}%`], ['Changed pixels', num(diff)], ['Biggest change', `${Math.round((maxd / 255) * 100)}%`], ['PSNR', Number.isFinite(psnr) ? `${psnr.toFixed(1)} dB` : 'identical'], ['Sizes', a.width === b.width && a.height === b.height ? `same (${w}×${h})` : `${a.width}×${a.height} vs ${b.width}×${b.height}`]]),
      { t: 'image', blob: (await encode(view, 'png')).blob, name: 'image-diff.png', label: ctx.opts.view === 'side' ? `${fa.name} | ${fb.name}` : 'Differences in red (the box marks the changed area)' },
      ...(diff === 0 ? [note(tol ? 'No differences above the threshold.' : 'The images are pixel-for-pixel identical.', 'ok')] : []), ...(a.width !== b.width || a.height !== b.height ? [note('The images are different sizes; they were compared from the top-left corner.', 'warn')] : [])];
  } });

// ---------- split ----------
const splitter = fileTool(S, { id: 'image-splitter', name: 'Image Splitter', desc: 'Cut an image into a grid of tiles — for carousels, puzzle grids or printing big posters on small pages', icon: I.split, group: 'Edit', keywords: 'image splitter split grid tiles slice cut carousel instagram panorama puzzle', accept: 'image', label: 'Image',
  fields: [fNum('cols', 'Columns', 3, { min: 1, max: 20 }), fNum('rows', 'Rows', 1, { min: 1, max: 20 }), fSeg('fmt', 'Save as', [['png', 'PNG'], ['jpg', 'JPG']], 'png')],
  fn: async (ctx) => {
    const f = ctx.files[0]; const s = await decode(f.file, f.name); const C = Math.round(Number(ctx.opts.cols)), R = Math.round(Number(ctx.opts.rows)); if (!(C >= 1 && R >= 1 && C <= 20 && R <= 20)) fail('Use 1 to 20 rows and columns');
    if (C > s.width || R > s.height) fail('More tiles than pixels');
    const outs = []; const blocks: Block[] = [];
    for (let r = 0; r < R; r++) for (let c = 0; c < C; c++) {
      const x = Math.round((c * s.width) / C), y = Math.round((r * s.height) / R), w = Math.round(((c + 1) * s.width) / C) - x, h = Math.round(((r + 1) * s.height) / R) - y;
      const { blob, ext } = await encode(crop(s, x, y, w, h), ctx.opts.fmt, 92); const name = R > 1 ? `${baseName(f.name)}-r${r + 1}-c${c + 1}.${ext}` : `${baseName(f.name)}-${c + 1}.${ext}`;
      outs.push({ name, mime: blob.type, bytes: new Uint8Array(await blob.arrayBuffer()) }); if (blocks.length < 12) blocks.push({ t: 'image', blob, name, label: `${name} · ${w}×${h}`, width: w, height: h });
    }
    return [{ t: 'file', output: zipOutputs(outs, `${baseName(f.name)}-tiles.zip`), label: `${outs.length} tiles (ZIP)` }, stats([['Tiles', outs.length], ['Tile size', `≈ ${Math.round(s.width / C)} × ${Math.round(s.height / R)}`]]), ...blocks];
  } });

const meta = { ...exifViewer, id: 'image-metadata', name: 'Image Metadata', section: S, group: 'Info', keywords: 'image metadata exif viewer photo info camera gps date iptc xmp' } as LiveTool;
const removeMeta = { ...exifRemover, id: 'remove-metadata', name: 'Remove Metadata', section: S, group: 'Info', keywords: 'remove metadata strip exif gps location photo privacy clean image' } as LiveTool;

export const IMAGE_CORE: LiveTool[] = [compressor, converter, resizer, cropper, rotator, meta, removeMeta, optimizer, batchResize, batchConverter, batchCompressor, splitter, colorExtractor, paletteFromImage, dims, compare,
  viewer, rfc, flipper, batchRotate, batchCrop, ...conversions, gifToPng, toB64];
