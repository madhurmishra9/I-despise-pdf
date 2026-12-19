import { caption, formatBytes, h, icon, localMark, toast } from '../lib/dom';
import { canShare, saveOutput, shareOutput, toInputFile, type InputFile, type Output } from '../lib/files';
import { INPUTS } from '../lib/inputs';
import { rememberTool } from '../lib/settings';
import { sanitizeHtml } from '../lib/sanitize';
import { UserError } from '../tools/common';
import { I } from '../tools/icons';
import type { Block, LiveTool, WidgetTool } from '../tools/types';
import { renderField } from '../ui/fields';

const enc = new TextEncoder();

/** Copy text, falling back to a hidden textarea where the async API is missing. */
export async function copyText(text: string) {
  try { await navigator.clipboard.writeText(text); }
  catch {
    const t = h('textarea', { class: 'visually-hidden', readonly: true });
    t.value = text; document.body.append(t); t.select();
    document.execCommand('copy'); t.remove();
  }
  toast('Copied', 'ok');
}

const extFor = (mime: string) => mime.includes('json') ? 'json' : mime.includes('csv') ? 'csv' : mime.includes('html') ? 'html'
  : mime.includes('xml') ? 'xml' : mime.includes('svg') ? 'svg' : mime.includes('css') ? 'css' : mime.includes('javascript') ? 'js' : 'txt';

async function save(o: Output) {
  try { toast(await saveOutput(o), 'ok'); }
  catch (e) { if (!/cancel/i.test(String((e as any)?.message))) toast(String((e as any)?.message || e), 'error'); }
}
async function share(o: Output) {
  try { await shareOutput(o); } catch (e) { if (!/cancel/i.test(String((e as any)?.message))) toast(String((e as any)?.message || e), 'error'); }
}

function actions(get: () => Output, copy?: () => string) {
  return h('div', { class: 'out-actions' },
    copy ? h('button', { class: 'btn secondary sm', onclick: () => copyText(copy()) }, icon(I.copy, 16), 'Copy') : null,
    h('button', { class: 'btn secondary sm', onclick: () => save(get()) }, icon(I.download, 16), canShare() ? 'Save' : 'Save as…'),
    canShare() ? h('button', { class: 'btn secondary sm', onclick: () => share(get()) }, icon(I.share, 16), 'Share') : null);
}

const blobOutput = async (blob: Blob, name: string): Promise<Output> => ({ name, mime: blob.type || 'application/octet-stream', bytes: new Uint8Array(await blob.arrayBuffer()) });

