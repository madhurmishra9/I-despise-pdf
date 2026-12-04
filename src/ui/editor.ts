import {
  annBBox, arrowHeadPath, FONT_CSS, HIGHLIGHT_OPACITY, isBox, LINE_HEIGHT, moveAnn, normalizeBox, shapePath, TEXT_BASELINE, textLines,
  type Ann, type BoxAnn, type EditImage, type EditState, type FontId, type ImageAnn, type TextAnn,
} from '../lib/annot';
import { h, icon, toast } from '../lib/dom';
import { loadImage, type InputFile } from '../lib/files';
import { canvasToBytes, isPasswordError, openPdf, pdfjs, renderPage, type PdfJsDoc } from '../lib/pdfjs';
import { haptic } from '../lib/settings';
import { UserError } from '../tools/common';
import { I } from '../tools/icons';
import type { CustomPanel } from '../tools/types';

type ToolId = 'select' | 'edittext' | 'text' | 'draw' | 'highlight' | 'rect' | 'ellipse' | 'line' | 'arrow' | 'whiteout' | 'image';

const TOOLS: { id: ToolId; label: string; icon: string; hint: string }[] = [
  { id: 'select', label: 'Select', icon: I.cursor, hint: 'Tap an item to select it, drag to move it, drag the round handle to resize. Tap selected text to change it.' },
  { id: 'edittext', label: 'Edit text', icon: I.textEdit, hint: 'Tap a line of the PDF’s own text to rewrite it. The original is covered and your new text is placed exactly on top.' },
  { id: 'text', label: 'Add text', icon: I.type, hint: 'Tap anywhere on the page to type new text.' },
  { id: 'draw', label: 'Draw', icon: I.pen, hint: 'Draw freehand with your finger, pen or mouse.' },
  { id: 'highlight', label: 'Highlight', icon: I.highlight, hint: 'Drag across text to highlight it.' },
  { id: 'rect', label: 'Box', icon: I.square, hint: 'Drag to draw a rectangle.' },
  { id: 'ellipse', label: 'Circle', icon: I.circle, hint: 'Drag to draw an ellipse.' },
  { id: 'line', label: 'Line', icon: I.line, hint: 'Drag to draw a straight line.' },
  { id: 'arrow', label: 'Arrow', icon: I.arrow, hint: 'Drag to draw an arrow.' },
  { id: 'whiteout', label: 'Whiteout', icon: I.eraser, hint: 'Drag over anything you want to hide. It is covered with a box in the page’s background colour.' },
  { id: 'image', label: 'Image', icon: I.image, hint: 'Pick a picture, then drag it into place and resize it.' },
];

const COLORS = ['#111827', '#2563eb', '#dc2626', '#16a34a', '#facc15', '#f97316', '#7c3aed', '#ffffff'];
const WIDTHS: [number, string][] = [[1.5, 'Thin'], [3, 'Medium'], [6, 'Thick']];
const SIZES = [8, 10, 12, 14, 16, 18, 24, 32, 48, 72];
const ZOOMS = [1, 1.5, 2, 3];
const SVG = 'http://www.w3.org/2000/svg';

function s<K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number | undefined> = {}, ...kids: Node[]): SVGElementTagNameMap[K] {
  const el = document.createElementNS(SVG, tag);
  for (const [k, v] of Object.entries(attrs)) if (v !== undefined) el.setAttribute(k, String(v));
  el.append(...kids);
  return el;
}

const measureCtx = document.createElement('canvas').getContext('2d')!;
function measure(a: TextAnn, line: string) {
  measureCtx.font = `${a.bold ? 'bold ' : ''}100px ${FONT_CSS[a.font]}`;
  return (measureCtx.measureText(line).width / 100) * a.size;
}

type Pt = { x: number; y: number };
type Drag =
  | { mode: 'move'; id: number; last: Pt; moved: boolean; wasSelected: boolean }
  | { mode: 'resize'; id: number; handle: string; start: Pt; orig: Ann }
  | { mode: 'create'; id: number; start: Pt }
  | { mode: 'pan'; sx: number; sy: number; sl: number; st: number };

type TextItem = { str: string; x: number; base: number; w: number; size: number; font: FontId };

