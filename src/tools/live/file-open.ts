// Open Any File: read what a file contains, whatever its name or extension says.
// The type comes from the bytes themselves (see lib/magic), so a photo saved as
// ".dat", a PDF with no extension or a ZIP renamed ".bin" all open correctly.
import { h } from '../../lib/dom';
import { readArchive, type Archive, type Entry } from '../../lib/archive';
import { baseName, loadImage } from '../../lib/files';
import { decodeText, type Block as LBlock } from '../../lib/layout';
import { detect, entropy, extOf, type Kind } from '../../lib/magic';
import { docxToBlocks, drawSlide, readPptx, readXlsx } from '../../lib/office';
import { isPasswordError, openPdf, type PdfJsDoc } from '../../lib/pdfjs';
import { sanitizeHtml } from '../../lib/sanitize';
import { parseCsv } from '../../lib/xlsx';
import { I } from '../icons';
import type { Block, LiveTool } from '../types';
import { hexLines, size } from './files';
import { fSel, fileTool, note, out, stats, table } from './kit';
import { viewerNode } from './pdf-view';

type View = 'pdf' | 'image' | 'media' | 'text' | 'code' | 'json' | 'table' | 'markdown' | 'html' | 'rtf' | 'email' | 'cards' | 'docx' | 'pptx' | 'xlsx' | 'odf' | 'epub' | 'archive' | 'font' | 'sqlite' | 'binary';
const LABEL: Record<View, string> = { pdf: 'PDF pages', image: 'Picture', media: 'Player', text: 'Text', code: 'Code', json: 'JSON', table: 'Table', markdown: 'Formatted Markdown', html: 'Web page (safe view)', rtf: 'Rich text', email: 'Email', cards: 'Contacts / calendar', docx: 'Word document', pptx: 'Slides', xlsx: 'Spreadsheet', odf: 'OpenDocument', epub: 'E-book', archive: 'Archive contents', font: 'Font preview', sqlite: 'Database', binary: 'Bytes and readable strings' };

const MAX_TEXT = 2 * 1048576; // characters shown in a text view
const MAX_DEPTH = 4;          // archives inside archives
const CODE: Record<string, string> = {
  js: 'javascript', mjs: 'javascript', cjs: 'javascript', jsx: 'javascript', ts: 'typescript', tsx: 'typescript', py: 'python', pyw: 'python', rb: 'ruby', php: 'php', java: 'java', kt: 'kotlin', kts: 'kotlin',
  swift: 'swift', go: 'go', rs: 'rust', c: 'c', h: 'c', cc: 'cpp', cpp: 'cpp', cxx: 'cpp', hpp: 'cpp', cs: 'csharp', m: 'objectivec', mm: 'objectivec', scala: 'scala', dart: 'dart', lua: 'lua', pl: 'perl', r: 'r',
  sh: 'bash', bash: 'bash', zsh: 'bash', ps1: 'powershell', bat: 'dos', cmd: 'dos', sql: 'sql', css: 'css', scss: 'scss', less: 'less', xml: 'xml', xsd: 'xml', xsl: 'xml', plist: 'xml', svg: 'xml', vue: 'xml',
  yaml: 'yaml', yml: 'yaml', toml: 'ini', ini: 'ini', cfg: 'ini', conf: 'ini', properties: 'properties', env: 'bash', gradle: 'gradle', groovy: 'groovy', dockerfile: 'dockerfile', makefile: 'makefile', mk: 'makefile',
  diff: 'diff', patch: 'diff', graphql: 'graphql', gql: 'graphql', proto: 'protobuf', tex: 'latex', json: 'json', jsonc: 'json', json5: 'json', ipynb: 'json', geojson: 'json', gitignore: 'bash', log: 'accesslog',
};
const IMG_OK = /^image\/(png|apng|jpeg|gif|webp|bmp|x-icon|avif|svg\+xml|heic|heif|tiff)$/;

interface Src { name: string; bytes: Uint8Array; depth: number }
let openDoc: PdfJsDoc | null = null;
const urls: string[] = [];
const blobUrl = (b: Uint8Array, type: string) => { const u = URL.createObjectURL(new Blob([b as Uint8Array<ArrayBuffer>], { type })); urls.push(u); return u; };
const plural = (n: number, w: string) => `${n.toLocaleString('en-US')} ${w}${n === 1 ? '' : 's'}`;

// ---------- choosing a view ----------
function looksText(b: Uint8Array): boolean {
  const n = Math.min(b.length, 65536); if (!n) return true; let bad = 0;
  if ((b[0] === 0xff && b[1] === 0xfe) || (b[0] === 0xfe && b[1] === 0xff)) return true;
  for (let i = 0; i < n; i++) { const c = b[i]; if (c === 0 || (c < 9) || (c > 13 && c < 32 && c !== 27)) bad++; }
  return bad <= n * 0.01;
}
const isEmail = (t: string) => /^(Return-Path|Received|From|MIME-Version|Delivered-To|Message-ID|Date|X-[\w-]+):/im.test(t.slice(0, 200)) && /^(From|Subject|To):/im.test(t.slice(0, 8000)) && /\r?\n\r?\n/.test(t);

export function choose(k: Kind, name: string, b: Uint8Array): View {
  const ext = extOf(name) || (/^(dockerfile|makefile)$/i.test(name) ? name.toLowerCase() : '');
  const m = k.mime;
  if (m === 'application/pdf') return 'pdf';
  if (k.group === 'Image') return m === 'image/svg+xml' ? 'image' : IMG_OK.test(m) ? 'image' : 'binary';
  if (k.group === 'Audio' || k.group === 'Video') return 'media';
  if (k.group === 'Font') return 'font';
  if (/wordprocessingml/.test(m)) return 'docx';
  if (/presentationml/.test(m)) return 'pptx';
  if (/spreadsheetml/.test(m)) return 'xlsx';
  if (/opendocument/.test(m)) return 'odf';
  if (m === 'application/epub+zip') return 'epub';
  if (/^application\/(zip|gzip|x-tar|java-archive|vnd\.android|vnd\.google-earth)/.test(m) || k.name.startsWith('ZIP archive') || k.name.startsWith('iOS app')) return 'archive';
  if (m === 'application/vnd.sqlite3') return 'sqlite';
  if (m === 'text/html') return 'html';
  if (m === 'text/markdown' || ext === 'md' || ext === 'markdown') return 'markdown';
  if (m === 'application/rtf') return 'rtf';
  if (m === 'application/json' || ext === 'json' || ext === 'ipynb') return 'json';
  if (/^text\/(csv|tab-separated-values)/.test(m) || ext === 'csv' || ext === 'tsv') return 'table';
  if (m === 'text/vcard' || m === 'text/calendar') return 'cards';
  if (looksText(b)) {
    const t = decodeText(b.subarray(0, 16384));
    if (ext === 'eml' || ext === 'mht' || isEmail(t)) return 'email';
    if (ext && CODE[ext]) return 'code';
    if (/^\s*<\?xml|^\s*<[a-zA-Z][\w:-]*[\s>]/.test(t)) return 'code';
    return 'text';
  }
  return 'binary';
}

