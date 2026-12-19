// Calculators & utilities: dates, times, time zones, clocks and timers.
import { h } from '../../lib/dom';
import { I } from '../icons';
import type { LiveTool, WidgetTool } from '../types';
import { isoWeek } from './dev-encode';
import { fArea, fChk, fDate, fNum, fSel, fSeg, fText, fail, formTool, need, note, num, out, stats, table, textTool, today } from './kit';
import { hms } from './util-money';

const F = (d: Parameters<typeof formTool>[1]) => formTool('util', d);
const T = (d: Parameters<typeof textTool>[1]) => textTool('util', d);
const DAY = 864e5;
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

// ---------- calendar maths in UTC, so daylight saving never shifts a day ----------
export function ymd(s: string, label = 'a date'): number {
  const m = /^(\d{4,})-(\d{2})-(\d{2})$/.exec(String(s ?? '').trim()); if (!m) fail(`Pick ${label}`);
  const t = Date.UTC(+m![1], +m![2] - 1, +m![3]); const d = new Date(t);
  if (d.getUTCDate() !== +m![3]) fail(`${s} isn’t a real date`);
  return t;
}
export const iso = (t: number) => new Date(t).toISOString().slice(0, 10);
export const longDate = (t: number) => new Date(t).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
const dim = (y: number, m: number) => new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
/** Calendar difference: whole years, months and days from a to b (a ≤ b). */
export function ymdDiff(a: number, b: number) {
  const A = new Date(a), B = new Date(b);
  let y = B.getUTCFullYear() - A.getUTCFullYear(), m = B.getUTCMonth() - A.getUTCMonth(), d = B.getUTCDate() - A.getUTCDate();
  if (d < 0) { m--; d += dim(B.getUTCFullYear(), B.getUTCMonth() - 1); }
  if (m < 0) { y--; m += 12; }
  return { y, m, d };
}
export function addCal(t: number, years: number, months: number, days: number) {
  const d = new Date(t); const y = d.getUTCFullYear() + years; const m0 = d.getUTCMonth() + months;
  const yy = y + Math.floor(m0 / 12), mm = ((m0 % 12) + 12) % 12; const dd = Math.min(d.getUTCDate(), dim(yy, mm));
  return Date.UTC(yy, mm, dd) + days * DAY;
}
const plural = (n: number, w: string) => `${num(n)} ${w}${Math.abs(n) === 1 ? '' : 's'}`;
const ymdText = ({ y, m, d }: { y: number; m: number; d: number }) => [y && plural(y, 'year'), m && plural(m, 'month'), (d || (!y && !m)) && plural(d, 'day')].filter(Boolean).join(', ');

const WEEKENDS: [string, string][] = [['06', 'Saturday & Sunday'], ['56', 'Friday & Saturday'], ['0', 'Sunday only'], ['5', 'Friday only'], ['6', 'Saturday only'], ['', 'No weekend']];
const holidaySet = (s: string) => new Set((String(s ?? '').match(/\d{4}-\d{2}-\d{2}/g) ?? []));
export function workingDays(a: number, b: number, weekend: string, hol: Set<string>) {
  let n = 0, we = 0, hd = 0; const step = a <= b ? DAY : -DAY;
  for (let t = a; step > 0 ? t <= b : t >= b; t += step) {
    const wd = new Date(t).getUTCDay();
    if (weekend.includes(String(wd))) we++; else if (hol.has(iso(t))) hd++; else n++;
  }
  return { n, we, hd };
}
export function addWorkingDays(t: number, k: number, weekend: string, hol: Set<string>) {
  const step = k >= 0 ? DAY : -DAY; let left = Math.abs(k);
  while (left > 0) { t += step; const wd = new Date(t).getUTCDay(); if (!weekend.includes(String(wd)) && !hol.has(iso(t))) left--; }
  return t;
}

const dateDiff = F({ id: 'date-difference', name: 'Date Difference', desc: 'Years, months, weeks, days — down to seconds — between two dates and times', icon: I.calendar, group: 'Dates', keywords: 'date difference days between dates count duration calendar',
  fields: [fDate('a', 'Start date', today()), fDate('at', 'Start time', '00:00', 'time'), fDate('b', 'End date', today(100)), fDate('bt', 'End time', '00:00', 'time'), fChk('incl', 'Count the end date too (add one day)')],
  fn: (o) => {
    let a = ymd(o.a, 'a start date'), b = ymd(o.b, 'an end date');
    const tm = (s: string) => { const m = /^(\d\d):(\d\d)(?::(\d\d))?/.exec(s || '00:00'); return m ? (+m[1] * 3600 + +m[2] * 60 + +(m[3] ?? 0)) * 1000 : 0; };
    a += tm(o.at); b += tm(o.bt); if (o.incl) b += DAY;
    const neg = b < a; if (neg) [a, b] = [b, a];
    const ms = b - a; const dd = ymdDiff(a - (a % DAY), b - (b % DAY));
    const rem = (b % DAY) - (a % DAY); if (rem < 0) { dd.d--; if (dd.d < 0) { dd.m--; dd.d += 30; } }
    const s = ms / 1000;
    return [stats([['Difference', ymdText(dd)], ['Total days', num(Math.floor(ms / DAY))], ['Weeks', `${num(Math.floor(ms / DAY / 7))} weeks ${Math.floor(ms / DAY) % 7} days`]]),
      ...(neg ? [note('The end is before the start, so the dates were swapped')] : []),
      table(undefined, [['Months', num(dd.y * 12 + dd.m)], ['Days', num(ms / DAY, 4)], ['Hours', num(s / 3600, 2)], ['Minutes', num(s / 60)], ['Seconds', num(s)], ['Working days (Mon–Fri)', num(workingDays(a - (a % DAY), b - (b % DAY) - (o.incl ? DAY : 0), '06', new Set()).n)]])];
  } });

const ageCalc = F({ id: 'age-calculator', name: 'Age Calculator', desc: 'Exact age in years, months and days, total days lived and the next birthday', icon: I.calendar, group: 'Dates', keywords: 'age calculator birthday how old date of birth',
  fields: [fDate('dob', 'Date of birth', '1990-07-14'), fDate('at', 'Age on', today())],
  fn: (o) => {
    const b = ymd(o.dob, 'a date of birth'), t = ymd(o.at, 'a date'); if (t < b) fail('That date is before the birth date');
    const d = ymdDiff(b, t); const B = new Date(b);
    // A 29 February birthday falls on 1 March in other years, matching when the age ticks over below.
    let next = Date.UTC(new Date(t).getUTCFullYear(), B.getUTCMonth(), B.getUTCDate());
    if (next < t) next = Date.UTC(new Date(t).getUTCFullYear() + 1, B.getUTCMonth(), B.getUTCDate());
    const until = Math.round((next - t) / DAY); const days = Math.round((t - b) / DAY);
    return [stats([['Age', `${d.y} years`], ['Exactly', ymdText(d)], ['Next birthday', until === 0 ? 'Today! 🎉' : `in ${plural(until, 'day')}`]]),
      table(undefined, [['Born on a', WEEKDAYS[B.getUTCDay()]], ['Total months', num(d.y * 12 + d.m)], ['Total weeks', `${num(Math.floor(days / 7))} weeks ${days % 7} days`], ['Total days', num(days)], ['Total hours (approx.)', num(days * 24)], ['Next birthday', `${longDate(next)} — turning ${d.y + (until === 0 ? 0 : 1)}`]])];
  } });

