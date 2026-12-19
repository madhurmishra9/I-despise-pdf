// Readers for Word (.docx), Excel (.xlsx), PowerPoint (.pptx) and HTML that turn them into the
// typesetter's blocks (or, for slides, into drawings on a canvas). Everything is parsed locally
// with DOMParser — no scripts in the documents run, and nothing is fetched.
import { strFromU8, unzipSync } from 'fflate';
import type { Block, Family, Run, Style } from './layout';

export class OfficeError extends Error {}

// ---------- shared ----------
type Zip = Record<string, Uint8Array>;
export function openZip(bytes: Uint8Array, what: string): Zip {
  if (bytes[0] !== 0x50 || bytes[1] !== 0x4b) throw new OfficeError(`This isn’t a ${what} file (it isn’t a ZIP package). Old .doc / .xls / .ppt files need to be saved in the newer format first.`);
  try { return unzipSync(bytes, { filter: (f) => f.originalSize < 200 * 1048576 }); } catch { throw new OfficeError(`This ${what} file is damaged and can’t be opened`); }
}
const xml = (z: Zip, path: string): Document | null => { const b = z[path]; if (!b) return null; const d = new DOMParser().parseFromString(strFromU8(b), 'application/xml'); return d.getElementsByTagName('parsererror').length ? null : d; };
const kids = (el: Element | null | undefined, name: string) => (el ? [...el.children].filter((c) => c.localName === name) : []);
const kid = (el: Element | null | undefined, name: string) => (el ? [...el.children].find((c) => c.localName === name) ?? null : null);
const deep = (el: Element | Document | null | undefined, name: string) => (el ? [...el.getElementsByTagNameNS('*', name)] : []);
const at = (el: Element | null | undefined, name: string) => { if (!el) return null; for (const a of el.attributes) if (a.localName === name) return a.value; return null; };
/** The relationship id (r:id), not a plain id attribute that shares its local name. */
const rid = (el: Element | null | undefined) => { if (!el) return null; for (const a of el.attributes) if (a.localName === 'id' && a.namespaceURI && /relationships$/.test(a.namespaceURI)) return a.value; return null; };
/** Relationship id → target path, resolved against the part's folder. */
function rels(z: Zip, part: string): Map<string, string> {
  const dir = part.slice(0, part.lastIndexOf('/') + 1); const relPath = `${dir}_rels/${part.slice(dir.length)}.rels`; const d = xml(z, relPath); const m = new Map<string, string>();
  for (const r of deep(d, 'Relationship')) { const t = r.getAttribute('Target') ?? ''; if (r.getAttribute('TargetMode') === 'External') continue; m.set(r.getAttribute('Id') ?? '', resolve(dir, t)); }
  return m;
}
function resolve(dir: string, target: string) {
  const parts = (target.startsWith('/') ? target.slice(1) : dir + target).split('/'); const out: string[] = [];
  for (const p of parts) { if (p === '..') out.pop(); else if (p && p !== '.') out.push(p); }
  return out.join('/');
}
const EMU_PT = 12700;
const familyOf = (font: string | null): Family => (!font ? 'sans' : /courier|consolas|mono|menlo|code/i.test(font) ? 'mono' : /times|georgia|cambria|garamond|serif|book|palatino|minion/i.test(font) ? 'serif' : 'sans');

/** Pictures in documents may be GIF, BMP or WebP: give the typesetter PNG or JPEG. */
export async function pictureFor(bytes: Uint8Array, name: string): Promise<{ bytes: Uint8Array; mime: 'image/png' | 'image/jpeg'; w: number; h: number } | null> {
  const ext = name.split('.').pop()!.toLowerCase(); if (['emf', 'wmf', 'svg', 'tif', 'tiff'].includes(ext)) return null;
  try {
    const mime = ext === 'png' ? 'image/png' : ext === 'jpg' || ext === 'jpeg' ? 'image/jpeg' : `image/${ext}`;
    const bm = await createImageBitmap(new Blob([bytes as Uint8Array<ArrayBuffer>], { type: mime })); const w = bm.width, h = bm.height;
    if (mime === 'image/png' || mime === 'image/jpeg') { bm.close(); return { bytes, mime, w, h }; }
    const c = document.createElement('canvas'); c.width = w; c.height = h; c.getContext('2d')!.drawImage(bm, 0, 0); bm.close();
    const b = await new Promise<Blob>((r) => c.toBlob((x) => r(x!), 'image/png')); return { bytes: new Uint8Array(await b.arrayBuffer()), mime: 'image/png', w, h };
  } catch { return null; }
}

