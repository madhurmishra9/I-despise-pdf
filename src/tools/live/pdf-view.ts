// PDF tools for reading and looking inside: a viewer, presentation mode, page counts and sizes,
// fonts, colours, versions, structure, attachments, word counts, comparing and page pictures.
import { PDFArray, PDFDict, PDFStream, type PDFDocument } from '@cantoo/pdf-lib';
import { baseName, formatBytesPlain, zipOutputs, type InputFile, type Output } from '../../lib/files';
import { h } from '../../lib/dom';
import { renderPage, type PdfJsDoc } from '../../lib/pdfjs';
import { readPageText } from '../../lib/pdftext';
import { selectPages } from '../../lib/ranges';
import * as P from '../../lib/pdfobj';
import { UserError } from '../common';
import { I } from '../icons';
import { openForRender } from '../raster';
import type { Block, LiveTool } from '../types';
import { fChk, fNum, fSel, fSeg, fText, fail, fileTool, note, num, stats, table } from './kit';
import { diffBlocks } from './text';

type Opts = Record<string, any>;
const S = 'pdf';
const VIEW = 'View & inspect';
const plural = (n: number, w: string) => `${n.toLocaleString('en-US')} ${w}${n === 1 ? '' : 's'}`;
const toBlob = (c: HTMLCanvasElement, type: string, q?: number) => new Promise<Blob>((r, j) => c.toBlob((b) => (b ? r(b) : j(new Error('Could not encode image'))), type, q));
async function raw(f: InputFile): Promise<PDFDocument> { try { return await P.openRaw(await f.bytes()); } catch { throw new UserError(`“${f.name}” could not be read as a PDF`); } }
let lastViewer: PdfJsDoc | null = null;

// ---------- viewer ----------
export function viewerNode(doc: PdfJsDoc, name: string, presentation = false): HTMLElement {
  const n = doc.numPages; let zoom = 1; let fitW = 0; const sizes: { w: number; h: number }[] = [];
  const wrap = h('div', { class: 'pv' + (presentation ? ' pv-small' : ''), id: 'pv' }); const pages = h('div', { class: 'pv-pages', id: 'pv-pages' });
  const pageIn = h('input', { class: 'input pv-num', id: 'pv-page', type: 'number', min: 1, max: n, value: 1, 'aria-label': 'Page number' }) as HTMLInputElement;
  const zoomLbl = h('span', { class: 'pv-zoom', id: 'pv-zoom' }, '100%'); const find = h('input', { class: 'input pv-find', id: 'pv-find', type: 'search', placeholder: 'Find text', 'aria-label': 'Find text' }) as HTMLInputElement;
  const found = h('div', { class: 'pv-found', id: 'pv-found', 'aria-live': 'polite' }); const texts: (string | null)[] = Array(n).fill(null);
  const ib = (label: string, id: string, icon: string, fn: () => void) => h('button', { class: 'icon-btn', id, type: 'button', 'aria-label': label, title: label, onclick: fn }, icon);
  const go = (p: number) => { p = Math.max(1, Math.min(n, p)); pageIn.value = String(p); pages.children[p - 1]?.scrollIntoView({ block: 'start', behavior: 'smooth' }); };
  const slots: HTMLElement[] = []; const drawn = new Map<number, number>();
  const draw = async (i: number) => {
    const slot = slots[i]; const want = Math.round(zoom * 1000); if (drawn.get(i) === want) return; drawn.set(i, want);
    const scale = (fitW / sizes[i].w) * zoom * Math.min(2, window.devicePixelRatio || 1); const c = await renderPage(doc, i + 1, Math.max(0.2, scale));
    if (drawn.get(i) !== want) return; c.className = 'pv-canvas'; c.setAttribute('aria-label', `Page ${i + 1}`); slot.replaceChildren(c, h('span', { class: 'pv-label' }, `${i + 1}`)); slot.dataset.drawn = '1';
  };
  const io = new IntersectionObserver((es) => { for (const e of es) if (e.isIntersecting) { const i = Number((e.target as HTMLElement).dataset.i); draw(i).catch(() => undefined); } }, { root: null, rootMargin: '600px 0px' });
  const layout = () => { slots.forEach((s, i) => { s.style.width = `${fitW * zoom}px`; s.style.height = `${(fitW * zoom * sizes[i].h) / sizes[i].w}px`; }); zoomLbl.textContent = `${Math.round(zoom * 100)}%`; drawn.clear(); slots.forEach((s) => { io.unobserve(s); io.observe(s); }); };
  const setZoom = (z: number) => { zoom = Math.max(0.25, Math.min(4, z)); layout(); };
  const search = async () => {
    const q = find.value.trim().toLowerCase(); if (!q) { found.replaceChildren(); return; } found.textContent = 'Searching…'; const hits: [number, number][] = [];
    for (let i = 0; i < n; i++) { if (texts[i] == null) { const pg = await doc.getPage(i + 1); const tc = await pg.getTextContent(); texts[i] = tc.items.map((x: any) => x.str ?? '').join(' ').toLowerCase().replace(/\s+/g, ' '); } let c = 0, k = -1; while ((k = texts[i]!.indexOf(q, k + 1)) >= 0) c++; if (c) hits.push([i + 1, c]); }
    found.replaceChildren(hits.length ? `Found on ${plural(hits.length, 'page')}: ` : 'Not found.', ...hits.slice(0, 40).map(([p, c]) => h('button', { class: 'chip sm', type: 'button', 'data-page': p, onclick: () => go(p) }, `p. ${p}${c > 1 ? ` (${c})` : ''}`)));
  };
  find.addEventListener('keydown', (e) => { if (e.key === 'Enter') search(); });
  pageIn.addEventListener('change', () => go(Number(pageIn.value)));
  const bar = h('div', { class: 'pv-bar' },
    h('div', { class: 'pv-group' }, ib('Previous page', 'pv-prev', '‹', () => go(Number(pageIn.value) - 1)), pageIn, h('span', { class: 'muted small' }, `/ ${n}`), ib('Next page', 'pv-next', '›', () => go(Number(pageIn.value) + 1))),
    h('div', { class: 'pv-group' }, ib('Zoom out', 'pv-out', '−', () => setZoom(zoom / 1.25)), zoomLbl, ib('Zoom in', 'pv-in', '+', () => setZoom(zoom * 1.25)), h('button', { class: 'chip sm', id: 'pv-fit', type: 'button', onclick: () => setZoom(1) }, 'Fit')),
    h('div', { class: 'pv-group pv-search' }, find, h('button', { class: 'chip sm', id: 'pv-search', type: 'button', onclick: search }, 'Find')));
  wrap.append(bar, found, pages); wrap.dataset.pages = String(n); wrap.dataset.name = name;
  (async () => {
    for (let i = 0; i < n; i++) { const pg = await doc.getPage(i + 1); const vp = pg.getViewport({ scale: 1 }); sizes.push({ w: vp.width, h: vp.height }); }
    await new Promise((r) => requestAnimationFrame(r)); fitW = Math.max(200, Math.min(900, (pages.clientWidth || 360) - 12));
    for (let i = 0; i < n; i++) { const s = h('div', { class: 'pv-page', 'data-i': i }); slots.push(s); pages.append(s); }
    layout(); wrap.dataset.ready = '1';
    const scrollIo = new IntersectionObserver((es) => { for (const e of es) if (e.isIntersecting && e.intersectionRatio > 0.5) pageIn.value = String(Number((e.target as HTMLElement).dataset.i) + 1); }, { threshold: [0.5] }); slots.forEach((s) => scrollIo.observe(s));
  })();
  return wrap;
}
const viewer = fileTool(S, { id: 'pdf-viewer', name: 'PDF Viewer', desc: 'Read a PDF on your device: scroll the pages, zoom, jump to a page and find text — nothing is uploaded', icon: I.eye, group: VIEW, keywords: 'pdf viewer reader open read view zoom find search', accept: 'pdf', label: 'PDF',
  fn: async (ctx) => { lastViewer?.loadingTask.destroy().catch(() => undefined); const doc = await openForRender(ctx.files[0]); lastViewer = doc; return [{ t: 'node', el: viewerNode(doc, ctx.files[0].name) }, stats([['Pages', doc.numPages], ['File', formatBytesPlain(ctx.files[0].size)]])]; } });

