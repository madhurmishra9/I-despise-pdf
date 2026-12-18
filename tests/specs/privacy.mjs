// Privacy & security tools. Checked independently: Node's own crypto decrypts what the app
// encrypts (and the app decrypts what Node encrypts), keys are loaded by Node and Python's
// `cryptography`, TOTP codes are the RFC 6238 test vectors, and metadata removal is
// confirmed byte-by-byte and with Pillow.
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import { readFileSync } from 'node:fs';
import { eq, has, lacks, ok, match } from './_assert.mjs';
import { put, EXIF_FACTS } from './_fixtures.mjs';

const require = createRequire(import.meta.url);
const { PNG } = require('pngjs');
const jsQR = require('jsqr');
const { wordlist } = await import('@scure/bip39/wordlists/english.js');
const WORDS = new Set(wordlist);

const lines = (s) => s.split('\n');
const rows = (t) => Object.fromEntries(t.rows.map((r) => [r[0], r[1]]));
const SYMBOLS = '!@#$%^&*()-_=+[]{};:,.?/~';
const sha = (alg, b) => crypto.createHash(alg).update(b).digest('hex');
const colon = (h) => h.match(/../g).join(':');
const fromB64u = (s) => Buffer.from(s, 'base64url');

// The app's encryption format, re-implemented here from its description.
const HEADER = 40;
function nodeDecrypt(buf, pw) {
  eq(buf.subarray(0, 7).toString('latin1'), 'IDPENC1', 'magic');
  const iter = buf.readUInt32BE(8), salt = buf.subarray(12, 28), iv = buf.subarray(28, 40);
  const key = crypto.pbkdf2Sync(Buffer.from(pw.normalize('NFC')), salt, iter, 32, 'sha256');
  const d = crypto.createDecipheriv('aes-256-gcm', key, iv); d.setAAD(buf.subarray(0, HEADER)); d.setAuthTag(buf.subarray(buf.length - 16));
  return { kind: buf[7], iter, plain: Buffer.concat([d.update(buf.subarray(HEADER, buf.length - 16)), d.final()]) };
}
function nodeEncrypt(plain, pw, kind, iter = 600000) {
  const salt = crypto.randomBytes(16), iv = crypto.randomBytes(12); const it = Buffer.alloc(4); it.writeUInt32BE(iter);
  const head = Buffer.concat([Buffer.from('IDPENC1'), Buffer.from([kind]), it, salt, iv]);
  const key = crypto.pbkdf2Sync(Buffer.from(pw), salt, iter, 32, 'sha256'); const c = crypto.createCipheriv('aes-256-gcm', key, iv); c.setAAD(head);
  return Buffer.concat([head, c.update(plain), c.final(), c.getAuthTag()]);
}
const packFile = (name, type, bytes) => { const m = Buffer.from(JSON.stringify({ name, type })); return Buffer.concat([Buffer.from([m.length >> 8, m.length & 255]), m, bytes]); };
const armor = (b) => `-----BEGIN IDP ENCRYPTED TEXT-----\n${b.toString('base64').replace(/(.{64})/g, '$1\n').replace(/\n$/, '')}\n-----END IDP ENCRYPTED TEXT-----`;
const dearmor = (s) => Buffer.from(s.replace(/-----[^-]+-----/g, '').replace(/\s+/g, ''), 'base64');

