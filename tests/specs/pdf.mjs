// PDF tools (the live ones). Inputs come from reportlab, pypdf, python-docx, python-pptx and
// openpyxl (see pdf_fixtures.py); results are checked with poppler (pdfinfo, pdftotext,
// pdffonts, pdfimages, pdftoppm) and pypdf — independent of the app's own PDF code.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { unzipSync, strFromU8 } from 'fflate';
import { eq, has, lacks, ok, match } from './_assert.mjs';
import { dir } from './_fixtures.mjs';

const require = createRequire(import.meta.url);
const { PNG } = require('pngjs');
const here = dirname(fileURLToPath(import.meta.url));
execFileSync('python3', ['-I', join(here, 'pdf_fixtures.py'), dir]);
const F = Object.fromEntries(['five.pdf', 'five-changed.pdf', 'mixed.pdf', 'wm-text.pdf', 'attached.pdf', 'locked.pdf', 'marked.pdf', 'report.docx', 'book.xlsx', 'deck.pptx', 'page.html'].map((k) => [k, join(dir, k)]));
const work = mkdtempSync(join(dir, 'pdfout-')); let n = 0;
const save = (buf, ext = 'pdf') => { const p = join(work, `o${n++}.${ext}`); writeFileSync(p, buf); return p; };
const run = (cmd, args) => execFileSync(cmd, args, { maxBuffer: 1 << 26 }).toString();
/** Text of each page (pdftotext), whitespace squeezed. */
const pages = (f) => run('pdftotext', ['-layout', save(f.bytes), '-']).split('\f').slice(0, -1).map((t) => t.replace(/\s+/g, ' ').trim());
const firstWords = (f) => pages(f).map((t) => t.match(/Page \d+/)?.[0] ?? '');
/** pdfinfo, with per-page sizes and rotations. */
function info(f, path = save(f.bytes)) {
  const t = run('pdfinfo', ['-f', '1', '-l', '999', path]); const get = (k) => t.match(new RegExp(`^${k}:\\s*(.*)$`, 'm'))?.[1] ?? '';
  const sizes = [...t.matchAll(/^Page\s+\d+ size:\s+([\d.]+) x ([\d.]+)/gm)].map((m) => [Number(m[1]), Number(m[2])]); const rots = [...t.matchAll(/^Page\s+\d+ rot:\s+(\d+)/gm)].map((m) => Number(m[1]));
  return { pages: Number(get('Pages')), sizes, rots, get, raw: t };
}
const py = (code, ...args) => execFileSync('python3', ['-I', '-c', code, ...args]).toString().trim();
const near = (a, b, tol, what) => ok(Math.abs(a - b) <= tol, `${what}: ${a} is not within ${tol} of ${b}`);
const pngAt = (b, x, y) => { const p = PNG.sync.read(b); const i = (y * p.width + x) * 4; return [p.data[i], p.data[i + 1], p.data[i + 2], p.data[i + 3]]; };
/** Render one page with poppler at 72 dpi and return a pixel reader. */
function render(f, page) {
  const p = save(f.bytes); const base = join(work, `r${n++}`); execFileSync('pdftoppm', ['-f', String(page), '-l', String(page), '-r', '72', '-singlefile', p, base]);
  // Binary PPM (P6): "P6 <w> <h> 255" then RGB bytes; parse once, read pixels directly.
  const b = readFileSync(`${base}.ppm`); const head = b.subarray(0, 40).toString('latin1').match(/^P6\s+(\d+)\s+(\d+)\s+(\d+)\s/); const w = Number(head[1]), h = Number(head[2]); const off = head[0].length;
  return { at: (x, y) => { const k = off + (y * w + x) * 3; return [b[k], b[k + 1], b[k + 2]]; }, size: [w, h] };
}
/** Text in the left or right half of a page. */
function half(f, page, side) { const p = save(f.bytes); const i = info(null, p); const [w, h] = i.sizes[page - 1]; return run('pdftotext', ['-f', String(page), '-l', String(page), '-x', String(side === 'left' ? 0 : Math.ceil(w / 2)), '-y', '0', '-W', String(Math.floor(w / 2)), '-H', String(Math.ceil(h)), p, '-']).replace(/\s+/g, ' ').trim(); }
const tableObj = (t) => Object.fromEntries(t.rows.map((r) => [r[0], r[1]]));

