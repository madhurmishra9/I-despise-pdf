import { degrees } from '@cantoo/pdf-lib';
import { baseName, pdfOut } from '../lib/files';
import { signPanel } from '../ui/signpanel';
import { loadPdf, pageFrame, savePdf } from './common';
import { I } from './icons';
import type { Tool } from './types';

export const sign: Tool = {
  id: 'sign', name: 'Sign PDF', category: 'edit', icon: I.sign, color: '#0284c7',
  desc: 'Draw, type or upload your signature and place it on the page.',
  input: 'pdf', action: 'Apply signature', keywords: 'signature esign autograph fill',
  panel: (files) => signPanel(files[0]),
  async run({ files, custom }) {
    const s = await custom;
    const doc = await loadPdf(files[0]);
    const img = await doc.embedPng(s.png);
    const targets = s.all ? doc.getPageIndices() : [s.page];
    for (const i of targets) {
      const page = doc.getPage(i);
      const fr = pageFrame(page);
      const w = s.box.w * fr.width;
      const hh = w * s.aspect;
      const vx = s.box.x * fr.width;
      const vy = fr.height - s.box.y * fr.height - hh;
      const o = fr.toPage(vx, vy);
      page.drawImage(img, { x: o.x, y: o.y, width: w, height: hh, rotate: degrees(fr.angle) });
    }
    return [pdfOut(`${baseName(files[0].name)}_signed`, await savePdf(doc))];
  },
};
