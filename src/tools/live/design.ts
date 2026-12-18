// Design tools: colour, CSS generators, type and spacing, SVG, patterns and textures.
import { h } from '../../lib/dom';
import { contrastRatio, CVD, fmtHsl, fmtOklch, fmtRgb, hslToRgb, oklchFit, parseColor, rgbToCmyk, rgbToHsl, rgbToHsv, rgbToLab, rgbToOklch, simulateCvd, toHex, type RGB } from '../../lib/color';
import { I } from '../icons';
import type { Block, LiveTool, WidgetTool } from '../types';
import { fArea, fChk, fColor, fNum, fSel, fSeg, fText, fail, fileTool, formTool, need, note, num, out, rng, stats, table, textTool } from './kit';

const F = (d: Parameters<typeof formTool>[1]) => formTool('design', d);
const T = (d: Parameters<typeof textTool>[1]) => textTool('design', d);
const r2 = (n: number, d = 2) => String(Number(n.toFixed(d)));

// ---------- shared output helpers ----------
/** A preview stage: the element is styled with inline CSS only. */
function stage(child: HTMLElement, opts: { bg?: string; checker?: boolean; label?: string; height?: number } = {}): Block {
  const el = h('div', { class: `design-stage${opts.checker ? ' checker' : ''}`, style: `${opts.bg ? `background:${opts.bg};` : ''}${opts.height ? `min-height:${opts.height}px;` : ''}` }, child);
  return { t: 'node', el, label: opts.label ?? 'Preview' };
}
const box = (style: string, text = '') => h('div', { class: 'design-box', style }, text);
const css = (value: string, label = 'CSS') => out(value, { label, mono: true, name: 'style.css', mime: 'text/css' });
export function canvas(w: number, hh: number) { const c = document.createElement('canvas'); c.width = w; c.height = hh; return { c, g: c.getContext('2d')! }; }
export const toBlob = (c: HTMLCanvasElement, type = 'image/png', q?: number) => new Promise<Blob>((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('Couldn’t make the image'))), type, q));
const img = async (c: HTMLCanvasElement, name: string, label: string): Promise<Block> => ({ t: 'image', blob: await toBlob(c), name, label, width: c.width, height: c.height });
const col = (s: string) => parseColor(s).rgb;
const rgba = (c: RGB, a: number) => `rgba(${c.map((x) => Math.round(x)).join(', ')}, ${r2(a, 3)})`;
const shade = (c: RGB, dl: number) => { const [hh, s, l] = rgbToHsl(c); return toHex(hslToRgb(hh, s, Math.max(0, Math.min(100, l + dl)))); };
const SIZES: [string, string][] = [['1920x1080', 'Desktop 1920 × 1080'], ['2560x1440', 'QHD 2560 × 1440'], ['3840x2160', '4K 3840 × 2160'], ['1170x2532', 'Phone 1170 × 2532'], ['1080x1080', 'Square 1080 × 1080'], ['1200x630', 'Social card 1200 × 630'], ['800x600', 'Small 800 × 600']];
const dims = (s: string) => s.split('x').map(Number) as [number, number];

// ---------- colour ----------
export function colorRows(c: RGB, a = 1): [string, string][] {
  const [hh, s, v] = rgbToHsv(c); const [cc, m, y, k] = rgbToCmyk(c); const [L, A, B] = rgbToLab(c); const [, , l] = rgbToHsl(c);
  return [['HEX', toHex(c).toUpperCase() + (a < 1 ? Math.round(a * 255).toString(16).padStart(2, '0').toUpperCase() : '')], ['RGB', a < 1 ? rgba(c, a) : fmtRgb(c)], ['HSL', fmtHsl(c)], ['HSV / HSB', `hsv(${Math.round(hh)}, ${Math.round(s)}%, ${Math.round(v)}%)`],
    ['HWB', `hwb(${Math.round(hh)} ${Math.round((Math.min(...c) / 255) * 100)}% ${Math.round(100 - (Math.max(...c) / 255) * 100)}%)`], ['CMYK', `cmyk(${[cc, m, y, k].map((x) => Math.round(x) + '%').join(', ')})`],
    ['OKLCH', fmtOklch(c)], ['CIELAB', `lab(${r2(L, 1)}% ${r2(A, 1)} ${r2(B, 1)})`], ['Lightness (HSL)', `${Math.round(l)}%`]];
}
const colorPicker = F({ id: 'color-picker', name: 'Color Picker', desc: 'Pick or type any colour and get HEX, RGB, HSL, HSV, CMYK, OKLCH and LAB — plus tints, shades and contrast', icon: I.palette, group: 'Colour', keywords: 'color picker colour converter hex rgb hsl cmyk oklch lab eyedropper',
  fields: [fColor('pick', 'Pick', '#3366ff'), fText('text', 'Or type any CSS colour (overrides the picker)', '', { placeholder: 'tomato, rgb(10 20 30), hsl(200 50% 40%), #abc' })],
  fn: (o) => {
    const { rgb: c, a } = parseColor(String(o.text || '').trim() || o.pick);
    const sw = (x: string, t: string) => h('div', { class: 'sw-card', title: `${t} ${x}` }, h('div', { class: 'sw-chip', style: `background:${x}` }), h('div', { class: 'sw-meta' }, x.toUpperCase()));
    const tints = [90, 75, 60, 45, 30, 15].map((p) => toHex(c.map((x) => x + (255 - x) * (p / 100)) as RGB));
    const shades = [15, 30, 45, 60, 75, 90].map((p) => toHex(c.map((x) => x * (1 - p / 100)) as RGB));
    const el = h('div', { class: 'swatches' }, ...tints.map((x) => sw(x, 'Tint')), sw(toHex(c), 'Colour'), ...shades.map((x) => sw(x, 'Shade')));
    const cw = contrastRatio(c, [255, 255, 255]), cb = contrastRatio(c, [0, 0, 0]);
    const eye: Block[] = 'EyeDropper' in window ? [note('Tip: on this device you can also pick a colour from anywhere on screen with the eyedropper in the colour field.')] : [];
    return [stage(box(`background:${a < 1 ? rgba(c, a) : toHex(c)};width:100%;height:96px;border-radius:12px`), { checker: a < 1 }), table(['Format', 'Value'], colorRows(c, a)),
      { t: 'node', el, label: 'Tints and shades' }, stats([['Contrast on white', `${cw.toFixed(2)}:1`], ['Contrast on black', `${cb.toFixed(2)}:1`], ['Best text colour', cw >= cb ? 'White' : 'Black']]), ...eye];
  } });

const HARMONY: [string, string, number[]][] = [['complementary', 'Complementary', [0, 180]], ['analogous', 'Analogous', [-30, 0, 30]], ['triadic', 'Triadic', [0, 120, 240]], ['split', 'Split-complementary', [0, 150, 210]], ['tetradic', 'Tetradic (square)', [0, 90, 180, 270]], ['mono', 'Monochromatic', []], ['scale', 'Tints-to-shades scale (50–950)', []]];
const STEPS = [50, 100, 200, 300, 400, 500, 600, 700, 800, 900, 950];
const STEP_L = [0.975, 0.94, 0.88, 0.8, 0.71, 0.62, 0.53, 0.45, 0.37, 0.3, 0.22];
export function palette(base: RGB, kind: string): { name: string; hex: string }[] {
  const [L, C, H] = rgbToOklch(base);
  if (kind === 'scale') return STEPS.map((s, i) => ({ name: String(s), hex: toHex(oklchFit(STEP_L[i], C * (1 - Math.abs(STEP_L[i] - 0.6) * 0.6), H)) }));
  if (kind === 'mono') return [0.9, 0.75, L, 0.45, 0.3].map((l, i) => ({ name: ['lightest', 'light', 'base', 'dark', 'darkest'][i], hex: i === 2 ? toHex(base) : toHex(oklchFit(l, C, H)) }));
  const offs = HARMONY.find((x) => x[0] === kind)![2];
  return offs.map((d, i) => ({ name: d === 0 ? 'base' : `${d > 0 ? '+' : ''}${d}°`, hex: d === 0 ? toHex(base) : toHex(oklchFit(L, C, (H + d + 360) % 360)) })).map((x, i) => ({ ...x, name: x.name || String(i) }));
}
const paletteGen = F({ id: 'palette-generator', name: 'Palette Generator', desc: 'Harmonious palettes from one colour — complementary, triadic, analogous or a full 50–950 scale — perceptually even in OKLCH', icon: I.palette, group: 'Colour', keywords: 'palette generator color scheme harmony complementary triadic tailwind scale',
  fields: [fColor('base', 'Base colour', '#2f6fde'), fSel('kind', 'Harmony', HARMONY.map(([k, l]) => [k, l]), 'scale'), fText('name', 'Name for the CSS variables', 'brand')],
  fn: async (o) => {
    const p = palette(col(o.base), o.kind); const name = String(o.name || 'color').trim().replace(/[^\w-]+/g, '-');
    const el = h('div', { class: 'swatches' }, ...p.map((x) => h('div', { class: 'sw-card' }, h('div', { class: 'sw-chip', style: `background:${x.hex}` }), h('div', { class: 'sw-meta' }, `${x.name}\n${x.hex.toUpperCase()}`))));
    const W = 120 * p.length; const { c, g } = canvas(W, 160); p.forEach((x, i) => { g.fillStyle = x.hex; g.fillRect(i * 120, 0, 120, 160); });
    return [{ t: 'node', el, label: 'Palette' }, css(`:root {\n${p.map((x) => `  --${name}-${x.name.replace(/[^\w]+/g, '') || 'base'}: ${x.hex};`).join('\n')}\n}`), out(JSON.stringify(Object.fromEntries(p.map((x) => [x.name, x.hex])), null, 2), { label: 'JSON (Tailwind colors)', mono: true }),
      table(['Name', 'HEX', 'OKLCH', 'Text on it'], p.map((x) => { const rgb = col(x.hex); return [x.name, x.hex.toUpperCase(), fmtOklch(rgb), contrastRatio(rgb, [255, 255, 255]) >= contrastRatio(rgb, [0, 0, 0]) ? 'White' : 'Black']; })), await img(c, 'palette.png', 'Palette image')];
  } });

const contrastCheck = F({ id: 'contrast-checker', name: 'Contrast Checker', desc: 'WCAG contrast ratio of text and background, pass/fail for AA and AAA, and the nearest passing colour', icon: I.eye, group: 'Colour', keywords: 'contrast checker wcag accessibility a11y aa aaa ratio color text',
  fields: [fColor('fg', 'Text', '#767676'), fColor('bg', 'Background', '#ffffff'), fText('fgText', 'Or type the text colour', ''), fText('bgText', 'Or type the background colour', '')],
  fn: (o) => {
    const fg = parseColor(o.fgText || o.fg).rgb, bg = parseColor(o.bgText || o.bg).rgb; const r = contrastRatio(fg, bg);
    const pass = (x: number) => (r >= x ? 'Pass ✓' : 'Fail ✗');
    const rows: [string, string, string][] = [['Normal text, AA', '4.5:1', pass(4.5)], ['Normal text, AAA', '7:1', pass(7)], ['Large text (24px, or 19px bold), AA', '3:1', pass(3)], ['Large text, AAA', '4.5:1', pass(4.5)], ['Icons and UI parts, AA', '3:1', pass(3)]];
    const suggest = (target: number) => { const [L, C, H] = rgbToOklch(fg); let best: RGB | null = null, bd = 9; for (let i = 0; i <= 200; i++) { const l = i / 200; const c2 = oklchFit(l, C, H); if (contrastRatio(c2, bg) >= target && Math.abs(l - L) < bd) { bd = Math.abs(l - L); best = c2; } } return best ? toHex(best) : '—'; };
    const demo = h('div', { class: 'design-box', style: `background:${toHex(bg)};color:${toHex(fg)};padding:16px 20px;border-radius:12px;width:100%;text-align:left` }, h('div', { style: 'font-size:24px;font-weight:700' }, 'Large heading text'), h('div', { style: 'font-size:15px' }, 'Body text at a normal size, like this sentence.'));
    return [stats([['Contrast ratio', `${r2(r, 2)}:1`], ['Rating', r >= 7 ? 'AAA' : r >= 4.5 ? 'AA' : r >= 3 ? 'AA large text only' : 'Fails']]), stage(demo), table(['Use', 'Needs', 'Result'], rows),
      ...(r < 4.5 ? [note(`Nearest text colour that passes AA: ${suggest(4.5)} — or ${suggest(7)} for AAA.`, 'warn')] : r < 7 ? [note(`Nearest text colour that passes AAA: ${suggest(7)}`)] : [])];
  } });

