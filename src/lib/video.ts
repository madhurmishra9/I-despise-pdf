// Video on the device. Frames are decoded with WebCodecs from our own demuxer (fast, exact) or,
// for codecs that can't be decoded that way, by seeking the platform's video player. They are
// re-encoded with WebCodecs and packed with mp4-muxer / webm-muxer. Nothing leaves the device.
import { UserError } from '../tools/common';
import { decodeAudio, encodeAudioChunks, type Pcm } from './audio';
import { demux, type Demuxed } from './demux';
import type { InputFile } from './files';

export interface Video { f: InputFile; dm: Demuxed | null; el: HTMLVideoElement | null; url: string; w: number; h: number; dur: number; fps: number; rotation: number; decodable: boolean; close(): void }
export const canEncodeVideo = () => typeof VideoEncoder !== 'undefined' && typeof VideoFrame !== 'undefined';

function element(url: string): Promise<HTMLVideoElement | null> {
  return new Promise((res) => {
    const v = document.createElement('video'); v.muted = true; v.playsInline = true; v.preload = 'auto'; v.crossOrigin = 'anonymous';
    const t = setTimeout(() => res(null), 15000);
    v.onloadeddata = async () => {
      clearTimeout(t);
      if (!Number.isFinite(v.duration)) { await new Promise<void>((r) => { v.ontimeupdate = () => { v.ontimeupdate = null; r(); }; v.currentTime = 1e9; setTimeout(r, 3000); }); v.currentTime = 0; }
      res(v);
    };
    v.onerror = () => { clearTimeout(t); res(null); }; v.src = url; v.load();
  });
}
export async function openVideo(f: InputFile): Promise<Video> {
  if (f.size > 1536 * 1048576) throw new UserError('This video is over 1.5 GB — too big to edit on this device. Trim it on a computer first.');
  const bytes = await f.bytes(); const dm = demux(bytes); const url = URL.createObjectURL(f.file);
  let decodable = false; const vt = dm?.video;
  if (vt && typeof VideoDecoder !== 'undefined' && vt.samples.length) decodable = !!(await VideoDecoder.isConfigSupported(cfg(dm!)).catch(() => ({ supported: false }))).supported;
  const el = decodable && dm?.duration ? null : await element(url);
  if (!decodable && !el) { URL.revokeObjectURL(url); throw new UserError(`“${f.name}” can’t be played on this device${vt ? ` (its video is ${vt.fourcc})` : ''}. Try converting it to MP4 (H.264) first.`); }
  const rot = vt?.rotation ?? 0; const cw = vt?.width || el?.videoWidth || 0, ch = vt?.height || el?.videoHeight || 0;
  const [w, h] = el && el.videoWidth ? [el.videoWidth, el.videoHeight] : rot % 180 ? [ch, cw] : [cw, ch];
  const dur = dm?.duration || el?.duration || 0; if (!w || !h) { URL.revokeObjectURL(url); throw new UserError(`“${f.name}” has no picture in it`); }
  return { f, dm, el, url, w, h, dur, fps: vt?.fps && vt.fps > 1 && vt.fps < 241 ? (Math.abs(vt.fps - Math.round(vt.fps)) < 0.01 ? Math.round(vt.fps) : vt.fps) : 30, rotation: rot, decodable, close: () => { URL.revokeObjectURL(url); el?.removeAttribute('src'); } };
}
function cfg(dm: Demuxed): VideoDecoderConfig { const v = dm.video!; return { codec: v.codec, description: v.description, codedWidth: v.width, codedHeight: v.height }; }

/** Calls `cb` with the frame shown at each time (seconds, ascending), drawn upright on a canvas. */
export async function eachFrame(v: Video, times: number[], cb: (c: HTMLCanvasElement, i: number) => Promise<void> | void, progress?: (f: number) => void): Promise<void> {
  if (!times.length) return;
  const c = document.createElement('canvas'); c.width = v.w; c.height = v.h; const g = c.getContext('2d', { willReadFrequently: true })!;
  const sparse = times.length <= 40 && (times.length < 2 || (times[times.length - 1] - times[0]) / times.length >= 1);
  if (v.decodable && !(sparse && v.el)) return decodeFrames(v, times, c, g, cb, progress);
  const el = v.el ?? (await element(v.url)); if (!el) throw new UserError('This video can’t be played on this device');
  for (const [i, t] of times.entries()) {
    await new Promise<void>((r) => { const to = setTimeout(r, 8000); el.onseeked = () => { clearTimeout(to); r(); }; el.currentTime = Math.min(Math.max(0, t), Math.max(0, (el.duration || v.dur) - 0.001)); });
    g.drawImage(el, 0, 0, v.w, v.h); await cb(c, i); progress?.((i + 1) / times.length);
  }
}

