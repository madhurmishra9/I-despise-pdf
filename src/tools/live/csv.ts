// RFC 4180 CSV parsing and writing, shared by the data and developer tools.
import { fail } from './kit';

export type Grid = string[][];

/** Pick the delimiter that splits the first lines most consistently. */
export function sniffDelimiter(text: string): string {
  const sample = text.split(/\r?\n/).filter((l) => l.trim()).slice(0, 20);
  let best = ',', bestScore = -1;
  for (const d of [',', '\t', ';', '|']) {
    const counts = sample.map((l) => splitLine(l, d).length);
    if (!counts.length || counts[0] < 2) continue;
    const same = counts.filter((c) => c === counts[0]).length;
    const score = same * 100 + counts[0];
    if (score > bestScore) { best = d; bestScore = score; }
  }
  return best;
}
const splitLine = (l: string, d: string) => parseCSV(l, d)[0] ?? [];

export function parseCSV(text: string, delim = ','): Grid {
  const rows: Grid = [];
  let row: string[] = [], field = '', q = false, i = 0;
  const s = text.replace(/^\ufeff/, '');
  while (i < s.length) {
    const c = s[i];
    if (q) {
      if (c === '"') { if (s[i + 1] === '"') { field += '"'; i += 2; continue; } q = false; i++; continue; }
      field += c; i++; continue;
    }
    if (c === '"' && field === '') { q = true; i++; continue; }
    if (c === delim) { row.push(field); field = ''; i++; continue; }
    if (c === '\r' || c === '\n') { row.push(field); rows.push(row); row = []; field = ''; i += c === '\r' && s[i + 1] === '\n' ? 2 : 1; continue; }
    field += c; i++;
  }
  if (field !== '' || row.length) { row.push(field); rows.push(row); }
  return rows;
}

/** Parse with the given or sniffed delimiter; drops fully empty rows. */
export function readGrid(text: string, delim = 'auto'): { grid: Grid; delim: string } {
  if (!text.trim()) fail('Paste or open some CSV first');
  const d = delim === 'auto' ? sniffDelimiter(text) : delim === 'tab' ? '\t' : delim;
  const grid = parseCSV(text, d).filter((r) => r.some((c) => c.trim() !== ''));
  return { grid, delim: d };
}

export function toCSV(grid: (string | number | null | undefined)[][], delim = ',', quoteAll = false, eol = '\n') {
  return grid.map((r) => r.map((c) => {
    const v = c == null ? '' : String(c);
    return quoteAll || v.includes(delim) || /["\r\n]/.test(v) || /^\s|\s$/.test(v) ? `"${v.replace(/"/g, '""')}"` : v;
  }).join(delim)).join(eol);
}

/** Header + objects. Duplicate or blank header names get a suffix. */
export function toRecords(grid: Grid) {
  const seen = new Map<string, number>();
  const head = (grid[0] ?? []).map((h, i) => {
    let k = h.trim() || `column_${i + 1}`;
    const n = seen.get(k) ?? 0; seen.set(k, n + 1); if (n) k = `${k}_${n + 1}`;
    return k;
  });
  const width = Math.max(head.length, ...grid.slice(1).map((r) => r.length));
  for (let i = head.length; i < width; i++) head.push(`column_${i + 1}`);
  return { head, rows: grid.slice(1).map((r) => head.map((_, i) => r[i] ?? '')) };
}

/** Best-effort typing of a CSV cell for JSON/SQL output. */
export function typed(v: string): string | number | boolean | null {
  const t = v.trim();
  if (t === '') return null;
  if (/^(true|false)$/i.test(t)) return t.toLowerCase() === 'true';
  if (/^-?(0|[1-9]\d*)(\.\d+)?([eE][+-]?\d+)?$/.test(t) && t.length < 16) return Number(t);
  return v;
}

export function columnKind(values: string[]): 'empty' | 'integer' | 'number' | 'boolean' | 'date' | 'text' {
  const vs = values.map((v) => v.trim()).filter(Boolean);
  if (!vs.length) return 'empty';
  if (vs.every((v) => /^-?\d+$/.test(v))) return 'integer';
  if (vs.every((v) => /^-?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/.test(v.replace(/,/g, '')))) return 'number';
  if (vs.every((v) => /^(true|false|yes|no)$/i.test(v))) return 'boolean';
  if (vs.every((v) => /^\d{4}-\d\d-\d\d([ T]\d\d:\d\d(:\d\d)?)?/.test(v) || /^\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4}$/.test(v))) return 'date';
  return 'text';
}
export const DELIMS: [string, string][] = [['auto', 'Detect'], [',', 'Comma ,'], ['tab', 'Tab'], [';', 'Semicolon ;'], ['|', 'Pipe |']];
