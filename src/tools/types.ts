import type { InputFile, Output } from '../lib/files';

export type Category = 'organize' | 'optimize' | 'convert' | 'edit' | 'security';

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
  | (FieldBase & { type: 'color'; default: string });

/** Kinds of file a tool takes. See INPUTS in screens/tool.ts. */
export type InputKind = 'pdf' | 'image' | 'text' | 'markdown' | 'csv' | 'epub' | 'any';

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

export interface Tool {
  id: string;
  name: string;
  desc: string;
  category: Category;
  icon: string;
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
  note?: string;
  keywords?: string;
  run: (ctx: RunContext) => Promise<Output[]>;
}
