/**
 * Parse a human page range like "1-3, 5, 8-" into zero-based page indexes.
 * Pages are 1-based in the input. Throws a readable Error on bad input.
 */
export function parseRanges(input: string, pageCount: number): number[][] {
  const groups: number[][] = [];
  const parts = input.split(/[,;]+/).map((s) => s.trim()).filter(Boolean);
  if (!parts.length) throw new Error('Enter at least one page or range, e.g. 1-3, 5');
  for (const part of parts) {
    const m = part.match(/^(\d*)\s*(?:-\s*(\d*))?$/);
    if (!m || (m[1] === '' && m[2] === undefined)) throw new Error(`"${part}" is not a valid page or range`);
    const isRange = part.includes('-');
    const start = m[1] === '' ? 1 : parseInt(m[1], 10);
    const end = isRange ? (m[2] === '' || m[2] === undefined ? pageCount : parseInt(m[2], 10)) : start;
    if (start < 1 || end < 1) throw new Error('Page numbers start at 1');
    if (start > pageCount || end > pageCount) throw new Error(`This document has only ${pageCount} page${pageCount === 1 ? '' : 's'}`);
    const g: number[] = [];
    const step = start <= end ? 1 : -1;
    for (let p = start; step > 0 ? p <= end : p >= end; p += step) g.push(p - 1);
    groups.push(g);
  }
  return groups;
}

export function parsePageSet(input: string, pageCount: number): number[] {
  const seen = new Set<number>();
  for (const g of parseRanges(input, pageCount)) for (const p of g) seen.add(p);
  return [...seen].sort((a, b) => a - b);
}

/** Select pages by a mode used by several tools. */
export function selectPages(mode: string, custom: string, pageCount: number): number[] {
  const all = Array.from({ length: pageCount }, (_, i) => i);
  switch (mode) {
    case 'odd': return all.filter((i) => i % 2 === 0);
    case 'even': return all.filter((i) => i % 2 === 1);
    case 'first': return [0];
    case 'last': return [pageCount - 1];
    case 'custom': return parsePageSet(custom, pageCount);
    default: return all;
  }
}