// ---------- the views ----------
async function pdfView(s: Src): Promise<Block[]> {
  openDoc?.loadingTask.destroy().catch(() => undefined); openDoc = null;
  try { openDoc = await openPdf(s.bytes.slice()); }
  catch (e) { return [note(isPasswordError(e) ? 'This PDF is password-protected. Open it with “Unlock PDF” first, then come back.' : 'This looks like a PDF, but it is damaged and could not be opened. Try “Repair PDF”.', 'warn'), ...binaryView(s)]; }
  return [{ t: 'node', el: viewerNode(openDoc, s.name) }, stats([['Pages', openDoc.numPages]])];
}

async function imageView(s: Src, k: Kind): Promise<Block[]> {
  const mime = k.mime === 'image/apng' ? 'image/png' : k.mime; const blob = new Blob([s.bytes as Uint8Array<ArrayBuffer>], { type: mime });
  let w = 0, hh = 0;
  try { const bm = await createImageBitmap(blob); w = bm.width; hh = bm.height; bm.close(); }
  catch { try { const img = await loadImage(blob); w = img.naturalWidth; hh = img.naturalHeight; } catch { return [note(`This device can’t display ${k.name} pictures. Try “Image Converter”, or look at the bytes below.`, 'warn'), ...binaryView(s)]; } }
  const blocks: Block[] = [{ t: 'image', blob, name: s.name, width: w || undefined, height: hh || undefined, checker: true, label: k.name }];
  if (mime === 'image/svg+xml') blocks.push(...await codeView({ ...s, name: `${baseName(s.name)}.svg` }, 'xml', 'SVG source'));
  return blocks;
}

function mediaView(s: Src, k: Kind): Block[] {
  const kind = k.group === 'Audio' ? 'audio' : 'video'; const probe = document.createElement(kind);
  const mime = k.mime === 'video/quicktime' && !probe.canPlayType('video/quicktime') ? 'video/mp4' : k.mime;
  const playable = !!probe.canPlayType(mime);
  return [{ t: 'media', blob: new Blob([s.bytes as Uint8Array<ArrayBuffer>], { type: mime }), name: s.name, kind, label: k.name },
    ...(playable ? [] : [note(`This device may not be able to play ${k.name}. If it doesn’t start, convert it with “${kind === 'audio' ? 'Audio to WAV Converter' : 'Video Converter'}”.`, 'warn')])];
}

function textOf(s: Src): { text: string; cut: boolean; enc: string } {
  const b = s.bytes; const enc = b[0] === 0xff && b[1] === 0xfe ? 'UTF-16 LE' : b[0] === 0xfe && b[1] === 0xff ? 'UTF-16 BE' : b[0] === 0xef && b[1] === 0xbb && b[2] === 0xbf ? 'UTF-8 with BOM' : 'UTF-8';
  let text = decodeText(b); if (enc === 'UTF-8' && text.includes('\uFFFD') && !/[\u0080-\uffff]/.test(text.replace(/\uFFFD/g, ''))) text = new TextDecoder('windows-1252').decode(b);
  const cut = text.length > MAX_TEXT; return { text: cut ? text.slice(0, MAX_TEXT) : text, cut, enc: text !== decodeText(b) ? 'Windows-1252' : enc };
}
const textStats = (t: string, enc: string): Block => stats([['Lines', t ? t.split('\n').length.toLocaleString('en-US') : 0], ['Words', (t.match(/\S+/g) ?? []).length.toLocaleString('en-US')], ['Characters', t.length.toLocaleString('en-US')], ['Encoding', enc]]);
const cutNote = (cut: boolean): Block[] => (cut ? [note(`Only the first ${(MAX_TEXT / 1048576).toFixed(0)} million characters are shown.`)] : []);

function textView(s: Src): Block[] {
  const { text, cut, enc } = textOf(s);
  return [out(text, { label: 'Text', rows: 24, name: `${baseName(s.name)}.txt` }), textStats(text, enc), ...cutNote(cut)];
}

async function codeView(s: Src, lang?: string, label = 'Code'): Promise<Block[]> {
  const { text, cut, enc } = textOf(s); const ext = extOf(s.name); lang ??= CODE[ext] ?? CODE[s.name.toLowerCase()];
  const pre = h('pre', { class: 'fv-code mono', tabindex: 0 }); const code = h('code', { class: 'hljs' }); pre.append(code);
  if (text.length <= 400_000) {
    const { default: hljs } = await import('highlight.js/lib/common');
    const res = lang && hljs.getLanguage(lang) ? hljs.highlight(text, { language: lang, ignoreIllegals: true }) : hljs.highlightAuto(text.slice(0, 100_000));
    if (!lang || !hljs.getLanguage(lang)) code.textContent = text; else code.innerHTML = res.value; // highlight.js escapes the text it returns
    pre.dataset.lang = res.language ?? lang ?? 'plaintext';
  } else code.textContent = text;
  return [{ t: 'node', el: pre, label: `${label}${pre.dataset.lang && pre.dataset.lang !== 'plaintext' ? ` · ${pre.dataset.lang}` : ''}` }, out(text, { label: 'Plain text (copy or save)', rows: 6, mono: true, wrap: false, name: s.name }), textStats(text, enc), ...cutNote(cut)];
}

