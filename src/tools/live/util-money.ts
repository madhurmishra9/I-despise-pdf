// Calculators & utilities: money, everyday costs and health.
import { h } from '../../lib/dom';
import { I } from '../icons';
import type { Block, LiveTool } from '../types';
import { appMode, chartSVG } from './data';
import { fNum, fSel, fSeg, fText, fChk, fArea, fail, formTool, need, note, out, stats, table } from './kit';
import { sig } from './util-calc';

const F = (d: Parameters<typeof formTool>[1]) => formTool('util', d);

export const CURRENCIES: [string, string][] = [['USD', 'US dollar ($)'], ['EUR', 'Euro (€)'], ['GBP', 'British pound (£)'], ['INR', 'Indian rupee (₹)'], ['JPY', 'Japanese yen (¥)'], ['CNY', 'Chinese yuan (¥)'], ['AUD', 'Australian dollar'], ['CAD', 'Canadian dollar'], ['CHF', 'Swiss franc'], ['SGD', 'Singapore dollar'], ['AED', 'UAE dirham'], ['SAR', 'Saudi riyal'], ['BRL', 'Brazilian real'], ['MXN', 'Mexican peso'], ['ZAR', 'South African rand'], ['NGN', 'Nigerian naira'], ['KRW', 'South Korean won'], ['SEK', 'Swedish krona'], ['NZD', 'New Zealand dollar'], ['none', 'No currency symbol']];
export const curField = (def = 'USD') => fSel('cur', 'Currency', CURRENCIES, def);
export function money(v: number, cur = 'USD', dp?: number) {
  if (!Number.isFinite(v)) return '—';
  if (cur === 'none') return v.toLocaleString('en-US', { minimumFractionDigits: dp ?? 2, maximumFractionDigits: dp ?? 2 });
  const locale = cur === 'INR' ? 'en-IN' : 'en-US';
  return new Intl.NumberFormat(locale, { style: 'currency', currency: cur, ...(dp !== undefined ? { minimumFractionDigits: dp, maximumFractionDigits: dp } : {}) }).format(v);
}
const pctS = (v: number, d = 2) => `${(v * 100).toLocaleString('en-US', { maximumFractionDigits: d })}%`;

/** A line chart block that follows the app's theme; for money over time. */
export function lineChart(labels: string[], series: { name: string; values: number[] }[], label: string, kind = 'line'): Block {
  const svg = chartSVG(kind, labels, series, { mode: appMode(), zero: true, w: document.documentElement.clientWidth - 72, yLabel: series.length === 1 ? series[0].name : '' });
  const el = h('div', { class: 'chart-wrap' }); el.append(new DOMParser().parseFromString(svg, 'image/svg+xml').documentElement);
  return { t: 'node', el, label };
}
const yearsLabels = (n: number) => Array.from({ length: n }, (_, i) => `Yr ${i + 1}`);

// ---------- loans ----------
export function payment(P: number, annualRate: number, n: number) { const r = annualRate / 12; return r === 0 ? P / n : (P * r) / (1 - (1 + r) ** -n); }
export function amortize(P: number, annualRate: number, n: number, extra = 0) {
  const r = annualRate / 12; const pay = payment(P, annualRate, n); const rows: { m: number; pay: number; int: number; prin: number; bal: number }[] = [];
  let bal = P;
  for (let m = 1; m <= n && bal > 0.005; m++) {
    const int = bal * r; let prin = pay + extra - int; if (prin > bal) prin = bal;
    bal -= prin; rows.push({ m, pay: prin + int, int, prin, bal: Math.max(0, bal) });
  }
  return { pay, rows, interest: rows.reduce((a, x) => a + x.int, 0) };
}
const termField = [fNum('years', 'Term (years)', 5, { min: 0, step: 0.5 }), fNum('months', 'Plus months', 0, { min: 0, max: 11 })];
const termMonths = (o: any) => { const n = Math.round((Number(o.years) || 0) * 12 + (Number(o.months) || 0)); if (n <= 0) fail('The term must be at least one month'); if (n > 1200) fail('Up to 100 years'); return n; };

function loanBlocks(P: number, rate: number, n: number, extra: number, cur: string, headline = 'Monthly payment'): Block[] {
  if (P <= 0) fail('The loan amount must be more than zero');
  if (rate < 0) fail('The interest rate can’t be negative');
  const { pay, rows, interest } = amortize(P, rate, n, extra);
  const yearly: (string | number)[][] = []; const balances: number[] = [];
  for (let y = 0; y * 12 < rows.length; y++) {
    const ys = rows.slice(y * 12, y * 12 + 12);
    yearly.push([y + 1, money(ys.reduce((a, x) => a + x.prin, 0), cur), money(ys.reduce((a, x) => a + x.int, 0), cur), money(ys[ys.length - 1].bal, cur)]);
    balances.push(Math.round(ys[ys.length - 1].bal));
  }
  const base = extra > 0 ? amortize(P, rate, n) : null;
  return [stats([[headline, money(pay + extra, cur)], ['Total interest', money(interest, cur)], ['Total paid', money(P + interest, cur)]]),
    ...(base ? [note(`Paying ${money(extra, cur)} extra each month clears the loan in ${rows.length} months instead of ${n}, saving ${money(base.interest - interest, cur)} in interest.`, 'ok')] : []),
    table(undefined, [['Loan amount', money(P, cur)], ['Number of payments', String(rows.length)], ['Interest share of total', pctS(interest / (P + interest), 1)], ['Payoff', `${Math.floor(rows.length / 12)} years ${rows.length % 12} months`]]),
    ...(balances.length > 1 ? [lineChart(yearsLabels(balances.length), [{ name: 'Balance left', values: balances }], 'Balance at the end of each year')] : []),
    table(['Year', 'Principal', 'Interest', 'Balance'], yearly, { label: 'Yearly schedule', name: 'loan-schedule.csv' }),
    table(['Month', 'Payment', 'Principal', 'Interest', 'Balance'], rows.map((x) => [x.m, money(x.pay, cur), money(x.prin, cur), money(x.int, cur), money(x.bal, cur)]), { label: 'Monthly schedule', name: 'amortization.csv' })];
}

