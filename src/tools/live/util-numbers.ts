// Calculators & utilities: random generators and number formats (bases, Roman numerals, words).
import { h } from '../../lib/dom';
import { I } from '../icons';
import type { Block, LiveTool } from '../types';
import { fChk, fNum, fSel, fSeg, fText, fail, formTool, need, note, num, out, pick, rng, stats, table, textTool } from './kit';

const F = (d: Parameters<typeof formTool>[1]) => formTool('util', d);
const T = (d: Parameters<typeof textTool>[1]) => textTool('util', d);
const seedOf = (o: any) => (String(o.seed ?? '').trim() === '' ? undefined : Number(o.seed));
const seedField = fText('seed', 'Seed (optional — same seed, same result)', '');

// ---------- random ----------
const randInt = (r: () => number, lo: number, hi: number) => lo + Math.floor(r() * (hi - lo + 1));
const randomNumber = F({ id: 'random-number-generator', name: 'Random Number Generator', desc: 'Random whole or decimal numbers in a range — unique, sorted, and as many as you need', icon: I.dice, group: 'Random', keywords: 'random number generator range integer lottery pick unique',
  action: 'Generate',
  fields: [fNum('min', 'From', 1), fNum('max', 'To', 100), fNum('count', 'How many', 5, { min: 1, max: 10000 }), fNum('dp', 'Decimal places (0 = whole numbers)', 0, { min: 0, max: 10 }), fChk('unique', 'No repeats', true), fChk('sort', 'Sort them'), seedField],
  fn: (o) => {
    let lo = need(o, 'min', 'the lowest number'), hi = need(o, 'max', 'the highest number'); if (lo > hi) [lo, hi] = [hi, lo];
    const n = Math.round(need(o, 'count', 'how many')); if (n < 1 || n > 10000) fail('Make between 1 and 10,000 numbers');
    const dp = Math.max(0, Math.min(10, o.dp | 0)); const r = rng(seedOf(o)); const f = 10 ** dp;
    const L = Math.ceil(lo * f), H = Math.floor(hi * f); if (L > H) fail('There’s no number with those decimals in that range');
    if (o.unique && n > H - L + 1) fail(`There are only ${num(H - L + 1)} different numbers in that range`);
    const out1: number[] = [];
    if (o.unique && n > (H - L + 1) / 2) { const all = Array.from({ length: H - L + 1 }, (_, i) => L + i); for (let i = all.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [all[i], all[j]] = [all[j], all[i]]; } out1.push(...all.slice(0, n)); }
    else { const seen = new Set<number>(); while (out1.length < n) { const v = randInt(r, L, H); if (o.unique) { if (seen.has(v)) continue; seen.add(v); } out1.push(v); } }
    if (o.sort) out1.sort((a, b) => a - b);
    const vals = out1.map((v) => (v / f).toFixed(dp));
    return [...(n === 1 ? [stats([['Your number', vals[0]]])] : []), out(vals.join(n > 20 ? '\n' : ', '), { label: `${n} random number${n > 1 ? 's' : ''}`, mono: true, rows: Math.min(10, Math.ceil(n / 12) + 1) }),
      ...(n > 1 ? [stats([['Smallest', (Math.min(...out1) / f).toFixed(dp)], ['Largest', (Math.max(...out1) / f).toFixed(dp)], ['Sum', (out1.reduce((a, b) => a + b, 0) / f).toFixed(dp)]])] : []),
      note(seedOf(o) === undefined ? 'Uses your device’s cryptographic random source.' : 'Seeded: the same seed always gives the same numbers (not for security).')];
  } });

