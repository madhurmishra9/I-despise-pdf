// Social media tools: ready-sized images (posts, stories, banners, thumbnails, profile pictures)
// drawn on a canvas on the device, plus text helpers for captions, hashtags and threads.
import { zipOutputs } from '../../lib/files';
import { I } from '../icons';
import type { Block, Field, LiveTool } from '../types';
import { FONT_STACKS, canvas, toBlob } from './design';
import { fArea, fChk, fColor, fNum, fRange, fSel, fSeg, fText, fail, fileTool, note, num, stats, table, textTool } from './kit';

type Opts = Record<string, any>;
const S = 'social' as const;
type Rect = [number, number, number, number];

// ---------- sizes ----------
export type Preset = { id: string; name: string; short: string; w: number; h: number; safe?: Rect; avoid?: { r: Rect; why: string }[]; hint: string; layout?: string; title: string; sub: string };
export const PRESETS: Preset[] = [
  { id: 'instagram-post-1080-1080', name: 'Instagram Post (1080×1080)', short: 'Instagram post', w: 1080, h: 1080, safe: [135, 0, 810, 1080], hint: 'Square feed post. The profile grid shows a 3:4 crop from the middle, so keep the key text inside the guide.', title: 'Five habits of calm, productive mornings', sub: 'Save this for tomorrow →' },
  { id: 'instagram-story-1080-1920', name: 'Instagram Story (1080×1920)', short: 'Instagram story', w: 1080, h: 1920, safe: [60, 250, 960, 1420], hint: 'Full-screen 9:16. The top 250 px (profile and progress bar) and bottom 250 px (reply box) are covered by the app.', title: 'New post is live', sub: 'Tap the link to read it' },
  { id: 'x-twitter-post-image-1600-900', name: 'X / Twitter Post Image (1600×900)', short: 'X post', w: 1600, h: 900, hint: '16:9 is shown uncropped in the timeline on phones and desktop.', title: 'We just shipped dark mode', sub: 'Available today on every platform' },
  { id: 'x-twitter-header-1500-500', name: 'X / Twitter Header (1500×500)', short: 'X header', w: 1500, h: 500, safe: [0, 60, 1500, 380], avoid: [{ r: [30, 290, 300, 210], why: 'profile photo' }], hint: 'The header is cropped top and bottom on some screens, and your profile photo covers the bottom left.', layout: 'right', title: 'Design · Code · Coffee', sub: 'Writing about building calm software' },
  { id: 'linkedin-post-1200-627', name: 'LinkedIn Post (1200×627)', short: 'LinkedIn post', w: 1200, h: 627, hint: 'The 1.91:1 shared-image size for the feed.', title: 'What we learned hiring our first 10 engineers', sub: 'A thread on process, mistakes and wins' },
  { id: 'linkedin-banner-1584-396', name: 'LinkedIn Banner (1584×396)', short: 'LinkedIn banner', w: 1584, h: 396, safe: [460, 30, 1094, 336], avoid: [{ r: [40, 180, 380, 216], why: 'profile photo' }], hint: 'Your profile photo covers the left side, and phones crop the edges — keep text to the right.', layout: 'right', title: 'Helping teams ship faster', sub: 'Product design · Workshops · Speaking' },
  { id: 'youtube-thumbnail-1280-720', name: 'YouTube Thumbnail (1280×720)', short: 'YouTube thumbnail', w: 1280, h: 720, avoid: [{ r: [1110, 640, 160, 70], why: 'video length' }], hint: '16:9 at 1280×720 (under 2 MB). The video length is shown in the bottom right corner.', layout: 'left', title: 'I tried it for 30 days', sub: 'Here’s what happened' },
  { id: 'youtube-banner-2560-1440', name: 'YouTube Banner (2560×1440)', short: 'YouTube banner', w: 2560, h: 1440, safe: [507, 508, 1546, 423], hint: 'TVs show the whole image, but phones and computers show only the middle 1546×423 — all text stays inside it.', title: 'New videos every Tuesday', sub: 'Cooking · Travel · Stories' },
  { id: 'open-graph-image-1200-630', name: 'Open Graph Image (1200×630)', short: 'Open Graph', w: 1200, h: 630, safe: [285, 0, 630, 630], hint: 'The link preview image for websites. Some apps crop it to a square from the middle.', layout: 'left', title: 'How to write release notes people read', sub: 'yourblog.example' },
];

// ---------- drawing ----------
const THEMES: Record<string, { name: string; a: string; b: string; ink: string; accent: string }> = {
  midnight: { name: 'Midnight', a: '#0f172a', b: '#312e81', ink: '#ffffff', accent: '#38bdf8' },
  sunset: { name: 'Sunset', a: '#f97316', b: '#db2777', ink: '#ffffff', accent: '#fde047' },
  ocean: { name: 'Ocean', a: '#0e7490', b: '#1e3a8a', ink: '#ffffff', accent: '#a5f3fc' },
  forest: { name: 'Forest', a: '#14532d', b: '#065f46', ink: '#f0fdf4', accent: '#bef264' },
  paper: { name: 'Paper', a: '#faf7f0', b: '#f1ebdd', ink: '#1c1917', accent: '#c2410c' },
  mono: { name: 'Mono', a: '#111111', b: '#111111', ink: '#ffffff', accent: '#ffffff' },
};
const themeOf = (o: Opts) => (o.theme === 'custom' ? { a: o.c1, b: o.c2, ink: o.ink, accent: o.accent } : THEMES[o.theme] ?? THEMES.midnight);

/** Break text into lines no wider than maxW (explicit line breaks are kept; very long words are split). */
export function wrapLines(g: CanvasRenderingContext2D, text: string, maxW: number): string[] {
  const out: string[] = [];
  for (const para of text.split('\n')) {
    const words = para.split(/\s+/).filter(Boolean); let line = '';
    if (!words.length) { out.push(''); continue; }
    for (let w of words) {
      while (g.measureText(w).width > maxW && w.length > 1) {
        if (line) { out.push(line); line = ''; }
        let k = w.length; while (k > 1 && g.measureText(w.slice(0, k)).width > maxW) k--;
        out.push(w.slice(0, k)); w = w.slice(k);
      }
      const t = line ? `${line} ${w}` : w;
      if (g.measureText(t).width <= maxW || !line) line = t; else { out.push(line); line = w; }
    }
    out.push(line);
  }
  return out;
}
/** The largest font size (≤ max) at which text wraps into the box. */
export function fitText(g: CanvasRenderingContext2D, text: string, font: (px: number) => string, maxW: number, maxH: number, max: number, min: number, lh: number) {
  let px = max;
  for (; px > min; px = Math.floor(px * 0.94)) { g.font = font(px); const ls = wrapLines(g, text, maxW); if (ls.length * px * lh <= maxH) return { px, lines: ls }; }
  g.font = font(min); return { px: min, lines: wrapLines(g, text, maxW) };
}

