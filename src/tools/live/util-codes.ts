// Calculators & utilities: QR codes and barcodes (made and read on the device).
import { h } from '../../lib/dom';
import { I } from '../icons';
import { renderBlock } from '../../screens/live';
import type { Block, LiveTool, WidgetTool } from '../types';
import { fArea, fChk, fColor, fNum, fSel, fText, fail, formTool, note, out, stats, table } from './kit';

const F = (d: Parameters<typeof formTool>[1]) => formTool('util', d);

// ---------- QR ----------
const ECC: [string, string][] = [['M', 'Medium (15% damage)'], ['L', 'Low (7%)'], ['Q', 'Quartile (25%)'], ['H', 'High (30%)']];
const lum = (hex: string) => { const n = parseInt(hex.slice(1), 16); const c = [n >> 16, (n >> 8) & 255, n & 255].map((v) => { const s = v / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; }); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; };
export const contrast = (a: string, b: string) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };

export async function qrMatrix(text: string, ecc = 'M') {
  if (!text) fail('Type the text or link to encode');
  const QR = (await import('qrcode')).default;
  try { const q = QR.create(text, { errorCorrectionLevel: ecc as any }); return { size: q.modules.size, get: (x: number, y: number) => !!q.modules.get(y, x), version: q.version }; }
  catch (e: any) { return fail(/too big|exceed/i.test(String(e?.message)) ? 'That’s too much text for a QR code. Shorten it or lower the error correction.' : String(e?.message ?? e)); }
}
export function qrSvg(m: Awaited<ReturnType<typeof qrMatrix>>, px: number, margin: number, dark: string, light: string) {
  const n = m.size + margin * 2; let d = '';
  for (let y = 0; y < m.size; y++) for (let x = 0; x < m.size; x++) if (m.get(x, y)) d += `M${x + margin} ${y + margin}h1v1h-1z`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${n} ${n}" width="${px}" height="${px}" shape-rendering="crispEdges"><rect width="${n}" height="${n}" fill="${light}"/><path fill="${dark}" d="${d}"/></svg>`;
}
export function qrPng(m: Awaited<ReturnType<typeof qrMatrix>>, px: number, margin: number, dark: string, light: string): Promise<Blob> {
  const n = m.size + margin * 2; const scale = Math.max(1, Math.floor(px / n)); const size = scale * n;
  const c = document.createElement('canvas'); c.width = size; c.height = size; const g = c.getContext('2d')!;
  g.fillStyle = light; g.fillRect(0, 0, size, size); g.fillStyle = dark;
  for (let y = 0; y < m.size; y++) for (let x = 0; x < m.size; x++) if (m.get(x, y)) g.fillRect((x + margin) * scale, (y + margin) * scale, scale, scale);
  return new Promise((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('PNG export failed'))), 'image/png'));
}
const qrStyle = [fSel('ecc', 'Error correction', ECC), fNum('size', 'Size (px)', 512, { min: 64, max: 4096, step: 32 }), fNum('margin', 'Quiet zone (modules)', 4, { min: 0, max: 16 }), fColor('fg', 'Code colour', '#000000'), fColor('bg', 'Background', '#ffffff')];
async function qrBlocks(text: string, o: any, file: string, extra: Block[] = []): Promise<Block[]> {
  const m = await qrMatrix(text, o.ecc); const size = Math.max(64, Math.min(4096, o.size | 0 || 512)); const margin = Math.max(0, Math.min(16, o.margin | 0));
  const svg = qrSvg(m, size, margin, o.fg, o.bg); const png = await qrPng(m, size, margin, o.fg, o.bg);
  const warn: Block[] = [];
  if (lum(o.fg) > lum(o.bg)) warn.push(note('Light code on a dark background: many scanners can’t read inverted codes.', 'warn'));
  else if (contrast(o.fg, o.bg) < 4) warn.push(note(`Low contrast (${contrast(o.fg, o.bg).toFixed(1)}:1) — the code may not scan. Aim for a dark code on a light background.`, 'warn'));
  if (margin < 2) warn.push(note('A quiet zone under 2 modules can stop phones reading the code.', 'warn'));
  return [...warn, { t: 'image', blob: png, name: `${file}.png`, label: 'QR code' }, { t: 'file', output: { name: `${file}.svg`, mime: 'image/svg+xml', bytes: new TextEncoder().encode(svg) }, label: 'Vector (SVG)' },
    stats([['Version', `${m.version} (${m.size}×${m.size})`], ['Characters', [...text].length], ['Error correction', o.ecc]]), ...extra];
}

