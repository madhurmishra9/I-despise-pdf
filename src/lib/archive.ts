// Read ZIP, TAR, TAR.GZ and GZ archives in memory, safely.
// - Paths are cleaned: no absolute paths, no "..", no drive letters (no "zip slip").
// - Sizes are checked before anything is unpacked, so a "zip bomb" is refused, not unpacked.
import { UserError } from '../tools/common';

export interface Entry {
  /** Cleaned path, always relative, with "/" separators. */
  path: string;
  /** The path exactly as stored, when cleaning changed it. */
  raw?: string;
  dir: boolean;
  size: number;
  /** Compressed size (ZIP only). */
  csize?: number;
  method?: string;
  date?: Date;
  encrypted?: boolean;
  /** Unix permission bits, when stored. */
  mode?: number;
  link?: string;
  data: () => Promise<Uint8Array>;
}
export interface Archive { kind: 'zip' | 'tar' | 'tar.gz' | 'gz'; entries: Entry[]; comment?: string; notes: string[] }

/** Most we unpack at once: 1 GiB in total, which keeps a phone from running out of memory. */
export const MAX_TOTAL = 1024 * 1024 * 1024;
const MAX_RATIO = 1000;

export function cleanPath(p: string): string {
  const parts = p.replace(/\\/g, '/').replace(/^[a-zA-Z]:/, '').split('/');
  const out: string[] = [];
  for (const s of parts) { if (!s || s === '.') continue; if (s === '..') { out.pop(); continue; } out.push(s.replace(/[\u0000-\u001f]/g, '_')); }
  return out.join('/');
}

const u16 = (b: Uint8Array, o: number) => b[o] | (b[o + 1] << 8);
const u32 = (b: Uint8Array, o: number) => (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16)) + b[o + 3] * 0x1000000;
const u64 = (b: Uint8Array, o: number) => u32(b, o) + u32(b, o + 4) * 0x100000000;
const utf8 = new TextDecoder('utf-8', { fatal: false });
// IBM code page 437, used by old ZIP tools for names without the UTF-8 flag (upper half only).
const CP437 = 'ÇüéâäàåçêëèïîìÄÅÉæÆôöòûùÿÖÜ¢£¥₧ƒáíóúñÑªº¿⌐¬½¼¡«»░▒▓│┤╡╢╖╕╣║╗╝╜╛┐└┴┬├─┼╞╟╚╔╩╦╠═╬╧╨╤╥╙╘╒╓╫╪┘┌█▄▌▐▀αßΓπΣσµτΦΘΩδ∞φε∩≡±≥≤⌠⌡÷≈°∙·√ⁿ²■ ';
function name437(b: Uint8Array) {
  // Most tools write UTF-8 without setting the flag; only fall back when it isn't valid UTF-8.
  try { return new TextDecoder('utf-8', { fatal: true }).decode(b); } catch { let s = ''; for (const c of b) s += c < 128 ? String.fromCharCode(c) : CP437[c - 128]; return s; }
}
const dosDate = (t: number, d: number) => { const y = ((d >> 9) & 127) + 1980, m = (d >> 5) & 15, day = d & 31; if (!m || !day) return undefined; return new Date(y, m - 1, day, (t >> 11) & 31, (t >> 5) & 63, (t & 31) * 2); };
const METHODS: Record<number, string> = { 0: 'Stored', 8: 'Deflate', 9: 'Deflate64', 12: 'BZIP2', 14: 'LZMA', 93: 'Zstandard', 95: 'XZ', 98: 'PPMd', 99: 'AES' };

