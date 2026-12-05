import { PDFCheckBox, PDFDropdown, PDFOptionList, PDFRadioGroup, PDFTextField, type PDFField } from '@cantoo/pdf-lib';
import { h } from '../lib/dom';
import { baseName, pdfOut } from '../lib/files';
import { loadPdf, savePdf, UserError } from './common';
import { I } from './icons';
import type { CustomPanel, Tool } from './types';

type Value = string | boolean | string[];

const label = (f: PDFField) => {
  const full = f.getName();
  const last = full.split('.').pop() || full;
  return last.replace(/[_]+/g, ' ').replace(/([a-z])([A-Z])/g, '$1 $2').trim() || full;
};

async function formPanel(file: Parameters<typeof loadPdf>[0]): Promise<CustomPanel> {
  const doc = await loadPdf(file);
  const fields = doc.getForm().getFields().filter((f) => !f.isReadOnly());
  const values: Record<string, Value> = {};
  const rows: HTMLElement[] = [];
  fields.forEach((f, i) => {
    const name = f.getName();
    const id = `form-${i}`;
    const lab = h('label', { class: 'field-label', for: id }, label(f));
    if (f instanceof PDFTextField) {
      values[name] = f.getText() ?? '';
      const multi = f.isMultiline();
      const max = f.getMaxLength();
      const el = h(multi ? 'textarea' : 'input', { id, class: 'input', rows: multi ? 3 : undefined, maxLength: max ?? undefined, autocomplete: 'off',
        oninput: (e: Event) => { values[name] = (e.target as HTMLInputElement).value; } }) as HTMLInputElement;
      el.value = values[name] as string;
      rows.push(h('div', { class: 'field' }, lab, el));
    } else if (f instanceof PDFCheckBox) {
      values[name] = f.isChecked();
      rows.push(h('label', { class: 'check-row', for: id },
        h('input', { id, type: 'checkbox', checked: values[name], onchange: (e: Event) => { values[name] = (e.target as HTMLInputElement).checked; } }),
        h('span', null, label(f))));
    } else if (f instanceof PDFDropdown || f instanceof PDFRadioGroup) {
      const opts = f.getOptions();
      const sel = f instanceof PDFDropdown ? f.getSelected()[0] : f.getSelected();
      values[name] = sel ?? '';
      rows.push(h('div', { class: 'field' }, lab, h('select', { id, class: 'input', onchange: (e: Event) => { values[name] = (e.target as HTMLSelectElement).value; } },
        h('option', { value: '' }, '—'), ...opts.map((o) => h('option', { value: o, selected: o === sel }, o)))));
    } else if (f instanceof PDFOptionList) {
      values[name] = f.getSelected();
      const sel = h('select', { id, class: 'input', multiple: true, size: Math.min(6, f.getOptions().length), onchange: () => { values[name] = [...sel.selectedOptions].map((o) => o.value); } },
        ...f.getOptions().map((o) => h('option', { value: o, selected: (values[name] as string[]).includes(o) }, o)));
      rows.push(h('div', { class: 'field' }, lab, sel));
    }
  });
  if (!rows.length) {
    return { el: h('p', { class: 'muted' }, 'This PDF has no fillable fields. To type onto a flat form, use Sign PDF with a typed signature, or Add watermark for a text stamp.'), state: () => ({ values: {} }) };
  }
  return {
    el: h('div', { class: 'fields' }, h('h2', { class: 'section-title' }, `${rows.length} field${rows.length === 1 ? '' : 's'}`), ...rows),
    state: () => ({ values }),
  };
}

export const fillForm: Tool = {
  id: 'fill-form', name: 'Fill PDF form', category: 'edit', icon: I.form, color: '#0369a1',
  desc: 'Fill in a fillable PDF and lock the answers so every viewer shows them.',
  input: 'pdf', action: 'Save filled form', keywords: 'fillable acroform fields application type answers',
  fields: [{ type: 'checkbox', key: 'lock', label: 'Lock the answers (flatten) so they can’t be changed', default: true }],
  panel: (files) => formPanel(files[0]),
  note: 'Form answers support Latin characters only.',
  async run({ files, custom, opts }) {
    const values: Record<string, Value> = custom?.values ?? {};
    if (!Object.keys(values).length) throw new UserError('This PDF has no fillable fields.');
    const doc = await loadPdf(files[0]);
    const form = doc.getForm();
    for (const [name, v] of Object.entries(values)) {
      const f = form.getFieldMaybe(name);
      if (!f) continue;
      try {
        if (f instanceof PDFTextField) f.setText(String(v) || undefined);
        else if (f instanceof PDFCheckBox) { if (v) f.check(); else f.uncheck(); }
        else if (f instanceof PDFDropdown) { if (v) f.select(String(v)); else f.clear(); }
        else if (f instanceof PDFRadioGroup) { if (v) f.select(String(v)); else f.clear(); }
        else if (f instanceof PDFOptionList) { if ((v as string[]).length) f.select(v as string[]); else f.clear(); }
      } catch (e: any) {
        throw new UserError(`"${label(f)}": ${/maxLength|exceeds/i.test(String(e?.message)) ? 'the answer is too long.' : 'this value is not allowed.'}`);
      }
    }
    try {
      if (opts.lock) form.flatten(); else form.updateFieldAppearances();
    } catch (e: any) {
      if (/encode|WinAnsi/i.test(String(e?.message))) throw new UserError('Only Latin letters can be typed into PDF forms here.');
      throw e;
    }
    return [{ ...pdfOut(`${baseName(files[0].name)}_filled`, await savePdf(doc)), note: opts.lock ? 'Answers locked into the page.' : 'Form filled; fields stay editable.' }];
  },
};
