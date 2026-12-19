import { h } from '../lib/dom';
import type { Field } from '../tools/types';

/** One option control. changed(true) means other fields may need to show or hide. */
export function renderField(f: Field, opts: Record<string, any>, changed: (relayout: boolean) => void): HTMLElement {
  const id = `fld-${f.key}`;
  const affectsLayout = true;
  const wrap = (control: HTMLElement, inline = false) => h('div', { class: 'field' + (inline ? ' inline' : '') },
    h('label', { for: id, class: 'field-label' }, f.label), control, f.help ? h('p', { class: 'muted small' }, f.help) : null);
  switch (f.type) {
    case 'segmented': {
      const seg = h('div', { class: 'segmented', role: 'radiogroup', id, 'aria-label': f.label }, ...f.options.map(([v, l]) =>
        h('button', { type: 'button', role: 'radio', 'data-value': v, 'aria-checked': String(opts[f.key] === v), class: opts[f.key] === v ? 'on' : '', onclick: () => { opts[f.key] = v; changed(affectsLayout); } }, l)));
      return h('div', { class: 'field' }, h('span', { class: 'field-label' }, f.label), seg, f.help ? h('p', { class: 'muted small' }, f.help) : null);
    }
    case 'select': {
      const s = h('select', { id, class: 'input', onchange: (e: Event) => { opts[f.key] = (e.target as HTMLSelectElement).value; changed(affectsLayout); } },
        ...f.options.map(([v, l]) => h('option', { value: v, selected: opts[f.key] === v }, l)));
      return wrap(s);
    }
    case 'text': case 'password': {
      const i = h('input', { id, class: 'input', type: f.type, value: opts[f.key] ?? '', placeholder: f.placeholder ?? '', autocomplete: f.type === 'password' ? 'new-password' : 'off', autocapitalize: 'off', spellcheck: false,
        oninput: (e: Event) => { opts[f.key] = (e.target as HTMLInputElement).value; changed(false); } });
      return wrap(i);
    }
    case 'textarea': {
      const t = h('textarea', { id, class: 'input', rows: 3, placeholder: f.placeholder ?? '', oninput: (e: Event) => { opts[f.key] = (e.target as HTMLTextAreaElement).value; changed(false); } });
      t.value = opts[f.key] ?? '';
      return wrap(t);
    }
    case 'number': {
      const i = h('input', { id, class: 'input', type: 'number', inputmode: 'numeric', value: String(opts[f.key]), min: f.min, max: f.max, step: f.step ?? 1,
        oninput: (e: Event) => { const v = parseFloat((e.target as HTMLInputElement).value); opts[f.key] = Number.isFinite(v) ? v : f.default; changed(false); } });
      return wrap(f.suffix ? h('div', { class: 'with-suffix' }, i, h('span', null, f.suffix)) : i);
    }
    case 'range': {
      const out = h('output', { class: 'range-val' }, f.format ? f.format(opts[f.key]) : String(opts[f.key]));
      const r = h('input', { id, type: 'range', class: 'range', min: f.min, max: f.max, step: f.step ?? 1, value: String(opts[f.key]),
        oninput: (e: Event) => { const v = parseFloat((e.target as HTMLInputElement).value); opts[f.key] = v; out.textContent = f.format ? f.format(v) : String(v); changed(false); } });
      return h('div', { class: 'field' }, h('div', { class: 'row between' }, h('label', { for: id, class: 'field-label' }, f.label), out), r);
    }
    case 'checkbox': {
      const c = h('input', { id, type: 'checkbox', checked: !!opts[f.key], onchange: (e: Event) => { opts[f.key] = (e.target as HTMLInputElement).checked; changed(affectsLayout); } });
      return h('label', { class: 'check-row', for: id }, c, h('span', null, f.label));
    }
    case 'date': case 'time': case 'datetime-local': {
      const i = h('input', { id, class: 'input', type: f.type, value: opts[f.key] ?? '', oninput: (e: Event) => { opts[f.key] = (e.target as HTMLInputElement).value; changed(false); } });
      return wrap(i);
    }
    case 'color': {
      const c = h('input', { id, type: 'color', class: 'color', value: opts[f.key], oninput: (e: Event) => { opts[f.key] = (e.target as HTMLInputElement).value; changed(false); } });
      return wrap(c, true);
    }
  }
}
