// End-to-end test: runs every tool in Chromium against the production build,
// with all non-local network blocked, and validates each output file.
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');
import { PDFDocument, PDFHexString, PDFName, StandardFonts, degrees, rgb } from '@cantoo/pdf-lib';
import { strFromU8, strToU8, unzipSync, zipSync, inflateSync } from 'fflate';
import { createHash } from 'node:crypto';
import * as pdfjsLib from 'pdfjs-dist/legacy/build/pdf.mjs';
import { preview } from 'vite';
import { mkdtempSync, rmSync, writeFileSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

// A fresh, private (0700) directory with a random name, so fixtures can't be
// pre-created or swapped by another user on a shared machine.
const dir = mkdtempSync(join(tmpdir(), 'i-despise-pdf-e2e-'));
process.on('exit', () => { if (!process.env.KEEP_TEST_FILES) rmSync(dir, { recursive: true, force: true }); });

async function makePdf(name, pages = 5, { rotateSecond = false, form = false } = {}) {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  for (let i = 1; i <= pages; i++) {
    const p = doc.addPage([595, 842]);
    p.drawRectangle({ x: 40, y: 700, width: 515, height: 100, color: rgb(0.9, 0.3, 0.2) });
    p.drawText(`Hello page ${i} QUICK BROWN FOX`, { x: 60, y: 600, size: 32, font });
    if (rotateSecond && i === 2) p.setRotation(degrees(90));
  }
  if (form) doc.getForm().createTextField('name').addToPage(doc.getPage(0), { x: 60, y: 400, width: 200, height: 30 });
  doc.setTitle('Test Title');
  doc.setAuthor('Tester');
  const path = join(dir, name);
  writeFileSync(path, await doc.save());
  return path;
}

const a = await makePdf('a.pdf', 5, { rotateSecond: true, form: true });
const b = await makePdf('b.pdf', 3);

// --- Fixtures for the newer tools ---
async function textPdf(name, pagesLines, extra) {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  for (const lines of pagesLines) {
    const p = doc.addPage([595, 842]);
    lines.forEach((l, i) => {
      if (Array.isArray(l)) l.forEach((cell, k) => p.drawText(cell, { x: 60 + k * 150, y: 760 - i * 22, size: 12, font }));
      else p.drawText(l, { x: 60, y: 760 - i * 22, size: 12, font });
    });
  }
  if (extra) await extra(doc, font);
  const path = join(dir, name);
  writeFileSync(path, await doc.save());
  return path;
}
const pii = await textPdf('pii.pdf', [
  ['Customer: Jane Doe', 'Aadhaar 2345 6789 0124', 'PAN ABCPE1234F', 'Email jane.doe@example.com', 'Call +91 98765 43210'],
  ['Clean page with nothing personal'],
], (doc) => doc.setAuthor('Jane Doe'));
const tablePdf = await textPdf('table.pdf', [[
  'Statement for March',
  ['Date', 'Description', 'Amount'],
  ['01-03-2026', 'Coffee', '120.50'],
  ['02-03-2026', 'Books', '1,499.00'],
  ['03-03-2026', 'Rent', '25,000.00'],
]]);
const fakeRedacted = await textPdf('fake-redacted.pdf', [['Public line stays visible', 'SECRET NAME 12345']], (doc) => {
  doc.getPage(0).drawRectangle({ x: 55, y: 730, width: 260, height: 22, color: rgb(0, 0, 0) });
});
const outlined = await textPdf('outlined.pdf', [['Intro'], ['Intro 2'], ['Chapter two'], ['Chapter two b'], ['Chapter two c']], (doc) => {
  const ctx = doc.context, pages = doc.getPages();
  const root = ctx.nextRef();
  const items = [['Introduction', 0], ['Chapter 2', 2]].map(([t, p]) => ({ t, p, ref: ctx.nextRef() }));
  items.forEach((it, i) => ctx.assign(it.ref, ctx.obj({
    Title: PDFHexString.fromText(it.t), Parent: root, Dest: [pages[it.p].ref, 'XYZ', null, null, null],
    ...(i ? { Prev: items[i - 1].ref } : {}), ...(items[i + 1] ? { Next: items[i + 1].ref } : {}),
  })));
  ctx.assign(root, ctx.obj({ Type: 'Outlines', First: items[0].ref, Last: items[items.length - 1].ref, Count: items.length }));
  doc.catalog.set(PDFName.of('Outlines'), root);
});
const txt = join(dir, 'notes.txt'); writeFileSync(txt, 'Shopping list\n\n  - milk\n  - bread\n' + 'A long line that goes on and on. '.repeat(40));
const hindi = join(dir, 'hindi.txt'); writeFileSync(hindi, 'नमस्ते दुनिया\nयह एक परीक्षण है।');
const md = join(dir, 'readme.md'); writeFileSync(md, '# Project Title\n\nSome **bold** and *italic* text with `code`.\n\n- one\n- two\n  - nested\n\n| Name | Qty |\n|---|---|\n| Apples | 3 |\n\n```\nconst x = 1;\n```\n\n> A quote\n');
const csv = join(dir, 'data.csv'); writeFileSync(csv, 'Name,City,Amount\n' + Array.from({ length: 120 }, (_, i) => `Person ${i + 1},"Pune, MH",${(i * 13.5).toFixed(2)}`).join('\n'));
const epub = join(dir, 'book.epub');
writeFileSync(epub, zipSync({
  mimetype: [strToU8('application/epub+zip'), { level: 0 }],
  'META-INF/container.xml': strToU8('<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OPS/book.opf" media-type="application/oebps-package+xml"/></rootfiles></container>'),
  'OPS/book.opf': strToU8('<?xml version="1.0"?><package xmlns="http://www.idpf.org/2007/opf" version="3.0"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>Test Book</dc:title><dc:creator>A. Writer</dc:creator></metadata><manifest><item id="c1" href="text/ch1.xhtml" media-type="application/xhtml+xml"/><item id="c2" href="text/ch2.xhtml" media-type="application/xhtml+xml"/></manifest><spine><itemref idref="c1"/><itemref idref="c2"/></spine></package>'),
  'OPS/text/ch1.xhtml': strToU8('<?xml version="1.0"?><html xmlns="http://www.w3.org/1999/xhtml"><body><h1>Chapter One</h1><p>It was a <b>bright</b> cold day.</p><ul><li>First item</li></ul></body></html>'),
  'OPS/text/ch2.xhtml': strToU8('<?xml version="1.0"?><html xmlns="http://www.w3.org/1999/xhtml"><body><h1>Chapter Two</h1><p>The end.</p></body></html>'),
}));

async function textOf(bytes) {
  const task = pdfjsLib.getDocument({ data: new Uint8Array(bytes), disableFontFace: true, useSystemFonts: false, standardFontDataUrl: join(process.cwd(), 'node_modules', 'pdfjs-dist', 'standard_fonts') + '/' });
  const d = await task.promise;
  let t = '';
  for (let i = 1; i <= d.numPages; i++) t += (await (await d.getPage(i)).getTextContent()).items.map((x) => x.str).join(' ') + '\n';
  await task.destroy();
  return t;
}
const unzip = (bytes) => unzipSync(new Uint8Array(bytes));

const server = await preview({ preview: { port: 4179, strictPort: true }, logLevel: 'silent' });
const base = 'http://localhost:4179/';
const browser = await chromium.launch();
const ctx = await browser.newContext({ acceptDownloads: true, viewport: { width: 400, height: 860 }, deviceScaleFactor: 1 });
const blocked = [];
await ctx.route('**/*', (route) => {
  const u = new URL(route.request().url());
  if (u.hostname === 'localhost' || u.protocol === 'data:' || u.protocol === 'blob:') return route.continue();
  blocked.push(u.href);
  return route.abort();
});
// Tests navigate between tools freely; the leave-confirmation is tested on its own below.
await ctx.addInitScript(() => { if (!localStorage.getItem('idp.settings.v1')) localStorage.setItem('idp.settings.v1', '{"confirmLeave":false}'); });
const page = await ctx.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(String(e)));
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });

