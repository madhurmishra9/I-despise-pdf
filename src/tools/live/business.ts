// Business tools: invoices and other documents as real PDFs, plus everyday business maths.
import { renderDoc, type DocSpec } from '../../lib/bizdoc';
import { canvasToBlob, openPdf, renderPage } from '../../lib/pdfjs';
import { I } from '../icons';
import type { Block, Field, LiveTool } from '../types';

type Opts = Record<string, any>;
import { fArea, fColor, fDate, fNum, fSel, fSeg, fText, fail, formTool, need, note, num, stats, table, textTool, today } from './kit';
import { CURRENCIES, lineChart, money } from './util-money';

const S = 'business' as const;
const F = (d: Parameters<typeof formTool>[1]) => formTool(S, d);

// ---------- shared ----------
const dp = (cur: string) => (cur === 'JPY' || cur === 'KRW' ? 0 : 2);
/** Round to the currency's smallest unit, halves away from zero. */
export const roundCur = (v: number, cur: string) => { const f = 10 ** dp(cur); return (Math.sign(v) * Math.round(Math.abs(v) * f + 1e-9)) / f; };
export function pnum(s: string, where: string): number {
  const t = String(s ?? '').trim(); if (!t) return NaN;
  let x = t.replace(/[^\d.,\-]/g, '');
  if (x.includes(',') && x.includes('.')) x = x.replace(/,/g, ''); else if (/,\d{1,2}$/.test(x)) x = x.replace(',', '.'); else x = x.replace(/,/g, '');
  const v = Number(x); if (!x || !Number.isFinite(v)) fail(`${where}: “${t}” isn’t a number`); return v;
}
export const splitRows = (s: string) => s.split('\n').map((l, i) => ({ n: i + 1, cells: l.split(/\s*[|\t]\s*/).map((c) => c.trim()) })).filter((r) => r.cells.some(Boolean) && !r.cells[0].startsWith('#'));
export const fmtDate = (iso: string) => { if (!iso) return ''; const [y, m, d] = iso.split('-').map(Number); return new Date(y, m - 1, d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }); };
const pct = (v: number, d = 2) => `${Number(v.toFixed(d))}%`;
const dec = (v: number, d = 2) => Number(v.toFixed(d)).toLocaleString('en-US', { maximumFractionDigits: d });
const sanitizeName = (s: string) => String(s || 'document').replace(/[^\w.-]+/g, '-').replace(/^-+|-+$/g, '') || 'document';

type Line = { desc: string; qty: number; price: number; tax: number | null; amount: number };
export function parseItems(s: string, cur: string): Line[] {
  return splitRows(s).map(({ n, cells }) => {
    const [desc, a, b, c] = cells; const where = `Line ${n}`;
    if (cells.length < 2 || !cells[1]) fail(`${where} needs a price: “Description | Qty | Price”`);
    const qty = cells.length >= 3 ? pnum(a, where) : 1; const price = cells.length >= 3 ? pnum(b, where) : pnum(a, where);
    if (!Number.isFinite(qty) || !Number.isFinite(price)) fail(`${where} needs a quantity and a price`);
    const tax = c ? pnum(c, where) : null;
    return { desc: desc || '(item)', qty, price, tax, amount: roundCur(qty * price, cur) };
  });
}
export type Totals = { sub: number; disc: number; tax: number; ship: number; total: number; paid: number; due: number; perLine: boolean };
export function totals(items: Line[], o: Opts, cur: string): Totals {
  const sub = roundCur(items.reduce((a, x) => a + x.amount, 0), cur);
  const disc = roundCur(o.discType === 'amt' ? Math.min(sub, Number(o.discount) || 0) : sub * ((Number(o.discount) || 0) / 100), cur);
  const perLine = items.some((x) => x.tax !== null); const share = sub ? (sub - disc) / sub : 0;
  const tax = roundCur(perLine ? items.reduce((a, x) => a + x.amount * share * ((x.tax ?? Number(o.tax) ?? 0) / 100), 0) : (sub - disc) * ((Number(o.tax) || 0) / 100), cur);
  const ship = roundCur(Number(o.shipping) || 0, cur); const total = roundCur(sub - disc + tax + ship, cur); const paid = roundCur(Number(o.paid) || 0, cur);
  return { sub, disc, tax, ship, total, paid, due: roundCur(total - paid, cur), perLine };
}
const totalRows = (t: Totals, o: Opts, cur: string, final = 'Total') => {
  const m = (v: number) => money(v, cur, dp(cur)); const rows: DocSpec['totals'] = [{ label: 'Subtotal', value: m(t.sub) }];
  if (t.disc) rows.push({ label: `Discount${o.discType === 'amt' ? '' : ` (${Number(o.discount)}%)`}`, value: `–${m(t.disc)}` });
  if (t.tax || Number(o.tax)) rows.push({ label: `${o.taxLabel || 'Tax'}${t.perLine ? '' : ` (${Number(o.tax) || 0}%)`}`, value: m(t.tax) });
  if (t.ship) rows.push({ label: 'Shipping', value: m(t.ship) });
  rows.push({ label: final, value: m(t.total), strong: true });
  if (t.paid) { rows.push({ label: 'Amount paid', value: `–${m(t.paid)}` }); rows.push({ label: 'Balance due', value: m(t.due), strong: true }); }
  return rows;
};
async function finish(spec: DocSpec, fileName: string, summary: [string, string | number][], extra: Block[] = []): Promise<Block[]> {
  const r = await renderDoc(spec);
  const doc = await openPdf(r.bytes); const c = await renderPage(doc, 1, spec.paper === 'roll' ? 2.4 : 1.4); const png = await canvasToBlob(c, 'image/png'); void (doc as unknown as { destroy?: () => Promise<void> }).destroy?.();
  return [{ t: 'file', output: { name: `${sanitizeName(fileName)}.pdf`, mime: 'application/pdf', bytes: r.bytes }, label: `PDF · ${r.pages} page${r.pages === 1 ? '' : 's'}` },
    stats(summary), { t: 'image', blob: png, name: `${sanitizeName(fileName)}-preview.png`, label: 'Preview (page 1)', width: c.width, height: c.height }, ...extra,
    ...(r.vector ? [] : [note('Some characters aren’t in the standard PDF fonts, so pages were drawn as images (text can’t be selected).')])];
}
const curSel = (def = 'USD') => fSel('cur', 'Currency', CURRENCIES, def);
const paperSel = (def = 'a4', roll = false) => fSeg('paper', 'Paper', [['a4', 'A4'], ['letter', 'Letter'], ...(roll ? [['roll', '80 mm roll'] as [string, string]] : [])], def);
const FROM = 'Northwind Studio Ltd\n12 High Street, London EC1A 1BB\nhello@northwind.example · +44 20 7946 0000\nVAT GB123456789';
const TO = 'Contoso Retail Ltd\nAttn: Accounts Payable\n34 Market Road\nManchester M1 2AB';
const ITEMS = 'Website design | 1 | 2400\nLogo refresh | 1 | 650\nHosting (12 months) | 12 | 25\nContent edits (hours) | 6.5 | 80';
const pricedFields = (o: { tax?: number; taxLabel?: string } = {}): Field[] => [curSel(), fText('taxLabel', 'Tax name', o.taxLabel ?? 'VAT'), fNum('tax', 'Tax rate (%)', o.tax ?? 20, { min: 0, max: 100, step: 0.01, help: 'Or add a 4th column per line: Description | Qty | Price | Tax %' }), fSeg('discType', 'Discount as', [['pct', '%'], ['amt', 'Amount']]), fNum('discount', 'Discount', 0, { min: 0, step: 0.01 }), fNum('shipping', 'Shipping', 0, { min: 0, step: 0.01 })];
const itemRows = (items: Line[], cur: string, withTax: boolean) => items.map((x) => [x.desc, dec(x.qty, 3), money(x.price, cur, dp(cur)), ...(withTax ? [x.tax === null ? '' : pct(x.tax)] : []), money(x.amount, cur, dp(cur))]);
const itemCols = (withTax: boolean, qty = 'Qty'): DocSpec['columns'] => [{ label: 'Description', w: withTax ? 44 : 50 }, { label: qty, w: 10, align: 'r' }, { label: 'Unit price', w: 18, align: 'r' }, ...(withTax ? [{ label: 'Tax', w: 9, align: 'r' as const }] : []), { label: 'Amount', w: 19, align: 'r' }];
const ITEMS_HELP = 'One item per line: Description | Qty | Price (tabs from a spreadsheet work too)';