const hsl2hex = (hh: number, s: number, l: number) => { s /= 100; l /= 100; const k = (n: number) => (n + hh / 30) % 12; const a = s * Math.min(l, 1 - l); const f = (n: number) => Math.round(255 * (l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1))))); return `#${[f(0), f(8), f(4)].map((x) => x.toString(16).padStart(2, '0')).join('')}`; };
const hexRgb = (x: string) => { const n = parseInt(x.slice(1), 16); return [n >> 16, (n >> 8) & 255, n & 255]; };
const relLum = (x: string) => { const c = hexRgb(x).map((v) => { const s = v / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; }); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; };
const randomColor = F({ id: 'random-color-generator', name: 'Random Color Generator', desc: 'Random colours — any, pastel, vivid, dark, light or greys — with HEX, RGB and HSL', icon: I.palette, group: 'Random', keywords: 'random color colour generator hex rgb hsl palette pastel',
  action: 'Generate',
  fields: [fNum('count', 'How many', 8, { min: 1, max: 100 }), fSel('kind', 'Style', [['any', 'Any colour'], ['pastel', 'Pastel'], ['vivid', 'Vivid'], ['dark', 'Dark'], ['light', 'Light'], ['grey', 'Greys'], ['warm', 'Warm'], ['cool', 'Cool']]), seedField],
  fn: (o) => {
    const n = Math.max(1, Math.min(100, o.count | 0 || 1)); const r = rng(seedOf(o));
    const one = () => {
      const R = (a: number, b: number) => a + r() * (b - a); let hh = R(0, 360), s = R(0, 100), l = R(0, 100);
      if (o.kind === 'pastel') { s = R(45, 80); l = R(78, 90); } else if (o.kind === 'vivid') { s = R(80, 100); l = R(45, 58); } else if (o.kind === 'dark') { s = R(30, 80); l = R(12, 28); } else if (o.kind === 'light') { s = R(20, 70); l = R(85, 96); } else if (o.kind === 'grey') { s = 0; l = R(5, 95); }
      else if (o.kind === 'warm') { hh = (R(-30, 60) + 360) % 360; s = R(55, 95); l = R(40, 65); } else if (o.kind === 'cool') { hh = R(160, 280); s = R(40, 85); l = R(35, 65); }
      else { return `#${Array.from({ length: 3 }, () => Math.floor(r() * 256).toString(16).padStart(2, '0')).join('')}`; }
      return hsl2hex(hh, s, l);
    };
    const cs = Array.from({ length: n }, one);
    const hsl = (x: string) => { const [R, G, B] = hexRgb(x).map((v) => v / 255); const mx = Math.max(R, G, B), mn = Math.min(R, G, B); const l = (mx + mn) / 2; const d = mx - mn; const s = d ? d / (1 - Math.abs(2 * l - 1)) : 0; let hh = 0; if (d) hh = mx === R ? ((G - B) / d) % 6 : mx === G ? (B - R) / d + 2 : (R - G) / d + 4; return `hsl(${Math.round((hh * 60 + 360) % 360)}, ${Math.round(s * 100)}%, ${Math.round(l * 100)}%)`; };
    const grid = h('div', { class: 'swatches' }, ...cs.map((c) => h('div', { class: 'sw-card' }, h('div', { class: 'sw-chip', style: `background:${c}` }), h('div', { class: 'sw-meta' }, c.toUpperCase()))));
    return [{ t: 'node', el: grid, label: 'Colours' }, out(cs.map((c) => c.toUpperCase()).join('\n'), { label: 'HEX', mono: true }),
      table(['HEX', 'RGB', 'HSL', 'Text on it'], cs.map((c) => [c.toUpperCase(), `rgb(${hexRgb(c).join(', ')})`, hsl(c), relLum(c) > 0.179 ? 'Black' : 'White'])), out(`:root {\n${cs.map((c, i) => `  --color-${i + 1}: ${c};`).join('\n')}\n}`, { label: 'CSS variables', mono: true })];
  } });