// ---------- presentation ----------
function present(doc: PdfJsDoc, start = 1) {
  const n = doc.numPages; let cur = start; const t0 = Date.now();
  const stage = h('div', { class: 'pres', id: 'pres', role: 'dialog', 'aria-label': 'Presentation', tabindex: -1 }); const slot = h('div', { class: 'pres-slide' }); const count = h('div', { class: 'pres-count', id: 'pres-count' }, ''); const timer = h('div', { class: 'pres-timer' }, '0:00');
  const close = h('button', { class: 'pres-close', id: 'pres-close', type: 'button', 'aria-label': 'End presentation' }, '×');
  stage.append(slot, count, timer, close); document.body.append(stage);
  const cache = new Map<number, Promise<HTMLCanvasElement>>();
  const render = (p: number) => { if (!cache.has(p)) cache.set(p, (async () => { const pg = await doc.getPage(p); const vp = pg.getViewport({ scale: 1 }); const k = Math.min(window.innerWidth / vp.width, window.innerHeight / vp.height) * Math.min(2, window.devicePixelRatio || 1); return renderPage(doc, p, k, '#ffffff'); })()); return cache.get(p)!; };
  const show = async (p: number) => { cur = Math.max(1, Math.min(n, p)); count.textContent = `${cur} / ${n}`; stage.dataset.page = String(cur); const c = await render(cur); if (stage.dataset.page !== String(cur)) return; c.className = 'pres-canvas'; slot.replaceChildren(c); if (cur < n) render(cur + 1); for (const k of cache.keys()) if (Math.abs(k - cur) > 2) cache.delete(k); };
  const iv = window.setInterval(() => { const s = Math.floor((Date.now() - t0) / 1000); timer.textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; }, 1000);
  const end = () => { clearInterval(iv); document.removeEventListener('keydown', key, true); if (document.fullscreenElement) document.exitFullscreen().catch(() => undefined); stage.remove(); };
  const key = (e: KeyboardEvent) => { const k = e.key; if (['ArrowRight', 'ArrowDown', 'PageDown', ' ', 'Enter', 'n'].includes(k)) show(cur + 1); else if (['ArrowLeft', 'ArrowUp', 'PageUp', 'Backspace', 'p'].includes(k)) show(cur - 1); else if (k === 'Home') show(1); else if (k === 'End') show(n); else if (k === 'Escape') end(); else return; e.preventDefault(); e.stopPropagation(); };
  document.addEventListener('keydown', key, true); close.addEventListener('click', (e) => { e.stopPropagation(); end(); });
  stage.addEventListener('click', (e) => { if ((e as MouseEvent).clientX < window.innerWidth / 3) show(cur - 1); else show(cur + 1); });
  let sx = 0; stage.addEventListener('touchstart', (e) => { sx = e.touches[0].clientX; }, { passive: true }); stage.addEventListener('touchend', (e) => { const dx = e.changedTouches[0].clientX - sx; if (Math.abs(dx) > 40) show(cur + (dx < 0 ? 1 : -1)); });
  document.addEventListener('fullscreenchange', () => { if (!document.fullscreenElement && stage.isConnected && stage.dataset.fs === '1') end(); });
  stage.requestFullscreen?.().then(() => { stage.dataset.fs = '1'; }).catch(() => undefined); stage.focus(); show(cur);
}
const presentation = fileTool(S, { id: 'pdf-presentation-mode', name: 'PDF Presentation Mode', desc: 'Show a PDF full screen, one page at a time — arrow keys, clicks or swipes to move, with a timer', icon: I.monitor, group: VIEW, keywords: 'pdf presentation mode slideshow full screen present slides projector', accept: 'pdf', label: 'PDF',
  fields: [fNum('start', 'Start at page', 1, { min: 1 })],
  fn: async (ctx) => {
    lastViewer?.loadingTask.destroy().catch(() => undefined); const doc = await openForRender(ctx.files[0]); lastViewer = doc; const startAt = Math.max(1, Math.min(doc.numPages, Math.round(Number(ctx.opts.start) || 1)));
    const thumb = await renderPage(doc, startAt, 0.5); thumb.className = 'pres-thumb';
    const el = h('div', { class: 'card center' }, thumb, h('button', { class: 'btn primary', id: 'pres-start', type: 'button', onclick: () => present(doc, startAt) }, 'Start presentation'), h('p', { class: 'muted small' }, '→ / Space next · ← back · Home / End · Esc to finish. On a phone, swipe or tap the sides.'));
    return [{ t: 'node', el }, stats([['Slides', doc.numPages], ['Starts at', startAt]])];
  } });

