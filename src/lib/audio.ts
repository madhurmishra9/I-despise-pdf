// Audio on the device: decode with the platform, process as plain Float32 arrays, save as WAV
// (or Opus / AAC where the platform can encode them).
import { UserError } from '../tools/common';

export interface Pcm { rate: number; ch: Float32Array[] }
export const dur = (p: Pcm) => (p.ch[0]?.length ?? 0) / p.rate;
export const blank = (rate: number, channels: number, n: number): Pcm => ({ rate, ch: Array.from({ length: channels }, () => new Float32Array(Math.max(0, Math.round(n)))) });

// ---------- decoding ----------
const u32le = (b: Uint8Array, o: number) => b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24) >>> 0;
/** The sample rate stored in the file, so decoding keeps it (the platform would otherwise resample). */
export function nativeRate(b: Uint8Array): number | null {
  const s = (o: number, t: string) => [...t].every((c, i) => b[o + i] === c.charCodeAt(0));
  if (s(0, 'RIFF') && s(8, 'WAVE')) { for (let p = 12; p + 8 < b.length && p < 4096;) { const len = u32le(b, p + 4); if (s(p, 'fmt ')) return u32le(b, p + 12); p += 8 + len + (len & 1); } }
  if (s(0, 'fLaC')) return (b[18] << 12) | (b[19] << 4) | (b[20] >> 4);
  if (s(0, 'OggS')) { for (let i = 0; i < Math.min(b.length - 16, 200); i++) { if (s(i, 'OpusHead')) return 48000; if (b[i] === 1 && s(i + 1, 'vorbis')) return u32le(b, i + 12); } }
  if (b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3) return 48000;
  if (s(4, 'ftyp')) { for (let i = 0; i < Math.min(b.length - 32, 4 * 1048576); i++) if ((b[i] === 0x6d && s(i, 'mp4a')) || s(i, 'Opus') || (s(i, 'alac') && b[i - 4] === 0)) { const r = (b[i + 28] << 8) | b[i + 29]; if (r >= 8000 && r <= 192000) return s(i, 'Opus') ? 48000 : r; } }
  let p = 0; if (s(0, 'ID3')) p = 10 + ((b[6] & 127) << 21 | (b[7] & 127) << 14 | (b[8] & 127) << 7 | (b[9] & 127));
  for (let i = p; i < Math.min(b.length - 4, p + 65536); i++) {
    if (b[i] !== 0xff || (b[i + 1] & 0xe0) !== 0xe0) continue;
    const ver = (b[i + 1] >> 3) & 3, layer = (b[i + 1] >> 1) & 3, ri = (b[i + 2] >> 2) & 3;
    if (layer === 0 && ver !== 1) { /* AAC ADTS */ if ((b[i + 1] & 0xf6) === 0xf0) { const fi = (b[i + 2] >> 2) & 15; return [96000, 88200, 64000, 48000, 44100, 32000, 24000, 22050, 16000, 12000, 11025, 8000, 7350][fi] ?? null; } continue; }
    if (ver === 1 || layer === 0 || ri === 3) continue; const base = [44100, 48000, 32000][ri]; return ver === 3 ? base : ver === 2 ? base / 2 : base / 4;
  }
  return null;
}
export async function decodeAudio(file: Blob, name = 'audio'): Promise<Pcm> {
  if (typeof OfflineAudioContext === 'undefined') throw new UserError('This device can’t process audio');
  const ab = await file.arrayBuffer(); const rate = nativeRate(new Uint8Array(ab, 0, Math.min(ab.byteLength, 4 * 1048576))) ?? 48000;
  const ctx = new OfflineAudioContext(1, 1, Math.max(8000, Math.min(192000, rate)));
  let buf: AudioBuffer;
  try { buf = await ctx.decodeAudioData(ab.slice(0)); }
  catch { throw new UserError(`Couldn’t read any sound in “${name}”. It may have no audio track, or use a format this device can’t play.`); }
  if (!buf.length) throw new UserError(`“${name}” has no sound in it`);
  return { rate: buf.sampleRate, ch: Array.from({ length: buf.numberOfChannels }, (_, i) => buf.getChannelData(i).slice()) };
}