async function jsonView(s: Src): Promise<Block[]> {
  const { text } = textOf(s);
  try { const v = JSON.parse(text.replace(/^\uFEFF/, '')); const pretty = JSON.stringify(v, null, 2); const kind = Array.isArray(v) ? `array of ${plural(v.length, 'item')}` : v && typeof v === 'object' ? `object with ${plural(Object.keys(v).length, 'key')}` : typeof v;
    return [stats([['JSON', kind]]), ...await codeView({ ...s, bytes: new TextEncoder().encode(pretty) }, 'json', 'JSON (formatted)')];
  } catch (e: any) { return [note(`This isn’t valid JSON (${String(e.message).slice(0, 120)}), so it is shown as it is.`, 'warn'), ...await codeView(s, 'json')]; }
}

function tableView(s: Src): Block[] {
  const { text } = textOf(s); const rows = parseCsv(text).filter((r) => r.some((c) => c !== '')); if (!rows.length) return [note('This table is empty.', 'warn')];
  const cols = Math.max(...rows.map((r) => r.length)); const shown = rows.slice(1, 2001);
  return [stats([['Rows', (rows.length - 1).toLocaleString('en-US')], ['Columns', cols]]), table(rows[0].map((c, i) => c || `Column ${i + 1}`), shown, { label: 'Table', name: s.name }),
    ...(rows.length > 2001 ? [note(`Showing the first 2,000 of ${(rows.length - 1).toLocaleString('en-US')} rows. “CSV Studio” can sort and filter all of them.`)] : [])];
}

async function markdownView(s: Src): Promise<Block[]> {
  const { text, cut } = textOf(s); const { marked } = await import('marked');
  return [{ t: 'html', html: await marked.parse(text, { async: true }), label: 'Formatted' }, out(text, { label: 'Markdown source', rows: 8, name: s.name }), ...cutNote(cut)];
}

async function htmlView(s: Src): Promise<Block[]> {
  const { text } = textOf(s); const title = /<title[^>]*>([^<]*)<\/title>/i.exec(text)?.[1]?.trim();
  return [{ t: 'html', html: text, label: title ? `Page: ${title}` : 'Page' }, note('Shown safely: scripts, forms, styles and anything from the internet are removed.'), ...await codeView(s, 'xml', 'HTML source')];
}

/** Plain text from RTF: drop control words and hidden groups, keep paragraphs and characters. */
export function rtfToText(rtf: string): string {
  let out = ''; let i = 0; const skipStack: boolean[] = []; let skip = false; let uc = 1;
  while (i < rtf.length) {
    const c = rtf[i];
    if (c === '{') { skipStack.push(skip); i++; if (rtf.startsWith('\\*', i)) skip = true; continue; }
    if (c === '}') { skip = skipStack.pop() ?? false; i++; continue; }
    if (c === '\\') {
      const m = /^\\([a-z]+)(-?\d+)? ?|^\\'([0-9a-f]{2})|^\\(.)/i.exec(rtf.slice(i, i + 40)); if (!m) { i++; continue; } i += m[0].length;
      if (m[3]) { if (!skip) out += new TextDecoder('windows-1252').decode(Uint8Array.of(parseInt(m[3], 16))); continue; }
      if (m[4]) { if (!skip && '\\{}'.includes(m[4])) out += m[4]; else if (!skip && m[4] === '~') out += '\u00a0'; continue; }
      const w = m[1].toLowerCase(), n = m[2] ? Number(m[2]) : undefined;
      if (['fonttbl', 'colortbl', 'stylesheet', 'info', 'pict', 'header', 'footer', 'themedata', 'datastore', 'latentstyles', 'listtable', 'listoverridetable', 'rsidtbl', 'generator', 'xmlnstbl'].includes(w)) skip = true;
      else if (w === 'uc') uc = n ?? 1;
      else if (w === 'u' && n != null && !skip) { out += String.fromCharCode(n < 0 ? n + 65536 : n); i += uc; }
      else if (!skip && (w === 'par' || w === 'line' || w === 'sect' || w === 'page')) out += '\n';
      else if (!skip && w === 'tab') out += '\t';
      else if (!skip && (w === 'emdash' || w === 'endash')) out += w === 'emdash' ? '—' : '–';
      else if (!skip && (w === 'lquote' || w === 'rquote')) out += w === 'lquote' ? '‘' : '’';
      else if (!skip && (w === 'ldblquote' || w === 'rdblquote')) out += w === 'ldblquote' ? '“' : '”';
      else if (!skip && w === 'bullet') out += '•';
      continue;
    }
    if (!skip && c !== '\r' && c !== '\n') out += c;
    i++;
  }
  return out.replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}
function rtfView(s: Src): Block[] { const t = rtfToText(decodeText(s.bytes)); return [out(t, { label: 'Text', rows: 22, name: `${baseName(s.name)}.txt` }), textStats(t, 'RTF')]; }

