// Developer tools: regex, JSON, YAML, XML, SQL, JWT, formatters and mock data.
import { h } from '../../lib/dom';
import { I } from '../icons';
import type { Block, LiveTool } from '../types';
import { readGrid, toCSV, toRecords, typed, DELIMS } from './csv';
import { b64ToBytes, bytesToB64 } from './dev-encode';
import { fArea, fChk, fNum, fSel, fSeg, fText, fail, formTool, lines, note, out, pairTool, rng, stats, table, textTool } from './kit';

const T = (d: Parameters<typeof textTool>[1]) => textTool('dev', d);
const enc = new TextEncoder();

// ---------- regex, run in a worker so a runaway pattern can't freeze the app ----------
type Match = { i: number; m: string; g: (string | null)[]; n: Record<string, string> | null };
const REGEX_WORKER = `onmessage = (e) => {
  const { p, f, t, op, r } = e.data;
  try {
    const re = new RegExp(p, f);
    if (op === 'replace') return postMessage({ ok: true, v: t.replace(re, r) });
    if (op === 'split') return postMessage({ ok: true, v: t.split(re) });
    const list = [];
    if (re.global || re.sticky) { for (const m of t.matchAll(re)) { list.push({ i: m.index, m: m[0], g: m.slice(1).map((x) => x ?? null), n: m.groups ? { ...m.groups } : null }); if (list.length >= 10000) break; } }
    else { const m = re.exec(t); if (m) list.push({ i: m.index, m: m[0], g: m.slice(1).map((x) => x ?? null), n: m.groups ? { ...m.groups } : null }); }
    postMessage({ ok: true, v: list });
  } catch (err) { postMessage({ ok: false, error: String(err && err.message || err) }); }
};`;
let worker: Worker | null = null;
let workerUrl = '';
export function regexRun<R>(op: 'match' | 'replace' | 'split', p: string, f: string, t: string, r = ''): Promise<R> {
  if (!workerUrl) workerUrl = URL.createObjectURL(new Blob([REGEX_WORKER], { type: 'text/javascript' }));
  const w = worker ?? (worker = new Worker(workerUrl));
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => { w.terminate(); worker = null; reject(new (class extends Error {})('x')); }, 2500);
    w.onmessage = (e) => { clearTimeout(timer); if (e.data.ok) resolve(e.data.v); else reject(Object.assign(new Error(e.data.error), { bad: true })); };
    w.postMessage({ p, f, t, op, r });
  }).catch((e) => fail(e.bad ? `That pattern isn’t valid: ${e.message.replace(/^Invalid regular expression: /, '')}` : 'The pattern took too long on this text (it backtracks too much), so it was stopped.')) as Promise<R>;
}
const flagsOf = (o: Record<string, any>) => ['g', 'i', 'm', 's', 'u', 'y'].filter((f) => o[`f_${f}`]).join('');
const FLAG_FIELDS = [fChk('f_g', 'g · find all matches', true), fChk('f_i', 'i · ignore case', false), fChk('f_m', 'm · ^ and $ match each line', false), fChk('f_s', 's · dot matches newlines', false), fChk('f_u', 'u · Unicode', true)];

function highlight(text: string, ms: Match[]) {
  const pre = h('pre', { class: 'diff-view regex-hl' });
  let last = 0;
  for (const m of ms.slice(0, 3000)) {
    if (m.i < last) continue;
    pre.append(text.slice(last, m.i), h('mark', { title: `#${ms.indexOf(m) + 1} at ${m.i}` }, m.m || '∅'));
    last = m.i + m.m.length;
  }
  pre.append(text.slice(last));
  return pre;
}

