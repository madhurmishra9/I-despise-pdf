// Developer tools: encoders, decoders, hashes and identifiers.
import { I } from '../icons';
import type { Block, LiveTool } from '../types';
import { fChk, fNum, fSel, fSeg, fText, fail, formTool, note, out, stats, table, textTool } from './kit';

const T = (d: Parameters<typeof textTool>[1]) => textTool('dev', d);
const enc = new TextEncoder();
const dec = (b: Uint8Array, strict = false) => new TextDecoder('utf-8', { fatal: strict }).decode(b);

// ---------- base64 / hex / base32 ----------
export function bytesToB64(b: Uint8Array) {
  let s = ''; for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000));
  return btoa(s);
}
export function b64ToBytes(s: string) {
  let t = s.replace(/^data:[^,]*,/, '').replace(/\s+/g, '').replace(/-/g, '+').replace(/_/g, '/');
  if (/[^A-Za-z0-9+/=]/.test(t)) fail('That isn’t Base64: it has characters outside A–Z, a–z, 0–9, + / = (or - _ for URL-safe).');
  t = t.replace(/=+$/, ''); if (t.length % 4 === 1) fail('That Base64 is cut short (its length is off by one character).');
  t += '='.repeat((4 - (t.length % 4)) % 4);
  const bin = atob(t); const u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
  return u;
}
const urlSafe = (s: string) => s.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
export const toHex = (b: Uint8Array, sep = '') => [...b].map((x) => x.toString(16).padStart(2, '0')).join(sep);
export function hexToBytes(s: string) {
  const t = s.replace(/0x/gi, '').replace(/\\x/gi, '').replace(/[\s:,-]/g, '');
  if (/[^0-9a-f]/i.test(t)) fail('That isn’t hex: only 0–9 and a–f are allowed.');
  if (t.length % 2) fail('Hex needs an even number of digits (two per byte).');
  const u = new Uint8Array(t.length / 2); for (let i = 0; i < u.length; i++) u[i] = parseInt(t.substr(i * 2, 2), 16);
  return u;
}
const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
export function base32Encode(b: Uint8Array, pad = true) {
  let bits = 0, val = 0, s = '';
  for (const x of b) { val = (val << 8) | x; bits += 8; while (bits >= 5) { s += B32[(val >>> (bits - 5)) & 31]; bits -= 5; } }
  if (bits > 0) s += B32[(val << (5 - bits)) & 31];
  return pad ? s + '='.repeat((8 - (s.length % 8)) % 8) : s;
}
export function base32Decode(s: string) {
  const t = s.toUpperCase().replace(/[\s=-]/g, '');
  if (/[^A-Z2-7]/.test(t)) fail('That isn’t Base32: only A–Z and 2–7 are allowed.');
  let bits = 0, val = 0; const outB: number[] = [];
  for (const c of t) { val = (val << 5) | B32.indexOf(c); bits += 5; if (bits >= 8) { outB.push((val >>> (bits - 8)) & 255); bits -= 8; } }
  return new Uint8Array(outB);
}
const showDecoded = (b: Uint8Array, name = 'decoded.bin'): Block[] => {
  try { return [out(dec(b, true), { label: 'Text' }), stats([['Bytes', b.length]])]; }
  catch { return [note('The result is binary data, not text', 'warn'), { t: 'file', output: { name, mime: 'application/octet-stream', bytes: b } }, out(toHex(b.slice(0, 512), ' '), { label: `Hex (first ${Math.min(512, b.length)} bytes)` })]; }
};