const loan = F({ id: 'loan-calculator', name: 'Loan Calculator', desc: 'Monthly payment, total interest and a full amortization schedule — with extra payments', icon: I.money, group: 'Loans & interest', keywords: 'loan payment amortization interest schedule car personal',
  fields: [fNum('p', 'Loan amount', 25000, { min: 0 }), fNum('rate', 'Annual interest rate', 7.5, { min: 0, step: 0.01, suffix: '%' }), ...termField, fNum('extra', 'Extra payment each month', 0, { min: 0 }), curField()],
  fn: (o) => loanBlocks(need(o, 'p', 'the loan amount'), need(o, 'rate', 'the rate') / 100, termMonths(o), Number(o.extra) || 0, o.cur) });

const emi = F({ id: 'emi-calculator', name: 'EMI Calculator', desc: 'Equated monthly instalment for home, car or personal loans, with the month-by-month split', icon: I.money, group: 'Loans & interest', keywords: 'emi equated monthly instalment loan home car india',
  fields: [fNum('p', 'Loan amount', 1000000, { min: 0 }), fNum('rate', 'Interest rate (per year)', 8.5, { min: 0, step: 0.01, suffix: '%' }), fNum('years', 'Tenure (years)', 20, { min: 0, step: 0.5 }), fNum('months', 'Plus months', 0, { min: 0, max: 11 }), curField('INR')],
  fn: (o) => loanBlocks(need(o, 'p', 'the loan amount'), need(o, 'rate', 'the rate') / 100, termMonths(o), 0, o.cur, 'EMI') });

const mortgage = F({ id: 'mortgage-calculator', name: 'Mortgage Calculator', desc: 'Monthly housing cost: principal and interest plus tax, insurance, HOA and PMI', icon: I.money, group: 'Loans & interest', keywords: 'mortgage home loan house payment pmi property tax',
  fields: [fNum('price', 'Home price', 400000, { min: 0 }), fNum('down', 'Down payment', 20, { min: 0, step: 0.5, suffix: '%' }), fNum('rate', 'Interest rate', 6.5, { min: 0, step: 0.01, suffix: '%' }), fSel('years', 'Term', [['30', '30 years'], ['25', '25 years'], ['20', '20 years'], ['15', '15 years'], ['10', '10 years']]),
    fNum('tax', 'Property tax per year', 4800, { min: 0 }), fNum('ins', 'Home insurance per year', 1500, { min: 0 }), fNum('hoa', 'HOA per month', 0, { min: 0 }), fNum('pmi', 'PMI rate if under 20% down (per year)', 0.5, { min: 0, step: 0.05, suffix: '%' }), curField()],
  fn: (o) => {
    const price = need(o, 'price', 'the price'); const downPct = need(o, 'down', 'the down payment') / 100;
    if (downPct >= 1) fail('A down payment of 100% leaves nothing to borrow');
    const P = price * (1 - downPct); const n = Number(o.years) * 12; const rate = need(o, 'rate', 'the rate') / 100;
    const pi = payment(P, rate, n); const tax = (Number(o.tax) || 0) / 12, ins = (Number(o.ins) || 0) / 12, hoa = Number(o.hoa) || 0;
    const pmi = downPct < 0.2 ? (P * ((Number(o.pmi) || 0) / 100)) / 12 : 0; const total = pi + tax + ins + hoa + pmi;
    const { interest } = amortize(P, rate, n);
    return [stats([['Monthly payment', money(total, o.cur)], ['Loan amount', money(P, o.cur)], ['Total interest', money(interest, o.cur)]]),
      table(['Part', 'Per month', 'Share'], [['Principal & interest', money(pi, o.cur), pctS(pi / total, 1)], ['Property tax', money(tax, o.cur), pctS(tax / total, 1)], ['Insurance', money(ins, o.cur), pctS(ins / total, 1)], ['HOA', money(hoa, o.cur), pctS(hoa / total, 1)], ['PMI', money(pmi, o.cur), pctS(pmi / total, 1)]], { label: 'Monthly breakdown' }),
      ...(pmi ? [note(`PMI applies because the down payment is under 20%. It usually stops once you owe less than 80% of the home’s value.`, 'warn')] : []),
      table(undefined, [['Down payment', money(price * downPct, o.cur)], ['Total of payments over the term', money(pi * n, o.cur)], ['Total cost incl. tax, insurance & HOA', money(total * n + price * downPct, o.cur)]])];
  } });

const simpleInterest = F({ id: 'simple-interest', name: 'Simple Interest', desc: 'Interest on a principal at a flat rate: I = P × R × T', icon: I.percent, group: 'Loans & interest', keywords: 'simple interest principal rate time',
  fields: [fNum('p', 'Principal', 10000, { min: 0 }), fNum('rate', 'Rate per year', 5, { min: 0, step: 0.01, suffix: '%' }), fNum('t', 'Time', 3, { min: 0, step: 0.25 }), fSeg('unit', 'Time in', [['y', 'Years'], ['m', 'Months'], ['d', 'Days']]), curField()],
  fn: (o) => {
    const P = need(o, 'p', 'the principal'), r = need(o, 'rate', 'the rate') / 100, t0 = need(o, 't', 'the time');
    const t = o.unit === 'y' ? t0 : o.unit === 'm' ? t0 / 12 : t0 / 365;
    const I0 = P * r * t;
    return [stats([['Interest', money(I0, o.cur)], ['Total', money(P + I0, o.cur)]]), out(`I = ${money(P, o.cur)} × ${sig(r * 100)}% × ${sig(t, 6)} years = ${money(I0, o.cur)}`, { rows: 1, label: 'Working' })];
  } });