function cover(g: CanvasRenderingContext2D, img: CanvasImageSource & { width: number; height: number }, x: number, y: number, w: number, hh: number, fx = 0.5, fy = 0.5) {
  const s = Math.max(w / img.width, hh / img.height); const sw = w / s, sh = hh / s;
  g.drawImage(img, (img.width - sw) * fx, (img.height - sh) * fy, sw, sh, x, y, w, hh);
}
const openImage = async (f: Blob, name: string) => createImageBitmap(f).catch(() => fail(`Couldn’t open ${name}`));

export interface Design { w: number; h: number; title: string; sub: string; tag: string; layout: string; font: string; weight: string; theme: { a: string; b: string; ink: string; accent: string }; angle: number; bg: string; bar: boolean; photo?: ImageBitmap | null; dim: number; blur: number; safe?: Rect }
export function drawDesign(d: Design, guides?: Preset): HTMLCanvasElement {
  const { c, g } = canvas(d.w, d.h); const { w, h: H } = d;
  // Background
  if (d.photo) {
    if (d.blur) { const r = (d.blur / 100) * Math.min(w, H) * 0.03, pad = Math.ceil(r * 3); cover(g, d.photo, 0, 0, w, H); g.filter = `blur(${r}px)`; cover(g, d.photo, -pad, -pad, w + 2 * pad, H + 2 * pad); g.filter = 'none'; } else cover(g, d.photo, 0, 0, w, H);
    g.fillStyle = `rgba(0,0,0,${d.dim / 100})`; g.fillRect(0, 0, w, H);
  } else if (d.bg === 'solid') { g.fillStyle = d.theme.a; g.fillRect(0, 0, w, H); }
  else {
    const r = (d.angle * Math.PI) / 180, len = Math.abs(w * Math.sin(r)) + Math.abs(H * Math.cos(r));
    const dx = (Math.sin(r) * len) / 2, dy = (-Math.cos(r) * len) / 2;
    const gr = g.createLinearGradient(w / 2 - dx, H / 2 - dy, w / 2 + dx, H / 2 + dy); gr.addColorStop(0, d.theme.a); gr.addColorStop(1, d.theme.b); g.fillStyle = gr; g.fillRect(0, 0, w, H);
  }
  // Text box: the platform's safe area (if any), with padding.
  const [sx, sy, sw, sh] = d.safe ?? [0, 0, w, H]; const pad = Math.round(Math.min(sw, sh) * 0.09);
  const bx = sx + pad, by = sy + pad, bw = sw - 2 * pad, bh = sh - 2 * pad;
  const family = FONT_STACKS[Number(d.font)]?.[0] ?? FONT_STACKS[0][0]; const wt = d.weight === 'black' ? 900 : d.weight === 'regular' ? 500 : 700;
  const titleF = (px: number) => `${wt} ${px}px ${family}`, subF = (px: number) => `400 ${px}px ${family}`;
  const short = Math.min(w, H); const align = d.layout === 'center' ? 'center' : d.layout === 'right' ? 'right' : 'left';
  const tagPx = Math.max(14, Math.round(Math.min(short * 0.045, bh * 0.1)));
  const tagH = d.tag ? tagPx * 1.8 : 0; const barH = d.bar ? Math.max(4, Math.round(short * 0.012)) : 0; const barGap = d.bar ? barH * 4 : 0;
  const avail = bh - tagH - barH - barGap;
  const t = d.title.trim() ? fitText(g, d.title.trim(), titleF, bw, avail * (d.sub ? 0.72 : 1), Math.round(Math.min(short * 0.16, bh * 0.5)), Math.max(12, Math.round(short * 0.03)), 1.12) : { px: 0, lines: [] as string[] };
  const subMax = Math.max(12, Math.round(Math.min(t.px * 0.45 || short * 0.06, short * 0.06)));
  const s = d.sub.trim() ? fitText(g, d.sub.trim(), subF, bw, Math.max(subMax * 1.3, avail - t.lines.length * t.px * 1.12 - subMax * 0.6), subMax, Math.max(11, Math.round(subMax * 0.6)), 1.3) : { px: 0, lines: [] as string[] };
  const gap = s.lines.length && t.lines.length ? s.px * 0.8 : 0;
  const blockH = barH + barGap + t.lines.length * t.px * 1.12 + gap + s.lines.length * s.px * 1.3;
  let y = d.layout === 'bottom' ? by + bh - tagH - blockH : by + (bh - tagH - blockH) / 2;
  const x = align === 'center' ? bx + bw / 2 : align === 'right' ? bx + bw : bx;
  g.textAlign = align as CanvasTextAlign; g.textBaseline = 'alphabetic';
  if (d.photo) { g.shadowColor = 'rgba(0,0,0,0.45)'; g.shadowBlur = short * 0.02; g.shadowOffsetY = short * 0.004; }
  if (d.bar) { const bwid = Math.round(Math.min(bw * 0.18, short * 0.12)); g.fillStyle = d.theme.accent; g.fillRect(align === 'center' ? x - bwid / 2 : align === 'right' ? x - bwid : x, y, bwid, barH); y += barH + barGap; }
  g.fillStyle = d.theme.ink; g.font = titleF(t.px);
  for (const l of t.lines) { y += t.px * 1.12; g.fillText(l, x, y - t.px * 0.22); }
  y += gap; g.font = subF(s.px); g.globalAlpha = 0.88;
  for (const l of s.lines) { y += s.px * 1.3; g.fillText(l, x, y - s.px * 0.35); }
  g.globalAlpha = 1;
  if (d.tag) { g.font = `600 ${tagPx}px ${family}`; g.fillStyle = d.theme.accent; g.fillText(d.tag, x, by + bh - tagPx * 0.35); }
  g.shadowColor = 'transparent';
  if (guides) drawGuides(g, guides, short);
  return c;
}
function drawGuides(g: CanvasRenderingContext2D, p: Preset, short: number) {
  const lw = Math.max(2, Math.round(short * 0.004)); g.lineWidth = lw; g.setLineDash([lw * 5, lw * 4]);
  if (p.safe) { g.strokeStyle = '#22c55e'; g.strokeRect(p.safe[0] + lw / 2, p.safe[1] + lw / 2, p.safe[2] - lw, p.safe[3] - lw); }
  for (const a of p.avoid ?? []) { g.fillStyle = 'rgba(239,68,68,0.35)'; g.fillRect(...a.r); g.strokeStyle = '#ef4444'; g.strokeRect(...a.r); g.setLineDash([]); g.fillStyle = '#fff'; g.font = `600 ${Math.round(short * 0.035)}px system-ui, sans-serif`; g.textAlign = 'center'; g.fillText(a.why, a.r[0] + a.r[2] / 2, a.r[1] + a.r[3] / 2 + short * 0.012); g.setLineDash([lw * 5, lw * 4]); }
  g.setLineDash([]);
}

