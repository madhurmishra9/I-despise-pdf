// Security helpers: unbiased randomness, password-based encryption, key encodings (PEM, OpenSSH),
// TOTP and lossless metadata removal. Everything runs on the device with WebCrypto.
import { UserError } from '../tools/common';

const te = new TextEncoder();
const td = new TextDecoder();

// ---------- randomness ----------
/** A uniform random integer in [0, n), from the system CSPRNG with rejection sampling (no modulo bias). */
export function randInt(n: number): number {
  if (!(n >= 1 && n <= 2 ** 32)) throw new RangeError('n out of range');
  const lim = Math.floor(2 ** 32 / n) * n; const u = new Uint32Array(1);
  for (;;) { crypto.getRandomValues(u); if (u[0] < lim) return u[0] % n; }
}
export const randChars = (alphabet: string, len: number) => { const a = [...alphabet]; let s = ''; for (let i = 0; i < len; i++) s += a[randInt(a.length)]; return s; };
export const randBytes = (n: number) => crypto.getRandomValues(new Uint8Array(n));

// ---------- bytes ----------
export const hex = (b: Uint8Array) => [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
export function b64(b: Uint8Array) { let s = ''; for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000)); return btoa(s); }
export const b64url = (b: Uint8Array) => b64(b).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
export function unb64(s: string) {
  const t = s.replace(/\s+/g, '').replace(/-/g, '+').replace(/_/g, '/');
  if (!/^[A-Za-z0-9+/]*={0,2}$/.test(t)) throw new UserError('That isn’t valid Base64');
  let bin: string; try { bin = atob(t.padEnd(Math.ceil(t.length / 4) * 4, '=')); } catch { throw new UserError('That isn’t valid Base64'); } const o = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) o[i] = bin.charCodeAt(i); return o;
}
export function concat(...parts: Uint8Array[]) { const o = new Uint8Array(parts.reduce((a, p) => a + p.length, 0)); let i = 0; for (const p of parts) { o.set(p, i); i += p.length; } return o; }
const u32 = (n: number) => new Uint8Array([n >>> 24, (n >>> 16) & 255, (n >>> 8) & 255, n & 255]);
const readU32 = (b: Uint8Array, i: number) => ((b[i] << 24) | (b[i + 1] << 16) | (b[i + 2] << 8) | b[i + 3]) >>> 0;
const ab = (b: Uint8Array) => b.slice().buffer as ArrayBuffer;

// ---------- password-based encryption ----------
// Format "IDPENC1": magic(7) kind(1) iterations(u32 BE) salt(16) iv(12) | AES-256-GCM(ciphertext+tag).
// The 40-byte header is authenticated as additional data. Key = PBKDF2-HMAC-SHA256(password, salt).
export const MAGIC = te.encode('IDPENC1');
export const ITERATIONS = 600_000;
export const KIND_FILE = 1, KIND_TEXT = 2;
const HEADER = 40;

async function deriveKey(password: string, salt: Uint8Array, iterations: number) {
  const base = await crypto.subtle.importKey('raw', ab(te.encode(password.normalize('NFC'))), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt: ab(salt), iterations }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}
