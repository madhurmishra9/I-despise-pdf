// Design tools. Expected values are worked out here independently: WCAG 2 contrast and
// sRGB/HSL/OKLab maths written from the specs, the published Machado (2009) CVD matrices,
// and pixels read back from the rendered PNGs.
import { createRequire } from 'node:module';
import { eq, has, lacks, ok, match } from './_assert.mjs';

const require = createRequire(import.meta.url);
const { PNG } = require('pngjs');

const hex = (s) => { const x = s.replace('#', ''); return [0, 2, 4].map((i) => parseInt(x.slice(i, i + 2), 16)); };
const lin = (v) => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
const delin = (c) => Math.round(Math.max(0, Math.min(1, c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055)) * 255);
const lum = (c) => 0.2126 * lin(c[0]) + 0.7152 * lin(c[1]) + 0.0722 * lin(c[2]);
const contrast = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
const r2 = (n, d = 2) => String(Number(n.toFixed(d)));
const oklab = (c) => {
  const [r, g, b] = c.map(lin);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b), m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b), s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s];
};
const hue = (c) => { const [, a, b] = oklab(c); return ((Math.atan2(b, a) * 180) / Math.PI + 360) % 360; };
const hslOf = ([r, g, b]) => { r /= 255; g /= 255; b /= 255; const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2, d = mx - mn; let h = 0; const s = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1)); if (d) h = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4; return [(h * 60 + 360) % 360, s * 100, l * 100]; };
const hslHex = (h, s, l) => { s /= 100; l /= 100; const k = (n) => (n + h / 30) % 12; const a = s * Math.min(l, 1 - l); const f = (n) => l - a * Math.max(-1, Math.min(k(n) - 3, 9 - k(n), 1)); return '#' + [f(0), f(8), f(4)].map((x) => Math.round(x * 255).toString(16).padStart(2, '0')).join(''); };
const shade = (h6, dl) => { const [h, s, l] = hslOf(hex(h6)); return hslHex(h, s, Math.max(0, Math.min(100, l + dl))); };
const rows = (t) => Object.fromEntries(t.rows.map((r) => [r[0], r[1]]));
const near = (a, b, tol, what) => ok(a.slice(0, 3).every((v, i) => Math.abs(v - b[i]) <= tol), `${what}: got ${a.slice(0, 3)}, wanted ≈${b}`);
const dataUrl = (css) => { const m = /url\("data:image\/svg\+xml,([^"]+)"\)/.exec(css); ok(m, 'no SVG data URL in the CSS'); return decodeURIComponent(m[1]); };
const png = (b64) => PNG.sync.read(Buffer.from(b64, 'base64'));
const MACHADO = { protanopia: [0.152286, 1.052583, -0.204868, 0.114503, 0.786281, 0.099216, -0.003882, -0.048116, 1.051998], deuteranopia: [0.367322, 0.860646, -0.227968, 0.280085, 0.672501, 0.047413, -0.01182, 0.04294, 0.968881], tritanopia: [1.255528, -0.076749, -0.178779, -0.078411, 0.930809, 0.147602, 0.004733, 0.691367, 0.3039] };
const cvd = (kind, c) => { const [r, g, b] = c.map(lin); if (kind === 'achromatopsia') { const y = delin(0.2126 * r + 0.7152 * g + 0.0722 * b); return [y, y, y]; } const m = MACHADO[kind]; return [0, 3, 6].map((i) => delin(m[i] * r + m[i + 1] * g + m[i + 2] * b)); };
const SAMPLE_SVG_ELEMENTS = 8;
let blobFirst = null, noiseFirst = null;

