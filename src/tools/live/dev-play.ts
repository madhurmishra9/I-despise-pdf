// Developer tools: playgrounds and code screenshots.
// User JavaScript never touches the app: it runs in a throwaway Web Worker (no
// DOM, no storage of ours, network blocked by the app's CSP). HTML and CSS
// render inside a shadow root after sanitising, so styles can't leak out.
import { h, icon } from '../../lib/dom';
import { sanitizeHtml } from '../../lib/sanitize';
import { I } from '../icons';
import type { Block, LiveTool, WidgetTool } from '../types';
import { renderBlock } from '../../screens/live';
import { fChk, fColor, fNum, fSel, fText, textTool } from './kit';

// ---------- running JavaScript ----------
const PRELUDE = `"use strict";
const __fmt = (v, d = 0) => {
  if (typeof v === 'string') return d ? JSON.stringify(v) : v;
  if (v instanceof Error) return (v.stack || String(v)).split('\\n').slice(0, 4).join('\\n');
  if (typeof v === 'function') return 'ƒ ' + (v.name || 'anonymous') + '()';
  if (typeof v === 'bigint') return v + 'n';
  if (typeof v === 'symbol' || v === undefined || v === null || typeof v !== 'object') return String(v);
  if (d > 3) return Array.isArray(v) ? '[…]' : '{…}';
  if (v instanceof Map) return 'Map(' + v.size + ') {' + [...v].map(([k, x]) => __fmt(k, d + 1) + ' => ' + __fmt(x, d + 1)).join(', ') + '}';
  if (v instanceof Set) return 'Set(' + v.size + ') {' + [...v].map((x) => __fmt(x, d + 1)).join(', ') + '}';
  if (v instanceof Date) return v.toISOString();
  if (Array.isArray(v)) return '[' + v.slice(0, 100).map((x) => __fmt(x, d + 1)).join(', ') + (v.length > 100 ? ', …' : '') + ']';
  try { return '{ ' + Object.entries(v).slice(0, 50).map(([k, x]) => k + ': ' + __fmt(x, d + 1)).join(', ') + ' }'; } catch { return String(v); }
};
const __send = (k, a) => postMessage({ k, t: a.map((x) => __fmt(x)).join(' ') });
const __timers = {};
for (const k of ['log', 'info', 'warn', 'error', 'debug']) console[k] = (...a) => __send(k, a);
console.table = (x) => __send('log', [x]);
console.time = (l = 'default') => { __timers[l] = performance.now(); };
console.timeEnd = (l = 'default') => __send('info', [l + ': ' + (performance.now() - (__timers[l] ?? performance.now())).toFixed(2) + ' ms']);
console.assert = (c, ...a) => { if (!c) __send('error', ['Assertion failed', ...a]); };
self.fetch = () => Promise.reject(new Error('The playground is offline: network requests are blocked'));
self.importScripts = () => { throw new Error('importScripts is not available in the playground'); };
addEventListener('unhandledrejection', (e) => __send('error', ['Uncaught (in promise)', e.reason]));
(async () => {
`;
const PRELUDE_LINES = PRELUDE.split('\n').length - 1;
const POSTLUDE = `
})().then((r) => { if (r !== undefined) __send('result', [r]); postMessage({ k: 'done' }); }, (e) => { __send('error', [e]); postMessage({ k: 'done' }); });`;

type LogLine = { k: string; t: string };
export function runJs(code: string, onLine: (l: LogLine) => void, timeoutMs = 5000): { stop: () => void; done: Promise<'done' | 'timeout' | 'stopped'> } {
  const url = URL.createObjectURL(new Blob([PRELUDE + code + POSTLUDE], { type: 'text/javascript' }));
  const w = new Worker(url);
  let finish: (v: 'done' | 'timeout' | 'stopped') => void = () => {};
  const done = new Promise<'done' | 'timeout' | 'stopped'>((r) => { finish = r; });
  let count = 0;
  const end = (why: 'done' | 'timeout' | 'stopped') => { clearTimeout(timer); w.terminate(); URL.revokeObjectURL(url); finish(why); };
  const timer = setTimeout(() => { onLine({ k: 'error', t: `Stopped after ${timeoutMs / 1000} s (an endless loop?)` }); end('timeout'); }, timeoutMs);
  w.onmessage = (e) => {
    if (e.data.k === 'done') return end('done');
    if (++count === 2000) onLine({ k: 'warn', t: 'Output limit reached; later lines are hidden' });
    if (count < 2000) onLine(e.data);
  };
  w.onerror = (e) => {
    e.preventDefault();
    const line = e.lineno ? e.lineno - PRELUDE_LINES : 0;
    onLine({ k: 'error', t: `${e.message}${line > 0 ? ` (line ${line})` : ''}` });
    end('done');
  };
  return { stop: () => end('stopped'), done };
}

