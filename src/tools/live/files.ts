// File tools: look inside, compare, rename, pack and unpack files — all on the device.
import { zipSync } from 'fflate';
import { h } from '../../lib/dom';
import { cleanPath, readArchive, tree, type Entry } from '../../lib/archive';
import { baseName, safeName, zipOutputs, type InputFile, type Output } from '../../lib/files';
import { digest } from '../../lib/hash';
import { detect, entropy, extOf, nameFits } from '../../lib/magic';
import { I } from '../icons';
import type { Block, LiveTool } from '../types';
import { fChk, fNum, fSel, fSeg, fText, fail, fileTool, note, out, stats, table } from './kit';

type Opts = Record<string, any>;
const S = 'file';
export const size = (n: number) => (n < 1024 ? `${n} B` : n < 1048576 ? `${(n / 1024).toFixed(1)} KB` : n < 1073741824 ? `${(n / 1048576).toFixed(2)} MB` : `${(n / 1073741824).toFixed(2)} GB`);
const exact = (n: number) => `${n.toLocaleString('en-US')} bytes`;
const two = (n: number) => String(n).padStart(2, '0');
export const when = (d?: Date | number) => { if (d == null) return '—'; const x = typeof d === 'number' ? new Date(d) : d; return Number.isNaN(+x) ? '—' : `${x.getFullYear()}-${two(x.getMonth() + 1)}-${two(x.getDate())} ${two(x.getHours())}:${two(x.getMinutes())}`; };
const pathOf = (f: InputFile) => (f.file as File & { webkitRelativePath?: string }).webkitRelativePath || f.name;
const head = async (f: InputFile, n = 65536) => new Uint8Array(await f.file.slice(0, n).arrayBuffer());
/** Type detection needs the start of the file, and the end for ZIP-based formats. */
const sniff = async (f: InputFile) => (f.size <= 4 * 1048576 ? f.bytes() : (async () => { const a = await head(f, 1048576); const b = new Uint8Array(await f.file.slice(-70000).arrayBuffer()); if (a[0] !== 0x50 || a[1] !== 0x4b) return a; const c = new Uint8Array(a.length + b.length); c.set(a); c.set(b, a.length); return c; })());

// ---------- inspect ----------
const entropyNote = (e: number) => (e > 7.9 ? 'looks random: compressed or encrypted' : e > 7 ? 'dense: compressed media or binary' : e > 4.5 ? 'mixed: program or binary data' : 'low: text or simple data');
const inspector = fileTool(S, { id: 'file-inspector', name: 'File Inspector', desc: 'Everything about a file: its real type, exact size, dates, checksums, text encoding and line endings, and how random its bytes look', icon: I.search, group: 'Inspect', keywords: 'file inspector info properties details type size checksum entropy encoding', accept: 'any', label: 'File',
  fn: async (ctx) => {
    const f = ctx.files[0]; const all = f.size <= 200 * 1048576 ? await f.bytes() : null; const b = all ?? await sniff(f); const k = detect(b); const fits = nameFits(k, f.name);
    const blocks: Block[] = [stats([['Type', k.name], ['Size', `${size(f.size)} (${exact(f.size)})`], ['Name says', extOf(f.name) ? `.${extOf(f.name)}` : 'no extension'], ['Modified', when(f.file.lastModified)]])];
    const rows: [string, string][] = [['File name', f.name], ['Detected type', k.name + (k.detail ? ` (${k.detail})` : '')], ['MIME type', k.mime], ['Kind', k.group], ['MIME the system reported', f.file.type || '—'], ['Usual extensions', k.ext.filter(Boolean).map((e) => `.${e}`).join(', ') || '—']];
    if (all) {
      const e = entropy(all); rows.push(['Entropy', `${e.toFixed(3)} bits per byte (${entropyNote(e)})`]);
      const [sha, md5] = await Promise.all([digest('SHA-256', all), digest('MD5', all)]); rows.push(['SHA-256', sha], ['MD5', md5]);
      if (k.mime.startsWith('text/') || /json|xml|svg|csv|rtf|script|pem|calendar|vcard/.test(k.mime)) {
        const t = new TextDecoder().decode(all); const crlf = (t.match(/\r\n/g) ?? []).length, lf = (t.match(/\n/g) ?? []).length - crlf, cr = (t.match(/\r(?!\n)/g) ?? []).length;
        rows.push(['Text encoding', k.detail ?? 'UTF-8'], ['Lines', String(t ? (t.match(/\r\n|\r|\n/g) ?? []).length + (/[\r\n]$/.test(t) ? 0 : 1) : 0)], ['Characters', [...t].length.toLocaleString('en-US')],
          ['Line endings', crlf && !lf && !cr ? 'Windows (CRLF)' : lf && !crlf && !cr ? 'Unix (LF)' : cr && !lf && !crlf ? 'old Mac (CR)' : crlf + lf + cr ? `mixed (${lf} LF, ${crlf} CRLF, ${cr} CR)` : '—'], ['Ends with a new line', /[\r\n]$/.test(t) ? 'Yes' : 'No']);
      }
    } else blocks.push(note('This file is over 200 MB, so checksums and entropy were skipped.'));
    blocks.push(table(['Property', 'Value'], rows, { name: 'file-info.csv' }));
    blocks.push(out(hexLines(b.subarray(0, 256), 0, 16).join('\n'), { label: 'First bytes', rows: 8, name: 'first-bytes.txt' }));
    if (fits === false) blocks.push(note(`The name ends in .${extOf(f.name)}, but the contents are a ${k.name}. It may have been renamed — open it as .${k.ext[0] || 'bin'} instead.`, 'warn'));
    return blocks;
  } });

