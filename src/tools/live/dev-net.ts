// Developer tools: IP maths, permissions, the browser and device.
import { h } from '../../lib/dom';
import { I } from '../icons';
import type { LiveTool, WidgetTool } from '../types';
import { renderBlock } from '../../screens/live';
import { fChk, fNum, fSeg, fText, fail, formTool, note, out, stats, table, textTool } from './kit';

const T = (d: Parameters<typeof textTool>[1]) => textTool('dev', d);

// ---------- IPv4 ----------
export function ip4(s: string): number {
  const t = s.trim();
  if (/^\d+$/.test(t) && +t <= 0xffffffff) return +t >>> 0;
  if (/^0x[0-9a-f]{1,8}$/i.test(t)) return parseInt(t, 16) >>> 0;
  const p = t.split('.');
  if (p.length !== 4 || p.some((x) => !/^\d{1,3}$/.test(x) || +x > 255)) fail(`“${t}” isn’t a valid IPv4 address`);
  return ((+p[0] << 24) | (+p[1] << 16) | (+p[2] << 8) | +p[3]) >>> 0;
}
export const ip4s = (n: number) => [n >>> 24, (n >>> 16) & 255, (n >>> 8) & 255, n & 255].join('.');
const maskOf = (bits: number) => (bits === 0 ? 0 : (0xffffffff << (32 - bits)) >>> 0);
export function parseCidr(s: string) {
  const t = s.trim();
  const m = t.match(/^([\d.]+)\s*(?:\/\s*(\d{1,2})|\s+([\d.]+))?$/);
  if (!m) fail('Enter an address like 192.168.1.10/24 or 10.0.0.0 255.255.0.0');
  const ip = ip4(m![1]);
  let bits = 32;
  if (m![2] !== undefined) { bits = +m![2]; if (bits > 32) fail('The prefix length must be 0–32'); }
  else if (m![3]) { const mk = ip4(m![3]); bits = 32 - Math.log2(((~mk) >>> 0) + 1); if (!Number.isInteger(bits) || maskOf(bits) !== mk) fail(`${m![3]} isn’t a valid subnet mask`); }
  return { ip, bits };
}
export function subnet(ip: number, bits: number) {
  const mask = maskOf(bits); const net = (ip & mask) >>> 0; const bc = (net | (~mask >>> 0)) >>> 0;
  const total = 2 ** (32 - bits);
  const usable = bits >= 31 ? total : total - 2;
  return { net, bc, mask, first: bits >= 31 ? net : net + 1, last: bits >= 31 ? bc : bc - 1, total, usable, wildcard: (~mask) >>> 0 };
}
export function ipClass(ip: number) {
  const a = ip >>> 24, b = (ip >>> 16) & 255;
  const priv = a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168);
  const kind = a === 127 ? 'Loopback' : a === 169 && b === 254 ? 'Link-local' : priv ? 'Private (RFC 1918)' : a === 100 && b >= 64 && b <= 127 ? 'Carrier-grade NAT' : a >= 224 && a <= 239 ? 'Multicast' : a >= 240 ? 'Reserved' : a === 0 ? 'This network' : 'Public';
  return { cls: a < 128 ? 'A' : a < 192 ? 'B' : a < 224 ? 'C' : a < 240 ? 'D (multicast)' : 'E (reserved)', kind };
}
/** Smallest list of CIDR blocks covering start..end. */
export function rangeToCidrs(start: number, end: number) {
  if (start > end) [start, end] = [end, start];
  const res: string[] = []; let cur = start;
  while (cur <= end) {
    let bits = 32;
    while (bits > 0) { const mask = maskOf(bits - 1); const size = 2 ** (32 - bits + 1); if (((cur & mask) >>> 0) !== cur || cur + size - 1 > end) break; bits--; }
    res.push(`${ip4s(cur)}/${bits}`);
    cur += 2 ** (32 - bits);
    if (cur > 0xffffffff) break;
  }
  return res;
}

