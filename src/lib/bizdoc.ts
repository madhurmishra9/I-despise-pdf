// Business documents (invoices, receipts, quotes, orders…) drawn to PDF.
// Layout is recorded first, so the page count is known for "Page n of N" and roll paper
// can be cut to length; then it's replayed onto real PDF text (Latin) or canvas pages.
import { canvasBackend, isLatin, pdfBackend, type Backend, type Style } from './layout';

export interface DocSpec {
  title: string;
  from: string;              // first line is the business name
  parties: { label: string; text: string }[];
  meta: [string, string][];  // Number, Date, Due…
  columns: { label: string; w: number; align?: 'l' | 'r' }[]; // w: share of the table width
  rows: string[][];
  totals: { label: string; value: string; strong?: boolean }[];
  sections: { label: string; text: string }[];
  signatures?: string[];
  stamp?: { text: string; color: string };
  accent: string;
  paper: 'a4' | 'letter' | 'roll';
  footer?: string;
}

type Op = { k: 't'; s: string; x: number; y: number; st: Style } | { k: 'r'; x: number; y: number; w: number; h: number; c: string } | { k: 'l'; x1: number; y1: number; x2: number; y2: number; c: string; w: number } | { k: 'box'; x: number; y: number; w: number; h: number; c: string; lw: number };
const PAPER = { a4: [595.28, 841.89], letter: [612, 792], roll: [226.77, 0] } as const;
const INK = '#1a1a1a', MUTED = '#6b6b6b', RULE = '#dddddd', HEAD_BG = '#f3f3f1';

