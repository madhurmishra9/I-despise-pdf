// Audio tools: inspect, edit, convert and generate sound — all with the device's own audio engine.
import * as A from '../../lib/audio';
import type { Pcm } from '../../lib/audio';
import { baseName, type InputFile } from '../../lib/files';
import { detect } from '../../lib/magic';
import { I } from '../icons';
import type { Block, Field, LiveTool } from '../types';
import { gifMaker } from './image-make';
import { fChk, fColor, fNum, fRange, fSel, fSeg, fText, fail, fileTool, formTool, note, stats, table } from './kit';

type Opts = Record<string, any>;
export const S = 'media';
const two = (n: number) => String(n).padStart(2, '0');
export const clock = (s: number, ms = true) => { if (!Number.isFinite(s)) return '—'; const neg = s < 0; s = Math.abs(s); const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), x = s % 60; const sec = ms ? x.toFixed(2).padStart(5, '0') : two(Math.floor(x)); return `${neg ? '−' : ''}${h ? `${h}:${two(m)}` : m}:${sec}`; };
/** "90", "1:30", "1:30.5", "0:01:30" → seconds. */
export function parseTime(v: unknown, what = 'time'): number {
  const t = String(v ?? '').trim(); if (!t) return NaN; const parts = t.split(':');
  if (parts.length > 3 || parts.some((p) => !/^\d*(\.\d+)?$/.test(p) || p === '')) fail(`“${t}” isn’t a ${what} — use seconds (90) or minutes:seconds (1:30)`);
  return parts.reduce((a, p) => a * 60 + Number(p), 0);
}
export const size = (n: number) => (n < 1024 ? `${n} B` : n < 1048576 ? `${(n / 1024).toFixed(1)} KB` : `${(n / 1048576).toFixed(2)} MB`);
const dbs = (x: number) => (Number.isFinite(x) ? `${x.toFixed(1)} dB` : '−∞ dB');

// ---------- output ----------
export const outFields = (): Field[] => [fSel('out', 'Save as', [['wav', 'WAV (lossless)'], ['wav24', 'WAV, 24-bit'], ['small', 'Smaller file (AAC or Opus)']], 'wav')];
export async function audioOut(p: Pcm, base: string, o: Opts, extra: [string, string | number][] = []): Promise<Block[]> {
  const notes: Block[] = []; let bytes: Uint8Array, ext = 'wav', mime = 'audio/wav', fmtName = o.out === 'wav24' ? 'WAV 24-bit' : 'WAV 16-bit';
  if (o.out === 'small') { const c = await A.compressed(p).catch(() => null); if (c) { bytes = c.bytes; ext = c.ext; mime = c.mime; fmtName = ext === 'm4a' ? 'AAC (M4A)' : 'Opus (WebM)'; } else { notes.push(note('This device can’t make compressed audio, so it was saved as WAV.')); bytes = A.wav(p); } }
  else bytes = A.wav(p, o.out === 'wav24' ? 24 : 16);
  const name = `${base}.${ext}`; const pk = A.peak(p);
  if (pk > 1.0001 && o.out !== 'small') notes.push(note('Some samples went over full scale and were clipped. Lower the volume or turn on the limiter.', 'warn'));
  return [{ t: 'media', kind: 'audio', blob: new Blob([bytes as Uint8Array<ArrayBuffer>], { type: mime }), name },
    stats([['Length', clock(A.dur(p))], ...extra, ['Sample rate', `${p.rate.toLocaleString('en-US')} Hz`], ['Channels', p.ch.length === 1 ? 'Mono' : p.ch.length === 2 ? 'Stereo' : String(p.ch.length)], ['Format', fmtName], ['File', size(bytes.length)]]), ...notes];
}
function audioTool(d: { id: string; name: string; desc: string; icon: string; group: string; keywords: string; fields?: Field[]; accept?: 'audio' | 'media' | 'video'; suffix: string; note?: string;
  op: (p: Pcm, o: Opts, f: InputFile) => Promise<{ pcm: Pcm; extra?: [string, string | number][]; blocks?: Block[] }> | { pcm: Pcm; extra?: [string, string | number][]; blocks?: Block[] } }): LiveTool {
  return fileTool(S, { id: d.id, name: d.name, desc: d.desc, icon: d.icon, group: d.group, keywords: d.keywords, note: d.note, accept: d.accept ?? 'media', label: d.accept === 'video' ? 'Video' : 'Audio', fields: [...(d.fields ?? []), ...outFields()],
    fn: async (ctx) => { const f = ctx.files[0]; ctx.progress(0.1, 'Reading the sound'); const p = await A.decodeAudio(f.file, f.name); ctx.progress(0.4, 'Working'); const r = await d.op(p, ctx.opts, f); ctx.progress(0.9, 'Saving'); return [...(await audioOut(r.pcm, `${baseName(f.name)}-${d.suffix}`, ctx.opts, r.extra)), ...(r.blocks ?? [])]; } });
}

