import { caption, confirmDialog, formatBytes, h, icon, localMark, nextFrame, toast } from '../lib/dom';
import { canShare, saveOutput, shareOutput, toInputFile, type InputFile, type Output } from '../lib/files';
import { setLeaveGuard } from '../lib/nav';
import { openPdf, renderThumb } from '../lib/pdfjs';
import { rememberTool, settings } from '../lib/settings';
import { UserError } from '../tools/common';
import { I } from '../tools/icons';
import { TOOLS } from '../tools';
import { INPUTS } from '../lib/inputs';
import { isFileTool, type CustomPanel, type Tool } from '../tools/types';
import { renderField } from '../ui/fields';

/** Result of the previous tool, handed to the next one ("Continue with…"). */
let carry: InputFile[] | null = null;

const isAccepted = (t: Tool, f: File) => INPUTS[t.input].ok(f);

export function renderTool(root: HTMLElement, tool: Tool): () => void {
  let files: InputFile[] = carry ?? [];
  carry = null;
  let panel: CustomPanel | null = null;
  let panelFor = '';
  const opts: Record<string, any> = Object.fromEntries((tool.fields ?? []).map((f) => [f.key, f.default]));
  // User-chosen defaults from Settings.
  if (tool.id === 'jpg-to-pdf' && 'size' in opts) opts.size = settings().defaultPageSize;
  if (tool.id === 'compress' && 'level' in opts) opts.level = settings().defaultCompression;
  /** Work the user would lose by leaving: files picked, or a result not yet saved. */
  let unsaved = false;
  setLeaveGuard(() => unsaved);
  let prefilledFor = '';
  let busy = false;

  const spec = INPUTS[tool.input];
  const picker = h('input', { type: 'file', accept: spec.accept || undefined, multiple: !!tool.multiple, class: 'visually-hidden', id: 'picker', tabIndex: -1 });
  const body = h('div', { class: 'tool-body' });
  const actionBtn = h('button', { class: 'btn primary block', disabled: true }, tool.action);
  const footer = h('div', { class: 'action-bar', hidden: true }, actionBtn);

  root.append(
    h('header', { class: 'bar' },
      h('a', { class: 'icon-btn', href: '#/', 'aria-label': 'Back to all tools' }, icon(I.back, 20)),
      h('h1', { class: 'bar-title' }, tool.name)),
    h('main', { class: 'page' }, body),
    footer, picker,
  );

  const addFiles = (list: FileList | File[]) => {
    const incoming = [...list];
    const ok = incoming.filter((f) => isAccepted(tool, f));
    if (ok.length < incoming.length) toast(`Only ${spec.many} can be used here`, 'error');
    if (!ok.length) return;
    files = tool.multiple ? [...files, ...ok.map(toInputFile)] : [toInputFile(ok[0])];
    unsaved = true;
    draw();
  };
  picker.addEventListener('change', () => { if (picker.files) addFiles(picker.files); picker.value = ''; });
  const choose = () => picker.click();

  // ---------- screens ----------
  const drawEmpty = () => {
    footer.hidden = true;
    const zone = h('div', { class: 'dropzone', tabIndex: 0, role: 'button', onclick: choose,
      onkeydown: (e: KeyboardEvent) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); choose(); } } },
      h('span', { class: 'drop-icon' }, icon(tool.icon, 28)),
      h('p', { class: 'drop-desc' }, caption(tool.desc)),
      h('span', { class: 'btn primary' }, icon(I.upload, 18),
        `Select ${tool.multiple ? spec.many : spec.one}`),
      localMark('Runs on this device · nothing is uploaded'));
    zone.addEventListener('dragover', (e) => { e.preventDefault(); zone.classList.add('over'); });
    zone.addEventListener('dragleave', () => zone.classList.remove('over'));
    zone.addEventListener('drop', (e) => { e.preventDefault(); zone.classList.remove('over'); if (e.dataTransfer?.files) addFiles(e.dataTransfer.files); });
    body.replaceChildren(zone);
  };

  const fileRow = (f: InputFile, i: number) => {
    const thumb = h('span', { class: 'file-thumb' }, icon(tool.input === 'image' ? I.image : I.text, 20));
    if (tool.input === 'pdf' || tool.input === 'image') loadFileThumb(f, tool.input, thumb);
    const move = (d: number) => { const j = i + d; if (j < 0 || j >= files.length) return; [files[i], files[j]] = [files[j], files[i]]; draw(); };
    return h('li', { class: 'file-row' },
      thumb,
      h('span', { class: 'file-meta' }, h('span', { class: 'file-name' }, f.name), h('span', { class: 'mono' }, formatBytes(f.size))),
      tool.sortable && files.length > 1 ? h('span', { class: 'file-order' },
        h('button', { class: 'icon-btn', 'aria-label': `Move ${f.name} up`, disabled: i === 0, onclick: () => move(-1) }, icon(I.up, 18)),
        h('button', { class: 'icon-btn', 'aria-label': `Move ${f.name} down`, disabled: i === files.length - 1, onclick: () => move(1) }, icon(I.down, 18))) : null,
      h('button', { class: 'icon-btn', 'aria-label': `Remove ${f.name}`, onclick: () => { files.splice(i, 1); if (!files.length) unsaved = false; draw(); } }, icon(I.close, 18)),
    );
  };

  const fieldsEl = h('div', { class: 'fields' });
  const drawFields = () => {
    const visible = (tool.fields ?? []).filter((f) => !f.showIf || f.showIf(opts));
    fieldsEl.replaceChildren(...visible.map((f) => renderField(f, opts, (relayout) => { if (relayout) drawFields(); validate(); })));
    fieldsEl.hidden = !visible.length;
  };

  const validate = () => {
    const min = tool.minFiles ?? 1;
    let ok = files.length >= min && !busy;
    for (const f of tool.fields ?? []) {
      if ((f.type === 'text' || f.type === 'password' || f.type === 'textarea') && f.required && (!f.showIf || f.showIf(opts)) && !String(opts[f.key] ?? '').trim()) ok = false;
    }
    actionBtn.disabled = !ok;
    actionBtn.textContent = files.length < min ? `Add at least ${min} files` : tool.action;
  };

  const drawFiles = async () => {
    footer.hidden = false;
    const list = h('ul', { class: 'file-list' }, ...files.map(fileRow));
    const add = tool.multiple ? h('button', { class: 'btn secondary', onclick: choose }, icon(I.plus, 18), spec.add) : h('button', { class: 'btn ghost', onclick: choose }, 'Choose another file');
    const panelHost = h('div', { class: 'panel-host' });
    body.replaceChildren(...kids(
      h('section', { class: 'card' }, h('div', { class: 'row between' }, h('h2', { class: 'section-title' }, tool.multiple ? `${files.length} file${files.length === 1 ? '' : 's'}` : 'File'), tool.sortable && files.length > 1 ? h('span', { class: 'muted small' }, 'Top file comes first') : null), list, add),
      panelHost,
      tool.fields?.length ? h('section', { class: 'card' }, h('h2', { class: 'section-title' }, 'Options'), fieldsEl) : null,
      tool.note ? h('p', { class: 'note' }, icon(I.info, 16), tool.note) : null,
    ));
    if (tool.prefill && files[0] && prefilledFor !== files[0].id) {
      prefilledFor = files[0].id;
      try { Object.assign(opts, await tool.prefill(files[0])); } catch { /* fields stay empty */ }
    }
    drawFields();
    validate();
    if (tool.panel && files.length) {
      const key = files.map((f) => f.id).join();
      if (panelFor !== key || !panel) {
        panel?.destroy?.();
        panel = null;
        panelFor = key;
        panelHost.replaceChildren(h('div', { class: 'card center' }, h('div', { class: 'spinner' })));
        actionBtn.disabled = true;
        try {
          const p = await tool.panel(files, () => opts);
          if (panelFor !== key) { p.destroy?.(); return; }
          panel = p;
        } catch (e) {
          panelHost.replaceChildren(h('div', { class: 'card error' }, errMsg(e)));
          actionBtn.disabled = true;
          return;
        }
      }
      panelHost.replaceChildren(h('section', { class: 'card' }, panel.el));
      validate();
    }
  };

  const draw = () => { if (!files.length) { panel?.destroy?.(); panel = null; panelFor = ''; drawEmpty(); } else drawFiles(); };

  // ---------- run ----------
  actionBtn.addEventListener('click', async () => {
    if (busy) return;
    busy = true;
    validate();
    const ac = new AbortController();
    const bar = h('div', { class: 'progress-fill' });
    const label = h('p', { class: 'progress-label' }, 'Working…');
    const overlay = h('div', { class: 'overlay', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Processing' },
      h('div', { class: 'sheet' },
        h('div', { class: 'spinner lg' }),
        h('h2', null, 'Working on it'),
        localMark('On this device'),
        label,
        h('div', { class: 'progress' }, bar),
        h('button', { class: 'btn ghost', onclick: () => { ac.abort(); label.textContent = 'Cancelling…'; } }, 'Cancel')));
    document.body.appendChild(overlay);
    await nextFrame();
    try {
      const custom = panel ? await panel.state() : undefined;
      const outputs = await tool.run({
        files, opts: { ...opts }, custom, signal: ac.signal,
        progress: (f, l) => { bar.style.width = `${Math.round(Math.min(1, Math.max(0, f)) * 100)}%`; if (l) label.textContent = l; },
      });
      overlay.remove();
      rememberTool(tool.id);
      showResult(outputs);
    } catch (e) {
      overlay.remove();
      if (!(e instanceof UserError && e.message === 'Cancelled')) toast(errMsg(e), 'error');
      if (!(e instanceof UserError)) console.error(e);
    } finally {
      busy = false;
      validate();
    }
  });

  const showResult = (outputs: Output[]) => {
    footer.hidden = true;
    const first = outputs[0];
    const previewHost = h('div', { class: 'result-preview' });
    if (first.mime === 'application/pdf') {
      openPdf(first.bytes).then(async (d) => {
        const c = await renderThumb(d, 1, 200);
        previewHost.replaceChildren(c, h('span', { class: 'mono' }, `${d.numPages} page${d.numPages === 1 ? '' : 's'}`));
        d.loadingTask.destroy();
      }).catch(() => {});
    } else if (first.mime.startsWith('image/')) {
      const url = URL.createObjectURL(new Blob([first.bytes as BlobPart], { type: first.mime }));
      previewHost.append(h('img', { src: url, alt: 'Result preview', onload: () => URL.revokeObjectURL(url) }));
    }
    const doSave = async (o: Output) => {
      try { toast(await saveOutput(o), 'ok'); unsaved = false; }
      catch (e) { if (!/cancel/i.test(String((e as any)?.message))) toast(errMsg(e), 'error'); }
    };
    const doShare = async (o: Output) => { try { await shareOutput(o); unsaved = false; } catch (e) { if (!/cancel/i.test(String((e as any)?.message))) toast(errMsg(e), 'error'); } };

    const pdfResults = outputs.filter((o) => o.mime === 'application/pdf');
    const nextTools = TOOLS.filter(isFileTool).filter((t) => t.input === 'pdf' && t.id !== tool.id);
    const next = pdfResults.length ? h('details', { class: 'card next' },
      h('summary', null, 'Continue with another tool', icon(I.back, 18)),
      h('div', { class: 'chip-row wrap' }, ...nextTools.map((t) => h('a', { class: 'chip', href: `#/tool/${t.id}`, onclick: () => {
        unsaved = false;
        carry = (t.multiple ? pdfResults : [pdfResults[0]]).map((o) => toInputFile(new File([o.bytes as BlobPart], o.name, { type: o.mime })));
      } }, t.name)))) : null;

    body.replaceChildren(...kids(
      h('section', { class: 'card result' },
        previewHost,
        h('div', { class: 'result-head' },
          h('h2', null, icon(I.check, 22), 'Done'),
          first.note ? h('p', { class: 'muted' }, first.note) : null),
        first.details?.length ? h('dl', { class: 'details' }, ...first.details.flatMap(([k, v]) => [h('dt', null, k), h('dd', null, v)])) : null,
        h('ul', { class: 'file-list' }, ...outputs.map((o) => h('li', { class: 'file-row' },
          h('span', { class: 'file-meta' }, h('span', { class: 'file-name' }, o.name), h('span', { class: 'mono' }, formatBytes(o.bytes.length))),
        ))),
        h('div', { class: 'result-actions' + (canShare() ? '' : ' single') },
          h('button', { class: 'btn primary', onclick: () => doSave(first) }, icon(I.download, 18), canShare() ? 'Save' : 'Save as…'),
          canShare() ? h('button', { class: 'btn secondary', onclick: () => doShare(first) }, icon(I.share, 18), 'Share') : null),
        h('button', { class: 'btn ghost', onclick: async () => {
          if (unsaved && settings().confirmLeave && !(await confirmDialog('Start over without saving the result?', 'Start over', 'Cancel'))) return;
          files = []; unsaved = false; draw();
        } }, 'Start over'),
      ),
      next,
    ));
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  // Work handed over from another tool counts as unsaved too.
  if (files.length) unsaved = true;
  draw();
  return () => { panel?.destroy?.(); setLeaveGuard(null); };
}

const kids = (...n: (Node | null | false | undefined)[]) => n.filter(Boolean) as Node[];

function errMsg(e: unknown): string {
  if (e instanceof UserError) return e.message;
  const m = String((e as any)?.message || e || '');
  if (/out of memory|allocation|RangeError/i.test(m)) return 'This file is too large for your device’s memory. Try fewer pages.';
  return m ? `Something went wrong: ${m}` : 'Something went wrong.';
}

async function loadFileThumb(f: InputFile, kind: 'pdf' | 'image', host: HTMLElement) {
  try {
    if (kind === 'image') {
      const url = URL.createObjectURL(f.file);
      const img = h('img', { src: url, alt: '', onload: () => URL.revokeObjectURL(url), onerror: () => URL.revokeObjectURL(url) });
      host.replaceChildren(img);
      return;
    }
    if (f.size > 60 * 1024 * 1024) return;
    const d = await openPdf(await f.bytes());
    const c = await renderThumb(d, 1, 44);
    host.replaceChildren(c);
    host.title = `${d.numPages} pages`;
    d.loadingTask.destroy();
  } catch { /* keep generic icon (e.g. locked PDFs) */ }
}

