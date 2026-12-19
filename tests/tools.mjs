// Per-tool functional test: opens every live and widget tool in Chromium
// against the production build (all non-local network blocked), feeds it the
// inputs from tests/specs/*.mjs and checks its real output.
//
//   node tests/tools.mjs              # every tool
//   node tests/tools.mjs word-counter # only tools whose id contains this
//
// A tool with no spec fails the run, so nothing ships untested.
import { createRequire } from 'node:module';
import { readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { preview } from 'vite';
import { fixtures } from './specs/_fixtures.mjs';

const { chromium } = createRequire(import.meta.url)('playwright');
const here = dirname(fileURLToPath(import.meta.url));
const filter = process.argv[2] ?? '';

const SPECS = {};
for (const f of readdirSync(join(here, 'specs')).filter((n) => n.endsWith('.mjs') && !n.startsWith('_')).sort()) {
  const mod = await import(pathToFileURL(join(here, 'specs', f)).href);
  for (const [id, spec] of Object.entries(mod.default)) {
    if (SPECS[id]) throw new Error(`Duplicate spec for ${id}`);
    SPECS[id] = spec;
  }
}
const fx = await fixtures();

const server = await preview({ preview: { port: 4181, strictPort: true }, logLevel: 'silent' });
const base = 'http://localhost:4181/';
// Fake camera, microphone and screen, so the recorders can be tested without hardware or prompts.
const browser = await chromium.launch({ args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--auto-accept-this-tab-capture', '--autoplay-policy=no-user-gesture-required'] });
const ctx = await browser.newContext({ acceptDownloads: true, viewport: { width: 420, height: 900 }, deviceScaleFactor: 1, permissions: ['clipboard-read', 'clipboard-write', 'camera', 'microphone'] });
const blocked = new Set();
await ctx.route('**/*', (route) => {
  const u = new URL(route.request().url());
  if (u.hostname === 'localhost' || u.protocol === 'data:' || u.protocol === 'blob:') return route.continue();
  blocked.add(u.href); return route.abort();
});
await ctx.addInitScript(() => {
  window.__idpTest = true;
  if (!localStorage.getItem('idp.settings.v1')) localStorage.setItem('idp.settings.v1', '{"confirmLeave":false}');
});
const page = await ctx.newPage();
const pageErrors = [];
page.on('pageerror', (e) => pageErrors.push(String(e)));
// "Executing inline event handler violates…" is the CSP doing its job while the
// sanitizer parses hostile test input in an inert document; specs check nothing ran.
page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource|Executing inline event handler violates/.test(m.text())) pageErrors.push(m.text()); });

await page.goto(base + '#/');
const tools = (await page.evaluate(() => window.__idpTools)).filter((t) => t.kind !== 'file');

class Fail extends Error {}
const assert = (c, msg) => { if (!c) throw new Fail(msg); };

/** Wait for the output to settle on a generation newer than `after`. */
async function settled(after, timeout = 30000) {
  await page.waitForFunction((g) => {
    const o = document.querySelector('#out');
    return o && o.dataset.state !== 'busy' && +o.dataset.gen > g;
  }, after, { timeout });
}
const gen = () => page.evaluate(() => +(document.querySelector('#out')?.dataset.gen ?? 0));

