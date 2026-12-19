// Calculators & utilities. Expected values are worked out here independently:
// textbook formulas, Node's Intl, the reference QR encoder/decoder and GS1 barcode tables.
import { createRequire } from 'node:module';
import { eq, has, lacks, ok, match } from './_assert.mjs';

const require = createRequire(import.meta.url);
const { PNG } = require('pngjs');
const jsQR = require('jsqr');

const sig = (v, d = 10) => (v === 0 ? '0' : Math.abs(v) >= 1e15 || Math.abs(v) < 1e-6 ? v.toExponential(Math.min(d, 8) - 1).replace(/\.?0+e/, 'e').replace('e+', 'e') : Number(v.toPrecision(d)).toLocaleString('en-US', { maximumFractionDigits: 12 }));
const tidy = (v) => String(Number(v.toPrecision(12)));
const money = (v, cur = 'USD', dp) => new Intl.NumberFormat(cur === 'INR' ? 'en-IN' : 'en-US', { style: 'currency', currency: cur, ...(dp !== undefined ? { minimumFractionDigits: dp, maximumFractionDigits: dp } : {}) }).format(v);
const rows = (t) => Object.fromEntries(t.rows.map((r) => [r[0], r[1]]));
const png = (b64) => PNG.sync.read(Buffer.from(b64, 'base64'));
const readQR = (b64) => { const p = png(b64); const r = jsQR(new Uint8ClampedArray(p.data), p.width, p.height); ok(r, 'the reference decoder could not read the QR code'); return r.data; };
const hms = (s) => { s = Math.round(s); return `${Math.floor(s / 3600)}:${String(Math.floor((s % 3600) / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`; };
const ms = (s) => { s = Math.round(s); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };

// GS1 EAN-13 module patterns
const L = ['0001101', '0011001', '0010011', '0111101', '0100011', '0110001', '0101111', '0111011', '0110111', '0001011'];
const R = L.map((p) => [...p].map((b) => (b === '1' ? '0' : '1')).join(''));
const G = R.map((p) => [...p].reverse().join(''));
const PAR = ['LLLLLL', 'LLGLGG', 'LLGGLG', 'LLGGGL', 'LGLLGG', 'LGGLLG', 'LGGGLL', 'LGLGLG', 'LGLGGL', 'LGGLGL'];
const ean13Bits = (d) => '101' + [...d.slice(1, 7)].map((c, i) => (PAR[+d[0]][i] === 'L' ? L : G)[+c]).join('') + '01010' + [...d.slice(7)].map((c) => R[+c]).join('') + '101';
/** Read the bar modules from a rendered barcode PNG (row through the bars). */
function bars(b64, modulePx) {
  const p = png(b64); const y = Math.floor(p.height * 0.3);
  const dark = (x) => p.data[(y * p.width + x) * 4] < 128;
  let x0 = 0; while (x0 < p.width && !dark(x0)) x0++;
  let x1 = p.width - 1; while (x1 > 0 && !dark(x1)) x1--;
  const n = Math.round((x1 - x0 + 1) / modulePx); let s = '';
  for (let i = 0; i < n; i++) s += dark(Math.floor(x0 + (i + 0.5) * modulePx)) ? '1' : '0';
  return s;
}

const sw = (page) => page.textContent('#sw-disp');

