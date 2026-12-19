// Image tools, part 3: compose and create — combine and stitch, frames and mockups, icons and
// favicons, backgrounds, text on images, area redaction, GIFs, ASCII art and placeholders.
import { zipOutputs, type InputFile, type Output } from '../../lib/files';
import { parseColor, toHex } from '../../lib/color';
import { h } from '../../lib/dom';
import { baseName, boxBlur, canvasOf, cellMeans, data, decode, draw, encode, flatten, fromData, gif, ico, kb, lum, resample, type Fmt, type Src } from '../../lib/img';
import { I } from '../icons';
import type { Block, Field, LiveTool } from '../types';
import { fArea, fChk, fColor, fNum, fRange, fSel, fSeg, fText, fail, fileTool, formTool, note, stats, table } from './kit';
import { FONT_STACKS } from './design';
import { fitText, wrapLines } from './social';
import { S, aspect, crop, fmtFields, flip, imgTool, ratioOf, ratioRect, RATIOS, rotate } from './image-core';
import { NEUTRAL, adjustFields, adjustOf, applyAdjust, otsu, pixelateFx } from './image-fx';

type Opts = Record<string, any>;
const sc = (w: number) => Math.max(1, Math.min(4, w / 1000));
const bytesOf = async (b: Blob) => new Uint8Array(await b.arrayBuffer());
const imgBlock = async (c: HTMLCanvasElement, name: string, fmt: Fmt = 'png', label?: string, q = 92): Promise<Block> => { const { blob, ext } = await encode(c, fmt, q); const n = `${name}.${ext}`; return { t: 'image', blob, name: n, label: label ?? `${c.width}×${c.height} · ${kb(blob.size)}`, width: c.width, height: c.height, checker: ext !== 'jpg' }; };
const loadAll = async (files: InputFile[]) => { const r: { f: InputFile; s: ImageBitmap }[] = []; for (const f of files) r.push({ f, s: await decode(f.file, f.name) }); return r; };

// ---------- backgrounds shared by studio and mockups ----------
const GRADS: Record<string, [string, string, string]> = { sky: ['Sky', '#60a5fa', '#a78bfa'], sunset: ['Sunset', '#fb923c', '#ec4899'], mint: ['Mint', '#34d399', '#06b6d4'], night: ['Night', '#1e293b', '#4338ca'], peach: ['Peach', '#fde68a', '#fca5a5'], mono: ['Grey', '#e5e7eb', '#9ca3af'] };
const bgFields = (def = 'sky'): Field[] => [fSel('bg', 'Background', [...Object.entries(GRADS).map(([k, v]) => [k, v[0]] as [string, string]), ['solid', 'Solid colour'], ['none', 'Transparent']], def), { ...fColor('bgColor', 'Colour', '#f1f5f9'), showIf: (o: Opts) => o.bg === 'solid' } as Field];
function paintBg(g: CanvasRenderingContext2D, w: number, hh: number, o: Opts) {
  if (o.bg === 'none') return; if (o.bg === 'solid') { g.fillStyle = o.bgColor; g.fillRect(0, 0, w, hh); return; }
  const [, a, b] = GRADS[o.bg] ?? GRADS.sky; const gr = g.createLinearGradient(0, 0, w, hh); gr.addColorStop(0, a); gr.addColorStop(1, b); g.fillStyle = gr; g.fillRect(0, 0, w, hh);
}
function shadowed(g: CanvasRenderingContext2D, amount: number, s: number, fn: () => void) { if (amount > 0) { g.save(); g.shadowColor = `rgba(0,0,0,${0.12 + amount * 0.0028})`; g.shadowBlur = (8 + amount * 0.6) * s; g.shadowOffsetY = (4 + amount * 0.18) * s; fn(); g.restore(); } fn(); }
/** Put an image on a background with padding, rounded corners and a shadow. */
function onBackground(img: HTMLCanvasElement, o: Opts, padPct: number, radius: number, shadow: number, target?: number) {
  const s = sc(img.width); const pad = Math.round((Math.max(img.width, img.height) * padPct) / 100); let W = img.width + pad * 2, H = img.height + pad * 2;
  if (target) { if (W / H < target) W = Math.round(H * target); else H = Math.round(W / target); }
  const k = canvasOf(W, H); paintBg(k.g, W, H, o); const x = (W - img.width) / 2, y = (H - img.height) / 2;
  shadowed(k.g, shadow, s, () => { k.g.save(); k.g.beginPath(); k.g.roundRect(x, y, img.width, img.height, radius * s); k.g.clip(); k.g.drawImage(img, x, y); k.g.restore(); });
  return k.c;
}

