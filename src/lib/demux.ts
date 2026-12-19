// Minimal readers for MP4 / MOV (plain and fragmented) and WebM / Matroska.
// They find the video track, its codec setup and every compressed frame, so WebCodecs can decode
// them, and gather the facts the Video Metadata tool shows. Nothing here decodes pixels.

export interface Sample { pts: number; dts: number; dur: number; key: boolean; offset: number; size: number }
export interface VideoTrack {
  codec: string; /** WebCodecs codec string. */ description?: Uint8Array; width: number; height: number; rotation: number;
  timescale: number; samples: Sample[]; fourcc: string; fps?: number; bitDepth?: number;
}
export interface AudioInfo { codec: string; rate?: number; channels?: number }
export interface Demuxed { container: 'mp4' | 'mov' | 'webm' | 'mkv'; brand?: string; duration?: number; created?: Date; video?: VideoTrack; audio?: AudioInfo; tracks: string[]; encoder?: string }

const u16 = (b: Uint8Array, o: number) => (b[o] << 8) | b[o + 1];
const u24 = (b: Uint8Array, o: number) => (b[o] << 16) | (b[o + 1] << 8) | b[o + 2];
const u32 = (b: Uint8Array, o: number) => ((b[o] << 24) >>> 0) + (b[o + 1] << 16) + (b[o + 2] << 8) + b[o + 3];
const u64 = (b: Uint8Array, o: number) => u32(b, o) * 4294967296 + u32(b, o + 4);
const s32 = (b: Uint8Array, o: number) => (b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3];
const str4 = (b: Uint8Array, o: number) => String.fromCharCode(b[o], b[o + 1], b[o + 2], b[o + 3]);
const hex2 = (n: number) => n.toString(16).toUpperCase().padStart(2, '0');

/** The "made with" tag: QuickTime style (udta/©too) or iTunes style (udta/meta/ilst/©too/data). */
function encoderTag(b: Uint8Array, udta: { data: number; end: number }): string | undefined {
  const clean = (x: Uint8Array) => new TextDecoder().decode(x).replace(/[^\x20-\x7e]/g, '').trim() || undefined;
  for (const x of boxes(b, udta.data, udta.end)) {
    if (x.type === '\u00a9too') return clean(b.subarray(x.data + 4, x.end));
    if (x.type !== 'meta') continue;
    // meta is a full box (4 bytes of version and flags) in MP4, but not always in QuickTime files.
    const start = str4(b, x.data + 4) === 'hdlr' ? x.data : x.data + 4;
    const ilst = [...boxes(b, start, x.end)].find((y) => y.type === 'ilst'); if (!ilst) continue;
    const too = [...boxes(b, ilst.data, ilst.end)].find((y) => y.type === '\u00a9too'); if (!too) continue;
    const data = [...boxes(b, too.data, too.end)].find((y) => y.type === 'data');
    return data ? clean(b.subarray(data.data + 8, data.end)) : undefined;
  }
  return undefined;
}

// ---------- codec strings from codec configuration records ----------
function avcCodec(c: Uint8Array) { return `avc1.${hex2(c[1])}${hex2(c[2])}${hex2(c[3])}`; }
function hevcCodec(c: Uint8Array, fourcc: string) {
  const space = c[1] >> 6, tier = (c[1] >> 5) & 1, prof = c[1] & 31; let compat = u32(c, 2); let rev = 0; for (let i = 0; i < 32; i++) { rev = (rev << 1) | (compat & 1); compat >>>= 1; }
  const cons: string[] = []; for (let i = 6; i < 12; i++) cons.push(c[i].toString(16).toUpperCase()); while (cons.length && cons[cons.length - 1] === '0') cons.pop();
  return `${fourcc}.${['', 'A', 'B', 'C'][space]}${prof}.${(rev >>> 0).toString(16).toUpperCase()}.${tier ? 'H' : 'L'}${c[12]}${cons.length ? '.' + cons.join('.') : ''}`;
}
function av1Codec(c: Uint8Array) {
  const profile = c[1] >> 5, level = c[1] & 31, tier = c[2] >> 7, high = (c[2] >> 6) & 1, twelve = (c[2] >> 5) & 1; const depth = profile === 2 && high ? (twelve ? 12 : 10) : high ? 10 : 8;
  return `av01.${profile}.${String(level).padStart(2, '0')}${tier ? 'H' : 'M'}.${String(depth).padStart(2, '0')}`;
}
function vpcCodec(c: Uint8Array) { return `vp09.${String(c[4]).padStart(2, '0')}.${String(c[5]).padStart(2, '0')}.${String(c[6] >> 4).padStart(2, '0')}`; }

