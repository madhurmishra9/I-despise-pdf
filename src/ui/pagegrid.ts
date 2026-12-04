import { haptic } from '../lib/settings';
import { h, icon } from '../lib/dom';
import type { InputFile } from '../lib/files';
import { openPdf, renderThumb, isPasswordError, type PdfJsDoc } from '../lib/pdfjs';
import { I } from '../tools/icons';
import type { CustomPanel } from '../tools/types';
import { UserError } from '../tools/common';

interface Opts { mode: 'select' | 'organize'; hint: string; selectTone?: 'danger' }

interface Item { index: number; rotate: number; blank?: boolean; el: HTMLElement }

/** Renders thumbnails lazily, one at a time, to keep memory low on phones. */
export function thumbLoader(doc: PdfJsDoc, width = 150) {
  const queue: [number, HTMLElement][] = [];
  let busy = false;
  let dead = false;
  const pump = async () => {
    if (busy || dead) return;
    busy = true;
    while (queue.length && !dead) {
      const [n, host] = queue.shift()!;
      try {
        const c = await renderThumb(doc, n, width);
        c.className = 'thumb-canvas';
        host.replaceChildren(c);
      } catch { host.textContent = '!'; }
    }
    busy = false;
  };
  const io = new IntersectionObserver((entries) => {
    for (const e of entries) {
      if (!e.isIntersecting) continue;
      io.unobserve(e.target);
      const el = e.target as HTMLElement;
      queue.push([Number(el.dataset.page), el]);
    }
    queue.sort((a, b) => a[0] - b[0]);
    pump();
  }, { rootMargin: '300px' });
  return {
    observe: (el: HTMLElement, pageNo: number) => { el.dataset.page = String(pageNo); io.observe(el); },
    destroy: () => { dead = true; io.disconnect(); },
  };
}

export async function pagePanel(file: InputFile, o: Opts): Promise<CustomPanel> {
  let doc: PdfJsDoc;
  try { doc = await openPdf(await file.bytes()); }
  catch (e) {
    if (isPasswordError(e)) throw new UserError(`"${file.name}" is password-protected. Open it with "Unlock PDF" first.`);
    throw new UserError(`"${file.name}" could not be read as a PDF.`);
  }
  const loader = thumbLoader(doc);
  const grid = h('div', { class: 'page-grid', role: 'list' });
  const status = h('span', { class: 'muted small' });
  const items: Item[] = [];
  const selected = new Set<number>();

  const refresh = () => {
    if (o.mode === 'select') {
      status.textContent = `${selected.size} of ${doc.numPages} selected`;
    } else {
      const ordered = [...grid.children].map((c) => items.find((i) => i.el === c)!);
      ordered.forEach((it, k) => { (it.el.querySelector('.page-no') as HTMLElement).textContent = String(k + 1); });
      status.textContent = `${ordered.length} page${ordered.length === 1 ? '' : 's'}`;
    }
  };

  const makeCard = (index: number, blank = false): Item => {
    const thumb = h('div', { class: 'thumb' + (blank ? ' blank' : '') }, blank ? 'Blank' : h('div', { class: 'spinner sm' }));
    const el = h('div', { class: 'page-card', role: 'listitem' },
      h('div', { class: 'thumb-wrap' }, thumb, h('span', { class: 'page-no' }, String(index + 1))),
    );
    const it: Item = { index, rotate: 0, blank, el };
    if (!blank) loader.observe(thumb, index + 1);

    if (o.mode === 'select') {
      el.classList.add('selectable');
      if (o.selectTone) el.classList.add(o.selectTone);
      el.tabIndex = 0;
      el.setAttribute('aria-pressed', 'false');
      el.appendChild(h('span', { class: 'check' }, icon(o.selectTone === 'danger' ? I.close : I.check, 16)));
      const toggle = () => {
        if (selected.has(index)) selected.delete(index); else selected.add(index);
        el.classList.toggle('selected', selected.has(index));
        el.setAttribute('aria-pressed', String(selected.has(index)));
        refresh();
      };
      el.addEventListener('click', toggle);
      el.addEventListener('keydown', (e) => { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); toggle(); } });
    } else {
      const setRot = () => { thumb.style.transform = `rotate(${it.rotate}deg)`; };
      const move = (dir: -1 | 1) => {
        const sib = dir < 0 ? el.previousElementSibling : el.nextElementSibling?.nextElementSibling ?? null;
        if (dir < 0 && !sib) return;
        if (dir > 0 && !el.nextElementSibling) return;
        grid.insertBefore(el, sib);
        refresh();
        el.querySelector<HTMLButtonElement>(dir < 0 ? '.mv-l' : '.mv-r')?.focus();
      };
      el.appendChild(h('div', { class: 'page-actions' },
        h('button', { class: 'icon-btn mv-l', 'aria-label': 'Move earlier', onclick: () => move(-1) }, icon(I.back, 16)),
        h('button', { class: 'icon-btn', 'aria-label': 'Rotate', onclick: () => { it.rotate = (it.rotate + 90) % 360; setRot(); } }, icon(I.rotate, 16)),
        h('button', { class: 'icon-btn danger', 'aria-label': 'Delete page', onclick: () => {
          el.remove(); items.splice(items.indexOf(it), 1); refresh();
        } }, icon(I.trash, 16)),
        h('button', { class: 'icon-btn mv-r', 'aria-label': 'Move later', onclick: () => move(1) }, icon(I.back, 16)),
      ));
      enableLongPressDrag(el, grid, refresh);
    }
    items.push(it);
    return it;
  };

  for (let i = 0; i < doc.numPages; i++) grid.appendChild(makeCard(i).el);

  const tools = o.mode === 'select'
    ? h('div', { class: 'chip-row' },
        ...([['All', () => true], ['None', () => false], ['Odd', (i: number) => i % 2 === 0], ['Even', (i: number) => i % 2 === 1]] as [string, (i: number) => boolean][])
          .map(([label, pred]) => h('button', { class: 'chip', onclick: () => {
            selected.clear();
            items.forEach((it) => {
              const on = pred(it.index);
              if (on) selected.add(it.index);
              it.el.classList.toggle('selected', on);
              it.el.setAttribute('aria-pressed', String(on));
            });
            refresh();
          } }, label)),
        status)
    : h('div', { class: 'chip-row' },
        h('button', { class: 'chip', onclick: () => { grid.appendChild(makeCard(-1, true).el); refresh(); } }, icon(I.plus, 14), 'Blank page'),
        h('button', { class: 'chip', onclick: () => { items.forEach((it) => { it.rotate = (it.rotate + 90) % 360; (it.el.querySelector('.thumb') as HTMLElement).style.transform = `rotate(${it.rotate}deg)`; }); } }, icon(I.rotate, 14), 'Rotate all'),
        h('button', { class: 'chip', onclick: () => { [...grid.children].reverse().forEach((c) => grid.appendChild(c)); refresh(); } }, 'Reverse'),
        status);

  refresh();
  const el = h('div', { class: 'panel' }, h('p', { class: 'muted small' }, o.hint), tools, grid);
  return {
    el,
    state: () => o.mode === 'select'
      ? { selected: [...selected] }
      : { pages: [...grid.children].map((c) => { const it = items.find((i) => i.el === c)!; return { index: it.index, rotate: it.rotate, blank: it.blank }; }) },
    destroy: () => { loader.destroy(); doc.loadingTask.destroy(); },
  };
}

