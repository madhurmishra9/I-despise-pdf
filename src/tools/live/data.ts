// Data tools: CSV and JSON wrangling, charts and statistics.
import { h } from '../../lib/dom';
import { I } from '../icons';
import type { Block, LiveTool } from '../types';
import { columnKind, DELIMS, parseCSV, readGrid, toCSV, toRecords, typed, type Grid } from './csv';
import { jsonErrorAt, lineCol, parseJSON, sortKeys } from './dev-code';
import { fChk, fNum, fSel, fSeg, fText, fail, lines, note, num, out, pairTool, stats, table, textTool } from './kit';

const T = (d: Parameters<typeof textTool>[1]) => textTool('data', d);
const SAMPLE_CSV = `name,department,salary,start_date,city
Ana Ruiz,Engineering,98000,2021-03-15,Madrid
Ben Okoro,Sales,61000,2019-11-01,Lagos
Chen Wei,Engineering,105000,2018-06-20,Shanghai
Dana Kim,Marketing,72000,2022-01-10,
Eli Novak,Sales,58000,2023-04-03,Prague
Fay Lund,Engineering,,2020-09-28,Oslo
Ben Okoro,Sales,61000,2019-11-01,Lagos`;
const CSV_FIELDS = [fSel('delim', 'Delimiter', DELIMS)];

/** Find a column by name (case-insensitive) or 1-based number. */
export function colIndex(head: string[], spec: string, what = 'column') {
  const s = String(spec ?? '').trim();
  if (!s) fail(`Choose a ${what}`);
  const byName = head.findIndex((x) => x.toLowerCase() === s.toLowerCase());
  if (byName >= 0) return byName;
  if (/^\d+$/.test(s) && +s >= 1 && +s <= head.length) return +s - 1;
  return fail(`No ${what} called “${s}”. Columns: ${head.join(', ')}`);
}
const colList = (head: string[], spec: string) => String(spec ?? '').split(',').map((x) => x.trim()).filter(Boolean).map((x) => colIndex(head, x));
const records = (s: string, delim: string) => { const { grid, delim: d } = readGrid(s, delim); return { ...toRecords(grid), delim: d }; };
const csvOut = (head: string[], rows: string[][], d: string, name = 'data.csv', label?: string): Block[] => [out(toCSV([head, ...rows], d), { name, mime: 'text/csv', label, wrap: false }), table(head, rows.slice(0, 200), { label: rows.length > 200 ? `Preview (first 200 of ${rows.length})` : 'Preview' })];
const numVal = (v: string) => { const t = v.trim().replace(/[$€£¥₹,\s]/g, '').replace(/%$/, ''); return t !== '' && Number.isFinite(+t) ? +t : NaN; };

// ---------- statistics ----------
export function numbersFrom(s: string) {
  const vals = (s.match(/[-+]?(?:\d+(?:[.,]\d+)*(?:\.\d+)?|\.\d+)(?:[eE][-+]?\d+)?/g) ?? []).map((x) => (/,\d{3}(\D|$)/.test(x) || (x.includes(',') && x.includes('.')) ? x.replace(/,/g, '') : x.replace(',', '.'))).map(Number).filter(Number.isFinite);
  if (!vals.length) fail('Type or paste some numbers');
  return vals;
}
export function quantile(sorted: number[], p: number) { // linear interpolation, like Excel PERCENTILE.INC / NumPy default
  if (sorted.length === 1) return sorted[0];
  const i = (sorted.length - 1) * p; const lo = Math.floor(i), hi = Math.ceil(i);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (i - lo);
}
export function describe(v: number[]) {
  const n = v.length; const sorted = [...v].sort((a, b) => a - b);
  const sum = v.reduce((a, b) => a + b, 0); const mean = sum / n;
  const ss = v.reduce((a, b) => a + (b - mean) ** 2, 0);
  const counts = new Map<number, number>(); for (const x of v) counts.set(x, (counts.get(x) ?? 0) + 1);
  const top = Math.max(...counts.values());
  const modes = top > 1 ? [...counts].filter(([, c]) => c === top).map(([x]) => x).sort((a, b) => a - b) : [];
  const sdS = n > 1 ? Math.sqrt(ss / (n - 1)) : NaN, sdP = Math.sqrt(ss / n);
  const m3 = v.reduce((a, b) => a + (b - mean) ** 3, 0) / n;
  return { n, sum, mean, median: quantile(sorted, 0.5), modes, min: sorted[0], max: sorted[n - 1], range: sorted[n - 1] - sorted[0], q1: quantile(sorted, 0.25), q3: quantile(sorted, 0.75),
    varS: n > 1 ? ss / (n - 1) : NaN, varP: ss / n, sdS, sdP, sem: sdS / Math.sqrt(n), cv: mean ? (sdS / Math.abs(mean)) * 100 : NaN, skew: sdP ? m3 / sdP ** 3 : 0,
    geo: v.every((x) => x > 0) ? Math.exp(v.reduce((a, b) => a + Math.log(b), 0) / n) : NaN, harm: v.every((x) => x > 0) ? n / v.reduce((a, b) => a + 1 / b, 0) : NaN, sorted };
}