// Make test images inside the browser (PNG + JPEG).
await page.goto(base);
const imgs = await page.evaluate(async () => {
  const out = {};
  for (const [type, ext] of [['image/png', 'png'], ['image/jpeg', 'jpg']]) {
    const c = document.createElement('canvas'); c.width = 800; c.height = 500;
    const x = c.getContext('2d'); x.fillStyle = '#3b82f6'; x.fillRect(0, 0, 800, 500); x.fillStyle = '#fff'; x.font = '60px sans-serif'; x.fillText('IMAGE ' + ext, 60, 250);
    const blob = await new Promise((r) => c.toBlob(r, type, 0.9));
    out[ext] = Array.from(new Uint8Array(await blob.arrayBuffer()));
  }
  return out;
});
const png = join(dir, 'pic.png'); writeFileSync(png, Buffer.from(imgs.png));
const jpg = join(dir, 'pic.jpg'); writeFileSync(jpg, Buffer.from(imgs.jpg));

async function runTool(id, files, setup, { expectError } = {}) {
  await page.goto(`${base}#/tool/${id}`);
  await page.evaluate(() => document.getElementById('toast')?.remove());
  await page.setInputFiles('#picker', files);
  if (setup) await setup();
  const btn = page.locator('.action-bar .btn');
  await btn.waitFor();
  await page.waitForFunction(() => !document.querySelector('.action-bar .btn').disabled, null, { timeout: 30000 });
  await btn.click();
  if (expectError) {
    await page.locator('.toast.error').waitFor({ timeout: 60000 });
    return { error: await page.locator('.toast').textContent() };
  }
  await page.locator('.result').waitFor({ timeout: 180000 });
  const dl = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Save' }).click();
  const d = await dl;
  const path = join(dir, `out-${id}-${d.suggestedFilename()}`);
  await d.saveAs(path);
  const noteEl = page.locator('.result p.muted');
  const note = (await noteEl.count()) ? await noteEl.first().textContent() : '';
  return { path, name: d.suggestedFilename(), bytes: readFileSync(path), note };
}

const results = [];
const check = async (name, fn) => {
  try { const msg = await fn(); results.push(['PASS', name, msg ?? '']); }
  catch (e) { results.push(['FAIL', name, String(e?.message || e).slice(0, 300)]); await page.screenshot({ path: join(dir, `fail-${name}.png`) }); }
};
const assert = (c, m) => { if (!c) throw new Error(m); };
const pdf = async (r, opts) => PDFDocument.load(r.bytes, opts);
const seg = (label) => page.locator('.segmented button', { hasText: label }).first().click();

