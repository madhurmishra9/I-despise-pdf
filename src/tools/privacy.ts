import { PDFDict, PDFName, PDFStream, PDFString, PDFHexString, type PDFDocument } from '@cantoo/pdf-lib';
import { digest } from '../lib/hash';
import { baseName, formatBytesPlain, pdfOut, safeName, type InputFile, type Output } from '../lib/files';
import { canvasToBytes, renderPage } from '../lib/pdfjs';
import { itemQuad, quadToRect, rangeQuads, readPageText, type PageText } from '../lib/pdftext';
import { findPii, findTerms, mask, PII_LABELS, type PiiKind } from '../lib/pii';
import { loadPdf, savePdf, throwIfAborted, UserError, yieldUI } from './common';
import { I } from './icons';
import { openForRender } from './raster';
import type { RunContext, Tool } from './types';

type Finder = (pt: PageText) => { start: number; end: number; kind?: PiiKind }[];

function wipeMetadata(doc: PDFDocument) {
  const info = doc.context.trailerInfo.Info;
  if (info) doc.context.delete(info as any);
  doc.context.trailerInfo.Info = undefined;
  doc.catalog.delete(PDFName.of('Metadata'));
}

/**
 * Real redaction: every page with a match is re-drawn as an image with black
 * boxes burned in, so the hidden text no longer exists in the file. Pages
 * without matches keep their text.
 */
async function redactPdf(file: InputFile, find: Finder, o: { dpi: number; color: string; wipe: boolean }, ctx: RunContext) {
  const r = await openForRender(file);
  const doc = await loadPdf(file);
  const counts = new Map<string, number>();
  const pages: number[] = [];
  try {
    for (let i = 0; i < r.numPages; i++) {
      throwIfAborted(ctx.signal);
      ctx.progress(i / r.numPages, `Checking page ${i + 1} of ${r.numPages}`);
      const page = await r.getPage(i + 1);
      const pt = await readPageText(page);
      const hits = find(pt);
      if (!hits.length) continue;
      pages.push(i + 1);
      for (const h of hits) counts.set(h.kind ?? 'match', (counts.get(h.kind ?? 'match') ?? 0) + 1);
      const scale = o.dpi / 72;
      const canvas = await renderPage(r, i + 1, scale);
      const vp = page.getViewport({ scale });
      const k = canvas.width / vp.width;
      const c2d = canvas.getContext('2d')!;
      c2d.fillStyle = o.color;
      for (const h of hits) {
        for (const q of rangeQuads(pt, h.start, h.end)) {
          const b = quadToRect(vp, q, 2 * scale);
          c2d.fillRect(b.x * k, b.y * k, b.w * k, b.h * k);
        }
      }
      const img = await doc.embedJpg(await canvasToBytes(canvas, 'image/jpeg', 0.9));
      canvas.width = canvas.height = 0;
      const size = page.getViewport({ scale: 1 });
      doc.removePage(i);
      doc.insertPage(i, [size.width, size.height]).drawImage(img, { x: 0, y: 0, width: size.width, height: size.height });
      await yieldUI();
    }
  } finally { r.loadingTask.destroy(); }
  const total = [...counts.values()].reduce((a, b) => a + b, 0);
  if (!total) throw new UserError('Nothing matching was found. Scanned pages have no text layer, so run OCR PDF on them first.');
  if (o.wipe) wipeMetadata(doc);
  ctx.progress(0.97, 'Saving');
  return { bytes: await savePdf(doc), counts, pages, total };
}

const pageList = (p: number[]) => (p.length > 12 ? `${p.slice(0, 12).join(', ')} …` : p.join(', '));

