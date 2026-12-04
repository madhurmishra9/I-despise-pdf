import { confirmDialog, h, icon, toast } from '../lib/dom';
import { cleanShareCache } from '../lib/files';
import { ACCENTS, haptic, resetSettings, settings, updateSettings, type Settings } from '../lib/settings';
import { I } from '../tools/icons';

declare const __APP_VERSION__: string;

type Opt<T extends string> = [T, string][];

export function renderSettings(root: HTMLElement) {
  const main = h('main', { class: 'page settings' });
  root.append(
    h('header', { class: 'bar' },
      h('a', { class: 'icon-btn', href: '#/', 'aria-label': 'Back' }, icon(I.back, 22)),
      h('h1', { class: 'bar-title' }, 'Settings')),
    main,
  );

  const draw = () => {
    const s = settings();
    const set = (patch: Partial<Settings>) => { updateSettings(patch); haptic(8); draw(); };

    const segmented = <K extends keyof Settings>(key: K, label: string, options: Opt<Settings[K] & string>) =>
      h('div', { class: 'field' },
        h('span', { class: 'field-label', id: `lbl-${key}` }, label),
        h('div', { class: 'segmented', role: 'radiogroup', 'aria-labelledby': `lbl-${key}` }, ...options.map(([v, l]) =>
          h('button', { class: s[key] === v ? 'on' : '', role: 'radio', 'aria-checked': String(s[key] === v), 'data-value': v,
            onclick: () => set({ [key]: v } as Partial<Settings>) }, l))));

    const select = <K extends keyof Settings>(key: K, label: string, options: Opt<Settings[K] & string>) =>
      h('div', { class: 'field' },
        h('label', { class: 'field-label', for: `set-${key}` }, label),
        h('select', { class: 'input', id: `set-${key}`, onchange: (e: Event) => set({ [key]: (e.target as HTMLSelectElement).value } as Partial<Settings>) },
          ...options.map(([v, l]) => h('option', { value: v, selected: s[key] === v }, l))));

    const toggle = (key: keyof Settings, label: string, help?: string) =>
      h('label', { class: 'switch-row', for: `set-${key}` },
        h('span', { class: 'switch-text' }, h('span', null, label), help ? h('span', { class: 'muted small' }, help) : null),
        h('input', { type: 'checkbox', role: 'switch', class: 'switch', id: `set-${key}`, checked: !!s[key],
          onchange: (e: Event) => set({ [key]: (e.target as HTMLInputElement).checked } as Partial<Settings>) }));

    const accents = h('div', { class: 'field' },
      h('span', { class: 'field-label', id: 'lbl-accent' }, 'Accent colour'),
      h('div', { class: 'row', role: 'radiogroup', 'aria-labelledby': 'lbl-accent' }, ...ACCENTS.map((a) =>
        h('button', { class: 'swatch lg' + (s.accent === a.id ? ' on' : ''), role: 'radio', 'aria-checked': String(s.accent === a.id),
          'aria-label': a.label, title: a.label, style: `background:linear-gradient(135deg, ${a.brand}, ${a.brand2})`,
          onclick: () => set({ accent: a.id }) }))));

    const canVibrate = typeof navigator.vibrate === 'function';

    main.replaceChildren(
      h('section', { class: 'card' },
        h('h2', { class: 'section-title' }, 'Appearance'),
        segmented('theme', 'Theme', [['system', 'System'], ['light', 'Light'], ['dark', 'Dark']]),
        accents,
        segmented('textSize', 'Text size', [['default', 'Default'], ['large', 'Large'], ['xlarge', 'Extra large']]),
        toggle('reduceMotion', 'Reduce motion', 'Turn off animations and transitions'),
      ),
      h('section', { class: 'card' },
        h('h2', { class: 'section-title' }, 'Behaviour'),
        toggle('showRecent', 'Show recently used tools', 'A shortcut row on the home screen'),
        toggle('confirmLeave', 'Confirm before leaving', 'Ask before discarding unsaved work'),
        canVibrate ? toggle('haptics', 'Vibration feedback', 'Short vibrations when dragging pages and changing settings') : null,
      ),
      h('section', { class: 'card' },
        h('h2', { class: 'section-title' }, 'Tool defaults'),
        select('defaultPageSize', 'Images to PDF — page size', [['fit', 'Same as image'], ['a4', 'A4'], ['letter', 'US Letter'], ['legal', 'US Legal']]),
        select('defaultCompression', 'Compress PDF — level', [['lossless', 'Lossless'], ['low', 'Light'], ['medium', 'Recommended'], ['high', 'Strong']]),
      ),
      h('section', { class: 'card' },
        h('h2', { class: 'section-title' }, 'Storage & privacy'),
        h('p', { class: 'muted small' }, 'Settings and the list of recent tools are stored only on this device. Files you open are never stored by the app.'),
        h('button', { class: 'btn secondary', onclick: async () => { await cleanShareCache(); toast('Temporary files cleared', 'ok'); } }, icon(I.trash, 18), 'Clear temporary files'),
        h('button', { class: 'btn ghost danger-text', onclick: async () => {
          if (!(await confirmDialog('Reset all settings to their defaults?', 'Reset', 'Cancel'))) return;
          resetSettings(); draw(); toast('Settings reset', 'ok');
        } }, icon(I.undo, 18), 'Reset all settings'),
      ),
      h('a', { class: 'card link-row', href: '#/about' },
        icon(I.info, 20), h('span', { class: 'link-text' }, 'About & privacy'), h('span', { class: 'muted small' }, `v${__APP_VERSION__}`)),
    );
  };
  draw();
}