const DANGER = new Set(['exe', 'dll', 'scr', 'com', 'bat', 'cmd', 'msi', 'js', 'jse', 'vbs', 'vbe', 'wsf', 'ps1', 'jar', 'apk', 'app', 'sh', 'lnk', 'hta', 'reg', 'cpl', 'pif']);
const typeDetector = fileTool(S, { id: 'file-type-detector', name: 'File Type Detector', desc: 'Find out what files really are from their contents — and spot ones whose name doesn’t match, like a program disguised as a PDF', icon: I.scanEye, group: 'Inspect', keywords: 'file type detector identify magic number mime what is this file extension wrong mismatch', accept: 'any', multiple: true,
  fn: async (ctx) => {
    const rows: string[][] = []; const warn: string[] = []; let mism = 0;
    for (const [i, f] of ctx.files.entries()) {
      ctx.progress(i / ctx.files.length, f.name); const k = detect(await sniff(f)); const fits = nameFits(k, f.name); const ext = extOf(f.name);
      const parts = f.name.toLowerCase().split('.'); const double = parts.length > 2 && DANGER.has(parts[parts.length - 1]) && /^(pdf|docx?|xlsx?|jpe?g|png|txt|mp[34]|zip)$/.test(parts[parts.length - 2]);
      if (fits === false) mism++;
      if (k.group === 'Program' && fits === false) warn.push(`${f.name} is really a program (${k.name}). Don’t open it unless you trust where it came from.`);
      else if (double) warn.push(`${f.name} has two extensions — “.${parts[parts.length - 2]}.${parts[parts.length - 1]}” is a common trick to make a program look like a document.`);
      rows.push([f.name, k.name + (k.detail ? ` (${k.detail})` : ''), k.mime, ext ? `.${ext}` : '—', fits === null ? '?' : fits ? '✓' : `✗ should be .${k.ext.find(Boolean) ?? 'bin'}`]);
    }
    return [stats([['Files', ctx.files.length], ['Name doesn’t match', mism], ['Warnings', warn.length]]), table(['File', 'Really is', 'MIME type', 'Name says', 'Matches'], rows, { name: 'file-types.csv' }), ...warn.map((w) => note(w, 'warn')),
      ...(!mism && !warn.length ? [note(ctx.files.length === 1 ? 'The name matches what the file contains.' : 'Every name matches what the file contains.', 'ok')] : [])];
  } });

// ---------- hex ----------
export function hexLines(b: Uint8Array, base: number, per: number, group = 1): string[] {
  const out: string[] = []; const width = Math.max(8, (base + b.length).toString(16).length);
  for (let o = 0; o < b.length; o += per) {
    const row = b.subarray(o, o + per); let hex = '';
    for (let i = 0; i < per; i++) { hex += i < row.length ? row[i].toString(16).padStart(2, '0') : '  '; if ((i + 1) % group === 0 && i < per - 1) hex += ' '; if ((i + 1) % 8 === 0 && i < per - 1 && group < 8) hex += ' '; }
    out.push(`${(base + o).toString(16).padStart(width, '0')}  ${hex}  ${[...row].map((c) => (c >= 32 && c < 127 ? String.fromCharCode(c) : '.')).join('')}`);
  }
  return out;
}
const parseNum = (s: string) => { const t = String(s ?? '').trim().toLowerCase(); if (!t) return 0; const v = t.startsWith('0x') ? parseInt(t.slice(2), 16) : /^[0-9a-f]+h$/.test(t) ? parseInt(t.slice(0, -1), 16) : Number(t); if (!Number.isFinite(v) || v < 0) fail(`“${s}” isn’t an offset — use a number like 1024 or 0x400`); return Math.floor(v); };
function findAll(b: Uint8Array, pat: Uint8Array, max = 200) { const r: number[] = []; if (!pat.length) return r; outer: for (let i = 0; i + pat.length <= b.length && r.length < max; i++) { for (let j = 0; j < pat.length; j++) if (b[i + j] !== pat[j]) continue outer; r.push(i); } return r; }
const hexViewer = fileTool(S, { id: 'hex-viewer', name: 'Hex Viewer', desc: 'See the raw bytes of any file as hex and text, jump to an offset, and search for text or byte patterns', icon: I.binary, group: 'Inspect', keywords: 'hex viewer editor dump bytes binary offset hexdump xxd', accept: 'any', label: 'File',
  fields: [fText('start', 'Start at (offset, e.g. 0 or 0x400)', '0'), fNum('len', 'Bytes to show', 4096, { min: 16, max: 1048576 }), fSeg('per', 'Bytes per row', [['8', '8'], ['16', '16'], ['32', '32']], '16'), fSeg('group', 'Group', [['1', '1'], ['2', '2'], ['4', '4']], '1'),
    fText('find', 'Find', '', { placeholder: 'text, or hex like 89 50 4E 47' }), fSeg('as', 'Find as', [['text', 'Text'], ['hex', 'Hex bytes']], 'text')],
  fn: async (ctx) => {
    const o = ctx.opts; const f = ctx.files[0]; const per = Number(o.per) || 16; const len = Math.min(1048576, Math.max(16, Number(o.len) || 4096)); let start = parseNum(o.start);
    if (start >= f.size && f.size) fail(`The file is only ${exact(f.size)} long — start before offset ${f.size}`);
    const blocks: Block[] = [];
    if (String(o.find ?? '').length) {
      let pat: Uint8Array;
      if (o.as === 'hex') { const t = String(o.find).replace(/0x/gi, '').replace(/[\s,:-]/g, ''); if (!/^([0-9a-f]{2})+$/i.test(t)) fail('Hex bytes are pairs of 0–9 and A–F, like “89 50 4E 47”'); pat = Uint8Array.from(t.match(/../g)!.map((x) => parseInt(x, 16))); }
      else pat = new TextEncoder().encode(String(o.find));
      if (f.size > 200 * 1048576) blocks.push(note('Searching the first 200 MB only.'));
      const all = f.size > 200 * 1048576 ? await head(f, 200 * 1048576) : await f.bytes(); const hits = findAll(all, pat);
      if (!hits.length) blocks.push(note(`“${o.find}” wasn’t found.`, 'warn'));
      else { if (!parseNum(o.start)) start = Math.floor(hits[0] / per) * per; blocks.push(table(['#', 'Offset (hex)', 'Offset'], hits.map((x, i) => [i + 1, `0x${x.toString(16)}`, x]), { label: `${hits.length}${hits.length === 200 ? '+' : ''} match${hits.length === 1 ? '' : 'es'}` })); }
    }
    const view = new Uint8Array(await f.file.slice(start, start + len).arrayBuffer());
    blocks.unshift(out(hexLines(view, start, per, Number(o.group) || 1).join('\n'), { label: `Offset 0x${start.toString(16)}–0x${(start + view.length).toString(16)} of ${exact(f.size)}`, mono: true, wrap: false, rows: 20, name: `${baseName(f.name)}.hex.txt` }));
    if (start + view.length < f.size) blocks.push(note(`Showing ${exact(view.length)} — raise “Bytes to show” or change the start to see more.`));
    return blocks;
  } });