const addDays = F({ id: 'add-subtract-days', name: 'Add / Subtract Days', desc: 'Add or take away years, months, weeks and days — or working days only — from a date', icon: I.calendar, group: 'Dates', keywords: 'add days subtract date calculator future past deadline',
  fields: [fDate('d', 'Start date', today()), fSeg('op', 'Operation', [['add', 'Add'], ['sub', 'Subtract']]), fNum('y', 'Years', 0, { min: 0 }), fNum('m', 'Months', 0, { min: 0 }), fNum('w', 'Weeks', 0, { min: 0 }), fNum('days', 'Days', 30, { min: 0 }), fChk('biz', 'Count days as working days (skip weekends)')],
  fn: (o) => {
    const t0 = ymd(o.d, 'a start date'); const s = o.op === 'sub' ? -1 : 1;
    const y = Math.round(Number(o.y) || 0) * s, m = Math.round(Number(o.m) || 0) * s, w = Math.round(Number(o.w) || 0) * s, d = Math.round(Number(o.days) || 0) * s;
    let t = addCal(t0, y, m, w * 7); t = o.biz ? addWorkingDays(t, d, '06', new Set()) : t + d * DAY;
    return [stats([['Result', iso(t)], ['Weekday', WEEKDAYS[new Date(t).getUTCDay()]], ['Days apart', num(Math.round((t - t0) / DAY))]]), out(longDate(t), { rows: 1, label: 'Date' })];
  } });

const workDays = F({ id: 'working-days-calculator', name: 'Working Days Calculator', desc: 'Business days between two dates, skipping weekends and your holidays — or a date N working days away', icon: I.briefcase, group: 'Dates', keywords: 'working days business days weekdays holidays between dates',
  fields: [fSeg('mode', 'Work out', [['count', 'Days between'], ['add', 'Date after N days']]), fDate('a', 'Start date', today()), fDate('b', 'End date (included)', today(30), 'date'), fNum('n', 'Working days to add', 10, { showIf: (o) => o.mode === 'add' }),
    fSel('we', 'Weekend', WEEKENDS, '06'), fArea('hol', 'Holidays to skip (one date per line, YYYY-MM-DD)', '', { placeholder: '2025-12-25\n2026-01-01' })],
  fn: (o) => {
    const a = ymd(o.a, 'a start date'); const hol = holidaySet(o.hol);
    if (o.mode === 'add') { const n = Math.round(need(o, 'n', 'the number of days')); const t = addWorkingDays(a, n, o.we, hol); return [stats([['Date', iso(t)], ['Weekday', WEEKDAYS[new Date(t).getUTCDay()]], ['Calendar days', num(Math.round((t - a) / DAY))]])]; }
    const b = ymd(o.b, 'an end date'); const r = workingDays(Math.min(a, b), Math.max(a, b), o.we, hol);
    return [stats([['Working days', num(r.n)], ['Weekend days', num(r.we)], ['Holidays skipped', num(r.hd)], ['Calendar days', num(Math.abs(b - a) / DAY + 1)]]), note(`Counting from ${longDate(Math.min(a, b))} to ${longDate(Math.max(a, b))}, both included`)];
  } });

const weekNumber = F({ id: 'week-number', name: 'Week Number', desc: 'ISO and US week numbers, day of the year, and the dates any week covers', icon: I.calendar, group: 'Dates', keywords: 'week number iso week calendar day of year',
  fields: [fSeg('mode', 'Look up', [['date', 'A date'], ['week', 'A week']]), fDate('d', 'Date', today()), fNum('y', 'Year', new Date().getFullYear(), { showIf: (o) => o.mode === 'week' }), fNum('w', 'ISO week', 1, { min: 1, max: 53, showIf: (o) => o.mode === 'week' })],
  fn: (o) => {
    if (o.mode === 'week') {
      const y = Math.round(need(o, 'y', 'the year')), w = Math.round(need(o, 'w', 'the week'));
      const jan4 = Date.UTC(y, 0, 4); const mon = jan4 - ((new Date(jan4).getUTCDay() + 6) % 7) * DAY + (w - 1) * 7 * DAY;
      if (isoWeek(new Date(mon)) !== `${y}-W${String(w).padStart(2, '0')}`) fail(`${y} has no week ${w}`);
      return [stats([['Monday', iso(mon)], ['Sunday', iso(mon + 6 * DAY)]]), table(['Day', 'Date'], Array.from({ length: 7 }, (_, i) => [WEEKDAYS[(i + 1) % 7], longDate(mon + i * DAY)]))];
    }
    const t = ymd(o.d); const D = new Date(t); const y = D.getUTCFullYear();
    const doy = Math.round((t - Date.UTC(y, 0, 1)) / DAY) + 1; const isoW = isoWeek(D);
    const us = Math.floor((doy - 1 + new Date(Date.UTC(y, 0, 1)).getUTCDay()) / 7) + 1;
    const mon = t - ((D.getUTCDay() + 6) % 7) * DAY; const leap = dim(y, 1) === 29;
    const weeksInYear = isoWeek(new Date(Date.UTC(y, 11, 28))).slice(-2);
    return [stats([['ISO week', isoW.slice(-2).replace(/^0/, '')], ['ISO week date', `${isoW}-${(D.getUTCDay() + 6) % 7 + 1}`], ['Day of year', `${doy} of ${leap ? 366 : 365}`]]),
      table(undefined, [['US week (starts Sunday)', String(us)], ['This ISO week runs', `${iso(mon)} to ${iso(mon + 6 * DAY)}`], ['Weekday', WEEKDAYS[D.getUTCDay()]], ['Quarter', `Q${Math.floor(D.getUTCMonth() / 3) + 1}`], [`ISO weeks in ${isoW.slice(0, 4)}`, weeksInYear], ['Days left in the year', String((leap ? 366 : 365) - doy)]])];
  } });

