// Low-level looks inside a PDF with pdf-lib's object model: fonts, colour spaces, attachments,
// structure facts, and a small content-stream tokenizer used to take watermarks out.
import { PDFArray, PDFDict, PDFDocument, PDFHexString, PDFName, PDFNumber, PDFRawStream, PDFRef, PDFStream, PDFString, decodePDFRawStream, type PDFObject } from '@cantoo/pdf-lib';

export const N = (s: string) => PDFName.of(s);
export const nameOf = (o: PDFObject | undefined): string => (o instanceof PDFName ? o.decodeText() : '');
export const strOf = (o: PDFObject | undefined): string => (o instanceof PDFString || o instanceof PDFHexString ? o.decodeText() : o instanceof PDFName ? o.decodeText() : '');
export const numOf = (o: PDFObject | undefined): number => (o instanceof PDFNumber ? o.asNumber() : NaN);

/** Open any PDF for looking (encrypted files too: their dictionaries are still readable). */
export async function openRaw(bytes: Uint8Array): Promise<PDFDocument> {
  return PDFDocument.load(bytes, { ignoreEncryption: true, throwOnInvalidObject: false, updateMetadata: false, capNumbers: true } as any);
}
export function look<T extends PDFObject = PDFObject>(doc: PDFDocument, o: PDFObject | undefined): T | undefined { return (o instanceof PDFRef ? doc.context.lookup(o) : o) as T | undefined; }
export function dictGet(doc: PDFDocument, d: PDFDict | undefined, key: string): PDFObject | undefined { return d ? look(doc, d.get(N(key))) : undefined; }
/** The decoded bytes of a stream (Flate, LZW, ASCII85 … as pdf-lib supports); null if it can't. */
export function streamBytes(s: PDFObject | undefined): Uint8Array | null {
  if (!(s instanceof PDFStream)) return null;
  try { return s instanceof PDFRawStream ? decodePDFRawStream(s).decode() : (s as any).getUnencodedContents?.() ?? s.getContents(); } catch { return null; }
}
/** A page's content streams, joined. */
export function pageContent(doc: PDFDocument, pageDict: PDFDict): Uint8Array {
  const c = dictGet(doc, pageDict, 'Contents'); const parts: Uint8Array[] = [];
  if (c instanceof PDFArray) for (let i = 0; i < c.size(); i++) { const b = streamBytes(look(doc, c.get(i))); if (b) parts.push(b); }
  else { const b = streamBytes(c); if (b) parts.push(b); }
  const out = new Uint8Array(parts.reduce((a, p) => a + p.length + 1, 0)); let o = 0; for (const p of parts) { out.set(p, o); o += p.length; out[o++] = 10; } return out;
}
/** A page's resources, following inheritance from the page tree. */
export function resourcesOf(doc: PDFDocument, pageDict: PDFDict): PDFDict | undefined {
  let n: PDFDict | undefined = pageDict; for (let i = 0; n && i < 50; i++) { const r = dictGet(doc, n, 'Resources'); if (r instanceof PDFDict) return r; n = dictGet(doc, n, 'Parent') as PDFDict | undefined; } return undefined;
}
/** Visit a resources dictionary and those of every form XObject it uses (once each). */
export function eachResources(doc: PDFDocument, res: PDFDict | undefined, fn: (r: PDFDict, where: string) => void, seen = new Set<PDFDict>(), where = 'page') {
  if (!res || seen.has(res)) return; seen.add(res); fn(res, where);
  const xo = dictGet(doc, res, 'XObject'); if (!(xo instanceof PDFDict)) return;
  for (const [k, v] of xo.entries()) { const s = look(doc, v); if (s instanceof PDFStream && nameOf(s.dict.get(N('Subtype'))) === 'Form') eachResources(doc, dictGet(doc, s.dict, 'Resources') as PDFDict | undefined, fn, seen, `form ${k.decodeText()}`); }
}