// ---------- compare ----------
const fileCompare = fileTool(S, { id: 'file-compare', name: 'File Compare', desc: 'Are two files exactly the same? Compare checksums, find the first differing byte, and see a line-by-line diff for text', icon: I.diff, group: 'Compare', keywords: 'file compare diff two files identical same checksum binary compare', accept: 'any', multiple: true, minFiles: 2, label: 'Two files',
  fn: async (ctx) => {
    if (ctx.files.length < 2) fail('Add two files to compare');
    const [A, B] = ctx.files.slice(-2); const [a, b] = await Promise.all([A.bytes(), B.bytes()]); const [ha, hb] = await Promise.all([digest('SHA-256', a), digest('SHA-256', b)]);
    const n = Math.min(a.length, b.length); let first = -1, diff = 0; for (let i = 0; i < n; i++) if (a[i] !== b[i]) { if (first < 0) first = i; diff++; }
    if (first < 0 && a.length !== b.length) first = n;
    const same = ha === hb && a.length === b.length;
    const blocks: Block[] = [note(same ? 'The two files are identical, byte for byte.' : `The files are different${first >= 0 ? `, starting at byte ${first.toLocaleString('en-US')} (0x${first.toString(16)})` : ''}.`, same ? 'ok' : 'warn'),
      stats([['Identical', same ? 'Yes' : 'No'], ['Sizes', a.length === b.length ? `same (${size(a.length)})` : `${size(a.length)} vs ${size(b.length)}`], ['Bytes that differ', same ? '0' : (diff + Math.abs(a.length - b.length)).toLocaleString('en-US')]]),
      table(['', A.name, B.name], [['Size', exact(a.length), exact(b.length)], ['Type', detect(a).name, detect(b).name], ['Modified', when(A.file.lastModified), when(B.file.lastModified)], ['SHA-256', ha, hb]])];
    if (!same && first >= 0) { const s = Math.max(0, Math.floor(first / 16) * 16 - 16); blocks.push(out(['First file:', ...hexLines(a.subarray(s, s + 48), s, 16), '', 'Second file:', ...hexLines(b.subarray(s, s + 48), s, 16)].join('\n'), { label: 'Around the first difference', mono: true, wrap: false, rows: 9 })); }
    const isText = (x: Uint8Array) => { const k = detect(x); return k.mime.startsWith('text/') || /json|xml|csv|svg/.test(k.mime); };
    if (!same && isText(a) && isText(b) && a.length + b.length < 4 * 1048576) { const { diffBlocks } = await import('./text'); blocks.push(...(await diffBlocks(new TextDecoder().decode(a), new TextDecoder().decode(b), 'lines', A.name, B.name))); }
    return blocks;
  } });