export const REGEX_PATTERNS: [string, string, string, string][] = [
  ['Email address', '[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\\.[A-Za-z]{2,}', 'jane.doe@example.com', 'Common'],
  ['URL (http/https)', 'https?:\\/\\/[^\\s/$.?#].[^\\s]*', 'https://example.com/path?q=1', 'Common'],
  ['Domain name', '(?:[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?\\.)+[a-zA-Z]{2,}', 'sub.example.co.uk', 'Web'],
  ['IPv4 address', '\\b(?:(?:25[0-5]|2[0-4]\\d|1?\\d?\\d)\\.){3}(?:25[0-5]|2[0-4]\\d|1?\\d?\\d)\\b', '192.168.1.254', 'Network'],
  ['IPv6 address (full or compressed)', '(?:[0-9a-fA-F]{1,4}:){7}[0-9a-fA-F]{1,4}|(?:[0-9a-fA-F]{1,4}:){1,7}:|(?:[0-9a-fA-F]{1,4}:){1,6}:[0-9a-fA-F]{1,4}|::(?:[0-9a-fA-F]{1,4}:){0,5}[0-9a-fA-F]{1,4}|::', '2001:db8::8a2e:370:7334', 'Network'],
  ['MAC address', '(?:[0-9A-Fa-f]{2}[:-]){5}[0-9A-Fa-f]{2}', '00:1A:2B:3C:4D:5E', 'Network'],
  ['Hex colour', '#(?:[0-9a-fA-F]{3,4}){1,2}\\b', '#ff8800', 'Web'],
  ['UUID', '[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-8][0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}', '123e4567-e89b-42d3-a456-426614174000', 'IDs'],
  ['Date (YYYY-MM-DD)', '\\d{4}-(?:0[1-9]|1[0-2])-(?:0[1-9]|[12]\\d|3[01])', '2024-02-29', 'Dates'],
  ['Date (DD/MM/YYYY)', '(?:0[1-9]|[12]\\d|3[01])\\/(?:0[1-9]|1[0-2])\\/\\d{4}', '31/12/2024', 'Dates'],
  ['Time (24h HH:MM[:SS])', '(?:[01]\\d|2[0-3]):[0-5]\\d(?::[0-5]\\d)?', '23:59:07', 'Dates'],
  ['ISO 8601 date-time', '\\d{4}-\\d\\d-\\d\\dT\\d\\d:\\d\\d:\\d\\d(?:\\.\\d+)?(?:Z|[+-]\\d\\d:\\d\\d)', '2024-03-01T14:30:00Z', 'Dates'],
  ['Phone (international)', '\\+?\\d{1,3}[\\s.-]?\\(?\\d{1,4}\\)?[\\s.-]?\\d{3,4}[\\s.-]?\\d{3,4}', '+1 (555) 123-4567', 'Common'],
  ['US ZIP code', '\\b\\d{5}(?:-\\d{4})?\\b', '90210-1234', 'Postal'],
  ['UK postcode', '\\b[A-Z]{1,2}\\d[A-Z\\d]? ?\\d[A-Z]{2}\\b', 'SW1A 1AA', 'Postal'],
  ['India PIN code', '\\b[1-9]\\d{5}\\b', '110001', 'Postal'],
  ['Credit card number', '\\b(?:\\d[ -]?){13,19}\\b', '4111 1111 1111 1111', 'Finance'],
  ['IBAN', '\\b[A-Z]{2}\\d{2}[A-Z0-9]{11,30}\\b', 'GB82WEST12345698765432', 'Finance'],
  ['India PAN', '\\b[A-Z]{5}\\d{4}[A-Z]\\b', 'ABCPE1234F', 'Finance'],
  ['India GSTIN', '\\b\\d{2}[A-Z]{5}\\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]\\b', '27ABCPE1234F1Z5', 'Finance'],
  ['Price / money', '[$€£¥₹]\\s?\\d{1,3}(?:[,.]\\d{3})*(?:[.,]\\d{2})?', '$1,299.99', 'Finance'],
  ['Integer', '[-+]?\\b\\d+\\b', '-42', 'Numbers'],
  ['Decimal number', '[-+]?(?:\\d+\\.?\\d*|\\.\\d+)(?:[eE][-+]?\\d+)?', '3.14e-2', 'Numbers'],
  ['Percentage', '[-+]?\\d+(?:\\.\\d+)?%', '12.5%', 'Numbers'],
  ['Semantic version', '\\bv?(?:0|[1-9]\\d*)\\.(?:0|[1-9]\\d*)\\.(?:0|[1-9]\\d*)(?:-[0-9A-Za-z.-]+)?(?:\\+[0-9A-Za-z.-]+)?\\b', 'v1.4.0-beta.2', 'Code'],
  ['Hashtag', '#[\\p{L}\\p{N}_]+', '#offline', 'Social'],
  ['@mention', '@[A-Za-z0-9_]{1,30}', '@offlinetools', 'Social'],
  ['Username (3–16, letters, digits, _ -)', '^[a-zA-Z0-9_-]{3,16}$', 'jane_doe-99', 'Validation'],
  ['Strong password (8+, upper, lower, digit, symbol)', '^(?=.*[a-z])(?=.*[A-Z])(?=.*\\d)(?=.*[^\\w\\s]).{8,}$', 'Str0ng!Pass', 'Validation'],
  ['URL slug', '^[a-z0-9]+(?:-[a-z0-9]+)*$', 'my-blog-post-2', 'Validation'],
  ['HTML tag', '<\\/?[a-zA-Z][^>]*>', '<div class="x">', 'Code'],
  ['HTML comment', '<!--[\\s\\S]*?-->', '<!-- note -->', 'Code'],
  ['JWT', 'eyJ[A-Za-z0-9_-]+\\.eyJ[A-Za-z0-9_-]+\\.[A-Za-z0-9_-]*', 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.sig', 'Code'],
  ['Base64 string', '^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$', 'SGVsbG8=', 'Code'],
  ['File extension', '\\.([A-Za-z0-9]{1,8})$', 'report.final.pdf', 'Code'],
  ['Trailing whitespace', '[ \\t]+$', 'line with spaces   ', 'Text'],
  ['Duplicate word', '\\b(\\w+)\\s+\\1\\b', 'the the', 'Text'],
  ['Blank line', '^\\s*$', '', 'Text'],
  ['Non-ASCII character', '[^\\x00-\\x7F]', 'café', 'Text'],
  ['Emoji', '\\p{Extended_Pictographic}', '😀', 'Text'],
  ['Latitude, longitude', '[-+]?(?:[1-8]?\\d(?:\\.\\d+)?|90(?:\\.0+)?),\\s*[-+]?(?:180(?:\\.0+)?|(?:1[0-7]\\d|[1-9]?\\d)(?:\\.\\d+)?)', '51.5074, -0.1278', 'Common'],
];

// ---------- JSON helpers ----------
/** Find where JSON stops being valid: [index, reason] or null. (Browsers word this differently, some with no position.) */
export function jsonErrorAt(s: string): [number, string] | null {
  let i = 0;
  const ws = () => { while (i < s.length && ' \t\n\r'.includes(s[i])) i++; };
  const bad = (why: string): never => { throw [i, why]; };
  const lit = (w: string) => { if (s.startsWith(w, i)) i += w.length; else bad(`unexpected ${s[i] ? `“${s[i]}”` : 'end of input'}`); };
  const str = () => {
    i++;
    while (i < s.length && s[i] !== '"') {
      if (s[i] === '\\') { i++; if (s[i] === 'u') { if (!/^[0-9a-fA-F]{4}$/.test(s.slice(i + 1, i + 5))) bad('bad \\u escape'); i += 5; continue; } if (!'"\\/bfnrt'.includes(s[i] ?? '')) bad('bad escape'); i++; continue; }
      if (s.charCodeAt(i) < 32) bad('unescaped control character in a string (use \\n for new lines)');
      i++;
    }
    if (s[i] !== '"') bad('a string is never closed'); i++;
  };
  const num = () => { const m = s.slice(i).match(/^-?(0|[1-9]\d*)(\.\d+)?([eE][+-]?\d+)?/); if (!m || !m[0] || m[0] === '-') bad('bad number'); i += m![0].length; };
  const val = (): void => {
    ws(); const c = s[i];
    if (c === '{') { i++; ws(); if (s[i] === '}') { i++; return; } for (;;) { ws(); if (s[i] !== '"') bad(s[i] === '}' ? 'trailing comma before }' : s[i] === "'" ? 'keys and strings need double quotes, not single quotes' : `expected a "quoted" key, found ${s[i] ? `“${s[i]}”` : 'the end'}`); str(); ws(); if (s[i] !== ':') bad('expected : after the key'); i++; val(); ws(); if (s[i] === ',') { i++; continue; } if (s[i] === '}') { i++; return; } bad(`expected , or } but found ${s[i] ? `“${s[i]}”` : 'the end'}`); } }
    if (c === '[') { i++; ws(); if (s[i] === ']') { i++; return; } for (;;) { ws(); if (s[i] === ']') bad('trailing comma before ]'); val(); ws(); if (s[i] === ',') { i++; continue; } if (s[i] === ']') { i++; return; } bad(`expected , or ] but found ${s[i] ? `“${s[i]}”` : 'the end'}`); } }
    if (c === '"') return str();
    if (c === 't') return lit('true'); if (c === 'f') return lit('false'); if (c === 'n') return lit('null');
    if (c === '-' || (c >= '0' && c <= '9')) return num();
    if (c === "'") bad('use double quotes " for strings, not single quotes');
    bad(c === undefined ? 'unexpected end of input' : `unexpected “${c}”`);
  };
  try { val(); ws(); if (i < s.length) bad(`unexpected “${s[i]}” after the end of the JSON`); return null; } catch (e) { if (Array.isArray(e)) return e as [number, string]; throw e; }
}
export function lineCol(s: string, pos: number) { const before = s.slice(0, pos); return { line: before.split('\n').length, col: pos - before.lastIndexOf('\n') }; }
export function parseJSON(s: string, what = 'JSON') {
  if (!s.trim()) fail(`Paste some ${what} first`);
  try { return JSON.parse(s); }
  catch (e) {
    const at = jsonErrorAt(s.replace(/^\ufeff/, ''));
    if (at) { const { line, col } = lineCol(s, at[0]); fail(`That isn’t valid ${what}: ${at[1]} at line ${line}, column ${col}`); }
    return fail(`That isn’t valid ${what}: ${String((e as Error).message)}`);
  }
}
export function sortKeys(v: any, deep = true, desc = false): any {
  if (Array.isArray(v)) return deep ? v.map((x) => sortKeys(x, deep, desc)) : v;
  if (v && typeof v === 'object') {
    const keys = Object.keys(v).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }) * (desc ? -1 : 1));
    return Object.fromEntries(keys.map((k) => [k, deep ? sortKeys(v[k], deep, desc) : v[k]]));
  }
  return v;
}
export function flatten(v: any, sep = '.', arrays = 'dot', prefix = '', res: Record<string, any> = {}) {
  if (v && typeof v === 'object' && (Array.isArray(v) ? v.length : Object.keys(v).length)) {
    for (const [k, x] of Object.entries(v)) {
      const key = Array.isArray(v) && arrays === 'brackets' ? `${prefix}[${k}]` : prefix ? `${prefix}${sep}${k}` : k;
      flatten(x, sep, arrays, key, res);
    }
  } else if (prefix) res[prefix] = v;
  else return v;
  return res;
}
export function unflatten(o: Record<string, any>, sep = '.') {
  if (!o || typeof o !== 'object' || Array.isArray(o)) fail('Unflatten needs an object of "path": value pairs');
  const root: any = {};
  for (const [path, val] of Object.entries(o)) {
    const parts = path.replace(/\[(\d+)\]/g, `${sep}$1`).split(sep).filter((p) => p !== '');
    let cur = root;
    parts.forEach((p, i) => {
      if (i === parts.length - 1) { cur[p] = val; return; }
      if (cur[p] == null || typeof cur[p] !== 'object') cur[p] = /^\d+$/.test(parts[i + 1]) ? [] : {};
      cur = cur[p];
    });
  }
  const fix = (x: any): any => {
    if (x && typeof x === 'object') {
      const ks = Object.keys(x);
      if (!Array.isArray(x) && ks.length && ks.every((k, i) => String(i) === k)) return ks.map((k) => fix(x[k]));
      for (const k of ks) x[k] = fix(x[k]);
    }
    return x;
  };
  return fix(root);
}

/** Infer TypeScript interfaces from a JSON sample. */
export function jsonToTs(v: any, root = 'Root', useType = false, optionalNull = true) {
  const decls: string[] = []; const names = new Set<string>();
  const pascal = (s: string) => (s.replace(/[^A-Za-z0-9]+(.)?/g, (_, c) => (c ? c.toUpperCase() : '')).replace(/^./, (c) => c.toUpperCase()) || 'Item').replace(/^\d/, '_$&');
  const uniq = (n: string) => { let x = n, i = 2; while (names.has(x)) x = n + i++; names.add(x); return x; };
  const singular = (s: string) => s.replace(/ies$/, 'y').replace(/(ss|us)$/, '$1').replace(/s$/, '');
  const key = (k: string) => (/^[A-Za-z_$][\w$]*$/.test(k) ? k : JSON.stringify(k));
  const typeOf = (x: any, name: string): string => {
    if (x === null) return 'null';
    if (Array.isArray(x)) {
      if (!x.length) return 'unknown[]';
      const objs = x.filter((e) => e && typeof e === 'object' && !Array.isArray(e));
      const parts = new Set<string>();
      if (objs.length) {
        const merged: Record<string, any[]> = {};
        for (const o of objs) for (const [k, val] of Object.entries(o)) (merged[k] ??= []).push(val);
        parts.add(objType(merged, objs.length, singular(name)));
      }
      for (const e of x) if (!(e && typeof e === 'object' && !Array.isArray(e))) parts.add(typeOf(e, singular(name)));
      const t = [...parts].join(' | ');
      return parts.size > 1 ? `(${t})[]` : `${t}[]`;
    }
    if (typeof x === 'object') { const merged: Record<string, any[]> = {}; for (const [k, val] of Object.entries(x)) merged[k] = [val]; return objType(merged, 1, name); }
    return typeof x === 'bigint' ? 'number' : typeof x;
  };
  const objType = (merged: Record<string, any[]>, count: number, name: string) => {
    const n = uniq(pascal(name));
    const body = Object.entries(merged).map(([k, vals]) => {
      const nonNull = vals.filter((x) => x !== null);
      const types = new Set(nonNull.map((x) => typeOf(x, k)));
      if (nonNull.length < vals.length && !optionalNull) types.add('null');
      const opt = vals.length < count || (optionalNull && nonNull.length < vals.length);
      return `  ${key(k)}${opt ? '?' : ''}: ${[...types].join(' | ') || 'null'};`;
    });
    decls.push(useType ? `export type ${n} = {\n${body.join('\n')}\n};` : `export interface ${n} {\n${body.join('\n')}\n}`);
    return n;
  };
  const t = typeOf(v, root);
  if (!(v && typeof v === 'object' && !Array.isArray(v))) decls.push(`export type ${uniq(pascal(root))} = ${t};`);
  return decls.reverse().join('\n\n') + '\n';
}

