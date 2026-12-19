import { BlendMode, degrees, LineCapStyle, StandardFonts, type PDFFont, type PDFImage } from '@cantoo/pdf-lib';
import {
  arrowHeadPath, HIGHLIGHT_OPACITY, LINE_HEIGHT, shapePath, TEXT_BASELINE, textLines, type Ann, type EditState, type FontId,
} from '../lib/annot';
import { baseName, pdfOut } from '../lib/files';
import { editorPanel } from '../ui/editor';
import { encodable, hexToRgb, loadPdf, pageFrame, savePdf, throwIfAborted, yieldUI } from './common';
import { I } from './icons';
import { openForRender, rasterizePdf } from './raster';
import type { Tool } from './types';

const FONTS: Record<FontId, [StandardFonts, StandardFonts]> = {
  sans: [StandardFonts.Helvetica, StandardFonts.HelveticaBold],
  serif: [StandardFonts.TimesRoman, StandardFonts.TimesRomanBold],
  mono: [StandardFonts.Courier, StandardFonts.CourierBold],
};

/** Scale an annotation from the editor's page size to the PDF's frame (normally 1:1). */
function scaleAnn(a: Ann, kx: number, ky: number): Ann {
  if (kx === 1 && ky === 1) return a;
  const c = JSON.parse(JSON.stringify(a)) as Ann;
  switch (c.kind) {
    case 'draw': c.pts = c.pts.map((v, i) => v * (i % 2 ? ky : kx)); c.width *= kx; break;
    case 'line': case 'arrow': c.x1 *= kx; c.x2 *= kx; c.y1 *= ky; c.y2 *= ky; c.width *= kx; break;
    case 'text': c.x *= kx; c.y *= ky; c.size *= ky; break;
    default: c.x *= kx; c.y *= ky; c.w *= kx; c.h *= ky; if ('width' in c) c.width *= kx;
  }
  return c;
}

export const editPdf: Tool = {
  id: 'edit-pdf', name: 'Edit PDF', category: 'edit', icon: I.editPdf, color: '#e11d48',
  desc: 'Change existing text, add text, drawings, highlights, shapes, images and whiteout.',
  input: 'pdf', action: 'Save edits', keywords: 'editor annotate text write draw highlight shape image whiteout redact change modify fill',
  panel: (files) => editorPanel(files[0]),
  fields: [
    { type: 'checkbox', key: 'burnIn', label: 'Permanently remove covered content (edited pages become images)', default: false },
  ],
  note: 'Whiteout and Edit text hide the original visually. To make sure hidden text can’t be copied or recovered, tick “Permanently remove covered content”.',
  async run({ files, custom, opts, progress, signal }) {
    const st = (await custom) as EditState;
    const doc = await loadPdf(files[0]);
    const fonts = new Map<string, PDFFont>();
    const font = async (f: FontId, bold: boolean) => {
      const key = `${f}${bold ? 'b' : ''}`;
      if (!fonts.has(key)) fonts.set(key, await doc.embedFont(FONTS[f][bold ? 1 : 0]));
      return fonts.get(key)!;
    };
    const imgs = new Map<number, PDFImage>();
    for (const [id, im] of Object.entries(st.images)) {
      imgs.set(+id, im.mime === 'image/jpeg' ? await doc.embedJpg(im.bytes) : await doc.embedPng(im.bytes));
    }

    const pages = [...new Set(st.anns.map((a) => a.page))].sort((a, b) => a - b);
    for (let n = 0; n < pages.length; n++) {
      throwIfAborted(signal);
      progress(n / pages.length * (opts.burnIn ? 0.4 : 0.9), `Applying edits to page ${pages[n] + 1}`);
      const page = doc.getPage(pages[n]);
      const fr = pageFrame(page);
      const [ew, eh] = st.sizes[pages[n]] ?? [fr.width, fr.height];
      const kx = fr.width / ew, ky = fr.height / eh;
      const rot = degrees(fr.angle);
      // Origin of the editor's top-left, y-down space (drawSvgPath flips y for us).
      const o = fr.toPage(0, fr.height);
      const svgOpts = { x: o.x, y: o.y, rotate: rot };

      for (const raw of st.anns.filter((a) => a.page === pages[n])) {
        const a = scaleAnn(raw, kx, ky);
        switch (a.kind) {
          case 'whiteout':
            page.drawSvgPath(shapePath(a), { ...svgOpts, color: hexToRgb(a.fill ?? '#ffffff') });
            break;
          case 'highlight':
            page.drawSvgPath(shapePath(a), { ...svgOpts, color: hexToRgb(a.color), opacity: HIGHLIGHT_OPACITY, blendMode: BlendMode.Multiply });
            break;
          case 'rect': case 'ellipse': case 'line': case 'draw':
            page.drawSvgPath(shapePath(a), { ...svgOpts, borderColor: hexToRgb(a.color), borderWidth: a.width, borderLineCap: LineCapStyle.Round });
            break;
          case 'arrow':
            page.drawSvgPath(shapePath(a), { ...svgOpts, borderColor: hexToRgb(a.color), borderWidth: a.width, borderLineCap: LineCapStyle.Round });
            page.drawSvgPath(arrowHeadPath(a), { ...svgOpts, color: hexToRgb(a.color), borderColor: hexToRgb(a.color), borderWidth: a.width * 0.5 });
            break;
          case 'image': {
            const img = imgs.get(a.img);
            if (!img) break;
            const p = fr.toPage(a.x, fr.height - a.y - a.h);
            page.drawImage(img, { x: p.x, y: p.y, width: a.w, height: a.h, rotate: rot });
            break;
          }
          case 'text': {
            const f = await font(a.font, a.bold);
            textLines(a).forEach((line, i) => {
              if (!line) return;
              const p = fr.toPage(a.x, fr.height - (a.y + a.size * (TEXT_BASELINE + i * LINE_HEIGHT)));
              page.drawText(encodable(f, line), { x: p.x, y: p.y, size: a.size, font: f, color: hexToRgb(a.color), rotate: rot });
            });
            break;
          }
        }
      }
      await yieldUI();
    }

    let bytes = await savePdf(doc);
    if (opts.burnIn) {
      // Re-draw the edited pages as images so covered content is really gone.
      const rendered = await openForRender({ ...files[0], name: files[0].name, bytes: async () => bytes });
      try {
        const flat = await rasterizePdf(rendered, { dpi: 200, quality: 0.9, pages }, (f, l) => progress(0.4 + f * 0.5, l), signal);
        const out = await loadPdf(bytes);
        const src = await loadPdf(flat);
        const copied = await out.copyPages(src, src.getPageIndices());
        pages.forEach((pi, i) => { out.removePage(pi); out.insertPage(pi, copied[i]); });
        bytes = await savePdf(out);
      } finally { rendered.loadingTask.destroy(); }
    }
    progress(1);
    const count = st.anns.length;
    return [{ ...pdfOut(`${baseName(files[0].name)}_edited`, bytes), note: `${count} edit${count === 1 ? '' : 's'} on ${pages.length} page${pages.length === 1 ? '' : 's'}` }];
  },
};
