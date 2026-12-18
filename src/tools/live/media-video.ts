// Video tools: look inside, grab frames, make GIFs, and trim / crop / resize / rotate / speed up /
// convert videos — decoded and re-encoded on the device with WebCodecs.
import * as A from '../../lib/audio';
import { baseName, zipOutputs, type Output } from '../../lib/files';
import { decodeGif } from '../../lib/gifdec';
import { detect } from '../../lib/magic';
import { canEncodeVideo, defaultKbps, eachFrame, encoder, openVideo, sameContainer, videoAudio, type Container, type Video } from '../../lib/video';
import { I } from '../icons';
import type { Block, Field, LiveContext, LiveTool } from '../types';
import { fChk, fNum, fRange, fSel, fSeg, fText, fail, fileTool, note, stats, table } from './kit';
import { S, clock, parseTime, size } from './media-audio';

type Opts = Record<string, any>;
const toBlob = (c: HTMLCanvasElement, type = 'image/png', q = 0.92) => new Promise<Blob>((r) => c.toBlob((b) => r(b!), type, q));
const fpsLabel = (f: number) => `${Math.abs(f - Math.round(f)) < 0.02 ? Math.round(f) : f.toFixed(2)} fps`;
function range(v: Video, o: Opts) {
  const a = parseTime(o.start, 'start time'); const b = parseTime(o.end, 'end time'); const start = Number.isNaN(a) ? 0 : a; const end = Number.isNaN(b) ? v.dur : Math.min(v.dur, b);
  if (start >= v.dur) fail(`The video is only ${clock(v.dur)} long — start before that`); if (end <= start) fail('The end must be after the start'); return { start, end };
}

// ---------- the shared edit pipeline ----------
interface Edit { start?: number; end?: number; speed?: number; keepPitch?: boolean; crop?: { x: number; y: number; w: number; h: number }; rotate?: number; flipH?: boolean; flipV?: boolean; outW?: number; outH?: number; fps?: number; container?: Container; quality?: number; kbps?: number; audio?: boolean }
async function render(ctx: LiveContext, v: Video, e: Edit): Promise<Block[]> {
  if (!canEncodeVideo()) fail('This device can’t make videos (no WebCodecs). Update the system WebView or iOS and try again.');
  const start = e.start ?? 0, end = e.end ?? v.dur, speed = e.speed ?? 1; const fps = Math.min(60, e.fps ?? v.fps);
  const cr = e.crop ?? { x: 0, y: 0, w: v.w, h: v.h }; const rot = (((e.rotate ?? 0) % 360) + 360) % 360; const rw = rot % 180 ? cr.h : cr.w, rh = rot % 180 ? cr.w : cr.h;
  let ow = e.outW ?? rw, oh = e.outH ?? rh; if (e.outW && !e.outH) oh = (rh * e.outW) / rw; if (e.outH && !e.outW) ow = (rw * e.outH) / rh;
  const n = Math.max(1, Math.round(((end - start) / speed) * fps)); const times = Array.from({ length: n }, (_, i) => start + (i / fps) * speed);
  // Sound: cut, then speed up (keeping pitch if asked).
  let audio: A.Pcm | null = null; const notes: Block[] = [];
  if (e.audio !== false) { ctx.progress(0.02, 'Reading the sound'); const p = await videoAudio(v.f); if (p) { let q = A.slice(p, start, end); if (speed !== 1) q = e.keepPitch !== false ? A.stretch(q, speed) : await A.resample(q, q.rate, speed); audio = q; } }
  const enc = await encoder({ w: ow, h: oh, fps, container: e.container ?? sameContainer(v.f), kbps: e.kbps ?? defaultKbps(Math.round(ow), Math.round(oh), fps, e.quality ?? 1), audio });
  const k = document.createElement('canvas'); k.width = enc.w; k.height = enc.h; const g = k.getContext('2d')!; g.imageSmoothingQuality = 'high';
  await eachFrame(v, times, async (c, i) => {
    g.save(); g.clearRect(0, 0, k.width, k.height); g.translate(k.width / 2, k.height / 2); g.rotate((rot * Math.PI) / 180); g.scale(e.flipH ? -1 : 1, e.flipV ? -1 : 1);
    const dw = rot % 180 ? k.height : k.width, dh = rot % 180 ? k.width : k.height; g.drawImage(c, cr.x, cr.y, cr.w, cr.h, -dw / 2, -dh / 2, dw, dh); g.restore();
    await enc.add(k, i);
  }, (f) => ctx.progress(0.05 + f * 0.9, `Frame ${Math.round(f * n)} of ${n}`));
  ctx.progress(0.97, 'Saving'); const r = await enc.finish();
  const name = `${baseName(v.f.name)}-edited.${r.ext}`; const outDur = r.frames / fps;
  return [{ t: 'media', kind: 'video', blob: r.blob, name, width: r.w, height: r.h },
    stats([['Length', clock(outDur)], ['Size', `${r.w} × ${r.h}`], ['Frame rate', fpsLabel(fps)], ['File', `${size(v.f.size)} → ${size(r.blob.size)}`], ['Video', r.codec.startsWith('avc') ? 'H.264' : r.codec.startsWith('vp09') ? 'VP9' : r.codec === 'vp8' ? 'VP8' : r.codec], ['Sound', r.audio ?? 'none']]),
    ...r.notes.map((t) => note(t)), ...notes, ...(e.audio !== false && !audio ? [note('The original has no sound track (or one this device can’t read), so the result is silent.')] : [])];
}
function videoTool(d: { id: string; name: string; desc: string; icon: string; group: string; keywords: string; fields: Field[]; action?: string; edit: (v: Video, o: Opts) => Edit }): LiveTool {
  return fileTool(S, { id: d.id, name: d.name, desc: d.desc, icon: d.icon, group: d.group, keywords: d.keywords, accept: 'video', label: 'Video', action: d.action ?? 'Make video', fields: [...d.fields, fSel('container', 'Save as', [['same', 'Same as original'], ['mp4', 'MP4 (H.264)'], ['webm', 'WebM (VP9)']], 'same')],
    fn: async (ctx) => { const v = await openVideo(ctx.files[0]); try { const e = d.edit(v, ctx.opts); return await render(ctx, v, { ...e, container: ctx.opts.container === 'same' || !ctx.opts.container ? e.container : ctx.opts.container }); } finally { v.close(); } } });
}
const timeFields = (): Field[] => [fText('start', 'Start (seconds or m:ss)', '0'), fText('end', 'End (blank = to the end)', '')];