const cvdSim = fileTool('design', { id: 'color-blindness-simulator', name: 'Color Blindness Simulator', desc: 'See an image as people with protanopia, deuteranopia, tritanopia or no colour vision would', icon: I.eye, group: 'Colour', keywords: 'color blindness simulator colorblind protanopia deuteranopia tritanopia accessibility cvd',
  accept: 'image', fields: [fSel('kind', 'Show', [['all', 'All types'], ...Object.entries(CVD).map(([k, v]) => [k, v.name] as [string, string])])],
  fn: async (ctx) => {
    const bmp = await createImageBitmap(ctx.files[0].file).catch(() => fail('Couldn’t open that image'));
    const s = Math.min(1, 1600 / Math.max(bmp.width, bmp.height)); const w = Math.round(bmp.width * s), hh = Math.round(bmp.height * s);
    const { c, g } = canvas(w, hh); g.drawImage(bmp, 0, 0, w, hh); const src = g.getImageData(0, 0, w, hh);
    const kinds = ctx.opts.kind === 'all' ? Object.keys(CVD) : [ctx.opts.kind]; const blocks: Block[] = [];
    for (const k of kinds) { const d = new ImageData(simulateCvd(src.data, k), w, hh); g.putImageData(d, 0, 0); blocks.push(await img(c, `${ctx.files[0].name.replace(/\.\w+$/, '')}-${k}.png`, CVD[k].name)); }
    return [...blocks, note('Simulation based on Machado et al. (2009) at full severity. About 1 in 12 men and 1 in 200 women have some colour vision deficiency.')];
  } });

// ---------- CSS generators ----------
const gradient = F({ id: 'gradient-generator', name: 'Gradient Generator', desc: 'Linear, radial and conic CSS gradients with any number of stops — as CSS and a PNG image', icon: I.palette, group: 'CSS generators', keywords: 'gradient generator css linear radial conic background png',
  fields: [fSeg('type', 'Type', [['linear', 'Linear'], ['radial', 'Radial'], ['conic', 'Conic']]), fNum('angle', 'Angle (degrees)', 135, { min: 0, max: 360 }), fArea('stops', 'Colour stops: one per line, “colour position%”', '#ff6b6b 0%\n#f7b733 50%\n#4ecdc4 100%'), fSel('space', 'Blend in', [['srgb', 'sRGB (classic)'], ['oklch', 'OKLCH (smoother, modern browsers)']]), fSel('size', 'Image size', SIZES, '1920x1080')],
  fn: async (o) => {
    const stops = String(o.stops).split('\n').map((l) => l.trim()).filter(Boolean).map((l, i, a) => { const m = /^(.*?)(?:\s+(-?\d+(?:\.\d+)?)%)?$/.exec(l)!; return { c: parseColor(m[1]).rgb, raw: m[1], p: m[2] !== undefined ? Number(m[2]) : (i / Math.max(1, a.length - 1)) * 100 }; });
    if (stops.length < 2) fail('Add at least two colour stops');
    const list = stops.map((s) => `${s.raw} ${r2(s.p, 1)}%`).join(', '); const sp = o.space === 'oklch' ? ' in oklch' : '';
    const a = Number(o.angle) || 0;
    const cssVal = o.type === 'linear' ? `linear-gradient(${a}deg${sp}, ${list})` : o.type === 'radial' ? `radial-gradient(circle at center${sp}, ${list})` : `conic-gradient(from ${a}deg at 50% 50%${sp}, ${list})`;
    const [W, H] = dims(o.size); const { c, g } = canvas(W, H); let gr: CanvasGradient;
    if (o.type === 'linear') { const rad = ((a - 90) * Math.PI) / 180; const len = Math.abs(W * Math.cos(rad)) + Math.abs(H * Math.sin(rad)); const dx = (Math.cos(rad) * len) / 2, dy = (Math.sin(rad) * len) / 2; gr = g.createLinearGradient(W / 2 - dx, H / 2 - dy, W / 2 + dx, H / 2 + dy); }
    else if (o.type === 'radial') gr = g.createRadialGradient(W / 2, H / 2, 0, W / 2, H / 2, Math.hypot(W, H) / 2);
    else gr = g.createConicGradient(((a - 90) * Math.PI) / 180, W / 2, H / 2);
    for (const s of stops) gr.addColorStop(Math.max(0, Math.min(1, s.p / 100)), toHex(s.c));
    g.fillStyle = gr; g.fillRect(0, 0, W, H);
    return [stage(box(`background:${cssVal};width:100%;height:180px;border-radius:12px`)), css(`background: ${stops[0].raw};\nbackground: ${cssVal};`), await img(c, 'gradient.png', `PNG ${W} × ${H}`)];
  } });

const shadow = F({ id: 'shadow-generator', name: 'Shadow Generator', desc: 'Soft, layered CSS box shadows with a live preview', icon: I.square, group: 'CSS generators', keywords: 'box shadow generator css drop shadow layered smooth elevation',
  fields: [fNum('x', 'Offset X (px)', 0), fNum('y', 'Offset Y (px)', 12), fNum('blur', 'Blur (px)', 32, { min: 0 }), fNum('spread', 'Spread (px)', -8), fColor('color', 'Colour', '#0f172a'), fNum('alpha', 'Opacity', 25, { min: 0, max: 100, suffix: '%' }), fNum('layers', 'Layers (smoother when more)', 3, { min: 1, max: 6 }), fChk('inset', 'Inset'), fColor('bg', 'Preview background', '#f1f5f9')],
  fn: (o) => {
    const n = Math.max(1, Math.min(6, o.layers | 0 || 1)); const c = col(o.color); const al = Math.max(0, Math.min(100, Number(o.alpha))) / 100;
    const layers = Array.from({ length: n }, (_, i) => { const f = n === 1 ? 1 : 2 ** (i + 1) / 2 ** n; return `${o.inset ? 'inset ' : ''}${r2(o.x * f, 1)}px ${r2(o.y * f, 1)}px ${r2(o.blur * f, 1)}px ${r2(o.spread * f, 1)}px ${rgba(c, n === 1 ? al : al / n * 1.6 > 1 ? 1 : (al / n) * 1.6)}`; });
    const v = layers.join(',\n    ');
    return [stage(box(`background:#fff;width:200px;height:140px;border-radius:16px;box-shadow:${layers.join(',')}`), { bg: o.bg, height: 240 }), css(`box-shadow: ${v};`)];
  } });

const radius = F({ id: 'border-radius', name: 'Border Radius', desc: 'Set each corner (or elliptical corners) and copy the border-radius CSS', icon: I.square, group: 'CSS generators', keywords: 'border radius generator css rounded corners shape',
  fields: [fNum('tl', 'Top left', 24, { min: 0 }), fNum('tr', 'Top right', 24, { min: 0 }), fNum('br', 'Bottom right', 24, { min: 0 }), fNum('bl', 'Bottom left', 24, { min: 0 }), fSeg('unit', 'Unit', [['px', 'px'], ['%', '%'], ['rem', 'rem']]), fText('adv', 'Or advanced value (overrides)', '', { placeholder: '30% 70% 70% 30% / 30% 30% 70% 70%' })],
  fn: (o) => {
    const v = String(o.adv || '').trim() || (() => { const a = [o.tl, o.tr, o.br, o.bl].map((x) => `${Number(x) || 0}${x ? o.unit : ''}`); return a.every((x) => x === a[0]) ? a[0] : a[1] === a[3] && a[0] === a[2] ? `${a[0]} ${a[1]}` : a.join(' '); })();
    if (/[;{}<>]/.test(v)) fail('That isn’t a border-radius value');
    return [stage(box(`background:linear-gradient(135deg,#6366f1,#ec4899);width:220px;height:160px;border-radius:${v}`), { height: 220 }), css(`border-radius: ${v};`)];
  } });

const TS_PRESETS: Record<string, string> = { none: '', neon: '0 0 4px #fff, 0 0 10px #fff, 0 0 20px #0ff, 0 0 40px #0ff, 0 0 80px #0ff', retro: '3px 3px 0 #ff6b6b, 6px 6px 0 #f7b733, 9px 9px 0 #4ecdc4', outline: '-1px -1px 0 #000, 1px -1px 0 #000, -1px 1px 0 #000, 1px 1px 0 #000', long: Array.from({ length: 12 }, (_, i) => `${i + 1}px ${i + 1}px 0 rgba(0,0,0,${r2(0.25 - i * 0.018, 3)})`).join(', '), emboss: '0 1px 0 rgba(255,255,255,.6), 0 -1px 0 rgba(0,0,0,.4)' };
const textShadow = F({ id: 'text-shadow-generator', name: 'Text Shadow Generator', desc: 'Text shadows from subtle to neon glow, retro 3D and outlines — with CSS to copy', icon: I.type, group: 'CSS generators', keywords: 'text shadow generator css neon glow outline 3d retro',
  fields: [fText('text', 'Text', 'Shadow'), fSel('preset', 'Style', [['none', 'Custom'], ['neon', 'Neon glow'], ['retro', 'Retro 3D'], ['outline', 'Outline'], ['long', 'Long shadow'], ['emboss', 'Emboss']]), fNum('x', 'Offset X', 2, { showIf: (o) => o.preset === 'none' }), fNum('y', 'Offset Y', 4, { showIf: (o) => o.preset === 'none' }), fNum('blur', 'Blur', 6, { min: 0, showIf: (o) => o.preset === 'none' }), fColor('color', 'Shadow colour', '#64748b'), fColor('fg', 'Text colour', '#1e293b'), fColor('bg', 'Background', '#f8fafc'), fNum('size', 'Font size (px)', 64, { min: 8, max: 200 })],
  fn: (o) => {
    const v = o.preset === 'none' ? `${Number(o.x) || 0}px ${Number(o.y) || 0}px ${Number(o.blur) || 0}px ${o.color}` : TS_PRESETS[o.preset];
    const fg = o.preset === 'neon' ? '#ffffff' : o.fg; const bg = o.preset === 'neon' ? '#0b1020' : o.bg;
    return [stage(h('div', { style: `font-size:${Math.min(200, Math.max(8, Number(o.size) || 64))}px;font-weight:800;color:${fg};text-shadow:${v};padding:16px;word-break:break-word` }, String(o.text || 'Shadow')), { bg, height: 200 }), css(`color: ${fg};\ntext-shadow: ${v};`)];
  } });