// ---------- fonts ----------
export interface FontInfo { name: string; type: string; embedded: boolean; subset: boolean; encoding: string; unicode: boolean; pages: number[] }
const FONT_TYPE: Record<string, string> = { Type1: 'Type 1', MMType1: 'Type 1 (multiple master)', TrueType: 'TrueType', Type3: 'Type 3', Type0: 'Type 0 (composite)', CIDFontType0: 'CID Type 0', CIDFontType2: 'CID TrueType' };
export function fonts(doc: PDFDocument): FontInfo[] {
  const byKey = new Map<PDFObject, FontInfo>();
  doc.getPages().forEach((p, pi) => eachResources(doc, resourcesOf(doc, p.node), (r) => {
    const fd = dictGet(doc, r, 'Font'); if (!(fd instanceof PDFDict)) return;
    for (const [, ref] of fd.entries()) {
      const f = look<PDFDict>(doc, ref); if (!(f instanceof PDFDict)) continue; const key = ref instanceof PDFRef ? ref : f; let info = byKey.get(key);
      if (!info) {
        const sub = nameOf(f.get(N('Subtype'))); const base = nameOf(f.get(N('BaseFont'))) || (sub === 'Type3' ? '(Type 3 font)' : '(unnamed)');
        let desc = dictGet(doc, f, 'FontDescriptor') as PDFDict | undefined; let shown = FONT_TYPE[sub] ?? sub;
        if (sub === 'Type0') { const d = dictGet(doc, f, 'DescendantFonts'); const df = d instanceof PDFArray ? look<PDFDict>(doc, d.get(0)) : undefined; if (df instanceof PDFDict) { desc = dictGet(doc, df, 'FontDescriptor') as PDFDict | undefined; const ds = nameOf(df.get(N('Subtype'))); shown = `Type 0 (${ds === 'CIDFontType2' ? 'TrueType' : ds === 'CIDFontType0' ? 'CFF' : ds})`; } }
        const ff3 = desc instanceof PDFDict ? look<PDFStream>(doc, desc.get(N('FontFile3'))) : undefined; if (ff3 instanceof PDFStream) { const st = nameOf(ff3.dict.get(N('Subtype'))); if (st === 'OpenType') shown += ', OpenType'; else if (st) shown += ', CFF'; }
        const embedded = sub === 'Type3' || (desc instanceof PDFDict && ['FontFile', 'FontFile2', 'FontFile3'].some((k) => desc!.get(N(k))));
        const enc = look(doc, f.get(N('Encoding'))); const encoding = enc instanceof PDFName ? enc.decodeText() : enc instanceof PDFDict ? `Custom${nameOf(enc.get(N('BaseEncoding'))) ? ` (${nameOf(enc.get(N('BaseEncoding')))})` : ''}` : sub === 'Type0' ? '—' : 'Built-in';
        info = { name: base.replace(/^[A-Z]{6}\+/, ''), type: shown, embedded, subset: /^[A-Z]{6}\+/.test(base), encoding, unicode: !!f.get(N('ToUnicode')), pages: [] }; byKey.set(key, info);
      }
      if (info.pages[info.pages.length - 1] !== pi + 1) info.pages.push(pi + 1);
    }
  }));
  return [...byKey.values()];
}