type DocKind = { id: string; name: string; desc: string; icon: string; keywords: string; title: string; numLabel: string; numDef: string; extra: Field[]; build: (items: Line[], t: Totals, o: Opts) => Partial<DocSpec> & { final?: string }; paid?: boolean; due?: string; to?: string };
function pricedDoc(k: DocKind): LiveTool {
  return textTool(S, { id: k.id, name: k.name, desc: k.desc, icon: k.icon, group: 'Documents', keywords: k.keywords, rows: 6, mono: true, label: ITEMS_HELP, sample: ITEMS, action: 'Create PDF',
    fields: [fArea('from', 'From (your business)', FROM), fArea('to', k.to ?? 'Bill to', TO), fText('number', k.numLabel, k.numDef), fDate('date', 'Date', today()), ...(k.due ? [fDate('due', k.due, today(14))] : []), ...pricedFields(), ...(k.paid ? [fNum('paid', 'Amount already paid', 0, { min: 0, step: 0.01 })] : []), ...k.extra, paperSel(), fColor('accent', 'Accent colour', '#1f4e9e')],
    fn: async (s, o) => {
      const cur = o.cur; const items = parseItems(s, cur); if (!items.length) fail('Add at least one item');
      const t = totals(items, o, cur); const b = k.build(items, t, o); const withTax = t.perLine;
      const spec: DocSpec = { title: k.title, from: o.from, parties: [{ label: k.to ?? 'Bill to', text: o.to }], meta: [[k.numLabel, o.number], ['Date', fmtDate(o.date)], ...(k.due ? [[k.due, fmtDate(o.due)] as [string, string]] : [])],
        columns: itemCols(withTax), rows: itemRows(items, cur, withTax), totals: totalRows(t, o, cur, b.final), sections: [], accent: o.accent, paper: o.paper, ...b };
      if (t.paid && t.due <= 0 && t.total > 0) spec.stamp = { text: 'PAID', color: '#1a7f37' };
      return finish(spec, `${k.id.split('-')[0]}-${o.number}`, [['Subtotal', money(t.sub, cur, dp(cur))], [o.taxLabel || 'Tax', money(t.tax, cur, dp(cur))], [b.final ?? 'Total', money(t.total, cur, dp(cur))], ...(t.paid ? [['Balance due', money(t.due, cur, dp(cur))] as [string, string]] : []), ['Items', items.length]]);
    } });
}
const fNotes = (def: string) => fArea('notes', 'Notes', def);
const invoice = pricedDoc({ id: 'invoice-generator', name: 'Invoice Generator', desc: 'Professional PDF invoices with tax, discounts, shipping and payment details — made on your device', icon: I.receipt, keywords: 'invoice generator pdf bill client freelance vat gst tax template',
  title: 'INVOICE', numLabel: 'Invoice no.', numDef: 'INV-0001', due: 'Due date', paid: true,
  extra: [fArea('ship', 'Ship to (optional)', ''), fNotes('Thank you for your business!'), fArea('terms', 'Terms', 'Payment due within 14 days. Late payments may incur interest.'), fArea('pay', 'Payment details', 'Bank: Example Bank · Sort code 00-00-00 · Account 12345678\nIBAN GB82 WEST 1234 5698 7654 32')],
  build: (_i, _t, o) => ({ parties: [{ label: 'Bill to', text: o.to }, { label: 'Ship to', text: o.ship }], sections: [{ label: 'Payment details', text: o.pay }, { label: 'Notes', text: o.notes }, { label: 'Terms', text: o.terms }] }) });
const quote = pricedDoc({ id: 'quote-estimate-generator', name: 'Quote / Estimate Generator', desc: 'Price quotes and estimates as PDF, with a validity date and a space for the client to accept', icon: I.fileText, keywords: 'quote estimate quotation generator pdf proposal price',
  title: 'QUOTE', numLabel: 'Quote no.', numDef: 'Q-0001', due: 'Valid until', to: 'Prepared for',
  extra: [fSeg('kind', 'Call it', [['QUOTE', 'Quote'], ['ESTIMATE', 'Estimate'], ['QUOTATION', 'Quotation']]), fNotes('Prices include all materials and labour described above.'), fArea('terms', 'Terms', '50% deposit on acceptance, balance on completion.')],
  build: (_i, _t, o) => ({ title: o.kind, sections: [{ label: 'Notes', text: o.notes }, { label: 'Terms', text: o.terms }], signatures: ['Accepted by (name and signature)', 'Date'] }) });
const proforma = pricedDoc({ id: 'proforma-invoice', name: 'Proforma Invoice', desc: 'A proforma invoice for customs, advance payment or approval — with Incoterms and country of origin', icon: I.receipt, keywords: 'proforma invoice pro forma export customs incoterms advance payment',
  title: 'PROFORMA INVOICE', numLabel: 'Proforma no.', numDef: 'PF-0001', due: 'Valid until',
  extra: [fText('incoterms', 'Incoterms', 'FOB Felixstowe'), fText('origin', 'Country of origin', 'United Kingdom'), fText('delivery', 'Estimated delivery', '4–6 weeks from payment'), fNotes('This is a proforma invoice and not a demand for payment.')],
  build: (_i, _t, o) => ({ meta: [['Proforma no.', o.number], ['Date', fmtDate(o.date)], ['Valid until', fmtDate(o.due)], ['Incoterms', o.incoterms], ['Origin', o.origin]].filter(([, v]) => v) as [string, string][], sections: [{ label: 'Delivery', text: o.delivery }, { label: 'Notes', text: o.notes }], signatures: ['Authorised signature', 'Date'] }) });