export async function encryptBytes(plain: Uint8Array, password: string, kind: number, iterations = ITERATIONS) {
  if (!password) throw new UserError('Enter a password');
  const salt = randBytes(16), iv = randBytes(12);
  const head = concat(MAGIC, new Uint8Array([kind]), u32(iterations), salt, iv);
  const key = await deriveKey(password, salt, iterations);
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: ab(iv), additionalData: ab(head), tagLength: 128 }, key, ab(plain)));
  return concat(head, ct);
}
export async function decryptBytes(data: Uint8Array, password: string) {
  if (data.length < HEADER + 16 || td.decode(data.subarray(0, 7)) !== 'IDPENC1') throw new UserError('This wasn’t encrypted with this app (or it’s damaged)');
  if (!password) throw new UserError('Enter the password');
  const kind = data[7], iterations = readU32(data, 8);
  if (iterations < 1000 || iterations > 10_000_000) throw new UserError('The encrypted data is damaged');
  const key = await deriveKey(password, data.subarray(12, 28), iterations);
  try {
    const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: ab(data.subarray(28, 40)), additionalData: ab(data.subarray(0, HEADER)), tagLength: 128 }, key, ab(data.subarray(HEADER)));
    return { kind, iterations, plain: new Uint8Array(pt) };
  } catch { throw new UserError('Wrong password — or the data was changed after it was encrypted'); }
}
/** A file's name and type travel inside the encryption, so they're hidden too. */
export function packFile(name: string, type: string, bytes: Uint8Array) {
  const meta = te.encode(JSON.stringify({ name, type })); return concat(new Uint8Array([meta.length >> 8, meta.length & 255]), meta, bytes);
}
export function unpackFile(p: Uint8Array) {
  const n = (p[0] << 8) | p[1]; let meta: { name?: string; type?: string } = {};
  try { meta = JSON.parse(td.decode(p.subarray(2, 2 + n))); } catch { /* keep defaults */ }
  return { name: String(meta.name || 'decrypted'), type: String(meta.type || 'application/octet-stream'), bytes: p.subarray(2 + n) };
}
export const ARMOR_BEGIN = '-----BEGIN IDP ENCRYPTED TEXT-----', ARMOR_END = '-----END IDP ENCRYPTED TEXT-----';
export const armor = (b: Uint8Array) => `${ARMOR_BEGIN}\n${b64(b).replace(/(.{64})/g, '$1\n').replace(/\n$/, '')}\n${ARMOR_END}`;
export function dearmor(s: string) {
  const t = s.trim(); const i = t.indexOf(ARMOR_BEGIN), j = t.indexOf(ARMOR_END);
  return unb64(i >= 0 && j > i ? t.slice(i + ARMOR_BEGIN.length, j) : t);
}

// ---------- DER / PEM ----------
export const pem = (label: string, der: Uint8Array) => `-----BEGIN ${label}-----\n${b64(der).replace(/(.{64})/g, '$1\n').replace(/\n$/, '')}\n-----END ${label}-----\n`;
function derLen(n: number) { if (n < 128) return new Uint8Array([n]); const b: number[] = []; while (n) { b.unshift(n & 255); n >>= 8; } return new Uint8Array([0x80 | b.length, ...b]); }
export const der = (tag: number, body: Uint8Array) => concat(new Uint8Array([tag]), derLen(body.length), body);
/** Read one TLV: returns tag, value and where the next one starts. */
export function derRead(b: Uint8Array, i = 0) {
  const tag = b[i]; let len = b[i + 1], o = i + 2;
  if (len & 0x80) { const k = len & 0x7f; len = 0; for (let j = 0; j < k; j++) len = len * 256 + b[o + j]; o += k; }
  return { tag, value: b.subarray(o, o + len), end: o + len };
}
/** PKCS#8 RSA private key → PKCS#1 RSAPrivateKey (the OCTET STRING inside). */
export function pkcs8ToPkcs1(p8: Uint8Array) { const seq = derRead(p8); const ver = derRead(seq.value); const alg = derRead(seq.value, ver.end); return derRead(seq.value, alg.end).value; }
/** SPKI RSA public key → PKCS#1 RSAPublicKey (the BIT STRING inside, minus its unused-bits byte). */
export function spkiToPkcs1(spki: Uint8Array) { const seq = derRead(spki); const alg = derRead(seq.value); return derRead(seq.value, alg.end).value.subarray(1); }
// Fixed DER prefixes for the 32-byte Curve25519 keys (RFC 8410).
const ED_SPKI = [0x30, 0x2a, 0x30, 0x05, 0x06, 0x03, 0x2b, 0x65, 0x70, 0x03, 0x21, 0x00], ED_P8 = [0x30, 0x2e, 0x02, 0x01, 0x00, 0x30, 0x05, 0x06, 0x03, 0x2b, 0x65, 0x70, 0x04, 0x22, 0x04, 0x20];
export const curve25519Der = (kind: 'ed' | 'x', pub: Uint8Array, priv: Uint8Array) => {
  const fix = (a: number[]) => { const c = new Uint8Array(a); if (kind === 'x') c[c.indexOf(0x70)] = 0x6e; return c; };
  return { spki: concat(fix(ED_SPKI), pub), pkcs8: concat(fix(ED_P8), priv) };
};