// ---------- IPv6 ----------
export function ip6(s: string): bigint {
  let t = s.trim().replace(/^\[|\]$/g, '').replace(/%.*$/, '');
  const v4 = t.match(/(\d+\.\d+\.\d+\.\d+)$/);
  if (v4) { const n = ip4(v4[1]); t = t.slice(0, -v4[1].length) + `${(n >>> 16).toString(16)}:${(n & 0xffff).toString(16)}`; }
  const halves = t.split('::');
  if (halves.length > 2) fail('An IPv6 address can contain :: only once');
  const a = halves[0] ? halves[0].split(':') : [], b = halves.length === 2 && halves[1] ? halves[1].split(':') : [];
  const fill = halves.length === 2 ? 8 - a.length - b.length : 0;
  if ((halves.length === 1 && a.length !== 8) || fill < 0) fail('An IPv6 address has 8 groups of hex digits (or uses :: for zeros)');
  const groups = [...a, ...Array(fill).fill('0'), ...b];
  let n = 0n;
  for (const g of groups) { if (!/^[0-9a-f]{1,4}$/i.test(g)) fail(`“${g}” isn’t a valid IPv6 group`); n = (n << 16n) | BigInt(parseInt(g, 16)); }
  return n;
}
export function ip6Full(n: bigint) { return Array.from({ length: 8 }, (_, i) => ((n >> BigInt(16 * (7 - i))) & 0xffffn).toString(16).padStart(4, '0')).join(':'); }
export function ip6Short(n: bigint) {
  const g = Array.from({ length: 8 }, (_, i) => ((n >> BigInt(16 * (7 - i))) & 0xffffn).toString(16));
  let best = -1, len = 0;
  for (let i = 0; i < 8; i++) { if (g[i] !== '0') continue; let j = i; while (j < 8 && g[j] === '0') j++; if (j - i > len && j - i > 1) { best = i; len = j - i; } i = j; }
  if (best < 0) return g.join(':');
  return `${g.slice(0, best).join(':')}::${g.slice(best + len).join(':')}`;
}
const ip6Kind = (n: bigint) => {
  const top = Number(n >> 112n);
  if (n === 0n) return 'Unspecified'; if (n === 1n) return 'Loopback';
  if ((n >> 32n) === 0xffffn) return 'IPv4-mapped';
  if ((top & 0xffc0) === 0xfe80) return 'Link-local'; if ((top & 0xfe00) === 0xfc00) return 'Unique local (private)';
  if ((top & 0xff00) === 0xff00) return 'Multicast'; if (top === 0x2001 && Number((n >> 96n) & 0xffffn) === 0x0db8) return 'Documentation';
  if ((top & 0xe000) === 0x2000) return 'Global unicast'; return 'Reserved';
};

// ---------- chmod ----------
const PERM = ['owner', 'group', 'others'];
function chmodFrom(input: string) {
  const t = input.trim();
  if (/^[0-7]{3,4}$/.test(t)) return parseInt(t, 8);
  const sym = t.replace(/^[-dlcbps]/, (c) => (t.length === 10 ? '' : c));
  if (/^[-rwxsStT]{9}$/.test(sym)) {
    let m = 0;
    for (let i = 0; i < 3; i++) {
      const [r, w, x] = sym.slice(i * 3, i * 3 + 3);
      if (r === 'r') m |= 4 << ((2 - i) * 3); if (w === 'w') m |= 2 << ((2 - i) * 3);
      if (x === 'x' || x === 's' || x === 't') m |= 1 << ((2 - i) * 3);
      if (/[sS]/.test(x) && i < 2) m |= i === 0 ? 0o4000 : 0o2000; if (/[tT]/.test(x) && i === 2) m |= 0o1000;
    }
    return m;
  }
  return fail('Enter an octal mode like 755 or 4755, or symbols like rwxr-xr-x');
}
export function chmodSym(m: number) {
  let s = '';
  for (let i = 0; i < 3; i++) {
    const v = (m >> ((2 - i) * 3)) & 7;
    s += v & 4 ? 'r' : '-'; s += v & 2 ? 'w' : '-';
    const special = i === 0 ? m & 0o4000 : i === 1 ? m & 0o2000 : m & 0o1000;
    s += special ? (v & 1 ? (i === 2 ? 't' : 's') : i === 2 ? 'T' : 'S') : v & 1 ? 'x' : '-';
  }
  return s;
}