const trim = videoTool({ id: 'trim-video', name: 'Trim Video', desc: 'Cut a video to the part you want — set the start and end, keep the sound in sync', icon: I.scissors, group: 'Edit video', keywords: 'trim video cut clip shorten mp4 start end', fields: timeFields(), edit: (v, o) => range(v, o) });
const CROPS: [string, string][] = [['custom', 'Custom (percent)'], ['1:1', 'Square 1:1'], ['9:16', 'Vertical 9:16 (Reels, TikTok)'], ['4:5', 'Portrait 4:5'], ['16:9', 'Wide 16:9'], ['4:3', '4:3']];
const crop = videoTool({ id: 'crop-video', name: 'Crop Video', desc: 'Crop a video to a square, vertical 9:16 or any area — remove black bars or reframe for social media', icon: I.crop, group: 'Edit video', keywords: 'crop video square vertical 9:16 reframe black bars aspect ratio',
  fields: [fSel('shape', 'Crop to', CROPS, '1:1'), fRange('pos', 'Position (left ↔ right / top ↔ bottom)', 50, 0, 100, 1, (x) => `${x}%`),
    ...(['l', 't', 'w', 'h'] as const).map((k, i) => fNum(`c${k}`, ['Left (%)', 'Top (%)', 'Width (%)', 'Height (%)'][i], [10, 10, 80, 80][i], { min: 0, max: 100, showIf: (o) => o.shape === 'custom' }))],
  edit: (v, o) => {
    if (o.shape === 'custom') { const x = (Number(o.cl) / 100) * v.w, y = (Number(o.ct) / 100) * v.h, w = (Number(o.cw) / 100) * v.w, h = (Number(o.ch) / 100) * v.h; if (w < 2 || h < 2 || x + w > v.w + 0.5 || y + h > v.h + 0.5) fail('The crop area must fit inside the video'); return { crop: { x, y, w, h } }; }
    const [a, b] = String(o.shape).split(':').map(Number); let w = v.w, h = (v.w * b) / a; if (h > v.h) { h = v.h; w = (v.h * a) / b; } const p = Number(o.pos) / 100; return { crop: { x: (v.w - w) * p, y: (v.h - h) * p, w, h } };
  } });
