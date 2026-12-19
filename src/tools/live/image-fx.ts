// Image tools, part 2: filters and effects. Colour filters follow the CSS Filter Effects
// formulas exactly, so results match `filter:` in a browser.
import { CVD, hslToRgb, parseColor, rgbToHsl, simulateCvd } from '../../lib/color';
import { boxBlur, canvasOf, convolve, data, draw, fromData, lum, mapRgb, type Src } from '../../lib/img';
import { I } from '../icons';
import type { Field } from '../types';
import { fChk, fColor, fNum, fRange, fSel, fSeg, note } from './kit';
import { imgTool, type ImgCtx } from './image-core';

type Opts = Record<string, any>;
type M3 = number[];
const clamp = (v: number) => (v < 0 ? 0 : v > 255 ? 255 : v);

// ---------- CSS filter matrices (Filter Effects Module, sRGB) ----------
export const saturateM = (s: number): M3 => [0.213 + 0.787 * s, 0.715 - 0.715 * s, 0.072 - 0.072 * s, 0.213 - 0.213 * s, 0.715 + 0.285 * s, 0.072 - 0.072 * s, 0.213 - 0.213 * s, 0.715 - 0.715 * s, 0.072 + 0.928 * s];
export const hueM = (deg: number): M3 => { const a = (deg * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a); return [0.213 + c * 0.787 - s * 0.213, 0.715 - c * 0.715 - s * 0.715, 0.072 - c * 0.072 + s * 0.928, 0.213 - c * 0.213 + s * 0.143, 0.715 + c * 0.285 + s * 0.14, 0.072 - c * 0.072 - s * 0.283, 0.213 - c * 0.213 - s * 0.787, 0.715 - c * 0.715 + s * 0.715, 0.072 + c * 0.928 + s * 0.072]; };
export const sepiaM = (a: number): M3 => { const k = 1 - a; return [0.393 + 0.607 * k, 0.769 - 0.769 * k, 0.189 - 0.189 * k, 0.349 - 0.349 * k, 0.686 + 0.314 * k, 0.168 - 0.168 * k, 0.272 - 0.272 * k, 0.534 - 0.534 * k, 0.131 + 0.869 * k]; };
export const grayM = (a: number): M3 => { const k = 1 - a; return [0.2126 + 0.7874 * k, 0.7152 - 0.7152 * k, 0.0722 - 0.0722 * k, 0.2126 - 0.2126 * k, 0.7152 + 0.2848 * k, 0.0722 - 0.0722 * k, 0.2126 - 0.2126 * k, 0.7152 - 0.7152 * k, 0.0722 + 0.9278 * k]; };
export const matrix = (d: ImageData, m: M3) => mapRgb(d, (r, g, b) => [m[0] * r + m[1] * g + m[2] * b, m[3] * r + m[4] * g + m[5] * b, m[6] * r + m[7] * g + m[8] * b]);
export const linear = (d: ImageData, slope: number, icept = 0) => mapRgb(d, (r, g, b) => [r * slope + icept, g * slope + icept, b * slope + icept]);
const contrast = (d: ImageData, c: number) => linear(d, c, 127.5 - 127.5 * c);
const temperature = (d: ImageData, t: number) => mapRgb(d, (r, g, b) => [r + t * 0.6, g + t * 0.1, b - t * 0.6]);
const gammaFn = (d: ImageData, g: number) => { const lut = new Uint8ClampedArray(256).map((_, i) => Math.round(255 * (i / 255) ** (1 / g))); return mapRgb(d, (r, gg, b) => [lut[r], lut[gg], lut[b]]); };
function vibrance(d: ImageData, v: number) { return mapRgb(d, (r, g, b) => { const mx = Math.max(r, g, b), avg = (r + g + b) / 3; const amt = ((Math.abs(mx - avg) * 2) / 255) * -v; return [r + (mx - r) * amt, g + (mx - g) * amt, b + (mx - b) * amt]; }); }
export function vignetteFx(d: ImageData, strength: number, size: number, color = '#000000') {
  const { width: w, height: h } = d; const [cr, cg, cb] = parseColor(color).rgb; const p = d.data; const inner = Math.max(0, Math.min(0.99, size));
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const dx = (x - w / 2) / (w / 2), dy = (y - h / 2) / (h / 2); const dist = Math.min(1, Math.sqrt(dx * dx + dy * dy) / Math.SQRT2);
    const t = dist <= inner ? 0 : ((dist - inner) / (1 - inner)) ** 2 * (3 - 2 * ((dist - inner) / (1 - inner))) * strength; if (!t) continue;
    const i = (y * w + x) * 4; p[i] += (cr - p[i]) * t; p[i + 1] += (cg - p[i + 1]) * t; p[i + 2] += (cb - p[i + 2]) * t;
  }
  return d;
}
let seed = 1; const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
export function grain(d: ImageData, amount: number, size = 1, mono = true, s = 7) {
  seed = s; const { width: w, height: h } = d; const p = d.data; const sz = Math.max(1, Math.round(size)); const cw = Math.ceil(w / sz);
  const noise = new Float32Array(cw * Math.ceil(h / sz) * 3).map(() => (rnd() + rnd() + rnd() - 1.5) * amount * 1.4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const n = ((((y / sz) | 0) * cw + ((x / sz) | 0)) * 3); const i = (y * w + x) * 4; p[i] += noise[n]; p[i + 1] += mono ? noise[n] : noise[n + 1]; p[i + 2] += mono ? noise[n] : noise[n + 2]; }
  return d;
}
export function unsharp(d: ImageData, amount: number, radius: number, threshold = 0) {
  const b = boxBlur(new ImageData(new Uint8ClampedArray(d.data), d.width, d.height), radius).data; const p = d.data;
  for (let i = 0; i < p.length; i += 4) for (let c = 0; c < 3; c++) { const diff = p[i + c] - b[i + c]; if (Math.abs(diff) >= threshold) p[i + c] = clamp(p[i + c] + diff * amount); }
  return d;
}
export function pixelateFx(d: ImageData, block: number, rect?: [number, number, number, number]) {
  const { width: w, height: h } = d; const p = d.data; const B = Math.max(1, Math.round(block)); const [rx, ry, rw, rh] = rect ?? [0, 0, w, h];
  for (let by = ry; by < ry + rh; by += B) for (let bx = rx; bx < rx + rw; bx += B) {
    const ex = Math.min(rx + rw, bx + B, w), ey = Math.min(ry + rh, by + B, h); let r = 0, g = 0, b = 0, a = 0, n = 0;
    for (let y = by; y < ey; y++) for (let x = bx; x < ex; x++) { const i = (y * w + x) * 4; r += p[i]; g += p[i + 1]; b += p[i + 2]; a += p[i + 3]; n++; }
    if (!n) continue; for (let y = by; y < ey; y++) for (let x = bx; x < ex; x++) { const i = (y * w + x) * 4; p[i] = r / n; p[i + 1] = g / n; p[i + 2] = b / n; p[i + 3] = a / n; }
  }
  return d;
}
export function otsu(d: ImageData) {
  const hist = new Array(256).fill(0); const p = d.data; let n = 0; for (let i = 0; i < p.length; i += 4) { hist[Math.round(lum(p[i], p[i + 1], p[i + 2]))]++; n++; }
  // Returns the first brightness of the light class. When the best split is a plateau (a gap
  // in the histogram, as with clean scans), the middle of the gap is used, not its dark edge.
  let sum = 0; for (let t = 0; t < 256; t++) sum += t * hist[t]; let sumB = 0, wB = 0, best = -1, lo = 127, hi = 127;
  for (let t = 0; t < 256; t++) { wB += hist[t]; if (!wB) continue; const wF = n - wB; if (!wF) break; sumB += t * hist[t]; const mB = sumB / wB, mF = (sum - sumB) / wF; const v = wB * wF * (mB - mF) ** 2; if (v > best * (1 + 1e-9)) { best = v; lo = hi = t; } else if (v >= best * (1 - 1e-9)) hi = t; }
  return Math.round((lo + hi) / 2) + 1;
}
const sobel = (d: ImageData) => {
  const { width: w, height: h } = d; const g = new Float32Array(w * h); const p = d.data; for (let i = 0; i < w * h; i++) g[i] = lum(p[i * 4], p[i * 4 + 1], p[i * 4 + 2]);
  const at = (x: number, y: number) => g[Math.min(h - 1, Math.max(0, y)) * w + Math.min(w - 1, Math.max(0, x))]; const out = new Float32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const gx = -at(x - 1, y - 1) - 2 * at(x - 1, y) - at(x - 1, y + 1) + at(x + 1, y - 1) + 2 * at(x + 1, y) + at(x + 1, y + 1); const gy = -at(x - 1, y - 1) - 2 * at(x, y - 1) - at(x + 1, y - 1) + at(x - 1, y + 1) + 2 * at(x, y + 1) + at(x + 1, y + 1); out[y * w + x] = Math.min(255, Math.hypot(gx, gy) / 4); }
  return out;
};

