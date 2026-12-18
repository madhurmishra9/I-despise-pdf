// Smoke test of the Electron desktop app: boots it, checks isolation and the
// offline guarantee, and runs a few tools end-to-end.
import { createRequire } from 'node:module';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
const require = createRequire(import.meta.url);
const { _electron: electron } = require('playwright');
const { PDFDocument, StandardFonts } = require('@cantoo/pdf-lib');

const root = dirname(dirname(fileURLToPath(import.meta.url)));
// Private (0700), randomly named directory: see tests/e2e.mjs.
const dir = mkdtempSync(join(tmpdir(), 'local-toolbox-desktop-'));
process.on('exit', () => { if (!process.env.KEEP_TEST_FILES) rmSync(dir, { recursive: true, force: true }); });
const doc = await PDFDocument.create(); const font = await doc.embedFont(StandardFonts.Helvetica);
for (let i = 1; i <= 3; i++) doc.addPage([595, 842]).drawText(`Desktop page ${i} HELLO WORLD`, { x: 60, y: 600, size: 30, font });
const pdf = join(dir, 'd.pdf'); writeFileSync(pdf, await doc.save());

const executablePath = createRequire(join(root, 'desktop', 'package.json'))('electron');
// A cold Electron start on a busy CI runner can miss Playwright's default
// 30 s launch timeout, so allow longer and retry before giving up.
let app, win;
for (let attempt = 1; ; attempt++) {
  try {
    app = await electron.launch({ executablePath, cwd: join(root, 'desktop'), args: ['.', '--no-sandbox'], env: { ...process.env }, timeout: 90_000 });
    win = await app.firstWindow({ timeout: 60_000 });
    break;
  } catch (e) {
    await app?.close().catch(() => {}); app = undefined;
    if (attempt >= 3) throw e;
    console.log(`Electron did not start (attempt ${attempt}): ${String(e.message || e).split('\n')[0]}; retrying`);
  }
}
const errors = [];
win.on('pageerror', (e) => errors.push(String(e)));
const results = [];
const check = async (name, fn) => { try { results.push(['✔', name, (await fn()) ?? '']); } catch (e) { results.push(['✘', name, String(e.message || e).slice(0, 200)]); } };
const assert = (c, m) => { if (!c) throw new Error(m); };

await win.waitForSelector('.tool-card');
await check('loads from app:// origin', async () => { const u = win.url(); assert(u.startsWith('app://local-toolbox/'), u); return u; });
// The smoke test hops between tools with files loaded; skip the leave confirmation.
await win.evaluate(() => localStorage.setItem('idp.settings.v1', '{"confirmLeave":false}'));
await win.reload();
await win.locator('.home-header').waitFor();
await check('no Node.js in page', async () => { const t = await win.evaluate(() => typeof require + '/' + typeof process); assert(t === 'undefined/undefined', t); return t; });
await check('desktop bridge present', async () => { const t = await win.evaluate(() => Object.keys(window.desktop || {}).join(',')); assert(t.includes('saveFile'), t); return t; });
await check('internet blocked', async () => {
  const r = await win.evaluate(async () => { try { await fetch('https://example.com/'); return 'reached'; } catch (e) { return 'blocked'; } });
  assert(r === 'blocked', r); return r;
});
await check('only camera / microphone permissions allowed', async () => {
  const r = await win.evaluate(async () => {
    const q = async (name) => { try { return (await navigator.permissions.query({ name })).state; } catch { return 'unsupported'; } };
    const geo = await new Promise((res) => navigator.geolocation.getCurrentPosition(() => res('granted'), (e) => res(e.code === 1 ? 'denied' : `error ${e.code}`), { timeout: 3000 }));
    return { camera: await q('camera'), microphone: await q('microphone'), notifications: Notification.permission === 'granted' ? 'granted' : await q('notifications'), geolocation: geo };
  });
  assert(r.geolocation === 'denied', `geolocation ${r.geolocation}`); assert(r.notifications !== 'granted', `notifications ${r.notifications}`);
  assert(r.camera !== 'denied' && r.microphone !== 'denied', `camera ${r.camera}, microphone ${r.microphone}`);
  return JSON.stringify(r);
});
await check('navigation away blocked', async () => {
  await win.evaluate(() => { location.href = 'https://example.com/'; }); await win.waitForTimeout(800);
  assert(win.url().startsWith('app://'), win.url()); return 'stayed on app://';
});
async function run(id, setup) {
  await win.evaluate((id) => { location.hash = `#/tool/${id}`; }, id);
  await win.waitForSelector('#picker', { state: 'attached' });
  await win.setInputFiles('#picker', [pdf]);
  if (setup) await setup();
  await win.waitForFunction(() => !document.querySelector('.action-bar .btn').disabled, null, { timeout: 30000 });
  await win.click('.action-bar .btn');
  await win.waitForSelector('.result', { timeout: 120000 });
  return (await win.locator('.result .file-name').first().textContent());
}
await check('rotate', () => run('rotate'));
await check('compress', () => run('compress'));
await check('organize (thumbnails via pdf.js worker)', () => run('organize', () => win.waitForSelector('.thumb-canvas')));
await check('OCR (tesseract worker + wasm)', async () => {
  const name = await run('ocr', async () => { await win.locator('.segmented button', { hasText: 'Text file' }).click(); });
  const note = await win.locator('.result').textContent(); return name;
});
await check('save button is native dialog', async () => { const t = await win.locator('.result-actions .btn').first().textContent(); assert(/Save as/.test(t), t); return t; });
await win.screenshot({ path: join(dir, 'desktop.png') });
await app.close();
for (const r of results) console.log(r.join(' '));
console.log('page errors:', errors.length ? errors : 'none');
process.exit(results.some((r) => r[0] === '✘') || errors.length ? 1 : 0);
