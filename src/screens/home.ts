import { caption, h, icon, localMark } from '../lib/dom';
import { recentTools, settings } from '../lib/settings';
import { TOOLS, toolById } from '../tools';
import { I } from '../tools/icons';
import { CATEGORIES, type Category, type Tool } from '../tools/types';

let lastQuery = '';
let lastCat: Category | 'all' = 'all';

export function toolCard(t: Tool, onClick?: () => void) {
  return h('a', { class: 'tool-card', href: `#/tool/${t.id}`, onclick: onClick },
    h('span', { class: 'tool-icon' }, icon(t.icon, 20)),
    h('span', { class: 'tool-text' }, h('span', { class: 'tool-name' }, t.name), h('span', { class: 'tool-desc' }, caption(t.desc))),
  );
}

export function renderHome(root: HTMLElement) {
  const grid = h('div', { class: 'tool-grid' });
  const empty = h('p', { class: 'empty muted', hidden: true }, 'No tools match your search.');
  const search = h('input', { class: 'search-input', type: 'search', placeholder: `Search ${TOOLS.length} tools`, value: lastQuery, 'aria-label': 'Search tools', enterkeyhint: 'search' });

  const draw = () => {
    const q = lastQuery.trim().toLowerCase();
    const list = TOOLS.filter((t) => (lastCat === 'all' || t.category === lastCat) &&
      (!q || `${t.name} ${t.desc} ${t.keywords ?? ''}`.toLowerCase().includes(q)));
    grid.replaceChildren(...list.map((t) => toolCard(t)));
    empty.hidden = list.length > 0;
  };
  search.addEventListener('input', () => { lastQuery = search.value; draw(); });

  const chips = h('div', { class: 'chip-row scroll', role: 'tablist', 'aria-label': 'Categories' },
    ...[{ id: 'all' as const, label: 'All tools' }, ...CATEGORIES].map((c) =>
      h('button', { class: 'chip' + (c.id === lastCat ? ' on' : ''), role: 'tab', 'aria-selected': String(c.id === lastCat), onclick: (e: Event) => {
        lastCat = c.id;
        chips.querySelectorAll('.chip').forEach((b) => { b.classList.toggle('on', b === e.currentTarget); b.setAttribute('aria-selected', String(b === e.currentTarget)); });
        draw();
      } }, c.label)));

  root.append(
    h('header', { class: 'home-header' }, h('div', { class: 'wrap' },
      h('div', { class: 'brand-row' },
        h('div', { class: 'brand' }, h('img', { src: './favicon.svg', alt: '', width: 28, height: 28 }), h('span', null, 'I-despise-', h('b', null, 'pdf'))),
        h('div', { class: 'brand-tools' },
          localMark('Offline'),
          h('a', { class: 'icon-btn', href: '#/about', 'aria-label': 'About and privacy' }, icon(I.info, 20)),
          h('a', { class: 'icon-btn', href: '#/settings', 'aria-label': 'Settings' }, icon(I.settings, 20)))),
      h('h1', { class: 'hero' }, 'Fix your PDFs without uploading them'),
      h('p', { class: 'hero-sub' }, `Merge, split, compress, sign and ${TOOLS.length - 4} more tools that run on this device. No account, no ads, no internet needed.`),
      h('label', { class: 'search' }, icon(I.search, 18), search),
    )),
    h('main', { class: 'home-main' }, h('div', { class: 'wrap' }, recentRow(), chips, grid, empty)),
  );
  draw();
}

function recentRow() {
  if (!settings().showRecent) return null;
  const list = recentTools().map(toolById).filter((t): t is Tool => !!t);
  if (!list.length) return null;
  return h('section', { class: 'recent', 'aria-label': 'Recently used' },
    h('h2', { class: 'section-title' }, icon(I.clock, 14), 'Recent'),
    h('div', { class: 'chip-row scroll' }, ...list.map((t) =>
      h('a', { class: 'chip recent-chip', href: `#/tool/${t.id}` }, icon(t.icon, 16), t.name))));
}
