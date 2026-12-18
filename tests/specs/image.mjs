// Image tools. Inputs are generated here (pngjs, Pillow for JPEG/AVIF/BMP/WebP, gifenc for an
// animated GIF). Outputs are decoded in Node and checked pixel by pixel against values worked
// out independently: CSS Filter Effects matrices, the Machado colour-vision model, exact
// geometry for crops, rotations and layouts, and byte-level checks of BMP, ICO and GIF files.
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { unzipSync, strFromU8 } from 'fflate';
import { eq, has, lacks, ok, match } from './_assert.mjs';
import { put, dir } from './_fixtures.mjs';

const require = createRequire(import.meta.url);
const { PNG } = require('pngjs');
const { GIFEncoder, quantize, applyPalette } = require('gifenc');

// ---------- fixtures ----------
const mk = (w, h, fn) => { const p = new PNG({ width: w, height: h }); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const c = fn(x, y); p.data.set([c[0], c[1], c[2], c[3] ?? 255], (y * w + x) * 4); } return PNG.sync.write(p); };
const RGB = mk(300, 100, (x) => [[255, 0, 0], [0, 255, 0], [0, 0, 255]][Math.floor(x / 100)]);
const F = {
  rgb: put('rgb.png', RGB),
  grad: put('grad.png', mk(64, 32, (x, y) => [x * 4, y * 8, 100])),
  grad2: put('grad-changed.png', mk(64, 32, (x, y) => (x >= 10 && x < 15 && y >= 10 && y < 15 ? [255, 255, 255] : [x * 4, y * 8, 100]))),
  gradCopy: put('grad-copy.png', mk(64, 32, (x, y) => [x * 4, y * 8, 100])),
  gradMark: put('grad-mark.png', mk(64, 32, (x, y) => (x >= 40 && x < 46 && y >= 10 && y < 16 ? [0, 0, 0] : [x * 4, y * 8, 100]))),
  alpha: put('alpha.png', mk(40, 40, (x, y) => (x >= 10 && x < 30 && y >= 10 && y < 30 ? [255, 0, 0, 255] : [0, 0, 0, 0]))),
  // Noise drawn from 12 colours: RGBA PNG can't squeeze it, an indexed PNG can.
  noise: put('noise.png', mk(96, 96, (x, y) => { const k = (x * 7919 + y * 104729 + ((x * y) % 13) * 31) % 12; return [k * 20, (k * 53) % 256, 255 - k * 17]; })),
  tall: put('tall.png', mk(100, 300, (x, y) => [[255, 0, 0], [0, 255, 0], [0, 0, 255]][Math.floor(y / 100)])),
  grey: put('grey.png', mk(100, 100, () => [128, 128, 128])),
  logo: put('logo.png', mk(200, 200, (x, y) => { const d = Math.hypot(x - 100, y - 100); return d < 10 ? [255, 255, 255] : d < 50 ? [220, 20, 20] : [255, 255, 255]; })),
  blueLogo: put('blue-logo.png', mk(100, 100, (x, y) => (x >= 30 && x < 70 && y >= 30 && y < 70 ? [250, 210, 0] : [51, 102, 204]))),
  green: put('green-screen.png', mk(200, 200, (x, y) => (x >= 50 && x < 150 && y >= 50 && y < 150 ? [128, 128, 128] : [0, 177, 64]))),
  // A signature: dark strokes on paper that's lit unevenly (brighter on the left).
  sig: put('signature-photo.png', mk(400, 200, (x, y) => { const paper = 235 - (x / 400) * 40; const ink = (Math.abs(y - 100) < 3 && x >= 80 && x < 320) || (Math.abs(y - (60 + (x - 120) * 0.5)) < 3 && x >= 120 && x < 200); return ink ? [40, 40, 50] : [paper, paper, paper - 5]; })),
};
// Three "scrolling" screenshots: a sticky 40 px header, 360 px of page, a sticky 30 px footer.
const row = (y) => [(y * 7) % 256, (y * 13 + 40) % 256, (y * 29 + 90) % 256];
const shot = (off) => mk(300, 430, (x, y) => (y < 40 ? [20, 30, 60] : y >= 400 ? [240, 240, 240] : row(off + y - 40).map((v, i) => (x % 50 < 25 ? v : 255 - v) * (i === 2 ? 1 : 1))));
F.shot1 = put('shot-1.png', shot(0)); F.shot2 = put('shot-2.png', shot(250)); F.shot3 = put('shot-3.png', shot(500));
// Pillow makes the JPEG, AVIF, BMP and WebP inputs.
const py = (code) => execFileSync('python3', ['-I', '-c', code], { cwd: dir });
py(`from PIL import Image
im = Image.new('RGB', (640, 480))
px = im.load()
import random
random.seed(3)
for y in range(480):
  for x in range(640): px[x, y] = (x * 255 // 640, y * 255 // 480, (x * y) % 256 if (x // 40 + y // 40) % 2 else 128)
im.save('photo.jpg', quality=98)
small = Image.new('RGB', (60, 40), (200, 30, 30)); small.save('small.avif'); small.save('small.bmp'); small.save('small.webp')
rgba = Image.new('RGBA', (40, 40), (0, 0, 0, 0)); rgba.paste((0, 128, 255, 255), (10, 10, 30, 30)); rgba.save('alpha.webp', lossless=True)
`);
Object.assign(F, { photo: `${dir}/photo.jpg`, avif: `${dir}/small.avif`, bmp: `${dir}/small.bmp`, webp: `${dir}/small.webp`, alphaWebp: `${dir}/alpha.webp` });
F.heic = put('photo.heic', Buffer.from('not really a heic file'));
// An animated GIF: red, green, blue frames, 100 ms each.
{ const enc = GIFEncoder(); for (const c of [[255, 0, 0], [0, 255, 0], [0, 0, 255]]) { const px = new Uint8Array(20 * 20 * 4); for (let i = 0; i < px.length; i += 4) px.set([...c, 255], i); const pal = quantize(px, 4); enc.writeFrame(applyPalette(px, pal), 20, 20, { palette: pal, delay: 100 }); } enc.finish(); F.gif = put('anim.gif', Buffer.from(enc.bytes())); }

