// Audio & video tools. Every input is made here with ffmpeg (sine tones, silence, a test pattern
// with a coloured corner so rotation and mirroring can be seen), and every output is checked with
// ffmpeg / ffprobe — not with the app's own decoder — for its length, size, codecs, pitch and
// loudness (EBU R128). Recorders run against Chromium's fake camera, microphone and screen.
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createRequire } from 'node:module';
import { unzipSync } from 'fflate';
import { eq, has, ok, match } from './_assert.mjs';
import { dir, put } from './_fixtures.mjs';

const require = createRequire(import.meta.url);
const { PNG } = require('pngjs');
const { GIFEncoder, quantize, applyPalette } = require('gifenc');
const ff = (...a) => execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', ...a], { cwd: dir, maxBuffer: 1 << 28 });
const work = mkdtempSync(join(dir, 'out-'));
let n = 0;
const save = (buf, ext) => { const p = join(work, `o${n++}.${ext}`); writeFileSync(p, buf); return p; };
const extOf = (name) => name.split('.').pop();
/** ffprobe of an output: { dur, streams: [{ codec_type, codec_name, width, height, sample_rate, channels, nb_frames }] } */
function probe(m) {
  const p = save(m.bytes, extOf(m.name));
  const j = JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-show_format', '-show_streams', '-count_frames', '-of', 'json', p]).toString());
  return { dur: Number(j.format.duration), fmt: j.format.format_name, v: j.streams.find((s) => s.codec_type === 'video'), a: j.streams.find((s) => s.codec_type === 'audio'), streams: j.streams };
}
/** Decoded samples of one channel (or the mix) as Float32 at the file's own rate. */
function pcm(m, chan = null, rate = 48000) {
  const p = save(m.bytes, extOf(m.name));
  const af = chan === null ? ['-ac', '1'] : ['-af', `pan=mono|c0=c${chan}`];
  const raw = execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-i', p, ...af, '-ar', String(rate), '-f', 'f32le', '-'], { maxBuffer: 1 << 28 });
  return new Float32Array(raw.buffer, raw.byteOffset, raw.length / 4);
}
/** Frequency of a steady tone by zero crossings over the middle of the signal. */
function freq(x, rate = 48000, from = 0.2, to = 0.8) {
  const a = Math.floor(x.length * from), b = Math.floor(x.length * to); let z = 0;
  for (let i = a + 1; i < b; i++) if ((x[i - 1] < 0) !== (x[i] < 0)) z++;
  return z / 2 / ((b - a) / rate);
}
const peak = (x, a = 0, b = x.length) => { let p = 0; for (let i = a; i < b; i++) p = Math.max(p, Math.abs(x[i])); return p; };
const rms = (x, a = 0, b = x.length) => { let s = 0; for (let i = a; i < b; i++) s += x[i] * x[i]; return Math.sqrt(s / Math.max(1, b - a)); };
const db = (v) => 20 * Math.log10(v);
function lufsOf(m) {
  const p = save(m.bytes, extOf(m.name));
  const txt = String(spawnSync('ffmpeg', ['-hide_banner', '-nostats', '-i', p, '-af', 'ebur128', '-f', 'null', '-']).stderr);
  const mm = txt.slice(txt.lastIndexOf('Summary:')).match(/I:\s+(-?[\d.]+) LUFS/); return mm ? Number(mm[1]) : NaN;
}
/** One decoded video frame (RGB) at time t, scaled to w×h, for pixel checks. */
function frameAt(m, t, w = 32, h = 32) {
  const p = save(m.bytes, extOf(m.name));
  const raw = execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-ss', String(t), '-i', p, '-frames:v', '1', '-vf', `scale=${w}:${h}:flags=area`, '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], { maxBuffer: 1 << 26 });
  return { at: (x, y) => [...raw.subarray((y * w + x) * 3, (y * w + x) * 3 + 3)] };
}
const near = (a, b, tol, what) => ok(Math.abs(a - b) <= tol, `${what}: ${a} is not within ${tol} of ${b}`);
const isRed = (c) => c[0] > 160 && c[1] < 90 && c[2] < 90;
const isBlue = (c) => c[2] > 160 && c[0] < 90 && c[1] < 90;
const pngSize = (b) => [b.readUInt32BE(16), b.readUInt32BE(20)];
const pngPx = (b, x, y) => { const p = PNG.sync.read(b); const i = (y * p.width + x) * 4; return [p.data[i], p.data[i + 1], p.data[i + 2], p.data[i + 3]]; };

