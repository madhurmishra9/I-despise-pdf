// Live tools that use the camera, microphone or screen. Recordings stay on the device: they are
// shown here and saved only when you press Save.
import * as A from '../../lib/audio';
import { h } from '../../lib/dom';
import { renderBlock } from '../../screens/live';
import { I } from '../icons';
import type { Block, WidgetTool } from '../types';
import { note } from './kit';
import { S, clock, size } from './media-audio';

const btn = (label: string, id: string, cls = 'secondary', onclick?: () => void) => h('button', { class: `btn ${cls}`, id, type: 'button', onclick }, label);
const stamp = () => { const d = new Date(); const p = (n: number) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`; };
const isPhone = () => /Android|iPhone|iPad|iPod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
function pickType(video: boolean): string {
  const list = video ? ['video/mp4;codecs=avc1,mp4a.40.2', 'video/mp4', 'video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm'] : ['audio/mp4', 'audio/webm;codecs=opus', 'audio/ogg;codecs=opus', 'audio/webm'];
  return list.find((t) => typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(t)) ?? '';
}
const extOf = (mime: string) => (mime.includes('mp4') ? (mime.startsWith('audio') ? 'm4a' : 'mp4') : mime.includes('ogg') ? 'ogg' : 'webm');
const denied = (what: string) => note(`The ${what} isn’t available. Allow access for this app in your device settings (or the browser’s site settings), then try again.`, 'warn');

/** Shared recorder screen: preview, timer, start / pause / stop, and the result. */
function recorder(host: HTMLElement, o: { kind: 'screen' | 'camera' | 'voice'; get: (opts: Record<string, any>) => Promise<MediaStream>; options: HTMLElement[]; read: () => Record<string, any> }) {
  const video = o.kind !== 'voice'; const preview = video ? (h('video', { class: 'out-video rec-preview', id: 'rec-preview', playsinline: true, muted: true, autoplay: true, hidden: true }) as HTMLVideoElement) : null;
  const meter = h('div', { class: 'rec-meter', id: 'rec-meter', hidden: true }, h('span', { class: 'rec-level' })); const timeEl = h('div', { class: 'big-num', id: 'rec-time', role: 'timer' }, '0:00');
  const result = h('div', { class: 'out', id: 'rec-result', 'aria-live': 'polite' }); const status = h('p', { class: 'muted small', id: 'rec-status' }, 'Nothing is recorded until you press Start.');
  let stream: MediaStream | null = null, rec: MediaRecorder | null = null, chunks: Blob[] = [], t0 = 0, paused = 0, pausedAt = 0, iv = 0, raf = 0, actx: AudioContext | null = null;
  const elapsed = () => (rec ? (rec.state === 'paused' ? pausedAt : performance.now()) - t0 - paused : 0);
  const stopAll = () => { clearInterval(iv); cancelAnimationFrame(raf); stream?.getTracks().forEach((t) => t.stop()); stream = null; actx?.close().catch(() => undefined); actx = null; if (preview) { preview.srcObject = null; preview.hidden = true; } meter.hidden = true; };
  const start = btn('Start recording', 'rec-start', 'primary', async () => {
    if (rec) { rec.stop(); return; }
    result.replaceChildren(); let s: MediaStream;
    try { s = await o.get(o.read()); } catch (e: any) { result.replaceChildren(renderBlock(e?.name === 'NotAllowedError' || e?.name === 'SecurityError' ? denied(o.kind === 'screen' ? 'screen' : o.kind === 'camera' ? 'camera' : 'microphone') : note(e?.message || 'Couldn’t start recording', 'warn'), 'rec')); return; }
    stream = s; const type = pickType(video && s.getVideoTracks().length > 0);
    try { rec = new MediaRecorder(s, type ? { mimeType: type, ...(video ? { videoBitsPerSecond: 5_000_000 } : { audioBitsPerSecond: 128_000 }) } : undefined); } catch { stopAll(); result.replaceChildren(renderBlock(note('This device can’t record this. Try another browser or update the system.', 'warn'), 'rec')); return; }
    chunks = []; rec.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
    rec.onstop = async () => {
      const mime = rec!.mimeType || type || (video ? 'video/webm' : 'audio/webm'); const blob = new Blob(chunks, { type: mime.split(';')[0] }); const secs = elapsed() / 1000; rec = null; stopAll(); start.textContent = 'Start recording'; pause.hidden = true; status.textContent = 'Recording finished.';
      const name = `${o.kind === 'screen' ? 'screen-recording' : o.kind === 'camera' ? 'webcam-video' : 'voice-memo'}-${stamp()}.${extOf(mime)}`;
      const blocks: Block[] = [{ t: 'media', kind: video ? 'video' : 'audio', blob, name }, { t: 'stats', items: [['Length', clock(secs, false)], ['File', size(blob.size)], ['Format', extOf(mime).toUpperCase()]] }];
      result.replaceChildren(...blocks.map((b) => renderBlock(b, 'rec')));
      if (!video) result.append(btn('Also make a WAV copy', 'rec-wav', 'ghost', async () => { try { const p = await A.decodeAudio(blob, name); const w = A.wav(p); result.append(renderBlock({ t: 'media', kind: 'audio', blob: new Blob([w as Uint8Array<ArrayBuffer>], { type: 'audio/wav' }), name: name.replace(/\.\w+$/, '.wav') }, 'rec')); } catch (e: any) { result.append(renderBlock(note(e.message, 'warn'), 'rec')); } }));
    };
    s.getVideoTracks()[0]?.addEventListener('ended', () => { if (rec && rec.state !== 'inactive') rec.stop(); });
    if (preview) { preview.srcObject = s; preview.hidden = false; preview.play().catch(() => undefined); }
    if (s.getAudioTracks().length && typeof AudioContext !== 'undefined') {
      actx = new AudioContext(); const an = actx.createAnalyser(); an.fftSize = 1024; actx.createMediaStreamSource(s).connect(an); const buf = new Float32Array(an.fftSize); meter.hidden = false; const bar = meter.firstElementChild as HTMLElement;
      const loop = () => { an.getFloatTimeDomainData(buf); let pk = 0; for (const x of buf) pk = Math.max(pk, Math.abs(x)); const lv = Math.max(0, Math.min(1, (A.db(pk) + 60) / 60)); bar.style.width = `${(lv * 100).toFixed(1)}%`; meter.dataset.level = lv.toFixed(2); raf = requestAnimationFrame(loop); }; loop();
    }
    rec.start(1000); t0 = performance.now(); paused = 0; start.textContent = 'Stop'; pause.hidden = false; pause.textContent = 'Pause'; status.textContent = 'Recording…';
    iv = window.setInterval(() => { timeEl.textContent = clock(elapsed() / 1000, false); }, 200);
  });
  const pause = btn('Pause', 'rec-pause', 'secondary', () => { if (!rec) return; if (rec.state === 'recording') { rec.pause(); pausedAt = performance.now(); pause.textContent = 'Resume'; status.textContent = 'Paused.'; } else { rec.resume(); paused += performance.now() - pausedAt; pause.textContent = 'Pause'; status.textContent = 'Recording…'; } });
  pause.hidden = true;
  const resultCard = h('section', { class: 'card rec-out' }, result);
  const supported = typeof MediaRecorder !== 'undefined' && !!navigator.mediaDevices;
  host.append(h('section', { class: 'card' }, ...o.options), h('section', { class: 'card center' }, ...(preview ? [preview] : []), timeEl, meter, h('div', { class: 'row' }, start, pause), status), resultCard);
  if (!supported) { start.setAttribute('disabled', ''); result.replaceChildren(renderBlock(note('Recording isn’t available on this device.', 'warn'), 'rec')); }
  return () => { if (rec && rec.state !== 'inactive') { rec.onstop = null; rec.stop(); } stopAll(); };
}
const check = (id: string, label: string, on = true) => { const i = h('input', { type: 'checkbox', id, checked: on }) as HTMLInputElement; return [h('label', { class: 'check-row' }, i, h('span', {}, label)), i] as const; };
const select = (id: string, label: string, opts: [string, string][], def: string) => { const s = h('select', { class: 'input', id }, ...opts.map(([v, t]) => h('option', { value: v, selected: v === def }, t))) as HTMLSelectElement; return [h('label', { class: 'field' }, h('span', { class: 'field-label' }, label), s), s] as const; };

const screenRec: WidgetTool = {
  kind: 'widget', section: S, group: 'Record', id: 'screen-recorder', name: 'Screen Recorder', icon: I.monitor, desc: 'Record your screen, a window or a tab — with or without sound — and save it as a video. Nothing is uploaded.', keywords: 'screen recorder record screen capture video tab window desktop',
  available: () => !!navigator.mediaDevices?.getDisplayMedia && !isPhone(),
  mount(host) {
    const [micL, mic] = check('rec-mic', 'Record my microphone too', false); const [sysL, sys] = check('rec-sys', 'Record the sound from the screen or tab', true);
    return recorder(host, { kind: 'screen', options: [micL, sysL], read: () => ({ mic: mic.checked, sys: sys.checked }), get: async (o) => {
      const disp = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: 30 }, audio: o.sys });
      if (!o.mic) return disp; const m = await navigator.mediaDevices.getUserMedia({ audio: true }).catch(() => null); if (!m) return disp;
      if (!disp.getAudioTracks().length) return new MediaStream([...disp.getVideoTracks(), ...m.getAudioTracks()]);
      const ctx = new AudioContext(); const dst = ctx.createMediaStreamDestination(); ctx.createMediaStreamSource(disp).connect(dst); ctx.createMediaStreamSource(m).connect(dst);
      return new MediaStream([...disp.getVideoTracks(), ...dst.stream.getAudioTracks()]);
    } });
  },
};
const camRec: WidgetTool = {
  kind: 'widget', section: S, group: 'Record', id: 'webcam-recorder', name: 'Webcam Recorder', icon: I.video, desc: 'Record a video message with your camera and microphone, then save it — it never leaves your device', keywords: 'webcam recorder record video camera selfie video message',
  available: () => !!navigator.mediaDevices?.getUserMedia,
  mount(host) {
    const [qL, q] = select('rec-q', 'Quality', [['720', '720p'], ['1080', '1080p'], ['480', '480p']], '720'); const [fL, facing] = select('rec-face', 'Camera', [['user', 'Front'], ['environment', 'Back']], 'user'); const [mL, mic] = check('rec-mic', 'Record sound', true);
    return recorder(host, { kind: 'camera', options: [qL, fL, mL], read: () => ({ q: Number(q.value), face: facing.value, mic: mic.checked }), get: (o) => navigator.mediaDevices.getUserMedia({ video: { height: { ideal: o.q }, facingMode: o.face }, audio: o.mic }) });
  },
};
const voiceRec: WidgetTool = {
  kind: 'widget', section: S, group: 'Record', id: 'voice-recorder', name: 'Voice Recorder', icon: I.mic, desc: 'Record voice memos with a live level meter, pause and resume — save as a compact file or as WAV', keywords: 'voice recorder audio record microphone memo dictaphone',
  available: () => !!navigator.mediaDevices?.getUserMedia,
  mount(host) {
    const [nL, ns] = check('rec-ns', 'Reduce background noise', true); const [eL, ec] = check('rec-ec', 'Cancel echo', true);
    return recorder(host, { kind: 'voice', options: [nL, eL], read: () => ({ ns: ns.checked, ec: ec.checked }), get: (o) => navigator.mediaDevices.getUserMedia({ audio: { noiseSuppression: o.ns, echoCancellation: o.ec, autoGainControl: true } }) });
  },
};

const camPhoto: WidgetTool = {
  kind: 'widget', section: S, group: 'Record', id: 'webcam-photo', name: 'Webcam Photo', icon: I.camera, desc: 'Take photos with your camera — mirror, timer, a choice of size and format — and save the ones you like', keywords: 'webcam photo camera take picture selfie snapshot capture',
  available: () => !!navigator.mediaDevices?.getUserMedia,
  mount(host) {
    const [fL, facing] = select('cam-face', 'Camera', [['user', 'Front'], ['environment', 'Back']], 'user'); const [tL, timer] = select('cam-timer', 'Timer', [['0', 'None'], ['3', '3 seconds'], ['10', '10 seconds']], '0');
    const [kL, fmt] = select('cam-fmt', 'Format', [['jpg', 'JPG'], ['png', 'PNG']], 'jpg'); const [mL, mirror] = check('cam-mirror', 'Mirror (like a mirror)', true);
    const v = h('video', { class: 'out-video rec-preview', id: 'cam-preview', playsinline: true, muted: true, autoplay: true }) as HTMLVideoElement; const count = h('div', { class: 'big-num', id: 'cam-count', hidden: true }, '');
    const shots = h('div', { class: 'out', id: 'cam-shots', 'aria-live': 'polite' }); const msg = h('div', { id: 'cam-msg' }); let stream: MediaStream | null = null; let n = 0;
    const open = async () => { stream?.getTracks().forEach((t) => t.stop()); try { stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: facing.value, width: { ideal: 1920 }, height: { ideal: 1080 } }, audio: false }); v.srcObject = stream; await v.play().catch(() => undefined); msg.replaceChildren(); snap.removeAttribute('disabled'); } catch { msg.replaceChildren(renderBlock(denied('camera'), 'cam')); } };
    const take = async () => {
      const secs = Number(timer.value); for (let s = secs; s > 0; s--) { count.hidden = false; count.textContent = String(s); await new Promise((r) => setTimeout(r, 1000)); } count.hidden = true;
      if (!v.videoWidth) return; const c = document.createElement('canvas'); c.width = v.videoWidth; c.height = v.videoHeight; const g = c.getContext('2d')!; if (mirror.checked) { g.translate(c.width, 0); g.scale(-1, 1); } g.drawImage(v, 0, 0);
      const type = fmt.value === 'png' ? 'image/png' : 'image/jpeg'; const blob = await new Promise<Blob>((r) => c.toBlob((b) => r(b!), type, 0.92)); n++;
      shots.prepend(renderBlock({ t: 'image', blob, name: `photo-${stamp()}-${n}.${fmt.value}`, label: `Photo ${n} · ${c.width}×${c.height}`, width: c.width, height: c.height }, 'cam'));
    };
    const snap = btn('Take photo', 'cam-snap', 'primary', take); snap.setAttribute('disabled', '');
    facing.addEventListener('change', open); v.style.transform = 'scaleX(-1)'; mirror.addEventListener('change', () => { v.style.transform = mirror.checked ? 'scaleX(-1)' : ''; });
    host.append(h('section', { class: 'card' }, fL, tL, kL, mL), h('section', { class: 'card center' }, v, count, h('div', { class: 'row' }, snap, btn('Start camera', 'cam-open', 'secondary', open)), msg), h('section', { class: 'card' }, shots));
    return () => stream?.getTracks().forEach((t) => t.stop());
  },
};

// ---------- metronome ----------
const metronome: WidgetTool = {
  kind: 'widget', section: S, group: 'Generate', id: 'metronome', name: 'Metronome', icon: I.timer, desc: 'A steady beat for practice: tempo, beats per bar, an accent on the first beat, subdivisions and tap tempo', keywords: 'metronome bpm tempo beat click practice music tap tempo',
  mount(host) {
    const bpm = h('input', { class: 'input', type: 'number', id: 'met-bpm', min: 20, max: 320, value: 100 }) as HTMLInputElement; const slider = h('input', { type: 'range', id: 'met-slider', min: 20, max: 320, value: 100, class: 'range' }) as HTMLInputElement;
    const [bL, beats] = select('met-beats', 'Beats per bar', Array.from({ length: 12 }, (_, i) => [String(i + 1), String(i + 1)] as [string, string]), '4'); const [sL, sub] = select('met-sub', 'Clicks per beat', [['1', '1 (quarter notes)'], ['2', '2 (eighths)'], ['3', '3 (triplets)'], ['4', '4 (sixteenths)']], '1');
    const [aL, accent] = check('met-accent', 'Accent the first beat', true); const [vL, vol] = select('met-sound', 'Sound', [['click', 'Click'], ['wood', 'Woodblock'], ['beep', 'Beep']], 'click');
    const dots = h('div', { class: 'met-dots', id: 'met-dots' }); const big = h('div', { class: 'big-num', id: 'met-show' }, '100'); const name = h('p', { class: 'muted', id: 'met-name' }, 'Andante');
    const drawDots = () => dots.replaceChildren(...Array.from({ length: Number(beats.value) }, (_, i) => h('span', { class: 'met-dot' + (i === 0 && accent.checked ? ' first' : ''), 'data-i': i })));
    const tempoName = (b: number) => (b < 60 ? 'Largo' : b < 76 ? 'Adagio' : b < 108 ? 'Andante' : b < 120 ? 'Moderato' : b < 168 ? 'Allegro' : b < 200 ? 'Presto' : 'Prestissimo');
    const setBpm = (b: number) => { const v = Math.max(20, Math.min(320, Math.round(b) || 100)); bpm.value = slider.value = String(v); big.textContent = String(v); name.textContent = tempoName(v); };
    let ctx: AudioContext | null = null, timer = 0, next = 0, tick = 0, count = 0; const visual: [number, number][] = []; let raf = 0;
    const click = (t: number, level: 0 | 1 | 2) => {
      const c = ctx!; const o = c.createOscillator(), g = c.createGain(); const kind = vol.value; const f = kind === 'beep' ? [880, 660, 440][2 - level] : kind === 'wood' ? [1100, 800, 600][2 - level] : [2000, 1500, 1000][2 - level];
      o.type = kind === 'beep' ? 'sine' : kind === 'wood' ? 'triangle' : 'square'; o.frequency.value = f; const len = kind === 'beep' ? 0.08 : 0.03; const amp = [0.35, 0.6, 0.9][level] * (kind === 'click' ? 0.5 : 1);
      g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(amp, t + 0.001); g.gain.exponentialRampToValueAtTime(0.0001, t + len); o.connect(g).connect(c.destination); o.start(t); o.stop(t + len + 0.01);
    };
    const schedule = () => {
      const c = ctx!; const spb = 60 / Number(bpm.value) / Number(sub.value); const per = Number(beats.value) * Number(sub.value);
      while (next < c.currentTime + 0.12) { const inBar = tick % per; const level: 0 | 1 | 2 = inBar === 0 && accent.checked ? 2 : inBar % Number(sub.value) === 0 ? 1 : 0; click(next, level); if (inBar % Number(sub.value) === 0) visual.push([next, inBar / Number(sub.value)]); next += spb; tick++; }
    };
    const paint = () => { const c = ctx; if (c) { while (visual.length && visual[0][0] <= c.currentTime) { const [, beat] = visual.shift()!; count++; dots.dataset.beats = String(count); [...dots.children].forEach((d, i) => d.classList.toggle('on', i === beat)); } } raf = requestAnimationFrame(paint); };
    const stop = () => { clearInterval(timer); cancelAnimationFrame(raf); ctx?.close().catch(() => undefined); ctx = null; go.textContent = 'Start'; [...dots.children].forEach((d) => d.classList.remove('on')); };
    const go = btn('Start', 'met-go', 'primary', async () => { if (ctx) { stop(); return; } ctx = new AudioContext(); await ctx.resume().catch(() => undefined); tick = 0; count = 0; visual.length = 0; next = ctx.currentTime + 0.05; schedule(); timer = window.setInterval(schedule, 25); paint(); go.textContent = 'Stop'; });
    const taps: number[] = []; const tap = btn('Tap tempo', 'met-tap', 'secondary', () => { const t = performance.now(); if (taps.length && t - taps[taps.length - 1] > 2000) taps.length = 0; taps.push(t); if (taps.length > 8) taps.shift(); if (taps.length >= 2) { const d = (taps[taps.length - 1] - taps[0]) / (taps.length - 1); setBpm(60000 / d); } });
    bpm.addEventListener('input', () => setBpm(Number(bpm.value))); slider.addEventListener('input', () => setBpm(Number(slider.value))); beats.addEventListener('change', () => { drawDots(); tick = 0; }); accent.addEventListener('change', drawDots);
    const key = (e: KeyboardEvent) => { if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement) return; if (e.code === 'Space') { e.preventDefault(); go.click(); } else if (e.key === 't' || e.key === 'T') tap.click(); else if (e.key === 'ArrowUp') setBpm(Number(bpm.value) + 1); else if (e.key === 'ArrowDown') setBpm(Number(bpm.value) - 1); };
    document.addEventListener('keydown', key); drawDots();
    host.append(h('section', { class: 'card center' }, big, name, dots, h('div', { class: 'row' }, go, tap), h('p', { class: 'muted small' }, 'Space starts and stops · T to tap · ↑ ↓ change the tempo')),
      h('section', { class: 'card' }, h('label', { class: 'field' }, h('span', { class: 'field-label' }, 'Tempo (beats per minute)'), bpm), slider, bL, sL, vL, aL));
    return () => { stop(); document.removeEventListener('keydown', key); };
  },
};

export const MEDIA_WIDGETS: WidgetTool[] = [screenRec, camRec, voiceRec, camPhoto, metronome];
