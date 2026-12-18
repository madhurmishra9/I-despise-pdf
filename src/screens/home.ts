import { caption, h, icon, localMark } from '../lib/dom';
import { recentTools, settings } from '../lib/settings';
import { TOOLS, toolById } from '../tools';
import { I } from '../tools/icons';
import { CATEGORIES, SECTIONS, isFileTool, sectionOf, type AnyTool, type Section } from '../tools/types';

let lastQuery = '';
let lastSection: Section | 'all' = 'all';
let lastGroup = 'all';
const PREVIEW = 6;

const groupOf = (t: AnyTool): string => isFileTool(t) ? (sectionOf(t) === 'pdf' ? CATEGORIES.find((c) => c.id === t.category)?.label ?? '' : '') : t.group ?? '';
const visible = () => TOOLS.filter((t) => !t.available || t.available());

export function toolCard(t: AnyTool, onClick?: () => void) {
  return h('a', { class: 'tool-card', href: `#/tool/${t.id}`, onclick: onClick, 'data-id': t.id },
    h('span', { class: 'tool-icon' }, icon(t.icon, 20)),
    h('span', { class: 'tool-text' }, h('span', { class: 'tool-name' }, t.name), h('span', { class: 'tool-desc' }, caption(t.desc))),
  );
}

/** Search score: name matches first, then keywords and description. 0 = no match. */
function score(t: AnyTool, words: string[]): number {
  const name = t.name.toLowerCase(), rest = `${t.keywords ?? ''} ${t.desc} ${t.id.replace(/-/g, ' ')}`.toLowerCase();
  let s = 0;
  for (const w of words) {
    if (name.startsWith(w)) s += 4;
    else if (new RegExp(`\\b${w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`).test(name)) s += 3;
    else if (name.includes(w)) s += 2;
    else if (rest.includes(w)) s += 1;
    else return 0;
  }
  return s;
}

export function renderHome(root: HTMLElement) {
  const all = visible();
  const list = h('div', { class: 'home-list' });
  const empty = h('p', { class: 'empty muted', hidden: true }, 'No tools match your search.');
  const search = h('input', { class: 'search-input', type: 'search', placeholder: `Search ${all.length} tools`, value: lastQuery, 'aria-label': 'Search tools', enterkeyhint: 'search' });
  const subChips = h('div', { class: 'chip-row scroll sub', role: 'tablist', 'aria-label': 'Groups' });

  const sectionBlock = (sec: Section, tools: AnyTool[], limit?: number) => {
    const label = SECTIONS.find((s) => s.id === sec)!.label;
    const shown = limit ? tools.slice(0, limit) : tools;
    return h('section', { class: 'home-section', 'data-section': sec },
      h('div', { class: 'row between section-head' },
        h('h2', { class: 'home-section-title' }, label, h('span', { class: 'mono muted count' }, String(tools.length))),
        limit && tools.length > limit ? h('button', { class: 'btn ghost sm', onclick: () => pick(sec) }, `All ${tools.length}`) : null),
      h('div', { class: 'tool-grid' }, ...shown.map((t) => toolCard(t))));
  };

  const draw = () => {
    const words = lastQuery.trim().toLowerCase().split(/\s+/).filter(Boolean);
    subChips.replaceChildren();
    subChips.hidden = true;
    if (words.length) {
      // Search everything, best matches first, grouped by section.
      const hits = all.map((t) => [t, score(t, words)] as const).filter(([, s]) => s > 0)
        .filter(([t]) => lastSection === 'all' || sectionOf(t) === lastSection)
        .sort((a, b) => b[1] - a[1]).map(([t]) => t);
      list.replaceChildren(h('div', { class: 'tool-grid' }, ...hits.map((t) => toolCard(t))));
      empty.hidden = hits.length > 0;
      return;
    }
    if (lastSection === 'all') {
      list.replaceChildren(...SECTIONS.map((s) => [s.id, all.filter((t) => sectionOf(t) === s.id)] as const)
        .filter(([, l]) => l.length).map(([id, l]) => sectionBlock(id, l, PREVIEW)));
      empty.hidden = true;
      return;
    }
    const inSection = all.filter((t) => sectionOf(t) === lastSection);
    const groups = [...new Set(inSection.map(groupOf).filter(Boolean))];
    if (groups.length > 1) {
      subChips.hidden = false;
      subChips.append(...['all', ...groups].map((g) => h('button', { class: 'chip sm' + (g === lastGroup ? ' on' : ''), role: 'tab', 'aria-selected': String(g === lastGroup),
        onclick: () => { lastGroup = g; draw(); } }, g === 'all' ? 'All' : g)));
    }
    const shown = lastGroup === 'all' ? inSection : inSection.filter((t) => groupOf(t) === lastGroup);
    list.replaceChildren(h('div', { class: 'tool-grid' }, ...shown.map((t) => toolCard(t))));
    empty.hidden = shown.length > 0;
  };
  search.addEventListener('input', () => { lastQuery = search.value; draw(); });

  const chips = h('div', { class: 'chip-row scroll', role: 'tablist', 'aria-label': 'Sections' });
  const drawChips = () => chips.replaceChildren(...[{ id: 'all' as const, label: 'All' }, ...SECTIONS].map((c) =>
    h('button', { class: 'chip' + (c.id === lastSection ? ' on' : ''), role: 'tab', 'aria-selected': String(c.id === lastSection), 'data-section': c.id,
      onclick: () => pick(c.id) }, c.label)));
  const pick = (id: Section | 'all') => {
    lastSection = id; lastGroup = 'all';
    drawChips(); draw();
    if (id !== 'all') chips.querySelector('.on')?.scrollIntoView({ block: 'nearest', inline: 'center' });
  };
  drawChips();

  root.append(
    h('header', { class: 'home-header' }, h('div', { class: 'wrap' },
      h('div', { class: 'brand-row' },
        h('div', { class: 'brand' }, h('img', { src: './favicon.svg', alt: '', width: 28, height: 28 }), h('span', null, 'Local ', h('b', null, 'Toolbox'))),
        h('div', { class: 'brand-tools' },
          localMark('Offline'),
          h('a', { class: 'icon-btn', href: '#/about', 'aria-label': 'About and privacy' }, icon(I.info, 20)),
          h('a', { class: 'icon-btn', href: '#/settings', 'aria-label': 'Settings' }, icon(I.settings, 20)))),
      h('h1', { class: 'hero' }, 'Fix your PDFs, images and files without uploading them'),
      h('p', { class: 'hero-sub' }, `${all.length} tools for PDFs, images, text, data, code, audio and video that run on this device. No account, no ads, no internet needed.`),
      h('label', { class: 'search' }, icon(I.search, 18), search),
    )),
    h('main', { class: 'home-main' }, h('div', { class: 'wrap' }, recentRow(), chips, subChips, list, empty)),
  );
  draw();
}

function recentRow() {
  if (!settings().showRecent) return null;
  const list = recentTools().map(toolById).filter((t): t is AnyTool => !!t);
  if (!list.length) return null;
  return h('section', { class: 'recent', 'aria-label': 'Recently used' },
    h('h2', { class: 'section-title' }, icon(I.clock, 14), 'Recent'),
    h('div', { class: 'chip-row scroll' }, ...list.map((t) =>
      h('a', { class: 'chip recent-chip', href: `#/tool/${t.id}` }, icon(t.icon, 16), t.name))));
}