// ---------- pictures of sound ----------
export function waveform(p: Pcm, o: { w: number; h: number; color: string; bg: string; style: string; split?: boolean; from?: number; to?: number; axis?: boolean }): HTMLCanvasElement {
  const W = Math.max(50, Math.min(8000, Math.round(o.w))), H = Math.max(20, Math.min(4000, Math.round(o.h))); const axisH = o.axis ? 22 : 0;
  const c = document.createElement('canvas'); c.width = W; c.height = H + axisH; const g = c.getContext('2d')!;
  if (o.bg !== 'transparent') { g.fillStyle = o.bg === 'dark' ? '#111318' : '#ffffff'; g.fillRect(0, 0, W, H + axisH); }
  const lanes = o.split && p.ch.length > 1 ? p.ch : [A.mix(p)]; const lh = H / lanes.length; const n = p.ch[0].length;
  lanes.forEach((x, li) => {
    const mid = li * lh + lh / 2; g.fillStyle = o.color; g.strokeStyle = o.color;
    const bar = o.style === 'bars' ? Math.max(2, Math.round(W / 150)) : 1; const gap = o.style === 'bars' ? Math.max(1, Math.round(bar / 2)) : 0;
    if (o.style === 'line') g.beginPath();
    for (let px = 0; px < W; px += bar + gap) {
      const a = Math.floor((px / W) * n), b = Math.max(a + 1, Math.floor(((px + bar) / W) * n)); let lo = 0, hi = 0, s = 0;
      for (let i = a; i < b && i < n; i++) { const v = x[i]; if (v < lo) lo = v; if (v > hi) hi = v; s += v * v; }
      const amp = (lh / 2) * 0.95;
      if (o.style === 'bars') { const r = Math.sqrt(s / Math.max(1, b - a)) * 1.4; const hh = Math.max(1, Math.min(1, Math.max(hi, -lo, r)) * amp); g.beginPath(); g.roundRect(px, mid - hh, bar, hh * 2, Math.min(bar / 2, 2)); g.fill(); }
      else if (o.style === 'line') { g.lineTo(px, mid - hi * amp); g.lineTo(px, mid - lo * amp); }
      else g.fillRect(px, mid - hi * amp, 1, Math.max(1, (hi - lo) * amp));
    }
    if (o.style === 'line') { g.lineWidth = 1; g.stroke(); }
  });
  if (o.from != null && o.to != null) { const d = A.dur(p); g.fillStyle = o.bg === 'dark' ? 'rgba(0,0,0,0.6)' : 'rgba(255,255,255,0.72)'; g.fillRect(0, 0, (o.from / d) * W, H); g.fillRect((o.to / d) * W, 0, W, H); }
  if (o.axis) { const d = A.dur(p); g.fillStyle = o.bg === 'dark' ? '#c9ccd3' : '#5b5f6a'; g.font = '12px system-ui, sans-serif'; g.textBaseline = 'top'; const step = [0.1, 0.25, 0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 1800, 3600].find((s) => d / s <= W / 90) ?? 3600; for (let t = 0; t <= d + 1e-9; t += step) { const x = (t / d) * W; g.fillRect(Math.min(W - 1, x), H, 1, 5); const lab = clock(t, step < 1); g.textAlign = x < 20 ? 'left' : x > W - 20 ? 'right' : 'center'; g.fillText(lab, Math.min(W - 1, x), H + 7); } }
  return c;
}
const blob = (c: HTMLCanvasElement) => new Promise<Blob>((r) => c.toBlob((b) => r(b!), 'image/png'));
const imgBlock = async (c: HTMLCanvasElement, name: string, label?: string): Promise<Block> => ({ t: 'image', blob: await blob(c), name, label, width: c.width, height: c.height });

/** A spectrogram: time across, frequency up, loudness as ink (one hue, light = quiet). */
export function spectrogram(p: Pcm, o: { fft: number; w: number; h: number; log: boolean; range: number; theme: string }): HTMLCanvasElement {
  const N = o.fft, x = A.mix(p), n = x.length; const left = 48, bottom = 26, W = Math.max(100, o.w), H = Math.max(60, o.h);
  const c = document.createElement('canvas'); c.width = W + left; c.height = H + bottom; const g = c.getContext('2d')!; const dark = o.theme === 'dark';
  g.fillStyle = dark ? '#111318' : '#ffffff'; g.fillRect(0, 0, c.width, c.height);
  const img = g.createImageData(W, H); const win = new Float32Array(N); for (let i = 0; i < N; i++) win[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N);
  const re = new Float32Array(N), im = new Float32Array(N); const nyq = p.rate / 2; const fMin = Math.max(20, p.rate / N);
  const binOf = (row: number) => { const t = 1 - row / (H - 1); const f = o.log ? fMin * (nyq / fMin) ** t : t * nyq; return Math.min(N / 2 - 1, Math.max(0, Math.round((f / nyq) * (N / 2)))); };
  const rows = Array.from({ length: H }, (_, r) => binOf(r)); const norm = N / 4;
  // Ramp of one hue: near-white (quiet) to deep blue (loud); inverted on dark.
  const lo = dark ? [17, 19, 24] : [247, 250, 255], hi = dark ? [120, 190, 255] : [12, 52, 122], mid = dark ? [37, 110, 210] : [37, 125, 224];
  const ramp = (t: number) => (t < 0.5 ? lo.map((a, i) => a + (mid[i] - a) * (t / 0.5)) : mid.map((a, i) => a + (hi[i] - a) * ((t - 0.5) / 0.5)));
  for (let col = 0; col < W; col++) {
    const centre = Math.floor(((col + 0.5) / W) * n); const st = centre - N / 2;
    for (let i = 0; i < N; i++) { const k = st + i; re[i] = k >= 0 && k < n ? x[k] * win[i] : 0; im[i] = 0; }
    A.fft(re, im);
    for (let r = 0; r < H; r++) { const k = rows[r]; const mag = Math.sqrt(re[k] * re[k] + im[k] * im[k]) / norm; const d = 20 * Math.log10(mag + 1e-12); const t = Math.max(0, Math.min(1, (d + o.range) / o.range)); const [R, G, B] = ramp(t); const q = (r * W + col) * 4; img.data[q] = R; img.data[q + 1] = G; img.data[q + 2] = B; img.data[q + 3] = 255; }
  }
  g.putImageData(img, left, 0);
  // Axes: frequency on the left, time along the bottom, in text ink (not the data colour).
  g.fillStyle = dark ? '#c9ccd3' : '#5b5f6a'; g.font = '11px system-ui, sans-serif'; g.textAlign = 'right'; g.textBaseline = 'middle';
  const ticks = o.log ? [50, 100, 200, 500, 1000, 2000, 5000, 10000, 20000].filter((f) => f >= fMin && f <= nyq) : Array.from({ length: 6 }, (_, i) => (nyq * i) / 5);
  for (const f of ticks) { const t = o.log ? Math.log(f / fMin) / Math.log(nyq / fMin) : f / nyq; const y = (1 - t) * (H - 1); g.fillRect(left - 4, y, 4, 1); g.fillText(f >= 1000 ? `${+(f / 1000).toFixed(1)}k` : `${Math.round(f)}`, left - 6, Math.max(6, Math.min(H - 6, y))); }
  g.save(); g.translate(10, H / 2); g.rotate(-Math.PI / 2); g.textAlign = 'center'; g.fillText('Hz', 0, 0); g.restore();
  const d = A.dur(p); const step = [0.1, 0.25, 0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300, 600].find((s) => d / s <= W / 80) ?? 600; g.textAlign = 'center'; g.textBaseline = 'top';
  for (let t = 0; t <= d + 1e-9; t += step) { const xx = left + (t / d) * W; g.fillRect(xx, H, 1, 4); g.fillText(clock(t, step < 1), Math.min(c.width - 18, Math.max(left + 14, xx)), H + 7); }
  return c;
}