// ---------- Word ----------
export interface DocxResult { blocks: Block[]; text: string; title?: string; images: number; skipped: number; words: number }
export async function docxToBlocks(bytes: Uint8Array, base = 11): Promise<DocxResult> {
  const z = openZip(bytes, 'Word'); const doc = xml(z, 'word/document.xml'); if (!doc) throw new OfficeError('This isn’t a Word document (no word/document.xml inside)');
  const rel = rels(z, 'word/document.xml');
  // Styles: id → name, base size, font, and which are headings.
  const styles = new Map<string, { name: string; size?: number; bold?: boolean; italic?: boolean; font?: string; based?: string; level?: number; numId?: string; ilvl?: number }>(); const sd = xml(z, 'word/styles.xml');
  let defSize = base, defFont: string | null = null;
  const dd = deep(sd, 'rPrDefault')[0]; if (dd) { const sz = at(deep(dd, 'sz')[0], 'val'); if (sz) defSize = Number(sz) / 2; defFont = at(deep(dd, 'rFonts')[0], 'ascii'); }
  for (const s of deep(sd, 'style')) {
    const id = at(s, 'styleId') ?? ''; const rpr = kid(s, 'rPr'); const ppr = kid(s, 'pPr'); const name = at(kid(s, 'name'), 'val') ?? id;
    const lvl = at(kid(ppr, 'outlineLvl'), 'val'); const hm = name.match(/^heading (\d)$/i);
    styles.set(id, { name, size: kid(rpr, 'sz') ? Number(at(kid(rpr, 'sz'), 'val')) / 2 : undefined, bold: !!kid(rpr, 'b') && at(kid(rpr, 'b'), 'val') !== '0', italic: !!kid(rpr, 'i') && at(kid(rpr, 'i'), 'val') !== '0', font: at(kid(rpr, 'rFonts'), 'ascii') ?? undefined, based: at(kid(s, 'basedOn'), 'val') ?? undefined, level: hm ? Number(hm[1]) : /^title$/i.test(name) ? 0 : lvl != null ? Number(lvl) + 1 : undefined , numId: at(deep(ppr, 'numId')[0], 'val') ?? undefined, ilvl: at(deep(ppr, 'ilvl')[0], 'val') != null ? Number(at(deep(ppr, 'ilvl')[0], 'val')) : undefined });
  }
  const style = (id: string | null) => { let s = id ? styles.get(id) : undefined; const out: { name: string; size?: number; bold?: boolean; italic?: boolean; font?: string; level?: number; numId?: string; ilvl?: number } = { name: s?.name ?? '' }; let guard = 0; while (s && guard++ < 10) { out.size ??= s.size; out.bold ||= s.bold; out.italic ||= s.italic; out.font ??= s.font; out.level ??= s.level; out.numId ??= s.numId; out.ilvl ??= s.ilvl; s = s.based ? styles.get(s.based) : undefined; } return out; };
  // Numbering: numId → level → bullet or number format.
  const nd = xml(z, 'word/numbering.xml'); const abstract = new Map<string, Map<number, string>>(); const nums = new Map<string, string>();
  for (const a of deep(nd, 'abstractNum')) { const m = new Map<number, string>(); for (const l of kids(a, 'lvl')) m.set(Number(at(l, 'ilvl')), at(kid(l, 'numFmt'), 'val') ?? 'bullet'); abstract.set(at(a, 'abstractNumId') ?? '', m); }
  for (const n of deep(nd, 'num')) nums.set(at(n, 'numId') ?? '', at(kid(n, 'abstractNumId'), 'val') ?? '');
  const counters = new Map<string, number[]>();
  const marker = (numId: string, lvl: number) => {
    const fmt = abstract.get(nums.get(numId) ?? '')?.get(lvl) ?? 'bullet'; const c = counters.get(numId) ?? []; c[lvl] = (c[lvl] ?? 0) + 1; c.length = lvl + 1; counters.set(numId, c); const n = c[lvl];
    return fmt === 'bullet' ? ['•', '–', '·'][lvl % 3] : fmt === 'lowerLetter' ? `${String.fromCharCode(96 + ((n - 1) % 26) + 1)}.` : fmt === 'upperLetter' ? `${String.fromCharCode(64 + ((n - 1) % 26) + 1)}.` : fmt === 'lowerRoman' ? `${roman(n).toLowerCase()}.` : fmt === 'upperRoman' ? `${roman(n)}.` : fmt === 'none' ? '' : `${n}.`;
  };
  const blocks: Block[] = []; let text = ''; let images = 0, skipped = 0; let title: string | undefined;
  const headSize = (lvl: number) => [26, 20, 16, 14, 12, 11, 11][Math.min(6, lvl)] * (defSize / 11);
  async function para(p: Element, inCell = false): Promise<Block[]> {
    const ppr = kid(p, 'pPr'); const st = style(at(kid(ppr, 'pStyle'), 'val')); const out: Block[] = [];
    const lvl = st.level; const isHead = lvl != null && lvl <= 6; const size = isHead ? headSize(lvl!) : st.size ?? defSize; const fam = familyOf(st.font ?? defFont);
    const runs: Run[] = []; const pics: Block[] = [];
    const visit = async (el: Element) => {
      for (const c of el.children) {
        const n = c.localName;
        if (n === 'r') {
          const rpr = kid(c, 'rPr'); const on = (k: string) => { const e = kid(rpr, k); return e ? at(e, 'val') !== '0' && at(e, 'val') !== 'false' : undefined; };
          const sz = kid(rpr, 'sz') ? Number(at(kid(rpr, 'sz'), 'val')) / 2 : size; const col = at(kid(rpr, 'color'), 'val');
          const s: Style = { fam: familyOf(at(kid(rpr, 'rFonts'), 'ascii') ?? st.font ?? defFont) ?? fam, size: isHead ? size : sz, bold: on('b') ?? (st.bold || isHead), italic: on('i') ?? st.italic, color: col && /^[0-9a-f]{6}$/i.test(col) && col !== '000000' ? `#${col}` : undefined };
          for (const t of c.children) {
            if (t.localName === 't') runs.push({ text: t.textContent ?? '', style: s });
            else if (t.localName === 'tab') runs.push({ text: '    ', style: s });
            else if (t.localName === 'br') { if (at(t, 'type') === 'page') { if (runs.length) out.push(textBlock()); out.push({ kind: 'break' }); runs.length = 0; } else runs.push({ text: '\n', style: s }); }
            else if (t.localName === 'drawing' || t.localName === 'pict') {
              const blip = deep(t, 'blip')[0] ?? deep(t, 'imagedata')[0]; const id = at(blip, 'embed') ?? rid(blip); const path = id ? rel.get(id) : undefined; const ext = deep(t, 'extent')[0];
              const pic = path && z[path] ? await pictureFor(z[path], path) : null;
              if (pic) { const w = ext ? Number(at(ext, 'cx')) / EMU_PT : pic.w * 0.75, h = ext ? Number(at(ext, 'cy')) / EMU_PT : pic.h * 0.75; pics.push({ kind: 'image', bytes: pic.bytes, mime: pic.mime, w, h, align: at(kid(ppr, 'jc'), 'val') === 'center' ? 'center' : undefined }); images++; } else skipped++;
            }
          }
        } else if (n === 'hyperlink' || n === 'smartTag' || n === 'ins' || n === 'sdt' || n === 'sdtContent' || n === 'fldSimple') await visit(c);
      }
    };
    const textBlock = (): Block => {
      const num = kid(ppr, 'numPr'); let bullet: string | undefined, indent = 0;
      const numId = at(kid(num, 'numId'), 'val') ?? st.numId; if (numId && !inCell) { const l = Number(at(kid(num, 'ilvl'), 'val') ?? st.ilvl ?? 0); if (numId !== '0') { bullet = marker(numId, l); indent = 18 * (l + 1); } }
      const merged = runs.flatMap((r) => r.text.split(/(\n)/).map((t) => ({ text: t, style: r.style })));
      return { kind: 'text', runs: merged.length ? merged : [{ text: ' ', style: { fam, size } }], bullet, indent, before: isHead ? size * 0.6 : 0, after: isHead ? size * 0.25 : size * 0.45, align: at(kid(ppr, 'jc'), 'val') === 'center' ? 'center' : undefined, quote: /quote/i.test(st.name) || undefined, preserve: merged.some((r) => r.text === '\n') || undefined };
    };
    await visit(p);
    const plain = runs.map((r) => r.text).join(''); text += plain + '\n';
    if (lvl === 0 && !title && plain.trim()) title = plain.trim();
    if (plain.trim() || (!pics.length && !inCell)) out.push(textBlock());
    return [...out, ...pics];
  }
  async function cellText(tc: Element) { const parts: string[] = []; for (const p of kids(tc, 'p')) { const t = deep(p, 't').map((x) => x.textContent).join(''); if (t) parts.push(t); } for (const t of kids(tc, 'tbl')) parts.push(deep(t, 't').map((x) => x.textContent).join(' ')); return parts.join('\n'); }
  const body = deep(doc, 'body')[0];
  for (const el of body?.children ?? []) {
    if (el.localName === 'p') blocks.push(...(await para(el)));
    else if (el.localName === 'tbl') {
      const rows: string[][] = []; let header = false;
      for (const [i, tr] of kids(el, 'tr').entries()) { if (i === 0 && kid(kid(tr, 'trPr'), 'tblHeader')) header = true; const r: string[] = []; for (const tc of kids(tr, 'tc')) { const t = await cellText(tc); r.push(t); const span = Number(at(kid(kid(tc, 'tcPr'), 'gridSpan'), 'val') ?? 1); for (let k = 1; k < span; k++) r.push(''); } rows.push(r); text += r.join(' ') + '\n'; }
      if (!header && rows.length > 1) { const first = kids(el, 'tr')[0]; header = deep(first, 'r').length > 0 && deep(first, 'r').every((r) => !!kid(kid(r, 'rPr'), 'b')); }
      if (rows.length) blocks.push({ kind: 'table', rows, header, style: { fam: familyOf(defFont), size: Math.max(7, defSize - 1) } });
    } else if (el.localName === 'sdt') { for (const p of deep(el, 'p')) blocks.push(...(await para(p))); }
  }
  // Drop trailing empty paragraphs so there's no blank last page.
  while (blocks.length && blocks[blocks.length - 1].kind === 'text' && !(blocks[blocks.length - 1] as any).runs.some((r: Run) => r.text.trim())) blocks.pop();
  return { blocks, text, title, images, skipped, words: (text.match(/\S+/g) ?? []).length };
}
function roman(n: number) { const v: [number, string][] = [[1000, 'M'], [900, 'CM'], [500, 'D'], [400, 'CD'], [100, 'C'], [90, 'XC'], [50, 'L'], [40, 'XL'], [10, 'X'], [9, 'IX'], [5, 'V'], [4, 'IV'], [1, 'I']]; let s = ''; for (const [k, r] of v) while (n >= k) { s += r; n -= k; } return s; }