const FREQ: [string, string][] = [['1', 'Yearly'], ['2', 'Half-yearly'], ['4', 'Quarterly'], ['12', 'Monthly'], ['365', 'Daily']];
export function compound(P: number, rate: number, years: number, perYear: number, monthly: number, start = false) {
  const mRate = (1 + rate / perYear) ** (perYear / 12) - 1; const months = Math.round(years * 12);
  let bal = P, paid = P; const yearEnd: { bal: number; paid: number }[] = [];
  for (let m = 1; m <= months; m++) {
    if (start) { bal += monthly; paid += monthly; }
    bal *= 1 + mRate;
    if (!start) { bal += monthly; paid += monthly; }
    if (m % 12 === 0 || m === months) yearEnd.push({ bal, paid });
  }
  return { bal, paid, yearEnd };
}
const compoundInterest = F({ id: 'compound-interest', name: 'Compound Interest', desc: 'Grow a lump sum and monthly deposits with interest on interest, year by year', icon: I.trending, group: 'Investing', keywords: 'compound interest savings investment growth deposit',
  fields: [fNum('p', 'Starting amount', 10000, { min: 0 }), fNum('add', 'Monthly deposit', 200, { min: 0 }), fNum('rate', 'Annual interest rate', 7, { min: -50, step: 0.01, suffix: '%' }), fNum('years', 'Years', 10, { min: 0, max: 100, step: 1 }), fSel('freq', 'Compounded', FREQ, '12'), fChk('start', 'Deposit at the start of each month'), curField()],
  fn: (o) => {
    const P = need(o, 'p', 'the starting amount'), add = Number(o.add) || 0, rate = need(o, 'rate', 'the rate') / 100, years = need(o, 'years', 'the years');
    if (years <= 0) fail('Use at least one year');
    const r = compound(P, rate, years, Number(o.freq), add, o.start);
    const ear = (1 + rate / Number(o.freq)) ** Number(o.freq) - 1;
    return [stats([['Final balance', money(r.bal, o.cur)], ['Total deposited', money(r.paid, o.cur)], ['Interest earned', money(r.bal - r.paid, o.cur)]]),
      note(`Effective annual rate: ${pctS(ear, 3)}`),
      lineChart(yearsLabels(r.yearEnd.length), [{ name: 'Balance', values: r.yearEnd.map((y) => Math.round(y.bal)) }, { name: 'Deposited', values: r.yearEnd.map((y) => Math.round(y.paid)) }], 'Balance vs. money put in'),
      table(['Year', 'Deposited so far', 'Interest so far', 'Balance'], r.yearEnd.map((y, i) => [i + 1, money(y.paid, o.cur), money(y.bal - y.paid, o.cur), money(y.bal, o.cur)]), { label: 'Year by year', name: 'compound-interest.csv' })];
  } });

const sip = F({ id: 'sip-calculator', name: 'SIP Calculator', desc: 'What a monthly systematic investment plan can grow to, with an optional yearly step-up', icon: I.trending, group: 'Investing', keywords: 'sip mutual fund systematic investment plan monthly returns step up india',
  fields: [fNum('m', 'Monthly investment', 5000, { min: 0 }), fNum('rate', 'Expected return per year', 12, { min: -50, step: 0.1, suffix: '%' }), fNum('years', 'Years', 10, { min: 1, max: 60 }), fNum('step', 'Increase the SIP each year by', 0, { min: 0, step: 1, suffix: '%' }), curField('INR')],
  fn: (o) => {
    const m0 = need(o, 'm', 'the monthly amount'), i = need(o, 'rate', 'the return') / 100 / 12, years = Math.round(need(o, 'years', 'the years')), step = (Number(o.step) || 0) / 100;
    if (years < 1) fail('Use at least one year');
    // Payments at the start of each month, compounded monthly (the usual SIP convention).
    let bal = 0, paid = 0, m = m0; const ys: { bal: number; paid: number; m: number }[] = [];
    for (let y = 0; y < years; y++) { for (let k = 0; k < 12; k++) { bal = (bal + m) * (1 + i); paid += m; } ys.push({ bal, paid, m }); m *= 1 + step; }
    return [stats([['Future value', money(bal, o.cur, 0)], ['Invested', money(paid, o.cur, 0)], ['Estimated returns', money(bal - paid, o.cur, 0)]]),
      lineChart(yearsLabels(ys.length), [{ name: 'Value', values: ys.map((y) => Math.round(y.bal)) }, { name: 'Invested', values: ys.map((y) => Math.round(y.paid)) }], 'Value vs. invested'),
      table(['Year', 'Monthly SIP', 'Invested', 'Value'], ys.map((y, k) => [k + 1, money(y.m, o.cur, 0), money(y.paid, o.cur, 0), money(y.bal, o.cur, 0)]), { label: 'Year by year', name: 'sip.csv' }),
      note('Returns are not guaranteed: this assumes the same return every year.')];
  } });

const cagr = F({ id: 'cagr-calculator', name: 'CAGR Calculator', desc: 'Compound annual growth rate between two values — or the end value a rate gives', icon: I.trending, group: 'Investing', keywords: 'cagr compound annual growth rate return investment',
  fields: [fNum('a', 'Beginning value', 10000, { min: 0 }), fNum('b', 'Ending value', 25000, { min: 0 }), fNum('years', 'Years', 5, { min: 0, step: 0.25 })],
  fn: (o) => {
    const a = need(o, 'a', 'the beginning value'), b = need(o, 'b', 'the ending value'), t = need(o, 'years', 'the years');
    if (a <= 0 || t <= 0) fail('The beginning value and years must be more than zero');
    if (b < 0) fail('The ending value can’t be negative');
    const g = (b / a) ** (1 / t) - 1;
    return [stats([['CAGR', pctS(g, 3)], ['Total growth', pctS(b / a - 1, 2)], ['Multiple', `${sig(b / a, 4)}×`]]),
      table(['Year', 'Value at this CAGR'], Array.from({ length: Math.min(50, Math.ceil(t)) + 1 }, (_, y) => [y, sig(a * (1 + g) ** Math.min(y, t), 8)]), { label: 'Smooth growth path' })];
  } });