const FMT: [string, string][] = [['png', 'PNG'], ['jpg', 'JPG'], ['webp', 'WebP']];
const mimeOf = (f: string) => (f === 'jpg' ? 'image/jpeg' : f === 'webp' ? 'image/webp' : 'image/png');
const kb = (n: number) => (n < 1024 * 1024 ? `${(n / 1024).toFixed(1)} KB` : `${(n / 1024 / 1024).toFixed(2)} MB`);
async function exportCanvas(c: HTMLCanvasElement, fmt: string, q = 92) {
  const type = mimeOf(fmt); const blob = await toBlob(c, type, type === 'image/png' ? undefined : q / 100);
  // Browsers fall back to PNG for types they can't encode.
  const ext = blob.type === 'image/jpeg' ? 'jpg' : blob.type === 'image/webp' ? 'webp' : 'png';
  return { blob, ext };
}

const designFields = (p?: Preset): Field[] => [
  fArea('title', 'Headline', p?.title ?? 'Your headline goes here'), fText('sub', 'Subtitle', p?.sub ?? 'A short line of supporting text'), fText('tag', 'Handle or website (optional)', '@yourname'),
  fSeg('layout', 'Text position', [['center', 'Centre'], ['left', 'Left'], ['right', 'Right'], ['bottom', 'Bottom']], p?.layout ?? 'center'),
  fSel('theme', 'Colours', [...Object.entries(THEMES).map(([k, v]) => [k, v.name] as [string, string]), ['custom', 'Custom…']], 'midnight'),
  ...(['c1', 'c2', 'ink', 'accent'] as const).map((k, i) => ({ ...fColor(k, ['Background 1', 'Background 2', 'Text', 'Accent'][i], ['#4f46e5', '#0ea5e9', '#ffffff', '#facc15'][i]), showIf: (o: Opts) => o.theme === 'custom' }) as Field),
  fSeg('bg', 'Background', [['gradient', 'Gradient'], ['solid', 'Solid']], 'gradient'), fRange('angle', 'Gradient angle', 135, 0, 360, 5, (v) => `${v}°`),
  fSel('font', 'Font', FONT_STACKS.map(([, n], i) => [String(i), n])), fSeg('weight', 'Weight', [['regular', 'Medium'], ['bold', 'Bold'], ['black', 'Black']], 'bold'),
  fChk('bar', 'Accent bar above the headline', true),
  fRange('dim', 'Darken photo', 45, 0, 90, 5, (v) => `${v}%`), fRange('blur', 'Blur photo', 0, 0, 100, 5, (v) => `${v}%`),
  fSeg('fmt', 'Format', FMT, 'png'), fChk('guides', 'Show safe-area guide (not saved in the image)', true),
];
const designOf = (o: Opts, w: number, hh: number, photo: ImageBitmap | null, safe?: Rect): Design => ({ w, h: hh, title: String(o.title ?? ''), sub: String(o.sub ?? ''), tag: String(o.tag ?? '').trim(), layout: o.layout, font: o.font, weight: o.weight, theme: themeOf(o), angle: Number(o.angle) || 0, bg: o.bg, bar: !!o.bar, photo, dim: photo ? Number(o.dim) || 0 : 0, blur: Number(o.blur) || 0, safe });

async function makeImage(o: Opts, p: Preset, photo: ImageBitmap | null, base: string): Promise<Block[]> {
  const d = designOf(o, p.w, p.h, photo, p.safe);
  const { blob, ext } = await exportCanvas(drawDesign(d), o.fmt);
  const out: Block[] = [{ t: 'image', blob, name: `${base}-${p.w}x${p.h}.${ext}`, label: `${p.short} · ${p.w}×${p.h}`, width: p.w, height: p.h },
    stats([['Size', `${p.w} × ${p.h} px`], ['Aspect', aspect(p.w, p.h)], ['File', `${ext.toUpperCase()} · ${kb(blob.size)}`]])];
  if (o.guides && (p.safe || p.avoid?.length)) out.push({ t: 'image', blob: await toBlob(drawDesign(d, p), 'image/png'), name: `${base}-guide.png`, label: 'Guide: green = safe area, red = covered by the app' });
  out.push(note(p.hint));
  if (p.id === 'youtube-thumbnail-1280-720' && blob.size > 2 * 1024 * 1024) out.push(note('YouTube thumbnails must be under 2 MB — choose JPG.', 'warn'));
  return out;
}
const gcd = (a: number, b: number): number => (b ? gcd(b, a % b) : a);
const aspect = (w: number, hh: number) => { const k = gcd(w, hh); const a = `${w / k}:${hh / k}`; return a.length > 7 ? `${(w / hh).toFixed(2)}:1` : a; };

const presetTools: LiveTool[] = PRESETS.map((p) => fileTool(S, {
  id: p.id, name: p.name, desc: `Make a ${p.w}×${p.h} ${p.short} image with your headline — add a photo for the background if you like`, icon: p.w === p.h ? I.square : I.image, group: 'Image sizes',
  keywords: `${p.short} image size template ${p.w}x${p.h} maker social media`, accept: 'image', minFiles: 0, label: 'Background photo (optional)', fields: designFields(p),
  fn: async (ctx) => makeImage(ctx.opts, p, ctx.files[0] ? await openImage(ctx.files[0].file, ctx.files[0].name) : null, p.id.replace(/-\d+-\d+$/, '')),
}));