const SIZES: [string, string][] = [['keep', 'Keep size'], ['2160', '4K (2160p)'], ['1080', '1080p'], ['720', '720p'], ['480', '480p'], ['360', '360p'], ['240', '240p']];
const fitShort = (v: Video, s: string) => { if (s === 'keep') return {}; const t = Number(s); const short = Math.min(v.w, v.h); if (short <= t) return {}; const k = t / short; return { outW: v.w * k, outH: v.h * k }; };
const compress = videoTool({ id: 'compress-video', name: 'Compress Video', desc: 'Make a video file much smaller — choose a quality and a size, keep the sound', icon: I.compress, group: 'Edit video', keywords: 'compress video reduce size smaller mp4 shrink email whatsapp', action: 'Compress',
  fields: [fSeg('q', 'Quality', [['high', 'High'], ['medium', 'Medium'], ['small', 'Smallest']], 'medium'), fSel('res', 'Size', SIZES, '720'), fSel('fps', 'Frame rate', [['keep', 'Keep'], ['30', '30 fps'], ['24', '24 fps'], ['15', '15 fps']], 'keep')],
  edit: (v, o) => { const s = fitShort(v, o.res); const w = s.outW ?? v.w, h = s.outH ?? v.h; const fps = o.fps === 'keep' ? Math.min(v.fps, 30) : Number(o.fps); return { ...s, fps, kbps: defaultKbps(w, h, fps, o.q === 'high' ? 0.8 : o.q === 'medium' ? 0.45 : 0.22), container: 'mp4' }; } });
const resize = videoTool({ id: 'resize-video', name: 'Resize Video', desc: 'Change a video’s resolution — a preset like 720p or an exact width and height', icon: I.ruler, group: 'Edit video', keywords: 'resize video change resolution scale 1080p 720p width height',
  fields: [fSel('res', 'Size', [...SIZES.filter(([k]) => k !== 'keep'), ['custom', 'Exact width / height']], '720'), fNum('w', 'Width (px, 0 = automatic)', 1280, { min: 0, max: 7680, showIf: (o) => o.res === 'custom' }), fNum('h', 'Height (px, 0 = automatic)', 0, { min: 0, max: 4320, showIf: (o) => o.res === 'custom' })],
  edit: (v, o) => { if (o.res === 'custom') { const w = Number(o.w) || 0, h = Number(o.h) || 0; if (!w && !h) fail('Enter a width, a height or both'); return { outW: w || undefined, outH: h || undefined }; } const t = Number(o.res); const k = t / Math.min(v.w, v.h); return { outW: v.w * k, outH: v.h * k }; } });
const mute = videoTool({ id: 'remove-audio-from-video', name: 'Remove Audio from Video', desc: 'Make a silent copy of a video — remove the sound track completely', icon: I.mic, group: 'Edit video', keywords: 'remove audio from video mute silent strip sound track', fields: [], action: 'Remove sound', edit: () => ({ audio: false }) });
const rotate = videoTool({ id: 'rotate-flip-video', name: 'Rotate / Flip Video', desc: 'Turn a sideways or upside-down video the right way, or mirror it', icon: I.rotate, group: 'Edit video', keywords: 'rotate video flip mirror sideways upside down 90 degrees',
  fields: [fSeg('rot', 'Rotate', [['0', 'No'], ['90', '90° right'], ['180', '180°'], ['270', '90° left']], '90'), fSel('flip', 'Flip', [['none', 'No'], ['h', 'Mirror (left ↔ right)'], ['v', 'Upside down']], 'none')], edit: (_v, o) => ({ rotate: Number(o.rot), flipH: o.flip === 'h', flipV: o.flip === 'v' }) });
const vspeed = videoTool({ id: 'change-video-speed', name: 'Change Video Speed', desc: 'Speed a video up (time-lapse) or slow it down — the sound keeps its pitch', icon: I.gauge, group: 'Edit video', keywords: 'change video speed fast motion slow motion timelapse 2x 0.5x',
  fields: [fRange('speed', 'Speed', 2, 0.25, 8, 0.25, (x) => `${x}×`), fChk('pitch', 'Keep the sound’s pitch', true), fChk('sound', 'Keep the sound', true)], edit: (_v, o) => ({ speed: Number(o.speed), keepPitch: !!o.pitch, audio: !!o.sound }) });