const po = pricedDoc({ id: 'purchase-order-generator', name: 'Purchase Order Generator', desc: 'Purchase orders for suppliers as PDF: vendor, ship-to, delivery date, items and approval', icon: I.box, keywords: 'purchase order po generator pdf supplier vendor procurement',
  title: 'PURCHASE ORDER', numLabel: 'PO number', numDef: 'PO-1001', due: 'Deliver by', to: 'Vendor',
  extra: [fArea('ship', 'Ship to', 'Northwind Studio Ltd\nGoods In, Unit 4\nLondon E1 6AN'), fText('payterms', 'Payment terms', 'Net 30'), fNotes('Please quote the PO number on all invoices and delivery notes.')],
  build: (_i, _t, o) => ({ parties: [{ label: 'Vendor', text: o.to }, { label: 'Ship to', text: o.ship }], meta: [['PO number', o.number], ['Date', fmtDate(o.date)], ['Deliver by', fmtDate(o.due)], ['Payment terms', o.payterms]], sections: [{ label: 'Notes', text: o.notes }], signatures: ['Authorised by', 'Date'] }) });
const credit = pricedDoc({ id: 'credit-note', name: 'Credit Note', desc: 'Credit notes (credit memos) for refunds, returns or corrections, linked to the original invoice', icon: I.receipt, keywords: 'credit note credit memo refund return invoice correction pdf',
  title: 'CREDIT NOTE', numLabel: 'Credit note no.', numDef: 'CN-0001', to: 'Customer',
  extra: [fText('orig', 'Original invoice no.', 'INV-0001'), fArea('reason', 'Reason', 'Returned items — damaged in transit.'), fNotes('The credit will be refunded to the original payment method within 5 working days.')],
  build: (_i, _t, o) => ({ meta: [['Credit note no.', o.number], ['Date', fmtDate(o.date)], ['Original invoice', o.orig]], final: 'Total credit', sections: [{ label: 'Reason', text: o.reason }, { label: 'Notes', text: o.notes }] }) });

// Receipts and simple bills: often printed on a till roll.
function tillDoc(k: { id: string; name: string; desc: string; keywords: string; title: string; numLabel: string; numDef: string; paperDef: string; receipt: boolean }): LiveTool {
  return textTool(S, { id: k.id, name: k.name, desc: k.desc, icon: I.receipt, group: 'Documents', keywords: k.keywords, rows: 6, mono: true, label: ITEMS_HELP, sample: 'Flat white | 2 | 3.40\nCroissant | 2 | 2.80\nOrange juice | 1 | 3.95', action: 'Create PDF',
    fields: [fArea('from', 'Shop / business', 'Corner Café\n5 Station Approach, Bristol BS1 6QF\nVAT GB987654321'), fArea('to', k.receipt ? 'Received from (optional)' : 'Customer (optional)', ''), fText('number', k.numLabel, k.numDef), fDate('date', 'Date', today()),
      ...(k.receipt ? [fSel('method', 'Paid by', [['Card', 'Card'], ['Cash', 'Cash'], ['Bank transfer', 'Bank transfer'], ['UPI', 'UPI'], ['Cheque', 'Cheque'], ['Other', 'Other']]), fNum('tendered', 'Cash given (for change; blank = exact)', 0, { min: 0, step: 0.01, showIf: (o) => o.method === 'Cash' })] : []),
      curSel('GBP'), fText('taxLabel', 'Tax name', 'VAT'), fNum('tax', 'Tax rate (%)', 0, { min: 0, max: 100, step: 0.01 }), fSeg('discType', 'Discount as', [['pct', '%'], ['amt', 'Amount']]), fNum('discount', 'Discount', 0, { min: 0, step: 0.01 }), fText('footer', 'Message at the bottom', 'Thank you! Please come again.'), paperSel(k.paperDef, true), fColor('accent', 'Accent colour', '#1a1a1a')],
    fn: async (s, o) => {
      const cur = o.cur; const items = parseItems(s, cur); if (!items.length) fail('Add at least one item'); const t = totals(items, { ...o, shipping: 0, paid: 0 }, cur); const m = (v: number) => money(v, cur, dp(cur));
      const rows = totalRows(t, o, cur, k.receipt ? 'Total paid' : 'Total');
      let change = 0;
      if (k.receipt && o.method === 'Cash' && Number(o.tendered) > 0) { if (o.tendered < t.total) fail('The cash given is less than the total'); change = roundCur(o.tendered - t.total, cur); rows.push({ label: 'Cash given', value: m(o.tendered) }, { label: 'Change', value: m(change) }); }
      const roll = o.paper === 'roll';
      const spec: DocSpec = { title: k.title, from: o.from, parties: [{ label: k.receipt ? 'Received from' : 'Customer', text: o.to }], meta: [[k.numLabel, o.number], ['Date', fmtDate(o.date)], ...(k.receipt ? [['Paid by', o.method] as [string, string]] : [])],
        columns: roll ? [{ label: 'Item', w: 52 }, { label: 'Qty', w: 14, align: 'r' }, { label: 'Amount', w: 34, align: 'r' }] : itemCols(t.perLine),
        rows: roll ? items.map((x) => [x.desc, dec(x.qty, 3), m(x.amount)]) : itemRows(items, cur, t.perLine), totals: rows, sections: [], footer: o.footer, accent: o.accent, paper: o.paper,
        stamp: k.receipt ? { text: 'PAID', color: '#1a7f37' } : undefined };
      return finish(spec, `${k.id.split('-')[0]}-${o.number}`, [['Subtotal', m(t.sub)], [o.taxLabel || 'Tax', m(t.tax)], [k.receipt ? 'Total paid' : 'Total', m(t.total)], ...(change ? [['Change', m(change)] as [string, string]] : []), ['Items', items.reduce((a, x) => a + x.qty, 0)]]);
    } });
}
const receipt = tillDoc({ id: 'receipt-generator', name: 'Receipt Generator', desc: 'Payment receipts as PDF — A4 or an 80 mm till roll — with tax, payment method and change', keywords: 'receipt generator pdf payment proof cash card till', title: 'RECEIPT', numLabel: 'Receipt no.', numDef: 'R-0001', paperDef: 'roll', receipt: true });
const bill = tillDoc({ id: 'simple-bill-generator', name: 'Simple Bill Generator', desc: 'Quick shop bills (cash memos) for small businesses, on A4 or an 80 mm roll', keywords: 'simple bill generator cash memo shop bill estimate small business', title: 'BILL', numLabel: 'Bill no.', numDef: '1001', paperDef: 'roll', receipt: false });