// ---------- fixtures ----------
const sine = (f, secs, amp = 0.5) => `aevalsrc=${amp}*sin(2*PI*${f}*t):s=48000:d=${secs}`;
ff('-f', 'lavfi', '-i', 'aevalsrc=0.5*sin(2*PI*1000*t)|0.5*sin(2*PI*1000*t):s=48000:d=2', '-c:a', 'pcm_s16le', 'tone1k.wav');
ff('-f', 'lavfi', '-i', 'aevalsrc=0.5*sin(2*PI*440*t)|0.25*sin(2*PI*880*t):s=48000:d=2', '-c:a', 'pcm_s16le', 'leftright.wav');
ff('-f', 'lavfi', '-i', sine(440, 3, 0.4), '-c:a', 'libmp3lame', '-b:a', '128k', 'a440.mp3');
ff('-f', 'lavfi', '-i', sine(660, 1.5, 0.4), '-c:a', 'libvorbis', 'e660.ogg');
ff('-f', 'lavfi', '-i', sine(880, 1, 0.4), '-c:a', 'flac', 'a880.flac');
ff('-f', 'lavfi', '-i', sine(440, 4, 0.1), '-c:a', 'pcm_s16le', 'quiet.wav');
// 0.5 s tone, 1.5 s silence, 0.5 s tone, 1 s silence, 0.5 s tone (4 s); and 1 s of silence around a tone.
ff('-f', 'lavfi', '-i', `aevalsrc='0.5*sin(2*PI*500*t)*(lt(t,0.5)+between(t,2,2.5)+gte(t,3.5))':s=48000:d=4`, '-c:a', 'pcm_s16le', 'gaps.wav');
ff('-f', 'lavfi', '-i', `aevalsrc='0.5*sin(2*PI*500*t)*between(t,1,2)':s=48000:d=3`, '-c:a', 'pcm_s16le', 'padded.wav');
ff('-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=mono', '-t', '1', '-c:a', 'pcm_s16le', 'silent.wav');
// A 320×240 test video: blue, with a red top-left quarter, a moving white bar and a 440 Hz tone.
const pattern = "color=c=blue:s=320x240:r=30:d=3,drawbox=x=0:y=0:w=160:h=120:color=red:t=fill[bg];color=c=white:s=20x40:r=30:d=3[bar];[bg][bar]overlay=x='mod(t*100,300)':y=200";
ff('-f', 'lavfi', '-i', pattern, '-f', 'lavfi', '-i', sine(440, 3, 0.4), '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-g', '30', '-c:a', 'aac', '-b:a', '128k', '-shortest', '-metadata', 'creation_time=2024-03-05T10:20:30Z', 'clip.mp4');
ff('-f', 'lavfi', '-i', pattern, '-f', 'lavfi', '-i', sine(440, 3, 0.4), '-c:v', 'libvpx-vp9', '-b:v', '600k', '-deadline', 'realtime', '-c:a', 'libopus', '-shortest', 'clip.webm');
ff('-f', 'lavfi', '-i', pattern, '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-an', 'silent.mp4');
// A phone-style portrait video: stored landscape with a 90° rotation flag.
ff('-display_rotation', '-90', '-i', join(dir, 'silent.mp4'), '-c', 'copy', 'rotated.mp4');
// A big one for compression: 1280×720, noisy so it doesn't compress to nothing.
ff('-f', 'lavfi', '-i', 'testsrc2=s=1280x720:r=30:d=2', '-f', 'lavfi', '-i', sine(440, 2, 0.4), '-c:v', 'libx264', '-b:v', '6M', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest', 'hd.mp4');
// An animated GIF: red 100 ms, green 200 ms, blue 300 ms, looping forever.
{
  const W = 20, H = 10, enc = GIFEncoder();
  for (const [i, [r, g, b]] of [[255, 0, 0], [0, 255, 0], [0, 0, 255]].entries()) {
    const px = new Uint8Array(W * H * 4); for (let k = 0; k < W * H; k++) { px[k * 4] = r; px[k * 4 + 1] = g; px[k * 4 + 2] = b; px[k * 4 + 3] = 255; }
    if (i === 2) for (let y = 0; y < 3; y++) for (let x = 0; x < 3; x++) { const k = (y * W + x) * 4; px[k] = 255; px[k + 1] = 255; px[k + 2] = 255; }
    const pal = quantize(px, 16); enc.writeFrame(applyPalette(px, pal), W, H, { palette: pal, delay: (i + 1) * 100, repeat: i === 0 ? 0 : undefined });
  }
  enc.finish(); put('three.gif', enc.bytes());
}
{ const img = (c) => { const p = new PNG({ width: 40, height: 20 }); for (let i = 0; i < p.data.length; i += 4) { p.data.set(c, i); p.data[i + 3] = 255; } return PNG.sync.write(p); }; put('f1.png', img([255, 0, 0])); put('f2.png', img([0, 0, 255])); }
const F = Object.fromEntries(['tone1k.wav', 'leftright.wav', 'a440.mp3', 'e660.ogg', 'a880.flac', 'quiet.wav', 'gaps.wav', 'padded.wav', 'silent.wav', 'clip.mp4', 'clip.webm', 'silent.mp4', 'rotated.mp4', 'hd.mp4', 'three.gif', 'f1.png', 'f2.png'].map((k) => [k, join(dir, k)]));
const T = 60000; // video steps are slower
const secs = (s) => { const m = String(s).match(/^(?:(\d+):)?(\d+):(\d+(?:\.\d+)?)$/); ok(m, `not a time: ${s}`); return (Number(m[1] ?? 0) * 60 + Number(m[2])) * 60 + Number(m[3]); };

// ---------- recorders ----------
async function record(page, ms, extra) {
  await page.click('#rec-start'); await page.waitForFunction(() => document.querySelector('#rec-start').textContent === 'Stop', null, { timeout: 10000 });
  if (extra) await extra();
  await page.waitForTimeout(ms); await page.click('#rec-start');
  await page.waitForSelector('#rec-result [data-out="media"], #rec-result .out-audio, #rec-result .out-video', { timeout: 15000 });
}
const recBlob = (page, sel) => page.$eval(sel, async (el) => { const r = await fetch(el.src); const b = new Uint8Array(await r.arrayBuffer()); let s = ''; for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000)); return { b64: btoa(s), type: r.headers.get('content-type') }; });
const asMedia = (x, ext) => ({ bytes: Buffer.from(x.b64, 'base64'), name: `rec.${ext}` });