const convert = fileTool(S, { id: 'video-converter-webm-mp4', name: 'Video Converter (WebM / MP4)', desc: 'Convert between WebM and MP4 — for example a screen recording to MP4 for sharing', icon: I.video, group: 'Edit video', keywords: 'video converter webm to mp4 mp4 to webm mov to mp4 convert format', accept: 'video', label: 'Video', action: 'Convert',
  fields: [fSeg('to', 'Convert to', [['mp4', 'MP4 (H.264)'], ['webm', 'WebM (VP9)']], 'mp4'), fSeg('q', 'Quality', [['high', 'High'], ['medium', 'Medium']], 'high')],
  fn: async (ctx) => { const v = await openVideo(ctx.files[0]); try { return await render(ctx, v, { container: ctx.opts.to, quality: ctx.opts.q === 'high' ? 1 : 0.6 }); } finally { v.close(); } } });

// ---------- look inside & frames ----------
const meta = fileTool(S, { id: 'video-metadata', name: 'Video Metadata', desc: 'Everything about a video: length, resolution, frame rate, codecs, bitrate, rotation, creation date and tracks', icon: I.info, group: 'Inspect', keywords: 'video metadata info codec resolution frame rate bitrate mediainfo duration', accept: 'video', label: 'Video',
  fn: async (ctx) => {
    const f = ctx.files[0]; const v = await openVideo(f); try {
      const dm = v.dm; const vt = dm?.video; const k = detect(new Uint8Array(await f.file.slice(0, 65536).arrayBuffer()));
      const keys = vt ? vt.samples.filter((s) => s.key).length : 0; const gop = vt && keys ? vt.samples.length / keys : 0; const codec = vt ? codecName(vt.codec) : '—';
      const rows: [string, string][] = [['File type', k.name], ['File size', size(f.size)], ['Length', `${clock(v.dur)} (${v.dur.toFixed(3)} s)`], ['Resolution', `${v.w} × ${v.h}`], ['Aspect ratio', aspect(v.w, v.h)], ['Frame rate', vt?.fps ? fpsLabel(vt.fps) : 'unknown'],
        ['Video codec', vt ? `${codec} (${vt.codec})` : '—'], ['Frames', vt ? vt.samples.length.toLocaleString('en-US') : '—'], ['Keyframes', vt ? `${keys} (one every ${gop.toFixed(0)} frames)` : '—'], ['Overall bitrate', v.dur ? `${Math.round((f.size * 8) / v.dur / 1000).toLocaleString('en-US')} kbps` : '—'],
        ['Rotation', v.rotation ? `${v.rotation}° (shown upright)` : 'none'], ['Audio', dm?.audio ? `${dm.audio.codec}${dm.audio.rate ? `, ${dm.audio.rate.toLocaleString('en-US')} Hz` : ''}${dm.audio.channels ? `, ${dm.audio.channels === 1 ? 'mono' : dm.audio.channels === 2 ? 'stereo' : `${dm.audio.channels} channels`}` : ''}` : 'none found'],
        ['Created', dm?.created && dm.created.getFullYear() > 1971 ? dm.created.toISOString().replace('T', ' ').slice(0, 19) + ' UTC' : '—'], ['Made with', dm?.encoder ?? '—'], ['Tracks', dm?.tracks.join(', ') || '—'], ['Can be edited here', v.decodable ? 'Yes (fast)' : 'Yes (slower, by playing it)']];
      const thumb: Block[] = []; await eachFrame(v, [Math.min(v.dur * 0.1, 3)], async (c) => { const s = Math.min(1, 640 / c.width); const t = document.createElement('canvas'); t.width = Math.round(c.width * s); t.height = Math.round(c.height * s); t.getContext('2d')!.drawImage(c, 0, 0, t.width, t.height); thumb.push({ t: 'image', blob: await toBlob(t, 'image/jpeg'), name: 'frame.jpg', label: 'A frame from the video', width: t.width, height: t.height }); });
      return [stats([['Length', clock(v.dur)], ['Resolution', `${v.w} × ${v.h}`], ['Frame rate', vt?.fps ? fpsLabel(vt.fps) : '—'], ['Video', codec], ['Audio', dm?.audio?.codec ?? '—']]), table(['Property', 'Value'], rows, { name: 'video-info.csv' }), ...thumb];
    } finally { v.close(); }
  } });