// ---------- colour ----------
export interface ColorUse { kind: string; detail: string; pages: Set<number> }
function csName(doc: PDFDocument, cs: PDFObject | undefined): { kind: string; detail: string } {
  const v = look(doc, cs);
  if (v instanceof PDFName) { const n = v.decodeText(); return { kind: n === 'DeviceRGB' || n === 'RGB' ? 'RGB' : n === 'DeviceCMYK' || n === 'CMYK' ? 'CMYK' : n === 'DeviceGray' || n === 'G' ? 'Grey' : n === 'Pattern' ? 'Pattern' : n, detail: n }; }
  if (v instanceof PDFArray && v.size()) {
    const t = nameOf(look(doc, v.get(0)));
    if (t === 'ICCBased') { const s = look<PDFStream>(doc, v.get(1)); const n = s instanceof PDFStream ? numOf(s.dict.get(N('N'))) : NaN; return { kind: n === 4 ? 'CMYK (ICC)' : n === 1 ? 'Grey (ICC)' : 'RGB (ICC)', detail: `ICCBased, ${n || '?'} components` }; }
    if (t === 'Separation') { const nm = nameOf(look(doc, v.get(1))); return { kind: nm === 'All' ? 'Registration (All)' : nm === 'None' ? 'None' : 'Spot colour', detail: nm }; }
    if (t === 'DeviceN') { const names = look<PDFArray>(doc, v.get(1)); const list: string[] = []; if (names instanceof PDFArray) for (let i = 0; i < names.size(); i++) list.push(nameOf(look(doc, names.get(i)))); const spot = list.filter((x) => !['Cyan', 'Magenta', 'Yellow', 'Black'].includes(x)); return { kind: spot.length ? 'Spot colour' : 'CMYK (DeviceN)', detail: `DeviceN: ${list.join(', ')}` }; }
    if (t === 'Indexed' || t === 'I') { const b = csName(doc, v.get(1)); return { kind: `Indexed ${b.kind}`, detail: `Indexed, base ${b.detail}` }; }
    if (t === 'Lab' || t === 'CalRGB' || t === 'CalGray') return { kind: t === 'Lab' ? 'Lab' : t === 'CalRGB' ? 'RGB (calibrated)' : 'Grey (calibrated)', detail: t };
    if (t === 'Pattern') return { kind: 'Pattern', detail: 'Pattern' };
    return { kind: t, detail: t };
  }
  return { kind: 'Unknown', detail: '?' };
}
export function colours(doc: PDFDocument): { uses: ColorUse[]; images: { page: number; w: number; h: number; space: string; bits: number }[]; intents: string[] } {
  const uses = new Map<string, ColorUse>(); const add = (k: { kind: string; detail: string }, page: number) => { const key = `${k.kind}|${k.detail}`; let u = uses.get(key); if (!u) uses.set(key, (u = { ...k, pages: new Set() })); u.pages.add(page); };
  const images: { page: number; w: number; h: number; space: string; bits: number }[] = []; const seenImg = new Set<PDFObject>();
  doc.getPages().forEach((p, pi) => {
    const page = pi + 1; const named = new Map<string, PDFObject>();
    eachResources(doc, resourcesOf(doc, p.node), (r) => {
      const cs = dictGet(doc, r, 'ColorSpace'); if (cs instanceof PDFDict) for (const [k, v] of cs.entries()) named.set(k.decodeText(), v);
      const xo = dictGet(doc, r, 'XObject'); if (xo instanceof PDFDict) for (const [, v] of xo.entries()) { const s = look(doc, v); if (s instanceof PDFStream && nameOf(s.dict.get(N('Subtype'))) === 'Image') { const mask = s.dict.get(N('ImageMask')); const k = mask && String(mask) === 'true' ? { kind: 'Mask', detail: 'Image mask (1-bit)' } : csName(doc, s.dict.get(N('ColorSpace'))); add({ kind: k.kind, detail: `image: ${k.detail}` }, page); if (!seenImg.has(v)) { seenImg.add(v); images.push({ page, w: numOf(s.dict.get(N('Width'))), h: numOf(s.dict.get(N('Height'))), space: nameOf(s.dict.get(N('Filter'))) === 'JPXDecode' && !s.dict.get(N('ColorSpace')) ? 'JPEG 2000 (inside the image)' : k.kind, bits: numOf(s.dict.get(N('BitsPerComponent'))) }); } } }
      const sh = dictGet(doc, r, 'Shading'); if (sh instanceof PDFDict) for (const [, v] of sh.entries()) { const d = look(doc, v); const dd = d instanceof PDFStream ? d.dict : d instanceof PDFDict ? d : undefined; if (dd) { const k = csName(doc, dd.get(N('ColorSpace'))); add({ kind: k.kind, detail: `gradient: ${k.detail}` }, page); } }
    });
    // Colours set in the page's own drawing instructions.
    const ops = new Set<string>(); let last = '';
    for (const t of tokens(pageContent(doc, p.node))) { if (t.k === 'op') { if (['rg', 'RG', 'k', 'K', 'g', 'G'].includes(t.v)) ops.add(t.v); if ((t.v === 'cs' || t.v === 'CS') && last) { const n = last; const v = named.get(n); add(v ? csName(doc, v) : csName(doc, N(n)), page); } } last = t.k === 'name' ? t.v : ''; }
    if (ops.has('rg') || ops.has('RG')) add({ kind: 'RGB', detail: 'DeviceRGB (rg / RG)' }, page);
    if (ops.has('k') || ops.has('K')) add({ kind: 'CMYK', detail: 'DeviceCMYK (k / K)' }, page);
    if (ops.has('g') || ops.has('G')) add({ kind: 'Grey', detail: 'DeviceGray (g / G)' }, page);
  });
  const oi = dictGet(doc, doc.catalog, 'OutputIntents'); const intents: string[] = [];
  if (oi instanceof PDFArray) for (let i = 0; i < oi.size(); i++) { const d = look<PDFDict>(doc, oi.get(i)); if (d instanceof PDFDict) intents.push(`${nameOf(d.get(N('S')))}: ${strOf(look(doc, d.get(N('OutputConditionIdentifier')))) || strOf(look(doc, d.get(N('Info'))))}`); }
  return { uses: [...uses.values()], images, intents };
}