export default {
  // ---------- inspect ----------
  'audio-inspector': [
    { files: [F['tone1k.wav']], check: (r) => { eq(r.stat('Length'), '0:02.00'); eq(r.stat('Sample rate'), '48,000 Hz'); eq(r.stat('Channels'), 'Stereo'); eq(r.stat('Peak'), '-6.0 dB'); near(Number(r.stat('Loudness').replace('−', '-').split(' ')[0]), -6, 0.3, 'LUFS of a −6 dBFS 1 kHz stereo sine'); eq(r.stat('Clipped samples'), '0'); eq(r.stat('Bitrate'), '1536 kbps'); eq(r.image(0).w, 1200); has(r.table(1).rows.map((x) => x.join('=')).join(' '), 'Samples per channel=96,000'); } },
    { files: [F['gaps.wav']], check: (r) => { eq(r.stat('Channels'), 'Mono'); near(Number(r.stat('Silent').replace('%', '')), 62, 3, 'silent share'); } },
    { files: [F['a440.mp3']], check: (r) => { near(secs(r.stat('Length')), 3, 0.06, 'mp3 length'); has(r.table(1).rows[0].join(' '), 'MP3'); } },
    { files: [F['silent.wav']], check: (r) => { eq(r.stat('Loudness'), '—'); eq(r.stat('Silent'), '100%'); } },
  ],
  'waveform-viewer': [
    { files: [F['gaps.wav']], opts: { w: 800, h: 200, axis: false, style: 'mirror' }, check: (r) => {
      const im = r.image(0); eq([im.w, im.h].join('×'), '800×200'); const b = Buffer.from(im.b64, 'base64');
      const inTone = pngPx(b, 50, 100), inGap = pngPx(b, 250, 100), gapEdge = pngPx(b, 250, 20); ok(inTone[2] > 180 && inTone[0] < 100, `tone drawn ${inTone}`); ok(inGap[0] > 200 || gapEdge[0] > 240, 'gap is flat'); eq(gapEdge.join(), '255,255,255,255', 'no ink above the flat line');
    } },
    { opts: { bg: 'transparent', axis: true }, check: (r) => { const b = Buffer.from(r.image(0).b64, 'base64'); eq(pngSize(b).join('×'), '800×222'); eq(pngPx(b, 250, 10)[3], 0, 'transparent background'); } },
    { opts: { split: true, style: 'bars' }, files: [F['leftright.wav']], check: (r) => eq(r.stat('Picture'), '800 × 222') },
  ],
  'audio-spectrogram': [
    { files: [F['tone1k.wav']], check: (r) => { eq(r.stat('Strongest frequency'), '1000 Hz'); eq(r.stat('Highest frequency possible'), '24,000 Hz'); eq(r.image(0).w, 1248); eq(r.image(0).h, 446); } },
    { files: [F['a440.mp3']], opts: { scale: 'linear', fft: '4096' }, check: (r) => near(Number(r.stat('Strongest frequency').split(' ')[0]), 440, 4, 'mp3 tone') },
  ],
  // ---------- edit ----------
  'audio-trimmer': [
    { files: [F['a440.mp3']], opts: { start: '0.5', end: '1.75' }, check: (r) => { const m = r.media(0); eq(m.name, 'a440-trimmed.wav'); const p = probe(m); near(p.dur, 1.25, 0.003, 'trimmed length'); near(freq(pcm(m)), 440, 3, 'pitch kept'); eq(r.stat('Kept'), '0:00.50 → 0:01.75'); eq(r.image(0).label, 'The kept part is in colour'); } },
    { opts: { start: '0', end: '', fin: 500, fout: 0 }, check: (r) => { const x = pcm(r.media(0)); ok(peak(x, 0, 2400) < 0.05, 'fades in from silence'); ok(peak(x, 48000, 50000) > 0.35, 'full level after the fade'); } },
    { opts: { start: '5', end: '' }, error: /only 0:03/ },
    { opts: { start: '2', end: '1' }, error: /after the start/ },
    { opts: { start: 'abc', end: '' }, error: /isn’t a start time/ },
    { opts: { start: '1', end: '2', fin: 0, out: 'small' }, check: (r) => { const m = r.media(0); const p = probe(m); match(m.name, /\.(m4a|webm)$/); ok(['aac', 'opus'].includes(p.a.codec_name), `codec ${p.a.codec_name}`); near(p.dur, 1, 0.06, 'compressed length'); near(freq(pcm(m)), 440, 4, 'compressed pitch'); } },
  ],
  'audio-joiner': [
    { files: [F['a880.flac'], F['e660.ogg']], check: (r) => { const m = r.media(0); eq(m.name, 'joined.wav'); const x = pcm(m); near(x.length / 48000, 2.5, 0.01, 'joined length'); near(freq(x, 48000, 0.05, 0.35), 880, 4, 'first part'); near(freq(x, 48000, 0.5, 0.95), 660, 4, 'second part'); eq(r.table(0).rows.map((x) => x[1]).join(), 'a880.flac,e660.ogg'); } },
    { opts: { gap: 1 }, check: (r) => { const x = pcm(r.media(0)); near(x.length / 48000, 3.5, 0.01, 'with a gap'); { let at = -1, pk = 0; for (let i = 52800; i < 91200; i++) if (Math.abs(x[i]) > pk) { pk = Math.abs(x[i]); at = i; } ok(pk < 0.001, `gap is silent: ${pk} at ${(at / 48000).toFixed(3)} s`); } } },
    { opts: { gap: 0, xfade: 0.5 }, check: (r) => { const x = pcm(r.media(0)); near(x.length / 48000, 2, 0.01, 'crossfaded length'); } },
  ],
  'change-audio-volume': [
    { files: [F['quiet.wav']], opts: { db: 6, limit: false }, check: (r) => { const x = pcm(r.media(0)); near(db(peak(x)), db(0.1) + 6, 0.15, 'peak after +6 dB'); eq(r.stat('Peak'), '-20.0 dB → -14.0 dB'); } },
    { opts: { by: 'pct', pct: 50 }, check: (r) => near(peak(pcm(r.media(0))), 0.05, 0.002, '50% volume') },
    { files: [F['tone1k.wav']], opts: { by: 'db', db: 20, limit: true }, check: (r) => { const x = pcm(r.media(0), 0); ok(peak(x) <= 0.97, `limited peak ${peak(x)}`); ok(peak(x) > 0.9, 'still loud'); } },
  ],
  'audio-fade-in-out': [
    { files: [F['a440.mp3']], opts: { fin: 1, fout: 1, curve: 'linear' }, check: (r) => { const x = pcm(r.media(0)); const s = 48000; ok(rms(x, 0, s * 0.1) < rms(x, s * 0.4, s * 0.6) && rms(x, s * 0.4, s * 0.6) < rms(x, s * 1.2, s * 1.8), 'rises'); near(rms(x, s * 0.45, s * 0.55) / rms(x, s * 1.4, s * 1.6), 0.5, 0.06, 'linear midpoint'); ok(rms(x, x.length - 2400) < 0.02, 'ends silent'); } },
    { opts: { fin: 2, fout: 2 }, error: /add up to more/ },
  ],
  'normalize-audio': [
    { files: [F['quiet.wav']], check: (r) => { const m = r.media(0); near(lufsOf(m), -14, 0.5, 'ffmpeg ebur128 of the result'); match(r.stat('Loudness'), /→ -14\.0 LUFS/); } },
    { opts: { mode: 'peak', peakDb: -1 }, check: (r) => near(db(peak(pcm(r.media(0)))), -1, 0.1, 'peak level') },
    { opts: { mode: 'lufs', target: '-23' }, check: (r) => near(lufsOf(r.media(0)), -23, 0.5, '−23 LUFS') },
    { files: [F['silent.wav']], opts: { mode: 'lufs' }, error: /too quiet/ },
  ],
  'remove-silence': [
    { files: [F['gaps.wav']], opts: { min: 600, pad: 100 }, check: (r) => { const x = pcm(r.media(0)); near(x.length / 48000, 1.5 + 0.4, 0.04, 'three tones and their padding'); has(r.stat('Removed'), 'in 2 places'); } },
    { files: [F['padded.wav']], opts: { where: 'ends', pad: 0 }, check: (r) => near(pcm(r.media(0)).length / 48000, 1, 0.03, 'start and end cut') },
    { files: [F['silent.wav']], error: /quieter than the threshold/ },
  ],
  'reverse-audio': { files: [F['padded.wav']], check: (r) => { const a = pcm(r.media(0)); near(a.length / 48000, 3, 0.002, 'same length'); ok(peak(a, 0, 40000) < 0.001 && peak(a, 60000, 90000) > 0.4, 'tone is in the middle'); eq(r.media(0).name, 'padded-reversed.wav'); } },
  'change-audio-speed': [
    { files: [F['a440.mp3']], opts: { speed: 2 }, check: (r) => { const x = pcm(r.media(0)); near(x.length / 48000, 1.5, 0.03, 'half as long'); near(freq(x), 880, 6, 'an octave up'); } },
    { opts: { speed: 0.5 }, check: (r) => { const x = pcm(r.media(0)); near(x.length / 48000, 6, 0.06, 'twice as long'); near(freq(x), 220, 3, 'an octave down'); } },
  ],
  'change-tempo-keep-pitch': [
    { files: [F['a440.mp3']], opts: { tempo: 150 }, check: (r) => { const x = pcm(r.media(0)); near(x.length / 48000, 2, 0.05, 'two-thirds the length'); near(freq(x), 440, 5, 'same pitch'); } },
    { opts: { tempo: 50 }, check: (r) => { const x = pcm(r.media(0)); near(x.length / 48000, 6, 0.08, 'twice as long'); near(freq(x), 440, 5, 'same pitch'); } },
  ],
  'pitch-shifter': [
    { files: [F['a440.mp3']], opts: { st: 12 }, check: (r) => { const x = pcm(r.media(0)); near(x.length / 48000, 3, 0.03, 'same length'); near(freq(x), 880, 8, 'an octave up'); } },
    { opts: { st: -5, cents: 0 }, check: (r) => near(freq(pcm(r.media(0))), 440 * 2 ** (-5 / 12), 5, 'a fourth down') },
  ],
  'stereo-to-mono': [
    { files: [F['leftright.wav']], opts: { mode: 'left' }, check: (r) => { const p = probe(r.media(0)); eq(p.a.channels, 1); near(freq(pcm(r.media(0))), 440, 2, 'left'); } },
    { opts: { mode: 'right' }, check: (r) => near(freq(pcm(r.media(0))), 880, 2, 'right') },
    { opts: { mode: 'swap' }, check: (r) => { const m = r.media(0); eq(probe(m).a.channels, 2); near(freq(pcm(m, 0)), 880, 2, 'new left'); near(freq(pcm(m, 1)), 440, 2, 'new right'); } },
    { opts: { mode: 'mix' }, check: (r) => { const x = pcm(r.media(0)); eq(probe(r.media(0)).a.channels, 1); near(rms(x), Math.sqrt((0.25 ** 2 + 0.125 ** 2) / 2), 0.005, 'average of both'); } },
    { files: [F['a880.flac']], opts: { mode: 'swap' }, error: /mono/ },
  ],
  'audio-to-wav-converter': [
    { files: [F['a440.mp3']], opts: { rate: '16000', bits: '24', chan: '2' }, check: (r) => { const p = probe(r.media(0)); eq(p.a.codec_name, 'pcm_s24le'); eq(p.a.sample_rate, '16000'); eq(p.a.channels, 2); near(p.dur, 3, 0.06, 'length'); near(freq(pcm(r.media(0), 0, 16000), 16000), 440, 3, 'pitch'); eq(r.media(0).name, 'a440.wav'); } },
    { files: [F['e660.ogg']], opts: { rate: 'keep', bits: '32', chan: 'keep' }, check: (r) => { const p = probe(r.media(0)); eq(p.a.codec_name, 'pcm_f32le'); eq(p.a.sample_rate, '48000'); eq(r.stat('Bit depth'), '32-bit float'); } },
  ],
  'extract-audio-from-video': [
    { files: [F['clip.mp4']], check: (r) => { const m = r.media(0); eq(m.name, 'clip-audio.wav'); near(probe(m).dur, 3, 0.08, 'soundtrack length'); near(freq(pcm(m)), 440, 3, 'soundtrack pitch'); } },
    { files: [F['clip.webm']], opts: { out: 'small' }, check: (r) => { const p = probe(r.media(0)); ok(['aac', 'opus'].includes(p.a.codec_name), p.a.codec_name); near(freq(pcm(r.media(0))), 440, 4, 'webm soundtrack'); } },
    { files: [F['silent.mp4']], error: /no sound|sound track|silent/i },
  ],
  // ---------- generate ----------
  'tone-generator': [
    { opts: { freq: 1000, secs: 2, vol: 50 }, check: (r) => { const m = r.media(0); const x = pcm(m); near(x.length / 48000, 2, 0.002, 'length'); near(freq(x), 1000, 1, 'frequency'); near(peak(x, 4800, 90000), 0.45, 0.01, 'volume'); eq(r.stat('Note'), 'B5'); eq(m.name, 'tone-1000hz.wav'); } },
    { opts: { freq: 440, wave: 'square' }, check: (r) => { eq(r.stat('Note'), 'A4'); const x = pcm(r.media(0)); near(freq(x), 440, 2, 'square'); ok(rms(x, 10000, 80000) / peak(x, 10000, 80000) > 0.9, 'square wave is flat-topped'); } },
    { opts: { freq: 30000 }, error: /under 24,000/ },
  ],
  'white-pink-brown-noise': [
    { opts: { color: 'white', secs: 3, stereo: true }, check: (r) => { const m = r.media(0); const p = probe(m); eq(p.a.channels, 2); near(p.dur, 3, 0.01, 'length'); const x = pcm(m, 0, 44100); const y = pcm(m, 1, 44100); let c = 0; for (let i = 0; i < x.length; i++) c += x[i] * y[i]; ok(Math.abs(c / x.length) / rms(x) ** 2 < 0.05, 'channels are independent'); } },
    { opts: { color: 'brown', stereo: false }, check: (r) => { const x = pcm(r.media(0), null, 44100); let d = 0; for (let i = 1; i < x.length; i++) d += (x[i] - x[i - 1]) ** 2; const k = Math.sqrt(d / x.length) / rms(x); ok(k < 0.25, `brown noise is mostly low frequencies (${k.toFixed(3)}; white is 1.41)`); } },
  ],
  'frequency-sweep': [
    { opts: { from: 100, to: 1600, secs: 4, curve: 'log' }, check: (r) => { const x = pcm(r.media(0)); near(x.length / 48000, 4, 0.002, 'length'); near(freq(x, 48000, 0.24, 0.26), 100 * 16 ** 0.25, 12, 'quarter of the way, log'); near(freq(x, 48000, 0.74, 0.76), 100 * 16 ** 0.75, 40, 'three-quarters, log'); } },
    { opts: { curve: 'lin' }, check: (r) => near(freq(pcm(r.media(0)), 48000, 0.49, 0.51), 850, 25, 'halfway, linear') },
  ],
  'binaural-beats': { opts: { carrier: 200, beat: 10, secs: 5 }, check: (r) => { const m = r.media(0); near(freq(pcm(m, 0, 44100), 44100), 195, 1, 'left ear'); near(freq(pcm(m, 1, 44100), 44100), 205, 1, 'right ear'); has(r.stat('Beat'), 'alpha'); } },
  'dtmf-tone-generator': [
    { opts: { digits: '1#', tone: 200, gap: 100 }, check: (r) => { const m = r.media(0); const x = pcm(m); near(x.length / 48000, 0.6, 0.002, 'two keys'); eq(r.table(0).rows.map((x) => x.join('/')).join(' '), '1/697/1209 #/941/1477'); eq(r.stat('Keys'), '2');
      // Goertzel check on the first key: 697 + 1209 Hz, not 941 / 1477.
      const g = (f, a, b) => { const w = (2 * Math.PI * f) / 48000, c = 2 * Math.cos(w); let s1 = 0, s2 = 0; for (let i = a; i < b; i++) { const s = x[i] + c * s1 - s2; s2 = s1; s1 = s; } return s1 * s1 + s2 * s2 - c * s1 * s2; };
      ok(g(697, 0, 9600) > 50 * g(941, 0, 9600) && g(1209, 0, 9600) > 50 * g(1477, 0, 9600), 'key 1'); ok(g(941, 14400, 24000) > 50 * g(697, 14400, 24000), 'key #'); } },
    { opts: { digits: '12x' }, error: /“X” isn’t a phone key/ },
  ],
  'images-to-gif': { files: [F['f1.png'], F['f2.png']], opts: { width: 40, delay: 250 }, check: (r) => { const b = Buffer.from(r.image(0).b64, 'base64'); eq(b.subarray(0, 6).toString(), 'GIF89a'); eq(b.readUInt16LE(6), 40); eq(b.readUInt16LE(8), 20); eq(r.stat('Length'), '0.50 s'); const p = probe({ bytes: b, name: 'x.gif' }); eq(Number(p.v.nb_read_frames), 2); } },

  // ---------- video: inspect & frames ----------
  'video-metadata': [
    { files: [F['clip.mp4']], timeout: T, check: (r) => { eq(r.stat('Resolution'), '320 × 240'); eq(r.stat('Frame rate'), '30 fps'); eq(r.stat('Video'), 'H.264 / AVC'); eq(r.stat('Audio'), 'AAC'); const t = Object.fromEntries(r.table(0).rows); eq(t['Frames'], '90'); eq(t['Aspect ratio'], '4:3'); has(t['Keyframes'], '3 (one every 30 frames)'); eq(t['Created'], '2024-03-05 10:20:30 UTC'); match(t['Made with'], /Lavf/); has(t['Audio'], '48,000 Hz, mono'); eq(r.image(0).w, 320); } },
    { files: [F['clip.webm']], timeout: T, check: (r) => { eq(r.stat('Video'), 'VP9'); eq(r.stat('Audio'), 'Opus'); const t = Object.fromEntries(r.table(0).rows); near(Number(t['Length'].match(/\(([\d.]+) s\)/)[1]), 3, 0.05, 'length'); has(t['File type'], 'WebM'); } },
    { files: [F['rotated.mp4']], timeout: T, check: (r) => { eq(r.stat('Resolution'), '240 × 320'); const t = Object.fromEntries(r.table(0).rows); eq(t['Rotation'], '90° (shown upright)'); eq(r.image(0).w, 240); eq(t['Audio'], 'none found'); } },
  ],
  'video-frame-extractor': [
    { files: [F['clip.mp4']], opts: { times: '0, 1.5, 2.9' }, timeout: T, check: (r) => { eq(r.stat('Frames'), '3'); const z = unzipSync(new Uint8Array(r.file(0).bytes)); eq(Object.keys(z).length, 3); const b = Buffer.from(r.image(0).b64, 'base64'); eq(pngSize(b).join('×'), '320×240'); ok(isRed(pngPx(b, 40, 40)) && isBlue(pngPx(b, 280, 40)), 'red corner top-left'); const bar = (k) => { const im = Buffer.from(r.image(k).b64, 'base64'); for (let x = 0; x < 320; x += 2) { const c = pngPx(im, x, 220); if (c[0] > 200 && c[1] > 200 && c[2] > 200) return x; } return -1; }; near(bar(0), 0, 4, 'bar at 0 s'); near(bar(1), 150, 6, 'bar at 1.5 s'); } },
    { opts: { mode: 'all', start: '1', end: '1.5', fmt: 'jpg' }, timeout: T, check: (r) => { eq(r.stat('Frames'), '15'); match(r.image(0).name, /\.jpg$/); has(r.note(0).text, 'Showing 8 of 15'); } },
    { opts: { mode: 'at', times: '5' }, error: /after the end/ },
  ],
  'video-thumbnails': { files: [F['clip.webm']], opts: { count: 6, cols: 3, width: 960 }, timeout: T, check: (r) => { const im = r.image(0); eq(im.w, 960); eq(r.stat('Frames'), '6'); eq(r.stat('Every'), '0:00.50'); const th = ((960 - 6 * 4) / 3) * 0.75; near(im.h, Math.round(960 / 26) + 6 + 2 * th + 3 * 6, 2, 'sheet height'); } },
  'video-to-gif': [
    { files: [F['clip.mp4']], opts: { start: '1', len: 1, width: 160, fps: '12' }, timeout: T, check: (r) => { const b = Buffer.from(r.image(0).b64, 'base64'); eq(b.subarray(0, 6).toString(), 'GIF89a'); eq(b.readUInt16LE(6), 160); eq(b.readUInt16LE(8), 120); const p = probe({ bytes: b, name: 'x.gif' }); eq(Number(p.v.nb_read_frames), 12); const f = frameAt({ bytes: b, name: 'x.gif' }, 0); ok(isRed(f.at(4, 4)) && isBlue(f.at(28, 4)), 'colours kept'); } },
    { opts: { start: '9' }, error: /only 0:03/ },
  ],
  'gif-frame-extractor': [
    { files: [F['three.gif']], check: (r) => { eq(r.stat('Frames'), '3'); eq(r.stat('Length'), '0.60 s'); eq(r.stat('Loops'), 'forever'); eq(r.table(0).rows.map((x) => x[1]).join(), '100 ms,200 ms,300 ms'); const z = unzipSync(new Uint8Array(r.file(0).bytes)); eq(Object.keys(z).sort().join(), 'three-001.png,three-002.png,three-003.png'); const b = Buffer.from(z['three-003.png']); eq(pngSize(b).join('×'), '20×10'); eq(pngPx(b, 1, 1).slice(0, 3).join(), '255,255,255'); eq(pngPx(b, 10, 5).slice(0, 3).join(), '0,0,255'); } },
  ],
  // ---------- video: edit ----------
  'trim-video': [
    { files: [F['clip.mp4']], opts: { start: '0.5', end: '2' }, timeout: T, check: (r) => { const m = r.media(0); const p = probe(m); near(p.dur, 1.5, 0.08, 'trimmed length'); eq(p.v.width, 320); eq(p.v.height, 240); near(Number(p.v.nb_read_frames), 45, 1, 'frames'); ok(p.a, 'has sound'); near(freq(pcm(m)), 440, 4, 'sound kept'); match(m.name, /clip-edited\.mp4$/); } },
    { files: [F['clip.webm']], opts: { start: '1', end: '', container: 'same' }, timeout: T, check: (r) => { const p = probe(r.media(0)); match(p.fmt, /webm|matroska/); ok(['vp9', 'vp8'].includes(p.v.codec_name), p.v.codec_name); eq(p.a.codec_name, 'opus'); near(p.dur, 2, 0.1, 'webm trimmed'); } },
    { opts: { start: '4' }, error: /only 0:03/ },
  ],
  'crop-video': [
    { files: [F['clip.mp4']], opts: { shape: '1:1', pos: 0 }, timeout: T, check: (r) => { const m = r.media(0); const p = probe(m); eq(`${p.v.width}×${p.v.height}`, '240×240'); const f = frameAt(m, 0.5); ok(isRed(f.at(4, 4)), 'red corner kept'); ok(isBlue(f.at(28, 4)), 'blue right'); } },
    { opts: { shape: 'custom', cl: 0, ct: 0, cw: 50, ch: 50 }, timeout: T, check: (r) => { const m = r.media(0); const p = probe(m); eq(`${p.v.width}×${p.v.height}`, '160×120'); const f = frameAt(m, 0.5); ok(isRed(f.at(16, 16)) && isRed(f.at(30, 30)), 'only the red quarter'); } },
    { opts: { shape: 'custom', cl: 60, cw: 60 }, error: /fit inside/ },
  ],
  'resize-video': [
    { files: [F['clip.mp4']], opts: { res: '480' }, timeout: T, check: (r) => { const p = probe(r.media(0)); eq(`${p.v.width}×${p.v.height}`, '640×480'); } },
    { opts: { res: 'custom', w: 200, h: 0 }, timeout: T, check: (r) => { const p = probe(r.media(0)); eq(`${p.v.width}×${p.v.height}`, '200×150'); eq(r.stat('Size'), '200 × 150'); } },
    { opts: { res: 'custom', w: 0, h: 0 }, error: /width, a height/ },
  ],
  'compress-video': { files: [F['hd.mp4']], opts: { q: 'small', res: '360' }, timeout: 120000, check: (r) => { const m = r.media(0); const p = probe(m); eq(`${p.v.width}×${p.v.height}`, '640×360'); eq(p.v.codec_name, 'h264'); ok(m.size < readFileSync(F['hd.mp4']).length / 4, `smaller: ${m.size}`); ok(p.a, 'sound kept'); near(p.dur, 2, 0.1, 'length'); } },
  'rotate-flip-video': [
    { files: [F['clip.mp4']], opts: { rot: '90', flip: 'none' }, timeout: T, check: (r) => { const m = r.media(0); const p = probe(m); eq(`${p.v.width}×${p.v.height}`, '240×320'); const f = frameAt(m, 0.2); ok(isRed(f.at(28, 4)), `red corner now top-right ${f.at(28, 4)}`); ok(isBlue(f.at(4, 4)), 'blue top-left'); } },
    { opts: { rot: '0', flip: 'h' }, timeout: T, check: (r) => { const m = r.media(0); const f = frameAt(m, 0.2); eq(`${probe(m).v.width}`, '320'); ok(isRed(f.at(28, 4)) && isBlue(f.at(4, 4)), 'mirrored'); } },
    { opts: { rot: '180', flip: 'none' }, timeout: T, check: (r) => { const f = frameAt(r.media(0), 0.2); ok(isRed(f.at(28, 28)) && isBlue(f.at(4, 4)), 'upside down'); } },
    { files: [F['rotated.mp4']], opts: { rot: '0', flip: 'none' }, timeout: T, check: (r) => { const p = probe(r.media(0)); eq(`${p.v.width}×${p.v.height}`, '240×320', 'phone rotation baked in'); } },
  ],
  'change-video-speed': [
    { files: [F['clip.mp4']], opts: { speed: 2, pitch: true, sound: true }, timeout: T, check: (r) => { const m = r.media(0); const p = probe(m); near(p.dur, 1.5, 0.1, 'half as long'); near(freq(pcm(m)), 440, 6, 'pitch kept'); } },
    { opts: { speed: 0.5, pitch: false }, timeout: 120000, check: (r) => { const m = r.media(0); const p = probe(m); near(p.dur, 6, 0.15, 'twice as long'); near(freq(pcm(m)), 220, 5, 'pitch dropped'); } },
    { opts: { speed: 2, sound: false }, timeout: T, check: (r) => { const p = probe(r.media(0)); ok(!p.a, 'no sound track'); eq(r.stat('Sound'), 'none'); } },
  ],
  'remove-audio-from-video': { files: [F['clip.mp4']], timeout: T, check: (r) => { const m = r.media(0); const p = probe(m); ok(!p.a, 'no audio stream'); ok(p.v, 'video kept'); near(p.dur, 3, 0.1, 'length'); } },
  'video-converter-webm-mp4': [
    { files: [F['clip.webm']], opts: { to: 'mp4' }, timeout: T, check: (r) => { const m = r.media(0); const p = probe(m); match(p.fmt, /mp4/); eq(p.v.codec_name, 'h264'); ok(p.a, 'sound'); near(p.dur, 3, 0.1, 'length'); match(m.name, /\.mp4$/); const f = frameAt(m, 1); ok(isRed(f.at(4, 4)) && isBlue(f.at(28, 4)), 'picture'); } },
    { files: [F['clip.mp4']], opts: { to: 'webm' }, timeout: T, check: (r) => { const p = probe(r.media(0)); match(p.fmt, /webm|matroska/); ok(['vp9', 'vp8'].includes(p.v.codec_name), p.v.codec_name); eq(p.a.codec_name, 'opus'); } },
  ],

  // ---------- recorders (Chromium's fake devices) ----------
  'voice-recorder': { widget: async ({ page }) => {
    eq(await page.textContent('#rec-time'), '0:00');
    await record(page, 1600, async () => { await page.waitForFunction(() => Number(document.querySelector('#rec-meter')?.dataset.level ?? 0) > 0.2, null, { timeout: 5000 }); });
    const x = await recBlob(page, '#rec-result .out-audio'); const m = asMedia(x, x.type.includes('mp4') ? 'm4a' : 'webm');
    const p = probe(m); ok(p.a, 'has audio'); near(p.dur || pcm(m).length / 48000, 1.6, 0.6, 'recorded length');
    await page.click('#rec-wav'); await page.waitForFunction(() => document.querySelectorAll('#rec-result .out-audio').length === 2, null, { timeout: 10000 });
    return `recorded ${p.a.codec_name}, level meter moved, WAV copy`;
  } },
  'webcam-recorder': { widget: async ({ page }) => {
    await page.selectOption('#rec-q', '480');
    await record(page, 1500, async () => { await page.waitForFunction(() => document.querySelector('#rec-preview')?.videoWidth > 0, null, { timeout: 5000 }); await page.click('#rec-pause'); await page.waitForTimeout(500); eq(await page.textContent('#rec-status'), 'Paused.'); await page.click('#rec-pause'); });
    const x = await recBlob(page, '#rec-result .out-video'); const m = asMedia(x, x.type.includes('mp4') ? 'mp4' : 'webm');
    const p = probe(m); ok(p.v && p.v.height >= 240, `video ${p.v?.width}×${p.v?.height}`); ok(p.a, 'with sound');
    return `recorded ${p.v.codec_name} ${p.v.width}×${p.v.height}, pause/resume`;
  } },
  'screen-recorder': { widget: async ({ page }) => {
    await page.setChecked('#rec-sys', false);
    await record(page, 1200);
    const x = await recBlob(page, '#rec-result .out-video'); const m = asMedia(x, x.type.includes('mp4') ? 'mp4' : 'webm'); const p = probe(m); ok(p.v, 'video');
    return `recorded the screen: ${p.v.codec_name} ${p.v.width}×${p.v.height}`;
  } },
  'webcam-photo': { widget: async ({ page }) => {
    eq(await page.$eval('#cam-snap', (b) => b.disabled), true, 'disabled until the camera starts');
    await page.click('#cam-open'); await page.waitForFunction(() => !document.querySelector('#cam-snap').disabled && document.querySelector('#cam-preview').videoWidth > 0, null, { timeout: 8000 });
    await page.selectOption('#cam-fmt', 'png'); await page.click('#cam-snap'); await page.waitForSelector('#cam-shots img', { timeout: 5000 });
    const meta = await page.$eval('#cam-shots', (e) => e.textContent); match(meta, /Photo 1 · \d+×\d+/);
    const img = await page.$eval('#cam-shots img', async (el) => { const b = await (await fetch(el.src)).blob(); const bm = await createImageBitmap(b); return { type: b.type, w: bm.width, h: bm.height }; });
    eq(img.type, 'image/png'); ok(img.w >= 320, `photo ${img.w}×${img.h}`);
    await page.selectOption('#cam-timer', '3'); await page.click('#cam-snap'); await page.waitForTimeout(1200); eq(await page.$eval('#cam-count', (e) => !e.hidden), true, 'countdown shows');
    await page.waitForFunction(() => document.querySelectorAll('#cam-shots img').length === 2, null, { timeout: 6000 });
    return `two photos ${img.w}×${img.h}, timer`;
  } },
  metronome: { widget: async ({ page }) => {
    eq(await page.textContent('#met-show'), '100'); eq(await page.$$eval('#met-dots .met-dot', (d) => d.length), 4);
    await page.fill('#met-bpm', '240'); eq(await page.textContent('#met-show'), '240'); eq(await page.textContent('#met-name'), 'Prestissimo');
    await page.selectOption('#met-beats', '3'); eq(await page.$$eval('#met-dots .met-dot', (d) => d.length), 3);
    await page.click('#met-go'); await page.waitForTimeout(1600); await page.click('#met-go');
    const beats = Number(await page.$eval('#met-dots', (d) => d.dataset.beats)); ok(beats >= 5 && beats <= 8, `${beats} beats in 1.6 s at 240 bpm`);
    for (let i = 0; i < 4; i++) { await page.click('#met-tap'); await page.waitForTimeout(500); }
    near(Number(await page.textContent('#met-show')), 120, 8, 'tap tempo');
    await page.keyboard.press('ArrowUp'); near(Number(await page.textContent('#met-show')), 121, 8, 'arrow key');
    return `${beats} beats, tap tempo, keys`;
  } },
};