const inflation = F({ id: 'inflation-calculator', name: 'Inflation Calculator', desc: 'What money will cost in the future, and what it will be worth, at a steady inflation rate', icon: I.trending, group: 'Investing', keywords: 'inflation purchasing power future value cost of living',
  fields: [fNum('amt', 'Amount', 1000, { min: 0 }), fNum('rate', 'Inflation per year', 3, { step: 0.1, suffix: '%' }), fNum('years', 'Years', 10, { min: 0, max: 200 }), curField()],
  fn: (o) => {
    const A = need(o, 'amt', 'the amount'), r = need(o, 'rate', 'the rate') / 100, t = need(o, 'years', 'the years');
    const fut = A * (1 + r) ** t; const pp = A / (1 + r) ** t;
    return [stats([['Future cost', money(fut, o.cur)], ['Buying power left', money(pp, o.cur)], ['Lost to inflation', pctS(1 - pp / A, 1)]]),
      note(`Something that costs ${money(A, o.cur)} today would cost about ${money(fut, o.cur)} in ${sig(t)} years; ${money(A, o.cur)} kept in cash would buy what ${money(pp, o.cur)} buys today.`)];
  } });

const savingsGoal = F({ id: 'savings-goal-calculator', name: 'Savings Goal Calculator', desc: 'How much to save each month to reach a goal by a date — or how long a monthly amount takes', icon: I.trending, group: 'Investing', keywords: 'savings goal monthly save target plan',
  fields: [fSeg('mode', 'Work out', [['monthly', 'Monthly saving'], ['time', 'Time needed']]), fNum('goal', 'Goal', 20000, { min: 0 }), fNum('have', 'Saved already', 2000, { min: 0 }), fNum('rate', 'Interest per year', 4, { min: 0, step: 0.1, suffix: '%' }),
    fNum('years', 'Years to reach it', 3, { min: 0, step: 0.5, showIf: (o) => o.mode === 'monthly' }), fNum('save', 'Monthly saving', 500, { min: 0, showIf: (o) => o.mode === 'time' }), curField()],
  fn: (o) => {
    const goal = need(o, 'goal', 'the goal'), pv = Number(o.have) || 0, i = (Number(o.rate) || 0) / 100 / 12;
    if (pv >= goal) return [note('You’ve already reached this goal', 'ok')];
    if (o.mode === 'monthly') {
      const n = Math.round(need(o, 'years', 'the years') * 12); if (n <= 0) fail('Give it at least a month');
      const grown = pv * (1 + i) ** n; const pmt = i === 0 ? (goal - grown) / n : ((goal - grown) * i) / ((1 + i) ** n - 1);
      return [stats([['Save each month', money(Math.max(0, pmt), o.cur)], ['Months', n], ['Interest earned', money(goal - pv - Math.max(0, pmt) * n, o.cur)]])];
    }
    const pmt = need(o, 'save', 'the monthly saving'); if (pmt <= 0 && i === 0) fail('Add a monthly saving');
    let bal = pv, n = 0; while (bal < goal && n < 1200) { bal = bal * (1 + i) + pmt; n++; }
    if (bal < goal) fail('That would take more than 100 years');
    return [stats([['Time needed', `${Math.floor(n / 12)} y ${n % 12} m`], ['Months', n], ['Total saved', money(pv + pmt * n, o.cur)]])];
  } });

const rule72 = F({ id: 'rule-of-72', name: 'Rule of 72', desc: 'How long money takes to double at a rate — or the rate that doubles it in a set time', icon: I.trending, group: 'Investing', keywords: 'rule of 72 double money years rate',
  fields: [fSeg('mode', 'I know the', [['rate', 'Rate'], ['years', 'Years']]), fNum('rate', 'Annual rate', 8, { min: 0, step: 0.1, suffix: '%', showIf: (o) => o.mode === 'rate' }), fNum('years', 'Years to double', 9, { min: 0, step: 0.5, showIf: (o) => o.mode === 'years' })],
  fn: (o) => {
    if (o.mode === 'rate') {
      const r = need(o, 'rate', 'the rate'); if (r <= 0) fail('The rate must be above zero');
      return [stats([['Rule of 72', `${sig(72 / r, 4)} years`], ['Exact', `${sig(Math.log(2) / Math.log(1 + r / 100), 4)} years`]]), table(undefined, [['Rule of 70', `${sig(70 / r, 4)} years`], ['Rule of 69.3 (continuous)', `${sig(69.3 / r, 4)} years`], ['Triple (rule of 114)', `${sig(114 / r, 4)} years`], ['Quadruple (rule of 144)', `${sig(144 / r, 4)} years`]])];
    }
    const t = need(o, 'years', 'the years'); if (t <= 0) fail('The years must be above zero');
    return [stats([['Rule of 72', `${sig(72 / t, 4)}%`], ['Exact', `${sig((2 ** (1 / t) - 1) * 100, 4)}%`]])];
  } });

// ---------- shopping ----------
const discount = F({ id: 'discount-calculator', name: 'Discount Calculator', desc: 'Sale price after one or two discounts, with tax and how much you save', icon: I.percent, group: 'Shopping & bills', keywords: 'discount sale price percent off savings coupon',
  fields: [fNum('price', 'Original price', 80, { min: 0, step: 0.01 }), fNum('d1', 'Discount', 25, { min: 0, max: 100, step: 0.5, suffix: '%' }), fNum('d2', 'Extra discount on top', 0, { min: 0, max: 100, step: 0.5, suffix: '%' }), fNum('tax', 'Sales tax', 0, { min: 0, step: 0.01, suffix: '%' }), curField()],
  fn: (o) => {
    const p = need(o, 'price', 'the price'), d1 = (Number(o.d1) || 0) / 100, d2 = (Number(o.d2) || 0) / 100, tx = (Number(o.tax) || 0) / 100;
    if (d1 > 1 || d2 > 1) fail('Discounts can’t be more than 100%');
    const sale = p * (1 - d1) * (1 - d2); const total = sale * (1 + tx); const eff = 1 - sale / p;
    return [stats([['You pay', money(total, o.cur)], ['You save', money(p - sale, o.cur)], ['Total discount', pctS(eff, 2)]]),
      table(undefined, [['Original price', money(p, o.cur)], ['After first discount', money(p * (1 - d1), o.cur)], ...(d2 ? [['After extra discount', money(sale, o.cur)] as [string, string]] : []), ...(tx ? [['Tax', money(sale * tx, o.cur)] as [string, string]] : [])]),
      ...(d1 && d2 ? [note(`${sig(d1 * 100)}% then ${sig(d2 * 100)}% is ${sig(eff * 100, 4)}% off in total — not ${sig((d1 + d2) * 100)}%.`)] : [])];
  } });