await check('merge', async () => {
  const r = await runTool('merge', [a, b]);
  const d = await pdf(r); assert(d.getPageCount() === 8, `pages ${d.getPageCount()}`); return `${d.getPageCount()} pages`;
});
await check('split ranges', async () => {
  const r = await runTool('split', [a], async () => { await page.fill('#fld-ranges', '1-2, 3-5'); });
  assert(r.name.endsWith('.zip'), r.name); return r.name;
});
await check('split single range', async () => {
  const r = await runTool('split', [a], async () => { await page.fill('#fld-ranges', '2-4'); });
  const d = await pdf(r); assert(d.getPageCount() === 3, `pages ${d.getPageCount()}`); return '3 pages';
});
await check('remove', async () => {
  const r = await runTool('remove', [a], async () => {
    await page.locator('.page-card').nth(1).click(); await page.locator('.page-card').nth(3).click();
  });
  const d = await pdf(r); assert(d.getPageCount() === 3, `pages ${d.getPageCount()}`); return '3 pages left';
});
await check('extract', async () => {
  const r = await runTool('extract', [a], async () => { await page.locator('.chip', { hasText: 'Odd' }).click(); });
  const d = await pdf(r); assert(d.getPageCount() === 3, `pages ${d.getPageCount()}`); return '3 pages';
});
await check('organize', async () => {
  const r = await runTool('organize', [a], async () => {
    await page.locator('.page-card').first().waitFor();
    await page.locator('.chip', { hasText: 'Reverse' }).click();
    await page.locator('.chip', { hasText: 'Blank page' }).click();
    await page.locator('.page-card').nth(0).getByLabel('Rotate').click();
    await page.locator('.page-card').nth(1).getByLabel('Delete page').click();
  });
  const d = await pdf(r); assert(d.getPageCount() === 5, `pages ${d.getPageCount()}`);
  assert(d.getPage(0).getRotation().angle === 90, 'rotation'); return '5 pages, first rotated';
});
await check('rotate', async () => {
  const r = await runTool('rotate', [a], async () => { await seg('180°'); });
  const d = await pdf(r); assert(d.getPage(0).getRotation().angle === 180, 'angle'); assert(d.getPage(1).getRotation().angle === 270, 'p2'); return 'ok';
});
await check('compress lossless', async () => { const r = await runTool('compress', [a], async () => { await page.selectOption('#fld-level', 'lossless'); }); await pdf(r); return r.note; });
await check('compress image-heavy', async () => {
  // Build a PDF full of high-resolution PNG photos-like noise, then compress it.
  const big = await page.evaluate(async () => {
    const c = document.createElement('canvas'); c.width = 2000; c.height = 2600; const x = c.getContext('2d');
    for (let i = 0; i < 400; i++) { x.fillStyle = `hsl(${i * 37 % 360} 70% ${30 + i % 40}%)`; x.beginPath(); x.arc(Math.random() * 2000, Math.random() * 2600, 30 + Math.random() * 200, 0, 7); x.fill(); }
    const b = await new Promise((r) => c.toBlob(r, 'image/png')); return Array.from(new Uint8Array(await b.arrayBuffer()));
  });
  const bigPng = join(dir, 'big.png'); writeFileSync(bigPng, Buffer.from(big));
  const src = await runTool('jpg-to-pdf', [bigPng, bigPng, bigPng]);
  const r = await runTool('compress', [src.path]);
  assert(r.bytes.length < src.bytes.length / 2, `${src.bytes.length} -> ${r.bytes.length}`);
  return r.note;
});
await check('repair', async () => {
  const broken = join(dir, 'broken.pdf'); const src = readFileSync(a); writeFileSync(broken, src.subarray(0, src.length - 200));
  const r = await runTool('repair', [broken]); const d = await pdf(r); return `${d.getPageCount()} pages · ${r.note}`;
});
await check('images to pdf', async () => {
  const r = await runTool('jpg-to-pdf', [png, jpg], async () => { await page.selectOption('#fld-size', 'a4'); });
  const d = await pdf(r); assert(d.getPageCount() === 2, 'pages'); return '2 pages';
});
await check('pdf to jpg', async () => { const r = await runTool('pdf-to-jpg', [a]); assert(r.name.endsWith('.zip'), r.name); return r.name; });
await check('pdf to png single', async () => {
  const r = await runTool('pdf-to-jpg', [a], async () => { await seg('PNG'); await seg('Custom'); await page.fill('#fld-custom', '2'); });
  assert(r.bytes[0] === 0x89 && r.name.endsWith('.png'), r.name); return r.name;
});
await check('pdf to text', async () => {
  const r = await runTool('pdf-to-text', [a]); const t = r.bytes.toString(); assert(t.includes('Hello page 3'), t.slice(0, 80)); return r.note;
});
await check('grayscale', async () => { const r = await runTool('grayscale', [b]); await pdf(r); return 'ok'; });
await check('watermark', async () => { const r = await runTool('watermark', [a], async () => { await seg('Tiled'); }); await pdf(r); return 'ok'; });
await check('page numbers', async () => { const r = await runTool('page-numbers', [a], async () => { await page.selectOption('#fld-format', 'Page {n} of {total}'); }); await pdf(r); return 'ok'; });
await check('metadata', async () => {
  const r = await runTool('metadata', [a], async () => {
    await page.waitForFunction(() => document.querySelector('#fld-title')?.value === 'Test Title');
    await page.fill('#fld-title', 'New Title');
  });
  const d = await pdf(r); assert(d.getTitle() === 'New Title', d.getTitle()); assert(d.getAuthor() === 'Tester', 'author kept'); return 'title updated';
});
await check('metadata wipe', async () => {
  const r = await runTool('metadata', [a], async () => { await page.locator('#fld-wipe').check(); });
  const d = await pdf(r); assert(!d.getTitle(), 'title should be gone'); return 'wiped';
});
await check('crop', async () => {
  const r = await runTool('crop', [b]);
  const d = await pdf(r); const cb = d.getPage(0).getCropBox(); assert(Math.round(cb.width) === Math.round(595 - 2 * 10 * 72 / 25.4), JSON.stringify(cb)); return 'ok';
});
await check('flatten', async () => {
  const r = await runTool('flatten', [a]); const d = await pdf(r); assert(d.getForm().getFields().length === 0, 'fields remain'); return r.note;
});
let protectedPath;
await check('protect', async () => {
  const r = await runTool('protect', [b], async () => { await page.fill('#fld-pw', 'secret123'); await page.fill('#fld-pw2', 'secret123'); });
  protectedPath = r.path;
  const d = await PDFDocument.load(r.bytes, { ignoreEncryption: true }); assert(d.isEncrypted, 'not encrypted');
  let failed = false; try { await PDFDocument.load(r.bytes); } catch { failed = true; } assert(failed, 'opened without password');
  return 'encrypted';
});
await check('protect mismatch error', async () => {
  const r = await runTool('protect', [b], async () => { await page.fill('#fld-pw', 'secret123'); await page.fill('#fld-pw2', 'nope'); }, { expectError: true });
  assert(/match/.test(r.error), r.error); return r.error;
});
await check('locked file in other tool', async () => {
  const r = await runTool('rotate', [protectedPath], null, { expectError: true }); assert(/password-protected/i.test(r.error), r.error); return r.error;
});
await check('unlock wrong password', async () => {
  const r = await runTool('unlock', [protectedPath], async () => { await page.fill('#fld-pw', 'wrong'); }, { expectError: true }); assert(/not correct/.test(r.error), r.error); return r.error;
});
await check('unlock', async () => {
  const r = await runTool('unlock', [protectedPath], async () => { await page.fill('#fld-pw', 'secret123'); });
  const d = await PDFDocument.load(r.bytes); assert(!d.isEncrypted, 'still encrypted'); assert(d.getPageCount() === 3, 'pages'); return 'decrypted';
});
await check('sign', async () => {
  const r = await runTool('sign', [a], async () => {
    const pad = page.locator('.sign-pad');
    await pad.waitFor();
    const box = await pad.boundingBox();
    await page.mouse.move(box.x + 30, box.y + 100); await page.mouse.down();
    for (let i = 0; i < 20; i++) await page.mouse.move(box.x + 30 + i * 12, box.y + 100 + Math.sin(i) * 30);
    await page.mouse.up();
    await page.locator('.sign-canvas').waitFor();
    await page.locator('.sign-overlay').waitFor({ state: 'visible' });
  });
  await pdf(r); return 'signed';
});
await check('ocr', async () => {
  const scan = join(dir, 'scan.pdf');
  // Build an image-only PDF so OCR has real work to do.
  const r0 = await runTool('grayscale', [b]); writeFileSync(scan, r0.bytes);
  const r = await runTool('ocr', [scan], async () => { await seg('Custom'); await page.fill('#fld-custom', '1'); });
  await pdf(r); assert(/\d+ words/.test(r.note) && !/^0 /.test(r.note), r.note);
  return r.note;
});
await check('ocr text', async () => {
  const scan = join(dir, 'scan.pdf');
  const r = await runTool('ocr', [scan], async () => { await seg('Text file'); await seg('Custom'); await page.fill('#fld-custom', '2'); });
  const t = r.bytes.toString(); assert(/hello page 2/i.test(t), t.slice(0, 200)); return t.split('\n')[1];
});