const NAMES: Record<string, { f: string[]; m: string[]; last: string[] }> = {
  english: { f: ['Olivia', 'Emma', 'Charlotte', 'Amelia', 'Sophia', 'Grace', 'Lily', 'Chloe', 'Hannah', 'Ella', 'Ruby', 'Isla', 'Evie', 'Zoe', 'Abigail'], m: ['James', 'Oliver', 'Jack', 'Harry', 'George', 'Noah', 'Leo', 'Arthur', 'Henry', 'Thomas', 'William', 'Samuel', 'Daniel', 'Joseph', 'Lucas'], last: ['Smith', 'Johnson', 'Williams', 'Brown', 'Taylor', 'Wilson', 'Davies', 'Evans', 'Thomas', 'Roberts', 'Walker', 'Wright', 'Thompson', 'White', 'Hughes', 'Green', 'Hall', 'Clarke', 'Baker', 'Turner'] },
  spanish: { f: ['Lucía', 'Sofía', 'María', 'Martina', 'Paula', 'Valeria', 'Camila', 'Daniela', 'Elena', 'Carmen', 'Isabella', 'Ximena'], m: ['Hugo', 'Mateo', 'Martín', 'Lucas', 'Leo', 'Daniel', 'Alejandro', 'Pablo', 'Diego', 'Santiago', 'Javier', 'Carlos'], last: ['García', 'Rodríguez', 'Martínez', 'López', 'González', 'Hernández', 'Pérez', 'Sánchez', 'Ramírez', 'Torres', 'Flores', 'Rivera', 'Gómez', 'Díaz', 'Morales', 'Ruiz'] },
  indian: { f: ['Aadhya', 'Ananya', 'Diya', 'Ishita', 'Kavya', 'Meera', 'Nisha', 'Priya', 'Riya', 'Saanvi', 'Tara', 'Zoya'], m: ['Aarav', 'Arjun', 'Dev', 'Ishaan', 'Kabir', 'Krishna', 'Mohit', 'Rahul', 'Rohan', 'Sai', 'Vihaan', 'Vivaan'], last: ['Sharma', 'Verma', 'Patel', 'Gupta', 'Reddy', 'Iyer', 'Nair', 'Singh', 'Kumar', 'Mehta', 'Joshi', 'Rao', 'Das', 'Khan', 'Chopra', 'Bose'] },
  eastasian: { f: ['Yui', 'Hana', 'Sakura', 'Mei', 'Xiu', 'Ling', 'Min-ji', 'Seo-yeon', 'Aiko', 'Jia', 'Yuna', 'Hye-jin'], m: ['Haruto', 'Ren', 'Sota', 'Wei', 'Jun', 'Hao', 'Min-jun', 'Ji-ho', 'Kenji', 'Yuto', 'Chen', 'Hyun-woo'], last: ['Sato', 'Suzuki', 'Takahashi', 'Tanaka', 'Wang', 'Li', 'Zhang', 'Liu', 'Kim', 'Lee', 'Park', 'Choi', 'Nguyen', 'Tran', 'Watanabe', 'Chen'] },
  african: { f: ['Amara', 'Chiamaka', 'Nia', 'Zainab', 'Adaeze', 'Thandiwe', 'Wanjiru', 'Ama', 'Folake', 'Imani', 'Abena', 'Nala'], m: ['Kwame', 'Chidi', 'Tunde', 'Sipho', 'Kofi', 'Juma', 'Emeka', 'Thabo', 'Oluwaseun', 'Baraka', 'Mandla', 'Femi'], last: ['Okafor', 'Mensah', 'Adeyemi', 'Ndlovu', 'Kamau', 'Okeke', 'Boateng', 'Mwangi', 'Dlamini', 'Abubakar', 'Achebe', 'Owusu', 'Nkosi', 'Otieno', 'Balogun', 'Asante'] },
  arabic: { f: ['Fatima', 'Layla', 'Noor', 'Amira', 'Yasmin', 'Mariam', 'Salma', 'Hana', 'Rania', 'Lina', 'Aisha', 'Dina'], m: ['Omar', 'Ali', 'Yusuf', 'Karim', 'Hassan', 'Khalid', 'Tariq', 'Zayd', 'Samir', 'Rami', 'Adel', 'Nabil'], last: ['Haddad', 'Khoury', 'Mansour', 'Saleh', 'Nasser', 'Farouk', 'Aziz', 'Hamdan', 'Rahman', 'Qureshi', 'Sabbagh', 'Darwish', 'Karam', 'Najjar', 'Halabi', 'Awad'] },
  european: { f: ['Emma', 'Mia', 'Léa', 'Chiara', 'Anna', 'Sofia', 'Ingrid', 'Freya', 'Julia', 'Lena', 'Matilde', 'Zofia'], m: ['Luca', 'Lukas', 'Louis', 'Matteo', 'Jonas', 'Elias', 'Mikkel', 'Théo', 'Finn', 'Jakub', 'Nils', 'Tomás'], last: ['Müller', 'Rossi', 'Dubois', 'Jansen', 'Andersson', 'Nowak', 'Novák', 'Silva', 'Bianchi', 'Lefebvre', 'Hansen', 'Kowalski', 'Schmidt', 'Moreau', 'Ferrari', 'Virtanen'] },
};
const randomName = F({ id: 'random-name-generator', name: 'Random Name Generator', desc: 'Realistic random names from around the world — for test data, characters and placeholders', icon: I.user, group: 'Random', keywords: 'random name generator fake names test data character first last username',
  action: 'Generate',
  fields: [fNum('count', 'How many', 10, { min: 1, max: 500 }), fSel('origin', 'Origin', [['mix', 'Worldwide mix'], ...Object.keys(NAMES).map((k) => [k, { english: 'English', spanish: 'Spanish & Latin American', indian: 'Indian', eastasian: 'East Asian', african: 'African', arabic: 'Arabic', european: 'European' }[k] as string] as [string, string])]), fSeg('gender', 'Gender', [['any', 'Any'], ['f', 'Female'], ['m', 'Male']]), fSel('fmt', 'Format', [['full', 'First Last'], ['first', 'First name only'], ['last', 'Last name only'], ['lastfirst', 'Last, First'], ['user', 'Username'], ['email', 'Email address (example.com)']]), seedField],
  fn: (o) => {
    const n = Math.max(1, Math.min(500, o.count | 0 || 1)); const r = rng(seedOf(o)); const keys = Object.keys(NAMES);
    const strip = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z]/g, '');
    const list = Array.from({ length: n }, () => {
      const L = NAMES[o.origin === 'mix' ? pick(keys, r) : o.origin]; const g = o.gender === 'any' ? (r() < 0.5 ? 'f' : 'm') : o.gender;
      const f = pick(g === 'f' ? L.f : L.m, r), l = pick(L.last, r);
      switch (o.fmt) { case 'first': return f; case 'last': return l; case 'lastfirst': return `${l}, ${f}`; case 'user': return `${strip(f)}${pick(['.', '_', ''], r)}${strip(l)}${r() < 0.5 ? randInt(r, 1, 99) : ''}`; case 'email': return `${strip(f)}.${strip(l)}@example.com`; default: return `${f} ${l}`; }
    });
    return [out(list.join('\n'), { label: `${n} name${n > 1 ? 's' : ''}` }), note('Made up from common names — any match with a real person is coincidence. Emails use example.com, which can never receive mail.')];
  } });