// ---------- window frames ----------
export type FrameKind = 'mac' | 'windows' | 'browser';
export function frame(src: Src, kind: FrameKind, dark: boolean, title: string, url = ''): HTMLCanvasElement {
  const s = sc(src.width); const bar = Math.round((kind === 'windows' ? 32 : kind === 'browser' ? 46 : 30) * s); const r = (kind === 'windows' ? 8 : 12) * s;
  const W = src.width, H = src.height + bar; const k = canvasOf(W, H); const g = k.g;
  g.save(); g.beginPath(); g.roundRect(0, 0, W, H, r); g.clip();
  g.fillStyle = kind === 'browser' ? (dark ? '#35363a' : '#e8eaed') : kind === 'windows' ? (dark ? '#202020' : '#f3f3f3') : dark ? '#2b2b2d' : '#ececec'; g.fillRect(0, 0, W, bar);
  g.drawImage(src, 0, bar); g.restore();
  const ink = dark ? '#e5e5e5' : '#333333';
  if (kind !== 'windows') { ['#ff5f57', '#febc2e', '#28c840'].forEach((c, i) => { g.fillStyle = c; g.beginPath(); g.arc((18 + i * 20) * s, bar / 2, 6 * s, 0, Math.PI * 2); g.fill(); }); }
  if (kind === 'mac' && title) { g.fillStyle = ink; g.font = `600 ${13 * s}px system-ui, -apple-system, sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(title, W / 2, bar / 2, W - 160 * s); }
  if (kind === 'browser') {
    const x0 = 82 * s, pw = W - x0 - 16 * s, ph = 28 * s; g.fillStyle = dark ? '#202124' : '#ffffff'; g.beginPath(); g.roundRect(x0, (bar - ph) / 2, pw, ph, ph / 2); g.fill();
    g.strokeStyle = dark ? '#9aa0a6' : '#5f6368'; g.lineWidth = 1.4 * s; const lx = x0 + 14 * s, ly = bar / 2; g.strokeRect(lx - 4 * s, ly - 1 * s, 8 * s, 6 * s); g.beginPath(); g.arc(lx, ly - 1 * s, 3 * s, Math.PI, 0); g.stroke();
    g.fillStyle = dark ? '#e8eaed' : '#3c4043'; g.font = `${13 * s}px system-ui, sans-serif`; g.textAlign = 'left'; g.textBaseline = 'middle'; g.fillText(url || title, lx + 12 * s, bar / 2, pw - 40 * s);
  }
  if (kind === 'windows') {
    g.fillStyle = ink; g.font = `${12 * s}px "Segoe UI", system-ui, sans-serif`; g.textAlign = 'left'; g.textBaseline = 'middle'; g.fillText(title, 14 * s, bar / 2, W - 170 * s);
    g.strokeStyle = ink; g.lineWidth = 1 * s; const cw = 46 * s, cy = bar / 2, u = 5 * s;
    const cx = (i: number) => W - cw * (3 - i) + cw / 2;
    g.beginPath(); g.moveTo(cx(0) - u, cy); g.lineTo(cx(0) + u, cy); g.stroke(); g.strokeRect(cx(1) - u, cy - u, u * 2, u * 2);
    g.beginPath(); g.moveTo(cx(2) - u, cy - u); g.lineTo(cx(2) + u, cy + u); g.moveTo(cx(2) + u, cy - u); g.lineTo(cx(2) - u, cy + u); g.stroke();
  }
  return k.c;
}
const frameFields = (kind: FrameKind): Field[] => [fSeg('theme', 'Theme', [['light', 'Light'], ['dark', 'Dark']], 'light'), fText('title', kind === 'browser' ? 'Page title' : 'Window title', kind === 'browser' ? '' : 'Untitled'), ...(kind === 'browser' ? [fText('url', 'Address', 'example.com')] : []),
  ...bgFields('none').map((f) => (f.key === 'bg' ? ({ ...f, label: 'Put on a background' } as Field) : f)), fRange('pad', 'Padding', 8, 0, 30, 1, (v) => `${v}%`), fRange('shadow', 'Shadow', 40, 0, 100, 1)];
function frameTool(id: string, name: string, desc: string, kind: FrameKind, keywords: string) {
  return imgTool({ id, name, desc, icon: I.monitor, group: 'Frames & mockups', keywords, suffix: kind === 'browser' ? 'browser' : 'window', fields: frameFields(kind), fmt: 'png',
    op: (s, { o }) => { const f = frame(s, kind, o.theme === 'dark', o.title, o.url); return o.bg === 'none' && !Number(o.shadow) && !Number(o.pad) ? f : onBackground(f, o, Number(o.pad), kind === 'windows' ? 8 : 12, Number(o.shadow)); } });
}
const browser = frameTool('browser-mockup', 'Browser Mockup', 'Put a screenshot of a website inside a clean browser window, with your address in the bar', 'browser', 'browser mockup website screenshot frame chrome window url bar');
const macWin = frameTool('macos-window-frame', 'macOS Window Frame', 'Wrap a screenshot in a Mac-style window with the red, yellow and green buttons', 'mac', 'macos window frame mac screenshot traffic lights app window');
const winWin = frameTool('windows-window-frame', 'Windows Window Frame', 'Wrap a screenshot in a Windows-style window with minimise, maximise and close', 'windows', 'windows window frame screenshot app window title bar');

const studio = imgTool({ id: 'screenshot-studio', name: 'Screenshot Studio', desc: 'Make screenshots look polished: a soft background, padding, rounded corners, a shadow and an optional window frame', icon: I.sparkles, group: 'Frames & mockups', keywords: 'screenshot studio beautify screenshot background padding shadow rounded mockup share', suffix: 'studio', fmt: 'png',
  fields: [...bgFields('sky'), fRange('pad', 'Padding', 10, 0, 40, 1, (v) => `${v}%`), fRange('radius', 'Corner radius', 14, 0, 60, 1), fRange('shadow', 'Shadow', 60, 0, 100, 1), fSel('frame', 'Window', [['none', 'None'], ['mac', 'macOS'], ['windows', 'Windows'], ['browser', 'Browser']], 'none'),
    { ...fText('title', 'Title / address', 'example.com'), showIf: (o: Opts) => o.frame !== 'none' } as Field, { ...fSeg('theme', 'Window theme', [['light', 'Light'], ['dark', 'Dark']], 'light'), showIf: (o: Opts) => o.frame !== 'none' } as Field, fSel('ratio', 'Canvas shape', [['auto', 'Fit the screenshot'], ['16:9', '16:9'], ['1:1', 'Square'], ['4:5', '4:5'], ['1.91:1', '1.91:1']], 'auto')],
  op: (s, { o }) => { const f = o.frame === 'none' ? draw(s).c : frame(s, o.frame, o.theme === 'dark', o.title, o.title); return onBackground(f, o, Number(o.pad), o.frame === 'none' ? Number(o.radius) : o.frame === 'windows' ? 8 : 12, Number(o.shadow), o.ratio === 'auto' ? undefined : ratioOf(o)); } });

// ---------- device mockups ----------
const PHONE: Record<string, [string, string, string]> = { black: ['Black', '#111114', '#3a3a3f'], silver: ['Silver', '#dfe2e6', '#b9bec6'], white: ['White', '#f8f8f8', '#d8d8d8'], blue: ['Blue', '#1f2a44', '#3d4d70'] };
function phone(src: Src, o: Opts): HTMLCanvasElement {
  // A wide screenshot goes in a phone turned on its side: draw it upright, then turn it back.
  if (src.width > src.height) return rotate(phone(rotate(src, -90), o), 90);
  const sw = Math.min(1200, src.width), sh = Math.round((src.height * sw) / src.width); const b = Math.round(sw * 0.045), R = sw * 0.15; const W = sw + b * 2, H = sh + b * 2; const btn = Math.round(sw * 0.012);
  const k = canvasOf(W + btn * 2, H); const g = k.g; const [, body, edge] = PHONE[o.color] ?? PHONE.black; const x0 = btn;
  g.fillStyle = edge; for (const [x, y, hh] of [[x0 + W - 1, H * 0.22, H * 0.11], [0, H * 0.18, H * 0.06], [0, H * 0.27, H * 0.09], [0, H * 0.38, H * 0.09]] as [number, number, number][]) { g.beginPath(); g.roundRect(x, y, btn + 1, hh, btn / 2); g.fill(); }
  g.fillStyle = edge; g.beginPath(); g.roundRect(x0, 0, W, H, R); g.fill(); g.fillStyle = body; g.beginPath(); g.roundRect(x0 + b * 0.25, b * 0.25, W - b * 0.5, H - b * 0.5, R - b * 0.25); g.fill();
  g.save(); g.beginPath(); g.roundRect(x0 + b, b, sw, sh, R - b); g.clip(); g.drawImage(src, x0 + b, b, sw, sh); g.restore();
  g.fillStyle = '#000';
  if (o.notch === 'island') { const iw = sw * 0.3, ih = sw * 0.085; g.beginPath(); g.roundRect(x0 + W / 2 - iw / 2, b + sw * 0.03, iw, ih, ih / 2); g.fill(); }
  else if (o.notch === 'notch') { const nw = sw * 0.45, nh = sw * 0.075; g.beginPath(); g.roundRect(x0 + W / 2 - nw / 2, b - nh, nw, nh * 2, nh * 0.6); g.fill(); }
  else if (o.notch === 'punch') { g.beginPath(); g.arc(x0 + W / 2, b + sw * 0.05, sw * 0.022, 0, Math.PI * 2); g.fill(); }
  return k.c;
}
function laptop(src: Src, o: Opts) {
  const sw = Math.min(1800, src.width), sh = Math.round((src.height * sw) / src.width); const b = Math.round(sw * 0.03), bb = Math.round(sw * 0.045); const LW = sw + b * 2, LH = sh + b + bb;
  const baseW = Math.round(LW * 1.16), baseH = Math.round(sw * 0.04); const W = baseW, H = LH + baseH; const k = canvasOf(W, H); const g = k.g; const lx = (W - LW) / 2;
  const lid = o.color === 'silver' ? '#c9ccd1' : '#2b2c30', bezel = '#0b0b0d', deck = o.color === 'silver' ? ['#e3e5e8', '#b5b9bf'] : ['#4a4b50', '#26272a'];
  g.fillStyle = lid; g.beginPath(); g.roundRect(lx, 0, LW, LH, sw * 0.022); g.fill(); g.fillStyle = bezel; g.beginPath(); g.roundRect(lx + b * 0.18, b * 0.18, LW - b * 0.36, LH - b * 0.18, sw * 0.018); g.fill();
  g.drawImage(src, lx + b, b, sw, sh); g.fillStyle = '#1d1d20'; g.beginPath(); g.arc(W / 2, b / 2, Math.max(2, sw * 0.003), 0, Math.PI * 2); g.fill();
  const gr = g.createLinearGradient(0, LH, 0, H); gr.addColorStop(0, deck[0]); gr.addColorStop(1, deck[1]); g.fillStyle = gr; g.beginPath(); g.moveTo(0, LH); g.lineTo(W, LH); g.lineTo(W - baseH * 0.6, H); g.lineTo(baseH * 0.6, H); g.closePath(); g.fill();
  g.fillStyle = 'rgba(0,0,0,0.18)'; g.beginPath(); g.roundRect(W / 2 - sw * 0.08, LH, sw * 0.16, baseH * 0.35, [0, 0, baseH * 0.3, baseH * 0.3]); g.fill();
  return k.c;
}
const mockupFields = (colors: [string, string][], extra: Field[] = []): Field[] => [fSel('color', 'Colour', colors, colors[0][0]), ...extra, ...bgFields('sky'), fRange('pad', 'Padding', 8, 0, 30, 1, (v) => `${v}%`), fRange('shadow', 'Shadow', 50, 0, 100, 1)];
const place = (dev: HTMLCanvasElement, o: Opts) => { const pad = Math.round((Math.max(dev.width, dev.height) * Number(o.pad)) / 100); const k = canvasOf(dev.width + pad * 2, dev.height + pad * 2); paintBg(k.g, k.c.width, k.c.height, o); shadowed(k.g, Number(o.shadow), sc(dev.width), () => k.g.drawImage(dev, pad, pad)); return k.c; };
const phoneMock = imgTool({ id: 'phone-mockup', name: 'Phone Mockup', desc: 'Show an app screenshot on a modern phone, with a notch or island, on a background of your choice', icon: I.smartphone, group: 'Frames & mockups', keywords: 'phone mockup iphone android screenshot device frame app store marketing', suffix: 'phone', fmt: 'png',
  fields: mockupFields(Object.entries(PHONE).map(([k, v]) => [k, v[0]]), [fSeg('notch', 'Top of screen', [['island', 'Island'], ['notch', 'Notch'], ['punch', 'Camera hole'], ['none', 'None']], 'island')]), op: (s, { o }) => place(phone(s, o), o) });
const laptopMock = imgTool({ id: 'laptop-mockup', name: 'Laptop Mockup', desc: 'Show a website or app screenshot on a laptop screen, ready for a portfolio or landing page', icon: I.monitor, group: 'Frames & mockups', keywords: 'laptop mockup macbook screenshot device frame website portfolio', suffix: 'laptop', fmt: 'png',
  fields: mockupFields([['space', 'Space grey'], ['silver', 'Silver']]), op: (s, { o }) => place(laptop(s, o), o) });

// ---------- borders and shapes ----------
const border = imgTool({ id: 'add-border-and-frame', name: 'Add Border & Frame', desc: 'Add a plain border, a gallery mat, a Polaroid-style frame or a double line around a picture', icon: I.frame, group: 'Edit', keywords: 'add border frame photo picture polaroid mat passe-partout outline', suffix: 'framed',
  fields: [fSel('style', 'Style', [['solid', 'Plain border'], ['polaroid', 'Instant photo (wide bottom)'], ['mat', 'Gallery mat with inner line'], ['double', 'Double line']], 'solid'), fRange('size', 'Border size', 4, 0.5, 30, 0.5, (v) => `${v}%`), fColor('color', 'Colour', '#ffffff'), { ...fColor('line', 'Line colour', '#111111'), showIf: (o: Opts) => o.style === 'mat' || o.style === 'double' } as Field, fRange('radius', 'Corner radius', 0, 0, 20, 0.5, (v) => `${v}%`), ...(['caption'] as const).map((k) => ({ ...fText(k, 'Caption under the photo', ''), showIf: (o: Opts) => o.style === 'polaroid' }) as Field)],
  op: (s, { o }) => {
    const m = Math.max(s.width, s.height); const b = Math.max(1, Math.round((m * Number(o.size)) / 100)); const bottom = o.style === 'polaroid' ? b * 4 : b; const W = s.width + 2 * b, H = s.height + b + bottom;
    const k = canvasOf(W, H); const g = k.g; const rad = (Math.min(W, H) * Number(o.radius)) / 100;
    g.fillStyle = o.color; g.beginPath(); g.roundRect(0, 0, W, H, rad); g.fill(); g.save(); g.beginPath(); g.roundRect(b, b, s.width, s.height, Math.max(0, rad - b)); g.clip(); g.drawImage(s, b, b); g.restore();
    if (o.style === 'mat') { g.strokeStyle = o.line; g.lineWidth = Math.max(1, b * 0.04); const i = b * 0.55; g.strokeRect(b - i, b - i, s.width + 2 * i, s.height + 2 * i); }
    if (o.style === 'double') { g.strokeStyle = o.line; g.lineWidth = Math.max(1, b * 0.12); g.strokeRect(b * 0.25, b * 0.25, W - b * 0.5, H - b * 0.5); g.strokeRect(b * 0.75, b * 0.75, W - b * 1.5, H - b * 1.5); }
    if (o.style === 'polaroid' && o.caption) { g.fillStyle = lum(...parseColor(o.color).rgb) > 128 ? '#222' : '#eee'; const px = Math.round(bottom * 0.28); g.font = `${px}px "Segoe Print", "Bradley Hand", "Comic Sans MS", cursive`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(o.caption, W / 2, b + s.height + bottom / 2, W - 2 * b); }
    return k.c;
  } });
const rounded = imgTool({ id: 'rounded-corners', name: 'Rounded Corners', desc: 'Round off the corners of any image, with transparent (or coloured) corners', icon: I.square, group: 'Edit', keywords: 'rounded corners image round edges radius transparent png app icon', suffix: 'rounded', fmt: 'png',
  fields: [fRange('radius', 'Radius', 8, 0, 50, 0.5, (v) => `${v}%`), fChk('fill', 'Fill the corners with a colour', false), { ...fColor('bg', 'Corner colour', '#ffffff'), showIf: (o: Opts) => !!o.fill } as Field],
  op: (s, { o }) => { const k = canvasOf(s.width, s.height); if (o.fill) { k.g.fillStyle = o.bg; k.g.fillRect(0, 0, s.width, s.height); } k.g.beginPath(); k.g.roundRect(0, 0, s.width, s.height, (Math.min(s.width, s.height) * Number(o.radius)) / 100); k.g.clip(); k.g.drawImage(s, 0, 0); return k.c; } });
const circle = imgTool({ id: 'circle-crop', name: 'Circle Crop', desc: 'Crop an image to a circle (or oval) with a transparent background — and an optional outline', icon: I.circle, group: 'Edit', keywords: 'circle crop round image avatar profile transparent png oval', suffix: 'circle', fmt: 'png',
  fields: [fSeg('shape', 'Shape', [['circle', 'Circle'], ['oval', 'Oval (whole image)']], 'circle'), fRange('px', 'Position: left ↔ right', 50, 0, 100, 1, (v) => `${v}%`), fRange('py', 'Position: top ↔ bottom', 50, 0, 100, 1, (v) => `${v}%`), fRange('ring', 'Outline', 0, 0, 10, 0.5, (v) => `${v}%`), fColor('ringColor', 'Outline colour', '#ffffff')],
  op: (s, { o }) => {
    const r = o.shape === 'circle' ? ratioRect(s.width, s.height, 1, Number(o.px), Number(o.py)) : { x: 0, y: 0, w: s.width, h: s.height }; const W = Math.round(r.w), H = Math.round(r.h); const k = canvasOf(W, H); const g = k.g;
    const ring = (Math.min(W, H) * Number(o.ring)) / 100; g.beginPath(); g.ellipse(W / 2, H / 2, W / 2, H / 2, 0, 0, Math.PI * 2); g.save(); g.clip(); g.drawImage(s, r.x, r.y, r.w, r.h, 0, 0, W, H); g.restore();
    if (ring) { g.strokeStyle = o.ringColor; g.lineWidth = ring; g.beginPath(); g.ellipse(W / 2, H / 2, W / 2 - ring / 2, H / 2 - ring / 2, 0, 0, Math.PI * 2); g.stroke(); }
    return k.c;
  } });

// ---------- combine ----------
type Placed = { s: Src; w: number; h: number };
function layoutRow(items: Placed[], gap: number, vertical: boolean, align: string) {
  const W = vertical ? Math.max(...items.map((x) => x.w)) : items.reduce((a, x) => a + x.w, 0) + gap * (items.length - 1);
  const H = vertical ? items.reduce((a, x) => a + x.h, 0) + gap * (items.length - 1) : Math.max(...items.map((x) => x.h));
  let p = 0; return { W, H, pos: items.map((x) => { const off = align === 'start' ? 0 : align === 'end' ? (vertical ? W - x.w : H - x.h) : (vertical ? (W - x.w) / 2 : (H - x.h) / 2); const r = vertical ? { x: off, y: p } : { x: p, y: off }; p += (vertical ? x.h : x.w) + gap; return r; }) };
}
function sized(list: { s: Src }[], match: string, vertical: boolean): Placed[] {
  if (match === 'none') return list.map(({ s }) => ({ s, w: s.width, h: s.height }));
  const T = match === 'max' ? Math.max(...list.map(({ s }) => (vertical ? s.width : s.height))) : Math.min(...list.map(({ s }) => (vertical ? s.width : s.height)));
  return list.map(({ s }) => { const k = T / (vertical ? s.width : s.height); return { s, w: Math.round(s.width * k), h: Math.round(s.height * k) }; });
}
async function combineOut(c: HTMLCanvasElement, o: Opts, name: string, n: number): Promise<Block[]> {
  const fmt = (o.fmt === 'same' ? 'png' : o.fmt) as Fmt; return [await imgBlock(c, name, fmt, undefined, Number(o.q) || 90), stats([['Images', n], ['Size', `${c.width} × ${c.height}`], ['Aspect', aspect(c.width, c.height)]])];
}
const combFields = (dir: string, match: string, gap: number): Field[] => [fSeg('dir', 'Arrange', [['h', 'Side by side'], ['v', 'Top to bottom'], ['grid', 'Grid']], dir), { ...fNum('cols', 'Columns', 2, { min: 1, max: 20 }), showIf: (o: Opts) => o.dir === 'grid' } as Field,
  fSel('match', 'Match sizes', [['min', 'Shrink to the smallest'], ['max', 'Grow to the largest'], ['none', 'Keep original sizes']], match), fNum('gap', 'Gap (px)', gap, { min: 0, max: 500 }), fColor('bgc', 'Gap & background colour', '#ffffff'), fChk('transparent', 'Transparent background', false), fSeg('align', 'Align', [['start', 'Start'], ['center', 'Centre'], ['end', 'End']], 'center'), ...fmtFields('png')];
function combine(list: { s: Src }[], o: Opts) {
  const gap = Math.max(0, Number(o.gap) || 0); let W: number, H: number; let pos: { x: number; y: number }[]; let items: Placed[];
  if (o.dir === 'grid') {
    const cols = Math.max(1, Math.min(list.length, Math.round(Number(o.cols)) || 2)); const cell = Math.min(...list.map(({ s }) => Math.max(s.width, s.height))); const cw = cell, ch = cell;
    items = list.map(({ s }) => { const k = Math.min(cw / s.width, ch / s.height); return { s, w: Math.round(s.width * k), h: Math.round(s.height * k) }; });
    const rows = Math.ceil(list.length / cols); W = cols * cw + gap * (cols - 1); H = rows * ch + gap * (rows - 1); pos = items.map((x, i) => ({ x: (i % cols) * (cw + gap) + (cw - x.w) / 2, y: Math.floor(i / cols) * (ch + gap) + (ch - x.h) / 2 }));
  } else { items = sized(list, o.match, o.dir === 'v'); ({ W, H, pos } = layoutRow(items, gap, o.dir === 'v', o.align)); }
  const k = canvasOf(W, H); if (!o.transparent) { k.g.fillStyle = o.bgc || '#ffffff'; k.g.fillRect(0, 0, W, H); } k.g.imageSmoothingQuality = 'high';
  items.forEach((x, i) => k.g.drawImage(x.s, pos[i].x, pos[i].y, x.w, x.h)); return k.c;
}
const combineTool = (id: string, name: string, desc: string, keywords: string, dir: string, match: string, gap: number, extra: Field[] = []) => fileTool(S, { id, name, desc, icon: I.images, group: 'Combine', keywords, accept: 'image', multiple: true, minFiles: 2, fields: [...extra, ...combFields(dir, match, gap)],
  fn: async (ctx) => { const list = await loadAll(ctx.files); const o = ctx.opts; const c = o.overlap && o.dir === 'v' ? stitchScroll(list.map((x) => x.s), o) : combine(list, o); return combineOut(c, o, id.includes('stitch') ? 'stitched' : 'combined', list.length); } });
/** Join scrolling screenshots: matching overlap is removed, and fixed headers/footers aren't repeated. */
export function stitchScroll(srcs: Src[], o: Opts): HTMLCanvasElement {
  const W = Math.min(...srcs.map((s) => s.width)); const imgs = srcs.map((s) => (s.width === W ? draw(s).c : resample(s, W, Math.round((s.height * W) / s.width))));
  const rowsOf = (c: HTMLCanvasElement) => { const d = data(c).data; const out: number[] = []; for (let y = 0; y < c.height; y++) { let hsh = 0; for (let x = 0; x < W; x += Math.max(1, (W / 64) | 0)) { const i = (y * W + x) * 4; hsh = (Math.imul(hsh, 31) + ((d[i] >> 3) << 10 | (d[i + 1] >> 3) << 5 | d[i + 2] >> 3)) | 0; } out.push(hsh); } return out; };
  const R = imgs.map(rowsOf); const pieces: [HTMLCanvasElement, number, number][] = []; let prevFooter = 0;
  for (let i = 0; i < imgs.length; i++) {
    if (i === 0) { pieces.push([imgs[0], 0, imgs[0].height]); continue; }
    const a = R[i - 1], b = R[i]; let head = 0; while (head < Math.min(a.length, b.length) - 1 && a[head] === b[head]) head++;
    let foot = 0; while (foot < Math.min(a.length, b.length) - head - 1 && a[a.length - 1 - foot] === b[b.length - 1 - foot]) foot++;
    if (head > a.length * 0.6) head = 0; if (foot > a.length * 0.4) foot = 0;
    const aEnd = a.length - foot; let best = 0;
    for (let k = Math.min(aEnd - head, b.length - head - foot); k >= 8; k--) { let same = 0; for (let j = 0; j < k; j += 2) if (a[aEnd - k + j] === b[head + j]) same++; if (same >= (k / 2) * 0.97) { best = k; break; } }
    const last = pieces[pieces.length - 1]; last[2] = Math.max(last[1], last[2] - foot - (i - 1 === 0 ? 0 : 0)); prevFooter = foot;
    pieces.push([imgs[i], head + best, imgs[i].height]);
  }
  void prevFooter;
  const gap = Number(o.gap) || 0; const H = pieces.reduce((s, p) => s + (p[2] - p[1]), 0) + gap * (pieces.length - 1); const k = canvasOf(W, H); k.g.fillStyle = o.bgc || '#fff'; k.g.fillRect(0, 0, W, H);
  let y = 0; for (const [c, y0, y1] of pieces) { k.g.drawImage(c, 0, y0, W, y1 - y0, 0, y, W, y1 - y0); y += y1 - y0 + gap; }
  return k.c;
}
const combiner = combineTool('image-combiner', 'Image Combiner', 'Join images side by side, top to bottom or in a grid — matched sizes, gaps and a background colour', 'image combiner merge join combine photos side by side grid collage', 'h', 'min', 0);
const stitchV = combineTool('stitch-screenshots-vertical', 'Stitch Screenshots (Vertical)', 'Join phone or web screenshots into one tall image — overlapping parts of scrolling screenshots are removed', 'stitch screenshots vertical long screenshot scrolling join chat conversation', 'v', 'min', 0, [fChk('overlap', 'Remove overlap (scrolling screenshots)', true)]);
const stitchH = combineTool('stitch-images-side-by-side', 'Stitch Images (Side by Side)', 'Put two or more images next to each other at the same height — before/after, comparisons, panoramas', 'stitch images side by side horizontal before after comparison join', 'h', 'min', 8);

const contact = fileTool(S, { id: 'contact-sheet', name: 'Contact Sheet', desc: 'A grid of thumbnails with file names — to review a shoot, share choices, or print an index', icon: I.layout, group: 'Combine', keywords: 'contact sheet thumbnails grid photo index proof sheet overview print', accept: 'image', multiple: true,
  fields: [fNum('cols', 'Columns', 4, { min: 1, max: 12 }), fNum('thumb', 'Thumbnail size (px)', 300, { min: 60, max: 1200 }), fText('title', 'Title', 'Contact sheet'), fChk('names', 'Show file names', true), fChk('info', 'Show sizes', true), fSeg('theme', 'Sheet', [['light', 'White'], ['dark', 'Dark']], 'light'), fSeg('fmt', 'Save as', [['png', 'PNG'], ['jpg', 'JPG']], 'jpg')],
  fn: async (ctx) => {
    const o = ctx.opts; const list = await loadAll(ctx.files); const cols = Math.max(1, Math.min(12, Number(o.cols) || 4)), T = Math.max(60, Math.min(1200, Number(o.thumb) || 300)); const pad = Math.round(T * 0.08), capH = o.names || o.info ? Math.round(T * (o.names && o.info ? 0.22 : 0.12)) : 0, head = o.title ? Math.round(T * 0.3) : 0;
    const rows = Math.ceil(list.length / cols); const W = cols * T + (cols + 1) * pad, H = head + rows * (T + capH) + (rows + 1) * pad; const k = canvasOf(W, H); const g = k.g; const dark = o.theme === 'dark';
    g.fillStyle = dark ? '#18181b' : '#ffffff'; g.fillRect(0, 0, W, H); g.fillStyle = dark ? '#f4f4f5' : '#111'; g.textBaseline = 'top';
    if (o.title) { g.font = `700 ${Math.round(head * 0.45)}px system-ui, sans-serif`; g.fillText(o.title, pad, pad + head * 0.15); g.font = `${Math.round(head * 0.22)}px system-ui, sans-serif`; g.textAlign = 'right'; g.fillText(`${list.length} images`, W - pad, pad + head * 0.32); g.textAlign = 'left'; }
    list.forEach(({ f, s }, i) => {
      const x = pad + (i % cols) * (T + pad), y = head + pad + Math.floor(i / cols) * (T + capH + pad); const kk = Math.min(T / s.width, T / s.height); const w = s.width * kk, hh = s.height * kk;
      g.fillStyle = dark ? '#27272a' : '#f4f4f5'; g.fillRect(x, y, T, T); g.drawImage(s, x + (T - w) / 2, y + (T - hh) / 2, w, hh);
      g.fillStyle = dark ? '#d4d4d8' : '#333'; const fs = Math.max(9, Math.round(T * 0.07)); g.font = `${fs}px system-ui, sans-serif`; let ty = y + T + fs * 0.4;
      if (o.names) { let n = f.name; while (n.length > 3 && g.measureText(n).width > T) n = n.slice(0, -2); if (n !== f.name) n = n.slice(0, -1) + '…'; g.fillText(n, x, ty); ty += fs * 1.3; }
      if (o.info) { g.fillStyle = dark ? '#a1a1aa' : '#777'; g.fillText(`${s.width}×${s.height} · ${kb(f.size)}`, x, ty); }
    });
    return [await imgBlock(k.c, 'contact-sheet', o.fmt, undefined, 88), stats([['Images', list.length], ['Sheet', `${W} × ${H}`]])];
  } });
const sprite = fileTool(S, { id: 'sprite-sheet-generator', name: 'Sprite Sheet Generator', desc: 'Pack icons or animation frames into one sprite sheet, with the CSS and JSON that point to each one', icon: I.layout, group: 'Combine', keywords: 'sprite sheet generator css sprites texture atlas game frames icons json', accept: 'image', multiple: true,
  fields: [fNum('cols', 'Columns (0 = automatic)', 0, { min: 0, max: 64 }), fNum('pad', 'Padding between (px)', 2, { min: 0, max: 64 }), fText('prefix', 'CSS class prefix', 'sprite')],
  fn: async (ctx) => {
    const o = ctx.opts; const list = await loadAll(ctx.files); const n = list.length; const cols = Number(o.cols) > 0 ? Math.min(n, Number(o.cols)) : Math.ceil(Math.sqrt(n)); const pad = Math.max(0, Number(o.pad) || 0);
    const cw = Math.max(...list.map((x) => x.s.width)), ch = Math.max(...list.map((x) => x.s.height)); const rows = Math.ceil(n / cols); const W = cols * cw + (cols - 1) * pad, H = rows * ch + (rows - 1) * pad; const k = canvasOf(W, H);
    const pre = String(o.prefix || 'sprite').replace(/[^\w-]/g, '-'); const frames: Record<string, unknown> = {}; const css: string[] = [`.${pre} { background-image: url("${pre}.png"); background-repeat: no-repeat; display: inline-block; }`]; const used = new Set<string>();
    list.forEach(({ f, s }, i) => { const x = (i % cols) * (cw + pad), y = Math.floor(i / cols) * (ch + pad); k.g.drawImage(s, x, y); let nm = baseName(f.name).replace(/[^\w-]+/g, '-').toLowerCase() || `frame-${i + 1}`; while (used.has(nm)) nm += '-' + (i + 1); used.add(nm);
      frames[f.name] = { frame: { x, y, w: s.width, h: s.height }, sourceSize: { w: s.width, h: s.height } }; css.push(`.${pre}-${nm} { width: ${s.width}px; height: ${s.height}px; background-position: ${-x}px ${-y}px; }`); });
    const json = JSON.stringify({ frames, meta: { image: `${pre}.png`, size: { w: W, h: H }, format: 'RGBA8888', scale: '1' } }, null, 2);
    const { blob } = await encode(k.c, 'png'); const png = await bytesOf(blob);
    return [{ t: 'image', blob, name: `${pre}.png`, label: `${W}×${H} · ${n} sprites`, width: W, height: H, checker: true }, { t: 'file', output: zipOutputs([{ name: `${pre}.png`, mime: 'image/png', bytes: png }, { name: `${pre}.json`, mime: 'application/json', bytes: new TextEncoder().encode(json) }, { name: `${pre}.css`, mime: 'text/css', bytes: new TextEncoder().encode(css.join('\n')) }], `${pre}-sheet.zip`), label: 'PNG + JSON + CSS (ZIP)' },
      { t: 'text', value: css.join('\n'), label: 'CSS', mono: true, name: `${pre}.css` }, { t: 'text', value: json, label: 'JSON (frames)', mono: true, name: `${pre}.json` }];
  } });

// ---------- GIF ----------
export const gifMaker = fileTool(S, { id: 'gif-maker', name: 'GIF Maker', desc: 'Turn a set of images into an animated GIF — frame time, looping, size and a boomerang option', icon: I.play, group: 'Create', keywords: 'gif maker animated gif creator images to gif slideshow animation frames', accept: 'image', multiple: true, minFiles: 2, action: 'Make GIF',
  fields: [fNum('delay', 'Time per frame (ms)', 500, { min: 20, max: 10000 }), fNum('width', 'Width (px)', 480, { min: 16, max: 1600 }), fSel('loop', 'Repeat', [['0', 'Forever'], ['1', 'Play twice'], ['-1', 'Play once']], '0'), fChk('boomerang', 'Boomerang (play forwards then back)', false), fSel('fit', 'Different sizes', [['contain', 'Fit inside (bars)'], ['cover', 'Fill & crop']], 'contain'), fColor('bgc', 'Bar colour', '#ffffff'), fNum('colors', 'Colours per frame', 256, { min: 2, max: 256 })],
  fn: async (ctx) => {
    const o = ctx.opts; const list = await loadAll(ctx.files); const W = Math.max(16, Math.min(1600, Math.round(Number(o.width)) || 480)); const first = list[0].s; const H = Math.max(1, Math.round((first.height * W) / first.width));
    let frames = list.map(({ s }) => { const k = canvasOf(W, H); k.g.fillStyle = o.bgc; k.g.fillRect(0, 0, W, H); const kk = o.fit === 'cover' ? Math.max(W / s.width, H / s.height) : Math.min(W / s.width, H / s.height); const r = resample(s, Math.max(1, Math.round(s.width * kk)), Math.max(1, Math.round(s.height * kk))); k.g.drawImage(r, (W - r.width) / 2, (H - r.height) / 2); return { c: k.c, delay: Number(o.delay) || 500 }; });
    if (o.boomerang && frames.length > 2) frames = [...frames, ...frames.slice(1, -1).reverse()];
    ctx.progress(0.5, 'Encoding');
    const bytes = await gif(frames, { loop: Number(o.loop), colors: Number(o.colors) || 256 }); const blob = new Blob([bytes as Uint8Array<ArrayBuffer>], { type: 'image/gif' });
    return [{ t: 'image', blob, name: 'animation.gif', label: `${W}×${H} · ${frames.length} frames · ${kb(blob.size)}`, width: W, height: H }, stats([['Frames', frames.length], ['Length', `${((frames.length * (Number(o.delay) || 500)) / 1000).toFixed(2)} s`], ['Size', `${W} × ${H}`], ['File', kb(blob.size)]])];
  } });

// ---------- icons ----------
async function pngOf(c: HTMLCanvasElement, name: string) { const { blob } = await encode(c, 'png'); return { name, mime: 'image/png', bytes: await bytesOf(blob), blob }; }
type Painter = (n: number) => HTMLCanvasElement;
const fromImage = (s: Src, o: Opts): Painter => (n) => {
  const k = canvasOf(n, n); const pad = Math.round((n * (Number(o.pad) || 0)) / 100); const shape = o.shape ?? 'square'; const r = shape === 'circle' ? n / 2 : shape === 'rounded' ? n * 0.22 : 0;
  k.g.beginPath(); k.g.roundRect(0, 0, n, n, r); k.g.clip(); if (o.fill) { k.g.fillStyle = o.bgc; k.g.fillRect(0, 0, n, n); }
  const avail = n - pad * 2; const kk = Math.min(avail / s.width, avail / s.height); const im = resample(s, Math.max(1, Math.round(s.width * kk)), Math.max(1, Math.round(s.height * kk))); k.g.drawImage(im, (n - im.width) / 2, (n - im.height) / 2); return k.c;
};
async function faviconSet(paint: Painter, name: string) {
  const files = [await pngOf(paint(16), 'favicon-16x16.png'), await pngOf(paint(32), 'favicon-32x32.png'), await pngOf(paint(180), 'apple-touch-icon.png'), await pngOf(paint(192), 'android-chrome-192x192.png'), await pngOf(paint(512), 'android-chrome-512x512.png')];
  const icoBytes = await ico([paint(16), paint(32), paint(48)]); const manifest = JSON.stringify({ name, short_name: name, icons: [{ src: '/android-chrome-192x192.png', sizes: '192x192', type: 'image/png' }, { src: '/android-chrome-512x512.png', sizes: '512x512', type: 'image/png' }], theme_color: '#ffffff', background_color: '#ffffff', display: 'standalone' }, null, 2);
  const html = `<link rel="icon" href="/favicon.ico" sizes="48x48">\n<link rel="icon" type="image/png" sizes="32x32" href="/favicon-32x32.png">\n<link rel="icon" type="image/png" sizes="16x16" href="/favicon-16x16.png">\n<link rel="apple-touch-icon" sizes="180x180" href="/apple-touch-icon.png">\n<link rel="manifest" href="/site.webmanifest">`;
  const all: Output[] = [{ name: 'favicon.ico', mime: 'image/x-icon', bytes: icoBytes }, ...files.map(({ name: n, mime, bytes }) => ({ name: n, mime, bytes })), { name: 'site.webmanifest', mime: 'application/manifest+json', bytes: new TextEncoder().encode(manifest) }, { name: 'favicon-snippet.html', mime: 'text/html', bytes: new TextEncoder().encode(html) }];
  const preview = canvasOf(16 + 32 + 180 + 192 + 5 * 20, 192); let x = 0; for (const n of [16, 32, 180, 192]) { preview.g.drawImage(paint(n), x, 192 - n); x += n + 20; }
  return [{ t: 'file', output: zipOutputs(all, 'favicons.zip'), label: `${all.length} files: ICO, PNGs, manifest, HTML (ZIP)` }, { t: 'image', blob: (await encode(preview.c, 'png')).blob, name: 'favicon-preview.png', label: '16, 32, 180 and 192 px', checker: true },
    { t: 'text', value: html, label: 'Add to your <head>', mono: true }, table(['File', 'Size'], all.map((f) => [f.name, kb(f.bytes.length)]))] as Block[];
}
const iconFields = (fill = false): Field[] => [fSeg('shape', 'Shape', [['square', 'Square'], ['rounded', 'Rounded'], ['circle', 'Circle']], 'square'), fRange('pad', 'Padding', 0, 0, 30, 1, (v) => `${v}%`), fChk('fill', 'Fill the background', fill), { ...fColor('bgc', 'Background', '#ffffff'), showIf: (o: Opts) => !!o.fill } as Field];
const favicon = fileTool(S, { id: 'favicon-generator', name: 'Favicon Generator', desc: 'Every favicon a website needs from one image: ICO, PNGs, Apple touch icon, Android icons, manifest and the HTML', icon: I.star, group: 'Icons', keywords: 'favicon generator ico website icon apple touch icon manifest png', accept: 'image', label: 'Image (square works best)', fields: [fText('name', 'Site name (for the manifest)', 'My Site'), ...iconFields()],
  fn: async (ctx) => { const s = await decode(ctx.files[0].file, ctx.files[0].name); return [...(await faviconSet(fromImage(s, ctx.opts), ctx.opts.name || 'My Site')), ...(s.width !== s.height ? [note(`Your image is ${s.width}×${s.height}; it was centred in a square.`)] : [])]; } });
const letterPainter = (o: Opts): Painter => (n) => {
  const k = canvasOf(n, n); const g = k.g; const r = o.shape === 'circle' ? n / 2 : o.shape === 'rounded' ? n * 0.22 : 0; g.beginPath(); g.roundRect(0, 0, n, n, r); g.fillStyle = o.bgc; g.fill();
  const text = String(o.text || 'A').trim().slice(0, 4) || 'A'; const fam = FONT_STACKS[Number(o.font)]?.[0] ?? FONT_STACKS[0][0]; let px = n * 0.9; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = o.fg;
  const font = (p: number) => `${o.weight === 'bold' ? 800 : 500} ${p}px ${fam}, "Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif`;
  do { g.font = font(px); px *= 0.94; } while (g.measureText(text).width > n * 0.8 && px > 4);
  const m = g.measureText(text); const asc = m.actualBoundingBoxAscent || px * 0.7, desc = m.actualBoundingBoxDescent || 0; g.fillText(text, n / 2, n / 2 + (asc - desc) / 2 - (asc - (asc + desc) / 2) + 0 * desc);
  return k.c;
};
const letterFavicon = formTool(S, { id: 'letter-emoji-favicon', name: 'Letter / Emoji Favicon', desc: 'Make a favicon from a letter, initials or an emoji — pick colours and shape, get every size', icon: I.smile, group: 'Icons', keywords: 'letter favicon emoji favicon initials text icon generator website', action: 'Make favicons',
  fields: [fText('text', 'Letter, initials or emoji', 'A'), fColor('bgc', 'Background', '#4f46e5'), fColor('fg', 'Text colour', '#ffffff'), fSeg('shape', 'Shape', [['rounded', 'Rounded'], ['square', 'Square'], ['circle', 'Circle']], 'rounded'), fSel('font', 'Font', FONT_STACKS.map(([, n], i) => [String(i), n])), fSeg('weight', 'Weight', [['bold', 'Bold'], ['regular', 'Regular']], 'bold'), fText('name', 'Site name (for the manifest)', 'My Site')],
  fn: async (o) => { if (!String(o.text).trim()) fail('Type a letter or an emoji'); return faviconSet(letterPainter(o), o.name || 'My Site'); } });
const toIco = fileTool(S, { id: 'image-to-ico', name: 'Image to ICO', desc: 'Make a Windows .ico icon holding the sizes you choose, from 16 to 256 px', icon: I.star, group: 'Icons', keywords: 'image to ico converter icon windows favicon ico file png to ico', accept: 'image', label: 'Image',
  fields: [...[16, 24, 32, 48, 64, 128, 256].map((n) => fChk(`s${n}`, `${n} × ${n}`, [16, 32, 48, 256].includes(n))), ...iconFields()],
  fn: async (ctx) => {
    const o = ctx.opts; const sizes = [16, 24, 32, 48, 64, 128, 256].filter((n) => o[`s${n}`]); if (!sizes.length) fail('Pick at least one size'); const s = await decode(ctx.files[0].file, ctx.files[0].name); const p = fromImage(s, o);
    const bytes = await ico(sizes.map(p)); return [{ t: 'file', output: { name: `${baseName(ctx.files[0].name)}.ico`, mime: 'image/x-icon', bytes }, label: `ICO · ${sizes.join(', ')} px · ${kb(bytes.length)}` }, { t: 'image', blob: (await encode(p(Math.max(...sizes)), 'png')).blob, name: 'icon-preview.png', label: 'Largest size', checker: true }];
  } });
const IOS = [[20, [2, 3]], [29, [2, 3]], [40, [2, 3]], [60, [2, 3]], [1024, [1]]] as const;
const ANDROID: [string, number][] = [['mdpi', 48], ['hdpi', 72], ['xhdpi', 96], ['xxhdpi', 144], ['xxxhdpi', 192]];
const appIcon = fileTool(S, { id: 'app-icon-generator', name: 'App Icon Generator', desc: 'Every icon size for iOS and Android apps from one 1024 px image — ready-made folders and Contents.json', icon: I.smartphone, group: 'Icons', keywords: 'app icon generator ios android launcher icon xcode appiconset mipmap play store', accept: 'image', label: 'Icon image (1024×1024 is ideal)',
  fields: [fChk('ios', 'iOS (AppIcon.appiconset)', true), fChk('android', 'Android (mipmap folders + Play Store)', true), fChk('web', 'Web (192 and 512)', false), fColor('bgc', 'Background (iOS icons can’t be transparent)', '#ffffff'), fRange('pad', 'Padding', 0, 0, 30, 1, (v) => `${v}%`)],
  fn: async (ctx) => {
    const o = ctx.opts; if (!o.ios && !o.android && !o.web) fail('Pick at least one platform'); const s = await decode(ctx.files[0].file, ctx.files[0].name); const paint = fromImage(s, { ...o, fill: false, shape: 'square' });
    const solid = (n: number) => flatten(paint(n), o.bgc); const files: Output[] = []; const add = async (c: HTMLCanvasElement, name: string) => { const p = await pngOf(c, name); files.push({ name, mime: p.mime, bytes: p.bytes }); };
    if (o.ios) { const images: unknown[] = []; for (const [pt, scales] of IOS) for (const k of scales) { const n = pt * k; const name = `AppIcon.appiconset/icon-${pt}@${k}x.png`; await add(solid(n), name); images.push({ filename: `icon-${pt}@${k}x.png`, idiom: pt === 1024 ? 'ios-marketing' : 'iphone', scale: `${k}x`, size: `${pt}x${pt}` }); }
      files.push({ name: 'AppIcon.appiconset/Contents.json', mime: 'application/json', bytes: new TextEncoder().encode(JSON.stringify({ images, info: { author: 'xcode', version: 1 } }, null, 2)) }); }
    if (o.android) { for (const [d, n] of ANDROID) { await add(paint(n), `android/mipmap-${d}/ic_launcher.png`); const k = canvasOf(n, n); k.g.beginPath(); k.g.arc(n / 2, n / 2, n / 2, 0, Math.PI * 2); k.g.clip(); k.g.drawImage(flatten(paint(n), o.bgc), 0, 0); await add(k.c, `android/mipmap-${d}/ic_launcher_round.png`); } await add(solid(512), 'android/playstore-icon.png'); }
    if (o.web) { await add(paint(192), 'web/icon-192.png'); await add(paint(512), 'web/icon-512.png'); }
    return [{ t: 'file', output: zipOutputs(files, 'app-icons.zip'), label: `${files.length} files (ZIP)` }, await imgBlock(solid(256), 'icon-preview'), table(['File', 'Size'], files.map((f) => [f.name, kb(f.bytes.length)])), ...(s.width < 1024 ? [note(`Your image is ${s.width}×${s.height}; 1024×1024 gives the sharpest large icons.`, 'warn')] : [])];
  } });

// ---------- backgrounds ----------
const dist = (r: number, g: number, b: number, c: number[]) => Math.sqrt((r - c[0]) ** 2 + (g - c[1]) ** 2 + (b - c[2]) ** 2) / 4.41673; // 0–100
/** Make pixels close to a colour transparent: from the edges inwards (flood) or everywhere. */
export function keyOut(d: ImageData, color: number[], tol: number, soft: number, flood: boolean) {
  const { width: w, height: hh, data: p } = d; const n = w * hh; const dd = new Float32Array(n); for (let i = 0; i < n; i++) dd[i] = dist(p[i * 4], p[i * 4 + 1], p[i * 4 + 2], color);
  let reach: Uint8Array | null = null;
  if (flood) { reach = new Uint8Array(n); const st: number[] = []; const push = (i: number) => { if (!reach![i] && dd[i] <= tol + soft) { reach![i] = 1; st.push(i); } };
    for (let x = 0; x < w; x++) { push(x); push((hh - 1) * w + x); } for (let y = 0; y < hh; y++) { push(y * w); push(y * w + w - 1); }
    while (st.length) { const i = st.pop()!; const x = i % w; if (x > 0) push(i - 1); if (x < w - 1) push(i + 1); if (i >= w) push(i - w); if (i < n - w) push(i + w); } }
  let removed = 0;
  for (let i = 0; i < n; i++) { if (reach && !reach[i]) continue; const v = dd[i]; const a = v <= tol ? 0 : v >= tol + soft ? 1 : (v - tol) / soft; if (a < 1) { p[i * 4 + 3] = Math.round(p[i * 4 + 3] * a); if (a === 0) removed++; } }
  return removed / n;
}
const cornerColor = (d: ImageData) => { const { width: w, height: hh, data: p } = d; const c = [0, 0, 0]; for (const i of [0, w - 1, (hh - 1) * w, hh * w - 1]) { c[0] += p[i * 4]; c[1] += p[i * 4 + 1]; c[2] += p[i * 4 + 2]; } return c.map((x) => x / 4); };
const bgOut = (removed: number): Block[] => [note(`Made ${Math.round(removed * 100)}% of the image transparent.`), ...(removed < 0.01 ? [note('Almost nothing matched — raise the tolerance or pick the colour.', 'warn')] : [])];
const removeSolid = imgTool({ id: 'remove-solid-background', name: 'Remove Solid Background', desc: 'Make a plain-colour background transparent — the colour is picked from the corners, or choose it', icon: I.eraser, group: 'Background', keywords: 'remove solid background transparent png color background remover logo product', suffix: 'no-bg', fmt: 'png',
  fields: [fSeg('pick', 'Background colour', [['auto', 'From the corners'], ['custom', 'Choose']], 'auto'), { ...fColor('color', 'Colour', '#ffffff'), showIf: (o: Opts) => o.pick === 'custom' } as Field, fRange('tol', 'Tolerance', 12, 0, 60, 1), fRange('soft', 'Soft edge', 6, 0, 30, 1), fSeg('area', 'Remove', [['edges', 'Connected to the edges'], ['all', 'Everywhere']], 'edges')],
  op: (s, x) => { const d = data(draw(s).c); const c = x.o.pick === 'auto' ? cornerColor(d) : parseColor(x.o.color).rgb; (x as any).removed = keyOut(d, c, Number(x.o.tol), Number(x.o.soft), x.o.area === 'edges'); (x as any).col = toHex(c as any); return fromData(d); },
  extra: (_c, _s, x) => [...bgOut((x as any).removed), note(`Background colour: ${(x as any).col}`)] });
const removeWhite = imgTool({ id: 'remove-white-background', name: 'Remove White Background', desc: 'Make the white background of a logo, product photo or drawing transparent', icon: I.eraser, group: 'Background', keywords: 'remove white background transparent png logo white to transparent', suffix: 'no-bg', fmt: 'png',
  fields: [fRange('tol', 'Tolerance', 10, 0, 60, 1), fRange('soft', 'Soft edge', 6, 0, 30, 1), fSeg('area', 'Remove', [['edges', 'Connected to the edges'], ['all', 'All white, even inside']], 'edges')],
  op: (s, x) => { const d = data(draw(s).c); (x as any).removed = keyOut(d, [255, 255, 255], Number(x.o.tol), Number(x.o.soft), x.o.area === 'edges'); return fromData(d); }, extra: (_c, _s, x) => bgOut((x as any).removed) });
const green = imgTool({ id: 'green-screen-remover', name: 'Green Screen Remover', desc: 'Chroma-key a green (or blue) screen to transparent, with spill removal so edges don’t look green', icon: I.eraser, group: 'Background', keywords: 'green screen remover chroma key transparent background blue screen key out', suffix: 'keyed', fmt: 'png',
  fields: [fSeg('key', 'Screen', [['green', 'Green'], ['blue', 'Blue'], ['custom', 'Other colour']], 'green'), { ...fColor('color', 'Key colour', '#00b140'), showIf: (o: Opts) => o.key === 'custom' } as Field, fRange('sim', 'Similarity', 40, 1, 100, 1), fRange('smooth', 'Smoothness', 8, 0, 50, 1), fRange('spill', 'Spill removal', 60, 0, 100, 1), fSel('bgReplace', 'Replace with', [['none', 'Transparent'], ['white', 'White'], ['black', 'Black']], 'none')],
  op: (s, { o }) => {
    const d = data(draw(s).c); const p = d.data; const kc = o.key === 'green' ? [0, 177, 64] : o.key === 'blue' ? [0, 71, 187] : parseColor(o.color).rgb;
    const cb = (r: number, g: number, b: number) => -0.168736 * r - 0.331264 * g + 0.5 * b, cr = (r: number, g: number, b: number) => 0.5 * r - 0.418688 * g - 0.081312 * b;
    const kb2 = cb(kc[0], kc[1], kc[2]), kr = cr(kc[0], kc[1], kc[2]);
    // Similarity is a share of the key's own colourfulness, so greys and skin tones never key out.
    const chroma = Math.max(20, Math.hypot(kb2, kr)); const sim = (Number(o.sim) / 100) * chroma, sm = Math.max(0.01, (Number(o.smooth) / 100) * chroma), sp = Number(o.spill) / 100; const gk = o.key !== 'blue' ? 1 : 2;
    for (let i = 0; i < p.length; i += 4) {
      const r = p[i], g = p[i + 1], b = p[i + 2]; const dd = Math.hypot(cb(r, g, b) - kb2, cr(r, g, b) - kr); const a = dd <= sim ? 0 : dd >= sim + sm ? 1 : (dd - sim) / sm; p[i + 3] = Math.round(p[i + 3] * a);
      if (sp && a > 0) { const other = gk === 1 ? Math.max(r, b) : Math.max(r, g); const ch = i + gk; if (p[ch] > other) p[ch] = other + (p[ch] - other) * (1 - sp); }
    }
    const c = fromData(d); return o.bgReplace === 'none' ? c : flatten(c, o.bgReplace === 'white' ? '#ffffff' : '#000000');
  } });
const signature = imgTool({ id: 'signature-extractor', name: 'Signature Extractor', desc: 'Lift a signature off a photo of paper: background removed, ink cleaned up and recoloured, cropped tight', icon: I.sign, group: 'Background', keywords: 'signature extractor transparent signature png scan sign remove paper background', suffix: 'signature', fmt: 'png',
  fields: [fSeg('t', 'Ink detection', [['auto', 'Automatic'], ['manual', 'Manual']], 'auto'), { ...fRange('level', 'Threshold', 140, 20, 240, 1), showIf: (o: Opts) => o.t === 'manual' } as Field, fSel('ink', 'Ink colour', [['black', 'Black'], ['blue', 'Blue'], ['original', 'As photographed'], ['custom', 'Custom']], 'black'), { ...fColor('inkColor', 'Colour', '#1d3a8a'), showIf: (o: Opts) => o.ink === 'custom' } as Field, fChk('crop', 'Crop to the signature', true), fRange('margin', 'Margin', 4, 0, 30, 1, (v) => `${v}%`)],
  op: (s, x) => {
    const o = x.o; const big = Math.max(s.width, s.height) > 2400 ? resample(s, Math.round((s.width * 2400) / Math.max(s.width, s.height)), Math.round((s.height * 2400) / Math.max(s.width, s.height))) : draw(s).c;
    // Even out uneven lighting: compare each pixel with a blurred copy of the page.
    const d = data(big); const bg = boxBlur(new ImageData(new Uint8ClampedArray(d.data), d.width, d.height), Math.max(8, d.width / 40)).data; const p = d.data; const n = d.width * d.height; const L = new Float32Array(n);
    for (let i = 0; i < n; i++) { const l = lum(p[i * 4], p[i * 4 + 1], p[i * 4 + 2]), b = Math.max(1, lum(bg[i * 4], bg[i * 4 + 1], bg[i * 4 + 2])); L[i] = Math.min(255, (l / b) * 235); }
    const tmp = new ImageData(d.width, d.height); for (let i = 0; i < n; i++) { tmp.data[i * 4] = tmp.data[i * 4 + 1] = tmp.data[i * 4 + 2] = L[i]; tmp.data[i * 4 + 3] = 255; }
    const t = o.t === 'auto' ? Math.min(200, otsu(tmp)) : Number(o.level); const soft = 18; const ink = o.ink === 'black' ? [17, 17, 17] : o.ink === 'blue' ? [24, 54, 140] : o.ink === 'custom' ? parseColor(o.inkColor).rgb : null;
    let x0 = d.width, y0 = d.height, x1 = -1, y1 = -1;
    for (let i = 0; i < n; i++) { const a = L[i] <= t - soft ? 1 : L[i] >= t + soft ? 0 : (t + soft - L[i]) / (2 * soft); p[i * 4 + 3] = Math.round(a * 255); if (ink) { p[i * 4] = ink[0]; p[i * 4 + 1] = ink[1]; p[i * 4 + 2] = ink[2]; } if (a > 0.35) { const xx = i % d.width, yy = (i / d.width) | 0; if (xx < x0) x0 = xx; if (yy < y0) y0 = yy; if (xx > x1) x1 = xx; if (yy > y1) y1 = yy; } }
    (x as any).t = t; const c = fromData(d); if (x1 < 0) fail('No ink found — try Manual and raise the threshold');
    if (!o.crop) return c; const m = Math.round((Math.max(x1 - x0, y1 - y0) * Number(o.margin)) / 100); return crop(c, x0 - m, y0 - m, x1 - x0 + 1 + 2 * m, y1 - y0 + 1 + 2 * m);
  }, extra: (_c, _s, x) => [note(`Ink detected below brightness ${Math.round((x as any).t)}. Tip: photograph the signature in even light, filling the frame.`)] });

// ---------- text on images ----------
const MEME_FONT = (px: number) => `900 ${px}px Impact, Haettenschweiler, "Anton", "Arial Narrow Bold", "Arial Black", sans-serif`;
function outlined(g: CanvasRenderingContext2D, lines: string[], x: number, y: number, px: number, lh: number, fill: string, stroke: string, sw: number) {
  g.lineJoin = 'round'; g.miterLimit = 2; lines.forEach((l, i) => { const yy = y + i * px * lh; if (sw) { g.strokeStyle = stroke; g.lineWidth = sw; g.strokeText(l, x, yy); } g.fillStyle = fill; g.fillText(l, x, yy); });
}
const meme = imgTool({ id: 'meme-generator', name: 'Meme Generator', desc: 'Classic meme text — big white letters with a black outline, top and bottom, sized to fit', icon: I.smile, group: 'Text on images', keywords: 'meme generator caption funny top text bottom text impact font', suffix: 'meme', fmt: 'jpg',
  fields: [fArea('top', 'Top text', 'When the app works offline'), fArea('bottom', 'Bottom text', 'and nothing gets uploaded'), fChk('upper', 'ALL CAPS', true), fRange('size', 'Max text size', 12, 4, 25, 0.5, (v) => `${v}%`), fColor('fill', 'Text colour', '#ffffff'), fColor('stroke', 'Outline colour', '#000000')],
  op: (s, { o }) => {
    const k = draw(s); const g = k.g; const W = k.c.width, H = k.c.height; const m = W * 0.04; g.textAlign = 'center'; g.textBaseline = 'top';
    for (const which of ['top', 'bottom'] as const) {
      const t = String(o[which] ?? '').trim(); if (!t) continue; const txt = o.upper ? t.toUpperCase() : t;
      const fit = fitText(g, txt, MEME_FONT, W - m * 2, H * 0.3, Math.round((Math.min(W, H) * Number(o.size)) / 100), 10, 1.05); g.font = MEME_FONT(fit.px);
      const blockH = fit.lines.length * fit.px * 1.05; outlined(g, fit.lines, W / 2, which === 'top' ? m * 0.6 : H - m * 0.6 - blockH, fit.px, 1.05, o.fill, o.stroke, Math.max(2, fit.px / 7));
    }
    return k.c;
  } });
const caption = imgTool({ id: 'add-caption-to-image', name: 'Add Caption to Image', desc: 'Add a caption bar above or below a picture — for screenshots, memes, comparisons or photo credits', icon: I.type, group: 'Text on images', keywords: 'add caption to image text bar below above photo credit label', suffix: 'caption',
  fields: [fArea('text', 'Caption', 'Golden hour over the harbour'), fSeg('where', 'Position', [['bottom', 'Below'], ['top', 'Above'], ['inside', 'Over the bottom']], 'bottom'), fRange('size', 'Text size', 5, 2, 15, 0.5, (v) => `${v}%`), fSeg('align', 'Align', [['center', 'Centre'], ['left', 'Left'], ['right', 'Right']], 'center'), fColor('bar', 'Bar colour', '#111111'), fColor('ink', 'Text colour', '#ffffff'), fSel('font', 'Font', FONT_STACKS.map(([, n], i) => [String(i), n]))],
  op: (s, { o }) => {
    const W = s.width; const px = Math.max(10, Math.round((Math.min(W, s.height * 1.5) * Number(o.size)) / 100)); const pad = px * 0.8; const fam = FONT_STACKS[Number(o.font)]?.[0] ?? FONT_STACKS[0][0]; const font = `600 ${px}px ${fam}`;
    const meas = canvasOf(1, 1).g; meas.font = font; const lines = wrapLines(meas, String(o.text || ''), W - pad * 2); const barH = Math.round(lines.length * px * 1.3 + pad * 1.4);
    const inside = o.where === 'inside'; const k = canvasOf(W, s.height + (inside ? 0 : barH)); const g = k.g; const iy = o.where === 'top' ? barH : 0; g.drawImage(s, 0, iy);
    const by = o.where === 'top' ? 0 : inside ? s.height - barH : s.height; const [r, gg, b] = parseColor(o.bar).rgb; g.fillStyle = inside ? `rgba(${r},${gg},${b},0.72)` : o.bar; g.fillRect(0, by, W, barH);
    g.fillStyle = o.ink; g.font = font; g.textBaseline = 'top'; g.textAlign = o.align; const x = o.align === 'left' ? pad : o.align === 'right' ? W - pad : W / 2; lines.forEach((l, i) => g.fillText(l, x, by + pad * 0.7 + i * px * 1.3 + px * 0.1));
    return k.c;
  } });
const POS: [string, string][] = [['tl', 'Top left'], ['tc', 'Top'], ['tr', 'Top right'], ['ml', 'Left'], ['mc', 'Centre'], ['mr', 'Right'], ['bl', 'Bottom left'], ['bc', 'Bottom'], ['br', 'Bottom right']];
function drawTextAt(g: CanvasRenderingContext2D, W: number, H: number, o: Opts, text: string, px: number, alpha = 1) {
  const fam = FONT_STACKS[Number(o.font)]?.[0] ?? FONT_STACKS[0][0]; g.font = `${o.bold ? 800 : 500} ${px}px ${fam}`; const lines = wrapLines(g, text, W * 0.92); const lh = px * 1.2; const bw = Math.max(...lines.map((l) => g.measureText(l).width)), bh = lines.length * lh;
  const m = Math.min(W, H) * 0.04; const p = String(o.pos || 'mc'); const x = p[1] === 'l' ? m : p[1] === 'r' ? W - m - bw : (W - bw) / 2, y = p[0] === 't' ? m : p[0] === 'b' ? H - m - bh : (H - bh) / 2;
  const dx = (W * (Number(o.dx) || 0)) / 100, dy = (H * (Number(o.dy) || 0)) / 100; g.save(); g.globalAlpha = alpha; g.translate(x + bw / 2 + dx, y + bh / 2 + dy); g.rotate(((Number(o.rot) || 0) * Math.PI) / 180);
  if (o.box) { const [r, gg, b] = parseColor(o.boxColor).rgb; g.fillStyle = `rgba(${r},${gg},${b},0.6)`; g.beginPath(); g.roundRect(-bw / 2 - px * 0.4, -bh / 2 - px * 0.25, bw + px * 0.8, bh + px * 0.5, px * 0.25); g.fill(); }
  if (o.shadow) { g.shadowColor = 'rgba(0,0,0,0.5)'; g.shadowBlur = px * 0.25; g.shadowOffsetY = px * 0.06; }
  g.textBaseline = 'top'; g.textAlign = 'center'; outlined(g, lines, 0, -bh / 2 + px * 0.08, px, 1.2, o.color, o.strokeColor ?? '#000', o.stroke ? Math.max(1, px / 9) : 0); g.restore();
}
const textFields = (def: string, size: number, pos = 'mc'): Field[] => [fArea('text', 'Text', def), fSel('pos', 'Position', POS, pos), fRange('size', 'Size', size, 1, 30, 0.5, (v) => `${v}%`), fColor('color', 'Colour', '#ffffff'), fSel('font', 'Font', FONT_STACKS.map(([, n], i) => [String(i), n])), fChk('bold', 'Bold', true),
  fChk('stroke', 'Outline', false), { ...fColor('strokeColor', 'Outline colour', '#000000'), showIf: (o: Opts) => !!o.stroke } as Field, fChk('shadow', 'Shadow', true), fChk('box', 'Background box', false), { ...fColor('boxColor', 'Box colour', '#000000'), showIf: (o: Opts) => !!o.box } as Field,
  fRange('rot', 'Rotate', 0, -90, 90, 1, (v) => `${v}°`), fRange('dx', 'Nudge left / right', 0, -50, 50, 0.5, (v) => `${v}%`), fRange('dy', 'Nudge up / down', 0, -50, 50, 0.5, (v) => `${v}%`)];
const addText = imgTool({ id: 'add-text-to-image', name: 'Add Text to Image', desc: 'Put text anywhere on a picture — any font on your device, outline, shadow, background box and rotation', icon: I.type, group: 'Text on images', keywords: 'add text to image write on photo picture overlay caption quote', suffix: 'text', fields: textFields('Your text here', 8),
  op: (s, { o }) => { const k = draw(s); if (String(o.text || '').trim()) drawTextAt(k.g, k.c.width, k.c.height, o, String(o.text), Math.max(8, (Math.min(k.c.width, k.c.height) * Number(o.size)) / 100)); return k.c; } });
const watermark = imgTool({ id: 'image-watermark', name: 'Image Watermark', desc: 'Add a text watermark — in a corner, centred or tiled across the picture — to one image or a batch', icon: I.watermark, group: 'Text on images', keywords: 'image watermark text copyright protect photos batch tile logo', suffix: 'watermarked', multiple: true,
  fields: [fArea('text', 'Watermark', `© ${new Date().getFullYear()} Your Name`), fSeg('mode', 'Placement', [['one', 'One place'], ['tile', 'Tiled']], 'one'), { ...fSel('pos', 'Position', POS, 'br'), showIf: (o: Opts) => o.mode === 'one' } as Field, fRange('size', 'Size', 4, 1, 20, 0.5, (v) => `${v}%`), fRange('opacity', 'Opacity', 60, 5, 100, 1, (v) => `${v}%`), fColor('color', 'Colour', '#ffffff'), fChk('shadow', 'Shadow', true), { ...fRange('rot', 'Angle', -30, -90, 90, 1, (v) => `${v}°`), showIf: (o: Opts) => o.mode === 'tile' } as Field, fSel('font', 'Font', FONT_STACKS.map(([, n], i) => [String(i), n]))],
  op: (s, { o }) => {
    const k = draw(s); const W = k.c.width, H = k.c.height; const px = Math.max(8, (Math.min(W, H) * Number(o.size)) / 100); const t = String(o.text || '').trim(); if (!t) fail('Type the watermark text'); const a = Number(o.opacity) / 100;
    if (o.mode === 'one') { drawTextAt(k.g, W, H, { ...o, bold: true, rot: 0, dx: 0, dy: 0 }, t, px, a); return k.c; }
    const g = k.g; const fam = FONT_STACKS[Number(o.font)]?.[0] ?? FONT_STACKS[0][0]; g.font = `700 ${px}px ${fam}`; const tw = g.measureText(t.split('\n')[0]).width; const sx = tw + px * 3, sy = px * 4; g.save(); g.globalAlpha = a; g.fillStyle = o.color; g.textBaseline = 'middle'; g.textAlign = 'center';
    if (o.shadow) { g.shadowColor = 'rgba(0,0,0,0.45)'; g.shadowBlur = px * 0.2; } g.translate(W / 2, H / 2); g.rotate((Number(o.rot) * Math.PI) / 180); const R = Math.hypot(W, H);
    for (let y = -R, row = 0; y < R; y += sy, row++) for (let x = -R + (row % 2) * (sx / 2); x < R; x += sx) g.fillText(t.split('\n')[0], x, y); g.restore(); return k.c;
  } });

// ---------- areas: blur / pixelate / cover, and watermark removal ----------
export type Box = [number, number, number, number];
export const parseBoxes = (s: string): Box[] => String(s || '').split('\n').map((l) => l.trim()).filter(Boolean).map((l, i) => { const v = l.split(/[\s,;]+/).map(Number); if (v.length !== 4 || v.some((x) => !Number.isFinite(x))) fail(`Area ${i + 1}: write it as “left, top, width, height” in %`); return v.map((x) => Math.max(0, Math.min(100, x))) as Box; }).filter((b) => b[2] > 0 && b[3] > 0);
const toPx = (b: Box, W: number, H: number) => { const x = Math.round((b[0] / 100) * W), y = Math.round((b[1] / 100) * H); return [x, y, Math.max(1, Math.min(W - x, Math.round((b[2] / 100) * W))), Math.max(1, Math.min(H - y, Math.round((b[3] / 100) * H)))] as Box; };
/** The interactive picture: drag to add an area, tap one to remove it. It edits the “boxes” field. */
function areaEditor(src: Src, boxes: Box[], label: string): Block {
  const max = 900; const k = Math.min(1, max / Math.max(src.width, src.height)); const c = draw(src, Math.max(1, Math.round(src.width * k)), Math.max(1, Math.round(src.height * k))).c; const base = data(c);
  c.className = 'area-editor'; c.style.cssText = 'width:100%;height:auto;touch-action:none;cursor:crosshair;border-radius:10px;display:block'; const g = c.getContext('2d')!;
  let cur = boxes.slice(); let drag: { x: number; y: number; nx: number; ny: number } | null = null;
  const paint = () => { g.putImageData(base, 0, 0); g.lineWidth = Math.max(2, c.width / 300); cur.forEach((b, i) => { const [x, y, w, hh] = [b[0] * c.width / 100, b[1] * c.height / 100, b[2] * c.width / 100, b[3] * c.height / 100]; g.fillStyle = 'rgba(239,68,68,0.25)'; g.fillRect(x, y, w, hh); g.strokeStyle = '#ef4444'; g.strokeRect(x, y, w, hh); g.fillStyle = '#ef4444'; g.font = `700 ${Math.max(12, c.width / 40)}px system-ui`; g.fillText(String(i + 1), x + 4, y + Math.max(12, c.width / 40)); });
    if (drag) { g.setLineDash([6, 4]); g.strokeStyle = '#fff'; g.strokeRect(drag.x, drag.y, drag.nx - drag.x, drag.ny - drag.y); g.setLineDash([]); } };
  const pt = (e: PointerEvent) => { const r = c.getBoundingClientRect(); return [((e.clientX - r.left) / r.width) * c.width, ((e.clientY - r.top) / r.height) * c.height]; };
  const commit = () => { const f = document.getElementById('fld-boxes') as HTMLTextAreaElement | null; if (!f) return; f.value = cur.map((b) => b.map((v) => Number(v.toFixed(1))).join(', ')).join('\n'); f.dispatchEvent(new Event('input', { bubbles: true })); };
  c.addEventListener('pointerdown', (e) => { const [x, y] = pt(e); c.setPointerCapture(e.pointerId); drag = { x, y, nx: x, ny: y }; });
  c.addEventListener('pointermove', (e) => { if (!drag) return; const [x, y] = pt(e); drag.nx = x; drag.ny = y; paint(); });
  c.addEventListener('pointerup', () => {
    if (!drag) return; const { x, y, nx, ny } = drag; drag = null; const w = Math.abs(nx - x), hh = Math.abs(ny - y);
    if (w < 6 && hh < 6) { const hit = cur.findIndex((b) => x >= (b[0] * c.width) / 100 && x <= ((b[0] + b[2]) * c.width) / 100 && y >= (b[1] * c.height) / 100 && y <= ((b[1] + b[3]) * c.height) / 100); if (hit >= 0) { cur.splice(hit, 1); paint(); commit(); } else paint(); return; }
    cur.push([(Math.min(x, nx) / c.width) * 100, (Math.min(y, ny) / c.height) * 100, (w / c.width) * 100, (hh / c.height) * 100]); paint(); commit();
  });
  paint(); return { t: 'node', el: h('div', { class: 'area-wrap' }, c), label };
}
function redactArea(d: ImageData, b: Box, o: Opts) {
  const [x, y, w, hh] = b;
  if (o.how === 'pixelate') return pixelateFx(d, Math.max(4, Math.round(Math.max(w, hh) / (Number(o.strength) > 0 ? 34 - Number(o.strength) * 0.3 : 12))), b);
  if (o.how === 'box') { const [r, g, bb] = parseColor(o.color).rgb; for (let yy = y; yy < y + hh; yy++) for (let xx = x; xx < x + w; xx++) { const i = (yy * d.width + xx) * 4; d.data[i] = r; d.data[i + 1] = g; d.data[i + 2] = bb; d.data[i + 3] = 255; } return d; }
  // Blur: blur a padded copy of the area, then paste back only the area (so nothing outside leaks in or changes).
  const pad = Math.ceil(Math.max(w, hh) * 0.2); const X = Math.max(0, x - pad), Y = Math.max(0, y - pad), X2 = Math.min(d.width, x + w + pad), Y2 = Math.min(d.height, y + hh + pad);
  const sub = new ImageData(X2 - X, Y2 - Y); for (let yy = Y; yy < Y2; yy++) sub.data.set(d.data.subarray((yy * d.width + X) * 4, (yy * d.width + X2) * 4), (yy - Y) * (X2 - X) * 4);
  const r = Math.max(2, (Math.max(w, hh) * Number(o.strength)) / 400); let bl = boxBlur(sub, r); bl = boxBlur(bl, r);
  for (let yy = y; yy < y + hh; yy++) for (let xx = x; xx < x + w; xx++) { const i = (yy * d.width + xx) * 4, j = ((yy - Y) * (X2 - X) + (xx - X)) * 4; d.data[i] = bl.data[j]; d.data[i + 1] = bl.data[j + 1]; d.data[i + 2] = bl.data[j + 2]; }
  return d;
}
const boxesField = (def: string) => fArea('boxes', 'Areas (left, top, width, height in %) — or drag on the picture', def);
const blurRedact = imgTool({ id: 'blur-and-redact', name: 'Blur & Redact', desc: 'Hide faces, names, plates or numbers: drag over the parts to blur, pixelate or cover with a solid box', icon: I.eraser, group: 'Edit', keywords: 'blur and redact hide face censor blur part of image pixelate cover black box privacy screenshot', suffix: 'redacted',
  fields: [boxesField('35, 35, 30, 30'), fSeg('how', 'Hide with', [['blur', 'Blur'], ['pixelate', 'Pixelate'], ['box', 'Solid box']], 'blur'), { ...fRange('strength', 'Strength', 60, 10, 100, 1), showIf: (o: Opts) => o.how !== 'box' } as Field, { ...fColor('color', 'Box colour', '#000000'), showIf: (o: Opts) => o.how === 'box' } as Field],
  op: (s, { o }) => { const d = data(draw(s).c); const bs = parseBoxes(o.boxes); if (!bs.length) fail('Drag on the picture to mark an area'); for (const b of bs) redactArea(d, toPx(b, d.width, d.height), o); return fromData(d); },
  extra: (_c, s, { o }) => [areaEditor(s, parseBoxes(o.boxes), 'Drag to mark more areas · tap an area to remove it'), ...(o.how === 'blur' ? [note('For text you must never reveal (passwords, ID numbers), a solid box is safest — blur can sometimes be reversed.', 'warn')] : [])] });
/** Fill an area from its surroundings (diffusion), then add matching grain so it doesn’t look smeared. */
export function inpaint(d: ImageData, b: Box, passes = 0) {
  const [x, y, w, hh] = b; const W = d.width, H = d.height; const p = d.data; const mask = new Uint8Array(W * H); for (let yy = y; yy < y + hh; yy++) for (let xx = x; xx < x + w; xx++) mask[yy * W + xx] = 1;
  // Start from a smooth blend of the border, then relax.
  for (let yy = y; yy < y + hh; yy++) for (let xx = x; xx < x + w; xx++) {
    const i = (yy * W + xx) * 4; const L = Math.max(0, x - 1), R = Math.min(W - 1, x + w), T = Math.max(0, y - 1), B = Math.min(H - 1, y + hh); const fx = (xx - x + 1) / (w + 1), fy = (yy - y + 1) / (hh + 1);
    for (let c = 0; c < 3; c++) { const hv = p[(yy * W + L) * 4 + c] * (1 - fx) + p[(yy * W + R) * 4 + c] * fx, vv = p[(T * W + xx) * 4 + c] * (1 - fy) + p[(B * W + xx) * 4 + c] * fy; p[i + c] = (hv + vv) / 2; }
  }
  const it = passes || Math.min(300, Math.max(30, Math.max(w, hh)));
  for (let k = 0; k < it; k++) for (let yy = y; yy < y + hh; yy++) for (let xx = x; xx < x + w; xx++) { const i = (yy * W + xx) * 4; const n = [xx > 0 ? i - 4 : i, xx < W - 1 ? i + 4 : i, yy > 0 ? i - W * 4 : i, yy < H - 1 ? i + W * 4 : i]; for (let c = 0; c < 3; c++) p[i + c] = (p[n[0] + c] + p[n[1] + c] + p[n[2] + c] + p[n[3] + c]) / 4; }
  return mask;
}
const unWatermark = imgTool({ id: 'remove-watermark-from-image', name: 'Remove Watermark from Image', desc: 'Paint out a small logo, date stamp or blemish by filling the area from what’s around it', icon: I.eraser, group: 'Edit', keywords: 'remove watermark from image date stamp logo blemish object eraser inpaint', suffix: 'cleaned',
  fields: [boxesField('80, 88, 18, 9'), fRange('grain', 'Match grain', 30, 0, 100, 1)],
  op: (s, { o }) => { const d = data(draw(s).c); const bs = parseBoxes(o.boxes); if (!bs.length) fail('Drag over the watermark on the picture'); for (const b of bs) { const px = toPx(b, d.width, d.height); inpaint(d, px); if (Number(o.grain)) { const [x, y, w, hh] = px; let sd = 0, n = 0; for (let xx = x; xx < x + w; xx++) for (const yy of [Math.max(0, y - 2), Math.min(d.height - 1, y + hh + 1)]) { const i = (yy * d.width + xx) * 4, j = (yy * d.width + Math.min(d.width - 1, xx + 1)) * 4; sd += Math.abs(d.data[i] - d.data[j]); n++; } const amp = (n ? sd / n : 0) * (Number(o.grain) / 100); let sv = 9; for (let yy = y; yy < y + hh; yy++) for (let xx = x; xx < x + w; xx++) { sv = (sv * 1664525 + 1013904223) >>> 0; const nz = ((sv / 4294967296) - 0.5) * amp; const i = (yy * d.width + xx) * 4; d.data[i] += nz; d.data[i + 1] += nz; d.data[i + 2] += nz; } } } return fromData(d); },
  extra: (_c, s, { o }) => [areaEditor(s, parseBoxes(o.boxes), 'Drag over the watermark · tap an area to remove it'), note('Works best on small marks over simple backgrounds (sky, walls, skin). Only remove watermarks from images you have the rights to.')] });

// ---------- photo editor ----------
const photoEditor = imgTool({ id: 'photo-editor', name: 'Photo Editor', desc: 'Crop, rotate, straighten, adjust light and colour, add a look — all in one place, all on your device', icon: I.sliders, group: 'Edit', keywords: 'photo editor edit picture crop rotate straighten brightness contrast filter adjust', suffix: 'edited',
  fields: [fSeg('rot', 'Rotate', [['0', '0°'], ['90', '90°'], ['180', '180°'], ['270', '270°']], '0'), fSeg('flip', 'Flip', [['none', 'None'], ['h', '↔'], ['v', '↕']], 'none'), fRange('straighten', 'Straighten', 0, -15, 15, 0.1, (v) => `${v}°`),
    fSel('ratio', 'Crop', [['none', 'Original'], ...RATIOS.filter(([k]) => k !== 'custom')], 'none'), ...adjustFields(), fNum('long', 'Longest side (px, 0 = keep)', 0, { min: 0, max: 20000 })],
  op: (s, { o }) => {
    let c: Src = rotate(s, Number(o.rot)); if (o.flip !== 'none') c = flip(c, o.flip === 'h', o.flip === 'v');
    const a = Number(o.straighten) || 0; if (a) { const r = Math.abs((a * Math.PI) / 180); const W = c.width, H = c.height; const k = Math.max((W * Math.cos(r) + H * Math.sin(r)) / W, (W * Math.sin(r) + H * Math.cos(r)) / H); const kk = canvasOf(W, H); kk.g.translate(W / 2, H / 2); kk.g.rotate((a * Math.PI) / 180); kk.g.scale(k, k); kk.g.drawImage(c, -W / 2, -H / 2); c = kk.c; }
    if (o.ratio !== 'none') { const r = ratioRect(c.width, c.height, ratioOf(o)); c = crop(c, r.x, r.y, r.w, r.h); }
    const adj = adjustOf(o); const changed = Object.keys(NEUTRAL).some((k) => (adj as any)[k] !== (NEUTRAL as any)[k]); if (changed) c = applyAdjust(c, adj);
    const L = Number(o.long) || 0; if (L && Math.max(c.width, c.height) !== L) { const k = L / Math.max(c.width, c.height); c = resample(c, Math.max(1, Math.round(c.width * k)), Math.max(1, Math.round(c.height * k))); }
    return c instanceof HTMLCanvasElement ? c : draw(c).c;
  } });

// ---------- ASCII and placeholders ----------
const RAMPS: Record<string, [string, string]> = { standard: ['Standard', ' .:-=+*#%@'], detailed: ['Detailed', ' .\'`^",:;Il!i><~+_-?][}{1)(|\\/tfjrxnuvczXYUJCLQ0OZmwqpdbkhao*#MW&8%B@$'], blocks: ['Blocks', ' ░▒▓█'], binary: ['0 and 1', ' 01'] };
const ascii = fileTool(S, { id: 'image-to-ascii-art', name: 'Image to ASCII Art', desc: 'Turn a picture into text art made of characters — copy it, or save it as an image', icon: I.terminal, group: 'Create', keywords: 'image to ascii art text art convert characters photo terminal', accept: 'image', label: 'Image',
  fields: [fNum('cols', 'Width (characters)', 80, { min: 10, max: 400 }), fSel('ramp', 'Characters', Object.entries(RAMPS).map(([k, v]) => [k, v[0]]), 'standard'), fChk('invert', 'For a dark background', false), fRange('contrast', 'Contrast', 100, 50, 250, 5, (v) => `${v}%`)],
  fn: async (ctx) => {
    const o = ctx.opts; const s = await decode(ctx.files[0].file, ctx.files[0].name); const cols = Math.max(10, Math.min(400, Math.round(Number(o.cols)) || 80)); const rows = Math.max(1, Math.round((cols * s.height) / s.width / 2));
    const d = cellMeans(s, cols, rows); const ramp = RAMPS[o.ramp]?.[1] ?? RAMPS.standard[1]; const k = Number(o.contrast) / 100; const lines: string[] = [];
    for (let y = 0; y < rows; y++) { let l = ''; for (let x = 0; x < cols; x++) { const i = (y * cols + x) * 4; let v = d[i + 3] < 30 ? 255 : lum(d[i], d[i + 1], d[i + 2]); v = Math.max(0, Math.min(255, (v - 128) * k + 128)); const t = o.invert ? v / 255 : 1 - v / 255; l += ramp[Math.min(ramp.length - 1, Math.floor(t * ramp.length))]; } lines.push(l.replace(/\s+$/, '')); }
    const text = lines.join('\n'); const fs = 12; const meas = canvasOf(1, 1).g; meas.font = `${fs}px ui-monospace, Menlo, Consolas, monospace`; const cw = meas.measureText('M').width;
    const kc = canvasOf(Math.ceil(cw * cols + 24), Math.ceil(rows * fs * 1.1 + 24)); kc.g.fillStyle = o.invert ? '#0b0b0b' : '#ffffff'; kc.g.fillRect(0, 0, kc.c.width, kc.c.height); kc.g.fillStyle = o.invert ? '#e5e5e5' : '#111'; kc.g.font = meas.font; kc.g.textBaseline = 'top'; lines.forEach((l, i) => kc.g.fillText(l, 12, 12 + i * fs * 1.1));
    return [{ t: 'text', value: text, label: `${cols} × ${rows} characters`, mono: true, rows: 14, name: 'ascii-art.txt' }, await imgBlock(kc.c, 'ascii-art', 'png', 'As an image')];
  } });
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const placeholder = formTool(S, { id: 'placeholder-image-generator', name: 'Placeholder Image Generator', desc: 'Make placeholder images of any size for mockups and layouts — PNG, JPG, WebP or SVG', icon: I.image, group: 'Create', keywords: 'placeholder image generator dummy image size mockup wireframe svg png lorem picsum',
  fields: [fNum('w', 'Width (px)', 1200, { min: 1, max: 8000 }), fNum('h', 'Height (px)', 630, { min: 1, max: 8000 }), fColor('bgc', 'Background', '#cbd5e1'), fColor('fg', 'Text colour', '#475569'), fText('text', 'Text ({w} and {h} are the size)', '{w} × {h}'), fSeg('fmt', 'Format', [['png', 'PNG'], ['jpg', 'JPG'], ['webp', 'WebP'], ['svg', 'SVG']], 'png'), fChk('cross', 'Draw a cross', false)],
  fn: async (o) => {
    const W = Math.round(Number(o.w)), H = Math.round(Number(o.h)); if (!(W >= 1 && H >= 1 && W <= 8000 && H <= 8000)) fail('Width and height must be 1 to 8000 px');
    const text = String(o.text ?? '').replace(/\{w\}/g, String(W)).replace(/\{h\}/g, String(H)); const px = Math.max(8, Math.round(Math.min(W / Math.max(4, text.length * 0.6), H * 0.3)));
    if (o.fmt === 'svg') {
      const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}"><rect width="100%" height="100%" fill="${o.bgc}"/>${o.cross ? `<path d="M0 0L${W} ${H}M${W} 0L0 ${H}" stroke="${o.fg}" stroke-opacity="0.35" stroke-width="${Math.max(1, Math.min(W, H) / 200)}"/>` : ''}<text x="50%" y="50%" fill="${o.fg}" font-family="system-ui, sans-serif" font-size="${px}" font-weight="600" text-anchor="middle" dominant-baseline="central">${esc(text)}</text></svg>`;
      return [{ t: 'image', blob: new Blob([svg], { type: 'image/svg+xml' }), name: `placeholder-${W}x${H}.svg`, label: `${W}×${H} SVG · ${kb(svg.length)}` }, { t: 'text', value: svg, label: 'SVG', mono: true, name: `placeholder-${W}x${H}.svg` }, { t: 'text', value: `data:image/svg+xml,${encodeURIComponent(svg)}`, label: 'Data URI', mono: true, wrap: true, rows: 3 }];
    }
    const k = canvasOf(W, H); k.g.fillStyle = o.bgc; k.g.fillRect(0, 0, W, H); if (o.cross) { k.g.strokeStyle = o.fg; k.g.globalAlpha = 0.35; k.g.lineWidth = Math.max(1, Math.min(W, H) / 200); k.g.beginPath(); k.g.moveTo(0, 0); k.g.lineTo(W, H); k.g.moveTo(W, 0); k.g.lineTo(0, H); k.g.stroke(); k.g.globalAlpha = 1; }
    k.g.fillStyle = o.fg; k.g.font = `600 ${px}px system-ui, sans-serif`; k.g.textAlign = 'center'; k.g.textBaseline = 'middle'; k.g.fillText(text, W / 2, H / 2, W * 0.94);
    return [await imgBlock(k.c, `placeholder-${W}x${H}`, o.fmt as Fmt, undefined, 90), stats([['Size', `${W} × ${H}`], ['Aspect', aspect(W, H)]])];
  } });

export const IMAGE_MAKE: LiveTool[] = [photoEditor, studio, blurRedact, combiner, contact, watermark, unWatermark, border, rounded, circle, stitchV, stitchH, browser, macWin, winWin, phoneMock, laptopMock, gifMaker, favicon, letterFavicon, toIco, appIcon, removeSolid, removeWhite, signature, green, meme, caption, addText, ascii, sprite, placeholder];