// ---------- helpers ----------
const png = (im) => { ok(im.b64, `${im.name} missing bytes`); const b = Buffer.from(im.b64, 'base64'); ok(b[0] === 0x89 && b[1] === 0x50, `${im.name} is not PNG (${im.type})`); return PNG.sync.read(b); };
const pngB = (bytes) => PNG.sync.read(Buffer.from(bytes));
const at = (p, x, y) => { const i = (y * p.width + x) * 4; return [...p.data.subarray(i, i + 4)]; };
const near = (a, b, tol = 2, what = 'pixel') => ok(b.every((v, i) => Math.abs(a[i] - v) <= tol), `${what}: got ${a.slice(0, b.length)}, wanted ${b}`);
const dims = (im, w, h) => ok(im.w === w && im.h === h, `size ${im.w}×${im.h}, wanted ${w}×${h}`);
const unzip = (f) => unzipSync(new Uint8Array(f.bytes));
const thirds = (p, y = 50) => [at(p, 50, y), at(p, 150, y), at(p, 250, y)];
const R = [255, 0, 0], G = [0, 255, 0], B = [0, 0, 255];
// CSS Filter Effects matrices, written out from the spec.
const mul = (m, [r, g, b]) => [m[0] * r + m[1] * g + m[2] * b, m[3] * r + m[4] * g + m[5] * b, m[6] * r + m[7] * g + m[8] * b].map((v) => Math.round(Math.max(0, Math.min(255, v))));
const SEPIA = [0.393, 0.769, 0.189, 0.349, 0.686, 0.168, 0.272, 0.534, 0.131];
const SAT0 = [0.213, 0.715, 0.072, 0.213, 0.715, 0.072, 0.213, 0.715, 0.072];
const hueRot = (deg) => { const a = (deg * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a); return [0.213 + c * 0.787 - s * 0.213, 0.715 - c * 0.715 - s * 0.715, 0.072 - c * 0.072 + s * 0.928, 0.213 - c * 0.213 + s * 0.143, 0.715 + c * 0.285 + s * 0.14, 0.072 - c * 0.072 - s * 0.283, 0.213 - c * 0.213 - s * 0.787, 0.715 - c * 0.715 + s * 0.715, 0.072 + c * 0.928 + s * 0.072]; };
const lum = ([r, g, b]) => 0.2126 * r + 0.7152 * g + 0.0722 * b;
// Machado et al. 2009, severity 1, applied in linear RGB.
const lin = (v) => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
const delin = (v) => Math.round(255 * Math.max(0, Math.min(1, v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055)));
const PROT = [0.152286, 1.052583, -0.204868, 0.114503, 0.786281, 0.099216, -0.003882, -0.048116, 1.051998];
const cvd = (m, c) => { const l = c.map(lin); return [m[0] * l[0] + m[1] * l[1] + m[2] * l[2], m[3] * l[0] + m[4] * l[1] + m[5] * l[2], m[6] * l[0] + m[7] * l[1] + m[8] * l[2]].map(delin); };
const rgbToHue = ([r, g, b]) => { r /= 255; g /= 255; b /= 255; const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn; if (!d) return 0; const h = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4; return (h * 60 + 360) % 360; };
const bmpInfo = (b) => ({ sig: b.subarray(0, 2).toString(), w: b.readInt32LE(18), h: b.readInt32LE(22), bpp: b.readUInt16LE(28), off: b.readUInt32LE(10) });
const icoInfo = (b) => { const n = b.readUInt16LE(4); return { type: b.readUInt16LE(2), n, entries: Array.from({ length: n }, (_, i) => { const e = 6 + 16 * i; const size = b.readUInt32LE(e + 8), off = b.readUInt32LE(e + 12); return { w: b[e] || 256, h: b[e + 1] || 256, png: pngB(b.subarray(off, off + size)) }; }) }; };
const gifFrames = (b) => { let n = 0; for (let i = 0; i < b.length - 1; i++) if (b[i] === 0x21 && b[i + 1] === 0xf9) n++; return n; };
const opaqueBox = (p) => { let x0 = 1e9, y0 = 1e9, x1 = -1, y1 = -1; for (let y = 0; y < p.height; y++) for (let x = 0; x < p.width; x++) if (p.data[(y * p.width + x) * 4 + 3] > 128) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); } return { x0, y0, x1, y1 }; };
const stdev = (p) => { let s = 0, s2 = 0, n = 0; for (let i = 0; i < p.data.length; i += 4) { s += p.data[i]; s2 += p.data[i] ** 2; n++; } const m = s / n; return { mean: m, sd: Math.sqrt(s2 / n - m * m) }; };
const fxSpec = (opts, check, file = F.rgb) => ({ files: [file], opts: { fmt: 'png', ...opts }, check: (r) => check(png(r.image(0)), r) });