const randomPicker = T({ id: 'random-picker', name: 'Random Picker', desc: 'Draw winners from a list, shuffle it, or split it into random teams — fairly', icon: I.shuffle, group: 'Random', keywords: 'random picker wheel draw winner raffle shuffle list teams choose',
  action: 'Pick', rows: 8, label: 'One entry per line', sample: 'Ana\nBen\nChen\nDana\nEli\nFay\nGus\nHana',
  fields: [fSeg('mode', 'Do', [['pick', 'Pick winners'], ['shuffle', 'Shuffle'], ['teams', 'Make teams']]), fNum('n', 'How many winners', 1, { min: 1, showIf: (o) => o.mode === 'pick' }), fNum('teams', 'Number of teams', 2, { min: 2, showIf: (o) => o.mode === 'teams' }), fChk('dedupe', 'Treat repeated entries as one', true), seedField],
  fn: (s, o) => {
    let items = s.split('\n').map((x) => x.trim()).filter(Boolean); if (o.dedupe) items = [...new Set(items)];
    if (!items.length) fail('Add some entries, one per line');
    const r = rng(seedOf(o)); const a = [...items]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
    if (o.mode === 'shuffle') return [out(a.join('\n'), { label: 'Shuffled' })];
    if (o.mode === 'teams') {
      const k = Math.max(2, Math.min(a.length, o.teams | 0)); const teams: string[][] = Array.from({ length: k }, () => []); a.forEach((x, i) => teams[i % k].push(x));
      return [table(['Team', 'Members', 'Size'], teams.map((t, i) => [`Team ${i + 1}`, t.join(', '), t.length]), { label: `${k} teams` })];
    }
    const n = Math.max(1, o.n | 0); if (n > a.length) fail(`There are only ${a.length} entries`);
    const win = a.slice(0, n);
    return [stats(n === 1 ? [['Winner', win[0]]] : [['Winners', win.length]]), ...(n > 1 ? [table(['Place', 'Entry'], win.map((w, i) => [i + 1, w]))] : []), note(`Picked from ${items.length} entries`)];
  } });