// ---------- encoding ----------
export function wav(p: Pcm, bits: 16 | 24 | 32 = 16): Uint8Array {
  const n = p.ch[0].length, c = p.ch.length, bps = bits / 8, data = n * c * bps; const out = new Uint8Array(44 + data); const v = new DataView(out.buffer);
  const w = (o: number, s: string) => { for (let i = 0; i < s.length; i++) out[o + i] = s.charCodeAt(i); };
  w(0, 'RIFF'); v.setUint32(4, 36 + data, true); w(8, 'WAVE'); w(12, 'fmt '); v.setUint32(16, 16, true); v.setUint16(20, bits === 32 ? 3 : 1, true); v.setUint16(22, c, true);
  v.setUint32(24, p.rate, true); v.setUint32(28, p.rate * c * bps, true); v.setUint16(32, c * bps, true); v.setUint16(34, bits, true); w(36, 'data'); v.setUint32(40, data, true);
  let o = 44;
  for (let i = 0; i < n; i++) for (let k = 0; k < c; k++) {
    const x = Math.max(-1, Math.min(1, p.ch[k][i]));
    if (bits === 32) v.setFloat32(o, p.ch[k][i], true);
    else if (bits === 24) { const s = Math.round(x < 0 ? x * 8388608 : x * 8388607); out[o] = s & 255; out[o + 1] = (s >> 8) & 255; out[o + 2] = (s >> 16) & 255; }
    else v.setInt16(o, Math.round(x < 0 ? x * 32768 : x * 32767), true);
    o += bps;
  }
  return out;
}

/** Which compressed audio this device can make: AAC in .m4a, else Opus in .webm. */
export async function compressedSupport(): Promise<'aac' | 'opus' | null> {
  if (typeof AudioEncoder === 'undefined') return null;
  const ok = async (codec: string) => (await AudioEncoder.isConfigSupported({ codec, sampleRate: 48000, numberOfChannels: 2, bitrate: 128000 }).catch(() => ({ supported: false }))).supported;
  return (await ok('mp4a.40.2')) ? 'aac' : (await ok('opus')) ? 'opus' : null;
}
const OPUS_RATES = [8000, 12000, 16000, 24000, 48000];
/** Feed PCM through an AudioEncoder; chunks go to `sink` with timestamps in microseconds. */
export async function encodeAudioChunks(p: Pcm, codec: 'aac' | 'opus', kbps: number, sink: (c: EncodedAudioChunk, m?: EncodedAudioChunkMetadata) => void, startUs = 0): Promise<Pcm> {
  let src = p; if (codec === 'opus' && !OPUS_RATES.includes(p.rate)) src = await resample(p, 48000); if (codec === 'aac' && ![44100, 48000].includes(src.rate)) src = await resample(src, 48000);
  if (src.ch.length > 2) src = { rate: src.rate, ch: [mix(src), mix(src)] };
  let err: unknown = null; const enc = new AudioEncoder({ output: (c, m) => sink(c, m), error: (e) => { err = e; } });
  enc.configure({ codec: codec === 'aac' ? 'mp4a.40.2' : 'opus', sampleRate: src.rate, numberOfChannels: src.ch.length, bitrate: kbps * 1000 });
  const N = 4096, n = src.ch[0].length;
  for (let i = 0; i < n; i += N) {
    const len = Math.min(N, n - i); const buf = new Float32Array(len * src.ch.length); src.ch.forEach((c, k) => buf.set(c.subarray(i, i + len), k * len));
    const d = new AudioData({ format: 'f32-planar', sampleRate: src.rate, numberOfFrames: len, numberOfChannels: src.ch.length, timestamp: startUs + Math.round((i / src.rate) * 1e6), data: buf });
    enc.encode(d); d.close(); if (enc.encodeQueueSize > 20) await new Promise((r) => setTimeout(r, 0)); if (err) break;
  }
  await enc.flush().catch((e) => { err = e; }); enc.close(); if (err) throw new UserError('This device couldn’t compress the audio');
  return src;
}
export async function compressed(p: Pcm, kbps = 128): Promise<{ bytes: Uint8Array; ext: string; mime: string } | null> {
  const codec = await compressedSupport(); if (!codec) return null;
  const chunks: [EncodedAudioChunk, EncodedAudioChunkMetadata | undefined][] = [];
  const used = await encodeAudioChunks(p, codec, kbps, (c, m) => chunks.push([c, m]));
  if (codec === 'aac') {
    const { Muxer, ArrayBufferTarget } = await import('mp4-muxer'); const m = new Muxer({ target: new ArrayBufferTarget(), audio: { codec: 'aac', numberOfChannels: used.ch.length, sampleRate: used.rate }, fastStart: 'in-memory', firstTimestampBehavior: 'offset' });
    for (const [c, meta] of chunks) m.addAudioChunk(c, meta); m.finalize(); return { bytes: new Uint8Array(m.target.buffer), ext: 'm4a', mime: 'audio/mp4' };
  }
  const { Muxer, ArrayBufferTarget } = await import('webm-muxer'); const m = new Muxer({ target: new ArrayBufferTarget(), audio: { codec: 'A_OPUS', numberOfChannels: used.ch.length, sampleRate: used.rate }, firstTimestampBehavior: 'offset' });
  for (const [c, meta] of chunks) m.addAudioChunk(c, meta); m.finalize(); return { bytes: new Uint8Array(m.target.buffer), ext: 'webm', mime: 'audio/webm' };
}

