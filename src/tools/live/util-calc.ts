// Calculators & utilities: unit converters, screen/print maths and the maths tools.
import { h } from '../../lib/dom';
import { evaluate, factorial, tidy, FUNCTION_NAMES } from '../../lib/expr';
import { I } from '../icons';
import type { Field, LiveTool, WidgetTool } from '../types';
import { fNum, fSel, fSeg, fText, fail, formTool, need, note, num, out, stats, table, textTool } from './kit';

const F = (d: Parameters<typeof formTool>[1]) => formTool('util', d);
const T = (d: Parameters<typeof textTool>[1]) => textTool('util', d);

/** Show a value with sensible precision, never in exponent form for everyday sizes. */
export function sig(v: number, digits = 10): string {
  if (!Number.isFinite(v)) return '—';
  if (v === 0) return '0';
  const a = Math.abs(v);
  if (a >= 1e15 || a < 1e-6) return v.toExponential(Math.min(digits, 8) - 1).replace(/\.?0+e/, 'e').replace('e+', 'e');
  return Number(v.toPrecision(digits)).toLocaleString('en-US', { maximumFractionDigits: 12 });
}

// ---------- units ----------
type Unit = [id: string, label: string, factor: number];
interface Cat { name: string; base: string; units: Unit[]; special?: { to: (v: number, u: string) => number; from: (v: number, u: string) => number } }

export const UNITS: Record<string, Cat> = {
  length: { name: 'Length', base: 'm', units: [['nm', 'Nanometre (nm)', 1e-9], ['um', 'Micrometre (µm)', 1e-6], ['mm', 'Millimetre (mm)', 1e-3], ['cm', 'Centimetre (cm)', 0.01], ['m', 'Metre (m)', 1], ['km', 'Kilometre (km)', 1000], ['mil', 'Mil (thou)', 2.54e-5], ['in', 'Inch (in)', 0.0254], ['ft', 'Foot (ft)', 0.3048], ['yd', 'Yard (yd)', 0.9144], ['mi', 'Mile (mi)', 1609.344], ['nmi', 'Nautical mile', 1852], ['furlong', 'Furlong', 201.168], ['au', 'Astronomical unit', 1.495978707e11], ['ly', 'Light year', 9.4607304725808e15]] },
  weight: { name: 'Weight & mass', base: 'kg', units: [['ug', 'Microgram (µg)', 1e-9], ['mg', 'Milligram (mg)', 1e-6], ['g', 'Gram (g)', 1e-3], ['kg', 'Kilogram (kg)', 1], ['t', 'Tonne (t)', 1000], ['ct', 'Carat (ct)', 2e-4], ['gr', 'Grain', 6.479891e-5], ['oz', 'Ounce (oz)', 0.028349523125], ['ozt', 'Troy ounce', 0.0311034768], ['lb', 'Pound (lb)', 0.45359237], ['st', 'Stone (st)', 6.35029318], ['ston', 'US ton (short)', 907.18474], ['lton', 'UK ton (long)', 1016.0469088]] },
  temperature: { name: 'Temperature', base: 'C', units: [['C', 'Celsius (°C)', 1], ['F', 'Fahrenheit (°F)', 1], ['K', 'Kelvin (K)', 1], ['R', 'Rankine (°R)', 1]],
    special: { to: (v, u) => (u === 'C' ? v : u === 'F' ? ((v - 32) * 5) / 9 : u === 'K' ? v - 273.15 : ((v - 491.67) * 5) / 9), from: (c, u) => (u === 'C' ? c : u === 'F' ? (c * 9) / 5 + 32 : u === 'K' ? c + 273.15 : ((c + 273.15) * 9) / 5) } },
  speed: { name: 'Speed', base: 'm/s', units: [['mps', 'Metres per second (m/s)', 1], ['kmh', 'Kilometres per hour (km/h)', 1 / 3.6], ['mph', 'Miles per hour (mph)', 0.44704], ['kn', 'Knot (kn)', 1852 / 3600], ['fps', 'Feet per second (ft/s)', 0.3048], ['mach', 'Mach (sea level, 15 °C)', 340.29], ['c', 'Speed of light', 299792458]] },
  area: { name: 'Area', base: 'm²', units: [['mm2', 'Square millimetre', 1e-6], ['cm2', 'Square centimetre', 1e-4], ['m2', 'Square metre (m²)', 1], ['ha', 'Hectare (ha)', 1e4], ['km2', 'Square kilometre', 1e6], ['in2', 'Square inch', 0.00064516], ['ft2', 'Square foot (ft²)', 0.09290304], ['yd2', 'Square yard', 0.83612736], ['ac', 'Acre', 4046.8564224], ['mi2', 'Square mile', 2589988.110336]] },
  volume: { name: 'Volume', base: 'L', units: [['ml', 'Millilitre (mL)', 1e-3], ['cl', 'Centilitre (cL)', 1e-2], ['l', 'Litre (L)', 1], ['m3', 'Cubic metre (m³)', 1000], ['cm3', 'Cubic centimetre (cm³)', 1e-3], ['in3', 'Cubic inch', 0.016387064], ['ft3', 'Cubic foot', 28.316846592], ['tsp', 'US teaspoon', 0.00492892159375], ['tbsp', 'US tablespoon', 0.01478676478125], ['floz', 'US fluid ounce', 0.0295735295625], ['cup', 'US cup', 0.2365882365], ['pt', 'US pint', 0.473176473], ['qt', 'US quart', 0.946352946], ['gal', 'US gallon', 3.785411784], ['ukfloz', 'UK fluid ounce', 0.0284130625], ['ukpt', 'UK pint', 0.56826125], ['ukgal', 'UK gallon', 4.54609], ['bbl', 'Oil barrel', 158.987294928]] },
  data: { name: 'Data size', base: 'byte', units: [['bit', 'Bit', 1 / 8], ['B', 'Byte (B)', 1], ['kB', 'Kilobyte (kB, 1000)', 1e3], ['MB', 'Megabyte (MB)', 1e6], ['GB', 'Gigabyte (GB)', 1e9], ['TB', 'Terabyte (TB)', 1e12], ['PB', 'Petabyte (PB)', 1e15], ['KiB', 'Kibibyte (KiB, 1024)', 1024], ['MiB', 'Mebibyte (MiB)', 1024 ** 2], ['GiB', 'Gibibyte (GiB)', 1024 ** 3], ['TiB', 'Tebibyte (TiB)', 1024 ** 4], ['PiB', 'Pebibyte (PiB)', 1024 ** 5], ['kbit', 'Kilobit (kbit)', 125], ['Mbit', 'Megabit (Mbit)', 125e3], ['Gbit', 'Gigabit (Gbit)', 125e6]] },
  time: { name: 'Time', base: 's', units: [['ns', 'Nanosecond', 1e-9], ['us', 'Microsecond', 1e-6], ['ms', 'Millisecond', 1e-3], ['s', 'Second', 1], ['min', 'Minute', 60], ['h', 'Hour', 3600], ['d', 'Day', 86400], ['wk', 'Week', 604800], ['mo', 'Month (average)', 2629746], ['yr', 'Year (365.2425 days)', 31556952], ['dec', 'Decade', 315569520], ['cen', 'Century', 3155695200]] },
  energy: { name: 'Energy', base: 'J', units: [['J', 'Joule (J)', 1], ['kJ', 'Kilojoule (kJ)', 1e3], ['MJ', 'Megajoule (MJ)', 1e6], ['cal', 'Calorie (cal)', 4.184], ['kcal', 'Kilocalorie (kcal)', 4184], ['Wh', 'Watt-hour (Wh)', 3600], ['kWh', 'Kilowatt-hour (kWh)', 3.6e6], ['BTU', 'BTU', 1055.05585262], ['therm', 'Therm (US)', 105480400], ['ftlb', 'Foot-pound', 1.3558179483314004], ['eV', 'Electronvolt (eV)', 1.602176634e-19]] },
  pressure: { name: 'Pressure', base: 'Pa', units: [['Pa', 'Pascal (Pa)', 1], ['hPa', 'Hectopascal (hPa)', 100], ['kPa', 'Kilopascal (kPa)', 1e3], ['MPa', 'Megapascal (MPa)', 1e6], ['bar', 'Bar', 1e5], ['mbar', 'Millibar', 100], ['atm', 'Atmosphere (atm)', 101325], ['psi', 'PSI (lb/in²)', 6894.757293168], ['mmHg', 'mmHg', 133.322387415], ['inHg', 'inHg', 3386.389], ['torr', 'Torr', 101325 / 760]] },
  power: { name: 'Power', base: 'W', units: [['W', 'Watt (W)', 1], ['kW', 'Kilowatt (kW)', 1e3], ['MW', 'Megawatt (MW)', 1e6], ['hp', 'Horsepower (mechanical)', 745.69987158227022], ['ps', 'Horsepower (metric, PS)', 735.49875], ['btuh', 'BTU per hour', 0.29307107017], ['ftlbs', 'Foot-pound per second', 1.3558179483314004]] },
  angle: { name: 'Angle', base: 'degree', units: [['deg', 'Degree (°)', 1], ['rad', 'Radian', 180 / Math.PI], ['grad', 'Gradian', 0.9], ['arcmin', 'Arcminute', 1 / 60], ['arcsec', 'Arcsecond', 1 / 3600], ['turn', 'Turn', 360]] },
  frequency: { name: 'Frequency', base: 'Hz', units: [['Hz', 'Hertz (Hz)', 1], ['kHz', 'Kilohertz (kHz)', 1e3], ['MHz', 'Megahertz (MHz)', 1e6], ['GHz', 'Gigahertz (GHz)', 1e9], ['rpm', 'Revolutions per minute', 1 / 60]] },
  fuel: { name: 'Fuel economy', base: 'km/L', units: [['kml', 'Kilometres per litre', 1], ['l100', 'Litres per 100 km', 1], ['mpg', 'Miles per gallon (US)', 1], ['mpguk', 'Miles per gallon (UK)', 1]],
    special: { to: (v, u) => (u === 'kml' ? v : u === 'l100' ? 100 / v : u === 'mpg' ? v * (1.609344 / 3.785411784) : v * (1.609344 / 4.54609)), from: (k, u) => (u === 'kml' ? k : u === 'l100' ? 100 / k : u === 'mpg' ? k / (1.609344 / 3.785411784) : k / (1.609344 / 4.54609)) } },
};

