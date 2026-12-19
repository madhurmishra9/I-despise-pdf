// Colour maths: parsing, conversions between spaces, contrast and colour-vision simulation.
import { UserError } from '../tools/common';

export type RGB = [number, number, number]; // 0–255
let probe: CanvasRenderingContext2D | null = null;

/** Parse any CSS colour (hex, rgb(), hsl(), names, oklch() where supported) into RGB + alpha. */
export function parseColor(s: string): { rgb: RGB; a: number } {
  const t = String(s ?? '').trim();
  if (!t) throw new UserError('Enter a colour');
  const hex = /^#?([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.exec(t);
  if (hex) {
    let x = hex[1]; if (x.length <= 4) x = [...x].map((c) => c + c).join('');
    return { rgb: [parseInt(x.slice(0, 2), 16), parseInt(x.slice(2, 4), 16), parseInt(x.slice(4, 6), 16)], a: x.length === 8 ? parseInt(x.slice(6), 16) / 255 : 1 };
  }
  probe ??= document.createElement('canvas').getContext('2d');
  const g = probe!;
  g.fillStyle = '#010203'; g.fillStyle = t; const a1 = g.fillStyle;
  g.fillStyle = '#030201'; g.fillStyle = t; const a2 = g.fillStyle;
  if (a1 !== a2 && a1 === '#010203') throw new UserError(`“${t}” isn’t a colour. Try #3366ff, rgb(51 102 255), hsl(220 100% 60%) or a name like teal`);
  const v = String(a1);
  if (v.startsWith('#')) return parseColor(v);
  const m = /rgba?\(([^)]+)\)/.exec(v);
  if (!m) throw new UserError(`Couldn’t read “${t}”`);
  const p = m[1].split(/[\s,/]+/).filter(Boolean).map(Number);
  return { rgb: [p[0], p[1], p[2]], a: p[3] ?? 1 };
}