// ---------- times and durations ----------
/** Parse a duration like 1:30:15, 2h 30m, 1d 4h, 90m or 45 (in the default unit) into seconds. */
export function parseDuration(s: string, plainUnit = 60, colon: 'hm' | 'ms' = 'hm'): number {
  const t = s.trim().toLowerCase(); if (!t) fail('Empty time');
  if (/^-?\d+(?::\d+){1,2}(?:\.\d+)?$/.test(t)) {
    const neg = t.startsWith('-'); const p = t.replace('-', '').split(':').map(Number);
    const v = p.length === 3 ? p[0] * 3600 + p[1] * 60 + p[2] : colon === 'hm' ? p[0] * 3600 + p[1] * 60 : p[0] * 60 + p[1];
    return neg ? -v : v;
  }
  const units: Record<string, number> = { w: 604800, wk: 604800, week: 604800, weeks: 604800, d: 86400, day: 86400, days: 86400, h: 3600, hr: 3600, hrs: 3600, hour: 3600, hours: 3600, m: 60, min: 60, mins: 60, minute: 60, minutes: 60, s: 1, sec: 1, secs: 1, second: 1, seconds: 1, ms: 0.001 };
  const re = /(-?\d+(?:\.\d+)?)\s*([a-z]+)?/g; let m: RegExpExecArray | null; let v = 0, any = false, rest = t;
  while ((m = re.exec(t))) { const u = m[2] ? units[m[2]] : plainUnit; if (u === undefined) fail(`Unknown unit “${m[2]}”`); v += Number(m[1]) * u; any = true; rest = rest.replace(m[0], ''); }
  if (!any || rest.trim()) fail(`Couldn’t read “${s.trim()}” as a time`);
  return v;
}
const timeCalc = T({ id: 'time-calculator', name: 'Time Calculator', desc: 'Add and subtract hours, minutes and seconds — 1:45 + 2h 30m − 20m — and multiply or divide them', icon: I.clock, group: 'Time', keywords: 'time calculator add hours minutes seconds sum durations',
  rows: 3, mono: true, sample: '1:45 + 2h 30m - 20m\n+ 0:50:30 * 2', label: 'Times joined with + − × ÷ (new lines add up)',
  fields: [fSeg('colon', '1:30 means', [['hm', '1 h 30 min'], ['ms', '1 min 30 s']]), fSel('plain', 'Plain numbers are', [['60', 'Minutes'], ['3600', 'Hours'], ['1', 'Seconds']])],
  fn: (s, o) => {
    const src = s.replace(/\n\s*(?=[+\-*/×÷])/g, ' ').replace(/\n/g, ' + ').replace(/[×]/g, '*').replace(/[÷]/g, '/').replace(/[−–]/g, '-');
    const terms: [number, string][] = []; let sign = 1; let buf = '';
    const flush = () => { const t = buf.trim(); if (!t) return; terms.push([sign, t]); buf = ''; };
    for (const tok of src.split(/(\s[+-]\s|^[+-]\s*|\+)/)) { if (/^\s*[+-]\s*$/.test(tok)) { flush(); sign = tok.trim() === '-' ? -1 : 1; } else buf += tok; }
    flush();
    if (!terms.length) fail('Type some times, like 1:45 + 2h 30m');
    let total = 0; const rows: string[][] = [];
    for (const [sg, t] of terms) {
      const m = /^(.*?)\s*([*/])\s*(\d+(?:\.\d+)?)$/.exec(t);
      const base = parseDuration(m ? m[1] : t, Number(o.plain), o.colon); const k = m ? Number(m[3]) : 1;
      if (m && m[2] === '/' && k === 0) fail('Division by zero');
      const v = sg * (m && m[2] === '/' ? base / k : base * k); total += v; rows.push([sg < 0 ? '−' : '+', t, (v < 0 ? '−' : '') + hms(Math.abs(v), true)]);
    }
    const a = Math.abs(total); const sign2 = total < 0 ? '−' : '';
    const d = Math.floor(a / 86400);
    return [stats([['Total', sign2 + hms(a, true)], ['Hours', sign2 + num(a / 3600, 4)], ['Minutes', sign2 + num(a / 60, 2)]]),
      table(['', 'Time', 'Value'], rows, { label: 'Working' }), table(undefined, [['Seconds', sign2 + num(a)], ['Days, hours, minutes', `${sign2}${d ? `${d} d ` : ''}${Math.floor((a % 86400) / 3600)} h ${Math.floor((a % 3600) / 60)} min ${Math.round(a % 60)} s`]])];
  } });

const clockMin = (s: string) => { const m = /^(\d{1,2}):(\d{2})(?::(\d{2}))?\s*(am|pm)?$/i.exec(String(s).trim()); if (!m) return NaN; let hh = +m[1]; const ap = m[4]?.toLowerCase(); if (ap) { if (hh > 12 || hh === 0) return NaN; hh = (hh % 12) + (ap === 'pm' ? 12 : 0); } if (hh > 23 || +m[2] > 59) return NaN; return hh * 60 + +m[2] + (+(m[3] ?? 0)) / 60; };
const durationCalc = F({ id: 'duration-calculator', name: 'Duration Calculator', desc: 'Time between two clock times (even overnight) and a timesheet that totals your hours', icon: I.hourglass, group: 'Time', keywords: 'duration hours between times timesheet shift work hours overnight',
  fields: [fDate('a', 'Start time', '09:00', 'time'), fDate('b', 'End time', '17:30', 'time'), fNum('brk', 'Unpaid break (minutes)', 30, { min: 0 }),
    fArea('sheet', 'Timesheet (optional): one shift per line, start–end and break minutes', 'Mon 09:00-17:30 30\nTue 08:45-17:15 45\nWed 22:00-06:00 30'), fNum('rate', 'Hourly rate (optional)', 0, { min: 0, step: 0.01 })],
  fn: (o) => {
    const a = clockMin(o.a), b = clockMin(o.b); if (Number.isNaN(a) || Number.isNaN(b)) fail('Pick a start and end time');
    let d = b - a; const over = d < 0; if (over) d += 1440; d -= Number(o.brk) || 0; if (d < 0) fail('The break is longer than the shift');
    const rate = Number(o.rate) || 0; const blocks = [stats([['Duration', hms(d * 60, true).replace(/:\d\d$/, '')], ['Decimal hours', num(d / 60, 2)], ...(rate ? [['Pay', num((d / 60) * rate, 2)] as [string, string]] : [])]), ...(over ? [note('The end is earlier than the start, so this counts through midnight')] : [])];
    const lines = String(o.sheet ?? '').split('\n').map((l) => l.trim()).filter(Boolean);
    if (lines.length) {
      let tot = 0; const rows = lines.map((l, i) => {
        const m = /^(.*?)\s*(\d{1,2}:\d{2}\s*(?:am|pm)?)\s*(?:-|–|to)\s*(\d{1,2}:\d{2}\s*(?:am|pm)?)\s*(\d+)?\s*$/i.exec(l); if (!m) fail(`Timesheet line ${i + 1}: write it like “Mon 09:00-17:30 30”`);
        const s0 = clockMin(m![2]), e0 = clockMin(m![3]); if (Number.isNaN(s0) || Number.isNaN(e0)) fail(`Timesheet line ${i + 1}: check the times`);
        let x = e0 - s0; if (x < 0) x += 1440; x -= Number(m![4] ?? 0); tot += x;
        return [m![1] || `Shift ${i + 1}`, `${m![2]}–${m![3]}`, `${m![4] ?? 0} min`, hms(x * 60, true).replace(/:\d\d$/, ''), num(x / 60, 2)];
      });
      blocks.push(table(['Day', 'Shift', 'Break', 'Worked', 'Hours'], rows, { label: 'Timesheet', name: 'timesheet.csv' }), stats([['Timesheet total', hms(tot * 60, true).replace(/:\d\d$/, '')], ['Total hours', num(tot / 60, 2)], ...(rate ? [['Timesheet pay', num((tot / 60) * rate, 2)] as [string, string]] : [])]));
    }
    return blocks;
  } });