function codecName(c: string) { return c.startsWith('avc') ? 'H.264 / AVC' : c.startsWith('hvc') || c.startsWith('hev') ? 'H.265 / HEVC' : c.startsWith('vp09') ? 'VP9' : c === 'vp8' ? 'VP8' : c.startsWith('av01') ? 'AV1' : c.startsWith('mp4v') ? 'MPEG-4 Part 2' : c; }
const gcd = (a: number, b: number): number => (b ? gcd(b, a % b) : a);
const aspect = (w: number, h: number) => { const k = gcd(w, h); return w / k <= 50 ? `${w / k}:${h / k}` : `${(w / h).toFixed(3)}:1`; };

const frames = fileTool(S, { id: 'video-frame-extractor', name: 'Video Frame Extractor', desc: 'Save still pictures from a video — at the times you choose, every few seconds, or every frame of a short part', icon: I.camera, group: 'Frames & GIF', keywords: 'video frame extractor screenshot still image capture frames png jpg', accept: 'video', label: 'Video', action: 'Get frames',
  fields: [fSeg('mode', 'Frames', [['at', 'At these times'], ['every', 'Every few seconds'], ['all', 'Every frame']], 'at'), fText('times', 'Times (comma-separated)', '0, 1, 2', { showIf: (o) => o.mode === 'at' }), fNum('every', 'Every (seconds)', 5, { min: 0.1, max: 3600, step: 0.1, showIf: (o) => o.mode === 'every' }),
    fText('start', 'From', '0', { showIf: (o) => o.mode === 'all' }), fText('end', 'To (blank = 2 seconds later)', '', { showIf: (o) => o.mode === 'all' }), fSeg('fmt', 'Format', [['png', 'PNG'], ['jpg', 'JPG']], 'png')],
  fn: async (ctx) => {
    const v = await openVideo(ctx.files[0]); try {
      const o = ctx.opts; let times: number[];
      if (o.mode === 'every') { const s = Number(o.every); times = []; for (let t = 0; t < v.dur && times.length < 500; t += s) times.push(t); }
      else if (o.mode === 'all') { const a = parseTime(o.start, 'start time') || 0; const bb = parseTime(o.end, 'end time'); const b = Math.min(v.dur, Number.isNaN(bb) ? a + 2 : bb); if (b <= a) fail('“To” must be after “From”'); const n = Math.round((b - a) * v.fps); if (n > 600) fail(`That’s ${n} frames — choose a part shorter than ${Math.floor(600 / v.fps)} seconds`); times = Array.from({ length: n }, (_, i) => a + (i + 0.5) / v.fps); }
      else { times = String(o.times).split(/[,;\s]+/).filter(Boolean).map((x) => parseTime(x)); const bad = times.find((t) => t > v.dur); if (bad != null) fail(`${clock(bad)} is after the end of the video (${clock(v.dur)})`); times.sort((a, b) => a - b); }
      if (!times.length) fail('Choose at least one time');
      const outs: (Output & { blob: Blob })[] = []; const mime = o.fmt === 'jpg' ? 'image/jpeg' : 'image/png';
      await eachFrame(v, times, async (c, i) => { const b = await toBlob(c, mime); outs.push({ name: `${baseName(v.f.name)}-${clock(times[i]).replace(/[:.]/g, '-')}.${o.fmt}`, mime, bytes: new Uint8Array(await b.arrayBuffer()), blob: b }); }, (f) => ctx.progress(f));
      return [...(outs.length > 1 ? [{ t: 'file', output: zipOutputs(outs, `${baseName(v.f.name)}-frames.zip`), label: `${outs.length} frames (ZIP)` } as Block] : []), stats([['Frames', outs.length], ['Size', `${v.w} × ${v.h}`]]),
        ...outs.slice(0, 8).map((x, i): Block => ({ t: 'image', blob: x.blob, name: x.name, label: `At ${clock(times[i])}`, width: v.w, height: v.h })), ...(outs.length > 8 ? [note(`Showing 8 of ${outs.length} — the ZIP has them all.`)] : [])];
    } finally { v.close(); }
  } });