const tip = F({ id: 'tip-calculator', name: 'Tip Calculator', desc: 'The tip, total and each person’s share — with optional rounding up', icon: I.money, group: 'Shopping & bills', keywords: 'tip gratuity restaurant bill split',
  fields: [fNum('bill', 'Bill amount', 86.4, { min: 0, step: 0.01 }), fNum('pct', 'Tip', 18, { min: 0, step: 0.5, suffix: '%' }), fNum('people', 'People', 2, { min: 1, step: 1 }), fChk('pre', 'Tip on the amount before tax'), fNum('tax', 'Tax included in the bill', 0, { min: 0, step: 0.01, showIf: (o) => o.pre }), fChk('round', 'Round each share up'), curField()],
  fn: (o) => {
    const bill = need(o, 'bill', 'the bill'), pct = (Number(o.pct) || 0) / 100, n = Math.max(1, Math.round(Number(o.people) || 1));
    const base = o.pre ? bill - (Number(o.tax) || 0) : bill; let tipAmt = base * pct; let total = bill + tipAmt; let each = total / n;
    if (o.round) { each = Math.ceil(each); total = each * n; tipAmt = total - bill; }
    return [stats([['Tip', money(tipAmt, o.cur)], ['Total', money(total, o.cur)], ['Each person pays', money(each, o.cur)]]),
      table(['Tip', 'Tip amount', 'Total', 'Per person'], [10, 15, 18, 20, 22, 25].map((p) => { const t = base * (p / 100); return [`${p}%`, money(t, o.cur), money(bill + t, o.cur), money((bill + t) / n, o.cur)]; }), { label: 'Other tip amounts' })];
  } });

const splitBill = F({ id: 'split-bill-calculator', name: 'Split Bill Calculator', desc: 'Split a bill evenly, or by what each person ordered with shared tax and tip', icon: I.receipt, group: 'Shopping & bills', keywords: 'split bill share friends group restaurant itemized',
  fields: [fSeg('mode', 'Split', [['even', 'Evenly'], ['items', 'By what each ordered']]), fNum('total', 'Bill total (before tip)', 150, { min: 0, step: 0.01, showIf: (o) => o.mode === 'even' }), fNum('people', 'People', 4, { min: 1, step: 1, showIf: (o) => o.mode === 'even' }),
    fArea('items', 'One person per line: name and what they ordered', 'Ana: 24.50 + 6\nBen: 31\nChen: 18.75 + 4.25', { help: 'Add a line “Shared: 20” for things everyone split', showIf: (o) => o.mode === 'items' }),
    fNum('tax', 'Tax', 8.875, { min: 0, step: 0.001, suffix: '%' }), fNum('tip', 'Tip', 18, { min: 0, step: 0.5, suffix: '%' }), curField()],
  fn: (o) => {
    const tax = (Number(o.tax) || 0) / 100, tipP = (Number(o.tip) || 0) / 100;
    if (o.mode === 'even') {
      const t = need(o, 'total', 'the total'), n = Math.max(1, Math.round(Number(o.people) || 1)); const all = t * (1 + tax + tipP);
      const each = Math.floor((all / n) * 100) / 100; const extra = Math.round((all - each * n) * 100);
      return [stats([['Each pays', money(each, o.cur)], ['Grand total', money(all, o.cur)], ['Tax + tip', money(all - t, o.cur)]]), ...(extra > 0 ? [note(`${extra} ${extra === 1 ? 'person pays' : 'people pay'} 1 cent more so it adds up exactly.`)] : [])];
    }
    const people: { name: string; sub: number }[] = []; let shared = 0;
    for (const line of String(o.items).split('\n')) {
      const m = /^\s*([^:=]+?)\s*[:=]\s*(.+)$/.exec(line); if (!m) continue;
      const amt = (m[2].match(/\d+(?:\.\d+)?/g) ?? []).map(Number).reduce((a, b) => a + b, 0);
      if (/^shared$/i.test(m[1])) shared += amt; else people.push({ name: m[1], sub: amt });
    }
    if (!people.length) fail('Add lines like “Ana: 24.50 + 6”');
    const rows = people.map((p) => { const sub = p.sub + shared / people.length; return [p.name, money(sub, o.cur), money(sub * tax, o.cur), money(sub * tipP, o.cur), money(sub * (1 + tax + tipP), o.cur)]; });
    const sum = people.reduce((a, p) => a + p.sub, 0) + shared;
    return [stats([['Food & drinks', money(sum, o.cur)], ['Grand total', money(sum * (1 + tax + tipP), o.cur)]]), table(['Person', 'Their items', 'Tax', 'Tip', 'Pays'], rows), ...(shared ? [note(`Shared items (${money(shared, o.cur)}) are split evenly.`)] : [])];
  } });