/** Everything the last run produced, in a form Node can check. */
async function snapshot() {
  const raw = await page.evaluate(async () => {
    const o = document.querySelector('#out');
    const els = [...(o?.children ?? [])];
    const b64 = (u8) => { let s = ''; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode(...u8.subarray(i, i + 0x8000)); return btoa(s); };
    const blocks = [];
    for (const [i, b] of (window.__idpLast ?? []).entries()) {
      const el = els[i];
      if (b.t === 'text') blocks.push({ t: 'text', value: b.value, label: b.label, name: b.name });
      else if (b.t === 'stats') blocks.push({ t: 'stats', items: Object.fromEntries(b.items.map(([k, v]) => [k, String(v)])), label: b.label });
      else if (b.t === 'table') blocks.push({ t: 'table', head: b.head, rows: b.rows.map((r) => r.map(String)), label: b.label });
      else if (b.t === 'image') {
        let w = 0, hh = 0, px = null;
        try {
          const bm = await createImageBitmap(b.blob); w = bm.width; hh = bm.height;
          const c = new OffscreenCanvas(w, hh); const g = c.getContext('2d'); g.drawImage(bm, 0, 0);
          const pick = (x, y) => [...g.getImageData(Math.min(w - 1, x), Math.min(hh - 1, y), 1, 1).data];
          px = { tl: pick(0, 0), c: pick(w >> 1, hh >> 1), br: pick(w - 1, hh - 1) };
        } catch {}
        blocks.push({ t: 'image', name: b.name, type: b.blob.type, size: b.blob.size, w, h: hh, px, label: b.label, b64: b.blob.size < 4e6 ? b64(new Uint8Array(await b.blob.arrayBuffer())) : null });
      } else if (b.t === 'media') blocks.push({ t: 'media', kind: b.kind, name: b.name, type: b.blob.type, size: b.blob.size, label: b.label, b64: b.blob.size < 3e7 ? b64(new Uint8Array(await b.blob.arrayBuffer())) : null });
      else if (b.t === 'file') blocks.push({ t: 'file', name: b.output.name, mime: b.output.mime, size: b.output.bytes.length, b64: b.output.bytes.length < 8e6 ? b64(b.output.bytes) : null, label: b.label });
      else if (b.t === 'node') blocks.push({ t: 'node', text: el?.textContent ?? '', html: el?.innerHTML ?? '', label: b.label });
      else if (b.t === 'html') blocks.push({ t: 'html', text: el?.querySelector('.out-html')?.textContent ?? '', html: el?.querySelector('.out-html')?.innerHTML ?? '', label: b.label });
      else if (b.t === 'note') blocks.push({ t: 'note', kind: b.kind, text: b.text });
    }
    return { state: o?.dataset.state, blocks };
  });
  return result(raw);
}

function result(raw) {
  const of = (t) => raw.blocks.filter((b) => b.t === t);
  const at = (t, i) => { const l = of(t); assert(l.length > i, `expected a ${t} output #${i}, got: ${raw.blocks.map((b) => b.t).join(', ') || 'nothing'}${of('note').map((n) => ` [${n.kind}: ${n.text}]`).join('')}`); return l[i]; };
  return {
    ...raw,
    of,
    text: (i = 0) => at('text', i).value,
    texts: () => of('text').map((b) => b.value),
    textBy: (label) => { const b = of('text').find((x) => x.label === label); assert(b, `no text output labelled ${label}`); return b.value; },
    stat: (k) => { for (const s of of('stats')) if (k in s.items) return s.items[k]; throw new Fail(`no stat “${k}” (have ${of('stats').flatMap((s) => Object.keys(s.items)).join(', ')})`); },
    table: (i = 0) => at('table', i),
    image: (i = 0) => at('image', i),
    media: (i = 0) => { const m = at('media', i); return { ...m, bytes: m.b64 ? Buffer.from(m.b64, 'base64') : null }; },
    file: (i = 0) => { const f = at('file', i); return { ...f, bytes: f.b64 ? Buffer.from(f.b64, 'base64') : null }; },
    html: (i = 0) => at('html', i),
    node: (i = 0) => at('node', i),
    note: (i = 0) => at('note', i),
    all: () => raw.blocks.map((b) => b.value ?? b.text ?? JSON.stringify(b.items ?? b.rows ?? '')).join('\n'),
  };
}

/** Set one option the way a person would. */
async function setOpt(key, value) {
  const sel = `#fld-${key}`;
  await page.waitForSelector(sel, { state: 'attached', timeout: 5000 }).catch(() => { throw new Fail(`no option field “${key}”`); });
  const info = await page.$eval(sel, (el) => ({ tag: el.tagName, type: el.getAttribute('type'), cls: el.className }));
  if (info.cls.includes('segmented')) await page.click(`${sel} button[data-value="${value}"]`);
  else if (info.tag === 'SELECT') await page.selectOption(sel, String(value));
  else if (info.type === 'checkbox') await page.setChecked(sel, !!value);
  else if (info.type === 'range' || info.type === 'color') await page.$eval(sel, (el, v) => { el.value = v; el.dispatchEvent(new Event('input', { bubbles: true })); }, String(value));
  else await page.fill(sel, String(value));
}

/** Context handed to specs that need to drive the page themselves. */
const api = {
  page, assert, fx, snapshot, setOpt, settled, gen,
  async setText(v, which = 1) { await page.fill(which === 1 ? '#in-text' : '#in-text2', v); },
  async files(list) { await page.setInputFiles('#picker', list.map((f) => (typeof f === 'string' ? fx[f] ?? f : f))); },
  async run() { const g = await gen(); await page.click('#run'); await settled(g); return snapshot(); },
  async waitOut() { const g = await gen(); await settled(g - 1); return snapshot(); },
};