const thumbs = fileTool(S, { id: 'video-thumbnails', name: 'Video Thumbnails', desc: 'A contact sheet of evenly spaced frames with timestamps — see a whole video at a glance', icon: I.images, group: 'Frames & GIF', keywords: 'video thumbnails contact sheet preview grid storyboard frames overview', accept: 'video', label: 'Video', action: 'Make sheet',
  fields: [fNum('count', 'Frames', 12, { min: 2, max: 100 }), fNum('cols', 'Columns', 4, { min: 1, max: 12 }), fNum('width', 'Sheet width (px)', 1600, { min: 400, max: 6000 }), fChk('stamp', 'Show the time on each', true), fChk('header', 'File details at the top', true)],
  fn: async (ctx) => {
    const v = await openVideo(ctx.files[0]); try {
      const o = ctx.opts; const n = Math.round(Number(o.count)), cols = Math.min(n, Math.round(Number(o.cols))), W = Number(o.width); const gap = Math.round(W / 160); const tw = (W - gap * (cols + 1)) / cols, th = (tw * v.h) / v.w; const rows = Math.ceil(n / cols); const head = o.header ? Math.round(W / 26) + gap : 0;
      const c = document.createElement('canvas'); c.width = W; c.height = Math.round(head + rows * th + (rows + 1) * gap); const g = c.getContext('2d')!; g.fillStyle = '#ffffff'; g.fillRect(0, 0, c.width, c.height);
      if (o.header) { g.fillStyle = '#1f2329'; g.font = `600 ${Math.round(head * 0.42)}px system-ui, sans-serif`; g.textBaseline = 'middle'; g.fillText(`${v.f.name}  ·  ${clock(v.dur, false)}  ·  ${v.w}×${v.h}  ·  ${size(v.f.size)}`, gap, head / 2 + gap / 2); }
      const times = Array.from({ length: n }, (_, i) => ((i + 0.5) / n) * v.dur);
      await eachFrame(v, times, (fr, i) => {
        const x = gap + (i % cols) * (tw + gap), y = head + gap + Math.floor(i / cols) * (th + gap); g.drawImage(fr, x, y, tw, th);
        if (o.stamp) { const t = clock(times[i], false); const fs = Math.max(11, Math.round(tw / 14)); g.font = `600 ${fs}px ui-monospace, Menlo, monospace`; const mw = g.measureText(t).width + fs * 0.8; g.fillStyle = 'rgba(0,0,0,0.65)'; g.fillRect(x + tw - mw - 4, y + th - fs * 1.5 - 4, mw, fs * 1.5); g.fillStyle = '#ffffff'; g.textBaseline = 'middle'; g.fillText(t, x + tw - mw - 4 + fs * 0.4, y + th - fs * 0.75 - 4); }
      }, (f) => ctx.progress(f));
      return [{ t: 'image', blob: await toBlob(c, 'image/jpeg', 0.9), name: `${baseName(v.f.name)}-thumbnails.jpg`, width: c.width, height: c.height }, stats([['Frames', n], ['Every', clock(v.dur / n)], ['Sheet', `${c.width} × ${c.height}`]])];
    } finally { v.close(); }
  } });