function readZip(b: Uint8Array): Archive {
  // Find the end-of-central-directory record (it may be followed by a comment of up to 64 KB).
  let e = -1; for (let i = b.length - 22; i >= Math.max(0, b.length - 22 - 65535); i--) if (b[i] === 0x50 && b[i + 1] === 0x4b && b[i + 2] === 5 && b[i + 3] === 6) { e = i; break; }
  if (e < 0) throw new UserError('This ZIP file is damaged or incomplete: its table of contents is missing');
  let count = u16(b, e + 10), cdSize = u32(b, e + 12), cdOff = u32(b, e + 16); const clen = u16(b, e + 20);
  const comment = clen ? utf8.decode(b.subarray(e + 22, e + 22 + clen)) : undefined;
  if (count === 0xffff || cdOff === 0xffffffff) {
    const l = e - 20; if (l >= 0 && u32(b, l) === 0x07064b50) { const z = u64(b, l + 8); if (u32(b, z) === 0x06064b50) { count = u64(b, z + 32); cdSize = u64(b, z + 40); cdOff = u64(b, z + 48); } }
  }
  if (cdOff + cdSize > b.length) throw new UserError('This ZIP file is incomplete — it may not have finished downloading');
  const entries: Entry[] = []; const notes: string[] = []; let p = cdOff;
  for (let n = 0; n < count && p + 46 <= b.length; n++) {
    if (u32(b, p) !== 0x02014b50) throw new UserError('This ZIP file is damaged: its table of contents is broken');
    const flags = u16(b, p + 8), method = u16(b, p + 10), time = u16(b, p + 12), date = u16(b, p + 14);
    let csize = u32(b, p + 20), size = u32(b, p + 24); const nl = u16(b, p + 28), xl = u16(b, p + 30), cl = u16(b, p + 32); const ext = u32(b, p + 38); let lho = u32(b, p + 42);
    const nameB = b.subarray(p + 46, p + 46 + nl); const raw = flags & 0x800 ? utf8.decode(nameB) : name437(nameB);
    // ZIP64 sizes live in an extra field.
    for (let x = p + 46 + nl; x + 4 <= p + 46 + nl + xl;) { const id = u16(b, x), len = u16(b, x + 2); if (id === 1) { let q = x + 4; if (size === 0xffffffff) { size = u64(b, q); q += 8; } if (csize === 0xffffffff) { csize = u64(b, q); q += 8; } if (lho === 0xffffffff) lho = u64(b, q); } x += 4 + len; }
    p += 46 + nl + xl + cl;
    const dir = raw.endsWith('/') || raw.endsWith('\\'); const path = cleanPath(raw); if (!path) continue;
    const mode = (ext >>> 16) & 0xffff; const isLink = (mode & 0xf000) === 0xa000; const encrypted = !!(flags & 1);
    const at = lho;
    entries.push({ path, raw: path !== raw.replace(/\\/g, '/').replace(/\/$/, '') ? raw : undefined, dir, size, csize, method: METHODS[method] ?? `Method ${method}`, date: dosDate(time, date), encrypted, mode: mode & 0o7777 || undefined, link: undefined,
      data: async () => {
        if (dir) return new Uint8Array(0);
        if (encrypted) throw new UserError(`“${path}” is password-protected, which this app can’t open`);
        if (u32(b, at) !== 0x04034b50) throw new UserError(`“${path}” is damaged in the archive`);
        const start = at + 30 + u16(b, at + 26) + u16(b, at + 28); const comp = b.subarray(start, start + csize);
        if (method === 0) return comp.slice();
        if (method !== 8) throw new UserError(`“${path}” uses ${METHODS[method] ?? `compression method ${method}`}, which this app can’t unpack`);
        const { inflateSync } = await import('fflate'); return inflateSync(comp, { out: new Uint8Array(size) });
      } });
    if (isLink) entries[entries.length - 1].link = '(symbolic link)';
  }
  if (entries.some((x) => x.raw)) notes.push('Some paths tried to reach outside the archive (“..” or a leading “/”). They were made safe.');
  if (entries.some((x) => x.encrypted)) notes.push('Some files are password-protected and can’t be opened here.');
  return { kind: 'zip', entries, comment, notes };
}

function readTar(b: Uint8Array, kind: 'tar' | 'tar.gz'): Archive {
  const entries: Entry[] = []; const notes: string[] = []; let p = 0; let longName: string | null = null; let pax: Record<string, string> = {};
  const str = (o: number, n: number) => { let e = o; while (e < o + n && b[e]) e++; return utf8.decode(b.subarray(o, e)); };
  const oct = (o: number, n: number) => { if (b[o] & 0x80) { let v = 0; for (let i = 1; i < n; i++) v = v * 256 + b[o + i]; return v; } return parseInt(str(o, n).trim() || '0', 8) || 0; };
  while (p + 512 <= b.length) {
    if (b.subarray(p, p + 512).every((x) => x === 0)) break;
    const size = oct(p + 124, 12); const type = String.fromCharCode(b[p + 156] || 48); const body = p + 512; const next = body + Math.ceil(size / 512) * 512;
    if (body + size > b.length) { notes.push('The archive ends early — the last file may be incomplete.'); }
    if (type === 'L') { longName = str(body, size); p = next; continue; }
    if (type === 'x' || type === 'g') { const t = utf8.decode(b.subarray(body, body + size)); for (const line of t.split('\n')) { const m = /^\d+ ([^=]+)=(.*)$/.exec(line); if (m && type === 'x') pax[m[1]] = m[2]; } p = next; continue; }
    const prefix = b[p + 257] === 0x75 && str(p + 257, 6) === 'ustar' ? str(p + 345, 155) : '';
    const raw = pax.path ?? longName ?? (prefix ? `${prefix}/${str(p, 100)}` : str(p, 100)); longName = null;
    const fsize = pax.size ? Number(pax.size) : size; const mtime = pax.mtime ? Number(pax.mtime) : oct(p + 136, 12); pax = {};
    const path = cleanPath(raw); const dir = type === '5' || raw.endsWith('/'); const at = body;
    if (path && (type === '0' || type === '\0' || type === '5' || type === '7' || type === '2' || type === '1')) {
      entries.push({ path, raw: path !== raw.replace(/\/$/, '') ? raw : undefined, dir, size: dir ? 0 : fsize, date: mtime ? new Date(mtime * 1000) : undefined, mode: oct(p + 100, 8) & 0o7777 || undefined,
        link: type === '2' || type === '1' ? str(p + 157, 100) : undefined, data: async () => b.slice(at, Math.min(b.length, at + fsize)) });
    }
    p = next;
  }
  if (!entries.length && (b.length < 512 || str(257, 5) !== 'ustar')) throw new UserError('This doesn’t look like a TAR archive');
  if (entries.some((x) => x.raw)) notes.push('Some paths tried to reach outside the archive (“..” or a leading “/”). They were made safe.');
  if (entries.some((x) => x.link)) notes.push('Links inside the archive are listed but not followed.');
  return { kind, entries, notes };
}