// ---------- inspect ----------
const inspector = fileTool(S, { id: 'audio-inspector', name: 'Audio Inspector', desc: 'Length, sample rate, channels, bitrate, peak and loudness (LUFS), clipping and silence — for any audio or video file', icon: I.wave, group: 'Inspect', keywords: 'audio inspector info analyzer loudness lufs peak bitrate sample rate channels clipping', accept: 'media', label: 'Audio',
  fn: async (ctx) => {
    const f = ctx.files[0]; const k = detect(new Uint8Array(await f.file.slice(0, 65536).arrayBuffer())); const p = await A.decodeAudio(f.file, f.name); const d = A.dur(p);
    let clip = 0; for (const c of p.ch) for (const x of c) if (Math.abs(x) >= 0.9999) clip++;
    const win = Math.round(p.rate * 0.05); let quiet = 0, wins = 0; const m = A.mix(p); for (let i = 0; i + win <= m.length; i += win) { let s = 0; for (let j = i; j < i + win; j++) s += m[j] * m[j]; if (A.db(Math.sqrt(s / win)) < -50) quiet++; wins++; }
    const L = A.lufs(p);
    const per = p.ch.map((c, i) => { const q = { rate: p.rate, ch: [c] }; let dc = 0; for (const x of c) dc += x; return [p.ch.length === 2 ? ['Left', 'Right'][i] : `Channel ${i + 1}`, dbs(A.db(A.peak(q))), dbs(A.db(A.rms(q))), (dc / c.length).toFixed(5)]; });
    const blocks: Block[] = [stats([['Length', clock(d)], ['Sample rate', `${p.rate.toLocaleString('en-US')} Hz`], ['Channels', p.ch.length === 1 ? 'Mono' : p.ch.length === 2 ? 'Stereo' : String(p.ch.length)], ['Bitrate', `${Math.round((f.size * 8) / d / 1000)} kbps`],
      ['Peak', dbs(A.db(A.peak(p)))], ['Loudness', Number.isFinite(L) ? `${L.toFixed(1)} LUFS` : '—'], ['Clipped samples', clip.toLocaleString('en-US')], ['Silent', `${wins ? Math.round((quiet / wins) * 100) : 0}%`]]),
      await imgBlock(waveform(p, { w: 1200, h: 200, color: '#257de0', bg: 'white', style: 'mirror', split: true, axis: true }), `${baseName(f.name)}-waveform.png`, 'Waveform'),
      table(['Channel', 'Peak', 'RMS', 'DC offset'], per), table(['Property', 'Value'], [['File type', k.name], ['File size', size(f.size)], ['Samples per channel', p.ch[0].length.toLocaleString('en-US')], ['Duration (exact)', `${d.toFixed(3)} s`]])];
    if (clip > p.rate * 0.001) blocks.push(note(`${clip.toLocaleString('en-US')} samples are at full scale — the recording is probably clipped (distorted).`, 'warn'));
    if (Number.isFinite(L)) blocks.push(note(L > -9 ? 'Very loud: streaming services will turn this down.' : L < -24 ? 'Quiet: well below the usual streaming level of about −14 LUFS.' : 'Loudness is in the normal range for music and podcasts (−9 to −24 LUFS).'));
    return blocks;
  } });

const waveViewer = fileTool(S, { id: 'waveform-viewer', name: 'Waveform Viewer', desc: 'Draw the waveform of any audio — bars, a classic mirror or a line, in your colours, ready to save as a picture', icon: I.wave, group: 'Inspect', keywords: 'waveform viewer generator audio visualizer image png soundwave', accept: 'media', label: 'Audio',
  fields: [fSeg('style', 'Style', [['bars', 'Bars'], ['mirror', 'Mirror'], ['line', 'Line']], 'bars'), fNum('w', 'Width (px)', 1600, { min: 100, max: 8000 }), fNum('h', 'Height (px)', 300, { min: 40, max: 4000 }), fColor('color', 'Colour', '#257de0'),
    fSeg('bg', 'Background', [['white', 'White'], ['dark', 'Dark'], ['transparent', 'None']], 'white'), fChk('split', 'Each channel separately', false), fChk('axis', 'Time along the bottom', true)],
  fn: async (ctx) => { const f = ctx.files[0]; const p = await A.decodeAudio(f.file, f.name); const o = ctx.opts; const c = waveform(p, { w: Number(o.w), h: Number(o.h), color: o.color, bg: o.bg, style: o.style, split: o.split, axis: o.axis }); return [await imgBlock(c, `${baseName(f.name)}-waveform.png`), stats([['Length', clock(A.dur(p))], ['Picture', `${c.width} × ${c.height}`]])]; } });