// ---------- time zones ----------
export const ZONES: [string, string][] = [['local', 'This device'], ['UTC', 'UTC'], ['Pacific/Honolulu', 'Honolulu'], ['America/Anchorage', 'Anchorage'], ['America/Los_Angeles', 'Los Angeles, San Francisco'], ['America/Denver', 'Denver'], ['America/Phoenix', 'Phoenix'], ['America/Chicago', 'Chicago, Dallas'], ['America/Mexico_City', 'Mexico City'], ['America/New_York', 'New York, Toronto'], ['America/Bogota', 'Bogotá, Lima'], ['America/Caracas', 'Caracas'], ['America/Halifax', 'Halifax'], ['America/Santiago', 'Santiago'], ['America/Sao_Paulo', 'São Paulo'], ['America/Argentina/Buenos_Aires', 'Buenos Aires'], ['America/St_Johns', 'St. John’s (Newfoundland)'], ['Atlantic/Reykjavik', 'Reykjavík'], ['Europe/London', 'London, Dublin, Lisbon'], ['Europe/Paris', 'Paris, Madrid, Rome'], ['Europe/Berlin', 'Berlin, Amsterdam, Stockholm'], ['Africa/Lagos', 'Lagos'], ['Africa/Cairo', 'Cairo'], ['Africa/Johannesburg', 'Johannesburg'], ['Europe/Athens', 'Athens, Helsinki, Kyiv'], ['Europe/Istanbul', 'Istanbul'], ['Europe/Moscow', 'Moscow'], ['Africa/Nairobi', 'Nairobi'], ['Asia/Riyadh', 'Riyadh'], ['Asia/Tehran', 'Tehran'], ['Asia/Dubai', 'Dubai'], ['Asia/Karachi', 'Karachi'], ['Asia/Kolkata', 'India (Mumbai, Delhi)'], ['Asia/Kathmandu', 'Kathmandu'], ['Asia/Dhaka', 'Dhaka'], ['Asia/Bangkok', 'Bangkok, Jakarta'], ['Asia/Singapore', 'Singapore, Kuala Lumpur'], ['Asia/Shanghai', 'Beijing, Shanghai'], ['Asia/Hong_Kong', 'Hong Kong'], ['Asia/Manila', 'Manila'], ['Asia/Seoul', 'Seoul'], ['Asia/Tokyo', 'Tokyo'], ['Australia/Perth', 'Perth'], ['Australia/Adelaide', 'Adelaide'], ['Australia/Brisbane', 'Brisbane'], ['Australia/Sydney', 'Sydney, Melbourne'], ['Pacific/Auckland', 'Auckland'], ['Pacific/Kiritimati', 'Kiritimati']];
const tzOf = (z: string) => (z === 'local' ? Intl.DateTimeFormat().resolvedOptions().timeZone : z);
const zoneName = (z: string) => ZONES.find((x) => x[0] === z)?.[1] ?? z;
/** Wall-clock parts of an instant in a zone. */
function wall(t: number, tz: string) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' }).formatToParts(new Date(t)).map((x) => [x.type, x.value]));
  return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour % 24, +p.minute, +p.second);
}
export const offsetMin = (t: number, tz: string) => Math.round((wall(t, tz) - t) / 60000);
/** The instant when the clock in tz shows the given wall time. */
export function fromWall(w: number, tz: string) { let t = w - offsetMin(w, tz) * 60000; t = w - offsetMin(t, tz) * 60000; return t; }
export const fmtOffset = (m: number) => `UTC${m < 0 ? '−' : '+'}${String(Math.floor(Math.abs(m) / 60)).padStart(2, '0')}:${String(Math.abs(m) % 60).padStart(2, '0')}`;
const showIn = (t: number, tz: string, opts: Intl.DateTimeFormatOptions = { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }) => new Intl.DateTimeFormat('en-GB', { ...opts, timeZone: tz }).format(new Date(t));

const tzConvert = F({ id: 'time-zone-converter', name: 'Time Zone Converter', desc: 'Convert a time between world time zones, with daylight saving handled', icon: I.globe, group: 'Time', keywords: 'time zone converter world time utc gmt est pst ist meeting planner',
  fields: [fDate('d', 'Date', today()), fDate('t', 'Time', '09:00', 'time'), fSel('from', 'In', ZONES, 'America/New_York'), fSel('to', 'Convert to', ZONES, 'Europe/London'), fText('more', 'Also show (comma-separated)', 'Asia/Kolkata, Asia/Tokyo, Australia/Sydney')],
  fn: (o) => {
    const d = ymd(o.d); const m = /^(\d\d):(\d\d)/.exec(o.t || ''); if (!m) fail('Pick a time');
    const from = tzOf(o.from), to = tzOf(o.to); const w = d + (+m![1] * 60 + +m![2]) * 60000;
    const t = fromWall(w, from);
    if (Math.abs(wall(t, from) - w) > 1000) return [note(`${o.t} doesn’t exist on ${o.d} in ${zoneName(o.from)} — the clocks jump forward then.`, 'warn')];
    const extra = String(o.more || '').split(',').map((s) => s.trim()).filter(Boolean);
    for (const z of extra) { try { new Intl.DateTimeFormat('en', { timeZone: z }); } catch { fail(`Unknown time zone “${z}”. Use names like Asia/Tokyo`); } }
    const zs = [o.from, o.to, ...extra.filter((z) => z !== o.from && z !== o.to)];
    const diff = (offsetMin(t, to) - offsetMin(t, from)) / 60;
    return [stats([[zoneName(o.to), showIn(t, to, { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })], ['Date there', showIn(t, to, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })], ['Difference', `${diff >= 0 ? '+' : '−'}${num(Math.abs(diff), 2)} h`]]),
      table(['Place', 'Time', 'Offset'], zs.map((z) => [zoneName(z), showIn(t, tzOf(z)), fmtOffset(offsetMin(t, tzOf(z)))])), out(new Date(t).toISOString(), { rows: 1, label: 'UTC (ISO 8601)' })];
  } });

