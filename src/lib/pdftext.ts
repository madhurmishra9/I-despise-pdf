import type { PdfJsDoc } from './pdfjs';

type PdfJsPage = Awaited<ReturnType<PdfJsDoc['getPage']>>;
type Viewport = ReturnType<PdfJsPage['getViewport']>;

/** One run of text on a page, with its position in PDF user space. */
export interface TextItem {
  str: string;
  /** Baseline origin. */
  x: number;
  y: number;
  /** Unit vector along the baseline and the font size. */
  dx: number;
  dy: number;
  size: number;
  /** Advance width in user space. */
  width: number;
  eol: boolean;
}

export interface PageText {
  items: TextItem[];
  /** All items joined, with a space or newline between items. */
  text: string;
  /** For each character of `text`: [item index, char index], or -1 for separators. */
  map: Int32Array;
}

export async function readPageText(page: PdfJsPage): Promise<PageText> {
  const tc = await page.getTextContent();
  const items: TextItem[] = [];
  for (const it of tc.items as any[]) {
    if (!('str' in it) || !it.str) {
      if (it?.hasEOL && items.length) items[items.length - 1].eol = true;
      continue;
    }
    const [a, b, c, d, e, f] = it.transform as number[];
    const size = Math.hypot(c, d) || Math.hypot(a, b) || 1;
    const len = Math.hypot(a, b) || 1;
    items.push({ str: it.str, x: e, y: f, dx: a / len, dy: b / len, size, width: it.width ?? 0, eol: !!it.hasEOL });
  }
  let text = '';
  const idx: number[] = [];
  items.forEach((it, i) => {
    for (let k = 0; k < it.str.length; k++) idx.push(i * 65536 + k);
    text += it.str;
    const next = items[i + 1];
    const sep = it.eol || (next && Math.abs(next.y - it.y) > it.size * 0.5 && Math.abs(it.dy) < 0.1) ? '\n' : ' ';
    if (next) { text += sep; idx.push(-1); }
  });
  return { items, text, map: Int32Array.from(idx) };
}

/** Corners, in user space, of characters [from, to) of one item. */
export function itemQuad(it: TextItem, from = 0, to = it.str.length): [number, number][] {
  const n = Math.max(1, it.str.length);
  const s0 = (it.width * from) / n, s1 = (it.width * to) / n;
  const lo = -it.size * 0.25, hi = it.size * 0.95;
  const nx = -it.dy, ny = it.dx;
  const pt = (s: number, t: number): [number, number] => [it.x + it.dx * s + nx * t, it.y + it.dy * s + ny * t];
  return [pt(s0, lo), pt(s1, lo), pt(s1, hi), pt(s0, hi)];
}

/** Rectangle in viewport (canvas) pixels covering a quad. */
export function quadToRect(vp: Viewport, q: [number, number][], pad = 1) {
  const pts = q.map(([x, y]) => vp.convertToViewportPoint(x, y) as [number, number]);
  const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
  const x = Math.min(...xs) - pad, y = Math.min(...ys) - pad;
  return { x, y, w: Math.max(...xs) + pad - x, h: Math.max(...ys) + pad - y };
}

/** Quads covering characters [start, end) of PageText.text, one per item touched. */
export function rangeQuads(pt: PageText, start: number, end: number): [number, number][][] {
  const spans = new Map<number, [number, number]>();
  for (let i = start; i < end; i++) {
    const v = pt.map[i];
    if (v < 0) continue;
    const item = Math.floor(v / 65536), ch = v % 65536;
    const s = spans.get(item);
    if (s) { s[0] = Math.min(s[0], ch); s[1] = Math.max(s[1], ch + 1); } else spans.set(item, [ch, ch + 1]);
  }
  return [...spans].map(([i, [a, b]]) => itemQuad(pt.items[i], a, b));
}

export interface Line { text: string; x: number; y: number; size: number; cells: { text: string; x: number; end: number }[] }

/**
 * Group horizontal text items into visual lines, top to bottom. Each line also
 * keeps "cells": runs separated by a gap wider than about one character.
 */
export function pageLines(items: TextItem[]): Line[] {
  const flat = items.filter((i) => Math.abs(i.dy) < 0.2 && i.str.trim());
  flat.sort((a, b) => b.y - a.y || a.x - b.x);
  const rows: TextItem[][] = [];
  for (const it of flat) {
    const row = rows[rows.length - 1];
    if (row && Math.abs(row[0].y - it.y) <= Math.max(2, row[0].size * 0.4)) row.push(it); else rows.push([it]);
  }
  return rows.map((row) => {
    row.sort((a, b) => a.x - b.x);
    const cells: Line['cells'] = [];
    let text = '';
    for (const it of row) {
      const last = cells[cells.length - 1];
      const gap = last ? it.x - last.end : 0;
      if (last && gap < it.size * 0.9) {
        const join = gap > it.size * 0.15 && !/\s$/.test(last.text) && !/^\s/.test(it.str) ? ' ' : '';
        last.text += join + it.str;
        last.end = Math.max(last.end, it.x + it.width);
        text += join + it.str;
      } else {
        cells.push({ text: it.str, x: it.x, end: it.x + it.width });
        text += (text ? '  ' : '') + it.str;
      }
    }
    cells.forEach((c) => { c.text = c.text.trim(); });
    const size = Math.max(...row.map((r) => r.size));
    return { text: text.replace(/\s+/g, ' ').trim(), x: row[0].x, y: row[0].y, size, cells: cells.filter((c) => c.text) };
  }).filter((l) => l.text);
}

export interface Para { text: string; heading: number }

/** Join lines into paragraphs; larger-than-body lines become headings (1–3). */
export function paragraphs(lines: Line[]): Para[] {
  if (!lines.length) return [];
  const sizes = lines.map((l) => Math.round(l.size)).sort((a, b) => a - b);
  const body = sizes[Math.floor(sizes.length / 2)] || 10;
  const level = (s: number) => (s >= body * 1.8 ? 1 : s >= body * 1.4 ? 2 : s >= body * 1.15 ? 3 : 0);
  const out: Para[] = [];
  let prev: Line | null = null;
  for (const l of lines) {
    const h = level(l.size);
    const cur = out[out.length - 1];
    const gap = prev ? prev.y - l.y : 0;
    const joins = cur && prev && !h && !cur.heading && gap > 0 && gap < Math.max(prev.size, l.size) * 1.75;
    if (joins) cur.text = cur.text.endsWith('-') ? cur.text.slice(0, -1) + l.text : `${cur.text} ${l.text}`;
    else if (cur && prev && h && cur.heading === h && gap < l.size * 1.6) cur.text += ` ${l.text}`;
    else out.push({ text: l.text, heading: h });
    prev = l;
  }
  return out;
}