const specTool = fileTool(S, { id: 'audio-spectrogram', name: 'Audio Spectrogram', desc: 'See which frequencies sound when — find hum, hiss, a whistle or the cut-off of a low-quality MP3', icon: I.chart, group: 'Inspect', keywords: 'audio spectrogram spectrum frequency analyzer fft sonogram visualize', accept: 'media', label: 'Audio',
  fields: [fSeg('scale', 'Frequency scale', [['log', 'Musical (log)'], ['linear', 'Linear']], 'log'), fSel('fft', 'Detail', [['1024', 'Fast changes (1024)'], ['2048', 'Balanced (2048)'], ['4096', 'Fine pitch (4096)']], '2048'), fSel('range', 'Quietest shown', [['60', '−60 dB'], ['80', '−80 dB'], ['100', '−100 dB']], '80'),
    fNum('w', 'Width (px)', 1200, { min: 200, max: 6000 }), fNum('h', 'Height (px)', 420, { min: 100, max: 3000 }), fSeg('theme', 'Background', [['light', 'Light'], ['dark', 'Dark']], 'light')],
  fn: async (ctx) => {
    const f = ctx.files[0]; const p = await A.decodeAudio(f.file, f.name); const o = ctx.opts; const c = spectrogram(p, { fft: Number(o.fft), w: Number(o.w), h: Number(o.h), log: o.scale === 'log', range: Number(o.range), theme: o.theme });
    const top = A.dominant(A.mix(p), p.rate);
    return [await imgBlock(c, `${baseName(f.name)}-spectrogram.png`), stats([['Length', clock(A.dur(p))], ['Highest frequency possible', `${(p.rate / 2).toLocaleString('en-US')} Hz`], ['Strongest frequency', `${top.toFixed(top < 100 ? 1 : 0)} Hz`]]), note('Darker means louder. Time runs left to right; higher pitches are higher up.')];
  } });

// ---------- edit ----------
const trimmer = fileTool(S, { id: 'audio-trimmer', name: 'Audio Trimmer', desc: 'Cut audio to the part you want — set the start and end, add a short fade, see it on the waveform', icon: I.scissors, group: 'Edit', keywords: 'audio trimmer cut mp3 trim song ringtone clip start end', accept: 'media', label: 'Audio',
  fields: [fText('start', 'Start (seconds or m:ss)', '0'), fText('end', 'End (blank = to the end)', ''), fNum('fin', 'Fade in (ms)', 0, { min: 0, max: 30000 }), fNum('fout', 'Fade out (ms)', 0, { min: 0, max: 30000 }), ...outFields()],
  fn: async (ctx) => {
    const f = ctx.files[0]; const p = await A.decodeAudio(f.file, f.name); const d = A.dur(p); const o = ctx.opts; const a = parseTime(o.start, 'start time') || 0; const bRaw = parseTime(o.end, 'end time'); const b = Number.isNaN(bRaw) ? d : bRaw;
    if (a >= d) fail(`The audio is only ${clock(d)} long — start before that`); if (b <= a) fail('The end must be after the start');
    const cut = A.fade(A.slice(p, a, Math.min(b, d)), Number(o.fin) / 1000, Number(o.fout) / 1000, 'scurve');
    return [...(await audioOut(cut, `${baseName(f.name)}-trimmed`, o, [['Kept', `${clock(a)} → ${clock(Math.min(b, d))}`]])), await imgBlock(waveform(p, { w: 1200, h: 140, color: '#257de0', bg: 'white', style: 'mirror', from: a, to: Math.min(b, d), axis: true }), 'trim.png', 'The kept part is in colour')];
  } });

const volume = audioTool({ id: 'change-audio-volume', name: 'Change Audio Volume', desc: 'Make audio louder or quieter by decibels or a percentage — with a limiter so it never distorts', icon: I.sliders, group: 'Edit', keywords: 'change audio volume louder quieter boost gain amplify decibel db', suffix: 'volume',
  fields: [fSeg('by', 'Change by', [['db', 'Decibels'], ['pct', 'Percent']], 'db'), fNum('db', 'Change (dB, + is louder)', 6, { min: -60, max: 40, step: 0.5, showIf: (o) => o.by !== 'pct' }), fNum('pct', 'Volume (%)', 150, { min: 0, max: 1000, showIf: (o) => o.by === 'pct' }), fChk('limit', 'Limiter (stop clipping)', true)],
  op: (p, o) => { const k = o.by === 'pct' ? Number(o.pct) / 100 : A.fromDb(Number(o.db)); let q = A.gain(p, k); if (o.limit) q = A.limit(q, A.fromDb(-0.3)); return { pcm: q, extra: [['Peak', `${dbs(A.db(A.peak(p)))} → ${dbs(A.db(A.peak(q)))}`]] }; } });

const fader = audioTool({ id: 'audio-fade-in-out', name: 'Audio Fade In / Out', desc: 'Fade the start in and the end out — choose the length and the shape of the fade', icon: I.trending, group: 'Edit', keywords: 'audio fade in fade out smooth start end volume ramp', suffix: 'faded',
  fields: [fNum('fin', 'Fade in (seconds)', 2, { min: 0, max: 600, step: 0.1 }), fNum('fout', 'Fade out (seconds)', 3, { min: 0, max: 600, step: 0.1 }), fSel('curve', 'Shape', [['linear', 'Straight'], ['scurve', 'Smooth (S-curve)'], ['exp', 'Slow start (exponential)'], ['log', 'Fast start (logarithmic)']], 'scurve')],
  op: (p, o) => { const d = A.dur(p); if (Number(o.fin) + Number(o.fout) > d + 1e-6) fail(`The fades add up to more than the audio (${clock(d)})`); return { pcm: A.fade(p, Number(o.fin), Number(o.fout), o.curve) }; } });

