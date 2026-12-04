import { h, icon, toast } from '../lib/dom';
import { loadImage, type InputFile } from '../lib/files';
import { canvasToBytes, openPdf, renderThumb, isPasswordError, type PdfJsDoc } from '../lib/pdfjs';
import { UserError } from '../tools/common';
import { I } from '../tools/icons';
import type { CustomPanel } from '../tools/types';

/** Crop a canvas to its non-transparent pixels. */
function trim(src: HTMLCanvasElement): HTMLCanvasElement | null {
  const ctx = src.getContext('2d')!;
  const { width: w, height: hh } = src;
  const d = ctx.getImageData(0, 0, w, hh).data;
  let x0 = w, y0 = hh, x1 = -1, y1 = -1;
  for (let y = 0; y < hh; y++) for (let x = 0; x < w; x++) {
    if (d[(y * w + x) * 4 + 3] > 8) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  }
  if (x1 < 0) return null;
  const pad = 6;
  x0 = Math.max(0, x0 - pad); y0 = Math.max(0, y0 - pad); x1 = Math.min(w - 1, x1 + pad); y1 = Math.min(hh - 1, y1 + pad);
  const out = document.createElement('canvas');
  out.width = x1 - x0 + 1; out.height = y1 - y0 + 1;
  out.getContext('2d')!.drawImage(src, x0, y0, out.width, out.height, 0, 0, out.width, out.height);
  return out;
}

