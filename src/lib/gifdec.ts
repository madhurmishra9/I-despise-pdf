// A small GIF decoder: every frame composited as it is shown, with its delay.
// Written here because not every platform offers ImageDecoder (Safari doesn't).
export interface GifFrame { rgba: Uint8ClampedArray; delay: number; x: number; y: number; w: number; h: number; disposal: number }
export interface Gif { width: number; height: number; loop: number | null; frames: GifFrame[]; comments: string[] }

function lzw(data: Uint8Array, minSize: number, count: number): Uint8Array {
  const out = new Uint8Array(count); const clear = 1 << minSize, eoi = clear + 1;
  const prefix = new Int16Array(4096), suffix = new Uint8Array(4096), first = new Uint8Array(4096), length = new Uint16Array(4096);
  for (let i = 0; i < clear; i++) { prefix[i] = -1; suffix[i] = i; first[i] = i; length[i] = 1; }
  let size = minSize + 1, mask = (1 << size) - 1, next = eoi + 1, prev = -1;
  let o = 0, acc = 0, bits = 0, p = 0;
  while (o < count) {
    while (bits < size) { if (p >= data.length) return out; acc |= data[p++] << bits; bits += 8; }
    const code = acc & mask; acc >>>= size; bits -= size;
    if (code === clear) { size = minSize + 1; mask = (1 << size) - 1; next = eoi + 1; prev = -1; continue; }
    if (code === eoi) break;
    if (prev < 0) { if (code >= clear) break; out[o++] = code; prev = code; continue; }
    if (code > next) break; // corrupt data
    // New dictionary entry: the previous string plus the first byte of this one.
    if (next < 4096) { prefix[next] = prev; suffix[next] = code < next ? first[code] : first[prev]; first[next] = first[prev]; length[next] = length[prev] + 1; next++; if (next > mask && size < 12) { size++; mask = (1 << size) - 1; } }
    let c = code; const L = length[c]; let pos = o + L - 1;
    while (c >= 0) { if (pos < count) out[pos] = suffix[c]; pos--; c = prefix[c]; }
    o += L; prev = code;
  }
  return out;
}

export function decodeGif(b: Uint8Array): Gif {
  if (!(b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46)) throw new Error('not a GIF');
  const W = b[6] | (b[7] << 8), H = b[8] | (b[9] << 8); let p = 13; let gct: Uint8Array | null = null; const bg = b[11];
  if (b[10] & 0x80) { const n = 3 * (1 << ((b[10] & 7) + 1)); gct = b.subarray(p, p + n); p += n; }
  const canvas = new Uint8ClampedArray(W * H * 4); const frames: GifFrame[] = []; const comments: string[] = []; let loop: number | null = null;
  let delay = 0, trans = -1, disposal = 0; void bg;
  const sub = () => { const parts: Uint8Array[] = []; let n = 0; while (p < b.length) { const s = b[p++]; if (!s) break; parts.push(b.subarray(p, p + s)); n += s; p += s; } const o = new Uint8Array(n); let k = 0; for (const x of parts) { o.set(x, k); k += x.length; } return o; };
  while (p < b.length) {
    const t = b[p++];
    if (t === 0x3b) break;
    if (t === 0x21) {
      const label = b[p++];
      if (label === 0xf9) { const blk = sub(); disposal = (blk[0] >> 2) & 7; delay = (blk[1] | (blk[2] << 8)) * 10; trans = blk[0] & 1 ? blk[3] : -1; }
      else if (label === 0xff) { const app = String.fromCharCode(...b.subarray(p + 1, p + 12)); const blk = sub(); if (app.startsWith('NETSCAPE2.0') || app.startsWith('ANIMEXTS1.0')) { const d = blk.subarray(11); if (d[0] === 1) loop = d[1] | (d[2] << 8); } }
      else if (label === 0xfe) comments.push(new TextDecoder('latin1').decode(sub()));
      else sub();
      continue;
    }
    if (t !== 0x2c) break;
    const x = b[p] | (b[p + 1] << 8), y = b[p + 2] | (b[p + 3] << 8), w = b[p + 4] | (b[p + 5] << 8), h = b[p + 6] | (b[p + 7] << 8), fl = b[p + 8]; p += 9;
    let ct = gct; if (fl & 0x80) { const n = 3 * (1 << ((fl & 7) + 1)); ct = b.subarray(p, p + n); p += n; }
    const interlaced = !!(fl & 0x40); const min = b[p++]; const idx = lzw(sub(), min, w * h);
    const before = disposal === 3 ? canvas.slice() : null;
    const rowOf = (r: number) => { if (!interlaced) return r; const g1 = Math.ceil(h / 8), g2 = Math.ceil((h - 4) / 8), g3 = Math.ceil((h - 2) / 4); return r < g1 ? r * 8 : r < g1 + g2 ? 4 + (r - g1) * 8 : r < g1 + g2 + g3 ? 2 + (r - g1 - g2) * 4 : 1 + (r - g1 - g2 - g3) * 2; };
    for (let r = 0; r < h; r++) { const yy = y + rowOf(r); if (yy >= H) continue; for (let c = 0; c < w; c++) { const xx = x + c; if (xx >= W) continue; const k = idx[r * w + c]; if (k === trans || !ct) continue; const o = (yy * W + xx) * 4; canvas[o] = ct[k * 3]; canvas[o + 1] = ct[k * 3 + 1]; canvas[o + 2] = ct[k * 3 + 2]; canvas[o + 3] = 255; } }
    frames.push({ rgba: canvas.slice(), delay, x, y, w, h, disposal });
    if (disposal === 2) for (let r = y; r < Math.min(H, y + h); r++) canvas.fill(0, (r * W + x) * 4, (r * W + Math.min(W, x + w)) * 4);
    else if (disposal === 3 && before) canvas.set(before);
    delay = 0; trans = -1; disposal = 0;
  }
  return { width: W, height: H, loop, frames, comments };
}