// ---------- OpenSSH ----------
const sshStr = (b: Uint8Array | string) => { const x = typeof b === 'string' ? te.encode(b) : b; return concat(u32(x.length), x); };
const sshMpint = (b: Uint8Array) => { let i = 0; while (i < b.length - 1 && b[i] === 0) i++; let x = b.subarray(i); if (x[0] & 0x80) x = concat(new Uint8Array([0]), x); return sshStr(x); };
export type SshKey = { type: string; pubBlob: Uint8Array; privPart: Uint8Array };
export function sshEd25519(pub: Uint8Array, seed: Uint8Array): SshKey {
  const pubBlob = concat(sshStr('ssh-ed25519'), sshStr(pub));
  return { type: 'ssh-ed25519', pubBlob, privPart: concat(sshStr('ssh-ed25519'), sshStr(pub), sshStr(concat(seed, pub))) };
}
export function sshEcdsa(curve: 'nistp256' | 'nistp384' | 'nistp521', x: Uint8Array, y: Uint8Array, d: Uint8Array): SshKey {
  const type = `ecdsa-sha2-${curve}`; const q = concat(new Uint8Array([4]), x, y);
  const pubBlob = concat(sshStr(type), sshStr(curve), sshStr(q));
  return { type, pubBlob, privPart: concat(sshStr(type), sshStr(curve), sshStr(q), sshMpint(d)) };
}
export function sshRsa(j: { n: Uint8Array; e: Uint8Array; d: Uint8Array; p: Uint8Array; q: Uint8Array; qi: Uint8Array }): SshKey {
  const pubBlob = concat(sshStr('ssh-rsa'), sshMpint(j.e), sshMpint(j.n));
  return { type: 'ssh-rsa', pubBlob, privPart: concat(sshStr('ssh-rsa'), sshMpint(j.n), sshMpint(j.e), sshMpint(j.d), sshMpint(j.qi), sshMpint(j.p), sshMpint(j.q)) };
}
/** The unencrypted "openssh-key-v1" private key file, as ssh-keygen writes it. */
export function opensshPrivate(k: SshKey, comment: string) {
  const check = randBytes(4);
  let sec = concat(check, check, k.privPart, sshStr(comment));
  const pad = (8 - (sec.length % 8)) % 8; sec = concat(sec, new Uint8Array(Array.from({ length: pad }, (_, i) => i + 1)));
  const body = concat(te.encode('openssh-key-v1\0'), sshStr('none'), sshStr('none'), sshStr(''), u32(1), sshStr(k.pubBlob), sshStr(sec));
  return `-----BEGIN OPENSSH PRIVATE KEY-----\n${b64(body).replace(/(.{70})/g, '$1\n').replace(/\n$/, '')}\n-----END OPENSSH PRIVATE KEY-----\n`;
}
export const opensshPublic = (k: SshKey, comment: string) => `${k.type} ${b64(k.pubBlob)}${comment ? ` ${comment}` : ''}`;
export async function sshFingerprint(blob: Uint8Array) { return 'SHA256:' + b64(new Uint8Array(await crypto.subtle.digest('SHA-256', ab(blob)))).replace(/=+$/, ''); }