// ---------- email ----------
const unfold = (s: string) => s.replace(/\r?\n[ \t]+/g, ' ');
function headers(block: string): Map<string, string> { const m = new Map<string, string>(); for (const line of unfold(block).split(/\r?\n/)) { const i = line.indexOf(':'); if (i > 0) { const k = line.slice(0, i).trim().toLowerCase(); if (!m.has(k)) m.set(k, line.slice(i + 1).trim()); } } return m; }
const qp = (s: string) => { const bytes: number[] = []; const t = s.replace(/=\r?\n/g, ''); for (let i = 0; i < t.length; i++) { if (t[i] === '=' && /^[0-9A-F]{2}$/i.test(t.slice(i + 1, i + 3))) { bytes.push(parseInt(t.slice(i + 1, i + 3), 16)); i += 2; } else bytes.push(t.charCodeAt(i) & 0xff); } return Uint8Array.from(bytes); };
const b64 = (s: string) => { try { return Uint8Array.from(atob(s.replace(/\s+/g, '')), (c) => c.charCodeAt(0)); } catch { return new Uint8Array(); } };
const charsetOf = (ct: string) => /charset="?([\w-]+)"?/i.exec(ct)?.[1] ?? 'utf-8';
const dec = (b: Uint8Array, cs: string) => { try { return new TextDecoder(cs).decode(b); } catch { return new TextDecoder().decode(b); } };
/** =?utf-8?B?...?= and =?utf-8?Q?...?= words in headers. */
export const words = (s: string) => s.replace(/=\?([\w-]+)\?([BQ])\?([^?]*)\?=/gi, (_, cs, enc, t) => dec(enc.toUpperCase() === 'B' ? b64(t) : qp(t.replace(/_/g, ' ')), cs));
interface Part { type: string; text?: string; html?: string; name?: string; size: number }
function parts(raw: string, depth = 0): Part[] {
  const sep = raw.search(/\r?\n\r?\n/); const head = headers(sep < 0 ? raw : raw.slice(0, sep)); const body = sep < 0 ? '' : raw.slice(sep).replace(/^\r?\n\r?\n/, '');
  const ct = head.get('content-type') ?? 'text/plain'; const type = ct.split(';')[0].trim().toLowerCase();
  if (type.startsWith('multipart/') && depth < 6) { const bd = /boundary="?([^";]+)"?/i.exec(ct)?.[1]; if (!bd) return []; return body.split(`--${bd}`).slice(1).filter((p) => !p.startsWith('--')).flatMap((p) => parts(p.replace(/^\r?\n/, ''), depth + 1)); }
  const te = (head.get('content-transfer-encoding') ?? '').toLowerCase(); const bytes = te === 'base64' ? b64(body) : te === 'quoted-printable' ? qp(body) : Uint8Array.from(body, (c) => c.charCodeAt(0) & 0xff);
  const disp = head.get('content-disposition') ?? ''; const name = /filename\*?="?([^";]+)"?/i.exec(disp)?.[1] ?? /name="?([^";]+)"?/i.exec(ct)?.[1];
  if (/attachment/i.test(disp) || (name && !type.startsWith('text/'))) return [{ type, name: words(name ?? 'attachment'), size: bytes.length }];
  if (type === 'text/html') return [{ type, html: dec(bytes, charsetOf(ct)), size: bytes.length }];
  if (type.startsWith('text/')) return [{ type, text: dec(bytes, charsetOf(ct)), size: bytes.length }];
  return [{ type, name: name ? words(name) : type, size: bytes.length }];
}
function emailView(s: Src): Block[] {
  const raw = new TextDecoder('latin1').decode(s.bytes); const sep = raw.search(/\r?\n\r?\n/); const head = headers(sep < 0 ? raw : raw.slice(0, sep)); const ps = parts(raw);
  const text = ps.find((p) => p.text != null)?.text; const html = ps.find((p) => p.html != null)?.html; const files = ps.filter((p) => p.name);
  const rows = (['from', 'to', 'cc', 'date', 'subject'] as const).filter((k) => head.has(k)).map((k) => [k[0].toUpperCase() + k.slice(1), words(head.get(k)!)]);
  return [table(['Field', 'Value'], rows, { label: 'Email' }), ...(html ? [{ t: 'html', html, label: 'Message' } as Block] : []), ...(text ? [out(text.trim(), { label: html ? 'Plain-text version' : 'Message', rows: html ? 6 : 18 })] : []),
    ...(files.length ? [table(['Attachment', 'Type', 'Size'], files.map((f) => [f.name!, f.type, size(f.size)]), { label: 'Attachments' })] : []), ...(!text && !html ? [note('This email has no readable text part.', 'warn')] : [])];
}

// ---------- vCard / iCalendar ----------
function cardsView(s: Src): Block[] {
  const lines = unfold(decodeText(s.bytes)).split(/\r?\n/).filter(Boolean); const rows: string[][] = []; let n = 0; let what = '';
  const NAMES: Record<string, string> = { FN: 'Name', N: 'Name parts', TEL: 'Phone', EMAIL: 'Email', ADR: 'Address', ORG: 'Organization', TITLE: 'Job title', URL: 'Website', BDAY: 'Birthday', NOTE: 'Note', SUMMARY: 'Title', DTSTART: 'Starts', DTEND: 'Ends', LOCATION: 'Place', DESCRIPTION: 'Description', RRULE: 'Repeats', ORGANIZER: 'Organizer', ATTENDEE: 'Attendee', STATUS: 'Status', UID: 'ID' };
  const date = (v: string) => { const m = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})?(Z)?)?$/.exec(v); return m ? `${m[1]}-${m[2]}-${m[3]}${m[4] ? ` ${m[4]}:${m[5]}${m[7] ? ' UTC' : ''}` : ''}` : v; };
  for (const l of lines) {
    const i = l.indexOf(':'); if (i < 0) continue; const key = l.slice(0, i); const val = l.slice(i + 1).replace(/\\n/gi, '\n').replace(/\\([,;\\])/g, '$1'); const name = key.split(';')[0].toUpperCase();
    if (name === 'BEGIN' && /VCARD|VEVENT|VTODO/i.test(val)) { n++; what = /VCARD/i.test(val) ? 'Contact' : /VTODO/i.test(val) ? 'Task' : 'Event'; continue; }
    if (!n || !NAMES[name]) continue; const type = /TYPE=([^;:]+)/i.exec(key)?.[1]; rows.push([`${what} ${n}`, NAMES[name] + (type ? ` (${type.toLowerCase()})` : ''), /^DT/.test(name) ? date(val) : name === 'N' || name === 'ADR' ? val.split(';').filter(Boolean).join(', ') : val.replace(/^mailto:/i, '')]);
  }
  return rows.length ? [stats([['Items', n]]), table(['Item', 'Field', 'Value'], rows, { label: 'Details' }), out(decodeText(s.bytes), { label: 'Raw file', rows: 6, name: s.name })] : textView(s);
}