// ---------- processing ----------
export function mix(p: Pcm): Float32Array { const n = p.ch[0].length; const o = new Float32Array(n); for (const c of p.ch) for (let i = 0; i < n; i++) o[i] += c[i] / p.ch.length; return o; }
export function slice(p: Pcm, a: number, b: number): Pcm { const s = Math.max(0, Math.round(a * p.rate)), e = Math.min(p.ch[0].length, Math.round(b * p.rate)); return { rate: p.rate, ch: p.ch.map((c) => c.slice(s, Math.max(s, e))) }; }
export function gain(p: Pcm, k: number): Pcm { return { rate: p.rate, ch: p.ch.map((c) => c.map((x) => x * k)) }; }
export const db = (x: number) => (x > 0 ? 20 * Math.log10(x) : -Infinity);
export const fromDb = (d: number) => 10 ** (d / 20);
export function peak(p: Pcm) { let m = 0; for (const c of p.ch) for (const x of c) { const a = Math.abs(x); if (a > m) m = a; } return m; }
export function rms(p: Pcm) { let s = 0, n = 0; for (const c of p.ch) for (const x of c) { s += x * x; n++; } return n ? Math.sqrt(s / n) : 0; }
export type Curve = 'linear' | 'exp' | 'log' | 'scurve';
const curveAt = (t: number, c: Curve) => (c === 'exp' ? t * t : c === 'log' ? Math.sqrt(t) : c === 'scurve' ? 0.5 - 0.5 * Math.cos(Math.PI * t) : t);
export function fade(p: Pcm, inS: number, outS: number, curve: Curve = 'linear'): Pcm {
  const n = p.ch[0].length; const fi = Math.min(n, Math.round(inS * p.rate)), fo = Math.min(n, Math.round(outS * p.rate));
  return { rate: p.rate, ch: p.ch.map((c) => { const o = c.slice(); for (let i = 0; i < fi; i++) o[i] *= curveAt(i / fi, curve); for (let i = 0; i < fo; i++) o[n - 1 - i] *= curveAt(i / fo, curve); return o; }) };
}
export const reverse = (p: Pcm): Pcm => ({ rate: p.rate, ch: p.ch.map((c) => c.slice().reverse()) });
/** A soft limiter that keeps peaks under `ceil` (linear) with a short look-ahead. */
export function limit(p: Pcm, ceil = fromDb(-1)): Pcm {
  const n = p.ch[0].length; const look = Math.max(1, Math.round(p.rate * 0.005)), rel = Math.exp(-1 / (p.rate * 0.08)); const g = new Float32Array(n); let cur = 1;
  const need = new Float32Array(n); for (let i = 0; i < n; i++) { let m = 0; for (const c of p.ch) m = Math.max(m, Math.abs(c[i])); need[i] = m > ceil ? ceil / m : 1; }
  // Minimum over the look-ahead window, then smooth release.
  const win = new Float32Array(n); for (let i = n - 1; i >= 0; i--) { let m = need[i]; for (let j = 1; j <= look && i + j < n; j++) if (need[i + j] < m) m = need[i + j]; win[i] = m; }
  for (let i = 0; i < n; i++) { cur = win[i] < cur ? win[i] : win[i] + (cur - win[i]) * rel; g[i] = cur; }
  return { rate: p.rate, ch: p.ch.map((c) => c.map((x, i) => Math.max(-ceil, Math.min(ceil, x * g[i])))) };
}