// ---------- counts and sizes ----------
const counter = fileTool(S, { id: 'pdf-page-counter', name: 'PDF Page Counter', desc: 'Count the pages in one or many PDFs at once — with a total, ready to copy', icon: I.numbers, group: VIEW, keywords: 'pdf page counter count pages how many pages total batch', accept: 'pdf', multiple: true, label: 'PDFs',
  fn: async (ctx) => {
    const rows: (string | number)[][] = []; let total = 0, bad = 0;
    for (const [i, f] of ctx.files.entries()) { ctx.progress(i / ctx.files.length, f.name); try { const d = await raw(f); const n = d.getPageCount(); total += n; rows.push([f.name, n, formatBytesPlain(f.size), d.isEncrypted ? 'Password-protected' : '']); } catch { bad++; rows.push([f.name, '—', formatBytesPlain(f.size), 'Not a readable PDF']); } }
    return [stats([['Total pages', total], ['Files', ctx.files.length], ['Average', ctx.files.length - bad ? (total / (ctx.files.length - bad)).toFixed(1) : '—']]), table(['File', 'Pages', 'Size', 'Note'], rows, { name: 'page-counts.csv' }), ...(bad ? [note(`${plural(bad, 'file')} couldn’t be read.`, 'warn')] : [])];
  } });

const PAPER: [string, number, number][] = [['A0', 841, 1189], ['A1', 594, 841], ['A2', 420, 594], ['A3', 297, 420], ['A4', 210, 297], ['A5', 148, 210], ['A6', 105, 148], ['B4', 250, 353], ['B5', 176, 250], ['US Letter', 215.9, 279.4], ['US Legal', 215.9, 355.6], ['Tabloid', 279.4, 431.8], ['Executive', 184.2, 266.7], ['Statement', 139.7, 215.9]];
export function paperName(wPt: number, hPt: number) { const a = Math.min(wPt, hPt) * 25.4 / 72, b = Math.max(wPt, hPt) * 25.4 / 72; return PAPER.find(([, x, y]) => Math.abs(x - a) < 1.5 && Math.abs(y - b) < 1.5)?.[0] ?? 'Custom'; }
const sizes = fileTool(S, { id: 'pdf-page-size-and-orientation', name: 'PDF Page Size & Orientation', desc: 'See every page’s size (mm, inches, points), paper name, orientation and rotation — find the odd one out', icon: I.ruler, group: VIEW, keywords: 'pdf page size orientation dimensions a4 letter landscape portrait mixed sizes mm inches', accept: 'pdf', label: 'PDF',
  fn: async (ctx) => {
    const d = await raw(ctx.files[0]); const rows: (string | number)[][] = []; const kinds = new Map<string, number[]>();
    d.getPages().forEach((p, i) => { const b = p.getCropBox(); const rot = ((p.getRotation().angle % 360) + 360) % 360; const w = rot % 180 ? b.height : b.width, hh = rot % 180 ? b.width : b.height; const name = paperName(w, hh); const orient = Math.abs(w - hh) < 1 ? 'Square' : w > hh ? 'Landscape' : 'Portrait'; const mm = `${(w * 25.4 / 72).toFixed(1)} × ${(hh * 25.4 / 72).toFixed(1)} mm`; const key = `${name} ${orient}`; kinds.set(key, [...(kinds.get(key) ?? []), i + 1]);
      rows.push([i + 1, name, orient, mm, `${(w / 72).toFixed(2)} × ${(hh / 72).toFixed(2)} in`, `${num(w, 1)} × ${num(hh, 1)} pt`, rot ? `${rot}°` : '—']); });
    const main = [...kinds.entries()].sort((a, b) => b[1].length - a[1].length);
    return [stats([['Pages', rows.length], ['Most pages', main[0][0]], ['Different sizes', main.length]]),
      ...(main.length > 1 ? [note(`Mixed sizes: ${main.map(([k, v]) => `${k} (${v.length > 6 ? plural(v.length, 'page') : `p. ${v.join(', ')}`})`).join('; ')}`, 'warn')] : [note('Every page is the same size and orientation.', 'ok')]),
      table(['Page', 'Paper', 'Orientation', 'Size (mm)', 'Size (inches)', 'Size (points)', 'Rotation'], rows, { name: 'page-sizes.csv' })];
  } });

// ---------- fonts ----------
const fontTool = fileTool(S, { id: 'pdf-font-inspector', name: 'PDF Font Inspector', desc: 'List every font in a PDF — embedded or not, subset, type and encoding — to catch printing and copy-paste problems', icon: I.caseAa, group: VIEW, keywords: 'pdf font inspector fonts embedded subset type1 truetype missing fonts pdffonts', accept: 'pdf', label: 'PDF',
  fn: async (ctx) => {
    const d = await raw(ctx.files[0]); const list = P.fonts(d); if (!list.length) return [stats([['Fonts', 0]]), note('This PDF uses no fonts — its pages are images or drawings only (a scan, for example).')];
    const notEmb = list.filter((f) => !f.embedded); const noUni = list.filter((f) => !f.unicode && f.encoding !== 'WinAnsiEncoding' && f.encoding !== 'MacRomanEncoding' && f.encoding !== 'StandardEncoding');
    const pages = (p: number[]) => (p.length > 8 ? `${p.slice(0, 6).join(', ')} … (${p.length})` : p.join(', '));
    return [stats([['Fonts', list.length], ['Embedded', list.length - notEmb.length], ['Not embedded', notEmb.length], ['Subsets', list.filter((f) => f.subset).length]]),
      table(['Font', 'Type', 'Embedded', 'Subset', 'Encoding', 'Text can be copied', 'Pages'], list.map((f) => [f.name, f.type, f.embedded ? 'Yes' : 'No', f.subset ? 'Yes' : 'No', f.encoding, f.unicode || !noUni.includes(f) ? 'Yes' : 'Maybe not', pages(f.pages)]), { name: 'fonts.csv' }),
      ...(notEmb.length ? [note(`${plural(notEmb.length, 'font')} ${notEmb.length === 1 ? 'is' : 'are'} not embedded (${notEmb.map((f) => f.name).slice(0, 4).join(', ')}). Other devices will substitute a similar font — print shops usually ask for all fonts to be embedded.`, 'warn')] : [note('All fonts are embedded — the document will look the same everywhere.', 'ok')]),
      ...(noUni.length ? [note(`${plural(noUni.length, 'font')} have no Unicode map, so copied or searched text may come out garbled.`, 'warn')] : [])];
  } });