const speed = audioTool({ id: 'change-audio-speed', name: 'Change Audio Speed', desc: 'Speed audio up or slow it down — like a record player, so the pitch changes too', icon: I.gauge, group: 'Speed & pitch', keywords: 'change audio speed faster slower playback rate chipmunk slow down', suffix: 'speed',
  fields: [fRange('speed', 'Speed', 1.5, 0.25, 4, 0.05, (v) => `${v}×`)], op: async (p, o) => { const k = Number(o.speed); const q = await A.resample(p, p.rate, k); return { pcm: q, extra: [['Speed', `${k}×`], ['Was', clock(A.dur(p))]] }; } });
const tempo = audioTool({ id: 'change-tempo-keep-pitch', name: 'Change Tempo (Keep Pitch)', desc: 'Make audio faster or slower without changing its pitch — for practising music or listening to talks', icon: I.gauge, group: 'Speed & pitch', keywords: 'change tempo keep pitch time stretch slow down music practice without chipmunk', suffix: 'tempo',
  fields: [fRange('tempo', 'Tempo', 75, 25, 300, 5, (v) => `${v}%`)], op: (p, o) => ({ pcm: A.stretch(p, Number(o.tempo) / 100), extra: [['Tempo', `${o.tempo}%`], ['Was', clock(A.dur(p))]] }) });
const pitch = audioTool({ id: 'pitch-shifter', name: 'Pitch Shifter', desc: 'Raise or lower the pitch by semitones while keeping the same length — change key or voice', icon: I.music, group: 'Speed & pitch', keywords: 'pitch shifter change key semitone transpose voice changer higher lower', suffix: 'pitch',
  fields: [fRange('st', 'Semitones', 2, -12, 12, 1, (v) => (v > 0 ? `+${v}` : `${v}`)), fRange('cents', 'Fine tune (cents)', 0, -100, 100, 1)],
  op: async (p, o) => { const k = 2 ** ((Number(o.st) + Number(o.cents) / 100) / 12); const q = await A.resample(A.stretch(p, 1 / k), p.rate, k); const n = p.ch[0].length; return { pcm: { rate: p.rate, ch: q.ch.map((c) => { const r = new Float32Array(n); r.set(c.subarray(0, n)); return r; }) }, extra: [['Shift', `${Number(o.st) > 0 ? '+' : ''}${o.st} semitones${Number(o.cents) ? ` ${o.cents} cents` : ''}`]] }; } });
const reverse = audioTool({ id: 'reverse-audio', name: 'Reverse Audio', desc: 'Play audio backwards — find hidden messages or make reverse effects', icon: I.undo, group: 'Edit', keywords: 'reverse audio backwards play backward effect', suffix: 'reversed', op: (p) => ({ pcm: A.reverse(p) }) });
const normalize = audioTool({ id: 'normalize-audio', name: 'Normalize Audio', desc: 'Even out levels: bring the loudest peak to a set level, or match a loudness target like −14 LUFS for streaming', icon: I.sliders, group: 'Edit', keywords: 'normalize audio loudness lufs peak level podcast streaming volume match', suffix: 'normalized',
  fields: [fSeg('mode', 'Normalize to', [['lufs', 'Loudness (LUFS)'], ['peak', 'Peak level']], 'lufs'), fSel('target', 'Loudness target', [['-14', '−14 LUFS (Spotify, YouTube)'], ['-16', '−16 LUFS (podcasts, Apple)'], ['-23', '−23 LUFS (TV broadcast)']], '-14', { showIf: (o) => o.mode !== 'peak' }), fNum('peakDb', 'Peak level (dBFS)', -1, { min: -30, max: 0, step: 0.1, showIf: (o) => o.mode === 'peak' })],
  op: (p, o) => {
    if (o.mode === 'peak') { const pk = A.peak(p); if (!pk) fail('This audio is silent'); const q = A.gain(p, A.fromDb(Number(o.peakDb)) / pk); return { pcm: q, extra: [['Peak', `${dbs(A.db(pk))} → ${dbs(A.db(A.peak(q)))}`]] }; }
    const L = A.lufs(p); if (!Number.isFinite(L)) fail('This audio is too quiet to measure'); const q = A.limit(A.gain(p, A.fromDb(Number(o.target) - L)), A.fromDb(-1));
    return { pcm: q, extra: [['Loudness', `${L.toFixed(1)} → ${A.lufs(q).toFixed(1)} LUFS`]] };
  } });