const dupes = fileTool(S, { id: 'duplicate-file-finder', name: 'Duplicate File Finder', desc: 'Find files with exactly the same contents (even under different names) and how much space they waste — get a ZIP without the copies', icon: I.copy, group: 'Compare', keywords: 'duplicate file finder same files copies identical dedupe clean up space', accept: 'any', multiple: true,
  fields: [fChk('names', 'Also flag files with the same name but different contents', true)],
  fn: async (ctx) => {
    const fs = ctx.files; if (fs.length < 2) return [note('Add at least two files (or a whole folder) to look for duplicates.')];
    const bySize = new Map<number, InputFile[]>(); for (const f of fs) bySize.set(f.size, [...(bySize.get(f.size) ?? []), f]);
    const groups = new Map<string, InputFile[]>(); let done = 0;
    for (const list of bySize.values()) { if (list.length < 2) continue; for (const f of list) { ctx.progress(done++ / fs.length, f.name); const k = `${f.size}:${await digest('SHA-256', await f.bytes())}`; groups.set(k, [...(groups.get(k) ?? []), f]); } }
    const dup = [...groups.entries()].filter(([, l]) => l.length > 1).sort((x, y) => y[1][0].size * (y[1].length - 1) - x[1][0].size * (x[1].length - 1));
    const wasted = dup.reduce((s, [, l]) => s + l[0].size * (l.length - 1), 0); const extra = new Set(dup.flatMap(([, l]) => l.slice(1)));
    const blocks: Block[] = [stats([['Files', fs.length], ['Duplicate sets', dup.length], ['Extra copies', extra.size], ['Space wasted', size(wasted)]])];
    if (!dup.length) blocks.push(note('No duplicates — every file has different contents.', 'ok'));
    else {
      blocks.push(table(['Set', 'Files', 'Size each', 'Copies', 'SHA-256'], dup.map(([k, l], i) => [i + 1, l.map(pathOf).join('\n'), size(l[0].size), l.length, k.split(':')[1].slice(0, 16) + '…']), { name: 'duplicates.csv' }));
      const keep = fs.filter((f) => !extra.has(f)); const outs: Output[] = []; for (const f of keep) outs.push({ name: pathOf(f), mime: f.file.type || 'application/octet-stream', bytes: await f.bytes() });
      blocks.push({ t: 'file', output: zipOutputs(outs, 'without-duplicates.zip'), label: `${keep.length} files with one copy of each` });
    }
    if (ctx.opts.names) {
      const byName = new Map<string, InputFile[]>(); for (const f of fs) byName.set(f.name.toLowerCase(), [...(byName.get(f.name.toLowerCase()) ?? []), f]);
      const clash = [...byName.values()].filter((l) => l.length > 1 && new Set(l.map((f) => [...groups.entries()].find(([, g]) => g.includes(f))?.[0] ?? f.id)).size > 1);
      if (clash.length) blocks.push(table(['Same name, different contents', 'Sizes'], clash.map((l) => [l.map(pathOf).join('\n'), l.map((f) => size(f.size)).join(', ')]), { label: 'Same name, different contents' }));
    }
    return blocks;
  } });

// ---------- sizes & folders ----------
function bySize(fs: InputFile[]) { return [...fs].sort((a, b) => b.size - a.size); }
const sizeAnalyzer = fileTool(S, { id: 'file-size-analyzer', name: 'File Size Analyzer', desc: 'See which files take up the most space, the total, the average and a breakdown by type', icon: I.chart, group: 'Folders', keywords: 'file size analyzer disk space usage biggest largest files total storage', accept: 'any', multiple: true, folder: true,
  fn: async (ctx) => {
    const fs = ctx.files; const total = fs.reduce((s, f) => s + f.size, 0); const sorted = bySize(fs); const sizes = sorted.map((f) => f.size).reverse(); const mid = sizes.length % 2 ? sizes[(sizes.length - 1) / 2] : (sizes[sizes.length / 2 - 1] + sizes[sizes.length / 2]) / 2;
    const kinds = new Map<string, { n: number; s: number }>(); for (const f of fs) { const k = detect(await head(f, 4096)).group; const g = k === 'Other' ? (extOf(f.name) ? `.${extOf(f.name)}` : 'Other') : k; const v = kinds.get(g) ?? { n: 0, s: 0 }; v.n++; v.s += f.size; kinds.set(g, v); }
    const pct = (n: number) => `${total ? ((n / total) * 100).toFixed(1) : '0.0'}%`;
    return [stats([['Files', fs.length], ['Total', size(total)], ['Average', size(Math.round(total / fs.length))], ['Median', size(Math.round(mid))], ['Largest', size(sorted[0].size)]]),
      table(['Kind', 'Files', 'Size', 'Share'], [...kinds.entries()].sort((a, b) => b[1].s - a[1].s).map(([k, v]) => [k, v.n, size(v.s), pct(v.s)]), { label: 'By kind', name: 'size-by-kind.csv' }),
      table(['File', 'Size', 'Share', 'Bytes'], sorted.slice(0, 500).map((f) => [pathOf(f), size(f.size), pct(f.size), f.size]), { label: sorted.length > 500 ? 'Largest 500 files' : 'Largest first', name: 'file-sizes.csv' }),
      ...(sorted.length > 1 && sorted[0].size > total * 0.5 ? [note(`${sorted[0].name} alone is ${pct(sorted[0].size)} of the total.`)] : [])];
  } });