function consoleView() {
  const el = h('pre', { class: 'console', id: 'console', 'aria-live': 'polite' });
  return {
    el,
    clear: () => el.replaceChildren(),
    add: (l: LogLine) => { el.append(h('div', { class: `cl ${l.k}` }, l.k === 'result' ? `← ${l.t}` : l.t)); el.scrollTop = el.scrollHeight; },
  };
}
function editor(id: string, label: string, value: string, rows = 8) {
  const ta = h('textarea', { class: 'input mono code-in', id, rows, spellcheck: false, autocapitalize: 'off', 'aria-label': label });
  ta.value = value;
  // Tab inserts two spaces instead of leaving the editor.
  ta.addEventListener('keydown', (e) => {
    if (e.key !== 'Tab' || e.shiftKey) return;
    e.preventDefault(); const s = ta.selectionStart, en = ta.selectionEnd;
    ta.value = ta.value.slice(0, s) + '  ' + ta.value.slice(en); ta.selectionStart = ta.selectionEnd = s + 2;
    ta.dispatchEvent(new Event('input'));
  });
  return { wrap: h('div', { class: 'field' }, h('label', { class: 'field-label', for: id }, label), ta), ta };
}
/** Render HTML + CSS isolated in a shadow root. */
function previewBox() {
  const host = h('div', { class: 'preview-host', id: 'preview' });
  const root = host.attachShadow({ mode: 'open' });
  return {
    el: host,
    render(html: string, css: string) {
      const style = document.createElement('style');
      style.textContent = `:host{all:initial;display:block;font-family:system-ui,sans-serif;color:#111;background:#fff}\n${css}`;
      const body = h('div', { class: 'pg-body' });
      body.append(sanitizeHtml(html));
      root.replaceChildren(style, body);
    },
  };
}

const DEMO_HTML = '<div class="card">\n  <h1>Hello, playground</h1>\n  <p>Edit the HTML, CSS and JavaScript.</p>\n  <button class="btn">A button</button>\n</div>';
const DEMO_CSS = '.card {\n  max-width: 320px;\n  margin: 16px auto;\n  padding: 20px;\n  border-radius: 12px;\n  background: linear-gradient(135deg, #fde68a, #fca5a5);\n  font-family: system-ui, sans-serif;\n}\n.btn {\n  padding: 8px 14px;\n  border: 0;\n  border-radius: 8px;\n  background: #111;\n  color: #fff;\n}';
const DEMO_JS = '// Runs in a sandboxed worker: console works, the page DOM does not.\nconst fib = (n) => (n < 2 ? n : fib(n - 1) + fib(n - 2));\nconsole.log("fib(20) =", fib(20));\nconsole.log([1, 2, 3].map((x) => x * x));\nreturn { ok: true };';