const unixTs = F({ id: 'unix-timestamp', name: 'Unix Timestamp', desc: 'The current Unix time, ticking live, and conversion between timestamps and dates', icon: I.clock, group: 'Time', keywords: 'unix timestamp epoch time now seconds milliseconds convert',
  fields: [fSeg('mode', 'Convert', [['ts', 'Timestamp → date'], ['date', 'Date → timestamp']]), fText('ts', 'Timestamp', '1700000000', { showIf: (o) => o.mode === 'ts' }), fSel('unit', 'Unit', [['auto', 'Detect'], ['s', 'Seconds'], ['ms', 'Milliseconds'], ['us', 'Microseconds']], 'auto', { showIf: (o) => o.mode === 'ts' }),
    fDate('d', 'Date', today(), 'date'), fDate('t', 'Time', '12:00', 'time'), fSel('tz', 'Time zone', ZONES, 'UTC')],
  fn: (o) => {
    const tz = tzOf(o.tz); let t: number;
    if (o.mode === 'ts') {
      const s = String(o.ts).trim(); if (!/^-?\d+(\.\d+)?$/.test(s)) fail('Enter a timestamp like 1700000000');
      const digits = s.replace(/^-|\..*$/g, '').length; const unit = o.unit === 'auto' ? (digits > 14 ? 'us' : digits > 11 ? 'ms' : 's') : o.unit;
      t = Number(s) * (unit === 's' ? 1000 : unit === 'ms' ? 1 : 0.001);
    } else { const d = ymd(o.d); const m = /^(\d\d):(\d\d)(?::(\d\d))?/.exec(o.t || '00:00'); t = fromWall(d + ((+m![1] * 60 + +m![2]) * 60 + +(m![3] ?? 0)) * 1000, tz); }
    if (!Number.isFinite(t) || Math.abs(t) > 8.64e15) fail('That’s outside the range of dates a computer can show');
    const live = h('div', { class: 'big-num small-num', id: 'unix-now', 'aria-live': 'off' }, String(Math.floor(Date.now() / 1000)));
    const iv = setInterval(() => { if (!live.isConnected) { clearInterval(iv); return; } live.textContent = String(Math.floor(Date.now() / 1000)); }, 250);
    return [stats([['Seconds', String(Math.floor(t / 1000))], ['Milliseconds', String(Math.round(t))]]),
      table(undefined, [[`Date & time (${zoneName(o.tz)})`, showIn(t, tz, { dateStyle: 'full', timeStyle: 'long' } as any)], ['ISO 8601 (UTC)', new Date(t).toISOString()], ['RFC 2822', new Date(t).toUTCString()], ['Offset', fmtOffset(offsetMin(t, tz))]]),
      { t: 'node', el: live, label: 'Unix time right now' }];
  } });

// ---------- ISO 8601 and relative time ----------
const localWithOffset = (t: number, tz: string) => { const off = offsetMin(t, tz); return new Date(wall(t, tz)).toISOString().slice(0, 19) + (off === 0 ? 'Z' : fmtOffset(off).slice(3).replace('−', '-')); };
const isoDur = (s: string) => {
  const m = /^(-)?P(?:(\d+(?:[.,]\d+)?)Y)?(?:(\d+(?:[.,]\d+)?)M)?(?:(\d+(?:[.,]\d+)?)W)?(?:(\d+(?:[.,]\d+)?)D)?(?:T(?:(\d+(?:[.,]\d+)?)H)?(?:(\d+(?:[.,]\d+)?)M)?(?:(\d+(?:[.,]\d+)?)S)?)?$/i.exec(s);
  if (!m || s.toUpperCase() === 'P' || /T$/i.test(s)) return null;
  const v = m.slice(2).map((x) => (x ? Number(x.replace(',', '.')) : 0));
  return { neg: !!m[1], y: v[0], mo: v[1], w: v[2], d: v[3], h: v[4], mi: v[5], s: v[6] };
};
const isoFmt = T({ id: 'iso-8601-formatter', name: 'ISO 8601 Formatter', desc: 'Format any date as ISO 8601 (calendar, week, ordinal, basic, with offsets) and read ISO durations like P1DT2H', icon: I.calendar, group: 'Time', keywords: 'iso 8601 date format rfc 3339 duration week ordinal timestamp',
  optional: true, rows: 2, mono: true, sample: '2025-03-09T14:30:00-05:00', placeholder: 'A date like 2025-03-09 14:30, an ISO string, a timestamp — or a duration like P3DT4H30M', label: 'Date, timestamp or duration (empty = now)',
  fields: [fSel('tz', 'Show local times in', ZONES, 'UTC')],
  fn: (s, o) => {
    const t0 = s.trim();
    const dur = /^-?P/i.test(t0) ? isoDur(t0) : null;
    if (/^-?P/i.test(t0)) {
      if (!dur) return fail('That isn’t a valid ISO 8601 duration. Examples: P1Y2M10DT2H30M, PT45S, P2W');
      const parts = [['year', dur.y], ['month', dur.mo], ['week', dur.w], ['day', dur.d], ['hour', dur.h], ['minute', dur.mi], ['second', dur.s]].filter(([, v]) => v).map(([u, v]) => plural(v as number, u as string));
      const secs = (dur.w * 7 + dur.d) * 86400 + dur.h * 3600 + dur.mi * 60 + dur.s;
      return [stats([['Duration', (dur.neg ? 'minus ' : '') + (parts.join(', ') || '0 seconds')]]), table(undefined, [['Seconds (days, hours, minutes and seconds only)', num(secs)], ...(dur.y || dur.mo ? [['Note', 'Years and months vary in length, so they aren’t converted to seconds'] as [string, string]] : [])])];
    }
    let t: number;
    if (!t0) t = Date.now();
    else if (/^-?\d{9,}$/.test(t0)) t = t0.length > 11 ? Number(t0) : Number(t0) * 1000;
    else {
      const wk = /^(\d{4})-?W(\d\d)(?:-?(\d))?$/i.exec(t0); const ord = /^(\d{4})-?(\d{3})$/.exec(t0);
      if (wk) { const jan4 = Date.UTC(+wk[1], 0, 4); t = jan4 - ((new Date(jan4).getUTCDay() + 6) % 7) * DAY + (+wk[2] - 1) * 7 * DAY + ((+(wk[3] ?? 1)) - 1) * DAY; }
      else if (ord) t = Date.UTC(+ord[1], 0, 1) + (+ord[2] - 1) * DAY;
      else t = Date.parse(/^\d{4}-\d\d-\d\d \d/.test(t0) ? t0.replace(' ', 'T') : t0);
    }
    if (!Number.isFinite(t)) fail('Couldn’t read that date. Try 2025-03-09, 2025-03-09T14:30:00Z or 2025-W10-7');
    const d = new Date(t); const y = d.getUTCFullYear(); const doy = Math.floor((t - Date.UTC(y, 0, 1)) / DAY) + 1;
    const p2 = (n: number) => String(n).padStart(2, '0');
    const isoS = d.toISOString(); const basic = isoS.replace(/[-:]/g, '').replace(/\.\d+/, '');
    return [stats([['ISO 8601', isoS.replace('.000Z', 'Z')]]),
      table(['Format', 'Value'], [['Date', isoS.slice(0, 10)], ['Date & time (UTC)', isoS.replace('.000Z', 'Z')], ['With milliseconds', isoS], ['Basic format', basic], ['Week date', `${isoWeek(d)}-${(d.getUTCDay() + 6) % 7 + 1}`], ['Ordinal date', `${y}-${String(doy).padStart(3, '0')}`], ['Local time with offset (' + zoneName(o.tz) + ')', localWithOffset(t, tzOf(o.tz))], ['Time only (UTC)', `${p2(d.getUTCHours())}:${p2(d.getUTCMinutes())}:${p2(d.getUTCSeconds())}`], ['RFC 3339', isoS.replace('T', ' ').replace('.000Z', 'Z')], ['RFC 2822 / HTTP date', d.toUTCString()], ['Unix seconds', String(Math.floor(t / 1000))]])];
  } });