const UNIT_BASE: Record<string, [string, number]> = { g: ['g', 1], kg: ['g', 1000], mg: ['g', 0.001], oz: ['g', 28.349523125], lb: ['g', 453.59237], ml: ['ml', 1], l: ['ml', 1000], cl: ['ml', 10], floz: ['ml', 29.5735295625], 'fl oz': ['ml', 29.5735295625], gal: ['ml', 3785.411784], qt: ['ml', 946.352946], pt: ['ml', 473.176473], ct: ['each', 1], pcs: ['each', 1], pc: ['each', 1], each: ['each', 1], x: ['each', 1], pack: ['each', 1], m: ['m', 1], cm: ['m', 0.01], ft: ['m', 0.3048], sheets: ['each', 1], rolls: ['each', 1] };
const unitPrice = F({ id: 'unit-price-comparison', name: 'Unit Price Comparison', desc: 'Which pack is the better deal? Compares price per gram, millilitre or item across sizes and units', icon: I.receipt, group: 'Shopping & bills', keywords: 'unit price comparison best deal per kg per litre grocery value',
  fields: [fArea('items', 'One product per line: name, price, size and unit', 'Small jar, 3.49, 340 g\nBig jar, 5.99, 1 kg\nTwin pack, 6.50, 2 x 400 g\nImported, 4.25, 12 oz'), curField()],
  fn: (o) => {
    const items = String(o.items).split('\n').map((l) => l.trim()).filter(Boolean).map((l, i) => {
      const parts = l.split(/\s*[,;\t]\s*/); if (parts.length < 3) fail(`Line ${i + 1}: write “name, price, size unit”`);
      const price = Number(parts[1].replace(/[^\d.]/g, '')); const size = parts.slice(2).join(' ').toLowerCase();
      const m = /^(?:(\d+(?:\.\d+)?)\s*(?:x|×)\s*)?(\d+(?:\.\d+)?)\s*([a-z ]*)$/.exec(size.trim()); if (!m || !Number.isFinite(price)) fail(`Line ${i + 1}: couldn’t read the price or size “${parts.slice(2).join(' ')}”`);
      const unit = m![3].trim() || 'each'; const base = UNIT_BASE[unit]; if (!base) fail(`Line ${i + 1}: unknown unit “${unit}”. Use g, kg, oz, lb, ml, l, fl oz, gal or ct`);
      const qty = (m![1] ? Number(m![1]) : 1) * Number(m![2]) * base[1];
      return { name: parts[0], price, qty, kind: base[0], size: parts.slice(2).join(' ') };
    });
    if (!items.length) fail('Add at least one product');
    const kinds = new Set(items.map((x) => x.kind)); if (kinds.size > 1) fail('Compare like with like: these mix weights, volumes and counts');
    const kind = items[0].kind; const per = kind === 'g' ? [100, 'per 100 g'] : kind === 'ml' ? [100, 'per 100 ml'] : kind === 'm' ? [1, 'per metre'] : [1, 'each'];
    const sorted = [...items].sort((a, b) => a.price / a.qty - b.price / b.qty); const best = sorted[0];
    return [stats([['Best value', best.name], [`Price ${per[1]}`, money((best.price / best.qty) * (per[0] as number), o.cur)]]),
      table(['Product', 'Price', 'Size', `Price ${per[1]}`, 'Compared with best'], sorted.map((x) => [x.name, money(x.price, o.cur), x.size, money((x.price / x.qty) * (per[0] as number), o.cur), x === best ? 'Best' : `+${sig(((x.price / x.qty) / (best.price / best.qty) - 1) * 100, 3)}%`]))];
  } });

const vat = F({ id: 'vat-gst-sales-tax', name: 'VAT / GST / Sales Tax', desc: 'Add tax to a net price or take it out of a gross price — with a CGST/SGST split', icon: I.receipt, group: 'Shopping & bills', keywords: 'vat gst sales tax add remove inclusive exclusive cgst sgst',
  fields: [fSeg('mode', 'The amount', [['add', 'Excludes tax'], ['remove', 'Includes tax']]), fNum('amt', 'Amount', 1000, { min: 0, step: 0.01 }), fNum('rate', 'Tax rate', 18, { min: 0, step: 0.01, suffix: '%' }), fChk('split', 'Show a CGST + SGST split (India)'), curField()],
  fn: (o) => {
    const a = need(o, 'amt', 'the amount'), r = need(o, 'rate', 'the rate') / 100;
    const net = o.mode === 'add' ? a : a / (1 + r); const tax = net * r; const gross = net + tax;
    return [stats([['Net (before tax)', money(net, o.cur)], ['Tax', money(tax, o.cur)], ['Gross (with tax)', money(gross, o.cur)]]),
      ...(o.split ? [table(undefined, [[`CGST (${sig((r * 100) / 2)}%)`, money(tax / 2, o.cur)], [`SGST (${sig((r * 100) / 2)}%)`, money(tax / 2, o.cur)]], { label: 'Split' })] : []),
      out(o.mode === 'add' ? `${money(net, o.cur)} + ${sig(r * 100)}% = ${money(gross, o.cur)}` : `${money(gross, o.cur)} ÷ ${sig(1 + r, 6)} = ${money(net, o.cur)} before tax`, { rows: 1, label: 'Working' })];
  } });

const fuel = F({ id: 'fuel-cost-calculator', name: 'Fuel Cost Calculator', desc: 'Fuel needed and trip cost from distance, economy and price — split between passengers', icon: I.gauge, group: 'Shopping & bills', keywords: 'fuel gas petrol trip cost mileage mpg road trip',
  fields: [fNum('dist', 'Distance', 350, { min: 0 }), fSeg('du', 'Distance in', [['km', 'km'], ['mi', 'miles']]), fNum('eff', 'Fuel economy', 7, { min: 0, step: 0.1 }), fSel('eu', 'Economy unit', [['l100', 'L/100 km'], ['kml', 'km/L'], ['mpg', 'mpg (US)'], ['mpguk', 'mpg (UK)']]),
    fNum('price', 'Fuel price', 1.85, { min: 0, step: 0.01 }), fSeg('pu', 'Price per', [['l', 'Litre'], ['gal', 'US gallon']]), fChk('round', 'Round trip'), fNum('people', 'Split between', 1, { min: 1, step: 1 }), curField('EUR')],
  fn: (o) => {
    let km = need(o, 'dist', 'the distance') * (o.du === 'mi' ? 1.609344 : 1); if (o.round) km *= 2;
    const e = need(o, 'eff', 'the fuel economy'); if (e <= 0) fail('Fuel economy must be more than zero');
    const l100 = o.eu === 'l100' ? e : o.eu === 'kml' ? 100 / e : o.eu === 'mpg' ? 235.2145833 / e : 282.4809363 / e;
    const litres = (km * l100) / 100; const price = need(o, 'price', 'the fuel price'); const cost = o.pu === 'l' ? litres * price : (litres / 3.785411784) * price;
    const n = Math.max(1, Math.round(Number(o.people) || 1));
    return [stats([['Trip cost', money(cost, o.cur)], ['Fuel needed', o.pu === 'l' ? `${sig(litres, 4)} L` : `${sig(litres / 3.785411784, 4)} gal`], ...(n > 1 ? [['Each person', money(cost / n, o.cur)] as [string, string]] : [])]),
      table(undefined, [['Distance', `${sig(km, 5)} km (${sig(km / 1.609344, 5)} mi)`], ['Cost per km', money(cost / km, o.cur, 3)], ['Cost per mile', money((cost / km) * 1.609344, o.cur, 3)], ['Economy', `${sig(l100, 4)} L/100 km · ${sig(235.2145833 / l100, 4)} mpg (US)`]])];
  } });

