import { h } from '../../lib/dom';
import { I } from '../icons';
import type { Block, LiveTool } from '../types';
import { fChk, fNum, fSel, fSeg, fText, fail, lines, note, num, out, pairTool, stats, table, textTool } from './kit';

const T = (d: Parameters<typeof textTool>[1]) => textTool('text', d);
const SAMPLE = `The quick brown fox jumps over the lazy dog. The dog didn't mind.

Contact us at hello@example.com or visit https://example.com/docs?ref=app — follow @offlinetools and #offline tips.
Call +1 (555) 123-4567 before 5 pm. Prices start at 19.99 and rise 12% yearly.`;
const LIST = `banana\nApple\ncherry\napple\n\nbanana\nDate\n  fig  `;

// ---------- words & counting ----------
const wordList = (s: string) => s.match(/[\p{L}\p{N}][\p{L}\p{N}'’_-]*/gu) ?? [];
const sentences = (s: string) => s.replace(/([.!?…])\s+/g, '$1\u0000').split(/\u0000|\n{2,}/).map((x) => x.trim()).filter((x) => /[\p{L}\p{N}]/u.test(x));
const paragraphs = (s: string) => s.split(/\n\s*\n/).map((x) => x.trim()).filter(Boolean);
const STOP = new Set('a an the and or but if then of to in on at by for with from as is are was were be been being it its this that these those i you he she we they me him her us them my your his our their not no do does did so than too very can will just into over about up out what which who whom'.split(' '));
const readMins = (words: number, wpm: number) => words / wpm;
const mmss = (min: number) => { const s = Math.round(min * 60); return s < 60 ? `${s} sec` : `${Math.floor(s / 60)} min ${s % 60 ? `${s % 60} sec` : ''}`.trim(); };

function counts(s: string): [string, number | string][] {
  const words = wordList(s).length;
  return [
    ['Words', words], ['Characters', [...s].length], ['Without spaces', [...s.replace(/\s/g, '')].length],
    ['Sentences', sentences(s).length], ['Paragraphs', paragraphs(s).length], ['Lines', s ? lines(s).length : 0],
    ['Reading time', mmss(readMins(words, 238))], ['Speaking time', mmss(readMins(words, 150))],
  ];
}

function topWords(s: string, skipStop: boolean, n = 20) {
  const m = new Map<string, number>();
  for (const w of wordList(s.toLowerCase())) { if (skipStop && STOP.has(w)) continue; m.set(w, (m.get(w) ?? 0) + 1); }
  return [...m].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, n);
}

// ---------- case helpers ----------
/** Split identifiers and phrases into words: "fooBar_baz-qux 2X" → foo bar baz qux 2 x. */
export const splitWords = (s: string) => s
  .replace(/([\p{Ll}\p{N}])(\p{Lu})/gu, '$1 $2').replace(/(\p{Lu})(\p{Lu}\p{Ll})/gu, '$1 $2')
  .split(/[^\p{L}\p{N}]+/u).filter(Boolean);
const cap = (w: string) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase();
const SMALL = new Set('a an and as at but by for in nor of on or per the to up via vs with'.split(' '));
export const CASES: Record<string, (s: string) => string> = {
  lower: (s) => s.toLowerCase(),
  upper: (s) => s.toUpperCase(),
  title: (s) => s.toLowerCase().replace(/[\p{L}\p{N}][\p{L}\p{N}'’]*/gu, (w, i: number, all: string) => {
    const first = !/[\p{L}\p{N}]/u.test(all.slice(0, i)); const last = !/[\p{L}\p{N}]/u.test(all.slice(i + w.length));
    return !first && !last && SMALL.has(w) ? w : cap(w);
  }),
  sentence: (s) => s.toLowerCase().replace(/(^\s*|[.!?]\s+|\n\s*)(\p{L})/gu, (_, a, b) => a + b.toUpperCase()).replace(/\bi\b/g, 'I'),
  camel: (s) => splitWords(s).map((w, i) => (i ? cap(w) : w.toLowerCase())).join(''),
  pascal: (s) => splitWords(s).map(cap).join(''),
  snake: (s) => splitWords(s).map((w) => w.toLowerCase()).join('_'),
  kebab: (s) => splitWords(s).map((w) => w.toLowerCase()).join('-'),
  constant: (s) => splitWords(s).map((w) => w.toUpperCase()).join('_'),
  dot: (s) => splitWords(s).map((w) => w.toLowerCase()).join('.'),
  path: (s) => splitWords(s).map((w) => w.toLowerCase()).join('/'),
  alternating: (s) => [...s].map((c, i) => (i % 2 ? c.toUpperCase() : c.toLowerCase())).join(''),
  inverse: (s) => [...s].map((c) => (c === c.toUpperCase() ? c.toLowerCase() : c.toUpperCase())).join(''),
};
const perLine = (f: (s: string) => string) => (s: string) => lines(s).map(f).join('\n');
const IDENT = new Set(['camel', 'pascal', 'snake', 'kebab', 'constant', 'dot', 'path']);
const convertCase = (s: string, c: string) => (IDENT.has(c) ? perLine(CASES[c]) : CASES[c])(s);

export function slugify(s: string, sep = '-', lower = true, max = 0) {
  let r = s.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/&/g, ' and ').replace(/['’]/g, '');
  r = r.replace(/[^\p{L}\p{N}]+/gu, sep).replace(new RegExp(`^${sep === '.' ? '\\.' : sep}+|${sep === '.' ? '\\.' : sep}+$`, 'g'), '');
  if (lower) r = r.toLowerCase();
  if (max > 0 && r.length > max) {
    const cut = r.slice(0, max);
    // Don't leave half a word: back up to the last separator unless the cut lands on one.
    r = r[max] === sep ? cut : cut.lastIndexOf(sep) > 0 ? cut.slice(0, cut.lastIndexOf(sep)) : cut;
  }
  return r;
}

const caseTool = (id: string, name: string, c: string, example: string, keywords = ''): LiveTool => T({
  id, name, desc: `Convert text to ${name} — e.g. “${example}”`, icon: I.caseAa, group: 'Change case', keywords: `case convert ${keywords}`,
  sample: 'hello world from Local Toolbox\nuserAccountID\nHTTP response code', fn: (s) => out(convertCase(s, c)),
});

// ---------- extraction ----------
const uniqSort = (items: string[], o: Record<string, any>) => {
  let r = items;
  if (o.unique) { const seen = new Set<string>(); r = r.filter((x) => { const k = x.toLowerCase(); if (seen.has(k)) return false; seen.add(k); return true; }); }
  if (o.sort) r = [...r].sort((a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' }));
  return r;
};
const extractTool = (id: string, name: string, what: string, find: (s: string) => string[], icon: string, keywords = ''): LiveTool => T({
  id, name, desc: `Pull every ${what} out of any text`, icon, group: 'Extract', keywords: `extract find list ${keywords}`, sample: SAMPLE,
  fields: [fChk('unique', 'Remove duplicates', true), fChk('sort', 'Sort A→Z', false)],
  fn: (s, o) => {
    const items = uniqSort(find(s), o);
    return items.length ? [stats([['Found', items.length]]), out(items.join('\n'))] : note(`No ${what}s found`);
  },
});
const URL_RE = /\b(?:https?:\/\/|www\.)[^\s<>"'`]+/gi;
const trimPunct = (u: string) => u.replace(/[.,;:!?)\]}'"]+$/, '');
export const findUrls = (s: string) => (s.match(URL_RE) ?? []).map(trimPunct);
export const findEmails = (s: string) => s.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi) ?? [];
const findTagged = (s: string, mark: '#' | '@') => {
  const re = mark === '#' ? /(^|[^\p{L}\p{N}_&/])#([\p{L}\p{N}_]*\p{L}[\p{L}\p{N}_]*)/gu : /(^|[^\p{L}\p{N}_.@/])@([A-Za-z0-9_](?:[A-Za-z0-9_.]*[A-Za-z0-9_])?)(?![\w.-]*\.[a-z]{2,}\b)/gu;
  return [...s.matchAll(re)].map((m) => mark + m[2]);
};
export const findNumbers = (s: string) => s.match(/[-−]?\d+(?:[.,]\d{3})*(?:\.\d+)?(?:e[+-]?\d+)?%?/gi) ?? [];
export const findPhones = (s: string) => (s.match(/(?:\+\d{1,3}[\s.-]?)?(?:\(\d{1,4}\)[\s.-]?)?\d[\d\s.-]{5,}\d/g) ?? [])
  .map((x) => x.trim()).filter((x) => { const d = x.replace(/\D/g, '').length; return d >= 7 && d <= 15; });

// ---------- fancy unicode text ----------
const AZ = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ', az = 'abcdefghijklmnopqrstuvwxyz', D09 = '0123456789';
function mathMap(upper: number, lower: number, digits?: number, holes: Record<string, string> = {}) {
  return (s: string) => [...s].map((c) => {
    if (holes[c]) return holes[c];
    let i = AZ.indexOf(c); if (i >= 0) return String.fromCodePoint(upper + i);
    i = az.indexOf(c); if (i >= 0) return String.fromCodePoint(lower + i);
    i = D09.indexOf(c); if (i >= 0 && digits) return String.fromCodePoint(digits + i);
    return c;
  }).join('');
}
const mapChars = (table: Record<string, string>) => (s: string) => [...s].map((c) => table[c] ?? table[c.toLowerCase()] ?? c).join('');
const zipMap = (from: string, to: string[]) => Object.fromEntries([...from].map((c, i) => [c, to[i]]));
const SMALLCAPS = zipMap(az, [...'ᴀʙᴄᴅᴇꜰɢʜɪᴊᴋʟᴍɴᴏᴘǫʀꜱᴛᴜᴠᴡxʏᴢ']);
const FLIP: Record<string, string> = { ...zipMap(az, [...'ɐqɔpǝɟƃɥᴉɾʞlɯuodbɹsʇnʌʍxʎz']), ...zipMap(AZ, [...'∀ᗺƆᗡƎℲ⅁HIſʞ˥WNOԀΌᴚS⊥∩ΛMX⅄Z']),
  ...zipMap(D09, [...'0ƖᄅƐㄣϛ9ㄥ86']), '.': '˙', ',': "'", "'": ',', '?': '¿', '!': '¡', '"': '„', '(': ')', ')': '(', '[': ']', ']': '[', '{': '}', '}': '{', '<': '>', '>': '<', '_': '‾', '&': '⅋', ';': '؛' };
const upsideDown = (s: string) => [...s].reverse().map((c) => FLIP[c] ?? c).join('');
const combining = (mark: string) => (s: string) => [...s].map((c) => (/\s/.test(c) ? c : c + mark)).join('');

export const FANCY: [string, string, (s: string) => string][] = [
  ['bold', 'Bold', mathMap(0x1d400, 0x1d41a, 0x1d7ce)],
  ['italic', 'Italic', mathMap(0x1d434, 0x1d44e, undefined, { h: 'ℎ' })],
  ['bolditalic', 'Bold italic', mathMap(0x1d468, 0x1d482)],
  ['script', 'Cursive', mathMap(0x1d49c, 0x1d4b6, undefined, { B: 'ℬ', E: 'ℰ', F: 'ℱ', H: 'ℋ', I: 'ℐ', L: 'ℒ', M: 'ℳ', R: 'ℛ', e: 'ℯ', g: 'ℊ', o: 'ℴ' })],
  ['boldscript', 'Bold cursive', mathMap(0x1d4d0, 0x1d4ea)],
  ['fraktur', 'Gothic', mathMap(0x1d504, 0x1d51e, undefined, { C: 'ℭ', H: 'ℌ', I: 'ℑ', R: 'ℜ', Z: 'ℨ' })],
  ['double', 'Double-struck', mathMap(0x1d538, 0x1d552, 0x1d7d8, { C: 'ℂ', H: 'ℍ', N: 'ℕ', P: 'ℙ', Q: 'ℚ', R: 'ℝ', Z: 'ℤ' })],
  ['sans', 'Sans', mathMap(0x1d5a0, 0x1d5ba, 0x1d7e2)],
  ['sansbold', 'Sans bold', mathMap(0x1d5d4, 0x1d5ee, 0x1d7ec)],
  ['sansitalic', 'Sans italic', mathMap(0x1d608, 0x1d622)],
  ['mono', 'Monospace', mathMap(0x1d670, 0x1d68a, 0x1d7f6)],
  ['bubble', 'Bubble', (s) => [...s].map((c) => { let i = AZ.indexOf(c); if (i >= 0) return String.fromCodePoint(0x24b6 + i); i = az.indexOf(c); if (i >= 0) return String.fromCodePoint(0x24d0 + i); if (c === '0') return '⓪'; i = '123456789'.indexOf(c); return i >= 0 ? String.fromCodePoint(0x2460 + i) : c; }).join('')],
  ['bubbledark', 'Dark bubble', (s) => [...s.toUpperCase()].map((c) => { const i = AZ.indexOf(c); return i >= 0 ? String.fromCodePoint(0x1f150 + i) : c; }).join('')],
  ['square', 'Squared', (s) => [...s.toUpperCase()].map((c) => { const i = AZ.indexOf(c); return i >= 0 ? String.fromCodePoint(0x1f130 + i) : c; }).join('')],
  ['wide', 'Full width', (s) => [...s].map((c) => { const k = c.codePointAt(0)!; return k > 32 && k < 127 ? String.fromCodePoint(k + 0xfee0) : c === ' ' ? '　' : c; }).join('')],
  ['smallcaps', 'Small caps', (s) => mapChars(SMALLCAPS)(s.toLowerCase())],
  ['upside', 'Upside down', upsideDown],
  ['strike', 'Strikethrough', combining('\u0336')],
  ['underline', 'Underline', combining('\u0332')],
  ['slash', 'Slashed', combining('\u0338')],
];
const fancyFn = (k: string) => FANCY.find((f) => f[0] === k)![2];

/** Undo the styles above: NFKC folds maths letters, circled and full-width forms. */
export function fancyToPlain(s: string) {
  const back: Record<string, string> = {};
  for (const [k, v] of Object.entries(SMALLCAPS)) back[v] = k;
  let r = s.replace(/[\u0332\u0335\u0336\u0337\u0338\u20e5]/g, '');
  const flipped = /[ɐɔǝɟƃɥᴉɾʞɯɹʇʌʍʎ∀ᗺƆᗡƎℲ⅁ſ˥ԀΌᴚ⊥∩Λ⅄]/.test(r);
  if (flipped) { const inv: Record<string, string> = {}; for (const [k, v] of Object.entries(FLIP)) if (!inv[v]) inv[v] = k; r = [...r].reverse().map((c) => inv[c] ?? c).join(''); }
  r = [...r].map((c) => back[c] ?? c).join('');
  r = r.replace(/[\u{1f130}-\u{1f149}]/gu, (c) => AZ[c.codePointAt(0)! - 0x1f130]).replace(/[\u{1f150}-\u{1f169}]/gu, (c) => AZ[c.codePointAt(0)! - 0x1f150])
    .replace(/[\u{1f170}-\u{1f189}]/gu, (c) => AZ[c.codePointAt(0)! - 0x1f170]).replace(/[\u{1f1e6}-\u{1f1ff}]/gu, (c) => AZ[c.codePointAt(0)! - 0x1f1e6]);
  return r.normalize('NFKC').replace(/\u3000/g, ' ');
}

const fancyTool = (id: string, name: string, key: string, keywords = ''): LiveTool => T({
  id, name, desc: `Turn text into ${name.replace(/ (generator|text)$/i, '').toLowerCase()} Unicode you can paste anywhere`, icon: I.sparkles, group: 'Fancy text',
  keywords: `unicode font instagram bio twitter ${keywords}`, sample: 'Hello World 123', rows: 3, fn: (s) => out(fancyFn(key)(s), { mono: false }),
});

// ---------- lorem ipsum ----------
const LOREM = 'lorem ipsum dolor sit amet consectetur adipiscing elit sed do eiusmod tempor incididunt ut labore et dolore magna aliqua enim ad minim veniam quis nostrud exercitation ullamco laboris nisi aliquip ex ea commodo consequat duis aute irure in reprehenderit voluptate velit esse cillum fugiat nulla pariatur excepteur sint occaecat cupidatat non proident sunt culpa qui officia deserunt mollit anim id est laborum'.split(' ');
export function lorem(kind: string, count: number, classic: boolean, seed = 1) {
  let s = seed;
  const r = () => { s = (s * 1103515245 + 12345) % 2147483648; return s / 2147483648; };
  const word = () => LOREM[Math.floor(r() * LOREM.length)];
  const sentence = () => { const n = 8 + Math.floor(r() * 10); const w = Array.from({ length: n }, word); w[0] = w[0][0].toUpperCase() + w[0].slice(1); if (n > 10) w[Math.floor(n / 2)] += ','; return w.join(' ') + '.'; };
  const para = () => Array.from({ length: 4 + Math.floor(r() * 4) }, sentence).join(' ');
  let res = kind === 'words' ? Array.from({ length: count }, word).join(' ') : kind === 'sentences' ? Array.from({ length: count }, sentence).join(' ') : Array.from({ length: count }, para).join('\n\n');
  if (classic) res = kind === 'words' ? ['Lorem', 'ipsum', 'dolor', 'sit', 'amet'].slice(0, count).concat(res.split(' ').slice(5)).join(' ') : 'Lorem ipsum dolor sit amet, consectetur adipiscing elit. ' + res.replace(/^\S+/, (w) => w.toLowerCase());
  return res;
}

// ---------- markdown ----------
async function md() { const { marked } = await import('marked'); return marked; }
/** Drop HTML tags, repeating until none is left (one pass on "<<b>b>" would leave "<b>"). */
const stripTags = (s: string) => { for (let prev = ''; prev !== s;) { prev = s; s = s.replace(/<[^<>]*>/g, ''); } return s; };
export const ghSlug = (s: string) => stripTags(s.toLowerCase().trim()).replace(/[^\p{L}\p{N}\s-]/gu, '').replace(/\s/g, '-');
async function mdToHtml(src: string, ids = true) {
  const marked = await md();
  const seen = new Map<string, number>();
  const renderer = new marked.Renderer();
  if (ids) renderer.heading = function ({ tokens, depth, text }) {
    let id = ghSlug(text); const n = seen.get(id) ?? 0; seen.set(id, n + 1); if (n) id += `-${n}`;
    return `<h${depth} id="${id}">${this.parser.parseInline(tokens)}</h${depth}>\n`;
  };
  // The sanitizer drops <input>, so show task-list boxes as characters.
  return (marked.parse(src, { gfm: true, breaks: false, renderer, async: false }) as string)
    .replace(/<input [^>]*checked[^>]*>/g, '☑').replace(/<input [^>]*type="checkbox"[^>]*>/g, '☐');
}
const MD_SAMPLE = `# Project notes

Some **bold**, some *italic* and \`inline code\`.

## Shopping list
- Apples
- Bread
  - Sourdough
- [ ] Milk

## Table
| Item | Qty |
|------|----:|
| Pens | 12 |

> A quote worth keeping.

\`\`\`js
const answer = 42;
\`\`\`

[Docs](https://example.com) and [home](#project-notes).
`;

function formatMarkdown(s: string, o: Record<string, any>) {
  const ls = lines(s.replace(/\t/g, '    '));
  const res: string[] = [];
  let inCode = false;
  for (let raw of ls) {
    if (/^\s*(```|~~~)/.test(raw)) { inCode = !inCode; res.push(raw.trimEnd()); continue; }
    if (inCode) { res.push(raw); continue; }
    let l = raw.replace(/\s+$/, '');
    l = l.replace(/^(#{1,6})([^#\s])/, '$1 $2').replace(/^(#{1,6}\s.*?)\s*#+\s*$/, '$1');
    if (o.bullets) l = l.replace(/^(\s*)[*+](\s+)/, '$1-$2');
    l = l.replace(/^(\s*)([-*+]|\d+[.)])\s{2,}/, '$1$2 ');
    const prev = res[res.length - 1];
    if (/^#{1,6}\s/.test(l) && prev !== undefined && prev !== '') res.push('');
    if (l === '' && prev === '') continue;
    if (prev !== undefined && /^#{1,6}\s/.test(prev) && l !== '') res.push('');
    res.push(l);
  }
  return res.join('\n').replace(/^\n+/, '').replace(/\n*$/, '\n');
}

// ---------- diff ----------
export async function diffBlocks(a: string, b: string, mode: string, nameA = 'original', nameB = 'changed'): Promise<Block[]> {
  const Diff = await import('diff');
  if (a === b) return [note('The two texts are identical', 'ok')];
  const nl = (x: string) => (x && !x.endsWith('\n') ? x + '\n' : x);
  const parts = mode === 'chars' ? Diff.diffChars(a, b) : mode === 'words' ? Diff.diffWordsWithSpace(a, b) : Diff.diffLines(nl(a), nl(b));
  let added = 0, removed = 0;
  const view = h('pre', { class: 'diff-view' + (mode === 'lines' ? ' lines' : '') });
  for (const p of parts) {
    const n = mode === 'lines' ? (p.count ?? 0) : p.value.length;
    if (p.added) added += n; else if (p.removed) removed += n;
    view.append(p.added ? h('ins', null, p.value) : p.removed ? h('del', null, p.value) : document.createTextNode(p.value));
  }
  const unit = mode === 'lines' ? 'lines' : mode === 'words' ? 'characters' : 'characters';
  return [stats([[`Added ${unit}`, added], [`Removed ${unit}`, removed]]), { t: 'node', el: view, label: 'Changes' },
    out(Diff.createTwoFilesPatch(nameA, nameB, a.endsWith('\n') ? a : a + '\n', b.endsWith('\n') ? b : b + '\n'), { label: 'Unified diff', name: 'changes.diff', wrap: false })];
}
const DIFF_A = 'The quick brown fox\njumps over\nthe lazy dog.\nOne more line';
const DIFF_B = 'The quick red fox\njumps over\nthe lazy dog!\nOne more line\nAnd a new one';

export const TEXT_TOOLS: LiveTool[] = [
  // ----- Write & preview -----
  T({ id: 'markdown-editor', name: 'Markdown Editor', desc: 'Write Markdown and see it rendered as you type, then save as .md or HTML', icon: I.text, group: 'Markdown', keywords: 'md write preview gfm readme',
    sample: MD_SAMPLE, mono: true, rows: 14, fn: async (s) => { const html = await mdToHtml(s); return [{ t: 'html', html, label: 'Preview' }, out(s, { label: 'Markdown', name: 'document.md', mime: 'text/markdown' }), out(html, { label: 'HTML', name: 'document.html', mime: 'text/html' })]; } }),
  T({ id: 'markdown-preview', name: 'Markdown Preview', desc: 'Paste Markdown to see exactly how it renders (GitHub style)', icon: I.eye, group: 'Markdown', keywords: 'md view render readme',
    sample: MD_SAMPLE, mono: true, fn: async (s) => ({ t: 'html', html: await mdToHtml(s), label: 'Preview' }) }),
  T({ id: 'markdown-to-html', name: 'Markdown to HTML', desc: 'Convert Markdown into clean HTML, as a fragment or a full page', icon: I.code, group: 'Markdown', keywords: 'md convert html export',
    sample: MD_SAMPLE, mono: true, fields: [fChk('full', 'Full HTML page', false), fChk('ids', 'Add heading anchors', true)],
    fn: async (s, o) => {
      let html = await mdToHtml(s, o.ids);
      if (o.full) html = `<!doctype html>\n<html lang="en">\n<head>\n<meta charset="utf-8">\n<meta name="viewport" content="width=device-width, initial-scale=1">\n<title>${(s.match(/^#\s+(.+)/m)?.[1] ?? 'Document').replace(/[<&]/g, '')}</title>\n</head>\n<body>\n${html}</body>\n</html>\n`;
      return [out(html, { label: 'HTML', name: 'document.html', mime: 'text/html' }), { t: 'html', html, label: 'Preview' }];
    } }),
  T({ id: 'html-to-markdown', name: 'HTML to Markdown', desc: 'Turn HTML (or text copied from a web page) into tidy Markdown', icon: I.text, group: 'Markdown', keywords: 'convert md turndown',
    sample: '<h1>Title</h1><p>Some <strong>bold</strong> and <em>italic</em> text with a <a href="https://example.com">link</a>.</p><ul><li>One</li><li>Two</li></ul><pre><code>code()</code></pre>', mono: true,
    fn: async (s) => {
      const { default: TurndownService } = await import('turndown');
      const td = new TurndownService({ headingStyle: 'atx', codeBlockStyle: 'fenced', bulletListMarker: '-', emDelimiter: '*' });
      td.remove(['script', 'style', 'noscript', 'iframe', 'object']);
      const doc = new DOMParser().parseFromString(s, 'text/html');
      return out(td.turndown(doc.body).trim() + '\n', { name: 'converted.md', mime: 'text/markdown' });
    } }),
  T({ id: 'markdown-toc', name: 'Markdown TOC Generator', desc: 'Build a linked table of contents from the headings in a Markdown file', icon: I.list, group: 'Markdown', keywords: 'table of contents headings readme',
    sample: MD_SAMPLE, mono: true, fields: [fSel('max', 'Deepest heading', [['2', 'H2'], ['3', 'H3'], ['4', 'H4'], ['6', 'H6']], '3'), fChk('skipH1', 'Skip the H1 title', true)],
    fn: (s, o) => {
      let inCode = false; const seen = new Map<string, number>(); const items: string[] = [];
      for (const l of lines(s)) {
        if (/^\s*(```|~~~)/.test(l)) inCode = !inCode;
        const m = !inCode && l.match(/^(#{1,6})\s+(.+?)\s*#*\s*$/);
        if (!m) continue;
        const depth = m[1].length; const text = m[2].replace(/\[([^\]]+)\]\([^)]+\)/g, '$1').replace(/[*_`]/g, '');
        let id = ghSlug(text); const n = seen.get(id) ?? 0; seen.set(id, n + 1); if (n) id += `-${n}`;
        if (depth > +o.max || (o.skipH1 && depth === 1)) continue;
        items.push(`${'  '.repeat(depth - (o.skipH1 ? 2 : 1))}- [${text}](#${id})`);
      }
      return items.length ? out(items.join('\n'), { name: 'toc.md', mime: 'text/markdown' }) : note('No headings found');
    } }),
  T({ id: 'markdown-link-extractor', name: 'Markdown Link Extractor', desc: 'List every link and image in a Markdown document', icon: I.link, group: 'Markdown', keywords: 'urls links images md',
    sample: MD_SAMPLE + '\n![Logo](logo.png)\n<https://auto.example.org>\n[ref]: https://ref.example.net', mono: true,
    fn: (s) => {
      const rows: string[][] = [];
      for (const m of s.matchAll(/(!?)\[([^\]]*)\]\(\s*<?([^)\s>]+)>?(?:\s+"[^"]*")?\s*\)/g)) rows.push([m[1] ? 'Image' : 'Link', m[2], m[3]]);
      for (const m of s.matchAll(/<(https?:\/\/[^>\s]+)>/g)) rows.push(['Autolink', '', m[1]]);
      for (const m of s.matchAll(/^\s*\[([^\]]+)\]:\s*(\S+)/gm)) rows.push(['Reference', m[1], m[2]]);
      return rows.length ? [stats([['Links', rows.length]]), table(['Type', 'Text', 'URL'], rows, { name: 'links.csv' }), out(rows.map((r) => r[2]).join('\n'), { label: 'URLs only' })] : note('No links found');
    } }),
  T({ id: 'markdown-formatter', name: 'Markdown Formatter', desc: 'Tidy Markdown: heading spacing, list markers, blank lines and trailing spaces', icon: I.wand, group: 'Markdown', keywords: 'prettify lint clean md',
    sample: '#Title\n\n\n* one\n+  two\nSome text   \n## Section ##\nmore', mono: true, fields: [fChk('bullets', 'Use - for every bullet', true)],
    fn: (s, o) => out(formatMarkdown(s, o), { name: 'formatted.md', mime: 'text/markdown' }) }),
  pairTool('text', { id: 'markdown-diff', name: 'Markdown Diff', desc: 'Compare two versions of a Markdown document line by line', icon: I.diff, group: 'Markdown', keywords: 'compare md changes',
    labels: ['Original', 'Changed'], mono: true, sample: ['# Notes\n\n- one\n- two\n', '# Notes\n\n- one\n- two and a half\n- three\n'],
    fields: [fSeg('mode', 'Compare by', [['lines', 'Lines'], ['words', 'Words']])], fn: (a, b, o) => diffBlocks(a, b, o.mode, 'original.md', 'changed.md') }),
  T({ id: 'latex-editor', name: 'LaTeX Editor', desc: 'Write maths in LaTeX and see it typeset instantly. Use $…$ inline and $$…$$ for display', icon: I.type, group: 'Markdown', keywords: 'math katex equation formula tex',
    sample: 'Euler: $e^{i\\pi} + 1 = 0$\n\n$$\\int_0^\\infty e^{-x^2}\\,dx = \\frac{\\sqrt{\\pi}}{2}$$\n\nQuadratic: $x = \\frac{-b \\pm \\sqrt{b^2-4ac}}{2a}$', mono: true,
    fn: async (s) => {
      const [{ default: katex }] = await Promise.all([import('katex'), import('katex/dist/katex.min.css')]);
      const el = h('div', { class: 'latex-out' });
      let errors = 0;
      for (const para of s.split(/\n{2,}/)) {
        const p = h('p');
        const re = /\$\$([\s\S]+?)\$\$|\\\[([\s\S]+?)\\\]|\$([^$\n]+?)\$|\\\(([\s\S]+?)\\\)/g;
        let last = 0, m: RegExpExecArray | null;
        while ((m = re.exec(para))) {
          p.append(para.slice(last, m.index));
          const tex = m[1] ?? m[2] ?? m[3] ?? m[4]; const display = !!(m[1] ?? m[2]);
          const span = h(display ? 'div' : 'span');
          try { katex.render(tex, span, { displayMode: display, throwOnError: true, output: 'htmlAndMathml' }); }
          catch (e) { errors++; span.className = 'latex-error'; span.textContent = String((e as Error).message).replace(/^KaTeX parse error: /, ''); }
          p.append(span); last = re.lastIndex;
        }
        p.append(para.slice(last));
        el.append(p);
      }
      return [{ t: 'node', el, label: 'Preview' }, errors ? note(`${errors} formula${errors > 1 ? 's' : ''} could not be read`, 'warn') : null, out(s, { label: 'Source', name: 'formulas.tex', mime: 'text/x-tex' })].filter(Boolean) as Block[];
    } }),

  // ----- Count & analyse -----
  T({ id: 'word-counter', name: 'Word Counter', desc: 'Count words, characters, sentences and paragraphs, with reading time', icon: I.numbers, group: 'Count & analyse', keywords: 'count words essay',
    sample: SAMPLE, fn: (s) => stats(counts(s)) }),
  T({ id: 'character-counter', name: 'Character Counter', desc: 'Count characters with and without spaces, letters, digits, emoji and bytes', icon: I.numbers, group: 'Count & analyse', keywords: 'chars letters length limit bytes',
    sample: SAMPLE, fn: (s) => stats([['Characters', [...s].length], ['Without spaces', [...s.replace(/\s/g, '')].length], ['Letters', (s.match(/\p{L}/gu) ?? []).length],
      ['Digits', (s.match(/\p{N}/gu) ?? []).length], ['Spaces', (s.match(/ /g) ?? []).length], ['Punctuation', (s.match(/\p{P}/gu) ?? []).length],
      ['Emoji', (s.match(/\p{Extended_Pictographic}/gu) ?? []).length], ['UTF-8 bytes', new TextEncoder().encode(s).length], ['UTF-16 units', s.length]]) }),
  T({ id: 'reading-time', name: 'Reading Time', desc: 'How long a text takes to read silently and aloud', icon: I.clock, group: 'Count & analyse', keywords: 'minutes speed speech presentation',
    sample: SAMPLE, fields: [fNum('wpm', 'Reading speed', 238, { min: 50, max: 1000, suffix: 'words/min' }), fNum('spm', 'Speaking speed', 150, { min: 50, max: 400, suffix: 'words/min' })],
    fn: (s, o) => { const w = wordList(s).length; return stats([['Words', w], ['Reading time', mmss(readMins(w, o.wpm || 238))], ['Speaking time', mmss(readMins(w, o.spm || 150))]]); } }),
  T({ id: 'text-analyzer', name: 'Text Analyzer', desc: 'Word statistics, readability and the most frequent words in a text', icon: I.chart, group: 'Count & analyse', keywords: 'analyse frequency readability density keywords',
    sample: SAMPLE, fields: [fChk('stop', 'Ignore common words (the, and, of…)', true)],
    fn: (s, o) => {
      const ws = wordList(s); const sents = Math.max(1, sentences(s).length);
      const syl = ws.reduce((n, w) => n + Math.max(1, (w.toLowerCase().replace(/e$/, '').match(/[aeiouy]+/g) ?? []).length), 0);
      const flesch = ws.length ? 206.835 - 1.015 * (ws.length / sents) - 84.6 * (syl / ws.length) : 0;
      const uniq = new Set(ws.map((w) => w.toLowerCase())).size;
      const longest = ws.reduce((a, b) => (b.length > a.length ? b : a), '');
      return [stats([...counts(s).slice(0, 5), ['Unique words', uniq], ['Avg word length', ws.length ? num(ws.reduce((n, w) => n + w.length, 0) / ws.length, 1) : 0],
        ['Words per sentence', num(ws.length / sents, 1)], ['Longest word', longest || '—'], ['Reading ease', `${num(flesch, 0)} / 100`]]),
      table(['Word', 'Count', 'Share'], topWords(s, o.stop).map(([w, c]) => [w, c, `${num((c / Math.max(1, ws.length)) * 100, 1)}%`]), { label: 'Most used words', name: 'word-frequency.csv' })];
    } }),
  T({ id: 'sentence-counter', name: 'Sentence Counter', desc: 'Count sentences and see the average and longest sentence', icon: I.numbers, group: 'Count & analyse', keywords: 'count sentences',
    sample: SAMPLE, fn: (s) => { const ss = sentences(s); const len = ss.map((x) => wordList(x).length); return [stats([['Sentences', ss.length], ['Avg words', ss.length ? num(len.reduce((a, b) => a + b, 0) / ss.length, 1) : 0], ['Longest', `${Math.max(0, ...len)} words`]]), table(['#', 'Words', 'Sentence'], ss.map((x, i) => [i + 1, len[i], x]))]; } }),
  T({ id: 'paragraph-counter', name: 'Paragraph Counter', desc: 'Count paragraphs (blocks separated by a blank line)', icon: I.type2, group: 'Count & analyse', keywords: 'count paragraphs',
    sample: SAMPLE, fn: (s) => { const ps = paragraphs(s); return [stats([['Paragraphs', ps.length], ['Avg words', ps.length ? num(wordList(s).length / ps.length, 1) : 0]]), table(['#', 'Words', 'Starts with'], ps.map((p, i) => [i + 1, wordList(p).length, p.slice(0, 60)]))]; } }),
  T({ id: 'line-counter', name: 'Line Counter', desc: 'Count total, non-empty and blank lines', icon: I.list, group: 'Count & analyse', keywords: 'count lines rows',
    sample: LIST, fn: (s) => { const ls = lines(s); const blank = ls.filter((l) => !l.trim()).length; return stats([['Lines', ls.length], ['Non-empty', ls.length - blank], ['Blank', blank], ['Longest line', `${Math.max(...ls.map((l) => [...l].length))} chars`]]); } }),
  T({ id: 'duplicate-word-finder', name: 'Duplicate Word Finder', desc: 'Find repeated words and accidental doubles like “the the”', icon: I.search, group: 'Count & analyse', keywords: 'repeated words typo doubled',
    sample: 'This is is a test of the the duplicate finder. The test is simple.', fields: [fChk('stop', 'Ignore common words', true)],
    fn: (s, o) => {
      const doubles = [...s.matchAll(/\b([\p{L}\p{N}'’]+)\s+\1\b/giu)].map((m) => m[0]);
      const rep = topWords(s, o.stop, 1000).filter(([, c]) => c > 1);
      return [stats([['Doubled words', doubles.length], ['Repeated words', rep.length]]), doubles.length ? out(doubles.join('\n'), { label: 'Doubled (likely typos)' }) : null, rep.length ? table(['Word', 'Times'], rep, { label: 'Repeated words' }) : note('No repeated words')].filter(Boolean) as Block[];
    } }),
  T({ id: 'repeated-phrase-finder', name: 'Repeated Phrase Finder', desc: 'Spot phrases of 2–6 words that appear more than once', icon: I.search, group: 'Count & analyse', keywords: 'ngram phrases repetition seo',
    sample: 'Offline tools are fast. Offline tools are private. Our offline tools are free and offline tools are fast.', fields: [fNum('n', 'Words per phrase', 3, { min: 2, max: 8 }), fNum('min', 'Seen at least', 2, { min: 2, max: 100, suffix: 'times' })],
    fn: (s, o) => {
      const ws = wordList(s.toLowerCase()); const n = Math.max(2, Math.min(8, o.n | 0)); const m = new Map<string, number>();
      for (let i = 0; i + n <= ws.length; i++) { const k = ws.slice(i, i + n).join(' '); m.set(k, (m.get(k) ?? 0) + 1); }
      const rows = [...m].filter(([, c]) => c >= (o.min || 2)).sort((a, b) => b[1] - a[1]);
      return rows.length ? table(['Phrase', 'Times'], rows, { name: 'phrases.csv' }) : note('No repeated phrases');
    } }),

  // ----- Clean up -----
  T({ id: 'text-cleaner', name: 'Text Cleaner', desc: 'Strip junk from pasted text: extra spaces, blank lines, smart quotes, HTML and invisible characters', icon: I.wand, group: 'Clean up', keywords: 'clean tidy normalize fix paste',
    sample: '  “Hello”   world!\u200b\n\n\n<b>Bold</b> text\t\twith  tabs  \n\n', fields: [fChk('trim', 'Trim every line', true), fChk('spaces', 'Collapse repeated spaces and tabs', true), fChk('blank', 'Collapse blank lines', true),
      fChk('empty', 'Remove all blank lines', false), fChk('quotes', 'Straighten smart quotes and dashes', true), fChk('html', 'Strip HTML tags', false), fChk('invisible', 'Remove invisible characters', true), fChk('emoji', 'Remove emoji', false)],
    fn: (s, o) => {
      let r = s.replace(/\r\n?/g, '\n');
      if (o.html) r = stripHtml(r);
      if (o.invisible) r = r.replace(/[\u200b-\u200f\u202a-\u202e\u2060-\u2064\ufeff\u00ad]/g, '').replace(/[\u00a0\u2000-\u200a\u202f\u205f\u3000]/g, ' ');
      if (o.quotes) r = straighten(r);
      if (o.emoji) r = r.replace(/\p{Extended_Pictographic}\ufe0f?/gu, '');
      if (o.spaces) r = r.replace(/[ \t]+/g, ' ');
      if (o.trim) r = lines(r).map((l) => l.trim()).join('\n');
      if (o.empty) r = lines(r).filter((l) => l.trim()).join('\n'); else if (o.blank) r = r.replace(/\n{3,}/g, '\n\n');
      return out(r.trim());
    } }),
  T({ id: 'remove-duplicate-lines', name: 'Remove Duplicate Lines', desc: 'Keep only the first copy of each line', icon: I.list, group: 'Clean up', keywords: 'dedupe unique lines distinct',
    sample: LIST, fields: [fChk('ci', 'Ignore upper/lower case', false), fChk('trim', 'Ignore spaces at the ends', true), fChk('blank', 'Remove blank lines', true)],
    fn: (s, o) => { const seen = new Set<string>(); const ls = lines(s); const res = ls.filter((l) => { if (o.blank && !l.trim()) return false; let k = o.trim ? l.trim() : l; if (o.ci) k = k.toLowerCase(); if (seen.has(k)) return false; seen.add(k); return true; }); return [stats([['Lines before', ls.length], ['Lines after', res.length], ['Removed', ls.length - res.length]]), out(res.join('\n'))]; } }),
  T({ id: 'sort-lines', name: 'Sort Lines', desc: 'Sort lines alphabetically, naturally, by length or in reverse', icon: I.sort, group: 'Clean up', keywords: 'alphabetical order sort a-z',
    sample: 'item 10\nitem 2\nBanana\napple\nitem 1', fields: [fSel('by', 'Sort by', [['natural', 'Natural (2 before 10)'], ['alpha', 'Alphabetical'], ['length', 'Length'], ['numeric', 'Number value']]), fChk('desc', 'Reverse order', false), fChk('ci', 'Ignore case', true), fChk('uniq', 'Remove duplicates', false), fChk('blank', 'Drop blank lines', true)],
    fn: (s, o) => {
      let ls = lines(s); if (o.blank) ls = ls.filter((l) => l.trim());
      if (o.uniq) ls = [...new Set(ls)];
      const coll = new Intl.Collator(undefined, { numeric: o.by === 'natural', sensitivity: o.ci ? 'base' : 'variant' });
      const val = (l: string) => parseFloat(l.replace(/[^\d.-]/g, '')) || 0;
      ls.sort((a, b) => o.by === 'length' ? [...a].length - [...b].length || coll.compare(a, b) : o.by === 'numeric' ? val(a) - val(b) : o.by === 'alpha' && !o.ci ? (a < b ? -1 : a > b ? 1 : 0) : coll.compare(a, b));
      if (o.desc) ls.reverse();
      return out(ls.join('\n'));
    } }),
  T({ id: 'reverse-lines', name: 'Reverse Lines', desc: 'Flip the order of lines, or reverse the text itself', icon: I.sort, group: 'Clean up', keywords: 'flip backwards reverse order',
    sample: 'first\nsecond\nthird', fields: [fSeg('what', 'Reverse', [['lines', 'Line order'], ['chars', 'Characters'], ['words', 'Words in each line']])],
    fn: (s, o) => out(o.what === 'chars' ? [...s].reverse().join('') : o.what === 'words' ? lines(s).map((l) => l.split(/(\s+)/).reverse().join('')).join('\n') : lines(s).reverse().join('\n')) }),
  T({ id: 'remove-empty-lines', name: 'Remove Empty Lines', desc: 'Delete blank lines (including ones with only spaces)', icon: I.list, group: 'Clean up', keywords: 'blank lines delete',
    sample: 'one\n\n   \ntwo\n\n\nthree', fields: [fChk('keepPara', 'Keep single blank lines between paragraphs', false)],
    fn: (s, o) => out(o.keepPara ? s.replace(/\r\n?/g, '\n').replace(/^[ \t]+$/gm, '').replace(/\n{3,}/g, '\n\n').trim() : lines(s).filter((l) => l.trim()).join('\n')) }),
  T({ id: 'shuffle-lines', name: 'Shuffle Lines', desc: 'Put lines in a random order', icon: I.shuffle, group: 'Clean up', keywords: 'random order randomize',
    sample: 'Alice\nBob\nCarol\nDave\nErin', fields: [fChk('blank', 'Drop blank lines', true)], action: 'Shuffle',
    fn: (s, o) => { const ls = lines(s).filter((l) => !o.blank || l.trim()); for (let i = ls.length - 1; i > 0; i--) { const a = new Uint32Array(1); crypto.getRandomValues(a); const j = a[0] % (i + 1); [ls[i], ls[j]] = [ls[j], ls[i]]; } return out(ls.join('\n')); } }),
  T({ id: 'trim-whitespace', name: 'Trim Whitespace', desc: 'Remove spaces and tabs from the start and/or end of every line', icon: I.wand, group: 'Clean up', keywords: 'trim strip spaces',
    sample: '   leading\ntrailing    \n   both   ', fields: [fSeg('side', 'Trim', [['both', 'Both ends'], ['start', 'Start'], ['end', 'End']])],
    fn: (s, o) => out(lines(s).map((l) => (o.side === 'start' ? l.trimStart() : o.side === 'end' ? l.trimEnd() : l.trim())).join('\n')) }),
  T({ id: 'remove-extra-spaces', name: 'Remove Extra Spaces', desc: 'Collapse runs of spaces into one and tidy spaces around punctuation', icon: I.wand, group: 'Clean up', keywords: 'double spaces collapse',
    sample: 'Too    many   spaces , here .And  there', fields: [fChk('punct', 'Fix spaces around punctuation', true)],
    fn: (s, o) => { let r = s.replace(/[ \t\u00a0]+/g, ' ').replace(/ +$/gm, '').replace(/^ +/gm, ''); if (o.punct) r = r.replace(/ +([,.;:!?)])/g, '$1').replace(/([,;:!?])(?=[\p{L}])/gu, '$1 ').replace(/\.(?=\p{Lu})/gu, '. '); return out(r); } }),
  T({ id: 'strip-html-tags', name: 'Strip HTML Tags', desc: 'Get the readable text out of HTML, keeping line breaks', icon: I.code, group: 'Clean up', keywords: 'remove html tags plain text',
    sample: '<h1>Hello</h1><p>This is <b>bold</b> &amp; <i>nice</i>.</p><ul><li>One</li><li>Two</li></ul><script>alert(1)</script>', mono: true,
    fn: (s) => out(stripHtml(s)) }),
  T({ id: 'smart-quotes-to-straight', name: 'Smart Quotes to Straight', desc: 'Replace curly quotes, dashes and ellipses with plain keyboard characters', icon: I.quote, group: 'Clean up', keywords: 'curly quotes apostrophe ascii dashes',
    sample: '“Smart” quotes, ‘single’ quotes — dashes… and it’s done.', fields: [fSeg('dir', 'Direction', [['straight', 'Curly → straight'], ['smart', 'Straight → curly']])],
    fn: (s, o) => out(o.dir === 'smart' ? smarten(s) : straighten(s)) }),
  T({ id: 'whitespace-visualizer', name: 'Whitespace Visualizer', desc: 'Reveal spaces, tabs, line breaks and invisible characters', icon: I.eye, group: 'Clean up', keywords: 'invisible characters tabs spaces zero width debug',
    sample: 'two  spaces\ttab \u200b(zero-width)\u00a0nbsp\ntrailing   ',
    fn: (s) => {
      const vis = s.replace(/\r/g, '␍').replace(/ /g, '·').replace(/\t/g, '→   ').replace(/\u00a0/g, '⍽').replace(/[\u200b-\u200d\u2060\ufeff]/g, '⟦ZW⟧').replace(/\n/g, '¶\n');
      return [stats([['Spaces', (s.match(/ /g) ?? []).length], ['Tabs', (s.match(/\t/g) ?? []).length], ['Line breaks', (s.match(/\n/g) ?? []).length], ['Non-breaking', (s.match(/\u00a0/g) ?? []).length], ['Zero-width', (s.match(/[\u200b-\u200d\u2060\ufeff]/g) ?? []).length], ['Trailing spaces', (s.match(/[ \t]+$/gm) ?? []).length]]),
        out(vis, { label: '· space  → tab  ¶ line break  ⍽ non-breaking space  ⟦ZW⟧ zero-width' })];
    } }),
  T({ id: 'line-numbers', name: 'Line Numbers', desc: 'Add (or remove) numbers at the start of every line', icon: I.numbers, group: 'Clean up', keywords: 'number lines prefix',
    sample: 'first\nsecond\nthird', fields: [fSeg('mode', 'Do', [['add', 'Add'], ['remove', 'Remove']]), fNum('start', 'Start at', 1, { showIf: (o) => o.mode === 'add' }), fText('sep', 'After the number', '. ', { showIf: (o) => o.mode === 'add' }), fChk('pad', 'Pad to the same width', false, { showIf: (o) => o.mode === 'add' }), fChk('skip', 'Skip blank lines', false, { showIf: (o) => o.mode === 'add' })],
    fn: (s, o) => {
      const ls = lines(s);
      if (o.mode === 'remove') return out(ls.map((l) => l.replace(/^\s*\d+[.):\]-]?\s?/, '')).join('\n'));
      let n = Number(o.start) || 0; const w = String(n + ls.length).length;
      return out(ls.map((l) => (o.skip && !l.trim() ? l : `${o.pad ? String(n++).padStart(w, ' ') : n++}${o.sep}${l}`)).join('\n'));
    } }),
  T({ id: 'find-and-replace', name: 'Find & Replace', desc: 'Search and replace text, with optional regular expressions', icon: I.replace, group: 'Clean up', keywords: 'search substitute regex replace all',
    sample: SAMPLE, fields: [fText('find', 'Find', 'The'), fText('repl', 'Replace with', 'A'), fChk('regex', 'Regular expression', false), fChk('ci', 'Ignore case', false), fChk('word', 'Whole words only', false)],
    fn: (s, o) => {
      if (!o.find) return out(s);
      let pat = o.regex ? o.find : o.find.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      if (o.word) pat = `\\b(?:${pat})\\b`;
      let re: RegExp; try { re = new RegExp(pat, `g${o.ci ? 'i' : ''}u`); } catch (e) { return fail(`That pattern isn’t valid: ${(e as Error).message}`); }
      let n = 0; const r = s.replace(re, (...m) => { n++; return o.regex ? String(o.repl).replace(/\$(\d+|&)/g, (_, g) => (g === '&' ? m[0] : m[+g] ?? '')) : o.repl; });
      return [stats([['Replacements', n]]), out(r)];
    } }),

  // ----- Extract -----
  extractTool('extract-urls', 'Extract URLs', 'link', findUrls, I.link, 'urls links http'),
  extractTool('extract-emails', 'Extract Emails', 'email address', findEmails, I.mail, 'emails addresses'),
  extractTool('extract-hashtags', 'Extract Hashtags', 'hashtag', (s) => findTagged(s, '#'), I.hashtag, 'hashtags tags social'),
  extractTool('extract-mentions', 'Extract Mentions', '@mention', (s) => findTagged(s, '@'), I.at, 'mentions handles usernames social'),
  extractTool('extract-numbers', 'Extract Numbers', 'number', findNumbers, I.numbers, 'numbers digits values'),
  extractTool('extract-phone-numbers', 'Extract Phone Numbers', 'phone number', findPhones, I.phone, 'phone numbers mobile telephone'),

  // ----- Change case -----
  T({ id: 'case-converter', name: 'Case Converter', desc: 'Switch text between UPPER, lower, Title, Sentence, camelCase, snake_case and more', icon: I.caseAa, group: 'Change case', keywords: 'case upper lower title sentence camel snake kebab',
    sample: 'hello world from Local Toolbox', fields: [fSel('to', 'Convert to', [['upper', 'UPPERCASE'], ['lower', 'lowercase'], ['title', 'Title Case'], ['sentence', 'Sentence case'], ['camel', 'camelCase'], ['pascal', 'PascalCase'], ['snake', 'snake_case'], ['kebab', 'kebab-case'], ['constant', 'CONSTANT_CASE'], ['dot', 'dot.case'], ['path', 'path/case'], ['alternating', 'aLtErNaTiNg'], ['inverse', 'iNVERSE']], 'title')],
    fn: (s, o) => out(convertCase(s, o.to)) }),
  caseTool('camel-case', 'camelCase', 'camel', 'userAccountId', 'javascript variable'),
  caseTool('pascal-case', 'PascalCase', 'pascal', 'UserAccountId', 'class name upper camel'),
  caseTool('snake-case', 'snake_case', 'snake', 'user_account_id', 'python underscore'),
  caseTool('kebab-case', 'kebab-case', 'kebab', 'user-account-id', 'dash hyphen css url'),
  caseTool('constant-case', 'CONSTANT_CASE', 'constant', 'USER_ACCOUNT_ID', 'screaming snake env'),
  caseTool('dot-case', 'dot.case', 'dot', 'user.account.id', 'dotted'),
  caseTool('path-case', 'path/case', 'path', 'user/account/id', 'slash'),
  caseTool('lowercase', 'lowercase', 'lower', 'hello world', 'small letters'),
  caseTool('uppercase', 'UPPERCASE', 'upper', 'HELLO WORLD', 'capital letters caps'),
  caseTool('title-case', 'Title Case', 'title', 'The Lord of the Rings', 'headline capitalize'),
  caseTool('sentence-case', 'Sentence case', 'sentence', 'This is a sentence. And another', 'capitalize first'),
  T({ id: 'slug-generator', name: 'Slug Generator', desc: 'Make clean URL slugs from titles: lowercase, no accents, dashes', icon: I.link, group: 'Change case', keywords: 'url slug permalink seo',
    sample: 'Crème Brûlée: 10 Tips & Tricks!\nHello World', fields: [fSel('sep', 'Separator', [['-', 'Dash -'], ['_', 'Underscore _'], ['.', 'Dot .']]), fChk('lower', 'Lowercase', true), fNum('max', 'Maximum length', 0, { min: 0, help: '0 = no limit' })],
    fn: (s, o) => out(lines(s).map((l) => slugify(l, o.sep, o.lower, Number(o.max) || 0)).join('\n')) }),

  // ----- Generate -----
  T({ id: 'lorem-ipsum', name: 'Lorem Ipsum', desc: 'Generate placeholder text by paragraphs, sentences or words', icon: I.type2, group: 'Generate', keywords: 'placeholder dummy filler text',
    optional: true, rows: 2, label: 'Optional: your own words to mix in', placeholder: 'Leave empty for classic Lorem ipsum',
    fields: [fSeg('kind', 'Generate', [['paragraphs', 'Paragraphs'], ['sentences', 'Sentences'], ['words', 'Words']]), fNum('count', 'How many', 3, { min: 1, max: 500 }), fChk('classic', 'Start with “Lorem ipsum dolor sit amet”', true), fChk('html', 'Wrap paragraphs in <p>', false)],
    fn: (s, o) => {
      let r = lorem(o.kind, Math.max(1, Math.min(500, o.count | 0)), o.classic);
      const extra = wordList(s); if (extra.length) { let i = 0; r = r.replace(/\b[a-z]+\b/g, (w) => (++i % 5 === 0 ? extra[(i / 5) % extra.length | 0].toLowerCase() : w)); }
      if (o.html && o.kind === 'paragraphs') r = r.split('\n\n').map((p) => `<p>${p}</p>`).join('\n');
      return [out(r, { mono: false }), stats([['Words', wordList(r).length], ['Characters', r.length]])];
    } }),
  T({ id: 'fancy-text-generator', name: 'Fancy Text Generator', desc: 'See your text in 20 Unicode styles and copy the one you like', icon: I.sparkles, group: 'Fancy text', keywords: 'fonts unicode instagram cool text styles',
    sample: 'Hello World', rows: 2, fn: (s) => table(['Style', 'Text'], FANCY.map(([, label, f]) => [label, f(s)]), { name: 'fancy-text.csv' }) }),
  fancyTool('bold-text-generator', 'Bold Text Generator', 'bold', 'bold font'),
  fancyTool('italic-text-generator', 'Italic Text Generator', 'italic', 'italic slanted'),
  fancyTool('cursive-text-generator', 'Cursive Text Generator', 'script', 'script handwriting'),
  fancyTool('strikethrough-text', 'Strikethrough Text', 'strike', 'cross out line through'),
  fancyTool('upside-down-text', 'Upside Down Text', 'upside', 'flip rotate'),
  fancyTool('small-caps-text', 'Small Caps Text', 'smallcaps', 'smallcaps'),
  fancyTool('bubble-text', 'Bubble Text', 'bubble', 'circle circled'),
  T({ id: 'fancy-text-to-plain', name: 'Fancy Text to Plain Text', desc: 'Turn 𝐛𝐨𝐥𝐝, 𝓬𝓾𝓻𝓼𝓲𝓿𝓮, ⓑⓤⓑⓑⓛⓔ and other Unicode styles back into normal text', icon: I.type, group: 'Fancy text', keywords: 'normalize unicode decode plain ascii',
    sample: '𝐇𝐞𝐥𝐥𝐨 𝓦𝓸𝓻𝓵𝓭 ⓣⓔⓧⓣ ＷＩＤＥ ꜱᴍᴀʟʟ', rows: 3, fn: (s) => out(fancyToPlain(s), { mono: false }) }),

  // ----- Compare -----
  pairTool('text', { id: 'text-diff', name: 'Text Diff', desc: 'Compare two texts and highlight what was added and removed', icon: I.diff, group: 'Compare', keywords: 'compare difference changes diff checker',
    labels: ['Original', 'Changed'], sample: [DIFF_A, DIFF_B], fields: [fSeg('mode', 'Compare by', [['lines', 'Lines'], ['words', 'Words'], ['chars', 'Characters']], 'words')], fn: (a, b, o) => diffBlocks(a, b, o.mode) }),
];

export function stripHtml(s: string) {
  const doc = new DOMParser().parseFromString(s, 'text/html');
  doc.querySelectorAll('script,style,noscript,template,head').forEach((e) => e.remove());
  doc.querySelectorAll('br').forEach((e) => e.replaceWith('\n'));
  doc.querySelectorAll('li').forEach((e) => e.prepend('\n• '));
  doc.querySelectorAll('p,div,tr,h1,h2,h3,h4,h5,h6,blockquote,pre,section,article,header,footer,table,ul,ol').forEach((e) => { e.prepend('\n'); e.append('\n'); });
  doc.querySelectorAll('td,th').forEach((e) => e.append('\t'));
  return (doc.body.textContent ?? '').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}
export const straighten = (s: string) => s.replace(/[\u2018\u2019\u201a\u201b\u2032]/g, "'").replace(/[\u201c\u201d\u201e\u201f\u2033]/g, '"')
  .replace(/[\u2013\u2014]/g, (d) => (d === '\u2014' ? '--' : '-')).replace(/\u2026/g, '...').replace(/\u00a0/g, ' ');
export const smarten = (s: string) => s.replace(/(^|[\s([{-])"/g, '$1“').replace(/"/g, '”').replace(/(^|[\s([{-])'/g, '$1‘').replace(/'/g, '’').replace(/--/g, '—').replace(/\.\.\./g, '…');