export default {
  // ---------- edit ----------
  'image-resizer': [
    { files: [F.rgb], opts: { mode: 'px', w: 150, h: 0, fmt: 'png' }, check: (r) => { dims(r.image(0), 150, 50); eq(r.stat('Size'), '300 × 100 → 150 × 50'); const t = thirds(png(r.image(0)), 25).map((c, i) => [c, [R, G, B][i]]); for (const [c] of t) ok(c, ''); near(at(png(r.image(0)), 25, 25), R); near(at(png(r.image(0)), 125, 25), B, 2); } },
    { opts: { w: 100, h: 100, fit: 'cover' }, check: (r) => { const p = png(r.image(0)); eq(p.width, 100); near(at(p, 5, 5), G, 3); near(at(p, 95, 95), G, 3); } },
    { opts: { fit: 'pad', bg: '#ff00ff' }, check: (r) => { const p = png(r.image(0)); eq(p.height, 100); near(at(p, 50, 5), [255, 0, 255]); near(at(p, 50, 50), G, 3); near(at(p, 5, 50), R, 3); } },
    { opts: { fit: 'stretch' }, check: (r) => { const p = png(r.image(0)); near(at(p, 10, 50), R, 3); near(at(p, 50, 50), G, 3); near(at(p, 90, 50), B, 3); } },
    { opts: { fit: 'contain' }, check: (r) => dims(r.image(0), 100, 33) },
    { opts: { mode: 'percent', pct: 200, upscale: false }, check: (r) => dims(r.image(0), 300, 100) },
    { opts: { upscale: true }, check: (r) => dims(r.image(0), 600, 200) },
    { opts: { mode: 'long', long: 60 }, check: (r) => dims(r.image(0), 60, 20) },
    { opts: { mode: 'px', w: 0, h: 0 }, error: /width, a height/ },
  ],
  'image-cropper': [
    { files: [F.rgb], opts: { by: 'ratio', ratio: '1:1', px: 0, fmt: 'png' }, check: (r) => { const p = png(r.image(0)); eq(p.width, 100); eq(p.height, 100); near(at(p, 99, 99), R); has(r.image(1).label, 'Crop area'); } },
    { opts: { px: 100 }, check: (r) => near(at(png(r.image(0)), 0, 0), B) },
    { opts: { ratio: '16:9', px: 50, py: 50, size: 50 }, check: (r) => { dims(r.image(0), 89, 50); near(at(png(r.image(0)), 44, 25), G); } },
    { opts: { by: 'px', x: 100, y: 0, cw: 100, ch: 100 }, check: (r) => { const p = png(r.image(0)); dims(r.image(0), 100, 100); near(at(p, 0, 0), G); near(at(p, 99, 99), G); } },
    { opts: { x: 400 }, error: /outside the 300×100 image/ },
  ],
  'image-rotator': [
    { files: [F.rgb], opts: { angle: '90', fmt: 'png' }, check: (r) => { const p = png(r.image(0)); eq(p.width, 100); eq(p.height, 300); near(at(p, 50, 10), R); near(at(p, 50, 290), B); } },
    { opts: { angle: '180' }, check: (r) => near(at(png(r.image(0)), 10, 50), B) },
    { opts: { angle: '270' }, check: (r) => near(at(png(r.image(0)), 50, 10), B) },
    { opts: { angle: 'custom', deg: 45, expand: true, fill: 'transparent' }, check: (r) => { const p = png(r.image(0)); ok(Math.abs(p.width - 283) <= 1 && Math.abs(p.height - 283) <= 1, `${p.width}×${p.height}`); eq(at(p, 1, 1)[3], 0, 'transparent corner'); near(at(p, 141, 141), G); } },
    { opts: { fill: 'color', bg: '#ffff00' }, check: (r) => near(at(png(r.image(0)), 1, 1), [255, 255, 0, 255]) },
  ],
  'image-flipper': [
    { files: [F.rgb], opts: { dir: 'h', fmt: 'png' }, check: (r) => { const [a, , c] = thirds(png(r.image(0))); near(a, B); near(c, R); } },
    { files: [F.grad], opts: { dir: 'v' }, check: (r) => { const p = png(r.image(0)); near(at(p, 10, 0), [40, 248, 100]); near(at(p, 10, 31), [40, 0, 100]); } },
    { opts: { dir: 'both' }, check: (r) => near(at(png(r.image(0)), 0, 0), [252, 248, 100]) },
  ],
  'image-splitter': [
    { files: [F.rgb], check: (r) => { const z = unzip(r.file(0)); eq(Object.keys(z).sort().join(','), 'rgb-1.png,rgb-2.png,rgb-3.png'); [R, G, B].forEach((c, i) => { const p = pngB(z[`rgb-${i + 1}.png`]); eq(p.width, 100); near(at(p, 50, 50), c); }); } },
    { opts: { rows: 2, cols: 2 }, check: (r) => { const z = unzip(r.file(0)); eq(Object.keys(z).length, 4); ok(z['rgb-r2-c2.png'], 'row/column names'); const p = pngB(z['rgb-r2-c2.png']); eq(p.width, 150); eq(p.height, 50); near(at(p, 140, 40), B); } },
    { opts: { rows: 0 }, error: /1 to 20/ },
  ],
  'add-border-and-frame': [
    { files: [F.rgb], opts: { style: 'solid', size: 10, color: '#000000', fmt: 'png' }, check: (r) => { const p = png(r.image(0)); eq(p.width, 360); eq(p.height, 160); near(at(p, 2, 2), [0, 0, 0, 255]); near(at(p, 80, 80), R); } },
    { opts: { style: 'polaroid', color: '#ffffff', caption: 'Summer' }, check: (r) => { const p = png(r.image(0)); eq(p.width, 360); eq(p.height, 100 + 30 + 120); near(at(p, 5, 245), [255, 255, 255, 255]); } },
    { opts: { style: 'mat', line: '#ff0000' }, check: (r) => dims(r.image(0), 360, 160) },
  ],
  'rounded-corners': [
    { files: [F.rgb], opts: { radius: 50 }, check: (r) => { const p = png(r.image(0)); eq(at(p, 1, 1)[3], 0); eq(at(p, 298, 98)[3], 0); near(at(p, 150, 50), [0, 255, 0, 255]); } },
    { opts: { fill: true, bg: '#0000ff', radius: 20 }, check: (r) => near(at(png(r.image(0)), 0, 0), [0, 0, 255, 255]) },
  ],
  'circle-crop': [
    { files: [F.rgb], check: (r) => { const p = png(r.image(0)); eq(p.width, 100); eq(at(p, 2, 2)[3], 0); near(at(p, 50, 50), [0, 255, 0, 255]); near(at(p, 50, 1), [0, 255, 0], 3); } },
    { opts: { px: 0 }, check: (r) => near(at(png(r.image(0)), 50, 50), R) },
    { opts: { shape: 'oval', ring: 5, ringColor: '#000000' }, check: (r) => { const p = png(r.image(0)); eq(p.width, 300); eq(p.height, 100); eq(at(p, 1, 1)[3], 0); near(at(p, 150, 2), [0, 0, 0, 255], 10, 'outline'); } },
  ],
  'blur-and-redact': [
    { files: [F.grad], opts: { boxes: '0, 0, 50, 100', how: 'box', color: '#ff0000', fmt: 'png' }, check: (r) => { const p = png(r.image(0)); near(at(p, 10, 10), [255, 0, 0, 255]); near(at(p, 31, 31), [255, 0, 0]); near(at(p, 40, 10), [160, 80, 100]); ok(r.of('node').length === 1, 'area editor shown'); } },
    { files: [F.rgb], opts: { boxes: '25, 0, 50, 100', how: 'blur', strength: 100 }, check: (r) => { const p = png(r.image(0)); near(at(p, 10, 50), R, 0, 'outside the area is untouched'); near(at(p, 290, 50), B, 0); const e = at(p, 100, 50); ok(e[0] > 30 && e[1] > 30, `blurred across the edge: ${e}`); has(r.all(), 'solid box is safest'); } },
    { opts: { how: 'pixelate', boxes: '0, 0, 100, 100', strength: 50 }, check: (r) => { const p = png(r.image(0)); const a = at(p, 0, 0), b = at(p, 5, 5); eq(a.join(), b.join(), 'pixelated block'); } },
    // Drag on the picture: the area is added to the field, and the result updates.
    { before: async (api) => { const c = await api.page.$('.area-editor'); await c.scrollIntoViewIfNeeded(); const bx = await c.boundingBox(); await api.page.mouse.move(bx.x + bx.width * 0.05, bx.y + bx.height * 0.1); await api.page.mouse.down(); await api.page.mouse.move(bx.x + bx.width * 0.2, bx.y + bx.height * 0.6, { steps: 4 }); await api.page.mouse.up(); },
      check: async (r, api) => { const v = await api.page.$eval('#fld-boxes', (el) => el.value); eq(v.split('\n').length, 2, `areas: ${v}`); match(v.split('\n')[1], /^5, 10, 15, 50$/); } },
    { opts: { boxes: '1, 2, 3' }, error: /left, top, width, height/ },
    { opts: { boxes: '' }, error: /Drag on the picture/ },
  ],
  'remove-watermark-from-image': [
    { files: [F.gradMark], opts: { boxes: '60, 25, 15, 30', grain: 0, fmt: 'png' }, check: (r) => { const p = png(r.image(0)); for (const [x, y] of [[42, 12], [44, 14]]) { const c = at(p, x, y); near(c, [x * 4, y * 8, 100], 30, `filled from around (${x},${y})`); } near(at(p, 5, 5), [20, 40, 100], 0, 'outside untouched'); } },
    { opts: { grain: 100 }, check: (r) => { const c = at(png(r.image(0)), 43, 13); ok(c[0] > 100, `no black left: ${c}`); } },
  ],
  'photo-editor': [
    { files: [F.rgb], opts: { rot: '90', ratio: '1:1', fmt: 'png' }, check: (r) => { const p = png(r.image(0)); eq(p.width, 100); eq(p.height, 100); near(at(p, 50, 50), G); } },
    { opts: { rot: '0', ratio: 'none', grayscale: 100 }, check: (r) => { const p = png(r.image(0)); near(at(p, 50, 50), mul([0.2126, 0.7152, 0.0722, 0.2126, 0.7152, 0.0722, 0.2126, 0.7152, 0.0722], R), 1); } },
    { opts: { grayscale: 0, flip: 'h', long: 150 }, check: (r) => { const p = png(r.image(0)); eq(p.width, 150); near(at(p, 10, 25), B, 4); } },
    { opts: { flip: 'none', long: 0, straighten: 10 }, check: (r) => { const p = png(r.image(0)); dims(r.image(0), 300, 100); eq(at(p, 0, 0)[3], 255, 'straighten zooms in, so no empty corners'); } },
  ],
  'image-watermark': [
    { files: [F.rgb], opts: { text: 'WM', mode: 'one', pos: 'br', size: 20, opacity: 100, color: '#ffffff', shadow: false, fmt: 'png' }, check: (r) => { const p = png(r.image(0)); let white = 0; for (let y = 50; y < 100; y++) for (let x = 200; x < 300; x++) { const c = at(p, x, y); if (c[0] > 200 && c[1] > 200 && c[2] > 200) white++; } ok(white > 50, `text in the bottom-right (${white})`); near(at(p, 20, 20), R, 0, 'rest untouched'); } },
    { opts: { mode: 'tile', size: 10, rot: 0 }, check: (r) => { const p = png(r.image(0)); let white = 0; for (let x = 0; x < 300; x++) for (let y = 0; y < 100; y++) { const c = at(p, x, y); if (c[0] > 200 && c[1] > 200 && c[2] > 200) white++; } ok(white > 400, `tiled (${white})`); } },
    { opts: { text: '' }, error: /watermark text/ },
  ],
  'add-text-to-image': { files: [F.rgb], opts: { text: 'Hi', pos: 'mc', size: 30, color: '#ffffff', shadow: false, box: false, fmt: 'png' }, check: (r) => { const p = png(r.image(0)); let w = 0; for (let y = 30; y < 70; y++) for (let x = 120; x < 180; x++) { const c = at(p, x, y); if (c[0] > 200 && c[2] > 200) w++; } ok(w > 30, `text in the centre (${w})`); near(at(p, 10, 10), R, 0); } },
  'add-caption-to-image': [
    { files: [F.rgb], opts: { text: 'A caption', where: 'bottom', bar: '#111111', fmt: 'png' }, check: (r) => { const p = png(r.image(0)); eq(p.width, 300); ok(p.height > 100, 'bar added'); near(at(p, 1, p.height - 2), [17, 17, 17, 255]); near(at(p, 50, 50), R, 0); } },
    { opts: { where: 'top' }, check: (r) => { const p = png(r.image(0)); near(at(p, 1, 1), [17, 17, 17]); near(at(p, 50, p.height - 2), R, 0); } },
    { opts: { where: 'inside' }, check: (r) => dims(r.image(0), 300, 100) },
  ],
  'meme-generator': { files: [F.rgb], opts: { top: 'TOP', bottom: 'BOTTOM', fmt: 'png' }, check: (r) => { const p = png(r.image(0)); const white = (y0, y1) => { let n = 0; for (let y = y0; y < y1; y++) for (let x = 0; x < 300; x++) { const c = at(p, x, y); if (c[0] > 220 && c[1] > 220 && c[2] > 220) n++; } return n; }; ok(white(0, 35) > 40 && white(65, 100) > 40, `text at top and bottom (${white(0, 35)}, ${white(65, 100)})`); ok(white(40, 60) < 10, 'middle clear'); } },

  // ---------- compress & convert ----------
  'image-compressor': [
    { files: [F.photo], check: (r) => { const im = r.image(0); eq(im.type, 'image/jpeg'); dims(im, 640, 480); ok(im.size < readFileSync(F.photo).length * 0.7, `smaller: ${im.size}`); match(r.stat('Saved'), /^\d+%$/); } },
    { opts: { how: 'size', kb: 20 }, check: (r) => { const im = r.image(0); ok(im.size <= 20 * 1024, `≤ 20 KB (${im.size})`); match(im.label, /quality \d+%/); } },
    { opts: { how: 'quality', max: 320 }, check: (r) => dims(r.image(0), 320, 240) },
    { files: [F.noise], opts: { fmt: 'png8', colors: 16, max: 0 }, check: (r) => { const im = r.image(0); const b = Buffer.from(im.b64, 'base64'); eq(b[25], 3, 'indexed PNG'); const p = png(im); const s = new Set(); for (let i = 0; i < p.data.length; i += 4) s.add(p.data.readUInt32BE(i)); ok(s.size <= 16, `${s.size} colours`); has(im.label, 'colours'); } },
    { files: [F.alpha], opts: { fmt: 'auto', colors: 256 }, check: (r) => { const p = png(r.image(0)); eq(at(p, 1, 1)[3], 0, 'transparency kept'); near(at(p, 20, 20), [255, 0, 0, 255]); } },
  ],
  'batch-compressor': { files: [F.photo, F.grad], check: (r) => { const z = unzip(r.file(0)); eq(Object.keys(z).sort().join(','), 'grad-compressed.png,photo-compressed.jpg'); eq(r.table(0).rows.length, 2); } },
  'image-converter': [
    { files: [F.rgb], opts: { to: 'webp' }, check: (r) => { eq(r.image(0).type, 'image/webp'); near(r.image(0).px.c, G, 4); } },
    { opts: { to: 'bmp' }, check: (r) => { const f = r.file(0); eq(f.name, 'rgb.bmp'); const b = f.bytes; const i = bmpInfo(b); eq(i.sig, 'BM'); eq(i.w, 300); eq(i.h, 100); eq(i.bpp, 24); const px = (x, y) => { const o = i.off + (99 - y) * 900 + x * 3; return [b[o + 2], b[o + 1], b[o]]; }; near(px(50, 10), R, 0); near(px(150, 10), G, 0); near(px(250, 90), B, 0); } },
    { opts: { to: 'ico' }, check: (r) => { const i = icoInfo(r.file(0).bytes); eq(i.type, 1); eq(i.n, 1); eq(i.entries[0].w, 256); const p = i.entries[0].png; eq(p.width, 256); eq(at(p, 128, 5)[3], 0, 'letterboxed'); near(at(p, 128, 128), [0, 255, 0, 255]); } },
    { opts: { to: 'gif' }, check: (r) => { eq(r.image(0).type, 'image/gif'); eq(Buffer.from(r.image(0).b64, 'base64').subarray(0, 6).toString(), 'GIF89a'); } },
    { files: [F.alpha], opts: { to: 'jpg', bg: '#ff00ff' }, check: (r) => { eq(r.image(0).type, 'image/jpeg'); near(r.image(0).px.tl, [255, 0, 255], 30, 'JPEG chroma'); has(r.all(), 'filled with #ff00ff'); } },
  ],
  'batch-converter': { files: [F.rgb, F.grad], opts: { to: 'jpg' }, check: (r) => { const z = unzip(r.file(0)); eq(Object.keys(z).sort().join(','), 'grad.jpg,rgb.jpg'); for (const b of Object.values(z)) ok(b[0] === 0xff && b[1] === 0xd8, 'JPEG'); } },
  'jpg-to-png': { files: [F.photo], check: (r) => { const p = png(r.image(0)); eq(p.width, 640); eq(r.stat('Format'), 'PNG'); } },
  'png-to-jpg': { files: [F.alpha], opts: { bg: '#00ff00' }, check: (r) => { eq(r.image(0).type, 'image/jpeg'); near(r.image(0).px.tl, G, 6); } },
  'jpg-to-webp': { files: [F.photo], check: (r) => { eq(r.image(0).type, 'image/webp'); dims(r.image(0), 640, 480); } },
  'png-to-webp': { files: [F.alpha], check: (r) => { eq(r.image(0).type, 'image/webp'); eq(r.image(0).px.tl[3], 0, 'transparency kept'); } },
  'webp-to-jpg': { files: [F.webp], check: (r) => { eq(r.image(0).type, 'image/jpeg'); near(r.image(0).px.c, [200, 30, 30], 12); } },
  'webp-to-png': { files: [F.alphaWebp], check: (r) => { const p = png(r.image(0)); eq(at(p, 1, 1)[3], 0); near(at(p, 20, 20), [0, 128, 255, 255]); } },
  'avif-to-jpg': { files: [F.avif], check: (r) => { eq(r.image(0).type, 'image/jpeg'); dims(r.image(0), 60, 40); near(r.image(0).px.c, [200, 30, 30], 14); } },
  'avif-to-png': { files: [F.avif], check: (r) => { const p = png(r.image(0)); eq(p.width, 60); near(at(p, 30, 20), [200, 30, 30], 14); } },
  'bmp-to-png': { files: [F.bmp], check: (r) => { const p = png(r.image(0)); near(at(p, 30, 20), [200, 30, 30, 255], 0); } },
  'heic-to-jpg': [
    { files: [F.photo], check: (r) => eq(r.image(0).type, 'image/jpeg') },
    { files: [F.heic], error: /can’t open HEIC/ },
  ],
  'gif-to-png': [
    { files: [F.gif], check: (r) => { const p = png(r.image(0)); eq(p.width, 20); near(at(p, 10, 10), [255, 0, 0, 255]); } },
    { opts: { which: 'all' }, check: (r) => { const z = unzip(r.file(0)); const names = Object.keys(z).sort(); eq(names.join(','), 'anim-frame-001.png,anim-frame-002.png,anim-frame-003.png'); near(at(pngB(z['anim-frame-002.png']), 10, 10), [0, 255, 0, 255]); eq(r.stat('Length'), '0.30 s'); } },
  ],
  'image-optimizer': [
    { files: [F.grad], check: (r) => { const sizes = r.table(0).rows.map((x) => x[1]); ok(r.table(0).rows[0][2] === '✓ smallest', 'smallest first and chosen'); ok(sizes.length >= 3, `tried ${sizes.length}`); } },
    { files: [F.photo], opts: { max: 320 }, check: (r) => { dims(r.image(0), 320, 240); ok(r.table(0).rows.some((x) => x[2] === 'too few colours for a photo'), '256 colours not used for a photo'); lacks(r.stat('Best'), '256'); } },
  ],
  'batch-resize': [
    { files: [F.rgb, F.grad], opts: { mode: 'long', long: 50 }, check: (r) => { const z = unzip(r.file(0)); eq(pngB(z['rgb-resized.png']).width, 50); eq(pngB(z['rgb-resized.png']).height, 17); eq(pngB(z['grad-resized.png']).height, 25); } },
  ],
  'batch-rotate': [
    { files: [F.rgb, F.grad], opts: { angle: '90' }, check: (r) => { const z = unzip(r.file(0)); const a = pngB(z['rgb-rotated.png']), b = pngB(z['grad-rotated.png']); eq(`${a.width}x${a.height},${b.width}x${b.height}`, '100x300,32x64'); } },
    { opts: { angle: '0' }, check: (r) => { const z = unzip(r.file(0)); eq(pngB(z['rgb-rotated.png']).width, 300); } },
  ],
  'batch-crop-to-ratio': { files: [F.rgb, F.grad], opts: { ratio: '1:1' }, check: (r) => { const z = unzip(r.file(0)); const a = pngB(z['rgb-cropped.png']), b = pngB(z['grad-cropped.png']); eq(`${a.width}x${a.height},${b.width}x${b.height}`, '100x100,32x32'); near(at(a, 50, 50), [0, 255, 0, 255]); } },
  'rotate-flip-and-crop-batch': { files: [F.rgb, F.grad], opts: { angle: '90', dir: 'v', ratio: '1:1' }, check: (r) => { const z = unzip(r.file(0)); const a = pngB(z['rgb-edited.png']); eq(a.width, 100); eq(a.height, 100); near(at(a, 50, 50), [0, 255, 0, 255]); } },

  // ---------- info & colour ----------
  'image-metadata': { files: ['exifJpg'], check: (r) => { has(r.all(), 'TestCam'); has(r.all(), 'Jane Doe'); } },
  'remove-metadata': { files: ['exifJpg'], check: (r) => { const f = r.file(0); ok(f.bytes[0] === 0xff && f.bytes[1] === 0xd8, 'still a JPEG'); lacks(f.bytes.toString('latin1'), 'TestCam'); lacks(f.bytes.toString('latin1'), 'Jane Doe'); } },
  'image-dimensions': { files: [F.rgb, F.photo], check: (r) => { const rows = r.table(0).rows; eq(rows[0].slice(0, 4).join('|'), 'rgb.png|300 × 100|3:1|0.03 MP'); eq(rows[1].slice(1, 3).join('|'), '640 × 480|4:3'); } },
  'image-viewer': { files: [F.rgb], check: (r) => { eq(r.stat('Size'), '300 × 100'); eq(r.stat('Transparency'), 'No'); ok(r.of('node').some((n) => n.html.includes('<svg')), 'histogram'); const cols = r.table(0).rows.map((x) => x[0]); for (const c of ['#ff0000', '#00ff00', '#0000ff']) ok(cols.includes(c), `has ${c}`); } },
  'image-to-base64': [
    { files: [F.rgb], check: (r) => { const uri = r.textBy('Data URI'); match(uri, /^data:image\/png;base64,/); ok(Buffer.from(uri.split(',')[1], 'base64').equals(RGB), 'exact bytes'); eq(r.textBy('HTML'), `<img src="${uri}" alt="">`); } },
    { opts: { re: 'webp' }, check: (r) => match(r.textBy('Data URI'), /^data:image\/webp;base64,/) },
  ],
  'color-extractor': { files: [F.rgb], opts: { k: 3 }, check: (r) => { const rows = r.table(0).rows; eq(rows.map((x) => x[0]).sort().join(','), '#0000ff,#00ff00,#ff0000'); for (const x of rows) ok(Math.abs(parseFloat(x[4]) - 33.3) < 3, `share ${x[4]}`); eq(rows.find((x) => x[0] === '#ff0000')[1], 'rgb(255, 0, 0)'); } },
  'palette-from-image': { files: [F.rgb], opts: { k: 3, sort: 'light', prefix: 'brand' }, check: (r) => { eq(JSON.parse(r.textBy('JSON')).join(','), '#00ff00,#ff0000,#0000ff'); has(r.textBy('CSS'), '--brand-1: #00ff00;'); const p = png(r.image(0)); eq(p.width, 600); near(at(p, 100, 100), [0, 255, 0, 255]); } },
  'image-compare': [
    { files: [F.grad, F.grad2], check: (r) => { eq(r.stat('Changed pixels'), '25'); eq(r.stat('Different pixels'), `${Number(((25 / 2048) * 100).toFixed(2))}%`); const p = png(r.image(0)); near(at(p, 12, 12), [255, 0, 40]); eq(r.stat('Sizes'), 'same (64×32)'); } },
    { files: [F.gradCopy, F.grad], check: (r) => { eq(r.stat('Changed pixels'), '0'); eq(r.stat('PSNR'), 'identical'); has(r.all(), 'No differences'); } },
  ],

  // ---------- filters & effects ----------
  'image-filters': [
    fxSpec({ brightness: 50 }, (p, r) => { near(thirds(p)[0], [128, 0, 0], 1); eq(r.textBy('CSS (brightness to invert only)'), 'filter: brightness(50%);'); }),
    { opts: { brightness: 100, saturate: 0 }, check: (r) => { const [a, b, c] = thirds(png(r.image(0))); near(a, mul(SAT0, R), 1); near(b, mul(SAT0, G), 1); near(c, mul(SAT0, B), 1); } },
    { opts: { saturate: 100, hue: 90 }, check: (r) => near(thirds(png(r.image(0)))[0], mul(hueRot(90), R), 1) },
    { opts: { hue: 0, contrast: 50 }, check: (r) => near(thirds(png(r.image(0)))[0], [191, 64, 64], 1) },
  ],
  'image-effects': [
    fxSpec({ look: 'noir', amount: 100 }, (p) => { const c = at(p, 150, 10); eq(c[0], c[1]); eq(c[1], c[2]); }),
    { opts: { look: 'vintage', amount: 0 }, check: (r) => near(thirds(png(r.image(0)))[1], G, 0) },
    { opts: { look: 'warm', amount: 100 }, check: (r) => { const c = at(png(r.image(0)), 150, 50); ok(c[0] > 0, `warmer: ${c}`); } },
  ],
  'grayscale-image': [
    fxSpec({ method: 'luminance', amount: 100 }, (p) => { near(thirds(p)[0], [54, 54, 54], 1); near(thirds(p)[1], [182, 182, 182], 1); }),
    { opts: { method: 'average' }, check: (r) => near(thirds(png(r.image(0)))[0], [85, 85, 85], 1) },
    { opts: { method: 'red' }, check: (r) => { const [a, b] = thirds(png(r.image(0))); near(a, [255, 255, 255], 0); near(b, [0, 0, 0], 0); } },
    { opts: { method: 'luminance', amount: 50 }, check: (r) => near(thirds(png(r.image(0)))[0], [155, 27, 27], 1) },
  ],
  'sepia-filter': fxSpec({ amount: 100 }, (p) => { near(thirds(p)[0], mul(SEPIA, R), 1); near(thirds(p)[1], mul(SEPIA, G), 1); }),
  'invert-colors': [fxSpec({ amount: 100 }, (p) => { near(thirds(p)[0], [0, 255, 255], 0); near(thirds(p)[2], [255, 255, 0], 0); }), { files: [F.alpha], check: (r) => { const p = png(r.image(0)); eq(at(p, 1, 1)[3], 0, 'alpha kept'); near(at(p, 20, 20), [0, 255, 255, 255]); } }],
  'duotone-effect': fxSpec({ dark: '#000000', light: '#ffffff', contrast: 100 }, (p) => { near(thirds(p)[0], [54, 54, 54], 1); near(thirds(p)[1], [182, 182, 182], 1); }),
  'posterize-image': fxSpec({ levels: 2 }, (p) => { near(at(p, 10, 2), [0, 0, 0], 0); near(at(p, 40, 30), [255, 255, 0], 0); }, F.grad),
  'black-and-white-threshold': [
    fxSpec({ auto: 'auto', inv: false }, (p, r) => { const [a, b, c] = thirds(p); near(a, [0, 0, 0], 0); near(b, [255, 255, 255], 0); near(c, [0, 0, 0], 0); match(r.note(0).text, /Split at brightness \d+/); }),
    { opts: { auto: 'manual', t: 40 }, check: (r) => { const [a, b, c] = thirds(png(r.image(0))); near(a, [255, 255, 255], 0); near(b, [255, 255, 255], 0); near(c, [0, 0, 0], 0); } },
    { opts: { inv: true }, check: (r) => near(thirds(png(r.image(0)))[2], [255, 255, 255], 0) },
  ],
  'emboss-effect': [fxSpec({ gray: true, strength: 100 }, (p) => { near(thirds(p)[0], [128, 128, 128], 1, 'flat areas are mid-grey'); const e = at(p, 100, 50); ok(Math.abs(e[0] - 128) > 20, `relief at the edge: ${e}`); }), { opts: { gray: false }, check: (r) => near(thirds(png(r.image(0)))[0], R, 1) }],
  'edge-detection': [fxSpec({ style: 'light', boost: 200 }, (p) => { near(thirds(p)[0], [255, 255, 255], 0); ok(at(p, 100, 50)[0] < 120, `edge line: ${at(p, 100, 50)}`); }), { opts: { style: 'dark' }, check: (r) => { const p = png(r.image(0)); near(thirds(p)[0], [0, 0, 0], 0); ok(at(p, 100, 50)[0] > 130, 'light edge'); } }],
  'photo-to-pencil-sketch': fxSpec({ soft: 40, dark: 50, color: false }, (p) => { for (const c of thirds(p)) ok(c[0] >= 250, `flat areas are paper-white: ${c}`); let dark = 0; for (let y = 0; y < 100; y++) for (let x = 90; x < 110; x++) if (at(p, x, y)[0] < 200) dark++; ok(dark > 50, `pencil line along the edge (${dark})`); }),
  'halftone-generator': fxSpec({ cell: 10, mode: 'mono', ink: '#000000', paper: '#ffffff' }, (p) => { const ink = (x0) => { let n = 0; for (let y = 10; y < 90; y++) for (let x = x0 + 10; x < x0 + 90; x++) if (at(p, x, y)[0] < 128) n++; return n; }; const [a, b, c] = [ink(0), ink(100), ink(200)]; ok(b < a && a < c, `more ink where darker: red ${a}, green ${b}, blue ${c}`); }),
  'pixelate-image': fxSpec({ block: 16 }, (p) => { eq(at(p, 0, 0).join(), at(p, 15, 15).join()); ok(at(p, 0, 0).join() !== at(p, 16, 0).join(), 'next block differs'); near(at(p, 0, 0), [30, 60, 100], 1, 'block average'); }, F.grad),
  'pixelate': [fxSpec({ block: 8, area: 'box', bx: 50, by: 0, bw: 50, bh: 100 }, (p) => { near(at(p, 5, 5), [20, 40, 100], 0, 'outside untouched'); eq(at(p, 32, 0).join(), at(p, 39, 7).join(), 'inside pixelated'); }, F.grad), { opts: { area: 'all' }, check: (r) => { const p = png(r.image(0)); eq(at(p, 0, 0).join(), at(p, 7, 7).join()); } }],
  'colorize-image': fxSpec({ color: '#0ea5e9', amount: 100 }, (p) => { const want = rgbToHue([14, 165, 233]); for (const c of thirds(p).slice(0, 2)) ok(Math.abs(rgbToHue(c) - want) < 4, `hue ${rgbToHue(c)} vs ${want}`); }),
  'vignette': fxSpec({ strength: 80, size: 30, color: '#000000' }, (p) => { near(at(p, 50, 50), [128, 128, 128], 0, 'middle untouched'); ok(at(p, 0, 0)[0] < 60, `dark corner: ${at(p, 0, 0)}`); }, F.grey),
  'film-grain': fxSpec({ amount: 40, size: 1, mono: true }, (p) => { const s = stdev(p); ok(s.sd > 5, `grain sd ${s.sd}`); ok(Math.abs(s.mean - 128) < 4, `mean kept ${s.mean}`); const c = at(p, 10, 10); eq(c[0], c[1], 'mono grain'); }, F.grey),
  'blur-image': fxSpec({ radius: 8 }, (p) => { near(at(p, 30, 50), R, 1); const e = at(p, 100, 50); ok(e[0] > 60 && e[1] > 60, `blended at the edge: ${e}`); }),
  'sharpen-image': fxSpec({ amount: 200, radius: 2, threshold: 0 }, (p) => { near(at(p, 50, 50), R, 0, 'flat unchanged'); const g = at(p, 102, 50); ok(g[1] === 255 && g[0] === 0, `crisp edge: ${g}`); }),
  'gamma-correction': fxSpec({ gamma: 2 }, (p) => near(at(p, 50, 50), [181, 181, 181], 1), F.grey),
  'hue-shift': fxSpec({ deg: 120 }, (p) => { near(thirds(p)[0], mul(hueRot(120), R), 1); near(thirds(p)[2], mul(hueRot(120), B), 1); }),
  'solarize': fxSpec({ t: 128 }, (p) => { near(at(p, 10, 5), [40, 40, 100], 0, 'dark tones kept'); near(at(p, 60, 20), [15, 95, 100], 0, 'channels above 128 reversed'); }, F.grad),
  'color-blindness-check-image': [
    fxSpec({ kind: 'protanopia' }, (p) => { const [a, b, c] = thirds(p); near(a, cvd(PROT, R), 1); near(b, cvd(PROT, G), 1); near(c, cvd(PROT, B), 1); }),
    { opts: { kind: 'achromatopsia' }, check: (r) => { const c = thirds(png(r.image(0)))[0]; eq(c[0], c[1]); near(c, [delin(0.2126), delin(0.2126), delin(0.2126)], 1); } },
    { opts: { kind: 'all' }, check: (r) => { const p = png(r.image(0)); eq(p.width, 300 * 2 + 36); eq(p.height, (100 + 34) * 3 + 24); } },
  ],

  // ---------- combine ----------
  'image-combiner': [
    { files: [F.rgb, F.grad], opts: { dir: 'h', match: 'min', gap: 0 }, check: (r) => { const p = png(r.image(0)); eq(`${p.width}x${p.height}`, '160x32'); near(at(p, 10, 16), R, 3); near(at(p, 96 + 10, 2), [40, 16, 100], 6); } },
    { opts: { dir: 'v', gap: 10, bgc: '#000000' }, check: (r) => { const p = png(r.image(0)); eq(`${p.width}x${p.height}`, `64x${21 + 10 + 32}`); near(at(p, 30, 25), [0, 0, 0, 255], 0, 'gap colour'); } },
    { opts: { dir: 'grid', cols: 2, gap: 0 }, check: (r) => dims(r.image(0), 128, 64) },
    { opts: { dir: 'h', match: 'none', transparent: true, gap: 0, align: 'start' }, check: (r) => { const p = png(r.image(0)); eq(`${p.width}x${p.height}`, '364x100'); eq(at(p, 320, 90)[3], 0, 'transparent under the short image'); } },
  ],
  'stitch-images-side-by-side': { files: [F.rgb, F.grad], opts: { gap: 8, bgc: '#ffffff' }, check: (r) => { const p = png(r.image(0)); eq(`${p.width}x${p.height}`, '168x32'); near(at(p, 99, 16), [255, 255, 255, 255], 0, 'gap'); } },
  'stitch-screenshots-vertical': [
    { files: [F.shot1, F.shot2, F.shot3], check: (r) => {
      const p = png(r.image(0)); eq(p.width, 300); eq(p.height, 40 + 860 + 30, 'header once, page once, footer once');
      for (const y of [0, 39]) near(at(p, 10, y), [20, 30, 60, 255], 0); for (const y of [0, 359, 360, 610, 859]) near(at(p, 10, 40 + y), [...row(y), 255], 0, `page row ${y}`); near(at(p, 10, 929), [240, 240, 240, 255], 0, 'footer');
    } },
    { opts: { overlap: false }, check: (r) => dims(r.image(0), 300, 430 * 3) },
  ],
  'contact-sheet': { files: [F.rgb, F.grad, F.photo], opts: { cols: 2, thumb: 300, fmt: 'png' }, check: (r) => { const p = png(r.image(0)); eq(`${p.width}x${p.height}`, `${2 * 300 + 3 * 24}x${90 + 2 * (300 + 66) + 3 * 24}`); eq(r.stat('Images'), '3'); near(at(p, 24 + 150, 90 + 24 + 150), G, 3, 'first thumbnail'); } },
  'sprite-sheet-generator': { files: [F.rgb, F.grad, F.alpha], check: (r) => {
    const p = png(r.image(0)); eq(`${p.width}x${p.height}`, '602x202'); const j = JSON.parse(r.textBy('JSON (frames)')); eq(JSON.stringify(j.frames['grad.png'].frame), JSON.stringify({ x: 302, y: 0, w: 64, h: 32 })); eq(JSON.stringify(j.frames['alpha.png'].frame), JSON.stringify({ x: 0, y: 102, w: 40, h: 40 }));
    has(r.textBy('CSS'), '.sprite-grad { width: 64px; height: 32px; background-position: -302px 0px; }'); near(at(p, 302 + 20, 10), [80, 80, 100, 255], 0); eq(Object.keys(unzip(r.file(0))).sort().join(','), 'sprite.css,sprite.json,sprite.png');
  } },
  'gif-maker': [
    { files: [F.rgb, F.grad, F.photo], opts: { width: 100, delay: 200 }, click: true, check: (r) => { const b = Buffer.from(r.image(0).b64, 'base64'); eq(b.subarray(0, 6).toString(), 'GIF89a'); eq(b.readUInt16LE(6), 100); eq(b.readUInt16LE(8), 33); eq(gifFrames(b), 3); eq(r.stat('Length'), '0.60 s'); } },
    { opts: { boomerang: true }, check: (r) => eq(gifFrames(Buffer.from(r.image(0).b64, 'base64')), 4) },
  ],

  // ---------- frames & mockups ----------
  'screenshot-studio': [
    { files: [F.rgb], opts: { bg: 'solid', bgColor: '#123456', pad: 10, shadow: 0, radius: 0 }, check: (r) => { const p = png(r.image(0)); eq(`${p.width}x${p.height}`, '360x160'); near(at(p, 2, 2), [18, 52, 86, 255], 0); near(at(p, 180, 80), G, 0); } },
    { opts: { ratio: '16:9' }, check: (r) => { const p = png(r.image(0)); ok(Math.abs(p.width / p.height - 16 / 9) < 0.01, `${p.width}×${p.height}`); } },
    { opts: { ratio: 'auto', frame: 'mac', title: 'App' }, check: (r) => { const p = png(r.image(0)); eq(p.height, 100 + 30 + 2 * 30); near(at(p, 30 + 18, 30 + 15), [255, 95, 87, 255], 2, 'red button'); } },
  ],
  'browser-mockup': { files: [F.rgb], opts: { bg: 'none', pad: 0, shadow: 0, theme: 'light', url: 'example.com' }, check: (r) => { const p = png(r.image(0)); eq(`${p.width}x${p.height}`, '300x146'); near(at(p, 150, 3), [232, 234, 237, 255], 0, 'browser bar'); near(at(p, 150, 120), G, 0); near(at(p, 18, 23), [255, 95, 87, 255], 2); } },
  'macos-window-frame': [{ files: [F.rgb], opts: { bg: 'none', pad: 0, shadow: 0, theme: 'dark' }, check: (r) => { const p = png(r.image(0)); eq(`${p.width}x${p.height}`, '300x130'); near(at(p, 150, 3), [43, 43, 45, 255], 0); near(at(p, 38, 15), [254, 188, 46, 255], 2, 'yellow button'); eq(at(p, 0, 0)[3], 0, 'rounded corner'); } },
    { opts: { bg: 'solid', bgColor: '#ffffff', pad: 10, shadow: 40 }, check: (r) => { const p = png(r.image(0)); eq(p.width, 360); near(at(p, 1, 1), [255, 255, 255, 255], 0); } }],
  'windows-window-frame': { files: [F.rgb], opts: { bg: 'none', pad: 0, shadow: 0, theme: 'light', title: 'Notes' }, check: (r) => { const p = png(r.image(0)); eq(`${p.width}x${p.height}`, '300x132'); near(at(p, 150, 3), [243, 243, 243, 255], 0); let dark = 0; for (let x = 300 - 46; x < 300; x++) for (let y = 8; y < 24; y++) if (at(p, x, y)[0] < 120) dark++; ok(dark > 5, 'close button drawn'); } },
  'phone-mockup': [
    // 100×300 portrait: bezel 4.5% of the width (5 px), side buttons 1 px.
    { files: [F.tall], opts: { bg: 'solid', bgColor: '#ffffff', pad: 0, shadow: 0, color: 'black', notch: 'none' }, check: (r) => { const p = png(r.image(0)); eq(`${p.width}x${p.height}`, '112x310'); near(at(p, 56, 155), G, 0, 'screen'); near(at(p, 56, 20), R, 0, 'top of the screen'); near(at(p, 1, 155), [58, 58, 63, 255], 1, 'phone edge'); near(at(p, 4, 155), [17, 17, 20, 255], 1, 'phone body'); } },
    { opts: { notch: 'island' }, check: (r) => near(at(png(r.image(0)), 56, 5 + 3 + 4), [0, 0, 0, 255], 0, 'island at the top') },
    // A wide image goes in a phone on its side, the right way up, with the island at the side.
    { files: [F.rgb], check: (r) => { const p = png(r.image(0)); eq(`${p.width}x${p.height}`, '310x112'); near(at(p, 155, 56), G, 0); near(at(p, 40, 30), R, 0, 'red still on the left'); near(at(p, 310 - 1 - (5 + 3 + 4), 56), [0, 0, 0, 255], 0, 'island at the right-hand side'); } },
  ],
  'laptop-mockup': { files: [F.rgb], opts: { bg: 'none', pad: 0, shadow: 0, color: 'space' }, check: (r) => { const p = png(r.image(0)); const LW = 300 + 18; eq(p.width, Math.round(LW * 1.16)); eq(p.height, 100 + 9 + 14 + 12); near(at(p, Math.round(p.width / 2), 9 + 50), G, 0, 'screen'); } },

  // ---------- icons ----------
  'favicon-generator': { files: [F.grad], check: (r) => {
    const z = unzip(r.file(0)); eq(Object.keys(z).sort().join(','), 'android-chrome-192x192.png,android-chrome-512x512.png,apple-touch-icon.png,favicon-16x16.png,favicon-32x32.png,favicon-snippet.html,favicon.ico,site.webmanifest');
    eq(pngB(z['favicon-32x32.png']).width, 32); eq(pngB(z['apple-touch-icon.png']).width, 180); const i = icoInfo(Buffer.from(z['favicon.ico'])); eq(i.entries.map((e) => e.w).join(','), '16,32,48');
    eq(JSON.parse(strFromU8(z['site.webmanifest'])).icons.length, 2); has(r.textBy('Add to your <head>'), 'apple-touch-icon'); has(r.all(), 'centred in a square');
  } },
  'letter-emoji-favicon': { opts: { text: 'A', bgc: '#4f46e5', fg: '#ffffff', shape: 'square' }, check: (r) => { const z = unzip(r.file(0)); const p = pngB(z['android-chrome-512x512.png']); near(at(p, 3, 3), [79, 70, 229, 255], 0); let white = 0; for (let y = 100; y < 412; y += 4) for (let x = 100; x < 412; x += 4) if (at(p, x, y)[0] > 240) white++; ok(white > 100, `letter drawn (${white})`); } },
  'image-to-ico': [
    { files: [F.grad], check: (r) => { const i = icoInfo(r.file(0).bytes); eq(i.entries.map((e) => `${e.w}`).join(','), '16,32,48,256'); eq(i.entries[3].png.width, 256); } },
    { opts: { s16: false, s32: false, s48: false, s256: false }, error: /at least one size/ },
  ],
  'app-icon-generator': { files: [F.grad], check: (r) => {
    const z = unzip(r.file(0)); const cj = JSON.parse(strFromU8(z['AppIcon.appiconset/Contents.json'])); eq(cj.images.length, 9); for (const im of cj.images) ok(z[`AppIcon.appiconset/${im.filename}`], `has ${im.filename}`);
    const big = pngB(z['AppIcon.appiconset/icon-1024@1x.png']); eq(big.width, 1024); let opaque = true; for (let i = 3; i < big.data.length; i += 4 * 97) if (big.data[i] !== 255) opaque = false; ok(opaque, 'iOS icons are opaque');
    eq(pngB(z['android/mipmap-xxxhdpi/ic_launcher.png']).width, 192); eq(pngB(z['android/playstore-icon.png']).width, 512); eq(at(pngB(z['android/mipmap-mdpi/ic_launcher_round.png']), 1, 1)[3], 0, 'round icon'); has(r.all(), '1024×1024');
  } },

  // ---------- backgrounds ----------
  'remove-white-background': [
    { files: [F.logo], opts: { tol: 10, soft: 6, area: 'edges' }, check: (r) => { const p = png(r.image(0)); eq(at(p, 2, 2)[3], 0); near(at(p, 100, 70), [220, 20, 20, 255], 0); near(at(p, 100, 100), [255, 255, 255, 255], 0, 'white inside kept'); } },
    { opts: { area: 'all' }, check: (r) => eq(at(png(r.image(0)), 100, 100)[3], 0) },
  ],
  'remove-solid-background': [
    { files: [F.blueLogo], opts: { pick: 'auto' }, check: (r) => { const p = png(r.image(0)); eq(at(p, 2, 2)[3], 0); eq(at(p, 50, 50)[3], 255); has(r.all(), '#3366cc'); } },
    { opts: { pick: 'custom', color: '#fad200', area: 'all' }, check: (r) => { const p = png(r.image(0)); eq(at(p, 50, 50)[3], 0); eq(at(p, 2, 2)[3], 255); } },
  ],
  'green-screen-remover': [
    { files: [F.green], check: (r) => { const p = png(r.image(0)); eq(at(p, 5, 5)[3], 0); near(at(p, 100, 100), [128, 128, 128, 255], 0); } },
    { opts: { bgReplace: 'white' }, check: (r) => near(at(png(r.image(0)), 5, 5), [255, 255, 255, 255], 0) },
  ],
  'signature-extractor': [
    { files: [F.sig], check: (r) => { const p = png(r.image(0)); const b = opaqueBox(p); ok(p.width < 300 && p.width > 240, `cropped to the ink: ${p.width}×${p.height}`); ok(b.x0 >= 0 && b.x1 < p.width, 'ink inside'); eq(at(p, 1, 1)[3], 0, 'paper removed'); let ink = null; for (let i = 3; i < p.data.length; i += 4) if (p.data[i] === 255) { ink = [p.data[i - 3], p.data[i - 2], p.data[i - 1]]; break; } near(ink, [17, 17, 17], 0, 'black ink'); } },
    { opts: { crop: false, ink: 'blue' }, check: (r) => { const p = png(r.image(0)); eq(p.width, 400); const c = at(p, 200, 100); eq(c[3], 255); near(c, [24, 54, 140], 0); eq(at(p, 380, 20)[3], 0, 'darker paper on the right still removed'); } },
  ],

  // ---------- create ----------
  'image-to-ascii-art': [
    { files: [F.rgb], opts: { cols: 30, ramp: 'standard', invert: false, contrast: 100 }, check: (r) => { const t = r.text(0).split('\n'); eq(t.length, 5); for (const l of t) eq(l, '##########::::::::::@@@@@@@@@@'); } },
    { opts: { invert: true }, check: (r) => eq(r.text(0).split('\n')[0], ':'.repeat(10) + '#'.repeat(10), 'blue is blank on dark, trailing spaces trimmed') },
  ],
  'placeholder-image-generator': [
    { check: (r) => { const p = png(r.image(0)); eq(`${p.width}x${p.height}`, '1200x630'); near(at(p, 2, 2), [203, 213, 225, 255], 0); eq(r.stat('Aspect'), '40:21'); } },
    { opts: { fmt: 'svg', w: 300, h: 150, text: 'Hero {w}x{h} <b>' }, check: (r) => { const s = r.textBy('SVG'); has(s, 'width="300" height="150"'); has(s, 'Hero 300x150 &#60;b&#62;'); lacks(s, '<b>'); eq(r.image(0).type, 'image/svg+xml'); } },
    { opts: { w: 0 }, error: /1 to 8000/ },
  ],
};