export default {
  // ---------- view & inspect ----------
  'pdf-viewer': { files: [F['five.pdf']], check: async (r, { page }) => {
    eq(r.stat('Pages'), '5'); await page.waitForSelector('#pv[data-ready="1"]'); eq(await page.$$eval('.pv-page', (e) => e.length), 5);
    await page.waitForSelector('.pv-page[data-drawn="1"] canvas'); const w0 = await page.$eval('.pv-page', (e) => e.getBoundingClientRect().width);
    await page.click('#pv-in'); eq(await page.textContent('#pv-zoom'), '125%'); near(await page.$eval('.pv-page', (e) => e.getBoundingClientRect().width), w0 * 1.25, 2, 'zoomed width');
    await page.fill('#pv-find', 'Page 3'); await page.click('#pv-search'); await page.waitForSelector('#pv-found [data-page]'); eq((await page.$$eval('#pv-found [data-page]', (e) => e.map((x) => x.dataset.page))).join(), '3');
    await page.fill('#pv-find', 'Alpha beta'); await page.press('#pv-find', 'Enter'); await page.waitForFunction(() => document.querySelectorAll('#pv-found [data-page]').length === 5);
    return 'pages, zoom, find';
  } },
  'pdf-presentation-mode': { files: [F['five.pdf']], opts: { start: 2 }, check: async (r, { page }) => {
    eq(r.stat('Starts at'), '2'); await page.click('#pres-start'); await page.waitForSelector('#pres .pres-canvas'); eq(await page.textContent('#pres-count'), '2 / 5');
    await page.keyboard.press('ArrowRight'); eq(await page.textContent('#pres-count'), '3 / 5'); await page.keyboard.press('End'); eq(await page.textContent('#pres-count'), '5 / 5'); await page.keyboard.press('ArrowRight'); eq(await page.textContent('#pres-count'), '5 / 5', 'stops at the end');
    await page.mouse.click(10, 300); eq(await page.textContent('#pres-count'), '4 / 5', 'tap left goes back'); await page.keyboard.press('Escape'); await page.waitForSelector('#pres', { state: 'detached' });
    return 'start page, keys, tap, escape';
  } },
  'pdf-page-counter': { files: [F['five.pdf'], F['mixed.pdf'], F['locked.pdf']], check: (r) => { eq(r.stat('Total pages'), '11'); eq(r.table(0).rows.map((x) => `${x[0]}=${x[1]}`).join(' '), 'five.pdf=5 mixed.pdf=4 locked.pdf=2'); eq(r.table(0).rows[2][3], 'Password-protected'); } },
  'pdf-page-size-and-orientation': { files: [F['mixed.pdf']], check: (r) => {
    const t = r.table(0).rows; eq(t.map((x) => `${x[1]} ${x[2]}`).join(' | '), 'A4 Portrait | US Letter Landscape | A5 Portrait | A4 Landscape'); eq(t[0][3], '210.0 × 297.0 mm'); eq(t[1][4], '11.00 × 8.50 in'); eq(t[3][6], '90°'); eq(r.stat('Different sizes'), '4'); eq(r.note(0).kind, 'warn');
    const pi = info(null, F['mixed.pdf']); eq(pi.rots.join(), '0,0,0,90', 'poppler agrees on rotation');
  } },
  'pdf-font-inspector': { files: [F['five.pdf']], check: (r) => {
    eq(r.stat('Fonts'), '3'); eq(r.stat('Embedded'), '1'); eq(r.stat('Not embedded'), '2'); eq(r.stat('Subsets'), '1');
    const ref = run('pdffonts', [F['five.pdf']]).split('\n').slice(2).filter(Boolean).map((l) => `${l.trim().split(/\s+/)[0].replace(/^[A-Z]{6}\+/, '')}:${l.match(/(yes|no)\s+(yes|no)\s+(yes|no)\s+\d+\s+\d+\s*$/)[1]}`).sort().join(' ');
    const mine = r.table(0).rows.map((x) => `${x[0]}:${x[2] === 'Yes' ? 'yes' : 'no'}`).sort().join(' '); eq(mine, ref, 'same as pdffonts'); has(r.table(0).rows.find((x) => x[0] === 'DejaVuSans').join(' '), 'TrueType Yes Yes'); eq(r.note(0).kind, 'warn');
  } },
  'pdf-color-space-inspector': { files: [F['five.pdf']], check: (r) => {
    const k = r.stat('Colour spaces'); has(k, 'RGB'); has(k, 'CMYK'); has(k, 'Spot colour'); has(r.stat('Spot colours'), 'PANTONE 123 C'); const rows = r.table(0).rows;
    ok(rows.some((x) => x[0] === 'RGB' && String(x[2]).split(', ').includes('2')), 'RGB on page 2'); ok(rows.some((x) => x[0] === 'CMYK' && String(x[2]).split(', ').includes('3')), 'CMYK on page 3'); has(r.note(0).text, 'mixes RGB and CMYK');
  } },
  'pdf-version-checker': [
    { files: [F['marked.pdf']], check: (r) => { eq(r.stat('PDF version'), '1.4'); eq(r.stat('Standard'), 'PDF/A-1b'); const t = tableObj(r.table(0)); eq(t['Header'], '%PDF-1.4'); eq(t['Produced by'], 'Test producer'); has(t['Lowest version its features need'], '1.5'); } },
    { files: [F['locked.pdf']], check: (r) => { has(r.table(1).rows.map((x) => x[0]).join(), 'Encryption: AES-256'); const hv = readFileSync(F['locked.pdf']).subarray(0, 8).toString(); has(tableObj(r.table(0))['Header'], hv.slice(1, 8)); } },
  ],
  'pdf-structure-inspector': [
    { files: [F['marked.pdf']], check: (r) => { const t = tableObj(r.table(0)); eq(t['Objects'], '9'); eq(t['Cross-reference'], 'Table'); eq(t['Saved'], 'once'); eq(t['Layers'], 'yes'); eq(t['XMP metadata'], 'yes'); eq(t['Annotations'], '1 (Text 1)'); eq(t['JavaScript'], 'none'); } },
    { files: [F['attached.pdf']], check: (r) => eq(tableObj(r.table(0))['Attachments'], 'yes') },
  ],
  'pdf-attachment-extractor': [
    { files: [F['attached.pdf']], check: (r) => { eq(r.stat('Attachments'), '2'); const z = unzipSync(new Uint8Array(r.file(0).bytes)); eq(Object.keys(z).sort().join(), 'data.csv,notes.txt'); eq(strFromU8(z['notes.txt']), 'hello from an attachment\n'); const ref = run('pdfdetach', ['-list', F['attached.pdf']]); // Poppler versions differ on quoting: "1: 'data.csv'" or "1: data.csv".
    const listed = ref.split('\n').map((l) => l.replace(/^\d+:\s*/, '').replace(/^'(.*)'$/, '$1').trim()); for (const row of r.table(0).rows) ok(listed.includes(row[0]), `pdfdetach lists ${row[0]}: ${JSON.stringify(ref)}`); } },
    { files: [F['five.pdf']], check: (r) => { eq(r.stat('Attachments'), '0'); has(r.note(0).text, 'no attached files'); } },
  ],
  'pdf-word-counter': { files: [F['five.pdf']], check: (r) => {
    const ref = run('pdftotext', [F['five.pdf'], '-']).split(/\s+/).filter(Boolean).length; eq(r.stat('Words'), String(ref), 'same as pdftotext'); eq(ref, 38); eq(r.stat('Pages'), '5');
    eq(r.table(0).rows.map((x) => x[1]).join(), '7,7,10,7,7'); eq(r.table(1).rows[0].join(), 'alpha,5'); eq(r.stat('Reading time'), 'under a minute');
  } },
  'compare-pdfs': [
    { files: [F['five.pdf'], F['five-changed.pdf']], timeout: 60000, check: (r) => { eq(r.stat('Changed pages'), '1'); const row = r.table(0).rows[2]; eq(row[0], '3'); eq(row[1], 'Text changed'); ok(Number(String(row[2]).replace(/\D/g, '')) > 50, 'pixels changed'); eq(r.table(0).rows.filter((x) => x[1] === 'Same').length, 4); eq(r.image(0).name, 'page-3-changes.png'); has(r.all(), '+Page 3 changed'); } },
    { files: [F['five.pdf']], error: /two PDFs at a time/ },
  ],
  'pdf-screenshot': [
    { files: [F['five.pdf']], opts: { page: 2, dpi: '96' }, check: (r) => { const im = r.image(0); eq(`${im.w}×${im.h}`, '794×1123'); const b = Buffer.from(im.b64, 'base64'); const red = pngAt(b, Math.round(120 * 96 / 72), Math.round((842 - 550) * 96 / 72)); ok(red[0] > 200 && red[1] < 60, `red square ${red}`); eq(im.name, 'five-page-2.png'); } },
    { opts: { area: 'part', al: 0, at: 0, aw: 50, ah: 25, fmt: 'jpg' }, check: (r) => { const im = r.image(0); eq(`${im.w}×${im.h}`, '397×281'); eq(im.type, 'image/jpeg'); } },
    { opts: { page: 9 }, error: /from 1 to 5/ },
  ],
  'pdf-to-png': [
    { files: [F['five.pdf']], opts: { pages: 'custom', custom: '2-3', dpi: '72' }, check: (r) => { const z = unzipSync(new Uint8Array(r.file(0).bytes)); eq(Object.keys(z).sort().join(), 'five-page-2.png,five-page-3.png'); const b = Buffer.from(z['five-page-2.png']); eq(`${b.readUInt32BE(16)}×${b.readUInt32BE(20)}`, '595×842'); eq(r.stat('Pictures'), '2'); } },
    { opts: { pages: 'custom', custom: '1', transparent: true }, check: (r) => { const b = Buffer.from(r.image(0).b64, 'base64'); eq(pngAt(b, 2, 2)[3], 0, 'blank corner is transparent'); } },
  ],
  'pdf-to-webp': { files: [F['five.pdf']], opts: { dpi: '72' }, check: (r) => { const z = unzipSync(new Uint8Array(r.file(0).bytes)); eq(Object.keys(z).length, 5); const b = Buffer.from(Object.values(z)[0]); eq(b.subarray(0, 4).toString() + b.subarray(8, 12).toString(), 'RIFFWEBP'); eq(r.image(0).w, 595); } },

  // ---------- organize ----------
  'duplicate-pages': [
    { files: [F['five.pdf']], opts: { pages: '2', copies: 2 }, check: (r) => eq(firstWords(r.file(0)).join(), 'Page 1,Page 2,Page 2,Page 2,Page 3,Page 4,Page 5') },
    { opts: { where: 'end', pages: '1, 5', copies: 1 }, check: (r) => eq(firstWords(r.file(0)).join(), 'Page 1,Page 2,Page 3,Page 4,Page 5,Page 1,Page 5') },
    { opts: { what: 'all', copies: 1, collate: 'collate' }, check: (r) => { eq(firstWords(r.file(0)).length, 10); eq(firstWords(r.file(0)).slice(4, 6).join(), 'Page 5,Page 1'); } },
    { opts: { collate: 'group' }, check: (r) => eq(firstWords(r.file(0)).slice(0, 3).join(), 'Page 1,Page 1,Page 2') },
  ],
  'reverse-pages': [
    { files: [F['five.pdf']], check: (r) => eq(firstWords(r.file(0)).join(), 'Page 5,Page 4,Page 3,Page 2,Page 1') },
    { opts: { which: 'range', range: '2-4' }, check: (r) => eq(firstWords(r.file(0)).join(), 'Page 1,Page 4,Page 3,Page 2,Page 5') },
  ],
  'remove-pages-by-range': [
    { files: [F['five.pdf']], opts: { ranges: '2, 4-' }, check: (r) => { eq(firstWords(r.file(0)).join(), 'Page 1,Page 3'); eq(r.stat('Removed'), '3'); } },
    { opts: { ranges: '1-5' }, error: /every page/ },
    { opts: { ranges: '7' }, error: /only 5 pages/ },
    { opts: { ranges: 'x' }, error: /not a valid page/ },
  ],
  'extract-odd-or-even-pages': [
    { files: [F['five.pdf']], check: (r) => eq(firstWords(r.file(0)).join(), 'Page 1,Page 3,Page 5') },
    { opts: { which: 'even' }, check: (r) => eq(firstWords(r.file(0)).join(), 'Page 2,Page 4') },
    { opts: { which: 'both', rev: true }, check: (r) => { const z = unzipSync(new Uint8Array(r.file(0).bytes)); eq(Object.keys(z).sort().join(), 'five-even.pdf,five-odd.pdf'); eq(firstWords({ bytes: Buffer.from(z['five-even.pdf']) }).join(), 'Page 4,Page 2'); } },
  ],
  'pdf-booklet-maker': [
    { files: [F['five.pdf']], check: (r) => {
      const f = r.file(0); const i = info(f); eq(i.pages, 4); near(i.sizes[0][0], 595.28 * 2, 1, 'sheet width'); near(i.sizes[0][1], 841.89, 1, 'sheet height'); eq(r.stat('Blank pages added'), '3'); eq(r.stat('Sheets of paper'), '2');
      const sides = [1, 2, 3, 4].map((p) => `${half(f, p, 'left').match(/Page \d/)?.[0] ?? '-'}|${half(f, p, 'right').match(/Page \d/)?.[0] ?? '-'}`); eq(sides.join(' '), '-|Page 1 Page 2|- -|Page 3 Page 4|Page 5');
    } },
    { opts: { bind: 'right', sheet: 'a4' }, check: (r) => { const f = r.file(0); near(info(f).sizes[0][0], 841.89, 1, 'A4 landscape'); eq(half(f, 1, 'left').match(/Page \d/)?.[0], 'Page 1'); } },
  ],
  'resize-pdf-pages': [
    { files: [F['mixed.pdf']], check: (r) => { const i = info(r.file(0)); const s = i.sizes.map(([w, h]) => `${Math.round(w)}x${Math.round(h)}`); eq(s.join(' '), '595x842 842x595 595x842 842x595'); eq(i.rots.join(), '0,0,0,0'); const t = pages(r.file(0)); has(t[3], 'Rotated'); has(t[1], 'Letter landscape'); } },
    { opts: { size: 'letter', orient: 'portrait' }, check: (r) => eq(info(r.file(0)).sizes.map(([w, h]) => `${w}x${h}`).join(' '), '612x792 612x792 612x792 612x792') },
    { opts: { size: 'custom', cw: 100, ch: 100, orient: 'auto' }, check: (r) => near(info(r.file(0)).sizes[0][0], 283.46, 0.1, '100 mm') },
  ],
  'add-margins-to-pdf': [
    { files: [F['five.pdf']], opts: { all: 10 }, check: (r) => { const [w, h] = info(r.file(0)).sizes[0]; near(w, 595.28 + 56.69, 0.2, 'width'); near(h, 841.89 + 56.69, 0.2, 'height'); has(pages(r.file(0))[0], 'Alpha beta'); } },
    { opts: { mode: 'shrink', all: 20 }, check: (r) => { const [w, h] = info(r.file(0)).sizes[0]; near(w, 595.28, 0.1, 'same width'); near(h, 841.89, 0.1, 'same height'); has(pages(r.file(0))[2], 'Page 3'); } },
    { files: [F['mixed.pdf']], opts: { mode: 'grow', each: true, top: 20, right: 0, bottom: 0, left: 0 }, check: (r) => { const i = info(r.file(0)); near(i.sizes[0][1], 841.89 + 56.69, 0.2, 'portrait page taller'); eq(i.rots[3], 90); near(i.sizes[3][0], 595.28 + 56.69, 0.2, 'rotated page: visual top is the box’s left'); near(i.sizes[3][1], 841.89, 0.2, 'rotated page height same'); } },
    { opts: { all: 0, each: false }, error: /bigger than 0/ },
  ],

  // ---------- edit ----------
  'add-date-to-pdf': [
    { files: [F['five.pdf']], opts: { date: '2024-03-05', fmt: 'long', prefix: 'Received: ', pages: 'first' }, check: (r) => { const t = pages(r.file(0)); has(t[0], 'Received: 5 March 2024'); lacks(t[1], 'Received'); eq(r.stat('Stamped'), 'Received: 5 March 2024'); } },
    { opts: { fmt: 'us-long', pages: 'all', pos: 'bc' }, check: (r) => { const t = pages(r.file(0)); ok(t.every((x) => x.includes('March 5, 2024')), 'every page'); } },
    { files: [F['mixed.pdf']], opts: { fmt: 'iso', pages: 'last', pos: 'tl', prefix: '' }, check: (r) => { const f = r.file(0); const raw = run('pdftotext', ['-f', '4', '-l', '4', '-bbox', save(f.bytes), '-']); const m = raw.match(/<word xMin="([\d.]+)" yMin="([\d.]+)"[^>]*>2024-03-05</); ok(m, 'date on the rotated page'); ok(Number(m[1]) < 100 && Number(m[2]) < 100, `top-left as seen: ${m[1]},${m[2]}`); } },
  ],
  'remove-pdf-watermark': [
    { files: [F['wm-text.pdf']], opts: { words: 'CONFIDENTIAL' }, check: (r) => { const t = pages(r.file(0)); ok(t.every((x) => !x.includes('CONFIDENTIAL')), 'gone'); has(t[2], 'Real content on page 3'); eq(r.stat('Removed'), '3'); } },
    { files: [F['marked.pdf']], opts: { words: '' }, check: (r) => { const t = pages(r.file(0)).join(' '); lacks(t, 'SAMPLE MARK'); lacks(t, 'LAYER MARK'); has(t, 'Body text stays'); } },
    { files: [F['five.pdf']], opts: { words: 'NOPE' }, check: (r) => { eq(r.of('file').length, 0); has(r.note(0).text, 'No text containing “NOPE”'); } },
  ],
  'remove-pdf-metadata': { files: [F['marked.pdf']], check: (r) => {
    const p = save(r.file(0).bytes); const res = JSON.parse(py(`import sys, json
from pypdf import PdfReader
r = PdfReader(sys.argv[1]); pg = r.pages[0]
print(json.dumps({'meta': dict(r.metadata or {}), 'xmp': r.xmp_metadata is not None, 'piece': '/PieceInfo' in pg, 'T': ['/T' in a.get_object() for a in pg.get('/Annots', [])], 'id': [x.hex() if isinstance(x, bytes) else str(x) for x in (r.trailer.get('/ID') or [])]}))`, p));
    eq(JSON.stringify(res.meta), '{}'); eq(res.xmp, false); eq(res.piece, false); eq(res.T.join(), 'false'); ok(res.id.length === 2, 'has an ID'); const t = tableObj(r.table(0)); eq(t['Info: Author'], 'Secret Person'); has(t['XMP metadata'], 'block'); lacks(run('pdfinfo', [p]), 'Secret');
    has(pages(r.file(0))[0], 'Body text stays');
  } },

  // ---------- security ----------
  'change-pdf-password': [
    { files: [F['locked.pdf']], opts: { old: 'old-pass', pw: 'new-pass', pw2: 'new-pass' }, check: (r) => { const p = save(r.file(0).bytes); eq(py(`import sys
from pypdf import PdfReader
r = PdfReader(sys.argv[1]); print(r.is_encrypted, r.decrypt('old-pass') != 0, PdfReader(sys.argv[1]).decrypt('new-pass') != 0, len(r.pages) if r.decrypt('new-pass') else 0)`, p), 'True False True 2'); } },
    { opts: { old: 'wrong', pw: 'abcd', pw2: 'abcd' }, error: /not correct/ },
    { opts: { old: 'old-pass', pw: 'abcd', pw2: 'abce' }, error: /don’t match/ },
    { files: [F['five.pdf']], opts: { old: '', pw: 'abcd', pw2: 'abcd' }, error: /no password yet/ },
  ],
  'restrict-pdf-permissions': { files: [F['five.pdf']], opts: { print: 'none', copy: false, modify: false, annot: true }, check: (r) => { const i = info(r.file(0)); match(i.get('Encrypted'), /yes \(print:no copy:no change:no addNotes:yes/); eq(i.pages, 5, 'opens without a password'); eq(tableObj(r.table(0))['Printing'], 'not allowed'); } },

  // ---------- convert ----------
  'word-to-pdf': { files: [F['report.docx']], check: (r) => {
    const f = r.file(0); eq(f.name, 'report.pdf'); const t = pages(f); eq(t.length, 2, 'page break'); eq(r.stat('Pages'), '2');
    for (const s of ['Quarterly Report', 'Summary', 'Sales grew in every region. This sentence is bold.', '• First bullet', '• Second bullet', '1. Step one', '2. Step two', 'Region Q1 Q2', 'North 10 12']) has(t[0], s);
    has(t[1], 'Appendix The end of the document.'); has(run('pdffonts', [save(f.bytes)]), 'Helvetica-Bold'); eq(r.stat('Pictures'), '1'); eq(run('pdfimages', ['-list', save(f.bytes)]).trim().split('\n').length - 2, 1, 'one picture');
  } },
  'excel-to-pdf': [
    { files: [F['book.xlsx']], check: (r) => { const t = pages(r.file(0)).join(' '); for (const s of ['Sales', 'Item Qty Price When Share', 'Item 5 5 6.25 2024-01-05 5%', 'Item 30 30 37.5 2024-01-28 30%', 'Remember the milk']) has(t, s); lacks(t, 'secret'); eq(r.stat('Sheets'), '2'); eq(r.stat('Rows'), '33'); } },
    { opts: { sheets: 'all' }, check: (r) => has(pages(r.file(0)).join(' '), 'secret') },
  ],
  'powerpoint-to-pdf': [
    { files: [F['deck.pptx']], timeout: 60000, check: (r) => {
      const f = r.file(0); const i = info(f); eq(i.pages, 3); eq(i.sizes[0].join('x'), '720x540'); const p3 = render(f, 3); const orange = p3.at(144, 160) /* inside the box, below its label, whose width depends on the installed fonts */, blue = p3.at(504, 108);
      ok(orange[0] > 220 && orange[1] > 90 && orange[1] < 140 && orange[2] < 80, `orange box ${orange}`); ok(blue[2] > 200 && blue[0] < 70, `blue picture ${blue}`);
      const p1 = render(f, 1); let dark = 0; for (let x = 100; x < 620; x += 2) for (let y = 150; y < 260; y += 2) if (p1.at(x, y)[0] < 100) dark++; ok(dark > 200, `title drawn (${dark} dark pixels)`);
    } },
    { opts: { notes: true }, timeout: 60000, check: (r) => { const f = r.file(0); eq(info(f).pages, 4); has(pages(f)[2], 'Speak slowly here'); eq(r.stat('Notes pages'), '1'); } },
  ],
  'html-to-pdf': { files: [F['page.html']], check: (r) => {
    const f = r.file(0); const t = pages(f).join(' '); for (const s of ['Field Guide', 'Birds of the northern coast, listed by size.', '• Puffin', '• Gannet', '– Northern gannet', '1. Watch', '2. Wait', 'Bird Length', 'Puffin 30 cm', 'code block', 'indented', 'Quiet please.']) has(t, s);
    lacks(t, 'evil'); lacks(t, 'Hidden text'); lacks(t, 'color:red'); eq(r.stat('Pictures'), '1'); eq(run('pdfimages', ['-list', save(f.bytes)]).trim().split('\n').length - 2, 1, 'one picture'); has(r.note(0).text, 'left out');
  } },
};