/** High-quality resampling (and speed change, when `rateChange` ≠ 1) using the platform's resampler. */
export async function resample(p: Pcm, to: number, rateChange = 1): Promise<Pcm> {
  if (to === p.rate && rateChange === 1) return p;
  const n = Math.max(1, Math.round((p.ch[0].length / p.rate / rateChange) * to)); const ctx = new OfflineAudioContext(p.ch.length, n, to);
  const buf = ctx.createBuffer(p.ch.length, p.ch[0].length, p.rate); p.ch.forEach((c, i) => buf.copyToChannel(c as Float32Array<ArrayBuffer>, i));
  const src = ctx.createBufferSource(); src.buffer = buf; src.playbackRate.value = rateChange; src.connect(ctx.destination); src.start(); const r = await ctx.startRendering();
  return { rate: to, ch: Array.from({ length: r.numberOfChannels }, (_, i) => r.getChannelData(i).slice()) };
}

/** Change tempo without changing pitch (WSOLA). factor 2 = twice as fast. */
export function stretch(p: Pcm, factor: number): Pcm {
  if (Math.abs(factor - 1) < 1e-6) return p;
  const N = Math.round(p.rate * 0.05) & ~1, Hs = N / 2, tol = Math.round(p.rate * 0.012); const n = p.ch[0].length; const outN = Math.round(n / factor);
  const win = new Float32Array(N); for (let i = 0; i < N; i++) win[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N);
  const m = mix(p); const out = p.ch.map(() => new Float32Array(outN + N)); const norm = new Float32Array(outN + N);
  let prev = 0; // where the previous frame was taken from
  for (let o = 0; o < outN; o += Hs) {
    const ideal = Math.round(o * factor); let best = Math.max(0, Math.min(n - N, ideal));
    if (o > 0) {
      // Pick the frame start near `ideal` whose first half best continues the previous frame's second half.
      const ref = prev + Hs; let bestC = -Infinity; const lo = Math.max(0, ideal - tol), hi = Math.min(n - N, ideal + tol);
      for (let s = lo; s <= hi; s += 2) { let c = 0; for (let j = 0; j < Hs; j += 4) c += m[s + j] * (m[ref + j] ?? 0); if (c > bestC) { bestC = c; best = s; } }
    }
    if (best + N > n) best = Math.max(0, n - N);
    for (let k = 0; k < p.ch.length; k++) { const c = p.ch[k], d = out[k]; for (let j = 0; j < N && best + j < n; j++) d[o + j] += c[best + j] * win[j]; }
    for (let j = 0; j < N; j++) norm[o + j] += win[j]; prev = best;
  }
  return { rate: p.rate, ch: out.map((d) => { const r = d.subarray(0, outN); for (let i = 0; i < outN; i++) r[i] = norm[i] > 1e-3 ? r[i] / norm[i] : r[i]; return r.slice(); }) };
}

