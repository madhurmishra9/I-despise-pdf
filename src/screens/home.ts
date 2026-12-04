import { h, icon } from '../lib/dom';
import { recentTools, settings } from '../lib/settings';
import { TOOLS, toolById } from '../tools';
import { I } from '../tools/icons';
import { CATEGORIES, type Category, type Tool } from '../tools/types';

let lastQuery = '';
let lastCat: Category | 'all' = 'all';

export function toolCard(t: Tool, onClick?: () => void) {
  return h('a', { class: 'tool-card', href: `#/tool/${t.id}`, style: `--c:${t.color}`, onclick: onClick },
    h('span', { class: 'tool-icon' }, icon(t.icon, 24)),
    h('span', { class: 'tool-text' }, h('span', { class: 'tool-name' }, t.name), h('span', { class: 'tool-desc' }, t.desc)),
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
    h('header', { class: 'home-header' },
      h('div', { class: 'brand-row' },
        h('div', { class: 'brand' }, h('img', { src: './favicon.svg', alt: '', width: 34, height: 34 }), h('span', null, 'I-despise-', h('b', null, 'pdf'))),
        h('div', { class: 'row tight' },
          h('a', { class: 'icon-btn', href: '#/about', 'aria-label': 'About and privacy' }, icon(I.info, 22)),
          h('a', { class: 'icon-btn', href: '#/settings', 'aria-label': 'Settings' }, icon(I.settings, 22)))),
      h('h1', { class: 'hero' }, 'Every PDF tool you need.', h('br'), h('span', { class: 'accent' }, '100% offline.')),
      h('p', { class: 'hero-sub' }, icon(I.shield, 16), 'Your files never leave this device. No account, no uploads, no ads.'),
      h('label', { class: 'search' }, icon(I.search, 18), search),
    ),
    h('main', { class: 'home-main' }, recentRow(), chips, grid, empty),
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
      h('a', { class: 'chip recent-chip', href: `#/tool/${t.id}`, style: `--c:${t.color}` }, icon(t.icon, 16), t.name))));
}