// ---------- colour ----------
const colourTool = fileTool(S, { id: 'pdf-color-space-inspector', name: 'PDF Color Space Inspector', desc: 'Check which colour spaces a PDF uses — RGB, CMYK, greyscale, spot colours, ICC profiles — page by page, before you print', icon: I.palette, group: VIEW, keywords: 'pdf color space inspector cmyk rgb spot pantone icc print preflight colour check', accept: 'pdf', label: 'PDF',
  fn: async (ctx) => {
    const d = await raw(ctx.files[0]); const { uses, images, intents } = P.colours(d); const kinds = [...new Set(uses.map((u) => u.kind.replace(/ \(.*\)$/, '').replace(/^Indexed /, '')))].filter((k) => k !== 'Mask' && k !== 'None');
    const hasRgb = kinds.includes('RGB'), hasCmyk = kinds.includes('CMYK'), spots = uses.filter((u) => u.kind === 'Spot colour').map((u) => u.detail.replace(/^image: |^gradient: |^DeviceN: /, ''));
    const pages = (s: Set<number>) => { const p = [...s].sort((a, b) => a - b); return p.length > 10 ? `${p.slice(0, 8).join(', ')} … (${p.length})` : p.join(', '); };
    const verdict = !uses.length ? note('No colour instructions found — the pages may be empty or use only the default black.') : hasRgb && hasCmyk ? note('This PDF mixes RGB and CMYK. For professional printing, convert everything to CMYK (or let the printer’s RIP do it).', 'warn') : hasRgb ? note('This PDF uses RGB colour — fine for screens and office printers. A print shop may ask for CMYK.', 'warn') : hasCmyk ? note('This PDF is CMYK — ready for professional printing.', 'ok') : note('This PDF is greyscale only.', 'ok');
    return [stats([['Colour spaces', kinds.join(', ') || '—'], ['Spot colours', spots.length ? [...new Set(spots)].join(', ') : 'none'], ['Images', images.length], ['Output intent', intents.length ? intents.join('; ') : 'none']]), verdict,
      table(['Colour', 'Used for', 'Pages'], uses.map((u) => [u.kind, u.detail, pages(u.pages)]), { name: 'colour-spaces.csv' }),
      ...(images.length ? [table(['Page', 'Image', 'Colour', 'Bits'], images.slice(0, 200).map((x) => [x.page, `${x.w} × ${x.h}`, x.space, Number.isFinite(x.bits) ? x.bits : '—']), { label: 'Images', name: 'images.csv' })] : [])];
  } });

// ---------- version & structure ----------
function header(b: Uint8Array) { const s = new TextDecoder('latin1').decode(b.subarray(0, 1024)); const m = s.match(/%PDF-(\d\.\d)/); return m?.[1] ?? null; }
function xmpOf(d: PDFDocument): string { const m = P.dictGet(d, d.catalog, 'Metadata'); const b = P.streamBytes(m); return b ? new TextDecoder().decode(b) : ''; }
const xmpVal = (x: string, key: string) => x.match(new RegExp(`${key}\\s*=\\s*"([^"]*)"`))?.[1] ?? x.match(new RegExp(`<${key}>([^<]*)</${key}>`))?.[1] ?? '';
function features(d: PDFDocument, bytes: Uint8Array) {
  const f: [string, string][] = []; const txt = new TextDecoder('latin1').decode(bytes.length > 4e6 ? bytes.subarray(bytes.length - 2e6) : bytes);
  let objStm = false, xrefStm = false, transp = false, jpx = false, oc = false, files = false, tagged = false, aes = '', forms = false;
  for (const [, o] of d.context.enumerateIndirectObjects()) {
    const dict = o instanceof PDFStream ? o.dict : o instanceof PDFDict ? o : null; if (!dict) continue; const type = P.nameOf(dict.get(P.N('Type'))), sub = P.nameOf(dict.get(P.N('Subtype')));
    if (type === 'ObjStm') objStm = true; if (type === 'XRef') xrefStm = true; if (dict.get(P.N('SMask')) || P.nameOf(dict.get(P.N('S'))) === 'Transparency') transp = true; if (P.nameOf(dict.get(P.N('Filter'))) === 'JPXDecode') jpx = true; if (type === 'EmbeddedFile') files = true; if (sub === 'Widget') forms = true;
  }
  if (/\/Type\s*\/ObjStm/.test(txt)) objStm = true; if (/\/Type\s*\/XRef/.test(txt)) xrefStm = true;
  if (d.catalog.get(P.N('OCProperties'))) oc = true; if (d.catalog.get(P.N('StructTreeRoot'))) tagged = true;
  const enc = d.context.trailerInfo.Encrypt ? P.look<PDFDict>(d, d.context.trailerInfo.Encrypt as any) : undefined; if (enc instanceof PDFDict) { const v = P.numOf(enc.get(P.N('V'))), r = P.numOf(enc.get(P.N('R'))); aes = v === 5 ? (r === 6 ? 'AES-256 (needs PDF 2.0 or 1.7 ext. 8)' : 'AES-256 (PDF 1.7 ext. 3)') : v === 4 ? 'AES-128 or RC4-128 (PDF 1.6)' : v === 2 ? 'RC4-128 (PDF 1.4)' : 'RC4-40 (PDF 1.1)'; }
  if (transp) f.push(['Transparency', '1.4']); if (tagged) f.push(['Tagged structure (accessibility)', '1.4']); if (files) f.push(['Embedded files', '1.3']); if (forms) f.push(['Form fields', '1.2']);
  if (objStm) f.push(['Compressed object streams', '1.5']); if (xrefStm) f.push(['Cross-reference streams', '1.5']); if (oc) f.push(['Layers (optional content)', '1.5']); if (jpx) f.push(['JPEG 2000 images', '1.5']);
  if (aes) f.push([`Encryption: ${aes}`, aes.startsWith('AES-256 (needs') ? '2.0' : aes.includes('1.7') ? '1.7' : aes.includes('1.6') ? '1.6' : aes.includes('1.4') ? '1.4' : '1.1']);
  return f;
}
const VERSION_YEAR: Record<string, string> = { '1.0': '1993', '1.1': '1994', '1.2': '1996', '1.3': '1999', '1.4': '2001', '1.5': '2003', '1.6': '2004', '1.7': '2006 (ISO 32000-1, 2008)', '2.0': '2017 (ISO 32000-2)' };
const versionTool = fileTool(S, { id: 'pdf-version-checker', name: 'PDF Version Checker', desc: 'Which PDF version a file is, whether it claims PDF/A, PDF/X or PDF/UA, and which features need which version', icon: I.info, group: VIEW, keywords: 'pdf version checker 1.4 1.7 2.0 pdf/a pdf/x pdf/ua archive compatibility', accept: 'pdf', label: 'PDF',
  fn: async (ctx) => {
    const bytes = await ctx.files[0].bytes(); const hv = header(bytes); if (!hv) fail('This isn’t a PDF file (no %PDF- header)'); const d = await raw(ctx.files[0]);
    const cv = P.nameOf(d.catalog.get(P.N('Version'))); const effective = cv && Number(cv) > Number(hv) ? cv : hv!; const x = xmpOf(d);
    const pdfa = xmpVal(x, 'pdfaid:part'); const conf = xmpVal(x, 'pdfaid:conformance'); const pdfx = xmpVal(x, 'pdfxid:GTS_PDFXVersion') || P.strOf(P.dictGet(d, P.look<PDFDict>(d, d.context.trailerInfo.Info as any), 'GTS_PDFXVersion')); const ua = xmpVal(x, 'pdfuaid:part');
    const feats = features(d, bytes); const need = feats.reduce((m, [, v]) => (Number(v) > Number(m) ? v : m), '1.0');
    const rows: [string, string][] = [['Header', `%PDF-${hv}`], ['Catalog /Version', cv || '—'], ['Effective version', `PDF ${effective} (${VERSION_YEAR[effective] ?? '?'})`], ['PDF/A', pdfa ? `PDF/A-${pdfa}${conf.toLowerCase()} (claimed)` : 'no'], ['PDF/X', pdfx || 'no'], ['PDF/UA', ua ? `PDF/UA-${ua} (claimed)` : 'no'], ['Lowest version its features need', `PDF ${need}`],
      ['Linearized (fast web view)', /\/Linearized/.test(new TextDecoder('latin1').decode(bytes.subarray(0, 2048))) ? 'yes' : 'no'], ['Made with', P.strOf(P.dictGet(d, P.look<PDFDict>(d, d.context.trailerInfo.Info as any), 'Creator')) || '—'], ['Produced by', P.strOf(P.dictGet(d, P.look<PDFDict>(d, d.context.trailerInfo.Info as any), 'Producer')) || xmpVal(x, 'pdf:Producer') || '—']];
    return [stats([['PDF version', effective], ['Standard', pdfa ? `PDF/A-${pdfa}${conf.toLowerCase()}` : pdfx ? pdfx : ua ? `PDF/UA-${ua}` : 'none']]), table(['Property', 'Value'], rows),
      ...(feats.length ? [table(['Feature used', 'Needs PDF'], feats, { label: 'Features' })] : []),
      ...(Number(need) > Number(effective) ? [note(`The file says PDF ${effective} but uses features from PDF ${need} — very old readers may not open it fully.`, 'warn')] : []),
      ...(pdfa ? [note('The PDF/A label is what the file claims; this checks the label, not full conformance.')] : [])];
  } });