// ---------- HTML entities ----------
const NAMED: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00a0', copy: '©', reg: '®', trade: '™', hellip: '…', mdash: '—', ndash: '–', lsquo: '‘', rsquo: '’', ldquo: '“', rdquo: '”', euro: '€', pound: '£', yen: '¥', cent: '¢', sect: '§', deg: '°', plusmn: '±', times: '×', divide: '÷', micro: 'µ', para: '¶', middot: '·', bull: '•', laquo: '«', raquo: '»', iexcl: '¡', iquest: '¿', larr: '←', rarr: '→', uarr: '↑', darr: '↓', hearts: '♥', frac12: '½', frac14: '¼', frac34: '¾', sup2: '²', sup3: '³', eacute: 'é', egrave: 'è', agrave: 'à', aacute: 'á', ccedil: 'ç', ntilde: 'ñ', ouml: 'ö', uuml: 'ü', auml: 'ä', szlig: 'ß' };
const REV = Object.fromEntries(Object.entries(NAMED).map(([k, v]) => [v, k]));
export function htmlEncode(s: string, mode: string) {
  return [...s].map((c) => {
    if (c === '&') return '&amp;'; if (c === '<') return '&lt;'; if (c === '>') return '&gt;'; if (c === '"') return '&quot;'; if (c === "'") return '&#39;';
    const cp = c.codePointAt(0)!;
    if (mode === 'all' && cp > 126) return REV[c] ? `&${REV[c]};` : `&#${cp};`;
    if (mode === 'hex' && cp > 126) return `&#x${cp.toString(16).toUpperCase()};`;
    return c;
  }).join('');
}
export const htmlDecode = (s: string) => s.replace(/&(#x[0-9a-f]+|#\d+|[a-z][a-z0-9]*);?/gi, (m, e: string) => {
  if (e[0] === '#') { const cp = e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10); return cp > 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : m; }
  return NAMED[e] ?? NAMED[e.toLowerCase()] ?? m;
});