const PREVIEW_BG = 'linear-gradient(135deg,#ff9a9e 0%,#fad0c4 30%,#a18cd1 60%,#5ee7df 100%)';
const blobs = () => h('div', { class: 'glass-bg' }, h('span', { class: 'gb1' }), h('span', { class: 'gb2' }), h('span', { class: 'gb3' }));
const glass = F({ id: 'glassmorphism-generator', name: 'Glassmorphism Generator', desc: 'Frosted-glass cards with backdrop blur, tint and border — live over a colourful background', icon: I.square, group: 'CSS generators', keywords: 'glassmorphism generator frosted glass backdrop filter blur css',
  fields: [fNum('blur', 'Blur (px)', 16, { min: 0, max: 60 }), fNum('alpha', 'Transparency', 20, { min: 0, max: 100, suffix: '%' }), fColor('tint', 'Tint', '#ffffff'), fNum('sat', 'Saturation', 180, { min: 0, max: 300, suffix: '%' }), fNum('radius', 'Corner radius (px)', 20, { min: 0 }), fNum('border', 'Border opacity', 30, { min: 0, max: 100, suffix: '%' })],
  fn: (o) => {
    const t = col(o.tint); const a = Math.max(0, Math.min(100, Number(o.alpha))) / 100; const b = Math.max(0, Math.min(100, Number(o.border))) / 100;
    const decl = [`background: ${rgba(t, a)};`, `backdrop-filter: blur(${Number(o.blur) || 0}px) saturate(${Number(o.sat) || 100}%);`, `-webkit-backdrop-filter: blur(${Number(o.blur) || 0}px) saturate(${Number(o.sat) || 100}%);`, `border: 1px solid ${rgba(t, b)};`, `border-radius: ${Number(o.radius) || 0}px;`, 'box-shadow: 0 8px 32px rgba(31, 38, 135, 0.2);'];
    const card = h('div', { class: 'design-box', style: `${decl.join('')}width:240px;height:150px;position:relative;z-index:1;color:#111;font-weight:600` }, 'Glass card');
    const wrap = h('div', { style: 'position:relative;display:grid;place-items:center;width:100%;min-height:240px' }, blobs(), card);
    return [stage(wrap, { bg: PREVIEW_BG }), css(decl.join('\n'))];
  } });

const neu = F({ id: 'neumorphism-generator', name: 'Neumorphism Generator', desc: 'Soft-UI shapes: flat, pressed, concave or convex, from one surface colour', icon: I.square, group: 'CSS generators', keywords: 'neumorphism soft ui generator css shadow',
  fields: [fColor('color', 'Surface colour', '#e0e5ec'), fNum('size', 'Size (px)', 180, { min: 40, max: 400 }), fNum('radius', 'Radius (px)', 40, { min: 0 }), fNum('dist', 'Distance (px)', 16, { min: 1, max: 50 }), fNum('intensity', 'Intensity', 15, { min: 1, max: 40, suffix: '%' }), fNum('blur', 'Blur (px)', 32, { min: 0, max: 100 }), fSel('shape', 'Shape', [['flat', 'Flat'], ['pressed', 'Pressed (inset)'], ['concave', 'Concave'], ['convex', 'Convex']])],
  fn: (o) => {
    const c = col(o.color); const k = Number(o.intensity) || 15; const lt = shade(c, k), dk = shade(c, -k); const d = Number(o.dist) || 0, bl = Number(o.blur) || 0;
    const shadowV = o.shape === 'pressed' ? `inset ${d}px ${d}px ${bl}px ${dk}, inset -${d}px -${d}px ${bl}px ${lt}` : `${d}px ${d}px ${bl}px ${dk}, -${d}px -${d}px ${bl}px ${lt}`;
    const bgV = o.shape === 'concave' ? `linear-gradient(145deg, ${shade(c, -k / 3)}, ${shade(c, k / 3)})` : o.shape === 'convex' ? `linear-gradient(145deg, ${shade(c, k / 3)}, ${shade(c, -k / 3)})` : toHex(c);
    const decl = [`border-radius: ${Number(o.radius) || 0}px;`, `background: ${bgV};`, `box-shadow: ${shadowV};`];
    const s = Math.max(40, Math.min(400, Number(o.size) || 180));
    return [stage(box(`${decl.join('')}width:${s}px;height:${s}px`), { bg: toHex(c), height: s + 2 * d + 80 }), css(decl.join('\n'))];
  } });

const brutal = F({ id: 'neo-brutalism-generator', name: 'Neo-Brutalism Generator', desc: 'Bold neo-brutalist cards and buttons: thick borders, hard offset shadows, loud colours', icon: I.square, group: 'CSS generators', keywords: 'neo brutalism neubrutalism generator css hard shadow border',
  fields: [fColor('bg', 'Fill', '#ffde59'), fColor('ink', 'Border & shadow', '#000000'), fNum('border', 'Border width (px)', 3, { min: 1, max: 12 }), fNum('offset', 'Shadow offset (px)', 6, { min: 0, max: 30 }), fNum('radius', 'Radius (px)', 8, { min: 0 }), fText('label', 'Text', 'Click me')],
  fn: (o) => {
    const b = Number(o.border) || 3, off = Number(o.offset) || 0;
    const decl = [`background: ${o.bg};`, `color: ${o.ink};`, `border: ${b}px solid ${o.ink};`, `border-radius: ${Number(o.radius) || 0}px;`, `box-shadow: ${off}px ${off}px 0 ${o.ink};`, 'font-weight: 800;', 'padding: 14px 28px;'];
    const hover = `.brutal:hover { transform: translate(${off / 2}px, ${off / 2}px); box-shadow: ${off / 2}px ${off / 2}px 0 ${o.ink}; }\n.brutal:active { transform: translate(${off}px, ${off}px); box-shadow: none; }`;
    return [stage(box(`${decl.join('')}font-size:18px`, String(o.label || 'Button')), { bg: '#fff8e7', height: 180 }), css(`.brutal {\n  ${decl.join('\n  ')}\n  transition: transform .1s, box-shadow .1s;\n}\n${hover}`)];
  } });

const button = F({ id: 'css-button-generator', name: 'CSS Button Generator', desc: 'Design a button — colours, padding, radius, border, shadow and hover — and copy the HTML and CSS', icon: I.cursor, group: 'CSS generators', keywords: 'css button generator design hover style html',
  fields: [fText('label', 'Label', 'Get started'), fColor('bg', 'Background', '#2563eb'), fColor('fg', 'Text', '#ffffff'), fColor('hover', 'Hover background', '#1d4ed8'), fNum('py', 'Padding vertical (px)', 12, { min: 0 }), fNum('px', 'Padding horizontal (px)', 24, { min: 0 }), fNum('radius', 'Radius (px)', 10, { min: 0 }), fNum('size', 'Font size (px)', 16, { min: 8 }), fSel('weight', 'Weight', [['400', 'Regular'], ['500', 'Medium'], ['600', 'Semibold'], ['700', 'Bold']], '600'), fNum('bw', 'Border (px)', 0, { min: 0 }), fColor('bc', 'Border colour', '#1e40af'), fChk('shadow', 'Shadow', true)],
  fn: (o) => {
    const rule = `.btn {\n  display: inline-flex;\n  align-items: center;\n  gap: 8px;\n  padding: ${Number(o.py) || 0}px ${Number(o.px) || 0}px;\n  font: ${o.weight} ${Number(o.size) || 16}px/1.2 system-ui, sans-serif;\n  color: ${o.fg};\n  background: ${o.bg};\n  border: ${Number(o.bw) || 0}px solid ${o.bc};\n  border-radius: ${Number(o.radius) || 0}px;\n${o.shadow ? '  box-shadow: 0 1px 2px rgba(0,0,0,.08), 0 4px 12px rgba(0,0,0,.12);\n' : ''}  cursor: pointer;\n  transition: background-color .15s, transform .1s;\n}\n.btn:hover { background: ${o.hover}; }\n.btn:active { transform: translateY(1px); }\n.btn:focus-visible { outline: 3px solid ${o.hover}; outline-offset: 2px; }`;
    const host = h('div', { class: 'shadow-host' }); const root = host.attachShadow({ mode: 'open' });
    const st = document.createElement('style'); st.textContent = rule; const b = document.createElement('button'); b.className = 'btn'; b.type = 'button'; b.textContent = String(o.label || 'Button'); root.append(st, b);
    const html = `<button class="btn" type="button">${String(o.label || 'Button').replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`)}</button>`;
    const ratio = contrastRatio(col(o.fg), col(o.bg));
    return [stage(host, { height: 160 }), css(rule), out(html, { label: 'HTML', mono: true, rows: 2 }), ...(ratio < 4.5 ? [note(`Text contrast is ${r2(ratio)}:1 — below the 4.5:1 WCAG AA minimum.`, 'warn')] : [])];
  } });

/** A smooth closed blob path through random points around a circle (Catmull–Rom → Bézier). */
export function blobPath(n: number, variance: number, r: () => number, size = 200) {
  const c = size / 2; const pts = Array.from({ length: n }, (_, i) => { const a = (i / n) * Math.PI * 2; const rad = (c * 0.8) * (1 - variance / 100 * 0.5 + (r() * variance) / 100 * 0.5); return [c + Math.cos(a) * rad, c + Math.sin(a) * rad]; });
  const P = (i: number) => pts[(i + n) % n]; let d = `M${r2(P(0)[0])},${r2(P(0)[1])}`;
  for (let i = 0; i < n; i++) { const [p0, p1, p2, p3] = [P(i - 1), P(i), P(i + 1), P(i + 2)]; const c1 = [p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6], c2 = [p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6]; d += `C${r2(c1[0])},${r2(c1[1])} ${r2(c2[0])},${r2(c2[1])} ${r2(p2[0])},${r2(p2[1])}`; }
  return d + 'Z';
}
const blob = F({ id: 'css-blob-generator', name: 'CSS Blob Generator', desc: 'Organic blob shapes as SVG and as a CSS border-radius — randomise until you like one', icon: I.circle, group: 'CSS generators', keywords: 'blob generator svg shape organic css border radius random',
  action: 'Generate',
  fields: [fNum('points', 'Complexity (points)', 6, { min: 3, max: 16 }), fNum('variance', 'Randomness', 60, { min: 0, max: 100, suffix: '%' }), fColor('c1', 'Colour', '#8b5cf6'), fColor('c2', 'Gradient to (same = solid)', '#ec4899'), fText('seed', 'Seed (optional)', '')],
  fn: async (o) => {
    const r = rng(String(o.seed).trim() ? Number(o.seed) : undefined); const d = blobPath(Math.max(3, Math.min(16, o.points | 0)), Math.max(0, Math.min(100, Number(o.variance))), r);
    const fill = o.c1 === o.c2 ? o.c1 : 'url(#g)';
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200" width="400" height="400">${o.c1 === o.c2 ? '' : `<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${o.c1}"/><stop offset="1" stop-color="${o.c2}"/></linearGradient></defs>`}<path d="${d}" fill="${fill}"/></svg>`;
    const p = Array.from({ length: 8 }, () => Math.round(25 + r() * 50)); const br = `${p[0]}% ${100 - p[0]}% ${p[1]}% ${100 - p[1]}% / ${p[2]}% ${p[3]}% ${100 - p[3]}% ${100 - p[2]}%`;
    const blobUrl = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' })); const im = h('img', { src: blobUrl, alt: 'Blob', width: 240, height: 240 });
    return [stage(im, { height: 260 }), { t: 'file', output: { name: 'blob.svg', mime: 'image/svg+xml', bytes: new TextEncoder().encode(svg) }, label: 'SVG' }, out(svg, { label: 'SVG code', mono: true }), stage(box(`width:200px;height:200px;border-radius:${br};background:linear-gradient(135deg,${o.c1},${o.c2})`), { label: 'CSS-only blob', height: 230 }), css(`border-radius: ${br};\nbackground: linear-gradient(135deg, ${o.c1}, ${o.c2});`, 'CSS blob')];
  } });