// ---------- MP4 ----------
interface Box { type: string; start: number; data: number; end: number }
function* boxes(b: Uint8Array, from: number, to: number): Generator<Box> {
  let p = from;
  while (p + 8 <= to) {
    let size = u32(b, p); const type = str4(b, p + 4); let data = p + 8;
    if (size === 1) { size = u64(b, p + 8); data = p + 16; } else if (size === 0) size = to - p;
    if (size < 8 || p + size > to + 8) { yield { type, start: p, data, end: to }; return; }
    yield { type, start: p, data, end: Math.min(to, p + size) }; p += size;
  }
}
const child = (b: Uint8Array, bx: Box | undefined, type: string, skip = 0) => { if (!bx) return undefined; for (const c of boxes(b, bx.data + skip, bx.end)) if (c.type === type) return c; return undefined; };
const path = (b: Uint8Array, bx: Box | undefined, ...types: string[]) => types.reduce<Box | undefined>((x, t) => child(b, x, t), bx);
const mp4Epoch = (s: number) => (s > 0 ? new Date((s - 2082844800) * 1000) : undefined);

function mp4(b: Uint8Array): Demuxed {
  const top = [...boxes(b, 0, b.length)]; const ftyp = top.find((x) => x.type === 'ftyp'); const moov = top.find((x) => x.type === 'moov');
  const brand = ftyp ? str4(b, ftyp.data) : undefined; const out: Demuxed = { container: brand === 'qt  ' ? 'mov' : 'mp4', brand: brand?.trim(), tracks: [] };
  if (!moov) throw new Error('no moov');
  const mvhd = child(b, moov, 'mvhd'); if (mvhd) { const v = b[mvhd.data]; const ts = v ? u32(b, mvhd.data + 20) : u32(b, mvhd.data + 12); const dur = v ? u64(b, mvhd.data + 24) : u32(b, mvhd.data + 16); out.created = mp4Epoch(v ? u64(b, mvhd.data + 4) : u32(b, mvhd.data + 4)); if (ts) out.duration = dur / ts; }
  const udta = child(b, moov, 'udta'); if (udta) out.encoder = encoderTag(b, udta);
  const fragDefaults = new Map<number, { dur: number; size: number; flags: number }>(); const mvex = child(b, moov, 'mvex');
  if (mvex) for (const x of boxes(b, mvex.data, mvex.end)) if (x.type === 'trex') fragDefaults.set(u32(b, x.data + 4), { dur: u32(b, x.data + 12), size: u32(b, x.data + 16), flags: u32(b, x.data + 20) });
  let vId = -1;
  for (const trak of boxes(b, moov.data, moov.end)) {
    if (trak.type !== 'trak') continue;
    const tkhd = child(b, trak, 'tkhd'); const mdia = child(b, trak, 'mdia'); const hdlr = child(b, mdia, 'hdlr'); const mdhd = child(b, mdia, 'mdhd'); if (!tkhd || !hdlr || !mdhd) continue;
    const kind = str4(b, hdlr.data + 8); const tv = b[tkhd.data]; const id = u32(b, tkhd.data + (tv ? 20 : 12)); const timescale = b[mdhd.data] ? u32(b, mdhd.data + 20) : u32(b, mdhd.data + 12);
    const stbl = path(b, mdia, 'minf', 'stbl'); const stsd = child(b, stbl, 'stsd'); const entry = stsd ? [...boxes(b, stsd.data + 8, stsd.end)][0] : undefined; const fourcc = entry?.type ?? '?';
    out.tracks.push(kind === 'vide' ? `video (${fourcc.trim()})` : kind === 'soun' ? `audio (${fourcc.trim()})` : kind === 'text' || kind === 'sbtl' || kind === 'subt' ? `subtitles (${fourcc.trim()})` : `${kind} (${fourcc.trim()})`);
    if (kind === 'soun' && entry && !out.audio) {
      const ch = u16(b, entry.data + 16), rate = u16(b, entry.data + 24); const names: Record<string, string> = { mp4a: 'AAC', Opus: 'Opus', 'fLaC': 'FLAC', 'ac-3': 'Dolby Digital (AC-3)', 'ec-3': 'Dolby Digital Plus', alac: 'Apple Lossless', lpcm: 'PCM', sowt: 'PCM', twos: 'PCM', '.mp3': 'MP3', samr: 'AMR' };
      out.audio = { codec: names[fourcc] ?? fourcc.trim(), rate, channels: ch };
    }
    if (kind !== 'vide' || !entry || out.video) continue;
    // Visual sample entry: width and height at +24 and +26; codec boxes follow at +78.
    const w = u16(b, entry.data + 24), hh = u16(b, entry.data + 26); let codec = fourcc, description: Uint8Array | undefined; let bitDepth: number | undefined;
    for (const c of boxes(b, entry.data + 78, entry.end)) {
      const d = b.subarray(c.data, c.end);
      if (c.type === 'avcC') { description = d.slice(); codec = avcCodec(d); }
      else if (c.type === 'hvcC') { description = d.slice(); codec = hevcCodec(d, fourcc === 'hev1' ? 'hev1' : 'hvc1'); }
      else if (c.type === 'av1C') { description = d.slice(); codec = av1Codec(d); }
      else if (c.type === 'vpcC') { codec = vpcCodec(d); bitDepth = d[6] >> 4; }
    }
    if (fourcc === 'mp4v') codec = 'mp4v.20.9';
    // Rotation from the track matrix (a, b, c, d in 16.16).
    const mo = tkhd.data + (tv ? 52 : 40); const a = s32(b, mo) / 65536, bb = s32(b, mo + 4) / 65536; const rotation = ((Math.round((Math.atan2(bb, a) * 180) / Math.PI) % 360) + 360) % 360;
    const samples: Sample[] = [];
    if (stbl) {
      const st = (t: string) => child(b, stbl, t); const stsz = st('stsz'), stco = st('stco') ?? st('co64'), stsc = st('stsc'), stts = st('stts'), ctts = st('ctts'), stss = st('stss');
      if (stsz && stco && stsc && stts) {
        const fixed = u32(b, stsz.data + 4), n = u32(b, stsz.data + 8); const sizes = (i: number) => fixed || u32(b, stsz.data + 12 + i * 4);
        const co64 = stco.type === 'co64'; const nChunks = u32(b, stco.data + 4); const chunkOff = (i: number) => (co64 ? u64(b, stco.data + 8 + i * 8) : u32(b, stco.data + 8 + i * 4));
        const scN = u32(b, stsc.data + 4); const sc = Array.from({ length: scN }, (_, i) => [u32(b, stsc.data + 8 + i * 12), u32(b, stsc.data + 12 + i * 12)]);
        const keys = stss ? new Set(Array.from({ length: u32(b, stss.data + 4) }, (_, i) => u32(b, stss.data + 8 + i * 4) - 1)) : null;
        let s = 0; for (let ci = 0; ci < nChunks && s < n; ci++) { let per = sc[0][1]; for (const [first, k] of sc) if (ci + 1 >= first) per = k; let off = chunkOff(ci); for (let j = 0; j < per && s < n; j++, s++) { const sz = sizes(s); samples.push({ pts: 0, dts: 0, dur: 0, key: keys ? keys.has(s) : true, offset: off, size: sz }); off += sz; } }
        let i = 0, t = 0; const nt = u32(b, stts.data + 4); for (let e = 0; e < nt; e++) { const cnt = u32(b, stts.data + 8 + e * 8), d = u32(b, stts.data + 12 + e * 8); for (let k = 0; k < cnt && i < samples.length; k++, i++) { samples[i].dts = t; samples[i].dur = d; t += d; } }
        if (ctts) { const v1 = b[ctts.data] === 1; let j = 0; const nc = u32(b, ctts.data + 4); for (let e = 0; e < nc; e++) { const cnt = u32(b, ctts.data + 8 + e * 8); const off = v1 ? s32(b, ctts.data + 12 + e * 8) : u32(b, ctts.data + 12 + e * 8); for (let k = 0; k < cnt && j < samples.length; k++, j++) samples[j].pts = samples[j].dts + off; } for (; j < samples.length; j++) samples[j].pts = samples[j].dts; }
        else for (const x of samples) x.pts = x.dts;
      }
    }
    // Edit list: the first entry's media time shifts presentation (B-frame delay).
    const elst = path(b, trak, 'edts', 'elst'); let shift = 0; if (elst && u32(b, elst.data + 4) > 0) { const v = b[elst.data]; let mt = v ? u64(b, elst.data + 16) : s32(b, elst.data + 12); if (v && mt > 2 ** 62) mt = -1; if (mt > 0) shift = mt; }
    for (const x of samples) x.pts -= shift;
    out.video = { codec, description, width: w, height: hh, rotation, timescale, samples, fourcc: fourcc.trim(), bitDepth }; vId = id;
  }
  // Fragmented MP4 (what phones and MediaRecorder often write): samples live in moof/mdat pairs.
  if (out.video && top.some((x) => x.type === 'moof')) {
    const v = out.video; const def = fragDefaults.get(vId) ?? { dur: 0, size: 0, flags: 0 }; let next = v.samples.length ? v.samples[v.samples.length - 1].dts + v.samples[v.samples.length - 1].dur : 0;
    for (const moof of top) {
      if (moof.type !== 'moof') continue;
      for (const traf of boxes(b, moof.data, moof.end)) {
        if (traf.type !== 'traf') continue; const tfhd = child(b, traf, 'tfhd'); if (!tfhd || u32(b, tfhd.data + 4) !== vId) continue;
        const fl = u24(b, tfhd.data + 1); let q = tfhd.data + 8; let base = moof.start; if (fl & 1) { base = u64(b, q); q += 8; } if (fl & 2) q += 4; const dDur = fl & 8 ? u32(b, (q += 4) - 4) : def.dur; const dSize = fl & 0x10 ? u32(b, (q += 4) - 4) : def.size; const dFlags = fl & 0x20 ? u32(b, q) : def.flags;
        const tfdt = child(b, traf, 'tfdt'); if (tfdt) next = b[tfdt.data] ? u64(b, tfdt.data + 4) : u32(b, tfdt.data + 4);
        for (const trun of boxes(b, traf.data, traf.end)) {
          if (trun.type !== 'trun') continue; const tf = u24(b, trun.data + 1); const n = u32(b, trun.data + 4); let r = trun.data + 8; let off = base; if (tf & 1) { off = base + s32(b, r); r += 4; } let firstFlags: number | null = null; if (tf & 4) { firstFlags = u32(b, r); r += 4; }
          for (let i = 0; i < n; i++) {
            const dur = tf & 0x100 ? u32(b, (r += 4) - 4) : dDur, size = tf & 0x200 ? u32(b, (r += 4) - 4) : dSize, flags = tf & 0x400 ? u32(b, (r += 4) - 4) : i === 0 && firstFlags !== null ? firstFlags : dFlags; const cto = tf & 0x800 ? (b[trun.data] ? s32(b, r) : u32(b, r)) : 0; if (tf & 0x800) r += 4;
            v.samples.push({ dts: next, pts: next + cto, dur, key: !((flags >> 16) & 1), offset: off, size }); off += size; next += dur;
          }
        }
      }
    }
  }
  if (out.video) { const v = out.video; const d = v.samples.map((x) => x.dur).filter((x) => x > 0).sort((p, q) => p - q); if (d.length) v.fps = v.timescale / d[d.length >> 1]; if (!out.duration && v.samples.length) out.duration = (v.samples[v.samples.length - 1].dts + v.samples[v.samples.length - 1].dur) / v.timescale; }
  return out;
}