export const redact: Tool = {
  id: 'redact', name: 'Redact PDF', category: 'security', icon: I.eraser, color: '#111827',
  desc: 'Permanently black out names, numbers or any words you choose.',
  input: 'pdf', action: 'Redact', keywords: 'black out censor hide remove sensitive confidential blackout',
  fields: [
    { type: 'textarea', key: 'terms', label: 'Words or phrases to remove', default: '', placeholder: 'One per line, e.g.\nJane Doe\n+91 98765 43210', required: true, help: 'Not case-sensitive. Every occurrence is removed.' },
    { type: 'color', key: 'color', label: 'Box colour', default: '#000000' },
    { type: 'checkbox', key: 'wipe', label: 'Also remove the document’s metadata (author, title…)', default: true },
  ],
  note: 'Pages with redactions become images, so nothing underneath can be recovered. Other pages are unchanged.',
  async run(ctx) {
    const terms = String(ctx.opts.terms).split(/[\n,]+/).map((t) => t.trim()).filter(Boolean);
    if (!terms.length) throw new UserError('Enter at least one word or phrase to remove.');
    const res = await redactPdf(ctx.files[0], (pt) => findTerms(pt.text, terms), { dpi: 200, color: ctx.opts.color, wipe: !!ctx.opts.wipe }, ctx);
    return [{ ...pdfOut(`${baseName(ctx.files[0].name)}_redacted`, res.bytes), note: `${res.total} match${res.total === 1 ? '' : 'es'} removed on page${res.pages.length === 1 ? '' : 's'} ${pageList(res.pages)}` }];
  },
};

const KINDS = Object.keys(PII_LABELS) as PiiKind[];

export const autoRedact: Tool = {
  id: 'auto-redact', name: 'Auto-redact PII', category: 'security', icon: I.shield, color: '#15803d',
  desc: 'Find and permanently remove Aadhaar, PAN, card numbers, emails and phone numbers.',
  input: 'pdf', action: 'Find and redact', keywords: 'pii personal data aadhaar pan credit card email phone privacy gdpr dpdp mask',
  fields: [
    ...KINDS.map((k) => ({ type: 'checkbox' as const, key: k, label: PII_LABELS[k], default: true })),
    { type: 'checkbox', key: 'wipe', label: 'Also remove the document’s metadata', default: true },
  ],
  note: 'Aadhaar and card numbers are checked with their check digits to avoid false matches. Pages with redactions become images.',
  async run(ctx) {
    const kinds = KINDS.filter((k) => ctx.opts[k]);
    if (!kinds.length) throw new UserError('Pick at least one kind of data to remove.');
    const res = await redactPdf(ctx.files[0], (pt) => findPii(pt.text, kinds), { dpi: 200, color: '#000000', wipe: !!ctx.opts.wipe }, ctx);
    return [{
      ...pdfOut(`${baseName(ctx.files[0].name)}_redacted`, res.bytes),
      note: `${res.total} item${res.total === 1 ? '' : 's'} removed on page${res.pages.length === 1 ? '' : 's'} ${pageList(res.pages)}`,
      details: [...res.counts].map(([k, n]) => [PII_LABELS[k as PiiKind], String(n)]),
    }];
  },
};

/** Text of a PDF string object, or ''. */
const str = (v: unknown) => (v instanceof PDFString || v instanceof PDFHexString ? v.decodeText() : '');