const noiseSvg = (freq: number, oct: number, alpha: number, mono: boolean) => `<svg xmlns='http://www.w3.org/2000/svg' width='300' height='300'><filter id='n'><feTurbulence type='fractalNoise' baseFrequency='${freq}' numOctaves='${oct}' stitchTiles='stitch'/>${mono ? "<feColorMatrix type='saturate' values='0'/>" : ''}</filter><rect width='100%' height='100%' filter='url(#n)' opacity='${alpha}'/></svg>`;
const cssNoise = F({ id: 'css-noise-generator', name: 'CSS Noise Generator', desc: 'A grainy noise overlay in pure CSS (an inline SVG filter) — no image files needed', icon: I.sparkles, group: 'CSS generators', keywords: 'css noise grain texture generator svg feturbulence overlay',
  fields: [fNum('freq', 'Grain size (smaller = coarser)', 0.8, { min: 0.05, max: 2, step: 0.05 }), fNum('oct', 'Detail (octaves)', 3, { min: 1, max: 6 }), fNum('alpha', 'Strength', 35, { min: 0, max: 100, suffix: '%' }), fChk('mono', 'Black and white grain', true), fColor('bg', 'Under it', '#6d28d9')],
  fn: (o) => {
    const svg = noiseSvg(Math.max(0.05, Math.min(2, Number(o.freq) || 0.8)), Math.max(1, Math.min(6, o.oct | 0 || 3)), Math.max(0, Math.min(100, Number(o.alpha))) / 100, o.mono);
    const url = `url("data:image/svg+xml,${encodeURIComponent(svg).replace(/'/g, '%27')}")`;
    return [stage(box(`width:100%;height:200px;border-radius:12px;background:${url}, ${o.bg}`)), css(`background-color: ${o.bg};\nbackground-image: ${url};`)];
  } });

// ---------- type & spacing ----------
const RATIOS: [string, string][] = [['1.067', 'Minor second (1.067)'], ['1.125', 'Major second (1.125)'], ['1.2', 'Minor third (1.2)'], ['1.25', 'Major third (1.25)'], ['1.333', 'Perfect fourth (1.333)'], ['1.414', 'Augmented fourth (1.414)'], ['1.5', 'Perfect fifth (1.5)'], ['1.618', 'Golden ratio (1.618)']];
const STEP_NAMES: Record<number, string> = { [-2]: 'xs', [-1]: 'sm', 0: 'base', 1: 'lg', 2: 'xl', 3: '2xl', 4: '3xl', 5: '4xl', 6: '5xl', 7: '6xl' };
const typeScale = F({ id: 'type-scale', name: 'Type Scale', desc: 'A modular type scale from a base size and ratio, with a preview and CSS variables', icon: I.type, group: 'Type & spacing', keywords: 'type scale modular typography font sizes ratio css',
  fields: [fNum('base', 'Base size (px)', 16, { min: 8, max: 40 }), fSel('ratio', 'Ratio', RATIOS, '1.25'), fNum('up', 'Steps up', 5, { min: 1, max: 7 }), fNum('down', 'Steps down', 2, { min: 0, max: 2 }), fSeg('unit', 'Unit', [['rem', 'rem'], ['px', 'px']]), fText('sample', 'Preview text', 'The quick brown fox')],
  fn: (o) => {
    const b = need(o, 'base', 'the base size'), k = Number(o.ratio); const steps: number[] = []; for (let i = Math.max(0, o.up | 0); i >= -Math.max(0, Math.min(2, o.down | 0)); i--) steps.push(i);
    const v = (i: number) => b * k ** i; const u = (px: number) => (o.unit === 'rem' ? `${r2(px / 16, 3)}rem` : `${r2(px, 2)}px`);
    const el = h('div', { class: 'type-preview' }, ...steps.map((i) => h('div', { class: 'tp-row' }, h('span', { class: 'tp-meta' }, `${STEP_NAMES[i] ?? i} · ${r2(v(i), 1)}px`), h('span', { style: `font-size:${v(i)}px;line-height:1.15` }, String(o.sample || 'Aa')))));
    return [{ t: 'node', el, label: 'Preview' }, table(['Step', 'px', o.unit], steps.map((i) => [STEP_NAMES[i] ?? String(i), r2(v(i), 2), u(v(i))])), css(`:root {\n${steps.map((i) => `  --text-${STEP_NAMES[i] ?? i}: ${u(v(i))};`).join('\n')}\n}`)];
  } });

export function clampExpr(minPx: number, maxPx: number, minVw: number, maxVw: number, root = 16) {
  if (maxVw <= minVw) fail('The largest screen width must be bigger than the smallest');
  const slope = (maxPx - minPx) / (maxVw - minVw); const icpt = minPx - slope * minVw;
  const lo = Math.min(minPx, maxPx), hi = Math.max(minPx, maxPx);
  return { slope, icpt, css: `clamp(${r2(lo / root, 4)}rem, ${r2(icpt / root, 4)}rem + ${r2(slope * 100, 4)}vw, ${r2(hi / root, 4)}rem)` };
}
const clampGen = F({ id: 'css-clamp-generator', name: 'CSS clamp() Generator', desc: 'Fluid sizes that grow smoothly between two screen widths — the clamp() maths done for you', icon: I.ruler, group: 'Type & spacing', keywords: 'css clamp generator fluid typography responsive vw rem',
  fields: [fNum('min', 'Smallest size (px)', 16, { min: 0 }), fNum('max', 'Largest size (px)', 24, { min: 0 }), fNum('minVw', 'At screen width (px)', 360, { min: 1 }), fNum('maxVw', 'Up to screen width (px)', 1280, { min: 1 }), fNum('root', 'Root font size (px)', 16, { min: 1 }), fText('prop', 'CSS property', 'font-size')],
  fn: (o) => {
    const m = clampExpr(need(o, 'min', 'the smallest size'), need(o, 'max', 'the largest size'), need(o, 'minVw', 'the small screen'), need(o, 'maxVw', 'the large screen'), Number(o.root) || 16);
    const at = (w: number) => Math.max(Math.min(o.min, o.max), Math.min(Math.max(o.min, o.max), m.icpt + m.slope * w));
    return [stats([['clamp()', m.css]]), css(`${String(o.prop || 'font-size').replace(/[^a-z-]/gi, '')}: ${m.css};`), table(['Screen width', 'Size'], [320, 375, 768, 1024, 1280, 1440, 1920].map((w) => [`${w}px`, `${r2(at(w), 2)}px`]), { label: 'Size at common widths' })];
  } });

const fluidType = F({ id: 'responsive-font-calculator', name: 'Responsive Font Calculator', desc: 'A fluid type scale: every heading size grows between a phone and a desktop scale, as clamp() CSS', icon: I.type, group: 'Type & spacing', keywords: 'responsive font size calculator fluid type scale clamp utopia headings',
  fields: [fNum('minBase', 'Body size on phones (px)', 16, { min: 8 }), fSel('minRatio', 'Scale on phones', RATIOS, '1.2'), fNum('maxBase', 'Body size on desktop (px)', 18, { min: 8 }), fSel('maxRatio', 'Scale on desktop', RATIOS, '1.333'), fNum('minVw', 'Phone width (px)', 360, { min: 1 }), fNum('maxVw', 'Desktop width (px)', 1280, { min: 1 })],
  fn: (o) => {
    const names: [number, string][] = [[5, 'h1'], [4, 'h2'], [3, 'h3'], [2, 'h4'], [1, 'h5'], [0, 'body'], [-1, 'small']];
    const rows = names.map(([i, n]) => { const a = o.minBase * Number(o.minRatio) ** i, b = o.maxBase * Number(o.maxRatio) ** i; return { n, a, b, c: clampExpr(a, b, o.minVw, o.maxVw).css }; });
    return [table(['Element', 'Phone', 'Desktop', 'CSS'], rows.map((x) => [x.n, `${r2(x.a, 1)}px`, `${r2(x.b, 1)}px`, x.c])), css(`:root {\n${rows.map((x) => `  --step-${x.n}: ${x.c};`).join('\n')}\n}\n${rows.map((x) => `${x.n === 'body' ? 'body' : x.n} { font-size: var(--step-${x.n}); }`).join('\n')}`)];
  } });

const spacing = F({ id: 'spacing-calculator', name: 'Spacing Calculator', desc: 'A consistent spacing scale (4- or 8-point, linear or geometric) as tokens and CSS variables', icon: I.ruler, group: 'Type & spacing', keywords: 'spacing scale calculator design tokens 8pt 4pt margin padding',
  fields: [fNum('base', 'Base unit (px)', 8, { min: 1, max: 32 }), fSel('kind', 'Scale', [['linear', 'Linear (×1, ×2, ×3…)'], ['t-shirt', 'T-shirt (0.5×, 1×, 1.5×, 2×, 3×, 4×, 6×, 8×…)'], ['geometric', 'Geometric (doubling)'], ['fib', 'Fibonacci']], 't-shirt'), fNum('steps', 'Steps', 10, { min: 3, max: 16 }), fText('prefix', 'Token prefix', 'space')],
  fn: (o) => {
    const b = need(o, 'base', 'the base'); const n = Math.max(3, Math.min(16, o.steps | 0));
    const mult = o.kind === 'linear' ? Array.from({ length: n }, (_, i) => i + 1) : o.kind === 'geometric' ? Array.from({ length: n }, (_, i) => 2 ** (i - 1)) : o.kind === 'fib' ? (() => { const f = [1, 2]; while (f.length < n) f.push(f[f.length - 1] + f[f.length - 2]); return f.slice(0, n); })() : [0.5, 1, 1.5, 2, 3, 4, 6, 8, 12, 16, 20, 24, 32, 40, 48, 64].slice(0, n);
    const name = (i: number) => (o.kind === 't-shirt' ? ['2xs', 'xs', 'sm', 'md', 'lg', 'xl', '2xl', '3xl', '4xl', '5xl', '6xl', '7xl', '8xl', '9xl', '10xl', '11xl'][i] : String(i + 1));
    const p = String(o.prefix || 'space').replace(/[^\w-]/g, '');
    const el = h('div', { class: 'space-preview' }, ...mult.map((m, i) => h('div', { class: 'sp-row' }, h('span', { class: 'tp-meta' }, `${name(i)} · ${r2(m * b)}px`), h('span', { class: 'sp-bar', style: `width:${Math.min(600, m * b)}px` }))));
    return [{ t: 'node', el, label: 'Scale' }, table(['Token', 'px', 'rem'], mult.map((m, i) => [`${p}-${name(i)}`, r2(m * b), `${r2((m * b) / 16, 4)}rem`])), css(`:root {\n${mult.map((m, i) => `  --${p}-${name(i)}: ${r2((m * b) / 16, 4)}rem; /* ${r2(m * b)}px */`).join('\n')}\n}`)];
  } });

