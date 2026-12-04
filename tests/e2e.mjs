// End-to-end test: runs every tool in Chromium against the production build,
// with all non-local network blocked, and validates each output file.
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');
import { PDFDocument, StandardFonts, degrees, rgb } from '@cantoo/pdf-lib';
import { preview } from 'vite';
import { mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

const dir = join(tmpdir(), 'i-despise-pdf-e2e');
mkdirSync(dir, { recursive: true });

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

// Home screen search
await check('home search', async () => {
  await page.goto(base); await page.fill('.search-input', 'password');
  const n = await page.locator('.tool-card').count(); assert(n === 2, `found ${n}`); return `${n} tools`;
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
