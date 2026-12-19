// Social media tools. Images are decoded in Node (pngjs) and checked pixel by pixel: exact
// sizes, crops, transparency, and that the text stays inside each platform's safe area.
// Text tools are checked against hand-worked expected output and independent counts.
import { createRequire } from 'node:module';
import { unzipSync } from 'fflate';
import { eq, has, lacks, ok, match } from './_assert.mjs';

const require = createRequire(import.meta.url);
const { PNG } = require('pngjs');
const B = '\u2800';

const png = (im) => { ok(im.b64, `${im.name} too large to check`); return PNG.sync.read(Buffer.from(im.b64, 'base64')); };
const at = (p, x, y) => { const i = (y * p.width + x) * 4; return [...p.data.subarray(i, i + 4)]; };
const near = (a, b, tol = 24, what = 'colour') => ok(b.every((v, i) => Math.abs(a[i] - v) <= tol), `${what}: got ${a.slice(0, b.length)}, wanted ≈${b}`);
const hex = (s) => [1, 3, 5].map((i) => parseInt(s.slice(i, i + 2), 16));
// Bounding box of light text pixels (white ink on a dark theme).
function inkBox(p) {
  let x0 = Infinity, y0 = Infinity, x1 = -1, y1 = -1, n = 0;
  for (let y = 0; y < p.height; y++) for (let x = 0; x < p.width; x++) { const i = (y * p.width + x) * 4; if (p.data[i] > 200 && p.data[i + 1] > 200 && p.data[i + 2] > 200) { n++; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; } }
  return { x0, y0, x1, y1, n };
}
const inside = (b, [x, y, w, h], what) => ok(b.x0 >= x && b.y0 >= y && b.x1 < x + w && b.y1 < y + h, `${what}: text spans ${b.x0},${b.y0}–${b.x1},${b.y1}, safe area is ${x},${y} ${w}×${h}`);
const overlaps = (b, [x, y, w, h]) => !(b.x1 < x || b.x0 >= x + w || b.y1 < y || b.y0 >= y + h);

// Platform sizes, as published by each platform (not read from the app).
const SIZES = {
  'instagram-post-1080-1080': [1080, 1080, [135, 0, 810, 1080]], 'instagram-story-1080-1920': [1080, 1920, [60, 250, 960, 1420]],
  'x-twitter-post-image-1600-900': [1600, 900], 'x-twitter-header-1500-500': [1500, 500, [0, 60, 1500, 380], [30, 290, 300, 210]],
  'linkedin-post-1200-627': [1200, 627], 'linkedin-banner-1584-396': [1584, 396, [460, 30, 1094, 336], [40, 180, 380, 216]],
  'youtube-thumbnail-1280-720': [1280, 720, null, [1110, 640, 160, 70]], 'youtube-banner-2560-1440': [2560, 1440, [507, 508, 1546, 423]],
  'open-graph-image-1200-630': [1200, 630, [285, 0, 630, 630]],
};
const presetSpec = (id, [w, h, safe, avoid]) => [
  { check: (r) => {
    const im = r.image(0); eq(im.w, w); eq(im.h, h); eq(im.type, 'image/png'); match(im.name, new RegExp(`-${w}x${h}\\.png$`)); eq(r.stat('Size'), `${w} × ${h} px`);
    const p = png(im); const b = inkBox(p); ok(b.n > w * h * 0.004, `headline drawn (${b.n} light pixels)`);
    if (safe) inside(b, safe, id); if (avoid) ok(!overlaps(b, avoid), `${id}: text kept off the ${avoid}`);
    near(at(p, 2, 2), [15, 23, 42], 30, 'midnight gradient top-left');
    if (safe || avoid) { const g = r.image(1); has(g.label, 'Guide'); ok(g.w === w && g.h === h, 'guide same size'); } else eq(r.of('image').length, 1);
  } },
  // With a photo behind: cover-cropped, not stretched.
  { files: ['rgb'], opts: { dim: 0, blur: 0, title: '', sub: '', tag: '', guides: false }, check: (r) => {
    const p = png(r.image(0)); eq(p.width, w); const s = Math.max(w / 300, h / 100); const sw = w / s; const srcX = (x) => (300 - sw) / 2 + x / s;
    for (const x of [5, w >> 1, w - 6]) near(at(p, x, h >> 1), [[255, 0, 0], [0, 255, 0], [0, 0, 255]][Math.min(2, Math.floor(srcX(x) / 100))], 30, `photo at x=${x}`);
  } },
];