// ---------- Excel ----------
export interface Sheet { name: string; rows: string[][]; hidden: boolean }
const DATE_IDS = new Set([14, 15, 16, 17, 18, 19, 20, 21, 22, 45, 46, 47]);
export function readXlsx(bytes: Uint8Array): Sheet[] {
  const z = openZip(bytes, 'Excel'); const wb = xml(z, 'xl/workbook.xml'); if (!wb) throw new OfficeError('This isn’t an Excel workbook (no xl/workbook.xml inside)');
  const rel = rels(z, 'xl/workbook.xml'); const date1904 = at(deep(wb, 'workbookPr')[0], 'date1904') === '1';
  const shared = deep(xml(z, 'xl/sharedStrings.xml'), 'si').map((si) => deep(si, 't').filter((t) => t.parentElement?.localName !== 'rPh').map((t) => t.textContent).join(''));
  const st = xml(z, 'xl/styles.xml'); const custom = new Map<number, string>(); for (const f of deep(st, 'numFmt')) custom.set(Number(at(f, 'numFmtId')), at(f, 'formatCode') ?? '');
  const xfs = kids(deep(st, 'cellXfs')[0], 'xf').map((x) => Number(at(x, 'numFmtId') ?? 0));
  const kindOf = (s: number): 'date' | 'time' | 'pct' | 'num' => { const id = xfs[s] ?? 0; const code = custom.get(id) ?? ''; if (id === 9 || id === 10 || /%/.test(code)) return 'pct'; if ([18, 19, 20, 21, 45, 46, 47].includes(id) || (/[hs]/i.test(code.replace(/"[^"]*"/g, '')) && !/[dy]/i.test(code.replace(/"[^"]*"/g, '')))) return 'time'; if (DATE_IDS.has(id) || /[dy]/i.test(code.replace(/"[^"]*"|\[[^\]]*\]/g, ''))) return 'date'; return 'num'; };
  const fmtNum = (v: string, s: number) => {
    const x = Number(v); if (!Number.isFinite(x)) return v; const k = kindOf(s);
    if (k === 'date' || k === 'time') { const ms = Math.round((x - (date1904 ? -1462 : 0) - 25569) * 86400000); const d = new Date(ms); if (Number.isNaN(d.getTime())) return v; const iso = d.toISOString(); return k === 'time' ? iso.slice(11, 19) : x % 1 ? `${iso.slice(0, 10)} ${iso.slice(11, 16)}` : iso.slice(0, 10); }
    if (k === 'pct') return `${+(x * 100).toPrecision(12)}%`;
    return String(+x.toPrecision(15));
  };
  const col = (ref: string) => { let n = 0; for (const ch of ref.replace(/\d+$/, '')) n = n * 26 + (ch.charCodeAt(0) - 64); return n - 1; };
  return deep(wb, 'sheet').map((sh) => {
    const path = rel.get(rid(sh) ?? '') ?? ''; const d = xml(z, path); const rows: string[][] = [];
    for (const r of deep(d, 'row')) {
      const ri = Number(at(r, 'r') ?? rows.length + 1) - 1; const row: string[] = [];
      for (const c of kids(r, 'c')) {
        const t = at(c, 't'); const v = kid(c, 'v')?.textContent ?? ''; const s = Number(at(c, 's') ?? 0); const ci = at(c, 'r') ? col(at(c, 'r')!) : row.length;
        const val = t === 's' ? shared[Number(v)] ?? '' : t === 'inlineStr' ? deep(c, 't').map((x) => x.textContent).join('') : t === 'b' ? (v === '1' ? 'TRUE' : 'FALSE') : t === 'str' || t === 'e' ? v : v === '' ? '' : fmtNum(v, s);
        while (row.length < ci) row.push(''); row[ci] = val;
      }
      while (rows.length < ri) rows.push([]); rows[ri] = row;
    }
    // Trim empty trailing rows and columns.
    while (rows.length && rows[rows.length - 1].every((x) => !x)) rows.pop();
    const width = Math.max(0, ...rows.map((r) => { let n = r.length; while (n && !r[n - 1]) n--; return n; }));
    return { name: at(sh, 'name') ?? 'Sheet', hidden: !!at(sh, 'state') && at(sh, 'state') !== 'visible', rows: rows.map((r) => Array.from({ length: width }, (_, i) => r[i] ?? '')) };
  });
}

// ---------- PowerPoint ----------
interface Box { x: number; y: number; w: number; h: number }
interface TextPara { runs: { text: string; size?: number; bold?: boolean; italic?: boolean; color?: string }[]; align: string; level: number; bullet: boolean }
export type SlideItem =
  | { t: 'shape'; box: Box; fill?: string; line?: string; round?: boolean; ellipse?: boolean; paras: TextPara[]; anchor: string; kind: string; scale: number; insets: [number, number, number, number] }
  | { t: 'pic'; box: Box; path: string }
  | { t: 'table'; box: Box; rows: string[][] };
export interface Slide { items: SlideItem[]; bg: string; notes: string }
export interface Deck { w: number; h: number; slides: Slide[]; zip: Zip }
const clr = (el: Element | null): string | undefined => { const s = deep(el, 'srgbClr')[0]; if (s) return `#${at(s, 'val')}`; const sc = deep(el, 'schemeClr')[0]; if (sc) { const v = at(sc, 'val'); return v === 'bg1' || v === 'lt1' ? '#ffffff' : v === 'tx1' || v === 'dk1' ? '#000000' : v === 'accent1' ? '#4472c4' : v === 'accent2' ? '#ed7d31' : v === 'tx2' || v === 'dk2' ? '#44546a' : undefined; } return undefined; };
export function readPptx(bytes: Uint8Array): Deck {
  const z = openZip(bytes, 'PowerPoint'); const pres = xml(z, 'ppt/presentation.xml'); if (!pres) throw new OfficeError('This isn’t a PowerPoint presentation (no ppt/presentation.xml inside)');
  const sz = deep(pres, 'sldSz')[0]; const W = Number(at(sz, 'cx') ?? 12192000), H = Number(at(sz, 'cy') ?? 6858000); const prel = rels(z, 'ppt/presentation.xml');
  const xfrm = (sp: Element): Box | null => { const x = deep(sp, 'xfrm')[0]; const off = kid(x, 'off'), ext = kid(x, 'ext'); return off && ext ? { x: Number(at(off, 'x')), y: Number(at(off, 'y')), w: Number(at(ext, 'cx')), h: Number(at(ext, 'cy')) } : null; };
  const phKey = (sp: Element) => { const ph = deep(sp, 'ph')[0]; if (!ph) return null; return { type: at(ph, 'type') ?? 'body', idx: at(ph, 'idx') }; };
  const placeholders = (part: string | undefined) => { const m: { type: string; idx: string | null; box: Box | null; size?: number }[] = []; if (!part) return m; const d = xml(z, part); for (const sp of deep(d, 'sp')) { const k = phKey(sp); if (k) { const lvl1 = deep(sp, 'lvl1pPr')[0]; const s = at(deep(lvl1, 'defRPr')[0], 'sz'); m.push({ ...k, box: xfrm(sp), size: s ? Number(s) / 100 : undefined }); } } return m; };
  const find = (list: ReturnType<typeof placeholders>, k: { type: string; idx: string | null }) => list.find((p) => p.idx != null && p.idx === k.idx && p.box) ?? list.find((p) => p.type === k.type && p.box) ?? list.find((p) => (k.type === 'ctrTitle' && p.type === 'title') || (k.type === 'subTitle' && p.type === 'body')) ?? null;
  const slides: Slide[] = [];
  for (const id of deep(pres, 'sldId')) {
    const part = prel.get(rid(id) ?? ''); if (!part || !z[part]) continue; const d = xml(z, part); const srel = rels(z, part);
    const layoutPart = [...srel.values()].find((p) => /slideLayouts\//.test(p)); const lrel = layoutPart ? rels(z, layoutPart) : new Map(); const masterPart = [...lrel.values()].find((p: string) => /slideMasters\//.test(p));
    const lph = placeholders(layoutPart), mph = placeholders(masterPart); const items: SlideItem[] = [];
    const bgOf = (doc: Document | null) => clr(deep(doc, 'bg')[0] ?? null);
    const bg = bgOf(d) ?? bgOf(layoutPart ? xml(z, layoutPart) : null) ?? bgOf(masterPart ? xml(z, masterPart) : null) ?? '#ffffff';
    const walk = (parent: Element, tf: (b: Box) => Box) => {
      for (const el of parent.children) {
        const n = el.localName;
        if (n === 'grpSp') { const g = deep(kid(el, 'grpSpPr'), 'xfrm')[0]; const off = kid(g, 'off'), ext = kid(g, 'ext'), co = kid(g, 'chOff'), ce = kid(g, 'chExt'); if (off && ext && co && ce) { const ox = Number(at(off, 'x')), oy = Number(at(off, 'y')), sx = Number(at(ext, 'cx')) / (Number(at(ce, 'cx')) || 1), sy = Number(at(ext, 'cy')) / (Number(at(ce, 'cy')) || 1), cx = Number(at(co, 'x')), cy = Number(at(co, 'y')); walk(el, (b) => tf({ x: ox + (b.x - cx) * sx, y: oy + (b.y - cy) * sy, w: b.w * sx, h: b.h * sy })); } else walk(el, tf); continue; }
        if (n === 'sp' || n === 'cxnSp') {
          const k = phKey(el); let box = xfrm(el); let defSize: number | undefined; if (k) { const p = find(lph, k) ?? find(mph, k); box ??= p?.box ?? null; defSize = p?.size ?? find(mph, k)?.size; }
          if (!box) continue; const spPr = kid(el, 'spPr'); const geom = at(kid(spPr, 'prstGeom'), 'prst') ?? 'rect'; const noFill = !!kid(spPr, 'noFill');
          const fill = noFill ? undefined : clr(kid(spPr, 'solidFill')); const ln = kid(spPr, 'ln'); const line = ln && !kid(ln, 'noFill') ? clr(kid(ln, 'solidFill')) : undefined;
          const tb = kid(el, 'txBody'); const bp = kid(tb, 'bodyPr'); const fs = at(kid(bp, 'normAutofit'), 'fontScale'); const type = k?.type ?? 'other';
          const ins = (name: string, d: number) => Number(at(bp, name) ?? d);
          const paras: TextPara[] = kids(tb, 'p').map((p) => {
            const ppr = kid(p, 'pPr'); const lvl = Number(at(ppr, 'lvl') ?? 0); const endSz = at(kid(p, 'endParaRPr'), 'sz');
            const runs = [...p.children].filter((r) => r.localName === 'r' || r.localName === 'fld' || r.localName === 'br').map((r) => { if (r.localName === 'br') return { text: '\n' }; const rp = kid(r, 'rPr'); const s = at(rp, 'sz'); return { text: kid(r, 't')?.textContent ?? '', size: s ? Number(s) / 100 : endSz ? Number(endSz) / 100 : undefined, bold: at(rp, 'b') === '1', italic: at(rp, 'i') === '1', color: clr(kid(rp, 'solidFill')) }; });
            const bullet = !kid(ppr, 'buNone') && (!!kid(ppr, 'buChar') || ((type === 'body' || type === 'obj') && !!k && !kid(ppr, 'buNone')));
            return { runs, align: at(ppr, 'algn') ?? (type === 'ctrTitle' || type === 'subTitle' ? 'ctr' : 'l'), level: lvl, bullet };
          }).map((p) => ({ ...p, runs: p.runs.map((r) => ({ ...r, size: r.size ?? defSize ?? (type === 'title' || type === 'ctrTitle' ? 40 : type === 'subTitle' ? 24 : type === 'body' || type === 'obj' ? 24 : 18) })) }));
          items.push({ t: 'shape', box: tf(box), fill, line, round: geom === 'roundRect', ellipse: geom === 'ellipse', paras, anchor: at(bp, 'anchor') ?? (type === 'title' || type === 'ctrTitle' ? 'ctr' : 't'), kind: type, scale: fs ? Number(fs) / 100000 : 1, insets: [ins('lIns', 91440), ins('tIns', 45720), ins('rIns', 91440), ins('bIns', 45720)] });
        } else if (n === 'pic') { const box = xfrm(el); const blip = deep(el, 'blip')[0]; const path = srel.get(at(blip, 'embed') ?? ''); if (box && path) items.push({ t: 'pic', box: tf(box), path }); }
        else if (n === 'graphicFrame') { const tbl = deep(el, 'tbl')[0]; const box = deep(el, 'xfrm')[0] ? (() => { const x = deep(el, 'xfrm')[0]; return { x: Number(at(kid(x, 'off'), 'x')), y: Number(at(kid(x, 'off'), 'y')), w: Number(at(kid(x, 'ext'), 'cx')), h: Number(at(kid(x, 'ext'), 'cy')) }; })() : null; if (tbl && box) items.push({ t: 'table', box: tf(box), rows: kids(tbl, 'tr').map((tr) => kids(tr, 'tc').map((tc) => deep(tc, 't').map((t) => t.textContent).join(''))) }); }
      }
    };
    const tree = deep(d, 'spTree')[0]; if (tree) walk(tree, (b) => b);
    const notesPart = [...srel.values()].find((p) => /notesSlides\//.test(p)); const nd = notesPart ? xml(z, notesPart) : null;
    const notes = nd ? deep(nd, 'sp').filter((sp) => phKey(sp)?.type === 'body').map((sp) => kids(kid(sp, 'txBody'), 'p').map((p) => deep(p, 't').map((t) => t.textContent).join('')).join('\n')).join('\n').trim() : '';
    slides.push({ items, bg, notes });
  }
  if (!slides.length) throw new OfficeError('This presentation has no slides');
  return { w: W, h: H, slides, zip: z };
}
/** Draw one slide onto a canvas `px` wide. */
export async function drawSlide(deck: Deck, s: Slide, px: number): Promise<HTMLCanvasElement> {
  const k = px / deck.w; const c = document.createElement('canvas'); c.width = Math.round(deck.w * k); c.height = Math.round(deck.h * k); const g = c.getContext('2d')!;
  g.fillStyle = s.bg; g.fillRect(0, 0, c.width, c.height); const pt = (k * EMU_PT); // canvas px per point
  const font = (r: { size?: number; bold?: boolean; italic?: boolean }, scale: number) => `${r.italic ? 'italic ' : ''}${r.bold ? 'bold ' : ''}${(r.size ?? 18) * scale * pt}px "Calibri", "Carlito", system-ui, -apple-system, "Segoe UI", Roboto, sans-serif`;
  for (const it of s.items) {
    const x = it.box.x * k, y = it.box.y * k, w = it.box.w * k, h = it.box.h * k;
    if (it.t === 'pic') { const b = deck.zip[it.path]; const pic = b ? await pictureFor(b, it.path) : null; if (pic) { const bm = await createImageBitmap(new Blob([pic.bytes as Uint8Array<ArrayBuffer>], { type: pic.mime })); g.drawImage(bm, x, y, w, h); bm.close(); } else { g.fillStyle = '#e8ebf0'; g.fillRect(x, y, w, h); } continue; }
    if (it.t === 'table') {
      const rows = it.rows.length || 1, cols = Math.max(1, ...it.rows.map((r) => r.length)); const rh = h / rows, cw = w / cols; g.font = `${Math.min(rh * 0.45, 14 * pt)}px system-ui, sans-serif`; g.textBaseline = 'middle';
      it.rows.forEach((r, ri) => { g.fillStyle = ri === 0 ? '#4472c4' : ri % 2 ? '#e9edf5' : '#cfd5ea'; g.fillRect(x, y + ri * rh, w, rh); g.fillStyle = ri === 0 ? '#ffffff' : '#111111'; r.forEach((t, ci) => { g.save(); g.beginPath(); g.rect(x + ci * cw, y + ri * rh, cw, rh); g.clip(); g.fillText(t, x + ci * cw + 6 * pt, y + ri * rh + rh / 2); g.restore(); }); });
      g.strokeStyle = '#ffffff'; g.lineWidth = 1; for (let i = 1; i < cols; i++) { g.beginPath(); g.moveTo(x + i * cw, y); g.lineTo(x + i * cw, y + h); g.stroke(); } continue;
    }
    if (it.fill || it.line) { g.beginPath(); if (it.ellipse) g.ellipse(x + w / 2, y + h / 2, w / 2, h / 2, 0, 0, Math.PI * 2); else if (it.round) g.roundRect(x, y, w, h, Math.min(w, h) * 0.16); else g.rect(x, y, w, h); if (it.fill) { g.fillStyle = it.fill; g.fill(); } if (it.line) { g.strokeStyle = it.line; g.lineWidth = Math.max(1, 0.75 * pt); g.stroke(); } }
    // Text: wrap each paragraph to the box, then place by the vertical anchor.
    const [li, ti, ri, bi] = it.insets.map((v) => v * k); const tw = Math.max(10, w - li - ri); let scale = it.scale;
    const layout = () => {
      const lines: { parts: { text: string; r: TextPara['runs'][number] }[]; width: number; height: number; align: string; indent: number; bullet?: string }[] = [];
      for (const p of it.paras) {
        const indent = p.level * 0.5 * 72 * pt + (p.bullet ? 0.3 * 72 * pt : 0); const avail = tw - indent; let cur: { text: string; r: TextPara['runs'][number] }[] = []; let cw = 0; let first = true;
        const maxSize = Math.max(...p.runs.map((r) => r.size ?? 18), p.runs.length ? 0 : 18);
        const push = () => { lines.push({ parts: cur, width: cw, height: maxSize * scale * pt * 1.2, align: p.align, indent, bullet: first && p.bullet ? '•' : undefined }); cur = []; cw = 0; first = false; };
        if (!p.runs.length || p.runs.every((r) => !r.text)) { push(); continue; }
        for (const r of p.runs) {
          if (r.text === '\n') { push(); continue; } g.font = font(r, scale);
          for (const word of r.text.split(/(\s+)/)) { if (!word) continue; const ww = g.measureText(word).width; if (cw + ww > avail && cur.length && word.trim()) push(); if (!cur.length && !word.trim()) continue; cur.push({ text: word, r }); cw += ww; }
        }
        if (cur.length || first) push();
      }
      return lines;
    };
    let lines = layout(); let total = lines.reduce((a, l) => a + l.height, 0);
    for (let tries = 0; tries < 8 && total > h - ti - bi && scale > 0.4; tries++) { scale *= 0.9; lines = layout(); total = lines.reduce((a, l) => a + l.height, 0); }
    let ty = it.anchor === 'ctr' ? y + (h - total) / 2 : it.anchor === 'b' ? y + h - bi - total : y + ti; g.textBaseline = 'alphabetic';
    for (const l of lines) {
      const lx = l.align === 'ctr' ? x + li + l.indent + (tw - l.indent - l.width) / 2 : l.align === 'r' ? x + w - ri - l.width : x + li + l.indent; let cx = lx; const base = ty + l.height * 0.8;
      if (l.bullet && l.parts[0]) { g.font = font(l.parts[0].r, scale); g.fillStyle = l.parts[0].r.color ?? '#000000'; g.fillText(l.bullet, lx - 0.25 * 72 * pt, base); }
      for (const part of l.parts) { g.font = font(part.r, scale); g.fillStyle = part.r.color ?? (it.fill && luminance(it.fill) < 0.4 ? '#ffffff' : '#000000'); g.fillText(part.text, cx, base); cx += g.measureText(part.text).width; }
      ty += l.height;
    }
  }
  return c;
}
const luminance = (hex: string) => { const n = parseInt(hex.slice(1), 16); return (0.299 * ((n >> 16) & 255) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255; };

// ---------- HTML ----------
export interface HtmlResult { blocks: Block[]; text: string; title?: string; images: number; skipped: number }
export async function htmlToBlocks(html: string, base = 11): Promise<HtmlResult> {
  const doc = new DOMParser().parseFromString(html, 'text/html'); const blocks: Block[] = []; let text = ''; let images = 0, skipped = 0;
  const title = doc.querySelector('title')?.textContent?.trim() || undefined;
  const sizes: Record<string, number> = { h1: 2.1, h2: 1.65, h3: 1.35, h4: 1.15, h5: 1, h6: 0.95 };
  let runs: Run[] = []; let ctx: { indent: number; bullet?: string; quote?: boolean; align?: 'center' } = { indent: 0 };
  const flush = (extra: Partial<Extract<Block, { kind: 'text' }>> = {}) => {
    const merged = runs.filter((r) => r.text); if (merged.length && merged.some((r) => r.text.trim())) { const first = merged[0]; first.text = first.text.replace(/^\s+/, ''); const last = merged[merged.length - 1]; last.text = last.text.replace(/\s+$/, ''); blocks.push({ kind: 'text', runs: merged, indent: ctx.indent, bullet: ctx.bullet, quote: ctx.quote, align: ctx.align, after: base * 0.5, ...extra }); text += merged.map((r) => r.text).join('') + '\n'; ctx.bullet = undefined; }
    runs = [];
  };
  const SKIP = new Set(['script', 'style', 'noscript', 'template', 'head', 'svg', 'iframe', 'object', 'canvas', 'button', 'input', 'select', 'textarea', 'nav']);
  async function walk(node: Node, s: Style) {
    if (node.nodeType === 3) { const t = (node.textContent ?? '').replace(/\s+/g, ' '); if (t) runs.push({ text: t, style: s }); return; }
    if (node.nodeType !== 1) return; const el = node as Element; const tag = el.localName; if (SKIP.has(tag) || el.getAttribute('hidden') != null || /display\s*:\s*none/i.test(el.getAttribute('style') ?? '')) return;
    const kidsOf = async (st: Style) => { for (const c of [...el.childNodes]) await walk(c, st); };
    if (tag in sizes) { flush(); await kidsOf({ ...s, size: base * sizes[tag], bold: true }); flush({ before: base * 0.8, after: base * 0.35 }); return; }
    if (tag === 'p' || tag === 'div' || tag === 'section' || tag === 'article' || tag === 'header' || tag === 'footer' || tag === 'main' || tag === 'figure' || tag === 'figcaption' || tag === 'dd' || tag === 'dt' || tag === 'address' || tag === 'aside') { flush(); const was = ctx.align; if (/text-align\s*:\s*center/i.test(el.getAttribute('style') ?? '') || el.getAttribute('align') === 'center') ctx.align = 'center'; await kidsOf(tag === 'dt' ? { ...s, bold: true } : s); flush(); ctx.align = was; return; }
    if (tag === 'br') { runs.push({ text: '\n', style: s }); flush({ after: 0 }); return; }
    if (tag === 'hr') { flush(); blocks.push({ kind: 'rule' }); return; }
    if (tag === 'b' || tag === 'strong' || tag === 'th') return kidsOf({ ...s, bold: true });
    if (tag === 'i' || tag === 'em' || tag === 'cite' || tag === 'var') return kidsOf({ ...s, italic: true });
    if (tag === 'code' || tag === 'kbd' || tag === 'samp' || tag === 'tt') return kidsOf({ ...s, fam: 'mono', size: s.size * 0.92 });
    if (tag === 'a') return kidsOf({ ...s, color: '#1d4ed8' });
    if (tag === 'small' || tag === 'sub' || tag === 'sup') return kidsOf({ ...s, size: s.size * 0.82 });
    if (tag === 'pre') { flush(); const t = el.textContent ?? ''; blocks.push({ kind: 'text', runs: [{ text: t.replace(/\n$/, ''), style: { ...s, fam: 'mono', size: s.size * 0.9 } }], preserve: true, shade: true, indent: ctx.indent, after: base * 0.6 }); text += t + '\n'; return; }
    if (tag === 'blockquote') { flush(); const was = ctx.quote; ctx.quote = true; await kidsOf({ ...s, italic: true }); flush(); ctx.quote = was; return; }
    if (tag === 'ul' || tag === 'ol') {
      flush(); const was = ctx.indent; ctx.indent += 18; let n = Number(el.getAttribute('start') ?? 1);
      for (const li of [...el.children].filter((c) => c.localName === 'li')) { ctx.bullet = tag === 'ol' ? `${n++}.` : was ? '–' : '•'; for (const c of [...li.childNodes]) { if (c.nodeType === 1 && ((c as Element).localName === 'ul' || (c as Element).localName === 'ol')) { flush({ after: 2 }); await walk(c, s); } else await walk(c, s); } flush({ after: 2 }); }
      ctx.indent = was; ctx.bullet = undefined; blocks.push({ kind: 'text', runs: [{ text: ' ', style: { ...s, size: 4 } }] }); return;
    }
    if (tag === 'table') {
      flush(); const rows: string[][] = []; let header = false;
      for (const tr of el.querySelectorAll('tr')) { if (tr.closest('table') !== el) continue; const cells = [...tr.children].filter((c) => c.localName === 'td' || c.localName === 'th'); if (rows.length === 0 && cells.length && cells.every((c) => c.localName === 'th')) header = true; const r: string[] = []; for (const c of cells) { r.push((c.textContent ?? '').replace(/\s+/g, ' ').trim()); for (let k = 1; k < Number(c.getAttribute('colspan') ?? 1); k++) r.push(''); } if (r.length) rows.push(r); }
      if (rows.length) { blocks.push({ kind: 'table', rows, header, style: { ...s, size: Math.max(7, s.size - 1), bold: false, italic: false } }); text += rows.map((r) => r.join(' ')).join('\n') + '\n'; }
      return;
    }
    if (tag === 'img') {
      const src = el.getAttribute('src') ?? ''; const m = src.match(/^data:(image\/[a-z+]+);base64,(.+)$/i);
      if (!m) { skipped++; return; }
      try {
        const bin = atob(m[2].replace(/\s+/g, '')); const bytes = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
        const pic = await pictureFor(bytes, `x.${m[1].split('/')[1].replace('jpeg', 'jpg').replace('svg+xml', 'svg')}`); if (!pic) { skipped++; return; }
        const aw = Number(el.getAttribute('width')) || 0, ah = Number(el.getAttribute('height')) || 0; const w = aw || (ah ? (pic.w * ah) / pic.h : pic.w * 0.75), h = ah || (aw ? (pic.h * aw) / pic.w : pic.h * 0.75);
        flush(); blocks.push({ kind: 'image', bytes: pic.bytes, mime: pic.mime, w, h, align: ctx.align }); images++;
      } catch { skipped++; }
      return;
    }
    await kidsOf(s);
  }
  await walk(doc.body ?? doc.documentElement, { fam: 'sans', size: base }); flush();
  return { blocks, text, title, images, skipped };
}