// ---------- office documents ----------
function blocksToDom(blocks: LBlock[], base: number): HTMLElement {
  const doc = h('div', { class: 'fv-doc prose' }); let list: HTMLElement | null = null;
  for (const b of blocks) {
    if (b.kind !== 'text' || !b.bullet) list = null;
    if (b.kind === 'break') { doc.append(h('hr', { class: 'fv-pagebreak' })); continue; }
    if (b.kind === 'rule') { doc.append(h('hr')); continue; }
    if (b.kind === 'image') { const u = blobUrl(b.bytes, b.mime); doc.append(h('p', { class: b.align === 'center' ? 'center' : '' }, h('img', { src: u, alt: '', style: `width:${Math.round(b.w * 1.333)}px`, class: 'fv-docimg' }))); continue; }
    if (b.kind === 'table') { const [head, ...rest] = b.rows; doc.append(h('div', { class: 'table-wrap' }, h('table', { class: 'out-table' }, b.header && head ? h('thead', null, h('tr', null, ...head.map((c) => h('th', null, c)))) : null, h('tbody', null, ...(b.header ? rest : b.rows).map((r) => h('tr', null, ...r.map((c) => h('td', null, c)))))))); continue; }
    const runs = b.runs.map((r) => { let el: HTMLElement | Text = document.createTextNode(r.text); if (r.style.bold) el = h('strong', null, el); if (r.style.italic) el = h('em', null, el); if (r.style.color && !/^#0{3,6}$/i.test(r.style.color)) el = h('span', { style: `color:${r.style.color}` }, el); return el; });
    const sizeOf = Math.max(...b.runs.map((r) => r.style.size)); const tag = sizeOf >= base * 1.7 ? 'h2' : sizeOf >= base * 1.25 ? 'h3' : 'p';
    if (b.bullet) { if (!list) { list = h('ul', { class: 'fv-list' }); doc.append(list); } list.append(h('li', { 'data-marker': b.bullet, style: b.indent ? `margin-left:${Math.max(0, b.indent - 18)}px` : '' }, h('span', { class: 'fv-marker' }, b.bullet), ...runs)); continue; }
    doc.append(h(tag, { class: [b.align === 'center' ? 'center' : '', b.quote ? 'fv-quote' : '', b.preserve ? 'mono fv-pre' : ''].filter(Boolean).join(' ') }, ...runs));
  }
  return doc;
}
async function docxView(s: Src): Promise<Block[]> {
  const r = await docxToBlocks(s.bytes, 11);
  return [{ t: 'node', el: blocksToDom(r.blocks, 11), label: r.title ? `Document: ${r.title}` : 'Document' }, stats([['Words', r.words.toLocaleString('en-US')], ['Pictures', r.images]]),
    ...(r.skipped ? [note(`${plural(r.skipped, 'picture')} in a format this viewer can’t draw (EMF, WMF or TIFF) ${r.skipped === 1 ? 'is' : 'are'} left out.`)] : []), note('Layout is simplified: text, headings, lists, tables and pictures are kept.')];
}
async function pptxView(s: Src, signal: AbortSignal): Promise<Block[]> {
  const deck = readPptx(s.bytes); const blocks: Block[] = [stats([['Slides', deck.slides.length]])];
  for (const [i, sl] of deck.slides.slice(0, 80).entries()) {
    if (signal.aborted) break; const c = await drawSlide(deck, sl, 1280); const blob = await new Promise<Blob>((r, j) => c.toBlob((b) => (b ? r(b) : j(new Error('Could not draw the slide'))), 'image/jpeg', 0.88)); c.width = 0;
    blocks.push({ t: 'image', blob, name: `${baseName(s.name)}-slide-${i + 1}.jpg`, label: `Slide ${i + 1}` });
    if (sl.notes) blocks.push(out(sl.notes, { label: `Speaker notes, slide ${i + 1}`, rows: 3 }));
  }
  if (deck.slides.length > 80) blocks.push(note(`Showing the first 80 of ${deck.slides.length} slides.`));
  blocks.push(note('Slides are redrawn on this device, so charts, SmartArt and effects are simplified.'));
  return blocks;
}
function xlsxView(s: Src): Block[] {
  const sheets = readXlsx(s.bytes); const blocks: Block[] = [stats([['Sheets', sheets.length], ['Hidden', sheets.filter((x) => x.hidden).length]])];
  for (const sh of sheets) {
    const rows = sh.rows.filter((r) => r.some((c) => c !== '')); if (!rows.length) { blocks.push(note(`Sheet “${sh.name}” is empty.`)); continue; }
    const cols = Math.max(...rows.map((r) => r.length)); const head = Array.from({ length: cols }, (_, i) => colName(i));
    blocks.push(table(['#', ...head], rows.slice(0, 1000).map((r, i) => [i + 1, ...Array.from({ length: cols }, (_, c) => r[c] ?? '')]), { label: `${sh.name}${sh.hidden ? ' (hidden)' : ''} · ${plural(rows.length, 'row')}`, name: `${sh.name}.csv` }));
    if (rows.length > 1000) blocks.push(note(`Sheet “${sh.name}”: showing the first 1,000 of ${rows.length.toLocaleString('en-US')} rows.`));
  }
  return blocks;
}
const colName = (i: number): string => (i < 26 ? String.fromCharCode(65 + i) : colName(Math.floor(i / 26) - 1) + String.fromCharCode(65 + (i % 26)));

async function odfView(s: Src): Promise<Block[]> {
  const { unzipSync, strFromU8 } = await import('fflate'); const z = unzipSync(s.bytes, { filter: (f) => f.name === 'content.xml' || f.name === 'meta.xml' }); if (!z['content.xml']) throw new Error('no content.xml');
  const doc = new DOMParser().parseFromString(strFromU8(z['content.xml']), 'application/xml'); const T = 'urn:oasis:names:tc:opendocument:xmlns:table:1.0', X = 'urn:oasis:names:tc:opendocument:xmlns:text:1.0';
  const text = (el: Element): string => { let t = ''; for (const n of el.childNodes) { if (n.nodeType === 3) t += n.textContent; else if (n.nodeType === 1) { const e = n as Element; if (e.localName === 's') t += ' '.repeat(Number(e.getAttributeNS(X, 'c') ?? 1)); else if (e.localName === 'tab') t += '\t'; else if (e.localName === 'line-break') t += '\n'; else if (e.localName !== 'note') t += text(e); } } return t; };
  const blocks: Block[] = [];
  const sheets = [...doc.getElementsByTagNameNS(T, 'table')];
  if (s.name.match(/\.ods$/i) || (sheets.length && !doc.getElementsByTagNameNS(X, 'p').length) || /spreadsheet/.test(detect(s.bytes).mime)) {
    for (const t of sheets) {
      const rows: string[][] = [];
      for (const r of t.getElementsByTagNameNS(T, 'table-row')) { const rr = Math.min(Number(r.getAttributeNS(T, 'number-rows-repeated') ?? 1), 50); const cells: string[] = []; for (const c of r.children) { if (c.localName !== 'table-cell' && c.localName !== 'covered-table-cell') continue; const rep = Math.min(Number(c.getAttributeNS(T, 'number-columns-repeated') ?? 1), 64); for (let k = 0; k < rep; k++) cells.push(text(c)); } while (cells.length && !cells[cells.length - 1]) cells.pop(); for (let k = 0; k < rr && rows.length < 1000; k++) rows.push(cells); }
      while (rows.length && !rows[rows.length - 1].length) rows.pop(); const cols = Math.max(0, ...rows.map((r) => r.length)); if (!cols) continue;
      blocks.push(table(Array.from({ length: cols }, (_, i) => colName(i)), rows.map((r) => Array.from({ length: cols }, (_, i) => r[i] ?? '')), { label: t.getAttributeNS(T, 'name') ?? 'Sheet' }));
    }
  } else {
    const lines: string[] = []; const walk = (el: Element) => { for (const c of el.children) { if (c.namespaceURI === X && (c.localName === 'p' || c.localName === 'h')) { const t = text(c).trim(); if (t) lines.push(c.localName === 'h' ? `\n${t}\n` : t); } else walk(c); } };
    const body = doc.getElementsByTagNameNS('*', 'body')[0]; if (body) walk(body);
    const t = lines.join('\n').replace(/\n{3,}/g, '\n\n').trim(); blocks.push(out(t, { label: 'Text', rows: 22, name: `${baseName(s.name)}.txt` }), textStats(t, 'OpenDocument'));
  }
  return blocks.length ? [...blocks, note('OpenDocument files are shown as plain text and tables.')] : [note('This OpenDocument file has no text.', 'warn')];
}

// ---------- e-books ----------
async function epubView(s: Src): Promise<Block[]> {
  const { unzipSync, strFromU8 } = await import('fflate'); const z = unzipSync(s.bytes);
  const read = (p: string) => z[p] ?? z[decodeURIComponent(p)]; const xml = (t: string, type: DOMParserSupportedType = 'application/xml') => new DOMParser().parseFromString(t, type);
  const opfPath = read('META-INF/container.xml') ? xml(strFromU8(read('META-INF/container.xml'))).querySelector('rootfile')?.getAttribute('full-path') : null; const opfB = opfPath ? read(opfPath) : null;
  if (!opfPath || !opfB) return [note('This EPUB has no table of contents, so its files are listed instead.', 'warn'), ...await archiveView(s)];
  if (read('META-INF/encryption.xml') && /EncryptedData/.test(strFromU8(read('META-INF/encryption.xml'))) && !/obfuscation/i.test(strFromU8(read('META-INF/encryption.xml')))) return [note('This e-book is DRM-protected, so it can only be read in the app it was bought for.', 'warn')];
  const opf = xml(strFromU8(opfB)); const dir = opfPath.includes('/') ? opfPath.slice(0, opfPath.lastIndexOf('/') + 1) : '';
  const items = new Map([...opf.querySelectorAll('manifest > item')].map((i) => [i.getAttribute('id'), { href: i.getAttribute('href') ?? '', type: i.getAttribute('media-type') ?? '' }]));
  const spine = [...opf.querySelectorAll('spine > itemref')].map((r) => items.get(r.getAttribute('idref'))?.href).filter(Boolean) as string[];
  const title = opf.getElementsByTagNameNS('*', 'title')[0]?.textContent?.trim() || baseName(s.name); const author = opf.getElementsByTagNameNS('*', 'creator')[0]?.textContent?.trim();
  const norm = (p: string) => { const out: string[] = []; for (const seg of p.split('/')) { if (seg === '..') out.pop(); else if (seg && seg !== '.') out.push(seg); } return out.join('/'); };
  const chapters = spine.map((href) => norm(dir + href.split('#')[0])).filter((p) => read(p));
  if (!chapters.length) return [note('This e-book has no readable chapters.', 'warn')];
  const pane = h('div', { class: 'fv-book prose', id: 'fv-book' }); const pick = h('select', { class: 'input fv-chapter', id: 'fv-chapter', 'aria-label': 'Chapter' }) as HTMLSelectElement;
  const show = (i: number) => {
    i = Math.max(0, Math.min(chapters.length - 1, i)); pick.value = String(i); const p = chapters[i]; const base = p.includes('/') ? p.slice(0, p.lastIndexOf('/') + 1) : '';
    let d = xml(strFromU8(read(p)), 'application/xhtml+xml'); if (d.querySelector('parsererror')) d = xml(strFromU8(read(p)), 'text/html');
    // Pictures inside the book become local blob: URLs; everything else from outside is dropped by the sanitizer.
    for (const img of [...d.querySelectorAll('img, image')]) { const src = img.getAttribute('src') ?? img.getAttribute('href') ?? img.getAttributeNS('http://www.w3.org/1999/xlink', 'href') ?? ''; const b = read(norm(base + src)); if (b) { const typ = /\.png$/i.test(src) ? 'image/png' : /\.gif$/i.test(src) ? 'image/gif' : /\.svg$/i.test(src) ? 'image/svg+xml' : /\.webp$/i.test(src) ? 'image/webp' : 'image/jpeg'; const e = d.createElement('img'); e.setAttribute('src', blobUrl(b, typ)); e.setAttribute('alt', img.getAttribute('alt') ?? ''); img.replaceWith(e); } }
    const body = d.body ?? d.getElementsByTagNameNS('*', 'body')[0]; pane.replaceChildren(sanitizeHtml(body ? body.innerHTML : '')); pane.dataset.chapter = String(i + 1); pane.scrollTop = 0;
  };
  chapters.forEach((p, i) => { const d = xml(strFromU8(read(p)), 'text/html'); const name = d.querySelector('h1, h2, h3, title')?.textContent?.trim().slice(0, 60) || `Chapter ${i + 1}`; pick.append(h('option', { value: String(i) }, `${i + 1}. ${name}`)); });
  pick.addEventListener('change', () => show(Number(pick.value)));
  const nav = h('div', { class: 'fv-booknav' }, h('button', { class: 'chip sm', type: 'button', id: 'fv-prev', onclick: () => show(Number(pick.value) - 1) }, '‹ Previous'), pick, h('button', { class: 'chip sm', type: 'button', id: 'fv-next', onclick: () => show(Number(pick.value) + 1) }, 'Next ›'));
  show(0);
  return [{ t: 'node', el: h('div', { class: 'fv-reader' }, nav, pane), label: author ? `${title} · ${author}` : title }, stats([['Chapters', chapters.length]])];
}

// ---------- archives ----------
async function archiveView(s: Src): Promise<Block[]> {
  let a: Archive;
  try { a = await readArchive(s.bytes, s.name); } catch (e: any) { return [note(`This archive couldn’t be opened: ${e.message ?? e}`, 'warn'), ...binaryView(s)]; }
  const files = a.entries.filter((e) => !e.dir).sort((x, y) => x.path.localeCompare(y.path, undefined, { numeric: true }));
  if (a.kind === 'gz' && files.length === 1 && s.depth < MAX_DEPTH) { const e = files[0]; const inner = await e.data(); return [note(`This is a compressed file. Showing what’s inside: ${e.path} (${size(inner.length)}).`), ...await present({ name: e.path, bytes: inner, depth: s.depth + 1 }, 'auto', new AbortController().signal)]; }
  if (!files.length) return [note('This archive is empty.', 'warn')];
  const pane = h('div', { class: 'fv-inner', id: `fv-inner-${s.depth}`, 'aria-live': 'polite' }, h('p', { class: 'muted small' }, 'Tap a file to open it here.'));
  const open = async (e: Entry, btn: HTMLElement) => {
    btn.parentElement?.parentElement?.querySelectorAll('.arch-item.on').forEach((x) => x.classList.remove('on')); btn.classList.add('on');
    pane.replaceChildren(h('p', { class: 'muted small' }, `Opening ${e.path}…`));
    try {
      if (e.encrypted) throw new Error('This file is password-protected inside the archive.');
      const bytes = await e.data(); const { renderBlock } = await import('../../screens/live');
      const blocks = s.depth + 1 >= MAX_DEPTH ? binaryView({ name: e.path, bytes, depth: s.depth + 1 }) : await present({ name: e.path.split('/').pop() || e.path, bytes, depth: s.depth + 1 }, 'auto', new AbortController().signal);
      pane.replaceChildren(h('p', { class: 'small fv-inner-head' }, h('strong', null, e.path)), ...blocks.map((b) => renderBlock(b, 'Open Any File')));
    } catch (err: any) { const p = h('p', { class: 'note warn' }); p.textContent = String(err?.message ?? err); pane.replaceChildren(p); }
  };
  const list = h('ul', { class: 'arch-list', role: 'list' }, ...files.slice(0, 3000).map((e) => {
    const btn = h('button', { class: 'arch-item', type: 'button', 'data-path': e.path }, h('span', { class: 'arch-name' }, e.path), h('span', { class: 'mono small muted' }, [size(e.size), e.encrypted ? 'locked' : ''].filter(Boolean).join(' · ')));
    btn.addEventListener('click', () => open(e, btn)); return h('li', null, btn);
  }));
  const total = files.reduce((t, e) => t + e.size, 0);
  return [stats([['Files', files.length.toLocaleString('en-US')], ['Unpacked size', size(total)], ['Format', a.kind.toUpperCase()]]), { t: 'node', el: h('div', { class: 'arch-browser fv-arch' }, list, pane), label: 'Files inside' },
    ...(files.length > 3000 ? [note(`Showing the first 3,000 of ${files.length.toLocaleString('en-US')} files.`)] : []), ...a.notes.map((n) => note(n, 'warn'))];
}

// ---------- fonts ----------
/** Full name, family and version from an sfnt (TTF / OTF) "name" table. */
export function fontNames(b: Uint8Array): Record<string, string> {
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength); const out: Record<string, string> = {};
  try {
    const n = dv.getUint16(4); let off = -1; for (let i = 0; i < n; i++) { const r = 12 + i * 16; if (String.fromCharCode(b[r], b[r + 1], b[r + 2], b[r + 3]) === 'name') { off = dv.getUint32(r + 8); break; } }
    if (off < 0) return out; const count = dv.getUint16(off + 2), strings = off + dv.getUint16(off + 4); const ids: Record<number, string> = { 1: 'Family', 2: 'Style', 4: 'Full name', 5: 'Version', 0: 'Copyright', 8: 'Maker', 13: 'License' };
    for (let i = 0; i < count; i++) {
      const r = off + 6 + i * 12; const plat = dv.getUint16(r), id = dv.getUint16(r + 6), len = dv.getUint16(r + 8), o = dv.getUint16(r + 10); const key = ids[id]; if (!key || out[key]) continue;
      const raw = b.subarray(strings + o, strings + o + len); out[key] = plat === 1 ? new TextDecoder('latin1').decode(raw) : new TextDecoder('utf-16be').decode(raw);
    }
  } catch { /* not an sfnt */ }
  return out;
}
let fontN = 0;
async function fontView(s: Src, k: Kind): Promise<Block[]> {
  const family = `fv-font-${++fontN}`; const face = new FontFace(family, s.bytes.slice().buffer as ArrayBuffer);
  try { await face.load(); document.fonts.add(face); } catch { return [note(`This ${k.name} couldn’t be loaded for a preview.`, 'warn'), ...binaryView(s)]; }
  const names = /woff/.test(k.mime) ? {} : fontNames(s.bytes); const st = `font-family:"${family}"`;
  const el = h('div', { class: 'fv-font', style: st }, ...[48, 32, 20, 14].map((px) => h('p', { style: `font-size:${px}px` }, 'The quick brown fox jumps over the lazy dog')),
    h('p', { class: 'fv-glyphs', style: 'font-size:22px' }, 'ABCDEFGHIJKLMNOPQRSTUVWXYZ abcdefghijklmnopqrstuvwxyz 0123456789 !?&@€£$%()[]{}'));
  return [{ t: 'node', el, label: names['Full name'] ?? baseName(s.name) }, table(['Property', 'Value'], [['Format', k.name], ...Object.entries(names).map(([a, b]) => [a, b.slice(0, 300)])], { label: 'Font details' })];
}

// ---------- databases and unknown binary ----------
function sqliteView(s: Src): Block[] {
  const b = s.bytes; const dv = new DataView(b.buffer, b.byteOffset, b.byteLength); const page = dv.getUint16(16) === 1 ? 65536 : dv.getUint16(16); const enc = ['', 'UTF-8', 'UTF-16 LE', 'UTF-16 BE'][dv.getUint32(56)] ?? '?';
  const txt = new TextDecoder('latin1').decode(b.subarray(0, Math.min(b.length, 8 * 1048576))); const schema = [...txt.matchAll(/CREATE (TABLE|VIEW|INDEX|TRIGGER) (?:IF NOT EXISTS )?["'`[]?([\w$]+)["'`\]]?([^\0]{0,400}?)\)(?=[\0-\x1f]|$)/g)].slice(0, 200);
  return [stats([['Pages', Math.round(b.length / page).toLocaleString('en-US')], ['Page size', size(page)], ['Text encoding', enc], ['Objects found', schema.length]]),
    ...(schema.length ? [table(['Kind', 'Name', 'Definition'], schema.map((m) => [m[1].toLowerCase(), m[2], `${m[0].slice(0, 300)}`]), { label: 'Tables and indexes' })] : []), note('SQLite databases are shown as their structure. Use a database app to browse the rows.'), ...binaryView(s, false)];
}
export function readableStrings(b: Uint8Array, min = 5, max = 400): string[] {
  const out: string[] = []; let cur = '';
  for (let i = 0; i < b.length && out.length < max; i++) { const c = b[i]; if (c >= 32 && c < 127) cur += String.fromCharCode(c); else { if (cur.length >= min) out.push(cur); cur = ''; } }
  if (cur.length >= min && out.length < max) out.push(cur); return out;
}
function binaryView(s: Src, withStats = true): Block[] {
  const e = entropy(s.bytes.subarray(0, 1048576)); const strs = readableStrings(s.bytes.subarray(0, 4 * 1048576));
  return [...(withStats ? [stats([['Randomness', `${e.toFixed(2)} bits/byte`], ['Readable strings', strs.length >= 400 ? '400+' : strs.length]])] : []),
    out(hexLines(s.bytes.subarray(0, 4096), 0, 16).join('\n'), { label: `First ${size(Math.min(4096, s.bytes.length))} as hex`, mono: true, wrap: false, rows: 14, name: `${baseName(s.name)}.hex.txt` }),
    ...(strs.length ? [out(strs.join('\n'), { label: 'Readable text inside', rows: 10, mono: true, name: `${baseName(s.name)}-strings.txt` })] : []),
    ...(withStats && e > 7.9 ? [note('The bytes look random: the file is probably compressed or encrypted.')] : [])];
}

// ---------- dispatch ----------
async function render(view: View, s: Src, k: Kind, signal: AbortSignal): Promise<Block[]> {
  switch (view) {
    case 'pdf': return pdfView(s);
    case 'image': return imageView(s, k);
    case 'media': return mediaView(s, k);
    case 'text': return textView(s);
    case 'code': return codeView(s);
    case 'json': return jsonView(s);
    case 'table': return tableView(s);
    case 'markdown': return markdownView(s);
    case 'html': return htmlView(s);
    case 'rtf': return rtfView(s);
    case 'email': return emailView(s);
    case 'cards': return cardsView(s);
    case 'docx': return docxView(s);
    case 'pptx': return pptxView(s, signal);
    case 'xlsx': return xlsxView(s);
    case 'odf': return odfView(s);
    case 'epub': return epubView(s);
    case 'archive': return archiveView(s);
    case 'font': return fontView(s, k);
    case 'sqlite': return sqliteView(s);
    default: return binaryView(s);
  }
}
const FORCE: Record<string, View> = { text: 'text', code: 'code', hex: 'binary', table: 'table', image: 'image', media: 'media', archive: 'archive', html: 'html' };

async function present(s: Src, as: string, signal: AbortSignal): Promise<Block[]> {
  const k = detect(s.bytes); const auto = choose(k, s.name, s.bytes); const view = FORCE[as] ?? auto;
  try { return await render(view, s, k, signal); }
  catch (e: any) {
    if (view === 'binary') throw e;
    return [note(`It looks like ${k.name}, but it couldn’t be shown that way (${String(e?.message ?? e).slice(0, 140)}). Showing what it contains instead.`, 'warn'), ...(looksText(s.bytes) ? textView(s) : binaryView(s))];
  }
}

const openAny = fileTool('file', {
  id: 'open-any-file', name: 'Open Any File', icon: I.eye, group: 'View', accept: 'any', label: 'Any file',
  desc: 'Open and read any file on your device — documents, pictures, music, video, code, spreadsheets, e-books, emails, archives and more — whatever its name or extension',
  keywords: 'open any file viewer reader unknown file extension what is this file preview read document image video audio zip epub docx xlsx pptx json csv code email eml font universal',
  note: 'The real type is worked out from the file’s contents, so files with a wrong or missing extension still open. Nothing leaves your device, and nothing in the file is run.',
  fields: [fSel('as', 'Show as', [['auto', 'Automatic (recommended)'], ['text', 'Text'], ['code', 'Code with colours'], ['table', 'Table (CSV)'], ['html', 'Web page'], ['image', 'Picture'], ['media', 'Audio / video'], ['archive', 'Archive'], ['hex', 'Raw bytes (hex)']], 'auto')],
  fn: async (ctx) => {
    while (urls.length) URL.revokeObjectURL(urls.pop()!);
    const f = ctx.files[0]; const bytes = await f.bytes(); const k = detect(bytes); const auto = choose(k, f.name, bytes); const view = FORCE[String(ctx.opts.as)] ?? auto;
    const ext = extOf(f.name); const mismatch = ext && k.group !== 'Other' && k.ext.length && !k.ext.includes(ext) && !(k.group === 'Document' && k.mime.startsWith('text/'));
    const head: Block[] = [stats([['Type', k.name], ['Size', size(f.size)], ['Name says', ext ? `.${ext}` : 'no extension'], ['Shown as', LABEL[view]]])];
    if (mismatch) head.push(note(`The name ends in .${ext}, but this is really ${/^[AEIOU]/i.test(k.name) ? 'an' : 'a'} ${k.name}. It’s shown as what it really is.`, 'warn'));
    else if (!ext && k.group !== 'Other') head.push(note(`This file has no extension. From its contents it’s ${/^[AEIOU]/i.test(k.name) ? 'an' : 'a'} ${k.name}.`, 'ok'));
    if (!f.size) return [...head, note('This file is empty.', 'warn')];
    return [...head, ...await present({ name: f.name, bytes, depth: 0 }, String(ctx.opts.as), ctx.signal)];
  } });

export const OPEN_TOOLS: LiveTool[] = [openAny];