// ---------- the CSS-style adjustment pipeline ----------
export interface Adjust { brightness: number; contrast: number; saturate: number; hue: number; sepia: number; grayscale: number; invert: number; blur: number; warmth: number; vibrance: number; gamma: number; vignette: number; grain: number; sharpen: number }
export const NEUTRAL: Adjust = { brightness: 100, contrast: 100, saturate: 100, hue: 0, sepia: 0, grayscale: 0, invert: 0, blur: 0, warmth: 0, vibrance: 0, gamma: 1, vignette: 0, grain: 0, sharpen: 0 };
export function applyAdjust(src: Src, a: Adjust): HTMLCanvasElement {
  let d = data(draw(src).c);
  if (a.brightness !== 100) linear(d, a.brightness / 100);
  if (a.contrast !== 100) contrast(d, a.contrast / 100);
  if (a.saturate !== 100) matrix(d, saturateM(a.saturate / 100));
  if (a.hue) matrix(d, hueM(a.hue));
  if (a.sepia) matrix(d, sepiaM(a.sepia / 100));
  if (a.grayscale) matrix(d, grayM(a.grayscale / 100));
  if (a.invert) { const k = a.invert / 100; mapRgb(d, (r, g, b) => [r + (255 - 2 * r) * k, g + (255 - 2 * g) * k, b + (255 - 2 * b) * k]); }
  if (a.warmth) temperature(d, a.warmth / 4);
  if (a.vibrance) vibrance(d, a.vibrance / 100);
  if (a.gamma !== 1) gammaFn(d, a.gamma);
  if (a.blur) d = boxBlur(d, (a.blur / 100) * Math.max(d.width, d.height) * 0.02);
  if (a.sharpen) unsharp(d, a.sharpen / 50, Math.max(1, Math.round(Math.max(d.width, d.height) / 800)));
  if (a.vignette) vignetteFx(d, a.vignette / 100, 0.45);
  if (a.grain) grain(d, a.grain * 0.6, Math.max(1, Math.round(Math.max(d.width, d.height) / 1500)));
  return fromData(d);
}
export const cssFilter = (a: Adjust) => [a.brightness !== 100 && `brightness(${a.brightness}%)`, a.contrast !== 100 && `contrast(${a.contrast}%)`, a.saturate !== 100 && `saturate(${a.saturate}%)`, a.hue && `hue-rotate(${a.hue}deg)`, a.sepia && `sepia(${a.sepia}%)`, a.grayscale && `grayscale(${a.grayscale}%)`, a.invert && `invert(${a.invert}%)`].filter(Boolean).join(' ') || 'none';
export const adjustFields = (): Field[] => [fRange('brightness', 'Brightness', 100, 0, 200, 1, (v) => `${v}%`), fRange('contrast', 'Contrast', 100, 0, 200, 1, (v) => `${v}%`), fRange('saturate', 'Saturation', 100, 0, 300, 1, (v) => `${v}%`), fRange('hue', 'Hue', 0, -180, 180, 1, (v) => `${v}°`),
  fRange('warmth', 'Warmth', 0, -100, 100, 1), fRange('vibrance', 'Vibrance', 0, -100, 100, 1), fRange('gamma', 'Gamma', 1, 0.2, 3, 0.05), fRange('sepia', 'Sepia', 0, 0, 100, 1, (v) => `${v}%`), fRange('grayscale', 'Grayscale', 0, 0, 100, 1, (v) => `${v}%`), fRange('invert', 'Invert', 0, 0, 100, 1, (v) => `${v}%`),
  fRange('blur', 'Blur', 0, 0, 100, 1), fRange('sharpen', 'Sharpen', 0, 0, 100, 1), fRange('vignette', 'Vignette', 0, 0, 100, 1), fRange('grain', 'Film grain', 0, 0, 100, 1)];