const structTool = fileTool(S, { id: 'pdf-structure-inspector', name: 'PDF Structure Inspector', desc: 'Look under the hood: objects, streams, cross-reference type, incremental saves, tags, layers, forms, scripts and more', icon: I.layout, group: VIEW, keywords: 'pdf structure inspector objects xref streams incremental updates tagged javascript forms internals debug', accept: 'pdf', label: 'PDF',
  fn: async (ctx) => {
    const bytes = await ctx.files[0].bytes(); if (!header(bytes)) fail('This isn’t a PDF file (no %PDF- header)'); const d = await raw(ctx.files[0]); const txt = new TextDecoder('latin1').decode(bytes);
    const types = new Map<string, number>(); let streams = 0, streamBytes = 0, objs = 0, js = 0, annots = 0; const annKinds = new Map<string, number>();
    for (const [, o] of d.context.enumerateIndirectObjects()) {
      objs++; const dict = o instanceof PDFStream ? o.dict : o instanceof PDFDict ? o : null; if (o instanceof PDFStream) { streams++; streamBytes += (o as any).getContentsSize?.() ?? 0; }
      if (!dict) { types.set('(other values)', (types.get('(other values)') ?? 0) + 1); continue; }
      let t = P.nameOf(dict.get(P.N('Type'))); const sub = P.nameOf(dict.get(P.N('Subtype'))); if (t === 'XObject' || (!t && sub && o instanceof PDFStream)) t = `XObject ${sub}`; if (t === 'Annot' || (!t && dict.get(P.N('Rect')) && sub)) { annots++; annKinds.set(sub, (annKinds.get(sub) ?? 0) + 1); t = 'Annot'; } if (t === 'Font' && sub) t = `Font (${sub})`;
      if (P.nameOf(dict.get(P.N('S'))) === 'JavaScript' || dict.get(P.N('JS'))) js++;
      const key = t || (o instanceof PDFStream ? '(stream)' : '(dictionary)'); types.set(key, (types.get(key) ?? 0) + 1);
    }
    const eofs = (txt.match(/%%EOF/g) ?? []).length; const sx = [...txt.matchAll(/startxref\s+(\d+)/g)].pop(); const xrefKind = sx ? (txt.slice(Number(sx[1]), Number(sx[1]) + 4) === 'xref' ? 'Table' : 'Stream (PDF 1.5+)') : 'Missing';
    const cat = d.catalog; const has = (k: string) => (cat.get(P.N(k)) ? 'yes' : 'no'); const af = P.dictGet(d, cat, 'AcroForm'); const fields = af instanceof PDFDict ? P.dictGet(d, af, 'Fields') : undefined;
    const mark = P.dictGet(d, cat, 'MarkInfo'); const names = P.dictGet(d, cat, 'Names');
    const outlines = (() => { const o = P.dictGet(d, cat, 'Outlines'); if (!(o instanceof PDFDict)) return 0; let n = 0; const walk = (x: PDFDict | undefined, depth: number) => { while (x && depth < 20 && n < 10000) { n++; walk(P.dictGet(d, x, 'First') as PDFDict | undefined, depth + 1); x = P.dictGet(d, x, 'Next') as PDFDict | undefined; } }; walk(P.dictGet(d, o, 'First') as PDFDict | undefined, 0); return n; })();
    const rows: [string, string][] = [['PDF header', `%PDF-${header(bytes)}`], ['Objects', objs.toLocaleString('en-US')], ['Streams', `${streams.toLocaleString('en-US')} (${formatBytesPlain(streamBytes)} of data)`], ['Cross-reference', xrefKind], ['Saved', eofs > 1 ? `${eofs} times (${eofs - 1} incremental update${eofs - 1 === 1 ? '' : 's'} — older versions may still be inside)` : 'once'],
      ['Linearized (fast web view)', /\/Linearized/.test(txt.slice(0, 2048)) ? 'yes' : 'no'], ['Encrypted', d.isEncrypted ? 'yes' : 'no'], ['Pages', String(d.getPageCount())], ['Bookmarks', String(outlines)], ['Tagged (accessible)', mark instanceof PDFDict && String(mark.get(P.N('Marked'))) === 'true' ? 'yes' : has('StructTreeRoot')],
      ['Language', P.strOf(P.dictGet(d, cat, 'Lang')) || '—'], ['Form fields', fields instanceof PDFArray ? String(fields.size()) : '0'], ['Annotations', annots ? `${annots} (${[...annKinds].map(([k, v]) => `${k} ${v}`).join(', ')})` : '0'], ['Layers', has('OCProperties')], ['JavaScript', js ? `${js} script${js === 1 ? '' : 's'}` : 'none'],
      ['Attachments', names instanceof PDFDict && names.get(P.N('EmbeddedFiles')) ? 'yes' : 'no'], ['Opens with an action', has('OpenAction')], ['XMP metadata', has('Metadata')], ['Page labels', has('PageLabels')]];
    return [stats([['Objects', objs], ['Pages', d.getPageCount()], ['Saves', eofs], ['Cross-reference', xrefKind.split(' ')[0]]]), table(['Property', 'Value'], rows, { name: 'structure.csv' }),
      table(['Object type', 'Count'], [...types].sort((a, b) => b[1] - a[1]), { label: 'Objects by type', name: 'objects.csv' }),
      ...(js ? [note('This PDF contains JavaScript. This app never runs it, but other readers might.', 'warn')] : []), ...(eofs > 1 ? [note('Incremental updates can keep earlier, deleted content in the file. “Repair PDF” or “Compress PDF” rewrite it cleanly.')] : [])];
  } });