const folderOverview = fileTool(S, { id: 'folder-overview', name: 'Folder Overview', desc: 'Pick a folder and see its tree, the size of each sub-folder, the biggest and newest files, and what kinds of files it holds', icon: I.folder, group: 'Folders', keywords: 'folder overview directory tree size listing contents summary', accept: 'any', multiple: true, folder: true, label: 'Folder',
  fn: async (ctx) => {
    const fs = ctx.files; const total = fs.reduce((s, f) => s + f.size, 0); const ents = fs.map((f) => ({ path: cleanPath(pathOf(f)) || f.name, size: f.size, f }));
    const roots = new Set(ents.map((e) => e.path.split('/')[0])); const strip = roots.size === 1 && ents.every((e) => e.path.includes('/')); const rootName = strip ? [...roots][0] : null;
    const rel = ents.map((e) => ({ ...e, path: strip ? e.path.slice(rootName!.length + 1) : e.path }));
    const folders = new Map<string, { n: number; s: number }>(); for (const e of rel) { const parts = e.path.split('/'); for (let i = 1; i < parts.length; i++) { const k = parts.slice(0, i).join('/'); const v = folders.get(k) ?? { n: 0, s: 0 }; v.n++; v.s += e.size; folders.set(k, v); } }
    const exts = new Map<string, { n: number; s: number }>(); for (const e of rel) { const x = extOf(e.path) ? `.${extOf(e.path)}` : '(none)'; const v = exts.get(x) ?? { n: 0, s: 0 }; v.n++; v.s += e.size; exts.set(x, v); }
    const newest = [...rel].sort((a, b) => b.f.file.lastModified - a.f.file.lastModified).slice(0, 10);
    const t = tree(rel, size);
    return [stats([['Folder', rootName ?? '(selected files)'], ['Files', fs.length], ['Sub-folders', folders.size], ['Total size', size(total)]]),
      out(`${rootName ? rootName + '/' : '.'}\n${t}`, { label: 'Tree', mono: true, wrap: false, rows: 16, name: `${rootName ?? 'folder'}-tree.txt` }),
      ...(folders.size ? [table(['Sub-folder', 'Files', 'Size'], [...folders.entries()].sort((a, b) => b[1].s - a[1].s).slice(0, 100).map(([k, v]) => [k + '/', v.n, size(v.s)]), { label: 'Biggest sub-folders', name: 'folders.csv' })] : []),
      table(['Extension', 'Files', 'Size'], [...exts.entries()].sort((a, b) => b[1].s - a[1].s).map(([k, v]) => [k, v.n, size(v.s)]), { label: 'File types', name: 'types.csv' }),
      table(['File', 'Size'], bySize(fs).slice(0, 10).map((f) => [rel.find((e) => e.f === f)!.path, size(f.size)]), { label: 'Biggest files' }),
      table(['File', 'Modified'], newest.map((e) => [e.path, when(e.f.file.lastModified)]), { label: 'Recently changed' })];
  } });

// ---------- rename ----------
const caseOf = (s: string, c: string) => c === 'lower' ? s.toLowerCase() : c === 'upper' ? s.toUpperCase() : c === 'title' ? s.toLowerCase().replace(/(^|[\s_-])(\p{L})/gu, (_m, a, b) => a + b.toUpperCase()) : c === 'slug' ? s.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'file' : s;
export function renameAll(names: { name: string; date: number; size: number }[], o: Opts): string[] {
  const start = Number(o.start ?? 1) || 0, pad = Math.max(1, Math.min(8, Number(o.pad) || 1)); let re: RegExp | null = null;
  if (o.find && o.regex) { try { re = new RegExp(o.find, 'g'); } catch { fail('That find pattern isn’t a valid regular expression'); } }
  return names.map((x, i) => {
    const dot = x.name.lastIndexOf('.'); const stem = dot > 0 ? x.name.slice(0, dot) : x.name; const ext = dot > 0 ? x.name.slice(dot + 1) : ''; const d = new Date(x.date);
    let s = String(o.pattern || '{name}').replace(/\{(name|n|ext|date|time|size|original)\}/g, (_m, k) => k === 'name' ? stem : k === 'original' ? x.name : k === 'n' ? String(start + i).padStart(pad, '0') : k === 'ext' ? ext : k === 'date' ? `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}` : k === 'time' ? `${two(d.getHours())}${two(d.getMinutes())}${two(d.getSeconds())}` : String(x.size));
    if (o.find) s = re ? s.replace(re, o.replace ?? '') : s.split(String(o.find)).join(o.replace ?? '');
    s = caseOf(s, o.case); const e2 = o.extCase === 'lower' ? ext.toLowerCase() : o.extCase === 'upper' ? ext.toUpperCase() : ext;
    const keepExt = !/\{ext\}|\{original\}/.test(String(o.pattern || '')) && ext;
    return safeName(keepExt ? `${s}.${e2}` : s);
  });
}
const batchRename = fileTool(S, { id: 'batch-rename', name: 'Batch Rename', desc: 'Rename many files at once with a pattern — numbers, dates, find and replace, letter case — preview, then download them as a ZIP', icon: I.textEdit, group: 'Organise', keywords: 'batch rename bulk rename files pattern numbering sequence find replace lowercase', accept: 'any', multiple: true,
  fields: [fText('pattern', 'New name ({name} {n} {date} {time} {ext} {size})', '{name}'), fNum('start', 'Numbers start at', 1, { min: 0 }), fNum('pad', 'Digits in numbers', 2, { min: 1, max: 8 }),
    fText('find', 'Find', ''), fText('replace', 'Replace with', ''), fChk('regex', 'Find is a regular expression', false),
    fSel('case', 'Letter case', [['keep', 'Keep'], ['lower', 'lower case'], ['upper', 'UPPER CASE'], ['title', 'Title Case'], ['slug', 'url-friendly-slug']], 'keep'), fSel('extCase', 'Extension', [['keep', 'Keep'], ['lower', 'lower case'], ['upper', 'UPPER CASE']], 'lower'),
    fSel('order', 'Number in this order', [['picked', 'As picked'], ['name', 'By name'], ['date', 'By date modified'], ['size', 'By size']], 'picked')],
  fn: async (ctx) => {
    const o = ctx.opts; const fs = [...ctx.files]; if (o.order === 'name') fs.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true })); else if (o.order === 'date') fs.sort((a, b) => a.file.lastModified - b.file.lastModified); else if (o.order === 'size') fs.sort((a, b) => a.size - b.size);
    const names = renameAll(fs.map((f) => ({ name: f.name, date: f.file.lastModified, size: f.size })), o);
    const seen = new Map<string, number>(); const clashes = names.filter((n) => { const k = n.toLowerCase(); seen.set(k, (seen.get(k) ?? 0) + 1); return seen.get(k)! > 1; }).length;
    const outs: Output[] = []; for (const [i, f] of fs.entries()) outs.push({ name: names[i], mime: f.file.type || 'application/octet-stream', bytes: await f.bytes() });
    return [{ t: 'file', output: zipOutputs(outs, 'renamed-files.zip'), label: `${fs.length} renamed file${fs.length === 1 ? '' : 's'} (ZIP)` }, stats([['Files', fs.length], ['Changed', names.filter((n, i) => n !== fs[i].name).length], ['Clashes', clashes]]),
      table(['Before', 'After'], fs.map((f, i) => [f.name, names[i]]), { name: 'renames.csv' }), ...(clashes ? [note(`${clashes} name${clashes === 1 ? ' is' : 's are'} used twice — the ZIP adds “-2”, “-3”… Add {n} to the pattern to keep them apart.`, 'warn')] : [])];
  } });