export function convert(cat: string, v: number, from: string, to: string) {
  const c = UNITS[cat]; const f = c.units.find((u) => u[0] === from); const t = c.units.find((u) => u[0] === to);
  if (!f || !t) fail('Pick both units');
  if (c.special) return c.special.from(c.special.to(v, from), to);
  return (v * f![2]) / t![2];
}

const DEFAULT_UNITS: Record<string, [string, string, number]> = {
  length: ['m', 'ft', 1], weight: ['kg', 'lb', 1], temperature: ['C', 'F', 25], speed: ['kmh', 'mph', 100], area: ['m2', 'ft2', 100], volume: ['l', 'gal', 1],
  data: ['GB', 'GiB', 1], time: ['h', 'min', 1], energy: ['kWh', 'kcal', 1], pressure: ['bar', 'psi', 1], power: ['kW', 'hp', 1], angle: ['deg', 'rad', 180], frequency: ['MHz', 'Hz', 1], fuel: ['l100', 'mpg', 6],
};

function convResult(cat: string, v: number, from: string, to: string) {
  const c = UNITS[cat];
  if (cat === 'temperature' && convert(cat, v, from, 'K') < -1e-9) fail('That’s below absolute zero (−273.15 °C)');
  if (cat === 'fuel' && v <= 0) fail('Fuel economy has to be more than zero');
  const r = convert(cat, v, from, to);
  const fl = c.units.find((u) => u[0] === from)![1]; const tl = c.units.find((u) => u[0] === to)![1];
  return [stats([[tl, sig(r)]]), out(`${sig(v)} ${fl} = ${sig(r)} ${tl}`, { label: 'Result', rows: 1 }),
    table(['Unit', 'Value'], c.units.map((u) => [u[1], sig(convert(cat, v, from, u[0]))]), { label: `${sig(v)} ${fl} in every unit` })];
}

function converter(id: string, name: string, cat: string, keywords: string): LiveTool {
  const [f, t, v] = DEFAULT_UNITS[cat]; const opts = UNITS[cat].units.map((u) => [u[0], u[1]] as [string, string]);
  return F({ id, name, desc: `Convert between ${UNITS[cat].units.length} ${UNITS[cat].name.toLowerCase()} units, with every unit shown at once`, icon: I.ruler, group: 'Unit converters', keywords: `convert units ${keywords}`,
    fields: [fNum('v', 'Value', v, { step: 0.01 }), fSel('from', 'From', opts, f), fSel('to', 'To', opts, t)],
    fn: (o) => convResult(cat, need(o, 'v', 'the value'), o.from, o.to) });
}

const unitConverter: LiveTool = F({ id: 'unit-converter', name: 'Unit Converter', desc: 'Length, weight, temperature, speed, area, volume, data, time, energy, pressure, power, angle, frequency and fuel economy', icon: I.ruler, group: 'Unit converters', keywords: 'convert units metric imperial',
  fields: [fSel('cat', 'Measure', Object.entries(UNITS).map(([k, c]) => [k, c.name]), 'length'), fNum('v', 'Value', 1, { step: 0.01 }),
    ...Object.keys(UNITS).flatMap((k): Field[] => {
      const opts = UNITS[k].units.map((u) => [u[0], u[1]] as [string, string]); const [f, t] = DEFAULT_UNITS[k];
      return [fSel(`from_${k}`, 'From', opts, f, { showIf: (o) => o.cat === k }), fSel(`to_${k}`, 'To', opts, t, { showIf: (o) => o.cat === k })];
    })],
  fn: (o) => convResult(o.cat, need(o, 'v', 'the value'), o[`from_${o.cat}`], o[`to_${o.cat}`]) });

// ---------- screens and print ----------
const gcd = (a: number, b: number): number => { a = Math.abs(Math.round(a)); b = Math.abs(Math.round(b)); while (b) [a, b] = [b, a % b]; return a; };
const COMMON_RATIOS: [number, number, string][] = [[1, 1, 'Square'], [4, 3, 'Classic TV / iPad'], [3, 2, '35mm photo'], [5, 4, 'Large format'], [16, 9, 'HD video / widescreen'], [16, 10, 'Laptop screens'], [21, 9, 'Ultrawide'], [9, 16, 'Vertical video (Reels, TikTok)'], [4, 5, 'Instagram portrait'], [2, 3, 'Portrait photo'], [1.85, 1, 'Cinema (flat)'], [2.39, 1, 'Cinema (scope)'], [32, 9, 'Super ultrawide']];
export function ratioName(w: number, hgt: number) {
  const r = w / hgt; let best: [number, number, string] | null = null; let err = Infinity;
  for (const c of COMMON_RATIOS) { const e = Math.abs(c[0] / c[1] - r) / r; if (e < err) { err = e; best = c; } }
  return best && err < 0.012 ? `${best[0]}:${best[1]} — ${best[2]}${err > 0.001 ? ' (approximately)' : ''}` : '';
}

const aspectRatio = F({ id: 'aspect-ratio-calculator', name: 'Aspect Ratio Calculator', desc: 'Find a size’s aspect ratio, or the missing width or height that keeps a ratio', icon: I.frame, group: 'Screens & print', keywords: 'aspect ratio resize width height 16:9 scale',
  fields: [fNum('w', 'Width', 1920, { min: 0 }), fNum('h', 'Height', 1080, { min: 0 }), fNum('nw', 'New width (0 = work out from height)', 1280, { min: 0 }), fNum('nh', 'New height (0 = work out from width)', 0, { min: 0 })],
  fn: (o) => {
    const w = need(o, 'w', 'width'), hh = need(o, 'h', 'height');
    if (w <= 0 || hh <= 0) fail('Width and height must be more than zero');
    const isInt = Number.isInteger(w) && Number.isInteger(hh); const g = isInt ? gcd(w, hh) : 1;
    const ratio = isInt ? `${w / g}:${hh / g}` : `${sig(w / hh, 6)}:1`;
    const nw = Number(o.nw) || 0, nh = Number(o.nh) || 0;
    const rows: [string, string][] = [];
    if (nw > 0 && !(nh > 0)) rows.push([`${sig(nw)} wide`, `${sig(nw, 8)} × ${sig((nw * hh) / w, 8)}`]);
    else if (nh > 0 && !(nw > 0)) rows.push([`${sig(nh)} high`, `${sig((nh * w) / hh, 8)} × ${sig(nh, 8)}`]);
    else if (nw > 0 && nh > 0) rows.push(['Your new size', `${sig(nw)} × ${sig(nh)} is ${Math.abs(nw / nh - w / hh) < 1e-9 ? 'the same ratio' : `${sig(nw / nh, 6)}:1, not ${sig(w / hh, 6)}:1`}`]);
    const scale = [0.25, 0.5, 0.75, 1.5, 2].map((s) => [`${s * 100}%`, `${sig(Math.round(w * s))} × ${sig(Math.round(hh * s))}`]);
    return [stats([['Ratio', ratio], ['Decimal', `${sig(w / hh, 6)}:1`], ['Orientation', w > hh ? 'Landscape' : w < hh ? 'Portrait' : 'Square']]),
      ...(ratioName(w, hh) ? [note(`Known as ${ratioName(w, hh)}`)] : []),
      ...(rows.length ? [table(undefined, rows, { label: 'Resized' })] : []), table(['Scale', 'Size'], scale, { label: 'Same ratio, other sizes' })];
  } });