// ----- Newer tools -----
await check('alternate', async () => {
  const r = await runTool('alternate', [a, b], async () => { await page.locator('#fld-reverse').check(); });
  const d = await pdf(r); assert(d.getPageCount() === 8, `pages ${d.getPageCount()}`); return r.note;
});
await check('split by text', async () => {
  const r = await runTool('split-text', [a], async () => { await page.fill('#fld-phrase', 'hello page 3'); });
  assert(r.name.endsWith('.zip'), r.name); const z = unzip(r.bytes); assert(Object.keys(z).length === 2, Object.keys(z).join()); return r.note;
});
await check('split by text no match', async () => {
  const r = await runTool('split-text', [a], async () => { await page.fill('#fld-phrase', 'zebra'); }, { expectError: true });
  assert(/not found/.test(r.error), r.error); return r.error;
});
await check('split by bookmarks', async () => {
  const r = await runTool('split-bookmarks', [outlined]);
  const z = unzip(r.bytes); const names = Object.keys(z);
  assert(names.length === 2 && names.some((n) => n.includes('Chapter 2')), names.join()); return names.join(', ');
});
await check('split in half (pages)', async () => {
  const r = await runTool('split-half', [b]);
  const d = await pdf(r); assert(d.getPageCount() === 6, `pages ${d.getPageCount()}`);
  assert(Math.round(d.getPage(0).getMediaBox().width) === 298, JSON.stringify(d.getPage(0).getMediaBox())); return r.note;
});
await check('split in half (file)', async () => {
  const r = await runTool('split-half', [a], async () => { await seg('The file'); });
  const z = unzip(r.bytes); assert(Object.keys(z).length === 2, 'files'); return Object.keys(z).join(', ');
});
await check('split by size', async () => {
  const big = join(dir, 'big3.pdf');
  const src = await runTool('jpg-to-pdf', [join(dir, 'big.png'), join(dir, 'big.png'), join(dir, 'big.png')]); writeFileSync(big, src.bytes);
  const mb = (src.bytes.length / 1024 / 1024 * 0.55).toFixed(2);
  const r = await runTool('split-size', [big], async () => { await page.fill('#fld-mb', mb); });
  const z = unzip(r.bytes); const parts = Object.values(z);
  assert(parts.length >= 2, `parts ${parts.length}`);
  assert(parts.every((p) => p.length <= Number(mb) * 1024 * 1024), 'part over limit'); return r.note;
});
await check('flip', async () => {
  const r = await runTool('flip', [a], async () => { await seg('Both'); });
  const d = await pdf(r); assert(d.getPageCount() === 5, 'pages'); assert(/Hello page 1/.test(await textOf(r.bytes)), 'text lost'); return 'ok';
});
await check('pages per sheet', async () => {
  const r = await runTool('n-up', [a], async () => { await seg('4'); });
  const d = await pdf(r); assert(d.getPageCount() === 2, `sheets ${d.getPageCount()}`); return r.note;
});
await check('pdfs to zip', async () => {
  const r = await runTool('pdf-to-zip', [a, b]); const z = unzip(r.bytes);
  assert(Object.keys(z).length === 2 && z['a.pdf'].length === readFileSync(a).length, Object.keys(z).join()); return r.note;
});
await check('pdf size report', async () => {
  const r = await runTool('pdf-size', [join(dir, 'big3.pdf')]);
  assert(/Images take up the most space/.test(r.note), r.note); assert(r.name.endsWith('.txt'), r.name); return r.note;
});
await check('fill form', async () => {
  const r = await runTool('fill-form', [a], async () => {
    const input = page.locator('.panel-host input.input').first(); await input.waitFor(); await input.fill('Ada Lovelace');
  });
  const d = await pdf(r); assert(d.getForm().getFields().length === 0, 'not flattened');
  assert(/Ada Lovelace/.test(await textOf(r.bytes)), 'answer missing'); return r.note;
});
await check('headers & footers', async () => {
  const r = await runTool('header-footer', [a], async () => { await page.fill('#fld-hl', 'Report {file}'); });
  const t = await textOf(r.bytes); assert(/Page 3 of 5/.test(t) && /Report a/.test(t), t.slice(0, 200)); return 'ok';
});
await check('bates numbering', async () => {
  const r = await runTool('bates', [a, b], async () => { await page.fill('#fld-prefix', 'ACME'); });
  assert(r.name.endsWith('.zip'), r.name); assert(r.note.includes('ACME000001') && r.note.includes('ACME000008'), r.note);
  const z = unzip(r.bytes); const second = Object.entries(z).find(([n]) => n.startsWith('b'))[1];
  assert(/ACME000006/.test(await textOf(second)), 'numbering did not continue'); return r.note;
});
await check('invert colours', async () => { const r = await runTool('invert', [b], async () => { await seg('Sepia'); }); const d = await pdf(r); assert(d.getPageCount() === 3, 'pages'); return 'ok'; });
await check('redact', async () => {
  const r = await runTool('redact', [pii], async () => { await page.fill('#fld-terms', 'Jane Doe'); });
  const t = await textOf(r.bytes); assert(!/Jane/.test(t), 'name still in text layer'); assert(/Clean page/.test(t), 'untouched page lost its text');
  const d = await pdf(r); assert(!d.getAuthor(), 'metadata kept'); return r.note;
});
await check('auto-redact pii', async () => {
  const r = await runTool('auto-redact', [pii]);
  const t = await textOf(r.bytes); assert(!/ABCPE1234F|2345 6789|example\.com/.test(t), 'PII still present'); assert(/Clean page/.test(t), 'clean page lost');
  assert(/4 items/.test(r.note), r.note); return r.note;
});
await check('privacy scan', async () => {
  const r = await runTool('privacy-scan', [pii]);
  assert(/Risk: High/.test(r.note), r.note); const t = r.bytes.toString(); assert(/Aadhaar/.test(t) && /Author: Jane Doe/.test(t) && !/ABCPE1234F/.test(t), t.slice(0, 300)); return r.note;
});
await check('redaction check (leaky)', async () => {
  const r = await runTool('redaction-check', [fakeRedacted]); assert(/Not safe/.test(r.note), r.note);
  assert(/SECRET NAME 12345/.test(r.bytes.toString()), 'hidden text not reported'); assert(!/Public line/.test(r.bytes.toString().split('\n').slice(2).join('\n')), 'visible text reported'); return r.note;
});
await check('redaction check (clean)', async () => { const r = await runTool('redaction-check', [b]); assert(/Looks safe/.test(r.note), r.note); return r.note; });
await check('fingerprint', async () => {
  const r = await runTool('fingerprint', [a]);
  const sha = createHash('sha256').update(readFileSync(a)).digest('hex'), md5 = createHash('md5').update(readFileSync(a)).digest('hex');
  const t = r.bytes.toString(); assert(t.includes(sha) && t.includes(md5), t.slice(0, 200)); return sha.slice(0, 16) + '…';
});
await check('fingerprint compare', async () => {
  const sha = createHash('sha1').update(readFileSync(b)).digest('hex');
  const r = await runTool('fingerprint', [a, b], async () => { await page.fill('#fld-expect', sha.toUpperCase()); });
  assert(/Match: .*b\.pdf/.test(r.note), r.note); return r.note;
});
await check('pdf to excel', async () => {
  const r = await runTool('pdf-to-excel', [tablePdf]); const z = unzip(r.bytes);
  const sheet = strFromU8(z['xl/worksheets/sheet1.xml']); assert(/Description/.test(sheet) && /<v>25000\.00<\/v>/.test(sheet), sheet.slice(0, 400)); return r.note;
});
await check('pdf to csv', async () => {
  const r = await runTool('pdf-to-excel', [tablePdf], async () => { await seg('CSV'); await page.locator('#fld-tablesOnly').check(); });
  const lines = r.bytes.toString().replace(/^﻿/, '').trim().split(/\r\n/); assert(lines[0] === 'Date,Description,Amount' && lines[3] === '03-03-2026,Rent,"25,000.00"', lines.join(' | ')); return `${lines.length} rows`;
});
await check('pdf to html', async () => {
  const r = await runTool('pdf-to-html', [b]); const t = r.bytes.toString(); assert(/<span class="t"[^>]*>Hello page 2/.test(t) && /data:image\/jpeg;base64/.test(t), t.slice(0, 200)); return `${Math.round(r.bytes.length / 1024)} KB`;
});
await check('pdf to html (text)', async () => {
  const r = await runTool('pdf-to-html', [b], async () => { await seg('Clean text'); }); const t = r.bytes.toString(); assert(/<p>Hello page 1 QUICK BROWN FOX<\/p>/.test(t), t.slice(0, 400)); return 'ok';
});
await check('pdf to epub', async () => {
  const r = await runTool('pdf-to-epub', [outlined]); const z = unzip(r.bytes); const names = Object.keys(z);
  assert(names[0] === 'mimetype' && strFromU8(z.mimetype) === 'application/epub+zip', names.join()); assert(/Chapter 2/.test(strFromU8(z['OEBPS/nav.xhtml'])), 'toc'); return r.note;
});
await check('pdf to tiff', async () => {
  const r = await runTool('pdf-to-tiff', [b], async () => { await seg('150 dpi'); await seg('Grayscale'); });
  const v = new DataView(r.bytes.buffer, r.bytes.byteOffset, r.bytes.byteLength);
  assert(v.getUint16(0, true) === 0x4949 && v.getUint16(2, true) === 42, 'header');
  let ifd = v.getUint32(4, true), pages = 0, first;
  while (ifd) {
    const n = v.getUint16(ifd, true); const tags = {};
    for (let i = 0; i < n; i++) { const o = ifd + 2 + i * 12; tags[v.getUint16(o, true)] = v.getUint16(o + 2, true) === 3 ? v.getUint16(o + 8, true) : v.getUint32(o + 8, true); }
    first ??= tags; pages++; ifd = v.getUint32(ifd + 2 + n * 12, true);
  }
  const raw = inflateSync(r.bytes.subarray(first[273] + 2, first[273] + first[279]));
  assert(pages === 3 && raw.length === first[256] * first[257], `pages ${pages}, raw ${raw.length} vs ${first[256]}x${first[257]}`); return `${pages} pages ${first[256]}×${first[257]}`;
});
await check('extract images', async () => {
  const src = await runTool('jpg-to-pdf', [png, jpg]); const both = join(dir, 'two-images.pdf'); writeFileSync(both, src.bytes);
  const r = await runTool('extract-images', [both]); const z = unzip(r.bytes); const imgs = Object.values(z);
  assert(imgs.length === 2 && imgs.every((x) => x[0] === 0x89), Object.keys(z).join()); return r.note;
});
await check('text to pdf', async () => {
  const r = await runTool('txt-to-pdf', [txt]); const t = await textOf(r.bytes); assert(/Shopping list/.test(t) && /milk/.test(t), t.slice(0, 100)); return r.note;
});
await check('text to pdf (hindi)', async () => {
  const r = await runTool('txt-to-pdf', [hindi]); const d = await pdf(r); assert(d.getPageCount() === 1 && /not selectable/.test(r.note), r.note); return r.note;
});
await check('markdown to pdf', async () => {
  const r = await runTool('md-to-pdf', [md]); const t = await textOf(r.bytes);
  assert(/Project Title/.test(t) && /Apples/.test(t) && /const x = 1;/.test(t) && !/\*\*/.test(t), t.slice(0, 300)); return r.note;
});
await check('csv to pdf', async () => {
  const r = await runTool('csv-to-pdf', [csv]); const d = await pdf(r); assert(d.getPageCount() >= 2, 'pages');
  const t = await textOf(r.bytes); const p2 = t.split('\n')[1]; assert(/Name/.test(p2) && /Pune, MH/.test(t), 'header not repeated'); return r.note;
});
await check('ebook to pdf', async () => {
  const r = await runTool('epub-to-pdf', [epub]); const t = await textOf(r.bytes);
  assert(/Test Book/.test(t) && /Chapter One/.test(t) && /bright/.test(t) && /Chapter Two/.test(t), t.slice(0, 300)); return r.note;
});
await check('thumbmark', async () => {
  const thumbImg = await page.evaluate(async () => {
    const c = document.createElement('canvas'); c.width = 900; c.height = 1200; const x = c.getContext('2d');
    x.fillStyle = '#f4f1ea'; x.fillRect(0, 0, 900, 1200); x.strokeStyle = '#2b2f6b'; x.lineWidth = 6;
    for (let r = 20; r < 260; r += 16) { x.beginPath(); x.ellipse(450, 600, r * 0.8, r * 1.1, 0, 0, 7); x.stroke(); }
    const blob = await new Promise((res) => c.toBlob(res, 'image/jpeg', 0.9)); return Array.from(new Uint8Array(await blob.arrayBuffer()));
  });
  const p = join(dir, 'thumb.jpg'); writeFileSync(p, Buffer.from(thumbImg));
  const r = await runTool('thumbmark', [p]); assert(r.bytes[0] === 0x89 && r.name.endsWith('.png'), r.name);
  const w = r.bytes.readUInt32BE(16), hgt = r.bytes.readUInt32BE(20); assert(w < 700 && hgt < 900 && w > 300, `${w}x${hgt}`); return `${w}×${hgt}`;
});