const silence = audioTool({ id: 'remove-silence', name: 'Remove Silence', desc: 'Cut out pauses and dead air — from the start and end only, or everywhere — with a little breathing room kept', icon: I.scissors, group: 'Edit', keywords: 'remove silence trim pauses dead air podcast cut quiet parts', suffix: 'no-silence',
  fields: [fSeg('where', 'Remove', [['all', 'All pauses'], ['ends', 'Start and end only']], 'all'), fNum('th', 'Quieter than (dBFS)', -45, { min: -90, max: -10 }), fNum('min', 'Pauses longer than (ms)', 600, { min: 50, max: 60000 }), fNum('pad', 'Keep around speech (ms)', 150, { min: 0, max: 5000 })],
  op: (p, o) => {
    const win = Math.max(1, Math.round(p.rate * 0.01)); const m = A.mix(p); const n = m.length; const loud: boolean[] = []; const th = A.fromDb(Number(o.th));
    for (let i = 0; i < n; i += win) { let pk = 0; for (let j = i; j < Math.min(n, i + win); j++) pk = Math.max(pk, Math.abs(m[j])); loud.push(pk >= th); }
    if (!loud.some(Boolean)) fail('Everything is quieter than the threshold — lower “Quieter than”');
    const minW = Math.ceil(Number(o.min) / 10), padW = Math.round(Number(o.pad) / 10); const keep = loud.map(() => true);
    let i = 0; while (i < loud.length) { if (loud[i]) { i++; continue; } let j = i; while (j < loud.length && !loud[j]) j++; const edge = i === 0 || j === loud.length; if ((o.where === 'all' && j - i >= minW) || edge) { const a = i === 0 ? 0 : i + padW, b = j === loud.length ? j : j - padW; for (let k = a; k < b; k++) keep[k] = false; } i = j; }
    const out = p.ch.map(() => [] as Float32Array[]); let runs = 0, was = true;
    for (let w = 0; w < keep.length; w++) { if (keep[w]) p.ch.forEach((c, k) => out[k].push(c.subarray(w * win, Math.min(n, (w + 1) * win)))); if (!keep[w] && was) runs++; was = keep[w]; }
    const join = (parts: Float32Array[]) => { const r = new Float32Array(parts.reduce((s, x) => s + x.length, 0)); let q = 0; for (const x of parts) { r.set(x, q); q += x.length; } return r; };
    const q = { rate: p.rate, ch: out.map(join) }; return { pcm: q, extra: [['Removed', `${clock(A.dur(p) - A.dur(q))} in ${runs} place${runs === 1 ? '' : 's'}`]] };
  } });
const mono = audioTool({ id: 'stereo-to-mono', name: 'Stereo ↔ Mono', desc: 'Mix stereo down to mono, keep only the left or right channel, swap them, or turn mono into stereo', icon: I.wave, group: 'Convert', keywords: 'stereo to mono convert channels left right swap mix down dual mono', suffix: 'channels',
  fields: [fSel('mode', 'Make', [['mix', 'Mono (mix both channels)'], ['left', 'Mono from the left channel'], ['right', 'Mono from the right channel'], ['stereo', 'Stereo from mono'], ['swap', 'Swap left and right']], 'mix')],
  op: (p, o) => {
    const L = p.ch[0], R = p.ch[1] ?? p.ch[0];
    const ch = o.mode === 'mix' ? [A.mix(p)] : o.mode === 'left' ? [L.slice()] : o.mode === 'right' ? [R.slice()] : o.mode === 'stereo' ? [A.mix(p), A.mix(p)] : [R.slice(), L.slice()];
    if (o.mode === 'swap' && p.ch.length < 2) fail('This audio is mono, so there’s nothing to swap'); return { pcm: { rate: p.rate, ch } };
  } });
const toWav = fileTool(S, { id: 'audio-to-wav-converter', name: 'Audio to WAV Converter', desc: 'Convert MP3, M4A, OGG, FLAC, Opus or a video’s sound to WAV — choose sample rate, bit depth and channels', icon: I.music, group: 'Convert', keywords: 'audio to wav converter mp3 to wav m4a ogg flac opus convert pcm', accept: 'media', label: 'Audio',
  fields: [fSel('rate', 'Sample rate', [['keep', 'Keep'], ['48000', '48,000 Hz'], ['44100', '44,100 Hz (CD)'], ['32000', '32,000 Hz'], ['22050', '22,050 Hz'], ['16000', '16,000 Hz (speech)'], ['8000', '8,000 Hz (phone)']], 'keep'), fSel('bits', 'Bit depth', [['16', '16-bit'], ['24', '24-bit'], ['32', '32-bit float']], '16'), fSel('chan', 'Channels', [['keep', 'Keep'], ['1', 'Mono'], ['2', 'Stereo']], 'keep')],
  fn: async (ctx) => {
    const f = ctx.files[0]; let p = await A.decodeAudio(f.file, f.name); const o = ctx.opts; if (o.rate !== 'keep') p = await A.resample(p, Number(o.rate));
    if (o.chan === '1') p = { rate: p.rate, ch: [A.mix(p)] }; else if (o.chan === '2' && p.ch.length === 1) p = { rate: p.rate, ch: [p.ch[0], p.ch[0].slice()] }; else if (o.chan === '2' && p.ch.length > 2) p = { rate: p.rate, ch: [p.ch[0], p.ch[1]] };
    const bits = Number(o.bits) as 16 | 24 | 32; const bytes = A.wav(p, bits);
    return [{ t: 'media', kind: 'audio', blob: new Blob([bytes as Uint8Array<ArrayBuffer>], { type: 'audio/wav' }), name: `${baseName(f.name)}.wav` }, stats([['Length', clock(A.dur(p))], ['Sample rate', `${p.rate.toLocaleString('en-US')} Hz`], ['Channels', p.ch.length === 1 ? 'Mono' : 'Stereo'], ['Bit depth', bits === 32 ? '32-bit float' : `${bits}-bit`], ['File', size(bytes.length)]])];
  } });
