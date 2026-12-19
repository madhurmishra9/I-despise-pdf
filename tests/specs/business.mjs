// Business tools. Documents are opened with pdf.js in Node: the text on each page, the page
// count and page size are checked against totals worked out here from the same line items.
// Calculators are checked against the textbook formulas, computed independently below.
import { join } from 'node:path';
import * as pdfjsLib from 'pdfjs-dist/legacy/build/pdf.mjs';
import { eq, has, lacks, ok, match } from './_assert.mjs';

const usd = (v) => new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(v);
const gbp = (v) => new Intl.NumberFormat('en-US', { style: 'currency', currency: 'GBP', minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(v);
const usdAuto = (v) => new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(v);
const pct = (v, d = 2) => `${Number(v.toFixed(d))}%`;
const A4 = [595.28, 841.89], LETTER = [612, 792], ROLL_W = 226.77;

async function pdf(r) {
  const f = r.file(0); eq(f.mime, 'application/pdf'); ok(f.bytes.subarray(0, 5).toString() === '%PDF-', 'starts with %PDF-');
  const task = pdfjsLib.getDocument({ data: new Uint8Array(f.bytes), disableFontFace: true, useSystemFonts: false, standardFontDataUrl: join(process.cwd(), 'node_modules', 'pdfjs-dist', 'standard_fonts') + '/' });
  const d = await task.promise; const pages = [];
  for (let i = 1; i <= d.numPages; i++) {
    const p = await d.getPage(i); const [x0, y0, x1, y1] = p.view;
    pages.push({ w: +(x1 - x0).toFixed(2), h: +(y1 - y0).toFixed(2), text: (await p.getTextContent()).items.map((x) => x.str).join(' ').replace(/\s+/g, ' ') });
  }
  await task.destroy();
  return { name: f.name, pages, text: pages.map((p) => p.text).join('\n'), n: pages.length };
}
const size = (p, [w, h]) => ok(Math.abs(p.w - w) < 0.5 && Math.abs(p.h - h) < 0.5, `page is ${p.w}×${p.h}, wanted ${w}×${h}`);
const preview = (r) => { const im = r.image(0); eq(im.type, 'image/png'); ok(im.w > 200 && im.h > 200, `preview ${im.w}×${im.h}`); };
const hasI = (t, s, w) => has(t.toUpperCase(), s.toUpperCase(), w);
const vector = (r) => ok(!r.of('note').some((n) => /drawn as images/.test(n.text)), 'text stays selectable');

// The invoice's default items: Website design 1×2400, Logo 1×650, Hosting 12×25, Edits 6.5×80.
const SUB = 2400 + 650 + 12 * 25 + 6.5 * 80; // 3870
const many = Array.from({ length: 90 }, (_, i) => `Line item ${i + 1} | ${(i % 4) + 1} | ${(10 + i).toFixed(2)}`).join('\n');
const manySub = Array.from({ length: 90 }, (_, i) => ((i % 4) + 1) * (10 + i)).reduce((a, b) => a + b, 0);

export default {
  'invoice-generator': [
    { sample: true, opts: { number: 'INV-2077', date: '2026-12-01', due: '2026-12-15', cur: 'USD', tax: 20 }, check: async (r) => {
      eq(r.stat('Subtotal'), usd(SUB)); eq(r.stat('VAT'), usd(SUB * 0.2)); eq(r.stat('Total'), usd(SUB * 1.2)); eq(r.stat('Items'), '4');
      const p = await pdf(r); eq(p.n, 1); size(p.pages[0], A4); eq(p.name, 'invoice-INV-2077.pdf'); vector(r); preview(r);
      for (const s of ['INVOICE', 'INV-2077', '1 Dec 2026', '15 Dec 2026', 'Northwind Studio Ltd', 'Contoso Retail Ltd', 'Website design', 'Hosting (12 months)', '$2,400.00', '$300.00', '$520.00', usd(SUB), 'VAT (20%)', usd(SUB * 1.2), 'Payment details', 'Thank you for your business!']) hasI(p.text, s, 'invoice PDF');
      lacks(p.text, 'Page 1 of'); lacks(p.text, 'PAID');
    } },
    // Per-line tax rates, a % discount spread over the lines, untaxed shipping, fully paid.
    { text: 'Consulting | 1 | 100 | 20\nBooks | 2 | 50 | 5', opts: { discType: 'pct', discount: 10, shipping: 10, paid: 212.5 }, check: async (r) => {
      // sub 200, discount 20 → each line at 90%: tax 100·.9·.2 + 100·.9·.05 = 22.50; 180 + 22.50 + 10 = 212.50
      eq(r.stat('Subtotal'), '$200.00'); eq(r.stat('VAT'), '$22.50'); eq(r.stat('Total'), '$212.50'); eq(r.stat('Balance due'), '$0.00');
      const p = await pdf(r); vector(r);
      for (const s of ['Discount (10%)', '–$20.00', 'Shipping', '$10.00', 'Amount paid', 'Balance due', 'PAID', '20%', '5%']) hasI(p.text, s, 'invoice PDF');
    } },
    { text: 'Widget | 3 | 9.99', opts: { discType: 'amt', discount: 5, shipping: 0, paid: 10, tax: 0 }, check: async (r) => {
      // 29.97 − 5 = 24.97, no tax; paid 10 → 14.97 due, not stamped
      eq(r.stat('Total'), '$24.97'); eq(r.stat('Balance due'), '$14.97'); lacks((await pdf(r)).text, 'PAID');
    } },
    { text: many, opts: { paid: 0, discount: 0 }, check: async (r) => {
      eq(r.stat('Items'), '90'); eq(r.stat('Subtotal'), usd(manySub));
      const p = await pdf(r); ok(p.n >= 2, `90 items span pages (${p.n})`); has(p.pages[0].text, `Page 1 of ${p.n}`); has(p.pages[p.n - 1].text, `Page ${p.n} of ${p.n}`);
      for (let i = 1; i <= 90; i++) has(p.text, `Line item ${i} `, 'every item printed');
      ok(p.pages.slice(1).every((pg) => pg.text.includes('DESCRIPTION') && pg.text.includes('AMOUNT')), 'table header repeats on each page');
      has(p.pages[p.n - 1].text, usd(manySub)); p.pages.forEach((pg) => size(pg, A4));
    } },
    { text: 'Ramen 東京 | 2 | 12', opts: { paper: 'letter', tax: 20 }, check: async (r) => {
      eq(r.stat('Total'), usd(24 * 1.2)); ok(r.of('note').some((n) => /drawn as images/.test(n.text)), 'raster note for CJK'); const p = await pdf(r); size(p.pages[0], LETTER);
    } },
    { text: 'Widget | 2 | abc', error: /Line 1: “abc” isn’t a number/ },
    { text: 'Just a description', error: /Line 1 needs a price/ },
    { text: '# only a comment', error: /at least one item/ },
  ],
  'receipt-generator': [
    { sample: true, opts: { number: 'R-0042', date: '2026-12-18', method: 'Cash', tendered: 20 }, check: async (r) => {
      const total = 2 * 3.4 + 2 * 2.8 + 3.95; // 16.35
      eq(r.stat('Total paid'), gbp(total)); eq(r.stat('Change'), gbp(20 - total)); eq(r.stat('Items'), '5');
      const p = await pdf(r); eq(p.n, 1); ok(Math.abs(p.pages[0].w - ROLL_W) < 0.5, `roll width ${p.pages[0].w}`); ok(p.pages[0].h < 841, 'roll is cut to length'); vector(r); preview(r);
      for (const s of ['RECEIPT', 'R-0042', '18 Dec 2026', 'Corner Café', 'Flat white', '£6.80', 'Cash given', '£20.00', 'Change', '£3.65', 'PAID', 'Thank you! Please come again.']) hasI(p.text, s, 'receipt PDF');
    } },
    { opts: { tendered: 10 }, error: /less than the total/ },
    { opts: { method: 'Card', paper: 'a4', tax: 20 }, check: async (r) => {
      eq(r.stat('Total paid'), gbp(16.35 * 1.2)); const p = await pdf(r); size(p.pages[0], A4); has(p.text, 'Card'); lacks(p.text, 'Change');
    } },
  ],
  'quote-estimate-generator': [
    { sample: true, opts: { kind: 'ESTIMATE', number: 'EST-9', date: '2026-12-18', due: '2027-01-17', tax: 0 }, check: async (r) => {
      eq(r.stat('Total'), usd(SUB));
      const p = await pdf(r); vector(r); for (const s of ['ESTIMATE', 'EST-9', 'Valid until', '17 Jan 2027', 'Prepared for', 'Accepted by (name and signature)', '50% deposit']) hasI(p.text, s, 'quote PDF');
    } },
    { opts: { kind: 'QUOTATION' }, check: async (r) => has((await pdf(r)).text, 'QUOTATION') },
  ],
  'simple-bill-generator': [
    { sample: true, opts: { number: '1001' }, check: async (r) => {
      eq(r.stat('Total'), gbp(16.35)); const p = await pdf(r); ok(Math.abs(p.pages[0].w - ROLL_W) < 0.5, 'roll'); has(p.text, 'BILL'); lacks(p.text, 'PAID'); eq(p.name, 'simple-1001.pdf');
    } },
    { text: Array.from({ length: 60 }, (_, i) => `Item ${i + 1} | 1 | 1.00`).join('\n'), check: async (r) => {
      // A roll never splits: one long page
      eq(r.stat('Total'), gbp(60)); const p = await pdf(r); eq(p.n, 1); ok(p.pages[0].h > 841, `long roll ${p.pages[0].h}`); has(p.text, 'Item 60');
    } },
  ],
  'expense-report': [
    { sample: true, opts: { period: 'March 2025', advance: 100 }, check: async (r) => {
      const total = 86.4 + 42.15 + 129 + 18.6 + 54.99; // 331.14
      eq(r.stat('Total expenses'), gbp(total)); eq(r.stat('To reimburse'), gbp(total - 100)); eq(r.stat('Expenses'), '5');
      const t = r.table(0); eq(t.rows.map((x) => x.join('=')).join(';'), `Lodging=£129.00;Travel=${gbp(86.4 + 18.6)};Supplies=£54.99;Meals=£42.15`);
      const p = await pdf(r); vector(r); for (const s of ['EXPENSE REPORT', 'Sam Patel', '3 Mar 2025', 'Train London–Leeds return', 'Less advance', 'To reimburse', gbp(total - 100), 'By category', 'Approved by']) hasI(p.text, s, 'expense PDF');
    } },
    { opts: { advance: 400 }, check: (r) => eq(r.stat('To repay'), gbp(400 - 331.14)) },
    { text: 'Taxi | 12.50\nMeals | Lunch | 8', check: (r) => { eq(r.stat('Total expenses'), '£20.50'); eq(r.table(0).rows.map((x) => x[0]).join(','), 'Other,Meals'); } },
    { text: 'Taxi', error: /needs at least a description and an amount/ },
  ],
  'packing-slip': [
    { sample: true, opts: { number: '#10452', tracking: 'AB123456789GB' }, check: async (r) => {
      eq(r.stat('Lines'), '3'); eq(r.stat('Items shipped'), '5'); eq(r.stat('Back-ordered'), '1');
      const p = await pdf(r); vector(r); for (const s of ['PACKING SLIP', '#10452', 'AB123456789GB', 'NW-MUG-01', 'Enamel mug', 'Back-ordered', 'Enamel mug: 1', 'Packed by']) hasI(p.text, s, 'packing PDF');
      lacks(p.text, '$'); lacks(p.text, '£');
    } },
    { text: 'Poster | 2', check: (r) => { eq(r.stat('Items shipped'), '2'); eq(r.stat('Back-ordered'), '0'); } },
  ],
  'timesheet-to-invoice': [
    { sample: true, opts: { number: 'INV-0042', rate: 85, round: '0', tax: 0 }, check: async (r) => {
      // 2.5 + 3.5 + 1.25 + 5.75 at £85 = 13 h → £1,105, plus 2 h at £120 = £240
      eq(r.stat('Total hours'), '15'); eq(r.stat('Subtotal'), gbp(1345)); eq(r.stat('Total'), gbp(1345)); eq(r.stat('Entries'), '5');
      const p = await pdf(r); vector(r); for (const s of ['INVOICE', 'Discovery workshop', '2.5', '5.75', '£120.00', '£240.00', 'Total hours', gbp(1345)]) hasI(p.text, s, 'timesheet PDF');
    } },
    { opts: { round: '0.5', tax: 20 }, check: (r) => {
      // 1:15 → 1.5 and 5:45 → 6: 13.5 h at 85 + 240 = 1387.50, +20%
      eq(r.stat('Total hours'), '15.5'); eq(r.stat('Subtotal'), gbp(1387.5)); eq(r.stat('Total'), gbp(1387.5 * 1.2));
    } },
    { text: 'Night shift | 22:00-02:30', opts: { round: '0', tax: 0 }, check: (r) => { eq(r.stat('Total hours'), '4.5'); eq(r.stat('Total'), gbp(4.5 * 85)); } },
    { text: '2025-03-01 | Task | soon', error: /“soon” isn’t a number/ },
  ],
  'purchase-order-generator': { sample: true, opts: { number: 'PO-7', payterms: 'Net 45' }, check: async (r) => {
    eq(r.stat('Total'), usd(SUB * 1.2)); const p = await pdf(r); for (const s of ['PURCHASE ORDER', 'PO-7', 'Vendor', 'Ship to', 'Goods In, Unit 4', 'Net 45', 'Authorised by']) hasI(p.text, s, 'PO PDF');
  } },
  'proforma-invoice': { sample: true, opts: { incoterms: 'CIF Rotterdam' }, check: async (r) => {
    const p = await pdf(r); for (const s of ['PROFORMA INVOICE', 'PF-0001', 'CIF Rotterdam', 'United Kingdom', 'Delivery', 'not a demand for payment']) hasI(p.text, s, 'proforma PDF');
  } },
  'credit-note': { sample: true, opts: { orig: 'INV-0099' }, check: async (r) => {
    eq(r.stat('Total credit'), usd(SUB * 1.2)); const p = await pdf(r); for (const s of ['CREDIT NOTE', 'CN-0001', 'Original invoice', 'INV-0099', 'Total credit', 'damaged in transit']) hasI(p.text, s, 'credit note PDF');
  } },

  // ---------- calculators ----------
  'profit-margin-calculator': [
    { check: (r) => { eq(r.stat('Profit per unit'), usdAuto(40)); eq(r.stat('Margin'), '40%'); eq(r.stat('Markup'), pct((40 / 60) * 100)); } },
    { opts: { mode: 'price', cost: 60, target: 25, qty: 10 }, check: (r) => { eq(r.stat('Selling price'), usdAuto(80)); eq(r.stat('Margin'), '25%'); eq(r.stat('Total profit'), usdAuto(200)); } },
    { opts: { mode: 'margin', price: 50, qty: 0 }, check: (r) => { eq(r.stat('Margin'), '-20%'); has(r.all(), 'below cost'); } },
    { opts: { price: 0 }, error: /more than zero/ },
  ],
  'markup-calculator': [
    { check: (r) => { eq(r.stat('Selling price'), usdAuto(65)); eq(r.stat('Margin'), pct((15 / 65) * 100)); eq(r.table(0).rows.find((x) => x[0] === '50%')[2], pct((50 / 150) * 100)); } },
    { opts: { mode: 'markup', cost: 40, price: 100 }, check: (r) => { eq(r.stat('Markup'), '150%'); eq(r.stat('Margin'), '60%'); } },
  ],
  'break-even-calculator': [
    { check: (r) => { eq(r.stat('Break-even units'), '500'); eq(r.stat('Break-even revenue'), usdAuto(25000)); eq(r.stat('Contribution margin'), '40%'); ok(r.of('node').some((n) => n.html.includes('<svg')), 'chart'); } },
    { opts: { fixed: 1000, price: 7, variable: 4, target: 500 }, check: (r) => { eq(r.stat('Break-even units'), '334'); eq(r.stat('Units for target'), '500'); has(r.all(), '333.33'); } },
    { opts: { variable: 7 }, error: /never break even/ },
  ],
  'revenue-calculator': { check: (r) => {
    const r0 = 1200 * 25 * 0.98; const per = Array.from({ length: 12 }, (_, i) => r0 * 1.05 ** i); const tot = per.reduce((a, b) => a + b, 0);
    eq(r.stat('Gross revenue'), usdAuto(30000)); eq(r.stat('Net revenue'), usdAuto(r0)); eq(r.stat('Total over 12 months'), usdAuto(tot)); eq(r.stat('Month 12'), usdAuto(per[11])); eq(r.table(0).rows.length, 12);
  } },
  'commission-calculator': [
    { check: (r) => eq(r.stat('Commission'), usdAuto(1250)) },
    { opts: { mode: 'marginal', base: 2000 }, check: (r) => { eq(r.stat('Commission'), usdAuto(10000 * 0.03 + 15000 * 0.05)); eq(r.stat('Total pay'), usdAuto(3050)); eq(r.stat('Effective rate'), '4.2%'); eq(r.table(0).rows.length, 2); } },
    { opts: { mode: 'whole' }, check: (r) => eq(r.stat('Commission'), usdAuto(1250)) },
    { opts: { mode: 'marginal', sales: 60000 }, check: (r) => eq(r.stat('Commission'), usdAuto(300 + 40000 * 0.05 + 10000 * 0.07)) },
    { opts: { tiers: 'lots: many' }, error: /Tier 1/ },
  ],
  'hourly-to-annual-salary': [
    { check: (r) => { eq(r.stat('Annual'), usdAuto(52000)); eq(r.table(0).rows.find((x) => x[0] === 'Month')[1], usdAuto(52000 / 12)); } },
    { opts: { from: 'year', amount: 78000, hours: 37.5, weeks: 52 }, check: (r) => eq(r.stat('Hourly'), usdAuto(78000 / (37.5 * 52))) },
  ],
  'roi-calculator': [
    { check: (r) => { eq(r.stat('ROI'), '50%'); eq(r.stat('Gain'), usdAuto(500)); eq(r.stat('Annualised'), pct((Math.sqrt(1.5) - 1) * 100)); eq(r.stat('Multiple'), '1.5×'); } },
    { opts: { cost: 0 }, error: /more than zero/ },
  ],
  'roas-calculator': [
    { check: (r) => { eq(r.stat('ROAS'), '5×'); eq(r.stat('As a percentage'), '500%'); eq(r.stat('Break-even ROAS'), '2.5×'); eq(r.stat('Profit after ads'), usdAuto(1000)); eq(r.note(0).kind, 'ok'); } },
    { opts: { rev: 2000 }, check: (r) => { eq(r.stat('Profit after ads'), usdAuto(-200)); eq(r.note(0).kind, 'warn'); } },
  ],
  'conversion-rate-calculator': [
    { check: (r) => { eq(r.stat('Conversion rate'), '2.5%'); eq(r.stat('Revenue per visitor'), usdAuto(1.5)); eq(r.stat('Conversions needed'), '300'); eq(r.stat('Extra revenue'), usdAuto(3000)); } },
    { opts: { conv: 20000 }, error: /more conversions than visitors/ },
  ],
  'ctr-calculator': [
    { check: (r) => { eq(r.stat('CTR'), '2.5%'); eq(r.stat('Impressions per click'), '40'); } },
    { opts: { mode: 'clicks', rate: 1.2 }, check: (r) => eq(r.stat('Expected clicks'), '600') },
  ],
  'cpm-calculator': [
    { check: (r) => { eq(r.stat('CPM'), usdAuto(2.5)); eq(r.stat('Cost per impression'), '$0.00250'); } },
    { opts: { mode: 'cost', imp: 1000000, cpm: 4 }, check: (r) => eq(r.stat('Total cost'), usdAuto(4000)) },
    { opts: { mode: 'imp', cost: 750, cpm: 3 }, check: (r) => eq(r.stat('Impressions'), '250,000') },
  ],
  'cpc-calculator': { check: (r) => { eq(r.stat('CPC'), usdAuto(0.4)); eq(r.stat('CTR'), '2.5%'); eq(r.stat('CPM'), usdAuto(10)); } },
  'freelance-rate-calculator': { check: (r) => {
    const weeks = 52 - 5 - 10 / 5, billH = weeks * 40 * 0.7, need = (60000 / 0.75 + 8000) * 1.1, rate = need / billH;
    eq(r.stat('Hourly rate'), usdAuto(rate)); eq(r.stat('Day rate'), usdAuto(rate * 8)); eq(r.stat('Revenue needed'), usdAuto(need));
    match(r.table(0).rows.find((x) => x[0] === 'Billable hours a year')[1], /^1,260$/);
  } },
};