const LOCALES: [string, string][] = [['en', 'English'], ['es', 'Spanish'], ['fr', 'French'], ['de', 'German'], ['pt', 'Portuguese'], ['it', 'Italian'], ['nl', 'Dutch'], ['hi', 'Hindi'], ['ja', 'Japanese'], ['zh', 'Chinese'], ['ar', 'Arabic'], ['ru', 'Russian']];
export function relative(t: number, ref: number, lang = 'en', style: Intl.RelativeTimeFormatStyle = 'long') {
  const diff = (t - ref) / 1000; const a = Math.abs(diff);
  const [v, u]: [number, Intl.RelativeTimeFormatUnit] = a < 45 ? [diff, 'second'] : a < 2700 ? [diff / 60, 'minute'] : a < 79200 ? [diff / 3600, 'hour'] : a < 26 * 86400 ? [diff / 86400, 'day'] : a < 320 * 86400 ? [diff / (30.436875 * 86400), 'month'] : [diff / (365.2425 * 86400), 'year'];
  return new Intl.RelativeTimeFormat(lang, { numeric: 'auto', style }).format(Math.round(v), u);
}
const relTime = F({ id: 'relative-time', name: 'Relative Time', desc: 'Say how far a date is from now — “3 days ago”, “in 2 months” — in a dozen languages', icon: I.clock, group: 'Time', keywords: 'relative time ago from now humanize moment fromnow',
  fields: [fDate('d', 'Date', today(-3), 'date'), fDate('t', 'Time', '12:00', 'time'), fChk('ref', 'Compare with a date other than now'), fDate('rd', 'Compared with', today(), 'date'), fSel('style', 'Style', [['long', 'Long (3 days ago)'], ['short', 'Short (3 days ago, abbreviated)'], ['narrow', 'Narrow']])],
  fn: (o) => {
    const m = /^(\d\d):(\d\d)/.exec(o.t || '00:00'); const t = fromWall(ymd(o.d) + (+m![1] * 60 + +m![2]) * 60000, tzOf('local'));
    const ref = o.ref ? fromWall(ymd(o.rd, 'a date to compare with') + 12 * 3600000, tzOf('local')) : Date.now();
    const d = Math.abs(t - ref) / 1000;
    return [stats([['Relative', relative(t, ref, 'en', o.style)]]),
      table(['Language', 'Relative time'], LOCALES.map(([k, n]) => [n, relative(t, ref, k, o.style)]), { label: 'In other languages' }),
      table(undefined, [['Exact difference', `${Math.floor(d / 86400)} d ${Math.floor((d % 86400) / 3600)} h ${Math.floor((d % 3600) / 60)} min`], ['Direction', t >= ref ? 'In the future' : 'In the past']])];
  } });

// ---------- widgets ----------
function beep(times = 3) {
  try {
    const ctx = new AudioContext(); const t0 = ctx.currentTime;
    for (let i = 0; i < times; i++) { const o = ctx.createOscillator(), g = ctx.createGain(); o.frequency.value = 880; o.connect(g); g.connect(ctx.destination); g.gain.setValueAtTime(0.0001, t0 + i * 0.4); g.gain.exponentialRampToValueAtTime(0.3, t0 + i * 0.4 + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t0 + i * 0.4 + 0.3); o.start(t0 + i * 0.4); o.stop(t0 + i * 0.4 + 0.32); }
    setTimeout(() => ctx.close(), times * 400 + 200);
  } catch { /* no audio */ }
  navigator.vibrate?.([200, 100, 200]);
}
const btn = (label: string, id: string, cls = 'secondary', onclick?: () => void) => h('button', { class: `btn ${cls}`, id, onclick }, label);
const clockFmt = (ms: number, tenths = true) => { const t = Math.max(0, ms); const hh = Math.floor(t / 3600000), mm = Math.floor((t % 3600000) / 60000), ss = Math.floor((t % 60000) / 1000), cs = Math.floor((t % 1000) / 10); return `${hh ? `${hh}:` : ''}${String(mm).padStart(2, '0')}:${String(ss).padStart(2, '0')}${tenths ? `.${String(cs).padStart(2, '0')}` : ''}`; };
const store = { get: <T,>(k: string, d: T): T => { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch { return d; } }, set: (k: string, v: unknown) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* private mode */ } } };

const stopwatch: WidgetTool = {
  kind: 'widget', section: 'util', group: 'Timers', id: 'stopwatch', name: 'Stopwatch', icon: I.timer, desc: 'A precise stopwatch with laps, split times and the fastest and slowest lap', keywords: 'stopwatch timer laps split chronograph',
  mount(host) {
    let start = 0, acc = 0, running = false, raf = 0; const laps: number[] = [];
    const disp = h('div', { class: 'big-num', id: 'sw-disp', role: 'timer' }, '00:00.00');
    const now = () => acc + (running ? performance.now() - start : 0);
    const tick = () => { disp.textContent = clockFmt(now()); if (running) raf = requestAnimationFrame(tick); };
    const lapsEl = h('div', { id: 'sw-laps' });
    const drawLaps = () => {
      const splits = laps.map((t, i) => t - (laps[i - 1] ?? 0)); const fast = Math.min(...splits), slow = Math.max(...splits);
      lapsEl.replaceChildren(laps.length ? h('table', { class: 'out-table' }, h('thead', null, h('tr', null, h('th', null, 'Lap'), h('th', null, 'Lap time'), h('th', null, 'Total'))),
        h('tbody', null, ...laps.map((t, i) => i).reverse().map((i) => h('tr', { class: laps.length > 2 && splits[i] === fast ? 'good' : laps.length > 2 && splits[i] === slow ? 'bad' : '' }, h('td', null, String(i + 1)), h('td', null, clockFmt(splits[i]) + (laps.length > 2 && splits[i] === fast ? ' · fastest' : laps.length > 2 && splits[i] === slow ? ' · slowest' : '')), h('td', null, clockFmt(laps[i])))))) : '');
    };
    const go = btn('Start', 'sw-start', 'primary', () => { if (running) { acc = now(); running = false; cancelAnimationFrame(raf); } else { start = performance.now(); running = true; tick(); } go.textContent = running ? 'Stop' : 'Start'; lap.textContent = running ? 'Lap' : 'Reset'; tick(); });
    const lap = btn('Reset', 'sw-lap', 'secondary', () => { if (running) { laps.push(now()); } else { acc = 0; laps.length = 0; tick(); } drawLaps(); });
    const key = (e: KeyboardEvent) => { if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return; if (e.code === 'Space') { e.preventDefault(); go.click(); } else if (e.key === 'l' || e.key === 'L') lap.click(); };
    document.addEventListener('keydown', key);
    host.append(h('section', { class: 'card center' }, disp, h('div', { class: 'row' }, go, lap), h('p', { class: 'muted small' }, 'Space starts and stops · L for a lap')), h('section', { class: 'card' }, lapsEl));
    return () => { cancelAnimationFrame(raf); document.removeEventListener('keydown', key); };
  },
};