// ---------- archives ----------
async function open(f: InputFile) { if (f.size > 1024 * 1048576) fail('This archive is over 1 GB — too big to open on this device'); return readArchive(await f.bytes(), f.name); }
const archiveStats = (a: Awaited<ReturnType<typeof readArchive>>, f: InputFile) => { const files = a.entries.filter((e) => !e.dir); const total = files.reduce((s, e) => s + e.size, 0); return stats([['Format', a.kind.toUpperCase()], ['Files', files.length], ['Folders', new Set(files.flatMap((e) => e.path.split('/').slice(0, -1).map((_, i, p) => p.slice(0, i + 1).join('/')))).size], ['Unpacked', size(total)], ['Packed', `${size(f.size)}${total ? ` (${Math.round((f.size / total) * 100)}%)` : ''}`]]); };
const extractor = fileTool(S, { id: 'zip-extractor', name: 'ZIP Extractor', desc: 'Unpack ZIP, TAR, TAR.GZ and GZ archives on your device and save the files you need — safely, with no paths outside the folder', icon: I.archive, group: 'Archives', keywords: 'zip extractor unzip extract open archive tar gz tgz decompress unpack', accept: 'zip', label: 'Archive',
  fields: [fText('only', 'Only files whose path contains', ''), fChk('flat', 'Ignore folders (all files side by side)', false)],
  fn: async (ctx) => {
    const f = ctx.files[0]; const a = await open(f); const want = String(ctx.opts.only ?? '').toLowerCase();
    const files = a.entries.filter((e) => !e.dir && !e.link && (!want || e.path.toLowerCase().includes(want)));
    if (!a.entries.length) return [note('This archive is empty.', 'warn')];
    if (!files.length) return [archiveStats(a, f), note(`No files match “${ctx.opts.only}”.`, 'warn')];
    const outs: Output[] = []; const skipped: string[] = [];
    for (const [i, e] of files.entries()) { ctx.progress(i / files.length, e.path); try { outs.push({ name: ctx.opts.flat ? e.path.split('/').pop()! : e.path, mime: 'application/octet-stream', bytes: await e.data() }); } catch (err: any) { skipped.push(`${e.path}: ${err.message}`); } }
    const blocks: Block[] = [archiveStats(a, f)];
    if (outs.length > 1) blocks.push({ t: 'file', output: zipOutputs(outs, `${baseName(f.name.replace(/\.tar$/i, ''))}-files.zip`), label: `All ${outs.length} files${a.kind === 'zip' ? '' : ' as a ZIP'}` });
    blocks.push(...outs.slice(0, 40).map((x): Block => ({ t: 'file', output: { ...x, name: safeName(x.name.split('/').pop()!) }, label: x.name })));
    if (outs.length > 40) blocks.push(note(`Showing 40 of ${outs.length} files one by one — the ZIP above has all of them.`));
    blocks.push(table(['File', 'Size', 'Modified'], files.slice(0, 2000).map((e) => [e.path, size(e.size), when(e.date)]), { name: 'contents.csv' }));
    return [...blocks, ...a.notes.map((n) => note(n, 'warn')), ...skipped.map((s) => note(s, 'warn'))];
  } });