const packing = textTool(S, { id: 'packing-slip', name: 'Packing Slip', desc: 'Packing slips (delivery notes) listing what’s in the box — no prices — as PDF', icon: I.box, group: 'Documents', keywords: 'packing slip delivery note dispatch note shipping list pdf',
  rows: 6, mono: true, label: 'One item per line: SKU | Item | Qty ordered | Qty shipped', sample: 'NW-TEE-M | Organic T-shirt, medium, navy | 3 | 3\nNW-MUG-01 | Enamel mug | 2 | 1\nNW-CARD | Gift card | 1 | 1', action: 'Create PDF',
  fields: [fArea('from', 'From', FROM), fArea('to', 'Ship to', 'Jane Doe\n7 Elm Grove\nLeeds LS6 2AB'), fText('number', 'Order no.', '#10452'), fDate('date', 'Ship date', today()), fText('carrier', 'Carrier', 'Royal Mail Tracked 48'), fText('tracking', 'Tracking no.', ''), fNum('packages', 'Packages', 1, { min: 1 }), fArea('notes', 'Notes', 'The enamel mug is back-ordered and will follow separately.'), paperSel(), fColor('accent', 'Accent colour', '#1f4e9e')],
  fn: async (s, o) => {
    const rows = splitRows(s).map(({ n, cells }) => { const [sku = '', item = '', ord = '', shp = ''] = cells.length === 2 ? ['', cells[0], cells[1], ''] : cells.length === 3 ? ['', ...cells] : cells; const q = pnum(ord || '1', `Line ${n}`); const sh = shp ? pnum(shp, `Line ${n}`) : q; return { sku, item, q, sh }; });
    if (!rows.length) fail('Add at least one item');
    const ordered = rows.reduce((a, r) => a + r.q, 0), shipped = rows.reduce((a, r) => a + r.sh, 0); const back = rows.filter((r) => r.sh < r.q);
    const spec: DocSpec = { title: 'PACKING SLIP', from: o.from, parties: [{ label: 'Ship to', text: o.to }], meta: [['Order no.', o.number], ['Ship date', fmtDate(o.date)], ['Carrier', o.carrier], ['Tracking', o.tracking], ['Packages', String(o.packages)]].filter(([, v]) => v) as [string, string][],
      columns: [{ label: 'SKU', w: 20 }, { label: 'Item', w: 50 }, { label: 'Ordered', w: 15, align: 'r' }, { label: 'Shipped', w: 15, align: 'r' }], rows: rows.map((r) => [r.sku, r.item, dec(r.q), dec(r.sh)]),
      totals: [{ label: 'Items ordered', value: dec(ordered) }, { label: 'Items shipped', value: dec(shipped), strong: true }], sections: [{ label: 'Back-ordered', text: back.map((r) => `${r.item}: ${dec(r.q - r.sh)}`).join('\n') }, { label: 'Notes', text: o.notes }], signatures: ['Packed by', 'Checked by'], accent: o.accent, paper: o.paper };
    return finish(spec, `packing-slip-${o.number}`, [['Lines', rows.length], ['Items shipped', dec(shipped)], ['Back-ordered', dec(ordered - shipped)]]);
  } });