// ---------- XML ----------
export function parseXML(s: string) {
  if (!s.trim()) fail('Paste some XML first');
  const doc = new DOMParser().parseFromString(s, 'application/xml');
  const err = doc.getElementsByTagName('parsererror')[0];
  if (err) {
    const msg = (err.textContent ?? '').replace(/\s+/g, ' ').replace(/^.*?error on /i, 'Error on ').replace(/Below is a rendering.*$/i, '').trim();
    fail(`That isn’t well-formed XML. ${msg}`);
  }
  return doc;
}
export function formatXML(doc: Document, indent = '  ', minify = false) {
  const esc = (t: string) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const attr = (t: string) => esc(t).replace(/"/g, '&quot;');
  const outL: string[] = [];
  const nl = minify ? '' : '\n';
  const walk = (n: Node, depth: number) => {
    const pad = minify ? '' : indent.repeat(depth);
    switch (n.nodeType) {
      case 1: {
        const el = n as Element;
        const attrs = [...el.attributes].map((a) => ` ${a.name}="${attr(a.value)}"`).join('');
        const kids = [...el.childNodes].filter((c) => !(c.nodeType === 3 && !c.textContent!.trim()));
        if (!kids.length) { outL.push(`${pad}<${el.tagName}${attrs}/>`); return; }
        if (kids.length === 1 && kids[0].nodeType === 3) { outL.push(`${pad}<${el.tagName}${attrs}>${esc(minify ? kids[0].textContent!.trim() : kids[0].textContent!.trim())}</${el.tagName}>`); return; }
        outL.push(`${pad}<${el.tagName}${attrs}>`);
        for (const c of kids) walk(c, depth + 1);
        outL.push(`${pad}</${el.tagName}>`);
        return;
      }
      case 3: outL.push(pad + esc(n.textContent!.trim())); return;
      case 4: outL.push(`${pad}<![CDATA[${n.textContent}]]>`); return;
      case 7: outL.push(`${pad}<?${(n as ProcessingInstruction).target} ${(n as ProcessingInstruction).data}?>`); return;
      case 8: if (!minify) outL.push(`${pad}<!--${n.textContent}-->`); return;
      case 10: outL.push(`<!DOCTYPE ${(n as DocumentType).name}>`); return;
    }
  };
  for (const c of [...doc.childNodes]) walk(c, 0);
  return outL.join(nl) + (minify ? '' : '\n');
}
/** DOMParser drops the <?xml …?> declaration; put it back if the source had one. */
export const xmlDecl = (src: string) => src.trimStart().match(/^<\?xml[^?]*\?>/)?.[0] ?? '';

// ---------- SQL ----------
export const sqlIdent = (s: string, q: string) => (q === 'none' ? s.replace(/[^\w$]/g, '_') : q === '`' ? `\`${s.replace(/`/g, '``')}\`` : q === '[' ? `[${s.replace(/]/g, ']]')}]` : `"${s.replace(/"/g, '""')}"`);
export const sqlValue = (v: unknown, typedVals = true): string => {
  if (v === null || v === undefined) return 'NULL';
  if (typedVals && typeof v === 'number' && Number.isFinite(v)) return String(v);
  if (typedVals && typeof v === 'boolean') return v ? 'TRUE' : 'FALSE';
  if (typeof v === 'object') return `'${JSON.stringify(v).replace(/'/g, "''")}'`;
  return `'${String(v).replace(/'/g, "''")}'`;
};
function insertSQL(table: string, head: string[], rows: unknown[][], o: Record<string, any>) {
  if (!head.length) fail('No columns found');
  const cols = head.map((c) => sqlIdent(c, o.quote)).join(', ');
  const tbl = sqlIdent(table || 'my_table', o.quote);
  const vals = rows.map((r) => `(${r.map((v) => sqlValue(v, o.types)).join(', ')})`);
  let sql = '';
  if (o.create) {
    const kinds = head.map((_, i) => { const vs = rows.map((r) => r[i]).filter((v) => v !== null && v !== ''); return vs.length && vs.every((v) => typeof v === 'number' && Number.isInteger(v)) ? 'INTEGER' : vs.length && vs.every((v) => typeof v === 'number') ? 'NUMERIC' : vs.length && vs.every((v) => typeof v === 'boolean') ? 'BOOLEAN' : 'TEXT'; });
    sql += `CREATE TABLE ${tbl} (\n${head.map((c, i) => `  ${sqlIdent(c, o.quote)} ${kinds[i]}`).join(',\n')}\n);\n\n`;
  }
  const batch = Math.max(1, o.batch | 0 || 1000);
  if (o.multi) for (let i = 0; i < vals.length; i += batch) sql += `INSERT INTO ${tbl} (${cols}) VALUES\n  ${vals.slice(i, i + batch).join(',\n  ')};\n`;
  else sql += vals.map((v) => `INSERT INTO ${tbl} (${cols}) VALUES ${v};`).join('\n') + '\n';
  return sql;
}
const SQL_OPTS = [fText('table', 'Table name', 'my_table'), fSel('quote', 'Quote names with', [['"', '"double" (standard)'], ['`', '`backtick` (MySQL)'], ['[', '[brackets] (SQL Server)'], ['none', 'Nothing']]), fChk('multi', 'One INSERT with many rows', true), fChk('types', 'Keep numbers and booleans unquoted', true), fChk('create', 'Add CREATE TABLE', false)];

function minifySQL(s: string) {
  // Split into quoted strings (kept byte for byte) and code (comments dropped, spaces squeezed).
  const segs: { str: boolean; v: string }[] = [];
  let code = '', i = 0;
  const flush = () => { if (code) segs.push({ str: false, v: code }); code = ''; };
  while (i < s.length) {
    const c = s[i];
    if (c === "'" || c === '"' || c === '`') {
      let k = i + 1;
      for (;;) { k = s.indexOf(c, k); if (k === -1 || s[k + 1] !== c) break; k += 2; }
      const end = k === -1 ? s.length : k + 1; flush(); segs.push({ str: true, v: s.slice(i, end) }); i = end; continue;
    }
    if (c === '-' && s[i + 1] === '-') { const j = s.indexOf('\n', i); i = j === -1 ? s.length : j; code += ' '; continue; }
    if (c === '/' && s[i + 1] === '*') { const j = s.indexOf('*/', i + 2); i = j === -1 ? s.length : j + 2; code += ' '; continue; }
    code += c; i++;
  }
  flush();
  const squeeze = (x: string) => x.replace(/\s+/g, ' ').replace(/ ?([(),;=<>+*/]) ?/g, '$1');
  let r = '';
  for (const g of segs) {
    if (g.str) { r = r.replace(/ $/, (m) => (/[(),;=<>+*/]$/.test(r.trimEnd()) ? '' : m)) + g.v; continue; }
    let v = squeeze(g.v);
    if (/[(),;=<>+*/]$/.test(r)) v = v.replace(/^ /, '');
    r += v;
  }
  return r.replace(/ ?([(),;=<>+*/]) ?$/g, '$1').trim();
}