const CUSTOM: Preset = { id: 'custom', name: 'Custom', short: 'Custom', w: 1200, h: 1200, hint: 'Custom size.', title: '', sub: '' };
const presetSel = (withCustom: boolean, def = PRESETS[0].id) => fSel('size', 'Size', [...PRESETS.map((p) => [p.id, p.name] as [string, string]), ...(withCustom ? [['custom', 'Custom size…'] as [string, string]] : [])], def);
const maker = fileTool(S, { id: 'social-image-maker', name: 'Social Image Maker', desc: 'Design a post, story, banner or thumbnail at the exact size each platform wants — text, colours and an optional photo', icon: I.social, group: 'Make & resize',
  keywords: 'social media image maker post graphic template quote card instagram x twitter linkedin youtube facebook', accept: 'image', minFiles: 0, label: 'Background photo (optional)',
  fields: [presetSel(true), fNum('w', 'Width (px)', 1200, { min: 16, max: 8192, showIf: (o) => o.size === 'custom' }), fNum('h', 'Height (px)', 1200, { min: 16, max: 8192, showIf: (o) => o.size === 'custom' }), ...designFields()],
  fn: async (ctx) => {
    const o = ctx.opts; let p = PRESETS.find((x) => x.id === o.size) ?? CUSTOM;
    if (p === CUSTOM) { const w = Math.round(Number(o.w)), hh = Math.round(Number(o.h)); if (!(w >= 16 && hh >= 16 && w <= 8192 && hh <= 8192)) fail('Width and height must be between 16 and 8192 px'); p = { ...CUSTOM, w, h: hh }; }
    return makeImage(o, p, ctx.files[0] ? await openImage(ctx.files[0].file, ctx.files[0].name) : null, 'social-image');
  } });

// ---------- resize an existing image to every size ----------
export function fitInto(img: ImageBitmap, w: number, hh: number, mode: string, focus: string, bg: string) {
  const { c, g } = canvas(w, hh); const fx = focus === 'left' ? 0 : focus === 'right' ? 1 : 0.5, fy = focus === 'top' ? 0 : focus === 'bottom' ? 1 : 0.5;
  if (mode === 'cover') { cover(g, img, 0, 0, w, hh, fx, fy); return c; }
  if (mode === 'blur') { const r = Math.round(Math.min(w, hh) * 0.04), pad = r * 3; cover(g, img, 0, 0, w, hh); g.filter = `blur(${r}px) brightness(0.8)`; cover(g, img, -pad, -pad, w + 2 * pad, hh + 2 * pad); g.filter = 'none'; } else { g.fillStyle = bg; g.fillRect(0, 0, w, hh); }
  const s = Math.min(w / img.width, hh / img.height); const dw = img.width * s, dh = img.height * s; g.drawImage(img, (w - dw) / 2, (hh - dh) / 2, dw, dh);
  return c;
}
const resizer = fileTool(S, { id: 'social-image-resizer', name: 'Social Image Resizer', desc: 'Resize one photo to every social media size at once — crop to fill, or fit with a blurred or plain background', icon: I.crop, group: 'Make & resize',
  keywords: 'social media image resizer resize photo instagram story post youtube thumbnail banner linkedin x twitter crop', accept: 'image', label: 'Photo',
  fields: [fSel('size', 'Size', [['all', 'All sizes (ZIP)'], ...PRESETS.map((p) => [p.id, p.name] as [string, string])], 'all'), fSeg('mode', 'Fit', [['cover', 'Crop to fill'], ['blur', 'Fit + blur'], ['color', 'Fit + colour']], 'cover'),
    fSeg('focus', 'Keep', [['center', 'Centre'], ['top', 'Top'], ['bottom', 'Bottom'], ['left', 'Left'], ['right', 'Right']], 'center', { showIf: (o) => o.mode === 'cover' }), { ...fColor('bg', 'Background colour', '#ffffff'), showIf: (o: Opts) => o.mode === 'color' } as Field,
    fSeg('fmt', 'Format', FMT, 'jpg'), fRange('q', 'Quality', 90, 50, 100, 1, (v) => `${v}%`)],
  fn: async (ctx) => {
    const o = ctx.opts; const f = ctx.files[0]; const img = await openImage(f.file, f.name); const base = f.name.replace(/\.[^.]+$/, '') || 'image';
    const list = o.size === 'all' ? PRESETS : PRESETS.filter((p) => p.id === o.size);
    const blocks: Block[] = []; const outs = []; const rows: string[][] = [];
    for (const [i, p] of list.entries()) {
      ctx.progress(i / list.length, p.short);
      const { blob, ext } = await exportCanvas(fitInto(img, p.w, p.h, o.mode, o.focus, o.bg), o.fmt, Number(o.q));
      const name = `${base}-${p.id.replace(/-\d+-\d+$/, '')}-${p.w}x${p.h}.${ext}`;
      outs.push({ name, mime: blob.type, bytes: new Uint8Array(await blob.arrayBuffer()) }); rows.push([p.short, `${p.w}×${p.h}`, kb(blob.size)]);
      blocks.push({ t: 'image', blob, name, label: `${p.short} · ${p.w}×${p.h}`, width: p.w, height: p.h });
    }
    const up = list.filter((p) => p.w > img.width || p.h > img.height).map((p) => p.short);
    return [...(list.length > 1 ? [{ t: 'file', output: zipOutputs(outs, `${base}-social-sizes.zip`), label: `All ${list.length} sizes (ZIP)` } as Block, table(['Size', 'Pixels', 'File'], rows)] : []), ...blocks,
      ...(up.length ? [note(`Your photo is ${img.width}×${img.height}, so it was enlarged for: ${up.join(', ')}. Use a bigger photo for the sharpest result.`, 'warn')] : [])];
  } });