export async function renderDoc(d: DocSpec): Promise<{ bytes: Uint8Array; pages: number; vector: boolean }> {
  const all = [d.title, d.from, ...d.parties.map((p) => p.label + p.text), ...d.meta.flat(), ...d.columns.map((c) => c.label), ...d.rows.flat(), ...d.totals.map((t) => t.label + t.value), ...d.sections.map((s) => s.label + s.text), ...(d.signatures ?? []), d.stamp?.text ?? '', d.footer ?? ''].join(' ');
  const vector = await isLatin(all);
  // A measuring backend: same fonts as the real one, so wrapping matches.
  const roll = d.paper === 'roll';
  const [W, H0] = PAPER[d.paper];
  const measurer = vector ? await pdfBackend({ width: W, height: 100, margin: 0 }) : await canvasBackend({ width: W, height: 100, margin: 0 }, 1);
  const pages: Op[][] = [[]]; let ops = pages[0];
  const M = roll ? 14 : 48; const right = W - M; const bottom = roll ? Infinity : H0 - M - 18;
  let y = 0;
  const st = (size: number, bold = false, color = INK): Style => ({ fam: 'sans', size, bold, color });
  const width = (s: string, s2: Style) => measurer.measure(s, s2);
  const text = (s: string, x: number, yy: number, s2: Style, align: 'l' | 'r' | 'c' = 'l') => { const w = width(s, s2); ops.push({ k: 't', s, x: align === 'r' ? x - w : align === 'c' ? x - w / 2 : x, y: yy, st: s2 }); };
  const wrap = (s: string, s2: Style, maxW: number): string[] => {
    const out: string[] = [];
    for (const para of String(s ?? '').split('\n')) {
      let line = '';
      for (const word of para.split(/(\s+)/)) {
        if (!word) continue;
        const test = line + word;
        if (width(test.trimEnd(), s2) <= maxW || !line.trim()) {
          if (width(test.trimEnd(), s2) > maxW) { // a single word wider than the column: break it
            let part = ''; for (const ch of word) { if (width(line + part + ch, s2) > maxW && (line + part)) { out.push((line + part).trimEnd()); line = ''; part = ''; } part += ch; } line += part;
          } else line = test;
        } else { out.push(line.trimEnd()); line = word.trimStart(); }
      }
      out.push(line.trimEnd());
    }
    return out;
  };
  const newPage = () => { ops = []; pages.push(ops); y = M + 10; };
  const need = (h: number, onBreak?: () => void) => { if (y + h > bottom) { newPage(); onBreak?.(); } };

  // ---- header ----
  ops.push({ k: 'r', x: 0, y: 0, w: W, h: roll ? 4 : 6, c: d.accent });
  if (roll) {
    y = M + 18; const fromLines = d.from.split('\n').filter(Boolean);
    if (fromLines[0]) { for (const l of wrap(fromLines[0], st(12, true), W - 2 * M)) { text(l, W / 2, y, st(12, true), 'c'); y += 15; } }
    for (const l of fromLines.slice(1).flatMap((x) => wrap(x, st(8, false, MUTED), W - 2 * M))) { text(l, W / 2, y, st(8, false, MUTED), 'c'); y += 11; }
    y += 6; text(d.title, W / 2, y, st(10, true, d.accent), 'c'); y += 14;
    for (const [k, v] of d.meta) { text(k, M, y, st(8, false, MUTED)); text(v, right, y, st(8), 'r'); y += 11; }
    for (const p of d.parties.filter((x) => x.text.trim())) { y += 4; text(p.label, M, y, st(7.5, true, MUTED)); y += 10; for (const l of wrap(p.text, st(8), W - 2 * M)) { text(l, M, y, st(8)); y += 10; } }
    y += 4; ops.push({ k: 'l', x1: M, y1: y, x2: right, y2: y, c: INK, w: 0.6 }); y += 12;
  } else {
    const titleSt = st(24, true, d.accent); text(d.title, right, M + 22, titleSt, 'r');
    let ry = M + 44; const labW = Math.max(...d.meta.map(([k]) => width(k, st(9, false, MUTED))), 0);
    for (const [k, v] of d.meta) { text(v, right, ry, st(9.5, true), 'r'); text(k, right - Math.max(width(v, st(9.5, true)), 90) - 14 - labW, ry, st(9, false, MUTED)); ry += 14; }
    let ly = M + 14; const fromLines = d.from.split('\n'); const colW = W / 2 - M - 10;
    wrap(fromLines[0] ?? '', st(13, true), colW).forEach((l) => { text(l, M, ly, st(13, true)); ly += 16; });
    wrap(fromLines.slice(1).join('\n'), st(9, false, MUTED), colW).forEach((l) => { if (l) text(l, M, ly, st(9, false, MUTED)); ly += 12; });
    y = Math.max(ry, ly) + 18;
    const parties = d.parties.filter((p) => p.text.trim());
    if (parties.length) {
      const pw = (right - M - 20 * (parties.length - 1)) / parties.length; let maxY = y;
      parties.forEach((p, i) => { const x = M + i * (pw + 20); let py = y; text(p.label.toUpperCase(), x, py, st(8, true, MUTED)); py += 14; const ls = wrap(p.text, st(9.5), pw); ls.forEach((l, j) => { text(l, x, py, st(9.5, j === 0)); py += 13; }); maxY = Math.max(maxY, py); });
      y = maxY + 14;
    }
  }

  // ---- items table ----
  const tw = right - M; const total = d.columns.reduce((a, c) => a + c.w, 0);
  const cols = d.columns.map((c) => ({ ...c, px: (c.w / total) * tw })); const xs: number[] = []; cols.reduce((x, c) => (xs.push(x), x + c.px), M);
  const pad = roll ? 2 : 6; const fs = roll ? 8 : 9.5; const lh = roll ? 10.5 : 13;
  const head = () => {
    if (!roll) ops.push({ k: 'r', x: M, y, w: tw, h: 22, c: HEAD_BG });
    cols.forEach((c, i) => { const s2 = st(roll ? 7.5 : 8.5, true, roll ? INK : MUTED); const label = roll ? c.label : c.label.toUpperCase(); c.align === 'r' ? text(label, xs[i] + c.px - pad, y + (roll ? 8 : 14.5), s2, 'r') : text(label, xs[i] + pad, y + (roll ? 8 : 14.5), s2); });
    y += roll ? 12 : 22; if (roll) { ops.push({ k: 'l', x1: M, y1: y - 2, x2: right, y2: y - 2, c: RULE, w: 0.5 }); y += 2; }
  };
  head();
  for (const r of d.rows) {
    const cells = cols.map((c, i) => wrap(r[i] ?? '', st(fs), c.px - 2 * pad));
    const hgt = Math.max(...cells.map((x) => x.length)) * lh + (roll ? 3 : 9);
    need(hgt, head);
    cells.forEach((ls, i) => ls.forEach((l, j) => { const yy = y + (roll ? 8 : 13) + j * lh; cols[i].align === 'r' ? text(l, xs[i] + cols[i].px - pad, yy, st(fs), 'r') : text(l, xs[i] + pad, yy, st(fs)); }));
    y += hgt; if (!roll) ops.push({ k: 'l', x1: M, y1: y, x2: right, y2: y, c: RULE, w: 0.5 });
  }
  if (!d.rows.length) { text('No items', M + pad, y + 14, st(9, false, MUTED)); y += 22; }

  // ---- totals ----
  y += roll ? 6 : 14; const boxW = roll ? tw : Math.min(240, tw * 0.5); const bx = right - boxW;
  need(d.totals.length * 18 + 10);
  if (roll) ops.push({ k: 'l', x1: M, y1: y - 4, x2: right, y2: y - 4, c: RULE, w: 0.5 });
  for (const t of d.totals) {
    if (t.strong) { y += 4; ops.push({ k: 'l', x1: bx, y1: y - 10, x2: right, y2: y - 10, c: INK, w: 0.8 }); }
    const s2 = t.strong ? st(roll ? 10 : 12, true) : st(roll ? 8.5 : 9.5, false, t.label.startsWith('—') ? MUTED : INK);
    text(t.label, bx + (roll ? 0 : 8), y + 4, t.strong ? s2 : st(s2.size, false, MUTED)); text(t.value, right - (roll ? 0 : 8), y + 4, s2, 'r'); y += t.strong ? 20 : 16;
  }
  if (d.stamp) {
    const s2 = st(roll ? 14 : 20, true, d.stamp.color); const sw = width(d.stamp.text, s2) + 24; const sx = roll ? W / 2 - sw / 2 : M; const sy = y - (roll ? 0 : d.totals.length * 17 + 6);
    if (roll) y += 8;
    ops.push({ k: 'box', x: sx, y: sy, w: sw, h: s2.size + 14, c: d.stamp.color, lw: 2 }); text(d.stamp.text, sx + 12, sy + s2.size + 4, s2); if (roll) y += s2.size + 22;
  }

  // ---- notes, terms, signatures ----
  y += roll ? 6 : 18;
  for (const s of d.sections.filter((x) => x.text.trim())) {
    const ls = wrap(s.text, st(roll ? 8 : 9.5, false, roll ? INK : '#333333'), tw); need(16 + Math.min(ls.length, 3) * lh);
    text(roll ? s.label : s.label.toUpperCase(), roll ? W / 2 : M, y, st(roll ? 8 : 8, true, MUTED), roll ? 'c' : 'l'); y += roll ? 11 : 14;
    for (const l of ls) { need(lh); text(l, roll ? W / 2 : M, y, st(roll ? 8 : 9.5, false, '#333333'), roll ? 'c' : 'l'); y += lh; }
    y += roll ? 6 : 12;
  }
  if (d.signatures?.length) {
    need(70); y += 34; const n = d.signatures.length; const sw = (tw - 30 * (n - 1)) / n;
    d.signatures.forEach((label, i) => { const x = M + i * (sw + 30); ops.push({ k: 'l', x1: x, y1: y, x2: x + sw, y2: y, c: INK, w: 0.6 }); text(label, x, y + 13, st(8.5, false, MUTED)); });
    y += 30;
  }
  if (roll && d.footer) { y += 4; for (const l of wrap(d.footer, st(8, false, MUTED), tw)) { text(l, W / 2, y, st(8, false, MUTED), 'c'); y += 11; } }

  // ---- replay ----
  const H = roll ? Math.ceil(y + M) : H0; const n = pages.length;
  const be: Backend = vector ? await pdfBackend({ width: W, height: H, margin: 0 }) : await canvasBackend({ width: W, height: H, margin: 0 }, 2);
  for (let p = 0; p < n; p++) {
    if (p) await be.newPage();
    for (const o of pages[p]) {
      if (o.k === 't') be.text(o.s, o.x, o.y, o.st);
      else if (o.k === 'r') be.rect(o.x, o.y, o.w, o.h, o.c);
      else if (o.k === 'l') be.line(o.x1, o.y1, o.x2, o.y2, o.c, o.w);
      else { const { x, y: yy, w, h, c, lw } = o; be.line(x, yy, x + w, yy, c, lw); be.line(x + w, yy, x + w, yy + h, c, lw); be.line(x + w, yy + h, x, yy + h, c, lw); be.line(x, yy + h, x, yy, c, lw); }
    }
    if (!roll) {
      const f = st(8, false, MUTED); const label = n > 1 ? `Page ${p + 1} of ${n}` : '';
      if (d.footer) be.text(d.footer, M, H - M + 14, f);
      if (label) be.text(label, right - be.measure(label, f), H - M + 14, f);
    }
  }
  return { bytes: await be.finish(), pages: n, vector };
}