export const toHex = ([r, g, b]: RGB) => '#' + [r, g, b].map((x) => Math.round(Math.max(0, Math.min(255, x))).toString(16).padStart(2, '0')).join('');
export function rgbToHsl([r, g, b]: RGB): [number, number, number] {
  r /= 255; g /= 255; b /= 255; const mx = Math.max(r, g, b), mn = Math.min(r, g, b); const l = (mx + mn) / 2; const d = mx - mn;
  if (!d) return [0, 0, l * 100];
  const s = d / (1 - Math.abs(2 * l - 1));
  let h = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  h = (h * 60 + 360) % 360; return [h, s * 100, l * 100];
}
export function hslToRgb(h: number, s: number, l: number): RGB {
  s /= 100; l /= 100; const k = (n: number) => (n + h / 30) % 12; const a = s * Math.min(l, 1 - l);
  const f = (n: number) => 255 * (l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1))));
  return [f(0), f(8), f(4)];
}
export function rgbToHsv([r, g, b]: RGB): [number, number, number] {
  const [h] = rgbToHsl([r, g, b]); r /= 255; g /= 255; b /= 255; const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
  return [h, mx ? ((mx - mn) / mx) * 100 : 0, mx * 100];
}
export function rgbToCmyk([r, g, b]: RGB): [number, number, number, number] {
  r /= 255; g /= 255; b /= 255; const k = 1 - Math.max(r, g, b); if (k === 1) return [0, 0, 0, 100];
  return [((1 - r - k) / (1 - k)) * 100, ((1 - g - k) / (1 - k)) * 100, ((1 - b - k) / (1 - k)) * 100, k * 100];
}
const lin = (c: number) => { c /= 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
const delin = (c: number) => 255 * (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055);
export const toLinear = (rgb: RGB) => rgb.map(lin) as RGB;
export const fromLinear = (l: [number, number, number]) => l.map(delin) as RGB;
export function luminance(rgb: RGB) { const [r, g, b] = toLinear(rgb); return 0.2126 * r + 0.7152 * g + 0.0722 * b; }
export function contrastRatio(a: RGB, b: RGB) { const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); }
export function rgbToOklab(rgb: RGB): [number, number, number] {
  const [r, g, b] = toLinear(rgb);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b), m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b), s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s];
}
export function oklabToRgb([L, a, b]: [number, number, number]): RGB {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3, m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3, s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return fromLinear([4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s, -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s]);
}
export function rgbToOklch(rgb: RGB): [number, number, number] { const [L, a, b] = rgbToOklab(rgb); return [L, Math.hypot(a, b), ((Math.atan2(b, a) * 180) / Math.PI + 360) % 360]; }
export function oklchToRgb(L: number, C: number, H: number): RGB { const h = (H * Math.PI) / 180; return oklabToRgb([L, C * Math.cos(h), C * Math.sin(h)]); }
/** OKLCH → sRGB, reducing chroma until the colour fits the gamut. */
export function oklchFit(L: number, C: number, H: number): RGB {
  let c = C; for (let i = 0; i < 40; i++) { const rgb = oklchToRgb(L, c, H); if (rgb.every((x) => x >= -0.5 && x <= 255.5)) return rgb.map((x) => Math.max(0, Math.min(255, x))) as RGB; c *= 0.93; }
  return oklchToRgb(L, 0, H).map((x) => Math.max(0, Math.min(255, x))) as RGB;
}
export function rgbToLab(rgb: RGB): [number, number, number] {
  const [r, g, b] = toLinear(rgb);
  const X = (0.4124564 * r + 0.3575761 * g + 0.1804375 * b) / 0.95047, Y = 0.2126729 * r + 0.7151522 * g + 0.072175 * b, Z = (0.0193339 * r + 0.119192 * g + 0.9503041 * b) / 1.08883;
  const f = (t: number) => (t > 216 / 24389 ? Math.cbrt(t) : (24389 / 27 * t + 16) / 116);
  return [116 * f(Y) - 16, 500 * (f(X) - f(Y)), 200 * (f(Y) - f(Z))];
}
export const fmtRgb = (c: RGB) => `rgb(${c.map((x) => Math.round(x)).join(', ')})`;
export const fmtHsl = (c: RGB) => { const [h, s, l] = rgbToHsl(c); return `hsl(${Math.round(h)}, ${Math.round(s)}%, ${Math.round(l)}%)`; };
export const fmtOklch = (c: RGB) => { const [L, C, H] = rgbToOklch(c); return `oklch(${(L * 100).toFixed(1)}% ${C.toFixed(3)} ${C < 0.002 ? 0 : H.toFixed(1)})`; };

// Colour vision deficiency (Machado, Oliveira & Fernandes 2009, severity 1.0), applied in linear RGB.
export const CVD: Record<string, { name: string; m: number[] | null }> = {
  protanopia: { name: 'Protanopia (no red cones)', m: [0.152286, 1.052583, -0.204868, 0.114503, 0.786281, 0.099216, -0.003882, -0.048116, 1.051998] },
  deuteranopia: { name: 'Deuteranopia (no green cones)', m: [0.367322, 0.860646, -0.227968, 0.280085, 0.672501, 0.047413, -0.01182, 0.04294, 0.968881] },
  tritanopia: { name: 'Tritanopia (no blue cones)', m: [1.255528, -0.076749, -0.178779, -0.078411, 0.930809, 0.147602, 0.004733, 0.691367, 0.3039] },
  achromatopsia: { name: 'Achromatopsia (no colour)', m: null },
};
const LUT = new Float32Array(256).map((_, i) => lin(i));
export function simulateCvd(data: Uint8ClampedArray, kind: string) {
  const m = CVD[kind].m; const out = new Uint8ClampedArray(data.length);
  for (let i = 0; i < data.length; i += 4) {
    const r = LUT[data[i]], g = LUT[data[i + 1]], b = LUT[data[i + 2]];
    if (!m) { const y = delin(0.2126 * r + 0.7152 * g + 0.0722 * b); out[i] = out[i + 1] = out[i + 2] = y; }
    else { out[i] = delin(m[0] * r + m[1] * g + m[2] * b); out[i + 1] = delin(m[3] * r + m[4] * g + m[5] * b); out[i + 2] = delin(m[6] * r + m[7] * g + m[8] * b); }
    out[i + 3] = data[i + 3];
  }
  return out;
}