export function rollNotation(expr: string, r: () => number) {
  const parts = expr.split(',').map((x) => x.trim()).filter(Boolean); if (!parts.length) fail('Type dice like 2d6 or 1d20+3');
  return parts.map((p) => {
    const m = /^(\d*)d(\d+|%)(?:(kh|kl)(\d+))?\s*([+-]\s*\d+)?$/i.exec(p.replace(/\s+/g, '')); if (!m) fail(`“${p}” isn’t dice notation. Try 2d6, 1d20+5, 4d6kh3 or d%`);
    const n = Number(m![1] || 1), sides = m![2] === '%' ? 100 : Number(m![2]); if (n < 1 || n > 1000) fail('Roll between 1 and 1,000 dice'); if (sides < 2 || sides > 1000) fail('Dice need 2 to 1,000 sides');
    const rolls = Array.from({ length: n }, () => randInt(r, 1, sides));
    let kept = rolls; if (m![3]) { const k = Math.min(n, Number(m![4])); kept = [...rolls].sort((a, b) => (m![3].toLowerCase() === 'kh' ? b - a : a - b)).slice(0, k); }
    const mod = m![5] ? Number(m![5].replace(/\s/g, '')) : 0;
    return { expr: p, sides, rolls, kept, mod, total: kept.reduce((a, b) => a + b, 0) + mod };
  });
}
const FACES = ['', '⚀', '⚁', '⚂', '⚃', '⚄', '⚅'];
const dice = F({ id: 'dice-roller-and-coin-flip', name: 'Dice Roller & Coin Flip', desc: 'Roll any dice (2d6, 1d20+5, 4d6kh3) or flip coins — with fair, unbiased randomness', icon: I.dice, group: 'Random', keywords: 'dice roller coin flip toss d20 d6 rpg random heads tails',
  action: 'Roll',
  fields: [fSeg('mode', 'Roll', [['dice', 'Dice'], ['coin', 'Coins']]), fText('dice', 'Dice', '2d6', { showIf: (o) => o.mode === 'dice', help: 'NdS, plus +N, khN to keep the highest N, klN the lowest; separate several with commas' }), fNum('coins', 'Coins', 1, { min: 1, max: 1000, showIf: (o) => o.mode === 'coin' }), seedField],
  fn: (o) => {
    const r = rng(seedOf(o));
    if (o.mode === 'coin') {
      const n = Math.max(1, Math.min(1000, o.coins | 0 || 1)); const fl = Array.from({ length: n }, () => (r() < 0.5 ? 'Heads' : 'Tails')); const heads = fl.filter((x) => x === 'Heads').length;
      const el = h('div', { class: 'dice' }, ...fl.slice(0, 60).map((x) => h('div', { class: 'die', title: x }, x[0])));
      return [stats(n === 1 ? [['Result', fl[0]]] : [['Heads', heads], ['Tails', n - heads]]), { t: 'node', el, label: n > 60 ? 'First 60 coins' : 'Coins' }, ...(n > 1 ? [out(fl.join(', '), { label: 'Every flip', rows: 3 })] : [])];
    }
    const res = rollNotation(String(o.dice ?? ''), r); const blocks: Block[] = [];
    const grand = res.reduce((a, x) => a + x.total, 0);
    blocks.push(stats(res.length === 1 ? [['Total', res[0].total]] : [['Grand total', grand], ...res.map((x) => [x.expr, x.total] as [string, number])]));
    const all = res.flatMap((x) => x.rolls.map((v) => (x.sides === 6 ? FACES[v] : String(v)))).slice(0, 60);
    blocks.push({ t: 'node', el: h('div', { class: 'dice' }, ...all.map((v) => h('div', { class: 'die' }, v))), label: 'Dice' });
    blocks.push(table(['Roll', 'Dice', 'Kept', 'Modifier', 'Total'], res.map((x) => [x.expr, x.rolls.join(', '), x.kept.length === x.rolls.length ? 'all' : x.kept.join(', '), x.mod ? (x.mod > 0 ? `+${x.mod}` : String(x.mod)) : '—', x.total])));
    return blocks;
  } });