export const adjustOf = (o: Opts): Adjust => Object.fromEntries(Object.keys(NEUTRAL).map((k) => [k, Number(o[k] ?? (NEUTRAL as any)[k])])) as unknown as Adjust;

const filters = imgTool({ id: 'image-filters', name: 'Image Filters', desc: 'Brightness, contrast, saturation, hue, warmth, blur, sharpen and more — with the matching CSS filter to copy', icon: I.sliders, group: 'Filters & effects', keywords: 'image filters adjust brightness contrast saturation hue warmth photo edit css filter', suffix: 'filtered', fields: adjustFields(),
  op: (s, { o }) => applyAdjust(s, adjustOf(o)), extra: (_c, _s, { o }) => [{ t: 'text', value: `filter: ${cssFilter(adjustOf(o))};`, label: 'CSS (brightness to invert only)', mono: true, rows: 2 }] });

export const LOOKS: Record<string, { name: string; a: Partial<Adjust> }> = {
  vivid: { name: 'Vivid', a: { contrast: 115, saturate: 140, vibrance: 20 } }, warm: { name: 'Warm', a: { warmth: 45, saturate: 110, brightness: 103 } }, cool: { name: 'Cool', a: { warmth: -45, saturate: 95, contrast: 105 } },
  vintage: { name: 'Vintage', a: { sepia: 35, contrast: 110, brightness: 105, saturate: 85, vignette: 45, grain: 15 } }, faded: { name: 'Faded film', a: { contrast: 80, brightness: 110, saturate: 70, gamma: 1.15, grain: 10 } },
  noir: { name: 'Noir', a: { grayscale: 100, contrast: 145, brightness: 95, vignette: 55 } }, dramatic: { name: 'Dramatic', a: { contrast: 140, saturate: 80, brightness: 92, vignette: 40, sharpen: 25 } },
  dreamy: { name: 'Dreamy', a: { brightness: 110, contrast: 90, blur: 8, saturate: 115, warmth: 15 } }, sunset: { name: 'Golden hour', a: { warmth: 70, hue: -8, saturate: 120, contrast: 105 } }, mono: { name: 'Soft mono', a: { grayscale: 100, contrast: 90, brightness: 105 } },
};
const effects = imgTool({ id: 'image-effects', name: 'Image Effects', desc: 'One-tap looks — vivid, vintage, noir, golden hour, faded film and more — with a strength slider', icon: I.wand, group: 'Filters & effects', keywords: 'image effects photo looks presets vintage noir vivid instagram filters retro', suffix: 'effect',
  fields: [fSel('look', 'Look', Object.entries(LOOKS).map(([k, v]) => [k, v.name]), 'vintage'), fRange('amount', 'Strength', 100, 0, 100, 1, (v) => `${v}%`)],
  op: (s, { o }) => { const look = LOOKS[o.look] ?? LOOKS.vintage; const k = (Number(o.amount) ?? 100) / 100; const a = { ...NEUTRAL }; for (const [key, v] of Object.entries(look.a)) (a as any)[key] = (NEUTRAL as any)[key] + ((v as number) - (NEUTRAL as any)[key]) * k; return applyAdjust(s, a); } });