// ---------- HTML / CSS minify ----------
export function minifyCSS(s: string) {
  return s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\s+/g, ' ').replace(/\s*([{}:;,>~+])\s*/g, '$1').replace(/;}/g, '}').replace(/(^|[ :,(])0(?:px|em|rem|%)/g, '$10').replace(/#([0-9a-f])\1([0-9a-f])\2([0-9a-f])\3\b/gi, '#$1$2$3').trim();
}
/** One left-to-right pass: drop each comment; an unclosed one runs to the end, as in a browser. IE conditional comments (<!--[if …]>) are kept. */
function stripCommentsOnce(s: string): string {
  let r = ''; let i = 0;
  for (;;) {
    const at = s.indexOf('<!--', i);
    if (at === -1) return r + s.slice(i);
    const end = s.indexOf('-->', at + 4);
    if (s.startsWith('<!--[if', at)) { const stop = end === -1 ? s.length : end + 3; r += s.slice(i, stop); i = stop; continue; }
    r += s.slice(i, at);
    if (end === -1) return r;
    i = end + 3;
  }
}
/**
 * Remove HTML comments, repeating until nothing changes, so no comment can be
 * pieced back together from what's left ("<!<!-- x -->-- y -->" leaves
 * "<!-- y -->" after one pass, and nothing after two).
 */
export function stripComments(s: string): string {
  for (let prev = ''; prev !== s;) { prev = s; s = stripCommentsOnce(s); }
  return s;
}
export function minifyHTML(s: string, o: { comments: boolean; attrs: boolean }) {
  const keep: string[] = [];
  let r = o.comments ? stripComments(s) : s;
  // Park blocks whose whitespace matters behind tag-shaped placeholders.
  r = r.replace(/<(pre|textarea|script|style)\b[\s\S]*?<\/\1>/gi, (m) => { keep.push(m); return `<\u0000${keep.length - 1}>`; });
  r = r.replace(/\s+/g, ' ').replace(/>\s+</g, '><').replace(/\s+>/g, '>');
  if (o.attrs) r = r.replace(/\s(class|id|style)=""/g, '').replace(/="([^"\s=<>`']+)"/g, '=$1');
  return r.replace(/<\u0000(\d+)>/g, (_, i) => keep[+i].replace(/<(script|style)([^>]*)>([\s\S]*?)<\/\1>/i, (m, t, a, body) => `<${t}${a}>${t.toLowerCase() === 'style' ? minifyCSS(body) : body.trim()}</${t}>`)).trim();
}
async function beautify() { return (await import('js-beautify')).default; }

// ---------- JWT ----------
const b64url = (b: Uint8Array) => bytesToB64(b).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const b64urlJson = (v: unknown) => b64url(enc.encode(JSON.stringify(v)));
const JWT_ALGS: Record<string, { name: string; hash: string; kind: 'hmac' | 'rsa' | 'pss' | 'ec'; curve?: string }> = {
  HS256: { name: 'HMAC', hash: 'SHA-256', kind: 'hmac' }, HS384: { name: 'HMAC', hash: 'SHA-384', kind: 'hmac' }, HS512: { name: 'HMAC', hash: 'SHA-512', kind: 'hmac' },
  RS256: { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256', kind: 'rsa' }, RS384: { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-384', kind: 'rsa' }, RS512: { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-512', kind: 'rsa' },
  PS256: { name: 'RSA-PSS', hash: 'SHA-256', kind: 'pss' }, PS384: { name: 'RSA-PSS', hash: 'SHA-384', kind: 'pss' }, PS512: { name: 'RSA-PSS', hash: 'SHA-512', kind: 'pss' },
  ES256: { name: 'ECDSA', hash: 'SHA-256', kind: 'ec', curve: 'P-256' }, ES384: { name: 'ECDSA', hash: 'SHA-384', kind: 'ec', curve: 'P-384' }, ES512: { name: 'ECDSA', hash: 'SHA-512', kind: 'ec', curve: 'P-521' },
};
const pemBody = (pem: string, label: RegExp) => { const m = pem.match(new RegExp(`-----BEGIN ${label.source}-----([\\s\\S]+?)-----END`)); if (!m) return null; return b64ToBytes(m[1]); };
async function jwtKey(alg: string, secret: string, use: 'sign' | 'verify') {
  const a = JWT_ALGS[alg]; if (!a) fail(`Unsupported algorithm ${alg}`);
  if (a.kind === 'hmac') { if (!secret) fail('Enter the secret'); return crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: a.hash }, false, [use]); }
  const params = a.kind === 'ec' ? { name: a.name, namedCurve: a.curve! } : { name: a.name, hash: a.hash };
  if (use === 'sign') {
    const der = pemBody(secret, /PRIVATE KEY/); if (!der) fail('Paste a PKCS#8 private key (-----BEGIN PRIVATE KEY-----)');
    try { return await crypto.subtle.importKey('pkcs8', der! as BufferSource, params, false, ['sign']); } catch { return fail(`That private key doesn’t fit ${alg}`); }
  }
  const der = pemBody(secret, /PUBLIC KEY/); if (!der) fail('Paste an SPKI public key (-----BEGIN PUBLIC KEY-----)');
  try { return await crypto.subtle.importKey('spki', der! as BufferSource, params, false, ['verify']); } catch { return fail(`That public key doesn’t fit ${alg}`); }
}
const sigParams = (alg: string) => { const a = JWT_ALGS[alg]; return a.kind === 'pss' ? { name: a.name, saltLength: +alg.slice(2) / 8 } : a.kind === 'ec' ? { name: a.name, hash: a.hash } : { name: a.name }; };
export async function signJwt(header: Record<string, any>, payload: unknown, secret: string) {
  const alg = header.alg as string;
  const data = `${b64urlJson(header)}.${b64urlJson(payload)}`;
  if (alg === 'none') return `${data}.`;
  const key = await jwtKey(alg, secret, 'sign');
  return `${data}.${b64url(new Uint8Array(await crypto.subtle.sign(sigParams(alg), key, enc.encode(data))))}`;
}
async function verifyJwt(token: string, alg: string, secret: string) {
  const [h0, p0, s0] = token.split('.');
  const key = await jwtKey(alg, secret, 'verify');
  return crypto.subtle.verify(sigParams(alg), key, b64ToBytes(s0) as BufferSource, enc.encode(`${h0}.${p0}`));
}
const CLAIMS: Record<string, string> = { iss: 'Issuer', sub: 'Subject', aud: 'Audience', exp: 'Expires', nbf: 'Not before', iat: 'Issued at', jti: 'Token ID', name: 'Name', email: 'Email', scope: 'Scope', azp: 'Authorized party', sid: 'Session ID', roles: 'Roles' };
const SAMPLE_JWT = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIiwibmFtZSI6IkphbmUgRG9lIiwiaWF0IjoxNzAwMDAwMDAwLCJleHAiOjQxMDI0NDQ4MDB9.BIzh0IJm0lf0s6QuGqpyMw7d7PblXVYfqLvZicYtukg';

// ---------- mock data ----------
const FIRST = 'James Mary Robert Patricia John Jennifer Michael Linda David Elizabeth William Barbara Richard Susan Joseph Jessica Thomas Sarah Priya Arjun Aisha Wei Yuki Mateo Sofia Lucas Emma Noah Olivia Liam Ava Amara Kofi Ingrid Lars Chiara Diego Fatima Omar'.split(' ');
const LAST = 'Smith Johnson Williams Brown Jones Garcia Miller Davis Rodriguez Martinez Hernandez Lopez Wilson Anderson Thomas Taylor Moore Jackson Martin Lee Patel Sharma Kim Chen Nakamura Rossi Muller Silva Okafor Haddad Novak Larsen Kowalski Dubois Singh'.split(' ');
const CITIES: [string, string][] = [['New York', 'United States'], ['London', 'United Kingdom'], ['Toronto', 'Canada'], ['Sydney', 'Australia'], ['Berlin', 'Germany'], ['Paris', 'France'], ['Mumbai', 'India'], ['Bengaluru', 'India'], ['Tokyo', 'Japan'], ['São Paulo', 'Brazil'], ['Madrid', 'Spain'], ['Lagos', 'Nigeria'], ['Cairo', 'Egypt'], ['Seoul', 'South Korea'], ['Mexico City', 'Mexico'], ['Amsterdam', 'Netherlands'], ['Stockholm', 'Sweden'], ['Singapore', 'Singapore'], ['Dublin', 'Ireland'], ['Cape Town', 'South Africa']];
const COMPANY_A = 'Acme Globex Initech Umbrella Stark Wayne Hooli Vandelay Soylent Cyberdyne Wonka Tyrell Aperture Monarch Pied Gringotts Oscorp Nakatomi Blue Northwind'.split(' ');
const COMPANY_B = 'Labs Systems Industries Corp Holdings Technologies Partners Group Solutions Works Dynamics Analytics'.split(' ');
const JOBS = 'Software Engineer,Product Manager,Designer,Data Analyst,Accountant,Sales Lead,Nurse,Teacher,Marketing Manager,DevOps Engineer,Support Specialist,HR Manager,Researcher,Architect,Chef'.split(',');
const STREETS = 'Oak,Maple,Pine,Cedar,Elm,Main,High,Park,Lake,Hill,Church,Station,Mill,River,Bridge'.split(',');
const WORDS = 'alpha bravo cloud data delta echo fast green happy input jolly kilo lemon micro north orbit pixel quick river solar tango ultra vivid wave xray yellow zebra'.split(' ');
export const MOCK_TYPES: [string, string][] = [['id', 'Row number'], ['uuid', 'UUID'], ['firstName', 'First name'], ['lastName', 'Last name'], ['fullName', 'Full name'], ['username', 'Username'], ['email', 'Email'], ['phone', 'Phone'], ['company', 'Company'], ['jobTitle', 'Job title'], ['street', 'Street address'], ['city', 'City'], ['country', 'Country'], ['zip', 'Postcode'], ['int', 'Integer (min-max)'], ['float', 'Decimal (min-max)'], ['price', 'Price'], ['bool', 'Boolean'], ['date', 'Date'], ['datetime', 'Date-time'], ['url', 'URL'], ['ipv4', 'IPv4'], ['color', 'Hex colour'], ['word', 'Word'], ['sentence', 'Sentence'], ['status', 'Status'], ['pick', 'One of (a|b|c)']];
export function mockRows(spec: string, count: number, seed: number) {
  const r = rng(seed);
  const pick = <T,>(a: T[]) => a[Math.floor(r() * a.length)];
  const int = (a: number, b: number) => Math.floor(a + r() * (b - a + 1));
  const fields = lines(spec).map((l) => l.trim()).filter(Boolean).map((l) => {
    const m = l.match(/^([^:]+):\s*(\w+)(?:\s*\(([^)]*)\))?$/) ?? l.match(/^(\w+)$/);
    if (!m) fail(`Can’t read field “${l}”. Use name:type, e.g. age:int(18-90)`);
    const type = m![2] ?? m![1];
    if (!MOCK_TYPES.some(([t]) => t === type)) fail(`Unknown type “${type}” for ${m![1]}. Types: ${MOCK_TYPES.map(([t]) => t).join(', ')}`);
    return { name: m![1].trim(), type, arg: m![3] ?? '' };
  });
  if (!fields.length) fail('Add at least one field');
  const rows: Record<string, unknown>[] = [];
  for (let i = 0; i < count; i++) {
    const fn = pick(FIRST), ln = pick(LAST), [city, country] = pick(CITIES);
    const row: Record<string, unknown> = {};
    for (const f of fields) {
      const [a, b] = f.arg.split(/\s*-\s*(?=-?\d)|\s*,\s*/).map(Number);
      row[f.name] = (() => {
        switch (f.type) {
          case 'id': return i + 1;
          case 'uuid': { const x = Array.from({ length: 16 }, () => int(0, 255)); x[6] = (x[6] & 15) | 64; x[8] = (x[8] & 63) | 128; const hx = x.map((v) => v.toString(16).padStart(2, '0')).join(''); return `${hx.slice(0, 8)}-${hx.slice(8, 12)}-${hx.slice(12, 16)}-${hx.slice(16, 20)}-${hx.slice(20)}`; }
          case 'firstName': return fn; case 'lastName': return ln; case 'fullName': return `${fn} ${ln}`;
          case 'username': return `${fn.toLowerCase()}${pick(['_', '.', ''])}${ln.toLowerCase().slice(0, 4)}${int(1, 99)}`;
          case 'email': return `${fn.toLowerCase()}.${ln.toLowerCase()}${int(1, 99)}@${pick(['example.com', 'example.org', 'mail.test', 'company.test'])}`;
          case 'phone': return `+1 555 ${String(int(100, 999))} ${String(int(1000, 9999))}`;
          case 'company': return `${pick(COMPANY_A)} ${pick(COMPANY_B)}`;
          case 'jobTitle': return pick(JOBS);
          case 'street': return `${int(1, 999)} ${pick(STREETS)} ${pick(['Street', 'Road', 'Avenue', 'Lane'])}`;
          case 'city': return city; case 'country': return country;
          case 'zip': return String(int(10000, 99999));
          case 'int': return int(Number.isFinite(a) ? a : 0, Number.isFinite(b) ? b : 1000);
          case 'float': return Math.round(((Number.isFinite(a) ? a : 0) + r() * ((Number.isFinite(b) ? b : 100) - (Number.isFinite(a) ? a : 0))) * 100) / 100;
          case 'price': return Math.round((1 + r() * 499) * 100) / 100;
          case 'bool': return r() < 0.5;
          case 'date': return new Date(Date.UTC(2020, 0, 1) + int(0, 2000) * 864e5).toISOString().slice(0, 10);
          case 'datetime': return new Date(Date.UTC(2020, 0, 1) + Math.floor(r() * 2000 * 864e5)).toISOString().replace(/\.\d+Z$/, 'Z');
          case 'url': return `https://${pick(WORDS)}.example.com/${pick(WORDS)}`;
          case 'ipv4': return `${int(1, 223)}.${int(0, 255)}.${int(0, 255)}.${int(1, 254)}`;
          case 'color': return `#${int(0, 0xffffff).toString(16).padStart(6, '0')}`;
          case 'word': return pick(WORDS);
          case 'sentence': { const w = Array.from({ length: int(5, 11) }, () => pick(WORDS)); w[0] = w[0][0].toUpperCase() + w[0].slice(1); return w.join(' ') + '.'; }
          case 'status': return pick(['active', 'pending', 'inactive', 'banned']);
          case 'pick': { const opts = f.arg.split('|').map((x) => x.trim()).filter(Boolean); return opts.length ? pick(opts) : ''; }
        }
        return '';
      })();
    }
    rows.push(row);
  }
  return { fields: fields.map((f) => f.name), rows };
}
const MOCK_SPEC = 'id:id\nname:fullName\nemail:email\nage:int(18-80)\ncity:city\nactive:bool\njoined:date';
const mockFields = (fmt: string) => [fArea('spec', 'Fields (name:type per line)', MOCK_SPEC, { help: `Types: ${MOCK_TYPES.map(([t]) => t).join(', ')}` }), fNum('count', 'Rows', 10, { min: 1, max: 10000 }),
  fSel('fmt', 'Format', [['json', 'JSON'], ['csv', 'CSV'], ['sql', 'SQL INSERT'], ['ndjson', 'JSON lines']], fmt), fNum('seed', 'Seed', 0, { help: '0 = different every time; any other number repeats the same data' })];