// ---------- attachments ----------
const attachTool = fileTool(S, { id: 'pdf-attachment-extractor', name: 'PDF Attachment Extractor', desc: 'Save the files embedded in a PDF — whole-document attachments and ones pinned to pages', icon: I.archive, group: VIEW, keywords: 'pdf attachment extractor embedded files portfolio extract attached', accept: 'pdf', label: 'PDF',
  fn: async (ctx) => {
    const d = await raw(ctx.files[0]); if (d.isEncrypted) fail('This PDF is password-protected. Unlock it first, then extract the attachments.'); const list = P.attachments(d);
    if (!list.length) return [stats([['Attachments', 0]]), note('This PDF has no attached files.')];
    const outs: Output[] = []; const used = new Set<string>();
    for (const a of list) { if (!a.bytes) continue; let n = a.name, k = 1; while (used.has(n)) n = a.name.replace(/(\.[^.]*)?$/, (e) => ` (${++k})${e}`); used.add(n); outs.push({ name: n, mime: a.mime || 'application/octet-stream', bytes: a.bytes }); }
    const files: Block[] = outs.length === 1 ? [{ t: 'file', output: outs[0] }] : outs.length ? [{ t: 'file', output: zipOutputs(outs, `${baseName(ctx.files[0].name)}-attachments`), label: `${outs.length} files (ZIP)` }, ...outs.slice(0, 10).map((o): Block => ({ t: 'file', output: o }))] : [];
    return [stats([['Attachments', list.length], ['Total size', formatBytesPlain(list.reduce((a, x) => a + (x.size || 0), 0))]]), ...files,
      table(['File', 'Size', 'Where', 'Description', 'Modified'], list.map((a) => [a.name, Number.isFinite(a.size) ? formatBytesPlain(a.size) : '—', a.where, a.desc || '—', a.modified || a.created || '—']), { name: 'attachments.csv' }),
      ...(list.some((a) => !a.bytes) ? [note('Some attachments are compressed in a way this device can’t unpack.', 'warn')] : []), note('Attachments can be any kind of file — only open ones you trust.')];
  } });

