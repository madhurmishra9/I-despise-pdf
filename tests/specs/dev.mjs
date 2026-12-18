// Developer tools. Expected values come from Node's own implementations
// (crypto, Buffer, URL, vm) wherever there is one, not from the app's code.
import { createHash, createHmac, createVerify, generateKeyPairSync, createPublicKey } from 'node:crypto';
import vm from 'node:vm';
import { eq, has, lacks, ok, match } from './_assert.mjs';

const b64 = (s) => Buffer.from(s, 'utf8').toString('base64');
const sha = (alg, s) => createHash(alg).update(s, 'utf8').digest('hex');
const compiles = (code, what) => { try { new vm.Script(`(async () => {\n${code.replace(/^import .*$/gm, '')}\n})`); } catch (e) { throw new Error(`${what} doesn't compile: ${e.message}\n${code}`); } };
const rowsOf = (t) => Object.fromEntries(t.rows.map((r) => [r[0], r[1]]));
const jwtParts = (tok) => tok.split('.').slice(0, 2).map((p) => JSON.parse(Buffer.from(p, 'base64url').toString()));

export default {
  // ---------- regex ----------
  'regex-tester': [
    { sample: true, check: (r) => { eq(r.stat('Matches'), '2'); eq(r.table().rows.map((x) => x.slice(0, 4).join('|')).join(' '), '1|6|#1042|1042 2|61|#1043|1043'); has(r.node().html, '<mark'); } },
    { opts: { pattern: '(?<user>\\w+)@(?<host>[\\w.]+)', replace: '<$<host>>' }, check: (r) => { eq(r.table().head.slice(3).join(','), 'user,host'); eq(r.table().rows[1][4], 'test.org'); has(r.textBy('After replace'), 'shipped to <example.com> on'); } },
    { opts: { pattern: '#\\d+', f_g: false }, check: (r) => eq(r.stat('Matches'), '1') },
    { opts: { pattern: '(' }, error: /isn’t valid/ },
    // A catastrophic pattern is stopped by the worker timeout instead of freezing the app.
    { opts: { pattern: '^(a+)+$', f_g: true }, text: 'a'.repeat(40) + 'b', error: /took too long/, timeout: 10000, check: async (r, { page }) => { eq(await page.evaluate(() => 1 + 1), 2, 'page responsive'); return 'runaway regex stopped'; } },
  ],
  'regex-patterns': [
    // Every library pattern must compile and match its own example.
    { check: (r) => { ok(r.table().rows.length >= 40, 'pattern count'); for (const [name, pat, ex] of r.table().rows) { const re = new RegExp(pat, 'u'); if (ex) ok(re.test(ex), `${name} doesn't match its example ${ex}`); } return `${r.table().rows.length} patterns, all match their examples`; } },
    { text: 'ipv', check: (r) => eq(r.table().rows.map((x) => x[0]).join(','), 'IPv4 address,IPv6 address (full or compressed)') },
  ],
  'regex-escape': [
    { text: 'a.b*c?(d)[e]{f}^$|\\/-', check: (r) => { eq(r.text(), 'a\\.b\\*c\\?\\(d\\)\\[e\\]\\{f\\}\\^\\$\\|\\\\\\/-'); ok(new RegExp(`^${r.text()}$`, 'u').test('a.b*c?(d)[e]{f}^$|\\/-'), 'escaped pattern matches literally'); } },
    { opts: { perLine: true }, text: 'a.b\nc+d', check: (r) => eq(r.text(), 'a\\.b|c\\+d') },
  ],
  'regex-splitter': { sample: true, check: (r) => { eq(r.text(), 'apples\npears\nbananas\nkiwis'); eq(r.stat('Pieces'), '4'); } },
  'regex-match-extractor': [
    { sample: true, check: (r) => eq(r.text(), 'INV-2024-001\nINV-2024-002\nINV-2023-118') },
    { opts: { group: 1, unique: true, join: ', ' }, check: (r) => eq(r.text(), '2024, 2023') },
    { opts: { group: 5 }, error: /only 2 capture/ },
  ],
  'diff-checker': [
    { sample: true, check: (r) => { eq(r.stat('Added lines'), '3'); eq(r.stat('Removed lines'), '2'); const p = r.textBy('Unified diff'); has(p, '-function add(a, b) {'); has(p, '+console.log(add(1, 2, 3));'); has(r.node().html, 'class="dl add"'); } },
    { text: 'Hello  World\nfoo', text2: 'hello world\nfoo', opts: { ws: true, ci: true }, check: (r) => eq(r.note().kind, 'ok') },
    { opts: { ws: false, ci: false }, check: (r) => eq(r.stat('Added lines'), '1') },
  ],

  // ---------- JWT ----------
  'jwt-decoder': [
    { sample: true, check: (r) => { const p = JSON.parse(r.textBy('Payload')); eq(p.name, 'Jane Doe'); eq(JSON.parse(r.textBy('Header')).alg, 'HS256'); has(r.table().rows.find((x) => x[0] === 'exp')[2], '2100-01-01T00:00:00Z'); eq(r.of('note')[0].kind, 'ok'); } },
    { opts: { secret: 'your-256-bit-secret' }, check: (r) => has(r.of('note').map((n) => n.text).join('|'), 'Signature verified (HS256)') },
    { opts: { secret: 'wrong' }, check: (r) => has(r.of('note').map((n) => n.text).join('|'), 'does NOT match') },
    { text: 'not.a.jwt.at.all', error: /3 parts/ },
  ],
  'jwt-generator-signer': [
    { sample: true, opts: { secret: 's3cret', exp: 30 }, check: (r) => {
      const tok = r.textBy('Token'); const [hd, pl] = jwtParts(tok); eq(hd.alg, 'HS256'); eq(pl.name, 'Jane Doe'); ok(pl.exp - pl.iat === 1800, 'exp = iat + 30 min');
      const [a, b, sig] = tok.split('.'); eq(sig, createHmac('sha256', 's3cret').update(`${a}.${b}`).digest('base64url'), 'HMAC signature'); return 'HS256 verified by node:crypto'; } },
    { before: async (api) => {
      const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
      api.__pub = publicKey; await api.setOpt('alg', 'RS256'); await api.setOpt('secret', privateKey.export({ type: 'pkcs8', format: 'pem' }));
    }, check: (r, api) => { const tok = r.textBy('Token'); const [a, b, sig] = tok.split('.'); ok(createVerify('RSA-SHA256').update(`${a}.${b}`).verify(api.__pub, Buffer.from(sig, 'base64url')), 'RS256 signature verifies'); return 'RS256 verified by node:crypto'; } },
    { before: async (api) => {
      const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
      api.__pub = publicKey; await api.setOpt('alg', 'ES256'); await api.setOpt('secret', privateKey.export({ type: 'pkcs8', format: 'pem' }));
    }, check: (r, api) => { const tok = r.textBy('Token'); const [a, b, sig] = tok.split('.'); ok(createVerify('SHA256').update(`${a}.${b}`).verify({ key: api.__pub, dsaEncoding: 'ieee-p1363' }, Buffer.from(sig, 'base64url')), 'ES256 signature verifies'); } },
    { opts: { alg: 'HS256', secret: 'x' }, text: '[1,2]', error: /must be a JSON object/ },
  ],

  // ---------- SQL ----------
  'sql-formatter': [
    { sample: true, check: (r) => { const t = r.text(); has(t, 'SELECT\n  u.id,\n  u.name,'); has(t, 'LEFT JOIN orders o ON o.user_id = u.id'); has(t, 'HAVING\n  count(o.id) > 2'); } },
    { opts: { kw: 'lower', lang: 'postgresql' }, check: (r) => has(r.text(), 'select\n  u.id') },
  ],
  'sql-minifier': { sample: true, check: (r) => eq(r.text(), "SELECT id,name FROM users WHERE note='two  spaces -- not a comment';") },
  'csv-to-sql-insert': [
    { sample: true, check: (r) => eq(r.text(), `INSERT INTO "my_table" ("id", "name", "email", "score", "active") VALUES\n  (1, 'Jane O''Neil', 'jane@example.com', 9.5, TRUE),\n  (2, 'Bob', 'bob@example.com', NULL, FALSE);\n`) },
    { opts: { multi: false, quote: '`', table: 'people', create: true }, check: (r) => { has(r.text(), 'CREATE TABLE `people` (\n  `id` INTEGER,\n  `name` TEXT,'); has(r.text(), '  `score` NUMERIC,'); has(r.text(), "INSERT INTO `people` (`id`, `name`, `email`, `score`, `active`) VALUES (2, 'Bob', 'bob@example.com', NULL, FALSE);"); } },
  ],
  'json-to-sql-insert': { sample: true, check: (r) => eq(r.text(), `INSERT INTO "my_table" ("id", "name", "tags", "active", "email") VALUES\n  (1, 'Jane', '["a","b"]', TRUE, NULL),\n  (2, 'Bob', NULL, NULL, 'bob@example.com');\n`) },
  'sql-insert-generator': { sample: true, check: (r) => eq(r.text(), `INSERT INTO "my_table" ("name", "email", "age") VALUES\n  ('Ada', 'ada@example.com', 36),\n  ('Linus', 'linus@example.com', 54);\n`) },
  'sql-in-clause-generator': [
    { sample: true, check: (r) => { eq(r.text(), "id IN ('A-100', 'B-200', 'C-300')"); eq(r.stat('Values'), '3'); } },
    { text: '1\n2\n3\n4\n5', opts: { chunk: 2, col: 'user_id' }, check: (r) => eq(r.text(), '(user_id IN (1, 2)\n OR user_id IN (3, 4)\n OR user_id IN (5))') },
    { text: "O'Brien", check: (r) => eq(r.text(), "user_id IN ('O''Brien')") },
  ],

  // ---------- YAML / XML ----------
  'yaml-formatter': [
    { sample: true, check: (r) => { eq(r.text(), 'name: demo\nservices:\n  web:\n    image: nginx:1.27\n    ports:\n      - 80:80\n      - 443:443\n  db:\n    image: postgres\n    env:\n      POSTGRES_PASSWORD: secret\n'); eq(r.note().kind, 'ok'); } },
    { text: 'a: [1, 2\nb: 3', error: /valid YAML/ },
  ],
  'yaml-to-json': [
    { sample: true, check: (r) => eq(r.text(), JSON.stringify({ app: 'demo', version: 2, features: ['offline', 'private'], owner: { name: 'Jane', admin: true } }, null, 2)) },
    { text: '{"a":1,"b":[true,null],"c":"x: y"}', check: (r) => { eq(r.text(), "a: 1\nb:\n  - true\n  - null\nc: 'x: y'\n"); has(r.note().text, 'JSON → YAML'); } },
  ],
  'xml-formatter': [
    { sample: true, check: (r) => eq(r.text(), '<?xml version="1.0"?>\n<catalog>\n  <book id="b1" lang="en">\n    <title>Offline &amp; Private</title>\n    <price currency="USD">9.99</price>\n  </book>\n  <!-- more -->\n  <book id="b2"/>\n</catalog>\n') },
    { opts: { mode: 'min' }, check: (r) => eq(r.text(), '<?xml version="1.0"?><catalog><book id="b1" lang="en"><title>Offline &amp; Private</title><price currency="USD">9.99</price></book><book id="b2"/></catalog>') },
    { text: '<a><b></a>', error: /well-formed/ },
  ],
  'xml-validator': [
    { sample: true, check: (r) => { eq(r.stat('Root'), 'root'); eq(r.stat('Elements'), '3'); eq(r.stat('Attributes'), '2'); eq(r.stat('Max depth'), '2'); } },
    { text: '<root><unclosed></root>', error: /well-formed/ },
  ],

  // ---------- JSON ----------
  'json-minifier': [
    { sample: true, check: (r) => eq(r.text(), '{"a":1,"b":[1,2,3],"c":{"d":"e f"}}') },
    { text: '{"a": 1,\n  "b": }', error: /line 2, column/ },
  ],
  'json-sort-keys': [
    { sample: true, check: (r) => eq(r.text(), JSON.stringify({ alpha: { a: 1, b: 2 }, mid: [{ x: 2, y: 1 }], zeta: 1 }, null, 2)) },
    { opts: { deep: false, desc: true, indent: 0 }, check: (r) => eq(r.text(), '{"zeta":1,"mid":[{"y":1,"x":2}],"alpha":{"b":2,"a":1}}') },
  ],
  'json-flatten': [
    { sample: true, check: (r) => eq(r.text(), JSON.stringify({ 'user.name': 'Jane', 'user.address.city': 'Paris', 'tags.0': 'a', 'tags.1': 'b', empty: {} }, null, 2)) },
    { opts: { arrays: 'brackets', sep: '/' }, check: (r) => has(r.text(), '"tags[0]": "a"') },
  ],
  'json-unflatten': { sample: true, check: (r) => eq(r.text(), JSON.stringify({ user: { name: 'Jane', address: { city: 'Paris' } }, tags: ['a', 'b'] }, null, 2)) },
  'json-escape': [
    { sample: true, check: (r) => { eq(r.text(), JSON.stringify('He said "hi"\nand left\t(tab) \\ done')); eq(JSON.parse(r.text()), 'He said "hi"\nand left\t(tab) \\ done', 'round trip'); } },
    { opts: { quotes: false, ascii: true }, text: 'é"', check: (r) => eq(r.text(), '\\u00e9\\"') },
  ],
  'json-unescape': [
    { sample: true, check: (r) => eq(r.text(), 'He said "hi"\nand left\t(tab) \\ done é') },
    { text: 'line1\\nline2 \\"q\\"', check: (r) => eq(r.text(), 'line1\nline2 "q"') },
  ],
  'jsonpath-tester': [
    { sample: true, check: (r) => eq(r.text(), JSON.stringify(['A', 'C'], null, 2)) },
    { opts: { path: '$..price' }, check: (r) => { eq(r.text(), JSON.stringify([8, 22, 12, 199], null, 2)); eq(r.stat('Results'), '4'); } },
    { opts: { path: '$.store.book[-1:].author', show: 'path' }, check: (r) => eq(JSON.parse(r.text())[0], "$['store']['book'][2]['author']") },
    // The safe evaluator must refuse code; the CSP would block eval anyway.
    { opts: { path: '$..book[?(constructor.constructor("return 1")())]', show: 'value' }, error: /isn’t valid/ },
  ],
  'json-to-typescript': [
    { sample: true, check: (r) => {
      const t = r.text();
      has(t, 'export interface Root {\n  id: number;\n  name: string;\n  email?: null;\n  roles: string[];\n  address: Address;\n  orders: Order[];\n}');
      has(t, 'export interface Order {\n  id: string;\n  total: number;\n  coupon?: string;\n}');
      has(t, 'export interface Address {\n  city: string;\n  zip: string;\n}'); } },
    { opts: { kind: 'type', root: 'api response', opt: false }, text: '[{"a":1,"b":null},{"a":"x"}]', check: (r) => { has(r.text(), 'export type ApiResponse = {\n  a: number | string;\n  b?: null;\n};'); has(r.text(), 'export type ApiResponse2 = ApiResponse[];'); } },
  ],

  // ---------- HTML / CSS ----------
  'html-formatter': { sample: true, check: (r) => { const t = r.text(); has(t, '<!doctype html>\n<html>\n  <head>\n    <title>Demo</title>\n    <style>\n      body {\n        margin: 0\n      }\n    </style>'); has(t, '    <div class="card">\n      <h1>Hello</h1>'); has(t, '        <li>One</li>'); has(t, '      console.log("hi")\n    </script>'); } },
  'html-minifier': [
    { sample: true, check: (r) => eq(r.text(), '<div class="card"><h1> Hello </h1><pre>  keep   this  </pre><style>a{color:#f00}</style></div>') },
    { opts: { attrs: true }, check: (r) => has(r.text(), '<div class=card>') },
    // Comments are removed until none is left, so none can be pieced together from what remains.
    { text: '<p>a</p><!<!-- x -->-- y --><p>b</p><!--[if IE]><i>ie</i><![endif]--><!-- open', check: (r) => eq(r.text(), '<p>a</p><p>b</p><!--[if IE]><i>ie</i><![endif]-->') },
  ],
  'css-formatter': { sample: true, check: (r) => eq(r.text(), '.card {\n  display: flex;\n  gap: 8px;\n  padding: 12px 16px\n}\n\n.card:hover,\n.card:focus {\n  color: #ff0000\n}\n\n@media (max-width:600px) {\n  .card {\n    display: block\n  }\n}\n') },
  'css-minifier': { sample: true, check: (r) => eq(r.text(), '.card{margin:0 auto;color:#f00;padding:12px 16px}.card:hover{color:#333}') },

  // ---------- mock data ----------
  'mock-data-generator': [
    { opts: { seed: 7, count: 25 }, check: async (r, api) => {
      const rows = JSON.parse(r.text()); eq(rows.length, 25, 'rows');
      for (const x of rows) { ok(Number.isInteger(x.id) && x.age >= 18 && x.age <= 80, `bad row ${JSON.stringify(x)}`); match(x.email, /^[a-z]+\.[a-z]+\d+@[\w.]+$/, 'email'); match(x.joined, /^\d{4}-\d\d-\d\d$/, 'date'); ok(typeof x.active === 'boolean', 'bool'); }
      eq(rows.map((x) => x.id).join(), Array.from({ length: 25 }, (_, i) => i + 1).join(), 'ids');
      const again = await api.run(); eq(again.text(), r.text(), 'same seed, same data'); return `${rows[0].name}, ${rows[0].city}`; } },
    { opts: { spec: 'n:int(5-5)\nx:pick(red|blue)', fmt: 'sql', count: 3 }, check: (r) => { has(r.text(), 'CREATE TABLE "mock_data" (\n  "n" INTEGER,\n  "x" TEXT\n);'); match(r.text(), /\(5, '(red|blue)'\)/); } },
    { opts: { spec: 'a:nope' }, error: /Unknown type “nope”/ },
  ],
  'mock-json-generator': { opts: { seed: 3, count: 4, spec: 'id:uuid\nprice:price\nwhen:datetime' }, check: (r) => {
    const rows = JSON.parse(r.text()); eq(rows.length, 4); for (const x of rows) { match(x.id, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/, 'uuid v4'); ok(x.price >= 1 && x.price <= 500, 'price'); match(x.when, /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/, 'datetime'); } } },
  'mock-csv-generator': { opts: { seed: 9, count: 5 }, check: (r) => { const ls = r.text().split('\n'); eq(ls.length, 6, 'header + 5 rows'); eq(ls[0], 'id,name,email,age,city,active,joined'); eq(r.table().rows.length, 5); } },

  // ---------- encoders ----------
  'base64-encoder': [
    { sample: true, check: (r) => eq(r.text(), b64('Hello, wörld! 👋')) },
    { opts: { url: true }, text: '\u00fb\u00ef\u00bf', check: (r) => eq(r.text(), Buffer.from('\u00fb\u00ef\u00bf').toString('base64url')) },
    { opts: { url: false, wrap: 76 }, text: 'x'.repeat(100), check: (r) => { const ls = r.text().split('\n'); eq(ls[0].length, 76); eq(ls.join(''), b64('x'.repeat(100))); } },
  ],
  'base64-decoder': [
    { sample: true, check: (r) => eq(r.textBy('Text'), 'Hello, wörld! 👋') },
    { text: 'data:text/plain;base64,' + Buffer.from('hi there').toString('base64url'), check: (r) => eq(r.textBy('Text'), 'hi there') },
    { text: Buffer.from([0, 255, 254, 1, 2]).toString('base64'), check: (r) => { eq(r.file().size, 5); eq(r.file().bytes.toString('hex'), '00fffe0102'); eq(r.note().kind, 'warn'); } },
    { text: 'abc$', error: /isn’t Base64/ },
  ],
  'url-encoder': [
    { sample: true, check: (r) => eq(r.text(), encodeURIComponent('name=Jane Doe & city=São Paulo/BR')) },
    { opts: { mode: 'uri' }, text: 'https://e.com/a b?q=ü', check: (r) => eq(r.text(), 'https://e.com/a%20b?q=%C3%BC') },
    { opts: { mode: 'form' }, text: 'a b&c', check: (r) => eq(r.text(), 'a+b%26c') },
  ],
  'url-decoder': [
    { sample: true, check: (r) => eq(r.text(), 'name=Jane Doe & city=São Paulo') },
    { text: 'a+b%20c', check: (r) => eq(r.text(), 'a b c') },
    { text: '%E0%A4%A', error: /broken %/ },
  ],
  'html-encoder': [
    { sample: true, check: (r) => eq(r.text(), '&lt;p class=&quot;x&quot;&gt;Fish &amp; chips — £5&lt;/p&gt;') },
    { opts: { mode: 'all' }, check: (r) => eq(r.text(), '&lt;p class=&quot;x&quot;&gt;Fish &amp; chips &mdash; &pound;5&lt;/p&gt;') },
    { opts: { mode: 'hex' }, text: '😀é', check: (r) => eq(r.text(), '&#x1F600;&#xE9;') },
  ],
  'html-decoder': { sample: true, check: (r) => eq(r.text(), '<p>Fish & chips — £5 © 😀</p>') },
  'hex-encoder': [
    { sample: true, check: (r) => { eq(r.text(), Buffer.from('Hello 👋').toString('hex').match(/../g).join(' ')); eq(r.stat('Bytes'), '10'); } },
    { opts: { sep: '\\x', upper: true }, text: 'Hi', check: (r) => eq(r.text(), '\\x48\\x69') },
  ],
  'hex-decoder': [
    { sample: true, check: (r) => eq(r.textBy('Text'), 'Hello 👋') },
    { text: '0x48 0x69', check: (r) => eq(r.textBy('Text'), 'Hi') },
    { text: '4', error: /even number/ },
  ],
  'text-to-binary': [
    { sample: true, check: (r) => eq(r.text(), '01001000 01101001 00100001') },
    { opts: { dir: 'dec' }, text: '01001000 01101001 11000011 10101001', check: (r) => eq(r.text(), 'Hié') },
    { opts: { dir: 'dec' }, text: '0102', error: /base-2/ },
  ],
  'text-to-ascii-codes': [
    { sample: true, check: (r) => eq(r.text(), '72 105 33') },
    { opts: { dir: 'dec' }, text: '72, 105, 128512', check: (r) => eq(r.text(), 'Hi😀') },
  ],
  'text-to-octal': [
    { sample: true, check: (r) => eq(r.text(), '110 151 041') },
    { opts: { dir: 'dec' }, text: '110 151', check: (r) => eq(r.text(), 'Hi') },
  ],
  'unicode-escape-converter': [
    { sample: true, check: (r) => eq(r.text(), 'Caf\\u00e9 \\u2615 \\ud83d\\ude00') },
    { opts: { style: 'es6' }, check: (r) => eq(r.text(), 'Caf\\u{e9} \\u{2615} \\u{1f600}') },
    { opts: { style: 'python' }, check: (r) => eq(r.text(), 'Caf\\u00e9 \\u2615 \\U0001f600') },
    { opts: { dir: 'dec' }, text: 'Caf\\u00e9 \\u{1F600} \\ud83d\\ude00 U+2615 &#x41;&#66;', check: (r) => eq(r.text(), 'Café 😀 😀 ☕ AB') },
  ],
  'text-to-unicode-code-points': [
    { sample: true, check: (r) => eq(r.text(), 'U+0048 U+00E9 U+1F600') },
    { opts: { dir: 'dec' }, text: 'U+48 U+1F600', check: (r) => eq(r.text(), 'H😀') },
    { opts: { dir: 'dec' }, text: '110000', error: /beyond/ },
  ],
  'base32-encode-decode': [
    { sample: true, check: (r) => eq(r.text(), 'JBSWY3DPEE======') },
    { text: 'foobar', check: (r) => eq(r.text(), 'MZXW6YTBOI======') },
    { opts: { dir: 'dec' }, text: 'mzxw6ytboi', check: (r) => eq(r.textBy('Text'), 'foobar') },
  ],
  'rot13': [
    { sample: true, check: (r) => eq(r.text(), 'Uryyb, Jbeyq! 123') },
    { opts: { kind: '47' }, text: 'Hello!', check: (r) => eq(r.text(), 'w6==@P') },
    { opts: { kind: 'caesar', shift: -3 }, text: 'Dbc', check: (r) => eq(r.text(), 'Ayz') },
  ],
  'morse-code-translator': [
    { sample: true, check: (r) => eq(r.text(), '... --- ... / .... . .-.. .--.') },
    { text: '.... .. / - .... . .-. .', check: (r) => { eq(r.text(), 'HI THERE'); has(r.note().text, 'Morse'); } },
  ],
  'unicode-character-inspector': { sample: true, check: (r) => {
    eq(r.stat('Characters'), '5'); eq(r.stat('Invisible / control'), '1');
    const rows = r.table().rows; eq(rows[1].slice(1, 6).join('|'), 'U+00E9|Lowercase letter|Latin|C3 A9|00E9'); eq(rows[2][4], 'F0 9F 98 80'); eq(rows[3][0], '⟨U+200B⟩'); eq(rows[3][2], 'Format (invisible)'); } },
  'hash-generator': [
    { sample: true, check: (r) => { const m = rowsOf(r.table()); for (const [a, n] of [['MD5', 'md5'], ['SHA-1', 'sha1'], ['SHA-256', 'sha256'], ['SHA-512', 'sha512'], ['SHA3-256', 'sha3-256'], ['SHA-384', 'sha384'], ['SHA-224', 'sha224'], ['RIPEMD-160', 'ripemd160'], ['SHA3-512', 'sha3-512'], ['BLAKE2b-512', 'blake2b512'], ['BLAKE2s-256', 'blake2s256']]) eq(m[a], sha(n, 'hello'), a); eq(m.CRC32, '3610a686'); eq(m['Keccak-256'], '1c8aff950685c2ed4bc3174f3472287b56d9517b9c948127319a09a7a36deac8'); eq(m.BLAKE3, 'ea8f163db38682925e4491c5e58d4bb3506ef8c14eb78a86e908c5624a67200f'); return '14 algorithms match node:crypto'; } },
    { opts: { key: 'key', hmacAlgo: 'SHA-256' }, text: 'The quick brown fox jumps over the lazy dog', check: (r) => eq(r.text(), createHmac('sha256', 'key').update('The quick brown fox jumps over the lazy dog').digest('hex')) },
    { opts: { key: '', algo: 'SHA-1', upper: true }, text: 'abc', check: (r) => { eq(r.text(), sha('sha1', 'abc').toUpperCase()); has(r.note().text, Buffer.from(sha('sha1', 'abc'), 'hex').toString('base64')); } },
  ],
  'uuid-generator': [
    { check: (r) => { const ids = r.text().split('\n'); eq(ids.length, 5); for (const u of ids) match(u, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/); eq(new Set(ids).size, 5, 'unique'); } },
    { opts: { ver: '7', count: 50 }, check: (r) => { const ids = r.text().split('\n'); eq(ids.length, 50); for (const u of ids) match(u, /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab]/); eq([...ids].sort().join(), ids.join(), 'v7 sorts by time'); const ms = parseInt(ids[0].replace(/-/g, '').slice(0, 12), 16); ok(Math.abs(ms - Date.now()) < 60000, 'v7 timestamp is now'); } },
    { opts: { ver: '4', count: 1, upper: true, braces: true, dashes: false }, check: (r) => match(r.text(), /^\{[0-9A-F]{32}\}$/) },
  ],
  'nano-id-generator': [
    { check: (r) => { const ids = r.text().split('\n'); eq(ids.length, 5); for (const x of ids) match(x, /^[A-Za-z0-9_-]{21}$/); eq(r.stat('Randomness'), '126 bits'); } },
    { opts: { kind: 'ulid', count: 3 }, check: (r) => { for (const x of r.text().split('\n')) match(x, /^[0-9A-HJKMNP-TV-Z]{26}$/); } },
    { opts: { kind: 'custom', alpha: 'ab', size: 64, count: 1 }, check: (r) => match(r.text(), /^[ab]{64}$/) },
  ],
  'timestamp-converter': [
    { text: '1700000000', check: (r) => { const m = rowsOf(r.table()); eq(m['ISO 8601 (UTC)'], '2023-11-14T22:13:20.000Z'); eq(m['Unix milliseconds'], '1700000000000'); eq(m['ISO week'], '2023-W46'); eq(m['Day of year'], '318'); has(r.note().text, 'seconds'); } },
    { text: '1700000000123', check: (r) => { eq(rowsOf(r.table())['ISO 8601 (UTC)'], '2023-11-14T22:13:20.123Z'); has(r.note().text, 'milliseconds'); } },
    { text: '2024-03-01T14:30:00Z', opts: { tz: 'Asia/Kolkata' }, check: (r) => { const m = rowsOf(r.table()); eq(m['Unix seconds'], '1709303400'); has(m['Date & time'], '20:00:00'); } },
    { text: 'not a date', error: /Couldn’t read/ },
  ],

  // ---------- URLs ----------
  'url-parser': { sample: true, check: (r) => { const m = rowsOf(r.table(0)); eq(m.Host, 'shop.example.com'); eq(m.Port, '8443'); eq(m.Path, '/products/view'); eq(m.Hash, '#reviews'); eq(m.Password, '••••'); eq(r.table(1).rows.map((x) => x.join('=')).join('&'), 'id=42&tag=a&tag=b&q=red shoes'); } },
  'url-cleaner': [
    { sample: true, check: (r) => { eq(r.text(), 'https://example.com/article?id=7\nhttps://shop.example.com/p/9?color=red'); eq(r.stat('Trackers removed'), '5'); } },
    { text: 'https://e.com/?a=1#frag', opts: { hash: true }, check: (r) => eq(r.text(), 'https://e.com/?a=1') },
  ],
  'utm-cleaner': { sample: true, check: (r) => { eq(r.text(), 'https://example.com/pricing?plan=pro'); eq(r.stat('UTM tags removed'), '2'); } },
  'query-string-parser': { sample: true, check: (r) => { eq(r.table().rows.length, 6); eq(r.textBy('JSON'), JSON.stringify({ name: 'Jane Doe', tags: ['a', 'b'], page: '2', empty: '', flag: '' }, null, 2)); } },
  'query-string-builder': [
    { sample: true, check: (r) => { eq(r.text(), 'https://shop.example.com/search?q=red%20shoes&size=42&color=navy%20%26%20white&tags=a&tags=b'); const u = new URL(r.text()); eq(u.searchParams.get('color'), 'navy & white'); eq(u.searchParams.getAll('tags').join(), 'a,b'); } },
    { opts: { base: '', sort: true }, text: '{"b":2,"a":[1,"x y"]}', check: (r) => eq(r.text(), 'a=1&a=x%20y&b=2') },
  ],
  'utm-link-builder': [
    { check: (r) => { const u = new URL(r.text()); eq(u.searchParams.get('utm_source'), 'newsletter'); eq(u.searchParams.get('utm_campaign'), 'spring_sale'); eq(u.searchParams.has('utm_term'), false); } },
    { opts: { campaign: 'Black Friday 2024', content: 'Hero Banner' }, check: (r) => { const u = new URL(r.text()); eq(u.searchParams.get('utm_campaign'), 'black_friday_2024'); eq(u.searchParams.get('utm_content'), 'hero_banner'); } },
    { opts: { source: '' }, check: (r) => eq(r.note().kind, 'warn') },
  ],

  // ---------- HTTP ----------
  'curl-converter': [
    { sample: true, check: (r) => {
      const js = r.text(); compiles(js, 'fetch code'); has(js, 'fetch("https://api.example.com/v1/users?notify=true"'); has(js, '"Authorization": "Bearer TOKEN"'); has(js, 'body: JSON.stringify({\n    "name": "Jane",');
      const m = rowsOf(r.table()); eq(m.Method, 'POST'); eq(m['Header: Content-Type'], 'application/json'); return 'fetch code compiles'; } },
    { opts: { lang: 'axios' }, check: (r) => { compiles(r.text(), 'axios code'); has(r.text(), 'method: "post"'); has(r.text(), 'data: {\n    "name": "Jane",'); } },
    { opts: { lang: 'python' }, check: (r) => { has(r.text(), 'response = requests.post("https://api.example.com/v1/users?notify=true", headers=headers, json={"name":"Jane","roles":["admin"],"active":True})'); } },
    { opts: { lang: 'httpie' }, check: (r) => eq(r.text(), `http POST 'https://api.example.com/v1/users?notify=true' 'Authorization:Bearer TOKEN' 'name=Jane' 'roles:=["admin"]' 'active:=true'`) },
    { opts: { lang: 'go' }, check: (r) => { has(r.text(), 'http.NewRequest("POST", "https://api.example.com/v1/users?notify=true", strings.NewReader('); has(r.text(), 'req.Header.Set("Authorization", "Bearer TOKEN")'); } },
    { opts: { lang: 'fetch' }, text: `curl "https://e.com/form" -u admin:pw --data-urlencode "msg=a b&c" -H $'X-Note: it\\'s'`, check: (r) => { const m = rowsOf(r.table()); eq(m.Method, 'POST'); eq(m.Body, 'msg=a%20b%26c'); eq(m['Header: X-Note'], "it's"); has(r.text(), `"Authorization": "Basic ${Buffer.from('admin:pw').toString('base64')}"`); compiles(r.text(), 'fetch'); } },
    { text: `curl -G https://e.com/s -d q=1 -d page=2`, check: (r) => { const m = rowsOf(r.table()); eq(m.Method, 'GET'); eq(m.URL, 'https://e.com/s?q=1&page=2'); } },
    { text: 'wget https://e.com', error: /starts with curl/ },
    // Values are written as inert literals: no </script> break-out, no PHP interpolation, and Python keeps the text inside strings.
    { text: `curl 'https://e.com/$HOME' -H 'X-Note: </script><b>' -H 'Content-Type: application/json' -d '{"note":"true story, null","ok":true,"n":null}'`, check: (r) => { const t = r.text(); compiles(t, 'fetch'); lacks(t, '</script>'); has(t, '"X-Note": "\\u003c/script\\u003e\\u003cb\\u003e"'); } },
    { opts: { lang: 'php' }, text: `curl 'https://e.com/$HOME' -H "X-It: it's \\\\ ok"`, check: (r) => { has(r.text(), "curl_init('https://e.com/$HOME');"); has(r.text(), "'X-It: it\\'s \\\\ ok',"); } },
    { opts: { lang: 'python' }, text: `curl https://e.com -H 'Content-Type: application/json' -d '{"note":"true story, null","ok":true,"n":null,"x":[false,1.5]}'`, check: (r) => has(r.text(), 'json={"note":"true story, null","ok":True,"n":None,"x":[False,1.5]}') },
  ],
  'curl-generator': [
    { check: (r) => eq(r.text(), `curl 'https://api.example.com/v1/items' \\\n  -H 'Accept: application/json' \\\n  -H 'Authorization: Bearer TOKEN' \\\n  -L`) },
    { opts: { method: 'PUT', body: '{"a":1}', user: 'u:p', headers: '' }, check: (r) => eq(r.text(), `curl -X PUT 'https://api.example.com/v1/items' \\\n  -H 'Content-Type: application/json' \\\n  -u 'u:p' \\\n  --data-raw '{"a":1}' \\\n  -L`) },
    { opts: { headers: 'no colon' }, error: /needs a colon/ },
  ],
  'fetch-code-generator': { opts: { method: 'POST', body: '{"name":"Jane"}' }, check: (r) => { compiles(r.text(), 'fetch'); has(r.text(), 'method: "POST"'); has(r.text(), '"Content-Type": "application/json"'); has(r.text(), 'await res.json()'); } },
  'axios-code-generator': { opts: { method: 'DELETE', user: 'bob:pw' }, check: (r) => { compiles(r.text(), 'axios'); has(r.text(), 'auth: { username: "bob", password: "pw" }'); has(r.text(), 'method: "delete"'); } },
  'httpie-command-generator': { opts: { method: 'POST', body: 'a=1&b=x%20y', headers: '' }, check: (r) => eq(r.text(), `http --form --follow POST 'https://api.example.com/v1/items' 'Content-Type:application/x-www-form-urlencoded' 'a=1' 'b=x y'`) },
  'http-status-codes': [
    { check: (r) => ok(r.table().rows.length >= 60, 'all codes') },
    { text: '404', check: (r) => eq(r.table().rows.map((x) => x.join('|')).join(), '404|Not Found|No resource at this URL.') },
    { text: '5xx', check: (r) => ok(r.table().rows.every((x) => x[0].startsWith('5')) && r.table().rows.length === 11, '5xx') },
    { text: 'redirect', check: (r) => eq(r.table().rows.map((x) => x[0]).join(), '307,308') },
  ],
  'http-headers-reference': { text: 'cors', check: (r) => ok(r.table().rows.length >= 5 && r.table().rows.every((x) => /cors/i.test(x.join(' '))), 'cors headers') },
  'mime-type-lookup': [
    { text: 'report.docx', check: (r) => eq(r.table().rows[0][1], 'application/vnd.openxmlformats-officedocument.wordprocessingml.document') },
    { text: 'image/webp', check: (r) => eq(r.table().rows[0][0], '.webp') },
    { text: 'qqqq', check: (r) => has(r.note().text, 'octet-stream') },
  ],
  'git-command-reference': { text: 'undo', check: (r) => { ok(r.table().rows.length >= 6, 'undo commands'); has(r.table().rows.map((x) => x[1]).join(), 'git reflog'); } },
  'ascii-table': [
    { check: (r) => { eq(r.table().rows.length, 128); eq(r.table().rows[65].join('|'), '65|41|101|01000001|A|&#65;'); eq(r.table().rows[27][4], 'ESC'); } },
    { text: '0x7e', check: (r) => eq(r.table().rows[0][4], '~') },
  ],
  'gitignore-generator': [
    { check: (r) => { const t = r.text(); has(t, '# ---- Node ----\nnode_modules/'); has(t, '.DS_Store'); has(t, '.env\n.env.*\n!.env.example'); lacks(t, '__pycache__'); } },
    { opts: { t_Node: false, t_Envsecrets: false, t_macOS: false, t_Windows: false, t_VSCode: false }, check: (r) => eq(r.note().text, 'Tick at least one template'), state: 'ready' },
  ],
  'conventional-commit-builder': [
    { check: (r) => eq(r.text(), 'feat(parser): support quoted fields') },
    { opts: { type: 'fix', scope: '', subject: 'Handle empty rows.', body: 'Rows with only commas crashed the import.', breaking: true, breakingText: 'Empty rows are now skipped.', issues: '12, #31' }, check: (r) => eq(r.text(), 'fix!: handle empty rows\n\nRows with only commas crashed the import.\n\nBREAKING CHANGE: Empty rows are now skipped.\nCloses #12\nCloses #31') },
  ],
  'git-branch-name-generator': [
    { check: (r) => eq(r.text(), 'feature/ABC-123-add-login-with-magic-links') },
    { opts: { type: 'hotfix', ticket: '', title: 'Crème brûlée: déjà vu!', sep: '_', max: 20 }, check: (r) => eq(r.text(), 'hotfix/creme_brulee') },
  ],
  'semver-parser': [
    { sample: true, check: (r) => { const m = rowsOf(r.table()); eq(m['Pre-release'], 'rc.1'); eq(m.Build, 'build.5'); eq(m.Stable, 'No'); eq(r.textBy('Sorted (lowest first)'), '1.2.3-alpha\n1.2.3\n1.10.0\n2.0.0-rc.1+build.5\n2.0.0'); } },
    { text: '1.2', error: /isn’t a valid semantic version/ },
  ],
  'semver-calculator': [
    { sample: true, check: (r) => { eq(r.table().rows.map((x) => x[1]).join(' '), '2.0.0 1.5.0 1.4.3 2.0.0-beta.0 1.5.0-beta.0 1.4.3-beta.0 1.4.3-beta.0'); eq(r.note().kind, 'ok'); } },
    { text: '1.0.0-beta.2', opts: { range: '^1.0.0' }, check: (r) => { eq(r.table().rows.map((x) => x[1]).join(' '), '1.0.0 1.0.0 1.0.0 2.0.0-beta.0 1.1.0-beta.0 1.0.1-beta.0 1.0.0-beta.3'); eq(r.note().kind, 'warn'); } },
    { text: '0.3.5', opts: { range: '^0.2.0 || ~0.3.1' }, check: (r) => eq(r.note().kind, 'ok') },
    { text: '0.4.0', opts: { range: '^0.3.0' }, check: (r) => eq(r.note().kind, 'warn') },
    { text: '1.9.0', opts: { range: '1.2.3 - 1.9.0' }, check: (r) => eq(r.note().kind, 'ok') },
  ],
  'github-url-parser': [
    { sample: true, check: (r) => { const m = rowsOf(r.table()); eq(m.Kind, 'File'); eq(m.Owner, 'octocat'); eq(m.Repository, 'hello-world'); eq(m.Ref, 'main'); eq(m.Path, 'src/app.js'); eq(m.Lines, '10–20'); eq(m['Raw URL'], 'https://raw.githubusercontent.com/octocat/hello-world/main/src/app.js'); eq(m['SSH clone'], 'git@github.com:octocat/hello-world.git'); } },
    { text: 'git@github.com:acme/tools.git', check: (r) => { const m = rowsOf(r.table()); eq(m.Kind, 'SSH clone URL'); eq(m.Repository, 'tools'); } },
    { text: 'https://github.com/acme/tools/pull/42', check: (r) => { const m = rowsOf(r.table()); eq(m.Kind, 'Pull request'); eq(m.Number, '42'); } },
  ],
  'cron-expression-helper': [
    { sample: true, opts: { tz: 'utc', count: 20 }, check: (r) => {
      eq(r.textBy('In words'), 'Every 15 minutes from 09:00 to 17:59 on weekdays');
      const ds = r.table(0).rows.map((x) => new Date(x[1].replace(' UTC', 'Z').replace(' ', 'T')));
      eq(ds.length, 20); let prev = Date.now();
      for (const d of ds) { ok(+d > prev, 'ascending'); prev = +d; ok(d.getUTCDay() >= 1 && d.getUTCDay() <= 5, `weekday ${d.toISOString()}`); ok(d.getUTCHours() >= 9 && d.getUTCHours() <= 17, 'hours'); ok(d.getUTCMinutes() % 15 === 0, 'minutes'); }
      return r.textBy('In words'); } },
    { text: '0 0 29 2 *', opts: { tz: 'utc', count: 2 }, check: (r) => { eq(r.textBy('In words'), 'At 00:00 on day 29 of the month in February'); const ds = r.table(0).rows.map((x) => x[1]); ok(ds.every((d) => /-02-29 00:00/.test(d)), `leap days ${ds}`); } },
    { text: '@weekly', opts: { tz: 'utc', count: 1 }, check: (r) => eq(r.textBy('In words'), 'At 00:00 on Sunday') },
    { text: '30 4 1,15 * 5', opts: { tz: 'utc', count: 1 }, check: (r) => eq(r.textBy('In words'), 'At 04:30 on day 1 and 15 of the month or on Friday') },
    { text: '61 * * * *', error: /outside 0–59/ },
    { text: '* * *', error: /5 fields/ },
  ],

  // ---------- network ----------
  'subnet-cidr-calculator': [
    { sample: true, check: (r) => { const m = rowsOf(r.table()); eq(m.Network, '192.168.10.0/26'); eq(m['Subnet mask'], '255.255.255.192'); eq(m['Wildcard mask'], '0.0.0.63'); eq(m.Broadcast, '192.168.10.63'); eq(m['First usable'], '192.168.10.1'); eq(m['Last usable'], '192.168.10.62'); eq(r.stat('Usable hosts'), '62'); eq(r.stat('Type'), 'Private (RFC 1918)'); eq(m['Reverse DNS zone'], '10.168.192.in-addr.arpa'); } },
    { text: '10.1.2.3 255.255.240.0', check: (r) => { eq(rowsOf(r.table()).Network, '10.1.0.0/20'); eq(r.stat('Usable hosts'), '4,094'); } },
    { text: '8.8.8.8/32', check: (r) => { eq(r.stat('Usable hosts'), '1'); eq(r.stat('Type'), 'Public'); } },
    { text: '10.0.0.1 255.0.255.0', error: /valid subnet mask/ },
    { text: '300.1.1.1/8', error: /valid IPv4/ },
  ],
  'subnet-splitter': [
    { sample: true, check: (r) => { eq(r.table().rows.map((x) => x[1]).join(' '), '10.0.0.0/24 10.0.1.0/24 10.0.2.0/24 10.0.3.0/24'); eq(r.table().rows[3][2], '10.0.3.1 – 10.0.3.254'); } },
    { opts: { by: 'prefix', prefix: 26 }, text: '192.168.0.0/24', check: (r) => { eq(r.table().rows.length, 4); eq(r.table().rows[1][1], '192.168.0.64/26'); } },
    { opts: { by: 'count', count: 3 }, text: '192.168.0.0/24', check: (r) => eq(r.stat('Subnets'), '4') },
  ],
  'ip-range-to-cidr': [
    { sample: true, check: (r) => eq(r.text(), '192.168.1.10/31\n192.168.1.12/30\n192.168.1.16/28\n192.168.1.32/27\n192.168.1.64/28\n192.168.1.80/32') },
    { text: '10.0.0.0 - 10.0.255.255', check: (r) => eq(r.text(), '10.0.0.0/16') },
    { text: '172.16.5.0/22', check: (r) => eq(r.text(), '172.16.4.0 - 172.16.7.255') },
  ],
  'ipv6-calculator': [
    { sample: true, check: (r) => { const m = rowsOf(r.table()); eq(m.Compressed, '2001:db8:abcd:12::1'); eq(m.Expanded, '2001:0db8:abcd:0012:0000:0000:0000:0001'); eq(m.Network, '2001:db8:abcd:12::/64'); eq(m['Last address'], '2001:0db8:abcd:0012:ffff:ffff:ffff:ffff'); eq(r.stat('Type'), 'Documentation'); eq(r.stat('Addresses'), '18,446,744,073,709,551,616'); } },
    { text: '::ffff:192.0.2.1', check: (r) => { eq(rowsOf(r.table()).Compressed, '::ffff:c000:201'); eq(r.stat('Type'), 'IPv4-mapped'); } },
    { text: 'fe80:0:0:0:0:0:0:1', check: (r) => { eq(rowsOf(r.table()).Compressed, 'fe80::1'); eq(r.stat('Type'), 'Link-local'); } },
    { text: '1::2::3', error: /only once/ },
  ],
  'ip-address-converter': [
    { sample: true, check: (r) => { const m = rowsOf(r.table()); eq(m.Integer, '3232235777'); eq(m.Hex, '0xC0A80101'); eq(m.Binary, '11000000.10101000.00000001.00000001'); eq(m['IPv6-mapped'], '::ffff:192.168.1.1'); } },
    { text: '3232235777', check: (r) => eq(rowsOf(r.table())['Dotted decimal'], '192.168.1.1') },
  ],
  'chmod-calculator': [
    { sample: true, check: (r) => { eq(r.stat('Symbolic'), 'rwxr-xr-x'); eq(r.textBy('Command'), 'chmod 755 script.sh'); eq(r.table().rows[1].join('|'), 'group|yes|—|yes|5'); } },
    { text: 'rw-r-----', check: (r) => eq(r.stat('Octal'), '640') },
    { text: '4755', opts: { recursive: true }, check: (r) => { eq(r.stat('Symbolic'), 'rwsr-xr-x'); has(r.note().text, 'setuid'); eq(r.textBy('Command'), 'chmod -R 4755 script.sh'); } },
    { text: 'rwxrwxrwt', check: (r) => eq(r.stat('Octal'), '1777') },
    { text: '999', error: /octal mode/ },
  ],
  'user-agent-inspector': [
    { text: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Mobile/15E148 Safari/604.1', check: (r) => { const m = rowsOf(r.table()); eq(m.Browser, 'Safari 17.4'); eq(m['Operating system'], 'iOS 17.4'); eq(m.Device, 'Phone'); eq(m.Engine, 'WebKit'); } },
    { text: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36 Edg/124.0.2478.51', check: (r) => { const m = rowsOf(r.table()); eq(m.Browser, 'Microsoft Edge 124.0.2478.51'); eq(m['Operating system'], 'Windows 10/11'); eq(m.Engine, 'Blink'); } },
    { text: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Mobile Safari/537.36', check: (r) => { const m = rowsOf(r.table()); eq(m['Operating system'], 'Android 14'); eq(m.Device, 'Phone'); } },
    { text: 'curl/8.5.0', check: (r) => eq(rowsOf(r.table())['Bot or script'], 'Yes') },
  ],
  'browser-info': { check: (r) => { const m = rowsOf(r.table()); eq(m['Window'], '420 × 900'); has(m.Browser, 'Chrome'); eq(m['WebAssembly'], 'Yes'); ok(m['Time zone'].length > 0, 'tz'); } },
  'keyboard-inspector': { widget: async ({ page, assert }) => {
    await page.keyboard.press('Shift+KeyA');
    await page.waitForFunction(() => document.querySelector('#kb-key')?.textContent === 'A');
    const t = await page.textContent('#kb-out');
    assert(/event\.key"A"/.test(t.replace(/\s+/g, '')) || t.includes('"A"'), `key shown: ${t}`);
    assert(t.includes('KeyA') && t.includes('Shift') && t.includes('65'), `code/keyCode/modifiers: ${t}`);
    const code = await page.$eval('#kb-out textarea', (e) => e.value);
    assert(code.includes('event.key === "A" && event.shiftKey'), code);
    await page.keyboard.press('ArrowLeft');
    await page.waitForFunction(() => document.querySelector('#kb-key')?.textContent === 'ArrowLeft');
    return 'Shift+A and ArrowLeft read correctly';
  } },

  // ---------- playgrounds ----------
  'html-css-js-playground': { widget: async ({ page, assert }) => {
    const shadow = () => page.evaluate(() => document.querySelector('#preview').shadowRoot.innerHTML);
    assert((await shadow()).includes('<h1>Hello, playground</h1>'), 'initial preview');
    await page.fill('#pg-html', '<p class="x">Hi <b>there</b></p><img src="x" onerror="window.__pwned=1"><script>window.__pwned=1</script>');
    await page.fill('#pg-css', '.x { color: rgb(255, 0, 0); }');
    await page.waitForFunction(() => document.querySelector('#preview').shadowRoot.innerHTML.includes('class="x"'));
    const color = await page.evaluate(() => getComputedStyle(document.querySelector('#preview').shadowRoot.querySelector('.x')).color);
    assert(color === 'rgb(255, 0, 0)', `css applied: ${color}`);
    // The CSS stays inside the preview.
    const outside = await page.evaluate(() => { const p = document.createElement('p'); p.className = 'x'; document.body.append(p); const c = getComputedStyle(p).color; p.remove(); return c; });
    assert(outside !== 'rgb(255, 0, 0)', 'css leaked out of the preview');
    const html = await shadow(); assert(!html.includes('onerror') && !html.includes('<script'), 'preview sanitized');
    await page.fill('#pg-js', 'console.log("sum", [1,2,3].reduce((a,b)=>a+b)); console.warn({a:1}); return 42;');
    await page.click('#run');
    await page.waitForFunction(() => document.querySelector('#pg-status')?.textContent === 'Finished');
    const con = await page.textContent('#console');
    assert(con.includes('sum 6') && con.includes('{ a: 1 }') && con.includes('← 42'), `console: ${con}`);
    assert(await page.evaluate(() => window.__pwned === undefined), 'injected script ran');
    return 'preview isolated, JS console works';
  } },
  'css-playground': { widget: async ({ page, assert }) => {
    await page.fill('#pg-css', '.card { padding: 31px; }');
    await page.waitForFunction(() => getComputedStyle(document.querySelector('#preview').shadowRoot.querySelector('.card')).paddingTop === '31px');
    assert(!(await page.$('#pg-js')), 'no JS editor');
    await page.click('text=Export as one HTML file');
    const doc = await page.$eval('.out-text', (e) => e.value);
    assert(doc.includes('.card { padding: 31px; }') && doc.includes('<h1>Hello, playground</h1>'), 'export');
    return 'live CSS preview + export';
  } },
  'javascript-playground': { widget: async ({ page, assert }) => {
    await page.click('#run');
    await page.waitForFunction(() => document.querySelector('#pg-status')?.textContent === 'Finished');
    let con = await page.textContent('#console');
    assert(con.includes('{ offline: 1, tools: 2, are: 1, the: 1, best: 1 }') && /loop: [\d.]+ ms/.test(con) && con.includes('← 499999500000'), `default program: ${con}`);
    await page.fill('#pg-js', 'const x = ;');
    await page.click('#run');
    await page.waitForFunction(() => document.querySelector('#pg-status')?.textContent === 'Finished');
    con = await page.textContent('#console'); assert(/SyntaxError|Unexpected token/.test(con) && con.includes('(line 1)'), `syntax error: ${con}`);
    await page.fill('#pg-js', 'await fetch("https://example.com")');
    await page.click('#run');
    await page.waitForFunction(() => document.querySelector('#pg-status')?.textContent === 'Finished');
    con = await page.textContent('#console'); assert(con.includes('offline'), `fetch blocked: ${con}`);
    await page.fill('#pg-js', 'while (true) {}');
    await page.click('#run');
    await page.waitForFunction(() => document.querySelector('#pg-status')?.textContent === 'Timed out', null, { timeout: 10000 });
    assert(await page.evaluate(() => 1 + 1) === 2, 'page stays responsive');
    return 'runs, reports errors, blocks network, stops endless loops';
  } },
  'code-to-image': [
    { sample: true, check: (r) => { const im = r.image(); eq(im.type, 'image/png'); ok(im.w > 600 && im.h > 300, `size ${im.w}×${im.h}`); ok(im.px.tl.slice(0, 3).every((v, i) => Math.abs(v - [0xf9, 0x73, 0x16][i]) <= 3), `gradient start colour ${im.px.tl}`); has(r.of('image')[0].label, 'typescript'); return `${im.w}×${im.h}`; } },
    { opts: { pad: 0, chrome: false, theme: 'light', numbers: false }, check: (r) => { const im = r.image(); eq(im.px.tl.slice(0, 3).join(), '255,255,255', 'light background'); } },
  ],
};