function mockOut(o: Record<string, any>): Block[] {
  const n = Math.max(1, Math.min(10000, o.count | 0));
  const { fields, rows } = mockRows(o.spec, n, o.seed ? Number(o.seed) : (crypto.getRandomValues(new Uint32Array(1))[0] || 1));
  const vals = rows.map((r) => fields.map((f) => r[f]));
  if (o.fmt === 'csv') return [out(toCSV([fields, ...vals.map((r) => r.map((v) => String(v)))]), { name: 'mock-data.csv', mime: 'text/csv' }), table(fields, vals.slice(0, 50).map((r) => r.map(String)), { label: 'Preview' })];
  if (o.fmt === 'sql') return [out(insertSQL('mock_data', fields, vals, { quote: '"', multi: true, types: true, create: true }), { name: 'mock-data.sql', mime: 'application/sql' })];
  if (o.fmt === 'ndjson') return [out(rows.map((r) => JSON.stringify(r)).join('\n'), { name: 'mock-data.ndjson', mime: 'application/x-ndjson' })];
  return [out(JSON.stringify(rows, null, 2), { name: 'mock-data.json', mime: 'application/json' })];
}


export const DEV_CODE: LiveTool[] = [
  // ----- regex -----
  T({ id: 'regex-tester', name: 'Regex Tester', desc: 'Test a regular expression live: highlighted matches, groups and a replace preview', icon: I.regex, group: 'Regex', keywords: 'regexp regular expression test match groups',
    sample: 'Order #1042 shipped to jane@example.com on 2024-03-01.\nOrder #1043 to bob@test.org on 2024-03-02.', label: 'Test text',
    fields: [fText('pattern', 'Pattern', '#(\\d+)'), ...FLAG_FIELDS, fText('replace', 'Replace with (optional)', '', { placeholder: 'e.g. No. $1' })],
    fn: async (s, o) => {
      if (!o.pattern) return note('Type a pattern');
      const f = flagsOf(o);
      const ms = await regexRun<Match[]>('match', o.pattern, f, s);
      const blocks: Block[] = [stats([['Matches', ms.length], ['Groups', ms[0]?.g.length ?? 0], ['Flags', f || '—']])];
      if (!ms.length) return [...blocks, note('No matches', 'warn')];
      blocks.push({ t: 'node', el: highlight(s, ms), label: 'Matches' });
      const named = ms[0].n ? Object.keys(ms[0].n) : [];
      blocks.push(table(['#', 'At', 'Match', ...ms[0].g.map((_, i) => named[i] ?? `$${i + 1}`)], ms.slice(0, 2000).map((m, i) => [i + 1, m.i, m.m, ...m.g.map((g) => g ?? '—')]), { label: 'Details', name: 'matches.csv' }));
      if (o.replace) blocks.push(out(await regexRun<string>('replace', o.pattern, f, s, o.replace), { label: 'After replace' }));
      return blocks;
    } }),
  T({ id: 'regex-patterns', name: 'Regex Patterns', desc: 'A library of ready-made patterns for emails, URLs, dates, IPs, IDs and more', icon: I.regex, group: 'Regex', keywords: 'regex library common patterns cheat sheet',
    optional: true, rows: 1, label: 'Search patterns', placeholder: 'e.g. date, email, ip',
    fn: (s) => { const q = s.trim().toLowerCase(); const rows = REGEX_PATTERNS.filter((p) => !q || (p[0] + ' ' + p[3]).toLowerCase().includes(q)); return rows.length ? table(['Name', 'Pattern', 'Example', 'Kind'], rows.map((p) => [p[0], p[1], p[2], p[3]]), { name: 'regex-patterns.csv' }) : note('No pattern matches that search'); } }),
  T({ id: 'regex-escape', name: 'Regex Escape', desc: 'Escape special characters so text matches literally inside a regex', icon: I.regex, group: 'Regex', keywords: 'escape regex literal special characters',
    sample: 'price: $5.00 (approx.) [v1.2]*?', fields: [fChk('perLine', 'Join lines as alternatives (a|b|c)', false)],
    fn: (s, o) => { const e = (x: string) => x.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&'); return out(o.perLine ? lines(s).filter(Boolean).map(e).join('|') : e(s)); } }),
  T({ id: 'regex-splitter', name: 'Regex Splitter', desc: 'Split text into pieces wherever a pattern matches', icon: I.regex, group: 'Regex', keywords: 'split regex separator tokens',
    sample: 'apples, pears;bananas |  kiwis', fields: [fText('pattern', 'Split on', '\\s*[,;|]\\s*'), fChk('f_i', 'Ignore case', false), fChk('trim', 'Trim pieces', true), fChk('drop', 'Drop empty pieces', true)],
    fn: async (s, o) => { let parts = await regexRun<string[]>('split', o.pattern, (o.f_i ? 'i' : '') + 'u', s); parts = parts.filter((p) => p !== undefined); if (o.trim) parts = parts.map((p) => p.trim()); if (o.drop) parts = parts.filter(Boolean); return [stats([['Pieces', parts.length]]), out(parts.join('\n'))]; } }),
  T({ id: 'regex-match-extractor', name: 'Regex Match Extractor', desc: 'Pull out every match (or one capture group) of a pattern', icon: I.regex, group: 'Regex', keywords: 'extract regex matches group capture',
    sample: 'Invoice INV-2024-001 €120; INV-2024-002 €75; ref INV-2023-118', fields: [fText('pattern', 'Pattern', 'INV-(\\d{4})-(\\d+)'), fNum('group', 'Capture group (0 = whole match)', 0, { min: 0 }), fChk('f_i', 'Ignore case', false), fChk('unique', 'Unique only', false), fSel('join', 'Put each on', [['\n', 'A new line'], [', ', 'Comma-separated'], ['\t', 'Tab-separated']])],
    fn: async (s, o) => {
      const ms = await regexRun<Match[]>('match', o.pattern, 'g' + (o.f_i ? 'i' : '') + 'u', s);
      const g = o.group | 0; if (ms.length && g > ms[0].g.length) fail(`The pattern has only ${ms[0].g.length} capture group(s)`);
      let vals = ms.map((m) => (g ? m.g[g - 1] ?? '' : m.m));
      if (o.unique) vals = [...new Set(vals)];
      return vals.length ? [stats([['Matches', vals.length]]), out(vals.join(o.join))] : note('No matches', 'warn');
    } }),
  pairTool('dev', { id: 'diff-checker', name: 'Diff Checker', desc: 'Compare two files or snippets of code line by line, with a unified patch', icon: I.diff, group: 'Code', keywords: 'diff compare code files patch changes',
    labels: ['Original', 'Changed'], mono: true, sample: ['function add(a, b) {\n  return a + b;\n}\n\nconsole.log(add(1, 2));\n', 'function add(a, b, c = 0) {\n  return a + b + c;\n}\n\nconsole.log(add(1, 2));\nconsole.log(add(1, 2, 3));\n'],
    fields: [fChk('ws', 'Ignore whitespace', false), fChk('ci', 'Ignore case', false), fNum('ctx', 'Context lines in patch', 3, { min: 0, max: 50 })],
    fn: async (a, b, o) => {
      const Diff = await import('diff');
      const nl = (x: string) => (x && !x.endsWith('\n') ? x + '\n' : x);
      const key = (l: string) => { let k = o.ws ? l.replace(/\s+/g, ' ').trim() : l; if (o.ci) k = k.toLowerCase(); return k; };
      const split = (x: string) => (x === '' ? [] : x.replace(/\r\n?/g, '\n').replace(/\n$/, '').split('\n'));
      const parts = Diff.diffArrays(split(a), split(b), { comparator: (x, y) => key(x) === key(y) });
      let added = 0, removed = 0; let ln1 = 1, ln2 = 1;
      const view = h('div', { class: 'diff-table' });
      for (const p of parts) {
        const ls = p.value;
        for (const l of ls) {
          const cls = p.added ? 'add' : p.removed ? 'del' : '';
          view.append(h('div', { class: `dl ${cls}` }, h('span', { class: 'ln' }, p.added ? '' : String(ln1)), h('span', { class: 'ln' }, p.removed ? '' : String(ln2)), h('span', { class: 'sg' }, p.added ? '+' : p.removed ? '−' : ' '), h('code', null, l)));
          if (!p.added) ln1++; if (!p.removed) ln2++;
        }
        if (p.added) added += ls.length; else if (p.removed) removed += ls.length;
      }
      if (!added && !removed) return note('No differences', 'ok');
      return [stats([['Added lines', added], ['Removed lines', removed], ['Unchanged', parts.filter((p) => !p.added && !p.removed).reduce((n, p) => n + p.value.length, 0)]]), { t: 'node', el: view, label: 'Side by side' },
        out(Diff.createTwoFilesPatch('original', 'changed', nl(a), nl(b), '', '', { context: Math.max(0, o.ctx | 0), ignoreWhitespace: o.ws }), { label: 'Unified diff', name: 'changes.diff', wrap: false })];
    } }),

  // ----- JWT -----
  T({ id: 'jwt-decoder', name: 'JWT Decoder', desc: 'Read the header and claims inside a JSON Web Token, check expiry and verify its signature', icon: I.key, group: 'Auth', keywords: 'jwt json web token decode bearer claims verify',
    sample: SAMPLE_JWT, mono: true, rows: 4, fields: [fText('secret', 'Secret or public key to verify (optional)', '', { placeholder: 'HMAC secret, or -----BEGIN PUBLIC KEY-----' })],
    fn: async (s, o) => {
      const tok = s.trim().replace(/^Bearer\s+/i, '');
      const parts = tok.split('.');
      if (parts.length !== 3) fail(`A JWT has 3 parts separated by dots; this has ${parts.length}`);
      let header: any, payload: any;
      try { header = JSON.parse(new TextDecoder().decode(b64ToBytes(parts[0]))); payload = JSON.parse(new TextDecoder().decode(b64ToBytes(parts[1]))); }
      catch { return fail('The header or payload isn’t Base64URL-encoded JSON'); }
      const now = Date.now() / 1000;
      const when = (v: unknown) => (typeof v === 'number' ? `${new Date(v * 1000).toISOString().replace('.000', '')} (${v})` : String(v));
      const claims = Object.entries(payload).map(([k, v]) => [k, CLAIMS[k] ?? '', ['exp', 'nbf', 'iat', 'auth_time'].includes(k) ? when(v) : typeof v === 'object' ? JSON.stringify(v) : String(v)]);
      const status: Block[] = [];
      if (typeof payload.exp === 'number') status.push(payload.exp < now ? note(`Expired ${Math.round((now - payload.exp) / 60)} minutes ago`, 'error') : note(`Valid for another ${fmtDur(payload.exp - now)}`, 'ok'));
      if (typeof payload.nbf === 'number' && payload.nbf > now) status.push(note('Not valid yet (nbf is in the future)', 'warn'));
      if (o.secret) {
        if (header.alg === 'none') status.push(note('alg is “none”: this token has no signature', 'warn'));
        else status.push(await verifyJwt(tok, header.alg, o.secret) ? note(`Signature verified (${header.alg})`, 'ok') : note('Signature does NOT match', 'error'));
      }
      // Errors here are facts about the token, not failures of the tool.
      return [...status.map((b) => (b.t === 'note' && b.kind === 'error' ? { ...b, kind: 'warn' as const } : b)), out(JSON.stringify(header, null, 2), { label: 'Header' }), out(JSON.stringify(payload, null, 2), { label: 'Payload' }), table(['Claim', 'Meaning', 'Value'], claims, { label: 'Claims' })];
    } }),
  T({ id: 'jwt-generator-signer', name: 'JWT Generator / Signer', desc: 'Build and sign a JWT with HS256/384/512, RS, PS or ES keys — all on this device', icon: I.key, group: 'Auth', keywords: 'jwt sign create token hs256 rs256 es256',
    sample: '{\n  "sub": "1234567890",\n  "name": "Jane Doe",\n  "role": "admin"\n}', mono: true, label: 'Payload (JSON)',
    fields: [fSel('alg', 'Algorithm', [...Object.keys(JWT_ALGS).map((a) => [a, a] as [string, string]), ['none', 'none (unsigned)']]), fArea('secret', 'Secret / private key', 'your-256-bit-secret', { help: 'HS*: any secret. RS/PS/ES: a PKCS#8 PEM private key.' }),
      fChk('iat', 'Add iat (issued now)', true), fNum('exp', 'Expires in (minutes, 0 = never)', 60, { min: 0 }), fText('kid', 'Key ID (kid, optional)', '')],
    fn: async (s, o) => {
      const payload = parseJSON(s, 'JSON payload');
      if (!payload || typeof payload !== 'object' || Array.isArray(payload)) fail('The payload must be a JSON object');
      const now = Math.floor(Date.now() / 1000);
      if (o.iat) payload.iat = now; if (o.exp > 0) payload.exp = now + Math.round(o.exp * 60);
      const header: Record<string, string> = { alg: o.alg, typ: 'JWT' }; if (o.kid) header.kid = o.kid;
      const tok = await signJwt(header, payload, o.secret);
      return [out(tok, { label: 'Token' }), out(JSON.stringify(header, null, 2), { label: 'Header' }), out(JSON.stringify(payload, null, 2), { label: 'Payload' })];
    } }),

  // ----- SQL -----
  T({ id: 'sql-formatter', name: 'SQL Formatter', desc: 'Pretty-print SQL for Postgres, MySQL, SQLite, SQL Server, BigQuery and more', icon: I.database, group: 'SQL', keywords: 'sql format beautify prettify query',
    sample: "select u.id, u.name, count(o.id) as orders from users u left join orders o on o.user_id = u.id where u.active = true and u.created_at > '2024-01-01' group by u.id, u.name having count(o.id) > 2 order by orders desc limit 10;", mono: true,
    fields: [fSel('lang', 'Dialect', [['sql', 'Standard SQL'], ['postgresql', 'PostgreSQL'], ['mysql', 'MySQL'], ['mariadb', 'MariaDB'], ['sqlite', 'SQLite'], ['tsql', 'SQL Server'], ['plsql', 'Oracle PL/SQL'], ['bigquery', 'BigQuery'], ['snowflake', 'Snowflake'], ['redshift', 'Redshift'], ['spark', 'Spark']]),
      fSel('kw', 'Keywords', [['upper', 'UPPERCASE'], ['lower', 'lowercase'], ['preserve', 'Keep as typed']]), fNum('indent', 'Indent', 2, { min: 1, max: 8 })],
    fn: async (s, o) => { const { format } = await import('sql-formatter'); try { return out(format(s, { language: o.lang, keywordCase: o.kw, tabWidth: o.indent | 0 || 2, linesBetweenQueries: 2 }), { name: 'query.sql', mime: 'application/sql' }); } catch (e) { return fail(`Couldn’t read that SQL: ${(e as Error).message.split('\n')[0]}`); } } }),
  T({ id: 'sql-minifier', name: 'SQL Minifier', desc: 'Strip comments and whitespace from SQL, keeping strings intact', icon: I.database, group: 'SQL', keywords: 'sql minify compress one line',
    sample: "-- active users\nSELECT id,\n       name   -- display\nFROM users\nWHERE note = 'two  spaces -- not a comment'\n/* done */ ;", mono: true,
    fn: (s) => { const r = minifySQL(s); return [out(r), stats([['Before', `${s.length} chars`], ['After', `${r.length} chars`]])]; } }),
  T({ id: 'csv-to-sql-insert', name: 'CSV to SQL INSERT', desc: 'Turn CSV rows into INSERT statements (and optionally CREATE TABLE)', icon: I.database, group: 'SQL', keywords: 'csv sql insert import table',
    sample: "id,name,email,score,active\n1,Jane O'Neil,jane@example.com,9.5,true\n2,Bob,bob@example.com,,false", mono: true, fields: [fSel('delim', 'Delimiter', DELIMS), ...SQL_OPTS],
    fn: (s, o) => { const { grid } = readGrid(s, o.delim); const { head, rows } = toRecords(grid); return [out(insertSQL(o.table, head, rows.map((r) => r.map(typed)), o), { name: `${o.table || 'data'}.sql`, mime: 'application/sql' }), stats([['Rows', rows.length], ['Columns', head.length]])]; } }),
  T({ id: 'json-to-sql-insert', name: 'JSON to SQL INSERT', desc: 'Turn a JSON array of objects into INSERT statements', icon: I.database, group: 'SQL', keywords: 'json sql insert import',
    sample: '[{"id":1,"name":"Jane","tags":["a","b"],"active":true},{"id":2,"name":"Bob","email":"bob@example.com"}]', mono: true, fields: SQL_OPTS,
    fn: (s, o) => {
      let v = parseJSON(s); if (!Array.isArray(v)) v = [v];
      if (!v.every((x: unknown) => x && typeof x === 'object' && !Array.isArray(x))) fail('Use an array of objects, like [{"id":1}]');
      const head = [...new Set(v.flatMap((x: object) => Object.keys(x)))] as string[];
      return [out(insertSQL(o.table, head, v.map((x: any) => head.map((k) => (k in x ? x[k] : null))), o), { name: `${o.table || 'data'}.sql`, mime: 'application/sql' }), stats([['Rows', v.length], ['Columns', head.length]])];
    } }),
  T({ id: 'sql-insert-generator', name: 'SQL INSERT Generator', desc: 'Type column names and rows (one per line, comma-separated) and get INSERT statements', icon: I.database, group: 'SQL', keywords: 'sql insert generator values',
    sample: 'Ada, ada@example.com, 36\nLinus, linus@example.com, 54', label: 'Rows', fields: [fText('cols', 'Columns', 'name, email, age'), ...SQL_OPTS],
    fn: (s, o) => {
      const head = String(o.cols).split(',').map((c) => c.trim()).filter(Boolean);
      if (!head.length) fail('Enter the column names');
      const { grid } = readGrid(s, ',');
      const rows = grid.map((r) => head.map((_, i) => typed((r[i] ?? '').trim())));
      return out(insertSQL(o.table, head, rows, o), { name: `${o.table || 'data'}.sql`, mime: 'application/sql' });
    } }),
  T({ id: 'sql-in-clause-generator', name: 'SQL IN Clause Generator', desc: 'Turn a list of values into a ready-to-paste WHERE … IN (…) clause', icon: I.database, group: 'SQL', keywords: 'sql in clause list values where',
    sample: 'A-100\nB-200\nC-300\nA-100', fields: [fText('col', 'Column', 'id'), fSel('kind', 'Values are', [['auto', 'Detect'], ['text', 'Text (quoted)'], ['num', 'Numbers']]), fChk('uniq', 'Remove duplicates', true), fNum('chunk', 'Split every N values (0 = never)', 0, { min: 0, help: 'Oracle allows 1000 per IN list' })],
    fn: (s, o) => {
      let vals = s.split(/[\n,;\t]+/).map((v) => v.trim().replace(/^['"]|['"]$/g, '')).filter(Boolean);
      if (o.uniq) vals = [...new Set(vals)];
      if (!vals.length) fail('Add some values');
      const nums = o.kind === 'num' || (o.kind === 'auto' && vals.every((v) => /^-?\d+(\.\d+)?$/.test(v)));
      const lit = vals.map((v) => (nums ? v : `'${v.replace(/'/g, "''")}'`));
      const size = o.chunk > 0 ? o.chunk | 0 : lit.length;
      const groups: string[] = []; for (let i = 0; i < lit.length; i += size) groups.push(`${o.col || 'id'} IN (${lit.slice(i, i + size).join(', ')})`);
      return [out(groups.length > 1 ? `(${groups.join('\n OR ')})` : groups[0]), stats([['Values', vals.length]])];
    } }),

  // ----- YAML / XML -----
  T({ id: 'yaml-formatter', name: 'YAML Formatter', desc: 'Validate and re-indent YAML consistently', icon: I.braces, group: 'Data formats', keywords: 'yaml yml format validate lint',
    sample: 'name:   demo\nservices:\n    web:\n        image: "nginx:1.27"\n        ports: [ "80:80", "443:443" ]\n    db: {image: postgres, env: {POSTGRES_PASSWORD: secret}}\n', mono: true,
    fields: [fNum('indent', 'Indent', 2, { min: 1, max: 8 }), fChk('sort', 'Sort keys', false), fChk('flow', 'Keep short lists inline', false)],
    fn: async (s, o) => {
      const yaml = await import('js-yaml');
      let docs: unknown[]; try { docs = yaml.loadAll(s); } catch (e) { return fail(`That isn’t valid YAML: ${(e as Error).message.split('\n')[0]}`); }
      const r = docs.map((d) => yaml.dump(d, { indent: o.indent | 0 || 2, sortKeys: o.sort, lineWidth: 120, noRefs: true, flowLevel: o.flow ? 2 : -1 })).join('---\n');
      return [out(r, { name: 'formatted.yaml', mime: 'application/yaml' }), note(`Valid YAML · ${docs.length} document${docs.length === 1 ? '' : 's'}`, 'ok')];
    } }),
  T({ id: 'yaml-to-json', name: 'YAML ⇄ JSON', desc: 'Convert YAML to JSON or JSON to YAML (direction is detected)', icon: I.braces, group: 'Data formats', keywords: 'yaml json convert yml',
    sample: 'app: demo\nversion: 2\nfeatures:\n  - offline\n  - private\nowner:\n  name: Jane\n  admin: true\n', mono: true, fields: [fSeg('dir', 'Direction', [['auto', 'Detect'], ['y2j', 'YAML → JSON'], ['j2y', 'JSON → YAML']]), fNum('indent', 'Indent', 2, { min: 0, max: 8 })],
    fn: async (s, o) => {
      const yaml = await import('js-yaml');
      const toYaml = o.dir === 'j2y' || (o.dir === 'auto' && /^\s*[[{]/.test(s));
      if (toYaml) return [out(yaml.dump(parseJSON(s), { indent: o.indent | 0 || 2, noRefs: true, lineWidth: 120 }), { name: 'converted.yaml', mime: 'application/yaml' }), note('JSON → YAML')];
      let docs: unknown[]; try { docs = yaml.loadAll(s); } catch (e) { return fail(`That isn’t valid YAML: ${(e as Error).message.split('\n')[0]}`); }
      return [out(JSON.stringify(docs.length === 1 ? docs[0] : docs, null, o.indent | 0), { name: 'converted.json', mime: 'application/json' }), note('YAML → JSON')];
    } }),
  T({ id: 'xml-formatter', name: 'XML Formatter', desc: 'Pretty-print or minify XML', icon: I.code, group: 'Data formats', keywords: 'xml format beautify minify pretty',
    sample: '<?xml version="1.0"?><catalog><book id="b1" lang="en"><title>Offline &amp; Private</title><price currency="USD">9.99</price></book><!-- more --><book id="b2"/></catalog>', mono: true,
    fields: [fSeg('mode', 'Output', [['pretty', 'Pretty'], ['min', 'Minified']]), fSel('indent', 'Indent', [['  ', '2 spaces'], ['    ', '4 spaces'], ['\t', 'Tab']], '  ', { showIf: (o) => o.mode === 'pretty' })],
    fn: (s, o) => { const decl = xmlDecl(s); return out((decl ? decl + (o.mode === 'min' ? '' : '\n') : '') + formatXML(parseXML(s), o.indent, o.mode === 'min'), { name: 'formatted.xml', mime: 'application/xml' }); } }),
  T({ id: 'xml-validator', name: 'XML Validator', desc: 'Check that XML is well-formed and see its structure', icon: I.check, group: 'Data formats', keywords: 'xml validate well formed check lint',
    sample: '<root>\n  <item id="1">One</item>\n  <item id="2">Two</item>\n</root>', mono: true,
    fn: (s) => {
      const doc = parseXML(s); const all = doc.getElementsByTagName('*');
      const tags = new Map<string, number>(); for (const e of all) tags.set(e.tagName, (tags.get(e.tagName) ?? 0) + 1);
      let depth = 0; const walk = (e: Element, d: number) => { depth = Math.max(depth, d); for (const c of e.children) walk(c, d + 1); }; walk(doc.documentElement, 1);
      return [note('Well-formed XML', 'ok'), stats([['Root', doc.documentElement.tagName], ['Elements', all.length], ['Attributes', [...all].reduce((n, e) => n + e.attributes.length, 0)], ['Max depth', depth]]), table(['Element', 'Count'], [...tags].sort((a, b) => b[1] - a[1]))];
    } }),

  // ----- JSON -----
  T({ id: 'json-minifier', name: 'JSON Minifier', desc: 'Remove all whitespace from JSON', icon: I.braces, group: 'JSON', keywords: 'json minify compact one line',
    sample: '{\n  "a": 1,\n  "b": [1, 2, 3],\n  "c": { "d": "e f" }\n}', mono: true,
    fn: (s) => { const r = JSON.stringify(parseJSON(s)); return [out(r, { name: 'min.json', mime: 'application/json' }), stats([['Before', `${enc.encode(s).length} B`], ['After', `${enc.encode(r).length} B`], ['Saved', `${Math.max(0, Math.round((1 - r.length / Math.max(1, s.length)) * 100))}%`]])]; } }),
  T({ id: 'json-sort-keys', name: 'JSON Sort Keys', desc: 'Sort object keys alphabetically, at every level or just the top', icon: I.sort, group: 'JSON', keywords: 'json sort keys alphabetical order',
    sample: '{"zeta":1,"alpha":{"b":2,"a":1},"mid":[{"y":1,"x":2}]}', mono: true, fields: [fChk('deep', 'Sort nested objects too', true), fChk('desc', 'Z → A', false), fNum('indent', 'Indent', 2, { min: 0, max: 8 })],
    fn: (s, o) => out(JSON.stringify(sortKeys(parseJSON(s), o.deep, o.desc), null, o.indent | 0), { name: 'sorted.json', mime: 'application/json' }) }),
  T({ id: 'json-flatten', name: 'JSON Flatten', desc: 'Flatten nested JSON into single-level "a.b.c" keys', icon: I.braces, group: 'JSON', keywords: 'json flatten dot notation keys',
    sample: '{"user":{"name":"Jane","address":{"city":"Paris"}},"tags":["a","b"],"empty":{}}', mono: true, fields: [fText('sep', 'Separator', '.'), fSeg('arrays', 'Array indexes', [['dot', 'tags.0'], ['brackets', 'tags[0]']])],
    fn: (s, o) => out(JSON.stringify(flatten(parseJSON(s), o.sep || '.', o.arrays), null, 2), { name: 'flat.json', mime: 'application/json' }) }),
  T({ id: 'json-unflatten', name: 'JSON Unflatten', desc: 'Rebuild nested JSON from "a.b.c" keys', icon: I.braces, group: 'JSON', keywords: 'json unflatten nest dot notation',
    sample: '{"user.name":"Jane","user.address.city":"Paris","tags[0]":"a","tags[1]":"b"}', mono: true, fields: [fText('sep', 'Separator', '.')],
    fn: (s, o) => out(JSON.stringify(unflatten(parseJSON(s), o.sep || '.'), null, 2), { name: 'nested.json', mime: 'application/json' }) }),
  T({ id: 'json-escape', name: 'JSON Escape', desc: 'Turn any text into a safe JSON string literal', icon: I.quote, group: 'JSON', keywords: 'json escape string quotes newline',
    sample: 'He said "hi"\nand left\t(tab) \\ done', fields: [fChk('quotes', 'Include surrounding quotes', true), fChk('ascii', 'Escape non-ASCII as \\uXXXX', false)],
    fn: (s, o) => { let r = JSON.stringify(s); if (o.ascii) r = r.replace(/[\u007f-\uffff]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`); return out(o.quotes ? r : r.slice(1, -1)); } }),
  T({ id: 'json-unescape', name: 'JSON Unescape', desc: 'Turn an escaped JSON string ("a\\nb") back into plain text', icon: I.quote, group: 'JSON', keywords: 'json unescape string decode',
    sample: '"He said \\"hi\\"\\nand left\\t(tab) \\\\ done \\u00e9"',
    fn: (s) => { const t = s.trim(); const lit = /^".*"$/s.test(t) ? t : `"${t.replace(/(^|[^\\])"/g, '$1\\"')}"`; try { const v = JSON.parse(lit); return out(typeof v === 'string' ? v : JSON.stringify(v)); } catch (e) { return fail(`That isn’t a valid escaped string: ${(e as Error).message}`); } } }),
  T({ id: 'jsonpath-tester', name: 'JSONPath Tester', desc: 'Query JSON with JSONPath expressions like $.store.book[*].author', icon: I.search, group: 'JSON', keywords: 'jsonpath query json filter select',
    sample: '{"store":{"book":[{"title":"A","author":"Ann","price":8},{"title":"B","author":"Bo","price":22},{"title":"C","author":"Cy","price":12}],"bike":{"color":"red","price":199}}}', mono: true,
    fields: [fText('path', 'Expression', '$.store.book[?(@.price < 15)].title', { help: 'Examples: $..price · $.store.book[0] · $.store.book[-1:] · $..book[?(@.author=="Bo")]' }), fSeg('show', 'Show', [['value', 'Values'], ['path', 'Paths']])],
    fn: async (s, o) => {
      const data = parseJSON(s);
      if (!o.path) return note('Type an expression');
      const { JSONPath } = await import('jsonpath-plus');
      let r: unknown[];
      try { r = JSONPath({ path: o.path, json: data, eval: 'safe', resultType: o.show === 'path' ? 'path' : 'value', wrap: true }) as unknown[]; }
      catch (e) { return fail(`That expression isn’t valid: ${(e as Error).message}`); }
      return [stats([['Results', r.length]]), out(JSON.stringify(r, null, 2), { name: 'result.json', mime: 'application/json' })];
    } }),
  T({ id: 'json-to-typescript', name: 'JSON to TypeScript', desc: 'Generate TypeScript interfaces from a JSON example', icon: I.code, group: 'JSON', keywords: 'json typescript interface types ts generate',
    sample: '{"id":1,"name":"Jane","email":null,"roles":["admin","dev"],"address":{"city":"Paris","zip":"75001"},"orders":[{"id":"A1","total":9.5},{"id":"A2","total":3,"coupon":"X"}]}', mono: true,
    fields: [fText('root', 'Root name', 'Root'), fSeg('kind', 'Use', [['interface', 'interface'], ['type', 'type']]), fChk('opt', 'Make null fields optional', true)],
    fn: (s, o) => out(jsonToTs(parseJSON(s), o.root || 'Root', o.kind === 'type', o.opt), { name: 'types.ts', mime: 'text/x-typescript' }) }),

  // ----- HTML / CSS -----
  T({ id: 'html-formatter', name: 'HTML Formatter', desc: 'Indent messy HTML so it’s readable', icon: I.code, group: 'Code', keywords: 'html beautify format pretty indent',
    sample: '<!doctype html><html><head><title>Demo</title><style>body{margin:0}</style></head><body><div class="card"><h1>Hello</h1><p>Some <b>bold</b> text</p><ul><li>One</li><li>Two</li></ul></div><script>console.log("hi")</script></body></html>', mono: true,
    fields: [fNum('indent', 'Indent', 2, { min: 1, max: 8 }), fNum('wrap', 'Wrap lines at', 120, { min: 0, help: '0 = never' })],
    fn: async (s, o) => out((await beautify()).html(s, { indent_size: o.indent | 0 || 2, wrap_line_length: o.wrap | 0, indent_inner_html: true, extra_liners: [], end_with_newline: false }).replace(/\n\s*\n(\s*<\/(script|style)>)/g, '\n$1') + '\n', { name: 'formatted.html', mime: 'text/html' }) }),
  T({ id: 'html-minifier', name: 'HTML Minifier', desc: 'Shrink HTML: collapse whitespace and drop comments (keeps <pre> and scripts intact)', icon: I.code, group: 'Code', keywords: 'html minify compress',
    sample: '<!-- header -->\n<div   class="card">\n  <h1> Hello </h1>\n  <pre>  keep   this  </pre>\n  <style> a { color : #ff0000 ; } </style>\n</div>', mono: true, fields: [fChk('comments', 'Remove comments', true), fChk('attrs', 'Drop optional quotes and empty attributes', false)],
    fn: (s, o) => { const r = minifyHTML(s, o as any); return [out(r, { name: 'min.html', mime: 'text/html' }), stats([['Before', `${enc.encode(s).length} B`], ['After', `${enc.encode(r).length} B`]])]; } }),
  T({ id: 'css-formatter', name: 'CSS Formatter', desc: 'Indent and space out CSS so it’s readable', icon: I.palette, group: 'Code', keywords: 'css beautify format pretty',
    sample: '.card{display:flex;gap:8px;padding:12px 16px}.card:hover,.card:focus{color:#ff0000}@media (max-width:600px){.card{display:block}}', mono: true, fields: [fNum('indent', 'Indent', 2, { min: 1, max: 8 })],
    fn: async (s, o) => out((await beautify()).css(s, { indent_size: o.indent | 0 || 2, newline_between_rules: true, end_with_newline: true }), { name: 'formatted.css', mime: 'text/css' }) }),
  T({ id: 'css-minifier', name: 'CSS Minifier', desc: 'Shrink CSS: strip comments, whitespace and redundant units', icon: I.palette, group: 'Code', keywords: 'css minify compress',
    sample: '/* card */\n.card {\n  margin: 0px auto;\n  color: #ff0000;\n  padding: 12px 16px;\n}\n\n.card:hover { color : #333333 ; }', mono: true,
    fn: (s) => { const r = minifyCSS(s); return [out(r, { name: 'min.css', mime: 'text/css' }), stats([['Before', `${enc.encode(s).length} B`], ['After', `${enc.encode(r).length} B`]])]; } }),

  // ----- mock data -----
  formTool('dev', { id: 'mock-data-generator', name: 'Mock Data Generator', desc: 'Fake but realistic rows (names, emails, cities, numbers, dates) as JSON, CSV or SQL', icon: I.database, group: 'Mock data', keywords: 'fake data faker test seed sample rows', fields: mockFields('json'), action: 'Generate', fn: mockOut }),
  formTool('dev', { id: 'mock-json-generator', name: 'Mock JSON Generator', desc: 'Generate an array of fake JSON objects from a list of fields', icon: I.braces, group: 'Mock data', keywords: 'fake json mock api response', fields: mockFields('json'), action: 'Generate', fn: mockOut }),
  formTool('dev', { id: 'mock-csv-generator', name: 'Mock CSV Generator', desc: 'Generate a CSV file of fake rows for testing imports', icon: I.table, group: 'Mock data', keywords: 'fake csv mock test data', fields: mockFields('csv'), action: 'Generate', fn: mockOut }),
];

function fmtDur(sec: number) { const d = Math.floor(sec / 86400), hh = Math.floor((sec % 86400) / 3600), m = Math.floor((sec % 3600) / 60); return d ? `${d}d ${hh}h` : hh ? `${hh}h ${m}m` : `${m}m`; }
