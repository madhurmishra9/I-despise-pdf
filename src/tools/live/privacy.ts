// Privacy & security tools. Randomness always comes from the system CSPRNG (never a seed),
// secrets never leave the device and nothing typed here is saved.
import { h } from '../../lib/dom';
import {
  armor, b64, b64url, base32Decode, base32Encode, curve25519Der, dearmor, decryptBytes, encryptBytes, hex, hotp, ITERATIONS, KIND_FILE, KIND_TEXT,
  opensshPrivate, opensshPublic, otpauthUri, packFile, parseOtpauth, pem, pkcs8ToPkcs1, randBytes, randChars, randInt, sniffImage, spkiToPkcs1, sshEcdsa, sshEd25519,
  sshFingerprint, sshRsa, stripJpeg, stripPng, stripWebp, unb64, unpackFile, webpChunks, xmpFields, type Otp,
} from '../../lib/secure';
import { I } from '../icons';
import type { Block, LiveTool, WidgetTool } from '../types';
import { hashAll, HASHES } from './dev-encode';
import { fArea, fChk, fNum, fSel, fSeg, fText, fail, fileTool, formTool, note, num, out, stats, table, textTool } from './kit';
import { qrMatrix, qrSvg } from './util-codes';

const S = 'privacy' as const;
const F = (d: Parameters<typeof formTool>[1]) => formTool(S, { action: 'Generate', ...d });
const T = (d: Parameters<typeof textTool>[1]) => textTool(S, d);
const te = new TextEncoder(), td = new TextDecoder();
const clampInt = (v: unknown, lo: number, hi: number, label: string) => { const n = Math.floor(Number(v)); if (!Number.isFinite(n) || n < lo || n > hi) fail(`${label} must be between ${lo} and ${hi}`); return n; };
const fPw = (key: string, label: string, help?: string) => ({ type: 'password' as const, key, label, default: '', help });

// ---------- strength ----------
export function crackTime(bits: number, perSec = 1e11) {
  const s = 2 ** bits / 2 / perSec;
  if (s < 1) return 'instantly';
  const U: [number, string][] = [[31557600e9, 'billion years'], [31557600e6, 'million years'], [31557600e3, 'thousand years'], [31557600, 'years'], [86400, 'days'], [3600, 'hours'], [60, 'minutes'], [1, 'seconds']];
  if (s > 31557600 * 1e12) return 'longer than the age of the universe';
  for (const [d, n] of U) if (s >= d) { const v = s / d; return `${v < 10 ? v.toFixed(1).replace(/\.0$/, '') : Math.round(v).toLocaleString('en-US')} ${n}`; }
  return 'instantly';
}
export const strength = (bits: number) => (bits < 28 ? 'Very weak' : bits < 36 ? 'Weak' : bits < 60 ? 'Fair' : bits < 80 ? 'Strong' : bits < 128 ? 'Very strong' : 'Excellent');
const strengthStats = (bits: number, label = 'Entropy'): Block => stats([[label, `${bits.toFixed(1)} bits`], ['Strength', strength(bits)], ['Time to crack', crackTime(bits)]]);
const crackNote = note('Time to crack assumes an attacker trying 100 billion guesses a second against a stolen password hash — a well-funded offline attack. Every value is made on this device with the system’s secure random generator.');