const pxRem = T({ id: 'px-to-rem-em-converter', name: 'px ⇄ rem / em Converter', desc: 'Convert numbers or whole CSS between px and rem/em, using your root font size', icon: I.ruler, group: 'Type & spacing', keywords: 'px to rem em converter css units root font size',
  rows: 6, mono: true, label: 'Numbers or CSS', sample: '.card {\n  padding: 24px 32px;\n  font-size: 18px;\n  border: 1px solid #ddd;\n  margin-bottom: 1.5rem;\n}',
  fields: [fSeg('dir', 'Convert', [['px', 'px → rem'], ['rem', 'rem/em → px']]), fNum('root', 'Root font size (px)', 16, { min: 1 }), fNum('min', 'Leave values this small as px (e.g. 1px borders)', 1, { min: 0 })],
  fn: (s, o) => {
    const root = need(o, 'root', 'the root size'); let n = 0;
    const res = o.dir === 'px'
      ? s.replace(/(-?\d*\.?\d+)px\b/g, (m, v) => (Math.abs(Number(v)) <= (Number(o.min) || 0) ? m : (n++, `${r2(Number(v) / root, 4)}rem`)))
      : s.replace(/(-?\d*\.?\d+)(r?em)\b/g, (_, v) => (n++, `${r2(Number(v) * root, 3)}px`));
    const plain = /^[\d.\s,-]+$/.test(s.trim());
    const out2 = plain ? s.trim().split(/[\s,]+/).map((v) => (o.dir === 'px' ? `${v}px = ${r2(Number(v) / root, 4)}rem` : `${v}rem = ${r2(Number(v) * root, 3)}px`)).join('\n') : res;
    return [out(out2, { label: 'Result', mono: true }), stats([['Values converted', plain ? s.trim().split(/[\s,]+/).length : n]]),
      table(['px', 'rem'], [4, 8, 12, 14, 16, 18, 20, 24, 32, 40, 48, 64].map((p) => [`${p}px`, `${r2(p / root, 4)}rem`]), { label: `At ${root}px root` })];
  } });

const vpUnits = F({ id: 'viewport-unit-calculator', name: 'Viewport Unit Calculator', desc: 'Convert between px and vw, vh, vmin and vmax for any screen size', icon: I.monitor, group: 'Type & spacing', keywords: 'viewport units vw vh vmin vmax calculator px convert',
  fields: [fNum('w', 'Viewport width (px)', 1440, { min: 1 }), fNum('h', 'Viewport height (px)', 900, { min: 1 }), fNum('v', 'Value', 120, { step: 0.01 }), fSel('unit', 'Unit of the value', [['px', 'px'], ['vw', 'vw'], ['vh', 'vh'], ['vmin', 'vmin'], ['vmax', 'vmax']])],
  fn: (o) => {
    const W = need(o, 'w', 'the width'), H = need(o, 'h', 'the height'), v = need(o, 'v', 'the value');
    const per: Record<string, number> = { px: 1, vw: W / 100, vh: H / 100, vmin: Math.min(W, H) / 100, vmax: Math.max(W, H) / 100 };
    const px = v * per[o.unit];
    return [stats([['Pixels', `${r2(px, 2)}px`]]), table(['Unit', 'Value'], Object.keys(per).map((u) => [u, `${r2(px / per[u], 4)}${u}`])),
      table(['Screen', 'Same vw in px'], [[375, 812], [768, 1024], [1280, 800], [1920, 1080]].map(([a, b]) => [`${a} × ${b}`, `${r2((px / per.vw) * (a / 100), 1)}px`]), { label: o.unit === 'px' ? `${r2(px / per.vw, 3)}vw on other screens` : 'On other screens' })];
  } });

const grid8 = F({ id: '8px-grid-calculator', name: '8px Grid Calculator', desc: 'Snap values to an 8-point grid and work out column widths for a layout', icon: I.layout, group: 'Type & spacing', keywords: '8px grid 8pt calculator snap layout columns gutter',
  fields: [fNum('v', 'Value (px)', 37, { min: 0 }), fNum('unit', 'Grid unit (px)', 8, { min: 1 }), fNum('width', 'Layout width (px)', 1200, { min: 1 }), fNum('cols', 'Columns', 12, { min: 1, max: 24 }), fNum('gutter', 'Gutter (px)', 24, { min: 0 }), fNum('margin', 'Outer margin (px)', 32, { min: 0 })],
  fn: (o) => {
    const v = need(o, 'v', 'the value'), u = need(o, 'unit', 'the unit'); const near = Math.round(v / u) * u;
    const W = need(o, 'width', 'the width'), n = Math.max(1, o.cols | 0), g = Number(o.gutter) || 0, m = Number(o.margin) || 0;
    const colW = (W - 2 * m - (n - 1) * g) / n; if (colW <= 0) fail('The gutters and margins leave no room for the columns');
    return [stats([['Nearest', `${near}px`], ['Round down', `${Math.floor(v / u) * u}px`], ['Round up', `${Math.ceil(v / u) * u}px`]]),
      table(['Columns', 'Width'], [1, 2, 3, 4, 6, 8, 12].filter((k) => k <= n).map((k) => [`${k} of ${n}`, `${r2(k * colW + (k - 1) * g, 2)}px`]), { label: `Column width ${r2(colW, 2)}px${Math.abs(colW / u - Math.round(colW / u)) > 1e-6 ? ` (not on the ${u}px grid — try a layout width of ${Math.round(((Math.round(colW / u) * u) * n + (n - 1) * g + 2 * m))}px)` : ''}` }),
      out(Array.from({ length: 16 }, (_, i) => `${(i + 1) * u}`).join(', '), { label: 'Grid values', rows: 2 })];
  } });

const PHI = (1 + Math.sqrt(5)) / 2;
const golden = F({ id: 'golden-ratio-calculator', name: 'Golden Ratio Calculator', desc: 'Split or extend any length by the golden ratio φ ≈ 1.618 — for layouts, type and crops', icon: I.calculator, group: 'Type & spacing', keywords: 'golden ratio calculator phi 1.618 layout typography rectangle',
  fields: [fNum('v', 'Length', 960, { min: 0, step: 0.01 })],
  fn: (o) => {
    const v = need(o, 'v', 'the length');
    const el = h('div', { class: 'golden', style: 'display:flex;width:100%;max-width:420px;aspect-ratio:1.618' }, h('div', { style: 'flex:1.618;background:#f2a600;border-radius:8px 0 0 8px' }), h('div', { style: 'flex:1;background:#257de0;border-radius:0 8px 8px 0' }));
    return [stats([['Longer part', r2(v / PHI, 3)], ['Shorter part', r2(v / PHI ** 2, 3)], ['Extended (× φ)', r2(v * PHI, 3)]]), stage(el, { label: 'Golden split' }),
      table(undefined, [['φ', String(PHI)], ['Golden rectangle height for this width', r2(v / PHI, 3)], ['Font size → line height (× φ)', `${r2(v, 2)} → ${r2(v * PHI, 2)}`], ['Sequence', [-3, -2, -1, 0, 1, 2, 3].map((k) => r2(v * PHI ** k, 1)).join(' · ')]])];
  } });

// ---------- fonts ----------
export const FONT_STACKS: [string, string][] = [['system-ui, -apple-system, "Segoe UI", Roboto, sans-serif', 'System UI'], ['"Helvetica Neue", Helvetica, Arial, sans-serif', 'Helvetica / Arial'], ['Avenir, "Avenir Next", Montserrat, Corbel, sans-serif', 'Geometric (Avenir)'], ['Optima, Candara, "Noto Sans", source-sans-pro, sans-serif', 'Humanist (Optima)'], ['Charter, "Bitstream Charter", "Sitka Text", Cambria, serif', 'Transitional serif (Charter)'], ['"Iowan Old Style", "Palatino Linotype", "URW Palladio L", P052, serif', 'Old-style serif (Palatino)'], ['Georgia, "Times New Roman", serif', 'Georgia'], ['Didot, "Bodoni MT", "Noto Serif Display", serif', 'Didone (Didot)'], ['Rockwell, "Rockwell Nova", "Roboto Slab", "DejaVu Serif", serif', 'Slab serif'], ['ui-monospace, "Cascadia Code", "Source Code Pro", Menlo, Consolas, monospace', 'Monospace'], ['"Comic Sans MS", "Chalkboard SE", "Comic Neue", cursive', 'Casual']];
const PAIRS: [string, number, number, string][] = [['Editorial', 6, 0, 'A sturdy serif headline over a clean system sans body.'], ['Classic book', 5, 5, 'Old-style serif for both — warm and readable for long text.'], ['Modern product', 2, 0, 'Geometric headings with a neutral UI body.'], ['Magazine', 7, 4, 'High-contrast Didone display with a transitional serif body.'], ['Friendly', 3, 6, 'Humanist sans headings over a familiar Georgia body.'], ['Technical', 9, 0, 'Monospace headings for a developer feel; sans body.'], ['Bold & sturdy', 8, 1, 'Slab-serif headings with Helvetica-style text.']];
const pairing = F({ id: 'font-pairing', name: 'Font Pairing', desc: 'Headline and body font pairings using fonts already on your device — preview and copy the CSS', icon: I.type, group: 'Type & spacing', keywords: 'font pairing typography heading body combination css',
  fields: [fSel('pair', 'Pairing', PAIRS.map((p, i) => [String(i), p[0]])), fText('head', 'Heading', 'Good type is invisible'), fArea('body', 'Body', 'Typography is the craft of arranging type to make written language legible, readable and appealing when displayed. A good pairing gives contrast without conflict.')],
  fn: (o) => {
    const [name, hi, bi, why] = PAIRS[Number(o.pair)] ?? PAIRS[0]; const hf = FONT_STACKS[hi][0], bf = FONT_STACKS[bi][0];
    const el = h('div', { class: 'design-box', style: 'display:block;text-align:left;background:var(--surface);padding:20px;border-radius:12px;width:100%' }, h('div', { style: `font-family:${hf};font-size:32px;font-weight:700;line-height:1.15;margin-bottom:10px` }, String(o.head)), h('p', { style: `font-family:${bf};font-size:17px;line-height:1.6;margin:0` }, String(o.body)));
    return [stage(el, { label: name }), note(`${why} Uses fonts installed on this device, so nothing is downloaded.`), css(`h1, h2, h3 { font-family: ${hf}; }\nbody { font-family: ${bf}; }`), table(['Role', 'Font stack'], [['Headings', `${FONT_STACKS[hi][1]}: ${hf}`], ['Body', `${FONT_STACKS[bi][1]}: ${bf}`]])];
  } });