export default {
  // ---------- converters ----------
  'unit-converter': [
    { check: (r) => { eq(r.stat('Foot (ft)'), sig(1 / 0.3048)); eq(r.table().rows.length, 15); } },
    { opts: { cat: 'temperature', v: 100 }, check: (r) => { eq(r.stat('Fahrenheit (°F)'), '212'); eq(rows(r.table())['Kelvin (K)'], '373.15'); } },
    { opts: { from_temperature: 'K', v: -5 }, error: /absolute zero/ },
    { opts: { cat: 'fuel', from_fuel: 'l100', to_fuel: 'mpg', v: 6 }, check: (r) => eq(r.stat('Miles per gallon (US)'), sig((100 / 6) / (1.609344 / 3.785411784))) },
    { opts: { cat: 'data', from_data: 'TiB', to_data: 'TB', v: 2 }, check: (r) => eq(r.stat('Terabyte (TB)'), sig((2 * 1024 ** 4) / 1e12)) },
  ],
  'length-converter': [{ check: (r) => eq(r.stat('Foot (ft)'), '3.280839895') }, { opts: { v: 26.2, from: 'mi', to: 'km' }, check: (r) => eq(r.stat('Kilometre (km)'), sig(26.2 * 1.609344)) }],
  'weight-converter': [{ check: (r) => eq(r.stat('Pound (lb)'), sig(1 / 0.45359237)) }, { opts: { from: 'st', to: 'kg' }, check: (r) => eq(r.stat('Kilogram (kg)'), '6.35029318') }],
  'temperature-converter': [{ check: (r) => eq(r.stat('Fahrenheit (°F)'), '77') }, { opts: { v: -40, from: 'F', to: 'C' }, check: (r) => eq(r.stat('Celsius (°C)'), '-40') }],
  'speed-converter': { check: (r) => eq(r.stat('Miles per hour (mph)'), sig(100 / 3.6 / 0.44704)) },
  'area-converter': { check: (r) => eq(r.stat('Square foot (ft²)'), sig(100 / 0.09290304)) },
  'volume-converter': { check: (r) => eq(r.stat('US gallon'), sig(1 / 3.785411784)) },
  'bytes-converter': [{ check: (r) => eq(r.stat('Gibibyte (GiB)'), sig(1e9 / 1024 ** 3)) }, { opts: { v: 8, from: 'Mbit', to: 'MB' }, check: (r) => eq(r.stat('Megabyte (MB)'), '1') }],
  'aspect-ratio-calculator': [
    { check: (r) => { eq(r.stat('Ratio'), '16:9'); has(r.note().text, '16:9 — HD video'); eq(rows(r.table(0))['1,280 wide'], '1,280 × 720'); } },
    { opts: { w: 1366, h: 768, nw: 0, nh: 900 }, check: (r) => { eq(r.stat('Ratio'), '683:384'); eq(r.table(0).rows[0][1], `${sig((900 * 1366) / 768, 8)} × 900`); } },
    { opts: { w: 0 }, error: /more than zero/ },
  ],
  'dpi-and-print-size': { check: (r) => {
    eq(r.stat('Print size (in)'), '10 × 6.667'); eq(r.stat('Print size (cm)'), '25.4 × 16.93'); eq(r.stat('Megapixels'), '6');
    const t = Object.fromEntries(r.table().rows.map((x) => [x[0], x])); eq(t['4 × 6 in'].slice(2).join('|'), '1200 × 1800|500|Excellent'); eq(t.A4.slice(3).join('|'), `${Math.round(Math.min(2000 / 8.27, 3000 / 11.69))}|Good`); } },
  'resolution-calculator': { check: (r) => {
    eq(r.stat('Megapixels'), '8.294'); eq(r.stat('Ratio'), '16:9'); eq(r.stat('PPI'), sig(Math.hypot(3840, 2160) / 27, 4));
    const t = rows(r.table()); eq(t.Name, '4K UHD'); eq(t['Uncompressed 24-bit image'], '24.9 MB'); eq(t['Raw video data rate (24-bit)'], '746 MB/s'); } },

  // ---------- maths ----------
  'scientific-calculator': { widget: async ({ page }) => {
    const res = () => page.textContent('#calc-res');
    await page.fill('#calc-in', '2+3*4'); eq((await res()).trim(), '= 14');
    await page.press('#calc-in', 'Enter'); eq(await page.inputValue('#calc-in'), '14'); has(await page.textContent('#calc-hist'), '2+3*4 = 14');
    await page.fill('#calc-in', 'sin(30)+sqrt(16)'); eq((await res()).trim(), '= 4.5');
    await page.fill('#calc-in', '2pi'); eq((await res()).trim(), `= ${tidy(2 * Math.PI)}`);
    await page.fill('#calc-in', '5! + 2^10'); eq((await res()).trim(), '= 1144');
    await page.click('#calc-mode'); await page.fill('#calc-in', 'sin(pi/2)'); eq((await res()).trim(), '= 1'); await page.click('#calc-mode');
    // keypad
    for (const k of ['C', '7', '×', '6', '=']) await page.click(`.calc-k[data-k="${k}"]`);
    eq(await page.inputValue('#calc-in'), '42');
    for (const k of ['×', '2', '=']) await page.click(`.calc-k[data-k="${k}"]`);
    eq(await page.inputValue('#calc-in'), '84');
    await page.fill('#calc-in', 'ans/0'); await page.press('#calc-in', 'Enter'); eq((await res()).trim(), 'Division by zero');
    await page.fill('#calc-in', '(1+2'); await page.press('#calc-in', 'Enter'); eq((await res()).trim(), 'Missing “)”');
    return 'keypad, typing, DEG/RAD, ans, errors';
  } },
  'scientific-calculator-pro': [
    { sample: true, check: (r) => { eq(r.textBy('Results only'), ['1299', '0.0825', '1406.1675', '1', '10', '5', '5', '10'].join('\n')); eq(r.table(1).rows.map((x) => x.join('=')).join(' '), 'price=1299 tax=0.0825 total=1406.1675'); } },
    { text: 'x = 3\ny = x^2 + 1\ncos 60\n0.1 + 0.2', check: (r) => eq(r.textBy('Results only'), '3\n10\n0.5\n0.3') },
    { text: '255\n-10', opts: { fmt: 'hex' }, check: (r) => eq(r.textBy('Results only'), '0xFF\n-0xA') },
    { text: 'pi = 3\n2 +\nfoo(2)', opts: { fmt: 'auto' }, check: (r) => { eq(r.note().text, '3 lines have a problem'); const t = r.textBy('Results only'); has(t, 'built-in name'); has(t, 'ends too early'); has(t, 'Unknown name “foo”'); } },
    { text: 'sin(pi/6)', opts: { angle: 'rad', fmt: 'fixed', dp: 3 }, check: (r) => eq(r.textBy('Results only'), '0.500') },
  ],
  'percentage-calculator': [
    { check: (r) => eq(r.stat('Result'), '30') },
    { opts: { mode: 'is', x: 50, y: 200 }, check: (r) => eq(r.stat('Result'), '25%') },
    { opts: { mode: 'whole', x: 30, y: 15 }, check: (r) => eq(r.stat('Result'), '200') },
    { opts: { mode: 'inc', x: 200, y: 15 }, check: (r) => { eq(r.stat('Result'), '230'); eq(r.note().text, 'That’s a change of 30'); } },
    { opts: { mode: 'is', y: 0 }, error: /can’t be zero/ },
  ],
  'percentage-change': [
    { check: (r) => { eq(r.stat('Change'), '+25%'); eq(r.stat('Direction'), 'Increase'); eq(rows(r.table())['Percent difference (symmetric)'], `${sig((20 / 90) * 100, 6)}%`); } },
    { opts: { a: 50, b: 20 }, check: (r) => { eq(r.stat('Change'), '-60%'); eq(r.stat('Direction'), 'Decrease'); } },
    { opts: { a: 0 }, error: /old value can’t be zero/ },
  ],
  'ratio-calculator': [
    { check: (r) => { eq(r.stat('Simplified'), '2:3:5'); const t = rows(r.table()); eq(t['Scaled so the first part is 100'], '100 : 150 : 250'); eq(t['300 shared in this ratio'], '60 · 90 · 150'); } },
    { opts: { ratio: '1.5:2.5' }, check: (r) => eq(r.stat('Simplified'), '3:5') },
    { opts: { ratio: 'abc' }, error: /ratio like/ },
  ],
  'proportion-calculator': [
    { check: (r) => { eq(r.stat('D'), '12'); eq(r.text(), '3 / 4 = 9 / 12'); } },
    { opts: { a: '', d: '12' }, check: (r) => eq(r.stat('A'), '3') },
    { opts: { b: '' }, error: /exactly one/ },
  ],
  'average-calculator': [
    { sample: true, check: (r) => { eq(r.stat('Mean'), '18'); eq(r.stat('Median'), '15.5'); has(r.stat('Mode'), 'None'); eq(rows(r.table())['Geometric mean'], sig(Math.exp([4, 8, 15, 16, 23, 42].reduce((a, x) => a + Math.log(x), 0) / 6))); } },
    { text: '1,234 5,678', check: (r) => { eq(r.stat('Count'), '2'); eq(r.stat('Mean'), '3,456'); } },
    { text: '100,200,300,300', check: (r) => { eq(r.stat('Count'), '4'); eq(r.stat('Mode'), '300'); } },
  ],
  'weighted-average': { sample: true, check: (r) => { eq(r.stat('Weighted average'), '84.3'); eq(r.stat('Plain average'), '85'); eq(r.table().rows[2].join('|'), 'Final exam|85|50|50%|42.5'); } },
  'prime-number-checker': [
    { check: (r) => { eq(r.stat('Is it prime?'), 'No'); const t = rows(r.table()); eq(t['Prime factors'], '2³ × 3² × 5'); eq(t['Number of divisors'], '24'); eq(t.Divisors, '1, 2, 3, 4, 5, 6, 8, 9, 10, 12, 15, 18, 20, 24, 30, 36, 40, 45, 60, 72, 90, 120, 180, 360'); eq(t['Previous prime'], '359'); eq(t['Next prime'], '367'); eq(r.textBy('25 primes up to 100').split(', ').length, 25); } },
    { opts: { n: '2305843009213693951', upto: 0 }, check: (r) => eq(r.stat('Is it prime?'), 'Yes') },
    { opts: { n: '1000000016000000063' }, check: (r) => eq(rows(r.table())['Prime factors'], '1000000007 × 1000000009') },
    { opts: { n: '600851475143' }, check: (r) => eq(rows(r.table())['Written out'], '71 × 839 × 1471 × 6857') },
    { opts: { n: '1' }, check: (r) => eq(r.note().text, 'Primes are whole numbers above 1') },
    { opts: { n: '12.5' }, error: /whole number/ },
  ],
  'gcd-and-lcm-calculator': [
    { sample: true, check: (r) => { eq(r.stat('GCD'), '42'); eq(r.stat('LCM'), '1260'); eq(r.textBy('Euclid’s algorithm (first two numbers)'), '84 = 0 × 126 + 84\n126 = 1 × 84 + 42\n84 = 2 × 42 + 0\nGCD(84, 126) = 42'); eq(r.table().rows[2].join('='), '210=2 × 3 × 5 × 7'); } },
    { text: '35 64', check: (r) => { eq(r.stat('GCD'), '1'); eq(r.stat('LCM'), '2240'); has(r.note().text, 'coprime'); } },
    { text: '7', error: /at least two/ },
  ],
  'factorial-calculator': [
    { check: (r) => { eq(r.textBy('25!'), '15511210043330985984000000'); eq(r.stat('Digits'), '26'); eq(r.stat('Trailing zeros'), '6'); eq(r.textBy('25!! (double factorial)'), '7905853580625'); } },
    { opts: { n: '0' }, check: (r) => eq(r.textBy('0!'), '1') },
    { opts: { n: '1000' }, check: (r) => { eq(r.stat('Digits'), '2,568'); eq(r.stat('Trailing zeros'), '249'); } },
    { opts: { n: '5.5' }, check: (r) => eq(r.stat('5.5!'), '287.885277815') },
    { opts: { n: '10001' }, error: /10,000/ },
  ],
  'exponent-and-root-calculator': [
    { check: (r) => { const t = rows(r.table()); eq(t['2^10 (exact)'], '1024'); eq(t['10th root of 2'], tidy(2 ** 0.1)); eq(t['√2'], tidy(Math.SQRT2)); } },
    { opts: { x: '-8', n: '3' }, check: (r) => { const t = rows(r.table()); eq(t['3th root of -8'], '-2'); eq(t['√-8'], `${tidy(Math.sqrt(8))}i`); } },
    { opts: { x: '3', n: '100' }, check: (r) => eq(rows(r.table())['3^100 (exact)'], (3n ** 100n).toString()) },
  ],
  'logarithm-calculator': [
    { check: (r) => { eq(r.stat('log(1000)'), '3'); eq(rows(r.table())['Natural log ln(x)'], tidy(Math.log(1000))); } },
    { opts: { x: 1024, b: 2 }, check: (r) => eq(r.stat('log_2(1024)'), '10') },
    { opts: { x: 0 }, error: /above zero/ },
    { opts: { x: 5, b: 1 }, error: /not 1/ },
  ],
  'modulo-calculator': [
    { check: (r) => { eq(r.stat('-17 mod 5'), '3'); const t = rows(r.table()); eq(t['Remainder, JavaScript/C % (sign of a)'], '-2'); eq(t['Modulo, Python % (sign of n)'], '3'); eq(t['Quotient (rounded toward zero)'], '-3'); eq(t['Inverse of -17 mod 5'], '2'); } },
    { opts: { a: '4', n: '497', e: '13' }, check: (r) => eq(rows(r.table())['4^13 mod 497'], '445') },
    { opts: { a: '6', n: '9', e: '' }, check: (r) => eq(rows(r.table())['Inverse of 6 mod 9'], 'None (gcd is 3)') },
    { opts: { n: '0' }, error: /can’t be zero/ },
  ],
  'quadratic-equation-solver': [
    { check: (r) => { eq(r.stat('Roots'), '5, -2'); eq(r.stat('Discriminant'), '49'); eq(rows(r.table()).Vertex, '(1.5, -12.25)'); has(r.text(), 'x² − 3x − 10 = 0'); } },
    { opts: { a: 1, b: 2, c: 5 }, check: (r) => { eq(r.stat('Roots'), '-1 + 2i, -1 − 2i'); eq(r.stat('Type'), 'Two complex roots'); } },
    { opts: { a: 1, b: -4, c: 4 }, check: (r) => { eq(r.stat('Roots'), '2'); eq(r.stat('Type'), 'One repeated root'); } },
    { opts: { a: 0, b: 2, c: -4 }, check: (r) => eq(r.stat('x'), '2') },
  ],
  'fraction-calculator': [
    { sample: true, check: (r) => { eq(r.stat('Result'), '2'); eq(r.stat('Decimal'), '2'); } },
    { text: '0.375', check: (r) => eq(r.stat('Result'), '3/8') },
    { text: '2/3 - 5/6', check: (r) => { eq(r.stat('Result'), '-1/6'); eq(r.stat('Mixed number'), '−1/6'); eq(r.stat('Decimal'), tidy(-1 / 6)); } },
    { text: '7/4 + 1', check: (r) => { eq(r.stat('Result'), '11/4'); eq(r.stat('Mixed number'), '2 3/4'); } },
    { text: '(1/2)^-2', check: (r) => eq(r.stat('Result'), '4') },
    { text: '1/0', error: /Division by zero/ },
  ],

  // ---------- money ----------
  'loan-calculator': [
    { check: (r) => { const i = 0.075 / 12, pay = (25000 * i) / (1 - (1 + i) ** -60); eq(r.stat('Monthly payment'), money(pay)); const t = r.table(2); eq(t.rows.length, 60); eq(t.rows[59][4], '$0.00'); eq(r.table(1).rows.length, 5); ok(r.node(), 'balance chart'); } },
    { opts: { extra: 100 }, check: (r) => {
      const i = 0.075 / 12, pay = (25000 * i) / (1 - (1 + i) ** -60); let bal = 25000, n = 0; while (bal > 0.005) { const int = bal * i; bal -= Math.min(bal, pay + 100 - int); n++; }
      has(r.note().text, `clears the loan in ${n} months instead of 60`); eq(r.table(2).rows.length, n); } },
    { opts: { extra: 0, rate: 0, years: 2, months: 0 }, check: (r) => eq(r.stat('Monthly payment'), money(25000 / 24)) },
    { opts: { p: 0 }, error: /more than zero/ },
  ],
  'emi-calculator': { check: (r) => { const i = 0.085 / 12, n = 240, emi = (1e6 * i) / (1 - (1 + i) ** -n); eq(r.stat('EMI'), money(emi, 'INR')); eq(r.table(2).rows.length, 240); } },
  'mortgage-calculator': [
    { check: (r) => { const i = 0.065 / 12, pi = (320000 * i) / (1 - (1 + i) ** -360); eq(r.stat('Monthly payment'), money(pi + 400 + 125)); eq(r.stat('Loan amount'), '$320,000.00'); eq(r.table(0).rows[4][1], '$0.00'); } },
    { opts: { down: 10 }, check: (r) => { eq(r.table(0).rows[4][1], money((360000 * 0.005) / 12)); has(r.note().text, 'PMI applies'); } },
  ],
  'simple-interest': [{ check: (r) => { eq(r.stat('Interest'), '$1,500.00'); eq(r.stat('Total'), '$11,500.00'); } }, { opts: { unit: 'm', t: 6 }, check: (r) => eq(r.stat('Interest'), '$250.00') }],
  'compound-interest': [
    { check: (r) => {
      const m = (1 + 0.07 / 12) ** 1 - 1; let bal = 10000; for (let k = 0; k < 120; k++) bal = bal * (1 + m) + 200;
      eq(r.stat('Final balance'), money(bal)); eq(r.stat('Total deposited'), money(10000 + 200 * 120)); eq(r.table().rows.length, 10); eq(r.note().text, `Effective annual rate: ${(((1 + 0.07 / 12) ** 12 - 1) * 100).toLocaleString('en-US', { maximumFractionDigits: 3 })}%`); ok(r.node().html.includes('Balance'), 'chart legend'); } },
    { opts: { freq: '1', add: 0, start: false, years: 2 }, check: (r) => eq(r.stat('Final balance'), money(10000 * 1.07 ** 2)) },
  ],
  'sip-calculator': [
    { check: (r) => { const i = 0.12 / 12; let bal = 0; for (let k = 0; k < 120; k++) bal = (bal + 5000) * (1 + i); eq(r.stat('Future value'), money(bal, 'INR', 0)); eq(r.stat('Invested'), money(600000, 'INR', 0)); } },
    { opts: { step: 10, years: 3 }, check: (r) => { eq(r.stat('Invested'), money(12 * (5000 + 5500 + 6050), 'INR', 0)); eq(r.table().rows[2][1], money(6050, 'INR', 0)); } },
  ],
  'cagr-calculator': [{ check: (r) => { eq(r.stat('CAGR'), `${((2.5 ** 0.2 - 1) * 100).toLocaleString('en-US', { maximumFractionDigits: 3 })}%`); eq(r.stat('Total growth'), '150%'); eq(r.stat('Multiple'), '2.5×'); } }, { opts: { a: 0 }, error: /more than zero/ }],
  'inflation-calculator': { check: (r) => { eq(r.stat('Future cost'), money(1000 * 1.03 ** 10)); eq(r.stat('Buying power left'), money(1000 / 1.03 ** 10)); eq(r.stat('Lost to inflation'), `${((1 - 1 / 1.03 ** 10) * 100).toLocaleString('en-US', { maximumFractionDigits: 1 })}%`); } },
  'savings-goal-calculator': [
    { check: (r) => { const i = 0.04 / 12, n = 36, pmt = ((20000 - 2000 * (1 + i) ** n) * i) / ((1 + i) ** n - 1); eq(r.stat('Save each month'), money(pmt)); eq(r.stat('Months'), '36'); } },
    { opts: { mode: 'time', save: 500 }, check: (r) => { const i = 0.04 / 12; let b = 2000, n = 0; while (b < 20000) { b = b * (1 + i) + 500; n++; } eq(r.stat('Months'), String(n)); } },
    { opts: { have: 25000 }, check: (r) => eq(r.note().kind, 'ok') },
  ],
  'rule-of-72': [{ check: (r) => { eq(r.stat('Rule of 72'), '9 years'); eq(r.stat('Exact'), `${sig(Math.log(2) / Math.log(1.08), 4)} years`); } }, { opts: { mode: 'years', years: 9 }, check: (r) => { eq(r.stat('Rule of 72'), '8%'); eq(r.stat('Exact'), `${sig((2 ** (1 / 9) - 1) * 100, 4)}%`); } }],
  'discount-calculator': [
    { check: (r) => { eq(r.stat('You pay'), '$60.00'); eq(r.stat('You save'), '$20.00'); eq(r.stat('Total discount'), '25%'); } },
    { opts: { d2: 10, tax: 8 }, check: (r) => { eq(r.stat('You pay'), money(54 * 1.08)); eq(r.stat('Total discount'), '32.5%'); has(r.note().text, '25% then 10% is 32.5% off'); } },
    { opts: { d1: 120 }, error: /more than 100%/ },
  ],
  'tip-calculator': [
    { check: (r) => { eq(r.stat('Tip'), money(86.4 * 0.18)); eq(r.stat('Total'), money(86.4 * 1.18)); eq(r.stat('Each person pays'), money((86.4 * 1.18) / 2)); eq(r.table().rows.length, 6); } },
    { opts: { round: true }, check: (r) => { eq(r.stat('Each person pays'), '$51.00'); eq(r.stat('Total'), '$102.00'); eq(r.stat('Tip'), money(102 - 86.4)); } },
  ],
  'split-bill-calculator': [
    { check: (r) => { const all = 150 * (1 + 0.08875 + 0.18); const each = Math.floor((all / 4) * 100) / 100; eq(r.stat('Each pays'), money(each)); eq(r.note().text, `${Math.round((all - each * 4) * 100)} people pay 1 cent more so it adds up exactly.`); } },
    { opts: { mode: 'items' }, check: (r) => { eq(r.stat('Food & drinks'), '$84.50'); eq(r.table().rows[0][4], money(30.5 * (1 + 0.08875 + 0.18))); } },
    { opts: { items: 'Ana: 10\nBen: 20\nShared: 30' }, check: (r) => { eq(r.table().rows[0][1], '$25.00'); has(r.note().text, 'Shared items ($30.00)'); } },
  ],
  'unit-price-comparison': [
    { check: (r) => { eq(r.stat('Best value'), 'Big jar'); eq(r.stat('Price per 100 g'), money(0.599)); const t = r.table(); eq(t.rows.map((x) => x[0]).join(), 'Big jar,Twin pack,Small jar,Imported'); eq(t.rows[1][4], `+${sig(((6.5 / 800) / (5.99 / 1000) - 1) * 100, 3)}%`); } },
    { opts: { items: 'A, 1, 1 l\nB, 1, 1 kg' }, error: /like with like/ },
    { opts: { items: 'A, 1, 3 bushels' }, error: /unknown unit/ },
  ],
  'vat-gst-sales-tax': [
    { check: (r) => { eq(r.stat('Tax'), '$180.00'); eq(r.stat('Gross (with tax)'), '$1,180.00'); } },
    { opts: { mode: 'remove', amt: 1180, split: true }, check: (r) => { eq(r.stat('Net (before tax)'), '$1,000.00'); eq(r.table().rows[0].join('|'), 'CGST (9%)|$90.00'); } },
  ],
  'fuel-cost-calculator': [
    { check: (r) => { eq(r.stat('Trip cost'), money(((350 * 7) / 100) * 1.85, 'EUR')); eq(r.stat('Fuel needed'), '24.5 L'); } },
    { opts: { round: true, people: 2, du: 'mi', eu: 'mpg', eff: 30, pu: 'gal', price: 3.5, cur: 'USD' }, check: (r) => { const km = 700 * 1.609344, l = (km * (235.2145833 / 30)) / 100, cost = (l / 3.785411784) * 3.5; eq(r.stat('Trip cost'), money(cost)); eq(r.stat('Each person'), money(cost / 2)); } },
  ],
  'electricity-cost-calculator': { check: (r) => { const day = 3.6 + 0.4 + 0.52 + 4.5; eq(r.stat('Per day'), money(day * 0.17)); eq(r.stat('Per month'), money(day * 0.17 * 30.4375)); eq(r.stat('Energy per day'), `${sig(day, 4)} kWh`); eq(r.table().rows[3][4], `${((4.5 / day) * 100).toLocaleString('en-US', { maximumFractionDigits: 1 })}%`); } },
  'bmi-calculator': [
    { check: (r) => { eq(r.stat('BMI'), (72 / 1.75 ** 2).toFixed(1)); eq(r.stat('Category'), 'Healthy weight'); eq(rows(r.table())['Healthy weight for your height'], `${sig(18.5 * 1.75 ** 2, 4)} kg – ${sig(24.9 * 1.75 ** 2, 4)} kg`); } },
    { opts: { units: 'imperial', ft: 5, in: 9, lb: 200 }, check: (r) => { const m = 69 * 0.0254, kg = 200 * 0.45359237; eq(r.stat('BMI'), (kg / m ** 2).toFixed(1)); eq(r.stat('Category'), 'Overweight'); has(r.table().rows[1][1], 'lb'); } },
  ],
  'calorie-calculator-tdee': [
    { check: (r) => { const bmr = 10 * 72 + 6.25 * 175 - 150 + 5; eq(r.stat('BMR'), `${Math.round(bmr).toLocaleString('en-US')} kcal`); eq(r.stat('Maintenance (TDEE)'), `${Math.round(bmr * 1.55).toLocaleString('en-US')} kcal`); } },
    { opts: { sex: 'f' }, check: (r) => eq(r.stat('BMR'), `${Math.round(10 * 72 + 6.25 * 175 - 150 - 161).toLocaleString('en-US')} kcal`) },
    { opts: { formula: 'katch', bf: 20 }, check: (r) => eq(r.stat('BMR'), `${Math.round(370 + 21.6 * 72 * 0.8).toLocaleString('en-US')} kcal`) },
  ],
  'running-pace-calculator': [
    { check: (r) => { eq(r.stat('Finish time'), '0:50:00'); const st = r.of('stats')[0].items; eq(st.Speed, '12 km/h'); eq(r.table(0).rows[1][1], hms(3000 * 0.5 ** 1.06)); eq(r.table(1).rows.length, 10); } },
    { opts: { mode: 'time', dist: 21.0975, pace: '5:00' }, check: (r) => eq(r.stat('Finish time'), hms(21.0975 * 300)) },
    { opts: { mode: 'pace', time: 'abc' }, error: /like 0:50:00/ },
  ],

  // ---------- dates & time ----------
  'unix-timestamp': [
    { check: (r) => { eq(r.stat('Milliseconds'), '1700000000000'); eq(rows(r.table())['ISO 8601 (UTC)'], '2023-11-14T22:13:20.000Z'); match(r.node().text, /\d{10}$/); } },
    { opts: { ts: '1700000000123', unit: 'auto' }, check: (r) => eq(r.stat('Seconds'), '1700000000') },
    { opts: { mode: 'date', d: '2024-03-01', t: '12:00', tz: 'UTC' }, check: (r) => eq(r.stat('Seconds'), String(Date.UTC(2024, 2, 1, 12) / 1000)) },
    { opts: { tz: 'Asia/Kolkata' }, check: (r) => { eq(r.stat('Seconds'), String(Date.UTC(2024, 2, 1, 6, 30) / 1000)); eq(rows(r.table()).Offset, 'UTC+05:30'); } },
    { opts: { mode: 'ts', ts: 'soon' }, error: /like 1700000000/ },
  ],
  'time-calculator': [
    { sample: true, check: (r) => { eq(r.stat('Total'), '5:36:00'); eq(r.stat('Hours'), '5.6'); eq(r.table(0).rows.length, 4); } },
    { text: '1:30 + 0:45', opts: { colon: 'ms' }, check: (r) => eq(r.stat('Total'), '0:02:15') },
    { text: '-1:00 + 3h', opts: { colon: 'hm' }, check: (r) => eq(r.stat('Total'), '2:00:00') },
    { text: '90 + 1.5h / 3', opts: { plain: '60' }, check: (r) => eq(r.stat('Total'), '2:00:00') },
    { text: 'soon', error: /Couldn’t read/ },
  ],
  'date-difference': [
    { opts: { a: '2024-01-15', b: '2025-03-20', at: '00:00', bt: '00:00' }, check: (r) => { eq(r.stat('Difference'), '1 year, 2 months, 5 days'); eq(r.stat('Total days'), '430'); eq(r.stat('Weeks'), '61 weeks 3 days'); } },
    { opts: { incl: true }, check: (r) => eq(r.stat('Total days'), '431') },
    { opts: { incl: false, a: '2025-03-20', b: '2024-01-15' }, check: (r) => { eq(r.note().text, 'The end is before the start, so the dates were swapped'); eq(r.stat('Total days'), '430'); } },
    { opts: { a: '2025-01-01', b: '2025-01-01', at: '08:00', bt: '17:30' }, check: (r) => eq(rows(r.table()).Hours, '9.5') },
  ],
  'time-zone-converter': [
    { opts: { d: '2025-03-09', t: '09:00', from: 'America/New_York', to: 'Europe/London', more: 'Asia/Kolkata' }, check: (r) => { eq(r.stat('London, Dublin, Lisbon'), '13:00'); eq(r.stat('Difference'), '+4 h'); eq(r.table().rows[2].slice(1).join('|'), 'Sun 9 Mar, 18:30|UTC+05:30'); eq(r.text(), '2025-03-09T13:00:00.000Z'); } },
    { opts: { d: '2025-01-15' }, check: (r) => eq(r.stat('Difference'), '+5 h') },
    { opts: { d: '2025-03-09', t: '02:30' }, check: (r) => has(r.note().text, 'doesn’t exist') },
    { opts: { t: '09:00', more: 'Mars/Olympus' }, error: /Unknown time zone/ },
  ],
  'world-clock': { widget: async ({ page }) => {
    await page.evaluate(() => localStorage.removeItem('idp.worldclock')); await page.reload(); await page.waitForSelector('#wc-list .wc-row');
    eq(await page.$$eval('#wc-list .wc-row', (e) => e.length), 5);
    const tokyo = await page.textContent('#wc-list .wc-row[data-zone="Asia/Tokyo"]'); has(tokyo, 'UTC+09:00'); match(tokyo, /\d\d:\d\d:\d\d/);
    const t1 = await page.textContent('[data-zone="Asia/Tokyo"] .wc-time'); await page.waitForTimeout(1200); ok(t1 !== (await page.textContent('[data-zone="Asia/Tokyo"] .wc-time')), 'clock ticks');
    await page.selectOption('#wc-add', 'Asia/Dubai'); await page.click('#wc-add-btn'); eq(await page.$$eval('#wc-list .wc-row', (e) => e.length), 6);
    await page.click('[data-zone="Europe/London"] .icon-btn'); eq(await page.$$eval('#wc-list .wc-row', (e) => e.length), 5);
    await page.reload(); await page.waitForSelector('#wc-list .wc-row'); ok(await page.$('[data-zone="Asia/Dubai"]'), 'saved list'); ok(!(await page.$('[data-zone="Europe/London"]')), 'removal saved');
    return 'live clocks, add/remove, saved';
  } },
  'week-number': [
    { opts: { d: '2025-01-01' }, check: (r) => { eq(r.stat('ISO week'), '1'); eq(r.stat('ISO week date'), '2025-W01-3'); eq(r.stat('Day of year'), '1 of 365'); } },
    { opts: { d: '2024-12-30' }, check: (r) => { eq(r.stat('ISO week date'), '2025-W01-1'); eq(rows(r.table())['ISO weeks in 2025'], '52'); } },
    { opts: { mode: 'week', y: 2026, w: 53 }, check: (r) => { eq(r.stat('Monday'), '2026-12-28'); eq(r.stat('Sunday'), '2027-01-03'); } },
    { opts: { y: 2025, w: 53 }, error: /2025 has no week 53/ },
  ],
  'iso-8601-formatter': [
    { sample: true, check: (r) => { eq(r.stat('ISO 8601'), '2025-03-09T19:30:00Z'); const t = rows(r.table()); eq(t['Week date'], '2025-W10-7'); eq(t['Ordinal date'], '2025-068'); eq(t['Basic format'], '20250309T193000Z'); } },
    { opts: { tz: 'Asia/Kolkata' }, check: (r) => eq(rows(r.table())['Local time with offset (India (Mumbai, Delhi))'], '2025-03-10T01:00:00+05:30') },
    { opts: { tz: 'America/New_York' }, check: (r) => eq(rows(r.table())['Local time with offset (New York, Toronto)'], '2025-03-09T15:30:00-04:00') },
    { text: 'P1Y2M10DT2H30M', check: (r) => eq(r.stat('Duration'), '1 year, 2 months, 10 days, 2 hours, 30 minutes') },
    { text: 'PT90M', check: (r) => eq(rows(r.table())['Seconds (days, hours, minutes and seconds only)'], '5,400') },
    { text: '2025-W10-7', check: (r) => eq(rows(r.table()).Date, '2025-03-09') },
    { text: 'P', error: /valid ISO 8601 duration/ },
  ],
  'relative-time': [
    { opts: { d: '2025-01-10', t: '12:00', ref: true, rd: '2025-01-13' }, check: (r) => { eq(r.stat('Relative'), '3 days ago'); eq(r.table(0).rows[1][1], new Intl.RelativeTimeFormat('es', { numeric: 'auto' }).format(-3, 'day')); } },
    { opts: { d: '2025-03-14' }, check: (r) => { eq(r.stat('Relative'), 'in 2 months'); eq(rows(r.table(1)).Direction, 'In the future'); } },
    { opts: { d: '2025-01-12' }, check: (r) => eq(r.stat('Relative'), 'yesterday') },
  ],
  countdown: { widget: async ({ page }) => {
    const target = await page.evaluate(() => { const d = new Date(Date.now() + (2 * 86400 + 3 * 3600 + 30 * 60) * 1000); const p = (n) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`; });
    await page.fill('#cd-when', target); await page.fill('#cd-title', 'Launch');
    await page.waitForTimeout(400);
    eq(await page.textContent('#cd-d'), '2'); eq(await page.textContent('#cd-h'), '3'); ok(['29', '30'].includes(await page.textContent('#cd-m')), 'minutes');
    eq(await page.textContent('#cd-head'), 'Launch');
    const s1 = await page.textContent('#cd-s'); await page.waitForTimeout(1100); ok(s1 !== (await page.textContent('#cd-s')), 'seconds tick');
    await page.reload(); await page.waitForSelector('#cd-title'); eq(await page.inputValue('#cd-title'), 'Launch');
    return 'days/hours/minutes/seconds, saved';
  } },
  'duration-calculator': [
    { check: (r) => { eq(r.stat('Duration'), '8:00'); eq(r.stat('Decimal hours'), '8'); const t = r.table(); eq(t.rows.map((x) => x[3]).join(), '8:00,7:45,7:30'); eq(r.stat('Timesheet total'), '23:15'); eq(r.stat('Total hours'), '23.25'); } },
    { opts: { rate: 20 }, check: (r) => { eq(r.stat('Pay'), '160'); eq(r.stat('Timesheet pay'), '465'); } },
    { opts: { a: '22:00', b: '06:00', brk: 0, sheet: '' }, check: (r) => { eq(r.stat('Duration'), '8:00'); has(r.note().text, 'through midnight'); } },
    { opts: { sheet: 'Mon nine to five' }, error: /Timesheet line 1/ },
  ],
  'working-days-calculator': [
    { opts: { a: '2025-12-01', b: '2025-12-31', we: '06' }, check: (r) => { eq(r.stat('Working days'), '23'); eq(r.stat('Weekend days'), '8'); eq(r.stat('Calendar days'), '31'); } },
    { opts: { hol: '2025-12-25\n2025-12-26' }, check: (r) => { eq(r.stat('Working days'), '21'); eq(r.stat('Holidays skipped'), '2'); } },
    { opts: { we: '56' }, check: (r) => eq(r.stat('Weekend days'), '8') },
    { opts: { mode: 'add', a: '2025-12-24', n: 3, we: '06' }, check: (r) => { eq(r.stat('Date'), '2025-12-31'); eq(r.stat('Weekday'), 'Wednesday'); } },
  ],
  'add-subtract-days': [
    { opts: { d: '2025-01-31', m: 1, days: 0 }, check: (r) => eq(r.stat('Result'), '2025-02-28') },
    { opts: { d: '2025-03-01', m: 0, days: 1, op: 'sub' }, check: (r) => { eq(r.stat('Result'), '2025-02-28'); eq(r.stat('Weekday'), 'Friday'); } },
    { opts: { d: '2025-12-19', op: 'add', biz: true }, check: (r) => eq(r.stat('Result'), '2025-12-22') },
    { opts: { d: '2024-02-29', y: 1, biz: false, days: 0 }, check: (r) => eq(r.stat('Result'), '2025-02-28') },
  ],
  stopwatch: { widget: async ({ page }) => {
    eq(await sw(page), '00:00.00');
    await page.click('#sw-start'); await page.waitForTimeout(350); await page.click('#sw-lap'); await page.waitForTimeout(250); await page.click('#sw-lap'); await page.waitForTimeout(100); await page.click('#sw-start');
    const t = await sw(page); const secs = Number(t.slice(3)); ok(secs >= 0.65 && secs < 1.5, `elapsed ${t}`);
    eq(await page.$$eval('#sw-laps tbody tr', (e) => e.length), 2);
    await page.waitForTimeout(300); eq(await sw(page), t, 'stopped');
    await page.keyboard.press('Space'); await page.waitForTimeout(200); await page.keyboard.press('Space'); ok(Number((await sw(page)).slice(3)) > secs, 'space resumes');
    await page.click('#sw-lap'); eq(await sw(page), '00:00.00'); eq(await page.$$eval('#sw-laps tbody tr', (e) => e.length), 0);
    return 'start/stop, laps, keyboard, reset';
  } },
  'countdown-timer': { widget: async ({ page }) => {
    eq(await page.textContent('#ct-disp'), '05:00');
    await page.fill('#ct-m', '0'); await page.fill('#ct-s', '2'); eq(await page.textContent('#ct-disp'), '00:02');
    await page.click('#ct-start'); await page.waitForFunction(() => document.querySelector('#ct-status').textContent === 'Time’s up!', null, { timeout: 5000 });
    eq(await page.textContent('#ct-disp'), '00:00');
    await page.fill('#ct-s', '5'); await page.click('#ct-reset'); await page.click('#ct-start'); await page.waitForTimeout(1200); await page.click('#ct-start');
    const paused = await page.textContent('#ct-disp'); eq(await page.textContent('#ct-status'), 'Paused'); await page.waitForTimeout(1100); eq(await page.textContent('#ct-disp'), paused);
    ok(['00:04', '00:03'].includes(paused), `paused at ${paused}`);
    return 'countdown, chime state, pause';
  } },
  'pomodoro-timer': { widget: async ({ page }) => {
    await page.evaluate(() => localStorage.removeItem('idp.pomodoro')); await page.reload(); await page.waitForSelector('#pm-disp');
    eq(await page.textContent('#pm-disp'), '25:00'); eq(await page.textContent('#pm-phase'), 'Focus');
    await page.fill('#pm-work', '0.01'); await page.dispatchEvent('#pm-work', 'change'); eq(await page.textContent('#pm-disp'), '00:03', 'shortest focus is 0.05 min');
    await page.click('#pm-start'); await page.waitForFunction(() => document.querySelector('#pm-phase').textContent === 'Short break', null, { timeout: 5000 });
    eq(await page.textContent('#pm-count'), '1 focus session done'); eq(await page.textContent('#pm-start'), 'Pause', 'auto-started the break');
    await page.click('#pm-skip'); eq(await page.textContent('#pm-phase'), 'Focus');
    await page.click('#pm-reset'); eq(await page.textContent('#pm-count'), '0 focus sessions done');
    return 'focus → break, auto-start, skip, reset';
  } },
  'age-calculator': [
    { opts: { dob: '1990-07-14', at: '2025-03-01' }, check: (r) => { eq(r.stat('Age'), '34 years'); eq(r.stat('Exactly'), '34 years, 7 months, 15 days'); eq(r.stat('Next birthday'), `in ${Math.round((Date.UTC(2025, 6, 14) - Date.UTC(2025, 2, 1)) / 864e5)} days`); eq(rows(r.table())['Born on a'], 'Saturday'); } },
    { opts: { dob: '2000-02-29', at: '2025-02-28' }, check: (r) => { eq(r.stat('Age'), '24 years'); eq(r.stat('Next birthday'), 'in 1 day'); } },
    { opts: { dob: '2000-02-29', at: '2024-02-29' }, check: (r) => { eq(r.stat('Age'), '24 years'); eq(r.stat('Next birthday'), 'Today! 🎉'); } },
    { opts: { dob: '2030-01-01', at: '2025-01-01' }, error: /before the birth date/ },
  ],

  // ---------- codes ----------
  'qr-code-generator': [
    { check: (r) => { const im = r.image(); eq(im.type, 'image/png'); eq(readQR(im.b64), 'https://example.com'); eq(r.stat('Version'), '2 (25×25)'); eq(r.file().name, 'qr-code.svg'); has(r.file().bytes.toString(), 'viewBox="0 0 33 33"'); } },
    { opts: { text: 'Grüße 👋 — offline QR', ecc: 'H', fg: '#1d3557' }, check: (r) => eq(readQR(r.image().b64), 'Grüße 👋 — offline QR') },
    { opts: { fg: '#ffffff', bg: '#000000' }, check: (r) => has(r.note().text, 'inverted') },
    { opts: { fg: '#000000', bg: '#ffffff', margin: 0 }, check: (r) => has(r.note().text, 'quiet zone') },
    { opts: { margin: 4, ecc: 'H', text: 'x'.repeat(3000) }, error: /too much text/ },
  ],
  'wi-fi-qr-code': [
    { opts: { ssid: 'Café;Net', pass: 'p@ss:word,1' }, check: (r) => { const s = 'WIFI:T:WPA;S:Café\\;Net;P:p@ss\\:word\\,1;;'; eq(r.text(), s); eq(readQR(r.image().b64), s); } },
    { opts: { sec: 'nopass', hidden: true }, check: (r) => eq(r.text(), 'WIFI:T:nopass;S:Café\\;Net;H:true;;') },
    { opts: { sec: 'WPA', pass: 'short' }, error: /8 to 63/ },
  ],
  'contact-qr-code-vcard': [
    { check: (r) => { const v = readQR(r.image().b64); has(v, 'BEGIN:VCARD'); has(v, 'FN:Ana Ruiz'); has(v, 'TEL;TYPE=CELL:+34 600 123 456'); has(v, 'ORG:Acme Studio'); eq(r.file(1).name, 'Ana-Ruiz.vcf'); eq(r.file(1).bytes.toString(), v); } },
    { opts: { org: 'Smith, Jones; Co' }, check: (r) => has(readQR(r.image().b64), 'ORG:Smith\\, Jones\\; Co') },
    { opts: { email: 'not-an-email' }, error: /email address/ },
  ],
  'qr-code-scanner': { widget: async ({ page, fx }) => {
    const scan = async (f) => { await page.setInputFiles('#qr-file', f); await page.waitForFunction(() => !/Reading/.test(document.querySelector('#qr-result').textContent) && document.querySelector('#qr-result').textContent.length > 5, null, { timeout: 15000 }); return page.textContent('#qr-result'); };
    let t = await scan(fx.qr); has(t, 'https://example.org/offline?x=1'); has(t, 'Link'); has(t, 'example.org');
    t = await scan(fx.qrWifi); has(t, 'Wi-Fi network'); has(t, 'Guest;Net'); has(t, 'hunter22');
    t = await scan(fx.qrPhoto); has(t, 'Found a QR code'); eq(await page.$eval('#qr-result textarea', (e) => e.value), 'PHOTO-QR-42');
    t = await scan(fx.noQr); has(t, 'No QR code found');
    ok(!(await page.$('#qr-cam[hidden]')), 'camera button offered where the camera API exists');
    return 'link, Wi-Fi, code in a big photo, no code';
  } },
  'barcode-generator': [
    { check: (r) => { has(r.node().html, '<svg'); const b = bars(r.image().b64, 4); eq(b.length, 11 * ('Hello-123'.length + 3) + 2, 'Code 128 width in modules'); eq(b.slice(0, 11), '11010010000', 'start code B'); eq(b.slice(-13), '1100011101011', 'stop pattern'); } },
    { opts: { format: 'CODE39', value: 'ABC-123' }, check: (r) => { const b = bars(r.image().b64, 4); eq(b.slice(0, 16), '1000101110111010', 'Code 39 start character * (3:1 wide bars)'); eq(b.slice(-15), '100010111011101', 'Code 39 stop character *'); } },
    { opts: { format: 'EAN13', value: 'abc' }, error: /can’t be encoded as EAN-13/ },
    { opts: { format: 'CODE128', value: 'x', fg: '#dddddd' }, check: (r) => has(r.note().text, 'dark bars') },
  ],
  'ean-13-barcode': [
    { check: (r) => { eq(r.stat('Full number'), '5901234123457'); eq(r.stat('Check digit'), '7'); eq(bars(r.image().b64, 4), ean13Bits('5901234123457')); } },
    { opts: { value: '4006381333931' }, check: (r) => { eq(r.of('note').length, 0); eq(bars(r.image().b64, 4), ean13Bits('4006381333931')); } },
    { opts: { value: '4006381333930' }, check: (r) => { has(r.note().text, 'should be 1, not 0'); eq(r.stat('Full number'), '4006381333931'); } },
    { opts: { value: '12345' }, error: /12 or 13 digits/ },
  ],
  'upc-a-barcode': [
    { check: (r) => { eq(r.stat('Full number'), '036000291452'); eq(bars(r.image().b64, 4), ean13Bits('0036000291452')); } },
    { opts: { value: '012345678905' }, check: (r) => { eq(r.stat('Check digit'), '5'); eq(bars(r.image().b64, 4), ean13Bits('0012345678905')); } },
  ],

  // ---------- random ----------
  'random-number-generator': [
    { opts: { seed: '42' }, check: async (r, api) => {
      const v = r.text().split(', ').map(Number); eq(v.length, 5); ok(v.every((x) => Number.isInteger(x) && x >= 1 && x <= 100), `range ${v}`); eq(new Set(v).size, 5);
      const again = await api.run(); eq(again.text(), r.text(), 'same seed, same numbers'); } },
    { opts: { seed: '', count: 100, min: 1, max: 100, sort: true }, check: (r) => { const v = r.text().split('\n').map(Number); eq(v.join(), Array.from({ length: 100 }, (_, i) => i + 1).join(), 'all 100 unique, sorted'); } },
    { opts: { count: 3, min: 0, max: 1, dp: 2, unique: false, sort: false }, check: (r) => { const v = r.text().split(', '); ok(v.every((x) => /^[01]\.\d\d$/.test(x) && +x <= 1), String(v)); } },
    { opts: { count: 50, dp: 0, min: 1, max: 10, unique: true }, error: /only 10 different/ },
  ],
  'random-color-generator': [
    { opts: { seed: '7' }, check: (r) => { const hx = r.textBy('HEX').split('\n'); eq(hx.length, 8); ok(hx.every((c) => /^#[0-9A-F]{6}$/.test(c)), String(hx)); has(r.textBy('CSS variables'), `--color-1: ${hx[0].toLowerCase()};`); } },
    { opts: { kind: 'pastel', count: 20 }, check: (r) => { for (const row of r.table().rows) { const l = +/(\d+)%\)$/.exec(row[2])[1]; ok(l >= 76 && l <= 91, `pastel lightness ${row[2]}`); } } },
    { opts: { kind: 'grey' }, check: (r) => { for (const row of r.table().rows) { const [a, b, c] = row[1].match(/\d+/g); ok(a === b && b === c, `grey ${row[1]}`); } } },
  ],
  'random-name-generator': [
    { opts: { seed: '1', origin: 'english' }, check: (r) => { const n = r.text().split('\n'); eq(n.length, 10); ok(n.every((x) => /^[A-Z][a-z]+ [A-Z][a-z]+$/.test(x)), String(n)); } },
    { opts: { fmt: 'email', origin: 'spanish' }, check: (r) => ok(r.text().split('\n').every((x) => /^[a-z]+\.[a-z]+@example\.com$/.test(x)), r.text()) },
    { opts: { fmt: 'lastfirst', origin: 'mix', count: 50 }, check: (r) => { const n = r.text().split('\n'); eq(n.length, 50); ok(n.every((x) => /^\S.*, \S+$/u.test(x)), 'Last, First'); } },
  ],
  'random-picker': [
    { sample: true, opts: { n: 3, seed: '3' }, check: (r) => { const w = r.table().rows.map((x) => x[1]); eq(w.length, 3); eq(new Set(w).size, 3); ok(w.every((x) => 'Ana Ben Chen Dana Eli Fay Gus Hana'.split(' ').includes(x)), String(w)); } },
    { opts: { mode: 'teams', teams: 3 }, check: (r) => { const t = r.table().rows; eq(t.map((x) => x[2]).join(), '3,3,2'); eq(t.flatMap((x) => x[1].split(', ')).sort().join(), 'Ana,Ben,Chen,Dana,Eli,Fay,Gus,Hana'); } },
    { opts: { mode: 'shuffle' }, check: (r) => eq(r.text().split('\n').sort().join(), 'Ana,Ben,Chen,Dana,Eli,Fay,Gus,Hana') },
    { text: 'A\nA\nB', opts: { mode: 'pick', n: 2, dedupe: true }, check: (r) => eq(r.table().rows.map((x) => x[1]).sort().join(), 'A,B') },
    { opts: { n: 3 }, error: /only 2 entries/ },
  ],
  'dice-roller-and-coin-flip': [
    { opts: { seed: '5' }, check: (r) => { const t = r.table().rows[0]; const d = t[1].split(', ').map(Number); eq(d.length, 2); ok(d.every((x) => x >= 1 && x <= 6)); eq(Number(t[4]), d[0] + d[1]); eq(r.stat('Total'), t[4]); } },
    { opts: { dice: '4d6kh3+2, d%' }, check: (r) => { const [a, b] = r.table().rows; const d = a[1].split(', ').map(Number); const kept = [...d].sort((x, y) => y - x).slice(0, 3); eq(a[2], [...d].sort((x, y) => y - x).slice(0, 3).join(', ')); eq(Number(a[4]), kept.reduce((s, x) => s + x, 0) + 2); ok(+b[4] >= 1 && +b[4] <= 100); eq(r.stat('Grand total'), String(+a[4] + +b[4])); } },
    { opts: { mode: 'coin', coins: 100 }, check: (r) => eq(Number(r.stat('Heads')) + Number(r.stat('Tails')), 100) },
    { opts: { mode: 'dice', dice: '2x6' }, error: /isn’t dice notation/ },
  ],
  'number-base-converter': [
    { check: (r) => { eq(r.stat('Hex'), '0xFF'); const t = rows(r.table()); eq(t['Binary (2)'], '1111 1111'); eq(t['Base 36'], '73'); eq(t['32-bit two’s complement'], '0000 0000 0000 0000 0000 0000 1111 1111'); } },
    { opts: { v: '0b1010' }, check: (r) => { eq(r.stat('Decimal'), '10'); eq(r.note().text, 'Read as base 2'); } },
    { opts: { v: '-1', bits: '16' }, check: (r) => eq(rows(r.table())['16-bit two’s complement'], '1111 1111 1111 1111') },
    { opts: { v: 'zz', from: 'custom', fromb: 36 }, check: (r) => eq(r.stat('Decimal'), '1295') },
    { opts: { v: 'ffffffffffffffffffff', from: '16' }, check: (r) => eq(r.stat('Decimal'), (2n ** 80n - 1n).toString()) },
    { opts: { v: 'fg' }, error: /isn’t a digit in base 16/ },
  ],
  'roman-numeral-converter': [
    { check: (r) => { eq(r.stat('Roman'), 'MMXXV'); eq(r.table().rows.map((x) => x.join('=')).join(' '), '2000=MM 20=XX 5=V'); } },
    { opts: { v: 'mcmxciv' }, check: (r) => eq(r.stat('Number'), '1,994') },
    { opts: { v: '4000' }, check: (r) => eq(r.stat('Roman'), 'I\u0305V\u0305') },
    { opts: { v: 'IIII' }, error: /4 is written IV/ },
    { opts: { v: '0' }, error: /1 to 3,999,999/ },
  ],
  'number-to-words': [
    { check: (r) => eq(r.text(), 'One million two hundred thirty-four thousand five hundred sixty-seven point eight nine') },
    { opts: { sys: 'indian' }, check: (r) => eq(r.text(), 'Twelve lakh thirty-four thousand five hundred sixty-seven point eight nine') },
    { opts: { v: '101', sys: 'intl', and: true }, check: (r) => { eq(r.text(), 'One hundred and one'); eq(r.textBy('Ordinal'), 'One hundred and first'); } },
    { opts: { v: '2000005', and: true }, check: (r) => eq(r.text(), 'Two million and five') },
    { opts: { v: '21', and: false, case: 'title' }, check: (r) => { eq(r.text(), 'Twenty-One'); eq(r.textBy('Ordinal'), 'Twenty-First'); } },
    { opts: { v: '12', case: 'lower' }, check: (r) => eq(r.textBy('Ordinal'), 'twelfth') },
    { opts: { v: '-40' }, check: (r) => eq(r.text(), 'minus forty') },
    { opts: { v: '10000000', sys: 'indian' }, check: (r) => eq(r.text(), 'one crore') },
    { opts: { v: '12abc' }, error: /like 1234.56/ },
  ],
  'amount-in-words-cheque-writer': [
    { check: (r) => { const t = rows(r.table()); eq(t['Cheque (US style)'], 'One Thousand Two Hundred Fifty and 75/100 dollars'); eq(t['In words'], 'One Thousand Two Hundred Fifty Dollars and Seventy-Five Cents'); eq(r.stat('Amount'), '$1,250.75'); } },
    { opts: { v: '150000.50', cur: 'INR' }, check: (r) => { eq(rows(r.table())['Indian bank style'], 'Rupees One Lakh Fifty Thousand and Paise Fifty Only'); eq(r.stat('Amount'), '₹1,50,000.50'); } },
    { opts: { v: '1.01', cur: 'GBP', case: 'sentence' }, check: (r) => eq(rows(r.table())['In words'], 'One pound and one penny') },
    { opts: { v: '500.5', cur: 'JPY' }, error: /no minor unit/ },
    { opts: { v: '-5', cur: 'USD' }, error: /can’t be negative/ },
  ],
};