const qrGen = F({ id: 'qr-code-generator', name: 'QR Code Generator', desc: 'Make a QR code for any text or link, in your colours, as PNG or SVG', icon: I.qr, group: 'QR & barcodes', keywords: 'qr code generator make create link url png svg',
  fields: [fArea('text', 'Text or link', 'https://example.com'), ...qrStyle],
  fn: async (o) => qrBlocks(String(o.text ?? ''), o, 'qr-code') });

const wifiEsc = (s: string) => s.replace(/([\\;,:"])/g, '\\$1');
export const wifiString = (o: any) => `WIFI:T:${o.sec === 'nopass' ? 'nopass' : o.sec};S:${wifiEsc(o.ssid)};${o.sec === 'nopass' ? '' : `P:${wifiEsc(o.pass)};`}${o.hidden ? 'H:true;' : ''};`;
const wifiQr = F({ id: 'wi-fi-qr-code', name: 'Wi-Fi QR Code', desc: 'A code guests scan to join your Wi-Fi — no typing the password', icon: I.wifi, group: 'QR & barcodes', keywords: 'wifi qr code network password guest join share',
  fields: [fText('ssid', 'Network name (SSID)', 'Home Wi-Fi'), fSel('sec', 'Security', [['WPA', 'WPA / WPA2 / WPA3'], ['WEP', 'WEP (old)'], ['nopass', 'None (open network)']]), fText('pass', 'Password', '', { showIf: (o) => o.sec !== 'nopass' }), fChk('hidden', 'Hidden network'), ...qrStyle],
  fn: async (o) => {
    if (!String(o.ssid).trim()) fail('Enter the network name');
    if (o.sec === 'WPA' && o.pass && (o.pass.length < 8 || o.pass.length > 63)) fail('WPA passwords are 8 to 63 characters');
    if (o.sec !== 'nopass' && !o.pass) fail('Enter the Wi-Fi password (or choose an open network)');
    const s = wifiString(o);
    return qrBlocks(s, o, 'wifi-qr', [out(s, { label: 'Encoded text', mono: true, rows: 2 }), note('Print it for guests. Anyone who sees this code can join the network.')]);
  } });

const vEsc = (s: string) => String(s ?? '').replace(/\\/g, '\\\\').replace(/\n/g, '\\n').replace(/([,;])/g, '\\$1');
export function vcard(o: any) {
  const L = ['BEGIN:VCARD', 'VERSION:3.0', `N:${vEsc(o.last)};${vEsc(o.first)};;;`, `FN:${vEsc([o.first, o.last].filter(Boolean).join(' '))}`];
  if (o.org) L.push(`ORG:${vEsc(o.org)}`); if (o.title) L.push(`TITLE:${vEsc(o.title)}`);
  if (o.mobile) L.push(`TEL;TYPE=CELL:${o.mobile}`); if (o.work) L.push(`TEL;TYPE=WORK,VOICE:${o.work}`);
  if (o.email) L.push(`EMAIL;TYPE=INTERNET:${o.email}`); if (o.url) L.push(`URL:${o.url}`);
  if (o.street || o.city || o.zip || o.country) L.push(`ADR;TYPE=WORK:;;${vEsc(o.street)};${vEsc(o.city)};${vEsc(o.region)};${vEsc(o.zip)};${vEsc(o.country)}`);
  if (o.note) L.push(`NOTE:${vEsc(o.note)}`);
  L.push('END:VCARD'); return L.join('\r\n');
}
const vcardQr = F({ id: 'contact-qr-code-vcard', name: 'Contact QR Code (vCard)', desc: 'Put your contact details in a QR code — scanning it offers to save you as a contact', icon: I.user, group: 'QR & barcodes', keywords: 'vcard qr contact business card phone email save',
  fields: [fText('first', 'First name', 'Ana'), fText('last', 'Last name', 'Ruiz'), fText('org', 'Company', 'Acme Studio'), fText('title', 'Job title', 'Designer'), fText('mobile', 'Mobile', '+34 600 123 456'), fText('work', 'Work phone', ''), fText('email', 'Email', 'ana@example.com'), fText('url', 'Website', 'https://example.com'),
    fText('street', 'Street', ''), fText('city', 'City', 'Madrid'), fText('region', 'State / region', ''), fText('zip', 'Postcode', ''), fText('country', 'Country', 'Spain'), fArea('note', 'Note', ''), ...qrStyle.slice(0, 2)],
  fn: async (o) => {
    if (!o.first && !o.last && !o.org) fail('Enter at least a name or company');
    if (o.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(o.email)) fail('That email address doesn’t look right');
    const v = vcard(o); const style = { ...o, margin: 4, fg: '#000000', bg: '#ffffff' };
    const blocks = await qrBlocks(v, style, 'contact-qr');
    return [...blocks, { t: 'file', output: { name: `${[o.first, o.last].filter(Boolean).join('-') || 'contact'}.vcf`, mime: 'text/vcard', bytes: new TextEncoder().encode(v) }, label: 'Contact file (.vcf)' }, out(v, { label: 'vCard', mono: true })];
  } });

// ---------- scanning ----------
export function describePayload(s: string): Block[] {
  const blocks: Block[] = [];
  if (/^WIFI:/i.test(s)) {
    const get = (k: string) => { const m = new RegExp(`(?:^WIFI:|;)${k}:((?:\\\\.|[^;])*)`, 'i').exec(s); return m ? m[1].replace(/\\(.)/g, '$1') : ''; };
    blocks.push(table(undefined, [['Type', 'Wi-Fi network'], ['Network', get('S')], ['Security', get('T') || 'nopass'], ['Password', get('P') || '—'], ['Hidden', /;H:true/i.test(s) ? 'Yes' : 'No']], { label: 'Wi-Fi' }));
  } else if (/^BEGIN:VCARD/i.test(s)) {
    const rows = s.split(/\r?\n/).map((l) => /^([A-Z-]+)[^:]*:(.*)$/i.exec(l)).filter((m): m is RegExpExecArray => !!m && !/^(BEGIN|END|VERSION|N)$/i.test(m[1])).map((m) => [m[1].toUpperCase().replace('FN', 'Name').replace('TEL', 'Phone').replace('ORG', 'Company'), m[2].replace(/\\([,;\\])/g, '$1').replace(/\\n/g, ' ').replace(/^;+|;+$/g, '').replace(/;+/g, ', ')]);
    blocks.push(table(undefined, [['Type', 'Contact card'], ...rows], { label: 'Contact' }));
  } else if (/^(https?:\/\/|www\.)\S+$/i.test(s)) blocks.push(table(undefined, [['Type', 'Link'], ['Address', s], ['Site', (() => { try { return new URL(/^www\./i.test(s) ? `https://${s}` : s).host; } catch { return '—'; } })()]], { label: 'Link' }), note('Links aren’t opened automatically — check the address before visiting it.'));
  else if (/^mailto:/i.test(s)) blocks.push(table(undefined, [['Type', 'Email'], ['To', decodeURIComponent(s.slice(7).split('?')[0])]]));
  else if (/^(tel|sms|smsto):/i.test(s)) blocks.push(table(undefined, [['Type', /^tel/i.test(s) ? 'Phone number' : 'Text message'], ['Number', s.replace(/^\w+:/, '').split(/[?:]/)[0]]]));
  else if (/^geo:/i.test(s)) blocks.push(table(undefined, [['Type', 'Location'], ['Coordinates', s.slice(4).split('?')[0]]]));
  else if (/^BEGIN:VEVENT|^BEGIN:VCALENDAR/i.test(s)) blocks.push(table(undefined, [['Type', 'Calendar event']]));
  return blocks;
}
export async function decodeImageData(img: ImageData) {
  const jsQR = (await import('jsqr')).default;
  return jsQR(img.data, img.width, img.height, { inversionAttempts: 'attemptBoth' });
}
async function decodeFile(f: File) {
  const bmp = await createImageBitmap(f).catch(() => fail('Couldn’t open that image'));
  // Try the full image, then smaller copies: jsQR is faster and sometimes more reliable on reduced sizes.
  for (const max of [bmp.width, 1600, 800, 400]) {
    if (max > bmp.width && max !== bmp.width) continue;
    const s = Math.min(1, max / Math.max(bmp.width, bmp.height)); const w = Math.max(1, Math.round(bmp.width * s)), hh = Math.max(1, Math.round(bmp.height * s));
    const c = new OffscreenCanvas(w, hh); const g = c.getContext('2d', { willReadFrequently: true }) as OffscreenCanvasRenderingContext2D; g.drawImage(bmp, 0, 0, w, hh);
    const r = await decodeImageData(g.getImageData(0, 0, w, hh)); if (r) return r;
  }
  return null;
}

const qrScan: WidgetTool = {
  kind: 'widget', section: 'util', group: 'QR & barcodes', id: 'qr-code-scanner', name: 'QR Code Scanner', icon: I.scan, desc: 'Read a QR code from a photo or screenshot — or with your camera — entirely on your device', keywords: 'qr code scanner reader decode camera image photo',
  mount(host) {
    const res = h('div', { id: 'qr-result', 'aria-live': 'polite' });
    const show = (text: string | null, how: string) => {
      res.replaceChildren(...(text === null ? [renderBlock(note(`No QR code found in the ${how}. Make sure the whole code is in view, sharp and well lit.`, 'warn'), 'qr')]
        : [renderBlock(note(`Found a QR code in the ${how}`, 'ok'), 'qr'), renderBlock(out(text, { label: 'Contents', rows: Math.min(8, text.split('\n').length + 1) }), 'qr'), ...describePayload(text).map((b) => renderBlock(b, 'qr'))]));
    };
    const file = h('input', { type: 'file', accept: 'image/*', id: 'qr-file', hidden: true });
    file.addEventListener('change', async () => { const f = file.files?.[0]; if (!f) return; res.replaceChildren(h('p', { class: 'muted' }, 'Reading…')); try { const r = await decodeFile(f); show(r ? r.data : null, 'image'); } catch (e: any) { res.replaceChildren(renderBlock(note(e.message, 'error'), 'qr')); } file.value = ''; });
    const video = h('video', { class: 'scan-video', playsinline: true, muted: true, hidden: true }) as HTMLVideoElement;
    let stream: MediaStream | null = null; let raf = 0;
    const stop = () => { cancelAnimationFrame(raf); stream?.getTracks().forEach((t) => t.stop()); stream = null; video.hidden = true; cam.textContent = 'Scan with camera'; };
    const cam = h('button', { class: 'btn secondary', id: 'qr-cam', onclick: async () => {
      if (stream) { stop(); return; }
      try { stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false }); }
      catch { res.replaceChildren(renderBlock(note('The camera isn’t available. Allow camera access for this app in your settings, or open a photo instead.', 'warn'), 'qr')); return; }
      video.srcObject = stream; video.hidden = false; await video.play().catch(() => undefined); cam.textContent = 'Stop camera';
      const c = document.createElement('canvas'); const g = c.getContext('2d', { willReadFrequently: true })!; let last = 0;
      const loop = async (t: number) => {
        if (!stream) return;
        if (t - last > 150 && video.videoWidth) {
          last = t; const s = Math.min(1, 720 / Math.max(video.videoWidth, video.videoHeight)); c.width = Math.round(video.videoWidth * s); c.height = Math.round(video.videoHeight * s);
          g.drawImage(video, 0, 0, c.width, c.height); const r = await decodeImageData(g.getImageData(0, 0, c.width, c.height));
          if (r && r.data) { navigator.vibrate?.(80); stop(); show(r.data, 'camera view'); return; }
        }
        raf = requestAnimationFrame(loop);
      };
      raf = requestAnimationFrame(loop);
    } }, 'Scan with camera');
    if (!navigator.mediaDevices?.getUserMedia) cam.hidden = true;
    const onPaste = async (e: ClipboardEvent) => { const f = [...(e.clipboardData?.files ?? [])].find((x) => x.type.startsWith('image/')); if (f) { const r = await decodeFile(f); show(r ? r.data : null, 'pasted image'); } };
    document.addEventListener('paste', onPaste);
    host.append(h('section', { class: 'card center' }, h('div', { class: 'row' }, h('button', { class: 'btn primary', onclick: () => file.click() }, 'Open an image'), cam), file, video, h('p', { class: 'muted small' }, 'You can also paste a screenshot. Nothing leaves your device.')), h('section', { class: 'card out' }, res));
    return () => { stop(); document.removeEventListener('paste', onPaste); };
  },
};

// ---------- barcodes ----------
export const eanCheck = (digits: string) => { const d = [...digits].map(Number); const s = d.reduce((a, x, i) => a + x * ((d.length - i) % 2 ? 3 : 1), 0); return (10 - (s % 10)) % 10; };
const BAR_FORMATS: [string, string, string][] = [['CODE128', 'Code 128 (any text)', 'Hello-123'], ['CODE39', 'Code 39', 'CODE39'], ['CODE93', 'Code 93', 'CODE93'], ['EAN13', 'EAN-13', '590123412345'], ['EAN8', 'EAN-8', '9638507'], ['UPC', 'UPC-A', '03600029145'], ['UPCE', 'UPC-E', '01234565'], ['ITF14', 'ITF-14 (shipping cartons)', '1540014128876'], ['ITF', 'ITF (Interleaved 2 of 5)', '123456'], ['MSI', 'MSI Plessey', '1234'], ['codabar', 'Codabar', 'A12345B'], ['pharmacode', 'Pharmacode', '1234']];
async function barcode(value: string, format: string, o: any): Promise<Block[]> {
  if (!value) fail('Type the value to encode');
  const JsBarcode = (await import('jsbarcode')).default;
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); let ok = true;
  try { JsBarcode(svg, value, { format, width: Math.max(1, o.bw | 0 || 2), height: Math.max(10, o.bh | 0 || 100), displayValue: o.text !== false, fontSize: 18, margin: 10, background: o.bg ?? '#ffffff', lineColor: o.fg ?? '#000000', xmlDocument: document, valid: (v: boolean) => { ok = v; } } as any); }
  catch { ok = false; }
  if (!ok) fail(`“${value}” can’t be encoded as ${BAR_FORMATS.find((f) => f[0] === format)?.[1] ?? format}. ${format.startsWith('EAN') || format.startsWith('UPC') || format.startsWith('ITF') ? 'It needs digits only, of the right length.' : format === 'CODE39' ? 'Use capital letters, digits and - . $ / + % space.' : ''}`);
  svg.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
  const xml = new XMLSerializer().serializeToString(svg);
  const url = URL.createObjectURL(new Blob([xml], { type: 'image/svg+xml' }));
  let png: Blob;
  try { const img = new Image(); img.src = url; await img.decode(); const c = document.createElement('canvas'); c.width = img.width * 2; c.height = img.height * 2; const g = c.getContext('2d')!; g.scale(2, 2); g.drawImage(img, 0, 0); png = await new Promise<Blob>((r, j) => c.toBlob((b) => (b ? r(b) : j(new Error('PNG export failed'))), 'image/png')); }
  finally { URL.revokeObjectURL(url); }
  const wrap = h('div', { class: 'code-out' }); wrap.append(svg);
  return [{ t: 'node', el: wrap, label: 'Barcode' }, { t: 'image', blob: png, name: `barcode-${value.replace(/[^\w-]+/g, '_')}.png`, label: 'PNG (2×)' }, { t: 'file', output: { name: `barcode-${value.replace(/[^\w-]+/g, '_')}.svg`, mime: 'image/svg+xml', bytes: new TextEncoder().encode(xml) }, label: 'Vector (SVG)' }];
}
const barStyle = [fNum('bw', 'Bar width (px)', 2, { min: 1, max: 6 }), fNum('bh', 'Height (px)', 100, { min: 20, max: 400 }), fChk('text', 'Show the number under the bars', true), fColor('fg', 'Bars', '#000000'), fColor('bg', 'Background', '#ffffff')];