// RFC 4226 / 6238 HOTP, written from the RFC.
function hotp(key, counter, digits, algo = 'sha1') {
  const msg = Buffer.alloc(8); msg.writeBigUInt64BE(BigInt(counter)); const mac = crypto.createHmac(algo, key).update(msg).digest();
  const o = mac[mac.length - 1] & 15; return String((mac.readUInt32BE(o) & 0x7fffffff) % 10 ** digits).padStart(digits, '0');
}
const b32 = (b) => { const A = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'; let bits = 0, v = 0, s = ''; for (const x of b) { v = (v << 8) | x; bits += 8; while (bits >= 5) { s += A[(v >>> (bits - 5)) & 31]; bits -= 5; } } if (bits) s += A[(v << (5 - bits)) & 31]; return s; };
const unb32 = (s) => { const A = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'; let bits = 0, v = 0; const o = []; for (const c of s) { v = (v << 5) | A.indexOf(c); bits += 5; if (bits >= 8) { o.push((v >>> (bits - 8)) & 255); bits -= 8; } } return Buffer.from(o); };

// OpenSSH private-key reader, written from PROTOCOL.key.
function readOpenssh(text) {
  const b = Buffer.from(text.replace(/-----[^-]+-----/g, '').replace(/\s+/g, ''), 'base64'); let i = 0;
  const str = () => { const n = b.readUInt32BE(i); i += 4; const v = b.subarray(i, i + n); i += n; return v; };
  eq(b.subarray(0, 15).toString('latin1'), 'openssh-key-v1\0'); i = 15;
  const cipher = str().toString(), kdf = str().toString(); str(); const n = b.readUInt32BE(i); i += 4; const pub = str(); const sec = str();
  let j = 0; const s = () => { const m = sec.readUInt32BE(j); j += 4; const v = sec.subarray(j, j + m); j += m; return v; };
  const c1 = sec.readUInt32BE(0), c2 = sec.readUInt32BE(4); j = 8; const type = s().toString(); const fields = [];
  const counts = { 'ssh-ed25519': 2, 'ssh-rsa': 6 }; for (let k = 0; k < (counts[type] ?? 3); k++) fields.push(s());
  const comment = s().toString(); const pad = sec.subarray(j);
  return { cipher, kdf, n, pub, type, fields, comment, checkOk: c1 === c2, padOk: pad.every((x, k) => x === k + 1) && sec.length % 8 === 0 };
}
let hasPyCrypto = false; try { execFileSync('python3', ['-I', '-c', 'import cryptography'], { stdio: 'ignore' }); hasPyCrypto = true; } catch {}
/** Load an OpenSSH private key and public line with Python's cryptography; returns whether they match. */
const pyCheckSsh = (priv, pub) => execFileSync('python3', ['-I', '-c', `
import sys, json
from cryptography.hazmat.primitives import serialization as s
d = json.loads(sys.stdin.read())
k = s.load_ssh_private_key(d['priv'].encode(), None); p = s.load_ssh_public_key(d['pub'].encode())
a = k.public_key().public_bytes(s.Encoding.OpenSSH, s.PublicFormat.OpenSSH); b = p.public_bytes(s.Encoding.OpenSSH, s.PublicFormat.OpenSSH)
print(json.dumps({'match': a == b, 'type': type(k).__name__}))`], { input: JSON.stringify({ priv, pub }) }).toString();

function checkPem(r, { kind, sign = true }) {
  const priv = crypto.createPrivateKey(r.text(0)); const pub = crypto.createPublicKey(r.text(1));
  eq(priv.asymmetricKeyType, kind, 'key type');
  const spki = pub.export({ type: 'spki', format: 'der' });
  ok(crypto.createPublicKey(priv).export({ type: 'spki', format: 'der' }).equals(spki), 'public key belongs to the private key');
  if (sign) { const msg = Buffer.from('offline'); const sig = crypto.sign(kind === 'rsa' || kind === 'ec' ? 'sha256' : null, msg, priv); ok(crypto.verify(kind === 'rsa' || kind === 'ec' ? 'sha256' : null, msg, pub, sig), 'signature verifies'); }
  const jwkPriv = crypto.createPrivateKey({ key: JSON.parse(r.text(3)), format: 'jwk' }); ok(crypto.createPublicKey(jwkPriv).export({ type: 'spki', format: 'der' }).equals(spki), 'private JWK is the same key');
  ok(crypto.createPublicKey({ key: JSON.parse(r.text(2)), format: 'jwk' }).export({ type: 'spki', format: 'der' }).equals(spki), 'public JWK is the same key');
  lacks(r.text(2), '"d"', 'public JWK');
  eq(rows(r.table())['Public key fingerprint (SHA-256)'], colon(sha('sha256', spki)));
  return priv;
}
const chi2 = (s, alphabet) => { const n = s.length / alphabet.length; let x = 0; for (const c of alphabet) { const k = s.split(c).length - 1; x += (k - n) ** 2 / n; } return x; };

export default {
  // ---------- generators ----------
  'password-generator': [
    { check: (r) => {
      const p = r.text(); eq(p.length, 20); ok(/[A-Z]/.test(p) && /[a-z]/.test(p) && /\d/.test(p) && [...p].some((c) => SYMBOLS.includes(c)), `has every kind: ${p}`);
      ok([...p].every((c) => /[A-Za-z0-9]/.test(c) || SYMBOLS.includes(c)), 'only allowed characters');
      eq(r.stat('Entropy'), `${(20 * Math.log2(26 + 26 + 10 + SYMBOLS.length)).toFixed(1)} bits`); eq(r.stat('Strength'), 'Excellent'); eq(r.stat('Characters to choose from'), String(87));
    } },
    { opts: { upper: false, lower: false, symbols: false, len: 128, count: 50 }, check: (r) => {
      const ps = lines(r.text()); eq(ps.length, 50); ok(ps.every((p) => /^\d{128}$/.test(p)), 'digits only'); eq(new Set(ps).size, 50, 'all different');
      const x = chi2(ps.join(''), '0123456789'); ok(x < 30, `digits are evenly spread (χ² = ${x.toFixed(1)}, 9 d.f.)`);
    } },
    { opts: { len: 8, count: 1 }, check: (r) => { eq(r.stat('Entropy'), `${(8 * Math.log2(10)).toFixed(1)} bits`); eq(r.stat('Strength'), 'Very weak'); eq(r.stat('Time to crack'), 'instantly'); } },
    { opts: { upper: true, lower: true, symbols: true, noAmbiguous: true, exclude: 'xyz#', len: 128, count: 50 }, check: (r) => { const all = r.text().replace(/\n/g, ''); for (const c of 'Il1O0o|`\'"xyz#') ok(!all.includes(c), `never uses ${c}`); } },
    { opts: { len: 4, count: 50, noAmbiguous: false, exclude: '' }, check: (r) => ok(lines(r.text()).every((p) => /[A-Z]/.test(p) && /[a-z]/.test(p) && /\d/.test(p) && /[^A-Za-z0-9]/.test(p)), 'each 4-char password has all four kinds') },
    { opts: { len: 3 }, error: /can’t include all 4|between 4 and 128/ },
    { opts: { len: 12, upper: false, lower: false, digits: false, symbols: false }, error: /at least one kind/ },
  ],
  'passphrase-generator': [
    { check: (r) => { const w = r.text().split('-'); eq(w.length, 6); ok(w.every((x) => WORDS.has(x)), `all BIP39 words: ${w}`); eq(r.stat('Entropy'), '66.0 bits'); has(r.note(1).text, '2,048-word'); } },
    { opts: { words: 4, sep: ' ', cap: true, number: true, symbol: true, count: 20 }, check: (r) => {
      const ps = lines(r.text()); eq(ps.length, 20);
      for (const p of ps) { const m = /^((?:[A-Z][a-z]+ ){4})(\d\d)([!@#$%&*?+=])$/.exec(p); ok(m, `format: ${p}`); ok(m[1].trim().split(' ').every((x) => WORDS.has(x.toLowerCase())), 'words from the list'); ok(+m[2] >= 10, 'two-digit number'); }
      eq(r.stat('Entropy'), `${(44 + Math.log2(90) + Math.log2(10)).toFixed(1)} bits`);
    } },
    { opts: { words: 2 }, error: /between 3 and 16/ },
  ],
  'random-string-generator': [
    { check: (r) => { const s = lines(r.text()); eq(s.length, 5); ok(s.every((x) => /^[A-Za-z0-9]{16}$/.test(x)), 'alphanumeric'); eq(r.stat('Entropy each'), `${(16 * Math.log2(62)).toFixed(1)} bits`); } },
    { opts: { set: 'custom', custom: 'ab', prefix: 'x-', len: 400, count: 3 }, check: (r) => { const s = lines(r.text()); ok(s.every((x) => /^x-[ab]{400}$/.test(x)), 'custom alphabet with prefix'); eq(r.stat('Alphabet size'), '2'); const k = s.join('').split('a').length - 1; ok(Math.abs(k - 600) < 90, `a/b balanced (${k} of 1200)`); } },
    { opts: { set: 'base58', prefix: '', len: 64, count: 20 }, check: (r) => ok(!/[0OIl]/.test(r.text()) && /^[1-9A-HJ-NP-Za-km-z\n]+$/.test(r.text()), 'base58 only') },
    { opts: { set: 'custom', custom: 'aaa' }, error: /two different/ },
  ],
  'secret-key-generator': [
    { check: (r) => { match(r.text(0), /^[0-9a-f]{64}$/); eq(r.text(1), `SECRET_KEY=${r.text(0)}`); eq(r.stat('Strength'), '256 bits'); } },
    { opts: { kind: 'jwt' }, check: (r) => { match(r.text(0), /^[A-Za-z0-9_-]{43}$/); eq(fromB64u(r.text(0)).length, 32); eq(r.text(1), `JWT_SECRET=${r.text(0)}`); } },
    { opts: { kind: 'laravel' }, check: (r) => { match(r.text(0), /^base64:[A-Za-z0-9+/]{43}=$/); eq(Buffer.from(r.text(0).slice(7), 'base64').length, 32); eq(r.text(1), `APP_KEY=${r.text(0)}`); } },
    { opts: { kind: 'rails' }, check: (r) => match(r.text(0), /^[0-9a-f]{128}$/) },
    { opts: { kind: 'django' }, check: (r) => {
      const v = r.text(0); eq(v.length, 50); match(v, /^[a-z0-9!@#$%^&*(\-_=+)]{50}$/);
      const env = r.text(1).slice('SECRET_KEY='.length); eq(/[\s#"'$]/.test(v) ? JSON.parse(env.replace(/\\\$/g, '$')) : env, v, '.env value reads back as the key');
    } },
    { opts: { kind: 'webhook' }, check: (r) => { match(r.text(0), /^whsec_[A-Za-z0-9+/]{43}=$/); eq(r.text(1).split('=')[0], 'WEBHOOK_SECRET'); } },
    { opts: { kind: 'aes128' }, check: (r) => { match(r.text(0), /^[0-9a-f]{32}$/); eq(r.stat('Strength'), '128 bits'); } },
  ],
  'random-hex-generator': [
    { check: (r) => { const s = lines(r.text()); eq(s.length, 5); ok(s.every((x) => /^[0-9a-f]{32}$/.test(x)), 'lowercase hex'); eq(r.stat('Bits each'), '128'); } },
    { opts: { case: 'upper', sep: ':', prefix: true, bytes: 16 }, check: (r) => ok(lines(r.text()).every((x) => /^0x(?:[0-9A-F]{2}:){15}[0-9A-F]{2}$/.test(x)), r.text()) },
    { opts: { bytes: 0 }, error: /between 1 and 1024/ },
  ],
  'random-base64-key-generator': [
    { check: (r) => { const v = r.text(); match(v, /^[A-Za-z0-9+/]{43}=$/); eq(rows(r.table())['Same key as hex'], Buffer.from(v, 'base64').toString('hex')); eq(rows(r.table()).Bits, '256'); } },
    { opts: { bytes: '12', enc: 'base64url' }, check: (r) => { match(r.text(), /^[A-Za-z0-9_-]{16}$/); eq(fromB64u(r.text()).toString('hex'), rows(r.table())['Same key as hex']); } },
    { opts: { bytes: '16', enc: 'base32', count: 3 }, check: (r) => { const s = lines(r.text()); eq(s.length, 3); match(s[0], /^[A-Z2-7]{26}$/); eq(unb32(s[0]).toString('hex'), rows(r.table())['Same key as hex']); } },
  ],
  'pin-generator': [
    { check: (r) => { const p = lines(r.text()); eq(p.length, 5); ok(p.every((x) => /^\d{6}$/.test(x) && !/^(\d)\1+$/.test(x) && !['123456', '654321', '012345'].includes(x)), `six digits, none obvious: ${p}`); eq(r.stat('Possible PINs'), '1,000,000'); } },
    { opts: { len: 4, count: 100 }, check: (r) => {
      const p = lines(r.text()); eq(p.length, 100);
      const bad = p.filter((x) => /^(\d)\1+$/.test(x) || /^(19|20)\d\d$/.test(x) || ['1234', '0000', '1111', '4321', '1212', '2580', '6969'].includes(x) || x.slice(0, 2) === x.slice(2) || '0123456789'.includes(x) || '9876543210'.includes(x));
      eq(bad.length, 0, `weak PINs: ${bad}`);
    } },
    { opts: { len: 10, unique: true, count: 20 }, check: (r) => { ok(lines(r.text()).every((x) => [...x].sort().join('') === '0123456789'), 'each uses every digit once'); eq(r.stat('Possible PINs'), (3628800).toLocaleString('en-US')); } },
    { opts: { len: 11 }, error: /10 or fewer/ },
  ],

  // ---------- redaction & inspection ----------
  'text-redactor': [
    { sample: true, check: (r) => {
      eq(r.text(), 'Hi, I’m [NAME] ([EMAIL], [PHONE]).\nCard: [CARD], IBAN [IBAN].\nServer [IP] — see [URL] by 2025-03-14.');
      eq(r.stat('Items hidden'), '7'); const t = rows(r.table()); for (const k of ['NAME', 'EMAIL', 'PHONE', 'CARD', 'IBAN', 'IP', 'URL']) eq(t[k], '1', k);
    } },
    { opts: { style: 'partial' }, check: (r) => { has(r.text(), 'j•••••••@example.com'); has(r.text(), '•••• •••• •••• 1111'); has(r.text(), '+• •••-•••-0134'); } },
    { opts: { style: 'block', date: true }, check: (r, { page }) => { lacks(r.text(), '2025-03-14'); lacks(r.text(), 'Jane'); ok(/█{4} █{4} █{4} █{4}/.test(r.text()), 'card blocked out at the same length'); } },
    { opts: { style: 'label' }, text: 'Card 4111 1111 1111 1112 is not real (fails Luhn); call 555-0100 or 020 7946 0958. Ref ACC-123456.', check: (r) => {
      has(r.text(), 'Card 4111 1111 1111 1112 is not real'); has(r.text(), 'call [PHONE] or [PHONE]'); has(r.text(), 'ACC-123456'); } },
    { opts: { pattern: 'ACC-\\d{6}', words: '' }, text: 'Ref ACC-123456 and ACC-654321.', check: (r) => { eq(r.text(), 'Ref [CUSTOM] and [CUSTOM].'); eq(rows(r.table()).CUSTOM, '2'); } },
    { opts: { pattern: '(' }, text: 'x', error: /isn’t valid/ },
    { opts: { pattern: '' }, text: 'Nothing private here.', check: (r) => { eq(r.text(), 'Nothing private here.'); eq(r.note().kind, 'ok'); } },
  ],
  'token-inspector': [
    { sample: true, check: (r) => {
      eq(r.stat('Found'), '4'); eq(r.stat('Secrets'), '3'); const t = r.table().rows;
      eq(t.map((x) => `${x[0]}|${x[1]}`).join(','), '2|GitHub token,3|AWS access key ID,4|JSON Web Token,5|UUID');
      eq(t[0][2], 'ghp_1A…WxYz'); lacks(JSON.stringify(t), '9I0jKlMnOp', 'secrets are masked');
      eq(t[2][3], `alg HS256 · sub 1234567890 · expired ${new Date(1700000000e3).toISOString().slice(0, 16).replace('T', ' ')} UTC`);
      eq(t[3][2], '0b6c58d6-4b3e-4ad9-9a5e-1f2f3a4b5c6d'); has(r.note().text, '3 secrets found'); eq(r.note().kind, 'warn');
    } },
    { text: `key = """\n${crypto.generateKeyPairSync('ed25519').privateKey.export({ type: 'pkcs8', format: 'pem' })}"""\nhash: $2b$12$${'a'.repeat(22)}${'b'.repeat(31)}`, check: (r) => {
      const t = r.table().rows.map((x) => x[1]); eq(t.join(','), 'Private key (PEM),bcrypt hash'); eq(r.stat('Secrets'), '1'); } },
    { text: 'sk-ant-api03-abcdefghijklmnopqrstuvwxyz0123 and sk-proj-ABCDEFGHIJKLMNOPQRSTUVWXYZ012345 and AIzaSyA1234567890abcdefghijklmnopqrstuv', check: (r) => eq(r.table().rows.map((x) => x[1]).join(','), 'Anthropic API key,OpenAI API key,Google API key') },
    { text: sha('sha256', 'x'), check: (r) => { const t = rows(r.table()); eq(t['Looks like'], 'Hex (32 bytes)'); eq(t['Could be'], 'a SHA-256 hash or 256-bit key'); eq(t.Length, '64 characters'); } },
    { text: 'just some ordinary words here', check: (r) => { eq(r.stat('Found'), '0'); eq(r.note().kind, 'ok'); } },
  ],
  'file-hash-checksum': [
    { files: ['bin', 'txt'], check: (r, { fx }) => {
      const bin = readFileSync(fx.bin), txt = readFileSync(fx.txt); const t = r.table().rows;
      eq(t.map((x) => x.join('|')).join('\n'), `random.bin|SHA-256|${sha('sha256', bin)}\nnotes.txt|SHA-256|${sha('sha256', txt)}`);
      eq(r.text(), `${sha('sha256', bin)}  random.bin\n${sha('sha256', txt)}  notes.txt`); eq(r.of('note').length, 0);
    } },
    { opts: { algo: 'common' }, files: ['bin'], check: (r, { fx }) => { const b = readFileSync(fx.bin); eq(r.table().rows.filter((x) => x[0] === 'random.bin').slice(0, 4).map((x) => `${x[1]}=${x[2]}`).join(','), `MD5=${sha('md5', b)},SHA-1=${sha('sha1', b)},SHA-256=${sha('sha256', b)},SHA-512=${sha('sha512', b)}`); } },
    { opts: { algo: 'SHA3-256' }, files: ['bin'], check: (r, { fx }) => eq(r.table().rows[0][2], sha('sha3-256', readFileSync(fx.bin))) },
    { opts: { algo: 'all' }, files: ['bin'], check: (r, { fx }) => { const t = Object.fromEntries(r.table().rows.map((x) => [x[1], x[2]])); const b = readFileSync(fx.bin); eq(Object.keys(t).length, 14); eq(t['SHA-384'], sha('sha384', b)); eq(t['RIPEMD-160'], sha('ripemd160', b)); eq(t['BLAKE2b-512'], sha('blake2b512', b)); eq(t.CRC32, (require('node:zlib').crc32(b) >>> 0).toString(16).padStart(8, '0')); } },
    { opts: { algo: 'SHA-256', expect: '' }, before: async (api) => { await api.setOpt('expect', `sha256: ${sha('sha256', readFileSync(api.fx.bin)).toUpperCase()}`); }, files: ['bin'], check: (r) => { eq(r.note().kind, 'ok'); has(r.note().text, 'Match ✓ — random.bin (SHA-256)'); } },
    { opts: { expect: '0'.repeat(64) }, files: ['bin'], check: (r) => { eq(r.note().kind, 'warn'); has(r.note().text, 'No match'); } },
  ],

  // ---------- encryption ----------
  'encrypt-file': [
    { opts: { pw: 'correct horse battery staple', pw2: 'correct horse battery staple' }, files: ['txt'], timeout: 60000, check: (r, { fx }) => {
      const f = r.file(); eq(f.name, 'notes.txt.idpenc'); lacks(f.bytes.toString('latin1'), 'notes.txt', 'file name is encrypted too'); lacks(f.bytes.toString('latin1'), 'Hello');
      const d = nodeDecrypt(f.bytes, 'correct horse battery staple'); eq(d.kind, 1); eq(d.iter, 600000);
      const n = d.plain.readUInt16BE(0); eq(JSON.parse(d.plain.subarray(2, 2 + n)).name, 'notes.txt'); ok(d.plain.subarray(2 + n).equals(readFileSync(fx.txt)), 'Node decrypts the exact original bytes');
      eq(r.of('note').length, 1);
    } },
    { opts: { pw: 'short', pw2: 'short' }, files: ['bin'], timeout: 60000, check: (r, { fx }) => { eq(r.note().kind, 'warn'); const d = nodeDecrypt(r.file().bytes, 'short'); ok(d.plain.subarray(2 + d.plain.readUInt16BE(0)).equals(readFileSync(fx.bin)), 'binary round-trips'); } },
    { opts: { pw: 'one', pw2: 'two' }, files: ['txt'], error: /don’t match/ },
    { opts: { pw: '', pw2: '' }, files: ['txt'], error: /Enter a password/ },
  ],
  'decrypt-file': [
    { opts: { pw: 'tr0ub4dor&3' }, before: async (api) => { await api.files([put('report.pdf.idpenc', nodeEncrypt(packFile('report.pdf', 'application/pdf', Buffer.from('%PDF-1.7 fake but exact bytes \u00ff')), 'tr0ub4dor&3', 1, 200000))]); }, timeout: 60000, check: (r) => {
      eq(r.file().name, 'report.pdf'); eq(r.file().mime, 'application/pdf'); eq(r.file().bytes.toString('latin1'), Buffer.from('%PDF-1.7 fake but exact bytes \u00ff').toString('latin1')); } },
    { opts: { pw: 'wrong' }, timeout: 60000, error: /Wrong password/ },
    { opts: { pw: 'tr0ub4dor&3' }, before: async (api) => { const b = nodeEncrypt(packFile('a.txt', 'text/plain', Buffer.from('hi')), 'tr0ub4dor&3', 1, 200000); b[b.length - 20] ^= 1; await api.files([put('tampered.idpenc', b)]); }, timeout: 60000, error: /data was changed/ },
    { files: ['txt'], error: /wasn’t encrypted with this app/ },
  ],
  'encrypt-text': [
    { opts: { pw: 'pässwörd', pw2: 'pässwörd' }, text: 'Meet at noon 🌞\nBring the key.', timeout: 60000, check: (r) => {
      const a = r.text(); match(a, /^-----BEGIN IDP ENCRYPTED TEXT-----\n[A-Za-z0-9+/=\n]+\n-----END IDP ENCRYPTED TEXT-----$/); lacks(a, 'noon');
      const d = nodeDecrypt(dearmor(a), 'pässwörd'); eq(d.kind, 2); eq(d.plain.toString(), 'Meet at noon 🌞\nBring the key.');
    } },
    { opts: { pw: 'a', pw2: 'b' }, text: 'x', error: /don’t match/ },
  ],
  'decrypt-text': [
    { opts: { pw: 'open sesame' }, before: async (api) => { await api.setText(armor(nodeEncrypt(Buffer.from('Ünïcode secret ✓'), 'open sesame', 2, 150000))); }, timeout: 60000, check: (r) => eq(r.text(), 'Ünïcode secret ✓') },
    { opts: { pw: 'open sesame' }, before: async (api) => { await api.setText(nodeEncrypt(Buffer.from('bare base64 works'), 'open sesame', 2, 150000).toString('base64')); }, timeout: 60000, check: (r) => eq(r.text(), 'bare base64 works') },
    { opts: { pw: 'nope' }, timeout: 60000, error: /Wrong password/ },
    { text: 'hello', error: /isn’t valid Base64|wasn’t encrypted/ },
  ],
  '2fa-code-generator-totp': { widget: async ({ page }) => {
    const code = () => page.textContent('#totp-code');
    const sel = (id, v) => page.selectOption(id, v);
    const at = async (t) => { await page.fill('#totp-at', String(t)); await page.waitForTimeout(150); return (await code()).replace(/\s/g, ''); };
    // RFC 6238 Appendix B test vectors.
    await page.fill('#totp-secret', b32(Buffer.from('12345678901234567890'))); await sel('#totp-digits', '8');
    eq(await at(59), '94287082'); eq(await at(1111111109), '07081804'); eq(await at(1234567890), '89005924'); eq(await at(2000000000), '69279037');
    eq((await page.textContent('#totp-code')).trim(), '6927 9037', 'grouped for reading');
    await page.fill('#totp-secret', b32(Buffer.from('12345678901234567890123456789012'))); await sel('#totp-algo', 'SHA-256'); eq(await at(59), '46119246'); eq(await at(20000000000), '77737706');
    await page.fill('#totp-secret', b32(Buffer.from('1234567890'.repeat(6) + '1234'))); await sel('#totp-algo', 'SHA-512'); eq(await at(1111111109), '25091201');
    // otpauth link sets everything; code at t=0 and the live code.
    const link = 'otpauth://totp/ACME%20Co:jane@example.com?secret=JBSWY3DPEHPK3PXP&issuer=ACME%20Co&algorithm=SHA1&digits=6&period=30';
    await page.fill('#totp-secret', link); eq(await page.inputValue('#totp-issuer'), 'ACME Co'); eq(await page.inputValue('#totp-account'), 'jane@example.com'); eq(await page.inputValue('#totp-digits'), '6'); eq(await page.inputValue('#totp-algo'), 'SHA-1');
    const key = unb32('JBSWY3DPEHPK3PXP'); eq(await at(0), hotp(key, 0, 6)); has(await page.textContent('#totp-next'), hotp(key, 1, 6).replace(/(...)/, '$1 '));
    await page.fill('#totp-at', ''); await page.waitForTimeout(300); const now = Math.floor(Date.now() / 30000); ok([now, now - 1].map((n) => hotp(key, n, 6)).includes((await code()).replace(/\s/g, '')), 'live code is right'); match(await page.textContent('#totp-left'), /Changes in \d+ s/);
    const uri = 'otpauth://totp/ACME%20Co%3Ajane%40example.com?secret=JBSWY3DPEHPK3PXP&issuer=ACME%20Co&algorithm=SHA1&digits=6&period=30';
    await page.waitForSelector('#totp-qr img'); eq(await page.textContent('#totp-uri'), uri);
    const px = await page.$eval('#totp-qr img', async (img) => { await img.decode(); const c = document.createElement('canvas'); c.width = 220; c.height = 220; const g = c.getContext('2d'); g.drawImage(img, 0, 0, 220, 220); return Array.from(g.getImageData(0, 0, 220, 220).data); });
    eq(jsQR(new Uint8ClampedArray(px), 220, 220)?.data, uri, 'QR code decodes to the otpauth link');
    await page.click('#totp-new'); match(await page.inputValue('#totp-secret'), /^[A-Z2-7]{32}$/); match(await code(), /^\d{3} \d{3}$/);
    await page.fill('#totp-secret', 'AB01'); has(await page.textContent('#totp-err'), 'can’t appear in a 2FA secret');
    await page.fill('#totp-secret', 'otpauth://hotp/x?secret=JBSWY3DPEHPK3PXP&counter=1'); has(await page.textContent('#totp-err'), 'counter-based');
    return 'RFC 6238 vectors (SHA-1/256/512), otpauth links, live code, QR decodes, new secret, errors';
  } },

  // ---------- keys ----------
  'key-pair-generator': [
    { check: (r) => { checkPem(r, { kind: 'ed25519' }); has(r.text(0), '-----BEGIN PRIVATE KEY-----'); has(r.text(1), '-----BEGIN PUBLIC KEY-----'); } },
    { opts: { alg: 'x25519' }, check: (r) => { const priv = checkPem(r, { kind: 'x25519', sign: false }); const other = crypto.generateKeyPairSync('x25519'); ok(crypto.diffieHellman({ privateKey: priv, publicKey: other.publicKey }).equals(crypto.diffieHellman({ privateKey: other.privateKey, publicKey: crypto.createPublicKey(r.text(1)) })), 'key exchange agrees'); } },
    { opts: { alg: 'p256' }, check: (r) => { checkPem(r, { kind: 'ec' }); eq(crypto.createPrivateKey(r.text(0)).asymmetricKeyDetails.namedCurve, 'prime256v1'); } },
    { opts: { alg: 'p384' }, check: (r) => eq(checkPem(r, { kind: 'ec' }).asymmetricKeyDetails.namedCurve, 'secp384r1') },
    { opts: { alg: 'p521' }, check: (r) => eq(checkPem(r, { kind: 'ec' }).asymmetricKeyDetails.namedCurve, 'secp521r1') },
    { opts: { alg: 'ecdh256' }, check: (r) => checkPem(r, { kind: 'ec', sign: false }) },
    { opts: { alg: 'rsa2048' }, timeout: 60000, check: (r) => eq(checkPem(r, { kind: 'rsa' }).asymmetricKeyDetails.modulusLength, 2048) },
    { opts: { alg: 'ed25519' }, check: (r) => { api_prev = r.text(0); } },
    { opts: { alg: 'ed25519' }, check: (r) => ok(r.text(0) !== api_prev, 'every run makes a new key') },
  ],
  'ssh-key-generator': [
    { check: (r) => {
      const k = readOpenssh(r.text(1)); eq(k.cipher, 'none'); eq(k.kdf, 'none'); eq(k.n, 1); ok(k.checkOk && k.padOk, 'check ints and padding'); eq(k.type, 'ssh-ed25519'); eq(k.comment, 'me@my-laptop');
      const [type, b64, comment] = r.text(0).split(' '); eq(type, 'ssh-ed25519'); eq(comment, 'me@my-laptop'); ok(Buffer.from(b64, 'base64').equals(k.pub), 'public line matches the key file');
      const [pub, privPub] = k.fields; eq(privPub.length, 64); ok(privPub.subarray(32).equals(pub), 'private part ends with the public key');
      const nk = crypto.createPrivateKey({ key: Buffer.concat([Buffer.from('302e020100300506032b657004220420', 'hex'), privPub.subarray(0, 32)]), format: 'der', type: 'pkcs8' });
      ok(crypto.createPublicKey(nk).export({ format: 'der', type: 'spki' }).subarray(-32).equals(pub), 'seed derives the public key (Node)');
      eq(rows(r.table()).Fingerprint, 'SHA256:' + crypto.createHash('sha256').update(k.pub).digest('base64').replace(/=+$/, ''));
      if (hasPyCrypto) { const py = JSON.parse(pyCheckSsh(r.text(1), r.text(0))); ok(py.match, 'Python cryptography loads it and the public keys match'); eq(py.type, 'Ed25519PrivateKey'); }
      return hasPyCrypto ? 'checked with Node and Python cryptography' : 'checked with Node';
    } },
    ...[['ecdsa256', 'ecdsa-sha2-nistp256', /^(Elliptic|EC)/], ['ecdsa384', 'ecdsa-sha2-nistp384', /^(Elliptic|EC)/], ['ecdsa521', 'ecdsa-sha2-nistp521', /^(Elliptic|EC)/], ['rsa3072', 'ssh-rsa', /RSA/]].map(([type, name, py]) => ({ opts: { type, comment: 'ci key' }, timeout: 60000, check: (r) => {
      const k = readOpenssh(r.text(1)); eq(k.type, name); eq(k.comment, 'ci key'); ok(k.checkOk && k.padOk, 'structure'); match(r.text(0), new RegExp(`^${name} AAAA[A-Za-z0-9+/]+=* ci key$`));
      if (name === 'ssh-rsa') { const [n, e, d, iqmp, p, q] = k.fields.map((x) => BigInt('0x' + (x.toString('hex') || '0'))); eq(n, p * q, 'n = p·q'); eq(e, 65537n); const phi = (p - 1n) * (q - 1n); eq((e * d) % phi === 1n || ((e * d) % ((phi / gcd(p - 1n, q - 1n)))) === 1n, true, 'e·d ≡ 1'); eq((iqmp * q) % p, 1n, 'iqmp'); ok(n.toString(2).length === 3072, 'modulus is 3072 bits'); }
      if (hasPyCrypto) { const res = JSON.parse(pyCheckSsh(r.text(1), r.text(0))); ok(res.match, 'Python cryptography loads and matches'); match(res.type, py); }
    } })),
  ],
  'rsa-key-generator': [
    { timeout: 60000, check: (r) => {
      const priv = crypto.createPrivateKey(r.text(0)); eq(priv.asymmetricKeyDetails.modulusLength, 2048); eq(priv.asymmetricKeyDetails.publicExponent, 65537n); has(r.text(0), 'BEGIN PRIVATE KEY');
      const pub = crypto.createPublicKey(r.text(1)); ok(crypto.createPublicKey(priv).export({ type: 'spki', format: 'der' }).equals(pub.export({ type: 'spki', format: 'der' })), 'pair matches');
      const n = priv.export({ format: 'jwk' }).n; eq(rows(r.table())['Modulus (hex, first 32 digits)'], `${fromB64u(n).toString('hex').slice(0, 32)}…`); eq(rows(r.table())['Public exponent'], '65537');
      eq(rows(r.table())['Fingerprint (SHA-256 of SPKI)'], colon(sha('sha256', pub.export({ type: 'spki', format: 'der' }))));
    } },
    { opts: { format: 'pkcs1', bits: '3072' }, timeout: 90000, check: (r) => {
      has(r.text(0), '-----BEGIN RSA PRIVATE KEY-----'); has(r.text(1), '-----BEGIN RSA PUBLIC KEY-----');
      const priv = crypto.createPrivateKey({ key: r.text(0), format: 'pem', type: 'pkcs1' }); eq(priv.asymmetricKeyDetails.modulusLength, 3072);
      const pub = crypto.createPublicKey({ key: r.text(1), format: 'pem', type: 'pkcs1' }); const sig = crypto.sign('sha256', Buffer.from('m'), priv); ok(crypto.verify('sha256', Buffer.from('m'), pub, sig), 'PKCS#1 pair signs and verifies');
    } },
  ],

  // ---------- photo metadata ----------
  'exif-viewer': [
    { files: ['exifJpg'], check: (r) => {
      const F = EXIF_FACTS; eq(r.stat('Camera'), `${F.make} ${F.model}`); eq(r.stat('Taken'), '2024-05-06 07:08:09'); eq(r.stat('Location'), `${F.lat.toFixed(6)}, ${F.lon.toFixed(6)}`);
      const n = r.of('note'); eq(n[0].kind, 'warn'); has(n[0].text, 'shows where it was taken'); has(n[1].text, 'Names in this file: Jane Doe');
      const ifd0 = rows(r.of('table').find((t) => t.label === 'Image (IFD0)')); eq(ifd0.Make, 'TestCam'); eq(ifd0.Software, F.software); eq(ifd0.Orientation, 'Horizontal (normal)');
      const exif = rows(r.of('table').find((t) => t.label.includes('EXIF'))); eq(exif.ExposureTime, '0.004'); eq(exif.ISO, '200');
      const gps = rows(r.of('table').find((t) => t.label.includes('GPS'))); eq(gps.GPSLatitudeRef, 'N'); eq(gps.GPSLatitude, '48, 51, 29.6');
    } },
    { files: ['metaPng'], check: (r) => { has(r.note().text, 'Names in this file: Jane Doe'); eq(rows(r.table()).Comment, 'shot at home'); eq(r.stat('Location'), 'None'); } },
    { files: ['metaWebp'], check: (r) => { eq(r.stat('Camera'), 'WebPCam W1'); const x = rows(r.of('table').find((t) => t.label === 'XMP')); eq(x['dc:creator'], 'Jane Doe'); has(r.note().text, 'Jane Doe'); } },
    { files: ['plainJpg'], check: (r) => { eq(r.note().kind, 'ok'); has(r.note().text, 'No personal metadata'); } },
  ],
  'exif-remover': [
    { files: ['exifJpg', 'metaPng', 'metaWebp'], check: (r, { fx }) => {
      const t = r.table().rows; eq(t.length, 3); has(t[0][2], 'EXIF (APP1)'); has(t[0][2], 'Comment'); has(t[1][2], 'tEXt: Author'); has(t[1][2], 'tIME'); has(t[2][2], 'EXIF chunk'); has(t[2][2], 'XMP chunk');
      const [jpg, png, webp] = [0, 1, 2].map((i) => r.file(i)); eq(jpg.name, 'photo-gps-clean.jpg'); eq(png.name, 'meta-clean.png'); eq(webp.name, 'meta-clean.webp');
      for (const f of [jpg, png, webp]) { const s = f.bytes.toString('latin1'); for (const bad of ['Exif', 'TestCam', 'Jane Doe', 'Secret comment', 'shot at home', 'WebPCam', 'xmpmeta', 'tIME']) lacks(s, bad, f.name); }
      const orig = readFileSync(fx.exifJpg); const sos = (b) => b.subarray(b.indexOf(Buffer.from([0xff, 0xda])));
      ok(sos(jpg.bytes).equals(sos(orig)), 'JPEG image data is byte-for-byte unchanged'); eq(jpg.bytes.subarray(2, 10).toString('latin1'), '\xff\xe0\x00\x10JFIF', 'JFIF header kept first');
      const a = PNG.sync.read(readFileSync(fx.metaPng)), b = PNG.sync.read(png.bytes); ok(a.data.equals(b.data), 'PNG pixels identical');
      eq(webp.bytes.readUInt32LE(4), webp.bytes.length - 8, 'RIFF size'); eq(webp.bytes[20] & 0x0c, 0, 'VP8X EXIF/XMP flags cleared');
      if (hasPyCrypto) {
        const out = execFileSync('python3', ['-I', '-c', 'import sys,json\nfrom PIL import Image\nres=[]\nfor p in sys.argv[1:]:\n  im=Image.open(p); im.load(); res.append([im.size, dict(im.getexif()), sorted(k for k in im.info if k not in ("jfif","jfif_version","jfif_unit","jfif_density","dpi","loop","background","duration","timestamp"))])\nprint(json.dumps(res))',
          put('c.jpg', jpg.bytes), put('c.png', png.bytes), put('c.webp', webp.bytes)]).toString();
        const res = JSON.parse(out); eq(JSON.stringify(res), JSON.stringify([[[32, 24], {}, []], [[300, 100], {}, []], [[32, 24], {}, []]]), 'Pillow opens all three and finds no metadata');
      }
    } },
    { files: ['exifJpgRot'], check: (r) => {
      const b = r.file(r.of('file').findIndex((f) => f.name === 'photo-rotated-clean.jpg')).bytes; ok(b.includes(Buffer.from('Exif\0\0')), 'a tiny EXIF block is kept for rotation'); lacks(b.toString('latin1'), 'TestCam'); lacks(b.toString('latin1'), 'Jane');
      if (hasPyCrypto) eq(execFileSync('python3', ['-I', '-c', 'import sys,json\nfrom PIL import Image\nprint(json.dumps(dict(Image.open(sys.argv[1]).getexif())))', put('r.jpg', b)]).toString().trim(), '{"274": 6}', 'only Orientation = 6 remains');
    } },
    { opts: { orient: false }, files: ['exifJpgRot'], check: (r) => ok(!r.file(r.of('file').findIndex((f) => f.name === 'photo-rotated-clean.jpg')).bytes.includes(Buffer.from('Exif\0\0')), 'no EXIF at all') },
    { files: ['plainJpg'], check: (r) => eq(r.table().rows.find((x) => x[0] === 'plain.jpg')[2], 'Nothing to remove') },
  ],
};
let api_prev = null;
function gcd(a, b) { while (b) [a, b] = [b, a % b]; return a; }