// ---------- profile picture ----------
const profile = fileTool(S, { id: 'profile-picture-maker', name: 'Profile Picture Maker', desc: 'Crop a photo into a round or square profile picture, with an optional coloured ring', icon: I.user, group: 'Make & resize',
  keywords: 'profile picture maker avatar pfp circle crop round photo border ring', accept: 'image', label: 'Photo',
  fields: [fSeg('size', 'Size', [['400', '400 px'], ['800', '800 px'], ['1080', '1080 px']], '800'), fSeg('shape', 'Shape', [['circle', 'Circle'], ['rounded', 'Rounded'], ['square', 'Square']], 'circle'),
    fRange('zoom', 'Zoom', 100, 100, 400, 5, (v) => `${v}%`), fRange('x', 'Move left / right', 0, -100, 100, 1), fRange('y', 'Move up / down', 0, -100, 100, 1),
    fRange('ring', 'Ring width', 4, 0, 15, 0.5, (v) => `${v}%`), fSeg('ringStyle', 'Ring', [['solid', 'Solid'], ['gradient', 'Gradient']], 'gradient'), fColor('r1', 'Ring colour', '#f59e0b'), { ...fColor('r2', 'Ring colour 2', '#db2777'), showIf: (o: Opts) => o.ringStyle === 'gradient' } as Field,
    fChk('gap', 'White gap inside the ring', true), fChk('transparent', 'Transparent corners (PNG)', true), fColor('bg', 'Corner colour', '#ffffff'), fSeg('fmt', 'Format', [['png', 'PNG'], ['jpg', 'JPG']], 'png')],
  fn: async (ctx) => {
    const o = ctx.opts; const f = ctx.files[0]; const img = await openImage(f.file, f.name); const N = Number(o.size) || 800; const { c, g } = canvas(N, N);
    const transparent = o.transparent && o.fmt === 'png' && o.shape !== 'square';
    if (!transparent) { g.fillStyle = o.bg; g.fillRect(0, 0, N, N); }
    const shapePath = (inset: number) => { const s = N - 2 * inset; g.beginPath(); if (o.shape === 'circle') g.arc(N / 2, N / 2, s / 2, 0, Math.PI * 2); else if (o.shape === 'rounded') g.roundRect(inset, inset, s, s, s * 0.22); else g.rect(inset, inset, s, s); };
    const ring = o.shape === 'square' && !Number(o.ring) ? 0 : Math.round((N * (Number(o.ring) || 0)) / 100); const gapW = ring && o.gap ? Math.max(2, Math.round(ring * 0.35)) : 0;
    if (ring) { const gr = g.createLinearGradient(0, 0, N, N); gr.addColorStop(0, o.r1); gr.addColorStop(1, o.ringStyle === 'gradient' ? o.r2 : o.r1); g.fillStyle = gr; shapePath(0); g.fill(); }
    if (gapW) { g.fillStyle = '#ffffff'; shapePath(ring); g.fill(); }
    const inset = ring + gapW; const s = N - 2 * inset;
    g.save(); shapePath(inset); g.clip();
    // Cover the shape, then zoom and pan within the photo.
    const z = (Number(o.zoom) || 100) / 100; const base = Math.max(s / img.width, s / img.height) * z; const dw = img.width * base, dh = img.height * base;
    const ox = ((Number(o.x) || 0) / 100) * ((dw - s) / 2), oy = ((Number(o.y) || 0) / 100) * ((dh - s) / 2);
    g.drawImage(img, inset + (s - dw) / 2 - ox, inset + (s - dh) / 2 - oy, dw, dh); g.restore();
    const { blob, ext } = await exportCanvas(c, o.fmt, 92);
    return [{ t: 'image', blob, name: `${f.name.replace(/\.[^.]+$/, '') || 'profile'}-profile-${N}.${ext}`, label: `${N}×${N}`, width: N, height: N, checker: transparent },
      stats([['Size', `${N} × ${N} px`], ['File', `${ext.toUpperCase()} · ${kb(blob.size)}`]]), note('Most apps show profile pictures as a circle — keep the face in the middle.')];
  } });

// ---------- counting ----------
const seg = typeof Intl !== 'undefined' && 'Segmenter' in Intl ? new Intl.Segmenter(undefined, { granularity: 'grapheme' }) : null;
export const graphemes = (s: string) => (seg ? [...seg.segment(s)].map((x) => x.segment) : Array.from(s));
const EMOJI = /\p{Extended_Pictographic}|\p{Regional_Indicator}/u;
// URLs as the platforms detect them: with a scheme, or a bare domain with a common TLD.
export const URL_RE = /\bhttps?:\/\/[^\s<>"]*[^\s<>".,!?;:)\]'’”]|\b(?:www\.)?(?:[a-z0-9-]+\.)+(?:com|org|net|io|co|dev|app|ai|uk|in|de|me|ly|gl|so|xyz|site|cv|info|tv|gg|us|ca|au|fr|es|it|nl|be|ch|jp|cn|br)\b(?:\/[^\s<>"]*[^\s<>".,!?;:)\]'’”])?/gi;
const inLight = (cp: number) => (cp <= 4351) || (cp >= 8192 && cp <= 8205) || (cp >= 8208 && cp <= 8223) || (cp >= 8242 && cp <= 8247);
/** X's weighted length: most Latin characters count 1, CJK and emoji count 2, every link counts 23. */
export function xLength(text: string) {
  const t = text.normalize('NFC'); let n = 0; let last = 0;
  const count = (s: string) => { for (const gph of graphemes(s)) { if (EMOJI.test(gph)) { n += 2; continue; } for (const ch of gph) n += inLight(ch.codePointAt(0)!) ? 1 : 2; } };
  for (const m of t.matchAll(URL_RE)) { count(t.slice(last, m.index)); n += 23; last = m.index! + m[0].length; }
  count(t.slice(last)); return n;
}
const mastoLength = (text: string) => graphemes(text.replace(URL_RE, 'x'.repeat(23)).replace(/(@[\w.]+)@[\w.-]+\.[a-z]{2,}/gi, '$1')).length;
const GSM = '@£$¥èéùìòÇ\nØø\rÅåΔ_ΦΓΛΩΠΨΣΘΞÆæßÉ !"#¤%&\'()*+,-./0123456789:;<=>?¡ABCDEFGHIJKLMNOPQRSTUVWXYZÄÖÑÜ§¿abcdefghijklmnopqrstuvwxyzäöñüà';
const GSM_EXT = '^{}\\[~]|€\f';
export function smsInfo(text: string) {
  let gsm = true, len = 0; for (const ch of text) { if (GSM.includes(ch)) len++; else if (GSM_EXT.includes(ch)) len += 2; else { gsm = false; break; } }
  if (!gsm) len = text.length; // UTF-16 units
  const single = gsm ? 160 : 70, multi = gsm ? 153 : 67; return { gsm, len, parts: len <= single ? (len ? 1 : 0) : Math.ceil(len / multi), single };
}
export type Counter = (s: string) => number;
const gLen: Counter = (s) => graphemes(s).length;
export const PLATFORMS: { id: string; name: string; limit: number; count: Counter; fold?: number }[] = [
  { id: 'x', name: 'X (Twitter) post', limit: 280, count: xLength },
  { id: 'threads', name: 'Threads post', limit: 500, count: gLen },
  { id: 'bluesky', name: 'Bluesky post', limit: 300, count: gLen },
  { id: 'mastodon', name: 'Mastodon post', limit: 500, count: mastoLength },
  { id: 'instagram', name: 'Instagram caption', limit: 2200, count: gLen, fold: 125 },
  { id: 'facebook', name: 'Facebook post', limit: 63206, count: gLen },
  { id: 'linkedin', name: 'LinkedIn post', limit: 3000, count: gLen, fold: 210 },
  { id: 'linkedin-headline', name: 'LinkedIn headline', limit: 220, count: gLen },
  { id: 'tiktok', name: 'TikTok caption', limit: 4000, count: gLen },
  { id: 'youtube-title', name: 'YouTube title', limit: 100, count: gLen },
  { id: 'youtube-desc', name: 'YouTube description', limit: 5000, count: gLen },
  { id: 'pinterest-title', name: 'Pinterest pin title', limit: 100, count: gLen },
  { id: 'pinterest-desc', name: 'Pinterest pin description', limit: 500, count: gLen },
  { id: 'meta', name: 'Search meta description', limit: 160, count: gLen },
];
const HASHTAG_RE = /(^|[^\p{L}\p{N}_&])#([\p{L}\p{N}_]*[\p{L}_][\p{L}\p{N}_]*)/gu;
export const hashtagsOf = (s: string) => [...s.matchAll(HASHTAG_RE)].map((m) => `#${m[2]}`);
const mentionsOf = (s: string) => [...s.matchAll(/(^|[^\w@])@(\w{1,30})/g)].map((m) => m[2]);

