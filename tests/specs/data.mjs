// Data tools: CSV/JSON wrangling, charts and statistics.
import { eq, has, lacks, ok } from './_assert.mjs';

const rowsOf = (t) => Object.fromEntries(t.rows.map((r) => [r[0], r[1]]));
const mean = (v) => v.reduce((a, b) => a + b, 0) / v.length;
const sd = (v, sample) => { const m = mean(v); return Math.sqrt(v.reduce((a, b) => a + (b - m) ** 2, 0) / (v.length - (sample ? 1 : 0))); };
const fmt = (n, d) => n.toLocaleString('en-US', { maximumFractionDigits: d });

export default {
  'csv-studio': [
    { sample: true, check: (r) => { eq(r.stat('Rows'), '7'); eq(r.stat('Columns'), '5'); eq(r.table().head.join(), 'name,department,salary,start_date,city'); } },
    { opts: { search: 'engineering', sort: 'salary', desc: true, cols: 'name,salary', fmt: 'json' }, check: (r) => {
      eq(r.stat('Rows'), '3 of 7'); eq(r.textBy('Export'), JSON.stringify([{ name: 'Chen Wei', salary: 105000 }, { name: 'Ana Ruiz', salary: 98000 }, { name: 'Fay Lund', salary: null }], null, 2)); } },
    { opts: { fmt: 'md', search: '', sort: '', cols: 'name' }, check: (r) => has(r.textBy('Export'), '| name      |\n| --------- |\n| Ana Ruiz  |') },
    { opts: { sort: 'nope' }, error: /No column called “nope”/ },
  ],
  'csv-analyzer': { sample: true, check: (r) => {
    eq(r.stat('Rows'), '7'); eq(r.stat('Empty cells'), '2'); eq(r.stat('Duplicate rows'), '1');
    const sal = r.table().rows.find((x) => x[0] === 'salary'); eq(sal.slice(1).join('|'), 'integer|6|1|5|58,000|105,000|75,833.33|61000 (2)');
    const d = r.table().rows.find((x) => x[0] === 'start_date'); eq(d[1], 'date'); eq(d[5], '2018-06-20'); } },
  'csv-cleaner': [
    { sample: true, check: (r) => { eq(r.text(), 'Name,Email Address,Amount\nana,ANA@EXAMPLE.COM,"$1,200.50"\nBen,ben@example.com,950'); eq(r.stat('Cells trimmed'), '6'); eq(r.stat('Empty rows removed'), '1'); eq(r.stat('Empty columns removed'), '1'); eq(r.stat('Duplicate rows removed'), '1'); } },
    { opts: { headers: true, numbers: true, case: 'lower' }, check: (r) => eq(r.text(), 'name,email_address,amount\nana,ana@example.com,1200.50\nben,ben@example.com,950') },
    { text: 'a,b\n1,2', opts: { headers: false, numbers: false, case: 'keep' }, check: (r) => eq(r.note().kind, 'ok') },
  ],
  'csv-charts': [
    { sample: true, check: (r) => {
      const svg = r.node().html; const titles = [...svg.matchAll(/<title>([^<]+)<\/title>/g)].map((m) => m[1]);
      eq(titles.length, 6, 'one hover title per bar'); eq(titles[0], 'Jan · revenue: 12,000');
      has(svg, 'fill="#257de0"'); lacks(svg, 'fill="#f47230"'); has(svg, '>17.2K<'); // single series: one hue, values on the bars, no legend
      const im = r.image(); eq(im.type, 'image/png'); eq(im.w, 1440); eq(r.file().name, 'chart.svg'); has(r.file().bytes.toString(), '<svg');
      eq(r.table().rows.length, 6, 'table view'); return '6 columns, PNG 1440px'; } },
    { opts: { kind: 'line', y: 'revenue,costs', title: 'Revenue vs costs' }, check: (r) => {
      const svg = r.node().html; has(svg, 'stroke="#257de0" stroke-width="2"'); has(svg, 'stroke="#f47230" stroke-width="2"'); has(svg, '>revenue</text>'); has(svg, '>costs</text>'); has(svg, '>Revenue vs costs</text>'); } },
    { opts: { kind: 'hbar', y: '3' }, check: (r) => { const svg = r.node().html; eq([...svg.matchAll(/<path d="M/g)].length, 6); has(svg, 'text-anchor="end"'); } },
    { opts: { kind: 'scatter', x: 'revenue', y: 'costs' }, check: (r) => eq([...r.node().html.matchAll(/<circle/g)].length, 6) },
    { opts: { kind: 'bar', x: 'month', y: 'month' }, error: /No numbers/ },
  ],
  'duplicate-row-finder': [
    { sample: true, check: (r) => { eq(r.stat('Duplicate groups'), '1'); eq(r.stat('Extra copies'), '1'); eq(r.table().rows[0].slice(0, 3).join('|'), '3, 8|2|Ben Okoro'); eq(r.textBy('Without duplicates').split('\n').length, 7); } },
    { opts: { cols: 'department' }, check: (r) => { eq(r.stat('Duplicate groups'), '2'); eq(r.stat('Extra copies'), '4'); eq(r.stat('Rows after removing'), '3'); } },
    { text: 'a,b\n1,2\n3,4', opts: { cols: '' }, check: (r) => eq(r.note().kind, 'ok') },
  ],
  'missing-value-analyzer': [
    { sample: true, check: (r) => { eq(r.stat('Missing cells'), '2'); eq(r.stat('Complete rows'), '5'); eq(r.stat('Completeness'), '94.3%'); eq(r.table(1).rows.map((x) => x.join(':')).join(' '), '5:city 7:salary'); eq(r.table(0).rows[2].join('|'), 'salary|1|14.3%'); } },
    { text: 'a,b\nNA,1\nnull,-', check: (r) => eq(r.stat('Missing cells'), '3') },
    { opts: { na: false }, check: (r) => eq(r.stat('Missing cells'), '0') },
  ],
  'column-splitter': [
    { sample: true, check: (r) => eq(r.text(), 'first_name,last_name,email\nAna,Ruiz,ana@example.com\nChen,Wei Lin,chen@example.com\nPrince,,prince@example.com') },
    { opts: { parts: 0, names: '', keep: true }, check: (r) => eq(r.text().split('\n')[0], 'full_name,full_name_1,full_name_2,full_name_3,email') },
  ],
  'column-merger': [
    { sample: true, check: (r) => eq(r.text(), 'full_name,city,country\nAna Ruiz,Madrid,Spain\nBen Okoro,Lagos,Nigeria') },
    { opts: { cols: 'city,country', sep: ', ', name: 'place', keep: true }, check: (r) => eq(r.text(), 'first,last,city,country,place\nAna,Ruiz,Madrid,Spain,"Madrid, Spain"\nBen,Okoro,Lagos,Nigeria,"Lagos, Nigeria"') },
    { opts: { cols: 'city' }, error: /at least two/ },
  ],
  'sort-and-filter-data': [
    { sample: true, check: (r) => { eq(r.stat('Rows kept'), '3 of 7'); eq(r.table().rows.map((x) => x[0]).join(), 'Chen Wei,Ana Ruiz,Fay Lund'); } },
    { opts: { fcol: 'salary', op: 'gt', val: '70000', scol: 'name', desc: false }, check: (r) => eq(r.table().rows.map((x) => x[0]).join(), 'Ana Ruiz,Chen Wei,Dana Kim') },
    { opts: { fcol: 'city', op: 'empty', scol: '' }, check: (r) => eq(r.table().rows.map((x) => x[0]).join(), 'Dana Kim') },
    { opts: { fcol: 'name', op: 'regex', val: '^(ana|eli) ', scol: '', limit: 1 }, check: (r) => eq(r.table().rows.map((x) => x[0]).join(), 'Ana Ruiz') },
  ],
  'csv-to-json': [
    { sample: true, check: (r) => eq(r.text(), JSON.stringify([{ id: 1, name: 'Ana', active: true, score: 9.5, tags: 'a,b' }, { id: 2, name: 'Ben', active: false, score: null, tags: 'c' }], null, 2)) },
    { opts: { shape: 'columns', types: false, indent: 0 }, check: (r) => eq(r.text(), '{"id":["1","2"],"name":["Ana","Ben"],"active":["true","false"],"score":["9.5",""],"tags":["a,b","c"]}') },
  ],
  'json-to-csv': [
    { sample: true, check: (r) => eq(r.text(), 'id,name,address.city,tags,address.zip\n1,Ana,Madrid,"[""a"",""b""]",\n2,"Ben, Jr.",Lagos,,100001') },
    { opts: { arrays: 'join', flat: false, delim: ';' }, check: (r) => eq(r.text().split('\n')[1], '1;Ana;"{""city"":""Madrid""}";"a;b"') },
    { text: '{"data":[{"a":1},{"a":2}]}', check: (r) => eq(r.text(), 'a\n1\n2') },
  ],
  'tsv-to-csv': { sample: true, check: (r) => eq(r.text(), 'name,city,note\nAna,Madrid,"says ""hola"""\nBen,"Lagos, NG",') },
  'csv-to-tsv': { sample: true, check: (r) => eq(r.text(), 'name\tcity\tnote\nAna\tMadrid\t"says ""hola"""\nBen\tLagos, NG\t') },
  'csv-delimiter-converter': [
    { sample: true, check: (r) => { eq(r.text(), 'name,price,city\nAna,"1,50",Madrid\nBen,"2,75",Lagos'); has(r.note().text, '“;”'); } },
    { opts: { decimal: true, to: 'tab', crlf: true }, check: (r) => eq(r.text(), 'name\tprice\tcity\r\nAna\t1.50\tMadrid\r\nBen\t2.75\tLagos') },
  ],
  'csv-validator': [
    { sample: true, check: (r) => { eq(r.note(0).kind, 'warn'); eq(r.table().rows.map((x) => x.join(':')).join(' | '), '3:Has 2 fields; the header has 3 | 4:Blank line | 5:Has 4 fields; the header has 3 | 6:A quoted field is never closed | 6:Has 2 fields; the header has 3'); } },
    { text: 'a,b\n1,"x\ny"\n2,z\n', check: (r) => { eq(r.note(0).kind, 'ok'); eq(r.stat('Rows'), '3'); } },
    { text: 'a,a,\n1,2,3', check: (r) => { const t = r.table().rows.map((x) => x[1]).join('|'); has(t, 'Duplicate header names: a'); has(t, 'Some header cells are empty'); } },
  ],
  'csv-formatter': [
    { sample: true, check: (r) => eq(r.text(), 'name,qty,price\nAna,3,4.5\nBen Okoro,12,10\n"Chen, Wei",1,199.99') },
    { opts: { style: 'aligned' }, check: (r) => eq(r.text(), '+-----------+-----+--------+\n| name      | qty |  price |\n+===========+=====+========+\n| Ana       |   3 |    4.5 |\n| Ben Okoro |  12 |     10 |\n| Chen, Wei |   1 | 199.99 |\n+-----------+-----+--------+') },
    { opts: { style: 'markdown' }, check: (r) => eq(r.text().split('\n').slice(0, 3).join('\n'), '| name      | qty |  price |\n| --------- | --: | -----: |\n| Ana       |   3 |    4.5 |') },
  ],
  'json-studio': [
    { sample: true, check: (r) => { eq(r.stat('Objects'), '5'); eq(r.stat('Arrays'), '2'); eq(r.stat('Values'), '13'); eq(r.stat('Unique keys'), '11'); eq(r.stat('Max depth'), '4'); has(r.node().html, '<details'); has(r.node().text, '"Corner Shop"'); } },
    { opts: { q: 'price', fmt: 'min' }, check: (r) => { eq(r.table().rows.map((x) => x[0]).join(), '$.store.products[0].price,$.store.products[1].price'); ok(!r.textBy('JSON').includes('\n'), 'minified'); } },
    { opts: { q: 'zzz', fmt: 'sorted' }, check: (r) => { eq(r.note().text, 'No matches'); ok(r.textBy('JSON').indexOf('"address"') < r.textBy('JSON').indexOf('"name"'), 'keys sorted'); } },
  ],
  'json-formatter': [
    { sample: true, check: (r) => eq(r.text(), JSON.stringify({ name: 'Ana', skills: ['ts', 'sql'], address: { city: 'Madrid', zip: '28001' }, active: true }, null, 2)) },
    { opts: { indent: 'tab', sort: true }, check: (r) => eq(r.text(), JSON.stringify({ active: true, address: { city: 'Madrid', zip: '28001' }, name: 'Ana', skills: ['ts', 'sql'] }, null, '\t')) },
    { opts: { indent: '0' }, text: "{'a':1}", error: /double quotes/ },
  ],
  'json-validator': [
    { sample: true, check: (r) => { eq(r.note().text, 'Invalid JSON: trailing comma before ] at line 3, column 21'); has(r.text(), '   3 |   "tags": ["a", "b",],\n' + ' '.repeat(27) + '^'); } },
    { text: '{"a":[1,2,{"b":null}]}', check: (r) => { eq(r.note().kind, 'ok'); eq(r.stat('Max depth'), '3'); } },
    { text: '{"a": "line\nbreak"}', check: (r) => has(r.note().text, 'unescaped control character') },
    { text: '{"a": 1} x', check: (r) => has(r.note().text, 'after the end of the JSON at line 1, column 10') },
    { text: '[01]', check: (r) => has(r.note().text, 'Invalid JSON') },
  ],
  'json-viewer': [
    { sample: true, check: (r) => { eq(r.table().head.join(), 'id,name,city,vip'); eq(r.table().rows[0].join('|'), '1|Ana|Madrid|'); } },
    { opts: { view: 'tree' }, check: (r) => { has(r.node().html, 'title="$[1].vip"'); } },
    { opts: { view: 'table' }, text: '{"a":1}', error: /array of objects/ },
  ],
  'json-schema-generator': [
    { sample: true, check: (r) => {
      const s = JSON.parse(r.text()); eq(s.$schema, 'https://json-schema.org/draft/2020-12/schema'); eq(s.type, 'object');
      const p = s.properties; eq(p.id.format, 'uuid'); eq(p.email.format, 'email'); eq(p.age.type, 'integer'); eq(p.score.type, 'number'); eq(p.created.format, 'date-time'); eq(p.tags.items.type, 'string');
      eq(JSON.stringify(p.orders.items.required), '["sku","qty"]'); eq(p.orders.items.properties.gift.type, 'boolean'); eq(s.required.length, 7); } },
    { opts: { draft: '07', req: false }, text: '[1, 2.5, "x"]', check: (r) => { const s = JSON.parse(r.text()); eq(s.$schema, 'http://json-schema.org/draft-07/schema#'); eq(JSON.stringify(s.items.type), '["number","string"]'); } },
  ],
  'json-diff': [
    { sample: true, check: (r) => { eq(r.stat('Added'), '3'); eq(r.stat('Changed'), '2'); eq(r.stat('Removed'), '0'); eq(r.table().rows.map((x) => `${x[0]} ${x[1]}`).join(', '), 'Added $.vip, Changed $.age, Added $.tags[2], Changed $.tags[1], Added $.address.zip'); } },
    { text: '{"a":[1,2,3]}', text2: '{"a":[3,1,2]}', opts: { order: true }, check: (r) => eq(r.note().kind, 'ok') },
    { opts: { order: false }, check: (r) => eq(r.stat('Changed'), '3') },
    { text2: '{"a":', error: /JSON \(changed\)/ },
  ],
  'statistics-calculator': { sample: true, check: (r) => {
    const v = [12, 15, 15, 18, 21, 24, 24, 24, 30, 41]; const m = rowsOf(r.table());
    eq(r.stat('Count'), '10'); eq(r.stat('Mean'), '22.4'); eq(r.stat('Median'), '22.5'); eq(r.stat('Mode'), '24'); eq(r.stat('Std dev (sample)'), fmt(sd(v, true), 4));
    eq(m['Std dev (population)'], fmt(sd(v, false), 4)); eq(m.Range, '29'); eq(m['Q1 (25th)'], '15.75'); eq(m['Q3 (75th)'], '24'); eq(m.Sum, '224'); } },
  'standard-deviation-calculator': [
    { sample: true, check: (r) => { eq(r.stat('Standard deviation'), fmt(Math.sqrt(32 / 7), 6)); eq(r.stat('Variance'), fmt(32 / 7, 6)); eq(r.table().rows.length, 8); } },
    { opts: { kind: 'pop' }, check: (r) => { eq(r.stat('Standard deviation'), '2'); eq(r.stat('Variance'), '4'); } },
    { opts: { kind: 'sample' }, text: '5', error: /at least 2/ },
  ],
  'percentile-calculator': [
    { sample: true, check: (r) => eq(r.table().rows.map((x) => x.join('|')).join(' '), 'P25|20|20 P50|35|35 P75|40|40 P90|46|50') },
    { opts: { value: '40' }, check: (r) => eq(r.stat('Percentile rank of 40'), '70%') },
    { opts: { p: '150' }, error: /between 0 and 100/ },
  ],
};