// ---------- attachments ----------
export interface Attachment { name: string; desc: string; size: number; bytes: Uint8Array | null; created?: string; modified?: string; mime?: string; where: string }
const pdfDate = (s: string) => { const m = s.match(/^D?:?(\d{4})(\d{2})?(\d{2})?(\d{2})?(\d{2})?(\d{2})?/); return m ? `${m[1]}-${m[2] ?? '01'}-${m[3] ?? '01'}${m[4] ? ` ${m[4]}:${m[5] ?? '00'}` : ''}` : s; };
export function attachments(doc: PDFDocument): Attachment[] {
  const out: Attachment[] = []; const seen = new Set<PDFObject>();
  const fromSpec = (specRef: PDFObject | undefined, where: string, fallback = '') => {
    const spec = look<PDFDict>(doc, specRef); if (!(spec instanceof PDFDict) || seen.has(spec)) return; seen.add(spec);
    const ef = dictGet(doc, spec, 'EF') as PDFDict | undefined; const s = ef instanceof PDFDict ? look<PDFStream>(doc, ef.get(N('UF')) ?? ef.get(N('F'))) : undefined; if (!(s instanceof PDFStream)) return;
    const params = dictGet(doc, s.dict, 'Params') as PDFDict | undefined; const bytes = streamBytes(s);
    const name = strOf(look(doc, spec.get(N('UF')))) || strOf(look(doc, spec.get(N('F')))) || fallback || 'attachment';
    out.push({ name: name.split(/[\\/]/).pop() || name, desc: strOf(look(doc, spec.get(N('Desc')))), size: bytes?.length ?? numOf(params?.get(N('Size'))), bytes, created: params ? pdfDate(strOf(look(doc, params.get(N('CreationDate'))))) || undefined : undefined, modified: params ? pdfDate(strOf(look(doc, params.get(N('ModDate'))))) || undefined : undefined, mime: nameOf(s.dict.get(N('Subtype'))).replace('#2F', '/') || undefined, where });
  };
  const walk = (node: PDFDict | undefined, depth = 0) => {
    if (!node || depth > 30) return; const names = dictGet(doc, node, 'Names'); if (names instanceof PDFArray) for (let i = 0; i + 1 < names.size(); i += 2) fromSpec(names.get(i + 1), 'Attached to the document', strOf(look(doc, names.get(i))));
    const kids = dictGet(doc, node, 'Kids'); if (kids instanceof PDFArray) for (let i = 0; i < kids.size(); i++) walk(look<PDFDict>(doc, kids.get(i)), depth + 1);
  };
  const nm = dictGet(doc, doc.catalog, 'Names') as PDFDict | undefined; if (nm instanceof PDFDict) walk(dictGet(doc, nm, 'EmbeddedFiles') as PDFDict | undefined);
  doc.getPages().forEach((p, i) => { const an = dictGet(doc, p.node, 'Annots'); if (an instanceof PDFArray) for (let k = 0; k < an.size(); k++) { const a = look<PDFDict>(doc, an.get(k)); if (a instanceof PDFDict && nameOf(a.get(N('Subtype'))) === 'FileAttachment') fromSpec(a.get(N('FS')), `Pinned to page ${i + 1}`); } });
  return out;
}