// ---------- TOTP (RFC 6238) ----------
export function base32Decode(s: string) {
  const t = s.toUpperCase().replace(/[\s-]+/g, '').replace(/=+$/, ''); const A = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  if (!t) throw new UserError('Enter the secret key'); let bits = 0, val = 0; const out: number[] = [];
  for (const c of t) { const i = A.indexOf(c); if (i < 0) throw new UserError(`“${c}” can’t appear in a 2FA secret (Base32 uses A–Z and 2–7)`); val = (val << 5) | i; bits += 5; if (bits >= 8) { out.push((val >>> (bits - 8)) & 255); bits -= 8; } }
  return new Uint8Array(out);
}
export function base32Encode(b: Uint8Array) { const A = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'; let bits = 0, val = 0, s = ''; for (const x of b) { val = (val << 8) | x; bits += 8; while (bits >= 5) { s += A[(val >>> (bits - 5)) & 31]; bits -= 5; } } if (bits) s += A[(val << (5 - bits)) & 31]; return s; }
export async function hotp(key: Uint8Array, counter: number, digits = 6, algo = 'SHA-1') {
  const msg = new Uint8Array(8); let c = counter; for (let i = 7; i >= 0; i--) { msg[i] = c & 255; c = Math.floor(c / 256); }
  const k = await crypto.subtle.importKey('raw', ab(key), { name: 'HMAC', hash: algo }, false, ['sign']);
  const mac = new Uint8Array(await crypto.subtle.sign('HMAC', k, ab(msg))); const o = mac[mac.length - 1] & 15;
  const bin = ((mac[o] & 0x7f) << 24) | (mac[o + 1] << 16) | (mac[o + 2] << 8) | mac[o + 3];
  return String(bin % 10 ** digits).padStart(digits, '0');
}
export type Otp = { secret: string; digits: number; period: number; algo: string; issuer: string; account: string };
export function parseOtpauth(s: string): Partial<Otp> {
  const t = s.trim(); if (!/^otpauth:\/\//i.test(t)) return { secret: t };
  let u: URL; try { u = new URL(t); } catch { throw new UserError('That otpauth:// link isn’t valid'); }
  if (u.hostname.toLowerCase() !== 'totp') throw new UserError(u.hostname.toLowerCase() === 'hotp' ? 'This is a counter-based (HOTP) code — only time-based (TOTP) codes are supported' : 'That otpauth:// link isn’t a TOTP code');
  const label = decodeURIComponent(u.pathname.replace(/^\/+/, '')); const [li, la] = label.includes(':') ? label.split(/:(.*)/s) : ['', label];
  const p = u.searchParams; const algo = (p.get('algorithm') ?? 'SHA1').toUpperCase().replace(/^SHA(\d)/, 'SHA-$1');
  return { secret: p.get('secret') ?? '', digits: Number(p.get('digits') ?? 6), period: Number(p.get('period') ?? 30), algo, issuer: p.get('issuer') ?? li ?? '', account: (la ?? '').trim() };
}
export const otpauthUri = (o: Otp) => `otpauth://totp/${encodeURIComponent(o.issuer ? `${o.issuer}:${o.account}` : o.account)}?secret=${o.secret}${o.issuer ? `&issuer=${encodeURIComponent(o.issuer)}` : ''}&algorithm=${o.algo.replace('-', '')}&digits=${o.digits}&period=${o.period}`;

// ---------- lossless metadata removal ----------
export type Stripped = { bytes: Uint8Array; removed: string[]; kept: string[]; format: string };
const JPEG_APP: Record<number, string> = { 0xe1: 'EXIF / XMP (APP1)', 0xed: 'IPTC / Photoshop (APP13)', 0xe2: 'ICC colour profile (APP2)', 0xec: 'Ducky (APP12)', 0xe0: 'JFIF (APP0)', 0xee: 'Adobe (APP14)', 0xfe: 'Comment' };
/** Minimal EXIF segment holding only the Orientation tag, so photos stay the right way up. */
function orientationApp1(o: number) {
  const tiff = new Uint8Array([0x4d, 0x4d, 0, 42, 0, 0, 0, 8, 0, 1, 0x01, 0x12, 0, 3, 0, 0, 0, 1, 0, o, 0, 0, 0, 0, 0, 0]);
  const body = concat(te.encode('Exif\0\0'), tiff); return concat(new Uint8Array([0xff, 0xe1, (body.length + 2) >> 8, (body.length + 2) & 255]), body);
}
function jpegOrientation(app1: Uint8Array) {
  if (td.decode(app1.subarray(0, 6)) !== 'Exif\0\0') return 1; const t = app1.subarray(6); const le = t[0] === 0x49;
  const r16 = (i: number) => (le ? t[i] | (t[i + 1] << 8) : (t[i] << 8) | t[i + 1]); const r32 = (i: number) => (le ? (t[i] | (t[i + 1] << 8) | (t[i + 2] << 16) | (t[i + 3] << 24)) >>> 0 : readU32(t, i));
  const ifd = r32(4); if (ifd + 2 > t.length) return 1; const n = r16(ifd);
  for (let k = 0; k < n; k++) { const e = ifd + 2 + k * 12; if (e + 12 > t.length) break; if (r16(e) === 0x0112) return r16(e + 8) || 1; }
  return 1;
}
export function stripJpeg(b: Uint8Array, keepIcc: boolean, keepOrientation: boolean): Stripped {
  if (b[0] !== 0xff || b[1] !== 0xd8) throw new UserError('That isn’t a JPEG');
  const parts: Uint8Array[] = [b.subarray(0, 2)]; const removed: string[] = [], kept: string[] = []; let i = 2, orient = 1;
  while (i < b.length) {
    if (b[i] !== 0xff) throw new UserError('This JPEG is damaged');
    const m = b[i + 1];
    if (m === 0xd9 || m === 0xda) { parts.push(b.subarray(i)); break; } // start of scan: image data follows unchanged
    if (m === 0x01 || (m >= 0xd0 && m <= 0xd7) || m === 0xff) { parts.push(b.subarray(i, i + 2)); i += 2; continue; }
    const len = (b[i + 2] << 8) | b[i + 3]; const seg = b.subarray(i, i + 2 + len); const data = seg.subarray(4);
    const isApp = (m >= 0xe0 && m <= 0xef) || m === 0xfe;
    const keep = !isApp || m === 0xe0 || m === 0xee || (m === 0xe2 && keepIcc && td.decode(data.subarray(0, 11)) === 'ICC_PROFILE');
    if (m === 0xe1) orient = Math.max(orient, jpegOrientation(data));
    const name = m === 0xe1 && td.decode(data.subarray(0, 4)) === 'http' ? 'XMP (APP1)' : m === 0xe1 ? 'EXIF (APP1)' : JPEG_APP[m] ?? `APP${m - 0xe0}`;
    if (keep) { parts.push(seg); if (isApp) kept.push(name); } else removed.push(`${name}, ${len - 2} bytes`);
    i += 2 + len;
  }
  if (keepOrientation && orient > 1 && orient <= 8) { parts.splice(1, 0, orientationApp1(orient)); kept.push(`Orientation only (${orient})`); }
  // APP0 (JFIF) must stay first if present: move it in front of the orientation segment.
  const j = parts.findIndex((p, k) => k > 0 && p[0] === 0xff && p[1] === 0xe0); if (j > 1) parts.splice(1, 0, parts.splice(j, 1)[0]);
  return { bytes: concat(...parts), removed, kept, format: 'JPEG' };
}
export function stripPng(b: Uint8Array, keepIcc: boolean): Stripped {
  if (hex(b.subarray(0, 8)) !== '89504e470d0a1a0a') throw new UserError('That isn’t a PNG');
  const parts = [b.subarray(0, 8)]; const removed: string[] = [], kept: string[] = []; let i = 8;
  const drop = new Set(['tEXt', 'zTXt', 'iTXt', 'eXIf', 'tIME', 'dSIG']); if (!keepIcc) drop.add('iCCP');
  while (i + 8 <= b.length) {
    const len = readU32(b, i); const type = td.decode(b.subarray(i + 4, i + 8)); const chunk = b.subarray(i, i + 12 + len);
    if (drop.has(type)) { const key = type === 'tEXt' || type === 'zTXt' || type === 'iTXt' ? `: ${td.decode(b.subarray(i + 8, i + 8 + Math.min(len, 79))).split('\0')[0]}` : ''; removed.push(`${type}${key}`); }
    else { parts.push(chunk); if (type === 'iCCP') kept.push('iCCP colour profile'); }
    i += 12 + len; if (type === 'IEND') break;
  }
  return { bytes: concat(...parts), removed, kept, format: 'PNG' };
}
export function stripWebp(b: Uint8Array, keepIcc: boolean): Stripped {
  if (td.decode(b.subarray(0, 4)) !== 'RIFF' || td.decode(b.subarray(8, 12)) !== 'WEBP') throw new UserError('That isn’t a WebP');
  const parts: Uint8Array[] = []; const removed: string[] = [], kept: string[] = []; let i = 12; let vp8x: Uint8Array | null = null;
  const le32 = (k: number) => (b[k] | (b[k + 1] << 8) | (b[k + 2] << 16) | (b[k + 3] << 24)) >>> 0;
  while (i + 8 <= b.length) {
    const type = td.decode(b.subarray(i, i + 4)); const len = le32(i + 4); const total = 8 + len + (len & 1); const chunk = b.slice(i, i + total);
    if (type === 'EXIF' || type === 'XMP ' || (type === 'ICCP' && !keepIcc)) removed.push(`${type.trim()} chunk, ${len} bytes`);
    else { if (type === 'VP8X') vp8x = chunk; if (type === 'ICCP') kept.push('ICC colour profile'); parts.push(chunk); }
    i += total;
  }
  if (vp8x) { vp8x[8] &= ~(0x08 | 0x04 | (keepIcc ? 0 : 0x20)); } // clear the EXIF, XMP (and ICC) flags
  const body = concat(...parts); const size = body.length + 4;
  return { bytes: concat(te.encode('RIFF'), new Uint8Array([size & 255, (size >> 8) & 255, (size >> 16) & 255, size >>> 24]), te.encode('WEBP'), body), removed, kept, format: 'WebP' };
}
export function sniffImage(b: Uint8Array) {
  if (b[0] === 0xff && b[1] === 0xd8) return 'jpeg';
  if (hex(b.subarray(0, 8)) === '89504e470d0a1a0a') return 'png';
  if (td.decode(b.subarray(0, 4)) === 'RIFF' && td.decode(b.subarray(8, 12)) === 'WEBP') return 'webp';
  return 'other';
}
/** The EXIF (as TIFF bytes) and XMP chunks of a WebP file. */
export function webpChunks(b: Uint8Array) {
  const res: { exif?: Uint8Array; xmp?: string } = {}; let i = 12;
  while (i + 8 <= b.length) {
    const type = td.decode(b.subarray(i, i + 4)); const len = (b[i + 4] | (b[i + 5] << 8) | (b[i + 6] << 16) | (b[i + 7] << 24)) >>> 0; const data = b.subarray(i + 8, i + 8 + len);
    if (type === 'EXIF') res.exif = td.decode(data.subarray(0, 6)) === 'Exif\0\0' ? data.subarray(6) : data;
    if (type === 'XMP ') res.xmp = td.decode(data);
    i += 8 + len + (len & 1);
  }
  return res;
}
/** Leaf values of an XMP packet as [name, value] pairs. */
export function xmpFields(x: string): [string, string][] {
  const doc = new DOMParser().parseFromString(x.replace(/^[^<]*/, ''), 'application/xml'); if (doc.querySelector('parsererror')) return [['XMP', `${x.length} characters`]];
  const rows: [string, string][] = [];
  for (const d of doc.getElementsByTagNameNS('http://www.w3.org/1999/02/22-rdf-syntax-ns#', 'Description')) {
    for (const a of d.attributes) if (!a.name.startsWith('xmlns') && !a.name.startsWith('rdf:')) rows.push([a.name, a.value]);
    for (const el of d.getElementsByTagName('*')) if (!el.children.length && el.textContent?.trim()) { let p: Element | null = el; while (p && p.namespaceURI === 'http://www.w3.org/1999/02/22-rdf-syntax-ns#') p = p.parentElement; rows.push([p?.tagName ?? el.tagName, el.textContent.trim()]); }
  }
  return rows;
}