// ---------- loudness (ITU-R BS.1770-4) ----------
function biquad(x: Float32Array, b: number[], a: number[]): Float32Array {
  const y = new Float32Array(x.length); let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  for (let i = 0; i < x.length; i++) { const v = b[0] * x[i] + b[1] * x1 + b[2] * x2 - a[1] * y1 - a[2] * y2; x2 = x1; x1 = x[i]; y2 = y1; y1 = v; y[i] = v; } return y;
}
function kFilters(rate: number) {
  // The two stages of the K-weighting filter, designed for any sample rate.
  const shelf = () => { const G = 3.99984385397, Q = 0.7071752369554193, fc = 1681.9744509555319; const A = 10 ** (G / 40), w = (2 * Math.PI * fc) / rate, al = Math.sin(w) / (2 * Q), c = Math.cos(w);
    const b0 = A * ((A + 1) + (A - 1) * c + 2 * Math.sqrt(A) * al), b1 = -2 * A * ((A - 1) + (A + 1) * c), b2 = A * ((A + 1) + (A - 1) * c - 2 * Math.sqrt(A) * al), a0 = (A + 1) - (A - 1) * c + 2 * Math.sqrt(A) * al, a1 = 2 * ((A - 1) - (A + 1) * c), a2 = (A + 1) - (A - 1) * c - 2 * Math.sqrt(A) * al;
    return [[b0 / a0, b1 / a0, b2 / a0], [1, a1 / a0, a2 / a0]]; };
  const hp = () => { const Q = 0.5003270373253953, fc = 38.13547087613982; const w = (2 * Math.PI * fc) / rate, al = Math.sin(w) / (2 * Q), c = Math.cos(w); const a0 = 1 + al;
    return [[(1 + c) / 2 / a0, -(1 + c) / a0, (1 + c) / 2 / a0], [1, (-2 * c) / a0, (1 - al) / a0]]; };
  return [shelf(), hp()];
}
/** Integrated loudness in LUFS (gated), plus loudness range helpers. */
export function lufs(p: Pcm): number {
  const [s, h] = kFilters(p.rate); const chans = p.ch.slice(0, 5).map((c) => biquad(biquad(c, s[0], s[1]), h[0], h[1])); const wts = chans.map((_, i) => (i >= 3 ? 1.41 : 1));
  const blk = Math.round(0.4 * p.rate), step = Math.round(0.1 * p.rate); const n = p.ch[0].length; const zs: number[] = [];
  for (let st = 0; st + blk <= n; st += step) { let z = 0; chans.forEach((c, k) => { let q = 0; for (let i = st; i < st + blk; i++) q += c[i] * c[i]; z += wts[k] * (q / blk); }); zs.push(z); }
  if (!zs.length) { let z = 0; chans.forEach((c, k) => { let q = 0; for (const x of c) q += x * x; z += wts[k] * (q / Math.max(1, c.length)); }); zs.push(z); }
  const L = (z: number) => -0.691 + 10 * Math.log10(z);
  const abs = zs.filter((z) => L(z) > -70); if (!abs.length) return -Infinity;
  const rel = L(abs.reduce((a, b) => a + b, 0) / abs.length) - 10; const g = abs.filter((z) => L(z) > rel); return L(g.reduce((a, b) => a + b, 0) / g.length);
}