/** Press and hold a card for 300 ms, then drag it to a new position. */
function enableLongPressDrag(el: HTMLElement, grid: HTMLElement, onDrop: () => void) {
  let timer = 0, dragging = false, sx = 0, sy = 0, ghost: HTMLElement | null = null;
  const blockScroll = (e: TouchEvent) => { if (dragging) e.preventDefault(); };
  el.addEventListener('touchmove', blockScroll, { passive: false });
  el.addEventListener('contextmenu', (e) => e.preventDefault());
  el.addEventListener('pointerdown', (e) => {
    if ((e.target as HTMLElement).closest('button')) return;
    sx = e.clientX; sy = e.clientY;
    timer = window.setTimeout(() => {
      dragging = true;
      el.setPointerCapture(e.pointerId);
      el.classList.add('dragging');
      ghost = el.cloneNode(true) as HTMLElement;
      ghost.classList.add('drag-ghost');
      const r = el.getBoundingClientRect();
      Object.assign(ghost.style, { width: `${r.width}px`, left: `${r.left}px`, top: `${r.top}px` });
      document.body.appendChild(ghost);
      haptic(15);
    }, e.pointerType === 'mouse' ? 120 : 300);
  });
  el.addEventListener('pointermove', (e) => {
    if (!dragging) {
      if (Math.hypot(e.clientX - sx, e.clientY - sy) > 8) clearTimeout(timer);
      return;
    }
    if (ghost) ghost.style.transform = `translate(${e.clientX - sx}px, ${e.clientY - sy}px)`;
    const under = document.elementsFromPoint(e.clientX, e.clientY).find((n) => n !== el && n.parentElement === grid && !n.classList.contains('drag-ghost')) as HTMLElement | undefined;
    if (under) {
      const ur = under.getBoundingClientRect();
      const after = e.clientX > ur.left + ur.width / 2;
      grid.insertBefore(el, after ? under.nextSibling : under);
    }
    // Auto-scroll near the screen edges.
    if (e.clientY < 80) window.scrollBy(0, -12);
    else if (e.clientY > window.innerHeight - 80) window.scrollBy(0, 12);
  });
  const end = () => {
    clearTimeout(timer);
    if (!dragging) return;
    dragging = false;
    el.classList.remove('dragging');
    ghost?.remove(); ghost = null;
    onDrop();
  };
  el.addEventListener('pointerup', end);
  el.addEventListener('pointercancel', end);
}