function playground(kind: 'full' | 'css' | 'js'): (host: HTMLElement) => () => void {
  return (host) => {
    const con = consoleView();
    const prev = previewBox();
    const ed = {
      html: kind !== 'js' ? editor('pg-html', 'HTML', DEMO_HTML) : null,
      css: kind !== 'js' ? editor('pg-css', 'CSS', DEMO_CSS) : null,
      js: kind !== 'css' ? editor('pg-js', 'JavaScript', kind === 'js' ? 'const words = "offline tools are the best tools".split(" ");\nconst counts = {};\nfor (const w of words) counts[w] = (counts[w] ?? 0) + 1;\nconsole.log(counts);\nconsole.time("loop");\nlet s = 0; for (let i = 0; i < 1e6; i++) s += i;\nconsole.timeEnd("loop");\nreturn s;' : DEMO_JS, kind === 'js' ? 12 : 8) : null,
    };
    let job: ReturnType<typeof runJs> | null = null;
    const status = h('span', { class: 'muted small', id: 'pg-status' });
    const run = () => {
      if (ed.html && ed.css) prev.render(ed.html.ta.value, ed.css.ta.value);
      if (!ed.js) return;
      job?.stop(); con.clear(); status.textContent = 'Running…';
      const j = runJs(ed.js.ta.value, con.add); job = j;
      j.done.then((why) => { if (job === j) status.textContent = why === 'done' ? 'Finished' : why === 'timeout' ? 'Timed out' : 'Stopped'; });
    };
    let t: ReturnType<typeof setTimeout> | undefined;
    const live = () => { if (ed.html && ed.css) { clearTimeout(t); t = setTimeout(() => prev.render(ed.html!.ta.value, ed.css!.ta.value), 150); } };
    ed.html?.ta.addEventListener('input', live); ed.css?.ta.addEventListener('input', live);
    const buttons = h('div', { class: 'row' },
      ed.js ? h('button', { class: 'btn primary', id: 'run', onclick: run }, icon(I.play, 18), 'Run') : null,
      ed.js ? h('button', { class: 'btn secondary', id: 'stop', onclick: () => { job?.stop(); } }, icon(I.stop, 18), 'Stop') : null,
      ed.js ? h('button', { class: 'btn ghost', onclick: () => { con.clear(); status.textContent = ''; } }, 'Clear console') : null, status);
    const save = h('button', { class: 'btn ghost', onclick: () => {
      const doc = `<!doctype html>\n<html>\n<head>\n<meta charset="utf-8">\n<style>\n${ed.css?.ta.value ?? ''}\n</style>\n</head>\n<body>\n${ed.html?.ta.value ?? ''}\n${ed.js ? `<script>\n${ed.js.ta.value.replace(/^\s*return\b.*$/gm, '')}\n</script>\n` : ''}</body>\n</html>\n`;
      saveArea.replaceChildren(renderBlock({ t: 'text', value: doc, label: 'Single HTML file', name: 'playground.html', mime: 'text/html', rows: 6 }, 'playground'));
    } }, icon(I.download, 18), 'Export as one HTML file');
    const saveArea = h('div');
    host.append(...[
      h('section', { class: 'card' }, ed.html?.wrap ?? null, ed.css?.wrap ?? null, ed.js?.wrap ?? null, buttons),
      ed.html ? h('section', { class: 'card' }, h('h2', { class: 'section-title' }, 'Preview'), prev.el) : null,
      ed.js ? h('section', { class: 'card' }, h('h2', { class: 'section-title' }, 'Console'), con.el) : null,
      kind !== 'js' ? h('section', { class: 'card' }, save, saveArea) : null].filter((x): x is HTMLElement => !!x));
    if (ed.html && ed.css) prev.render(ed.html.ta.value, ed.css.ta.value);
    return () => { job?.stop(); clearTimeout(t); };
  };
}

const playgroundTools: WidgetTool[] = [
  { kind: 'widget', section: 'dev', group: 'Code', id: 'html-css-js-playground', name: 'HTML / CSS / JS Playground', icon: I.code, keywords: 'playground codepen html css javascript sandbox',
    desc: 'Try HTML and CSS with a live preview, and run JavaScript with a console — all offline', note: 'JavaScript runs in an isolated worker: console output works, but it cannot change the preview’s DOM.', mount: playground('full') },
  { kind: 'widget', section: 'dev', group: 'Code', id: 'css-playground', name: 'CSS Playground', icon: I.palette, keywords: 'css playground live preview sandbox',
    desc: 'Write CSS against your own HTML and see the result instantly', mount: playground('css') },
  { kind: 'widget', section: 'dev', group: 'Code', id: 'javascript-playground', name: 'JavaScript Playground', icon: I.terminal, keywords: 'javascript js playground console repl run',
    desc: 'Run JavaScript and see console output, safely sandboxed and offline', note: 'Code runs in a worker that is stopped after 5 seconds. Use return to show a result.', mount: playground('js') },
];