// ---------- single-purpose filters ----------
type PxFn = (d: ImageData, o: Opts, x: ImgCtx) => ImageData | void;
function fx(id: string, name: string, desc: string, icon: string, keywords: string, suffix: string, fields: Field[], fn: PxFn, extra?: Parameters<typeof imgTool>[0]['extra']) {
  return imgTool({ id, name, desc, icon, group: 'Filters & effects', keywords, suffix, fields, op: (s, x) => { const d = data(draw(s).c); return fromData(fn(d, x.o, x) ?? d); }, extra });
}
const grayscale = fx('grayscale-image', 'Grayscale Image', 'Turn a photo black and white — by luminance, average, or a single colour channel', I.grayscale, 'grayscale black and white image photo desaturate monochrome greyscale', 'grayscale',
  [fSel('method', 'Method', [['luminance', 'Luminance (natural)'], ['average', 'Average of R, G, B'], ['red', 'Red channel (bright skies dark)'], ['green', 'Green channel'], ['blue', 'Blue channel']], 'luminance'), fRange('amount', 'Amount', 100, 0, 100, 1, (v) => `${v}%`)],
  (d, o) => { const k = Number(o.amount) / 100; if (o.method === 'luminance') return matrix(d, grayM(k)); mapRgb(d, (r, g, b) => { const y = o.method === 'average' ? (r + g + b) / 3 : o.method === 'red' ? r : o.method === 'green' ? g : b; return [r + (y - r) * k, g + (y - g) * k, b + (y - b) * k]; }); });