// ---------- hashes ----------
const crcTable = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
export const crc32 = (b: Uint8Array) => { let c = 0xffffffff; for (const x of b) c = crcTable[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
export async function hashAll(b: Uint8Array, algos: string[]) {
  const [{ md5, sha1, ripemd160 }, { sha256, sha224, sha384, sha512 }, { sha3_256, sha3_512, keccak_256 }, { blake2b, blake2s }, { blake3 }] = await Promise.all([
    import('@noble/hashes/legacy.js'), import('@noble/hashes/sha2.js'), import('@noble/hashes/sha3.js'), import('@noble/hashes/blake2.js'), import('@noble/hashes/blake3.js')]);
  const fns: Record<string, (x: Uint8Array) => Uint8Array | string> = {
    'MD5': md5, 'SHA-1': sha1, 'SHA-224': sha224, 'SHA-256': sha256, 'SHA-384': sha384, 'SHA-512': sha512, 'SHA3-256': sha3_256, 'SHA3-512': sha3_512,
    'Keccak-256': keccak_256, 'BLAKE2b-512': blake2b, 'BLAKE2s-256': blake2s, 'BLAKE3': blake3, 'RIPEMD-160': ripemd160, 'CRC32': (x) => crc32(x).toString(16).padStart(8, '0'),
  };
  return algos.map((a) => { const r = fns[a](b); return [a, typeof r === 'string' ? r : toHex(r)] as [string, string]; });
}
export const HASHES = ['MD5', 'SHA-1', 'SHA-224', 'SHA-256', 'SHA-384', 'SHA-512', 'SHA3-256', 'SHA3-512', 'Keccak-256', 'BLAKE2b-512', 'BLAKE2s-256', 'BLAKE3', 'RIPEMD-160', 'CRC32'];
async function hmac(algo: string, key: string, msg: Uint8Array) {
  const k = await crypto.subtle.importKey('raw', enc.encode(key), { name: 'HMAC', hash: algo }, false, ['sign']);
  return new Uint8Array(await crypto.subtle.sign('HMAC', k, msg as BufferSource));
}

// ---------- ids ----------
export function uuidv4() { return crypto.randomUUID(); }
export function uuidv7(ms = Date.now()) {
  const b = crypto.getRandomValues(new Uint8Array(16));
  const t = BigInt(ms);
  for (let i = 0; i < 6; i++) b[i] = Number((t >> BigInt(8 * (5 - i))) & 0xffn);
  b[6] = (b[6] & 0x0f) | 0x70; b[8] = (b[8] & 0x3f) | 0x80;
  const x = toHex(b); return `${x.slice(0, 8)}-${x.slice(8, 12)}-${x.slice(12, 16)}-${x.slice(16, 20)}-${x.slice(20)}`;
}
export function nanoid(size = 21, alphabet = 'useandom-26T198340PX75pxJACKVERYMINDBUSHWOLF_GQZbfghjklqvwyzrict') {
  if (alphabet.length < 2) fail('The alphabet needs at least 2 characters');
  const mask = (2 << Math.log2(alphabet.length - 1)) - 1; const step = Math.ceil((1.6 * mask * size) / alphabet.length);
  let id = '';
  while (id.length < size) { const bytes = crypto.getRandomValues(new Uint8Array(step)); for (const x of bytes) { const c = alphabet[x & mask]; if (c) { id += c; if (id.length === size) break; } } }
  return id;
}
const ULID = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
export function ulid(ms = Date.now()) {
  let t = ''; let n = ms; for (let i = 0; i < 10; i++) { t = ULID[n % 32] + t; n = Math.floor(n / 32); }
  const r = crypto.getRandomValues(new Uint8Array(16)); return t + [...r].map((x) => ULID[x & 31]).join('');
}

// ---------- unicode / codes ----------
const MORSE: Record<string, string> = { A: '.-', B: '-...', C: '-.-.', D: '-..', E: '.', F: '..-.', G: '--.', H: '....', I: '..', J: '.---', K: '-.-', L: '.-..', M: '--', N: '-.', O: '---', P: '.--.', Q: '--.-', R: '.-.', S: '...', T: '-', U: '..-', V: '...-', W: '.--', X: '-..-', Y: '-.--', Z: '--..',
  0: '-----', 1: '.----', 2: '..---', 3: '...--', 4: '....-', 5: '.....', 6: '-....', 7: '--...', 8: '---..', 9: '----.', '.': '.-.-.-', ',': '--..--', '?': '..--..', "'": '.----.', '!': '-.-.--', '/': '-..-.', '(': '-.--.', ')': '-.--.-', '&': '.-...', ':': '---...', ';': '-.-.-.', '=': '-...-', '+': '.-.-.', '-': '-....-', '_': '..--.-', '"': '.-..-.', '$': '...-..-', '@': '.--.-.' };
const MORSE_REV = Object.fromEntries(Object.entries(MORSE).map(([k, v]) => [v, k]));
export const toMorse = (s: string) => s.toUpperCase().trim().split(/\s+/).map((w) => [...w].map((c) => MORSE[c] ?? '').filter(Boolean).join(' ')).join(' / ');
export const fromMorse = (s: string) => s.trim().split(/\s*[/|]\s*|\s{3,}/).map((w) => w.split(/\s+/).map((c) => MORSE_REV[c.replace(/[·•]/g, '.').replace(/[−–—_]/g, '-')] ?? (c ? '�' : '')).join('')).join(' ');
const rot = (s: string, n: number, digits = false) => s.replace(/[a-z]/gi, (c) => { const b = c <= 'Z' ? 65 : 97; return String.fromCharCode(((c.charCodeAt(0) - b + n) % 26 + 26) % 26 + b); })
  .replace(/\d/g, (d) => (digits ? String((+d + 5) % 10) : d));

const CATS: [RegExp, string][] = [[/\p{Lu}/u, 'Uppercase letter'], [/\p{Ll}/u, 'Lowercase letter'], [/\p{L}/u, 'Letter'], [/\p{Nd}/u, 'Digit'], [/\p{N}/u, 'Number'], [/\p{Zs}/u, 'Space'], [/\p{P}/u, 'Punctuation'], [/\p{Sm}/u, 'Math symbol'], [/\p{Sc}/u, 'Currency symbol'], [/\p{Extended_Pictographic}/u, 'Emoji / pictograph'], [/\p{S}/u, 'Symbol'], [/\p{M}/u, 'Combining mark'], [/\p{Cc}/u, 'Control character'], [/\p{Cf}/u, 'Format (invisible)'], [/\p{Co}/u, 'Private use']];
const SCRIPTS = ['Latin', 'Greek', 'Cyrillic', 'Arabic', 'Hebrew', 'Devanagari', 'Bengali', 'Tamil', 'Telugu', 'Thai', 'Han', 'Hiragana', 'Katakana', 'Hangul', 'Armenian', 'Georgian', 'Ethiopic', 'Gujarati', 'Gurmukhi', 'Kannada', 'Malayalam'];
const scriptRes = SCRIPTS.map((s) => [new RegExp(`\\p{Script=${s}}`, 'u'), s] as const);
export function charInfo(c: string) {
  const cp = c.codePointAt(0)!; const u8 = enc.encode(c);
  return { cp, hex: `U+${cp.toString(16).toUpperCase().padStart(4, '0')}`, cat: CATS.find(([r]) => r.test(c))?.[1] ?? 'Other', script: scriptRes.find(([r]) => r.test(c))?.[1] ?? (/\p{Script=Common}/u.test(c) ? 'Common' : '—'),
    utf8: toHex(u8, ' ').toUpperCase(), utf16: [...Array(c.length)].map((_, i) => c.charCodeAt(i).toString(16).toUpperCase().padStart(4, '0')).join(' '), html: `&#${cp};`, js: cp > 0xffff ? `\\u{${cp.toString(16)}}` : `\\u${cp.toString(16).padStart(4, '0')}` };
}
const visible = (c: string) => (/[\p{Cc}\p{Cf}\p{Zs}\p{M}]/u.test(c) ? `⟨${charInfo(c).hex}⟩` : c);

export function unescapeUnicode(s: string) {
  return s.replace(/\\u\{([0-9a-f]+)\}|\\u([0-9a-f]{4})|\\U([0-9a-f]{8})|\\x([0-9a-f]{2})|U\+([0-9a-f]{4,6})|&#x([0-9a-f]+);|&#(\d+);/gi, (m, a, b, c, d, e, f, g) => {
    const cp = parseInt(a ?? b ?? c ?? d ?? e ?? f ?? g, g ? 10 : 16);
    return cp <= 0x10ffff ? String.fromCodePoint(cp) : m;
  }).replace(/[\ud800-\udbff][\udc00-\udfff]/g, (x) => x);
}
export function escapeUnicode(s: string, style: string, all: boolean) {
  return [...s].map((c) => {
    const cp = c.codePointAt(0)!;
    if (!all && cp >= 32 && cp < 127) return c;
    switch (style) {
      case 'es6': return `\\u{${cp.toString(16)}}`;
      case 'python': return cp > 0xffff ? `\\U${cp.toString(16).padStart(8, '0')}` : `\\u${cp.toString(16).padStart(4, '0')}`;
      case 'css': return `\\${cp.toString(16)} `;
      case 'html': return `&#x${cp.toString(16)};`;
      case 'uplus': return `U+${cp.toString(16).toUpperCase().padStart(4, '0')} `;
      default: return [...Array(c.length)].map((_, i) => `\\u${c.charCodeAt(i).toString(16).padStart(4, '0')}`).join('');
    }
  }).join('').trimEnd();
}

/** Parse numbers like "72 101 0x6c 0b1101100 0o157" in a given base. */
function parseCodes(s: string, base: number) {
  const toks = s.trim().split(/[\s,;]+/).filter(Boolean);
  return toks.map((t) => {
    const clean = t.replace(/^(0x|0b|0o|\\x|\\u|U\+)/i, '');
    const v = parseInt(clean, base);
    if (!Number.isFinite(v) || !new RegExp(`^[${'0123456789abcdefghijklmnopqrstuvwxyz'.slice(0, base)}]+$`, 'i').test(clean)) fail(`“${t}” isn’t a base-${base} number`);
    return v;
  });
}

const codesTool = (id: string, name: string, base: number, width: number, icon: string, keywords: string, unit: 'byte' | 'char' = 'byte'): LiveTool => T({
  id, name, desc: `Convert text to ${name.split('⇄')[1]?.trim() ?? name} and back`, icon, group: 'Encode & decode', keywords,
  sample: 'Hi!', fields: [fSeg('dir', 'Direction', [['enc', 'Text → codes'], ['dec', 'Codes → text']]), fText('sep', 'Separator', ' ', { showIf: (o) => o.dir === 'enc' })],
  fn: (s, o) => {
    if (o.dir === 'dec') {
      const vals = parseCodes(s, base);
      if (unit === 'char') return out(vals.map((v) => String.fromCodePoint(v)).join(''));
      if (vals.some((v) => v > 255)) return out(vals.map((v) => String.fromCodePoint(v)).join(''));
      return out(dec(new Uint8Array(vals)));
    }
    const vals = unit === 'char' ? [...s].map((c) => c.codePointAt(0)!) : [...enc.encode(s)];
    return out(vals.map((v) => v.toString(base).toUpperCase().padStart(width, '0')).join(o.sep));
  },
});

export const DEV_ENCODE: LiveTool[] = [
  T({ id: 'base64-encoder', name: 'Base64 Encoder', desc: 'Encode text to Base64 (UTF-8), standard or URL-safe', icon: I.binary, group: 'Encode & decode', keywords: 'b64 encode btoa',
    sample: 'Hello, wörld! 👋', fields: [fChk('url', 'URL-safe (- and _, no padding)', false), fNum('wrap', 'Wrap lines at', 0, { min: 0, help: '0 = one line; 76 for MIME' })],
    fn: (s, o) => { let r = bytesToB64(enc.encode(s)); if (o.url) r = urlSafe(r); if (o.wrap > 0) r = r.replace(new RegExp(`(.{${o.wrap | 0}})`, 'g'), '$1\n').trim(); return out(r); } }),
  T({ id: 'base64-decoder', name: 'Base64 Decoder', desc: 'Decode Base64 (standard, URL-safe or a data: URL) back to text or a file', icon: I.binary, group: 'Encode & decode', keywords: 'b64 decode atob',
    sample: 'SGVsbG8sIHfDtnJsZCEg8J+Riw==', fn: (s) => showDecoded(b64ToBytes(s)) }),
  T({ id: 'url-encoder', name: 'URL Encoder', desc: 'Percent-encode text for URLs and query strings', icon: I.link, group: 'Encode & decode', keywords: 'percent encode uri component',
    sample: 'name=Jane Doe & city=São Paulo/BR', fields: [fSeg('mode', 'Encode as', [['component', 'Query value'], ['uri', 'Whole URL'], ['form', 'Form (+ for space)']])],
    fn: (s, o) => out(o.mode === 'uri' ? encodeURI(s) : o.mode === 'form' ? encodeURIComponent(s).replace(/%20/g, '+') : encodeURIComponent(s)) }),
  T({ id: 'url-decoder', name: 'URL Decoder', desc: 'Decode percent-encoded URLs and query strings', icon: I.link, group: 'Encode & decode', keywords: 'percent decode uri',
    sample: 'name%3DJane%20Doe%20%26%20city%3DS%C3%A3o%20Paulo', fields: [fChk('plus', 'Treat + as a space', true)],
    fn: (s, o) => { try { return out(decodeURIComponent(o.plus ? s.replace(/\+/g, ' ') : s)); } catch { return fail('That has a broken % sequence (each % must be followed by two hex digits forming valid UTF-8)'); } } }),
  T({ id: 'html-encoder', name: 'HTML Encoder', desc: 'Escape <, >, & and quotes (optionally every non-ASCII character) as HTML entities', icon: I.code, group: 'Encode & decode', keywords: 'entities escape html',
    sample: '<p class="x">Fish & chips — £5</p>', fields: [fSeg('mode', 'Encode', [['basic', 'Only < > & " \''], ['all', 'Plus non-ASCII (named)'], ['hex', 'Plus non-ASCII (hex)']])],
    fn: (s, o) => out(htmlEncode(s, o.mode)) }),
  T({ id: 'html-decoder', name: 'HTML Decoder', desc: 'Turn HTML entities like &amp;amp; &amp;#169; &amp;eacute; back into characters', icon: I.code, group: 'Encode & decode', keywords: 'entities unescape html',
    sample: '&lt;p&gt;Fish &amp; chips &mdash; &pound;5 &#169; &#x1F600;&lt;/p&gt;', fn: (s) => out(htmlDecode(s)) }),
  T({ id: 'hex-encoder', name: 'Hex Encoder', desc: 'Turn text into hexadecimal bytes (UTF-8)', icon: I.binary, group: 'Encode & decode', keywords: 'hexadecimal bytes encode',
    sample: 'Hello 👋', fields: [fSel('sep', 'Separator', [[' ', 'Space'], ['', 'None'], [':', 'Colon'], ['\\x', '\\x prefix'], ['0x', '0x prefix']]), fChk('upper', 'Uppercase', false)],
    fn: (s, o) => { const b = enc.encode(s); let r = o.sep === '\\x' || o.sep === '0x' ? [...b].map((x) => o.sep + x.toString(16).padStart(2, '0')).join(o.sep === '0x' ? ' ' : '') : toHex(b, o.sep); if (o.upper) r = r.replace(/[a-f]/g, (c) => c.toUpperCase()); return [out(r), stats([['Bytes', b.length]])]; } }),
  T({ id: 'hex-decoder', name: 'Hex Decoder', desc: 'Turn hex bytes (with or without spaces, 0x or \\x) back into text', icon: I.binary, group: 'Encode & decode', keywords: 'hexadecimal decode bytes',
    sample: '48 65 6c 6c 6f 20 f0 9f 91 8b', fn: (s) => showDecoded(hexToBytes(s)) }),
  codesTool('text-to-binary', 'Text ⇄ Binary', 2, 8, I.binary, 'binary 01 bits bytes'),
  codesTool('text-to-ascii-codes', 'Text ⇄ ASCII Codes', 10, 0, I.numbers, 'ascii decimal char codes', 'char'),
  codesTool('text-to-octal', 'Text ⇄ Octal', 8, 3, I.numbers, 'octal base 8'),
  T({ id: 'unicode-escape-converter', name: 'Unicode Escape Converter', desc: 'Escape text as \\uXXXX (JS, Python, CSS, HTML) or unescape it back', icon: I.code, group: 'Encode & decode', keywords: 'unicode escape \\u json js',
    sample: 'Café ☕ 😀', fields: [fSeg('dir', 'Direction', [['enc', 'Escape'], ['dec', 'Unescape']]), fSel('style', 'Style', [['js', 'JavaScript / JSON \\uXXXX'], ['es6', 'ES6 \\u{…}'], ['python', 'Python \\U'], ['css', 'CSS \\hex'], ['html', 'HTML &#x…;'], ['uplus', 'U+XXXX']], 'js', { showIf: (o) => o.dir === 'enc' }), fChk('all', 'Escape ASCII too', false, { showIf: (o) => o.dir === 'enc' })],
    fn: (s, o) => out(o.dir === 'dec' ? unescapeUnicode(s) : escapeUnicode(s, o.style, o.all)) }),
  T({ id: 'text-to-unicode-code-points', name: 'Text ⇄ Unicode Code Points', desc: 'See the U+ code point of every character, or build text from code points', icon: I.hashtag, group: 'Encode & decode', keywords: 'code point unicode U+',
    sample: 'Hé😀', fields: [fSeg('dir', 'Direction', [['enc', 'Text → code points'], ['dec', 'Code points → text']])],
    fn: (s, o) => (o.dir === 'dec' ? out(parseCodes(s.replace(/U\+/gi, ''), 16).map((v) => { if (v > 0x10ffff) fail(`${v.toString(16)} is beyond the last Unicode code point`); return String.fromCodePoint(v); }).join(''))
      : out([...s].map((c) => charInfo(c).hex).join(' '))) }),
  T({ id: 'base32-encode-decode', name: 'Base32 Encode / Decode', desc: 'RFC 4648 Base32, as used by 2FA secrets and some IDs', icon: I.binary, group: 'Encode & decode', keywords: 'base32 rfc4648 totp',
    sample: 'Hello!', fields: [fSeg('dir', 'Direction', [['enc', 'Encode'], ['dec', 'Decode']]), fChk('pad', 'Add = padding', true, { showIf: (o) => o.dir === 'enc' })],
    fn: (s, o) => (o.dir === 'dec' ? showDecoded(base32Decode(s)) : out(base32Encode(enc.encode(s), o.pad))) }),
  T({ id: 'rot13', name: 'ROT13', desc: 'Shift letters 13 places (do it twice to undo). ROT47 and any Caesar shift too', icon: I.shuffle, group: 'Encode & decode', keywords: 'rot13 caesar cipher rot47',
    sample: 'Hello, World! 123', fields: [fSel('kind', 'Cipher', [['13', 'ROT13'], ['18', 'ROT18 (letters + digits)'], ['47', 'ROT47 (all printable)'], ['caesar', 'Caesar shift…']]), fNum('shift', 'Shift by', 3, { min: -25, max: 25, showIf: (o) => o.kind === 'caesar' })],
    fn: (s, o) => out(o.kind === '47' ? s.replace(/[!-~]/g, (c) => String.fromCharCode(33 + ((c.charCodeAt(0) + 14) % 94))) : o.kind === 'caesar' ? rot(s, o.shift | 0) : rot(s, 13, o.kind === '18')) }),
  T({ id: 'morse-code-translator', name: 'Morse Code Translator', desc: 'Translate text to Morse code and back (words split by /)', icon: I.wave, group: 'Encode & decode', keywords: 'morse code dots dashes',
    sample: 'SOS Help', fields: [fSeg('dir', 'Direction', [['auto', 'Auto'], ['enc', 'Text → Morse'], ['dec', 'Morse → text']])],
    fn: (s, o) => { const isMorse = o.dir === 'dec' || (o.dir === 'auto' && /^[\s.\-·•−–—_/|]+$/.test(s)); return [out(isMorse ? fromMorse(s) : toMorse(s)), note(isMorse ? 'Read as Morse code' : 'Read as text')]; } }),
  T({ id: 'unicode-character-inspector', name: 'Unicode Character Inspector', desc: 'Look inside text: code point, category, script and encodings of every character, including invisible ones', icon: I.search, group: 'Encode & decode', keywords: 'unicode inspect invisible zero width homoglyph',
    sample: 'Aé😀\u200b€', rows: 3, fn: (s) => {
      const chars = [...s].slice(0, 2000);
      const odd = chars.filter((c) => /[\p{Cf}\p{Co}\p{Cc}]/u.test(c) && c !== '\n' && c !== '\t').length;
      return [stats([['Characters', [...s].length], ['Invisible / control', odd], ['Non-ASCII', chars.filter((c) => c.codePointAt(0)! > 127).length]]),
        table(['Char', 'Code point', 'Category', 'Script', 'UTF-8', 'UTF-16', 'Escape'], chars.map((c) => { const i = charInfo(c); return [visible(c), i.hex, i.cat, i.script, i.utf8, i.utf16, i.js]; }), { name: 'characters.csv' })];
    } }),
  T({ id: 'hash-generator', name: 'Hash Generator', desc: 'MD5, SHA-1, SHA-2, SHA-3, BLAKE and CRC32 of text, plus HMAC', icon: I.hashtag, group: 'Hash & IDs', keywords: 'md5 sha1 sha256 sha512 checksum hmac crc32 blake',
    sample: 'hello', fields: [fSel('algo', 'Algorithm', [['all', 'All of them'], ...HASHES.map((h) => [h, h] as [string, string])], 'all'), fText('key', 'HMAC key (optional)', '', { placeholder: 'Leave empty for a plain hash' }), fSel('hmacAlgo', 'HMAC hash', [['SHA-256', 'SHA-256'], ['SHA-1', 'SHA-1'], ['SHA-384', 'SHA-384'], ['SHA-512', 'SHA-512']], 'SHA-256', { showIf: (o) => !!o.key }), fChk('upper', 'Uppercase', false)],
    fn: async (s, o) => {
      const b = enc.encode(s);
      const rows = o.key ? [[`HMAC-${o.hmacAlgo}`, toHex(await hmac(o.hmacAlgo, o.key, b))]] : await hashAll(b, o.algo === 'all' ? HASHES : [o.algo]);
      const up = (x: string) => (o.upper ? x.toUpperCase() : x);
      return rows.length === 1 ? [out(up(rows[0][1]), { label: rows[0][0] }), note(`Base64: ${bytesToB64(hexToBytes(rows[0][1]))}`)] : table(['Algorithm', 'Hash'], rows.map(([a, h]) => [a, up(h)]), { name: 'hashes.csv' });
    } }),
  formTool('dev', { id: 'uuid-generator', name: 'UUID Generator', desc: 'Random v4 or time-ordered v7 UUIDs, in bulk', icon: I.key, group: 'Hash & IDs', keywords: 'guid uuid v4 v7 random id',
    fields: [fSeg('ver', 'Version', [['4', 'v4 random'], ['7', 'v7 time-ordered'], ['nil', 'Nil']]), fNum('count', 'How many', 5, { min: 1, max: 1000 }), fChk('upper', 'Uppercase', false), fChk('braces', 'Wrap in { }', false), fChk('dashes', 'With dashes', true)], action: 'Generate',
    fn: (o) => {
      const n = Math.max(1, Math.min(1000, o.count | 0)); const t0 = Date.now();
      const ids = Array.from({ length: n }, (_, i) => { let u = o.ver === 'nil' ? '00000000-0000-0000-0000-000000000000' : o.ver === '7' ? uuidv7(t0 + i) : uuidv4(); if (!o.dashes) u = u.replace(/-/g, ''); if (o.upper) u = u.toUpperCase(); return o.braces ? `{${u}}` : u; });
      return out(ids.join('\n'), { name: 'uuids.txt' });
    } }),
  formTool('dev', { id: 'nano-id-generator', name: 'Nano ID Generator', desc: 'Short, URL-friendly random IDs (Nano ID), ULIDs or your own alphabet', icon: I.key, group: 'Hash & IDs', keywords: 'nanoid ulid short id random',
    fields: [fSel('kind', 'Type', [['nano', 'Nano ID'], ['ulid', 'ULID'], ['custom', 'Custom alphabet'], ['hex', 'Hex'], ['num', 'Digits only']]), fNum('size', 'Length', 21, { min: 2, max: 256 }), fText('alpha', 'Alphabet', '0123456789abcdefghijklmnopqrstuvwxyz', { showIf: (o) => o.kind === 'custom' }), fNum('count', 'How many', 5, { min: 1, max: 1000 })], action: 'Generate',
    fn: (o) => {
      const n = Math.max(1, Math.min(1000, o.count | 0)); const size = Math.max(2, Math.min(256, o.size | 0));
      const alpha = o.kind === 'custom' ? [...new Set(o.alpha as string)].join('') : o.kind === 'hex' ? '0123456789abcdef' : o.kind === 'num' ? '0123456789' : undefined;
      const ids = Array.from({ length: n }, () => (o.kind === 'ulid' ? ulid() : nanoid(size, alpha)));
      const space = o.kind === 'ulid' ? 80 : Math.log2((alpha ?? 'x'.repeat(64)).length) * size;
      return [out(ids.join('\n'), { name: 'ids.txt' }), stats([['Randomness', `${Math.round(space)} bits`]])];
    } }),
  T({ id: 'timestamp-converter', name: 'Timestamp Converter', desc: 'Convert Unix timestamps (seconds or ms) to dates and dates to timestamps', icon: I.clock, group: 'Hash & IDs', keywords: 'unix epoch time date iso 8601 convert',
    optional: true, rows: 2, placeholder: 'A timestamp like 1700000000, or a date like 2024-03-01 14:30', label: 'Timestamp or date (empty = now)',
    fields: [fSel('tz', 'Show in', [['local', 'This device’s time zone'], ['UTC', 'UTC'], ['America/New_York', 'New York'], ['America/Los_Angeles', 'Los Angeles'], ['Europe/London', 'London'], ['Europe/Berlin', 'Berlin'], ['Asia/Kolkata', 'India'], ['Asia/Tokyo', 'Tokyo'], ['Australia/Sydney', 'Sydney']])],
    fn: (s, o) => {
      const t = s.trim(); let d: Date; let read = '';
      if (!t) { d = new Date(); read = 'Now'; }
      else if (/^-?\d+(\.\d+)?$/.test(t)) { const v = parseFloat(t); const digits = t.replace(/^-|\..*$/g, '').length; const ms = digits > 14 ? v / 1000 : digits > 11 ? v : v * 1000; d = new Date(ms); read = digits > 14 ? 'Read as microseconds' : digits > 11 ? 'Read as milliseconds' : 'Read as seconds'; }
      else { d = new Date(/^\d{4}-\d\d-\d\d \d/.test(t) ? t.replace(' ', 'T') : t); read = 'Read as a date'; }
      if (isNaN(+d)) fail('Couldn’t read that as a timestamp or date. Try 1700000000 or 2024-03-01T14:30:00Z');
      const tz = o.tz === 'local' ? undefined : o.tz;
      const f = new Intl.DateTimeFormat('en-GB', { dateStyle: 'full', timeStyle: 'long', timeZone: tz });
      const diff = (+d - Date.now()) / 1000; const rtf = new Intl.RelativeTimeFormat('en', { numeric: 'auto' });
      const [v, u] = Math.abs(diff) < 60 ? [diff, 'second'] : Math.abs(diff) < 3600 ? [diff / 60, 'minute'] : Math.abs(diff) < 86400 ? [diff / 3600, 'hour'] : Math.abs(diff) < 86400 * 30 ? [diff / 86400, 'day'] : Math.abs(diff) < 86400 * 365 ? [diff / 86400 / 30.44, 'month'] : [diff / 86400 / 365.25, 'year'];
      return [note(read), table(undefined, [['Unix seconds', String(Math.floor(+d / 1000))], ['Unix milliseconds', String(+d)], ['ISO 8601 (UTC)', d.toISOString()], ['Date & time', f.format(d)], ['RFC 2822', d.toUTCString()], ['Relative', rtf.format(Math.round(v as number), u as Intl.RelativeTimeFormatUnit)], ['Day of year', String(Math.floor((+d - Date.UTC(d.getUTCFullYear(), 0, 0)) / 864e5))], ['ISO week', isoWeek(d)]])];
    } }),
];

export function isoWeek(d: Date) {
  const t = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  const day = t.getUTCDay() || 7; t.setUTCDate(t.getUTCDate() + 4 - day);
  const y0 = new Date(Date.UTC(t.getUTCFullYear(), 0, 1));
  return `${t.getUTCFullYear()}-W${String(Math.ceil(((+t - +y0) / 864e5 + 1) / 7)).padStart(2, '0')}`;
}