const counter = textTool(S, { id: 'social-character-counter', name: 'Social Character Counter', desc: 'See how your post measures up to the limits on X, Threads, Bluesky, Instagram, LinkedIn, TikTok, YouTube and more — counted the way each one does', icon: I.hashtag, group: 'Text',
  keywords: 'social media character counter limit twitter x 280 instagram caption linkedin threads bluesky mastodon tiktok youtube sms', rows: 8, label: 'Your post',
  sample: 'Big news: our app now works completely offline ✈️📴\n\nEdit PDFs, convert images and more — nothing leaves your phone. Try it today at https://example.com/download?ref=launch\n\n#offline #privacy #productivity',
  fn: (s) => {
    const gs = graphemes(s); const tags = hashtagsOf(s); const links = s.match(URL_RE) ?? []; const words = s.trim() ? s.trim().split(/\s+/).length : 0;
    const sms = smsInfo(s);
    const rows = PLATFORMS.map((p) => { const n = p.count(s); return [p.name, num(n), num(p.limit), n <= p.limit ? `✓ ${num(p.limit - n)} left` : `✗ ${num(n - p.limit)} over`]; });
    rows.push(['SMS text message', num(sms.len), `${sms.single} per part`, `${sms.parts} part${sms.parts === 1 ? '' : 's'} · ${sms.gsm ? 'GSM-7' : 'Unicode'}`]);
    const notes: Block[] = [];
    if (tags.length > 30) notes.push(note(`Instagram allows at most 30 hashtags — this has ${tags.length}.`, 'warn'));
    const ig = PLATFORMS.find((p) => p.id === 'instagram')!; if (gs.length > ig.fold!) notes.push(note(`Instagram shows about the first ${ig.fold} characters before “more”: “${gs.slice(0, ig.fold).join('').replace(/\s+/g, ' ').trim()}…”`));
    return [stats([['Characters', num(gs.length)], ['X count', num(xLength(s))], ['Words', num(words)], ['Hashtags', tags.length], ['Mentions', mentionsOf(s).length], ['Links', links.length], ['Emoji', gs.filter((x) => EMOJI.test(x)).length], ['Lines', s ? s.split('\n').length : 0]]),
      table(['Where', 'Count', 'Limit', 'Fits?'], rows), ...notes, note('X counts every link as 23 and emoji or CJK characters as 2. Mastodon counts links as 23 too.')];
  } });

// ---------- formatting ----------
export const BLANK = '\u2800'; // braille blank: keeps empty lines from being collapsed
const FILLERS: [string, string][] = [['braille', 'Invisible character (recommended)'], ['hangul', 'Hangul filler'], ['dot', 'A dot (.)'], ['none', 'Leave empty']];
const fillerOf = (k: string) => (k === 'braille' ? BLANK : k === 'hangul' ? '\u3164' : k === 'dot' ? '.' : '');
const BULLETS: [string, string][] = [['keep', 'Keep as typed'], ['•', '•'], ['▪️', '▪️'], ['✅', '✅'], ['👉', '👉'], ['→', '→'], ['—', '—']];

/** Tidy the lines and keep blank lines visible on apps that collapse them. */
export function fillBlankLines(text: string, filler: string, maxBlank: number, bullet = 'keep', keepIndent = false) {
  const ls = text.replace(/\r\n?/g, '\n').split('\n').map((l) => l.replace(/[ \t\u00a0]+$/, ''));
  const out: string[] = []; let blank = 0;
  for (let l of ls) {
    if (!l.trim()) { blank++; if (blank <= maxBlank && out.length) out.push(filler); continue; }
    blank = 0;
    if (bullet !== 'keep') l = l.replace(/^(\s*)[-*•▪◦–]\s+/, `$1${bullet} `);
    if (keepIndent) l = l.replace(/^[ \t]+/, (m) => '\u2002'.repeat(m.replace(/\t/g, '  ').length));
    else l = l.replace(/^[ \t]+/, '');
    out.push(l);
  }
  while (out.length && out[out.length - 1] === filler) out.pop();
  return out.join('\n');
}