const sepia = fx('sepia-filter', 'Sepia Filter', 'Give a photo a warm, old-photograph sepia tone', I.image, 'sepia filter old photo vintage brown tone antique', 'sepia', [fRange('amount', 'Amount', 100, 0, 100, 1, (v) => `${v}%`)], (d, o) => { matrix(d, sepiaM(Number(o.amount) / 100)); });
const invert = fx('invert-colors', 'Invert Colors', 'Make a negative: every colour flipped to its opposite (transparency kept)', I.invert, 'invert colors negative image photo opposite reverse colours', 'inverted', [fRange('amount', 'Amount', 100, 0, 100, 1, (v) => `${v}%`)], (d, o) => { const k = Number(o.amount) / 100; mapRgb(d, (r, g, b) => [r + (255 - 2 * r) * k, g + (255 - 2 * g) * k, b + (255 - 2 * b) * k]); });
const duotone = fx('duotone-effect', 'Duotone Effect', 'Map the shadows and highlights to two colours — the bold poster look', I.palette, 'duotone effect two color poster spotify gradient map photo', 'duotone',
  [fColor('dark', 'Shadows', '#1e1b4b'), fColor('light', 'Highlights', '#f472b6'), fRange('contrast', 'Contrast', 100, 50, 200, 1, (v) => `${v}%`)],
  (d, o) => { const a = parseColor(o.dark).rgb, b = parseColor(o.light).rgb; const c = Number(o.contrast) / 100; mapRgb(d, (r, g, bb) => { const t = Math.max(0, Math.min(1, ((lum(r, g, bb) / 255 - 0.5) * c + 0.5))); return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]; }); });
const posterize = fx('posterize-image', 'Posterize Image', 'Reduce each colour channel to a few levels for a flat, screen-print look', I.layout, 'posterize image levels flat poster pop art reduce colors', 'posterized', [fNum('levels', 'Levels per channel', 4, { min: 2, max: 32 })],
  (d, o) => { const n = Math.max(2, Math.min(32, Math.round(Number(o.levels)))); const lut = new Uint8ClampedArray(256).map((_, i) => Math.round((Math.round((i / 255) * (n - 1)) * 255) / (n - 1))); mapRgb(d, (r, g, b) => [lut[r], lut[g], lut[b]]); });
const threshold = fx('black-and-white-threshold', 'Black & White Threshold', 'Pure black and white, split at a brightness you choose (or found automatically) — great for scans', I.half, 'black and white threshold binarize scan document 1-bit otsu', 'bw',
  [fSeg('auto', 'Threshold', [['auto', 'Automatic'], ['manual', 'Manual']], 'auto'), { ...fRange('t', 'Split at', 128, 1, 254, 1), showIf: (o: Opts) => o.auto === 'manual' } as Field, fChk('inv', 'Swap black and white', false)],
  (d, o, x) => { const t = o.auto === 'auto' ? otsu(d) : Number(o.t); (x as any).t = t; mapRgb(d, (r, g, b) => { const v = (lum(r, g, b) >= t) !== !!o.inv ? 255 : 0; return [v, v, v]; }); },
  (_c, _s, x) => [note(`Split at brightness ${(x as any).t} of 255.`)]);
const emboss = fx('emboss-effect', 'Emboss Effect', 'Make an image look pressed into metal or paper', I.stack, 'emboss effect relief 3d raised image stamp', 'embossed', [fRange('strength', 'Strength', 100, 10, 300, 5, (v) => `${v}%`), fChk('gray', 'Grey (classic)', true)],
  (d, o) => { const s = Number(o.strength) / 100; if (o.gray) { matrix(d, grayM(1)); return convolve(d, [-2 * s, -s, 0, -s, 0, s, 0, s, 2 * s], { divisor: 1, offset: 128 }); } return convolve(d, [-2 * s, -s, 0, -s, 1, s, 0, s, 2 * s], { divisor: 1 }); });