const extract = audioTool({ id: 'extract-audio-from-video', name: 'Extract Audio from Video', desc: 'Save the soundtrack of a video as an audio file — WAV, or a smaller AAC / Opus file', icon: I.music, group: 'Convert', keywords: 'extract audio from video mp4 to mp3 sound soundtrack rip audio track', accept: 'video', suffix: 'audio', op: (p) => ({ pcm: p }) });
const joiner = fileTool(S, { id: 'audio-joiner', name: 'Audio Joiner', desc: 'Join several audio files into one, in order — with a gap or a crossfade between them', icon: I.merge, group: 'Edit', keywords: 'audio joiner merge combine mp3 join songs concatenate crossfade', accept: 'media', multiple: true,
  fields: [fNum('gap', 'Gap between (seconds)', 0, { min: 0, max: 60, step: 0.1 }), fNum('xfade', 'Crossfade (seconds)', 0, { min: 0, max: 30, step: 0.1 }), ...outFields()],
  fn: async (ctx) => {
    if (ctx.files.length < 2) return [note('Add two or more audio files to join them.')];
    const parts: Pcm[] = []; for (const [i, f] of ctx.files.entries()) { ctx.progress(i / ctx.files.length, f.name); parts.push(await A.decodeAudio(f.file, f.name)); }
    const rate = parts[0].rate, chs = Math.max(...parts.map((x) => x.ch.length)); const same = await Promise.all(parts.map((x) => A.resample(x, rate)));
    const xf = Number(ctx.opts.xfade) || 0, gap = xf ? 0 : Number(ctx.opts.gap) || 0; const X = Math.round(xf * rate), G = Math.round(gap * rate);
    for (const [i, x] of same.entries()) if (X && A.dur(x) < xf * 2 && i > 0 && i < same.length - 1) fail(`${ctx.files[i].name} is shorter than two crossfades`);
    const total = same.reduce((s, x) => s + x.ch[0].length, 0) + G * (same.length - 1) - X * (same.length - 1); const out = A.blank(rate, chs, total); let pos = 0;
    for (const [i, x] of same.entries()) {
      const n = x.ch[0].length;
      for (let k = 0; k < chs; k++) { const src = x.ch[Math.min(k, x.ch.length - 1)], dst = out.ch[k]; for (let j = 0; j < n; j++) { let v = src[j]; if (X && i > 0 && j < X) v *= j / X; if (X && i < same.length - 1 && j >= n - X) v *= (n - j) / X; dst[pos + j] += v; } }
      pos += n + G - X;
    }
    return [...(await audioOut(out, 'joined', ctx.opts, [['Files', same.length]])), table(['#', 'File', 'Length'], ctx.files.map((f, i) => [i + 1, f.name, clock(A.dur(parts[i]))]))];
  } });