const toGif = fileTool(S, { id: 'video-to-gif', name: 'Video to GIF', desc: 'Turn part of a video into an animated GIF — choose the start, length, size and smoothness', icon: I.play, group: 'Frames & GIF', keywords: 'video to gif converter mp4 to gif animated gif clip meme', accept: 'video', label: 'Video', action: 'Make GIF',
  fields: [fText('start', 'Start (seconds or m:ss)', '0'), fNum('len', 'Length (seconds)', 3, { min: 0.2, max: 30, step: 0.1 }), fNum('width', 'Width (px)', 480, { min: 50, max: 1200 }), fSel('fps', 'Smoothness', [['8', '8 fps (small)'], ['12', '12 fps'], ['15', '15 fps'], ['24', '24 fps (large)']], '12'), fNum('colors', 'Colours', 128, { min: 8, max: 256 }), fChk('loop', 'Loop forever', true)],
  fn: async (ctx) => {
    const v = await openVideo(ctx.files[0]); try {
      const o = ctx.opts; const start = parseTime(o.start, 'start time') || 0; if (start >= v.dur) fail(`The video is only ${clock(v.dur)} long`); const end = Math.min(v.dur, start + Number(o.len)); const fps = Number(o.fps);
      const W = Math.min(Math.round(Number(o.width)), v.w), H = Math.round((W * v.h) / v.w); const n = Math.max(1, Math.round((end - start) * fps)); const times = Array.from({ length: n }, (_, i) => start + i / fps);
      const { GIFEncoder, quantize, applyPalette } = await import('gifenc'); const enc = GIFEncoder(); const k = document.createElement('canvas'); k.width = W; k.height = H; const g = k.getContext('2d', { willReadFrequently: true })!; g.imageSmoothingQuality = 'high';
      let first = true; const delay = Math.round(1000 / fps);
      await eachFrame(v, times, (c) => { g.drawImage(c, 0, 0, W, H); const px = g.getImageData(0, 0, W, H).data; const pal = quantize(px, Number(o.colors)); enc.writeFrame(applyPalette(px, pal), W, H, { palette: pal, delay, repeat: first ? (o.loop ? 0 : -1) : undefined }); first = false; }, (f) => ctx.progress(f * 0.95));
      enc.finish(); const bytes = enc.bytes();
      return [{ t: 'image', blob: new Blob([bytes as Uint8Array<ArrayBuffer>], { type: 'image/gif' }), name: `${baseName(v.f.name)}.gif`, width: W, height: H }, stats([['Frames', n], ['Length', clock(n / fps)], ['Size', `${W} × ${H}`], ['File', size(bytes.length)]]), ...(bytes.length > 8 * 1048576 ? [note('That GIF is large — make it shorter, narrower or less smooth for sharing.', 'warn')] : [])];
    } finally { v.close(); }
  } });

const gifFrames = fileTool(S, { id: 'gif-frame-extractor', name: 'GIF Frame Extractor', desc: 'Split an animated GIF into its frames as PNGs — with each frame’s timing', icon: I.images, group: 'Frames & GIF', keywords: 'gif frame extractor split gif frames png explode animated gif', accept: 'gif', label: 'GIF',
  fields: [fSeg('fmt', 'Frames as', [['full', 'Full pictures'], ['raw', 'Only the changed part']], 'full')],
  fn: async (ctx) => {
    const f = ctx.files[0]; let gif; try { gif = decodeGif(await f.bytes()); } catch { fail('This isn’t a GIF file, or it’s damaged'); }
    if (!gif!.frames.length) fail('This GIF has no frames'); const outs: (Output & { blob: Blob; w: number; h: number })[] = [];
    for (const [i, fr] of gif!.frames.entries()) {
      const full = ctx.opts.fmt !== 'raw'; const w = full ? gif!.width : fr.w, h = full ? gif!.height : fr.h; const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d')!; const id = new ImageData(new Uint8ClampedArray(fr.rgba), gif!.width, gif!.height);
      if (full) g.putImageData(id, 0, 0); else g.putImageData(id, -fr.x, -fr.y, fr.x, fr.y, fr.w, fr.h);
      const b = await toBlob(c); outs.push({ name: `${baseName(f.name)}-${String(i + 1).padStart(3, '0')}.png`, mime: 'image/png', bytes: new Uint8Array(await b.arrayBuffer()), blob: b, w, h });
    }
    const total = gif!.frames.reduce((s, x) => s + (x.delay || 100), 0);
    return [{ t: 'file', output: zipOutputs(outs, `${baseName(f.name)}-frames.zip`), label: `${outs.length} frames (ZIP)` }, stats([['Frames', outs.length], ['Size', `${gif!.width} × ${gif!.height}`], ['Length', `${(total / 1000).toFixed(2)} s`], ['Loops', gif!.loop === null ? 'once' : gif!.loop === 0 ? 'forever' : `${gif!.loop} times`]]),
      table(['Frame', 'Shows for', 'Area'], gif!.frames.map((x, i) => [i + 1, `${x.delay || 100} ms`, `${x.w}×${x.h} at ${x.x},${x.y}`]), { name: 'frames.csv' }), ...outs.slice(0, 6).map((x): Block => ({ t: 'image', blob: x.blob, name: x.name, label: x.name, width: x.w, height: x.h, checker: true }))];
  } });

export const MEDIA_VIDEO: LiveTool[] = [meta, frames, thumbs, toGif, gifFrames, trim, crop, resize, compress, rotate, vspeed, mute, convert];