export const privacyScan: Tool = {
  id: 'privacy-scan', name: 'Privacy risk scanner', category: 'security', icon: I.scanEye, color: '#b91c1c',
  desc: 'Check a PDF for Aadhaar, PAN and card numbers, contact details and hidden metadata before you share it.',
  input: 'pdf', action: 'Scan PDF', keywords: 'privacy audit check leak pii metadata hidden data before sharing aadhaar pan',
  async run({ files, progress, signal }) {
    const r = await openForRender(files[0]);
    const found = new Map<PiiKind, { n: number; pages: Set<number>; samples: Set<string> }>();
    let textChars = 0;
    try {
      for (let i = 1; i <= r.numPages; i++) {
        throwIfAborted(signal);
        progress((i / r.numPages) * 0.8, `Scanning page ${i} of ${r.numPages}`);
        const pt = await readPageText(await r.getPage(i));
        textChars += pt.text.trim().length;
        for (const h of findPii(pt.text)) {
          const e = found.get(h.kind) ?? { n: 0, pages: new Set(), samples: new Set() };
          e.n++; e.pages.add(i); if (e.samples.size < 3) e.samples.add(mask(h.value));
          found.set(h.kind, e);
        }
      }
    } finally { r.loadingTask.destroy(); }

    const doc = await loadPdf(files[0]);
    const meta: [string, string | undefined][] = [
      ['Title', doc.getTitle()], ['Author', doc.getAuthor()], ['Subject', doc.getSubject()], ['Keywords', doc.getKeywords()],
      ['Created with', doc.getCreator()], ['Producer', doc.getProducer()],
      ['Created', doc.getCreationDate()?.toLocaleString()], ['Modified', doc.getModificationDate()?.toLocaleString()],
    ];
    const metaSet = meta.filter(([, v]) => v && String(v).trim());
    const xmp = !!doc.catalog.get(PDFName.of('Metadata'));
    let scripts = 0, links = 0, comments = 0, attachments = 0;
    const domains = new Set<string>();
    for (const [, obj] of doc.context.enumerateIndirectObjects()) {
      const dict = obj instanceof PDFDict ? obj : obj instanceof PDFStream ? obj.dict : null;
      if (!dict) continue;
      if (dict.get(PDFName.of('S')) === PDFName.of('JavaScript') || dict.get(PDFName.of('JS'))) scripts++;
      const type = dict.get(PDFName.of('Type')), sub = dict.get(PDFName.of('Subtype'));
      if (type === PDFName.of('EmbeddedFile')) attachments++;
      if (sub === PDFName.of('Link')) {
        const a = dict.lookupMaybe(PDFName.of('A'), PDFDict);
        const uri = a ? str(a.lookup(PDFName.of('URI'))) : '';
        if (uri) { links++; try { domains.add(new URL(uri).hostname || uri); } catch { domains.add(uri.slice(0, 40)); } }
      }
      if (sub === PDFName.of('Text') || sub === PDFName.of('FreeText') || sub === PDFName.of('Highlight')) if (str(dict.lookup(PDFName.of('Contents')))) comments++;
    }
    const form = doc.getForm().getFields();
    const filled = form.filter((f: any) => (typeof f.getText === 'function' && f.getText()) || (typeof f.isChecked === 'function' && f.isChecked())).length;

    const serious = (['aadhaar', 'pan', 'card'] as PiiKind[]).some((k) => found.has(k));
    const moderate = found.size > 0 || metaSet.some(([k]) => k === 'Author') || attachments > 0 || scripts > 0 || filled > 0;
    const risk = serious ? 'High' : moderate ? 'Medium' : 'Low';

    const details: [string, string][] = [['Risk', risk]];
    if (found.size) for (const k of KINDS) { const e = found.get(k); if (e) details.push([PII_LABELS[k], `${e.n} on page${e.pages.size === 1 ? '' : 's'} ${pageList([...e.pages])}\n${[...e.samples].join(', ')}`]); }
    else details.push(['Personal data', textChars ? 'None found' : 'No text layer (scanned pages): run OCR PDF, then scan again']);
    details.push(['Metadata', metaSet.length ? metaSet.map(([k, v]) => `${k}: ${v}`).join('\n') : 'None']);
    if (xmp) details.push(['XMP metadata', 'Present (may repeat the fields above and editing history)']);
    if (filled) details.push(['Form answers', `${filled} filled field${filled === 1 ? '' : 's'}`]);
    if (comments) details.push(['Comments', `${comments} annotation${comments === 1 ? '' : 's'} with text`]);
    if (links) details.push(['Web links', `${links} → ${[...domains].slice(0, 5).join(', ')}`]);
    if (attachments) details.push(['Attachments', `${attachments} embedded file${attachments === 1 ? '' : 's'}`]);
    if (scripts) details.push(['JavaScript', `${scripts} script${scripts === 1 ? '' : 's'}`]);

    const advice = [
      found.size ? '- Remove personal data with Auto-redact PII (or Redact PDF for names).' : '',
      metaSet.length || xmp ? '- Remove metadata with Edit metadata › Remove all metadata.' : '',
      filled ? '- Check the filled form answers are meant to be shared.' : '',
      scripts ? '- JavaScript can run when the PDF opens. Flatten or print to PDF to drop it.' : '',
    ].filter(Boolean);
    const report = [`Privacy report: ${files[0].name}`, `Scanned ${new Date().toLocaleString()} on this device. Nothing was uploaded.`, '',
      ...details.map(([k, v]) => `${k}:\n  ${v.replace(/\n/g, '\n  ')}`), '', advice.length ? 'What to do:' : 'Nothing to fix.', ...advice].join('\n');
    return [{
      name: safeName(`${baseName(files[0].name)}_privacy_report.txt`), mime: 'text/plain', bytes: new TextEncoder().encode(report + '\n'),
      note: `Risk: ${risk}. ${found.size ? 'Personal data found.' : 'No personal data found in the text.'}`, details,
    }];
  },
};