/** Render one result block. Exported so widgets can reuse the same look. */
export function renderBlock(b: Block, toolName: string): HTMLElement {
  const label = 'label' in b && b.label ? h('h3', { class: 'out-label' }, b.label) : null;
  switch (b.t) {
    case 'text': {
      const name = b.name ?? `${toolName.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.${extFor(b.mime ?? 'text/plain')}`;
      const lines = b.value.split('\n').length;
      const area = h('textarea', { class: 'input out-text' + (b.mono !== false ? ' mono' : '') + (b.wrap === false ? ' nowrap' : ''), readonly: true, spellcheck: false,
        rows: b.rows ?? Math.min(18, Math.max(2, lines + 1)), 'aria-label': b.label ?? 'Result' });
      area.value = b.value;
      return h('section', { class: 'out-block', 'data-out': 'text' }, label, area,
        actions(() => ({ name, mime: b.mime ?? 'text/plain', bytes: enc.encode(b.value) }), () => b.value));
    }
    case 'stats':
      return h('section', { class: 'out-block', 'data-out': 'stats' }, label,
        h('dl', { class: 'out-stats' }, ...b.items.flatMap(([k, v]) => [h('dt', null, k), h('dd', { 'data-k': k }, String(v))])));
    case 'table': {
      const tbl = h('table', { class: 'out-table' },
        b.head ? h('thead', null, h('tr', null, ...b.head.map((c) => h('th', null, String(c))))) : null,
        h('tbody', null, ...b.rows.slice(0, 2000).map((r) => h('tr', null, ...r.map((c) => h('td', null, String(c)))))));
      const csv = () => [b.head, ...b.rows].filter(Boolean).map((r) => r!.map((c) => /[",\n]/.test(String(c)) ? `"${String(c).replace(/"/g, '""')}"` : String(c)).join(',')).join('\n');
      return h('section', { class: 'out-block', 'data-out': 'table' }, label,
        h('div', { class: 'table-wrap' }, tbl),
        b.rows.length > 2000 ? h('p', { class: 'muted small' }, `Showing the first 2,000 of ${b.rows.length} rows`) : null,
        b.name ? actions(() => ({ name: b.name!, mime: 'text/csv', bytes: enc.encode(csv()) }), csv) : null);
    }
    case 'image': {
      const url = URL.createObjectURL(b.blob);
      const img = h('img', { class: 'out-img' + (b.checker ? ' checker' : ''), src: url, alt: b.label ?? 'Result image' });
      const meta = h('span', { class: 'mono small muted' }, [b.width && b.height ? `${b.width}×${b.height}` : '', formatBytes(b.blob.size)].filter(Boolean).join(' · '));
      return h('section', { class: 'out-block', 'data-out': 'image', 'data-name': b.name }, label, img, meta,
        h('div', { class: 'out-actions' },
          h('button', { class: 'btn secondary sm', onclick: async () => save(await blobOutput(b.blob, b.name)) }, icon(I.download, 16), canShare() ? 'Save' : 'Save as…'),
          canShare() ? h('button', { class: 'btn secondary sm', onclick: async () => share(await blobOutput(b.blob, b.name)) }, icon(I.share, 16), 'Share') : null));
    }
    case 'media': {
      const url = URL.createObjectURL(b.blob);
      const el = b.kind === 'video' ? h('video', { class: 'out-video', src: url, controls: true, playsinline: true, preload: 'metadata' }) : h('audio', { class: 'out-audio', src: url, controls: true, preload: 'metadata' });
      const meta = h('span', { class: 'mono small muted' }, [b.width && b.height ? `${b.width}×${b.height}` : '', formatBytes(b.blob.size)].filter(Boolean).join(' · '));
      return h('section', { class: 'out-block', 'data-out': 'media', 'data-name': b.name }, label, el, meta,
        h('div', { class: 'out-actions' },
          h('button', { class: 'btn secondary sm', onclick: async () => save(await blobOutput(b.blob, b.name)) }, icon(I.download, 16), canShare() ? 'Save' : 'Save as…'),
          canShare() ? h('button', { class: 'btn secondary sm', onclick: async () => share(await blobOutput(b.blob, b.name)) }, icon(I.share, 16), 'Share') : null));
    }
    case 'file':
      return h('section', { class: 'out-block', 'data-out': 'file', 'data-name': b.output.name }, label,
        h('div', { class: 'file-row' }, h('span', { class: 'file-meta' }, h('span', { class: 'file-name' }, b.output.name), h('span', { class: 'mono' }, formatBytes(b.output.bytes.length)))),
        actions(() => b.output));
    case 'node':
      return h('section', { class: 'out-block', 'data-out': 'node' }, label, b.el);
    case 'html': {
      const div = h('div', { class: 'out-html prose' });
      div.append(sanitizeHtml(b.html));
      return h('section', { class: 'out-block', 'data-out': 'html' }, label, div);
    }
    case 'note':
    {
      // Notes can quote error messages, which can quote the input: always plain text, never markup.
      const msg = h('span'); msg.textContent = b.text;
      return h('p', { class: `note out-note ${b.kind ?? ''}`, 'data-out': 'note' }, icon(b.kind === 'error' ? I.close : b.kind === 'ok' ? I.check : I.info, 16), msg);
    }
  }
}

function errText(e: unknown) {
  if (e instanceof UserError) return e.message;
  const m = String((e as any)?.message || e || '');
  return m ? `Something went wrong: ${m}` : 'Something went wrong.';
}

function bar(name: string) {
  return h('header', { class: 'bar' },
    h('a', { class: 'icon-btn', href: '#/', 'aria-label': 'Back to all tools' }, icon(I.back, 20)),
    h('h1', { class: 'bar-title' }, name));
}

export function renderLive(root: HTMLElement, tool: LiveTool): () => void {
  const opts: Record<string, any> = Object.fromEntries((tool.fields ?? []).map((f) => [f.key, f.default]));
  let files: InputFile[] = [];
  let gen = 0;
  let ac: AbortController | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const inp = tool.input;

  const out = h('div', { class: 'out', id: 'out', 'data-state': 'idle', 'data-gen': '0', 'aria-live': 'polite' });
  const outCard = h('section', { class: 'card out-card', hidden: true }, out);
  const fieldsEl = h('div', { class: 'fields' });
  const body = h('div', { class: 'tool-body' });
  const progressLabel = h('span', { class: 'muted small' });

  const text1 = h('textarea', { class: 'input in-text' + (inp && 'mono' in inp && inp.mono ? ' mono' : ''), id: 'in-text', spellcheck: false, autocapitalize: 'off',
    rows: inp?.type === 'text' ? inp.rows ?? 8 : 7, placeholder: inp?.type === 'text' ? inp.placeholder ?? '' : inp?.type === 'text2' ? inp.placeholder?.[0] ?? '' : '' });
  const text2 = h('textarea', { class: 'input in-text' + (inp?.type === 'text2' && inp.mono ? ' mono' : ''), id: 'in-text2', spellcheck: false, autocapitalize: 'off',
    rows: 7, placeholder: inp?.type === 'text2' ? inp.placeholder?.[1] ?? '' : '' });
  const counter = h('span', { class: 'mono small muted in-count' });

  const run = async () => {
    const my = ++gen;
    ac?.abort();
    ac = new AbortController();
    out.dataset.state = 'busy';
    const needFiles = inp?.type === 'file';
    const minFiles = inp?.type === 'file' ? inp.minFiles ?? 1 : 0;
    if (needFiles && files.length < minFiles) { outCard.hidden = true; out.replaceChildren(); out.dataset.state = 'idle'; out.dataset.gen = String(my); return; }
    if (inp?.type === 'text' && !inp.optional && !text1.value.trim() && !tool.action) { outCard.hidden = true; out.replaceChildren(); out.dataset.state = 'idle'; out.dataset.gen = String(my); return; }
    let blocks: Block[];
    try {
      const r = await tool.compute({ text: text1.value, text2: text2.value, files, opts: { ...opts }, signal: ac.signal,
        progress: (f, l) => { progressLabel.textContent = `${l ?? 'Working…'} ${Math.round(f * 100)}%`; } });
      blocks = r == null ? [] : Array.isArray(r) ? r : [r];
      if (my === gen) rememberTool(tool.id);
    } catch (e) {
      if (ac.signal.aborted && my !== gen) return;
      if (!(e instanceof UserError)) console.warn(e);
      blocks = [{ t: 'note', kind: 'error', text: errText(e) }];
    }
    if (my !== gen) return;
    if ((window as any).__idpTest) (window as any).__idpLast = blocks;
    progressLabel.textContent = '';
    out.replaceChildren(...blocks.map((b) => renderBlock(b, tool.name)));
    outCard.hidden = !blocks.length;
    out.dataset.state = blocks.some((b) => b.t === 'note' && b.kind === 'error') ? 'error' : 'ready';
    out.dataset.gen = String(my);
  };
  const schedule = (delay = 160) => {
    if (tool.action) return;
    clearTimeout(timer);
    out.dataset.state = 'busy';
    timer = setTimeout(run, delay);
  };

  const updateCount = () => {
    const v = text1.value;
    counter.textContent = v ? `${v.length.toLocaleString()} chars · ${v.split('\n').length.toLocaleString()} lines` : '';
  };
  text1.addEventListener('input', () => { updateCount(); schedule(); });
  text2.addEventListener('input', () => schedule());

  // Open a text file into a textarea.
  const loadInto = (target: HTMLTextAreaElement, accept?: string) => {
    const p = h('input', { type: 'file', class: 'visually-hidden', accept: accept ?? '.txt,.md,.csv,.tsv,.json,.xml,.yaml,.yml,.html,.htm,.css,.js,.ts,.sql,.log,text/*' });
    p.addEventListener('change', async () => {
      const f = p.files?.[0]; p.remove();
      if (!f) return;
      target.value = await f.text(); target.dispatchEvent(new Event('input'));
    });
    document.body.append(p); p.click();
  };
  const textTools = (target: HTMLTextAreaElement, sample?: string, accept?: string) => h('div', { class: 'in-tools' },
    sample ? h('button', { class: 'chip sm', type: 'button', onclick: () => { target.value = sample; target.dispatchEvent(new Event('input')); } }, 'Sample') : null,
    h('button', { class: 'chip sm', type: 'button', onclick: async () => {
      try { const t = await navigator.clipboard.readText(); target.value = t; target.dispatchEvent(new Event('input')); }
      catch { toast('Paste with your keyboard or long-press the box'); target.focus(); }
    } }, 'Paste'),
    h('button', { class: 'chip sm', type: 'button', onclick: () => loadInto(target, accept) }, 'Open file'),
    h('button', { class: 'chip sm', type: 'button', onclick: () => { target.value = ''; target.dispatchEvent(new Event('input')); } }, 'Clear'));

  // ---------- file input ----------
  const picker = h('input', { type: 'file', class: 'visually-hidden', id: 'picker', tabIndex: -1,
    accept: inp?.type === 'file' ? INPUTS[inp.accept].accept || undefined : undefined, multiple: inp?.type === 'file' && !!inp.multiple });
  // Folders: Chrome, Edge, Safari and the desktop app can pick a whole folder; phones pick files instead.
  const canFolder = inp?.type === 'file' && !!inp.folder && 'webkitdirectory' in HTMLInputElement.prototype && !/Android|iPhone|iPad/i.test(navigator.userAgent);
  const dirPicker = h('input', { type: 'file', class: 'visually-hidden', id: 'picker-dir', tabIndex: -1, multiple: true }) as HTMLInputElement;
  if (inp?.type === 'file' && inp.folder) { dirPicker.setAttribute('webkitdirectory', ''); dirPicker.addEventListener('change', () => { if (dirPicker.files) addFiles(dirPicker.files); dirPicker.value = ''; }); }
  const folderBtn = (cls: string) => (canFolder ? h('button', { class: cls, type: 'button', id: 'pick-folder', onclick: (e: Event) => { e.stopPropagation(); dirPicker.click(); } }, icon(I.folder, 18), 'Select a folder') : null);
  const fileList = h('ul', { class: 'file-list' });
  const fileCard = h('section', { class: 'card' });
  const drawFiles = () => {
    if (inp?.type !== 'file') return;
    const spec = INPUTS[inp.accept];
    fileList.replaceChildren(...files.map((f, i) => h('li', { class: 'file-row' },
      h('span', { class: 'file-meta' }, h('span', { class: 'file-name' }, f.name), h('span', { class: 'mono' }, formatBytes(f.size))),
      h('button', { class: 'icon-btn', 'aria-label': `Remove ${f.name}`, onclick: () => { files.splice(i, 1); drawFiles(); schedule(0); } }, icon(I.close, 18)))));
    if (!files.length) {
      const zone = h('div', { class: 'dropzone compact', tabIndex: 0, role: 'button', onclick: () => picker.click(),
        onkeydown: (e: KeyboardEvent) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); picker.click(); } } },
        h('span', { class: 'btn primary' }, icon(I.upload, 18), `Select ${inp.multiple ? spec.many : spec.one}`), folderBtn('btn secondary'),
        localMark('Runs on this device · nothing is uploaded'));
      zone.addEventListener('dragover', (e) => { e.preventDefault(); zone.classList.add('over'); });
      zone.addEventListener('dragleave', () => zone.classList.remove('over'));
      zone.addEventListener('drop', (e) => { e.preventDefault(); zone.classList.remove('over'); if (e.dataTransfer?.files) addFiles(e.dataTransfer.files); });
      fileCard.replaceChildren(zone);
    } else {
      fileCard.replaceChildren(
        h('div', { class: 'row between' }, h('h2', { class: 'section-title' }, inp.label ?? (inp.multiple ? `${files.length} file${files.length === 1 ? '' : 's'}` : 'File'))),
        fileList,
        h('div', { class: 'row' }, h('button', { class: 'btn ghost', onclick: () => picker.click() }, inp.multiple ? spec.add : 'Choose another file'), folderBtn('btn ghost')));
    }
  };
  const addFiles = (list: FileList | File[]) => {
    if (inp?.type !== 'file') return;
    const spec = INPUTS[inp.accept];
    const incoming = [...list];
    const ok = incoming.filter((f) => spec.ok(f));
    if (ok.length < incoming.length) toast(`Only ${spec.many} can be used here`, 'error');
    if (!ok.length) return;
    files = inp.multiple ? [...files, ...ok.map(toInputFile)] : [toInputFile(ok[0])];
    drawFiles();
    schedule(0);
  };
  picker.addEventListener('change', () => { if (picker.files) addFiles(picker.files); picker.value = ''; });

  // ---------- fields ----------
  const visibleKeys = () => (tool.fields ?? []).filter((f) => !f.showIf || f.showIf(opts)).map((f) => f.key).join();
  const drawFields = () => {
    const visible = (tool.fields ?? []).filter((f) => !f.showIf || f.showIf(opts));
    const shown = visibleKeys();
    fieldsEl.replaceChildren(...visible.map((f) => renderField(f, opts, (relayout) => {
      // Typing in a field can reveal others (e.g. an HMAC key shows the hash choice): redraw, keeping focus.
      if (relayout || visibleKeys() !== shown) {
        const a = document.activeElement as HTMLInputElement | null; const id = a?.id; const sel = a && 'selectionStart' in a ? [a.selectionStart, a.selectionEnd] : null;
        drawFields();
        const b = id ? (document.getElementById(id) as HTMLInputElement | null) : null;
        if (b && b !== a) { b.focus(); if (sel && sel[0] != null) try { b.setSelectionRange(sel[0], sel[1]); } catch { /* not a text field */ } }
      }
      schedule();
    })));
  };

  const actionBtn = tool.action ? h('button', { class: 'btn primary block', id: 'run', onclick: () => run() }, tool.action) : null;

  root.append(bar(tool.name), h('main', { class: 'page' }, body), picker, dirPicker);
  body.append(...[
    h('p', { class: 'tool-intro muted' }, caption(tool.desc)),
    inp?.type === 'text' ? h('section', { class: 'card' },
      h('div', { class: 'row between' }, h('label', { class: 'section-title', for: 'in-text' }, inp.label ?? 'Input'), counter),
      text1, textTools(text1, inp.sample, inp.accept)) : null,
    inp?.type === 'text2' ? h('section', { class: 'card two-up' },
      h('div', { class: 'col' }, h('label', { class: 'section-title', for: 'in-text' }, inp.labels[0]), text1, textTools(text1, inp.sample?.[0], inp.accept)),
      h('div', { class: 'col' }, h('label', { class: 'section-title', for: 'in-text2' }, inp.labels[1]), text2, textTools(text2, inp.sample?.[1], inp.accept))) : null,
    inp?.type === 'file' ? fileCard : null,
    tool.fields?.length ? h('section', { class: 'card' }, h('h2', { class: 'section-title' }, 'Options'), fieldsEl) : null,
    actionBtn,
    progressLabel,
    outCard,
    tool.note ? h('p', { class: 'note' }, icon(I.info, 16), tool.note) : null,
  ].filter(Boolean) as HTMLElement[]);
  drawFiles();
  drawFields();
  // Tools without a required input show their result straight away.
  if (!inp || (inp.type === 'text' && inp.optional) || (inp.type === 'file' && inp.minFiles === 0)) { if (tool.action) void run(); else schedule(0); }
  return () => { clearTimeout(timer); ac?.abort(); };
}

export function renderWidget(root: HTMLElement, tool: WidgetTool): () => void {
  const host = h('div', { class: 'tool-body widget' });
  root.append(bar(tool.name), h('main', { class: 'page' }, h('p', { class: 'tool-intro muted' }, caption(tool.desc)), host,
    tool.note ? h('p', { class: 'note' }, icon(I.info, 16), tool.note) : null));
  rememberTool(tool.id);
  const cleanup = tool.mount(host);
  return () => { cleanup?.(); };
}