const PRINT_SIZES: [string, number, number][] = [['Wallet', 2.5, 3.5], ['4 × 6 in', 4, 6], ['5 × 7 in', 5, 7], ['8 × 10 in', 8, 10], ['A6', 4.13, 5.83], ['A5', 5.83, 8.27], ['A4', 8.27, 11.69], ['Letter', 8.5, 11], ['A3', 11.69, 16.54], ['11 × 14 in', 11, 14], ['16 × 20 in', 16, 20], ['A2', 16.54, 23.39], ['A1', 23.39, 33.11], ['A0', 33.11, 46.81]];
const dpiPrint = F({ id: 'dpi-and-print-size', name: 'DPI & Print Size', desc: 'See how big an image prints at a given DPI, and the pixels a print size needs', icon: I.frame, group: 'Screens & print', keywords: 'dpi ppi print size inches cm pixels resolution photo',
  fields: [fNum('w', 'Image width (px)', 3000, { min: 1 }), fNum('h', 'Image height (px)', 2000, { min: 1 }), fNum('dpi', 'DPI', 300, { min: 1 })],
  fn: (o) => {
    const w = need(o, 'w', 'width'), hh = need(o, 'h', 'height'), dpi = need(o, 'dpi', 'DPI');
    if (w <= 0 || hh <= 0 || dpi <= 0) fail('Sizes and DPI must be more than zero');
    const iw = w / dpi, ih = hh / dpi;
    const long = Math.max(w, hh), short = Math.min(w, hh);
    const rows = PRINT_SIZES.map(([n, a, b]) => {
      const need300 = [Math.round(a * 300), Math.round(b * 300)];
      const eff = Math.min(short / a, long / b); // effective DPI if printed at that size
      return [n, `${a} × ${b} in`, `${need300[0]} × ${need300[1]}`, `${Math.round(eff)}`, eff >= 300 ? 'Excellent' : eff >= 200 ? 'Good' : eff >= 150 ? 'Fair' : 'Low'];
    });
    return [stats([['Print size (in)', `${sig(iw, 4)} × ${sig(ih, 4)}`], ['Print size (cm)', `${sig(iw * 2.54, 4)} × ${sig(ih * 2.54, 4)}`], ['Megapixels', sig((w * hh) / 1e6, 3)]]),
      table(['Paper', 'Size', 'Pixels for 300 DPI', 'Your DPI at this size', 'Quality'], rows, { label: 'Common print sizes' }),
      note('300 DPI is photo quality held in the hand; 150 DPI is fine for posters seen from a distance.')];
  } });

const RES_NAMES: [number, number, string][] = [[640, 480, 'VGA'], [1280, 720, '720p HD'], [1366, 768, 'WXGA'], [1600, 900, 'HD+'], [1920, 1080, '1080p Full HD'], [1920, 1200, 'WUXGA'], [2560, 1080, 'UW-FHD'], [2560, 1440, '1440p QHD'], [2560, 1600, 'WQXGA'], [3440, 1440, 'UWQHD'], [3840, 2160, '4K UHD'], [4096, 2160, 'DCI 4K'], [5120, 2880, '5K'], [7680, 4320, '8K UHD']];
const resolution = F({ id: 'resolution-calculator', name: 'Resolution Calculator', desc: 'Pixels, megapixels, aspect ratio, pixel density and uncompressed size of a resolution', icon: I.monitor, group: 'Screens & print', keywords: 'resolution pixels megapixels ppi screen 4k 1080p density',
  fields: [fNum('w', 'Width (px)', 3840, { min: 1 }), fNum('h', 'Height (px)', 2160, { min: 1 }), fNum('diag', 'Screen diagonal (inches, optional)', 27, { min: 0 }), fNum('fps', 'Frame rate for video (optional)', 30, { min: 0 })],
  fn: (o) => {
    const w = need(o, 'w', 'width'), hh = need(o, 'h', 'height');
    if (w <= 0 || hh <= 0) fail('Width and height must be more than zero');
    const px = w * hh; const g = gcd(w, hh); const named = RES_NAMES.find((r) => (r[0] === w && r[1] === hh) || (r[0] === hh && r[1] === w));
    const diag = Number(o.diag) || 0; const fps = Number(o.fps) || 0;
    const rows: [string, string][] = [['Total pixels', num(px)], ['Aspect ratio', `${w / g}:${hh / g}${ratioName(w, hh) ? ` (${ratioName(w, hh)})` : ''}`], ['Name', named ? named[2] : '—'], ['Uncompressed 24-bit image', bytes(px * 3)], ['Uncompressed 32-bit image', bytes(px * 4)]];
    if (diag > 0) { const ppi = Math.hypot(w, hh) / diag; rows.push(['Pixel density', `${sig(ppi, 4)} PPI`], ['Dot pitch', `${sig(25.4 / ppi, 3)} mm`], ['Screen size', `${sig((diag * w) / Math.hypot(w, hh), 3)} × ${sig((diag * hh) / Math.hypot(w, hh), 3)} in`]); }
    if (fps > 0) rows.push(['Raw video data rate (24-bit)', `${bytes(px * 3 * fps)}/s`]);
    return [stats([['Megapixels', sig(px / 1e6, 4)], ['Ratio', `${w / g}:${hh / g}`], ...(diag > 0 ? [['PPI', sig(Math.hypot(w, hh) / diag, 4)] as [string, string]] : [])]), table(undefined, rows)];
  } });
export function bytes(n: number) {
  const u = ['B', 'KB', 'MB', 'GB', 'TB']; let i = 0; while (n >= 1000 && i < u.length - 1) { n /= 1000; i++; }
  return `${sig(n, 3)} ${u[i]}`;
}