export const redactionCheck: Tool = {
  id: 'redaction-check', name: 'Redaction checker', category: 'security', icon: I.shieldAlert, color: '#9f1239',
  desc: 'Check whether blacked-out text in a PDF is really gone or can still be copied out.',
  input: 'pdf', action: 'Check redactions', keywords: 'verify blackout black box hidden text leak recoverable redacted',
  async run({ files, progress, signal }) {
    const r = await openForRender(files[0]);
    const hidden: { page: number; text: string }[] = [];
    let pending = 0, textPages = 0;
    try {
      for (let i = 1; i <= r.numPages; i++) {
        throwIfAborted(signal);
        progress(i / r.numPages, `Checking page ${i} of ${r.numPages}`);
        const page = await r.getPage(i);
        const pt = await readPageText(page);
        if (pt.text.trim()) textPages++;
        pending += (await page.getAnnotations()).filter((a: any) => a.subtype === 'Redact').length;
        if (!pt.items.length) continue;
        const scale = 1.5;
        const canvas = await renderPage(r, i, scale);
        const vp = page.getViewport({ scale });
        const k = canvas.width / vp.width;
        const px = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height).data;
        let run = '';
        for (const it of pt.items) {
          let covered = false;
          if (it.str.trim()) {
            const b = quadToRect(vp, itemQuad(it), 0);
            const x0 = Math.max(0, Math.round(b.x * k)), x1 = Math.min(canvas.width, Math.round((b.x + b.w) * k));
            const y0 = Math.max(0, Math.round((b.y + b.h * 0.15) * k)), y1 = Math.min(canvas.height, Math.round((b.y + b.h * 0.85) * k));
            if (x1 - x0 >= 4 && y1 - y0 >= 5) {
              // Visible text always has glyph edges; a flat colour means something covers it.
              let n = 0, sum = 0, sq = 0;
              for (let y = y0; y < y1; y += 2) for (let x = x0; x < x1; x += 2) {
                const o = (y * canvas.width + x) * 4;
                const l = 0.2126 * px[o] + 0.7152 * px[o + 1] + 0.0722 * px[o + 2];
                n++; sum += l; sq += l * l;
              }
              const mean = sum / n;
              covered = n > 4 && Math.sqrt(Math.max(0, sq / n - mean * mean)) < 4;
            }
          }
          if (covered) run += (run ? ' ' : '') + it.str.trim();
          else if (run && it.str.trim()) { hidden.push({ page: i, text: run }); run = ''; }
        }
        if (run) hidden.push({ page: i, text: run });
        canvas.width = canvas.height = 0;
        await yieldUI();
      }
    } finally { r.loadingTask.destroy(); }

    const pages = [...new Set(hidden.map((h) => h.page))];
    const details: [string, string][] = [];
    let note: string;
    if (hidden.length) {
      note = `Not safe: text under ${hidden.length} covered area${hidden.length === 1 ? '' : 's'} can still be copied out.`;
      details.push(['Pages', pageList(pages)]);
      hidden.slice(0, 6).forEach((h) => details.push([`Page ${h.page}`, h.text.length > 80 ? `${h.text.slice(0, 80)}…` : h.text]));
      details.push(['Fix', 'Run Redact PDF with these words to remove them for real']);
    } else if (!textPages) {
      note = 'No text layer found: this file is image-only, so covered areas cannot hide copyable text.';
    } else {
      note = 'Looks safe: no hidden text was found under boxes or covered areas.';
    }
    if (pending) details.push(['Unapplied redactions', `${pending} redaction mark${pending === 1 ? ' was' : 's were'} added but never applied`]);
    const report = [`Redaction check: ${files[0].name}`, note, '', ...hidden.map((h) => `Page ${h.page}: ${h.text}`)].join('\n');
    return [{ name: safeName(`${baseName(files[0].name)}_redaction_check.txt`), mime: 'text/plain', bytes: new TextEncoder().encode(report + '\n'), note, details }];
  },
};