export default {
  // ---------- colour ----------
  'color-picker': [
    { check: (r) => {
      const t = rows(r.table()); eq(t.HEX, '#3366FF'); eq(t.RGB, 'rgb(51, 102, 255)'); eq(t.HSL, 'hsl(225, 100%, 60%)'); eq(t['HSV / HSB'], 'hsv(225, 80%, 100%)');
      eq(t.CMYK, 'cmyk(80%, 60%, 0%, 0%)'); eq(t.HWB, 'hwb(225 20% 0%)'); match(t.OKLCH, /^oklch\(\d+\.\d% 0\.\d{3} \d+\.\d\)$/);
      eq(r.stat('Contrast on white'), `${contrast([51, 102, 255], [255, 255, 255]).toFixed(2)}:1`); eq(r.stat('Best text colour'), 'White');
      const html = r.node(1).html; eq((html.match(/sw-card/g) ?? []).length, 13); has(html, '#ADC2FF');
    } },
    { opts: { text: 'tomato' }, check: (r) => { const t = rows(r.table()); eq(t.HEX, '#FF6347'); eq(t.RGB, 'rgb(255, 99, 71)'); } },
    { opts: { text: 'rgb(0 0 0 / 50%)' }, check: (r) => { const t = rows(r.table()); eq(t.HEX, '#00000080'); eq(t.RGB, 'rgba(0, 0, 0, 0.5)'); } },
    { opts: { text: 'not-a-colour' }, error: /isn’t a colour/ },
  ],
  'palette-generator': [
    { check: (r) => {
      const t = r.table(); eq(t.rows.length, 11); eq(t.rows.map((x) => x[0]).join(','), '50,100,200,300,400,500,600,700,800,900,950');
      const L = t.rows.map((x) => oklab(hex(x[1]))[0]); ok(L.every((v, i) => i === 0 || v < L[i - 1]), `lightness should fall step by step: ${L.map((v) => v.toFixed(3))}`);
      ok(Math.abs(L[0] - 0.975) < 0.02 && Math.abs(L[10] - 0.22) < 0.02, 'scale runs from near-white to near-black');
      const h0 = hue(hex('#2f6fde')); ok(t.rows.slice(2, 9).every((x) => Math.abs(hue(hex(x[1])) - h0) < 4), 'the scale keeps the base hue');
      eq(t.rows[0][3], 'Black'); eq(t.rows[10][3], 'White');
      has(r.text(0), `  --brand-500: ${t.rows[5][1].toLowerCase()};`); eq(JSON.parse(r.text(1))['950'], t.rows[10][1].toLowerCase());
      eq(r.image().w, 1320); eq(r.image().h, 160);
    } },
    { opts: { kind: 'complementary' }, check: (r) => { const t = r.table(); eq(t.rows.length, 2); eq(t.rows[0][1], '#2F6FDE'); const d = Math.abs(hue(hex(t.rows[1][1])) - hue(hex('#2f6fde'))); ok(Math.abs(d - 180) < 3, `complement hue is ${d}° away`); } },
    { opts: { kind: 'triadic' }, check: (r) => { const h = r.table().rows.map((x) => hue(hex(x[1]))); eq(h.length, 3); ok(Math.abs(((h[1] - h[0] + 360) % 360) - 120) < 3 && Math.abs(((h[2] - h[0] + 360) % 360) - 240) < 3, `hues ${h}`); } },
    { opts: { kind: 'tetradic', name: 'my brand' }, check: (r) => { eq(r.table().rows.length, 4); has(r.text(0), '--my-brand-90:'); } },
  ],
  'contrast-checker': [
    { check: (r) => {
      eq(r.stat('Contrast ratio'), `${r2(contrast(hex('#767676'), [255, 255, 255]))}:1`); eq(r.stat('Rating'), 'AA');
      const t = r.table(); eq(t.rows[0][2], 'Pass ✓'); eq(t.rows[1][2], 'Fail ✗'); eq(t.rows[2][2], 'Pass ✓');
      const s = /AAA: (#[0-9a-f]{6})/.exec(r.note().text); ok(s, 'suggests an AAA colour'); ok(contrast(hex(s[1]), [255, 255, 255]) >= 7, 'the suggestion passes AAA');
    } },
    { opts: { fg: '#999999' }, check: (r) => {
      const c = contrast(hex('#999999'), [255, 255, 255]); eq(r.stat('Contrast ratio'), `${r2(c)}:1`); eq(r.stat('Rating'), 'Fails'); eq(r.note().kind, 'warn');
      const s = /AA: (#[0-9a-f]{6})/.exec(r.note().text); ok(contrast(hex(s[1]), [255, 255, 255]) >= 4.5, 'suggested colour passes AA');
      ok(hslOf(hex(s[1]))[2] < 60 && hslOf(hex(s[1]))[2] > 40, 'and it is the nearest (just darker) grey');
    } },
    { opts: { fgText: 'white', bgText: '#000' }, check: (r) => { eq(r.stat('Contrast ratio'), '21:1'); eq(r.stat('Rating'), 'AAA'); } },
    { opts: { fgText: 'nope', bgText: '' }, error: /isn’t a colour/ },
  ],
  'color-blindness-simulator': [
    { files: ['rgb'], check: (r) => {
      const imgs = r.of('image'); eq(imgs.length, 4);
      for (const [i, kind] of ['protanopia', 'deuteranopia', 'tritanopia', 'achromatopsia'].entries()) {
        const im = imgs[i]; eq(im.w, 300); eq(im.name, `rgb-thirds-${kind}.png`);
        near(im.px.tl, cvd(kind, [255, 0, 0]), 1, `${kind} red`); near(im.px.c, cvd(kind, [0, 255, 0]), 1, `${kind} green`); near(im.px.br, cvd(kind, [0, 0, 255]), 1, `${kind} blue`);
      }
      { const [rd, gr] = [imgs[0].px.tl, imgs[0].px.c]; ok(rd[2] < 10 && gr[2] < 10 && Math.abs(rd[0] / rd[1] - gr[0] / gr[1]) < 0.15, `red and green become the same hue without red cones: ${rd} vs ${gr}`); }
      has(r.note().text, 'Machado');
    } },
    { opts: { kind: 'deuteranopia' }, files: ['rgb'], check: (r) => { eq(r.of('image').length, 1); has(r.image().label, 'Deuteranopia'); } },
  ],

  // ---------- CSS generators ----------
  'gradient-generator': [
    { check: (r) => {
      has(r.text(), 'background: linear-gradient(135deg, #ff6b6b 0%, #f7b733 50%, #4ecdc4 100%);'); has(r.text(), 'background: #ff6b6b;');
      const im = r.image(); eq(im.w, 1920); eq(im.h, 1080); near(im.px.tl, hex('#ff6b6b'), 3, 'top-left is the first stop'); near(im.px.br, hex('#4ecdc4'), 3, 'bottom-right is the last'); near(im.px.c, hex('#f7b733'), 3, 'centre is the middle stop');
    } },
    { opts: { type: 'radial', space: 'oklch', size: '800x600' }, check: (r) => { has(r.text(), 'radial-gradient(circle at center in oklch, #ff6b6b 0%'); eq(r.image().w, 800); near(r.image().px.c, hex('#ff6b6b'), 3, 'radial centre'); } },
    { opts: { type: 'conic', space: 'srgb', angle: 0 }, check: (r) => has(r.text(), 'conic-gradient(from 0deg at 50% 50%, #ff6b6b 0%') },
    { opts: { type: 'linear', stops: 'red\nblue\nrgb(0, 255, 0)' }, check: (r) => has(r.text(), 'linear-gradient(0deg, red 0%, blue 50%, rgb(0, 255, 0) 100%)') },
    { opts: { stops: '#fff 0%' }, error: /at least two/ },
  ],
  'shadow-generator': [
    { check: (r) => eq(r.text(), 'box-shadow: 0px 3px 8px -2px rgba(15, 23, 42, 0.133),\n    0px 6px 16px -4px rgba(15, 23, 42, 0.133),\n    0px 12px 32px -8px rgba(15, 23, 42, 0.133);') },
    { opts: { layers: 1, inset: true, x: 4 }, check: (r) => eq(r.text(), 'box-shadow: inset 4px 12px 32px -8px rgba(15, 23, 42, 0.25);') },
  ],
  'border-radius': [
    { check: (r) => eq(r.text(), 'border-radius: 24px;') },
    { opts: { tl: 10, tr: 20, br: 10, bl: 20 }, check: (r) => eq(r.text(), 'border-radius: 10px 20px;') },
    { opts: { tl: 0, unit: '%' }, check: (r) => eq(r.text(), 'border-radius: 0 20% 10% 20%;') },
    { opts: { adv: '30% 70% 70% 30% / 30% 30% 70% 70%' }, check: (r) => { eq(r.text(), 'border-radius: 30% 70% 70% 30% / 30% 30% 70% 70%;'); has(r.node().html, 'border-radius:30% 70% 70% 30% / 30% 30% 70% 70%'); } },
    { opts: { adv: '1px; background:url(x)' }, error: /isn’t a border-radius/ },
  ],
  'text-shadow-generator': [
    { check: (r) => { eq(r.text(), 'color: #1e293b;\ntext-shadow: 2px 4px 6px #64748b;'); has(r.node().text, 'Shadow'); } },
    { opts: { preset: 'neon', text: 'Glow' }, check: (r) => { has(r.text(), 'color: #ffffff;'); has(r.text(), '0 0 80px #0ff'); has(r.node().text, 'Glow'); } },
    { opts: { preset: 'long' }, check: (r) => eq((r.text().match(/px \d+px 0 rgba/g) ?? []).length, 12) },
  ],
  'glassmorphism-generator': { check: (r) => { const t = r.text(); has(t, 'background: rgba(255, 255, 255, 0.2);'); has(t, 'backdrop-filter: blur(16px) saturate(180%);'); has(t, '-webkit-backdrop-filter: blur(16px)'); has(t, 'border: 1px solid rgba(255, 255, 255, 0.3);'); has(t, 'border-radius: 20px;'); } },
  'neumorphism-generator': [
    { check: (r) => eq(r.text(), `border-radius: 40px;\nbackground: #e0e5ec;\nbox-shadow: 16px 16px 32px ${shade('#e0e5ec', -15)}, -16px -16px 32px ${shade('#e0e5ec', 15)};`) },
    { opts: { shape: 'pressed' }, check: (r) => has(r.text(), `box-shadow: inset 16px 16px 32px ${shade('#e0e5ec', -15)}, inset -16px -16px 32px ${shade('#e0e5ec', 15)};`) },
    { opts: { shape: 'concave' }, check: (r) => has(r.text(), `background: linear-gradient(145deg, ${shade('#e0e5ec', -5)}, ${shade('#e0e5ec', 5)});`) },
  ],
  'neo-brutalism-generator': { check: (r) => { const t = r.text(); has(t, 'border: 3px solid #000000;'); has(t, 'box-shadow: 6px 6px 0 #000000;'); has(t, '.brutal:hover { transform: translate(3px, 3px); box-shadow: 3px 3px 0 #000000; }'); has(r.node().text, 'Click me'); } },
  'css-button-generator': [
    { check: (r) => { const t = r.text(0); has(t, 'padding: 12px 24px;'); has(t, 'background: #2563eb;'); has(t, 'font: 600 16px/1.2 system-ui'); has(t, '.btn:hover { background: #1d4ed8; }'); has(t, 'box-shadow:'); eq(r.text(1), '<button class="btn" type="button">Get started</button>'); eq(r.of('note').length, 0); } },
    { opts: { label: '<b>Buy & save</b>', shadow: false, bg: '#ffff00' }, check: (r) => { eq(r.text(1), '<button class="btn" type="button">&#60;b&#62;Buy &#38; save&#60;/b&#62;</button>'); lacks(r.text(0), 'box-shadow'); eq(r.note().kind, 'warn'); has(r.note().text, `${r2(contrast([255, 255, 255], [255, 255, 0]))}:1`); } },
  ],
  'css-blob-generator': [
    { opts: { seed: 42 }, check: (r) => {
      const svg = r.text(0); match(svg, /^<svg xmlns="http:\/\/www.w3.org\/2000\/svg" viewBox="0 0 200 200"/); const d = / d="(M[^"]+)"/.exec(svg)[1];
      eq((d.match(/C/g) ?? []).length, 6); ok(d.endsWith('Z'), 'closed path'); ok(d.match(/-?\d+(\.\d+)?/g).map(Number).every((v) => v > -10 && v < 210), 'points stay in the viewBox');
      eq(r.file().name, 'blob.svg'); eq(r.file().bytes.toString(), svg); match(r.text(1), /^border-radius: \d+% \d+% \d+% \d+% \/ \d+% \d+% \d+% \d+%;/); blobFirst = svg;
    } },
    { opts: { seed: 42, points: 6 }, check: (r) => eq(r.text(0), blobFirst, 'same seed, same blob') },
    { opts: { seed: 7, points: 10, c2: '#8b5cf6' }, check: (r) => { ok(r.text(0) !== blobFirst, 'new seed, new blob'); eq((/ d="(M[^"]+)"/.exec(r.text(0))[1].match(/C/g) ?? []).length, 10); lacks(r.text(0), 'linearGradient'); } },
  ],
  'css-noise-generator': [
    { check: (r) => { const s = dataUrl(r.text()); has(s, "<feTurbulence type='fractalNoise' baseFrequency='0.8' numOctaves='3' stitchTiles='stitch'/>"); has(s, "feColorMatrix type='saturate' values='0'"); has(s, "opacity='0.35'"); has(r.text(), 'background-color: #6d28d9;'); } },
    { opts: { mono: false, freq: 0.3, oct: 5 }, check: (r) => { const s = dataUrl(r.text()); lacks(s, 'feColorMatrix'); has(s, "baseFrequency='0.3' numOctaves='5'"); } },
  ],

  // ---------- type & spacing ----------
  'type-scale': [
    { check: (r) => {
      const t = r.table(); eq(t.rows.map((x) => x[0]).join(','), '4xl,3xl,2xl,xl,lg,base,sm,xs');
      eq(t.rows[0][1], r2(16 * 1.25 ** 5)); eq(t.rows[0][2], `${r2((16 * 1.25 ** 5) / 16, 3)}rem`); eq(t.rows[5].join('|'), 'base|16|1rem'); eq(t.rows[7][1], r2(16 / 1.25 ** 2));
      has(r.text(), '  --text-4xl: 3.052rem;'); has(r.node().text, 'The quick brown fox');
    } },
    { opts: { ratio: '1.618', unit: 'px', up: 3, down: 0, base: 18 }, check: (r) => { eq(r.table().rows.length, 4); eq(r.table().rows[0][2], `${r2(18 * 1.618 ** 3)}px`); } },
  ],
  'css-clamp-generator': [
    { check: (r) => {
      const slope = 8 / 920, icpt = 16 - slope * 360; const c = `clamp(1rem, ${r2(icpt / 16, 4)}rem + ${r2(slope * 100, 4)}vw, 1.5rem)`;
      eq(r.stat('clamp()'), c); eq(r.text(), `font-size: ${c};`); const t = rows(r.table()); eq(t['320px'], '16px'); eq(t['768px'], `${r2(icpt + slope * 768)}px`); eq(t['1920px'], '24px');
    } },
    { opts: { min: 48, max: 32, prop: 'padding-block' }, check: (r) => { match(r.text(), /^padding-block: clamp\(2rem, .*, 3rem\);$/); eq(rows(r.table())['320px'], '48px'); } },
    { opts: { minVw: 1280, maxVw: 360 }, error: /must be bigger/ },
  ],
  'responsive-font-calculator': { check: (r) => {
    const t = r.table(); eq(t.rows.map((x) => x[0]).join(','), 'h1,h2,h3,h4,h5,body,small');
    eq(t.rows[0][1], `${r2(16 * 1.2 ** 5, 1)}px`); eq(t.rows[0][2], `${r2(18 * 1.333 ** 5, 1)}px`); eq(t.rows[5].slice(1, 3).join('|'), '16px|18px'); match(t.rows[0][3], /^clamp\(/);
    has(r.text(), 'h1 { font-size: var(--step-h1); }'); has(r.text(), 'body { font-size: var(--step-body); }');
  } },
  'spacing-calculator': [
    { check: (r) => { const t = r.table(); eq(t.rows.length, 10); eq(t.rows[0].join('|'), 'space-2xs|4|0.25rem'); eq(t.rows[3].join('|'), 'space-md|16|1rem'); eq(t.rows[9].join('|'), 'space-5xl|128|8rem'); has(r.text(), '--space-md: 1rem; /* 16px */'); } },
    { opts: { kind: 'linear', base: 4, steps: 5, prefix: 'gap' }, check: (r) => eq(r.table().rows.map((x) => `${x[0]}=${x[1]}`).join(','), 'gap-1=4,gap-2=8,gap-3=12,gap-4=16,gap-5=20') },
    { opts: { kind: 'fib', base: 8, steps: 6 }, check: (r) => eq(r.table().rows.map((x) => x[1]).join(','), '8,16,24,40,64,104') },
  ],
  'px-to-rem-em-converter': [
    { sample: true, check: (r) => { eq(r.text(), '.card {\n  padding: 1.5rem 2rem;\n  font-size: 1.125rem;\n  border: 1px solid #ddd;\n  margin-bottom: 1.5rem;\n}'); eq(r.stat('Values converted'), '3'); } },
    { opts: { dir: 'rem' }, text: 'margin: 1.5rem 2em -0.25rem;', check: (r) => eq(r.text(), 'margin: 24px 32px -4px;') },
    { opts: { dir: 'px', root: 10 }, text: '16 24', check: (r) => { eq(r.text(), '16px = 1.6rem\n24px = 2.4rem'); eq(r.table().rows[4][1], '1.6rem'); } },
  ],
  'viewport-unit-calculator': [
    { check: (r) => { eq(r.stat('Pixels'), '120px'); const t = rows(r.table(0)); eq(t.vw, `${r2(120 / 14.4, 4)}vw`); eq(t.vh, `${r2(120 / 9, 4)}vh`); eq(t.vmin, `${r2(120 / 9, 4)}vmin`); eq(t.vmax, `${r2(120 / 14.4, 4)}vmax`); eq(rows(r.table(1))['375 × 812'], `${r2((120 / 14.4) * 3.75, 1)}px`); } },
    { opts: { v: 50, unit: 'vh' }, check: (r) => eq(r.stat('Pixels'), '450px') },
  ],
  '8px-grid-calculator': [
    { check: (r) => {
      eq(r.stat('Nearest'), '40px'); eq(r.stat('Round down'), '32px'); eq(r.stat('Round up'), '40px');
      const colW = (1200 - 64 - 11 * 24) / 12; const t = rows(r.table()); eq(t['4 of 12'], `${r2(4 * colW + 72)}px`); eq(t['12 of 12'], '1136px');
      has(r.table().label, 'not on the 8px grid'); has(r.table().label, 'try a layout width of 1192px'); match(r.text(), /^8, 16, 24, .*128$/);
    } },
    { opts: { width: 1192 }, check: (r) => { has(r.table().label, 'Column width 72px'); lacks(r.table().label, 'not on'); } },
    { opts: { margin: 700 }, error: /no room/ },
  ],
  'golden-ratio-calculator': { check: (r) => { const phi = (1 + Math.sqrt(5)) / 2; eq(r.stat('Longer part'), r2(960 / phi, 3)); eq(r.stat('Shorter part'), r2(960 / phi ** 2, 3)); eq(r.stat('Extended (× φ)'), r2(960 * phi, 3)); ok(Math.abs(960 / phi + 960 / phi ** 2 - 960) < 0.01, 'parts add up'); } },
  'font-pairing': [
    { check: (r) => { has(r.text(), 'h1, h2, h3 { font-family: Georgia, "Times New Roman", serif; }'); has(r.text(), 'body { font-family: system-ui'); has(r.node().text, 'Good type is invisible'); eq(r.node().label, 'Editorial'); } },
    { opts: { pair: '5', head: 'Code first' }, check: (r) => { has(r.text(), 'h1, h2, h3 { font-family: ui-monospace'); has(r.node().text, 'Code first'); } },
  ],
  'font-preview': { widget: async ({ page, fx }) => {
    const style = () => page.getAttribute('#fp-preview', 'style');
    has(await style(), 'font-size:40px'); has(await page.textContent('#fp-preview'), 'Sphinx of black quartz');
    await page.fill('#fp-text', 'Hello type'); eq(await page.textContent('#fp-preview'), 'Hello type');
    await page.selectOption('#fp-font', { label: 'Monospace' }); has(await style(), 'font-family:ui-monospace');
    await page.$eval('#fp-size', (el) => { el.value = '72'; el.dispatchEvent(new Event('input', { bubbles: true })); }); has(await style(), 'font-size:72px');
    await page.selectOption('#fp-weight', '700'); has(await style(), 'font-weight:700'); await page.check('#fp-italic'); has(await style(), 'font-style:italic');
    await page.setInputFiles('#fp-file', fx.font); await page.waitForFunction(() => /Loaded/.test(document.querySelector('#fp-info').textContent));
    has(await page.textContent('#fp-info'), 'Loaded DejaVuSans.ttf'); has(await style(), 'font-family:"Local DejaVuSans"');
    ok(await page.evaluate(() => document.fonts.check('20px "Local DejaVuSans"') && [...document.fonts].some((f) => f.family.includes('Local DejaVuSans') && f.status === 'loaded')), 'font is loaded into the page');
    await page.setInputFiles('#fp-file', fx.txt); await page.waitForFunction(() => /isn’t a font/.test(document.querySelector('#fp-info').textContent));
    return 'system fonts, size/weight/italic, local font file loaded and bad file refused';
  } },

  // ---------- SVG ----------
  'svg-viewer': [
    { sample: true, check: (r) => { const im = r.image(); eq(im.w, 240); eq(im.h, 240); eq(im.px.tl[3], 0, 'transparent corner'); ok(im.px.c[2] > 180 && im.px.c[0] < 140, `centre is the blue gradient: ${im.px.c}`); eq(r.stat('Size'), '120 × 120'); eq(r.stat('viewBox'), '0 0 120 120'); eq(r.stat('Elements'), String(SAMPLE_SVG_ELEMENTS)); } },
    { opts: { bg: '#ffffff', scale: 1 }, check: (r) => { eq(r.image().w, 120); near(r.image().px.tl, [255, 255, 255], 0, 'white background'); } },
    { text: '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10" onload="document.title=\'pwned\'"><script>document.title="pwned"</script><rect width="10" height="10" fill="#ff0000"/></svg>', check: async (r, { page }) => { near(r.image().px.c, [255, 0, 0], 0, 'drawn'); ok((await page.title()) !== 'pwned', 'scripts in the SVG never run'); } },
    { text: '<svg><rect></svg>', error: /isn’t valid SVG/ },
    { text: '<html><body/></html>', error: /isn’t valid SVG/ },
  ],
  'svg-optimizer': [
    { sample: true, check: (r) => {
      const o = r.textBy('Optimized SVG'); lacks(o, '<!--'); lacks(o, '<g></g>'); lacks(o, '60.000'); has(o, 'viewBox="0 0 120 120"'); match(o, /^<svg/);
      const a = Number(r.stat('Before').replace(/\D/g, '')), b = Number(r.stat('After').replace(/\D/g, '')); ok(b < a * 0.8, `${a} → ${b} bytes`); eq(r.stat('Saved'), `${r2(((a - b) / a) * 100, 1)}%`);
      ok(r.image().w === 240 && r.image().px.c[2] > 180, 'optimized SVG still draws the badge');
    } },
    { opts: { dims: true, ids: true, pretty: true }, check: (r) => { const o = r.textBy('Optimized SVG'); lacks(o, 'width="120"'); has(o, 'id="svg__'); has(o, '\n  <'); } },
    { opts: { dims: false, ids: false, pretty: false, precision: 0 }, text: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><path d="M 1.23456 2.34567 L 8.76543 7.65432"/></svg>', check: (r) => match(r.textBy('Optimized SVG'), /d="[^".]+"/) },
  ],
  'svg-to-png': [
    { sample: true, check: (r) => { const im = r.image(); eq(im.type, 'image/png'); eq(im.w, 480); eq(im.h, 480); eq(im.px.tl[3], 0); const p = png(im.b64); eq(p.width, 480); } },
    { opts: { by: 'width', width: 1000, fmt: 'image/jpeg', bg: '#ff0000' }, check: (r) => { const im = r.image(); eq(im.type, 'image/jpeg'); eq(im.w, 1000); eq(im.h, 1000); near(im.px.tl, [255, 0, 0], 6, 'JPG gets the background'); eq(im.name, 'image.jpg'); } },
    { opts: { fmt: 'image/webp', fill: true, bg: '#00ff00' }, check: (r) => { eq(r.image().type, 'image/webp'); near(r.image().px.tl, [0, 255, 0], 8, 'WebP background'); } },
    { opts: { width: 9000 }, error: /8192/ },
  ],
  'svg-inspector': [
    { sample: true, check: (r) => {
      eq(r.note().kind, 'ok'); eq(r.stat('Elements'), String(SAMPLE_SVG_ELEMENTS)); eq(r.stat('Paths'), '1'); eq(r.stat('Colours'), '3');
      const t = rows(r.table(0)); eq(t.IDs, '#grad'); eq(t.Comments, '1'); eq(t.viewBox, '0 0 120 120');
      eq(rows(r.table(1)).stop, '2'); eq(rows(r.table(2))['#ffffff'], '2');
    } },
    { text: '<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" onload="alert(1)"><script>alert(2)</script><image href="https://evil.example/x.png"/><a xlink:href="javascript:alert(3)"><text>hi</text></a><foreignObject/></svg>', check: (r) => {
      const n = r.note(); eq(n.kind, 'warn'); has(n.text, '1 <script> element'); has(n.text, '1 element(s) with event handlers'); has(n.text, 'remote files: https://evil.example/x.png'); has(n.text, '1 javascript: link'); has(n.text, '<foreignObject>');
      eq(rows(r.table(0))['Embedded images'], '1'); eq(rows(r.table(0)).viewBox, 'none (won’t scale cleanly)');
    } },
  ],

  // ---------- patterns & textures ----------
  'pattern-generator': [
    { check: (r) => {
      const s = dataUrl(r.text()); has(s, '<circle cx="16" cy="16" r="5.33" fill="#6a4ce2"/>'); has(s, 'width="32" height="32"');
      eq(r.file().name, 'pattern-dots.svg'); eq(r.file().bytes.toString(), s);
      const im = r.image(); eq(im.w, 1920); eq(im.h, 1080); near(im.px.tl, hex('#f4f1ff'), 2, 'background between dots');
      const p = png(im.b64); const at = (x, y) => [...p.data.subarray((y * p.width + x) * 4, (y * p.width + x) * 4 + 3)];
      near(at(16, 16), hex('#6a4ce2'), 4, 'dot centre'); near(at(16 + 32 * 7, 16 + 32 * 5), hex('#6a4ce2'), 4, 'tiles repeat');
    } },
    { opts: { kind: 'checker', size: 40, fg: '#000000', bg: '#ffffff', out: '800x600' }, check: (r) => { const im = r.image(); eq(im.w, 800); near(im.px.tl, [0, 0, 0], 2, 'checker starts dark'); const p = png(im.b64); const v = (x, y) => p.data[(y * p.width + x) * 4]; ok(v(30, 10) > 200 && v(50, 10) < 50 && v(10, 30) > 200, 'alternates'); } },
    ...['grid', 'diagonal', 'zigzag', 'triangles', 'hexagons', 'waves', 'plus', 'circles'].map((kind) => ({ opts: { kind }, check: (r) => { eq(r.file().name, `pattern-${kind}.svg`); eq(r.image().w, 800); match(dataUrl(r.text()), /^<svg [^>]*><rect width="100%" height="100%" fill="#ffffff"\/><(path|circle)/); } })),
  ],
  'css-pattern-generator': [
    { check: (r) => eq(r.text(), 'background: repeating-linear-gradient(90deg, #257de0 0 20px, #ffffff 20px 40px);') },
    { opts: { kind: 'checker', size: 24 }, check: (r) => { has(r.text(), 'conic-gradient(#257de0 90deg'); has(r.text(), 'background-size: 24px 24px;'); has(r.node().html, 'background-size: 24px 24px'); } },
    ...['dots', 'grid', 'zigzag', 'cross', 'rhombus', 'diagonal'].map((kind) => ({ opts: { kind }, check: (r) => match(r.text(), /gradient\(/) })),
  ],
  'noise-texture-generator': [
    { opts: { seed: 1 }, check: (r) => {
      const im = r.image(); eq(im.w, 512); eq(im.h, 512); const p = png(im.b64); let mn = 255, mx = 0, sum = 0, grey = true;
      for (let i = 0; i < p.data.length; i += 4) { const v = p.data[i]; mn = Math.min(mn, v); mx = Math.max(mx, v); sum += v; if (v !== p.data[i + 1] || v !== p.data[i + 2]) grey = false; }
      ok(grey, 'black-to-white grain is grey'); ok(mn < 10 && mx > 245, `full range ${mn}–${mx}`); ok(Math.abs(sum / (512 * 512) - 127.5) < 3, 'mean near middle grey'); noiseFirst = im.b64;
    } },
    { opts: { seed: 1 }, check: (r) => eq(r.image().b64, noiseFirst, 'same seed, same texture') },
    { opts: { kind: 'smooth', w: 256, h: 128, seed: 3 }, check: (r) => { const p = png(r.image().b64); eq(p.width, 256); eq(p.height, 128); let jump = 0; for (let x = 1; x < 256; x++) jump = Math.max(jump, Math.abs(p.data[x * 4] - p.data[(x - 1) * 4])); ok(jump < 20, `smooth noise has no big jumps (max ${jump})`); } },
    { opts: { kind: 'clouds', dark: '#ff0000', light: '#ff0000', alpha: 50 }, check: (r) => { near(r.image().px.c, [255, 0, 0], 0, 'tinted'); ok(Math.abs(r.image().px.c[3] - 128) <= 1, `opacity ${r.image().px.c[3]}`); } },
  ],
  'mesh-gradient-generator': [
    { opts: { seed: 3 }, check: (r) => { const t = r.text(); has(t, 'background-color: #ffecd2;'); eq((t.match(/radial-gradient\(at \d+% \d+%, #[0-9a-f]{6} 0px, transparent 60%\)/g) ?? []).length, 5); eq(r.image().w, 1920); has(r.node().html, 'radial-gradient'); } },
    { opts: { colors: 'red, zzz' }, error: /isn’t a colour/ },
  ],
  'background-generator': [
    ...['aurora', 'waves', 'lowpoly'].map((style) => ({ opts: { style, seed: 5, size: '800x600' }, check: (r) => { eq(r.image().w, 800); eq(r.image().h, 600); eq(r.image().name, `background-${style}.png`); } })),
    { opts: { style: 'sunset' }, check: (r) => { near(r.image().px.tl, hex('#0f172a'), 3, 'sunset starts at the first colour'); near(r.image().px.br, hex('#f59e0b'), 3, 'and ends at the last'); } },
    { opts: { style: 'dots' }, check: (r) => near(r.image().px.tl, hex('#0f172a'), 0, 'dots sit on the base colour') },
    { opts: { colors: '#000' }, error: /at least two/ },
  ],
};