const edges = fx('edge-detection', 'Edge Detection', 'Find the outlines in an image (Sobel) — as light lines on black or a drawing on white', I.scan, 'edge detection sobel outline lines contour image filter', 'edges', [fSeg('style', 'Style', [['dark', 'Light on black'], ['light', 'Dark on white']], 'light'), fRange('boost', 'Boost', 200, 50, 600, 10, (v) => `${v}%`)],
  (d, o) => { const e = sobel(d); const k = Number(o.boost) / 100; for (let i = 0; i < e.length; i++) { const v = Math.min(255, e[i] * k); const y = o.style === 'light' ? 255 - v : v; d.data[i * 4] = d.data[i * 4 + 1] = d.data[i * 4 + 2] = y; } });
const sketch = fx('photo-to-pencil-sketch', 'Photo to Pencil Sketch', 'Turn a photo into a pencil drawing (colour-dodge sketch), in grey or with a hint of the original colours', I.pen, 'photo to pencil sketch drawing line art cartoon convert image', 'sketch',
  [fRange('soft', 'Line softness', 40, 5, 100, 1), fRange('dark', 'Darkness', 50, 0, 100, 1), fChk('color', 'Keep some colour', false)],
  (d, o) => {
    const { width: w, height: h } = d; const g = new Uint8ClampedArray(w * h); for (let i = 0; i < w * h; i++) g[i] = lum(d.data[i * 4], d.data[i * 4 + 1], d.data[i * 4 + 2]);
    const inv = new ImageData(w, h); for (let i = 0; i < w * h; i++) { inv.data[i * 4] = inv.data[i * 4 + 1] = inv.data[i * 4 + 2] = 255 - g[i]; inv.data[i * 4 + 3] = 255; }
    const b = boxBlur(inv, Math.max(1, (Number(o.soft) / 100) * Math.max(w, h) * 0.012)).data; const dark = 1 + (Number(o.dark) / 100) * 2;
    for (let i = 0; i < w * h; i++) { const dodge = b[i * 4] >= 255 ? 255 : Math.min(255, (g[i] * 255) / (255 - b[i * 4])); const v = 255 * (dodge / 255) ** dark; const p = i * 4;
      if (o.color) { d.data[p] = (d.data[p] * 0.35 + 255 * 0.65) * (v / 255); d.data[p + 1] = (d.data[p + 1] * 0.35 + 255 * 0.65) * (v / 255); d.data[p + 2] = (d.data[p + 2] * 0.35 + 255 * 0.65) * (v / 255); } else d.data[p] = d.data[p + 1] = d.data[p + 2] = v; }
  });
const halftone = imgTool({ id: 'halftone-generator', name: 'Halftone Generator', desc: 'Recreate an image with printed-style dots that grow in the dark areas', icon: I.circle, group: 'Filters & effects', keywords: 'halftone generator dots comic pop art print newspaper effect', suffix: 'halftone',
  fields: [fNum('cell', 'Dot spacing (px)', 10, { min: 3, max: 100 }), fRange('angle', 'Angle', 45, 0, 90, 1, (v) => `${v}°`), fSeg('mode', 'Dots', [['mono', 'One colour'], ['color', 'Image colours']], 'mono'), fColor('ink', 'Dot colour', '#111111'), fColor('paper', 'Paper', '#ffffff')],
  op: (s, { o }) => {
    const src = data(draw(s).c); const { width: w, height: h } = src; const k = canvasOf(w, h); k.g.fillStyle = o.paper; k.g.fillRect(0, 0, w, h);
    const cell = Math.max(3, Number(o.cell)); const a = (Number(o.angle) * Math.PI) / 180, ca = Math.cos(a), sa = Math.sin(a); const R = Math.hypot(w, h);
    for (let v = -R; v < R; v += cell) for (let u = -R; u < R; u += cell) {
      const x = w / 2 + u * ca - v * sa, y = h / 2 + u * sa + v * ca; if (x < -cell || y < -cell || x > w + cell || y > h + cell) continue;
      const xi = Math.min(w - 1, Math.max(0, Math.round(x))), yi = Math.min(h - 1, Math.max(0, Math.round(y))); const i = (yi * w + xi) * 4; if (src.data[i + 3] < 10) continue;
      const l = lum(src.data[i], src.data[i + 1], src.data[i + 2]) / 255; const r = (cell / 2) * Math.SQRT2 * Math.sqrt(1 - l); if (r < 0.3) continue;
      k.g.fillStyle = o.mode === 'color' ? `rgb(${src.data[i]},${src.data[i + 1]},${src.data[i + 2]})` : o.ink; k.g.beginPath(); k.g.arc(x, y, r, 0, Math.PI * 2); k.g.fill();
    }
    return k.c;
  } });