// ---------- JSON helpers ----------
function jsonTree(v: unknown, key: string | null, depth: number, path: string): HTMLElement {
  const kind = Array.isArray(v) ? 'array' : v === null ? 'null' : typeof v;
  const label = key === null ? null : h('span', { class: 'jt-key' }, key, ': ');
  if (kind === 'object' || kind === 'array') {
    const entries = Object.entries(v as object);
    const summary = h('summary', { title: path }, label, h('span', { class: 'jt-type' }, kind === 'array' ? `[${entries.length}]` : `{${entries.length}}`));
    const det = h('details', { class: 'jt-node', open: depth < 2 }, summary);
    const body = h('div', { class: 'jt-kids' });
    for (const [k, x] of entries.slice(0, 500)) body.append(jsonTree(x, Array.isArray(v) ? `${k}` : k, depth + 1, Array.isArray(v) ? `${path}[${k}]` : /^[A-Za-z_$][\w$]*$/.test(k) ? `${path}.${k}` : `${path}[${JSON.stringify(k)}]`));
    if (entries.length > 500) body.append(h('div', { class: 'muted small' }, `…and ${entries.length - 500} more`));
    det.append(body);
    return det;
  }
  return h('div', { class: 'jt-leaf', title: path }, label, h('span', { class: `jt-${kind}` }, kind === 'string' ? JSON.stringify(v) : String(v)));
}
function jsonStats(v: unknown) {
  let objects = 0, arrays = 0, values = 0, depth = 0; const keys = new Set<string>();
  const walk = (x: unknown, d: number) => { depth = Math.max(depth, d); if (Array.isArray(x)) { arrays++; x.forEach((y) => walk(y, d + 1)); } else if (x && typeof x === 'object') { objects++; for (const [k, y] of Object.entries(x)) { keys.add(k); walk(y, d + 1); } } else values++; };
  walk(v, 0);
  return [['Objects', objects], ['Arrays', arrays], ['Values', values], ['Unique keys', keys.size], ['Max depth', depth]] as [string, number][];
}
export function jsonSchema(v: unknown, draft = '2020-12', required = true): any {
  const type = (x: unknown) => (x === null ? 'null' : Array.isArray(x) ? 'array' : Number.isInteger(x) ? 'integer' : typeof x);
  const fmt = (s: string) => (/^\d{4}-\d\d-\d\dT\d\d:\d\d/.test(s) ? 'date-time' : /^\d{4}-\d\d-\d\d$/.test(s) ? 'date' : /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(s) ? 'email' : /^https?:\/\//.test(s) ? 'uri' : /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s) ? 'uuid' : undefined);
  const merge = (xs: unknown[]): any => {
    const types = [...new Set(xs.map(type))];
    if (types.includes('integer') && types.includes('number')) types.splice(types.indexOf('integer'), 1);
    const sch: any = { type: types.length === 1 ? types[0] : types };
    if (types.includes('object')) {
      const objs = xs.filter((x) => type(x) === 'object') as Record<string, unknown>[];
      const keys = [...new Set(objs.flatMap((o) => Object.keys(o)))];
      sch.properties = Object.fromEntries(keys.map((k) => [k, merge(objs.filter((o) => k in o).map((o) => o[k]))]));
      const req = keys.filter((k) => objs.every((o) => k in o));
      if (required && req.length) sch.required = req;
    }
    if (types.includes('array')) { const items = (xs.filter(Array.isArray) as unknown[][]).flat(); if (items.length) sch.items = merge(items); }
    if (types.length === 1 && types[0] === 'string') { const f = [...new Set((xs as string[]).map(fmt))]; if (f.length === 1 && f[0]) sch.format = f[0]; }
    return sch;
  };
  return { $schema: draft === '07' ? 'http://json-schema.org/draft-07/schema#' : 'https://json-schema.org/draft/2020-12/schema', ...merge([v]) };
}
type Change = [string, string, string, string];
export function jsonDiff(a: unknown, b: unknown, path = '$', res: Change[] = []): Change[] {
  const t = (x: unknown) => (x === null ? 'null' : Array.isArray(x) ? 'array' : typeof x);
  const show = (x: unknown) => (x === undefined ? '' : JSON.stringify(x));
  if (t(a) !== t(b)) { res.push(['Changed', path, show(a), show(b)]); return res; }
  if (t(a) === 'object' || t(a) === 'array') {
    const ka = Object.keys(a as object), kb = Object.keys(b as object);
    const p = (k: string) => (Array.isArray(a) ? `${path}[${k}]` : /^[A-Za-z_$][\w$]*$/.test(k) ? `${path}.${k}` : `${path}[${JSON.stringify(k)}]`);
    for (const k of ka) if (!(k in (b as object))) res.push(['Removed', p(k), show((a as any)[k]), '']);
    for (const k of kb) if (!(k in (a as object))) res.push(['Added', p(k), '', show((b as any)[k])]);
    for (const k of ka) if (k in (b as object)) jsonDiff((a as any)[k], (b as any)[k], p(k), res);
  } else if (a !== b) res.push(['Changed', path, show(a), show(b)]);
  return res;
}

// ---------- charts ----------
// The reference palette's eight categorical slots, in their validated order,
// with the dark steps selected for the dark surface (not an automatic flip).
const SERIES_LIGHT = ['#257de0', '#f47230', '#00b894', '#f2a600', '#ee7fac', '#008a17', '#6a4ce2', '#ec4647'];
const SERIES_DARK = ['#338ced', '#e76624', '#00a888', '#d28e05', '#e24d8b', '#0aac23', '#9887ef', '#eb6263'];
const INK = { light: { surface: '#ffffff', text: '#191919', text2: '#666666', grid: '#e7e7e7', axis: '#c2c2c2' }, dark: { surface: '#191919', text: '#efefef', text2: '#9c9c9c', grid: '#303030', axis: '#474747' } };
const compact = (n: number) => { const a = Math.abs(n); return a >= 1e9 ? `${+(n / 1e9).toFixed(1)}B` : a >= 1e6 ? `${+(n / 1e6).toFixed(1)}M` : a >= 1e4 ? `${+(n / 1e3).toFixed(1)}K` : n.toLocaleString('en-US', { maximumFractionDigits: 2 }); };
function niceTicks(min: number, max: number, count = 5) {
  if (min === max) { max = min + 1; }
  const span = max - min; const step0 = span / count; const mag = 10 ** Math.floor(Math.log10(step0));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => span / s <= count) ?? mag * 10;
  const lo = Math.floor(min / step) * step, hi = Math.ceil(max / step) * step;
  const ticks: number[] = []; for (let v = lo; v <= hi + step / 2; v += step) ticks.push(+v.toFixed(10));
  return ticks;
}
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
export function chartSVG(kind: string, labels: string[], series: { name: string; values: number[] }[], o: { title?: string; mode: 'light' | 'dark'; yLabel?: string; zero?: boolean; w?: number }) {
  const ink = INK[o.mode]; const pal = o.mode === 'dark' ? SERIES_DARK : SERIES_LIGHT;
  const horiz = kind === 'hbar';
  const W = Math.round(Math.max(300, Math.min(720, o.w ?? 720))), top = o.title ? 44 : 16, legendH = series.length > 1 ? 28 : 0;
  const all = series.flatMap((s) => s.values).filter(Number.isFinite);
  if (!all.length) fail('No numbers to plot in the value column(s)');
  let lo = Math.min(...all), hi = Math.max(...all);
  if (kind !== 'scatter' && kind !== 'line') { lo = Math.min(0, lo); hi = Math.max(0, hi); }
  if (o.zero) lo = Math.min(0, lo);
  const ticks = niceTicks(lo, hi); const t0 = ticks[0], t1 = ticks[ticks.length - 1];
  const labW = horiz ? Math.min(180, Math.max(40, ...labels.map((l) => l.length * 7))) : 56;
  const rowH = 28;
  const H = horiz ? top + legendH + labels.length * rowH + 40 : Math.round(Math.max(260, Math.min(380, W * 0.6)) + top + legendH - 16);
  const L = horiz ? labW + 12 : 64, R = 24, B = horiz ? 32 : 56, plotT = top + legendH;
  const pw = W - L - R, ph = H - plotT - B;
  const sv = (v: number) => (horiz ? L + ((v - t0) / (t1 - t0)) * pw : plotT + ph - ((v - t0) / (t1 - t0)) * ph);
  const parts: string[] = [];
  parts.push(`<rect width="${W}" height="${H}" fill="${ink.surface}"/>`);
  if (o.title) parts.push(`<text x="16" y="28" font-size="16" font-weight="600" fill="${ink.text}">${esc(o.title)}</text>`);
  // grid + value axis
  for (const t of ticks) {
    const p = sv(t);
    parts.push(horiz ? `<line x1="${p}" x2="${p}" y1="${plotT}" y2="${plotT + labels.length * rowH}" stroke="${t === 0 ? ink.axis : ink.grid}" stroke-width="1"/>` : `<line x1="${L}" x2="${W - R}" y1="${p}" y2="${p}" stroke="${t === 0 ? ink.axis : ink.grid}" stroke-width="1"/>`);
    parts.push(horiz ? `<text x="${p}" y="${plotT + labels.length * rowH + 18}" font-size="11" text-anchor="middle" fill="${ink.text2}" style="font-variant-numeric:tabular-nums">${compact(t)}</text>` : `<text x="${L - 8}" y="${p + 4}" font-size="11" text-anchor="end" fill="${ink.text2}" style="font-variant-numeric:tabular-nums">${compact(t)}</text>`);
  }
  if (o.yLabel && !horiz) parts.push(`<text transform="translate(14 ${plotT + ph / 2}) rotate(-90)" font-size="11" text-anchor="middle" fill="${ink.text2}">${esc(o.yLabel)}</text>`);
  const n = labels.length;
  const band = (horiz ? labels.length * rowH : pw) / Math.max(1, n);
  const showEvery = Math.max(1, Math.ceil(n / (horiz ? 1000 : Math.floor(pw / 56))));
  labels.forEach((l, i) => {
    if (i % showEvery) return;
    const c = (i + 0.5) * band;
    const txt = l.length > 18 ? l.slice(0, 17) + '…' : l;
    parts.push(horiz ? `<text x="${L - 8}" y="${plotT + c + 4}" font-size="12" text-anchor="end" fill="${ink.text}">${esc(txt)}</text>` : kind === 'scatter' ? '' : `<text x="${L + c}" y="${plotT + ph + 18}" font-size="11" text-anchor="middle" fill="${ink.text2}">${esc(txt)}</text>`);
  });
  const base = sv(Math.max(t0, Math.min(t1, 0)));
  if (kind === 'bar' || kind === 'hbar') {
    const k = series.length; const thick = Math.min(24, (band * 0.7) / k);
    series.forEach((s, si) => s.values.forEach((v, i) => {
      if (!Number.isFinite(v)) return;
      const c = i * band + band / 2 - (k * thick + (k - 1) * 2) / 2 + si * (thick + 2);
      const p = sv(v); const len = Math.abs(p - base); const r = Math.min(4, len, thick / 2);
      const tip = `${esc(labels[i])} · ${esc(s.name)}: ${v.toLocaleString('en-US')}`;
      // 4px rounded data end, square at the baseline.
      const d = horiz
        ? (v >= 0 ? `M${base},${plotT + c}h${len - r}a${r},${r} 0 0 1 ${r},${r}v${thick - 2 * r}a${r},${r} 0 0 1 -${r},${r}h-${len - r}z` : `M${base},${plotT + c}h-${len - r}a${r},${r} 0 0 0 -${r},${r}v${thick - 2 * r}a${r},${r} 0 0 0 ${r},${r}h${len - r}z`)
        : (v >= 0 ? `M${L + c},${base}v-${len - r}a${r},${r} 0 0 1 ${r},-${r}h${thick - 2 * r}a${r},${r} 0 0 1 ${r},${r}v${len - r}z` : `M${L + c},${base}v${len - r}a${r},${r} 0 0 0 ${r},${r}h${thick - 2 * r}a${r},${r} 0 0 0 ${r},-${r}v-${len - r}z`);
      parts.push(`<path d="${d}" fill="${pal[si]}"><title>${tip}</title></path>`);
    }));
    // Selective labels: one series and few bars → value at the tip.
    if (k === 1 && n <= 16 && band >= 36) series[0].values.forEach((v, i) => { if (!Number.isFinite(v)) return; const c = i * band + band / 2; const p = sv(v); parts.push(horiz ? `<text x="${p + (v >= 0 ? 6 : -6)}" y="${plotT + c + 4}" font-size="11" text-anchor="${v >= 0 ? 'start' : 'end'}" fill="${ink.text}">${compact(v)}</text>` : `<text x="${L + c}" y="${p + (v >= 0 ? -6 : 14)}" font-size="11" text-anchor="middle" fill="${ink.text}">${compact(v)}</text>`); });
  } else if (kind === 'line' || kind === 'area') {
    series.forEach((s, si) => {
      const pts = s.values.map((v, i) => (Number.isFinite(v) ? [L + (i + 0.5) * band, sv(v)] : null));
      const segs: string[] = []; let cur = '';
      pts.forEach((p) => { if (!p) { if (cur) segs.push(cur); cur = ''; return; } cur += `${cur ? 'L' : 'M'}${p[0].toFixed(1)},${p[1].toFixed(1)}`; }); if (cur) segs.push(cur);
      if (kind === 'area') for (const sg of segs) { const xs = [...sg.matchAll(/[ML]([\d.]+),/g)].map((m) => m[1]); parts.push(`<path d="${sg}L${xs[xs.length - 1]},${base}L${xs[0]},${base}Z" fill="${pal[si]}" fill-opacity="0.1"/>`); }
      for (const sg of segs) parts.push(`<path d="${sg}" fill="none" stroke="${pal[si]}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>`);
      pts.forEach((p, i) => { if (p) parts.push(`<circle cx="${p[0].toFixed(1)}" cy="${p[1].toFixed(1)}" r="${n <= 30 ? 4 : 2.5}" fill="${pal[si]}" stroke="${ink.surface}" stroke-width="2"><title>${esc(labels[i])} · ${esc(s.name)}: ${s.values[i].toLocaleString('en-US')}</title></circle>`); });
      const last = [...pts].reverse().find(Boolean); const lastV = [...s.values].reverse().find(Number.isFinite);
      if (last && series.length === 1 && lastV !== undefined) parts.push(`<text x="${last[0]}" y="${last[1] - 10}" font-size="11" text-anchor="end" fill="${ink.text}">${compact(lastV)}</text>`);
    });
  } else if (kind === 'scatter') {
    // x is the label column parsed as numbers.
    const xs = labels.map(numVal); const fx = xs.filter(Number.isFinite);
    if (!fx.length) fail('For a scatter plot the label column must hold numbers too');
    const xt = niceTicks(Math.min(...fx), Math.max(...fx)); const x0 = xt[0], x1 = xt[xt.length - 1];
    const px = (v: number) => L + ((v - x0) / (x1 - x0)) * pw;
    for (const t of xt) parts.push(`<text x="${px(t)}" y="${plotT + ph + 18}" font-size="11" text-anchor="middle" fill="${ink.text2}">${compact(t)}</text>`);
    series.slice(0, 3).forEach((s, si) => s.values.forEach((v, i) => { if (Number.isFinite(v) && Number.isFinite(xs[i])) parts.push(`<circle cx="${px(xs[i]).toFixed(1)}" cy="${sv(v).toFixed(1)}" r="4" fill="${pal[si]}" stroke="${ink.surface}" stroke-width="2"><title>${s.name}: (${xs[i]}, ${v})</title></circle>`); }));
  }
  if (series.length > 1) {
    let x = 16;
    series.forEach((s, si) => { parts.push(kind === 'line' ? `<line x1="${x}" x2="${x + 14}" y1="${top + 10}" y2="${top + 10}" stroke="${pal[si]}" stroke-width="2"/>` : `<rect x="${x}" y="${top + 4}" width="12" height="12" rx="3" fill="${pal[si]}"/>`); parts.push(`<text x="${x + 18}" y="${top + 14}" font-size="12" fill="${ink.text2}">${esc(s.name)}</text>`); x += 34 + s.name.length * 7; });
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" font-family="system-ui, -apple-system, 'Segoe UI', sans-serif" role="img" aria-label="${esc(o.title || 'Chart')}">${parts.join('')}</svg>`;
}
export async function svgToPng(svg: string, scale = 2): Promise<Blob> {
  const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
  try {
    const img = new Image(); img.src = url; await img.decode();
    const c = document.createElement('canvas'); c.width = img.width * scale; c.height = img.height * scale;
    const g = c.getContext('2d')!; g.scale(scale, scale); g.drawImage(img, 0, 0);
    return await new Promise<Blob>((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('PNG export failed'))), 'image/png'));
  } finally { URL.revokeObjectURL(url); }
}
export const appMode = (): 'light' | 'dark' => (document.documentElement.dataset.theme === 'dark' || (document.documentElement.dataset.theme !== 'light' && matchMedia('(prefers-color-scheme: dark)').matches) ? 'dark' : 'light');