const barGen = F({ id: 'barcode-generator', name: 'Barcode Generator', desc: 'Code 128, Code 39, EAN, UPC, ITF-14, Codabar and more — as PNG or SVG', icon: I.barcode, group: 'QR & barcodes', keywords: 'barcode generator code128 code39 ean upc itf codabar png svg',
  fields: [fSel('format', 'Format', BAR_FORMATS.map(([k, l]) => [k, l])), fText('value', 'Value', 'Hello-123'), ...barStyle],
  fn: async (o) => {
    const fmtInfo = BAR_FORMATS.find((f) => f[0] === o.format)!;
    const blocks = await barcode(String(o.value ?? '').trim(), o.format, o);
    if (contrast(o.fg, o.bg) < 4 || lum(o.fg) > lum(o.bg)) blocks.unshift(note('Scanners need dark bars on a light background with strong contrast.', 'warn'));
    return [...blocks, note(`Example ${fmtInfo[1]} value: ${fmtInfo[2]}`)];
  } });

function gtin(id: string, name: string, len: 13 | 12, desc: string, def: string, format: string, keywords: string) {
  return F({ id, name, desc, icon: I.barcode, group: 'QR & barcodes', keywords,
    fields: [fText('value', `${len - 1} digits (or ${len} with the check digit)`, def), ...barStyle],
    fn: async (o) => {
      const v = String(o.value ?? '').replace(/[\s-]/g, '');
      if (!/^\d+$/.test(v) || (v.length !== len - 1 && v.length !== len)) fail(`Enter ${len - 1} or ${len} digits`);
      const body = v.slice(0, len - 1); const chk = eanCheck(body); const blocks: Block[] = [];
      if (v.length === len && Number(v[len - 1]) !== chk) blocks.push(note(`The check digit should be ${chk}, not ${v[len - 1]} — fixed below. Double-check the number.`, 'warn'));
      const full = body + chk;
      blocks.push(stats([['Full number', full], ['Check digit', String(chk)], ...(len === 13 ? [['GS1 prefix', full.slice(0, 3)] as [string, string]] : [['Number system', full[0]] as [string, string]])]));
      blocks.push(...(await barcode(full, format, o)));
      return blocks;
    } });
}

export const UTIL_CODES: (LiveTool | WidgetTool)[] = [qrGen, wifiQr, vcardQr, qrScan, barGen,
  gtin('ean-13-barcode', 'EAN-13 Barcode', 13, 'Make retail EAN-13 barcodes — the check digit is worked out and verified for you', '590123412345', 'EAN13', 'ean13 ean-13 barcode gtin retail product check digit'),
  gtin('upc-a-barcode', 'UPC-A Barcode', 12, 'Make UPC-A barcodes for North American retail, with the check digit worked out', '03600029145', 'UPC', 'upc upc-a barcode retail product check digit gtin-12'),
];