export const fingerprint: Tool = {
  id: 'fingerprint', name: 'File fingerprint', category: 'security', icon: I.key, color: '#0f766e',
  desc: 'Get the SHA-256, SHA-1 and MD5 hashes of any file to check it hasn’t changed.',
  input: 'any', multiple: true, action: 'Calculate hashes', keywords: 'hash checksum sha256 sha1 md5 integrity verify fingerprint',
  fields: [{ type: 'text', key: 'expect', label: 'Compare with (optional)', default: '', placeholder: 'Paste a hash to check it matches' }],
  async run({ files, opts, progress, signal }) {
    const rows: { name: string; size: number; md5: string; sha1: string; sha256: string }[] = [];
    for (let i = 0; i < files.length; i++) {
      throwIfAborted(signal);
      progress(i / files.length, `Hashing ${files[i].name}`);
      const b = await files[i].bytes();
      rows.push({ name: files[i].name, size: b.length, sha256: await digest('SHA-256', b), sha1: await digest('SHA-1', b), md5: await digest('MD5', b) });
      await yieldUI();
    }
    const expect = String(opts.expect ?? '').trim().toLowerCase().replace(/\s+/g, '');
    let note = `${files.length} file${files.length === 1 ? '' : 's'} hashed`;
    if (expect) {
      const hit = rows.find((r) => [r.sha256, r.sha1, r.md5].includes(expect));
      note = hit ? `Match: the hash belongs to ${hit.name}.` : 'No match: none of the files has that hash.';
    }
    const details: [string, string][] = files.length === 1
      ? [['SHA-256', rows[0].sha256], ['SHA-1', rows[0].sha1], ['MD5', rows[0].md5], ['Size', `${formatBytesPlain(rows[0].size)} (${rows[0].size.toLocaleString()} bytes)`]]
      : rows.map((r) => [r.name, r.sha256]);
    const text = ['# SHA-256', ...rows.map((r) => `${r.sha256}  ${r.name}`), '', '# SHA-1', ...rows.map((r) => `${r.sha1}  ${r.name}`), '', '# MD5', ...rows.map((r) => `${r.md5}  ${r.name}`)].join('\n');
    const out: Output = { name: safeName(files.length === 1 ? `${baseName(files[0].name)}_hashes.txt` : 'hashes.txt'), mime: 'text/plain', bytes: new TextEncoder().encode(text + '\n'), note, details };
    return [out];
  },
};