async function decodeFrames(v: Video, times: number[], c: HTMLCanvasElement, g: CanvasRenderingContext2D, cb: (c: HTMLCanvasElement, i: number) => Promise<void> | void, progress?: (f: number) => void) {
  const vt = v.dm!.video!; const us = (x: number) => (x * 1e6) / vt.timescale; const bytes = await v.f.bytes();
  const first = times[0] * 1e6, last = times[times.length - 1] * 1e6;
  // Start from the keyframe at or before the first wanted time.
  let start = 0; for (let i = 0; i < vt.samples.length; i++) { if (vt.samples[i].key && us(vt.samples[i].pts) <= first + 1000) start = i; if (us(vt.samples[i].dts) > first) break; }
  const queue: VideoFrame[] = []; let err: unknown = null; let ti = 0;
  const dec = new VideoDecoder({ output: (f) => queue.push(f), error: (e) => { err = e; } }); dec.configure(cfg(v.dm!));
  let pending: VideoFrame | null = null;
  const draw = (f: VideoFrame) => {
    g.save(); g.translate(v.w / 2, v.h / 2); g.rotate((v.rotation * Math.PI) / 180); const dw = v.rotation % 180 ? v.h : v.w, dh = v.rotation % 180 ? v.w : v.h; g.drawImage(f, -dw / 2, -dh / 2, dw, dh); g.restore();
  };
  // Show `f` for every wanted time before `until` (µs).
  const emit = async (f: VideoFrame, until: number) => { let drawn = false; while (ti < times.length && times[ti] * 1e6 < until - 1) { if (!drawn) { draw(f); drawn = true; } await cb(c, ti); ti++; progress?.(ti / times.length); } };
  const drain = async () => { while (queue.length) { const f = queue.shift()!; if (pending) { await emit(pending, f.timestamp); pending.close(); } pending = f; } };
  let i = start; let after = 0;
  for (; i < vt.samples.length && ti < times.length; i++) {
    const s = vt.samples[i]; if (us(s.pts) > last + 1) after++; if (after > 16) break;
    dec.decode(new EncodedVideoChunk({ type: s.key ? 'key' : 'delta', timestamp: Math.round(us(s.pts)), duration: Math.round(us(s.dur)), data: bytes.subarray(s.offset, s.offset + s.size) }));
    while (dec.decodeQueueSize > 6 || queue.length > 3) { await new Promise((r) => setTimeout(r, 1)); await drain(); if (err) break; }
    await drain(); if (err) break;
  }
  if (!err) await dec.flush().catch((e) => { err = e; }); await drain();
  if (pending) { await emit(pending, Infinity); (pending as VideoFrame).close(); }
  queue.forEach((f) => f.close()); if (dec.state !== 'closed') dec.close();
  if (err) throw new UserError('This device couldn’t decode the video');
}

// ---------- encoding ----------
export type Container = 'mp4' | 'webm';
export interface EncodeOpts { w: number; h: number; fps: number; container: Container; kbps?: number; audio?: Pcm | null; audioKbps?: number }
export interface Encoded { blob: Blob; ext: Container; mime: string; w: number; h: number; frames: number; codec: string; audio: string | null; notes: string[] }
const even = (n: number) => Math.max(2, Math.round(n / 2) * 2);
export const defaultKbps = (w: number, h: number, fps: number, q = 1) => Math.max(200, Math.round(((w * h * Math.min(fps, 60)) * 0.08 * q) / 1000));

async function pickVideoCodec(container: Container, w: number, h: number, fps: number, kbps: number): Promise<{ container: Container; codec: string } | null> {
  const big = w * h > 1920 * 1088; const tries: [Container, string][] = container === 'mp4'
    ? [['mp4', big ? 'avc1.640033' : 'avc1.640028'], ['mp4', 'avc1.4D4028'], ['mp4', 'avc1.42E01F'], ['webm', 'vp09.00.40.08'], ['webm', 'vp8']]
    : [['webm', 'vp09.00.40.08'], ['webm', 'vp8'], ['mp4', big ? 'avc1.640033' : 'avc1.640028'], ['mp4', 'avc1.42E01F']];
  for (const [k, codec] of tries) { const ok = await VideoEncoder.isConfigSupported({ codec, width: w, height: h, bitrate: kbps * 1000, framerate: fps }).catch(() => ({ supported: false })); if (ok.supported) return { container: k, codec }; }
  return null;
}
async function pickAudioCodec(container: Container): Promise<'aac' | 'opus' | null> {
  if (typeof AudioEncoder === 'undefined') return null;
  const ok = async (codec: string) => (await AudioEncoder.isConfigSupported({ codec, sampleRate: 48000, numberOfChannels: 2, bitrate: 128000 }).catch(() => ({ supported: false }))).supported;
  if (container === 'mp4' && (await ok('mp4a.40.2'))) return 'aac'; return (await ok('opus')) ? 'opus' : null;
}

