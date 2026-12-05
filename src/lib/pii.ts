/** Detectors for personal data commonly found in Indian and international documents. */

export type PiiKind = 'aadhaar' | 'pan' | 'card' | 'email' | 'phone';

export const PII_LABELS: Record<PiiKind, string> = {
  aadhaar: 'Aadhaar numbers',
  pan: 'PAN numbers',
  card: 'Card numbers',
  email: 'Email addresses',
  phone: 'Phone numbers',
};

// Verhoeff checksum tables (Aadhaar's last digit is a Verhoeff check digit).
const D = [
  [0, 1, 2, 3, 4, 5, 6, 7, 8, 9], [1, 2, 3, 4, 0, 6, 7, 8, 9, 5], [2, 3, 4, 0, 1, 7, 8, 9, 5, 6],
  [3, 4, 0, 1, 2, 8, 9, 5, 6, 7], [4, 0, 1, 2, 3, 9, 5, 6, 7, 8], [5, 9, 8, 7, 6, 0, 4, 3, 2, 1],
  [6, 5, 9, 8, 7, 1, 0, 4, 3, 2], [7, 6, 5, 9, 8, 2, 1, 0, 4, 3], [8, 7, 6, 5, 9, 3, 2, 1, 0, 4],
  [9, 8, 7, 6, 5, 4, 3, 2, 1, 0],
];
const P = [
  [0, 1, 2, 3, 4, 5, 6, 7, 8, 9], [1, 5, 7, 6, 2, 8, 3, 0, 9, 4], [5, 8, 0, 3, 7, 9, 6, 1, 4, 2],
  [8, 9, 1, 6, 0, 4, 3, 5, 2, 7], [9, 4, 5, 3, 1, 2, 6, 8, 7, 0], [4, 2, 8, 6, 5, 7, 3, 9, 0, 1],
  [2, 7, 9, 3, 8, 0, 6, 4, 1, 5], [7, 0, 4, 6, 9, 1, 3, 2, 5, 8],
];

export function verhoeffOk(digits: string): boolean {
  let c = 0;
  const a = digits.split('').reverse();
  for (let i = 0; i < a.length; i++) c = D[c][P[i % 8][+a[i]]];
  return c === 0;
}

export function luhnOk(digits: string): boolean {
  let sum = 0;
  for (let i = 0; i < digits.length; i++) {
    let d = +digits[digits.length - 1 - i];
    if (i % 2) { d *= 2; if (d > 9) d -= 9; }
    sum += d;
  }
  return sum % 10 === 0;
}

// Each pattern is (prefix)(match): the prefix stands in for a lookbehind,
// which older iOS WebViews cannot parse.
const RULES: { kind: PiiKind; re: RegExp; check?: (m: string) => boolean }[] = [
  { kind: 'aadhaar', re: /(^|[^\d])([2-9]\d{3}[ -]?\d{4}[ -]?\d{4})(?!\d)/g, check: (m) => verhoeffOk(m.replace(/\D/g, '')) },
  { kind: 'card', re: /(^|[^\d])(\d(?:[ -]?\d){12,18})(?!\d)/g, check: (m) => { const d = m.replace(/\D/g, ''); return d.length !== 12 && luhnOk(d) && !/^(\d)\1+$/.test(d); } },
  { kind: 'pan', re: /(^|[^A-Za-z0-9])([A-Z]{3}[ABCFGHJLPT][A-Z]\d{4}[A-Z])(?![A-Za-z0-9])/g },
  { kind: 'email', re: /(^|[^A-Za-z0-9._%+-])([A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,})/g },
  { kind: 'phone', re: /(^|[^\d+])((?:(?:\+|00)91[ -]?|0)?[6-9]\d{4}[ -]?\d{5})(?!\d)/g },
  { kind: 'phone', re: /(^|[^\w+])(\+\d{1,3}[ -]?\(?\d{1,4}\)?(?:[ -]?\d{2,4}){2,4})(?!\d)/g },
];

export interface PiiHit { kind: PiiKind; start: number; end: number; value: string }

/** Find personal data in text. Overlapping hits keep the earlier rule (Aadhaar before card before phone). */
export function findPii(text: string, kinds: PiiKind[] = Object.keys(PII_LABELS) as PiiKind[]): PiiHit[] {
  const hits: PiiHit[] = [];
  const taken = (s: number, e: number) => hits.some((h) => s < h.end && e > h.start);
  for (const r of RULES) {
    if (!kinds.includes(r.kind)) continue;
    r.re.lastIndex = 0;
    for (const m of text.matchAll(r.re)) {
      const s = m.index! + m[1].length, e = s + m[2].length;
      if (r.check && !r.check(m[2])) continue;
      if (taken(s, e)) continue;
      hits.push({ kind: r.kind, start: s, end: e, value: m[2] });
    }
  }
  return hits.sort((a, b) => a.start - b.start);
}

/** Show only the last 4 characters, for reports. */
export function mask(v: string): string {
  const t = v.replace(/\s+/g, '');
  if (t.includes('@')) { const [u, d] = t.split('@'); return `${u.slice(0, 1)}***@${d}`; }
  return t.length <= 4 ? '****' : `${'•'.repeat(Math.min(8, t.length - 4))}${t.slice(-4)}`;
}

/** Find every occurrence of the given terms (case-insensitive, whole text). */
export function findTerms(text: string, terms: string[]): { start: number; end: number }[] {
  const out: { start: number; end: number }[] = [];
  const lower = text.toLowerCase();
  for (const raw of terms) {
    const t = raw.trim().toLowerCase();
    if (!t) continue;
    let i = lower.indexOf(t);
    while (i >= 0) { out.push({ start: i, end: i + t.length }); i = lower.indexOf(t, i + t.length); }
  }
  return out;
}