// ---------- Edit PDF ----------
const stagePt = async (x, y) => {
  const bb = await page.locator('.ed-svg').boundingBox();
  const vb = await page.evaluate(() => { const v = document.querySelector('.ed-svg').viewBox.baseVal; return { w: v.width, h: v.height }; });
  return { x: bb.x + (x / vb.w) * bb.width, y: bb.y + (y / vb.h) * bb.height };
};
const edTool = (name) => page.locator('.ed-tool', { hasText: name }).click();
const centerStage = () => page.evaluate(() => document.querySelector('.ed-stage').scrollIntoView({ block: 'center' }));
const dragPts = async (x1, y1, x2, y2, steps = 8) => {
  await centerStage();
  const p = await stagePt(x1, y1), q = await stagePt(x2, y2);
  await page.mouse.move(p.x, p.y); await page.mouse.down(); await page.mouse.move(q.x, q.y, { steps }); await page.mouse.up();
};
const editorReady = async () => {
  await page.locator('.ed-canvas').waitFor();
  await centerStage();
};
const textViaTool = async (path) => (await runTool('pdf-to-text', [path])).bytes.toString();

await check('edit pdf', async () => {
  const r = await runTool('edit-pdf', [b], async () => {
    await editorReady();
    // Rewrite the existing line "Hello page 1 QUICK BROWN FOX" (baseline at y = 842 - 600).
    await edTool('Edit text');
    await centerStage(); let p = await stagePt(120, 232); await page.mouse.click(p.x, p.y);
    const ta = page.locator('.ed-textarea');
    await ta.waitFor({ state: 'visible' });
    const found = await ta.inputValue();
    assert(found.includes('Hello page 1'), `picked up "${found}"`);
    await ta.fill('Changed by the editor');
    await edTool('Add text');
    await centerStage(); p = await stagePt(60, 420); await page.mouse.click(p.x, p.y);
    await ta.waitFor({ state: 'visible' });
    await ta.fill('Brand new note');
    await edTool('Box'); await dragPts(50, 450, 250, 520);
    await edTool('Highlight'); await dragPts(55, 205, 400, 245);
    await edTool('Arrow'); await dragPts(300, 600, 450, 700);
    await edTool('Circle'); await dragPts(300, 450, 420, 530);
    await edTool('Draw'); await dragPts(80, 650, 250, 760, 20);
    await page.setInputFiles('#ed-img', png);
    await page.locator('.ed-svg image').waitFor({ state: 'attached' });
    // Undo / redo round-trip keeps the image.
    await page.getByRole('button', { name: 'Undo' }).click();
    assert(await page.locator('.ed-svg image').count() === 0, 'undo did not remove image');
    await page.getByRole('button', { name: 'Redo' }).click();
    assert(await page.locator('.ed-svg image').count() === 1, 'redo did not restore image');
    // Add text on page 2 too.
    await page.getByRole('button', { name: 'Next page' }).click();
    await page.waitForFunction(() => document.querySelector('.ed-pagelabel').textContent.startsWith('2 /'));
    await editorReady();
    await edTool('Add text'); await centerStage(); p = await stagePt(60, 120); await page.mouse.click(p.x, p.y);
    await ta.waitFor({ state: 'visible' });
    await ta.fill('Second page words');
  });
  const d = await pdf(r); assert(d.getPageCount() === 3, 'pages');
  assert(/10 edits on 2 pages/.test(r.note), r.note);
  const t = await textViaTool(r.path);
  for (const w of ['Changed by the editor', 'Brand new note', 'Second page words']) assert(t.includes(w), `missing "${w}"`);
  writeFileSync(join(dir, 'edited.pdf'), r.bytes);
  return r.note;
});
await check('edit pdf rotated page', async () => {
  const r = await runTool('edit-pdf', [a], async () => {
    await editorReady();
    await page.getByRole('button', { name: 'Next page' }).click();
    await page.waitForFunction(() => document.querySelector('.ed-pagelabel').textContent.startsWith('2 /'));
    await editorReady();
    await edTool('Add text');
    const p = await stagePt(40, 60); await page.mouse.click(p.x, p.y);
    await page.locator('.ed-textarea').fill('Rotated note');
    await edTool('Box'); await dragPts(30, 30, 300, 100);
  });
  const t = await textViaTool(r.path); assert(t.includes('Rotated note'), 'text missing');
  writeFileSync(join(dir, 'edited-rotated.pdf'), r.bytes);
  return 'ok';
});
await check('edit pdf burn-in', async () => {
  const r = await runTool('edit-pdf', [b], async () => {
    await editorReady();
    await edTool('Whiteout'); await dragPts(40, 190, 590, 260);
    await page.locator('#fld-burnIn').check();
  });
  const t = await textViaTool(r.path);
  assert(!t.includes('Hello page 1') && t.includes('Hello page 2'), 'covered text still extractable');
  return 'covered text removed';
});
await check('edit pdf needs an edit', async () => {
  const r = await runTool('edit-pdf', [b], editorReady, { expectError: true });
  assert(/at least one edit/i.test(r.error), r.error); return r.error;
});