async function exercise(tool, spec) {
  await page.goto(base + '#/');
  await page.goto(base + `#/tool/${tool.id}`);
  await page.waitForSelector('.bar-title');
  const title = await page.textContent('.bar-title');
  assert(title === tool.name, `title is “${title}”`);
  if (tool.kind === 'widget') {
    assert(spec.widget, 'widget spec needs widget()');
    return (await spec.widget(api)) ?? 'ok';
  }
  const steps = Array.isArray(spec) ? spec : [spec];
  let msg = 'ok';
  for (const [n, step] of steps.entries()) {
    try { msg = (await runStep(step)) ?? msg; } catch (e) { if (steps.length > 1) e.message = `step ${n + 1}: ${e.message}`; throw e; }
  }
  return msg;
}

async function runStep(step) {
  {
    const g0 = await gen();
    if (step.opts) for (const [k, v] of Object.entries(step.opts)) await setOpt(k, v);
    if (step.sample) {
      const chips = await page.$$('.in-tools .chip:text-is("Sample")');
      assert(chips.length, 'no Sample button');
      for (const c of chips) await c.click();
    }
    if (step.text !== undefined) await page.fill('#in-text', step.text);
    if (step.text2 !== undefined) await page.fill('#in-text2', step.text2);
    if (step.files) await api.files(step.files);
    if (step.before) await step.before(api);
    const hasRun = await page.$('#run');
    if (hasRun && step.click !== false) await page.click('#run');
    const want = step.state ?? (step.idle ? 'idle' : null);
    // A step that changes nothing checks the result the tool shows on open.
    const acted = step.opts || step.sample || step.text !== undefined || step.text2 !== undefined || step.files || step.before || (hasRun && step.click !== false);
    await settled(acted ? g0 : 0, step.timeout ?? 30000);
    // Let a debounced recompute triggered by the last input win.
    await page.waitForTimeout(220);
    await page.waitForFunction(() => document.querySelector('#out')?.dataset.state !== 'busy', null, { timeout: step.timeout ?? 30000 });
    const r = await snapshot();
    if (want) assert(r.state === want, `state ${r.state}, wanted ${want}`);
    else if (!step.error) assert(r.state === 'ready', `state ${r.state}: ${r.of('note').map((n) => n.text).join(' | ')}`);
    if (step.error) { assert(r.state === 'error', `expected an error, got ${r.state}`); if (step.error instanceof RegExp) assert(step.error.test(r.note().text), `error “${r.note().text}”`); }
    if (step.check) { const m = await step.check(r, api); if (typeof m === 'string') return m; }
  }
  return null;
}

const selected = tools.filter((t) => (filter.startsWith('section:') ? t.section === filter.slice(8) : t.id.includes(filter)));
let pass = 0; const failures = [];
const t0 = Date.now();
for (const tool of selected) {
  const spec = SPECS[tool.id];
  const started = Date.now();
  const errBefore = pageErrors.length;
  try {
    assert(spec, 'NO SPEC — every tool must be tested');
    const m = await exercise(tool, spec);
    assert(pageErrors.length === errBefore, `page error: ${pageErrors.slice(errBefore).join(' | ')}`);
    pass++;
    console.log(`  ✓ ${tool.section.padEnd(8)} ${tool.id.padEnd(32)} ${String(Date.now() - started).padStart(5)}ms  ${String(m).slice(0, 90)}`);
  } catch (e) {
    failures.push([tool.id, e]);
    console.log(`  ✗ ${tool.section.padEnd(8)} ${tool.id.padEnd(32)} ${e instanceof Fail ? e.message : e.stack}`);
  }
}
const stale = Object.keys(SPECS).filter((id) => !tools.some((t) => t.id === id));
if (!filter && stale.length) failures.push(['(specs)', new Fail(`specs for tools that don't exist: ${stale.join(', ')}`)]);
if (blocked.size) failures.push(['(network)', new Fail(`blocked requests: ${[...blocked].join(', ')}`)]);

console.log(`\n${pass}/${selected.length} tools passed in ${((Date.now() - t0) / 1000).toFixed(1)}s`);
for (const [id, e] of failures) console.log(`FAIL ${id}: ${e.message}`);
await browser.close();
await server.close();
process.exit(failures.length ? 1 : 0);