const caption = textTool(S, { id: 'caption-formatter', name: 'Caption Formatter', desc: 'Tidy an Instagram or TikTok caption: keep your line breaks, neat bullets, and hashtags at the end or in a first comment', icon: I.textEdit, group: 'Text',
  keywords: 'caption formatter instagram caption line breaks spacing hashtags first comment tiktok', rows: 9, label: 'Caption',
  sample: 'Sunday reset ☀️   \n\n\n\nThree things that help me plan the week:\n- a 10 minute brain dump #planning\n- pick ONE big goal\n* block focus time #productivity\n\nWhat’s yours? Tell me below 👇 #sundayreset #Productivity #weeklyplanning',
  fields: [fSeg('tags', 'Hashtags', [['end', 'Move to the end'], ['comment', 'First comment'], ['keep', 'Leave where they are']], 'end'), fSeg('spacer', 'Gap before hashtags', [['dots', 'Dots'], ['blank', 'Blank line'], ['none', 'None']], 'dots', { showIf: (o) => o.tags === 'end' }),
    fChk('dedupe', 'Remove duplicate hashtags', true), fChk('limit', 'Keep at most 30 hashtags (Instagram’s limit)', true), fSel('bullet', 'Bullets', BULLETS, '•'), fSel('filler', 'Fill empty lines with', FILLERS, 'braille'), fNum('maxBlank', 'Empty lines in a row (at most)', 1, { min: 0, max: 3 })],
  fn: (s, o) => {
    if (!s.trim()) return null;
    let tags = hashtagsOf(s); let body = s;
    if (o.tags !== 'keep') body = s.replace(HASHTAG_RE, '$1').replace(/[ \t]+$/gm, '').replace(/[ \t]{2,}/g, ' ');
    if (o.dedupe) { const seen = new Set<string>(); tags = tags.filter((t) => { const k = t.toLowerCase(); if (seen.has(k)) return false; seen.add(k); return true; }); }
    const dropped = o.limit && tags.length > 30 ? tags.length - 30 : 0; if (dropped) tags = tags.slice(0, 30);
    const filler = fillerOf(o.filler);
    let cap = fillBlankLines(body, filler, Math.max(0, Math.min(3, Number(o.maxBlank) || 0)), o.bullet);
    const tagLine = tags.join(' '); let comment = '';
    if (o.tags === 'end' && tags.length) cap += o.spacer === 'dots' ? '\n.\n.\n.\n' + tagLine : o.spacer === 'blank' ? `\n${filler}\n${tagLine}` : `\n${tagLine}`;
    if (o.tags === 'comment') comment = tagLine;
    const n = graphemes(cap).length;
    return [{ t: 'text', value: cap, label: 'Caption', name: 'caption.txt' }, ...(comment ? [{ t: 'text', value: comment, label: 'First comment', name: 'first-comment.txt' } as Block] : []),
      stats([['Characters', `${num(n)} / 2,200`], ['Hashtags', `${tags.length} / 30`], ['Lines', cap.split('\n').length]]),
      ...(n > 2200 ? [note(`That’s ${num(n - 2200)} characters over Instagram’s 2,200 limit.`, 'warn')] : []), ...(dropped ? [note(`Removed ${dropped} hashtag${dropped === 1 ? '' : 's'} over the limit of 30.`, 'warn')] : [])];
  } });

const lineBreaks = textTool(S, { id: 'line-break-formatter', name: 'Line Break Formatter', desc: 'Keep your paragraphs and empty lines when you paste into Instagram, LinkedIn, TikTok or Facebook', icon: I.list, group: 'Text',
  keywords: 'line break formatter instagram line breaks spaces linkedin paragraphs empty lines invisible character', rows: 9, label: 'Text',
  sample: 'Lessons from shipping our first app:   \n\n\nStart small.\n\nTalk to users every week.\n\n    Measure what matters.\n\n\n\nThanks for reading!',
  fields: [fSel('filler', 'Fill empty lines with', FILLERS, 'braille'), fNum('maxBlank', 'Empty lines in a row (at most)', 1, { min: 0, max: 5 }), fChk('indent', 'Keep indents (with spaces apps don’t remove)', false), fSel('bullet', 'Bullets', BULLETS, 'keep')],
  fn: (s, o) => {
    if (!s.trim()) return null;
    const out = fillBlankLines(s, fillerOf(o.filler), Math.max(0, Math.min(5, Number(o.maxBlank) || 0)), o.bullet, !!o.indent);
    const filled = out.split('\n').filter((l) => l === fillerOf(o.filler) && l).length;
    return [{ t: 'text', value: out, label: 'Ready to paste', name: 'formatted.txt' }, stats([['Lines', out.split('\n').length], ['Empty lines kept', filled], ['Characters', num(graphemes(out).length)]]),
      note(o.filler === 'braille' ? 'Empty lines hold an invisible braille-blank character (U+2800), so apps can’t collapse them.' : o.filler === 'none' ? 'Empty lines are left empty — some apps will remove them.' : 'Empty lines hold a filler character so apps keep them.')];
  } });