// ---------- user agent ----------
export function parseUA(ua: string) {
  const m = (re: RegExp) => ua.match(re);
  let browser = 'Unknown', bv = '', engine = 'Unknown', os = 'Unknown', ov = '', device = /Mobi|iPhone|Android.*Mobile/i.test(ua) ? 'Phone' : /iPad|Tablet|Android(?!.*Mobile)/i.test(ua) ? 'Tablet' : 'Desktop';
  let r: RegExpMatchArray | null;
  if ((r = m(/Edg(?:e|A|iOS)?\/([\d.]+)/))) { browser = 'Microsoft Edge'; bv = r[1]; }
  else if ((r = m(/OPR\/([\d.]+)/))) { browser = 'Opera'; bv = r[1]; }
  else if ((r = m(/SamsungBrowser\/([\d.]+)/))) { browser = 'Samsung Internet'; bv = r[1]; }
  else if ((r = m(/Firefox\/([\d.]+)/)) || (r = m(/FxiOS\/([\d.]+)/))) { browser = 'Firefox'; bv = r[1]; }
  else if ((r = m(/CriOS\/([\d.]+)/))) { browser = 'Chrome (iOS)'; bv = r[1]; }
  else if ((r = m(/Electron\/([\d.]+)/))) { browser = 'Electron'; bv = r[1]; }
  else if ((r = m(/Chrome\/([\d.]+)/))) { browser = /; wv\)/.test(ua) ? 'Android WebView' : 'Chrome'; bv = r[1]; }
  else if ((r = m(/Version\/([\d.]+).*Safari/))) { browser = 'Safari'; bv = r[1]; }
  else if (/AppleWebKit/.test(ua) && /Mobile\//.test(ua)) browser = 'iOS WebView';
  if (/Gecko\/\d/.test(ua) && /Firefox/.test(ua)) engine = 'Gecko'; else if (/Chrome\//.test(ua) && !/CriOS|FxiOS|EdgiOS/.test(ua)) engine = 'Blink'; else if (/AppleWebKit/.test(ua)) engine = 'WebKit';
  if ((r = m(/Windows NT ([\d.]+)/))) { os = 'Windows'; ov = ({ '10.0': '10/11', '6.3': '8.1', '6.2': '8', '6.1': '7' } as Record<string, string>)[r[1]] ?? r[1]; }
  else if ((r = m(/(?:iPhone|CPU) OS ([\d_]+)/))) { os = /iPad/.test(ua) ? 'iPadOS' : 'iOS'; ov = r[1].replace(/_/g, '.'); }
  else if ((r = m(/Mac OS X ([\d_.]+)/))) { os = 'macOS'; ov = r[1].replace(/_/g, '.'); }
  else if ((r = m(/Android ([\d.]+)/))) { os = 'Android'; ov = r[1]; }
  else if (/CrOS/.test(ua)) os = 'ChromeOS'; else if (/Linux/.test(ua)) os = 'Linux';
  const bot = /bot|crawl|spider|slurp|curl|wget|python-requests|headless/i.test(ua);
  return { browser, bv, engine, os, ov, device: bot ? 'Bot / script' : device, bot };
}

// ---------- browser info ----------
function browserRows(): [string, string][] {
  const n = navigator as any; const s = screen;
  const ua = parseUA(navigator.userAgent);
  const yes = (b: unknown) => (b ? 'Yes' : 'No');
  let gpu = '—';
  try { const c = document.createElement('canvas').getContext('webgl'); const ext = c?.getExtension('WEBGL_debug_renderer_info'); gpu = ext ? String(c!.getParameter(ext.UNMASKED_RENDERER_WEBGL)) : c ? 'WebGL available' : 'No WebGL'; } catch { /* */ }
  return [
    ['Browser', `${ua.browser} ${ua.bv}`.trim()], ['Engine', ua.engine], ['Operating system', `${ua.os} ${ua.ov}`.trim()], ['Device type', ua.device],
    ['Screen', `${s.width} × ${s.height} (${s.colorDepth}-bit)`], ['Window', `${innerWidth} × ${innerHeight}`], ['Pixel ratio', String(devicePixelRatio)], ['Orientation', s.orientation?.type ?? '—'],
    ['Language', navigator.languages?.join(', ') || navigator.language], ['Time zone', Intl.DateTimeFormat().resolvedOptions().timeZone], ['Local time', new Date().toString()],
    ['CPU threads', String(navigator.hardwareConcurrency ?? '—')], ['Memory (approx.)', n.deviceMemory ? `${n.deviceMemory} GB` : '—'], ['Touch points', String(navigator.maxTouchPoints)], ['GPU', gpu],
    ['Online', yes(navigator.onLine)], ['Cookies enabled', yes(navigator.cookieEnabled)], ['Dark mode preferred', yes(matchMedia('(prefers-color-scheme: dark)').matches)], ['Reduced motion', yes(matchMedia('(prefers-reduced-motion: reduce)').matches)],
    ['WebAssembly', yes(typeof WebAssembly === 'object')], ['WebGPU', yes(n.gpu)], ['WebCodecs', yes(typeof (window as any).VideoEncoder === 'function')], ['Service workers', yes('serviceWorker' in navigator)], ['Web Share', yes(n.share)], ['Clipboard API', yes(navigator.clipboard)],
    ['User agent', navigator.userAgent],
  ];
}

const keyboardInspector: WidgetTool = {
  kind: 'widget', section: 'dev', group: 'Browser & device', id: 'keyboard-inspector', name: 'Keyboard Inspector', icon: I.type,
  desc: 'Press any key to see its key, code, keyCode, location and modifiers — handy for writing shortcuts', keywords: 'keyboard event key code keycode javascript shortcut',
  mount(host) {
    const big = h('div', { class: 'big-num', id: 'kb-key' }, 'Press a key');
    const pad = h('textarea', { class: 'input', id: 'kb-pad', rows: 2, placeholder: 'Tap here first on a phone, then type', 'aria-label': 'Type here' });
    const res = h('div', { id: 'kb-out' });
    const log: string[] = [];
    const show = (e: KeyboardEvent) => {
      const mods = [e.ctrlKey && 'Ctrl', e.altKey && 'Alt', e.shiftKey && 'Shift', e.metaKey && 'Meta'].filter(Boolean) as string[];
      big.textContent = e.key === ' ' ? 'Space' : e.key;
      log.unshift([...mods, e.key === ' ' ? 'Space' : e.key].join(' + ')); log.length = Math.min(log.length, 12);
      res.replaceChildren(
        renderBlock({ t: 'stats', items: [['event.key', JSON.stringify(e.key)], ['event.code', e.code || '—'], ['keyCode', e.keyCode], ['which', e.which], ['location', ['Standard', 'Left', 'Right', 'Numpad'][e.location] ?? e.location], ['Modifiers', mods.join(' + ') || 'none'], ['Repeat', e.repeat ? 'yes' : 'no']] }, 'keys'),
        renderBlock({ t: 'text', value: `if (event.key === ${JSON.stringify(e.key)}${mods.map((m) => ` && event.${m.toLowerCase()}Key`).join('')}) {\n  // …\n}`, label: 'Shortcut check' }, 'keys'),
        renderBlock({ t: 'text', value: log.join('\n'), label: 'Recent keys' }, 'keys'));
    };
    const onKey = (e: KeyboardEvent) => { show(e); if (e.target !== pad && !(e.target instanceof HTMLInputElement) && !e.metaKey && !e.ctrlKey && (e.key.length === 1 || e.key === 'Tab')) e.preventDefault(); };
    document.addEventListener('keydown', onKey);
    host.append(h('section', { class: 'card center' }, big, pad), h('section', { class: 'card out' }, res));
    return () => document.removeEventListener('keydown', onKey);
  },
};

export const DEV_NET: (LiveTool | WidgetTool)[] = [
  T({ id: 'subnet-cidr-calculator', name: 'Subnet / CIDR Calculator', desc: 'Network, broadcast, mask, wildcard and usable host range for an IPv4 subnet', icon: I.wifi, group: 'Network', keywords: 'subnet cidr calculator netmask ipv4 hosts',
    sample: '192.168.10.37/26', rows: 1, mono: true, label: 'Address/prefix or address and mask',
    fn: (s) => {
      const { ip, bits } = parseCidr(s); const r = subnet(ip, bits); const c = ipClass(ip);
      return [stats([['Usable hosts', r.usable.toLocaleString('en-US')], ['Prefix', `/${bits}`], ['Type', c.kind]]),
        table(['Field', 'Value'], [['Address', ip4s(ip)], ['Network', `${ip4s(r.net)}/${bits}`], ['Subnet mask', ip4s(r.mask)], ['Wildcard mask', ip4s(r.wildcard)], ['Broadcast', ip4s(r.bc)], ['First usable', ip4s(r.first)], ['Last usable', ip4s(r.last)], ['Total addresses', r.total.toLocaleString('en-US')], ['Class', c.cls], ['Binary mask', [24, 16, 8, 0].map((sh) => ((r.mask >>> sh) & 255).toString(2).padStart(8, '0')).join('.')], ['Reverse DNS zone', `${ip4s(r.net).split('.').slice(0, Math.max(1, Math.floor(bits / 8))).reverse().join('.')}.in-addr.arpa`]])];
    } }),
  T({ id: 'subnet-splitter', name: 'Subnet Splitter', desc: 'Split a network into equal smaller subnets', icon: I.wifi, group: 'Network', keywords: 'subnet split divide vlsm cidr',
    sample: '10.0.0.0/22', rows: 1, mono: true, label: 'Network', fields: [fSeg('by', 'Split by', [['count', 'Number of subnets'], ['prefix', 'New prefix']]), fNum('count', 'Subnets', 4, { min: 2, max: 4096, showIf: (o) => o.by === 'count' }), fNum('prefix', 'New prefix length', 24, { min: 1, max: 32, showIf: (o) => o.by === 'prefix' })],
    fn: (s, o) => {
      const { ip, bits } = parseCidr(s);
      const nb = o.by === 'count' ? bits + Math.ceil(Math.log2(Math.max(2, o.count | 0))) : o.prefix | 0;
      if (nb <= bits) fail(`The new prefix must be longer than /${bits}`); if (nb > 32) fail('That’s more subnets than the network has addresses');
      const n = 2 ** (nb - bits); if (n > 4096) fail(`That makes ${n.toLocaleString()} subnets; pick at most 4,096`);
      const base = subnet(ip, bits).net; const size = 2 ** (32 - nb);
      const rows = Array.from({ length: n }, (_, i) => { const r = subnet(base + i * size, nb); return [i + 1, `${ip4s(r.net)}/${nb}`, `${ip4s(r.first)} – ${ip4s(r.last)}`, ip4s(r.bc), r.usable]; });
      return [stats([['Subnets', n], ['Each', `/${nb} · ${(rows[0][4] as number).toLocaleString()} usable`]]), table(['#', 'Subnet', 'Usable range', 'Broadcast', 'Hosts'], rows, { name: 'subnets.csv' })];
    } }),
  T({ id: 'ip-range-to-cidr', name: 'IP Range to CIDR', desc: 'Turn a start–end IPv4 range into the fewest CIDR blocks (or list a CIDR’s range)', icon: I.wifi, group: 'Network', keywords: 'ip range cidr convert firewall',
    sample: '192.168.1.10 - 192.168.1.80', rows: 1, mono: true, label: 'Range (start - end) or CIDR',
    fn: (s) => {
      if (s.includes('/')) { const { ip, bits } = parseCidr(s); const r = subnet(ip, bits); return out(`${ip4s(r.net)} - ${ip4s(r.bc)}`); }
      const [a, b] = s.split(/\s*(?:-|–|to|\s)\s*/).filter(Boolean); if (!b) fail('Enter a start and end address, like 10.0.0.5 - 10.0.0.20');
      const blocks = rangeToCidrs(ip4(a), ip4(b));
      return [stats([['Blocks', blocks.length], ['Addresses', (Math.abs(ip4(b) - ip4(a)) + 1).toLocaleString()]]), out(blocks.join('\n'))];
    } }),
  T({ id: 'ipv6-calculator', name: 'IPv6 Calculator', desc: 'Expand or compress an IPv6 address and work out its prefix range', icon: I.wifi, group: 'Network', keywords: 'ipv6 calculator expand compress prefix subnet',
    sample: '2001:db8:abcd:12::1/64', rows: 1, mono: true,
    fn: (s) => {
      const [addr, pre] = s.trim().split('/'); const n = ip6(addr); const bits = pre === undefined ? 128 : +pre;
      if (!(bits >= 0 && bits <= 128)) fail('The prefix length must be 0–128');
      const mask = bits === 0 ? 0n : ((1n << 128n) - 1n) ^ ((1n << BigInt(128 - bits)) - 1n);
      const net = n & mask, last = net | (((1n << 128n) - 1n) ^ mask);
      const count = 1n << BigInt(128 - bits);
      return [stats([['Type', ip6Kind(n)], ['Prefix', `/${bits}`], ['Addresses', bits >= 64 ? count.toLocaleString('en-US') : `2^${128 - bits}`]]),
        table(['Field', 'Value'], [['Compressed', ip6Short(n)], ['Expanded', ip6Full(n)], ['Network', `${ip6Short(net)}/${bits}`], ['First address', ip6Full(net)], ['Last address', ip6Full(last)], ['Reverse DNS', `${ip6Full(n).replace(/:/g, '').split('').reverse().join('.')}.ip6.arpa`], ['Integer', n.toString()]])];
    } }),
  T({ id: 'ip-address-converter', name: 'IP Address Converter', desc: 'Convert an IPv4 address between dotted, integer, hex, binary and IPv6-mapped forms', icon: I.wifi, group: 'Network', keywords: 'ip convert integer decimal hex binary',
    sample: '192.168.1.1', rows: 1, mono: true, label: 'IPv4 address (dotted, integer or 0x hex)',
    fn: (s) => { const n = ip4(s); return table(['Format', 'Value'], [['Dotted decimal', ip4s(n)], ['Integer', String(n)], ['Hex', `0x${n.toString(16).toUpperCase().padStart(8, '0')}`], ['Dotted hex', [24, 16, 8, 0].map((sh) => ((n >>> sh) & 255).toString(16).padStart(2, '0')).join('.')], ['Binary', [24, 16, 8, 0].map((sh) => ((n >>> sh) & 255).toString(2).padStart(8, '0')).join('.')], ['Octal', [24, 16, 8, 0].map((sh) => '0' + ((n >>> sh) & 255).toString(8)).join('.')], ['IPv6-mapped', `::ffff:${ip4s(n)}`], ['Type', ipClass(n).kind]]); } }),
  T({ id: 'chmod-calculator', name: 'chmod Calculator', desc: 'Convert Unix permissions between 755 and rwxr-xr-x, with setuid, setgid and sticky bits', icon: I.key, group: 'Network', keywords: 'chmod permissions unix octal rwx linux',
    sample: '755', rows: 1, mono: true, label: 'Mode (octal or rwx)',
    fields: [fText('file', 'File name for the command', 'script.sh'), fChk('recursive', 'Recursive (-R)', false)],
    fn: (s, o) => {
      const m = chmodFrom(s); const oct = (m & 0o7000 ? m.toString(8).padStart(4, '0') : (m & 0o777).toString(8).padStart(3, '0'));
      const rows = PERM.map((who, i) => { const v = (m >> ((2 - i) * 3)) & 7; return [who, v & 4 ? 'yes' : '—', v & 2 ? 'yes' : '—', v & 1 ? 'yes' : '—', String(v)]; });
      return [stats([['Octal', oct], ['Symbolic', chmodSym(m)]]), table(['Who', 'Read', 'Write', 'Execute', 'Digit'], rows),
        ...(m & 0o7000 ? [note([m & 0o4000 && 'setuid: runs as the file’s owner', m & 0o2000 && 'setgid: runs as the file’s group', m & 0o1000 && 'sticky: only owners can delete files in the folder'].filter(Boolean).join(' · '))] : []),
        out(`chmod ${o.recursive ? '-R ' : ''}${oct} ${o.file || 'file'}`, { label: 'Command' })];
    } }),
  T({ id: 'user-agent-inspector', name: 'User-Agent Inspector', desc: 'Read the browser, engine, OS and device from a User-Agent string (yours is pre-filled)', icon: I.monitor, group: 'Browser & device', keywords: 'user agent parse browser os detect',
    sample: navigator.userAgent, rows: 3, mono: true, optional: true, label: 'User-Agent (empty = this device)',
    fn: (s) => { const ua = s.trim() || navigator.userAgent; const r = parseUA(ua); return [table(['Field', 'Value'], [['Browser', `${r.browser} ${r.bv}`.trim()], ['Engine', r.engine], ['Operating system', `${r.os} ${r.ov}`.trim()], ['Device', r.device], ['Bot or script', r.bot ? 'Yes' : 'No']]), out(ua, { label: 'User-Agent' })]; } }),
  formTool('dev', { id: 'browser-info', name: 'Browser Info', desc: 'What this device and browser report: screen, language, time zone, features', icon: I.monitor, group: 'Browser & device', keywords: 'browser info screen resolution device features what is my browser',
    fields: [], fn: () => table(['Property', 'Value'], browserRows(), { name: 'browser-info.csv' }) }),
  keyboardInspector,
];

