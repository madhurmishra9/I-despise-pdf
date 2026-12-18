// User preferences, stored only on this device (localStorage).

export type Theme = 'system' | 'light' | 'dark';

export interface Settings {
  theme: Theme;
  accent: string;
  textSize: 'default' | 'large' | 'xlarge';
  reduceMotion: boolean;
  haptics: boolean;
  showRecent: boolean;
  defaultPageSize: 'fit' | 'a4' | 'letter' | 'legal';
  defaultCompression: 'lossless' | 'low' | 'medium' | 'high';
  confirmLeave: boolean;
}

/** brand = fills (buttons, focus); ink = text and icons in that colour, per theme. */
export const ACCENTS: { id: string; label: string; brand: string; inkLight: string; inkDark: string }[] = [
  { id: 'red', label: 'Red', brand: '#e5322d', inkLight: '#c8241f', inkDark: '#ff6b62' },
  { id: 'blue', label: 'Blue', brand: '#2563eb', inkLight: '#1d4ed8', inkDark: '#6ea2ff' },
  { id: 'green', label: 'Green', brand: '#15803d', inkLight: '#166534', inkDark: '#4cc38a' },
  { id: 'purple', label: 'Purple', brand: '#7c3aed', inkLight: '#6d28d9', inkDark: '#b18cff' },
  { id: 'orange', label: 'Orange', brand: '#ea580c', inkLight: '#c2410c', inkDark: '#ff9a5c' },
  { id: 'pink', label: 'Pink', brand: '#db2777', inkLight: '#be185d', inkDark: '#ff7ab6' },
];

export const DEFAULTS: Settings = {
  theme: 'system',
  accent: 'red',
  textSize: 'default',
  reduceMotion: false,
  haptics: true,
  showRecent: true,
  defaultPageSize: 'fit',
  defaultCompression: 'medium',
  confirmLeave: true,
};

const KEY = 'idp.settings.v1';
const RECENT_KEY = 'idp.recent.v1';
let current: Settings = load();

function load(): Settings {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) || '{}');
    const out = { ...DEFAULTS };
    for (const k of Object.keys(DEFAULTS) as (keyof Settings)[]) {
      if (raw[k] !== undefined && typeof raw[k] === typeof DEFAULTS[k]) (out as any)[k] = raw[k];
    }
    return out;
  } catch { return { ...DEFAULTS }; }
}

export const settings = (): Readonly<Settings> => current;

export function updateSettings(patch: Partial<Settings>) {
  current = { ...current, ...patch };
  try { localStorage.setItem(KEY, JSON.stringify(current)); } catch { /* storage full or disabled */ }
  applySettings();
}

export function resetSettings() {
  try { localStorage.removeItem(KEY); localStorage.removeItem(RECENT_KEY); } catch { /* ignore */ }
  current = { ...DEFAULTS };
  applySettings();
}

const media = window.matchMedia?.('(prefers-color-scheme: dark)');
export const isDark = () => current.theme === 'dark' || (current.theme === 'system' && !!media?.matches);

/** Push the current settings into the document (CSS variables and flags). */
export function applySettings() {
  const root = document.documentElement;
  root.dataset.theme = isDark() ? 'dark' : 'light';
  root.style.colorScheme = isDark() ? 'dark' : 'light';
  const a = ACCENTS.find((x) => x.id === current.accent) ?? ACCENTS[0];
  root.style.setProperty('--brand', a.brand);
  root.style.setProperty('--brand-ink', isDark() ? a.inkDark : a.inkLight);
  root.style.fontSize = current.textSize === 'xlarge' ? '20px' : current.textSize === 'large' ? '18px' : '16px';
  root.classList.toggle('reduce-motion', current.reduceMotion);
  document.querySelectorAll('meta[name="theme-color"]').forEach((m) => m.setAttribute('content', isDark() ? '#141413' : '#f8f7f5'));
}
media?.addEventListener?.('change', () => { if (current.theme === 'system') applySettings(); });

export function haptic(pattern: number | number[] = 12) {
  if (current.haptics) navigator.vibrate?.(pattern);
}

export function recentTools(): string[] {
  try { return JSON.parse(localStorage.getItem(RECENT_KEY) || '[]').filter((x: unknown) => typeof x === 'string').slice(0, 6); }
  catch { return []; }
}

/**
 * Add the open tool to the "Recent" row. Only the tool id is kept, and it's taken
 * from the page address (#/tool/<id>), never from the tool or anything typed into
 * it, so nothing a person enters can end up in storage.
 */
export function rememberTool(id: string) {
  const route = /^#\/tool\/([a-z0-9][a-z0-9-]{0,79})$/.exec(location.hash)?.[1];
  if (!route || route !== id) return;
  const list = [route, ...recentTools().filter((x) => x !== route)].slice(0, 6);
  try { localStorage.setItem(RECENT_KEY, JSON.stringify(list)); } catch { /* ignore */ }
}