// ---------- FFT ----------
export function fft(re: Float32Array, im: Float32Array) {
  const n = re.length; for (let i = 1, j = 0; i < n; i++) { let bit = n >> 1; for (; j & bit; bit >>= 1) j ^= bit; j ^= bit; if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]]; } }
  for (let len = 2; len <= n; len <<= 1) { const a = (-2 * Math.PI) / len, wr = Math.cos(a), wi = Math.sin(a); for (let i = 0; i < n; i += len) { let cr = 1, ci = 0; for (let j = 0; j < len / 2; j++) { const ur = re[i + j], ui = im[i + j], vr = re[i + j + len / 2] * cr - im[i + j + len / 2] * ci, vi = re[i + j + len / 2] * ci + im[i + j + len / 2] * cr; re[i + j] = ur + vr; im[i + j] = ui + vi; re[i + j + len / 2] = ur - vr; im[i + j + len / 2] = ui - vi; const t = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = t; } } }
}
/** The strongest frequency (Hz) in a mono signal, with sub-bin accuracy. */
export function dominant(x: Float32Array, rate: number): number {
  const N = 1 << Math.min(16, Math.ceil(Math.log2(Math.min(x.length, 65536)))); const re = new Float32Array(N), im = new Float32Array(N); const off = Math.max(0, (x.length - N) >> 1);
  for (let i = 0; i < N && off + i < x.length; i++) re[i] = x[off + i] * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N)); fft(re, im);
  let k = 1, m = 0; for (let i = 1; i < N / 2; i++) { const v = re[i] * re[i] + im[i] * im[i]; if (v > m) { m = v; k = i; } }
  const mag = (i: number) => Math.sqrt(re[i] * re[i] + im[i] * im[i]); const a = mag(k - 1), b = mag(k), c = mag(k + 1); const d = (a - c) / (2 * (a - 2 * b + c) || 1);
  return ((k + (Number.isFinite(d) ? d : 0)) * rate) / N;
}

// ---------- generators ----------
export type Wave = 'sine' | 'square' | 'sawtooth' | 'triangle';
export function osc(type: Wave, phase: number) { const t = phase - Math.floor(phase); return type === 'sine' ? Math.sin(2 * Math.PI * t) : type === 'square' ? (t < 0.5 ? 1 : -1) : type === 'sawtooth' ? 2 * t - 1 : 1 - 4 * Math.abs(t - 0.5); }
export function tone(rate: number, seconds: number, freq: (t: number) => number, type: Wave = 'sine', amp = 0.5): Float32Array {
  const n = Math.round(rate * seconds); const o = new Float32Array(n); let ph = 0; for (let i = 0; i < n; i++) { o[i] = amp * osc(type, ph); ph += freq(i / rate) / rate; } return o;
}
export function noise(rate: number, seconds: number, color: 'white' | 'pink' | 'brown', amp = 0.5, seed = 1): Float32Array {
  const n = Math.round(rate * seconds); const o = new Float32Array(n); let s = seed >>> 0 || 1; const rnd = () => { s ^= s << 13; s >>>= 0; s ^= s >> 17; s ^= s << 5; s >>>= 0; return (s / 4294967296) * 2 - 1; };
  let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0, last = 0;
  for (let i = 0; i < n; i++) {
    const w = rnd();
    if (color === 'white') o[i] = w;
    else if (color === 'pink') { b0 = 0.99886 * b0 + w * 0.0555179; b1 = 0.99332 * b1 + w * 0.0750759; b2 = 0.969 * b2 + w * 0.153852; b3 = 0.8665 * b3 + w * 0.3104856; b4 = 0.55 * b4 + w * 0.5329522; b5 = -0.7616 * b5 - w * 0.016898; o[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.11; b6 = w * 0.115926; }
    else { last = (last + 0.02 * w) / 1.02; o[i] = last * 3.5; }
  }
  let m = 0; for (const x of o) m = Math.max(m, Math.abs(x)); const k = m ? amp / m : 0; for (let i = 0; i < n; i++) o[i] *= k; return o;
}
export const DTMF: Record<string, [number, number]> = { 1: [697, 1209], 2: [697, 1336], 3: [697, 1477], A: [697, 1633], 4: [770, 1209], 5: [770, 1336], 6: [770, 1477], B: [770, 1633], 7: [852, 1209], 8: [852, 1336], 9: [852, 1477], C: [852, 1633], '*': [941, 1209], 0: [941, 1336], '#': [941, 1477], D: [941, 1633] };
/** Short fades at both ends stop clicks. */
export function declick(x: Float32Array, rate: number, ms = 5) { const k = Math.min(x.length >> 1, Math.round((rate * ms) / 1000)); for (let i = 0; i < k; i++) { const g = i / k; x[i] *= g; x[x.length - 1 - i] *= g; } return x; }