const electricity = F({ id: 'electricity-cost-calculator', name: 'Electricity Cost Calculator', desc: 'What an appliance costs to run per day, month and year — or a whole list of them', icon: I.zap, group: 'Shopping & bills', keywords: 'electricity cost kwh power appliance energy bill watts',
  fields: [fArea('items', 'One appliance per line: name, watts, hours a day', 'Fridge, 150, 24\nTV, 100, 4\nLaptop, 65, 8\nSpace heater, 1500, 3'), fNum('price', 'Price per kWh', 0.17, { min: 0, step: 0.001 }), curField()],
  fn: (o) => {
    const price = need(o, 'price', 'the price per kWh');
    const items = String(o.items).split('\n').map((l) => l.trim()).filter(Boolean).map((l, i) => {
      const p = l.split(/\s*[,;\t]\s*/); const w = Number((p[1] ?? '').replace(/w$/i, '')); const hrs = Number(p[2] ?? 24);
      if (!Number.isFinite(w) || !Number.isFinite(hrs)) fail(`Line ${i + 1}: write “name, watts, hours a day”`);
      if (hrs > 24) fail(`Line ${i + 1}: a day only has 24 hours`);
      return { name: p[0], kwh: (w * hrs) / 1000 };
    });
    if (!items.length) fail('Add at least one appliance');
    const day = items.reduce((a, x) => a + x.kwh, 0);
    return [stats([['Per day', money(day * price, o.cur)], ['Per month', money(day * price * 30.4375, o.cur)], ['Per year', money(day * price * 365.25, o.cur)], ['Energy per day', `${sig(day, 4)} kWh`]]),
      table(['Appliance', 'kWh a day', 'Per month', 'Per year', 'Share'], items.map((x) => [x.name, sig(x.kwh, 4), money(x.kwh * price * 30.4375, o.cur), money(x.kwh * price * 365.25, o.cur), pctS(x.kwh / day, 1)]))];
  } });

// ---------- health ----------
const BMI_CATS: [number, string][] = [[16, 'Severely underweight'], [18.5, 'Underweight'], [25, 'Healthy weight'], [30, 'Overweight'], [35, 'Obesity (class I)'], [40, 'Obesity (class II)'], [Infinity, 'Obesity (class III)']];
const bodyFields = (def: 'metric' | 'imperial' = 'metric') => [fSeg('units', 'Units', [['metric', 'Metric'], ['imperial', 'US / imperial']], def),
  fNum('cm', 'Height (cm)', 175, { min: 0, showIf: (o) => o.units === 'metric' }), fNum('kg', 'Weight (kg)', 72, { min: 0, step: 0.1, showIf: (o) => o.units === 'metric' }),
  fNum('ft', 'Height (feet)', 5, { min: 0, showIf: (o) => o.units === 'imperial' }), fNum('in', 'and inches', 9, { min: 0, step: 0.5, showIf: (o) => o.units === 'imperial' }), fNum('lb', 'Weight (lb)', 160, { min: 0, step: 0.1, showIf: (o) => o.units === 'imperial' })];
const body = (o: any) => {
  const cm = o.units === 'metric' ? Number(o.cm) : ((Number(o.ft) || 0) * 12 + (Number(o.in) || 0)) * 2.54;
  const kg = o.units === 'metric' ? Number(o.kg) : (Number(o.lb) || 0) * 0.45359237;
  if (!(cm > 0) || !(kg > 0)) fail('Enter your height and weight');
  if (cm < 50 || cm > 272) fail('That height looks off — check the units');
  return { cm, kg };
};
const bmi = F({ id: 'bmi-calculator', name: 'BMI Calculator', desc: 'Body mass index with the WHO category and the healthy weight range for your height', icon: I.heart, group: 'Health', keywords: 'bmi body mass index weight height healthy',
  fields: bodyFields(),
  fn: (o) => {
    const { cm, kg } = body(o); const m = cm / 100; const v = kg / (m * m);
    const cat = BMI_CATS.find(([lim]) => v < lim)![1];
    const lo = 18.5 * m * m, hi = 24.9 * m * m; const imp = o.units === 'imperial';
    const w = (x: number) => (imp ? `${sig(x / 0.45359237, 4)} lb` : `${sig(x, 4)} kg`);
    return [stats([['BMI', v.toFixed(1)], ['Category', cat], ['BMI Prime', (v / 25).toFixed(2)]]),
      table(undefined, [['Healthy weight for your height', `${w(lo)} – ${w(hi)}`], [kg > hi ? 'To reach a BMI of 24.9' : kg < lo ? 'To reach a BMI of 18.5' : 'You’re in the healthy range', kg > hi ? `lose ${w(kg - hi)}` : kg < lo ? `gain ${w(lo - kg)}` : '—'], ['Ponderal index', `${sig(kg / m ** 3, 3)} kg/m³`]]),
      table(['BMI', 'Category'], [['Below 18.5', 'Underweight'], ['18.5 – 24.9', 'Healthy weight'], ['25 – 29.9', 'Overweight'], ['30 and above', 'Obesity']], { label: 'Adult ranges (WHO)' }),
      note('BMI is a rough screen: it can’t tell muscle from fat and doesn’t apply to children or pregnancy. Talk to a doctor about your health.')];
  } });