const fontPreview: WidgetTool = {
  kind: 'widget', section: 'design', group: 'Type & spacing', id: 'font-preview', name: 'Font Preview', icon: I.type, desc: 'Try text in any installed font — or load a font file (TTF, OTF, WOFF, WOFF2) to preview it without installing', keywords: 'font preview tester ttf otf woff test typeface glyphs',
  mount(host) {
    const text = h('textarea', { class: 'input', id: 'fp-text', rows: 2, 'aria-label': 'Preview text' }, 'Sphinx of black quartz, judge my vow. 0123456789');
    const sel = h('select', { class: 'input', id: 'fp-font', 'aria-label': 'Font' }, ...FONT_STACKS.map(([v, l]) => h('option', { value: v }, l)));
    const size = h('input', { type: 'range', id: 'fp-size', min: 10, max: 120, value: 40, 'aria-label': 'Size' }) as HTMLInputElement;
    const weight = h('select', { class: 'input', id: 'fp-weight', 'aria-label': 'Weight' }, ...['300', '400', '500', '600', '700', '900'].map((w) => h('option', { value: w, selected: w === '400' }, w)));
    const italic = h('input', { type: 'checkbox', id: 'fp-italic' }) as HTMLInputElement;
    const file = h('input', { type: 'file', id: 'fp-file', accept: '.ttf,.otf,.woff,.woff2,font/*', hidden: true }) as HTMLInputElement;
    const info = h('div', { id: 'fp-info', class: 'muted small', 'aria-live': 'polite' });
    const prev = h('div', { id: 'fp-preview', class: 'font-preview' }); const glyphs = h('div', { id: 'fp-glyphs', class: 'font-glyphs' });
    let loaded: FontFace | null = null;
    const draw = () => {
      const fam = sel.value; const style = `font-family:${fam};font-size:${size.value}px;font-weight:${weight.value};font-style:${italic.checked ? 'italic' : 'normal'}`;
      prev.setAttribute('style', style); prev.textContent = text.value;
      glyphs.setAttribute('style', `font-family:${fam}`); glyphs.textContent = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ abcdefghijklmnopqrstuvwxyz 0123456789 !?&@#%()[]{}<>+-=/*.,;:’“”€£¥';
    };
    file.addEventListener('change', async () => {
      const f = file.files?.[0]; if (!f) return;
      try {
        const fam = `Local ${f.name.replace(/\.\w+$/, '').replace(/[^\w ]+/g, ' ').trim() || 'font'}`;
        const face = new FontFace(fam, await f.arrayBuffer()); await face.load();
        if (loaded) document.fonts.delete(loaded); document.fonts.add(face); loaded = face;
        let opt = sel.querySelector('option[data-local]') as HTMLOptionElement | null; if (!opt) { opt = h('option', { 'data-local': '' }) as HTMLOptionElement; sel.prepend(opt); }
        opt.value = `"${fam}"`; opt.textContent = `${f.name} (loaded)`; sel.value = opt.value;
        info.textContent = `Loaded ${f.name} — ${(f.size / 1024).toFixed(1)} KB. It stays on this device and is removed when you leave.`; draw();
      } catch { info.textContent = 'That file isn’t a font this device can read.'; }
      file.value = '';
    });
    for (const el of [text, sel, size, weight, italic]) el.addEventListener('input', draw);
    weight.addEventListener('change', draw); sel.addEventListener('change', draw); italic.addEventListener('change', draw);
    host.append(h('section', { class: 'card' }, text, h('div', { class: 'row' }, sel, weight), h('label', { class: 'field' }, h('span', { class: 'field-label' }, 'Size'), size), h('label', { class: 'check-row' }, italic, 'Italic'), h('div', { class: 'row' }, h('button', { class: 'btn secondary', onclick: () => file.click() }, 'Load a font file'), file), info),
      h('section', { class: 'card' }, prev, glyphs));
    draw();
    return () => { if (loaded) document.fonts.delete(loaded); };
  },
};

// ---------- SVG ----------
const svgDims = (doc: Document) => { const r = doc.documentElement; const vb = (r.getAttribute('viewBox') ?? '').split(/[\s,]+/).map(Number); const w = parseFloat(r.getAttribute('width') ?? '') || (vb.length === 4 ? vb[2] : 300); const hh = parseFloat(r.getAttribute('height') ?? '') || (vb.length === 4 ? vb[3] : 150); return { w, h: hh, vb: vb.length === 4 && vb.every(Number.isFinite) ? vb : null }; };
export function parseSvg(s: string) {
  const t = s.trim(); if (!t) fail('Paste SVG code or open an .svg file');
  const doc = new DOMParser().parseFromString(t, 'image/svg+xml');
  if (doc.querySelector('parsererror') || doc.documentElement.nodeName.toLowerCase() !== 'svg') fail('That isn’t valid SVG — check that it starts with <svg and is well-formed XML');
  return doc;
}
/** Render SVG through an <img>, which never runs scripts or fetches anything. */
export async function rasterSvg(svgText: string, w: number, hh: number, bg?: string) {
  const doc = parseSvg(svgText); const root = doc.documentElement;
  const d = svgDims(doc); if (!root.getAttribute('viewBox')) root.setAttribute('viewBox', `0 0 ${d.w} ${d.h}`);
  root.setAttribute('width', String(w)); root.setAttribute('height', String(hh)); if (!root.getAttribute('xmlns')) root.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
  const url = URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(doc)], { type: 'image/svg+xml' }));
  try { const im = new Image(); im.src = url; await im.decode().catch(() => fail('This SVG couldn’t be drawn')); const { c, g } = canvas(w, hh); if (bg) { g.fillStyle = bg; g.fillRect(0, 0, w, hh); } g.drawImage(im, 0, 0, w, hh); return c; }
  finally { URL.revokeObjectURL(url); }
}
const SVG_SAMPLE = `<svg xmlns="http://www.w3.org/2000/svg" width="120" height="120" viewBox="0 0 120 120">
  <!-- A simple badge -->
  <defs>
    <linearGradient id="grad" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#257de0"/>
      <stop offset="100%" stop-color="#6a4ce2"/>
    </linearGradient>
  </defs>
  <circle cx="60.000" cy="60.000" r="54.000" fill="url(#grad)" stroke="#ffffff" stroke-width="4.000"/>
  <path d="M 36.000 62.000 L 52.000 78.000 L 86.000 44.000" fill="none" stroke="#ffffff" stroke-width="10.000" stroke-linecap="round" stroke-linejoin="round"/>
  <g></g>
</svg>`;
const svgIn = { sample: SVG_SAMPLE, mono: true, rows: 8, accept: '.svg,image/svg+xml', label: 'SVG code or file' };

const svgViewer = T({ id: 'svg-viewer', name: 'SVG Viewer', desc: 'Preview SVG code or files safely — scripts never run — on light, dark or transparent backgrounds', icon: I.image, group: 'SVG', keywords: 'svg viewer preview open render vector',
  ...svgIn, fields: [fSeg('bg', 'Background', [['checker', 'Transparent'], ['#ffffff', 'White'], ['#111111', 'Dark']]), fNum('scale', 'Zoom', 2, { min: 0.25, max: 8, step: 0.25 })],
  fn: async (s, o) => {
    const doc = parseSvg(s); const d = svgDims(doc); const z = Math.max(0.25, Math.min(8, Number(o.scale) || 1));
    const w = Math.max(1, Math.round(d.w * z)), hh = Math.max(1, Math.round(d.h * z)); if (w * hh > 40e6) fail('That would be too big to draw — lower the zoom');
    const c = await rasterSvg(s, w, hh, o.bg === 'checker' ? undefined : o.bg);
    return [{ t: 'image', blob: await toBlob(c), name: 'preview.png', label: 'Preview', checker: o.bg === 'checker' }, stats([['Size', `${r2(d.w)} × ${r2(d.h)}`], ['viewBox', d.vb ? d.vb.join(' ') : 'none'], ['Elements', doc.getElementsByTagName('*').length]])];
  } });

const svgOpt = T({ id: 'svg-optimizer', name: 'SVG Optimizer', desc: 'Shrink SVG files with SVGO: strip editor junk, round numbers and merge paths — with before/after preview', icon: I.compress, group: 'SVG', keywords: 'svg optimizer minify svgo compress clean',
  ...svgIn, fields: [fNum('precision', 'Decimal places', 2, { min: 0, max: 8 }), fChk('multipass', 'Multiple passes (smaller, slower)', true), fChk('dims', 'Remove width/height (keeps viewBox, so it scales)'), fChk('ids', 'Prefix IDs (safe to inline several SVGs)'), fChk('pretty', 'Pretty-print the result')],
  fn: async (s, o) => {
    parseSvg(s);
    const { optimize } = await import('svgo/browser');
    const plugins: any[] = ['preset-default'];
    if (o.dims) plugins.push('removeDimensions'); if (o.ids) plugins.push({ name: 'prefixIds', params: { prefix: 'svg' } });
    let r: string; try { r = optimize(s, { multipass: !!o.multipass, floatPrecision: Math.max(0, Math.min(8, o.precision | 0)), plugins, js2svg: o.pretty ? { pretty: true, indent: 2 } : undefined }).data; } catch (e: any) { return fail(`SVGO couldn’t optimise this: ${e?.message ?? e}`); }
    const a = new TextEncoder().encode(s).length, b = new TextEncoder().encode(r).length;
    const d = svgDims(parseSvg(r)); const w = Math.min(600, Math.round(d.w * 2)), hh = Math.round((w * d.h) / d.w);
    return [stats([['Before', `${num(a)} B`], ['After', `${num(b)} B`], ['Saved', `${r2(((a - b) / a) * 100, 1)}%`]]), out(r, { label: 'Optimized SVG', mono: true, name: 'optimized.svg', mime: 'image/svg+xml' }), { t: 'image', blob: await toBlob(await rasterSvg(r, w, hh)), name: 'optimized.png', label: 'Optimized preview', checker: true }];
  } });

const svgPng = T({ id: 'svg-to-png', name: 'SVG to PNG', desc: 'Render SVG to a sharp PNG, JPG or WebP at any size, with an optional background', icon: I.toImage, group: 'SVG', keywords: 'svg to png convert export rasterize jpg webp',
  ...svgIn, fields: [fSeg('by', 'Size by', [['scale', 'Scale'], ['width', 'Width']]), fNum('scale', 'Scale', 4, { min: 0.1, max: 32, step: 0.5, showIf: (o) => o.by === 'scale' }), fNum('width', 'Width (px)', 1024, { min: 1, max: 8192, showIf: (o) => o.by === 'width' }), fSel('fmt', 'Format', [['image/png', 'PNG (transparent)'], ['image/jpeg', 'JPG'], ['image/webp', 'WebP']]), fColor('bg', 'Background (JPG, or tick below)', '#ffffff'), fChk('fill', 'Fill the background for PNG/WebP too')],
  fn: async (s, o) => {
    const d = svgDims(parseSvg(s)); const w = Math.round(o.by === 'scale' ? d.w * (Number(o.scale) || 1) : Number(o.width) || 1024); const hh = Math.max(1, Math.round((w * d.h) / d.w));
    if (w < 1 || w > 8192 || hh > 8192) fail('Keep the image within 8192 × 8192 pixels');
    const c = await rasterSvg(s, w, hh, o.fmt === 'image/jpeg' || o.fill ? o.bg : undefined); const ext = o.fmt.split('/')[1].replace('jpeg', 'jpg');
    return [{ t: 'image', blob: await toBlob(c, o.fmt, 0.92), name: `image.${ext}`, label: `${ext.toUpperCase()} ${w} × ${hh}`, width: w, height: hh, checker: o.fmt !== 'image/jpeg' && !o.fill }];
  } });