const expenses = textTool(S, { id: 'expense-report', name: 'Expense Report', desc: 'Turn a list of expenses into a tidy PDF report with category totals and the amount to reimburse', icon: I.money, group: 'Documents', keywords: 'expense report reimbursement claim travel expenses pdf receipts',
  rows: 7, mono: true, label: 'One expense per line: Date | Category | Description | Amount', sample: '2025-03-03 | Travel | Train London–Leeds return | 86.40\n2025-03-03 | Meals | Client lunch (2 people) | 42.15\n2025-03-04 | Lodging | Hotel, 1 night | 129.00\n2025-03-04 | Travel | Taxi to client site | 18.60\n2025-03-05 | Supplies | Printer paper and toner | 54.99', action: 'Create PDF',
  fields: [fText('employee', 'Employee', 'Sam Patel'), fText('dept', 'Department', 'Sales'), fText('purpose', 'Purpose', 'Client visits, Leeds'), fText('period', 'Period', 'March 2025'), fDate('date', 'Report date', today()), curSel('GBP'), fNum('advance', 'Advance already received', 0, { min: 0, step: 0.01 }), fArea('company', 'Company', 'Northwind Studio Ltd'), paperSel(), fColor('accent', 'Accent colour', '#1f4e9e')],
  fn: async (s, o) => {
    const cur = o.cur; const m = (v: number) => money(v, cur, dp(cur));
    const rows = splitRows(s).map(({ n, cells }) => { if (cells.length < 2) fail(`Line ${n} needs at least a description and an amount`); const amt = pnum(cells[cells.length - 1], `Line ${n}`); const [date = '', cat = 'Other', desc = ''] = cells.length >= 4 ? cells : cells.length === 3 ? ['', cells[0], cells[1]] : ['', 'Other', cells[0]]; return { date, cat: cat || 'Other', desc, amt: roundCur(amt, cur) }; });
    if (!rows.length) fail('Add at least one expense');
    const total = roundCur(rows.reduce((a, r) => a + r.amt, 0), cur); const adv = roundCur(Number(o.advance) || 0, cur); const due = roundCur(total - adv, cur);
    const byCat = new Map<string, number>(); rows.forEach((r) => byCat.set(r.cat, roundCur((byCat.get(r.cat) ?? 0) + r.amt, cur)));
    const spec: DocSpec = { title: 'EXPENSE REPORT', from: o.company, parties: [{ label: 'Employee', text: [o.employee, o.dept].filter(Boolean).join('\n') }, { label: 'Purpose', text: [o.purpose, o.period].filter(Boolean).join('\n') }], meta: [['Report date', fmtDate(o.date)], ['Period', o.period]].filter(([, v]) => v) as [string, string][],
      columns: [{ label: 'Date', w: 16 }, { label: 'Category', w: 16 }, { label: 'Description', w: 46 }, { label: 'Amount', w: 22, align: 'r' }], rows: rows.map((r) => [/^\d{4}-\d{2}-\d{2}$/.test(r.date) ? fmtDate(r.date) : r.date, r.cat, r.desc, m(r.amt)]),
      totals: [{ label: 'Total expenses', value: m(total), strong: !adv }, ...(adv ? [{ label: 'Less advance', value: `–${m(adv)}` }, { label: due >= 0 ? 'To reimburse' : 'To repay', value: m(Math.abs(due)), strong: true }] : [])],
      sections: [{ label: 'By category', text: [...byCat].sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k}: ${m(v)}`).join('   ·   ') }], signatures: ['Employee signature', 'Approved by'], accent: o.accent, paper: o.paper };
    return finish(spec, `expense-report-${o.period}`, [['Total expenses', m(total)], [due >= 0 ? 'To reimburse' : 'To repay', m(Math.abs(due))], ['Expenses', rows.length]], [table(['Category', 'Total'], [...byCat].sort((a, b) => b[1] - a[1]).map(([k, v]) => [k, m(v)]), { label: 'By category', name: 'expenses-by-category.csv' })]);
  } });

/** Hours from "2.5", "2:30" or "09:00-12:30" (overnight ranges wrap). */
export function parseHours(s: string, where: string) {
  const t = s.trim(); const range = /^(\d{1,2})[:.](\d{2})\s*[-–to]+\s*(\d{1,2})[:.](\d{2})$/i.exec(t);
  if (range) { const a = +range[1] * 60 + +range[2], b = +range[3] * 60 + +range[4]; return ((b - a + 1440) % 1440) / 60; }
  const hm = /^(\d+):(\d{2})$/.exec(t); if (hm) return +hm[1] + +hm[2] / 60;
  const v = pnum(t.replace(/h(ours?|rs?)?$/i, ''), where); if (!Number.isFinite(v)) fail(`${where} needs hours`); return v;
}
const timesheet = textTool(S, { id: 'timesheet-to-invoice', name: 'Timesheet to Invoice', desc: 'Paste your hours (2.5, 2:30 or 09:00–12:30) and get a PDF invoice with totals at your hourly rate', icon: I.clock, group: 'Documents', keywords: 'timesheet to invoice hours billing freelance hourly rate time tracking pdf',
  rows: 7, mono: true, label: 'One entry per line: Date | Task | Hours or start–end [| rate]', sample: '2025-03-03 | Discovery workshop | 09:30-12:00\n2025-03-04 | Wireframes | 3.5\n2025-03-05 | Design review call | 1:15\n2025-03-06 | Prototype build | 13:00-18:45\n2025-03-07 | Rush fixes (evening rate) | 2 | 120', action: 'Create PDF',
  fields: [fArea('from', 'From', 'Alex Morgan — Freelance Designer\n3 Quay Street, Bristol BS1 4DA\nalex@morgan.example'), fArea('to', 'Bill to', TO), fText('number', 'Invoice no.', 'INV-0042'), fDate('date', 'Date', today()), fDate('due', 'Due date', today(14)), fNum('rate', 'Hourly rate', 85, { min: 0, step: 0.01 }), fSel('round', 'Round each entry up to', [['0', 'No rounding'], ['0.1', '6 minutes (0.1 h)'], ['0.25', '15 minutes'], ['0.5', '30 minutes']]), curSel('GBP'), fText('taxLabel', 'Tax name', 'VAT'), fNum('tax', 'Tax rate (%)', 0, { min: 0, max: 100, step: 0.01 }), fArea('pay', 'Payment details', 'Bank transfer to: A. Morgan · Sort code 00-00-00 · Account 87654321'), paperSel(), fColor('accent', 'Accent colour', '#1f4e9e')],
  fn: async (s, o) => {
    const cur = o.cur; const m = (v: number) => money(v, cur, dp(cur)); const step = Number(o.round);
    const rows = splitRows(s).map(({ n, cells }) => { const where = `Line ${n}`; const [date, task, hrs, rate] = cells.length === 2 ? ['', cells[0], cells[1], ''] : cells; if (!hrs) fail(`${where} needs hours`); let h = parseHours(hrs, where); if (step) h = Math.ceil(h / step - 1e-9) * step; const r = rate ? pnum(rate, where) : need(o, 'rate', 'the hourly rate'); return { date, task: task || 'Work', h: Number(h.toFixed(4)), r, amt: roundCur(h * r, cur) }; });
    if (!rows.length) fail('Add at least one entry');
    const hours = rows.reduce((a, r) => a + r.h, 0); const sub = roundCur(rows.reduce((a, r) => a + r.amt, 0), cur); const tax = roundCur(sub * ((Number(o.tax) || 0) / 100), cur); const total = roundCur(sub + tax, cur);
    const spec: DocSpec = { title: 'INVOICE', from: o.from, parties: [{ label: 'Bill to', text: o.to }], meta: [['Invoice no.', o.number], ['Date', fmtDate(o.date)], ['Due date', fmtDate(o.due)]],
      columns: [{ label: 'Date', w: 15 }, { label: 'Description', w: 41 }, { label: 'Hours', w: 12, align: 'r' }, { label: 'Rate', w: 14, align: 'r' }, { label: 'Amount', w: 18, align: 'r' }],
      rows: rows.map((r) => [/^\d{4}-\d{2}-\d{2}$/.test(r.date) ? fmtDate(r.date) : r.date, r.task, dec(r.h), m(r.r), m(r.amt)]),
      totals: [{ label: 'Total hours', value: dec(hours) }, { label: 'Subtotal', value: m(sub) }, ...(Number(o.tax) ? [{ label: `${o.taxLabel || 'Tax'} (${Number(o.tax)}%)`, value: m(tax) }] : []), { label: 'Total', value: m(total), strong: true }],
      sections: [{ label: 'Payment details', text: o.pay }], accent: o.accent, paper: o.paper };
    return finish(spec, `invoice-${o.number}`, [['Total hours', dec(hours)], ['Subtotal', m(sub)], ['Total', m(total)], ['Entries', rows.length]]);
  } });

// ---------- calculators ----------
const cur = () => fSel('cur', 'Currency', CURRENCIES, 'USD');
const M = (v: number, c: string) => money(v, c);
const margin = F({ id: 'profit-margin-calculator', name: 'Profit Margin Calculator', desc: 'Profit, margin and markup from cost and price — or the price you need for a target margin', icon: I.percent, group: 'Pricing', keywords: 'profit margin calculator gross margin markup price cost',
  fields: [fSeg('mode', 'Work out', [['margin', 'Margin from price'], ['price', 'Price for a margin']]), fNum('cost', 'Cost', 60, { min: 0, step: 0.01 }), fNum('price', 'Selling price', 100, { min: 0, step: 0.01, showIf: (o) => o.mode === 'margin' }), fNum('target', 'Target margin (%)', 40, { min: 0, max: 99.99, step: 0.01, showIf: (o) => o.mode === 'price' }), fNum('qty', 'Units sold (optional)', 0, { min: 0 }), cur()],
  fn: (o) => {
    const c = need(o, 'cost', 'the cost'); const p = o.mode === 'price' ? (() => { const t = need(o, 'target', 'the target margin'); if (t >= 100) fail('A margin must be below 100%'); return c / (1 - t / 100); })() : need(o, 'price', 'the price');
    if (p <= 0) fail('The price must be more than zero'); const profit = p - c;
    return [stats([['Selling price', M(p, o.cur)], ['Profit per unit', M(profit, o.cur)], ['Margin', pct((profit / p) * 100)], ['Markup', c ? pct((profit / c) * 100) : '—']]),
      ...(o.qty ? [stats([['Revenue', M(p * o.qty, o.cur)], ['Total profit', M(profit * o.qty, o.cur)]], `For ${num(o.qty)} units`)] : []),
      ...(profit < 0 ? [note('You’re selling below cost — every sale loses money.', 'warn')] : []), note('Margin is profit as a share of the price; markup is profit as a share of the cost.')];
  } });
const markup = F({ id: 'markup-calculator', name: 'Markup Calculator', desc: 'Selling price from cost and markup %, or the markup and margin of a price you already charge', icon: I.percent, group: 'Pricing', keywords: 'markup calculator price cost margin retail wholesale',
  fields: [fSeg('mode', 'Work out', [['price', 'Price from markup'], ['markup', 'Markup from price']]), fNum('cost', 'Cost', 50, { min: 0, step: 0.01 }), fNum('markup', 'Markup (%)', 30, { min: 0, step: 0.01, showIf: (o) => o.mode === 'price' }), fNum('price', 'Selling price', 65, { min: 0, step: 0.01, showIf: (o) => o.mode === 'markup' }), cur()],
  fn: (o) => {
    const c = need(o, 'cost', 'the cost'); if (o.mode === 'markup' && !c) fail('Markup needs a cost above zero');
    const p = o.mode === 'price' ? c * (1 + need(o, 'markup', 'the markup') / 100) : need(o, 'price', 'the price'); const profit = p - c;
    return [stats([['Selling price', M(p, o.cur)], ['Profit', M(profit, o.cur)], ['Markup', pct((profit / c) * 100)], ['Margin', p ? pct((profit / p) * 100) : '—']]),
      table(['Markup', 'Price', 'Margin'], [10, 20, 25, 30, 40, 50, 75, 100].map((k) => [`${k}%`, M(c * (1 + k / 100), o.cur), pct((k / (100 + k)) * 100)]), { label: 'Common markups' })];
  } });
const breakEven = F({ id: 'break-even-calculator', name: 'Break-even Calculator', desc: 'How many units you must sell to cover your costs — and to hit a profit target', icon: I.chart, group: 'Pricing', keywords: 'break even calculator units fixed costs variable cost contribution margin',
  fields: [fNum('fixed', 'Fixed costs (rent, salaries…)', 10000, { min: 0, step: 0.01 }), fNum('price', 'Price per unit', 50, { min: 0, step: 0.01 }), fNum('variable', 'Variable cost per unit', 30, { min: 0, step: 0.01 }), fNum('target', 'Target profit (optional)', 0, { min: 0, step: 0.01 }), cur()],
  fn: (o) => {
    const f = need(o, 'fixed', 'fixed costs'), p = need(o, 'price', 'the price'), v = need(o, 'variable', 'the variable cost'); const cm = p - v;
    if (cm <= 0) fail('The price must be higher than the variable cost, or you can never break even');
    const units = f / cm; const tu = (f + (Number(o.target) || 0)) / cm; const N = Math.ceil(Math.max(units, tu) * 2 / 10) * 10 || 10;
    const xs = Array.from({ length: 11 }, (_, i) => Math.round((N * i) / 10));
    return [stats([['Break-even units', num(Math.ceil(units - 1e-9))], ['Break-even revenue', M(Math.ceil(units - 1e-9) * p, o.cur)], ['Contribution per unit', M(cm, o.cur)], ['Contribution margin', pct((cm / p) * 100)]]),
      ...(o.target ? [stats([['Units for target', num(Math.ceil(tu - 1e-9))], ['Revenue for target', M(Math.ceil(tu - 1e-9) * p, o.cur)]], `To make ${M(o.target, o.cur)} profit`)] : []),
      lineChart(xs.map(String), [{ name: 'Revenue', values: xs.map((x) => x * p) }, { name: 'Total cost', values: xs.map((x) => f + x * v) }], 'Revenue and cost by units sold'),
      note(`Exact break-even is ${num(units, 2)} units; you can’t sell part of a unit, so it rounds up.`)];
  } });
const revenue = F({ id: 'revenue-calculator', name: 'Revenue Calculator', desc: 'Revenue from units and price, less returns — with a growth projection', icon: I.trending, group: 'Pricing', keywords: 'revenue calculator sales projection growth units price returns',
  fields: [fNum('units', 'Units sold per period', 1200, { min: 0 }), fNum('price', 'Average price', 25, { min: 0, step: 0.01 }), fNum('returns', 'Returns and refunds (%)', 2, { min: 0, max: 100, step: 0.01 }), fNum('growth', 'Growth per period (%)', 5, { step: 0.01 }), fNum('periods', 'Periods to project', 12, { min: 1, max: 120 }), fSel('per', 'Period', [['Month', 'Month'], ['Quarter', 'Quarter'], ['Year', 'Year']]), cur()],
  fn: (o) => {
    const u = need(o, 'units', 'units'), p = need(o, 'price', 'the price'); const net = 1 - (Number(o.returns) || 0) / 100; const g = (Number(o.growth) || 0) / 100; const n = Math.max(1, Math.min(120, o.periods | 0));
    const r0 = u * p * net; const per = Array.from({ length: n }, (_, i) => r0 * (1 + g) ** i); const tot = per.reduce((a, x) => a + x, 0);
    return [stats([['Gross revenue', M(u * p, o.cur)], ['Net revenue', M(r0, o.cur)], [`Total over ${n} ${o.per.toLowerCase()}s`, M(tot, o.cur)], [`${o.per} ${n}`, M(per[n - 1], o.cur)]]),
      lineChart(per.map((_, i) => `${o.per[0]}${i + 1}`), [{ name: 'Net revenue', values: per }], 'Projection', 'bar'),
      table([o.per, 'Net revenue', 'Running total'], per.map((x, i) => [i + 1, M(x, o.cur), M(per.slice(0, i + 1).reduce((a, y) => a + y, 0), o.cur)]), { label: 'By period', name: 'revenue-projection.csv' })];
  } });
export function tiered(amount: number, tiers: { from: number; rate: number }[], marginal: boolean) {
  const t = [...tiers].sort((a, b) => a.from - b.from); if (!marginal) { const hit = [...t].reverse().find((x) => amount >= x.from) ?? t[0]; return { total: (amount * hit.rate) / 100, parts: [[`${hit.rate}% of all`, amount]] as [string, number][] }; }
  let total = 0; const parts: [string, number][] = [];
  t.forEach((x, i) => { const hi = i + 1 < t.length ? t[i + 1].from : Infinity; const slice = Math.max(0, Math.min(amount, hi) - x.from); if (slice > 0) { total += (slice * x.rate) / 100; parts.push([`${x.rate}% of ${hi === Infinity ? `${num(x.from)}+` : `${num(x.from)}–${num(hi)}`}`, slice]); } });
  return { total, parts };
}
const commission = F({ id: 'commission-calculator', name: 'Commission Calculator', desc: 'Sales commission at a flat rate or in tiers, plus base pay', icon: I.money, group: 'Pay', keywords: 'commission calculator sales tiered rate base salary bonus',
  fields: [fNum('sales', 'Sales amount', 25000, { min: 0, step: 0.01 }), fSeg('mode', 'Rate', [['flat', 'Flat'], ['marginal', 'Tiered (each band)'], ['whole', 'Tiered (whole amount)']]), fNum('rate', 'Commission rate (%)', 5, { min: 0, max: 100, step: 0.01, showIf: (o) => o.mode === 'flat' }), fArea('tiers', 'Tiers: “from amount: rate %”, one per line', '0: 3%\n10000: 5%\n50000: 7%', { showIf: (o) => o.mode !== 'flat' }), fNum('base', 'Base pay (optional)', 0, { min: 0, step: 0.01 }), cur()],
  fn: (o) => {
    const s = need(o, 'sales', 'the sales amount'); let c: number; let parts: [string, number][] = [];
    if (o.mode === 'flat') c = (s * need(o, 'rate', 'the rate')) / 100;
    else { const tiers = String(o.tiers).split('\n').map((l) => l.trim()).filter(Boolean).map((l, i) => { const m = /^([\d.,]+)\s*[:=+-]?\s*([\d.]+)\s*%?$/.exec(l.replace(/\s*\+\s*:/, ':')); if (!m) return fail(`Tier ${i + 1}: write it as “10000: 5%”`); return { from: pnum(m[1], `Tier ${i + 1}`), rate: Number(m[2]) }; }); if (!tiers.length) fail('Add at least one tier'); const r = tiered(s, tiers, o.mode === 'marginal'); c = r.total; parts = r.parts; }
    return [stats([['Commission', M(c, o.cur)], ['Effective rate', s ? pct((c / s) * 100) : '—'], ...(o.base ? [['Total pay', M(c + o.base, o.cur)] as [string, string]] : [])]), ...(parts.length ? [table(['Band', 'Sales in band'], parts.map(([k, v]) => [k, M(v, o.cur)]))] : [])];
  } });
const salary = F({ id: 'hourly-to-annual-salary', name: 'Hourly ↔ Annual Salary', desc: 'Convert pay between hourly, daily, weekly, monthly and yearly', icon: I.money, group: 'Pay', keywords: 'hourly to annual salary converter wage per hour yearly monthly weekly',
  fields: [fSel('from', 'I know my', [['hour', 'Hourly rate'], ['day', 'Daily rate'], ['week', 'Weekly pay'], ['month', 'Monthly salary'], ['year', 'Annual salary']]), fNum('amount', 'Amount', 25, { min: 0, step: 0.01 }), fNum('hours', 'Hours per week', 40, { min: 1, max: 168, step: 0.5 }), fNum('days', 'Days per week', 5, { min: 1, max: 7, step: 0.5 }), fNum('weeks', 'Paid weeks per year', 52, { min: 1, max: 52, step: 0.5 }), cur()],
  fn: (o) => {
    const a = need(o, 'amount', 'the amount'), hw = need(o, 'hours', 'hours per week'), dw = need(o, 'days', 'days per week'), wy = need(o, 'weeks', 'weeks per year');
    const perHour: Record<string, number> = { hour: 1, day: hw / dw, week: hw, month: (hw * wy) / 12, year: hw * wy }; const h = a / perHour[o.from];
    return [stats([['Hourly', M(h, o.cur)], ['Annual', M(h * hw * wy, o.cur)]]), table(['Period', 'Pay'], [['Hour', M(h, o.cur)], ['Day', M(h * (hw / dw), o.cur)], ['Week', M(h * hw, o.cur)], ['Fortnight', M(h * hw * 2, o.cur)], ['Month', M((h * hw * wy) / 12, o.cur)], ['Year', M(h * hw * wy, o.cur)]]), note(`Based on ${dec(hw)} hours a week, ${dec(dw)} days a week and ${dec(wy)} paid weeks a year. Before tax.`)];
  } });
const roi = F({ id: 'roi-calculator', name: 'ROI Calculator', desc: 'Return on investment and annualised return from what you put in and got back', icon: I.trending, group: 'Marketing & returns', keywords: 'roi calculator return on investment annualized cagr gain',
  fields: [fNum('cost', 'Amount invested', 1000, { min: 0, step: 0.01 }), fNum('ret', 'Amount returned', 1500, { min: 0, step: 0.01 }), fNum('years', 'Over (years, optional)', 2, { min: 0, step: 0.01 }), cur()],
  fn: (o) => {
    const c = need(o, 'cost', 'the amount invested'); if (c <= 0) fail('The amount invested must be more than zero'); const r = need(o, 'ret', 'the amount returned'); const y = Number(o.years) || 0;
    const ann = y > 0 && r > 0 ? ((r / c) ** (1 / y) - 1) * 100 : NaN;
    return [stats([['ROI', pct(((r - c) / c) * 100)], ['Gain', M(r - c, o.cur)], ...(Number.isFinite(ann) ? [['Annualised', pct(ann)] as [string, string]] : []), ['Multiple', `${dec(r / c, 2)}×`]])];
  } });
const roas = F({ id: 'roas-calculator', name: 'ROAS Calculator', desc: 'Return on ad spend, the break-even ROAS for your margin, and profit after ads', icon: I.trending, group: 'Marketing & returns', keywords: 'roas calculator return on ad spend advertising break even marketing',
  fields: [fNum('rev', 'Revenue from ads', 5000, { min: 0, step: 0.01 }), fNum('spend', 'Ad spend', 1000, { min: 0, step: 0.01 }), fNum('margin', 'Gross margin (%)', 40, { min: 0, max: 100, step: 0.01 }), cur()],
  fn: (o) => {
    const r = need(o, 'rev', 'revenue'), s = need(o, 'spend', 'ad spend'); if (s <= 0) fail('Ad spend must be more than zero'); const mg = (Number(o.margin) || 0) / 100;
    const be = mg ? 1 / mg : Infinity; const profit = r * mg - s;
    return [stats([['ROAS', `${dec(r / s)}×`], ['As a percentage', pct((r / s) * 100, 0)], ['Break-even ROAS', Number.isFinite(be) ? `${dec(be)}×` : '—'], ['Profit after ads', M(profit, o.cur)]]),
      note(r / s >= be ? 'These ads pay for themselves at your margin.' : 'At your margin these ads lose money — ROAS is below break-even.', r / s >= be ? 'ok' : 'warn')];
  } });
const conv = F({ id: 'conversion-rate-calculator', name: 'Conversion Rate Calculator', desc: 'Conversion rate from visitors and conversions, with revenue per visitor and what a better rate would bring', icon: I.percent, group: 'Marketing & returns', keywords: 'conversion rate calculator cro visitors sales signups ecommerce',
  fields: [fNum('visitors', 'Visitors', 10000, { min: 0 }), fNum('conv', 'Conversions', 250, { min: 0 }), fNum('aov', 'Average order value (optional)', 60, { min: 0, step: 0.01 }), fNum('goal', 'Goal rate (%)', 3, { min: 0, max: 100, step: 0.01 }), cur()],
  fn: (o) => {
    const v = need(o, 'visitors', 'visitors'); if (v <= 0) fail('Visitors must be more than zero'); const c = need(o, 'conv', 'conversions'); if (c > v) fail('There can’t be more conversions than visitors');
    const rate = c / v; const goal = (Number(o.goal) || 0) / 100; const needC = Math.ceil(goal * v - 1e-9);
    return [stats([['Conversion rate', pct(rate * 100)], ...(o.aov ? [['Revenue', M(c * o.aov, o.cur)] as [string, string], ['Revenue per visitor', M((c * o.aov) / v, o.cur)] as [string, string]] : [])]),
      ...(goal ? [stats([['Conversions needed', num(needC)], ['Extra conversions', num(Math.max(0, needC - c))], ...(o.aov ? [['Extra revenue', M(Math.max(0, needC - c) * o.aov, o.cur)] as [string, string]] : [])], `At ${pct(goal * 100)}`)] : [])];
  } });
const ctr = F({ id: 'ctr-calculator', name: 'CTR Calculator', desc: 'Click-through rate from impressions and clicks — or clicks to expect at a CTR', icon: I.cursor, group: 'Marketing & returns', keywords: 'ctr calculator click through rate impressions clicks ads email',
  fields: [fSeg('mode', 'Work out', [['ctr', 'CTR'], ['clicks', 'Clicks']]), fNum('imp', 'Impressions', 50000, { min: 0 }), fNum('clicks', 'Clicks', 1250, { min: 0, showIf: (o) => o.mode === 'ctr' }), fNum('rate', 'CTR (%)', 2.5, { min: 0, max: 100, step: 0.01, showIf: (o) => o.mode === 'clicks' })],
  fn: (o) => {
    const i = need(o, 'imp', 'impressions'); if (i <= 0) fail('Impressions must be more than zero');
    if (o.mode === 'clicks') { const c = (i * need(o, 'rate', 'the CTR')) / 100; return [stats([['Expected clicks', num(c, 1)]])]; }
    const c = need(o, 'clicks', 'clicks'); if (c > i) fail('There can’t be more clicks than impressions');
    return [stats([['CTR', pct((c / i) * 100, 3)], ['Impressions per click', c ? num(i / c, 1) : '—']])];
  } });
const cpm = F({ id: 'cpm-calculator', name: 'CPM Calculator', desc: 'Cost per thousand impressions — or the budget or impressions from the other two', icon: I.money, group: 'Marketing & returns', keywords: 'cpm calculator cost per mille thousand impressions advertising budget',
  fields: [fSel('mode', 'Work out', [['cpm', 'CPM'], ['cost', 'Total cost'], ['imp', 'Impressions']]), fNum('cost', 'Total cost', 500, { min: 0, step: 0.01, showIf: (o) => o.mode !== 'cost' }), fNum('imp', 'Impressions', 200000, { min: 0, showIf: (o) => o.mode !== 'imp' }), fNum('cpm', 'CPM', 2.5, { min: 0, step: 0.01, showIf: (o) => o.mode !== 'cpm' }), cur()],
  fn: (o) => {
    if (o.mode === 'cpm') { const i = need(o, 'imp', 'impressions'); if (i <= 0) fail('Impressions must be more than zero'); return [stats([['CPM', M((need(o, 'cost', 'the cost') / i) * 1000, o.cur)], ['Cost per impression', money(o.cost / i, o.cur, 5)]])]; }
    if (o.mode === 'cost') return [stats([['Total cost', M((need(o, 'imp', 'impressions') / 1000) * need(o, 'cpm', 'the CPM'), o.cur)]])];
    const c = need(o, 'cpm', 'the CPM'); if (c <= 0) fail('CPM must be more than zero'); return [stats([['Impressions', num(Math.floor((need(o, 'cost', 'the budget') / c) * 1000))]])];
  } });
const cpc = F({ id: 'cpc-calculator', name: 'CPC Calculator', desc: 'Cost per click, plus CTR and CPM when you know the impressions', icon: I.money, group: 'Marketing & returns', keywords: 'cpc calculator cost per click ppc google ads budget',
  fields: [fNum('cost', 'Total cost', 500, { min: 0, step: 0.01 }), fNum('clicks', 'Clicks', 1250, { min: 0 }), fNum('imp', 'Impressions (optional)', 50000, { min: 0 }), fNum('conv', 'Conversions (optional)', 0, { min: 0 }), cur()],
  fn: (o) => {
    const c = need(o, 'cost', 'the cost'), k = need(o, 'clicks', 'clicks'); if (k <= 0) fail('Clicks must be more than zero');
    return [stats([['CPC', M(c / k, o.cur)], ...(o.imp ? [['CTR', pct((k / o.imp) * 100, 3)] as [string, string], ['CPM', M((c / o.imp) * 1000, o.cur)] as [string, string]] : []), ...(o.conv ? [['Cost per conversion', M(c / o.conv, o.cur)] as [string, string], ['Conversion rate', pct((o.conv / k) * 100)] as [string, string]] : [])])];
  } });
const freelance = F({ id: 'freelance-rate-calculator', name: 'Freelance Rate Calculator', desc: 'The hourly and day rate you need to charge to take home your target income', icon: I.briefcase, group: 'Pay', keywords: 'freelance rate calculator hourly rate day rate contractor consultant pricing',
  fields: [fNum('income', 'Take-home income you want per year', 60000, { min: 0, step: 100 }), fNum('expenses', 'Business expenses per year', 8000, { min: 0, step: 100 }), fNum('tax', 'Tax rate on profit (%)', 25, { min: 0, max: 90, step: 0.1 }), fNum('hours', 'Working hours per week', 40, { min: 1, max: 100 }), fNum('billable', 'Billable share of those hours (%)', 70, { min: 1, max: 100 }), fNum('vacation', 'Weeks off per year (holiday)', 5, { min: 0, max: 51 }), fNum('sick', 'Other days off (sick, public holidays)', 10, { min: 0, max: 200 }), fNum('buffer', 'Safety margin (%)', 10, { min: 0, max: 100 }), cur()],
  fn: (o) => {
    const inc = need(o, 'income', 'income'), tax = (Number(o.tax) || 0) / 100; if (tax >= 1) fail('Tax must be below 100%');
    const weeks = 52 - (Number(o.vacation) || 0) - (Number(o.sick) || 0) / 5; if (weeks <= 0) fail('That leaves no weeks to work');
    const billH = weeks * need(o, 'hours', 'hours') * (need(o, 'billable', 'billable share') / 100);
    const needRev = (inc / (1 - tax) + (Number(o.expenses) || 0)) * (1 + (Number(o.buffer) || 0) / 100); const rate = needRev / billH; const hpd = o.hours / 5;
    return [stats([['Hourly rate', M(rate, o.cur)], ['Day rate', M(rate * hpd, o.cur)], ['Revenue needed', M(needRev, o.cur)]]),
      table(undefined, [['Working weeks', dec(weeks, 1)], ['Billable hours a year', num(Math.round(billH))], ['Before tax profit', M(inc / (1 - tax), o.cur)], ['Monthly revenue', M(needRev / 12, o.cur)]]), note('Day rate assumes a day is one fifth of your working week.')];
  } });

export const BUSINESS_TOOLS: LiveTool[] = [invoice, receipt, quote, bill, expenses, packing, margin, markup, breakEven, revenue, commission, salary, roi, roas, conv, ctr, cpm, cpc, timesheet, po, proforma, credit, freelance];