const LEVELS: [string, string][] = [['0', 'Store only (fastest)'], ['6', 'Normal'], ['9', 'Smallest']];
const creator = fileTool(S, { id: 'zip-creator', name: 'ZIP Creator', desc: 'Pack files or a whole folder into one ZIP on your device — choose the compression and the folder name inside', icon: I.zip, group: 'Archives', keywords: 'zip creator compress files folder archive make zip pack', accept: 'any', multiple: true, folder: true,
  fields: [fText('name', 'ZIP file name', 'archive'), fSel('level', 'Compression', LEVELS, '6'), fText('dir', 'Put everything in a folder named (optional)', ''), fChk('paths', 'Keep folder structure', true)],
  fn: async (ctx) => {
    const o = ctx.opts; const entries: Record<string, [Uint8Array, { level: 0 | 6 | 9; mtime: Date }]> = {}; let raw = 0; const used = new Set<string>(); const pre = cleanPath(String(o.dir ?? '')); const level = Number(o.level) as 0 | 6 | 9;
    for (const [i, f] of ctx.files.entries()) {
      ctx.progress(i / ctx.files.length, f.name); let p = cleanPath(o.paths ? pathOf(f) : f.name) || f.name; if (pre) p = `${pre}/${p}`;
      let q = p, k = 1; while (used.has(q.toLowerCase())) q = p.replace(/(\.[^./]+)?$/, `-${++k}$1`); used.add(q.toLowerCase());
      const b = await f.bytes(); raw += b.length;
      // Already-compressed files gain nothing from deflate; store them to save time.
      const packed = /^(Image|Video|Audio|Archive)$/.test(detect(b.subarray(0, 4096)).group) && !/svg|bmp|tiff|wav|tar|x-icon/.test(detect(b.subarray(0, 4096)).mime);
      entries[q] = [b, { level: packed ? 0 : level, mtime: new Date(Math.max(Date.UTC(1980, 0, 2), f.file.lastModified || Date.now())) }];
    }
    const zip = zipSync(entries); const name = safeName(String(o.name || 'archive').replace(/\.zip$/i, '')) + '.zip';
    return [{ t: 'file', output: { name, mime: 'application/zip', bytes: zip }, label: `${ctx.files.length} file${ctx.files.length === 1 ? '' : 's'}` },
      stats([['Files', ctx.files.length], ['Original', size(raw)], ['ZIP', size(zip.length)], ['Saved', raw ? `${Math.max(0, Math.round((1 - zip.length / raw) * 100))}%` : '0%']]),
      table(['In the ZIP', 'Size'], Object.entries(entries).slice(0, 500).map(([k, [b]]) => [k, size(b.length)]), { name: 'zip-contents.csv' })];
  } });

const PREVIEW = 262144;
const browser = fileTool(S, { id: 'archive-browser', name: 'Archive Browser', desc: 'Look inside ZIP, TAR and TAR.GZ archives without unpacking: folder tree, sizes, compression, dates — tap a file to preview or save it', icon: I.folder, group: 'Archives', keywords: 'archive browser zip viewer list contents tar look inside preview files', accept: 'zip', label: 'Archive',
  fields: [fSel('sort', 'Sort by', [['path', 'Path'], ['size', 'Size (largest first)'], ['date', 'Date (newest first)']], 'path')],
  fn: async (ctx) => {
    const f = ctx.files[0]; const a = await open(f); if (!a.entries.length) return [note('This archive is empty.', 'warn')];
    const files = a.entries.filter((e) => !e.dir); const sorted = [...files].sort(ctx.opts.sort === 'size' ? (x, y) => y.size - x.size : ctx.opts.sort === 'date' ? (x, y) => (+(y.date ?? 0)) - (+(x.date ?? 0)) : (x, y) => x.path.localeCompare(y.path, undefined, { numeric: true }));
    const pane = h('div', { class: 'arch-preview', id: 'arch-preview', 'aria-live': 'polite' }, h('p', { class: 'muted small' }, 'Tap a file to preview it.'));
    let url: string | null = null;
    const show = async (e: Entry) => {
      if (url) URL.revokeObjectURL(url); url = null; pane.replaceChildren(h('p', { class: 'muted small' }, 'Opening…'));
      try {
        const b = await e.data(); const k = detect(b); const name = e.path.split('/').pop()!;
        const save = h('button', { class: 'btn secondary sm', type: 'button', onclick: async () => { const { saveOutput } = await import('../../lib/files'); await saveOutput({ name: safeName(name), mime: k.mime, bytes: b }); } }, 'Save this file');
        const headLine = h('p', { class: 'small' }, h('strong', null, e.path), ` · ${size(b.length)} · ${k.name}`);
        if (k.group === 'Image' && /png|jpeg|gif|webp|bmp|avif|svg/.test(k.mime)) { url = URL.createObjectURL(new Blob([b as Uint8Array<ArrayBuffer>], { type: k.mime })); pane.replaceChildren(headLine, h('img', { class: 'out-img checker', src: url, alt: name }), save); }
        else if (k.mime.startsWith('text/') || /json|xml|csv|javascript|script|pem|calendar|vcard/.test(k.mime)) pane.replaceChildren(headLine, h('pre', { class: 'arch-text mono' }, new TextDecoder().decode(b.subarray(0, PREVIEW)) + (b.length > PREVIEW ? '\n…' : '')), save);
        else pane.replaceChildren(headLine, h('pre', { class: 'arch-text mono' }, hexLines(b.subarray(0, 512), 0, 16).join('\n')), save);
      } catch (err: any) { pane.replaceChildren(h('p', { class: 'small' }, err.message)); }
    };
    const list = h('ul', { class: 'arch-list', role: 'list' }, ...sorted.slice(0, 3000).map((e) => h('li', null, h('button', { class: 'arch-item', type: 'button', 'data-path': e.path, onclick: () => show(e) },
      h('span', { class: 'arch-name' }, e.path), h('span', { class: 'mono small muted' }, [size(e.size), e.csize != null && e.size && e.csize < e.size ? `packed to ${Math.max(1, Math.round((e.csize / e.size) * 100))}%` : '', e.encrypted ? 'locked' : ''].filter(Boolean).join(' · '))))));
    return [archiveStats(a, f), { t: 'node', el: h('div', { class: 'arch-browser' }, list, pane), label: 'Files' }, out(tree(a.entries, size), { label: 'Folder tree', mono: true, wrap: false, rows: 12, name: 'archive-tree.txt' }),
      table(['File', 'Size', 'Packed', 'Method', 'Modified'], sorted.slice(0, 2000).map((e) => [e.path, size(e.size), e.csize != null ? size(e.csize) : '—', e.method ?? '—', when(e.date)]), { name: 'archive-contents.csv' }),
      ...(a.comment ? [out(a.comment, { label: 'Archive comment', rows: 3 })] : []), ...a.notes.map((n) => note(n, 'warn'))];
  } });