// ---------- content streams ----------
export type Tok = { k: 'op' | 'num' | 'name' | 'str' | 'hex' | 'open' | 'close' | 'dopen' | 'dclose' | 'bool' | 'inline'; v: string; s: number; e: number };
/** Split a content stream into tokens with their byte offsets (strings, names, numbers, operators; inline images kept whole). */
export function* tokens(b: Uint8Array): Generator<Tok> {
  const n = b.length; let i = 0; const ws = (c: number) => c === 32 || c === 10 || c === 13 || c === 9 || c === 12 || c === 0; const delim = (c: number) => c === 40 || c === 41 || c === 60 || c === 62 || c === 91 || c === 93 || c === 123 || c === 125 || c === 47 || c === 37;
  while (i < n) {
    const c = b[i];
    if (ws(c)) { i++; continue; }
    if (c === 37) { while (i < n && b[i] !== 10 && b[i] !== 13) i++; continue; }
    const s = i;
    if (c === 40) { let depth = 1, out = ''; i++; while (i < n && depth) { const x = b[i]; if (x === 92) { i++; const y = b[i]; out += y === 110 ? '\n' : y === 114 ? '\r' : y === 116 ? '\t' : y >= 48 && y <= 55 ? (() => { let o = ''; while (o.length < 3 && b[i] >= 48 && b[i] <= 55) o += String.fromCharCode(b[i++]); i--; return String.fromCharCode(parseInt(o, 8)); })() : String.fromCharCode(y); } else if (x === 40) { depth++; out += '('; } else if (x === 41) { depth--; if (depth) out += ')'; } else out += String.fromCharCode(x); i++; } yield { k: 'str', v: out, s, e: i }; continue; }
    if (c === 60 && b[i + 1] === 60) { i += 2; yield { k: 'dopen', v: '<<', s, e: i }; continue; }
    if (c === 62 && b[i + 1] === 62) { i += 2; yield { k: 'dclose', v: '>>', s, e: i }; continue; }
    if (c === 60) { i++; let hx = ''; while (i < n && b[i] !== 62) { if (!ws(b[i])) hx += String.fromCharCode(b[i]); i++; } i++; if (hx.length % 2) hx += '0'; let out = ''; for (let k = 0; k < hx.length; k += 2) out += String.fromCharCode(parseInt(hx.slice(k, k + 2), 16)); yield { k: 'hex', v: out, s, e: i }; continue; }
    if (c === 91) { i++; yield { k: 'open', v: '[', s, e: i }; continue; }
    if (c === 93) { i++; yield { k: 'close', v: ']', s, e: i }; continue; }
    if (c === 47) { i++; let v = ''; while (i < n && !ws(b[i]) && !delim(b[i])) v += String.fromCharCode(b[i++]); yield { k: 'name', v: v.replace(/#([0-9a-f]{2})/gi, (_, h) => String.fromCharCode(parseInt(h, 16))), s, e: i }; continue; }
    let v = ''; while (i < n && !ws(b[i]) && !delim(b[i])) v += String.fromCharCode(b[i++]);
    if (!v) { i++; continue; }
    if (/^[+-]?(\d+\.?\d*|\.\d+)$/.test(v)) { yield { k: 'num', v, s, e: i }; continue; }
    if (v === 'true' || v === 'false' || v === 'null') { yield { k: 'bool', v, s, e: i }; continue; }
    if (v === 'BI') { // inline image: skip to "EI" that follows whitespace
      let j = i; while (j < n) { if (b[j] === 73 && b[j + 1] === 68 && ws(b[j + 2] ?? 32)) { j += 3; break; } j++; }
      while (j < n - 1) { if (ws(b[j - 1]) && b[j] === 69 && b[j + 1] === 73 && (j + 2 >= n || ws(b[j + 2]) || delim(b[j + 2]))) { j += 2; break; } j++; }
      i = j; yield { k: 'inline', v: 'BI', s, e: i }; continue;
    }
    yield { k: 'op', v, s, e: i };
  }
}

/** Remove byte ranges from a buffer. */
export function cut(b: Uint8Array, ranges: [number, number][]): Uint8Array {
  if (!ranges.length) return b; ranges.sort((x, y) => x[0] - y[0]); const parts: Uint8Array[] = []; let p = 0;
  for (const [s, e] of ranges) { if (s < p) continue; parts.push(b.subarray(p, s)); p = e; } parts.push(b.subarray(p));
  const out = new Uint8Array(parts.reduce((a, x) => a + x.length, 0)); let o = 0; for (const x of parts) { out.set(x, o); o += x.length; } return out;
}

/**
 * Find watermark-like content in a content stream:
 * marked content tagged as a watermark artifact or in an optional-content layer named like one,
 * and text objects (BT … ET) whose text contains one of `words`.
 */
export function watermarkRanges(b: Uint8Array, o: { layers: Set<string>; words: string[]; xobjects: Set<string> }): { ranges: [number, number][]; kinds: string[] } {
  const ranges: [number, number][] = []; const kinds: string[] = []; const stack: { s: number; wm: boolean }[] = []; let ops: Tok[] = [];
  let bt: { s: number; text: string } | null = null; const lower = o.words.map((w) => w.toLowerCase()).filter(Boolean);
  for (const t of tokens(b)) {
    if (t.k !== 'op') { ops.push(t); continue; }
    if (t.v === 'BDC' || t.v === 'BMC') {
      const tag = ops.find((x) => x.k === 'name'); const props = ops.filter((x) => x.k === 'name').map((x) => x.v); const raw = new TextDecoder('latin1').decode(b.subarray(ops[0]?.s ?? t.s, t.s));
      const wm = (tag?.v === 'Artifact' && /\/Subtype\s*\/Watermark|\/Type\s*\/Pagination[^>]*\/Subtype\s*\/Watermark/.test(raw)) || (tag?.v === 'OC' && props.slice(1).some((p) => o.layers.has(p))) || (/\/Subtype\s*\/Watermark/.test(raw));
      stack.push({ s: ops[0]?.s ?? t.s, wm });
    } else if (t.v === 'EMC') { const m = stack.pop(); if (m?.wm && !stack.some((x) => x.wm)) { ranges.push([m.s, t.e]); kinds.push('marked watermark'); } }
    else if (t.v === 'BT') bt = { s: t.s, text: '' };
    else if (t.v === 'Tj' || t.v === "'" || t.v === '"' || t.v === 'TJ') { if (bt) bt.text += ops.filter((x) => x.k === 'str' || x.k === 'hex').map((x) => x.v).join(''); }
    else if (t.v === 'ET') { if (bt && lower.length && !stack.some((x) => x.wm)) { const tx = bt.text.toLowerCase().replace(/\s+/g, ' '); const squeezed = tx.replace(/\s/g, ''); if (lower.some((w) => tx.includes(w) || squeezed.includes(w.replace(/\s/g, '')))) { ranges.push([bt.s, t.e]); kinds.push('watermark text'); } } bt = null; }
    else if (t.v === 'Do') { const nm = ops.find((x) => x.k === 'name'); if (nm && o.xobjects.has(nm.v) && !stack.some((x) => x.wm)) { ranges.push([nm.s, t.e]); kinds.push('stamp'); } }
    ops = [];
  }
  return { ranges, kinds };
}

/** Replace a page's content with new bytes (one stream, Flate-compressed). */
export function setPageContent(doc: PDFDocument, pageDict: PDFDict, bytes: Uint8Array) {
  const s = doc.context.flateStream(bytes); pageDict.set(N('Contents'), doc.context.register(s));
}