// ---------- hashtags ----------
const stripMarks = (s: string) => s.normalize('NFD').replace(/\p{M}+/gu, '').normalize('NFC');
export function toHashtag(phrase: string, style: string, ascii: boolean) {
  let p = phrase.replace(/^#+/, ''); if (ascii) p = stripMarks(p);
  const words = p.split(/[^\p{L}\p{N}_]+/u).filter(Boolean); if (!words.length) return '';
  const cap = (w: string) => w.charAt(0).toUpperCase() + w.slice(1);
  const body = style === 'lower' ? words.join('').toLowerCase() : style === 'upper' ? words.join('').toUpperCase() : style === 'pascal' ? words.map((w) => (w === w.toUpperCase() && w.length > 1 && /\p{L}/u.test(w) ? w : cap(w.toLowerCase()))).join('')
    : style === 'camel' ? words.map((w, i) => (i ? cap(w.toLowerCase()) : w.toLowerCase())).join('') : words.join('');
  return `#${body}`;
}
const hashtags = textTool(S, { id: 'hashtag-formatter', name: 'Hashtag Formatter', desc: 'Turn words and phrases into clean hashtags — readable capitals, no duplicates, sorted and counted', icon: I.hashtag, group: 'Text',
  keywords: 'hashtag formatter generator camel case pascal case instagram tiktok remove duplicate hashtags', rows: 6, label: 'Words or phrases (one per line or comma)',
  sample: 'travel photography, golden hour\nnew york city\n#Wanderlust #travel ##sunset\ncafé culture, 2024',
  fields: [fSeg('split', 'Each line or comma is', [['phrase', 'One hashtag'], ['words', 'A hashtag per word']], 'phrase'), fSel('style', 'Capitals', [['pascal', 'EachWordCapitalised (easiest to read)'], ['camel', 'camelCase'], ['lower', 'lowercase'], ['upper', 'UPPERCASE'], ['keep', 'As typed']], 'pascal'),
    fChk('ascii', 'Remove accents (é → e)', false), fChk('dedupe', 'Remove duplicates', true), fSel('sort', 'Order', [['keep', 'As typed'], ['alpha', 'A → Z'], ['length', 'Shortest first']], 'keep'),
    fNum('max', 'At most (0 = no limit)', 30, { min: 0, max: 500 }), fSeg('sep', 'Separate with', [['space', 'Spaces'], ['line', 'New lines'], ['comma', 'Commas']], 'space')],
  fn: (s, o) => {
    if (!s.trim()) return null;
    const chunks = s.split(/[\n,;]+/).map((c) => c.trim()).filter(Boolean).flatMap((c) => (c.includes('#') || o.split === 'words' ? c.split(/\s+|(?=#)/) : [c]));
    let tags = chunks.map((c) => toHashtag(c, o.style, !!o.ascii)).filter((t) => t.length > 1);
    const digits = tags.filter((t) => /^#\d+$/.test(t)); tags = tags.filter((t) => !/^#\d+$/.test(t));
    if (o.dedupe) { const seen = new Set<string>(); tags = tags.filter((t) => { const k = t.toLowerCase(); if (seen.has(k)) return false; seen.add(k); return true; }); }
    if (o.sort === 'alpha') tags.sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' })); else if (o.sort === 'length') tags.sort((a, b) => a.length - b.length || a.localeCompare(b));
    const max = Number(o.max) || 0; const cut = max && tags.length > max ? tags.length - max : 0; if (cut) tags = tags.slice(0, max);
    if (!tags.length) fail('No hashtags could be made from that — use letters or numbers');
    const out = tags.join(o.sep === 'line' ? '\n' : o.sep === 'comma' ? ', ' : ' ');
    const long = tags.filter((t) => t.length > 100);
    return [{ t: 'text', value: out, label: 'Hashtags', name: 'hashtags.txt' }, stats([['Hashtags', tags.length], ['Characters', num(graphemes(out).length)]]),
      ...(digits.length ? [note(`Skipped ${digits.join(' ')} — a hashtag made only of numbers doesn’t work.`, 'warn')] : []), ...(cut ? [note(`Kept the first ${max}; ${cut} more were left out.`, 'warn')] : []),
      ...(long.length ? [note(`${long.length} hashtag${long.length === 1 ? ' is' : 's are'} over 100 characters, which most apps won’t link.`, 'warn')] : []),
      ...(o.style === 'pascal' ? [note('Capitalising each word makes hashtags readable for screen readers and for everyone.')] : [])];
  } });

// ---------- threads ----------
type Label = (i: number, n: number) => string;
const LABELS: Record<string, Label> = { suffix: (i, n) => ` ${i}/${n}`, prefix: (i, n) => `${i}/${n} `, paren: (i, n) => ` (${i}/${n})`, none: () => '' };
const sentences = (p: string) => p.match(/[^.!?…]+(?:[.!?…]+["'”’)\]]*|$)\s*/g)?.map((x) => x.trim()).filter(Boolean) ?? [p];

/** Pack text into posts no longer than cap (by the platform's counter): paragraphs, then sentences, then words. */
export function pack(text: string, cap: number, count: Counter): string[] {
  const posts: string[] = []; let cur = '';
  const push = () => { if (cur.trim()) posts.push(cur.trim()); cur = ''; };
  const add = (piece: string, joiner: string) => { const t = cur ? cur + joiner + piece : piece; if (count(t) <= cap) { cur = t; return true; } return false; };
  const words = (s: string) => {
    for (let w of s.split(/\s+/).filter(Boolean)) {
      if (add(w, ' ')) continue; push();
      while (count(w) > cap) { const gs = graphemes(w); let k = gs.length; while (k > 1 && count(gs.slice(0, k).join('')) > cap) k--; posts.push(gs.slice(0, k).join('')); w = gs.slice(k).join(''); }
      cur = w;
    }
  };
  for (const para of text.replace(/\r\n?/g, '\n').split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean)) {
    if (add(para, '\n\n')) continue;
    if (count(para) <= cap) { push(); cur = para; continue; }
    let first = true;
    for (const snt of sentences(para)) {
      if (add(snt, first ? '\n\n' : ' ')) { first = false; continue; }
      push(); first = false;
      if (count(snt) <= cap) cur = snt; else words(snt);
    }
  }
  push(); return posts;
}
export function splitThread(text: string, limit: number, count: Counter, label: Label, lead = '') {
  let n = pack(text, limit - count(label(9, 9)) - count(lead), count).length; let posts: string[] = [];
  for (let k = 0; k < 6; k++) {
    const reserve = Math.max(count(label(n, n)), count(label(1, n))); posts = pack(text, limit - reserve - count(lead), count);
    if (posts.length === n) break; n = posts.length;
  }
  const total = posts.length;
  return posts.map((p, i) => { const body = (i === 0 ? lead : '') + p; const l = label(i + 1, total); return total === 1 ? body : l.startsWith(' ') ? body + l : l + body; });
}
const threads = textTool(S, { id: 'thread-splitter', name: 'Thread Splitter', desc: 'Split long text into a numbered thread for X, Threads, Bluesky or Mastodon — breaking at paragraphs and sentences, never mid-word', icon: I.split, group: 'Text',
  keywords: 'thread splitter twitter thread maker x threads bluesky mastodon split long text tweetstorm', rows: 10, label: 'Long text',
  sample: 'We rebuilt our app to work fully offline. Here’s what we learned along the way.\n\nFirst, decide what “offline” really means. For us it meant no network calls at all — not even for fonts or analytics. That one rule simplified every later decision.\n\nSecond, test on the slowest phone you can find. Features that felt instant on a laptop took seconds on a five-year-old Android. We rewrote three of them to stream results instead of waiting.\n\nThird, privacy is a feature people notice. Reviews mention it more than any single tool.\n\nThanks for reading — questions welcome!',
  fields: [fSel('platform', 'For', [['x', 'X (Twitter) — 280'], ['threads', 'Threads — 500'], ['bluesky', 'Bluesky — 300'], ['mastodon', 'Mastodon — 500'], ['custom', 'Custom limit']], 'x'), fNum('limit', 'Characters per post', 280, { min: 20, max: 100000, showIf: (o) => o.platform === 'custom' }),
    fSel('numbers', 'Numbering', [['suffix', 'At the end: “… 1/5”'], ['prefix', 'At the start: “1/5 …”'], ['paren', 'At the end: “… (1/5)”'], ['none', 'None']], 'suffix'), fChk('emoji', 'Start with 🧵', false)],
  fn: (s, o) => {
    if (!s.trim()) return null;
    const p = PLATFORMS.find((x) => x.id === o.platform); const limit = p ? p.limit : Math.round(Number(o.limit)); if (!(limit >= 20)) fail('The limit must be at least 20 characters');
    const count = p?.count ?? gLen; const label = LABELS[o.numbers] ?? LABELS.suffix;
    const posts = splitThread(s, limit, count, label, o.emoji ? '🧵 ' : '');
    return [stats([['Posts', posts.length], ['Limit', num(limit)], ['Longest', num(Math.max(...posts.map(count)))]]),
      ...posts.map((x, i): Block => ({ t: 'text', value: x, label: `Post ${i + 1} of ${posts.length} · ${count(x)}/${limit}`, name: `post-${i + 1}.txt` })),
      { t: 'text', value: posts.join('\n\n---\n\n'), label: 'Whole thread', name: 'thread.txt' }];
  } });

export const SOCIAL_TOOLS: LiveTool[] = [maker, resizer, ...presetTools, profile, counter, caption, lineBreaks, hashtags, threads];