// ---------- batch images ----------
const batchImages = fileTool(S, { id: 'batch-image-processor', name: 'Batch Image Processor', desc: 'Resize, crop, rotate, convert and rename a whole set of images in one go, then download them as a ZIP', icon: I.images, group: 'Organise', keywords: 'batch image processor bulk resize convert rename rotate crop many photos at once', accept: 'image', multiple: true,
  fields: [fSel('resize', 'Resize', [['none', 'Keep size'], ['long', 'Longest side'], ['w', 'Width'], ['h', 'Height']], 'long'), fNum('px', 'Pixels', 1600, { min: 1, max: 20000, showIf: (o) => o.resize !== 'none' }), fChk('up', 'Allow making images bigger', false, { showIf: (o) => o.resize !== 'none' }),
    fSel('ratio', 'Crop to', [['none', 'No crop'], ['1:1', 'Square 1:1'], ['4:5', '4:5'], ['3:2', '3:2'], ['4:3', '4:3'], ['16:9', '16:9'], ['9:16', '9:16']], 'none'),
    fSel('rot', 'Rotate', [['0', 'No'], ['90', '90° right'], ['180', '180°'], ['270', '90° left']], '0'), fSel('flip', 'Flip', [['none', 'No'], ['h', 'Mirror'], ['v', 'Upside down']], 'none'), fChk('gray', 'Black and white', false),
    fSel('fmt', 'Save as', [['same', 'Same as original'], ['jpg', 'JPG'], ['png', 'PNG'], ['webp', 'WebP']], 'jpg'), fNum('q', 'Quality (JPG, WebP)', 85, { min: 10, max: 100 }), fText('pattern', 'File names ({name} {n} {date})', '{name}')],
  fn: async (ctx) => {
    const o = ctx.opts; const img = await import('../../lib/img'); const core = await import('./image-core');
    const names = renameAll(ctx.files.map((f) => ({ name: f.name, date: f.file.lastModified, size: f.size })), { pattern: o.pattern, start: 1, pad: String(ctx.files.length).length, case: 'keep', extCase: 'lower' });
    const outs: (Output & { blob: Blob; w: number; h: number })[] = []; const rows: string[][] = [];
    for (const [i, f] of ctx.files.entries()) {
      ctx.progress(i / ctx.files.length, f.name); const src = await img.decode(f.file, f.name); let c: HTMLCanvasElement = img.draw(src).c;
      if (o.ratio !== 'none') { const [a, b] = String(o.ratio).split(':').map(Number); const r = core.ratioRect(c.width, c.height, a / b); c = core.crop(c, r.x, r.y, r.w, r.h); }
      if (o.rot !== '0') c = core.rotate(c, Number(o.rot)); if (o.flip !== 'none') c = core.flip(c, o.flip === 'h', o.flip === 'v');
      if (o.resize !== 'none') { const P = Number(o.px); const s = o.resize === 'long' ? P / Math.max(c.width, c.height) : o.resize === 'w' ? P / c.width : P / c.height; if (s < 1 || o.up) c = img.resample(c, Math.max(1, Math.round(c.width * s)), Math.max(1, Math.round(c.height * s))); }
      if (o.gray) { const d = img.data(c); img.mapRgb(d, (r, g, b) => { const v = img.lum(r, g, b); return [v, v, v]; }); c = img.fromData(d); }
      const fmt = o.fmt === 'same' ? core.pickFmt({ fmt: 'same' }, f, c) : o.fmt; const { blob, ext } = await img.encode(c, fmt, Number(o.q) || 85);
      const name = `${baseName(names[i])}.${ext}`; outs.push({ name, mime: blob.type, bytes: new Uint8Array(await blob.arrayBuffer()), blob, w: c.width, h: c.height });
      rows.push([f.name, name, `${src.width}×${src.height} → ${c.width}×${c.height}`, `${size(f.size)} → ${size(blob.size)}`]); src.close();
    }
    const before = ctx.files.reduce((s, f) => s + f.size, 0), after = outs.reduce((s, x) => s + x.bytes.length, 0);
    return [{ t: 'file', output: zipOutputs(outs, 'processed-images.zip'), label: `${outs.length} image${outs.length === 1 ? '' : 's'} (ZIP)` }, stats([['Images', outs.length], ['Before', size(before)], ['After', size(after)]]),
      table(['Original', 'New name', 'Size', 'File'], rows, { name: 'processed.csv' }), ...outs.slice(0, 4).map((x): Block => ({ t: 'image', blob: x.blob, name: x.name, label: x.name, width: x.w, height: x.h }))];
  } });

export const FILE_TOOLS: LiveTool[] = [inspector, typeDetector, hexViewer, fileCompare, dupes, sizeAnalyzer, folderOverview, batchRename, batchImages, extractor, creator, browser];