// ---------- calculators ----------
const sciCalc: WidgetTool = {
  kind: 'widget', section: 'util', group: 'Maths', id: 'scientific-calculator', name: 'Scientific Calculator', icon: I.calculator,
  desc: 'A keypad calculator with trig, logs, powers, roots and factorials, plus your history', keywords: 'calculator scientific sin cos tan log keypad',
  mount(host) {
    let deg = true; let ans = 0; const hist: string[] = [];
    const input = h('input', { class: 'input calc-in', id: 'calc-in', inputmode: 'decimal', autocomplete: 'off', spellcheck: 'false', 'aria-label': 'Expression', placeholder: '0' });
    const res = h('div', { class: 'calc-res', id: 'calc-res', 'aria-live': 'polite' }, ' ');
    const histEl = h('div', { class: 'calc-hist', id: 'calc-hist' });
    const modeBtn = h('button', { class: 'chip', id: 'calc-mode', onclick: () => { deg = !deg; modeBtn.textContent = deg ? 'DEG' : 'RAD'; preview(); } }, 'DEG');
    const calc = (s: string) => evaluate(s, { deg, vars: { ans } });
    const preview = () => { const s = input.value.trim(); if (!s) { res.textContent = ' '; res.classList.remove('err'); return; } try { res.textContent = '= ' + tidy(calc(s)); res.classList.remove('err'); } catch { res.textContent = ' '; } };
    const equals = () => {
      const s = input.value.trim(); if (!s) return;
      try { const v = calc(s); ans = v; hist.unshift(`${s} = ${tidy(v)}`); hist.length = Math.min(hist.length, 20); input.value = tidy(v); res.textContent = ' '; res.classList.remove('err'); }
      catch (e: any) { res.textContent = e.message; res.classList.add('err'); }
      histEl.replaceChildren(...hist.map((x) => h('button', { class: 'calc-h', onclick: () => { input.value = x.split(' = ')[0]; preview(); input.focus(); } }, x)));
    };
    const ins = (t: string) => { const a = input.selectionStart ?? input.value.length, b = input.selectionEnd ?? a; input.value = input.value.slice(0, a) + t + input.value.slice(b); const c = a + t.length - (t.endsWith('()') ? 1 : 0); input.setSelectionRange(c, c); preview(); };
    const keys: [string, string | (() => void), string?][] = [
      ['sin', 'sin('], ['cos', 'cos('], ['tan', 'tan('], ['ln', 'ln('], ['log', 'log('],
      ['asin', 'asin('], ['acos', 'acos('], ['atan', 'atan('], ['eˣ', 'exp('], ['10ˣ', '10^'],
      ['x²', '^2'], ['xʸ', '^'], ['√', 'sqrt('], ['∛', 'cbrt('], ['n!', '!'],
      ['(', '('], [')', ')'], ['π', 'pi'], ['e', 'e'], ['%', '%'],
      ['7', '7'], ['8', '8'], ['9', '9'], ['÷', '/', 'op'], ['C', () => { input.value = ''; preview(); }, 'fn'],
      ['4', '4'], ['5', '5'], ['6', '6'], ['×', '*', 'op'], ['⌫', () => { const a = input.selectionStart ?? input.value.length; if (a) { input.value = input.value.slice(0, a - 1) + input.value.slice(a); input.setSelectionRange(a - 1, a - 1); } preview(); }, 'fn'],
      ['1', '1'], ['2', '2'], ['3', '3'], ['−', '-', 'op'], ['Ans', 'ans'],
      ['0', '0'], ['.', '.'], ['EXP', 'e'], ['+', '+', 'op'], ['=', equals, 'eq'],
    ];
    const pad = h('div', { class: 'calc-pad' }, ...keys.map(([label, act, cls]) => h('button', { class: `calc-k ${cls ?? (/^\d|\.$/.test(label) ? 'num' : '')}`, 'data-k': label, 'aria-label': label, onclick: () => { if (typeof act === 'function') act(); else ins(act.endsWith('(') ? act + ')' : act); if (matchMedia('(hover: hover)').matches) input.focus(); } }, label)));
    input.addEventListener('input', preview);
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === '=') { e.preventDefault(); equals(); } else if (e.key === 'Escape') { input.value = ''; preview(); } });
    host.append(h('section', { class: 'card calc' }, h('div', { class: 'row between' }, modeBtn, h('span', { class: 'muted small' }, 'Type or tap · Enter for =')), input, res, pad), h('section', { class: 'card' }, h('h3', { class: 'card-title' }, 'History'), histEl));
  },
};