export default {
  ...Object.fromEntries(Object.entries(SIZES).map(([id, s]) => [id, presetSpec(id, s)])),
  'social-image-maker': [
    { check: (r) => { eq(r.image(0).w, 1080); eq(r.stat('Aspect'), '1:1'); const p = png(r.image(0)); near(at(p, 1, 1), [15, 23, 42], 30); near(at(p, 1078, 1078), [49, 46, 129], 30, 'gradient end'); } },
    { opts: { size: 'custom', w: 640, h: 200, theme: 'custom', c1: '#ff0000', bg: 'solid', title: '', sub: '', tag: '', bar: false }, check: (r) => {
      const im = r.image(0); eq(im.w, 640); eq(im.h, 200); eq(r.stat('Aspect'), '16:5'); const p = png(im);
      for (let i = 0; i < p.data.length; i += 4) if (p.data[i] !== 255 || p.data[i + 1] || p.data[i + 2]) throw new Error('solid red everywhere');
    } },
    { opts: { title: 'Hello', theme: 'custom', ink: '#00ff00', fmt: 'jpg' }, check: (r) => { const im = r.image(0); eq(im.type, 'image/jpeg'); match(im.name, /\.jpg$/); has(r.stat('File'), 'JPG'); } },
    { files: ['rgb'], opts: { fmt: 'png', size: 'instagram-post-1080-1080', blur: 100, dim: 0 }, check: (r) => { const p = png(r.image(0)); for (const [x, y] of [[0, 0], [1079, 0], [0, 1079], [1079, 1079]]) eq(at(p, x, y)[3], 255, `opaque corner ${x},${y}`); } },
    { opts: { fmt: 'png', size: 'youtube-banner-2560-1440', theme: 'paper', title: 'Inside the box', sub: '' }, check: (r) => { const im = r.image(0); eq(im.w, 2560); has(r.all(), 'middle 1546×423'); } },
    { opts: { size: 'custom', w: 5 }, error: /between 16 and 8192/ },
  ],
  'social-image-resizer': [
    { files: ['rgb'], check: (r) => {
      const z = r.file(0); eq(z.mime, 'application/zip'); const names = Object.keys(unzipSync(new Uint8Array(z.bytes))).sort(); eq(names.length, 9);
      for (const [id, [w, h]] of Object.entries(SIZES)) ok(names.includes(`rgb-thirds-${id.replace(/-\d+-\d+$/, '')}-${w}x${h}.jpg`), `zip has ${id}`);
      eq(r.of('image').length, 9); for (const im of r.of('image')) eq(im.type, 'image/jpeg');
      const sq = r.of('image').find((x) => x.w === 1080 && x.h === 1080); near(sq.px.c, [0, 255, 0], 40, 'square crop keeps the middle third');
      has(r.note(0).text, 'enlarged'); eq(r.table(0).rows.length, 9);
    } },
    { opts: { size: 'instagram-post-1080-1080', mode: 'color', bg: '#ff00ff', fmt: 'png' }, check: (r) => {
      eq(r.of('file').length, 0); const p = png(r.image(0)); near(at(p, 540, 10), [255, 0, 255], 2, 'band above'); near(at(p, 540, 1070), [255, 0, 255], 2, 'band below'); near(at(p, 540, 540), [0, 255, 0], 2); near(at(p, 10, 540), [255, 0, 0], 2); near(at(p, 1070, 540), [0, 0, 255], 2);
    } },
    { opts: { size: 'x-twitter-post-image-1600-900', mode: 'cover', focus: 'left' }, check: (r) => { const p = png(r.image(0)); near(at(p, 5, 450), [255, 0, 0], 2); near(at(p, 800, 450), [255, 0, 0], 2); near(at(p, 1595, 450), [0, 255, 0], 2); } },
    { opts: { mode: 'blur' }, check: (r) => { const p = png(r.image(0)); near(at(p, 800, 450), [0, 255, 0], 2, 'photo in the middle'); const e = at(p, 800, 5); ok(e[3] === 255 && e[1] > 60 && at(p, 0, 0)[3] === 255 && at(p, 1599, 899)[3] === 255, `blurred fill, not empty: ${e}`); } },
  ],
  'profile-picture-maker': [
    { files: ['rgb'], check: (r) => {
      const im = r.image(0); eq(im.w, 800); eq(im.h, 800); eq(im.type, 'image/png'); const p = png(im);
      eq(at(p, 3, 3)[3], 0, 'transparent corner'); eq(at(p, 796, 796)[3], 0, 'transparent corner');
      near(at(p, 400, 400), [0, 255, 0, 255], 2, 'face in the middle'); const ring = at(p, 400, 12); ok(ring[3] === 255 && ring[0] > 200 && ring[1] < 180, `ring at top: ${ring}`);
      near(at(p, 400, 37), [255, 255, 255, 255], 3, 'white gap'); near(at(p, 400, 60), [0, 255, 0, 255], 2, 'photo inside the gap');
    } },
    { opts: { size: '400', shape: 'square', ring: 0, fmt: 'jpg', zoom: 300, x: -100 }, check: (r) => { const im = r.image(0); eq(im.w, 400); eq(im.type, 'image/jpeg'); near(im.px.tl, [255, 0, 0], 40, 'square edge'); near(im.px.c, [255, 0, 0], 40, 'panned to the left third'); } },
    { opts: { shape: 'rounded', fmt: 'png', transparent: false, bg: '#000000', zoom: 100, x: 0, ring: 0 }, check: (r) => { const p = png(r.image(0)); near(at(p, 1, 1), [0, 0, 0, 255], 1, 'filled corner'); near(at(p, 200, 200), [0, 255, 0, 255], 2); } },
  ],
  'social-character-counter': [
    { text: 'Hello 👋 world https://example.com/a-very-long-url-that-goes-on-and-on 東京', check: (r) => {
      // X: "Hello " 6 + 👋 2 + " world " 7 + link 23 + " " 1 + 東京 2×2 = 43
      eq(r.stat('X count'), '43'); eq(r.stat('Links'), '1'); eq(r.stat('Emoji'), '1');
      const row = (n) => r.table(0).rows.find((x) => x[0] === n); eq(row('X (Twitter) post')[1], '43'); eq(row('X (Twitter) post')[3], '✓ 237 left');
      const chars = [...new Intl.Segmenter().segment('Hello 👋 world https://example.com/a-very-long-url-that-goes-on-and-on 東京')].length; eq(r.stat('Characters'), String(chars)); eq(row('Bluesky post')[1], String(chars));
      eq(row('Mastodon post')[1], String(chars - 'https://example.com/a-very-long-url-that-goes-on-and-on'.length + 23)); match(row('SMS text message')[3], /Unicode/);
    } },
    { text: 'x'.repeat(300), check: (r) => { const row = (n) => r.table(0).rows.find((x) => x[0] === n); eq(row('X (Twitter) post')[3], '✗ 20 over'); eq(row('Bluesky post')[3], '✓ 0 left'); eq(row('SMS text message')[3], '2 parts · GSM-7'); has(r.all(), 'first 125 characters'); } },
    { text: 'Hello [world]', check: (r) => { const row = r.table(0).rows.find((x) => x[0] === 'SMS text message'); eq(row[1], '15'); eq(row[3], '1 part · GSM-7'); } },
    { text: Array.from({ length: 31 }, (_, i) => `#tag${i}`).join(' ') + ' email@x.io @alice', check: (r) => { eq(r.stat('Hashtags'), '31'); eq(r.stat('Mentions'), '1'); has(r.all(), 'at most 30 hashtags'); } },
  ],
  'caption-formatter': [
    { sample: true, check: (r) => {
      eq(r.textBy('Caption'), `Sunday reset ☀️\n${B}\nThree things that help me plan the week:\n• a 10 minute brain dump\n• pick ONE big goal\n• block focus time\n${B}\nWhat’s yours? Tell me below 👇\n.\n.\n.\n#planning #productivity #sundayreset #weeklyplanning`);
      eq(r.stat('Hashtags'), '4 / 30');
    } },
    { opts: { tags: 'comment', bullet: 'keep' }, check: (r) => { lacks(r.textBy('Caption'), '#'); eq(r.textBy('First comment'), '#planning #productivity #sundayreset #weeklyplanning'); has(r.textBy('Caption'), '- pick ONE big goal'); has(r.textBy('Caption'), '* block focus time'); } },
    { opts: { tags: 'keep', filler: 'dot', maxBlank: 2 }, check: (r) => { const c = r.textBy('Caption'); has(c, 'brain dump #planning'); has(c, 'Sunday reset ☀️\n.\n.\nThree'); eq(r.of('text').length, 1); } },
    { text: Array.from({ length: 35 }, (_, i) => `#t${i}`).join(' '), opts: { tags: 'end', spacer: 'none' }, check: (r) => { eq(r.stat('Hashtags'), '30 / 30'); has(r.all(), 'Removed 5 hashtags'); } },
  ],
  'line-break-formatter': [
    { sample: true, check: (r) => { eq(r.text(0), `Lessons from shipping our first app:\n${B}\nStart small.\n${B}\nTalk to users every week.\n${B}\nMeasure what matters.\n${B}\nThanks for reading!`); eq(r.stat('Empty lines kept'), '4'); } },
    { opts: { indent: true, filler: 'none', maxBlank: 0 }, check: (r) => eq(r.text(0), 'Lessons from shipping our first app:\nStart small.\nTalk to users every week.\n\u2002\u2002\u2002\u2002Measure what matters.\nThanks for reading!') },
    { text: '- one\n* two\n\n\n\n• three', opts: { bullet: '✅', indent: false, filler: 'hangul', maxBlank: 3 }, check: (r) => eq(r.text(0), '✅ one\n✅ two\n\u3164\n\u3164\n\u3164\n✅ three') },
  ],
  'hashtag-formatter': [
    { sample: true, check: (r) => { eq(r.text(0), '#TravelPhotography #GoldenHour #NewYorkCity #Wanderlust #Travel #Sunset #CaféCulture'); eq(r.stat('Hashtags'), '7'); has(r.all(), 'Skipped #2024'); } },
    { opts: { ascii: true, style: 'lower', sep: 'line' }, check: (r) => eq(r.text(0), '#travelphotography\n#goldenhour\n#newyorkcity\n#wanderlust\n#travel\n#sunset\n#cafeculture') },
    { opts: { split: 'words', style: 'camel', sort: 'alpha', sep: 'comma' }, check: (r) => eq(r.text(0), '#cafe, #city, #culture, #golden, #hour, #new, #photography, #sunset, #travel, #wanderlust, #york') },
    { opts: { max: 3 }, check: (r) => { eq(r.text(0).split(', ').length, 3); has(r.all(), 'Kept the first 3'); } },
    { text: 'NASA launch, open source', opts: { split: 'phrase', style: 'pascal', sort: 'keep', sep: 'space', max: 30 }, check: (r) => eq(r.text(0), '#NASALaunch #OpenSource') },
    { text: '!!! ,,, ###', error: /No hashtags/ },
  ],
  'thread-splitter': [
    { sample: true, check: (r, api) => {
      const posts = r.texts().slice(0, -1); const n = posts.length; ok(n >= 3, `${n} posts`); eq(r.stat('Posts'), String(n));
      const X = (s) => [...s].reduce((a, ch) => a + (ch.codePointAt(0) <= 4351 || (ch.codePointAt(0) >= 8192 && ch.codePointAt(0) <= 8247) ? 1 : 2), 0);
      posts.forEach((p, i) => { ok(X(p) <= 280, `post ${i + 1} is ${X(p)} > 280`); ok(p.endsWith(` ${i + 1}/${n}`), `post ${i + 1} numbered: …${p.slice(-8)}`); });
      const words = (s) => s.split(/\s+/).filter(Boolean).join(' ');
      return api.page.$eval('#in-text', (el) => el.value).then((orig) => { eq(words(posts.map((p, i) => p.slice(0, -` ${i + 1}/${n}`.length)).join(' ')), words(orig), 'every word kept, in order, none split'); has(posts[0], 'way.\n\nFirst, decide', 'paragraph breaks kept'); ok(posts.every((p) => !/\n\n$/.test(p)), 'no trailing gaps'); });
    } },
    { opts: { platform: 'threads', numbers: 'prefix', emoji: true }, check: (r) => { const posts = r.texts().slice(0, -1); ok(posts.length >= 2 && posts.length <= 3, `${posts.length} posts`); match(posts[0], /^1\/\d 🧵 We rebuilt/); posts.forEach((p) => ok([...new Intl.Segmenter().segment(p)].length <= 500, 'under 500')); } },
    { text: 'Short and sweet.', check: (r) => { eq(r.text(0), '🧵 Short and sweet.'); eq(r.stat('Posts'), '1'); } },
    { text: 'a'.repeat(50) + ' end', opts: { platform: 'custom', limit: 20, numbers: 'none', emoji: false }, check: (r) => { const posts = r.texts().slice(0, -1); eq(posts.join('|'), `${'a'.repeat(20)}|${'a'.repeat(20)}|${'a'.repeat(10)} end`); } },
    { opts: { limit: 5 }, error: /at least 20/ },
  ],
};