// ---------- generate ----------
const genOut = (p: Pcm, base: string, o: Opts, extra: [string, string | number][] = []) => audioOut(p, base, o, extra);
const toneGen = formTool(S, { id: 'tone-generator', name: 'Tone Generator', desc: 'Make a pure tone at any frequency — sine, square, sawtooth or triangle — to test speakers or tune instruments', icon: I.wave, group: 'Generate', keywords: 'tone generator frequency sine wave 440 hz test tone hearing test speaker', action: 'Make tone',
  fields: [fNum('freq', 'Frequency (Hz)', 440, { min: 1, max: 24000, step: 0.1 }), fSeg('wave', 'Wave', [['sine', 'Sine'], ['square', 'Square'], ['sawtooth', 'Sawtooth'], ['triangle', 'Triangle']], 'sine'), fNum('secs', 'Length (seconds)', 3, { min: 0.1, max: 600, step: 0.1 }), fRange('vol', 'Volume', 50, 1, 100, 1, (v) => `${v}%`), ...outFields()],
  fn: async (o) => { const rate = 48000; const f = Number(o.freq); if (f > rate / 2) fail('The frequency must be under 24,000 Hz'); const x = A.declick(A.tone(rate, Number(o.secs), () => f, o.wave, Number(o.vol) / 100 * 0.9), rate); const nm = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B'][((Math.round(12 * Math.log2(f / 440)) % 12) + 12 + 9) % 12]; const midi = Math.round(69 + 12 * Math.log2(f / 440)); return genOut({ rate, ch: [x] }, `tone-${f}hz`, o, [['Note', `${nm}${Math.floor(midi / 12) - 1}`]]); } });
const noiseGen = formTool(S, { id: 'white-pink-brown-noise', name: 'White / Pink / Brown Noise', desc: 'Make white, pink or brown noise for sleep, focus or testing — as long as you like', icon: I.wave, group: 'Generate', keywords: 'white noise pink noise brown noise generator sleep focus sound masking', action: 'Make noise',
  fields: [fSeg('color', 'Noise', [['white', 'White'], ['pink', 'Pink'], ['brown', 'Brown']], 'pink'), fNum('secs', 'Length (seconds)', 30, { min: 1, max: 3600 }), fRange('vol', 'Volume', 50, 1, 100, 1, (v) => `${v}%`), fChk('stereo', 'Stereo', true), ...outFields()],
  fn: async (o) => { const rate = 44100; const L = A.declick(A.noise(rate, Number(o.secs), o.color, (Number(o.vol) / 100) * 0.9, 7), rate, 50); const ch = o.stereo ? [L, A.declick(A.noise(rate, Number(o.secs), o.color, (Number(o.vol) / 100) * 0.9, 99), rate, 50)] : [L]; return [...(await genOut({ rate, ch }, `${o.color}-noise`, o)), note(o.color === 'white' ? 'White noise has equal energy at every frequency — it sounds bright, like static.' : o.color === 'pink' ? 'Pink noise falls 3 dB per octave — balanced, like steady rain.' : 'Brown noise falls 6 dB per octave — deep, like a waterfall or wind.')]; } });
const sweep = formTool(S, { id: 'frequency-sweep', name: 'Frequency Sweep', desc: 'A tone that glides from one frequency to another — test speakers, headphones or your hearing range', icon: I.trending, group: 'Generate', keywords: 'frequency sweep chirp generator 20hz 20khz speaker test hearing range', action: 'Make sweep',
  fields: [fNum('from', 'From (Hz)', 20, { min: 1, max: 24000 }), fNum('to', 'To (Hz)', 20000, { min: 1, max: 24000 }), fNum('secs', 'Length (seconds)', 10, { min: 0.5, max: 600, step: 0.5 }), fSeg('curve', 'Sweep', [['log', 'Logarithmic (even per octave)'], ['lin', 'Linear']], 'log'), fRange('vol', 'Volume', 40, 1, 100, 1, (v) => `${v}%`), ...outFields()],
  fn: async (o) => { const rate = 48000, a = Number(o.from), b = Number(o.to), T = Number(o.secs); if (Math.max(a, b) > rate / 2) fail('Frequencies must be under 24,000 Hz'); const fq = (t: number) => (o.curve === 'log' ? a * (b / a) ** (t / T) : a + ((b - a) * t) / T); return genOut({ rate, ch: [A.declick(A.tone(rate, T, fq, 'sine', (Number(o.vol) / 100) * 0.9), rate)] }, `sweep-${a}-${b}hz`, o, [['Sweep', `${a} → ${b} Hz`]]); } });
const binaural = formTool(S, { id: 'binaural-beats', name: 'Binaural Beats', desc: 'Two slightly different tones, one in each ear, that you hear as a slow beat — for relaxation experiments (use headphones)', icon: I.music, group: 'Generate', keywords: 'binaural beats generator alpha theta delta focus relax meditation headphones', action: 'Make beats',
  fields: [fNum('carrier', 'Base tone (Hz)', 200, { min: 40, max: 1500 }), fNum('beat', 'Beat (Hz)', 10, { min: 0.5, max: 40, step: 0.5 }), fNum('secs', 'Length (seconds)', 60, { min: 5, max: 3600 }), fRange('vol', 'Volume', 30, 1, 100, 1, (v) => `${v}%`), ...outFields()],
  fn: async (o) => { const rate = 44100, c = Number(o.carrier), b = Number(o.beat), T = Number(o.secs), amp = (Number(o.vol) / 100) * 0.9; const band = b < 4 ? 'delta (under 4 Hz)' : b < 8 ? 'theta (4–8 Hz)' : b < 13 ? 'alpha (8–13 Hz)' : b < 30 ? 'beta (13–30 Hz)' : 'gamma (over 30 Hz)';
    return [...(await genOut({ rate, ch: [A.declick(A.tone(rate, T, () => c - b / 2, 'sine', amp), rate, 500), A.declick(A.tone(rate, T, () => c + b / 2, 'sine', amp), rate, 500)] }, `binaural-${c}hz-${b}hz`, o, [['Left ear', `${c - b / 2} Hz`], ['Right ear', `${c + b / 2} Hz`], ['Beat', `${b} Hz, ${band}`]])), note('Listen with headphones — the beat only appears when each ear hears its own tone. Keep the volume low. These are a sound experiment, not a treatment.')]; } });
const dtmf = formTool(S, { id: 'dtmf-tone-generator', name: 'DTMF Tone Generator', desc: 'The touch-tone sounds of phone keys — type a number and get its tones as audio', icon: I.phone, group: 'Generate', keywords: 'dtmf tone generator touch tone phone dial keypad sounds', action: 'Make tones',
  fields: [fText('digits', 'Keys (0–9, *, #, A–D; a comma is a pause)', '555-0123'), fNum('tone', 'Tone length (ms)', 120, { min: 40, max: 2000 }), fNum('gap', 'Gap (ms)', 80, { min: 20, max: 2000 }), fRange('vol', 'Volume', 50, 1, 100, 1, (v) => `${v}%`), ...outFields()],
  fn: async (o) => {
    const rate = 8000 * 6; const keys = [...String(o.digits).toUpperCase()].filter((k) => k !== '-' && k !== ' ' && k !== '(' && k !== ')' && k !== '+'); const bad = keys.filter((k) => k !== ',' && !A.DTMF[k]); if (bad.length) fail(`“${bad[0]}” isn’t a phone key`); if (!keys.length) fail('Type some keys');
    const T = Number(o.tone) / 1000, G = Number(o.gap) / 1000; const parts: Float32Array[] = []; const amp = (Number(o.vol) / 100) * 0.45;
    for (const k of keys) { if (k === ',') { parts.push(new Float32Array(Math.round(rate * 0.5))); continue; } const [lo, hi] = A.DTMF[k]; const a = A.tone(rate, T, () => lo, 'sine', amp), b = A.tone(rate, T, () => hi, 'sine', amp); for (let i = 0; i < a.length; i++) a[i] += b[i]; parts.push(A.declick(a, rate, 4), new Float32Array(Math.round(rate * G))); }
    const n = parts.reduce((s, x) => s + x.length, 0); const x = new Float32Array(n); let q = 0; for (const p of parts) { x.set(p, q); q += p.length; }
    return [...(await genOut({ rate, ch: [x] }, `dtmf-${keys.join('').replace(/[^0-9A-D]/g, '')}`, o, [['Keys', keys.filter((k) => k !== ',').length]])), table(['Key', 'Low (Hz)', 'High (Hz)'], [...new Set(keys.filter((k) => k !== ','))].map((k) => [k, ...A.DTMF[k]]))];
  } });

const imagesToGif: LiveTool = { ...gifMaker, id: 'images-to-gif', name: 'Images to GIF', section: S, group: 'Video & GIF', keywords: 'images to gif animated gif maker photos slideshow frames animation' };

export const MEDIA_AUDIO: LiveTool[] = [inspector, waveViewer, specTool, trimmer, joiner, volume, fader, normalize, silence, reverse, speed, tempo, pitch, mono, toWav, extract, toneGen, noiseGen, sweep, binaural, dtmf, imagesToGif];