const sciPro = T({ id: 'scientific-calculator-pro', name: 'Scientific Calculator Pro', desc: 'A calculation sheet: one expression per line, with variables, ans, 40+ functions and binary/hex output', icon: I.calculator, group: 'Maths', keywords: 'calculator scientific variables expressions sheet notebook functions',
  mono: true, rows: 10, label: 'One calculation per line', sample: 'price = 1299\ntax = 8.25 / 100   # 8.25%\ntotal = price * (1 + tax)\nsqrt(2) * sin(45)\n5! / (2! * 3!)\nlog(1000) + ln(e^2)\nhypot(3, 4)\nans * 2',
  fields: [fSeg('angle', 'Angles', [['deg', 'Degrees'], ['rad', 'Radians']]), fSel('fmt', 'Show results as', [['auto', 'Automatic'], ['fixed', 'Fixed decimals'], ['sci', 'Scientific'], ['hex', 'Hex (whole numbers)'], ['bin', 'Binary (whole numbers)']]), fNum('dp', 'Decimal places', 4, { min: 0, max: 15, showIf: (o) => o.fmt === 'fixed' || o.fmt === 'sci' })],
  fn: (s, o) => {
    const vars: Record<string, number> = {}; let ans = 0; const rows: string[][] = []; let errors = 0;
    const show = (v: number) => {
      if (o.fmt === 'fixed') return v.toFixed(Math.max(0, Math.min(15, o.dp | 0)));
      if (o.fmt === 'sci') return v.toExponential(Math.max(0, Math.min(15, o.dp | 0)));
      if ((o.fmt === 'hex' || o.fmt === 'bin') && Number.isSafeInteger(v)) return (v < 0 ? '-' : '') + (o.fmt === 'hex' ? '0x' + Math.abs(v).toString(16).toUpperCase() : '0b' + Math.abs(v).toString(2));
      return tidy(v);
    };
    const res: string[] = [];
    s.split('\n').forEach((raw, i) => {
      const line = raw.replace(/(#|\/\/).*$/, '').trim();
      if (!line) { res.push(''); return; }
      try {
        const m = /^([a-z_][a-z0-9_]*)\s*=(?!=)\s*(.+)$/i.exec(line);
        const name = m?.[1].toLowerCase();
        if (name && (FUNCTION_NAMES.includes(name) || ['pi', 'e', 'tau', 'phi', 'ans'].includes(name))) fail(`“${name}” is a built-in name; pick another`);
        const v = evaluate(m ? m[2] : line, { deg: o.angle === 'deg', vars: { ...vars, ans } });
        if (name) vars[name] = v; ans = v;
        res.push(show(v)); rows.push([String(i + 1), name ? `${name} = ${m![2].trim()}` : line, show(v)]);
      } catch (e: any) { errors++; res.push(`⚠ ${e.message}`); rows.push([String(i + 1), line, `⚠ ${e.message}`]); }
    });
    return [...(errors ? [note(`${errors} line${errors > 1 ? 's have' : ' has'} a problem`, 'warn')] : []), table(['Line', 'Calculation', 'Result'], rows, { label: 'Results' }),
      out(res.join('\n'), { label: 'Results only', mono: true }),
      ...(Object.keys(vars).length ? [table(['Variable', 'Value'], Object.entries(vars).map(([k, v]) => [k, show(v)]), { label: 'Variables' })] : []),
      note(`Functions: ${FUNCTION_NAMES.join(', ')}. Constants: pi, e, tau, phi. Use ^ for powers and ! for factorial.`)];
  } });

const pct = F({ id: 'percentage-calculator', name: 'Percentage Calculator', desc: 'X% of Y, X as a percent of Y, and increasing or decreasing by a percent', icon: I.percent, group: 'Maths', keywords: 'percent percentage of increase decrease',
  fields: [fSel('mode', 'Calculate', [['of', 'What is X% of Y?'], ['is', 'X is what percent of Y?'], ['whole', 'X is Y% of what?'], ['inc', 'Increase X by Y%'], ['dec', 'Decrease X by Y%']]), fNum('x', 'X', 15, { step: 0.01 }), fNum('y', 'Y', 200, { step: 0.01 })],
  fn: (o) => {
    const x = need(o, 'x', 'X'), y = need(o, 'y', 'Y');
    const r: Record<string, [string, number, string]> = {
      of: [`${sig(x)}% of ${sig(y)}`, (x / 100) * y, ''], is: [`${sig(x)} is what % of ${sig(y)}`, (x / y) * 100, '%'], whole: [`${sig(x)} is ${sig(y)}% of`, x / (y / 100), ''],
      inc: [`${sig(x)} + ${sig(y)}%`, x * (1 + y / 100), ''], dec: [`${sig(x)} − ${sig(y)}%`, x * (1 - y / 100), ''] };
    const [q, v, unit] = r[o.mode];
    if ((o.mode === 'is' || o.mode === 'whole') && y === 0) fail('Y can’t be zero here');
    return [stats([['Result', sig(v) + unit]]), out(`${q} = ${sig(v)}${unit}`, { rows: 1, label: 'Answer' }), ...(o.mode === 'inc' || o.mode === 'dec' ? [note(`That’s a change of ${sig(v - x)}`)] : [])];
  } });

const pctChange = F({ id: 'percentage-change', name: 'Percentage Change', desc: 'The percent increase or decrease between two values, and their percent difference', icon: I.trending, group: 'Maths', keywords: 'percent change increase decrease difference growth',
  fields: [fNum('a', 'From (old value)', 80, { step: 0.01 }), fNum('b', 'To (new value)', 100, { step: 0.01 })],
  fn: (o) => {
    const a = need(o, 'a', 'the old value'), b = need(o, 'b', 'the new value');
    if (a === 0) fail('The old value can’t be zero: any change from zero is infinite');
    const ch = ((b - a) / Math.abs(a)) * 100; const diff = (Math.abs(a - b) / ((Math.abs(a) + Math.abs(b)) / 2)) * 100;
    return [stats([['Change', `${ch > 0 ? '+' : ''}${sig(ch, 6)}%`], ['Direction', ch > 0 ? 'Increase' : ch < 0 ? 'Decrease' : 'No change'], ['Difference', sig(b - a)]]),
      table(undefined, [['Percent change', `${sig(ch, 6)}%`], ['Percent difference (symmetric)', `${sig(diff, 6)}%`], ['New as a percent of old', `${sig((b / a) * 100, 6)}%`], ['Multiplier', `× ${sig(b / a, 6)}`]])];
  } });

const rational = (s: string) => { const t = String(s ?? '').trim(); if (!t) return NaN; return Number(t); };
const ratioCalc = F({ id: 'ratio-calculator', name: 'Ratio Calculator', desc: 'Simplify a ratio, scale it, or solve A : B = C : ?', icon: I.calculator, group: 'Maths', keywords: 'ratio simplify scale proportion solve',
  fields: [fText('ratio', 'Ratio (two or more parts)', '12:18:30', { placeholder: '16:9' }), fNum('scale', 'Scale the first part to', 100, { step: 0.01 }), fNum('total', 'Share this total in the ratio', 300, { step: 0.01 })],
  fn: (o) => {
    const parts = String(o.ratio).split(/\s*[:/,]\s*|\s+to\s+/i).map(Number);
    if (parts.length < 2 || parts.some((x) => !Number.isFinite(x) || x < 0)) fail('Enter a ratio like 16:9 or 2:3:5');
    if (parts.every((x) => x === 0)) fail('A ratio needs at least one part above zero');
    const dec = Math.max(...parts.map((x) => (String(x).split('.')[1] ?? '').length)); const m = 10 ** Math.min(dec, 6);
    const ints = parts.map((x) => Math.round(x * m)); const g = ints.reduce((a, b) => gcd(a, b));
    const simple = ints.map((x) => x / g);
    const sum = parts.reduce((a, b) => a + b, 0); const sc = Number(o.scale); const tot = Number(o.total);
    const rows: [string, string][] = [['Simplest form', simple.join(' : ')], ['As 1 : n', parts.map((x) => sig(x / parts[0], 6)).join(' : ')], ['As n : 1', parts.map((x) => sig(x / parts[parts.length - 1], 6)).join(' : ')], ['Each part’s share', parts.map((x) => `${sig((x / sum) * 100, 4)}%`).join(' · ')]];
    if (Number.isFinite(sc) && parts[0] > 0) rows.push([`Scaled so the first part is ${sig(sc)}`, parts.map((x) => sig((x * sc) / parts[0], 8)).join(' : ')]);
    if (Number.isFinite(tot)) rows.push([`${sig(tot)} shared in this ratio`, parts.map((x) => sig((x / sum) * tot, 8)).join(' · ')]);
    return [stats([['Simplified', simple.join(':')]]), table(undefined, rows)];
  } });

const proportion = F({ id: 'proportion-calculator', name: 'Proportion Calculator', desc: 'Solve A/B = C/D for whichever value you leave blank (the rule of three)', icon: I.calculator, group: 'Maths', keywords: 'proportion rule of three cross multiply solve ratio',
  fields: [fText('a', 'A', '3'), fText('b', 'B', '4'), fText('c', 'C', '9'), fText('d', 'D', '', { placeholder: 'Leave one box blank' })],
  fn: (o) => {
    const v = ['a', 'b', 'c', 'd'].map((k) => rational(o[k]));
    const blanks = v.map((x, i) => (Number.isNaN(x) ? i : -1)).filter((i) => i >= 0);
    if (blanks.length !== 1) fail('Leave exactly one of A, B, C, D blank and fill in the other three with numbers');
    const [a, b, c, d] = v; const i = blanks[0];
    const x = i === 0 ? (b * c) / d : i === 1 ? (a * d) / c : i === 2 ? (a * d) / b : (b * c) / a;
    if (!Number.isFinite(x)) fail('That can’t be solved: it would divide by zero');
    const name = 'ABCD'[i]; const full = v.map((y, j) => (j === i ? x : y));
    return [stats([[name, sig(x, 10)]]), out(`${sig(full[0])} / ${sig(full[1])} = ${sig(full[2])} / ${sig(full[3])}`, { rows: 1, label: 'Proportion' }),
      note(`Cross-multiplying: ${name} = ${i === 0 ? 'B × C ÷ D' : i === 1 ? 'A × D ÷ C' : i === 2 ? 'A × D ÷ B' : 'B × C ÷ A'}`)];
  } });

/** Numbers in free text. Commas group thousands (1,234) only when the list itself is split by spaces, “, ” or new lines. */
export function nums(s: string) {
  const grouped = /\d[ \t]*[\n;\t ][ \t]*[-+.\d]|\d,\s+[-+.\d]/.test(s);
  const re = grouped ? /[-+]?(?:\d{1,3}(?:,\d{3})+(?:\.\d*)?|\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/gi : /[-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/gi;
  return (s.match(re) ?? []).map((x) => Number(x.replace(/,/g, ''))).filter(Number.isFinite);
}
const average = T({ id: 'average-calculator', name: 'Average Calculator', desc: 'Mean, median, mode, geometric, harmonic and quadratic means of a list of numbers', icon: I.chart, group: 'Maths', keywords: 'average mean median mode geometric harmonic rms',
  rows: 4, sample: '4, 8, 15, 16, 23, 42', label: 'Numbers (any separator)',
  fn: (s) => {
    const v = nums(s); if (!v.length) fail('Enter some numbers');
    const n = v.length; const sum = v.reduce((a, b) => a + b, 0); const sorted = [...v].sort((a, b) => a - b);
    const med = n % 2 ? sorted[(n - 1) / 2] : (sorted[n / 2 - 1] + sorted[n / 2]) / 2;
    const freq = new Map<number, number>(); v.forEach((x) => freq.set(x, (freq.get(x) ?? 0) + 1)); const top = Math.max(...freq.values());
    const modes = top > 1 ? [...freq].filter(([, c]) => c === top).map(([x]) => sig(x)).join(', ') : 'None (no value repeats)';
    const pos = v.every((x) => x > 0);
    return [stats([['Mean', sig(sum / n)], ['Median', sig(med)], ['Mode', modes], ['Count', n]]),
      table(undefined, [['Sum', sig(sum)], ['Geometric mean', pos ? sig(Math.exp(v.reduce((a, x) => a + Math.log(x), 0) / n)) : 'Needs all numbers above zero'], ['Harmonic mean', pos ? sig(n / v.reduce((a, x) => a + 1 / x, 0)) : 'Needs all numbers above zero'], ['Quadratic mean (RMS)', sig(Math.sqrt(v.reduce((a, x) => a + x * x, 0) / n))], ['Midrange', sig((sorted[0] + sorted[n - 1]) / 2)], ['Smallest', sig(sorted[0])], ['Largest', sig(sorted[n - 1])]])];
  } });

const weighted = T({ id: 'weighted-average', name: 'Weighted Average', desc: 'Average values that count for different amounts — grades, prices, scores', icon: I.chart, group: 'Maths', keywords: 'weighted average mean grade gpa weights',
  rows: 6, mono: true, label: 'One “value, weight” pair per line', sample: 'Homework, 92, 20\nMidterm, 78, 30\nFinal exam, 85, 50',
  fn: (s) => {
    const rows = s.split('\n').map((l) => l.trim()).filter(Boolean).map((l, i) => {
      const n = nums(l); if (n.length < 2) fail(`Line ${i + 1} needs a value and a weight`);
      const label = l.replace(/[-+]?(?:\d[\d,]*\.?\d*|\.\d+)(?:e[-+]?\d+)?%?/gi, '').replace(/[,;:\t|]+/g, ' ').trim();
      return { label: label || `Item ${i + 1}`, v: n[n.length - 2], w: n[n.length - 1] };
    });
    if (!rows.length) fail('Enter at least one value and weight');
    const W = rows.reduce((a, r) => a + r.w, 0); if (W === 0) fail('The weights add up to zero');
    const avg = rows.reduce((a, r) => a + r.v * r.w, 0) / W; const plain = rows.reduce((a, r) => a + r.v, 0) / rows.length;
    return [stats([['Weighted average', sig(avg, 8)], ['Total weight', sig(W)], ['Plain average', sig(plain, 8)]]),
      table(['Item', 'Value', 'Weight', 'Share', 'Contribution'], rows.map((r) => [r.label, sig(r.v), sig(r.w), `${sig((r.w / W) * 100, 4)}%`, sig((r.v * r.w) / W, 6)]))];
  } });

// ---------- whole numbers (BigInt) ----------
const big = (s: string, label = 'a whole number') => { const t = String(s ?? '').trim().replace(/[,_\s]/g, ''); if (!/^-?\d+$/.test(t)) fail(`Enter ${label}`); return BigInt(t); };
const babs = (x: bigint) => (x < 0n ? -x : x);
function modpow(b: bigint, e: bigint, m: bigint) { let r = 1n; b %= m; if (b < 0n) b += m; while (e > 0n) { if (e & 1n) r = (r * b) % m; b = (b * b) % m; e >>= 1n; } return r; }
export function isPrime(n: bigint): boolean {
  if (n < 2n) return false;
  for (const p of [2n, 3n, 5n, 7n, 11n, 13n, 17n, 19n, 23n, 29n, 31n, 37n]) { if (n === p) return true; if (n % p === 0n) return false; }
  let d = n - 1n, r = 0; while (!(d & 1n)) { d >>= 1n; r++; }
  // These bases are deterministic for n < 3.3 × 10^24; beyond that the answer is "probably prime".
  outer: for (const a of [2n, 3n, 5n, 7n, 11n, 13n, 17n, 19n, 23n, 29n, 31n, 37n, 41n]) {
    let x = modpow(a, d, n); if (x === 1n || x === n - 1n) continue;
    for (let i = 1; i < r; i++) { x = (x * x) % n; if (x === n - 1n) continue outer; }
    return false;
  }
  return true;
}
function bgcd(a: bigint, b: bigint) { a = babs(a); b = babs(b); while (b) [a, b] = [b, a % b]; return a; }
function rho(n: bigint): bigint {
  if (n % 2n === 0n) return 2n;
  for (let c = 1n; ; c++) {
    let x = 2n, y = 2n, d = 1n; const f = (v: bigint) => (v * v + c) % n;
    let steps = 0;
    while (d === 1n) { x = f(x); y = f(f(y)); d = bgcd(x - y, n); if (++steps > 2e5) break; }
    if (d !== n && d !== 1n) return d;
  }
}
export function factorize(n: bigint, deadline = Date.now() + 1500): bigint[] {
  if (n < 2n) return [];
  const out: bigint[] = [];
  for (const p of [2n, 3n, 5n, 7n, 11n, 13n]) while (n % p === 0n) { out.push(p); n /= p; }
  for (let p = 17n; p * p <= n && p < 100000n; p += 2n) while (n % p === 0n) { out.push(p); n /= p; }
  const stack = n > 1n ? [n] : [];
  while (stack.length) {
    const m = stack.pop()!;
    if (isPrime(m)) { out.push(m); continue; }
    if (Date.now() > deadline) fail('That number is too hard to factor quickly');
    const d = rho(m); stack.push(d, m / d);
  }
  return out.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
}
const powerForm = (fs: bigint[]) => { const m = new Map<string, number>(); fs.forEach((f) => m.set(String(f), (m.get(String(f)) ?? 0) + 1)); return [...m].map(([p, e]) => (e > 1 ? `${p}^${e}` : p)).join(' × '); };
const SUP = '⁰¹²³⁴⁵⁶⁷⁸⁹';
const supForm = (fs: bigint[]) => { const m = new Map<string, number>(); fs.forEach((f) => m.set(String(f), (m.get(String(f)) ?? 0) + 1)); return [...m].map(([p, e]) => (e > 1 ? p + [...String(e)].map((c) => SUP[+c]).join('') : p)).join(' × '); };

const primeChecker = F({ id: 'prime-number-checker', name: 'Prime Number Checker', desc: 'Is it prime? See its prime factors, divisors and the nearest primes — works for huge numbers', icon: I.hashtag, group: 'Maths', keywords: 'prime number check factor factorization divisors',
  fields: [fText('n', 'Whole number', '360'), fNum('upto', 'Also list primes up to', 100, { min: 0, max: 100000 })],
  fn: (o) => {
    const n = big(o.n); const blocks = [];
    const p = isPrime(n);
    const next = (x: bigint, step: bigint) => { let y = x + step; while (y >= 2n && !isPrime(y)) y += step; return y >= 2n ? y : null; };
    const rows: [string, string][] = [];
    if (n >= 2n) {
      const fs = factorize(n); rows.push(['Prime factors', p ? `${n} (it is prime)` : supForm(fs)], ['Written out', p ? String(n) : powerForm(fs)]);
      // divisors from the factorisation (when there aren't too many)
      const m = new Map<bigint, number>(); fs.forEach((f) => m.set(f, (m.get(f) ?? 0) + 1));
      const count = [...m.values()].reduce((a, e) => a * (e + 1), 1); rows.push(['Number of divisors', num(count)]);
      if (count <= 200) { let ds = [1n]; for (const [q, e] of m) { const nx: bigint[] = []; for (const d of ds) { let pw = 1n; for (let i = 0; i <= e; i++) { nx.push(d * pw); pw *= q; } } ds = nx; } ds.sort((a, b) => (a < b ? -1 : 1)); rows.push(['Divisors', ds.join(', ')]); }
    }
    const prev = n > 2n ? next(n, -1n) : null; const nx = next(n < 1n ? 1n : n, 1n);
    rows.push(['Previous prime', prev ? String(prev) : '—'], ['Next prime', String(nx)]);
    blocks.push(stats([['Is it prime?', p ? 'Yes' : 'No'], ['Digits', String(babs(n)).length]]));
    blocks.push(note(n < 2n ? 'Primes are whole numbers above 1' : p ? `${n} is a prime number` : `${n} is not prime${n % 2n === 0n ? ' — it’s even' : ''}`, p ? 'ok' : undefined));
    if (n >= 3_317_044_064_679_887_385_961_981n && p) blocks.push(note('For numbers this large the test is probabilistic: a mistake is astronomically unlikely, but not impossible.', 'warn'));
    blocks.push(table(undefined, rows));
    const upto = Math.min(100000, Math.max(0, o.upto | 0));
    if (upto >= 2) { const sieve = new Uint8Array(upto + 1); const ps: number[] = []; for (let i = 2; i <= upto; i++) { if (!sieve[i]) { ps.push(i); for (let j = i * i; j <= upto; j += i) sieve[j] = 1; } } blocks.push(out(ps.join(', '), { label: `${num(ps.length)} primes up to ${num(upto)}`, rows: 4 })); }
    return blocks;
  } });

const gcdLcm = T({ id: 'gcd-and-lcm-calculator', name: 'GCD & LCM Calculator', desc: 'Greatest common divisor and least common multiple of any list of whole numbers, with the working', icon: I.hashtag, group: 'Maths', keywords: 'gcd hcf gcf lcm common divisor multiple euclid',
  rows: 2, sample: '84, 126, 210', label: 'Whole numbers',
  fn: (s) => {
    const xs = (s.match(/-?\d+/g) ?? []).map((x) => BigInt(x));
    if (xs.length < 2) fail('Enter at least two whole numbers');
    const g = xs.reduce(bgcd); const l = xs.reduce((a, b) => (a === 0n || b === 0n ? 0n : babs(a * b) / bgcd(a, b)));
    const steps: string[] = []; let [a, b] = [babs(xs[0]), babs(xs[1])];
    while (b) { steps.push(`${a} = ${a / b} × ${b} + ${a % b}`); [a, b] = [b, a % b]; if (steps.length > 60) break; }
    const rows: [string, string][] = xs.filter((x) => x > 1n).slice(0, 8).map((x) => [String(x), supForm(factorize(x))]);
    return [stats([['GCD', String(g)], ['LCM', String(l)]]), ...(g === 1n ? [note('These numbers are coprime: they share no factor but 1')] : []),
      table(['Number', 'Prime factors'], rows, { label: 'Factorisations' }), out(steps.join('\n') + `\nGCD(${xs[0]}, ${xs[1]}) = ${bgcd(xs[0], xs[1])}`, { label: 'Euclid’s algorithm (first two numbers)', mono: true })];
  } });

const factorialCalc = F({ id: 'factorial-calculator', name: 'Factorial Calculator', desc: 'Exact n! for whole numbers up to 10,000, plus double factorial, digits and trailing zeros', icon: I.calculator, group: 'Maths', keywords: 'factorial n! permutations gamma double factorial',
  fields: [fText('n', 'n', '25')],
  fn: (o) => {
    const t = String(o.n).trim();
    if (/^\d+$/.test(t)) {
      const n = Number(t); if (n > 10000) fail('Up to 10,000 for an exact answer');
      let r = 1n; for (let i = 2n; i <= BigInt(n); i++) r *= i;
      let dd = 1n; for (let i = BigInt(n); i > 1n; i -= 2n) dd *= i;
      const s = r.toString(); const tz = s.length - s.replace(/0+$/, '').length;
      return [stats([['Digits', num(s.length)], ['Trailing zeros', num(tz)], ['Approximately', s.length > 15 ? `${s[0]}.${s.slice(1, 7)}e${s.length - 1}` : num(Number(s))]]),
        out(s, { label: `${n}!`, mono: true, rows: Math.min(8, Math.ceil(s.length / 60) + 1) }), out(dd.toString(), { label: `${n}!! (double factorial)`, mono: true, rows: 2 })];
    }
    const x = Number(t); if (!Number.isFinite(x)) fail('Enter a number');
    const g = factorial(x);
    return [stats([[`${t}!`, tidy(g)]]), note('For numbers that aren’t whole, n! is the gamma function Γ(n + 1).')];
  } });

const expRoot = F({ id: 'exponent-and-root-calculator', name: 'Exponent & Root Calculator', desc: 'Powers xⁿ (exact for whole numbers), square, cube and nth roots', icon: I.calculator, group: 'Maths', keywords: 'exponent power root square cube nth sqrt',
  fields: [fText('x', 'Base (x)', '2'), fText('n', 'Exponent or root (n)', '10')],
  fn: (o) => {
    const xs = String(o.x).trim(), ns = String(o.n).trim(); const x = Number(xs), n = Number(ns);
    if (!Number.isFinite(x) || !Number.isFinite(n)) fail('Enter numbers for x and n');
    const rows: [string, string][] = [];
    if (/^-?\d+$/.test(xs) && /^\d+$/.test(ns) && n <= 5000) { const r = BigInt(xs) ** BigInt(ns); const s = r.toString(); rows.push([`${xs}^${ns} (exact)`, s.length > 2000 ? `${s.slice(0, 60)}… (${num(s.length)} digits)` : s]); }
    else rows.push([`${xs}^${ns}`, tidy(x ** n)]);
    const root = (v: number, k: number) => (v < 0 && Number.isInteger(k) && k % 2 === 1 ? -((-v) ** (1 / k)) : v ** (1 / k));
    rows.push([`${ns}th root of ${xs}`, n === 0 ? 'Undefined' : Number.isNaN(root(x, n)) ? 'Not a real number' : tidy(root(x, n))], [`√${xs}`, x < 0 ? `${tidy(Math.sqrt(-x))}i` : tidy(Math.sqrt(x))], [`∛${xs}`, tidy(Math.cbrt(x))], [`${xs}²`, tidy(x * x)], [`${xs}³`, tidy(x ** 3)], [`${xs}^−${ns}`, tidy(x ** -n)]);
    return [stats([[`${xs}^${ns}`, tidy(x ** n)]]), table(undefined, rows)];
  } });

const logCalc = F({ id: 'logarithm-calculator', name: 'Logarithm Calculator', desc: 'log of any base, natural log, log₁₀ and log₂, and the antilog', icon: I.calculator, group: 'Maths', keywords: 'logarithm log ln natural base antilog exponent',
  fields: [fNum('x', 'Number (x)', 1000, { step: 0.0001 }), fNum('b', 'Base', 10, { step: 0.0001 })],
  fn: (o) => {
    const x = need(o, 'x', 'x'), b = need(o, 'b', 'the base');
    if (x <= 0) fail('Logarithms need a number above zero');
    if (b <= 0 || b === 1) fail('The base must be above zero and not 1');
    const v = Math.log(x) / Math.log(b); const snap = Math.abs(v - Math.round(v)) < 1e-12 ? Math.round(v) : v;
    return [stats([[`log${b === 10 ? '' : `_${tidy(b)}`}(${tidy(x)})`, tidy(snap)]]),
      table(undefined, [['Natural log ln(x)', tidy(Math.log(x))], ['log₁₀(x)', tidy(Math.log10(x))], ['log₂(x)', tidy(Math.log2(x))], [`Antilog: ${sig(b)}^${sig(x)}`, tidy(b ** x)], ['eˣ', tidy(Math.exp(x))]]),
      note(`Check: ${sig(b)}^${tidy(snap)} = ${tidy(b ** snap)}`)];
  } });

const modulo = F({ id: 'modulo-calculator', name: 'Modulo Calculator', desc: 'a mod n with both sign conventions, modular powers and modular inverses', icon: I.calculator, group: 'Maths', keywords: 'modulo mod remainder modular inverse power clock arithmetic',
  fields: [fText('a', 'a', '-17'), fText('n', 'n (modulus)', '5'), fText('e', 'Exponent for aᵉ mod n (optional)', '')],
  fn: (o) => {
    const a = big(o.a, 'a whole number for a'), n = big(o.n, 'a whole number for n');
    if (n === 0n) fail('The modulus can’t be zero');
    const trunc = a % n; const floor = ((a % n) + n) % n; const eu = ((a % babs(n)) + babs(n)) % babs(n);
    const rows: [string, string][] = [['Quotient (rounded toward zero)', String(a / n)], ['Remainder, JavaScript/C % (sign of a)', String(trunc)], ['Modulo, Python % (sign of n)', String(n < 0n ? (floor === 0n ? 0n : floor + n) : floor)], ['Euclidean (never negative)', String(eu)]];
    if (String(o.e).trim()) { const e = big(o.e, 'a whole-number exponent'); if (e < 0n) fail('Use an exponent of 0 or more'); rows.push([`${a}^${e} mod ${n}`, String(modpow(a, e, babs(n)))]); }
    // modular inverse via extended Euclid
    let [r0, r1, s0, s1] = [eu, babs(n), 1n, 0n]; while (r1) { const q = r0 / r1; [r0, r1] = [r1, r0 - q * r1]; [s0, s1] = [s1, s0 - q * s1]; }
    rows.push([`Inverse of ${a} mod ${babs(n)}`, r0 === 1n ? String(((s0 % babs(n)) + babs(n)) % babs(n)) : `None (gcd is ${r0})`]);
    return [stats([[`${a} mod ${n}`, String(eu)]]), table(undefined, rows)];
  } });

const quadratic = F({ id: 'quadratic-equation-solver', name: 'Quadratic Equation Solver', desc: 'Solve ax² + bx + c = 0 with real or complex roots, the vertex and the working', icon: I.calculator, group: 'Maths', keywords: 'quadratic equation solve roots discriminant vertex parabola formula',
  fields: [fNum('a', 'a', 1, { step: 0.01 }), fNum('b', 'b', -3, { step: 0.01 }), fNum('c', 'c', -10, { step: 0.01 })],
  fn: (o) => {
    const a = need(o, 'a', 'a'), b = need(o, 'b', 'b'), c = need(o, 'c', 'c');
    if (a === 0) { if (b === 0) fail(c === 0 ? 'Every x works: 0 = 0' : 'No solution: that says c = 0'); return [stats([['x', tidy(-c / b)]]), note('With a = 0 this is the linear equation bx + c = 0')]; }
    const D = b * b - 4 * a * c; const vx = -b / (2 * a); const vy = c - (b * b) / (4 * a);
    const t = (v: number) => tidy(Math.abs(v) < 1e-13 ? 0 : v);
    const term = (k: number, s: string, first = false) => (k === 0 ? '' : `${k < 0 ? (first ? '−' : ' − ') : first ? '' : ' + '}${Math.abs(k) === 1 && s ? '' : sig(Math.abs(k))}${s}`);
    const eq = `${term(a, 'x²', true)}${term(b, 'x')}${term(c, '')} = 0`;
    let roots: string[]; let kind: string;
    if (D > 0) { const q = -0.5 * (b + Math.sign(b || 1) * Math.sqrt(D)); const r1 = q / a, r2 = c / q; roots = [t(Math.max(r1, r2)), t(Math.min(r1, r2))]; kind = 'Two real roots'; }
    else if (D === 0) { roots = [t(vx)]; kind = 'One repeated root'; }
    else { const re = t(vx), im = tidy(Math.sqrt(-D) / (2 * Math.abs(a))); roots = [`${re} + ${im}i`, `${re} − ${im}i`]; kind = 'Two complex roots'; }
    const steps = [eq, `Discriminant D = b² − 4ac = ${sig(b)}² − 4 × ${sig(a)} × ${sig(c)} = ${tidy(D)}`, `x = (−b ± √D) / 2a = (${sig(-b)} ± √${tidy(D)}) / ${sig(2 * a)}`, ...roots.map((r, i) => `x${roots.length > 1 ? '₁₂'[i] : ''} = ${r}`)];
    return [stats([['Roots', roots.join(', ')], ['Discriminant', tidy(D)], ['Type', kind]]),
      table(undefined, [['Vertex', `(${t(vx)}, ${t(vy)})`], ['Axis of symmetry', `x = ${t(vx)}`], ['Opens', a > 0 ? 'Upward (minimum at the vertex)' : 'Downward (maximum at the vertex)'], ['y-intercept', tidy(c)], ['Sum of roots (−b/a)', t(-b / a)], ['Product of roots (c/a)', t(c / a)]]),
      out(steps.join('\n'), { label: 'Working', mono: true })];
  } });

// ---------- fractions (exact, BigInt) ----------
type Q = [bigint, bigint];
const qn = (n: bigint, d: bigint): Q => { if (d === 0n) fail('Division by zero'); if (d < 0n) { n = -n; d = -d; } const g = bgcd(n, d) || 1n; return [n / g, d / g]; };
export function parseFractionExpr(src: string): Q {
  const s = src.replace(/[×]/g, '*').replace(/[÷]/g, '/').replace(/[−–]/g, '-');
  // mixed numbers like "1 1/2" become (1+1/2)
  const t = s.replace(/(-?)(\d+)\s+(\d+)\s*\/\s*(\d+)/g, (_, sg, w, n, d) => `(${sg}(${w}+${n}/${d}))`);
  const toks = t.match(/\d+\.\d*|\.\d+|\d+|[-+*/^()]/g) ?? [];
  if (toks.join('') !== t.replace(/\s+/g, '')) fail('Use numbers, fractions like 3/4, + − × ÷ ^ and brackets');
  let p = 0;
  const num1 = (x: string): Q => { if (x.includes('.')) { const [i, f] = x.split('.'); const d = 10n ** BigInt(f.length); return qn(BigInt(i || '0') * d + BigInt(f || '0'), d); } return [BigInt(x), 1n]; };
  const add = (): Q => { let a = mul(); while (toks[p] === '+' || toks[p] === '-') { const op = toks[p++]; const b = mul(); a = qn(a[0] * b[1] + (op === '+' ? 1n : -1n) * b[0] * a[1], a[1] * b[1]); } return a; };
  const mul = (): Q => { let a = un(); while (toks[p] === '*' || toks[p] === '/') { const op = toks[p++]; const b = un(); a = op === '*' ? qn(a[0] * b[0], a[1] * b[1]) : qn(a[0] * b[1], a[1] * b[0]); } return a; };
  const un = (): Q => { if (toks[p] === '-') { p++; const v = un(); return [-v[0], v[1]]; } if (toks[p] === '+') { p++; return un(); } return pw(); };
  const pw = (): Q => { const a = prim(); if (toks[p] === '^') { p++; const e = un(); if (e[1] !== 1n) fail('Powers must be whole numbers'); const k = e[0] < 0n ? -e[0] : e[0]; if (k > 1000n) fail('That power is too big'); const r = qn(a[0] ** k, a[1] ** k); return e[0] < 0n ? qn(r[1], r[0]) : r; } return a; };
  const prim = (): Q => { const x = toks[p++]; if (x === undefined) fail('The expression ends too early'); if (x === '(') { const v = add(); if (toks[p++] !== ')') fail('Missing “)”'); return v; } if (/^[\d.]/.test(x)) return num1(x); return fail(`Unexpected “${x}”`); };
  if (!toks.length) fail('Type a calculation like 1/2 + 3/4');
  const v = add(); if (p < toks.length) fail(`Unexpected “${toks[p]}”`);
  return v;
}
function decToFrac(x: number, maxDen = 1_000_000): Q {
  let [h0, h1, k0, k1] = [0, 1, 1, 0]; let y = x;
  for (let i = 0; i < 64; i++) { const a = Math.floor(y); const h2 = a * h1 + h0, k2 = a * k1 + k0; if (k2 > maxDen) break; [h0, h1, k0, k1] = [h1, h2, k1, k2]; if (Math.abs(x - h1 / k1) < 1e-12) break; y = 1 / (y - a); if (!Number.isFinite(y)) break; }
  return qn(BigInt(h1), BigInt(k1));
}
const mixed = ([n, d]: Q) => { if (d === 1n) return String(n); const w = n / d; const r = babs(n % d); return w === 0n ? `${n < 0n ? '−' : ''}${r}/${d}` : `${w < 0n ? '−' : ''}${babs(w)} ${r}/${d}`; };
const fraction = T({ id: 'fraction-calculator', name: 'Fraction Calculator', desc: 'Add, subtract, multiply, divide and simplify fractions and mixed numbers exactly — or turn a decimal into a fraction', icon: I.calculator, group: 'Maths', keywords: 'fraction calculator simplify mixed number decimal to fraction',
  rows: 2, sample: '1 1/2 + 3/4 × 2/3', label: 'Calculation (or a decimal like 0.375)', mono: true,
  fn: (s) => {
    const t = s.trim(); if (!t) fail('Type a calculation like 1/2 + 3/4');
    const isDec = /^-?\d*\.\d+$/.test(t);
    const q = isDec ? decToFrac(Number(t)) : parseFractionExpr(t);
    const dec = Number(q[0]) / Number(q[1]);
    return [stats([['Result', q[1] === 1n ? String(q[0]) : `${q[0]}/${q[1]}`], ['Mixed number', mixed(q)], ['Decimal', tidy(dec)]]),
      table(undefined, [['Simplified fraction', `${q[0]}/${q[1]}`], ['Percent', `${tidy(dec * 100)}%`], ['Reciprocal', q[0] === 0n ? '—' : (() => { const r = qn(q[1], q[0]); return `${r[0]}/${r[1]}`; })()]])];
  } });

export const UTIL_CALC: (LiveTool | WidgetTool)[] = [
  unitConverter,
  converter('length-converter', 'Length Converter', 'length', 'metres feet inches miles km cm'),
  converter('weight-converter', 'Weight Converter', 'weight', 'mass kg pounds lb ounces grams stone'),
  converter('temperature-converter', 'Temperature Converter', 'temperature', 'celsius fahrenheit kelvin'),
  converter('speed-converter', 'Speed Converter', 'speed', 'mph kmh knots velocity'),
  converter('area-converter', 'Area Converter', 'area', 'square feet metres acres hectares'),
  converter('volume-converter', 'Volume Converter', 'volume', 'litres gallons cups ml fluid ounces'),
  converter('bytes-converter', 'Bytes Converter', 'data', 'bytes kb mb gb tb kib mib gib bits storage'),
  aspectRatio, dpiPrint, resolution,
  sciCalc, sciPro, pct, pctChange, ratioCalc, proportion, average, weighted, primeChecker, gcdLcm, factorialCalc, expRoot, logCalc, modulo, quadratic, fraction,
];