// ---------- WebM / Matroska ----------
function vint(b: Uint8Array, p: number, keepMarker = false): [number, number] {
  const first = b[p]; let len = 1, mask = 0x80; while (len <= 8 && !(first & mask)) { len++; mask >>= 1; } if (len > 8) return [-1, 1];
  let v = keepMarker ? first : first & (mask - 1); let all1 = (first & (mask - 1)) === mask - 1; for (let i = 1; i < len; i++) { v = v * 256 + b[p + i]; if (b[p + i] !== 255) all1 = false; }
  return [all1 && !keepMarker ? -1 : v, len];
}
const MASTERS = new Set([0x1a45dfa3, 0x18538067, 0x1654ae6b, 0xae, 0xe0, 0xe1, 0x1f43b675, 0xa0, 0x1549a966, 0x6d80, 0x6240, 0x5034]);
function webm(b: Uint8Array): Demuxed {
  const out: Demuxed = { container: 'webm', tracks: [] }; let scale = 1e6; let clusterTime = 0; let durRaw: number | undefined;
  interface T { num: number; type: number; codec: string; priv?: Uint8Array; w: number; h: number; rate?: number; ch?: number; defDur?: number }
  const tracks: T[] = []; let cur: T | null = null; const blocks: { track: number; t: number; key: boolean; offset: number; size: number }[] = []; let lastGroupBlock: (typeof blocks)[number] | null = null;
  let p = 0; let docType = '';
  while (p < b.length) {
    const [id, il] = vint(b, p, true); if (id < 0) break; const [size, sl] = vint(b, p + il); const data = p + il + sl; const end = size < 0 ? b.length : Math.min(b.length, data + size);
    if (MASTERS.has(id)) { if (id === 0xae) { cur = { num: 0, type: 0, codec: '', w: 0, h: 0 }; tracks.push(cur); } if (id === 0xa0) lastGroupBlock = null; p = data; continue; }
    const uint = () => { let v = 0; for (let i = data; i < end; i++) v = v * 256 + b[i]; return v; };
    const float = () => { const dv = new DataView(b.buffer, b.byteOffset + data, end - data); return end - data === 4 ? dv.getFloat32(0) : dv.getFloat64(0); };
    const text = () => new TextDecoder().decode(b.subarray(data, end)).replace(/\0+$/, '');
    switch (id) {
      case 0x4282: docType = text(); break;
      case 0x2ad7b1: scale = uint(); break;
      case 0x4489: durRaw = float(); break;
      case 0x4461: { const ns = uint(); out.created = new Date(Date.UTC(2001, 0, 1) + ns / 1e6); break; }
      case 0x4d80: out.encoder = text(); break;
      case 0xd7: if (cur) cur.num = uint(); break;
      case 0x83: if (cur) cur.type = uint(); break;
      case 0x86: if (cur) cur.codec = text(); break;
      case 0x63a2: if (cur) cur.priv = b.slice(data, end); break;
      case 0xb0: if (cur) cur.w = uint(); break;
      case 0xba: if (cur) cur.h = uint(); break;
      case 0x23e383: if (cur) cur.defDur = uint(); break;
      case 0xb5: if (cur) cur.rate = float(); break;
      case 0x9f: if (cur) cur.ch = uint(); break;
      case 0xe7: clusterTime = uint(); break;
      case 0xa3: case 0xa1: {
        const [tn, tl] = vint(b, data); const rel = (b[data + tl] << 8 | b[data + tl + 1]) << 16 >> 16; const flags = b[data + tl + 2];
        const blk = { track: tn, t: (clusterTime + rel) * scale / 1e9, key: id === 0xa3 ? !!(flags & 0x80) : true, offset: data + tl + 3, size: end - (data + tl + 3) };
        if ((flags & 0x06) === 0) blocks.push(blk); if (id === 0xa1) lastGroupBlock = blk; break;
      }
      case 0xfb: if (lastGroupBlock) lastGroupBlock.key = false; break;
    }
    p = end;
  }
  out.container = docType === 'matroska' ? 'mkv' : 'webm'; if (durRaw) out.duration = (durRaw * scale) / 1e9;
  const CODECS: Record<string, string> = { V_VP8: 'vp8', V_VP9: 'vp09.00.51.08', V_AV1: 'av01.0.08M.08', 'V_MPEG4/ISO/AVC': 'avc1.640028', 'V_MPEGH/ISO/HEVC': 'hvc1.1.6.L120.90' };
  const ANAMES: Record<string, string> = { A_OPUS: 'Opus', A_VORBIS: 'Vorbis', A_AAC: 'AAC', A_FLAC: 'FLAC', A_MPEG_L3: 'MP3', A_AC3: 'Dolby Digital (AC-3)', A_PCM_INT_LIT: 'PCM' };
  for (const t of tracks) out.tracks.push(t.type === 1 ? `video (${t.codec})` : t.type === 2 ? `audio (${t.codec})` : t.type === 17 ? `subtitles (${t.codec})` : `${t.codec}`);
  const a = tracks.find((t) => t.type === 2); if (a) out.audio = { codec: ANAMES[a.codec] ?? a.codec, rate: a.rate, channels: a.ch };
  const v = tracks.find((t) => t.type === 1);
  if (v) {
    let codec = CODECS[v.codec] ?? v.codec; let description: Uint8Array | undefined;
    if (v.priv && v.codec === 'V_MPEG4/ISO/AVC') { description = v.priv; codec = avcCodec(v.priv); } else if (v.priv && v.codec === 'V_MPEGH/ISO/HEVC') { description = v.priv; codec = hevcCodec(v.priv, 'hvc1'); } else if (v.priv && v.codec === 'V_AV1') { description = v.priv.length > 4 ? v.priv : undefined; codec = av1Codec(v.priv); }
    const vb = blocks.filter((x) => x.track === v.num).sort((x, y) => x.offset - y.offset);
    const samples: Sample[] = vb.map((x, i) => { const nx = vb[i + 1]; const pts = Math.round(x.t * 1e6); return { pts, dts: pts, dur: nx ? Math.max(0, Math.round(nx.t * 1e6) - pts) : Math.round((v.defDur ?? 33333333) / 1000), key: x.key, offset: x.offset, size: x.size }; });
    const pres = [...samples].sort((x, y) => x.pts - y.pts); const d: number[] = []; for (let i = 1; i < pres.length; i++) d.push(pres[i].pts - pres[i - 1].pts); d.sort((x, y) => x - y);
    out.video = { codec, description, width: v.w, height: v.h, rotation: 0, timescale: 1e6, samples, fourcc: v.codec, fps: v.defDur ? 1e9 / v.defDur : d.length ? 1e6 / d[d.length >> 1] : undefined };
    if (!out.duration && pres.length) out.duration = (pres[pres.length - 1].pts + pres[pres.length - 1].dur) / 1e6;
  }
  return out;
}

export function demux(b: Uint8Array): Demuxed | null {
  try {
    if (b.length > 12 && (str4(b, 4) === 'ftyp' || str4(b, 4) === 'moov' || str4(b, 4) === 'mdat' || str4(b, 4) === 'wide' || str4(b, 4) === 'free')) return mp4(b);
    if (b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3) return webm(b);
  } catch { /* fall through: the browser's own player is used instead */ }
  return null;
}