// ---------- code to image ----------
const THEMES: Record<string, { bg: string; fg: string; dim: string; chrome: string; c: Record<string, string> }> = {
  dark: { bg: '#1e1e2e', fg: '#cdd6f4', dim: '#6c7086', chrome: '#313244', c: { keyword: '#cba6f7', built_in: '#f38ba8', type: '#f9e2af', literal: '#fab387', number: '#fab387', string: '#a6e3a1', regexp: '#f5c2e7', comment: '#6c7086', title: '#89b4fa', function: '#89b4fa', params: '#cdd6f4', attr: '#89dceb', attribute: '#89dceb', tag: '#f38ba8', name: '#f38ba8', property: '#89dceb', variable: '#f5e0dc', meta: '#f5c2e7', symbol: '#f2cdcd', selector: '#f9e2af', operator: '#94e2d5', punctuation: '#9399b2', section: '#89b4fa', bullet: '#fab387', addition: '#a6e3a1', deletion: '#f38ba8' } },
  light: { bg: '#ffffff', fg: '#24292f', dim: '#8c959f', chrome: '#eaeef2', c: { keyword: '#cf222e', built_in: '#8250df', type: '#953800', literal: '#0550ae', number: '#0550ae', string: '#0a3069', regexp: '#116329', comment: '#6e7781', title: '#8250df', function: '#8250df', params: '#24292f', attr: '#0550ae', attribute: '#0550ae', tag: '#116329', name: '#116329', property: '#0550ae', variable: '#953800', meta: '#8250df', symbol: '#0550ae', selector: '#116329', operator: '#cf222e', punctuation: '#57606a', section: '#0550ae', bullet: '#953800', addition: '#116329', deletion: '#82071e' } },
  mono: { bg: '#141413', fg: '#f4f3ee', dim: '#8a8984', chrome: '#2a2a28', c: { keyword: '#ffffff', string: '#d6d4cc', comment: '#7d7c77', number: '#f4f3ee' } },
};
const LANGS: [string, string][] = [['auto', 'Detect'], ['javascript', 'JavaScript'], ['typescript', 'TypeScript'], ['python', 'Python'], ['json', 'JSON'], ['xml', 'HTML / XML'], ['css', 'CSS'], ['bash', 'Shell'], ['sql', 'SQL'], ['java', 'Java'], ['kotlin', 'Kotlin'], ['swift', 'Swift'], ['go', 'Go'], ['rust', 'Rust'], ['cpp', 'C / C++'], ['csharp', 'C#'], ['php', 'PHP'], ['ruby', 'Ruby'], ['yaml', 'YAML'], ['markdown', 'Markdown'], ['plaintext', 'Plain text']];

type Run = { text: string; color: string; bold?: boolean; italic?: boolean };
async function tokenize(code: string, lang: string, theme: (typeof THEMES)[string]) {
  const { default: hljs } = await import('highlight.js/lib/common');
  const res = lang === 'plaintext' ? { value: code.replace(/&/g, '&amp;').replace(/</g, '&lt;'), language: 'plaintext' } : lang === 'auto' ? hljs.highlightAuto(code) : hljs.highlight(code, { language: lang, ignoreIllegals: true });
  const doc = new DOMParser().parseFromString(`<pre>${res.value}</pre>`, 'text/html');
  const linesOut: Run[][] = [[]];
  const walk = (n: Node, color: string, italic: boolean) => {
    if (n.nodeType === 3) {
      const parts = (n.textContent ?? '').split('\n');
      parts.forEach((p, i) => { if (i) linesOut.push([]); if (p) linesOut[linesOut.length - 1].push({ text: p.replace(/\t/g, '  '), color, italic }); });
      return;
    }
    if (n.nodeType !== 1) return;
    const cls = [...(n as Element).classList].map((c) => c.replace(/^hljs-/, '').split('_')[0]);
    const key = cls.find((c) => theme.c[c]) ?? cls.map((c) => c.split('.')[0]).find((c) => theme.c[c]);
    for (const c of n.childNodes) walk(c, key ? theme.c[key] : color, italic || cls.includes('comment'));
  };
  for (const c of doc.body.firstChild!.childNodes) walk(c, theme.fg, false);
  return { lines: linesOut, language: res.language ?? lang };
}