function drawPad(color: () => string) {
  const c = h('canvas', { class: 'sign-pad', 'aria-label': 'Draw your signature here' });
  const dpr = Math.min(window.devicePixelRatio || 1, 3);
  let ctx: CanvasRenderingContext2D, drawing = false, last: [number, number] | null = null, dirty = false;
  const size = () => {
    const r = c.getBoundingClientRect();
    if (!r.width) return;
    c.width = Math.round(r.width * dpr); c.height = Math.round(r.height * dpr);
    ctx = c.getContext('2d')!;
    ctx.scale(dpr, dpr);
    ctx.lineCap = ctx.lineJoin = 'round';
    dirty = false;
  };
  const pos = (e: PointerEvent): [number, number] => { const r = c.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  c.addEventListener('pointerdown', (e) => { if (!ctx) size(); drawing = true; last = pos(e); c.setPointerCapture(e.pointerId); e.preventDefault(); });
  c.addEventListener('pointermove', (e) => {
    if (!drawing || !last) return;
    const p = pos(e);
    ctx.strokeStyle = color();
    ctx.lineWidth = 2.6 * (e.pressure && e.pointerType === 'pen' ? 0.6 + e.pressure : 1);
    ctx.beginPath(); ctx.moveTo(...last); ctx.lineTo(...p); ctx.stroke();
    last = p; dirty = true;
  });
  const stop = () => { drawing = false; last = null; c.dispatchEvent(new Event('change')); };
  c.addEventListener('pointerup', stop);
  c.addEventListener('pointercancel', stop);
  return { el: c, size, clear: () => { size(); c.dispatchEvent(new Event('change')); }, get: () => (dirty ? trim(c) : null) };
}

function typedSignature(text: string, color: string): HTMLCanvasElement | null {
  if (!text.trim()) return null;
  const c = document.createElement('canvas');
  const font = '96px "Snell Roundhand", "Segoe Script", "Brush Script MT", "Dancing Script", cursive';
  const ctx = c.getContext('2d')!;
  ctx.font = font;
  c.width = Math.ceil(ctx.measureText(text).width + 40); c.height = 150;
  const x = c.getContext('2d')!;
  x.font = font; x.fillStyle = color; x.textBaseline = 'middle';
  x.fillText(text, 20, 75);
  return trim(c);
}

export async function signPanel(file: InputFile): Promise<CustomPanel> {
  let doc: PdfJsDoc;
  try { doc = await openPdf(await file.bytes()); }
  catch (e) { throw new UserError(isPasswordError(e) ? `"${file.name}" is password-protected. Open it with "Unlock PDF" first.` : `"${file.name}" could not be read as a PDF.`); }

  let mode: 'draw' | 'type' | 'image' = 'draw';
  let ink = '#0b1f66';
  let sig: HTMLCanvasElement | null = null;
  let pageNo = 1;
  // Placement as fractions of the visible page.
  const box = { x: 0.55, y: 0.78, w: 0.32 };

  const pad = drawPad(() => ink);
  const typed = h('input', { class: 'input sig-typed', type: 'text', placeholder: 'Type your name', autocomplete: 'name' });
  const imgInput = h('input', { type: 'file', accept: 'image/png,image/jpeg,image/webp', class: 'visually-hidden', id: 'sig-img' });
  let uploaded: HTMLCanvasElement | null = null;

  const preview = h('div', { class: 'sign-stage' });
  const pageImg = h('div', { class: 'sign-page' }, h('div', { class: 'spinner' }));
  const overlay = h('div', { class: 'sign-overlay', hidden: true }, h('span', { class: 'resize', 'aria-hidden': 'true' }));
  preview.append(pageImg, overlay);
  const pageLabel = h('span', { class: 'muted small' });

  const updateSig = () => {
    sig = mode === 'draw' ? pad.get() : mode === 'type' ? typedSignature(typed.value, ink) : uploaded;
    overlay.hidden = !sig;
    overlay.style.backgroundImage = sig ? `url(${sig.toDataURL('image/png')})` : '';
    place();
  };
  const place = () => {
    if (!sig) return;
    const r = pageImg.getBoundingClientRect();
    if (!r.width) return;
    const ar = sig.height / sig.width;
    const hFrac = (box.w * r.width * ar) / r.height;
    box.x = Math.min(Math.max(0, box.x), 1 - box.w);
    box.y = Math.min(Math.max(0, box.y), Math.max(0, 1 - hFrac));
    Object.assign(overlay.style, {
      left: `${box.x * 100}%`, top: `${box.y * 100}%`, width: `${box.w * 100}%`, height: `${hFrac * 100}%`,
    });
  };
  const showPage = async () => {
    pageLabel.textContent = `Page ${pageNo} of ${doc.numPages}`;
    const c = await renderThumb(doc, pageNo, Math.min(560, window.innerWidth - 48));
    c.className = 'sign-canvas';
    pageImg.replaceChildren(c);
    requestAnimationFrame(place);
  };

  // Drag to move, drag the corner to resize.
  let drag: { mode: 'move' | 'resize'; sx: number; sy: number; bx: number; by: number; bw: number } | null = null;
  overlay.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    overlay.setPointerCapture(e.pointerId);
    drag = { mode: (e.target as HTMLElement).classList.contains('resize') ? 'resize' : 'move', sx: e.clientX, sy: e.clientY, bx: box.x, by: box.y, bw: box.w };
  });
  overlay.addEventListener('pointermove', (e) => {
    if (!drag) return;
    const r = pageImg.getBoundingClientRect();
    const dx = (e.clientX - drag.sx) / r.width, dy = (e.clientY - drag.sy) / r.height;
    if (drag.mode === 'move') { box.x = drag.bx + dx; box.y = drag.by + dy; }
    else box.w = Math.min(0.95, Math.max(0.06, drag.bw + dx));
    place();
  });
  overlay.addEventListener('pointerup', () => { drag = null; });
  overlay.addEventListener('touchmove', (e) => e.preventDefault(), { passive: false });
  pageImg.addEventListener('click', (e) => {
    if (!sig) return;
    const r = pageImg.getBoundingClientRect();
    box.x = (e.clientX - r.left) / r.width - box.w / 2;
    box.y = (e.clientY - r.top) / r.height - 0.03;
    place();
  });

  pad.el.addEventListener('change', updateSig);
  typed.addEventListener('input', updateSig);
  imgInput.addEventListener('change', async () => {
    const f = imgInput.files?.[0];
    if (!f) return;
    try {
      const img = await loadImage(f);
      const c = document.createElement('canvas');
      const k = Math.min(1, 1200 / img.naturalWidth);
      c.width = img.naturalWidth * k; c.height = img.naturalHeight * k;
      const ctx = c.getContext('2d')!;
      ctx.drawImage(img, 0, 0, c.width, c.height);
      // Make a white paper background transparent.
      const d = ctx.getImageData(0, 0, c.width, c.height);
      for (let i = 0; i < d.data.length; i += 4) if (d.data[i] > 225 && d.data[i + 1] > 225 && d.data[i + 2] > 225) d.data[i + 3] = 0;
      ctx.putImageData(d, 0, 0);
      uploaded = trim(c) ?? c;
      imgName.textContent = f.name;
      updateSig();
    } catch { toast('Could not read that image', 'error'); }
  });
  const imgName = h('span', { class: 'muted small' }, 'PNG or JPG of your signature');

  const panes = {
    draw: h('div', { class: 'sign-pane' }, pad.el, h('div', { class: 'row' },
      h('button', { class: 'chip', onclick: pad.clear }, icon(I.undo, 14), 'Clear'),
      h('span', { class: 'muted small' }, 'Sign with your finger'))),
    type: h('div', { class: 'sign-pane', hidden: true }, typed),
    image: h('div', { class: 'sign-pane', hidden: true }, h('label', { class: 'btn secondary', for: 'sig-img' }, icon(I.upload, 18), 'Choose image'), imgInput, imgName),
  };
  const tabs = h('div', { class: 'segmented', role: 'tablist' }, ...(['draw', 'type', 'image'] as const).map((m) =>
    h('button', { role: 'tab', class: m === mode ? 'on' : '', 'aria-selected': String(m === mode), onclick: (e: Event) => {
      mode = m;
      tabs.querySelectorAll('button').forEach((b) => { b.classList.toggle('on', b === e.currentTarget); b.setAttribute('aria-selected', String(b === e.currentTarget)); });
      (Object.keys(panes) as (keyof typeof panes)[]).forEach((k) => { panes[k].hidden = k !== m; });
      if (m === 'draw') requestAnimationFrame(() => { if (!pad.el.width) pad.size(); });
      updateSig();
    } }, m === 'draw' ? 'Draw' : m === 'type' ? 'Type' : 'Image')));
  const inks = h('div', { class: 'row' }, h('span', { class: 'small' }, 'Ink'), ...['#0b1f66', '#111111', '#b91c1c'].map((c) =>
    h('button', { class: 'swatch' + (c === ink ? ' on' : ''), style: `background:${c}`, 'aria-label': `Ink ${c}`, onclick: (e: Event) => {
      ink = c;
      inks.querySelectorAll('.swatch').forEach((s) => s.classList.toggle('on', s === e.currentTarget));
      if (mode === 'type') updateSig();
    } })));

  const allPages = h('input', { type: 'checkbox', id: 'sig-all' });
  const nav = h('div', { class: 'row between' },
    h('button', { class: 'icon-btn', 'aria-label': 'Previous page', onclick: () => { if (pageNo > 1) { pageNo--; showPage(); } } }, icon(I.back, 18)),
    pageLabel,
    h('button', { class: 'icon-btn flip', 'aria-label': 'Next page', onclick: () => { if (pageNo < doc.numPages) { pageNo++; showPage(); } } }, icon(I.back, 18)),
  );

  const el = h('div', { class: 'panel sign' },
    h('h3', { class: 'section-title' }, '1. Create your signature'),
    tabs, inks, panes.draw, panes.type, panes.image,
    h('h3', { class: 'section-title' }, '2. Place it'),
    h('p', { class: 'muted small' }, 'Tap the page to place your signature, drag to move it, drag the corner to resize.'),
    nav, preview,
    h('label', { class: 'check-row' }, allPages, h('span', null, 'Sign every page in the same spot')),
  );
  const ro = new ResizeObserver(() => place());
  ro.observe(preview);
  requestAnimationFrame(() => { pad.size(); showPage(); });

  return {
    el,
    state: async () => {
      if (!sig) throw new UserError('Create your signature first.');
      return { png: await canvasToBytes(sig, 'image/png'), page: pageNo - 1, box: { ...box, h: (box.w * sig.height / sig.width) }, aspect: sig.height / sig.width, all: allPages.checked };
    },
    destroy: () => { ro.disconnect(); doc.loadingTask.destroy(); },
  };
}