// ---------- words ----------
const STOP = new Set('the a an and or of to in on for with is are was were be been it its this that these those as at by from not but if then so than can will would should could may might has have had do does did i you he she we they them his her our your their there here what which who whom when where why how all any each few more most other some such no nor only own same too very s t just also into over under about after before between out up down off again further once'.split(' '));
const wordsTool = fileTool(S, { id: 'pdf-word-counter', name: 'PDF Word Counter', desc: 'Count words, characters and pages in a PDF, with words per page, reading time and the most used words', icon: I.type, group: VIEW, keywords: 'pdf word counter count words characters reading time word frequency', accept: 'pdf', label: 'PDF',
  fields: [fSel('pages', 'Pages', [['all', 'All pages'], ['custom', 'Some pages']], 'all'), fText('custom', 'Page numbers', '1-3', { showIf: (o) => o.pages === 'custom' })],
  fn: async (ctx) => {
    const doc = await openForRender(ctx.files[0]); try {
      const pages = selectPages(ctx.opts.pages, ctx.opts.custom, doc.numPages); const per: (string | number)[][] = []; let words = 0, chars = 0, nospace = 0; const freq = new Map<string, number>(); let empty = 0;
      for (const [k, i] of pages.entries()) {
        ctx.progress(k / pages.length, `Page ${i + 1}`); const pt = await readPageText(await doc.getPage(i + 1)); const t = pt.text.replace(/\u00ad/g, '').replace(/-\n(?=\p{Ll})/gu, '');
        const ws = t.match(/[\p{L}\p{N}][\p{L}\p{N}'’\-]*/gu) ?? []; words += ws.length; chars += t.replace(/\n/g, '').length; nospace += t.replace(/\s/g, '').length; if (!ws.length) empty++;
        for (const w of ws) { const l = w.toLowerCase().replace(/[’']s$/, ''); if (l.length > 2 && !STOP.has(l) && !/^\d+$/.test(l)) freq.set(l, (freq.get(l) ?? 0) + 1); }
        per.push([i + 1, ws.length, t.replace(/\s/g, '').length]);
      }
      const mins = words / 230;
      return [stats([['Words', words], ['Characters', chars], ['Without spaces', nospace], ['Pages', pages.length], ['Reading time', mins < 1 ? 'under a minute' : `${Math.round(mins)} min`], ['Words per page', pages.length ? Math.round(words / pages.length) : 0]]),
        ...(empty === pages.length ? [note('No text found — this looks like a scan. Run “OCR PDF” first to make its text readable.', 'warn')] : empty ? [note(`${plural(empty, 'page')} had no text (pictures or scans).`)] : []),
        table(['Page', 'Words', 'Characters (no spaces)'], per, { label: 'Per page', name: 'words-per-page.csv' }),
        table(['Word', 'Times'], [...freq].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 25), { label: 'Most used words', name: 'word-frequency.csv' })];
    } finally { doc.loadingTask.destroy(); }
  } });

// ---------- compare ----------
const compareTool = fileTool(S, { id: 'compare-pdfs', name: 'Compare PDFs', desc: 'Find what changed between two versions of a PDF — text differences and a visual overlay of every changed page', icon: I.diff, group: VIEW, keywords: 'compare pdfs diff difference changes versions redline visual compare two pdf', accept: 'pdf', multiple: true, minFiles: 2, label: 'PDFs (original first)', action: 'Compare',
  fields: [fSeg('mode', 'Compare', [['both', 'Text and look'], ['text', 'Text only'], ['visual', 'Look only']], 'both'), fNum('sens', 'Visual sensitivity (0–100)', 60, { min: 0, max: 100, showIf: (o) => o.mode !== 'text' })],
  fn: async (ctx) => {
    if (ctx.files.length !== 2) fail(ctx.files.length < 2 ? 'Add two PDFs: the original first, then the changed one' : 'Compare two PDFs at a time — remove the extra files');
    const [fa, fb] = ctx.files; const A = await openForRender(fa), B = await openForRender(fb); const blocks: Block[] = [];
    try {
      const n = Math.max(A.numPages, B.numPages); const rows: (string | number)[][] = []; const pics: Block[] = []; let changed = 0; const textA: string[] = [], textB: string[] = [];
      const thr = 8 + (100 - Number(ctx.opts.sens)) * 1.2;
      for (let i = 1; i <= n; i++) {
        ctx.progress((i - 1) / n, `Page ${i} of ${n}`); const pa = i <= A.numPages ? await A.getPage(i) : null, pb = i <= B.numPages ? await B.getPage(i) : null;
        const ta = pa ? (await readPageText(pa)).text.trim() : '', tb = pb ? (await readPageText(pb)).text.trim() : ''; textA.push(ta); textB.push(tb);
        let status = !pa ? 'Added' : !pb ? 'Removed' : '', diffPx = 0;
        if (pa && pb && ctx.opts.mode !== 'text') {
          const va = pa.getViewport({ scale: 1 }); const scale = Math.min(1.2, 900 / va.width); const ca = await renderPage(A, i, scale), cb = await renderPage(B, i, scale);
          const w = Math.max(ca.width, cb.width), hh = Math.max(ca.height, cb.height); const get = (c: HTMLCanvasElement) => { const k = document.createElement('canvas'); k.width = w; k.height = hh; const g = k.getContext('2d', { willReadFrequently: true })!; g.fillStyle = '#fff'; g.fillRect(0, 0, w, hh); g.drawImage(c, 0, 0); return g.getImageData(0, 0, w, hh); };
          const da = get(ca), db = get(cb); const out = new ImageData(w, hh); let minX = w, minY = hh, maxX = -1, maxY = -1;
          for (let p = 0; p < da.data.length; p += 4) {
            const d = Math.abs(da.data[p] - db.data[p]) + Math.abs(da.data[p + 1] - db.data[p + 1]) + Math.abs(da.data[p + 2] - db.data[p + 2]); const y = 0.299 * db.data[p] + 0.587 * db.data[p + 1] + 0.114 * db.data[p + 2];
            if (d > thr) { diffPx++; const inA = 0.299 * da.data[p] + 0.587 * da.data[p + 1] + 0.114 * da.data[p + 2] < y; out.data[p] = inA ? 236 : 37; out.data[p + 1] = inA ? 70 : 125; out.data[p + 2] = inA ? 71 : 224; out.data[p + 3] = 255; const px = (p / 4) % w, py = Math.floor(p / 4 / w); if (px < minX) minX = px; if (px > maxX) maxX = px; if (py < minY) minY = py; if (py > maxY) maxY = py; }
            else { const g = 255 - (255 - y) * 0.25; out.data[p] = out.data[p + 1] = out.data[p + 2] = g; out.data[p + 3] = 255; }
          }
          if (diffPx > 3 && pics.length < 6) { const k = document.createElement('canvas'); k.width = w; k.height = hh; const g = k.getContext('2d')!; g.putImageData(out, 0, 0); g.strokeStyle = '#f2a600'; g.lineWidth = 3; g.strokeRect(minX - 6, minY - 6, maxX - minX + 12, maxY - minY + 12); pics.push({ t: 'image', blob: await toBlob(k, 'image/png'), name: `page-${i}-changes.png`, label: `Page ${i} — red: only in the original, blue: only in the changed version`, width: w, height: hh }); }
          ca.width = cb.width = 0;
        }
        const textChanged = ta.replace(/\s+/g, ' ') !== tb.replace(/\s+/g, ' ');
        if (!status) status = textChanged && ctx.opts.mode !== 'visual' ? 'Text changed' : diffPx > 3 ? 'Looks different' : 'Same';
        if (status !== 'Same') changed++; rows.push([i, status, ctx.opts.mode === 'text' ? '—' : diffPx ? `${diffPx.toLocaleString('en-US')} px` : '0']);
      }
      blocks.push(stats([['Pages', `${A.numPages} → ${B.numPages}`], ['Changed pages', changed], ['Same', n - changed]]), changed ? note(`${plural(changed, 'page')} differ.`, 'warn') : note('No differences found — the two PDFs look and read the same.', 'ok'), table(['Page', 'Result', 'Pixels changed'], rows, { name: 'comparison.csv' }));
      if (ctx.opts.mode !== 'visual' && textA.join('') !== textB.join('')) { const join = (t: string[]) => t.map((x, i) => `--- Page ${i + 1} ---\n${x}`).join('\n'); blocks.push(...(await diffBlocks(join(textA), join(textB), 'lines', fa.name, fb.name))); }
      blocks.push(...pics); return blocks;
    } finally { A.loadingTask.destroy(); B.loadingTask.destroy(); }
  } });

// ---------- pictures of pages ----------
const FORMATS: Record<string, [string, string]> = { png: ['image/png', 'png'], jpg: ['image/jpeg', 'jpg'], webp: ['image/webp', 'webp'] };
async function pagesToImages(ctx: Parameters<LiveTool['compute']>[0], fmt: string, pages: number[], dpi: number, o: { transparent?: boolean; crop?: [number, number, number, number]; quality?: number } = {}): Promise<Block[]> {
  const doc = await openForRender(ctx.files[0]); const [mime, ext] = FORMATS[fmt]; const outs: (Output & { blob: Blob; w: number; h: number; page: number })[] = []; const base = baseName(ctx.files[0].name);
  try {
    for (const [k, i] of pages.entries()) {
      ctx.progress(k / pages.length, `Page ${i + 1}`); let c = await renderPage(doc, i + 1, dpi / 72, o.transparent && fmt !== 'jpg' ? 'rgba(0,0,0,0)' : '#ffffff');
      if (o.crop) { const [l, t, w, hh] = o.crop; const x = Math.round((l / 100) * c.width), y = Math.round((t / 100) * c.height), cw = Math.max(1, Math.round((w / 100) * c.width)), ch = Math.max(1, Math.round((hh / 100) * c.height)); const k2 = document.createElement('canvas'); k2.width = Math.min(cw, c.width - x); k2.height = Math.min(ch, c.height - y); k2.getContext('2d')!.drawImage(c, -x, -y); c.width = 0; c = k2; }
      const blob = await toBlob(c, mime, o.quality ?? 0.92); if (fmt === 'webp' && blob.type !== 'image/webp') fail('This device can’t make WebP images. Choose PNG or JPG.');
      outs.push({ name: `${base}-page-${i + 1}.${ext}`, mime, bytes: new Uint8Array(await blob.arrayBuffer()), blob, w: c.width, h: c.height, page: i + 1 }); c.width = 0;
    }
  } finally { doc.loadingTask.destroy(); }
  return [...(outs.length > 1 ? [{ t: 'file', output: zipOutputs(outs, `${base}-${ext}`), label: `${outs.length} pictures (ZIP)` } as Block] : []), stats([['Pictures', outs.length], ['Size', `${outs[0].w} × ${outs[0].h}`], ['Resolution', `${dpi} dpi`], ['Total', formatBytesPlain(outs.reduce((a, x) => a + x.bytes.length, 0))]]),
    ...outs.slice(0, 6).map((x): Block => ({ t: 'image', blob: x.blob, name: x.name, label: `Page ${x.page}`, width: x.w, height: x.h, checker: !!o.transparent })), ...(outs.length > 6 ? [note(`Showing 6 of ${outs.length} — the ZIP has them all.`)] : [])];
}
const PAGESF = [fSeg('pages', 'Pages', [['all', 'All'], ['odd', 'Odd'], ['even', 'Even'], ['custom', 'Custom']], 'all'), fText('custom', 'Page numbers', '1', { placeholder: 'e.g. 1, 3-5', showIf: (o: Opts) => o.pages === 'custom' })];
const DPI = fSel('dpi', 'Resolution', [['72', '72 dpi (screen)'], ['150', '150 dpi'], ['200', '200 dpi'], ['300', '300 dpi (print)'], ['600', '600 dpi']], '150');
const toPng = fileTool(S, { id: 'pdf-to-png', name: 'PDF to PNG', desc: 'Save PDF pages as sharp, lossless PNG pictures — optionally with a transparent background', icon: I.toImage, group: 'Convert', keywords: 'pdf to png convert pages images lossless transparent export', accept: 'pdf', label: 'PDF', action: 'Convert to PNG',
  fields: [...PAGESF, DPI, fChk('transparent', 'Transparent background (where the page is blank)', false)],
  fn: async (ctx) => { const d = await openForRender(ctx.files[0]); const n = d.numPages; d.loadingTask.destroy(); return pagesToImages(ctx, 'png', selectPages(ctx.opts.pages, ctx.opts.custom, n), Number(ctx.opts.dpi), { transparent: !!ctx.opts.transparent }); } });
const toWebp = fileTool(S, { id: 'pdf-to-webp', name: 'PDF to WebP', desc: 'Save PDF pages as small, modern WebP pictures for websites — choose the quality', icon: I.toImage, group: 'Convert', keywords: 'pdf to webp convert pages images web small export', accept: 'pdf', label: 'PDF', action: 'Convert to WebP',
  fields: [...PAGESF, DPI, fNum('q', 'Quality (1–100)', 85, { min: 1, max: 100 })],
  fn: async (ctx) => { const d = await openForRender(ctx.files[0]); const n = d.numPages; d.loadingTask.destroy(); return pagesToImages(ctx, 'webp', selectPages(ctx.opts.pages, ctx.opts.custom, n), Number(ctx.opts.dpi), { quality: Number(ctx.opts.q) / 100 }); } });
const shot = fileTool(S, { id: 'pdf-screenshot', name: 'PDF Screenshot', desc: 'A crisp picture of one page — or just part of it — at up to 600 dpi, as PNG, JPG or WebP', icon: I.camera, group: VIEW, keywords: 'pdf screenshot snapshot capture page picture crop region clip', accept: 'pdf', label: 'PDF', action: 'Take screenshot',
  fields: [fNum('page', 'Page', 1, { min: 1 }), fSel('dpi', 'Resolution', [['96', '96 dpi'], ['150', '150 dpi'], ['300', '300 dpi'], ['600', '600 dpi']], '150'), fSeg('fmt', 'Format', [['png', 'PNG'], ['jpg', 'JPG'], ['webp', 'WebP']], 'png'),
    fSeg('area', 'Area', [['page', 'Whole page'], ['part', 'Part of the page']], 'page'), ...(['l', 't', 'w', 'h'] as const).map((k, i) => fNum(`a${k}`, ['Left (%)', 'Top (%)', 'Width (%)', 'Height (%)'][i], [0, 0, 100, 50][i], { min: 0, max: 100, showIf: (o) => o.area === 'part' }))],
  fn: async (ctx) => {
    const d = await openForRender(ctx.files[0]); const n = d.numPages; d.loadingTask.destroy(); const p = Math.round(Number(ctx.opts.page)); if (!(p >= 1 && p <= n)) fail(`Choose a page from 1 to ${n}`);
    const o = ctx.opts; let crop: [number, number, number, number] | undefined; if (o.area === 'part') { crop = [Number(o.al), Number(o.at), Number(o.aw), Number(o.ah)]; if (crop[2] <= 0 || crop[3] <= 0 || crop[0] + crop[2] > 100.01 || crop[1] + crop[3] > 100.01) fail('The area must fit inside the page'); }
    return pagesToImages(ctx, o.fmt, [p - 1], Number(o.dpi), { crop });
  } });

export const PDF_VIEW: LiveTool[] = [viewer, presentation, counter, sizes, fontTool, colourTool, versionTool, structTool, attachTool, wordsTool, compareTool, shot, toPng, toWebp];