/** Build a video frame by frame: `add(canvas, i)` then `finish()`. */
export async function encoder(o: EncodeOpts) {
  if (!canEncodeVideo()) throw new UserError('This device can’t make videos (no WebCodecs). Update the system WebView or iOS and try again.');
  const w = even(o.w), h = even(o.h); const kbps = o.kbps ?? defaultKbps(w, h, o.fps); const notes: string[] = [];
  const pick = await pickVideoCodec(o.container, w, h, o.fps, kbps); if (!pick) throw new UserError(`This device can’t encode video at ${w}×${h}. Try a smaller size.`);
  if (pick.container !== o.container) notes.push(`This device can’t make ${o.container.toUpperCase()} video, so it was saved as ${pick.container.toUpperCase()}.`);
  const container = pick.container;
  let aCodec: 'aac' | 'opus' | null = null; const aChunks: [EncodedAudioChunk, EncodedAudioChunkMetadata | undefined][] = []; let aInfo: Pcm | null = null;
  if (o.audio) { aCodec = await pickAudioCodec(container); if (!aCodec) notes.push('This device can’t encode audio, so the video has no sound.'); else aInfo = await encodeAudioChunks(o.audio, aCodec, o.audioKbps ?? 128, (c, m) => aChunks.push([c, m])); }
  if (aCodec === 'opus' && container === 'mp4') notes.push('The sound is Opus inside MP4 (this device has no AAC encoder). It plays in current browsers and VLC.');
  const audioOpt = aInfo ? { numberOfChannels: aInfo.ch.length, sampleRate: aInfo.rate } : null;
  let mux: { addVideoChunk(c: EncodedVideoChunk, m?: EncodedVideoChunkMetadata): void; addAudioChunk(c: EncodedAudioChunk, m?: EncodedAudioChunkMetadata): void; finalize(): void; target: { buffer: ArrayBuffer } };
  if (container === 'mp4') { const M = await import('mp4-muxer'); mux = new M.Muxer({ target: new M.ArrayBufferTarget(), video: { codec: pick.codec.startsWith('avc') ? 'avc' : 'vp9', width: w, height: h, frameRate: Math.max(1, Math.round(o.fps)) }, ...(audioOpt ? { audio: { codec: aCodec!, ...audioOpt } } : {}), fastStart: 'in-memory', firstTimestampBehavior: 'offset' }); }
  else { const M = await import('webm-muxer'); mux = new M.Muxer({ target: new M.ArrayBufferTarget(), video: { codec: pick.codec === 'vp8' ? 'V_VP8' : 'V_VP9', width: w, height: h, frameRate: Math.max(1, Math.round(o.fps)) }, ...(audioOpt ? { audio: { codec: 'A_OPUS', ...audioOpt } } : {}), firstTimestampBehavior: 'offset' }); }
  let ai = 0; const flushAudio = (until: number) => { while (ai < aChunks.length && aChunks[ai][0].timestamp <= until) { mux.addAudioChunk(aChunks[ai][0], aChunks[ai][1]); ai++; } };
  let err: unknown = null; let frames = 0;
  const enc = new VideoEncoder({ output: (c, m) => { flushAudio(c.timestamp); mux.addVideoChunk(c, m); }, error: (e) => { err = e; } });
  enc.configure({ codec: pick.codec, width: w, height: h, bitrate: kbps * 1000, framerate: o.fps, latencyMode: 'quality', ...(pick.codec.startsWith('avc') ? { avc: { format: 'avc' } } : {}) } as VideoEncoderConfig);
  const k = document.createElement('canvas'); k.width = w; k.height = h; const kg = k.getContext('2d')!; kg.imageSmoothingQuality = 'high';
  return {
    w, h, codec: pick.codec, container,
    async add(src: CanvasImageSource & { width: number; height: number }, i: number) {
      if (err) throw new UserError('This device couldn’t encode the video');
      let img: CanvasImageSource = src; if (src.width !== w || src.height !== h) { kg.drawImage(src, 0, 0, w, h); img = k; }
      const f = new VideoFrame(img, { timestamp: Math.round((i * 1e6) / o.fps), duration: Math.round(1e6 / o.fps) }); enc.encode(f, { keyFrame: i % Math.max(1, Math.round(o.fps * 2)) === 0 }); f.close(); frames++;
      while (enc.encodeQueueSize > 6) await new Promise((r) => setTimeout(r, 2));
    },
    async finish(): Promise<Encoded> {
      await enc.flush().catch((e) => { err = e; }); enc.close(); if (err) throw new UserError('This device couldn’t encode the video');
      if (!frames) throw new UserError('No frames to save — check the start and end times'); flushAudio(Infinity); mux.finalize();
      const mime = container === 'mp4' ? 'video/mp4' : 'video/webm';
      return { blob: new Blob([mux.target.buffer], { type: mime }), ext: container, mime, w, h, frames, codec: pick.codec, audio: aInfo ? (aCodec === 'aac' ? 'AAC' : 'Opus') : null, notes };
    },
  };
}

/** Audio of a video file, or null when it has none. */
export async function videoAudio(f: InputFile): Promise<Pcm | null> { try { return await decodeAudio(f.file, f.name); } catch { return null; } }
export const sameContainer = (f: InputFile): Container => (/\.webm$|\.mkv$/i.test(f.name) || /webm|matroska/.test(f.file.type) ? 'webm' : 'mp4');