const ACT: [string, string, number][] = [['1.2', 'Little or no exercise', 1.2], ['1.375', 'Light: 1–3 days a week', 1.375], ['1.55', 'Moderate: 3–5 days a week', 1.55], ['1.725', 'Hard: 6–7 days a week', 1.725], ['1.9', 'Very hard: physical job or twice a day', 1.9]];
const tdee = F({ id: 'calorie-calculator-tdee', name: 'Calorie Calculator (TDEE)', desc: 'Calories you burn a day (BMR and TDEE) and targets to lose, keep or gain weight', icon: I.heart, group: 'Health', keywords: 'calorie tdee bmr diet weight loss maintenance macros mifflin',
  fields: [fNum('age', 'Age', 30, { min: 15, max: 100 }), fSeg('sex', 'Sex', [['m', 'Male'], ['f', 'Female']]), ...bodyFields(), fSel('act', 'Activity', ACT.map(([k, l]) => [k, l]), '1.55'), fSel('formula', 'Formula', [['mifflin', 'Mifflin–St Jeor (recommended)'], ['harris', 'Harris–Benedict (revised)'], ['katch', 'Katch–McArdle (needs body fat)']]), fNum('bf', 'Body fat', 20, { min: 2, max: 70, suffix: '%', showIf: (o) => o.formula === 'katch' })],
  fn: (o) => {
    const { cm, kg } = body(o); const age = need(o, 'age', 'your age'); const male = o.sex === 'm';
    const bmr = o.formula === 'harris' ? (male ? 88.362 + 13.397 * kg + 4.799 * cm - 5.677 * age : 447.593 + 9.247 * kg + 3.098 * cm - 4.33 * age)
      : o.formula === 'katch' ? 370 + 21.6 * kg * (1 - need(o, 'bf', 'body fat') / 100) : 10 * kg + 6.25 * cm - 5 * age + (male ? 5 : -161);
    const t = bmr * Number(o.act); const r = (x: number) => Math.round(x).toLocaleString('en-US');
    const floor = male ? 1500 : 1200;
    const goals: [string, number][] = [['Lose 1 kg (2 lb) a week', t - 1100], ['Lose 0.5 kg (1 lb) a week', t - 550], ['Lose 0.25 kg (½ lb) a week', t - 275], ['Maintain', t], ['Gain 0.25 kg (½ lb) a week', t + 275], ['Gain 0.5 kg (1 lb) a week', t + 550]];
    return [stats([['Maintenance (TDEE)', `${r(t)} kcal`], ['BMR', `${r(bmr)} kcal`]]),
      table(['Goal', 'Calories a day'], goals.map(([g, c]) => [g, c < floor ? `${r(c)} — below ${r(floor)}, not advised without a doctor` : r(c)]), { label: 'Daily targets' }),
      table(['Split', 'Protein', 'Carbs', 'Fat'], [['Balanced (30/40/30)', 0.3, 0.4, 0.3], ['Lower carb (40/25/35)', 0.4, 0.25, 0.35], ['Higher carb (25/55/20)', 0.25, 0.55, 0.2]].map(([n, p, c, f]) => [n as string, `${Math.round((t * (p as number)) / 4)} g`, `${Math.round((t * (c as number)) / 4)} g`, `${Math.round((t * (f as number)) / 9)} g`]), { label: 'Macros at maintenance' }),
      note('These are estimates. Real needs vary by a few hundred calories; adjust after a few weeks.')];
  } });

const parseTime = (s: string) => { const p = String(s).trim().split(':').map(Number); if (!p.length || p.some((x) => !Number.isFinite(x) || x < 0)) return NaN; return p.reduce((a, x) => a * 60 + x, 0); };
export const hms = (sec: number, forceH = false) => { const s = Math.round(sec); const hh = Math.floor(s / 3600), mm = Math.floor((s % 3600) / 60), ss = s % 60; return hh || forceH ? `${hh}:${String(mm).padStart(2, '0')}:${String(ss).padStart(2, '0')}` : `${mm}:${String(ss).padStart(2, '0')}`; };
const RACES: [string, number][] = [['1 mile', 1.609344], ['5K', 5], ['10K', 10], ['15K', 15], ['Half marathon', 21.0975], ['Marathon', 42.195]];
const pace = F({ id: 'running-pace-calculator', name: 'Running Pace Calculator', desc: 'Pace from distance and time, finish time from pace, and race-time predictions', icon: I.gauge, group: 'Health', keywords: 'running pace calculator min per km mile race time marathon 5k splits',
  fields: [fSeg('mode', 'Work out', [['pace', 'Pace'], ['time', 'Finish time']]), fNum('dist', 'Distance', 10, { min: 0, step: 0.01 }), fSeg('du', 'In', [['km', 'km'], ['mi', 'miles']]),
    fText('time', 'Time (h:mm:ss)', '0:50:00', { showIf: (o) => o.mode === 'pace' }), fText('pace', 'Pace (mm:ss per unit)', '5:00', { showIf: (o) => o.mode === 'time' })],
  fn: (o) => {
    const km = need(o, 'dist', 'the distance') * (o.du === 'mi' ? 1.609344 : 1); if (km <= 0) fail('The distance must be more than zero');
    let sec: number;
    if (o.mode === 'pace') { sec = parseTime(o.time); if (!(sec > 0)) fail('Write the time like 0:50:00 or 25:30'); }
    else { const p = parseTime(o.pace); if (!(p > 0)) fail('Write the pace like 5:00'); sec = (p * km) / (o.du === 'mi' ? 1.609344 : 1); }
    const perKm = sec / km;
    return [stats([['Pace', `${hms(perKm)} /km`], ['Pace', `${hms(perKm * 1.609344)} /mi`], ['Finish time', hms(sec, true)], ['Speed', `${sig((km / sec) * 3600, 4)} km/h`]]),
      table(['Race', 'Predicted time', 'Pace /km'], RACES.map(([n, d]) => { const t = sec * (d / km) ** 1.06; return [n, hms(t, true), hms(t / d)]; }), { label: 'Race predictions (Riegel formula)' }),
      table(['km', 'Split'], Array.from({ length: Math.min(50, Math.floor(km)) }, (_, i) => [i + 1, hms(perKm * (i + 1), true)]), { label: 'Even-pace splits' })];
  } });

export const UTIL_MONEY: LiveTool[] = [loan, emi, mortgage, simpleInterest, compoundInterest, sip, cagr, inflation, savingsGoal, rule72, discount, tip, splitBill, unitPrice, vat, fuel, electricity, bmi, tdee, pace];