const pxFields = (def = 16): Field[] => [fNum('block', 'Block size (px)', def, { min: 2, max: 500 })];
const pixelateImage = fx('pixelate-image', 'Pixelate Image', 'Turn an image into big square pixels — retro 8-bit, or to make details unreadable', I.layout, 'pixelate image pixel art 8 bit mosaic blocky censor', 'pixelated', pxFields(), (d, o) => { pixelateFx(d, Number(o.block)); });
const pixelate = fx('pixelate', 'Pixelate', 'Pixelate the whole picture or just one area — such as a face, a plate or a name', I.layout, 'pixelate area region face censor hide mosaic blur part of image', 'pixelated',
  [...pxFields(20), fSeg('area', 'Area', [['all', 'Whole image'], ['box', 'Part of it']], 'box'), ...(['bx', 'by', 'bw', 'bh'] as const).map((k, i) => ({ ...fRange(k, ['Left', 'Top', 'Width', 'Height'][i], [30, 30, 40, 40][i], 0, 100, 1, (v) => `${v}%`), showIf: (o: Opts) => o.area === 'box' }) as Field)],
  (d, o) => { const r: [number, number, number, number] | undefined = o.area === 'box' ? [Math.round((d.width * o.bx) / 100), Math.round((d.height * o.by) / 100), Math.max(1, Math.round((d.width * o.bw) / 100)), Math.max(1, Math.round((d.height * o.bh) / 100))] : undefined; pixelateFx(d, Number(o.block), r); });
const colorize = fx('colorize-image', 'Colorize Image', 'Tint an image with one colour, keeping its light and shade — like a coloured photo filter', I.palette, 'colorize image tint monochrome color overlay hue photo', 'colorized',
  [fColor('color', 'Colour', '#0ea5e9'), fRange('amount', 'Amount', 100, 0, 100, 1, (v) => `${v}%`)],
  (d, o) => { const [h, s] = rgbToHsl(parseColor(o.color).rgb); const k = Number(o.amount) / 100; mapRgb(d, (r, g, b) => { const l = rgbToHsl([r, g, b])[2]; const [nr, ng, nb] = hslToRgb(h, s, l); return [r + (nr - r) * k, g + (ng - g) * k, b + (nb - b) * k]; }); });
const vignette = fx('vignette', 'Vignette', 'Darken (or lighten) the edges to draw the eye to the middle', I.circle, 'vignette effect dark edges photo focus fade corners', 'vignette',
  [fRange('strength', 'Strength', 60, 0, 100, 1, (v) => `${v}%`), fRange('size', 'Clear middle', 40, 0, 95, 1, (v) => `${v}%`), fColor('color', 'Colour', '#000000')], (d, o) => { vignetteFx(d, Number(o.strength) / 100, Number(o.size) / 100, o.color); });
const filmGrain = fx('film-grain', 'Film Grain', 'Add realistic film grain — fine or coarse, in black-and-white or colour', I.sparkles, 'film grain noise texture analog photo effect', 'grain',
  [fRange('amount', 'Amount', 30, 1, 100, 1), fRange('size', 'Grain size', 1, 1, 6, 1, (v) => `${v} px`), fChk('mono', 'Black-and-white grain', true)], (d, o) => { grain(d, Number(o.amount) * 0.6, Number(o.size), !!o.mono); });