// ---------- number formats ----------
const DIG = '0123456789abcdefghijklmnopqrstuvwxyz';
export function parseBase(s: string, base: number): bigint {
  let t = s.trim().toLowerCase().replace(/[\s_,']/g, ''); const neg = t.startsWith('-'); if (neg) t = t.slice(1);
  if (!t) fail('Enter a number'); let v = 0n; const B = BigInt(base);
  for (const c of t) { const d = DIG.indexOf(c); if (d < 0 || d >= base) fail(`“${c}” isn’t a digit in base ${base}`); v = v * B + BigInt(d); }
  return neg ? -v : v;
}
const group = (s: string, n: number, sep = ' ') => { const neg = s.startsWith('-'); const t = neg ? s.slice(1) : s; const out1: string[] = []; for (let i = t.length; i > 0; i -= n) out1.unshift(t.slice(Math.max(0, i - n), i)); return (neg ? '-' : '') + out1.join(sep); };
const baseConv = F({ id: 'number-base-converter', name: 'Number Base Converter', desc: 'Convert between binary, octal, decimal, hex and any base from 2 to 36 — any size, with two’s complement', icon: I.binary, group: 'Number formats', keywords: 'number base converter binary octal decimal hexadecimal base36 radix twos complement',
  fields: [fText('v', 'Number', '255'), fSel('from', 'From', [['auto', 'Detect (0x, 0b, 0o prefixes)'], ['2', 'Binary (2)'], ['8', 'Octal (8)'], ['10', 'Decimal (10)'], ['16', 'Hexadecimal (16)'], ['custom', 'Other base…']], 'auto'), fNum('fromb', 'From base', 36, { min: 2, max: 36, showIf: (o) => o.from === 'custom' }), fNum('to', 'Also show base', 36, { min: 2, max: 36 }), fSel('bits', 'Two’s complement width', [['8', '8 bits'], ['16', '16 bits'], ['32', '32 bits'], ['64', '64 bits']], '32')],
  fn: (o) => {
    let s = String(o.v ?? '').trim(); let base = o.from === 'custom' ? Math.round(Number(o.fromb)) : o.from === 'auto' ? 10 : Number(o.from);
    if (o.from === 'auto') { const m = /^(-?)0([xbo])(.*)$/i.exec(s); if (m) { base = { x: 16, b: 2, o: 8 }[m[2].toLowerCase() as 'x']; s = m[1] + m[3]; } else if (/[a-f]/i.test(s) && /^-?[0-9a-f]+$/i.test(s)) base = 16; }
    if (!(base >= 2 && base <= 36)) fail('The base must be between 2 and 36');
    const v = parseBase(s, base); const to = Math.max(2, Math.min(36, o.to | 0 || 36));
    const bits = BigInt(Number(o.bits)); const lo = -(1n << (bits - 1n)), hi = (1n << bits) - 1n;
    const tc = v >= lo && v <= hi ? (v < 0n ? (1n << bits) + v : v).toString(2).padStart(Number(bits), '0') : `Doesn’t fit in ${bits} bits`;
    return [...(o.from === 'auto' && base !== 10 ? [note(`Read as base ${base}`)] : []), stats([['Decimal', v.toString(10)], ['Hex', `0x${v < 0n ? '-' : ''}${(v < 0n ? -v : v).toString(16).toUpperCase()}`]]),
      table(['Base', 'Value'], [['Binary (2)', group(v.toString(2), 4)], ['Octal (8)', v.toString(8)], ['Decimal (10)', group(v.toString(10), 3, ',')], ['Hexadecimal (16)', group(v.toString(16).toUpperCase(), 4)], [`Base ${to}`, v.toString(to)], [`${bits}-bit two’s complement`, typeof tc === 'string' && /^[01]+$/.test(tc) ? group(tc, 4) : tc], ['Bits needed', String((v < 0n ? -v : v).toString(2).length)]])];
  } });

const ROMAN: [number, string][] = [[1000, 'M'], [900, 'CM'], [500, 'D'], [400, 'CD'], [100, 'C'], [90, 'XC'], [50, 'L'], [40, 'XL'], [10, 'X'], [9, 'IX'], [5, 'V'], [4, 'IV'], [1, 'I']];
const OVER = '\u0305';
export function toRoman(n: number): string {
  if (!Number.isInteger(n) || n < 1 || n > 3_999_999) fail('Roman numerals go from 1 to 3,999,999');
  const small = (k: number) => { let s = ''; for (const [v, r] of ROMAN) while (k >= v) { s += r; k -= v; } return s; };
  if (n < 4000) return small(n);
  const th = Math.floor(n / 1000), rest = n % 1000;
  return [...small(th)].map((c) => c + OVER).join('') + small(rest);
}
export function fromRoman(s: string): number {
  const t = s.trim().toUpperCase().replace(/[\u0304\u0305]/g, '\u0305');
  const m = /^((?:[MDCLXVI]\u0305)*)([MDCLXVI]*)$/.exec(t); if (!m || !t) fail('Use the Roman letters I V X L C D M');
  const val = (x: string) => { let v = 0; for (let i = 0; i < x.length; i++) { const a = ROMAN.find((r) => r[1] === x[i])![0], b = x[i + 1] ? ROMAN.find((r) => r[1] === x[i + 1])![0] : 0; v += a < b ? -a : a; } return v; };
  const hi = val(m![1].replace(/\u0305/g, '')) * 1000, lo = val(m![2]); const n = hi + lo;
  if (toRoman(n) !== t) fail(`“${s.trim()}” isn’t a well-formed Roman numeral${n > 0 && n < 4e6 ? ` — ${n} is written ${toRoman(n)}` : ''}`);
  return n;
}
const roman = F({ id: 'roman-numeral-converter', name: 'Roman Numeral Converter', desc: 'Numbers to Roman numerals and back, with checks for badly formed numerals', icon: I.hashtag, group: 'Number formats', keywords: 'roman numerals converter mmxxv year i v x l c d m',
  fields: [fText('v', 'A number or a Roman numeral', '2025')],
  fn: (o) => {
    const s = String(o.v ?? '').trim(); if (!s) fail('Type a number or a Roman numeral');
    if (/^\d[\d,]*$/.test(s)) { const n = Number(s.replace(/,/g, '')); const r = toRoman(n); return [stats([['Roman', r]]), table(['Part', 'Roman'], String(n).split('').map((d, i, a) => { const v = Number(d) * 10 ** (a.length - 1 - i); return [String(v), v ? (v >= 4000 ? toRoman(v) : toRoman(v)) : '—']; }).filter((x) => x[0] !== '0'), { label: 'Breakdown' }), ...(n >= 4000 ? [note('A line over a letter multiplies it by 1,000')] : [])]; }
    const n = fromRoman(s); return [stats([['Number', num(n)]])];
  } });

// ---------- number to words ----------
const ONES = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen'];
const TENS = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];
const SCALE = ['', 'thousand', 'million', 'billion', 'trillion', 'quadrillion', 'quintillion', 'sextillion', 'septillion', 'octillion', 'nonillion', 'decillion'];
function under1000(n: number, and: boolean): string {
  const hh = Math.floor(n / 100), r = n % 100; const parts: string[] = [];
  if (hh) parts.push(`${ONES[hh]} hundred`);
  if (r) { const w = r < 20 ? ONES[r] : TENS[Math.floor(r / 10)] + (r % 10 ? `-${ONES[r % 10]}` : ''); parts.push(hh && and ? `and ${w}` : w); }
  return parts.join(' ');
}
export function intWords(n: bigint, o: { and?: boolean; indian?: boolean } = {}): string {
  if (n < 0n) return `minus ${intWords(-n, o)}`;
  if (n === 0n) return 'zero';
  if (o.indian) {
    const parts: string[] = []; const crore = n / 10_000_000n; let rest = n % 10_000_000n;
    if (crore) parts.push(`${intWords(crore, o)} crore`);
    const lakh = rest / 100_000n; rest %= 100_000n; if (lakh) parts.push(`${under1000(Number(lakh), false)} lakh`);
    const th = rest / 1000n; rest %= 1000n; if (th) parts.push(`${under1000(Number(th), false)} thousand`);
    if (rest) parts.push(o.and && parts.length && rest < 100n ? `and ${under1000(Number(rest), false)}` : under1000(Number(rest), !!o.and));
    return parts.join(' ');
  }
  const groups: number[] = []; let m = n; while (m > 0n) { groups.push(Number(m % 1000n)); m /= 1000n; }
  if (groups.length > SCALE.length) fail('That number is too large to write in words');
  const parts: string[] = [];
  for (let i = groups.length - 1; i >= 0; i--) { const g = groups[i]; if (!g) continue; const w = under1000(g, !!o.and); parts.push(i === 0 && o.and && groups.length > 1 && g < 100 ? `and ${w}` : w + (SCALE[i] ? ` ${SCALE[i]}` : '')); }
  return parts.join(' ');
}
const ORD: Record<string, string> = { one: 'first', two: 'second', three: 'third', five: 'fifth', eight: 'eighth', nine: 'ninth', twelve: 'twelfth' };
export const ordinalWords = (w: string) => w.replace(/(\w+)$/, (x) => ORD[x] ?? (x.endsWith('y') ? `${x.slice(0, -1)}ieth` : `${x}th`));
const caseIt = (s: string, c: string) => (c === 'upper' ? s.toUpperCase() : c === 'title' ? s.replace(/(^|[\s-])([a-z])/g, (_, a, b) => a + b.toUpperCase()).replace(/\bAnd\b/g, 'and') : c === 'sentence' ? s[0].toUpperCase() + s.slice(1) : s);
const parseAmount = (s: string) => { const t = String(s ?? '').trim().replace(/[,_\s]/g, ''); const m = /^(-?)(\d+)(?:\.(\d+))?$/.exec(t); if (!m) fail('Enter a number like 1234.56'); return { neg: !!m![1], int: BigInt(m![2]), frac: m![3] ?? '' }; };

const toWords = F({ id: 'number-to-words', name: 'Number to Words', desc: 'Write any number in English words — US or British style, international or Indian (lakh, crore), with ordinals', icon: I.type, group: 'Number formats', keywords: 'number to words spell out english text lakh crore ordinal',
  fields: [fText('v', 'Number', '1234567.89'), fSel('sys', 'Number system', [['intl', 'International (million, billion)'], ['indian', 'Indian (lakh, crore)']]), fChk('and', 'British “and” (one hundred and one)'), fSel('case', 'Letters', [['lower', 'lower case'], ['sentence', 'Sentence case'], ['title', 'Title Case'], ['upper', 'UPPER CASE']], 'sentence')],
  fn: (o) => {
    const a = parseAmount(o.v); const opt = { and: o.and, indian: o.sys === 'indian' };
    let w = intWords(a.int, opt); if (a.neg && a.int !== 0n) w = `minus ${w}`;
    if (a.frac) w += ` point ${[...a.frac].map((d) => ONES[+d]).join(' ')}`;
    const ord = !a.frac && !a.neg ? ordinalWords(intWords(a.int, opt)) : '';
    const fmtNum = opt.indian ? Number(a.int).toLocaleString('en-IN') : a.int.toLocaleString('en-US');
    return [out(caseIt(w, o.case), { label: 'In words', rows: 3 }), ...(ord ? [out(caseIt(ord, o.case), { label: 'Ordinal', rows: 2 })] : []), table(undefined, [['Written with separators', (a.neg ? '-' : '') + fmtNum + (a.frac ? `.${a.frac}` : '')], ['Characters in words', String(w.length)]])];
  } });

const CHEQUE: Record<string, { major: [string, string]; minor: [string, string] | null; dp: number }> = {
  USD: { major: ['dollar', 'dollars'], minor: ['cent', 'cents'], dp: 2 }, EUR: { major: ['euro', 'euros'], minor: ['cent', 'cents'], dp: 2 }, GBP: { major: ['pound', 'pounds'], minor: ['penny', 'pence'], dp: 2 },
  INR: { major: ['rupee', 'rupees'], minor: ['paisa', 'paise'], dp: 2 }, AUD: { major: ['dollar', 'dollars'], minor: ['cent', 'cents'], dp: 2 }, CAD: { major: ['dollar', 'dollars'], minor: ['cent', 'cents'], dp: 2 },
  SGD: { major: ['dollar', 'dollars'], minor: ['cent', 'cents'], dp: 2 }, NZD: { major: ['dollar', 'dollars'], minor: ['cent', 'cents'], dp: 2 }, ZAR: { major: ['rand', 'rand'], minor: ['cent', 'cents'], dp: 2 },
  NGN: { major: ['naira', 'naira'], minor: ['kobo', 'kobo'], dp: 2 }, AED: { major: ['dirham', 'dirhams'], minor: ['fils', 'fils'], dp: 2 }, PKR: { major: ['rupee', 'rupees'], minor: ['paisa', 'paise'], dp: 2 },
  JPY: { major: ['yen', 'yen'], minor: null, dp: 0 }, CHF: { major: ['franc', 'francs'], minor: ['centime', 'centimes'], dp: 2 },
};
const cheque = F({ id: 'amount-in-words-cheque-writer', name: 'Amount in Words (Cheque Writer)', desc: 'Write an amount the way it goes on a cheque — “One thousand two hundred and 50/100 dollars” — in several styles', icon: I.receipt, group: 'Number formats', keywords: 'cheque check writer amount in words invoice rupees dollars only',
  fields: [fText('v', 'Amount', '1250.75'), fSel('cur', 'Currency', Object.keys(CHEQUE).map((k) => [k, k]), 'USD'), fSel('case', 'Letters', [['sentence', 'Sentence case'], ['title', 'Title Case'], ['upper', 'UPPER CASE']], 'title')],
  fn: (o) => {
    const a = parseAmount(o.v); const c = CHEQUE[o.cur]; if (a.neg) fail('Cheque amounts can’t be negative');
    const minorRaw = (a.frac + '00').slice(0, 2); if (c.dp === 0 && a.frac && /[1-9]/.test(a.frac)) fail(`${o.cur} has no minor unit — use a whole number`);
    if (a.frac.length > 2 && /[1-9]/.test(a.frac.slice(2))) fail('Use at most two decimal places');
    const minor = c.dp ? Number(minorRaw) : 0; const indian = o.cur === 'INR' || o.cur === 'PKR';
    const maj = intWords(a.int, { indian, and: o.cur === 'GBP' || indian }); const majU = a.int === 1n ? c.major[0] : c.major[1];
    const styles: [string, string][] = [];
    styles.push(['Cheque (US style)', `${caseIt(maj, o.case)} and ${String(minor).padStart(2, '0')}/100 ${caseIt(c.major[1], o.case === 'upper' ? 'upper' : 'lower')}`]);
    styles.push(['In words', caseIt(`${maj} ${majU}${c.minor && minor ? ` and ${intWords(BigInt(minor))} ${minor === 1 ? c.minor[0] : c.minor[1]}` : ''}`, o.case)]);
    styles.push(['With “only”', caseIt(`${maj} ${majU}${c.minor && minor ? ` and ${intWords(BigInt(minor))} ${minor === 1 ? c.minor[0] : c.minor[1]}` : ''} only`, o.case)]);
    if (indian) styles.push(['Indian bank style', caseIt(`${c.major[1]} ${maj}${minor ? ` and ${c.minor![1]} ${intWords(BigInt(minor))}` : ''} only`, o.case)]);
    const shown = new Intl.NumberFormat(indian ? 'en-IN' : 'en-US', { style: 'currency', currency: o.cur, minimumFractionDigits: c.dp, maximumFractionDigits: c.dp }).format(Number(`${a.int}.${minorRaw}`));
    return [stats([['Amount', shown]]), table(['Style', 'Words'], styles), note('Write the words starting at the far left of the line and draw a line through the space after them, so nothing can be added.')];
  } });

export const UTIL_NUMBERS: LiveTool[] = [randomNumber, randomColor, randomName, randomPicker, dice, baseConv, roman, toWords, cheque];
