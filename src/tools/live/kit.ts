// Small helpers that keep the hundreds of live-tool definitions short.
import { UserError } from '../common';
import type { Block, Field, LiveContext, LiveTool, Section } from '../types';

type Opts = Record<string, any>;
type Result = Block | Block[] | null;

export const fail = (msg: string): never => { throw new UserError(msg); };
export const lines = (s: string) => s.replace(/\r\n?/g, '\n').split('\n');
export const out = (value: string, extra: Partial<Extract<Block, { t: 'text' }>> = {}): Block => ({ t: 'text', value, ...extra });
export const stats = (items: [string, string | number][], label?: string): Block => ({ t: 'stats', items, label });
export const table = (head: string[] | undefined, rows: (string | number)[][], extra: { label?: string; name?: string } = {}): Block => ({ t: 'table', head, rows, ...extra });
export const note = (text: string, kind?: 'ok' | 'warn' | 'error'): Block => ({ t: 'note', text, kind });
export const num = (n: number, max = 6) => Number.isFinite(n) ? n.toLocaleString('en-US', { maximumFractionDigits: max }) : '—';
export const fmt = (n: number, d = 2) => Number.isFinite(n) ? n.toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d }) : '—';

interface Common {
  id: string; name: string; desc: string; icon: string; group?: string; keywords?: string; note?: string; fields?: Field[]; action?: string;
}

/** A tool that turns one text box into a result. */
export function textTool(section: Section, d: Common & {
  sample?: string; placeholder?: string; mono?: boolean; rows?: number; label?: string; accept?: string; optional?: boolean;
  fn: (text: string, o: Opts, ctx: LiveContext) => Result | Promise<Result>;
}): LiveTool {
  return {
    kind: 'live', section, id: d.id, name: d.name, desc: d.desc, icon: d.icon, group: d.group, keywords: d.keywords, note: d.note, fields: d.fields, action: d.action,
    input: { type: 'text', sample: d.sample, placeholder: d.placeholder, mono: d.mono, rows: d.rows, label: d.label, accept: d.accept, optional: d.optional },
    compute: (ctx) => d.fn(ctx.text, ctx.opts, ctx),
  };
}

/** Two text boxes side by side (diffs and comparisons). */
export function pairTool(section: Section, d: Common & {
  labels: [string, string]; sample?: [string, string]; mono?: boolean;
  fn: (a: string, b: string, o: Opts) => Result | Promise<Result>;
}): LiveTool {
  return {
    kind: 'live', section, id: d.id, name: d.name, desc: d.desc, icon: d.icon, group: d.group, keywords: d.keywords, note: d.note, fields: d.fields, action: d.action,
    input: { type: 'text2', labels: d.labels, sample: d.sample, mono: d.mono },
    compute: (ctx) => d.fn(ctx.text, ctx.text2, ctx.opts),
  };
}

/** Options only (calculators, generators): the result shows straight away. */
export function formTool(section: Section, d: Common & { fields: Field[]; fn: (o: Opts, ctx: LiveContext) => Result | Promise<Result> }): LiveTool {
  return {
    kind: 'live', section, id: d.id, name: d.name, desc: d.desc, icon: d.icon, group: d.group, keywords: d.keywords, note: d.note, fields: d.fields, action: d.action,
    compute: (ctx) => d.fn(ctx.opts, ctx),
  };
}

/** Pick file(s), then see the result. */
export function fileTool(section: Section, d: Common & {
  accept: import('../types').InputKind; multiple?: boolean; minFiles?: number; label?: string; folder?: boolean;
  fn: (ctx: LiveContext) => Result | Promise<Result>;
}): LiveTool {
  return {
    kind: 'live', section, id: d.id, name: d.name, desc: d.desc, icon: d.icon, group: d.group, keywords: d.keywords, note: d.note, fields: d.fields, action: d.action,
    input: { type: 'file', accept: d.accept, multiple: d.multiple, minFiles: d.minFiles, label: d.label, folder: d.folder },
    compute: d.fn,
  };
}

// ---------- field shorthands ----------
export const fNum = (key: string, label: string, def: number, x: { min?: number; max?: number; step?: number; suffix?: string; help?: string; showIf?: (o: Opts) => boolean } = {}): Field =>
  ({ type: 'number', key, label, default: def, ...x });
export const fText = (key: string, label: string, def = '', x: { placeholder?: string; help?: string; showIf?: (o: Opts) => boolean } = {}): Field =>
  ({ type: 'text', key, label, default: def, ...x });
export const fArea = (key: string, label: string, def = '', x: { placeholder?: string; help?: string; showIf?: (o: Opts) => boolean } = {}): Field =>
  ({ type: 'textarea', key, label, default: def, ...x });
export const fSel = (key: string, label: string, options: [string, string][], def = options[0][0], x: { help?: string; showIf?: (o: Opts) => boolean } = {}): Field =>
  ({ type: 'select', key, label, options, default: def, ...x });
export const fSeg = (key: string, label: string, options: [string, string][], def = options[0][0], x: { help?: string; showIf?: (o: Opts) => boolean } = {}): Field =>
  ({ type: 'segmented', key, label, options, default: def, ...x });
export const fChk = (key: string, label: string, def = false, x: { showIf?: (o: Opts) => boolean } = {}): Field =>
  ({ type: 'checkbox', key, label, default: def, ...x });
export const fColor = (key: string, label: string, def: string): Field => ({ type: 'color', key, label, default: def });
export const fRange = (key: string, label: string, def: number, min: number, max: number, step = 1, format?: (v: number) => string): Field =>
  ({ type: 'range', key, label, default: def, min, max, step, format });
export const fDate = (key: string, label: string, def: string, type: 'date' | 'time' | 'datetime-local' = 'date'): Field => ({ type, key, label, default: def });

export const today = (offsetDays = 0) => { const d = new Date(); d.setDate(d.getDate() + offsetDays); return d.toISOString().slice(0, 10); };

/** Read a number option, rejecting blanks with a friendly message. */
export function need(o: Opts, key: string, label: string): number {
  const v = Number(o[key]);
  if (!Number.isFinite(v)) fail(`Enter a number for ${label}`);
  return v;
}

/** Deterministic, seedable random numbers (so generators can be tested). */
export function rng(seed?: number) {
  if (seed === undefined || !Number.isFinite(seed)) {
    return () => { const a = new Uint32Array(1); crypto.getRandomValues(a); return a[0] / 2 ** 32; };
  }
  let s = seed >>> 0 || 1;
  return () => { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; return (s >>> 0) / 2 ** 32; };
}
export const pick = <T,>(arr: T[], r: () => number) => arr[Math.floor(r() * arr.length)];

export const download = (name: string, mime: string, bytes: Uint8Array): Block => ({ t: 'file', output: { name, mime, bytes } });