const blur = fx('blur-image', 'Blur Image', 'Soften a whole image with a smooth (Gaussian-like) blur', I.circle, 'blur image photo soften gaussian background', 'blurred', [fRange('radius', 'Radius', 8, 1, 100, 1, (v) => `${v} px`)], (d, o) => boxBlur(d, Number(o.radius)));
const sharpen = fx('sharpen-image', 'Sharpen Image', 'Bring out detail with an unsharp mask — amount, radius and threshold', I.zoomIn, 'sharpen image photo unsharp mask detail crisp clarity', 'sharpened',
  [fRange('amount', 'Amount', 80, 1, 300, 1, (v) => `${v}%`), fRange('radius', 'Radius', 1, 1, 10, 1, (v) => `${v} px`), fRange('threshold', 'Threshold', 0, 0, 50, 1)], (d, o) => { unsharp(d, Number(o.amount) / 100, Number(o.radius), Number(o.threshold)); });
const gamma = fx('gamma-correction', 'Gamma Correction', 'Lighten or darken the mid-tones without clipping the shadows or highlights', I.sliders, 'gamma correction midtones brighten darken exposure levels', 'gamma',
  [fRange('gamma', 'Gamma', 1.5, 0.1, 4, 0.05, (v) => (v > 1 ? `${v} (lighter)` : v < 1 ? `${v} (darker)` : '1 (unchanged)'))], (d, o) => { gammaFn(d, Number(o.gamma)); });
const hueShift = fx('hue-shift', 'Hue Shift', 'Rotate every colour around the colour wheel', I.palette, 'hue shift rotate color change colour wheel recolor', 'hue', [fRange('deg', 'Shift', 90, -180, 180, 1, (v) => `${v}°`)], (d, o) => { matrix(d, hueM(Number(o.deg))); });
const solarize = fx('solarize', 'Solarize', 'The darkroom solarisation effect: tones brighter than a threshold are reversed', I.sparkles, 'solarize effect darkroom sabattier invert highlights psychedelic', 'solarized',
  [fRange('t', 'Threshold', 128, 0, 255, 1)], (d, o) => { const t = Number(o.t); mapRgb(d, (r, g, b) => [r > t ? 255 - r : r, g > t ? 255 - g : g, b > t ? 255 - b : b]); });

const cvd = imgTool({ id: 'color-blindness-check-image', name: 'Color Blindness Check (Image)', desc: 'See your image the way people with colour-vision deficiency do — check charts, maps and designs', icon: I.eye, group: 'Filters & effects', keywords: 'color blindness check image simulator protanopia deuteranopia tritanopia accessibility daltonism', suffix: 'cvd', fmt: 'png',
  fields: [fSel('kind', 'Show', [['all', 'All four, side by side'], ...Object.entries(CVD).map(([k, v]) => [k, v.name] as [string, string])], 'all')],
  op: async (s, { o }) => {
    const base = draw(s).c; const sc = o.kind === 'all' ? Math.min(1, 900 / Math.max(s.width, s.height)) : 1; const c = sc < 1 ? draw(base, base.width * sc, base.height * sc).c : base; const d = data(c);
    const sim = (k: string) => fromData(new ImageData(simulateCvd(d.data, k), d.width, d.height));
    if (o.kind !== 'all') return sim(o.kind);
    const pad = 12, lab = 34; const k = canvasOf(c.width * 2 + pad * 3, (c.height + lab) * 3 + pad * 2); k.g.fillStyle = '#ffffff'; k.g.fillRect(0, 0, k.c.width, k.c.height);
    const items: [string, HTMLCanvasElement][] = [['Original', c], ...Object.keys(CVD).map((x) => [CVD[x].name, sim(x)] as [string, HTMLCanvasElement])];
    k.g.font = '600 18px system-ui, sans-serif'; k.g.fillStyle = '#111';
    items.forEach(([n, im], i) => { const x = pad + (i % 2) * (c.width + pad), y = pad + Math.floor(i / 2) * (c.height + lab); k.g.fillText(n, x, y + 22); k.g.drawImage(im, x, y + lab - 6); });
    return k.c;
  }, note: 'Simulation uses the Machado (2009) model for full deficiency. Real vision varies from person to person.' });

export const IMAGE_FX = [filters, effects, grayscale, sepia, invert, duotone, posterize, threshold, emboss, edges, sketch, halftone, pixelateImage, pixelate, colorize, vignette, filmGrain, blur, sharpen, gamma, hueShift, solarize, cvd];