function timerCore(onEnd: () => void) {
  let end = 0, left = 0, running = false, iv = 0; const listeners: ((ms: number) => void)[] = [];
  const emit = () => { const ms = running ? end - Date.now() : left; listeners.forEach((f) => f(Math.max(0, ms))); if (running && ms <= 0) { running = false; left = 0; clearInterval(iv); onEnd(); } };
  return {
    on: (f: (ms: number) => void) => listeners.push(f),
    set(ms: number) { running = false; clearInterval(iv); left = ms; emit(); },
    start() { if (running || left <= 0) return; end = Date.now() + left; running = true; clearInterval(iv); iv = window.setInterval(emit, 100); emit(); },
    pause() { if (!running) return; left = Math.max(0, end - Date.now()); running = false; clearInterval(iv); emit(); },
    get running() { return running; }, get left() { return running ? Math.max(0, end - Date.now()) : left; },
    stop() { clearInterval(iv); running = false; },
  };
}

const countdownTimer: WidgetTool = {
  kind: 'widget', section: 'util', group: 'Timers', id: 'countdown-timer', name: 'Countdown Timer', icon: I.hourglass, desc: 'Set minutes and seconds, start, and hear a chime when the time is up', keywords: 'countdown timer kitchen alarm minutes seconds',
  mount(host) {
    const numIn = (id: string, label: string, v: number, max: number) => h('label', { class: 'field tight' }, h('span', { class: 'field-label' }, label), h('input', { class: 'input', id, type: 'number', min: 0, max, value: v, inputmode: 'numeric' }));
    const hIn = numIn('ct-h', 'Hours', 0, 99), mIn = numIn('ct-m', 'Minutes', 5, 59), sIn = numIn('ct-s', 'Seconds', 0, 59);
    const val = (l: HTMLElement) => Math.max(0, Number((l.querySelector('input') as HTMLInputElement).value) || 0);
    const total = () => ((val(hIn) * 60 + val(mIn)) * 60 + val(sIn)) * 1000;
    const disp = h('div', { class: 'big-num', id: 'ct-disp', role: 'timer' }, '05:00');
    const status = h('div', { id: 'ct-status', class: 'muted', 'aria-live': 'polite' }, 'Ready');
    const bar = h('div', { class: 'progress' }, h('div', { class: 'progress-fill' }));
    let full = total();
    const core = timerCore(() => { status.textContent = 'Time’s up!'; disp.classList.add('done'); go.textContent = 'Start'; beep(); document.title = '⏰ Time’s up'; });
    core.on((ms) => { disp.textContent = clockFmt(Math.ceil(ms / 1000) * 1000, false); (bar.firstChild as HTMLElement).style.width = `${full ? (100 * ms) / full : 0}%`; });
    const title = document.title;
    const go = btn('Start', 'ct-start', 'primary', () => {
      if (core.running) { core.pause(); go.textContent = 'Resume'; status.textContent = 'Paused'; return; }
      if (core.left <= 0 || go.textContent === 'Start') { full = total(); core.set(full); }
      if (full <= 0) { status.textContent = 'Set a time first'; return; }
      disp.classList.remove('done'); core.start(); go.textContent = 'Pause'; status.textContent = 'Running';
    });
    const reset = btn('Reset', 'ct-reset', 'secondary', () => { full = total(); core.set(full); go.textContent = 'Start'; status.textContent = 'Ready'; disp.classList.remove('done'); document.title = title; });
    for (const l of [hIn, mIn, sIn]) l.querySelector('input')!.addEventListener('input', () => { if (!core.running && go.textContent === 'Start') { full = total(); core.set(full); } });
    const presets = h('div', { class: 'chip-row wrap' }, ...[1, 3, 5, 10, 15, 25, 30, 60].map((m) => h('button', { class: 'chip', onclick: () => { (hIn.querySelector('input') as HTMLInputElement).value = String(Math.floor(m / 60)); (mIn.querySelector('input') as HTMLInputElement).value = String(m % 60); (sIn.querySelector('input') as HTMLInputElement).value = '0'; reset.click(); } }, m < 60 ? `${m} min` : '1 hour')));
    host.append(h('section', { class: 'card center' }, disp, bar, status, h('div', { class: 'row' }, go, reset)), h('section', { class: 'card' }, h('div', { class: 'row' }, hIn, mIn, sIn), presets));
    core.set(full);
    return () => { core.stop(); document.title = title; };
  },
};

const pomodoro: WidgetTool = {
  kind: 'widget', section: 'util', group: 'Timers', id: 'pomodoro-timer', name: 'Pomodoro Timer', icon: I.timer, desc: 'Focus sprints and breaks on the Pomodoro rhythm, with a chime and a session count', keywords: 'pomodoro focus timer work break productivity tomato',
  mount(host) {
    const cfg = store.get('idp.pomodoro', { work: 25, short: 5, long: 15, every: 4, auto: true });
    const numIn = (k: keyof typeof cfg, label: string) => { const i = h('input', { class: 'input', id: `pm-${k}`, type: 'number', min: 0.05, step: 'any', value: cfg[k] as number }); i.addEventListener('change', () => { (cfg as any)[k] = Math.max(0.05, Number(i.value) || 1); store.set('idp.pomodoro', cfg); if (!core.running && phaseStart) reset(); }); return h('label', { class: 'field tight' }, h('span', { class: 'field-label' }, label), i); };
    const auto = h('input', { type: 'checkbox', id: 'pm-auto', checked: cfg.auto }); auto.addEventListener('change', () => { cfg.auto = auto.checked; store.set('idp.pomodoro', cfg); });
    let phase: 'work' | 'short' | 'long' = 'work', done = 0, phaseStart = true;
    const disp = h('div', { class: 'big-num', id: 'pm-disp', role: 'timer' });
    const phaseEl = h('div', { class: 'pm-phase', id: 'pm-phase', 'aria-live': 'polite' });
    const count = h('div', { class: 'muted', id: 'pm-count' });
    const label = { work: 'Focus', short: 'Short break', long: 'Long break' };
    const durMs = () => cfg[phase] * 60000;
    const show = () => { phaseEl.textContent = label[phase]; phaseEl.dataset.phase = phase; count.textContent = `${done} focus session${done === 1 ? '' : 's'} done`; };
    const next = () => {
      if (phase === 'work') { done++; phase = done % cfg.every === 0 ? 'long' : 'short'; } else phase = 'work';
      core.set(durMs()); phaseStart = true; show(); beep(2);
      if (cfg.auto) { core.start(); go.textContent = 'Pause'; } else go.textContent = 'Start';
    };
    const core = timerCore(next);
    core.on((ms) => { disp.textContent = clockFmt(Math.ceil(ms / 1000) * 1000, false); });
    const go = btn('Start', 'pm-start', 'primary', () => { if (core.running) { core.pause(); go.textContent = 'Resume'; } else { core.start(); phaseStart = false; go.textContent = 'Pause'; } });
    const skip = btn('Skip', 'pm-skip', 'secondary', () => { core.stop(); next(); });
    const reset = () => { core.stop(); phase = 'work'; done = 0; phaseStart = true; core.set(durMs()); go.textContent = 'Start'; show(); };
    host.append(h('section', { class: 'card center' }, phaseEl, disp, count, h('div', { class: 'row' }, go, skip, btn('Reset', 'pm-reset', 'ghost', reset))),
      h('section', { class: 'card' }, h('div', { class: 'row' }, numIn('work', 'Focus (min)'), numIn('short', 'Short break'), numIn('long', 'Long break'), numIn('every', 'Long break every')), h('label', { class: 'check-row' }, auto, 'Start the next session automatically')));
    reset();
    return () => core.stop();
  },
};