const EXT: Record<string, string> = { js: 'javascript', mjs: 'javascript', jsx: 'javascript', ts: 'typescript', tsx: 'typescript', py: 'python', json: 'json', html: 'xml', xml: 'xml', svg: 'xml', css: 'css', sh: 'bash', bash: 'bash', sql: 'sql', java: 'java', kt: 'kotlin', swift: 'swift', go: 'go', rs: 'rust', c: 'cpp', h: 'cpp', cpp: 'cpp', cs: 'csharp', php: 'php', rb: 'ruby', yml: 'yaml', yaml: 'yaml', md: 'markdown' };
export async function codeImage(code: string, o: Record<string, any>) {
  const theme = THEMES[o.theme] ?? THEMES.dark;
  // With "Detect", a file name in the title (greet.ts) is a better hint than guessing.
  const lang = o.lang === 'auto' ? EXT[String(o.title ?? '').split('.').pop()!.toLowerCase()] ?? 'auto' : o.lang;
  const { lines: ls, language } = await tokenize(code.replace(/\s+$/, ''), lang, theme);
  const scale = 2, fs = Math.max(8, Math.min(40, o.size | 0 || 15)), lh = Math.round(fs * 1.55), pad = Math.max(0, o.pad | 0), inner = 20;
  const font = (b = false, i = false) => `${i ? 'italic ' : ''}${b ? '600 ' : ''}${fs}px ui-monospace, "SF Mono", Menlo, Consolas, "Liberation Mono", monospace`;
  const meas = document.createElement('canvas').getContext('2d')!; meas.font = font();
  const gutter = o.numbers ? meas.measureText(String(ls.length)).width + 18 : 0;
  const widest = Math.max(200, ...ls.map((l) => l.reduce((w, r) => w + meas.measureText(r.text).width, 0)));
  const bar = o.chrome ? 36 : 0;
  const cw = Math.ceil(gutter + widest + inner * 2), ch = Math.ceil(bar + ls.length * lh + inner * 2 - (lh - fs) / 2);
  const W = cw + pad * 2, H = ch + pad * 2;
  if (W * H * scale * scale > 64e6) throw new Error('That code is too long to fit in one image');
  const cv = document.createElement('canvas'); cv.width = W * scale; cv.height = H * scale;
  const g = cv.getContext('2d')!; g.scale(scale, scale);
  if (pad) { const gr = g.createLinearGradient(0, 0, W, H); gr.addColorStop(0, o.bg1); gr.addColorStop(1, o.bg2); g.fillStyle = gr; g.fillRect(0, 0, W, H); }
  const r = pad ? 12 : 0;
  if (pad) { g.save(); g.shadowColor = 'rgba(0,0,0,.35)'; g.shadowBlur = 30; g.shadowOffsetY = 10; }
  g.fillStyle = theme.bg; g.beginPath(); g.roundRect(pad, pad, cw, ch, r); g.fill();
  if (pad) g.restore();
  if (bar) {
    ['#ff5f57', '#febc2e', '#28c840'].forEach((c, i) => { g.fillStyle = c; g.beginPath(); g.arc(pad + 20 + i * 20, pad + 18, 6, 0, Math.PI * 2); g.fill(); });
    if (o.title) { g.fillStyle = theme.dim; g.font = `500 ${Math.round(fs * 0.85)}px system-ui, sans-serif`; g.textAlign = 'center'; g.fillText(o.title, pad + cw / 2, pad + 23); g.textAlign = 'left'; }
  }
  g.textBaseline = 'alphabetic';
  ls.forEach((l, i) => {
    const y = pad + bar + inner + i * lh + fs;
    let x = pad + inner;
    if (o.numbers) { g.font = font(); g.fillStyle = theme.dim; g.textAlign = 'right'; g.fillText(String(i + 1), x + gutter - 18, y); g.textAlign = 'left'; x += gutter; }
    for (const run of l) { g.font = font(run.bold, run.italic); g.fillStyle = run.color; g.fillText(run.text, x, y); x += g.measureText(run.text).width; }
  });
  const blob = await new Promise<Blob>((res, rej) => cv.toBlob((b) => (b ? res(b) : rej(new Error('Could not make the image'))), 'image/png'));
  return { blob, width: cv.width, height: cv.height, language };
}

const codeToImage: LiveTool = textTool('dev', {
  id: 'code-to-image', name: 'Code to Image', desc: 'Turn a code snippet into a crisp, syntax-highlighted PNG for slides and posts', icon: I.camera, group: 'Code', keywords: 'code screenshot image carbon snippet png share',
  sample: 'function greet(name: string) {\n  // Say hello\n  return `Hello, ${name}!`;\n}\n\nconsole.log(greet("world"));', mono: true, rows: 10, label: 'Code',
  fields: [fSel('lang', 'Language', LANGS), fSel('theme', 'Theme', [['dark', 'Dark'], ['light', 'Light'], ['mono', 'Mono']]), fNum('size', 'Font size', 15, { min: 8, max: 40 }), fNum('pad', 'Background padding', 48, { min: 0, max: 200, help: '0 = no background' }),
    fColor('bg1', 'Background from', '#f97316'), fColor('bg2', 'Background to', '#db2777'), fChk('chrome', 'Window buttons', true), fText('title', 'Window title', 'greet.ts'), fChk('numbers', 'Line numbers', true)],
  fn: async (s, o): Promise<Block[]> => {
    if (!s.trim()) return [];
    const img = await codeImage(s, o);
    return [{ t: 'image', blob: img.blob, name: 'code.png', width: img.width, height: img.height, label: `Highlighted as ${img.language}` }];
  },
});

export const DEV_PLAY: (LiveTool | WidgetTool)[] = [...playgroundTools, codeToImage];