// ---------- generators ----------
const SETS = { upper: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ', lower: 'abcdefghijklmnopqrstuvwxyz', digits: '0123456789', symbols: '!@#$%^&*()-_=+[]{};:,.?/~' };
const AMBIGUOUS = 'Il1O0o|`\'"';
export function makePassword(len: number, use: Record<keyof typeof SETS, boolean>, opts: { noAmbiguous?: boolean; exclude?: string; eachType?: boolean }) {
  const strip = (s: string) => [...s].filter((c) => !(opts.noAmbiguous && AMBIGUOUS.includes(c)) && !(opts.exclude ?? '').includes(c)).join('');
  const sets = (Object.keys(SETS) as (keyof typeof SETS)[]).filter((k) => use[k]).map((k) => strip(SETS[k])).filter(Boolean);
  if (!sets.length) fail('Choose at least one kind of character');
  const pool = [...new Set(sets.join(''))].join('');
  if (opts.eachType && len < sets.length) fail(`A ${len}-character password can’t include all ${sets.length} kinds of character`);
  for (let tries = 0; ; tries++) {
    const p = randChars(pool, len);
    if (!opts.eachType || sets.every((s) => [...p].some((c) => s.includes(c))) || tries > 1000) return { p, pool };
  }
}
const password = F({ id: 'password-generator', name: 'Password Generator', desc: 'Strong random passwords with the characters you choose — and how long they’d take to crack', icon: I.key, group: 'Passwords', keywords: 'password generator strong random secure',
  fields: [fNum('len', 'Length', 20, { min: 4, max: 128 }), fChk('upper', 'Uppercase A–Z', true), fChk('lower', 'Lowercase a–z', true), fChk('digits', 'Numbers 0–9', true), fChk('symbols', 'Symbols !@#$…', true), fChk('noAmbiguous', 'Avoid look-alikes (I l 1 O 0)'), fChk('eachType', 'At least one of each kind', true), fText('exclude', 'Never use these characters', ''), fNum('count', 'How many', 1, { min: 1, max: 50 })],
  fn: (o) => {
    const len = clampInt(o.len, 4, 128, 'Length'), n = clampInt(o.count, 1, 50, 'How many');
    const ps = Array.from({ length: n }, () => makePassword(len, o as any, { noAmbiguous: o.noAmbiguous, exclude: o.exclude, eachType: o.eachType }));
    const bits = len * Math.log2(ps[0].pool.length);
    return [out(ps.map((x) => x.p).join('\n'), { label: n === 1 ? 'Password' : 'Passwords', mono: true, rows: Math.min(10, n + 1) }), strengthStats(bits), stats([['Characters to choose from', ps[0].pool.length], ['Length', len]]), crackNote];
  } });

let words: string[] | null = null;
const wordlist = async () => (words ??= (await import('@scure/bip39/wordlists/english.js')).wordlist);
const SEPS: [string, string][] = [['-', 'Hyphen (-)'], [' ', 'Space'], ['.', 'Dot (.)'], ['_', 'Underscore (_)'], ['', 'Nothing']];
const passphrase = F({ id: 'passphrase-generator', name: 'Passphrase Generator', desc: 'Memorable passphrases of random words (diceware style, 2048-word list) — strong and easy to type', icon: I.key, group: 'Passwords', keywords: 'passphrase generator diceware words memorable xkcd',
  fields: [fNum('words', 'Words', 6, { min: 3, max: 16 }), fSel('sep', 'Between words', SEPS), fChk('cap', 'Capitalise each word'), fChk('number', 'Add a number'), fChk('symbol', 'Add a symbol'), fNum('count', 'How many', 1, { min: 1, max: 20 })],
  fn: async (o) => {
    const wl = await wordlist(); const n = clampInt(o.words, 3, 16, 'Words'), k = clampInt(o.count, 1, 20, 'How many');
    const SYM = '!@#$%&*?+='; const one = () => { const w = Array.from({ length: n }, () => wl[randInt(wl.length)]).map((x) => (o.cap ? x[0].toUpperCase() + x.slice(1) : x)); if (o.number) w.push(String(10 + randInt(90))); let s = w.join(o.sep); if (o.symbol) s += SYM[randInt(SYM.length)]; return s; };
    const bits = n * Math.log2(wl.length) + (o.number ? Math.log2(90) : 0) + (o.symbol ? Math.log2(SYM.length) : 0);
    return [out(Array.from({ length: k }, one).join('\n'), { label: k === 1 ? 'Passphrase' : 'Passphrases', mono: true, rows: Math.min(10, k + 1) }), strengthStats(bits), crackNote, note(`Words come from the ${wl.length.toLocaleString()}-word BIP39 English list, so each word adds 11 bits.`)];
  } });

const ALPHABETS: [string, string, string][] = [['alnum', 'Letters and numbers', 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789'], ['letters', 'Letters', 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz'], ['lower', 'Lowercase + numbers', 'abcdefghijklmnopqrstuvwxyz0123456789'], ['upper', 'Uppercase + numbers', 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789'], ['digits', 'Numbers only', '0123456789'], ['hex', 'Hex (0–9, a–f)', '0123456789abcdef'], ['base58', 'Base58 (no 0 O I l)', '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz'], ['crockford', 'Crockford Base32', '0123456789ABCDEFGHJKMNPQRSTVWXYZ'], ['printable', 'All printable ASCII', [...Array(94)].map((_, i) => String.fromCharCode(33 + i)).join('')], ['custom', 'Custom…', '']];
const randomString = F({ id: 'random-string-generator', name: 'Random String Generator', desc: 'Random strings from any alphabet — IDs, coupon codes, test data, tokens', icon: I.shuffle, group: 'Random secrets', keywords: 'random string generator characters alphanumeric token code',
  fields: [fNum('len', 'Length', 16, { min: 1, max: 4096 }), fSel('set', 'Characters', ALPHABETS.map(([k, l]) => [k, l])), fText('custom', 'Your characters', 'ABC123', { showIf: (o) => o.set === 'custom' }), fNum('count', 'How many', 5, { min: 1, max: 1000 }), fText('prefix', 'Prefix (optional)', '')],
  fn: (o) => {
    const len = clampInt(o.len, 1, 4096, 'Length'), n = clampInt(o.count, 1, 1000, 'How many');
    const al = o.set === 'custom' ? [...new Set(String(o.custom))].join('') : ALPHABETS.find((x) => x[0] === o.set)![2];
    if (al.length < 2) fail('Give at least two different characters');
    const list = Array.from({ length: n }, () => String(o.prefix ?? '') + randChars(al, len));
    return [out(list.join('\n'), { label: 'Strings', mono: true, name: 'random-strings.txt' }), stats([['Entropy each', `${(len * Math.log2([...al].length)).toFixed(1)} bits`], ['Alphabet size', [...al].length]])];
  } });

const encodeBytes = (b: Uint8Array, enc: string) => (enc === 'hex' ? hex(b) : enc === 'HEX' ? hex(b).toUpperCase() : enc === 'base64' ? b64(b) : enc === 'base64url' ? b64url(b) : enc === 'base32' ? base32Encode(b) : hex(b));
const KEY_PRESETS: [string, string, number, string][] = [
  ['generic', 'Generic 256-bit key', 32, 'hex'], ['jwt', 'JWT HS256 secret', 32, 'base64url'], ['jwt512', 'JWT HS512 secret', 64, 'base64url'], ['laravel', 'Laravel APP_KEY', 32, 'laravel'], ['rails', 'Rails secret_key_base', 64, 'hex'],
  ['django', 'Django SECRET_KEY', 50, 'django'], ['nextauth', 'NextAuth / Auth.js secret', 32, 'base64'], ['flask', 'Flask SECRET_KEY', 32, 'hex'], ['aes128', 'AES-128 key', 16, 'hex'], ['aes256', 'AES-256 key', 32, 'base64'], ['webhook', 'Webhook signing secret', 32, 'whsec'], ['api', 'API key (prefixed)', 24, 'api'],
];
const ENV: Record<string, string> = { jwt: 'JWT_SECRET', jwt512: 'JWT_SECRET', laravel: 'APP_KEY', rails: 'SECRET_KEY_BASE', django: 'SECRET_KEY', nextauth: 'AUTH_SECRET', flask: 'SECRET_KEY', webhook: 'WEBHOOK_SECRET', api: 'API_KEY' };
const secretKey = F({ id: 'secret-key-generator', name: 'Secret Key Generator', desc: 'Ready-to-paste secret keys for JWT, Laravel, Django, Rails, NextAuth, webhooks and AES', icon: I.key, group: 'Random secrets', keywords: 'secret key generator jwt laravel django rails nextauth app key env',
  fields: [fSel('kind', 'For', KEY_PRESETS.map(([k, l]) => [k, l]))],
  fn: (o) => {
    const [k, label, n, enc] = KEY_PRESETS.find((x) => x[0] === o.kind) ?? KEY_PRESETS[0];
    let v: string; let bits = n * 8;
    if (enc === 'laravel') v = `base64:${b64(randBytes(n))}`;
    else if (enc === 'django') { const al = 'abcdefghijklmnopqrstuvwxyz0123456789!@#$%^&*(-_=+)'; v = randChars(al, n); bits = n * Math.log2(al.length); }
    else if (enc === 'whsec') v = `whsec_${b64(randBytes(n))}`;
    else if (enc === 'api') { v = `sk_${randChars('ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789', 32)}`; bits = 32 * Math.log2(62); }
    else v = encodeBytes(randBytes(n), enc);
    const env = ENV[k] ?? 'SECRET_KEY';
    return [out(v, { label, mono: true }), out(`${env}=${/[\s#"'$]/.test(v) ? `"${v.replace(/(["\\$])/g, '\\$1')}"` : v}`, { label: '.env line', mono: true, rows: 2 }), stats([['Strength', `${Math.round(bits)} bits`], ['Length', v.length]]), note('Keep secrets out of source control, and use a different key for each environment.')];
  } });

const randomHex = F({ id: 'random-hex-generator', name: 'Random Hex Generator', desc: 'Cryptographically random hex strings of any length, with optional 0x prefix and separators', icon: I.binary, group: 'Random secrets', keywords: 'random hex generator bytes 0x token',
  fields: [fNum('bytes', 'Bytes', 16, { min: 1, max: 1024, help: 'Each byte is two hex digits' }), fNum('count', 'How many', 5, { min: 1, max: 500 }), fSeg('case', 'Case', [['lower', 'abc'], ['upper', 'ABC']]), fSel('sep', 'Between bytes', [['', 'Nothing'], [':', 'Colon (:)'], [' ', 'Space'], ['-', 'Hyphen (-)']]), fChk('prefix', '0x prefix')],
  fn: (o) => {
    const n = clampInt(o.bytes, 1, 1024, 'Bytes'), k = clampInt(o.count, 1, 500, 'How many');
    const one = () => { const parts = [...randBytes(n)].map((x) => x.toString(16).padStart(2, '0')); let s = parts.join(o.sep); if (o.case === 'upper') s = s.toUpperCase(); return (o.prefix ? '0x' : '') + s; };
    return [out(Array.from({ length: k }, one).join('\n'), { label: 'Hex', mono: true, name: 'random-hex.txt' }), stats([['Bits each', n * 8], ['Hex digits', n * 2]])];
  } });

const randomB64 = F({ id: 'random-base64-key-generator', name: 'Random Base64 / Key Generator', desc: 'Random bytes as Base64, Base64URL, Base32 or hex — keys, nonces, salts and IVs', icon: I.binary, group: 'Random secrets', keywords: 'random base64 key generator bytes nonce salt iv base64url',
  fields: [fSel('bytes', 'Size', [['16', '16 bytes (128-bit)'], ['24', '24 bytes (192-bit)'], ['32', '32 bytes (256-bit)'], ['48', '48 bytes (384-bit)'], ['64', '64 bytes (512-bit)'], ['12', '12 bytes (GCM nonce)']], '32'), fSel('enc', 'Encoding', [['base64', 'Base64'], ['base64url', 'Base64URL (no padding)'], ['base32', 'Base32'], ['hex', 'Hex']]), fNum('count', 'How many', 1, { min: 1, max: 100 })],
  fn: (o) => {
    const n = Number(o.bytes), k = clampInt(o.count, 1, 100, 'How many'); const list = Array.from({ length: k }, () => randBytes(n));
    return [out(list.map((b) => encodeBytes(b, o.enc)).join('\n'), { label: o.enc === 'base64url' ? 'Base64URL' : o.enc === 'base32' ? 'Base32' : o.enc === 'hex' ? 'Hex' : 'Base64', mono: true }), table(undefined, [['Same key as hex', hex(list[0])], ['Bits', String(n * 8)]])];
  } });

export function weakPin(p: string) {
  if (/^(\d)\1+$/.test(p)) return 'all the same digit';
  const d = [...p].map(Number); if (d.every((x, i) => i === 0 || x === d[i - 1] + 1) || d.every((x, i) => i === 0 || x === d[i - 1] - 1)) return 'a straight run';
  if (p.length % 2 === 0 && p.slice(0, p.length / 2) === p.slice(p.length / 2)) return 'a repeated half';
  if (p.length === 4 && /^(19|20)\d\d$/.test(p)) return 'looks like a year';
  if (['1234', '1111', '0000', '1212', '7777', '1004', '2000', '4444', '2222', '6969', '9999', '3333', '5555', '6666', '1122', '1313', '8888', '4321', '2001', '1010', '123456', '654321', '111111', '000000', '121212', '112233'].includes(p)) return 'a very common PIN';
  return '';
}
const pin = F({ id: 'pin-generator', name: 'PIN Generator', desc: 'Random PIN codes that avoid the obvious ones (1234, 0000, years, runs and repeats)', icon: I.hashtag, group: 'Passwords', keywords: 'pin generator code random number 4 digit 6 digit',
  fields: [fNum('len', 'Digits', 6, { min: 3, max: 12 }), fNum('count', 'How many', 5, { min: 1, max: 100 }), fChk('avoid', 'Avoid easy-to-guess PINs', true), fChk('unique', 'No repeated digits')],
  fn: (o) => {
    const len = clampInt(o.len, 3, 12, 'Digits'), k = clampInt(o.count, 1, 100, 'How many'); if (o.unique && len > 10) fail('Only 10 different digits exist — use 10 or fewer');
    const one = () => { for (;;) { let p = ''; const used = new Set<string>(); while (p.length < len) { const c = String(randInt(10)); if (o.unique && used.has(c)) continue; used.add(c); p += c; } if (!o.avoid || !weakPin(p)) return p; } };
    const list = Array.from({ length: k }, one);
    return [out(list.join('\n'), { label: k === 1 ? 'PIN' : 'PINs', mono: true }), stats([['Possible PINs', o.unique ? num([...Array(len)].reduce((a, _, i) => a * (10 - i), 1)) : num(10 ** len)], ['Entropy', `${(o.unique ? Math.log2([...Array(len)].reduce((a, _, i) => a * (10 - i), 1)) : len * Math.log2(10)).toFixed(1)} bits`]])];
  } });

// ---------- redaction & inspection ----------
const luhn = (d: string) => { let s = 0; const x = d.replace(/\D/g, ''); for (let i = 0; i < x.length; i++) { let v = +x[x.length - 1 - i]; if (i % 2) { v *= 2; if (v > 9) v -= 9; } s += v; } return x.length >= 13 && s % 10 === 0; };
const ibanOk = (s: string) => { const t = s.replace(/\s+/g, '').toUpperCase(); if (t.length < 15 || t.length > 34) return false; const r = (t.slice(4) + t.slice(0, 4)).replace(/[A-Z]/g, (c) => String(c.charCodeAt(0) - 55)); let m = 0; for (const c of r) m = (m * 10 + +c) % 97; return m === 1; };
export const REDACT: { k: string; label: string; re: RegExp; ok?: (s: string) => boolean }[] = [
  { k: 'url', label: 'URL', re: /\bhttps?:\/\/[^\s<>"')\]]+/g },
  { k: 'email', label: 'EMAIL', re: /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}/g },
  { k: 'card', label: 'CARD', re: /\b\d(?:[ -]?\d){12,18}\b/g, ok: luhn },
  { k: 'iban', label: 'IBAN', re: /\b[A-Z]{2}\d{2}(?: ?[A-Z0-9]{4}){2,7}(?: ?[A-Z0-9]{1,4})?\b/g, ok: ibanOk },
  { k: 'ssn', label: 'SSN', re: /\b\d{3}-\d{2}-\d{4}\b/g },
  { k: 'ip', label: 'IP', re: /\b(?:(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)\.){3}(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)\b|\b(?:[0-9a-fA-F]{1,4}:){7}[0-9a-fA-F]{1,4}\b/g },
  { k: 'date', label: 'DATE', re: /\b\d{4}-\d{2}-\d{2}\b|\b\d{1,2}[/.]\d{1,2}[/.](?:\d{4}|\d{2})\b/g },
  { k: 'phone', label: 'PHONE', re: /(?:\+\d{1,3}[ .-]?)?(?:\(\d{1,4}\)[ .-]?)?\d{2,4}(?:[ .-]\d{2,4}){1,3}\b/g, ok: (s) => s.replace(/\D/g, '').length >= 7 && s.replace(/\D/g, '').length <= 15 && !/^\d{4}[-/.]\d{1,2}[-/.]\d{1,2}$|^\d{1,2}[-/.]\d{1,2}[-/.]\d{2,4}$/.test(s) },
];
export function redact(s: string, o: Record<string, any>) {
  type Span = { a: number; b: number; label: string };
  const spans: Span[] = []; const counts = new Map<string, number>();
  const take = (a: number, b: number, label: string) => { if (spans.some((x) => a < x.b && b > x.a)) return; spans.push({ a, b, label }); counts.set(label, (counts.get(label) ?? 0) + 1); };
  const words = String(o.words ?? '').split(/[\n,]+/).map((w) => w.trim()).filter(Boolean);
  if (words.length) { const re = new RegExp(`(?:^|\\b)(?:${words.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})(?:\\b|$)`, 'gi'); for (const m of s.matchAll(re)) if (m[0]) take(m.index!, m.index! + m[0].length, 'NAME'); }
  if (String(o.pattern ?? '').trim()) { let re: RegExp; try { re = new RegExp(o.pattern, 'g'); } catch (e: any) { return fail(`Your pattern isn’t valid: ${e.message}`); } for (const m of s.matchAll(re)) if (m[0]) take(m.index!, m.index! + m[0].length, 'CUSTOM'); }
  for (const p of REDACT) { if (!o[p.k]) continue; for (const m of s.matchAll(p.re)) if (!p.ok || p.ok(m[0])) take(m.index!, m.index! + m[0].length, p.label); }
  spans.sort((x, y) => x.a - y.a);
  const mask = (t: string, label: string) => {
    switch (o.style) {
      case 'block': return [...t].map((c) => (/\s/.test(c) ? c : '█')).join('');
      case 'redacted': return '[REDACTED]';
      case 'partial': { if (label === 'EMAIL') { const [u, d] = t.split('@'); return `${u[0]}${'•'.repeat(Math.max(1, u.length - 1))}@${d}`; } const keep = 4; let seen = 0; const chars = [...t]; for (let i = chars.length - 1; i >= 0; i--) { if (/[A-Za-z0-9]/.test(chars[i])) { if (seen >= keep) chars[i] = '•'; seen++; } } return chars.join(''); }
      default: return `[${label}]`;
    }
  };
  let res = '', i = 0; for (const x of spans) { res += s.slice(i, x.a) + mask(s.slice(x.a, x.b), x.label); i = x.b; } res += s.slice(i);
  return { text: res, counts, spans: spans.length };
}
const redactor = T({ id: 'text-redactor', name: 'Text Redactor', desc: 'Hide emails, phone numbers, card numbers, IBANs, IPs, URLs, dates and names before you share text', icon: I.eraser, group: 'Redact & inspect', keywords: 'redact text anonymize mask pii email phone credit card gdpr',
  rows: 8, label: 'Text to redact', sample: 'Hi, I’m Jane Doe (jane.doe@example.com, +1 415-555-0134).\nCard: 4111 1111 1111 1111, IBAN GB82 WEST 1234 5698 7654 32.\nServer 192.168.10.24 — see https://intranet.example.com/ticket?id=77 by 2025-03-14.',
  fields: [fSel('style', 'Replace with', [['label', '[EMAIL], [PHONE] …'], ['block', '█████ (same length)'], ['redacted', '[REDACTED]'], ['partial', 'Partial (keep last 4)']]), ...REDACT.map((p) => fChk(p.k, { url: 'Links', email: 'Email addresses', card: 'Card numbers', iban: 'IBANs', ssn: 'US Social Security numbers', ip: 'IP addresses', date: 'Dates', phone: 'Phone numbers' }[p.k]!, p.k !== 'date')), fArea('words', 'Also hide these names or words (comma or one per line)', 'Jane Doe'), fText('pattern', 'And this regular expression (optional)', '', { placeholder: 'e.g. ACC-\\d{6}' })],
  fn: (s, o) => {
    const r = redact(s, o);
    return [out(r.text, { label: 'Redacted text' }), stats([['Items hidden', r.spans]]), ...(r.counts.size ? [table(['Kind', 'Found'], [...r.counts].map(([k, v]) => [k, v]))] : [note('Nothing to hide was found', 'ok')]), note('Check the result before you share it — automatic redaction can miss things written in unusual ways.')];
  } });

type Hit = { type: string; value: string; risk: 'secret' | 'info'; line: number; detail?: string };
export const TOKENS: { type: string; re: RegExp; risk: 'secret' | 'info'; detail?: string }[] = [
  { type: 'Private key (PEM)', re: /-----BEGIN (?:RSA |EC |DSA |OPENSSH |ENCRYPTED )?PRIVATE KEY-----[\s\S]*?-----END (?:RSA |EC |DSA |OPENSSH |ENCRYPTED )?PRIVATE KEY-----/g, risk: 'secret' },
  { type: 'JSON Web Token', re: /\beyJ[A-Za-z0-9_-]+\.eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]*/g, risk: 'secret' },
  { type: 'Anthropic API key', re: /\bsk-ant-[A-Za-z0-9_-]{20,}/g, risk: 'secret' },
  { type: 'OpenAI API key', re: /\bsk-(?:proj-|svcacct-)?[A-Za-z0-9_-]{20,}/g, risk: 'secret' },
  { type: 'GitHub token', re: /\b(?:gh[pousr]_[A-Za-z0-9]{36,255}|github_pat_[A-Za-z0-9_]{60,255})\b/g, risk: 'secret' },
  { type: 'GitLab token', re: /\bglpat-[A-Za-z0-9_-]{20,}/g, risk: 'secret' },
  { type: 'AWS access key ID', re: /\b(?:AKIA|ASIA|AGPA|AIDA|AROA)[A-Z0-9]{16}\b/g, risk: 'secret', detail: 'Pairs with a secret access key — check for one nearby' },
  { type: 'Stripe key', re: /\b(?:sk|rk|pk)_(?:live|test)_[A-Za-z0-9]{16,}/g, risk: 'secret' },
  { type: 'Slack token', re: /\bxox[abposr]-[A-Za-z0-9-]{10,}/g, risk: 'secret' },
  { type: 'Slack webhook', re: /https:\/\/hooks\.slack\.com\/services\/[A-Za-z0-9/]+/g, risk: 'secret' },
  { type: 'Google API key', re: /\bAIza[0-9A-Za-z_-]{35}\b/g, risk: 'secret' },
  { type: 'Hugging Face token', re: /\bhf_[A-Za-z0-9]{30,}\b/g, risk: 'secret' },
  { type: 'npm token', re: /\bnpm_[A-Za-z0-9]{36}\b/g, risk: 'secret' },
  { type: 'SendGrid key', re: /\bSG\.[A-Za-z0-9_-]{22}\.[A-Za-z0-9_-]{43}\b/g, risk: 'secret' },
  { type: 'Twilio key', re: /\bSK[0-9a-f]{32}\b/g, risk: 'secret' },
  { type: 'Discord bot token', re: /\b[MN][A-Za-z\d]{23,25}\.[\w-]{6}\.[\w-]{27,38}\b/g, risk: 'secret' },
  { type: 'bcrypt hash', re: /\$2[abxy]?\$\d{2}\$[./A-Za-z0-9]{53}/g, risk: 'info', detail: 'A password hash — safe to store, but don’t publish it' },
  { type: 'Argon2 hash', re: /\$argon2(?:id|i|d)\$v=\d+\$m=\d+,t=\d+,p=\d+\$[A-Za-z0-9+/]+\$[A-Za-z0-9+/]+/g, risk: 'info' },
  { type: 'SSH public key', re: /\b(?:ssh-(?:ed25519|rsa|dss)|ecdsa-sha2-nistp\d+) AAAA[0-9A-Za-z+/]+={0,2}/g, risk: 'info', detail: 'Public — fine to share' },
  { type: 'UUID', re: /\b[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\b/gi, risk: 'info' },
];
export const shannon = (s: string) => { const m = new Map<string, number>(); for (const c of s) m.set(c, (m.get(c) ?? 0) + 1); let e = 0; for (const v of m.values()) { const p = v / s.length; e -= p * Math.log2(p); } return e; };
const maskTok = (v: string) => (v.length <= 12 ? v.slice(0, 2) + '…' : `${v.slice(0, 6)}…${v.slice(-4)}`);
function describeLoose(t: string): [string, string][] {
  const rows: [string, string][] = [['Length', `${t.length} characters`], ['Entropy', `${shannon(t).toFixed(2)} bits per character · about ${Math.round(shannon(t) * t.length)} bits in all`]];
  const enc = /^[0-9a-f]+$/i.test(t) ? `Hex (${t.length / 2} bytes)` : /^[A-Z2-7]+=*$/.test(t) ? 'Base32' : /^[1-9A-HJ-NP-Za-km-z]+$/.test(t) ? 'Base58 or alphanumeric' : /^[A-Za-z0-9+/]+={0,2}$/.test(t) && t.length % 4 === 0 ? `Base64 (${Math.floor((t.length * 3) / 4) - (t.match(/=+$/)?.[0].length ?? 0)} bytes)` : /^[A-Za-z0-9_-]+$/.test(t) ? 'Base64URL or URL-safe characters' : 'Mixed characters';
  rows.push(['Looks like', enc]);
  if (/^[0-9a-f]+$/i.test(t)) { const g = { 32: 'an MD5 hash or 128-bit key', 40: 'a SHA-1 hash', 56: 'a SHA-224 hash', 64: 'a SHA-256 hash or 256-bit key', 96: 'a SHA-384 hash', 128: 'a SHA-512 hash or 512-bit key' }[t.length]; if (g) rows.push(['Could be', g]); }
  return rows;
}
const tokenInspector = T({ id: 'token-inspector', name: 'Token Inspector', desc: 'Find and identify API keys, tokens, JWTs, private keys and hashes in text — and how risky each is to share', icon: I.scanEye, group: 'Redact & inspect', keywords: 'token inspector secret scanner api key leak detect jwt github aws',
  rows: 8, mono: true, label: 'Token, key or any text (a config file, a log, a message)',
  sample: '# .env\nGITHUB_TOKEN=ghp_1A2b3C4d5E6f7G8h9I0jKlMnOpQrStUvWxYz\nAWS_ACCESS_KEY_ID=AKIAIOSFODNN7EXAMPLE\nSESSION=eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIiwiZXhwIjoxNzAwMDAwMDAwfQ.sig\nREQUEST_ID=0b6c58d6-4b3e-4ad9-9a5e-1f2f3a4b5c6d',
  fn: (s) => {
    const hits: Hit[] = []; const lineOf = (i: number) => s.slice(0, i).split('\n').length; const used: [number, number][] = [];
    for (const t of TOKENS) for (const m of s.matchAll(t.re)) { const a = m.index!, b = a + m[0].length; if (used.some(([x, y]) => a < y && b > x)) continue; used.push([a, b]);
      let detail = t.detail;
      if (t.type === 'JSON Web Token') { try { const [hd, pl] = m[0].split('.').slice(0, 2).map((p) => JSON.parse(td.decode(unb64(p)))); const exp = typeof pl.exp === 'number' ? new Date(pl.exp * 1000) : null; detail = `alg ${hd.alg ?? '?'}${pl.sub ? ` · sub ${pl.sub}` : ''}${exp ? ` · ${exp < new Date() ? 'expired' : 'expires'} ${exp.toISOString().slice(0, 16).replace('T', ' ')} UTC` : ' · never expires'}`; } catch { detail = 'Couldn’t decode it'; } }
      hits.push({ type: t.type, value: m[0], risk: t.risk, line: lineOf(a), detail }); }
    hits.sort((x, y) => x.line - y.line);
    const secrets = hits.filter((x) => x.risk === 'secret').length;
    const blocks: Block[] = [stats([['Found', hits.length], ['Secrets', secrets]])];
    if (hits.length) blocks.push(table(['Line', 'Type', 'Value', 'Notes'], hits.map((x) => [x.line, x.type, x.risk === 'secret' ? maskTok(x.value) : x.value.length > 60 ? maskTok(x.value) : x.value, x.detail ?? (x.risk === 'secret' ? 'Secret — anyone with it can act as you' : '')])));
    if (secrets) blocks.push(note(`${secrets} secret${secrets === 1 ? '' : 's'} found. If any of them were posted, committed or sent, revoke and replace them — deleting the message isn’t enough.`, 'warn'));
    const t = s.trim();
    if (!hits.length && t && !/\s/.test(t)) blocks.push(table(undefined, describeLoose(t), { label: 'About this value' }), note('Not a known token format. If it’s a secret, treat it like a password.'));
    else if (!hits.length) blocks.push(note('No known tokens or keys found', 'ok'));
    return blocks;
  } });

const fileHash = fileTool(S, { id: 'file-hash-checksum', name: 'File Hash / Checksum', desc: 'SHA-256, SHA-512, MD5, BLAKE3 and more for any file — and check it against the expected checksum', icon: I.fingerprint, group: 'Files', keywords: 'file hash checksum sha256 md5 verify download integrity sha512',
  accept: 'any', multiple: true, label: 'Choose files (any type)',
  fields: [fSel('algo', 'Algorithm', [['SHA-256', 'SHA-256'], ['common', 'Common (MD5, SHA-1, SHA-256, SHA-512)'], ['all', 'All'], ...HASHES.filter((x) => x !== 'SHA-256').map((x) => [x, x] as [string, string])]), fText('expect', 'Expected checksum to compare (optional)', '', { placeholder: 'Paste from the download page' })],
  fn: async (ctx) => {
    const algos = ctx.opts.algo === 'all' ? HASHES : ctx.opts.algo === 'common' ? ['MD5', 'SHA-1', 'SHA-256', 'SHA-512'] : [ctx.opts.algo];
    const rows: (string | number)[][] = []; const all: string[] = [];
    for (const [i, f] of ctx.files.entries()) { ctx.progress(i / ctx.files.length, `Hashing ${f.name}`); const hs = await hashAll(await f.bytes(), algos); for (const [a, v] of hs) { rows.push([f.name, a, v]); all.push(v); } }
    const exp = String(ctx.opts.expect ?? '').trim().toLowerCase().replace(/^[a-z0-9-]+[:=]\s*/, '').replace(/\s.*$/, '');
    const cmp: Block[] = exp ? (all.includes(exp) ? [note(`Match ✓ — ${rows.find((r) => r[2] === exp)![0]} (${rows.find((r) => r[2] === exp)![1]}) is exactly what was expected`, 'ok')] : [note('No match ✗ — the file is different from what was expected (or a different algorithm was used). Don’t open it if it came from the internet.', 'warn')]) : [];
    return [...cmp, table(['File', 'Algorithm', 'Hash'], rows, { name: 'checksums.csv' }), out(rows.filter((r) => r[1] === algos[0]).map((r) => `${r[2]}  ${r[0]}`).join('\n'), { label: `${algos[0]} in sha256sum format`, mono: true, name: `${String(algos[0]).toLowerCase().replace(/-/g, '')}sums.txt` })];
  } });

// ---------- encryption ----------
const ENC_NOTE = `AES-256-GCM with a key made from your password by PBKDF2-SHA256 (${ITERATIONS.toLocaleString('en-US')} rounds). There’s no back door: if you forget the password, the data can’t be recovered.`;
const pwCheck = (pw: string, pw2: string) => { if (!pw) fail('Enter a password'); if (pw !== pw2) fail('The two passwords don’t match'); };
const encFile = fileTool(S, { id: 'encrypt-file', name: 'Encrypt File', desc: 'Lock any file with a password (AES-256). The file name is hidden too. Open it again with Decrypt File', icon: I.protect, group: 'Encryption', keywords: 'encrypt file password aes lock secure protect',
  accept: 'any', action: 'Encrypt', label: 'Choose a file to encrypt',
  fields: [fPw('pw', 'Password'), fPw('pw2', 'Repeat password')],
  fn: async (ctx) => {
    pwCheck(ctx.opts.pw, ctx.opts.pw2); const f = ctx.files[0]; ctx.progress(0.2, 'Encrypting');
    const data = await encryptBytes(packFile(f.name, f.file.type, await f.bytes()), ctx.opts.pw, KIND_FILE);
    const warn = ctx.opts.pw.length < 10 ? [note('That password is short — anyone with the file could guess it. Use 12+ characters, or a passphrase.', 'warn')] : [];
    return [{ t: 'file', output: { name: `${f.name}.idpenc`, mime: 'application/octet-stream', bytes: data }, label: 'Encrypted file' }, stats([['Original', `${num(f.size)} B`], ['Encrypted', `${num(data.length)} B`]]), ...warn, note(ENC_NOTE)];
  } });
const decFile = fileTool(S, { id: 'decrypt-file', name: 'Decrypt File', desc: 'Open a file locked with Encrypt File, using its password', icon: I.unlock, group: 'Encryption', keywords: 'decrypt file password aes unlock open idpenc',
  accept: 'any', action: 'Decrypt', label: 'Choose an encrypted .idpenc file',
  fields: [fPw('pw', 'Password')],
  fn: async (ctx) => {
    ctx.progress(0.2, 'Decrypting'); const r = await decryptBytes(await ctx.files[0].bytes(), ctx.opts.pw);
    if (r.kind === KIND_TEXT) return [out(td.decode(r.plain), { label: 'This held text' })];
    const f = unpackFile(r.plain);
    return [{ t: 'file', output: { name: f.name, mime: f.type, bytes: f.bytes }, label: 'Decrypted file' }, stats([['Name', f.name], ['Size', `${num(f.bytes.length)} B`]])];
  } });
const encText = T({ id: 'encrypt-text', name: 'Encrypt Text', desc: 'Turn a message into password-protected text you can paste anywhere. Decrypt it with Decrypt Text', icon: I.protect, group: 'Encryption', keywords: 'encrypt text message password aes secret note',
  rows: 6, label: 'Message to encrypt', action: 'Encrypt',
  fields: [fPw('pw', 'Password'), fPw('pw2', 'Repeat password')],
  fn: async (s, o) => {
    if (!s) fail('Type the message to encrypt'); pwCheck(o.pw, o.pw2);
    const a = armor(await encryptBytes(te.encode(s), o.pw, KIND_TEXT));
    return [out(a, { label: 'Encrypted text', mono: true, name: 'message.txt' }), note(ENC_NOTE)];
  } });
const decText = T({ id: 'decrypt-text', name: 'Decrypt Text', desc: 'Read a message made with Encrypt Text, using its password', icon: I.unlock, group: 'Encryption', keywords: 'decrypt text message password aes',
  rows: 6, mono: true, label: 'Encrypted text', action: 'Decrypt',
  fields: [fPw('pw', 'Password')],
  fn: async (s, o) => {
    if (!s.trim()) fail('Paste the encrypted text'); const r = await decryptBytes(dearmor(s), o.pw);
    if (r.kind !== KIND_TEXT) return [note('This holds a file, not text — use Decrypt File for it', 'warn')];
    return [out(td.decode(r.plain), { label: 'Message' })];
  } });

// ---------- 2FA ----------
const totp: WidgetTool = {
  kind: 'widget', section: S, group: 'Passwords', id: '2fa-code-generator-totp', name: '2FA Code Generator (TOTP)', icon: I.shield,
  desc: 'Six-digit sign-in codes from a 2FA secret or otpauth:// link — like an authenticator app, offline. Or make a new secret and QR code', keywords: '2fa totp authenticator code google authenticator otp mfa two factor',
  mount(host) {
    const secret = h('input', { class: 'input mono', id: 'totp-secret', placeholder: 'JBSWY3DPEHPK3PXP or otpauth://totp/…', autocomplete: 'off', spellcheck: false, autocapitalize: 'off', 'aria-label': 'Secret key or otpauth link' }) as HTMLInputElement;
    const sel = (id: string, label: string, opts: [string, string][], def: string) => h('label', { class: 'field tight' }, h('span', { class: 'field-label' }, label), h('select', { class: 'input', id }, ...opts.map(([v, l]) => h('option', { value: v, selected: v === def }, l)))) ;
    const digits = sel('totp-digits', 'Digits', [['6', '6'], ['7', '7'], ['8', '8']], '6'), period = sel('totp-period', 'Every', [['30', '30 s'], ['60', '60 s']], '30'), algo = sel('totp-algo', 'Algorithm', [['SHA-1', 'SHA-1 (usual)'], ['SHA-256', 'SHA-256'], ['SHA-512', 'SHA-512']], 'SHA-1');
    const at = h('input', { class: 'input mono', id: 'totp-at', placeholder: 'Now', inputmode: 'numeric', 'aria-label': 'At Unix time (optional)' }) as HTMLInputElement;
    const code = h('div', { class: 'big-num', id: 'totp-code', 'aria-live': 'polite' }, '— — —'), next = h('div', { class: 'muted small mono', id: 'totp-next' }), left = h('div', { class: 'muted small', id: 'totp-left' });
    const bar = h('div', { class: 'totp-bar' }, h('span', { id: 'totp-fill' })); const err = h('div', { id: 'totp-err', class: 'small', role: 'alert' });
    const issuer = h('input', { class: 'input', id: 'totp-issuer', placeholder: 'Issuer (e.g. MyApp)', 'aria-label': 'Issuer' }) as HTMLInputElement;
    const account = h('input', { class: 'input', id: 'totp-account', placeholder: 'Account (e.g. you@example.com)', 'aria-label': 'Account' }) as HTMLInputElement;
    const qr = h('div', { id: 'totp-qr', class: 'totp-qr' }); const uri = h('div', { id: 'totp-uri', class: 'mono small muted break' });
    const val = (el: HTMLElement) => (el.querySelector('select') as HTMLSelectElement).value;
    let key: Uint8Array | null = null; let timer = 0; let last = '';
    const read = () => {
      err.textContent = ''; key = null; const raw = secret.value.trim(); if (!raw) { code.textContent = '— — —'; next.textContent = ''; return; }
      try {
        const p = parseOtpauth(raw);
        if (/^otpauth:/i.test(raw)) { (digits.querySelector('select') as HTMLSelectElement).value = String(p.digits ?? 6); (period.querySelector('select') as HTMLSelectElement).value = String(p.period ?? 30); (algo.querySelector('select') as HTMLSelectElement).value = p.algo ?? 'SHA-1'; issuer.value = p.issuer ?? ''; account.value = p.account ?? ''; }
        key = base32Decode(p.secret ?? ''); if (key.length < 10) err.textContent = 'That secret is shorter than usual (under 80 bits) — check it was copied in full.';
      } catch (e: any) { err.textContent = e.message; code.textContent = '— — —'; }
    };
    const tick = async () => {
      const per = Number(val(period)); const now = at.value.trim() ? Number(at.value) : Date.now() / 1000;
      const remain = per - (Math.floor(now) % per); left.textContent = `Changes in ${remain} s`; (bar.firstChild as HTMLElement).style.width = `${(remain / per) * 100}%`;
      if (!key) return; const n = Math.floor(now / per), d = Number(val(digits)), a = val(algo);
      const [c, c2] = await Promise.all([hotp(key, n, d, a), hotp(key, n + 1, d, a)]);
      const fmt = (x: string) => (x.length === 6 ? `${x.slice(0, 3)} ${x.slice(3)}` : x.length === 8 ? `${x.slice(0, 4)} ${x.slice(4)}` : x);
      if (fmt(c) !== last) { code.textContent = fmt(c); last = fmt(c); } next.textContent = `Next: ${fmt(c2)}`;
    };
    const showQr = async () => {
      const raw = secret.value.trim(); if (!key || !raw) { qr.replaceChildren(); uri.textContent = ''; return; }
      const o: Otp = { secret: base32Encode(key), digits: Number(val(digits)), period: Number(val(period)), algo: val(algo), issuer: issuer.value.trim(), account: account.value.trim() || 'account' };
      const u = otpauthUri(o); uri.textContent = u;
      const url = URL.createObjectURL(new Blob([qrSvg(await qrMatrix(u), 220, 4, '#000', '#fff')], { type: 'image/svg+xml' }));
      qr.replaceChildren(h('img', { src: url, alt: 'QR code to add this account to an authenticator app', width: 220, height: 220 }));
    };
    const update = () => { read(); last = ''; void tick(); void showQr(); };
    secret.addEventListener('input', update); at.addEventListener('input', () => { last = ''; void tick(); });
    for (const el of [digits, period, algo]) el.addEventListener('change', () => { last = ''; void tick(); void showQr(); });
    issuer.addEventListener('input', () => void showQr()); account.addEventListener('input', () => void showQr());
    const gen = h('button', { class: 'btn secondary', id: 'totp-new', onclick: () => { secret.value = base32Encode(randBytes(20)); update(); } }, 'New secret');
    host.append(
      h('section', { class: 'card' }, h('label', { class: 'field' }, h('span', { class: 'field-label' }, 'Secret key or otpauth:// link'), secret), err, h('div', { class: 'row wrap' }, digits, period, algo), h('div', { class: 'row' }, gen)),
      h('section', { class: 'card center' }, code, bar, left, next),
      h('section', { class: 'card' }, h('h3', { class: 'card-title' }, 'Add to an authenticator app'), h('div', { class: 'row wrap' }, issuer, account), qr, uri,
        h('label', { class: 'field' }, h('span', { class: 'field-label' }, 'Show the code at a Unix time (for testing; blank = now)'), at)),
      h('p', { class: 'muted small' }, 'The secret stays on this device and isn’t saved — close the tool and it’s gone.'));
    timer = window.setInterval(() => void tick(), 1000); void tick();
    return () => clearInterval(timer);
  },
};

// ---------- keys ----------
const subtle = () => { if (!crypto?.subtle) fail('This device doesn’t offer secure key generation'); return crypto.subtle; };
const sha256 = async (b: Uint8Array) => new Uint8Array(await crypto.subtle.digest('SHA-256', b.slice().buffer as ArrayBuffer));
const colonHex = (b: Uint8Array) => hex(b).replace(/(..)(?!$)/g, '$1:');
const fromB64url = (s: string) => unb64(s);
async function rsaPair(bits: number, hash = 'SHA-256') {
  const k = await subtle().generateKey({ name: 'RSASSA-PKCS1-v1_5', modulusLength: bits, publicExponent: new Uint8Array([1, 0, 1]), hash }, true, ['sign', 'verify']) as CryptoKeyPair;
  return { k, spki: new Uint8Array(await crypto.subtle.exportKey('spki', k.publicKey)), pkcs8: new Uint8Array(await crypto.subtle.exportKey('pkcs8', k.privateKey)), jwk: await crypto.subtle.exportKey('jwk', k.privateKey) };
}
async function ecPair(curve: 'P-256' | 'P-384' | 'P-521', name: 'ECDSA' | 'ECDH') {
  const k = await subtle().generateKey({ name, namedCurve: curve }, true, name === 'ECDSA' ? ['sign', 'verify'] : ['deriveBits']) as CryptoKeyPair;
  return { spki: new Uint8Array(await crypto.subtle.exportKey('spki', k.publicKey)), pkcs8: new Uint8Array(await crypto.subtle.exportKey('pkcs8', k.privateKey)), jwk: await crypto.subtle.exportKey('jwk', k.privateKey) };
}
async function curve25519(kind: 'ed' | 'x') {
  const lib = kind === 'ed' ? (await import('@noble/curves/ed25519.js')).ed25519 : (await import('@noble/curves/ed25519.js')).x25519;
  const priv = lib.utils.randomSecretKey(); const pub = lib.getPublicKey(priv);
  const d = curve25519Der(kind, pub, priv);
  return { ...d, priv, pub, jwk: { kty: 'OKP', crv: kind === 'ed' ? 'Ed25519' : 'X25519', d: b64url(priv), x: b64url(pub) } as JsonWebKey };
}
const pubJwk = (j: JsonWebKey) => { const { d, p, q, dp, dq, qi, key_ops, ext, ...pub } = j as any; void d; void p; void q; void dp; void dq; void qi; void key_ops; void ext; return pub; };
const keyPair = formTool(S, { id: 'key-pair-generator', name: 'Key Pair Generator', desc: 'Public/private key pairs — Ed25519, X25519, ECDSA, ECDH or RSA — as PEM and JWK', icon: I.key, group: 'Keys', keywords: 'key pair generator public private ed25519 x25519 ecdsa ecdh rsa pem jwk',
  action: 'Generate',
  fields: [fSel('alg', 'Algorithm', [['ed25519', 'Ed25519 (signing, recommended)'], ['x25519', 'X25519 (key exchange)'], ['p256', 'ECDSA P-256 (ES256)'], ['p384', 'ECDSA P-384 (ES384)'], ['p521', 'ECDSA P-521 (ES512)'], ['ecdh256', 'ECDH P-256 (key exchange)'], ['rsa2048', 'RSA 2048'], ['rsa3072', 'RSA 3072'], ['rsa4096', 'RSA 4096 (slow)']])],
  fn: async (o, ctx) => {
    ctx.progress(0.1, 'Generating');
    const a = String(o.alg); let r: { spki: Uint8Array; pkcs8: Uint8Array; jwk: JsonWebKey };
    if (a === 'ed25519' || a === 'x25519') r = await curve25519(a === 'ed25519' ? 'ed' : 'x');
    else if (a.startsWith('rsa')) r = await rsaPair(Number(a.slice(3)));
    else if (a === 'ecdh256') r = await ecPair('P-256', 'ECDH');
    else r = await ecPair(a === 'p256' ? 'P-256' : a === 'p384' ? 'P-384' : 'P-521', 'ECDSA');
    const fp = await sha256(r.spki); const name = a.startsWith('rsa') ? 'rsa' : a;
    return [out(pem('PRIVATE KEY', r.pkcs8), { label: 'Private key (PKCS#8 PEM) — keep secret', mono: true, name: `${name}-private.pem`, mime: 'application/x-pem-file' }),
      out(pem('PUBLIC KEY', r.spki), { label: 'Public key (SPKI PEM) — share this', mono: true, name: `${name}-public.pem`, mime: 'application/x-pem-file' }),
      out(JSON.stringify(pubJwk(r.jwk), null, 2), { label: 'Public JWK', mono: true, name: `${name}-public.jwk.json` }),
      out(JSON.stringify({ ...r.jwk, key_ops: undefined, ext: undefined }, null, 2), { label: 'Private JWK — keep secret', mono: true, name: `${name}-private.jwk.json` }),
      table(undefined, [['Algorithm', a], ['Public key fingerprint (SHA-256)', colonHex(fp)], ['Fingerprint (Base64)', b64(fp)]]), note('Made on this device. Store the private key somewhere safe — anyone with it can sign or decrypt as you.')];
  } });

const sshKey = formTool(S, { id: 'ssh-key-generator', name: 'SSH Key Generator', desc: 'New SSH keys in OpenSSH format (id_ed25519 / id_rsa), with the public key line and fingerprint', icon: I.terminal, group: 'Keys', keywords: 'ssh key generator ssh-keygen ed25519 rsa ecdsa openssh id_rsa authorized_keys',
  action: 'Generate',
  fields: [fSel('type', 'Type', [['ed25519', 'Ed25519 (recommended)'], ['ecdsa256', 'ECDSA P-256'], ['ecdsa384', 'ECDSA P-384'], ['ecdsa521', 'ECDSA P-521'], ['rsa3072', 'RSA 3072'], ['rsa4096', 'RSA 4096 (slow)']]), fText('comment', 'Comment', 'me@my-laptop')],
  fn: async (o, ctx) => {
    ctx.progress(0.1, 'Generating'); const t = String(o.type); const comment = String(o.comment ?? '').replace(/[\r\n]+/g, ' ').trim();
    let k; let file: string;
    if (t === 'ed25519') { const c = await curve25519('ed'); k = sshEd25519(c.pub, c.priv); file = 'id_ed25519'; }
    else if (t.startsWith('ecdsa')) { const bits = t.slice(5) as '256' | '384' | '521'; const r = await ecPair(`P-${bits}`, 'ECDSA'); k = sshEcdsa(`nistp${bits}`, fromB64url(r.jwk.x!), fromB64url(r.jwk.y!), fromB64url(r.jwk.d!)); file = 'id_ecdsa'; }
    else { const r = await rsaPair(Number(t.slice(3))); const j = r.jwk as any; k = sshRsa({ n: fromB64url(j.n), e: fromB64url(j.e), d: fromB64url(j.d), p: fromB64url(j.p), q: fromB64url(j.q), qi: fromB64url(j.qi) }); file = 'id_rsa'; }
    const pub = opensshPublic(k, comment); const fp = await sshFingerprint(k.pubBlob);
    return [out(pub, { label: `Public key (${file}.pub) — add to authorized_keys or GitHub`, mono: true, rows: 3, name: `${file}.pub` }),
      out(opensshPrivate(k, comment), { label: `Private key (${file}) — keep secret`, mono: true, name: file, mime: 'application/octet-stream' }),
      table(undefined, [['Type', k.type], ['Fingerprint', fp], ['Comment', comment || '—']]),
      note(`Save the private key as ~/.ssh/${file}, then run: chmod 600 ~/.ssh/${file}. It has no passphrase — add one with: ssh-keygen -p -f ~/.ssh/${file}`)];
  } });

const rsaKey = formTool(S, { id: 'rsa-key-generator', name: 'RSA Key Generator', desc: 'RSA key pairs (2048–4096 bit) in PKCS#8 or PKCS#1 PEM, plus JWK and the modulus details', icon: I.key, group: 'Keys', keywords: 'rsa key generator 2048 4096 pem pkcs1 pkcs8 openssl private public',
  action: 'Generate',
  fields: [fSel('bits', 'Key size', [['2048', '2048 bits'], ['3072', '3072 bits'], ['4096', '4096 bits (slow)']]), fSeg('format', 'PEM format', [['pkcs8', 'PKCS#8 (BEGIN PRIVATE KEY)'], ['pkcs1', 'PKCS#1 (BEGIN RSA PRIVATE KEY)']])],
  fn: async (o, ctx) => {
    ctx.progress(0.1, 'Generating — this can take a few seconds'); const bits = Number(o.bits); const r = await rsaPair(bits);
    const p1 = o.format === 'pkcs1'; const j = r.jwk as any;
    return [out(p1 ? pem('RSA PRIVATE KEY', pkcs8ToPkcs1(r.pkcs8)) : pem('PRIVATE KEY', r.pkcs8), { label: 'Private key — keep secret', mono: true, name: `rsa-${bits}-private.pem`, mime: 'application/x-pem-file' }),
      out(p1 ? pem('RSA PUBLIC KEY', spkiToPkcs1(r.spki)) : pem('PUBLIC KEY', r.spki), { label: 'Public key', mono: true, name: `rsa-${bits}-public.pem`, mime: 'application/x-pem-file' }),
      out(JSON.stringify(pubJwk(r.jwk), null, 2), { label: 'Public JWK', mono: true }),
      table(undefined, [['Size', `${bits} bits`], ['Public exponent', String(parseInt(hex(fromB64url(j.e)), 16))], ['Modulus (hex, first 32 digits)', `${hex(fromB64url(j.n)).slice(0, 32)}…`], ['Fingerprint (SHA-256 of SPKI)', colonHex(await sha256(r.spki))]]),
      note('Use 3072 bits or more for keys that must stay safe past 2030. For new systems, Ed25519 keys are smaller and faster.')];
  } });

// ---------- photo metadata ----------
const fmtVal = (v: unknown): string => {
  if (v instanceof Date) { if (isNaN(+v)) return String(v); const p = (n: number) => String(n).padStart(2, '0'); return `${v.getFullYear()}-${p(v.getMonth() + 1)}-${p(v.getDate())} ${p(v.getHours())}:${p(v.getMinutes())}:${p(v.getSeconds())}`; }
  if (v instanceof Uint8Array || v instanceof ArrayBuffer) return `${(v as any).byteLength} bytes of data`;
  if (Array.isArray(v)) return v.length > 12 ? `${v.length} values` : v.map(fmtVal).join(', ');
  if (v && typeof v === 'object') return Object.entries(v).slice(0, 8).map(([k, x]) => `${k}: ${fmtVal(x)}`).join('; ');
  if (typeof v === 'number') return Number.isInteger(v) ? String(v) : String(Number(v.toFixed(6)));
  return String(v);
};
const PNG_TECH = new Set(['ImageWidth', 'ImageHeight', 'BitDepth', 'ColorType', 'Compression', 'Filter', 'Interlace']);
const SEG_NAMES: Record<string, string> = { ifd0: 'Image (IFD0)', exif: 'Camera & exposure (EXIF)', gps: 'Location (GPS)', ifd1: 'Thumbnail', interop: 'Interoperability', iptc: 'IPTC (captions, credits)', xmp: 'XMP', icc: 'Colour profile (ICC)', jfif: 'JFIF', ihdr: 'PNG header and text', makerNote: 'Maker notes' };
export const exifViewer = fileTool(S, { id: 'exif-viewer', name: 'EXIF Viewer', desc: 'See the hidden data in photos: camera, settings, date, GPS location, editing software and more', icon: I.eye, group: 'Photo metadata', keywords: 'exif viewer metadata photo gps location camera jpeg heic iptc xmp',
  accept: 'image', label: 'Choose a photo (JPEG, HEIC, PNG, WebP, TIFF)',
  fn: async (ctx) => {
    const f = ctx.files[0]; const file = await f.bytes(); const exifr = (await import('exifr')).default;
    // exifr doesn't read WebP, so hand it the EXIF chunk (plain TIFF) and read XMP ourselves.
    const wp = sniffImage(file) === 'webp' ? webpChunks(file) : null; const buf = wp ? wp.exif : file;
    let segs: Record<string, any> | undefined;
    if (buf) try { segs = await exifr.parse(buf, { tiff: true, exif: true, gps: true, ifd1: true, interop: true, iptc: true, xmp: true, icc: true, jfif: true, ihdr: true, mergeOutput: false, translateValues: true, reviveValues: true, sanitize: true, multiSegment: true } as any); }
    catch { segs = undefined; }
    const blocks: Block[] = [];
    const flat: Record<string, any> = Object.assign({}, ...Object.values(segs ?? {}).filter((x) => x && typeof x === 'object'));
    if (wp?.xmp) { segs ??= {}; segs.xmp = Object.fromEntries(xmpFields(wp.xmp)); }
    const gps = buf ? await exifr.gps(buf).catch(() => undefined) : undefined;
    const count = Object.entries(segs ?? {}).reduce((a, [k, x]) => a + (k === 'jfif' || !x || typeof x !== 'object' ? 0 : Object.keys(x).filter((n) => !(k === 'ihdr' && PNG_TECH.has(n))).length), 0);
    if (!count) return [note('No personal metadata found — this image is already clean.', 'ok'), stats([['File', f.name], ['Size', `${num(f.size)} B`]])];
    blocks.push(stats([['Camera', [flat.Make, flat.Model].filter(Boolean).join(' ') || '—'], ['Taken', flat.DateTimeOriginal ? fmtVal(flat.DateTimeOriginal) : flat.CreateDate ? fmtVal(flat.CreateDate) : '—'], ['Location', gps && Number.isFinite(gps.latitude) ? `${gps.latitude.toFixed(6)}, ${gps.longitude.toFixed(6)}` : 'None'], ['Fields', count]]));
    if (gps && Number.isFinite(gps.latitude)) blocks.push(note(`This photo shows where it was taken (${gps.latitude.toFixed(5)}, ${gps.longitude.toFixed(5)}). Remove it with EXIF Remover before sharing.`, 'warn'));
    const people = [...new Set(Object.entries(flat).filter(([k, v]) => /artist|author|creator|owner|copyright|by-?line/i.test(k) && v && typeof v !== 'object').map(([, v]) => fmtVal(v)))];
    if (people.length) blocks.push(note(`Names in this file: ${people.join(', ')}`, 'warn'));
    for (const [seg, data] of Object.entries(segs ?? {})) {
      if (!data || typeof data !== 'object' || !Object.keys(data).length) continue;
      blocks.push(table(['Field', 'Value'], Object.entries(data).map(([k, v]) => [k, fmtVal(v)]), { label: SEG_NAMES[seg] ?? seg }));
    }
    const thumb = buf ? await exifr.thumbnail(buf).catch(() => undefined) : undefined;
    if (thumb && thumb.length) blocks.push({ t: 'image', blob: new Blob([thumb.slice().buffer as ArrayBuffer], { type: 'image/jpeg' }), name: 'embedded-thumbnail.jpg', label: 'Embedded thumbnail (it can show the photo before it was cropped)' });
    return blocks;
  } });

export const exifRemover = fileTool(S, { id: 'exif-remover', name: 'EXIF Remover', desc: 'Strip location, camera and personal data from photos without re-compressing them (JPEG, PNG, WebP)', icon: I.eraser, group: 'Photo metadata', keywords: 'exif remover strip metadata gps location photo privacy clean jpeg png webp',
  accept: 'image', multiple: true, label: 'Choose photos',
  fields: [fChk('orient', 'Keep rotation (orientation)', true), fChk('icc', 'Keep colour profile', true)],
  fn: async (ctx) => {
    const blocks: Block[] = []; const rows: (string | number)[][] = [];
    for (const f of ctx.files) {
      const b = await f.bytes(); const kind = sniffImage(b); let r;
      if (kind === 'jpeg') r = stripJpeg(b, ctx.opts.icc, ctx.opts.orient);
      else if (kind === 'png') r = stripPng(b, ctx.opts.icc);
      else if (kind === 'webp') r = stripWebp(b, ctx.opts.icc);
      else {
        // Other formats (HEIC, GIF, BMP…): redraw the pixels, which drops everything else.
        const bmp = await createImageBitmap(f.file).catch(() => fail(`Couldn’t open ${f.name}`)); const c = document.createElement('canvas'); c.width = bmp.width; c.height = bmp.height; c.getContext('2d')!.drawImage(bmp, 0, 0);
        const blob = await new Promise<Blob | null>((res) => c.toBlob(res, 'image/jpeg', 0.95)); if (!blob) fail(`Couldn’t convert ${f.name}`);
        r = { bytes: new Uint8Array(await blob!.arrayBuffer()), removed: ['All metadata (re-saved as JPEG)'], kept: [], format: 'JPEG (converted)' };
      }
      const name = kind === 'other' ? f.name.replace(/\.\w+$/, '') + '-clean.jpg' : f.name.replace(/(\.\w+)$/, '-clean$1');
      blocks.push({ t: 'file', output: { name: name === f.name ? `${f.name}-clean` : name, mime: kind === 'png' ? 'image/png' : kind === 'webp' ? 'image/webp' : 'image/jpeg', bytes: r.bytes }, label: f.name });
      rows.push([f.name, r.format, r.removed.length ? r.removed.join('; ') : 'Nothing to remove', `${num(b.length)} → ${num(r.bytes.length)} B`]);
    }
    return [table(['File', 'Format', 'Removed', 'Size'], rows), ...blocks, note('JPEG, PNG and WebP pixels are copied exactly — the image quality doesn’t change.')];
  } });

export const PRIVACY_TOOLS: (LiveTool | WidgetTool)[] = [password, passphrase, randomString, secretKey, exifViewer, exifRemover, redactor, tokenInspector, randomHex, randomB64, pin, fileHash, encFile, decFile, encText, decText, totp, keyPair, sshKey, rsaKey];