const svgInspect = T({ id: 'svg-inspector', name: 'SVG Inspector', desc: 'Look inside an SVG: elements, colours, IDs, fonts, embedded images — and anything risky like scripts or remote links', icon: I.scanEye, group: 'SVG', keywords: 'svg inspector analyze elements colors security scripts ids',
  ...svgIn,
  fn: (s) => {
    const doc = parseSvg(s); const all = [...doc.getElementsByTagName('*')]; const d = svgDims(doc);
    const counts = new Map<string, number>(); all.forEach((e) => counts.set(e.localName, (counts.get(e.localName) ?? 0) + 1));
    const colors = new Map<string, number>(); const addC = (v: string | null) => { if (v && !/^(none|currentColor|inherit|transparent)$/i.test(v) && !/^url\(/.test(v)) { const k = v.trim().toLowerCase(); colors.set(k, (colors.get(k) ?? 0) + 1); } };
    all.forEach((e) => { addC(e.getAttribute('fill')); addC(e.getAttribute('stroke')); addC(e.getAttribute('stop-color')); (e.getAttribute('style') ?? '').replace(/(?:fill|stroke|stop-color)\s*:\s*([^;]+)/g, (_, v) => (addC(v), '')); });
    const risks: string[] = [];
    if (doc.getElementsByTagName('script').length) risks.push(`${doc.getElementsByTagName('script').length} <script> element(s)`);
    const handlers = all.filter((e) => [...e.attributes].some((a) => /^on/i.test(a.name))).length; if (handlers) risks.push(`${handlers} element(s) with event handlers (onclick, onload…)`);
    const remote = all.flatMap((e) => [...e.attributes].filter((a) => /href$/i.test(a.name) && /^(https?:)?\/\//i.test(a.value)).map((a) => a.value)); if (remote.length) risks.push(`${remote.length} link(s) to remote files: ${[...new Set(remote)].slice(0, 3).join(', ')}`);
    if (doc.getElementsByTagName('foreignObject').length) risks.push('<foreignObject> (embedded HTML)');
    const js = all.filter((e) => [...e.attributes].some((a) => /^\s*javascript:/i.test(a.value))).length; if (js) risks.push(`${js} javascript: link(s)`);
    const imgs = doc.getElementsByTagName('image').length; const paths = [...doc.getElementsByTagName('path')]; const pathLen = paths.reduce((a, p) => a + (p.getAttribute('d') ?? '').length, 0);
    const fonts = new Set(all.map((e) => e.getAttribute('font-family')).filter(Boolean) as string[]);
    return [risks.length ? note(`Potentially unsafe content: ${risks.join('; ')}. This app never runs it, but other programs might.`, 'warn') : note('No scripts, event handlers or remote links found', 'ok'),
      stats([['Elements', all.length], ['Paths', paths.length], ['Colours', colors.size], ['File size', `${num(new TextEncoder().encode(s).length)} B`]]),
      table(undefined, [['Size', `${r2(d.w)} × ${r2(d.h)}`], ['viewBox', d.vb?.join(' ') ?? 'none (won’t scale cleanly)'], ['IDs', all.filter((e) => e.id).map((e) => `#${e.id}`).join(', ') || '—'], ['Fonts', [...fonts].join(', ') || '—'], ['Embedded images', String(imgs)], ['Path data', `${num(pathLen)} characters`], ['Comments', String((s.match(/<!--/g) ?? []).length)]]),
      table(['Element', 'Count'], [...counts].sort((a, b) => b[1] - a[1]).map(([k, v]) => [k, v]), { label: 'Elements' }),
      ...(colors.size ? [table(['Colour', 'Uses'], [...colors].sort((a, b) => b[1] - a[1]).map(([k, v]) => [k, v]), { label: 'Colours used' })] : [])];
  } });

// ---------- patterns & textures ----------
const PATTERNS: [string, string][] = [['dots', 'Polka dots'], ['grid', 'Grid'], ['diagonal', 'Diagonal lines'], ['zigzag', 'Zigzag'], ['checker', 'Checkerboard'], ['triangles', 'Triangles'], ['hexagons', 'Hexagons'], ['waves', 'Waves'], ['plus', 'Plus signs'], ['circles', 'Concentric circles']];
export function patternTile(kind: string, s: number, fg: string, bg: string, sw: number) {
  const st = `stroke="${fg}" stroke-width="${sw}" fill="none"`; let body = ''; let w = s, hh = s;
  switch (kind) {
    case 'dots': body = `<circle cx="${s / 2}" cy="${s / 2}" r="${r2(s / 6)}" fill="${fg}"/>`; break;
    case 'grid': body = `<path d="M ${s} 0 L 0 0 0 ${s}" ${st}/>`; break;
    case 'diagonal': body = `<path d="M0 ${s} L${s} 0 M${-s / 4} ${s / 4} L${s / 4} ${-s / 4} M${(3 * s) / 4} ${(5 * s) / 4} L${(5 * s) / 4} ${(3 * s) / 4}" ${st}/>`; break;
    case 'zigzag': hh = s / 2; body = `<path d="M0 ${hh * 0.75} L${s / 4} ${hh * 0.25} L${s / 2} ${hh * 0.75} L${(3 * s) / 4} ${hh * 0.25} L${s} ${hh * 0.75}" ${st}/>`; break;
    case 'checker': body = `<rect width="${s / 2}" height="${s / 2}" fill="${fg}"/><rect x="${s / 2}" y="${s / 2}" width="${s / 2}" height="${s / 2}" fill="${fg}"/>`; break;
    case 'triangles': body = `<path d="M0 ${s} L${s / 2} 0 L${s} ${s} Z" fill="${fg}"/>`; break;
    case 'hexagons': { w = s; hh = s * Math.sqrt(3); const r = s / 2; const hex = (cx: number, cy: number) => `M${Array.from({ length: 6 }, (_, i) => { const a = (Math.PI / 3) * i; return `${r2(cx + r * Math.cos(a) * 0.98)} ${r2(cy + r * Math.sin(a) * 0.98)}`; }).join(' L')} Z`; body = `<path d="${hex(0, 0)} ${hex(s, 0)} ${hex(s / 2, hh / 2)} ${hex(0, hh)} ${hex(s, hh)}" ${st}/>`; w = s; break; }
    case 'waves': hh = s / 2; body = `<path d="M0 ${hh / 2} Q ${s / 4} 0 ${s / 2} ${hh / 2} T ${s} ${hh / 2}" ${st}/>`; break;
    case 'plus': body = `<path d="M${s / 2} ${s * 0.3} V${s * 0.7} M${s * 0.3} ${s / 2} H${s * 0.7}" ${st} stroke-linecap="round"/>`; break;
    case 'circles': body = [0.15, 0.3, 0.45].map((k) => `<circle cx="${s / 2}" cy="${s / 2}" r="${s * k}" ${st}/>`).join(''); break;
  }
  return { svg: `<svg xmlns="http://www.w3.org/2000/svg" width="${r2(w)}" height="${r2(hh)}" viewBox="0 0 ${r2(w)} ${r2(hh)}"><rect width="100%" height="100%" fill="${bg}"/>${body}</svg>`, w, h: hh };
}
const pattern = F({ id: 'pattern-generator', name: 'Pattern Generator', desc: 'Seamless SVG patterns — dots, grids, lines, zigzags, hexagons, waves — as SVG tiles, CSS and PNG', icon: I.organize, group: 'Patterns & textures', keywords: 'pattern generator seamless svg background tile dots grid hexagon',
  fields: [fSel('kind', 'Pattern', PATTERNS), fNum('size', 'Tile size (px)', 32, { min: 4, max: 400 }), fNum('stroke', 'Line width', 2, { min: 0.5, max: 20, step: 0.5 }), fColor('fg', 'Pattern colour', '#6a4ce2'), fColor('bg', 'Background', '#f4f1ff'), fSel('out', 'PNG size', SIZES, '1920x1080')],
  fn: async (o) => {
    const t = patternTile(o.kind, Math.max(4, Math.min(400, Number(o.size) || 32)), o.fg, o.bg, Number(o.stroke) || 1);
    const url = `url("data:image/svg+xml,${encodeURIComponent(t.svg)}")`;
    const [W, H] = dims(o.out); const tile = await rasterSvg(t.svg, Math.max(1, Math.round(t.w)), Math.max(1, Math.round(t.h))); const { c, g } = canvas(W, H); g.fillStyle = g.createPattern(tile, 'repeat')!; g.fillRect(0, 0, W, H);
    return [stage(box(`width:100%;height:200px;border-radius:12px;background:${url}`)), css(`background-color: ${o.bg};\nbackground-image: ${url};`), { t: 'file', output: { name: `pattern-${o.kind}.svg`, mime: 'image/svg+xml', bytes: new TextEncoder().encode(t.svg) }, label: 'SVG tile' }, await img(c, `pattern-${o.kind}.png`, `PNG ${W} × ${H}`)];
  } });

const CSS_PAT: Record<string, (a: string, b: string, s: number) => string> = {
  stripes: (a, b, s) => `background: repeating-linear-gradient(90deg, ${a} 0 ${s / 2}px, ${b} ${s / 2}px ${s}px);`,
  diagonal: (a, b, s) => `background: repeating-linear-gradient(45deg, ${a} 0 ${s / 2}px, ${b} ${s / 2}px ${s}px);`,
  checker: (a, b, s) => `background-color: ${b};\nbackground-image: conic-gradient(${a} 90deg, transparent 90deg 180deg, ${a} 180deg 270deg, transparent 270deg);\nbackground-size: ${s}px ${s}px;`,
  dots: (a, b, s) => `background-color: ${b};\nbackground-image: radial-gradient(${a} ${r2(s / 8)}px, transparent ${r2(s / 8 + 0.5)}px);\nbackground-size: ${s}px ${s}px;`,
  grid: (a, b, s) => `background-color: ${b};\nbackground-image: linear-gradient(${a} 1px, transparent 1px), linear-gradient(90deg, ${a} 1px, transparent 1px);\nbackground-size: ${s}px ${s}px;`,
  zigzag: (a, b, s) => `background-color: ${b};\nbackground-image: linear-gradient(135deg, ${a} 25%, transparent 25%), linear-gradient(225deg, ${a} 25%, transparent 25%), linear-gradient(45deg, ${a} 25%, transparent 25%), linear-gradient(315deg, ${a} 25%, ${b} 25%);\nbackground-position: ${s / 2}px 0, ${s / 2}px 0, 0 0, 0 0;\nbackground-size: ${s}px ${s}px;`,
  cross: (a, b, s) => `background-color: ${b};\nbackground-image: radial-gradient(circle, transparent ${r2(s * 0.3)}px, ${b} ${r2(s * 0.3)}px), linear-gradient(${a} 2px, transparent 2px), linear-gradient(90deg, ${a} 2px, transparent 2px);\nbackground-size: ${s}px ${s}px;\nbackground-position: ${-s / 2}px ${-s / 2}px, ${-s / 2 - 1}px ${-s / 2 - 1}px, ${-s / 2 - 1}px ${-s / 2 - 1}px;`,
  rhombus: (a, b, s) => `background-color: ${b};\nbackground-image: linear-gradient(135deg, ${a} 25%, transparent 25%), linear-gradient(225deg, ${a} 25%, transparent 25%), linear-gradient(315deg, ${a} 25%, transparent 25%), linear-gradient(45deg, ${a} 25%, transparent 25%);\nbackground-position: 0 0, ${s / 2}px 0, ${s / 2}px ${-s / 2}px, 0 ${s / 2}px;\nbackground-size: ${s}px ${s}px;`,
};
const cssPattern = F({ id: 'css-pattern-generator', name: 'CSS Pattern Generator', desc: 'Background patterns made only of CSS gradients — no images: stripes, checks, dots, grids, zigzags', icon: I.organize, group: 'Patterns & textures', keywords: 'css pattern generator gradient background stripes checkerboard dots',
  fields: [fSel('kind', 'Pattern', [['stripes', 'Stripes'], ['diagonal', 'Diagonal stripes'], ['checker', 'Checkerboard'], ['dots', 'Polka dots'], ['grid', 'Grid'], ['zigzag', 'Zigzag'], ['cross', 'Cross'], ['rhombus', 'Rhombus']]), fNum('size', 'Size (px)', 40, { min: 4, max: 400 }), fColor('a', 'Colour', '#257de0'), fColor('b', 'Background', '#ffffff')],
  fn: (o) => { const v = CSS_PAT[o.kind](o.a, o.b, Math.max(4, Math.min(400, Number(o.size) || 40))); return [stage(box(`width:100%;height:220px;border-radius:12px;${v.replace(/\n/g, '')}`)), css(v)]; } });

export function valueNoise(w: number, hh: number, scale: number, oct: number, r: () => number) {
  const out = new Float32Array(w * hh); let amp = 1, tot = 0;
  for (let o = 0; o < oct; o++) {
    const cell = Math.max(1, scale / 2 ** o); const gw = Math.ceil(w / cell) + 2, gh = Math.ceil(hh / cell) + 2; const grid = new Float32Array(gw * gh).map(() => r());
    const sm = (t: number) => t * t * (3 - 2 * t);
    for (let y = 0; y < hh; y++) { const gy = y / cell, y0 = Math.floor(gy), ty = sm(gy - y0); for (let x = 0; x < w; x++) { const gx = x / cell, x0 = Math.floor(gx), tx = sm(gx - x0); const a = grid[y0 * gw + x0], b = grid[y0 * gw + x0 + 1], c = grid[(y0 + 1) * gw + x0], d = grid[(y0 + 1) * gw + x0 + 1]; out[y * w + x] += amp * (a + (b - a) * tx + (c - a) * ty + (a - b - c + d) * tx * ty); } }
    tot += amp; amp /= 2;
  }
  for (let i = 0; i < out.length; i++) out[i] /= tot; return out;
}
const noiseTex = F({ id: 'noise-texture-generator', name: 'Noise Texture Generator', desc: 'Grain, static and smooth cloud-like noise textures as PNG — tinted, any size', icon: I.sparkles, group: 'Patterns & textures', keywords: 'noise texture generator grain static perlin clouds png',
  action: 'Generate',
  fields: [fSel('kind', 'Noise', [['white', 'Grain (white noise)'], ['smooth', 'Smooth (value noise)'], ['clouds', 'Clouds (many layers)']]), fNum('w', 'Width', 512, { min: 16, max: 4096 }), fNum('h', 'Height', 512, { min: 16, max: 4096 }), fNum('scale', 'Feature size (px)', 64, { min: 2, max: 1024, showIf: (o) => o.kind !== 'white' }), fNum('contrast', 'Contrast', 100, { min: 10, max: 300, suffix: '%' }), fColor('dark', 'Dark colour', '#000000'), fColor('light', 'Light colour', '#ffffff'), fNum('alpha', 'Opacity', 100, { min: 1, max: 100, suffix: '%' }), fText('seed', 'Seed (optional)', '')],
  fn: async (o) => {
    const W = Math.max(16, Math.min(4096, o.w | 0)), H = Math.max(16, Math.min(4096, o.h | 0)); const r = rng(String(o.seed).trim() ? Number(o.seed) : undefined);
    const v = o.kind === 'white' ? new Float32Array(W * H).map(() => r()) : valueNoise(W, H, Number(o.scale) || 64, o.kind === 'clouds' ? 6 : 1, r);
    const d = col(o.dark), l = col(o.light); const k = (Number(o.contrast) || 100) / 100; const a = Math.round(((Number(o.alpha) || 100) / 100) * 255);
    const { c, g } = canvas(W, H); const im = g.createImageData(W, H);
    for (let i = 0; i < v.length; i++) { const t = Math.max(0, Math.min(1, (v[i] - 0.5) * k + 0.5)); im.data[i * 4] = d[0] + (l[0] - d[0]) * t; im.data[i * 4 + 1] = d[1] + (l[1] - d[1]) * t; im.data[i * 4 + 2] = d[2] + (l[2] - d[2]) * t; im.data[i * 4 + 3] = a; }
    g.putImageData(im, 0, 0);
    return [await img(c, `noise-${o.kind}.png`, `PNG ${W} × ${H}`)];
  } });

const meshGrad = F({ id: 'mesh-gradient-generator', name: 'Mesh Gradient Generator', desc: 'Soft, multi-colour mesh gradients as CSS and a high-resolution PNG', icon: I.palette, group: 'Patterns & textures', keywords: 'mesh gradient generator css blurry aurora background png',
  action: 'Generate',
  fields: [fText('colors', 'Colours (comma-separated)', '#ff9a8b, #ff6a88, #ff99ac, #a18cd1, #fbc2eb'), fColor('base', 'Base colour', '#ffecd2'), fNum('points', 'Points', 5, { min: 2, max: 10 }), fNum('soft', 'Softness', 60, { min: 20, max: 100, suffix: '%' }), fSel('size', 'PNG size', SIZES, '1920x1080'), fText('seed', 'Seed (optional)', '')],
  fn: async (o) => {
    const cs = String(o.colors).split(',').map((x) => x.trim()).filter(Boolean).map((x) => toHex(parseColor(x).rgb)); if (!cs.length) fail('Add some colours');
    const r = rng(String(o.seed).trim() ? Number(o.seed) : undefined); const n = Math.max(2, Math.min(10, o.points | 0)); const soft = Math.max(20, Math.min(100, Number(o.soft))) ;
    const pts = Array.from({ length: n }, (_, i) => ({ x: Math.round(r() * 100), y: Math.round(r() * 100), c: cs[i % cs.length] }));
    const cssV = `background-color: ${o.base};\nbackground-image:\n${pts.map((p) => `  radial-gradient(at ${p.x}% ${p.y}%, ${p.c} 0px, transparent ${soft}%)`).join(',\n')};`;
    const [W, H] = dims(o.size); const { c, g } = canvas(W, H); g.fillStyle = o.base; g.fillRect(0, 0, W, H);
    const R = (Math.hypot(W, H) * soft) / 100 / 1.4;
    for (const p of pts) { const x = (p.x / 100) * W, y = (p.y / 100) * H; const gr = g.createRadialGradient(x, y, 0, x, y, R); gr.addColorStop(0, p.c); gr.addColorStop(1, p.c + '00'); g.fillStyle = gr; g.fillRect(0, 0, W, H); }
    return [stage(box(`width:100%;height:220px;border-radius:12px;${cssV.replace(/\n/g, ' ')}`)), css(cssV), await img(c, 'mesh-gradient.png', `PNG ${W} × ${H}`)];
  } });

const bgGen = F({ id: 'background-generator', name: 'Background Generator', desc: 'Wallpapers and hero backgrounds — aurora, sunset bands, layered waves, low-poly or dot grids — as PNG at screen sizes', icon: I.image, group: 'Patterns & textures', keywords: 'background generator wallpaper hero aurora waves low poly abstract png',
  action: 'Generate',
  fields: [fSel('style', 'Style', [['aurora', 'Aurora blobs'], ['sunset', 'Sunset bands'], ['waves', 'Layered waves'], ['lowpoly', 'Low-poly'], ['dots', 'Dot grid']]), fText('colors', 'Colours (comma-separated)', '#0f172a, #6366f1, #ec4899, #f59e0b'), fSel('size', 'Size', SIZES, '1920x1080'), fText('seed', 'Seed (optional)', '')],
  fn: async (o) => {
    const cs = String(o.colors).split(',').map((x) => x.trim()).filter(Boolean).map((x) => parseColor(x).rgb); if (cs.length < 2) fail('Add at least two colours');
    const r = rng(String(o.seed).trim() ? Number(o.seed) : undefined); const [W, H] = dims(o.size); const { c, g } = canvas(W, H); const hex = cs.map(toHex);
    g.fillStyle = hex[0]; g.fillRect(0, 0, W, H);
    if (o.style === 'aurora') for (let i = 0; i < 9; i++) { const x = r() * W, y = r() * H, R = (0.3 + r() * 0.5) * Math.max(W, H); const gr = g.createRadialGradient(x, y, 0, x, y, R); const cc = hex[1 + (i % (hex.length - 1))]; gr.addColorStop(0, cc + 'cc'); gr.addColorStop(1, cc + '00'); g.fillStyle = gr; g.fillRect(0, 0, W, H); }
    else if (o.style === 'sunset') { const gr = g.createLinearGradient(0, 0, 0, H); hex.forEach((x, i) => gr.addColorStop(i / (hex.length - 1), x)); g.fillStyle = gr; g.fillRect(0, 0, W, H); g.fillStyle = 'rgba(255,255,255,.18)'; g.beginPath(); g.arc(W / 2, H * 0.62, Math.min(W, H) * 0.22, 0, Math.PI * 2); g.fill(); }
    else if (o.style === 'waves') { const n = hex.length - 1; for (let i = 0; i < n; i++) { const base = H * (0.35 + (i / n) * 0.6); g.fillStyle = hex[i + 1]; g.beginPath(); g.moveTo(0, H); const a = 20 + r() * 60, f = 1 + r() * 2, ph = r() * 6; for (let x = 0; x <= W; x += 8) g.lineTo(x, base + Math.sin((x / W) * Math.PI * 2 * f + ph) * a); g.lineTo(W, H); g.closePath(); g.fill(); } }
    else if (o.style === 'lowpoly') { const cell = Math.max(W, H) / 12; const cols = Math.ceil(W / cell) + 1, rows = Math.ceil(H / cell) + 1; const P = (i: number, j: number) => [i * cell + (i && i < cols ? (r() - 0.5) * cell * 0.6 : 0), j * cell + (j && j < rows ? (r() - 0.5) * cell * 0.6 : 0)]; const grid = Array.from({ length: rows + 1 }, (_, j) => Array.from({ length: cols + 1 }, (_, i) => P(i, j)));
      const mix = (t: number) => { const s = t * (cs.length - 1), k = Math.min(cs.length - 2, Math.floor(s)), f = s - k; return toHex(cs[k].map((v, q) => v + (cs[k + 1][q] - v) * f) as RGB); };
      for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) { const [a, b, cc, d] = [grid[j][i], grid[j][i + 1], grid[j + 1][i], grid[j + 1][i + 1]]; for (const tri of [[a, b, d], [a, d, cc]]) { const cx = (tri[0][0] + tri[1][0] + tri[2][0]) / 3, cy = (tri[0][1] + tri[1][1] + tri[2][1]) / 3; g.fillStyle = mix(Math.max(0, Math.min(1, (cx / W + cy / H) / 2 + (r() - 0.5) * 0.08))); g.beginPath(); g.moveTo(tri[0][0], tri[0][1]); g.lineTo(tri[1][0], tri[1][1]); g.lineTo(tri[2][0], tri[2][1]); g.closePath(); g.fill(); g.strokeStyle = g.fillStyle; g.stroke(); } } }
    else { const gr = g.createLinearGradient(0, 0, W, H); hex.slice(1).forEach((x, i, a) => gr.addColorStop(i / Math.max(1, a.length - 1), x)); const s = Math.max(16, Math.round(Math.min(W, H) / 30)); for (let y = s / 2; y < H; y += s) for (let x = s / 2; x < W; x += s) { g.fillStyle = gr; g.beginPath(); g.arc(x, y, s * 0.16, 0, Math.PI * 2); g.fill(); } }
    return [await img(c, `background-${o.style}.png`, `PNG ${W} × ${H}`)];
  } });

export const DESIGN_TOOLS: (LiveTool | WidgetTool)[] = [colorPicker, paletteGen, gradient, shadow, radius, contrastCheck, typeScale, pairing, fontPreview, svgViewer, svgOpt, svgPng, svgInspect, spacing, textShadow, glass, neu, brutal, button, blob, cssNoise, clampGen, fluidType, cvdSim, bgGen, meshGrad, pattern, noiseTex, cssPattern, pxRem, vpUnits, grid8, golden];