// ---------- Settings ----------
await check('settings theme + accent', async () => {
  await page.goto(`${base}#/settings`);
  await page.locator('[data-value="dark"]').click();
  await page.getByRole('radio', { name: 'Blue' }).click();
  await page.reload();
  const st = await page.evaluate(() => ({ theme: document.documentElement.dataset.theme, brand: document.documentElement.style.getPropertyValue('--brand'), bg: getComputedStyle(document.body).backgroundColor }));
  assert(st.theme === 'dark' && st.brand === '#2563eb' && st.bg === 'rgb(20, 20, 19)', JSON.stringify(st));
  await page.locator('[data-value="light"]').click();
  const t2 = await page.evaluate(() => document.documentElement.dataset.theme);
  assert(t2 === 'light', t2);
  await page.locator('[data-value="large"]').click();
  const fs = await page.evaluate(() => getComputedStyle(document.documentElement).fontSize);
  assert(fs === '18px', fs);
  return 'dark → light, blue accent, large text persisted';
});
await check('settings tool defaults', async () => {
  await page.goto(`${base}#/settings`);
  await page.selectOption('#set-defaultCompression', 'high');
  await page.goto(`${base}#/tool/compress`);
  await page.setInputFiles('#picker', [b]);
  const v = await page.inputValue('#fld-level');
  assert(v === 'high', v); return `compress defaults to ${v}`;
});
await check('recent tools', async () => {
  await page.goto(base);
  const names = await page.locator('.recent-chip').allTextContents();
  assert(names.length > 0 && names[0] === 'PDF to text', names.join(', ')); return names.slice(0, 3).join(', ');
});
await check('confirm before leaving', async () => {
  await page.goto(`${base}#/settings`);
  await page.locator('#set-confirmLeave').check();
  await page.goto(`${base}#/tool/rotate`);
  await page.setInputFiles('#picker', [b]);
  await page.locator('.bar a[href="#/"]').click();
  const dlg = page.getByRole('alertdialog');
  await dlg.waitFor();
  await dlg.getByRole('button', { name: 'Stay' }).click();
  assert((await page.evaluate(() => location.hash)) === '#/tool/rotate', 'left despite Stay');
  await page.locator('.bar a[href="#/"]').click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Leave' }).click();
  await page.locator('.home-header').waitFor();
  // Reset everything for any later checks.
  await page.goto(`${base}#/settings`);
  await page.getByRole('button', { name: 'Reset all settings' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Reset' }).click();
  const after = await page.evaluate(() => document.documentElement.style.fontSize);
  assert(after === '16px', after);
  await page.evaluate(() => localStorage.setItem('idp.settings.v1', '{"confirmLeave":false}'));
  return 'Stay keeps the work, Leave goes home';
});

// Home screen search
await check('home search', async () => {
  await page.goto(base); await page.fill('.search-input', 'password');
  const names = await page.locator('.tool-card').allInnerTexts(); const n = names.length;
  for (const want of ['Protect PDF', 'Unlock PDF', 'Change PDF Password', 'Password Generator']) assert(names.some((t) => t.includes(want)), `missing ${want} in ${n} results`);
  assert(n < 40, `search should narrow the list (found ${n})`);
  await page.fill('.search-input', 'zzqxv-nothing'); const none = await page.locator('.tool-card').count(); assert(none === 0, `nonsense query found ${none}`);
  return `${n} tools for "password", none for nonsense`;
});

await browser.close();
await new Promise((r) => server.httpServer.close(r));

for (const [s, n, m] of results) console.log(`${s === 'PASS' ? '✔' : '✘'} ${n.padEnd(28)} ${m}`);
const cspOrNet = errors.filter((e) => /Content Security Policy|net::ERR/i.test(e));
console.log(`\nBlocked external requests: ${blocked.length}${blocked.length ? '\n  ' + blocked.join('\n  ') : ''}`);
console.log(`Console/page errors: ${errors.length}${errors.length ? '\n  ' + [...new Set(errors)].slice(0, 15).join('\n  ') : ''}`);
const failed = results.filter((r) => r[0] === 'FAIL').length;
console.log(`\n${results.length - failed}/${results.length} passed`);
process.exit(failed || blocked.length || cspOrNet.length ? 1 : 0);