export async function editorPanel(file: InputFile): Promise<CustomPanel> {
  let doc: PdfJsDoc;
  try { doc = await openPdf(await file.bytes()); }
  catch (e) { throw new UserError(isPasswordError(e) ? `"${file.name}" is password-protected. Open it with "Unlock PDF" first.` : `"${file.name}" could not be read as a PDF.`); }

  // ---------- state ----------
  let drag: Drag | null = null;
  let tool: ToolId = 'select';
  let anns: Ann[] = [];
  const images: Record<number, EditImage & { url: string; aspect: number }> = {};
  const sizes: Record<number, [number, number]> = {};
  let nextId = 1;
  let sel: number | null = null;
  let editing: number | null = null;
  let undoStack: string[] = [];
  let redoStack: string[] = [];
  let pageIdx = 0;
  let W = 612, H = 792;
  let zoom = 1;
  let canvas: HTMLCanvasElement | null = null;
  let renderToken = 0;
  const textCache = new Map<number, TextItem[]>();
  const colorFor: Record<string, string> = { text: '#111827', draw: '#2563eb', highlight: '#facc15', shape: '#dc2626' };
  let width = 3;
  let textStyle = { size: 14, font: 'sans' as FontId, bold: false };

  const byId = (id: number | null) => anns.find((a) => a.id === id);
  const colorKey = (k: string) => (k === 'text' || k === 'edittext' ? 'text' : k === 'draw' ? 'draw' : k === 'highlight' ? 'highlight' : 'shape');
  const snapshot = () => { undoStack.push(JSON.stringify(anns)); if (undoStack.length > 100) undoStack.shift(); redoStack = []; syncButtons(); };

  // ---------- DOM ----------
  const svg = s('svg', { class: 'ed-svg', 'aria-label': 'Page editor' });
  const ta = h('textarea', { class: 'ed-textarea', hidden: true, spellcheck: true, 'aria-label': 'Text', rows: 1 });
  const stage = h('div', { class: 'ed-stage' }, svg, ta);
  const scroller = h('div', { class: 'ed-scroll' }, stage);
  const hint = h('p', { class: 'muted small ed-hint' });
  const imgInput = h('input', { type: 'file', accept: 'image/png,image/jpeg,image/webp,image/gif', class: 'visually-hidden', id: 'ed-img' });

  const toolBtns = h('div', { class: 'ed-tools', role: 'toolbar', 'aria-label': 'Editing tools' }, ...TOOLS.map((t) =>
    h('button', { class: 'ed-tool', 'data-tool': t.id, 'aria-pressed': 'false', title: t.label, onclick: () => setTool(t.id) },
      icon(t.icon, 20), h('span', null, t.label))));

  const swatches = h('div', { class: 'row ed-colors', role: 'radiogroup', 'aria-label': 'Colour' }, ...COLORS.map((c) =>
    h('button', { class: 'swatch', style: `background:${c}`, 'data-color': c, role: 'radio', 'aria-label': `Colour ${c}`, onclick: () => setColor(c) })),
  h('input', { type: 'color', class: 'color sm', 'aria-label': 'Custom colour', oninput: (e: Event) => setColor((e.target as HTMLInputElement).value) }));

  const widthSeg = h('div', { class: 'segmented ed-width', role: 'radiogroup', 'aria-label': 'Line width' }, ...WIDTHS.map(([w, l]) =>
    h('button', { 'data-w': w, role: 'radio', onclick: () => setWidth(w) }, l)));

  const sizeSel = h('select', { class: 'input sm', 'aria-label': 'Text size', onchange: () => setText({ size: +sizeSel.value }) },
    ...SIZES.map((v) => h('option', { value: v }, `${v} pt`)));
  const fontSel = h('select', { class: 'input sm', 'aria-label': 'Font', onchange: () => setText({ font: fontSel.value as FontId }) },
    h('option', { value: 'sans' }, 'Sans'), h('option', { value: 'serif' }, 'Serif'), h('option', { value: 'mono' }, 'Mono'));
  const boldBtn = h('button', { class: 'icon-btn sm toggle', 'aria-label': 'Bold', 'aria-pressed': 'false', onclick: () => setText({ bold: !currentText().bold }) }, icon(I.bold, 18));
  const textProps = h('div', { class: 'row ed-textprops' }, fontSel, sizeSel, boldBtn);

  const delBtn = h('button', { class: 'btn secondary sm danger-text', onclick: () => deleteSel() }, icon(I.trash, 16), 'Delete');
  const props = h('div', { class: 'ed-props' }, swatches, widthSeg, textProps, delBtn);

  const undoBtn = h('button', { class: 'icon-btn', 'aria-label': 'Undo', onclick: () => undo() }, icon(I.undo, 20));
  const redoBtn = h('button', { class: 'icon-btn', 'aria-label': 'Redo', onclick: () => redo() }, icon(I.redo, 20));
  const pageLabel = h('span', { class: 'small ed-pagelabel' });
  const prevBtn = h('button', { class: 'icon-btn', 'aria-label': 'Previous page', onclick: () => goPage(pageIdx - 1) }, icon(I.back, 20));
  const nextBtn = h('button', { class: 'icon-btn flip', 'aria-label': 'Next page', onclick: () => goPage(pageIdx + 1) }, icon(I.back, 20));
  const zoomLabel = h('span', { class: 'small ed-zoomlabel' }, '100%');
  const zoomOut = h('button', { class: 'icon-btn', 'aria-label': 'Zoom out', onclick: () => setZoom(-1) }, icon(I.zoomOut, 20));
  const zoomIn = h('button', { class: 'icon-btn', 'aria-label': 'Zoom in', onclick: () => setZoom(1) }, icon(I.zoomIn, 20));
  const nav = h('div', { class: 'ed-nav' },
    h('div', { class: 'row tight' }, undoBtn, redoBtn),
    h('div', { class: 'row tight' }, prevBtn, pageLabel, nextBtn),
    h('div', { class: 'row tight' }, zoomOut, zoomLabel, zoomIn));

  const el = h('div', { class: 'panel editor' }, toolBtns, props, nav, scroller, hint, imgInput);

  // ---------- helpers ----------
  const k = () => stage.clientWidth / W; // CSS px per point
  const pt = (e: PointerEvent) => {
    const r = svg.getBoundingClientRect();
    return { x: ((e.clientX - r.left) / r.width) * W, y: ((e.clientY - r.top) / r.height) * H };
  };
  const currentText = (): typeof textStyle => {
    const a = byId(sel);
    return a?.kind === 'text' ? { size: a.size, font: a.font, bold: a.bold } : textStyle;
  };

  function syncButtons() {
    undoBtn.disabled = !undoStack.length;
    redoBtn.disabled = !redoStack.length;
  }

  function syncProps() {
    const a = byId(sel);
    const kind = a ? (a.kind === 'rect' || a.kind === 'ellipse' || a.kind === 'line' || a.kind === 'arrow' ? 'shape' : a.kind) : tool;
    toolBtns.querySelectorAll<HTMLButtonElement>('.ed-tool').forEach((b) => {
      const on = b.dataset.tool === tool; b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on));
    });
    const showColor = !['select', 'whiteout', 'image'].includes(kind) || (a && !['whiteout', 'image'].includes(a.kind));
    const showWidth = ['draw', 'rect', 'ellipse', 'line', 'arrow', 'shape'].includes(kind);
    const showText = kind === 'text' || kind === 'edittext';
    swatches.hidden = !showColor;
    widthSeg.hidden = !showWidth;
    textProps.hidden = !showText;
    delBtn.hidden = !a;
    const color = a && 'color' in a && !['whiteout', 'image'].includes(a.kind) ? a.color : colorFor[colorKey(kind)];
    swatches.querySelectorAll<HTMLButtonElement>('.swatch').forEach((b) => { const on = b.dataset.color === color; b.classList.toggle('on', on); b.setAttribute('aria-checked', String(on)); });
    const w = a && 'width' in a ? a.width : width;
    widthSeg.querySelectorAll<HTMLButtonElement>('button').forEach((b) => { const on = +b.dataset.w! === w; b.classList.toggle('on', on); b.setAttribute('aria-checked', String(on)); });
    const t = currentText();
    if (!SIZES.includes(Math.round(t.size))) sizeSel.querySelector('.custom')?.remove();
    if (!SIZES.includes(Math.round(t.size))) sizeSel.append(h('option', { value: t.size, class: 'custom' }, `${Math.round(t.size * 10) / 10} pt`));
    sizeSel.value = String(SIZES.includes(Math.round(t.size)) ? Math.round(t.size) : t.size);
    fontSel.value = t.font;
    boldBtn.setAttribute('aria-pressed', String(t.bold));
    boldBtn.classList.toggle('on', t.bold);
    hint.textContent = TOOLS.find((x) => x.id === tool)!.hint;
    svg.dataset.tool = tool;
  }

  function setTool(t: ToolId) {
    commitText();
    if (t === 'image') { imgInput.click(); return; }
    tool = t;
    if (t !== 'select') sel = null;
    redraw();
  }

  function setColor(c: string) {
    const a = byId(sel);
    if (a && !['whiteout', 'image'].includes(a.kind)) {
      snapshot(); a.color = c;
      colorFor[colorKey(a.kind === 'rect' || a.kind === 'ellipse' || a.kind === 'line' || a.kind === 'arrow' ? 'shape' : a.kind)] = c;
    } else colorFor[colorKey(tool)] = c;
    if (editing !== null) ta.style.color = c;
    redraw();
  }

  function setWidth(w: number) {
    width = w;
    const a = byId(sel);
    if (a && 'width' in a && a.kind !== 'highlight' && a.kind !== 'whiteout') { snapshot(); a.width = w; }
    redraw();
  }

  function setText(p: Partial<typeof textStyle>) {
    const a = byId(sel);
    if (a?.kind === 'text') { snapshot(); Object.assign(a, p); }
    else textStyle = { ...textStyle, ...p };
    if (editing !== null) placeTextarea();
    redraw();
  }

  function deleteSel() {
    if (sel === null) return;
    snapshot();
    anns = anns.filter((a) => a.id !== sel);
    sel = null; editing = null; ta.hidden = true;
    redraw();
  }

  function undo() {
    commitText();
    const prev = undoStack.pop();
    if (prev === undefined) return;
    redoStack.push(JSON.stringify(anns));
    anns = JSON.parse(prev);
    if (!byId(sel)) sel = null;
    redraw(); syncButtons();
  }
  function redo() {
    commitText();
    const next = redoStack.pop();
    if (next === undefined) return;
    undoStack.push(JSON.stringify(anns));
    anns = JSON.parse(next);
    if (!byId(sel)) sel = null;
    redraw(); syncButtons();
  }

  // ---------- drawing the overlay ----------
  function annNode(a: Ann): SVGGElement {
    const g = s('g', { class: 'ann', 'data-id': a.id });
    switch (a.kind) {
      case 'text': {
        const lines = textLines(a);
        const bb = annBBox(a, measure);
        g.append(s('rect', { class: 'hit', x: bb.x, y: bb.y, width: bb.w, height: bb.h, fill: 'transparent' }));
        if (editing !== a.id) {
          const t = s('text', { 'font-family': FONT_CSS[a.font], 'font-size': a.size, 'font-weight': a.bold ? 700 : 400, fill: a.color });
          lines.forEach((l, i) => t.append(s('tspan', { x: a.x, y: a.y + a.size * (TEXT_BASELINE + i * LINE_HEIGHT) }, document.createTextNode(l || ' '))));
          g.append(t);
        }
        break;
      }
      case 'image': {
        const img = images[a.img];
        g.append(s('image', { href: img?.url, x: a.x, y: a.y, width: a.w, height: a.h, preserveAspectRatio: 'none' }));
        break;
      }
      case 'highlight':
        g.append(s('path', { d: shapePath(a), fill: a.color, 'fill-opacity': HIGHLIGHT_OPACITY, style: 'mix-blend-mode:multiply' }));
        break;
      case 'whiteout':
        g.append(s('path', { d: shapePath(a), fill: a.fill ?? '#ffffff' }), s('path', { d: shapePath(a), class: 'wo-outline', fill: 'none' }));
        break;
      default: {
        const hitW = Math.max(a.width, 14 / k());
        const d = shapePath(a);
        const filled = a.kind === 'rect' || a.kind === 'ellipse';
        g.append(s('path', { d, class: 'hit', fill: filled ? 'transparent' : 'none', stroke: 'transparent', 'stroke-width': hitW, 'stroke-linecap': 'round' }));
        g.append(s('path', { d, fill: 'none', stroke: a.color, 'stroke-width': a.width, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }));
        if (a.kind === 'arrow') g.append(s('path', { d: arrowHeadPath(a), fill: a.color, stroke: a.color, 'stroke-width': a.width * 0.5, 'stroke-linejoin': 'round' }));
      }
    }
    return g;
  }

  function selectionNode(a: Ann): SVGGElement {
    const g = s('g', { class: 'sel' });
    const px = 1 / k();
    const bb = annBBox(a, measure);
    const pad = 4 * px;
    g.append(s('rect', { class: 'sel-box', x: bb.x - pad, y: bb.y - pad, width: bb.w + 2 * pad, height: bb.h + 2 * pad }));
    const handle = (x: number, y: number, name: string) => s('circle', { class: 'handle', 'data-handle': name, cx: x, cy: y, r: 11 * px });
    if (a.kind === 'line' || a.kind === 'arrow') g.append(handle(a.x1, a.y1, 'p1'), handle(a.x2, a.y2, 'p2'));
    else if (a.kind !== 'draw') g.append(handle(bb.x + bb.w + pad, bb.y + bb.h + pad, 'br'));
    return g;
  }

  function redraw() {
    svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
    svg.replaceChildren(...anns.filter((a) => a.page === pageIdx).map(annNode));
    const a = byId(sel);
    if (a && a.page === pageIdx && editing !== a.id) svg.append(selectionNode(a));
    // Never change the layout above the page while a finger is on it.
    if (!drag) syncProps();
  }

  // ---------- page rendering ----------
  function layout() {
    const avail = scroller.clientWidth || 320;
    const w = Math.round(avail * zoom);
    stage.style.width = `${w}px`;
    stage.style.height = `${Math.round((w * H) / W)}px`;
    zoomLabel.textContent = `${Math.round(zoom * 100)}%`;
    zoomOut.disabled = zoom <= ZOOMS[0];
    zoomIn.disabled = zoom >= ZOOMS[ZOOMS.length - 1];
  }

  async function renderCanvas() {
    const token = ++renderToken;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const c = await renderPage(doc, pageIdx + 1, (stage.clientWidth * dpr) / W);
    if (token !== renderToken) { c.width = c.height = 0; return; }
    c.className = 'ed-canvas';
    c.setAttribute('aria-hidden', 'true');
    if (canvas) { canvas.replaceWith(c); canvas.width = canvas.height = 0; } else stage.prepend(c);
    canvas = c;
  }

  async function goPage(i: number) {
    if (i < 0 || i >= doc.numPages) return;
    commitText();
    pageIdx = i; sel = null;
    const page = await doc.getPage(i + 1);
    const vp = page.getViewport({ scale: 1 });
    W = vp.width; H = vp.height;
    sizes[i] = [W, H];
    pageLabel.textContent = `${i + 1} / ${doc.numPages}`;
    pageLabel.setAttribute('aria-label', `Page ${i + 1} of ${doc.numPages}`);
    prevBtn.disabled = i === 0;
    nextBtn.disabled = i === doc.numPages - 1;
    layout(); redraw();
    scroller.scrollTo({ top: 0, left: 0 });
    textItems(i).catch(() => { /* no text layer */ });
    await renderCanvas();
  }

  function setZoom(dir: number) {
    const idx = ZOOMS.indexOf(zoom) + dir;
    if (idx < 0 || idx >= ZOOMS.length) return;
    const cx = (scroller.scrollLeft + scroller.clientWidth / 2) / stage.clientWidth;
    const cy = (scroller.scrollTop + scroller.clientHeight / 2) / stage.clientHeight;
    zoom = ZOOMS[idx];
    layout(); redraw();
    scroller.scrollLeft = cx * stage.clientWidth - scroller.clientWidth / 2;
    scroller.scrollTop = cy * stage.clientHeight - scroller.clientHeight / 2;
    if (editing !== null) placeTextarea();
    clearTimeout(zoomTimer);
    zoomTimer = setTimeout(renderCanvas, 120);
  }
  let zoomTimer: ReturnType<typeof setTimeout> | undefined;

  // ---------- text editing ----------
  function placeTextarea() {
    const a = byId(editing);
    if (a?.kind !== 'text') return;
    const kk = k();
    const lines = ta.value.split('\n');
    const wPt = Math.max(a.size * 2, ...lines.map((l) => measure(a, l))) + a.size;
    Object.assign(ta.style, {
      left: `${a.x * kk}px`,
      top: `${(a.y + a.size * (TEXT_BASELINE - 0.92)) * kk}px`,
      width: `${Math.min(wPt * kk + 4, stage.clientWidth - a.x * kk)}px`,
      height: `${(lines.length * LINE_HEIGHT + 0.1) * a.size * kk}px`,
      fontSize: `${a.size * kk}px`,
      lineHeight: String(LINE_HEIGHT),
      fontFamily: FONT_CSS[a.font],
      fontWeight: a.bold ? '700' : '400',
      color: a.color,
    });
  }

  function openText(a: TextAnn) {
    editing = a.id; sel = a.id;
    ta.value = a.text;
    ta.hidden = false;
    placeTextarea();
    redraw();
    ta.focus();
    ta.setSelectionRange(ta.value.length, ta.value.length);
  }

  function commitText() {
    if (editing === null) return;
    const a = byId(editing);
    editing = null;
    ta.hidden = true;
    if (a?.kind === 'text') {
      const v = ta.value.replace(/\s+$/, '');
      if (!v) { anns = anns.filter((x) => x !== a); if (sel === a.id) sel = null; }
      else if (v !== a.text) { if (a.text) snapshot(); a.text = v; }
    }
    redraw();
  }
  ta.addEventListener('input', placeTextarea);
  ta.addEventListener('blur', () => commitText());
  ta.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' || (e.key === 'Enter' && (e.metaKey || e.ctrlKey))) { e.preventDefault(); ta.blur(); }
  });

  // ---------- existing text (for "Edit text") ----------
  async function textItems(i: number): Promise<TextItem[]> {
    if (textCache.has(i)) return textCache.get(i)!;
    const page = await doc.getPage(i + 1);
    const vp = page.getViewport({ scale: 1 });
    const tc = await page.getTextContent();
    const out: TextItem[] = [];
    for (const it of tc.items as any[]) {
      if (!it.str || !it.str.trim() || !it.transform) continue;
      const m = pdfjs.Util.transform(vp.transform, it.transform);
      if (Math.abs(m[1]) > 0.01 || Math.abs(m[2]) > 0.01 || m[0] <= 0) continue; // only upright text
      const size = Math.hypot(m[2], m[3]);
      const fam = String(tc.styles?.[it.fontName]?.fontFamily ?? '');
      out.push({ str: it.str, x: m[4], base: m[5], w: it.width, size,
        font: /mono|courier/i.test(fam) ? 'mono' : /serif|times/i.test(fam) && !/sans/i.test(fam) ? 'serif' : 'sans' });
    }
    textCache.set(i, out);
    return out;
  }

  function sampleBackground(x: number, y: number): string {
    if (!canvas) return '#ffffff';
    try {
      const sx = Math.round((x / W) * canvas.width), sy = Math.round((y / H) * canvas.height);
      const d = canvas.getContext('2d')!.getImageData(Math.max(0, Math.min(canvas.width - 1, sx)), Math.max(0, Math.min(canvas.height - 1, sy)), 1, 1).data;
      return '#' + [d[0], d[1], d[2]].map((v) => v.toString(16).padStart(2, '0')).join('');
    } catch { return '#ffffff'; }
  }

  /** Synchronous when the page's text is already loaded, so the keyboard can open (iOS needs that). */
  function editExisting(p: { x: number; y: number }) {
    const cached = textCache.get(pageIdx);
    if (!cached) { textItems(pageIdx).then(() => editExisting(p)).catch(() => toast('Could not read the text on this page', 'error')); return; }
    const items = cached;
    let best: TextItem | null = null;
    for (const it of items) {
      const top = it.base - it.size * 0.95, bottom = it.base + it.size * 0.3;
      if (p.x >= it.x - 3 && p.x <= it.x + it.w + 3 && p.y >= top - 2 && p.y <= bottom + 2) {
        if (!best || it.w * it.size < best.w * best.size) best = it;
      }
    }
    if (!best) { toast('No text found there. Tap directly on a line of text.'); return; }
    snapshot();
    const pad = Math.max(1, best.size * 0.08);
    const wo: BoxAnn = { id: nextId++, page: pageIdx, kind: 'whiteout', x: best.x - pad, y: best.base - best.size * 0.92, w: best.w + 2 * pad, h: best.size * 1.18, width: 0, color: '#ffffff',
      fill: sampleBackground(best.x - pad - 1, best.base - best.size * 0.4) };
    const size = Math.round(best.size * 2) / 2;
    const t: TextAnn = { id: nextId++, page: pageIdx, kind: 'text', x: best.x, y: best.base - size * TEXT_BASELINE, text: best.str, size, font: best.font, bold: false, color: colorFor.text };
    anns.push(wo, t);
    haptic(10);
    openText(t);
  }

  // ---------- pointer interaction ----------

  svg.addEventListener('pointerdown', (e) => {
    if (e.button > 0) return;
    commitText();
    const p = pt(e);
    const target = e.target as Element;
    const handle = target.closest('[data-handle]') as SVGElement | null;
    const annEl = target.closest('[data-id]') as SVGElement | null;
    const hit = annEl ? byId(+annEl.dataset.id!) : undefined;
    svg.setPointerCapture(e.pointerId);
    e.preventDefault();

    if (handle && sel !== null) {
      snapshot();
      drag = { mode: 'resize', id: sel, handle: handle.dataset.handle!, start: p, orig: JSON.parse(JSON.stringify(byId(sel))) };
      return;
    }
    if (tool === 'select') {
      if (hit) { drag = { mode: 'move', id: hit.id, last: p, moved: false, wasSelected: sel === hit.id }; sel = hit.id; redraw(); }
      else { sel = null; redraw(); drag = { mode: 'pan', sx: e.clientX, sy: e.clientY, sl: scroller.scrollLeft, st: scroller.scrollTop }; }
      return;
    }
    if (tool === 'edittext' || tool === 'text') {
      if (hit?.kind === 'text') { openText(hit); return; }
      if (tool === 'edittext') { editExisting(p); return; }
      snapshot();
      const t: TextAnn = { id: nextId++, page: pageIdx, kind: 'text', x: p.x, y: p.y - textStyle.size * 0.6, text: '', ...textStyle, color: colorFor.text };
      anns.push(t);
      openText(t);
      return;
    }
    snapshot();
    const base = { id: nextId++, page: pageIdx };
    let a: Ann;
    if (tool === 'draw') a = { ...base, kind: 'draw', pts: [p.x, p.y], width, color: colorFor.draw };
    else if (tool === 'line' || tool === 'arrow') a = { ...base, kind: tool, x1: p.x, y1: p.y, x2: p.x, y2: p.y, width, color: colorFor.shape };
    else {
      const kind = tool as BoxAnn['kind'];
      a = { ...base, kind, x: p.x, y: p.y, w: 0, h: 0, width, color: kind === 'highlight' ? colorFor.highlight : kind === 'whiteout' ? '#ffffff' : colorFor.shape,
        fill: kind === 'whiteout' ? sampleBackground(p.x, p.y) : undefined };
    }
    anns.push(a);
    sel = a.id;
    drag = { mode: 'create', id: a.id, start: p };
    redraw();
  });

  svg.addEventListener('pointermove', (e) => {
    if (!drag) return;
    if (drag.mode === 'pan') {
      scroller.scrollLeft = drag.sl - (e.clientX - drag.sx);
      scroller.scrollTop = drag.st - (e.clientY - drag.sy);
      return;
    }
    const p = pt(e);
    const a = byId(drag.id);
    if (!a) return;
    if (drag.mode === 'move') {
      const dx = p.x - drag.last.x, dy = p.y - drag.last.y;
      if (!drag.moved && Math.hypot(dx, dy) * k() < 3) return;
      if (!drag.moved) snapshot();
      drag.moved = true;
      moveAnn(a, dx, dy);
      drag.last = p;
    } else if (drag.mode === 'create') {
      if (a.kind === 'draw') {
        const lx = a.pts[a.pts.length - 2], ly = a.pts[a.pts.length - 1];
        if (Math.hypot(p.x - lx, p.y - ly) * k() >= 2) a.pts.push(p.x, p.y);
      } else if (a.kind === 'line' || a.kind === 'arrow') { a.x2 = p.x; a.y2 = p.y; }
      else if (isBox(a)) { a.w = p.x - drag.start.x; a.h = p.y - drag.start.y; }
    } else if (drag.mode === 'resize') {
      const o = drag.orig, dx = p.x - drag.start.x, dy = p.y - drag.start.y;
      if ((a.kind === 'line' || a.kind === 'arrow') && (o.kind === 'line' || o.kind === 'arrow')) {
        if (drag.handle === 'p1') { a.x1 = o.x1 + dx; a.y1 = o.y1 + dy; } else { a.x2 = o.x2 + dx; a.y2 = o.y2 + dy; }
      } else if (a.kind === 'image' && o.kind === 'image') {
        a.w = Math.max(8, o.w + dx); a.h = a.w * (images[a.img]?.aspect ?? o.h / o.w);
      } else if (isBox(a) && isBox(o)) {
        a.w = Math.max(4, o.w + dx); a.h = Math.max(4, o.h + dy);
      } else if (a.kind === 'text' && o.kind === 'text') {
        const bw = annBBox(o, measure).w;
        a.size = Math.round(Math.min(144, Math.max(4, o.size * (bw + dx) / bw)) * 2) / 2;
      }
    }
    redraw();
  });

  const endDrag = () => {
    if (!drag) return;
    const d = drag;
    drag = null;
    if (d.mode === 'pan') { syncProps(); return; }
    const a = byId(d.id);
    if (!a) return;
    if (d.mode === 'create') {
      // A tap instead of a drag: give the shape a sensible default size.
      if (isBox(a)) {
        if (Math.abs(a.w) * k() < 6 && Math.abs(a.h) * k() < 6) {
          const dw = a.kind === 'highlight' ? 120 : 100, dh = a.kind === 'highlight' ? 16 : a.kind === 'whiteout' ? 24 : 60;
          a.x -= dw / 2; a.y -= dh / 2; a.w = dw; a.h = dh;
        }
        normalizeBox(a);
      } else if ((a.kind === 'line' || a.kind === 'arrow') && Math.hypot(a.x2 - a.x1, a.y2 - a.y1) * k() < 6) {
        a.x2 = a.x1 + 100; a.y2 = a.y1;
      }
      haptic(8);
    } else if (d.mode === 'move' && !d.moved && d.wasSelected && a.kind === 'text') {
      openText(a);
      return;
    } else if (d.mode === 'resize' && isBox(a)) normalizeBox(a);
    redraw();
  };
  svg.addEventListener('pointerup', endDrag);
  svg.addEventListener('pointercancel', endDrag);
  svg.addEventListener('touchmove', (e) => e.preventDefault(), { passive: false });

  // ---------- images ----------
  imgInput.addEventListener('change', async () => {
    const f = imgInput.files?.[0];
    imgInput.value = '';
    if (!f) return;
    try {
      const img = await loadImage(f);
      const scale = Math.min(1, 2000 / Math.max(img.naturalWidth, img.naturalHeight));
      const c = document.createElement('canvas');
      c.width = Math.max(1, Math.round(img.naturalWidth * scale)); c.height = Math.max(1, Math.round(img.naturalHeight * scale));
      c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height);
      const mime = /jpe?g/i.test(f.type) ? 'image/jpeg' : 'image/png';
      const bytes = await canvasToBytes(c, mime, 0.92);
      const id = nextId++;
      const aspect = c.height / c.width;
      images[id] = { bytes, mime, url: URL.createObjectURL(new Blob([bytes as BlobPart], { type: mime })), aspect };
      c.width = c.height = 0;
      // Place it in the middle of what's visible.
      const kk = k();
      const vx = (scroller.scrollLeft + scroller.clientWidth / 2) / kk, vy = (scroller.scrollTop + Math.min(scroller.clientHeight, stage.clientHeight) / 2) / kk;
      let w = W * 0.4, hh = w * aspect;
      if (hh > H * 0.5) { hh = H * 0.5; w = hh / aspect; }
      snapshot();
      const a: ImageAnn = { id: nextId++, page: pageIdx, kind: 'image', x: vx - w / 2, y: vy - hh / 2, w, h: hh, img: id, color: '#000000' };
      anns.push(a);
      tool = 'select'; sel = a.id;
      redraw();
    } catch { toast('Could not read that image', 'error'); }
  });

  // ---------- keyboard ----------
  const onKey = (e: KeyboardEvent) => {
    if (!el.isConnected) return;
    const typing = /^(INPUT|TEXTAREA|SELECT)$/.test((document.activeElement as HTMLElement)?.tagName ?? '');
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !typing) { e.preventDefault(); if (e.shiftKey) redo(); else undo(); }
    else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y' && !typing) { e.preventDefault(); redo(); }
    else if ((e.key === 'Delete' || e.key === 'Backspace') && sel !== null && !typing) { e.preventDefault(); deleteSel(); }
    else if (e.key === 'Escape' && sel !== null && !typing) { sel = null; redraw(); }
  };
  document.addEventListener('keydown', onKey);

  const ro = new ResizeObserver(() => {
    const before = stage.clientWidth;
    layout();
    if (Math.abs(stage.clientWidth - before) > 1) { redraw(); if (editing !== null) placeTextarea(); clearTimeout(zoomTimer); zoomTimer = setTimeout(renderCanvas, 150); }
  });
  ro.observe(scroller);

  syncButtons();
  requestAnimationFrame(() => { goPage(0); });

  return {
    el,
    state: async (): Promise<EditState> => {
      commitText();
      if (!anns.length) throw new UserError('Make at least one edit first.');
      const used = new Set(anns.filter((a): a is ImageAnn => a.kind === 'image').map((a) => a.img));
      return {
        anns: JSON.parse(JSON.stringify(anns)),
        images: Object.fromEntries([...used].map((id) => [id, { bytes: images[id].bytes, mime: images[id].mime }])),
        sizes: { ...sizes },
      };
    },
    destroy: () => {
      ro.disconnect();
      document.removeEventListener('keydown', onKey);
      clearTimeout(zoomTimer);
      Object.values(images).forEach((i) => URL.revokeObjectURL(i.url));
      doc.loadingTask.destroy();
    },
  };
}

