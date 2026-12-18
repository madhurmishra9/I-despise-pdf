import type { InputFile, Output } from '../lib/files';

export type Category = 'organize' | 'optimize' | 'convert' | 'edit' | 'security';

/** Top-level areas of the app, shown as the first row of chips on the home screen. */
export type Section = 'pdf' | 'image' | 'data' | 'dev' | 'text' | 'design' | 'file' | 'util' | 'business' | 'social' | 'privacy' | 'media';

export const SECTIONS: { id: Section; label: string }[] = [
  { id: 'pdf', label: 'PDF' },
  { id: 'image', label: 'Image' },
  { id: 'text', label: 'Text' },
  { id: 'data', label: 'Data' },
  { id: 'dev', label: 'Developer' },
  { id: 'design', label: 'Design' },
  { id: 'media', label: 'Audio & video' },
  { id: 'file', label: 'Files' },
  { id: 'privacy', label: 'Privacy & security' },
  { id: 'util', label: 'Calculators & utilities' },
  { id: 'business', label: 'Business' },
  { id: 'social', label: 'Social media' },
];

export const CATEGORIES: { id: Category; label: string }[] = [
  { id: 'organize', label: 'Organize' },
  { id: 'optimize', label: 'Optimize' },
  { id: 'convert', label: 'Convert' },
  { id: 'edit', label: 'Edit' },
  { id: 'security', label: 'Security' },
];

type Opts = Record<string, any>;
interface FieldBase { key: string; label: string; help?: string; showIf?: (o: Opts) => boolean }

export type Field =
  | (FieldBase & { type: 'select' | 'segmented'; options: [string, string][]; default: string })
  | (FieldBase & { type: 'text' | 'password' | 'textarea'; default?: string; placeholder?: string; required?: boolean })
  | (FieldBase & { type: 'number'; default: number; min?: number; max?: number; step?: number; suffix?: string })
  | (FieldBase & { type: 'range'; default: number; min: number; max: number; step?: number; format?: (v: number) => string })
  | (FieldBase & { type: 'checkbox'; default: boolean })
  | (FieldBase & { type: 'color'; default: string })
  | (FieldBase & { type: 'date' | 'time' | 'datetime-local'; default: string });

/** Kinds of file a tool takes. See INPUTS in screens/tool.ts. */
export type InputKind = 'pdf' | 'image' | 'text' | 'markdown' | 'csv' | 'epub' | 'any'
  | 'audio' | 'video' | 'media' | 'json' | 'svg' | 'zip' | 'docx' | 'pptx' | 'xlsx' | 'html' | 'gif' | 'code';

export interface RunContext {
  files: InputFile[];
  opts: Opts;
  /** State returned by the tool's custom panel, if any. */
  custom?: any;
  progress: (fraction: number, label?: string) => void;
  signal: AbortSignal;
}

export interface CustomPanel {
  el: HTMLElement;
  state: () => any;
  destroy?: () => void;
}

interface ToolMeta {
  id: string;
  name: string;
  desc: string;
  /** Top-level area; PDF tools leave it out. */
  section?: Section;
  icon: string;
  keywords?: string;
  note?: string;
  /** Hide the tool where it can't work (e.g. no screen capture on phones). */
  available?: () => boolean;
}

/** Pick files, set options, press the action button, get files back. */
export interface Tool extends ToolMeta {
  kind?: 'file';
  category: Category;
  color: string;
  input: InputKind;
  multiple?: boolean;
  minFiles?: number;
  /** Let the user reorder the selected files. */
  sortable?: boolean;
  fields?: Field[];
  /** Read defaults from the chosen file (e.g. existing metadata). */
  prefill?: (file: InputFile) => Promise<Opts>;
  /** Rich interactive editor shown once a file is chosen. */
  panel?: (files: InputFile[], opts: () => Opts) => Promise<CustomPanel>;
  action: string;
  run: (ctx: RunContext) => Promise<Output[]>;
}

// ---------- Live tools: results update as you type ----------

export type LiveInput =
  | { type: 'text'; label?: string; placeholder?: string; rows?: number; sample?: string; mono?: boolean; accept?: string; optional?: boolean }
  | { type: 'text2'; labels: [string, string]; placeholder?: [string, string]; sample?: [string, string]; mono?: boolean; accept?: string }
  | { type: 'file'; accept: InputKind; multiple?: boolean; minFiles?: number; label?: string; /** Also offer picking a whole folder (where the platform can). */ folder?: boolean };

export interface LiveContext {
  text: string;
  text2: string;
  files: InputFile[];
  opts: Opts;
  signal: AbortSignal;
  progress: (fraction: number, label?: string) => void;
}

export type Block =
  | { t: 'text'; value: string; label?: string; mono?: boolean; rows?: number; name?: string; mime?: string; wrap?: boolean }
  | { t: 'stats'; items: [string, string | number][]; label?: string }
  | { t: 'table'; rows: (string | number)[][]; head?: string[]; label?: string; name?: string }
  | { t: 'image'; blob: Blob; name: string; label?: string; width?: number; height?: number; checker?: boolean }
  | { t: 'media'; blob: Blob; name: string; kind: 'audio' | 'video'; label?: string; width?: number; height?: number }
  | { t: 'file'; output: Output; label?: string }
  | { t: 'node'; el: HTMLElement; label?: string }
  | { t: 'html'; html: string; label?: string }
  | { t: 'note'; text: string; kind?: 'ok' | 'warn' | 'error' };

export interface LiveTool extends ToolMeta {
  kind: 'live';
  section: Section;
  /** Sub-group within the section, shown as a heading. */
  group?: string;
  input?: LiveInput;
  fields?: Field[];
  /** Set to wait for a button press instead of updating as you type. */
  action?: string;
  compute: (ctx: LiveContext) => Block | Block[] | null | Promise<Block | Block[] | null>;
}

// ---------- Widgets: fully custom screens (timers, editors, players) ----------

export interface WidgetTool extends ToolMeta {
  kind: 'widget';
  section: Section;
  group?: string;
  /** Build the screen inside host; return a cleanup function. */
  mount: (host: HTMLElement) => (() => void) | void;
}

export type AnyTool = Tool | LiveTool | WidgetTool;
export const isFileTool = (t: AnyTool): t is Tool => !t.kind || t.kind === 'file';
export const sectionOf = (t: AnyTool): Section => (isFileTool(t) ? t.section ?? 'pdf' : t.section);