// ---------- CSV cleaning ----------
function cleanGrid(grid: Grid, o: Record<string, any>) {
  let g = grid.map((r) => [...r]);
  const report: [string, number][] = [];
  const count = (label: string, n: number) => { if (n) report.push([label, n]); };
  if (o.trim) { let n = 0; g = g.map((r) => r.map((c) => { const t = c.replace(/[\u00a0\u200b\ufeff]/g, ' ').trim().replace(/\s{2,}/g, ' '); if (t !== c) n++; return t; })); count('Cells trimmed', n); }
  const width = Math.max(...g.map((r) => r.length)); g = g.map((r) => [...r, ...Array(width - r.length).fill('')]);
  if (o.emptyRows) { const before = g.length; g = g.filter((r, i) => i === 0 || r.some((c) => c.trim())); count('Empty rows removed', before - g.length); }
  if (o.emptyCols) { const keep = g[0].map((_, j) => g.slice(1).some((r) => r[j].trim())); const n = keep.filter((k) => !k).length; g = g.map((r) => r.filter((_, j) => keep[j])); count('Empty columns removed', n); }
  if (o.dedupe) { const seen = new Set<string>(); const before = g.length; g = g.filter((r, i) => { if (!i) return true; const k = JSON.stringify(r.map((c) => c.toLowerCase())); if (seen.has(k)) return false; seen.add(k); return true; }); count('Duplicate rows removed', before - g.length); }
  if (o.headers) { const seen = new Map<string, number>(); g[0] = g[0].map((x, i) => { let k = x.trim().toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '_').replace(/^_|_$/g, '') || `column_${i + 1}`; const n = seen.get(k) ?? 0; seen.set(k, n + 1); if (n) k += `_${n + 1}`; return k; }); report.push(['Headers normalised', g[0].length]); }
  if (o.numbers) { let n = 0; g = g.map((r, i) => (i ? r.map((c) => { if (/^[-+]?[$€£¥₹]?\s?\d{1,3}(,\d{3})+(\.\d+)?$/.test(c.trim())) { n++; return c.replace(/[$€£¥₹,\s]/g, ''); } return c; }) : r)); count('Numbers unformatted', n); }
  if (o.case !== 'keep') { g = g.map((r, i) => (i ? r.map((c) => (/\d/.test(c) && !/[a-z]{3}/i.test(c) ? c : o.case === 'upper' ? c.toUpperCase() : o.case === 'lower' ? c.toLowerCase() : c.toLowerCase().replace(/(^|[\s'-])\p{L}/gu, (m) => m.toUpperCase()))) : r)); }
  return { grid: g, report };
}

// ---------- validator ----------
function validateCSV(text: string, delim: string) {
  const issues: [number, string][] = [];
  if (/^\ufeff/.test(text)) issues.push([1, 'Starts with a byte-order mark (BOM); some tools show it as junk']);
  // Track quotes per physical line to report unclosed ones.
  let inQ = false, line = 1, qLine = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '"') { if (inQ && text[i + 1] === '"') { i++; continue; } if (!inQ) { const prev = text[i - 1]; if (prev !== undefined && prev !== delim && prev !== '\n' && prev !== '\r') issues.push([line, 'A quote appears in the middle of an unquoted field']); qLine = line; } inQ = !inQ; if (!inQ) { const nx = text[i + 1]; if (nx !== undefined && nx !== delim && nx !== '\n' && nx !== '\r') issues.push([line, 'Text follows a closing quote in the same field']); } }
    else if (c === '\n') line++;
  }
  if (inQ) issues.push([qLine, 'A quoted field is never closed']);
  const grid = parseCSV(text, delim);
  const width = grid[0]?.length ?? 0;
  let lineNo = 1;
  grid.forEach((r, i) => {
    const isBlank = r.length === 1 && r[0] === '';
    if (isBlank && i < grid.length - 1) issues.push([lineNo, 'Blank line']);
    else if (!isBlank && r.length !== width) issues.push([lineNo, `Has ${r.length} fields; the header has ${width}`]);
    lineNo += 1 + r.reduce((n, c) => n + (c.match(/\n/g)?.length ?? 0), 0);
  });
  const head = grid[0] ?? [];
  const dup = head.filter((x, i) => x && head.indexOf(x) !== i); if (dup.length) issues.push([1, `Duplicate header names: ${[...new Set(dup)].join(', ')}`]);
  if (head.some((x) => !x.trim())) issues.push([1, 'Some header cells are empty']);
  if (/\r\n/.test(text) && /[^\r]\n/.test(text)) issues.push([1, 'Mixes Windows (CRLF) and Unix (LF) line endings']);
  return { issues: issues.sort((a, b) => a[0] - b[0]), rows: grid.filter((r) => !(r.length === 1 && r[0] === '')).length, width };
}

// ---------- CSV formatter (aligned text) ----------
function alignedTable(head: string[], rows: string[][], style: string) {
  const all = [head, ...rows];
  const w = head.map((_, j) => Math.max(3, ...all.map((r) => [...(r[j] ?? '')].length)));
  const isNum = head.map((_, j) => rows.length > 0 && rows.every((r) => !r[j] || Number.isFinite(numVal(r[j]))));
  const cell = (v: string, j: number) => (isNum[j] ? v.padStart(w[j]) : v.padEnd(w[j]));
  if (style === 'markdown') return [`| ${head.map(cell).join(' | ')} |`, `| ${w.map((x, j) => (isNum[j] ? '-'.repeat(x - 1) + ':' : '-'.repeat(x))).join(' | ')} |`, ...rows.map((r) => `| ${head.map((_, j) => cell(r[j] ?? '', j)).join(' | ')} |`)].join('\n');
  const sep = `+${w.map((x) => '-'.repeat(x + 2)).join('+')}+`;
  return [sep, `| ${head.map(cell).join(' | ')} |`, sep.replace(/-/g, '='), ...rows.map((r) => `| ${head.map((_, j) => cell(r[j] ?? '', j)).join(' | ')} |`), sep].join('\n');
}

const OPS: [string, string][] = [['contains', 'contains'], ['equals', 'equals'], ['not', 'does not contain'], ['starts', 'starts with'], ['gt', '> (number)'], ['lt', '< (number)'], ['empty', 'is empty'], ['notempty', 'is not empty'], ['regex', 'matches regex']];

export const DATA_TOOLS: LiveTool[] = [
  // ----- CSV -----
  T({ id: 'csv-studio', name: 'CSV Studio', desc: 'Open a CSV to view it as a table, sort, search, pick columns and export as CSV, TSV, JSON or Markdown', icon: I.table, group: 'CSV', keywords: 'csv viewer editor table excel open spreadsheet',
    sample: SAMPLE_CSV, mono: true, accept: '.csv,.tsv,.txt,text/csv', fields: [...CSV_FIELDS, fText('search', 'Search rows', ''), fText('sort', 'Sort by column', ''), fChk('desc', 'Descending', false), fText('cols', 'Show only columns (comma-separated, empty = all)', ''), fSel('fmt', 'Export as', [['csv', 'CSV'], ['tsv', 'TSV'], ['json', 'JSON'], ['md', 'Markdown table']])],
    fn: (s, o) => {
      const { head, rows, delim } = records(s, o.delim);
      let r = rows;
      if (o.search) { const q = o.search.toLowerCase(); r = r.filter((x) => x.some((c) => c.toLowerCase().includes(q))); }
      if (o.sort) { const j = colIndex(head, o.sort); const nums = r.every((x) => !x[j] || Number.isFinite(numVal(x[j]))); r = [...r].sort((a, b) => (nums ? (numVal(a[j]) || 0) - (numVal(b[j]) || 0) : a[j].localeCompare(b[j], undefined, { numeric: true, sensitivity: 'base' })) * (o.desc ? -1 : 1)); }
      let hd = head; if (o.cols) { const idx = colList(head, o.cols); hd = idx.map((j) => head[j]); r = r.map((x) => idx.map((j) => x[j])); }
      const text = o.fmt === 'json' ? JSON.stringify(r.map((x) => Object.fromEntries(hd.map((k, j) => [k, typed(x[j])]))), null, 2) : o.fmt === 'md' ? alignedTable(hd, r, 'markdown') : toCSV([hd, ...r], o.fmt === 'tsv' ? '\t' : delim);
      return [stats([['Rows', `${r.length}${r.length !== rows.length ? ` of ${rows.length}` : ''}`], ['Columns', hd.length], ['Delimiter', delim === '\t' ? 'Tab' : delim]]), table(hd, r.slice(0, 1000)), out(text, { label: 'Export', name: `data.${o.fmt === 'md' ? 'md' : o.fmt}`, mime: o.fmt === 'json' ? 'application/json' : o.fmt === 'tsv' ? 'text/tab-separated-values' : o.fmt === 'md' ? 'text/markdown' : 'text/csv', wrap: false })];
    } }),
  T({ id: 'csv-analyzer', name: 'CSV Analyzer', desc: 'Profile every column: type, blanks, unique values, min, max, mean and the most common value', icon: I.chart, group: 'CSV', keywords: 'csv profile analyze columns summary statistics',
    sample: SAMPLE_CSV, mono: true, accept: '.csv,.tsv,.txt', fields: CSV_FIELDS,
    fn: (s, o) => {
      const { head, rows } = records(s, o.delim);
      const prof = head.map((h0, j) => {
        const vals = rows.map((r) => r[j] ?? ''); const filled = vals.filter((v) => v.trim()); const kind = columnKind(vals);
        const nums = filled.map(numVal).filter(Number.isFinite);
        const counts = new Map<string, number>(); for (const v of filled) counts.set(v, (counts.get(v) ?? 0) + 1);
        const top = [...counts].sort((a, b) => b[1] - a[1])[0];
        const d = nums.length && (kind === 'integer' || kind === 'number') ? describe(nums) : null;
        const lens = filled.map((v) => v.length);
        return [h0, kind, filled.length, rows.length - filled.length, counts.size, d ? num(d.min) : kind === 'date' ? [...filled].sort()[0] : lens.length ? `${Math.min(...lens)} chars` : '—', d ? num(d.max) : kind === 'date' ? [...filled].sort().at(-1)! : lens.length ? `${Math.max(...lens)} chars` : '—', d ? num(d.mean, 2) : '—', top ? `${top[0]} (${top[1]})` : '—'];
      });
      return [stats([['Rows', rows.length], ['Columns', head.length], ['Empty cells', rows.reduce((n, r) => n + head.filter((_, j) => !(r[j] ?? '').trim()).length, 0)], ['Duplicate rows', rows.length - new Set(rows.map((r) => JSON.stringify(r))).size]]),
        table(['Column', 'Type', 'Filled', 'Blank', 'Unique', 'Min', 'Max', 'Mean', 'Most common'], prof, { name: 'column-profile.csv' })];
    } }),
  T({ id: 'csv-cleaner', name: 'CSV Cleaner', desc: 'Fix messy CSV: trim spaces, drop empty rows and columns, remove duplicates, tidy headers and numbers', icon: I.wand, group: 'CSV', keywords: 'csv clean tidy fix trim duplicates',
    sample: 'Name , Email Address,Amount,Notes\n  ana  , ANA@EXAMPLE.COM ,"$1,200.50",\n,,,\nBen,ben@example.com,950,\n  ana  , ANA@EXAMPLE.COM ,"$1,200.50",', mono: true, accept: '.csv,.tsv,.txt',
    fields: [...CSV_FIELDS, fChk('trim', 'Trim spaces in cells', true), fChk('emptyRows', 'Remove empty rows', true), fChk('emptyCols', 'Remove empty columns', true), fChk('dedupe', 'Remove duplicate rows', true), fChk('headers', 'Normalise headers (snake_case)', false), fChk('numbers', 'Strip thousands separators and currency', false), fSel('case', 'Text case', [['keep', 'Keep'], ['lower', 'lowercase'], ['upper', 'UPPERCASE'], ['title', 'Title Case']])],
    fn: (s, o) => {
      // Parse without readGrid's blank-row filter so the cleaner can report what it removed.
      const { delim } = readGrid(s, o.delim);
      const { grid: g, report } = cleanGrid(parseCSV(s.replace(/^\ufeff/, ''), delim), o);
      return [report.length ? stats(report) : note('Nothing needed cleaning', 'ok'), ...csvOut(g[0], g.slice(1), delim, 'cleaned.csv')];
    } }),
  T({ id: 'csv-charts', name: 'CSV Charts', desc: 'Turn CSV columns into a bar, line, area or scatter chart, and save it as PNG or SVG', icon: I.chart, group: 'CSV', keywords: 'csv chart graph plot bar line visualize',
    sample: 'month,revenue,costs\nJan,12000,9000\nFeb,13500,9400\nMar,12800,9900\nApr,15900,10100\nMay,17200,10800\nJun,16400,11000', mono: true, accept: '.csv,.tsv,.txt',
    fields: [...CSV_FIELDS, fSel('kind', 'Chart', [['bar', 'Columns'], ['hbar', 'Bars (horizontal)'], ['line', 'Line'], ['area', 'Area'], ['scatter', 'Scatter']]), fText('x', 'Label column', '1'), fText('y', 'Value column(s), comma-separated', '2'), fText('title', 'Title', ''), fChk('zero', 'Start the value axis at zero', true), fNum('max', 'Most categories to show', 50, { min: 2, max: 500 })],
    fn: async (s, o) => {
      const { head, rows } = records(s, o.delim);
      const xi = colIndex(head, o.x, 'label column'); let ys = colList(head, o.y);
      if (!ys.length) fail('Choose at least one value column');
      const blocks: Block[] = [];
      if (ys.length > 8) { ys = ys.slice(0, 8); blocks.push(note('Only the first 8 value columns are shown; more would need repeated colours', 'warn')); }
      if (o.kind === 'scatter' && ys.length > 3) { ys = ys.slice(0, 3); blocks.push(note('A scatter plot shows at most 3 series so the colours stay distinguishable', 'warn')); }
      let rs = rows; const max = Math.max(2, o.max | 0);
      if (rs.length > max) { rs = rs.slice(0, max); blocks.push(note(`Showing the first ${max} of ${rows.length} rows`, 'warn')); }
      const labels = rs.map((r) => r[xi] ?? ''); const series = ys.map((j) => ({ name: head[j], values: rs.map((r) => numVal(r[j] ?? '')) }));
      const opts = { title: o.title, mode: appMode(), yLabel: ys.length === 1 ? head[ys[0]] : '', zero: o.zero };
      // On screen the chart is drawn at the width it has, so its text stays legible on a phone; the PNG and SVG files are 720 wide.
      const svg = chartSVG(o.kind, labels, series, { ...opts, w: document.documentElement.clientWidth - 72 });
      const lightSvg = chartSVG(o.kind, labels, series, { ...opts, mode: 'light' });
      const el = h('div', { class: 'chart-wrap' }); el.append(new DOMParser().parseFromString(svg, 'image/svg+xml').documentElement);
      const png = await svgToPng(lightSvg);
      return [...blocks, { t: 'node', el, label: o.title || `${series.map((x) => x.name).join(', ')} by ${head[xi]}` },
        { t: 'image', blob: png, name: 'chart.png', width: 1440, label: 'PNG (light, 2×)' },
        { t: 'file', output: { name: 'chart.svg', mime: 'image/svg+xml', bytes: new TextEncoder().encode(lightSvg) }, label: 'SVG' },
        table([head[xi], ...series.map((x) => x.name)], rs.map((r, i) => [labels[i], ...series.map((x) => (Number.isFinite(x.values[i]) ? x.values[i].toLocaleString('en-US') : '—'))]), { label: 'Table view' })];
    } }),
  T({ id: 'duplicate-row-finder', name: 'Duplicate Row Finder', desc: 'Find rows that repeat — across all columns or just the ones you pick — and remove them', icon: I.search, group: 'CSV', keywords: 'csv duplicates dedupe repeated rows',
    sample: SAMPLE_CSV, mono: true, accept: '.csv,.tsv,.txt', fields: [...CSV_FIELDS, fText('cols', 'Compare only these columns (empty = all)', ''), fChk('ci', 'Ignore case and spaces', true)],
    fn: (s, o) => {
      const { head, rows, delim } = records(s, o.delim);
      const idx = o.cols ? colList(head, o.cols) : head.map((_, j) => j);
      const key = (r: string[]) => idx.map((j) => (o.ci ? (r[j] ?? '').trim().toLowerCase() : r[j] ?? '')).join('\u0001');
      const groups = new Map<string, number[]>(); rows.forEach((r, i) => { const k = key(r); groups.set(k, [...(groups.get(k) ?? []), i]); });
      const dups = [...groups.values()].filter((g) => g.length > 1);
      const extra = dups.reduce((n, g) => n + g.length - 1, 0);
      const keep = rows.filter((_, i) => groups.get(key(rows[i]))![0] === i);
      if (!dups.length) return note('No duplicate rows', 'ok');
      return [stats([['Duplicate groups', dups.length], ['Extra copies', extra], ['Rows after removing', keep.length]]),
        table(['Rows (line numbers)', 'Times', ...idx.map((j) => head[j])], dups.map((g) => [g.map((i) => i + 2).join(', '), g.length, ...idx.map((j) => rows[g[0]][j])]), { label: 'Duplicates' }),
        out(toCSV([head, ...keep], delim), { label: 'Without duplicates', name: 'deduplicated.csv', mime: 'text/csv', wrap: false })];
    } }),
  T({ id: 'missing-value-analyzer', name: 'Missing Value Analyzer', desc: 'See which columns and rows have blanks (or NA, null, N/A, -)', icon: I.search, group: 'CSV', keywords: 'csv missing values blanks null na empty',
    sample: SAMPLE_CSV, mono: true, accept: '.csv,.tsv,.txt', fields: [...CSV_FIELDS, fChk('na', 'Count NA, N/A, null, NaN, none and - as missing', true)],
    fn: (s, o) => {
      const { head, rows } = records(s, o.delim);
      const miss = (v: string) => !v.trim() || (o.na && /^(n\/?a|null|nan|none|nil|-|—|\?)$/i.test(v.trim()));
      const perCol = head.map((h0, j) => { const n = rows.filter((r) => miss(r[j] ?? '')).length; return [h0, n, `${num((n / Math.max(1, rows.length)) * 100, 1)}%`]; });
      const badRows = rows.map((r, i) => [i + 2, head.filter((_, j) => miss(r[j] ?? '')).join(', ')]).filter((x) => x[1]);
      const total = perCol.reduce((n, c) => n + (c[1] as number), 0);
      return [stats([['Missing cells', total], ['Rows with gaps', badRows.length], ['Complete rows', rows.length - badRows.length], ['Completeness', `${num(100 - (total / Math.max(1, rows.length * head.length)) * 100, 1)}%`]]),
        table(['Column', 'Missing', 'Share'], perCol, { label: 'By column' }), badRows.length ? table(['Line', 'Missing in'], badRows, { label: 'Rows with gaps' }) : note('Every row is complete', 'ok')];
    } }),
  T({ id: 'column-splitter', name: 'Column Splitter', desc: 'Split one column into several, e.g. “Full name” into first and last', icon: I.scissors, group: 'CSV', keywords: 'csv split column text to columns',
    sample: 'full_name,email\nAna Ruiz,ana@example.com\nChen Wei Lin,chen@example.com\nPrince,prince@example.com', mono: true, accept: '.csv,.tsv,.txt',
    fields: [...CSV_FIELDS, fText('col', 'Column to split', 'full_name'), fText('sep', 'Split on', ' '), fNum('parts', 'Into how many columns (0 = as many as needed)', 2, { min: 0, max: 50 }), fText('names', 'New column names (optional, comma-separated)', 'first_name,last_name'), fChk('keep', 'Keep the original column', false)],
    fn: (s, o) => {
      const { head, rows, delim } = records(s, o.delim); const j = colIndex(head, o.col);
      const sep = o.sep === '' ? ' ' : o.sep.replace(/\\t/g, '\t');
      const pieces = rows.map((r) => { const p = (r[j] ?? '').split(sep).map((x) => x.trim()); if (o.parts > 0 && p.length > o.parts) return [...p.slice(0, o.parts - 1), p.slice(o.parts - 1).join(sep)]; return p; });
      const n = o.parts > 0 ? o.parts : Math.max(...pieces.map((p) => p.length));
      const given = String(o.names).split(',').map((x) => x.trim()).filter(Boolean);
      const names = Array.from({ length: n }, (_, i) => given[i] ?? `${head[j]}_${i + 1}`);
      const newHead = [...head.slice(0, j + (o.keep ? 1 : 0)), ...names, ...head.slice(j + 1)];
      const newRows = rows.map((r, i) => [...r.slice(0, j + (o.keep ? 1 : 0)), ...Array.from({ length: n }, (_, k) => pieces[i][k] ?? ''), ...r.slice(j + 1)]);
      return csvOut(newHead, newRows, delim, 'split.csv');
    } }),
  T({ id: 'column-merger', name: 'Column Merger', desc: 'Join two or more columns into one, with a separator you choose', icon: I.merge, group: 'CSV', keywords: 'csv merge combine concatenate columns',
    sample: 'first,last,city,country\nAna,Ruiz,Madrid,Spain\nBen,Okoro,Lagos,Nigeria', mono: true, accept: '.csv,.tsv,.txt',
    fields: [...CSV_FIELDS, fText('cols', 'Columns to merge (in order)', 'first,last'), fText('sep', 'Separator', ' '), fText('name', 'New column name', 'full_name'), fChk('keep', 'Keep the original columns', false), fChk('skipEmpty', 'Skip empty values', true)],
    fn: (s, o) => {
      const { head, rows, delim } = records(s, o.delim); const idx = colList(head, o.cols);
      if (idx.length < 2) fail('Choose at least two columns');
      const merged = rows.map((r) => idx.map((j) => r[j] ?? '').filter((v) => !o.skipEmpty || v.trim()).join(o.sep));
      const keepIdx = head.map((_, j) => j).filter((j) => o.keep || !idx.includes(j));
      // The new column goes where the first merged column was (or right after the last one when keeping them).
      const anchor = o.keep ? Math.max(...idx) : Math.min(...idx);
      const pos = keepIdx.filter((j) => (o.keep ? j <= anchor : j < anchor)).length;
      const place = <T,>(xs: T[], v: T) => [...xs.slice(0, pos), v, ...xs.slice(pos)];
      const newHead = place(keepIdx.map((j) => head[j]), o.name || 'merged');
      const newRows = rows.map((r, i) => place(keepIdx.map((j) => r[j] ?? ''), merged[i]));
      return csvOut(newHead, newRows, delim, 'merged.csv');
    } }),
  T({ id: 'sort-and-filter-data', name: 'Sort & Filter Data', desc: 'Keep the rows that match a rule and sort them by any column', icon: I.filter, group: 'CSV', keywords: 'csv filter sort where rows query',
    sample: SAMPLE_CSV, mono: true, accept: '.csv,.tsv,.txt',
    fields: [...CSV_FIELDS, fText('fcol', 'Filter column (empty = no filter)', 'department'), fSel('op', 'Rule', OPS), fText('val', 'Value', 'Engineering', { showIf: (o) => !['empty', 'notempty'].includes(o.op) }), fText('scol', 'Sort by column (empty = keep order)', 'salary'), fChk('desc', 'Descending', true), fNum('limit', 'Keep at most (0 = all)', 0, { min: 0 })],
    fn: (s, o) => {
      const { head, rows, delim } = records(s, o.delim);
      let r = rows;
      if (o.fcol) {
        const j = colIndex(head, o.fcol); const v = String(o.val ?? ''); const lv = v.toLowerCase();
        let re: RegExp | null = null; if (o.op === 'regex') { try { re = new RegExp(v, 'i'); } catch { fail('That regex isn’t valid'); } }
        r = r.filter((x) => { const c = x[j] ?? ''; const lc = c.toLowerCase(); switch (o.op) { case 'equals': return lc === lv; case 'not': return !lc.includes(lv); case 'starts': return lc.startsWith(lv); case 'gt': return numVal(c) > numVal(v); case 'lt': return numVal(c) < numVal(v); case 'empty': return !c.trim(); case 'notempty': return !!c.trim(); case 'regex': return re!.test(c); default: return lc.includes(lv); } });
      }
      if (o.scol) { const j = colIndex(head, o.scol); const nums = r.every((x) => !x[j] || Number.isFinite(numVal(x[j]))); r = [...r].sort((a, b) => { const A = a[j] ?? '', B = b[j] ?? ''; if (!A.trim() !== !B.trim()) return A.trim() ? -1 : 1; return (nums ? numVal(A) - numVal(B) : A.localeCompare(B, undefined, { numeric: true, sensitivity: 'base' })) * (o.desc ? -1 : 1); }); }
      if (o.limit > 0) r = r.slice(0, o.limit | 0);
      return [stats([['Rows kept', `${r.length} of ${rows.length}`]]), ...csvOut(head, r, delim, 'filtered.csv')];
    } }),
  T({ id: 'csv-to-json', name: 'CSV to JSON', desc: 'Convert CSV into a JSON array of objects (or arrays), with numbers and booleans typed', icon: I.braces, group: 'Convert', keywords: 'csv json convert',
    sample: 'id,name,active,score,tags\n1,Ana,true,9.5,"a,b"\n2,Ben,false,,c', mono: true, accept: '.csv,.tsv,.txt',
    fields: [...CSV_FIELDS, fSeg('shape', 'Shape', [['objects', 'Array of objects'], ['arrays', 'Array of arrays'], ['columns', 'Object of columns']]), fChk('types', 'Detect numbers, booleans and empty → null', true), fNum('indent', 'Indent', 2, { min: 0, max: 8 })],
    fn: (s, o) => {
      const { head, rows } = records(s, o.delim); const val = (v: string) => (o.types ? typed(v) : v);
      const res = o.shape === 'arrays' ? [head, ...rows.map((r) => r.map(val))] : o.shape === 'columns' ? Object.fromEntries(head.map((k, j) => [k, rows.map((r) => val(r[j] ?? ''))])) : rows.map((r) => Object.fromEntries(head.map((k, j) => [k, val(r[j] ?? '')])));
      return [out(JSON.stringify(res, null, o.indent | 0), { name: 'data.json', mime: 'application/json' }), stats([['Rows', rows.length], ['Columns', head.length]])];
    } }),
  T({ id: 'json-to-csv', name: 'JSON to CSV', desc: 'Convert a JSON array into CSV; nested objects become dotted columns', icon: I.table, group: 'Convert', keywords: 'json csv convert excel',
    sample: '[{"id":1,"name":"Ana","address":{"city":"Madrid"},"tags":["a","b"]},{"id":2,"name":"Ben, Jr.","address":{"city":"Lagos","zip":"100001"}}]', mono: true, accept: '.json,.txt',
    fields: [fSel('delim', 'Delimiter', [[',', 'Comma'], ['tab', 'Tab'], [';', 'Semicolon']]), fChk('flat', 'Flatten nested objects (address.city)', true), fSeg('arrays', 'Arrays', [['json', 'As JSON'], ['join', 'Joined with ;']])],
    fn: (s, o) => {
      let v = parseJSON(s);
      if (v && typeof v === 'object' && !Array.isArray(v)) { const arr = Object.values(v).find(Array.isArray); v = arr ?? [v]; }
      if (!Array.isArray(v)) fail('Use a JSON array, like [{"a":1}]');
      const flat = (x: any, p = '', r: Record<string, unknown> = {}) => { for (const [k, y] of Object.entries(x)) { const key = p ? `${p}.${k}` : k; if (o.flat && y && typeof y === 'object' && !Array.isArray(y)) flat(y, key, r); else r[key] = y; } return r; };
      const objs = v.map((x: any) => (x && typeof x === 'object' && !Array.isArray(x) ? flat(x) : Array.isArray(x) ? Object.fromEntries(x.map((y: unknown, i: number) => [`col_${i + 1}`, y])) : { value: x }));
      const head = [...new Set(objs.flatMap((x: object) => Object.keys(x)))] as string[];
      const cell = (y: unknown) => (y === null || y === undefined ? '' : Array.isArray(y) ? (o.arrays === 'join' ? y.map((z) => (typeof z === 'object' ? JSON.stringify(z) : String(z))).join(';') : JSON.stringify(y)) : typeof y === 'object' ? JSON.stringify(y) : String(y));
      const rows = objs.map((x: Record<string, unknown>) => head.map((k) => cell(x[k])));
      return csvOut(head, rows, o.delim === 'tab' ? '\t' : o.delim, 'data.csv');
    } }),
  T({ id: 'tsv-to-csv', name: 'TSV to CSV', desc: 'Convert tab-separated data (e.g. pasted from a spreadsheet) into CSV', icon: I.table, group: 'Convert', keywords: 'tsv csv tab convert',
    sample: 'name\tcity\tnote\nAna\tMadrid\tsays "hola"\nBen\tLagos, NG\t', mono: true, accept: '.tsv,.txt', fields: [fChk('quoteAll', 'Quote every field', false)],
    fn: (s, o) => { const { grid } = readGrid(s, 'tab'); return out(toCSV(grid, ',', o.quoteAll), { name: 'data.csv', mime: 'text/csv', wrap: false }); } }),
  T({ id: 'csv-to-tsv', name: 'CSV to TSV', desc: 'Convert CSV into tab-separated values, ready to paste into a spreadsheet', icon: I.table, group: 'Convert', keywords: 'csv tsv tab convert',
    sample: 'name,city,note\nAna,Madrid,"says ""hola"""\nBen,"Lagos, NG",', mono: true, accept: '.csv,.txt',
    fn: (s) => { const { grid } = readGrid(s, ','); return out(toCSV(grid.map((r) => r.map((c) => c.replace(/\t/g, ' '))), '\t'), { name: 'data.tsv', mime: 'text/tab-separated-values', wrap: false }); } }),
  T({ id: 'csv-delimiter-converter', name: 'CSV Delimiter Converter', desc: 'Switch a CSV between comma, semicolon, tab and pipe delimiters (e.g. for European Excel)', icon: I.table, group: 'Convert', keywords: 'csv delimiter semicolon comma pipe excel convert',
    sample: 'name;price;city\nAna;"1,50";Madrid\nBen;2,75;Lagos', mono: true, accept: '.csv,.tsv,.txt',
    fields: [fSel('from', 'From', DELIMS), fSel('to', 'To', [[',', 'Comma ,'], [';', 'Semicolon ;'], ['tab', 'Tab'], ['|', 'Pipe |']]), fChk('decimal', 'Swap decimal commas for points', false), fChk('crlf', 'Windows line endings (CRLF)', false)],
    fn: (s, o) => {
      const { grid, delim } = readGrid(s, o.from); const to = o.to === 'tab' ? '\t' : o.to;
      const g = o.decimal ? grid.map((r) => r.map((c) => (/^-?\d+,\d+$/.test(c.trim()) ? c.replace(',', '.') : c))) : grid;
      return [note(`Read as ${delim === '\t' ? 'tab' : `“${delim}”`}-separated · ${grid.length} rows`), out(toCSV(g, to, false, o.crlf ? '\r\n' : '\n'), { name: 'converted.csv', mime: 'text/csv', wrap: false })];
    } }),
  T({ id: 'csv-validator', name: 'CSV Validator', desc: 'Check a CSV for broken quotes, ragged rows, blank lines and duplicate headers', icon: I.check, group: 'CSV', keywords: 'csv validate lint check errors',
    sample: 'id,name,city\n1,Ana,Madrid\n2,Ben\n\n3,"Chen, Wei",Oslo,extra\n4,"Dana,Rome', mono: true, accept: '.csv,.tsv,.txt', fields: CSV_FIELDS,
    fn: (s, o) => {
      if (!s.trim()) fail('Paste or open some CSV first');
      const d = o.delim === 'auto' ? readGrid(s, 'auto').delim : o.delim === 'tab' ? '\t' : o.delim;
      const r = validateCSV(s, d);
      return [r.issues.length ? note(`${r.issues.length} problem${r.issues.length === 1 ? '' : 's'} found`, 'warn') : note('Valid CSV', 'ok'), stats([['Rows', r.rows], ['Columns', r.width], ['Delimiter', d === '\t' ? 'Tab' : d]]), ...(r.issues.length ? [table(['Line', 'Problem'], r.issues, { name: 'csv-problems.csv' })] : [])];
    } }),
  T({ id: 'csv-formatter', name: 'CSV Formatter', desc: 'Re-write CSV consistently (quoting, delimiter, line endings) or as an aligned text / Markdown table', icon: I.layout, group: 'CSV', keywords: 'csv format pretty align markdown table',
    sample: 'name,qty,price\n"Ana",3,4.5\nBen Okoro,12,10\n"Chen, Wei",1,199.99', mono: true, accept: '.csv,.tsv,.txt',
    fields: [...CSV_FIELDS, fSel('style', 'Output', [['csv', 'Clean CSV'], ['aligned', 'Aligned text table'], ['markdown', 'Markdown table']]), fChk('quoteAll', 'Quote every field', false, { showIf: (o) => o.style === 'csv' })],
    fn: (s, o) => { const { head, rows, delim } = records(s, o.delim); return o.style === 'csv' ? out(toCSV([head, ...rows], delim, o.quoteAll), { name: 'formatted.csv', mime: 'text/csv', wrap: false }) : out(alignedTable(head, rows, o.style), { name: o.style === 'markdown' ? 'table.md' : 'table.txt', wrap: false }); } }),

  // ----- JSON -----
  T({ id: 'json-studio', name: 'JSON Studio', desc: 'Explore JSON as a collapsible tree, search it, see its size and shape, and format or minify it', icon: I.braces, group: 'JSON', keywords: 'json viewer editor tree explore',
    sample: '{"store":{"name":"Corner Shop","open":true,"rating":4.6,"tags":["grocery","24h"],"address":{"street":"1 Main St","city":"Springfield"},"products":[{"id":1,"name":"Apples","price":1.2},{"id":2,"name":"Bread","price":2.5}]}}', mono: true, accept: '.json,.txt',
    fields: [fText('q', 'Search keys and values', ''), fSeg('fmt', 'Text view', [['pretty', 'Pretty'], ['min', 'Minified'], ['sorted', 'Sorted keys']])],
    fn: (s, o) => {
      const v = parseJSON(s);
      const blocks: Block[] = [stats([...jsonStats(v), ['Size', `${new TextEncoder().encode(JSON.stringify(v)).length.toLocaleString()} B minified`]])];
      if (o.q) {
        const q = String(o.q).toLowerCase(); const hits: [string, string][] = [];
        const walk = (x: unknown, p: string) => { if (x && typeof x === 'object') for (const [k, y] of Object.entries(x)) { const pp = Array.isArray(x) ? `${p}[${k}]` : `${p}.${k}`; if (k.toLowerCase().includes(q)) hits.push([pp, JSON.stringify(y).slice(0, 80)]); walk(y, pp); } else if (String(x).toLowerCase().includes(q)) hits.push([p, JSON.stringify(x)]); };
        walk(v, '$');
        blocks.push(hits.length ? table(['Path', 'Value'], [...new Map(hits.map((x) => [x[0], x])).values()], { label: `Matches for “${o.q}”` }) : note('No matches'));
      }
      const tree = h('div', { class: 'json-tree' }); tree.append(jsonTree(v, null, 0, '$'));
      blocks.push({ t: 'node', el: tree, label: 'Tree' }, out(o.fmt === 'min' ? JSON.stringify(v) : JSON.stringify(o.fmt === 'sorted' ? sortKeys(v) : v, null, 2), { label: 'JSON', name: 'data.json', mime: 'application/json' }));
      return blocks;
    } }),
  T({ id: 'json-formatter', name: 'JSON Formatter', desc: 'Pretty-print JSON with the indent you like, or minify it', icon: I.braces, group: 'JSON', keywords: 'json format beautify pretty print indent',
    sample: '{"name":"Ana","skills":["ts","sql"],"address":{"city":"Madrid","zip":"28001"},"active":true}', mono: true, accept: '.json,.txt',
    fields: [fSel('indent', 'Indent', [['2', '2 spaces'], ['4', '4 spaces'], ['tab', 'Tab'], ['0', 'Minify']]), fChk('sort', 'Sort keys', false)],
    fn: (s, o) => { let v = parseJSON(s); if (o.sort) v = sortKeys(v); return out(JSON.stringify(v, null, o.indent === 'tab' ? '\t' : +o.indent), { name: 'formatted.json', mime: 'application/json' }); } }),
  T({ id: 'json-validator', name: 'JSON Validator', desc: 'Check JSON and pinpoint the exact line and column of any error', icon: I.check, group: 'JSON', keywords: 'json validate lint check error',
    sample: '{\n  "name": "Ana",\n  "tags": ["a", "b",],\n  "age": 31\n}', mono: true, accept: '.json,.txt',
    fn: (s) => {
      if (!s.trim()) fail('Paste some JSON first');
      const at = jsonErrorAt(s.replace(/^\ufeff/, ''));
      if (!at) { const v = JSON.parse(s); return [note('Valid JSON', 'ok'), stats(jsonStats(v))]; }
      const { line, col } = lineCol(s, at[0]); const src = lines(s)[line - 1] ?? '';
      return [note(`Invalid JSON: ${at[1]} at line ${line}, column ${col}`, 'warn'), out(`${String(line).padStart(4)} | ${src}\n${' '.repeat(7 + col - 1)}^`, { label: 'Where', wrap: false })];
    } }),
  T({ id: 'json-viewer', name: 'JSON Viewer', desc: 'Read JSON as a collapsible tree with paths on hover — or as a table when it’s a list of records', icon: I.eye, group: 'JSON', keywords: 'json viewer tree table read',
    sample: '[{"id":1,"name":"Ana","city":"Madrid"},{"id":2,"name":"Ben","city":"Lagos","vip":true}]', mono: true, accept: '.json,.txt', fields: [fSeg('view', 'View as', [['auto', 'Auto'], ['tree', 'Tree'], ['table', 'Table']])],
    fn: (s, o) => {
      const v = parseJSON(s);
      const isRecords = Array.isArray(v) && v.length > 0 && v.every((x) => x && typeof x === 'object' && !Array.isArray(x));
      if (o.view === 'table' || (o.view === 'auto' && isRecords)) {
        if (!isRecords) fail('A table needs an array of objects');
        const head = [...new Set(v.flatMap((x: object) => Object.keys(x)))] as string[];
        return table(head, v.map((x: any) => head.map((k) => (x[k] === undefined ? '' : typeof x[k] === 'object' ? JSON.stringify(x[k]) : String(x[k])))), { name: 'data.csv' });
      }
      const tree = h('div', { class: 'json-tree' }); tree.append(jsonTree(v, null, 0, '$'));
      return { t: 'node', el: tree, label: 'Tree' };
    } }),
  T({ id: 'json-schema-generator', name: 'JSON Schema Generator', desc: 'Generate a JSON Schema (draft 2020-12 or 07) from an example document', icon: I.braces, group: 'JSON', keywords: 'json schema generate infer validation',
    sample: '{"id":"6f1c2a9e-1b2c-4d3e-8f9a-0b1c2d3e4f5a","email":"ana@example.com","age":31,"score":9.5,"created":"2024-03-01T10:00:00Z","tags":["a"],"orders":[{"sku":"A1","qty":2},{"sku":"B2","qty":1,"gift":true}]}', mono: true, accept: '.json,.txt',
    fields: [fSel('draft', 'Draft', [['2020-12', '2020-12'], ['07', 'Draft-07']]), fChk('req', 'Mark fields present everywhere as required', true)],
    fn: (s, o) => out(JSON.stringify(jsonSchema(parseJSON(s), o.draft, o.req), null, 2), { name: 'schema.json', mime: 'application/schema+json' }) }),
  pairTool('data', { id: 'json-diff', name: 'JSON Diff', desc: 'Compare two JSON documents by meaning: added, removed and changed values with their paths', icon: I.diff, group: 'JSON', keywords: 'json diff compare changes',
    labels: ['Original', 'Changed'], mono: true, sample: ['{"name":"Ana","age":31,"tags":["a","b"],"address":{"city":"Madrid"}}', '{"name":"Ana","age":32,"tags":["a","c","d"],"address":{"city":"Madrid","zip":"28001"},"vip":true}'],
    fields: [fChk('order', 'Ignore array order', false)],
    fn: (a, b, o) => {
      let A = parseJSON(a, 'JSON (original)'), B = parseJSON(b, 'JSON (changed)');
      if (o.order) { const norm = (x: any): any => (Array.isArray(x) ? x.map(norm).sort((p, q) => JSON.stringify(p).localeCompare(JSON.stringify(q))) : x && typeof x === 'object' ? Object.fromEntries(Object.entries(x).map(([k, y]) => [k, norm(y)])) : x); A = norm(A); B = norm(B); }
      const d = jsonDiff(A, B);
      if (!d.length) return note('The two documents are equal', 'ok');
      const c = (k: string) => d.filter((x) => x[0] === k).length;
      return [stats([['Added', c('Added')], ['Removed', c('Removed')], ['Changed', c('Changed')]]), table(['Change', 'Path', 'Before', 'After'], d, { name: 'json-diff.csv' })];
    } }),

  // ----- statistics -----
  T({ id: 'statistics-calculator', name: 'Statistics Calculator', desc: 'Mean, median, mode, range, quartiles, variance and standard deviation of a list of numbers', icon: I.calculator, group: 'Statistics', keywords: 'statistics mean median mode average variance',
    sample: '12, 15, 15, 18, 21, 24, 24, 24, 30, 41', fn: (s) => {
      const d = describe(numbersFrom(s));
      return [stats([['Count', d.n], ['Mean', num(d.mean, 4)], ['Median', num(d.median, 4)], ['Mode', d.modes.length ? d.modes.map((x) => num(x)).join(', ') : 'none'], ['Std dev (sample)', num(d.sdS, 4)]]),
        table(['Measure', 'Value'], [['Sum', num(d.sum, 6)], ['Minimum', num(d.min)], ['Maximum', num(d.max)], ['Range', num(d.range)], ['Q1 (25th)', num(d.q1, 4)], ['Q3 (75th)', num(d.q3, 4)], ['IQR', num(d.q3 - d.q1, 4)], ['Variance (sample)', num(d.varS, 4)], ['Variance (population)', num(d.varP, 4)], ['Std dev (population)', num(d.sdP, 4)], ['Standard error', num(d.sem, 4)], ['Coefficient of variation', Number.isFinite(d.cv) ? `${num(d.cv, 2)}%` : '—'], ['Skewness', num(d.skew, 4)], ['Geometric mean', num(d.geo, 4)], ['Harmonic mean', num(d.harm, 4)]]),
        out(d.sorted.join(', '), { label: 'Sorted', mono: false })];
    } }),
  T({ id: 'standard-deviation-calculator', name: 'Standard Deviation Calculator', desc: 'Sample and population standard deviation, with the working shown step by step', icon: I.calculator, group: 'Statistics', keywords: 'standard deviation variance sigma',
    sample: '2, 4, 4, 4, 5, 5, 7, 9', fields: [fSeg('kind', 'Treat the numbers as', [['sample', 'A sample (n − 1)'], ['pop', 'The whole population (n)']])],
    fn: (s, o) => {
      const v = numbersFrom(s); const d = describe(v); const div = o.kind === 'pop' ? d.n : d.n - 1;
      if (div < 1) fail('A sample needs at least 2 numbers');
      const ss = v.reduce((a, b) => a + (b - d.mean) ** 2, 0);
      return [stats([['Standard deviation', num(Math.sqrt(ss / div), 6)], ['Variance', num(ss / div, 6)], ['Mean', num(d.mean, 6)], ['Count', d.n]]),
        table(['x', 'x − mean', '(x − mean)²'], v.slice(0, 500).map((x) => [num(x), num(x - d.mean, 4), num((x - d.mean) ** 2, 4)]), { label: 'Working' }),
        note(`Sum of squares ${num(ss, 4)} ÷ ${o.kind === 'pop' ? 'n' : '(n − 1)'} = ${div} → variance ${num(ss / div, 6)} → √ = ${num(Math.sqrt(ss / div), 6)}`)];
    } }),
  T({ id: 'percentile-calculator', name: 'Percentile Calculator', desc: 'Find any percentile of a data set, or the percentile rank of a value', icon: I.percent, group: 'Statistics', keywords: 'percentile quartile rank p90 p95',
    sample: '15, 20, 35, 40, 50', fields: [fText('p', 'Percentiles to find (comma-separated)', '25, 50, 75, 90'), fText('value', 'Percentile rank of this value (optional)', '')],
    fn: (s, o) => {
      const v = numbersFrom(s); const sorted = [...v].sort((a, b) => a - b);
      const ps = String(o.p).split(/[,\s]+/).filter(Boolean).map(Number);
      if (ps.some((p) => !(p >= 0 && p <= 100))) fail('Percentiles must be between 0 and 100');
      const nearest = (p: number) => sorted[Math.max(0, Math.ceil((p / 100) * sorted.length) - 1)];
      const blocks: Block[] = [table(['Percentile', 'Value (interpolated)', 'Nearest rank'], ps.map((p) => [`P${p}`, num(quantile(sorted, p / 100), 4), num(nearest(p))]))];
      if (o.value !== '' && o.value !== undefined && Number.isFinite(+o.value)) {
        const x = +o.value; const below = sorted.filter((y) => y < x).length, equal = sorted.filter((y) => y === x).length;
        blocks.unshift(stats([[`Percentile rank of ${num(x)}`, `${num(((below + 0.5 * equal) / sorted.length) * 100, 1)}%`], ['Values below it', below]]));
      }
      return blocks;
    } }),
];