const countdown: WidgetTool = {
  kind: 'widget', section: 'util', group: 'Timers', id: 'countdown', name: 'Countdown', icon: I.calendar, desc: 'Count down the days, hours, minutes and seconds to an event', keywords: 'countdown event date days until new year birthday launch',
  mount(host) {
    const saved = store.get('idp.countdown', { title: 'New Year', when: `${new Date().getFullYear() + 1}-01-01T00:00` });
    const title = h('input', { class: 'input', id: 'cd-title', value: saved.title, 'aria-label': 'Event name', placeholder: 'Event name' });
    const when = h('input', { class: 'input', id: 'cd-when', type: 'datetime-local', value: saved.when, 'aria-label': 'Date and time' });
    const head = h('h2', { class: 'cd-title', id: 'cd-head' });
    const unit = (id: string, l: string) => h('div', { class: 'cd-unit' }, h('div', { class: 'cd-num', id }, '0'), h('div', { class: 'cd-lbl' }, l));
    const grid = h('div', { class: 'cd-grid', id: 'cd-out', role: 'timer' }, unit('cd-d', 'days'), unit('cd-h', 'hours'), unit('cd-m', 'minutes'), unit('cd-s', 'seconds'));
    const sub = h('div', { class: 'muted', id: 'cd-sub', 'aria-live': 'polite' });
    const tick = () => {
      const t = new Date(when.value).getTime(); head.textContent = title.value || 'Countdown';
      if (!Number.isFinite(t)) { sub.textContent = 'Pick a date and time'; return; }
      let ms = t - Date.now(); const past = ms < 0; ms = Math.abs(ms);
      const set = (id: string, v: number) => { grid.querySelector(`#${id}`)!.textContent = String(v); };
      set('cd-d', Math.floor(ms / DAY)); set('cd-h', Math.floor((ms % DAY) / 3600000)); set('cd-m', Math.floor((ms % 3600000) / 60000)); set('cd-s', Math.floor((ms % 60000) / 1000));
      sub.textContent = past ? `${title.value || 'It'} was ${new Date(t).toLocaleString()} — counting up since` : `until ${new Date(t).toLocaleString(undefined, { dateStyle: 'full', timeStyle: 'short' })}`;
    };
    for (const el of [title, when]) el.addEventListener('input', () => { store.set('idp.countdown', { title: title.value, when: when.value }); tick(); });
    const iv = setInterval(tick, 250); tick();
    host.append(h('section', { class: 'card center' }, head, grid, sub), h('section', { class: 'card' }, h('label', { class: 'field' }, h('span', { class: 'field-label' }, 'Event'), title), h('label', { class: 'field' }, h('span', { class: 'field-label' }, 'Date and time'), when)));
    return () => clearInterval(iv);
  },
};

const worldClock: WidgetTool = {
  kind: 'widget', section: 'util', group: 'Time', id: 'world-clock', name: 'World Clock', icon: I.globe, desc: 'Live clocks for the cities you choose, with their offset from your time', keywords: 'world clock time zones cities current time international',
  mount(host) {
    let zones = store.get<string[]>('idp.worldclock', ['local', 'America/New_York', 'Europe/London', 'Asia/Kolkata', 'Asia/Tokyo']);
    const list = h('div', { class: 'wc-list', id: 'wc-list' });
    const sel = h('select', { class: 'input', id: 'wc-add', 'aria-label': 'Add a city' }, ...ZONES.map(([v, l]) => h('option', { value: v }, l)));
    const draw = () => {
      const now = Date.now(); const here = offsetMin(now, tzOf('local'));
      list.replaceChildren(...zones.map((z, i) => {
        const tz = tzOf(z); const off = offsetMin(now, tz); const hr = new Date(wall(now, tz)).getUTCHours(); const rel = (off - here) / 60;
        return h('div', { class: 'wc-row', 'data-zone': z },
          h('div', { class: 'wc-city' }, h('div', { class: 'wc-name' }, `${hr >= 6 && hr < 18 ? '☀️' : '🌙'} ${zoneName(z)}`), h('div', { class: 'muted small' }, `${showIn(now, tz, { weekday: 'short', day: 'numeric', month: 'short' })} · ${fmtOffset(off)}${z === 'local' ? '' : ` · ${rel === 0 ? 'same as you' : `${rel > 0 ? '+' : '−'}${num(Math.abs(rel), 2)} h`}`}`)),
          h('div', { class: 'wc-time' }, showIn(now, tz, { hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' })),
          h('button', { class: 'icon-btn', 'aria-label': `Remove ${zoneName(z)}`, onclick: () => { zones.splice(i, 1); store.set('idp.worldclock', zones); draw(); } }, '×'));
      }));
    };
    const add = btn('Add', 'wc-add-btn', 'secondary', () => { if (!zones.includes(sel.value)) { zones = [...zones, sel.value]; store.set('idp.worldclock', zones); draw(); } });
    const iv = setInterval(draw, 1000); draw();
    host.append(h('section', { class: 'card' }, list), h('section', { class: 'card' }, h('div', { class: 'row' }, sel, add)));
    return () => clearInterval(iv);
  },
};

export const UTIL_TIME: (LiveTool | WidgetTool)[] = [unixTs, timeCalc, dateDiff, tzConvert, worldClock, weekNumber, isoFmt, relTime, countdown, durationCalc, workDays, addDays, stopwatch, countdownTimer, pomodoro, ageCalc];