/** The size a .gz file says it unpacks to (the last 4 bytes; modulo 4 GiB). */
const gzSize = (b: Uint8Array) => u32(b, b.length - 4);
function gzName(b: Uint8Array) { if (!(b[3] & 8)) return null; let o = 10; if (b[3] & 4) o += 2 + u16(b, 10); let e = o; while (e < b.length && b[e]) e++; return utf8.decode(b.subarray(o, e)); }

export async function readArchive(bytes: Uint8Array, fileName: string): Promise<Archive> {
  const b = bytes;
  if (b[0] === 0x50 && b[1] === 0x4b) { const a = readZip(b); guard(a, b.length); return a; }
  if (b[0] === 0x1f && b[1] === 0x8b) {
    const claimed = gzSize(b); if (claimed > MAX_TOTAL || (b.length > 1024 && claimed / b.length > MAX_RATIO)) throw new UserError(`This archive would unpack to ${(claimed / 1048576).toFixed(0)} MB — too much to open safely on this device`);
    const { gunzipSync } = await import('fflate'); let inner: Uint8Array;
    try { inner = gunzipSync(b); } catch { throw new UserError('This .gz file is damaged or incomplete'); }
    if ((inner.length >= 512 && String.fromCharCode(...inner.subarray(257, 262)) === 'ustar') || /\.(tgz|tar\.gz)$/i.test(fileName)) { const a = readTar(inner, 'tar.gz'); if (a.entries.length) return a; }
    const name = cleanPath(gzName(b) ?? fileName.replace(/\.(gz|tgz)$/i, '')) || 'file';
    return { kind: 'gz', entries: [{ path: name, dir: false, size: inner.length, data: async () => inner }], notes: [] };
  }
  if ((b.length >= 512 && String.fromCharCode(...b.subarray(257, 262)) === 'ustar') || /\.tar$/i.test(fileName)) return readTar(b, 'tar');
  if (b[0] === 0x37 && b[1] === 0x7a && b[2] === 0xbc) throw new UserError('This is a 7-Zip archive. This app opens ZIP, TAR, TAR.GZ and GZ archives.');
  if (b[0] === 0x52 && b[1] === 0x61 && b[2] === 0x72 && b[3] === 0x21) throw new UserError('This is a RAR archive. This app opens ZIP, TAR, TAR.GZ and GZ archives.');
  throw new UserError('This isn’t an archive this app can open (ZIP, TAR, TAR.GZ or GZ)');
}

function guard(a: Archive, packed: number) {
  const total = a.entries.reduce((s, e) => s + e.size, 0);
  if (total > MAX_TOTAL) throw new UserError(`This archive would unpack to ${(total / 1073741824).toFixed(1)} GB — too much to open safely on this device`);
  if (packed > 0 && total / packed > MAX_RATIO && total > 50 * 1048576) throw new UserError('This archive expands more than 1000 times — it looks like a “zip bomb”, so it wasn’t opened');
}

/** A simple folder tree for display: lines like "├─ docs/ (3 files, 12 KB)". */
export function tree(entries: { path: string; size: number; dir?: boolean }[], fmt: (n: number) => string, maxLines = 400): string {
  interface Node { kids: Map<string, Node>; size: number; files: number; leaf?: boolean }
  const root: Node = { kids: new Map(), size: 0, files: 0 };
  for (const e of entries) {
    const parts = e.path.split('/'); let n = root; n.size += e.size; if (!e.dir) n.files++;
    parts.forEach((s, i) => { let k = n.kids.get(s); if (!k) { k = { kids: new Map(), size: 0, files: 0 }; n.kids.set(s, k); } n = k; if (i === parts.length - 1 && !e.dir) { n.leaf = true; n.size = e.size; } else { n.size += e.size; if (!e.dir) n.files++; } });
  }
  const out: string[] = [];
  const walk = (n: Node, pre: string) => {
    const kids = [...n.kids.entries()].sort(([a, x], [b, y]) => (+!!x.leaf - +!!y.leaf) || a.localeCompare(b));
    kids.forEach(([name, k], i) => { if (out.length >= maxLines) return; const last = i === kids.length - 1; out.push(`${pre}${last ? '└─ ' : '├─ '}${k.leaf ? `${name}  ${fmt(k.size)}` : `${name}/  (${k.files} file${k.files === 1 ? '' : 's'}, ${fmt(k.size)})`}`); if (!k.leaf) walk(k, pre + (last ? '   ' : '│  ')); });
  };
  walk(root, ''); if (out.length >= maxLines) out.push(`… and more (showing the first ${maxLines} lines)`);
  return out.join('\n');
}
