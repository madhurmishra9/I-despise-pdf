// File tools. Archives are made with Python's own zipfile, tarfile and gzip (not the app's code),
// including hostile ones: paths that climb out of the folder, absolute paths, and an archive that
// would unpack to more than the device can hold. Checksums are worked out here with node:crypto.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync, utimesSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { unzipSync, strFromU8 } from 'fflate';
import { eq, has, lacks, ok, match } from './_assert.mjs';
import { put, dir } from './_fixtures.mjs';

const sha = (b) => createHash('sha256').update(b).digest('hex');
const unzip = (f) => unzipSync(new Uint8Array(f.bytes));
const py = (code) => execFileSync('python3', ['-I', '-c', code], { cwd: dir });
const PNG1 = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
const F = {
  a: put('alpha.txt', 'alpha file\n'), b: put('bravo.txt', 'bravo file, a little longer\n'), aCopy: put('copy-of-alpha.txt', 'alpha file\n'),
  aOther: join(dir, 'other'), png: put('pixel.png', PNG1), pngAsPdf: put('report.pdf', PNG1),
  exe: put('invoice.pdf.exe', Buffer.concat([Buffer.from('MZ'), Buffer.alloc(200)])), json: put('data.json', '{"a": [1, 2, 3]}'), csv: put('table.csv', 'name,qty\npen,2\ncup,5\n'),
  crlf: put('windows.txt', 'one\r\ntwo\r\nthree\r\n'), bin: put('bytes.bin', Buffer.from(Array.from({ length: 4096 }, (_, i) => (i * 7919 + 13) & 255))),
  v1: put('v1.txt', 'line one\nline two\nline three\n'), v2: put('v2.txt', 'line one\nline 2\nline three\n'),
};
mkdirSync(F.aOther, { recursive: true }); F.aOther = join(F.aOther, 'alpha.txt'); writeFileSync(F.aOther, 'a different alpha\n');
py(`import zipfile, tarfile, gzip, io, time
z = zipfile.ZipFile('mixed.zip', 'w')
z.writestr(zipfile.ZipInfo('docs/'), '')
z.writestr(zipfile.ZipInfo('docs/readme.md', (2024, 5, 6, 7, 8, 10)), '# Read me\\n' * 50, compress_type=zipfile.ZIP_DEFLATED)
z.writestr(zipfile.ZipInfo('hello.txt', (2023, 1, 2, 3, 4, 6)), 'hello world\\n', compress_type=zipfile.ZIP_STORED)
z.write('pixel.png', 'img/pixel.png', compress_type=zipfile.ZIP_DEFLATED)
z.writestr('../../evil.txt', 'escaped?')
z.writestr('/etc/abs.txt', 'absolute?')
z.writestr('caf\\u00e9/na\\u00efve.txt', 'utf-8 names')
z.comment = b'made for the tests'
z.close()
docx = zipfile.ZipFile('letter.docx', 'w', zipfile.ZIP_DEFLATED)
docx.writestr('[Content_Types].xml', '<Types/>'); docx.writestr('word/document.xml', '<w:document/>'); docx.close()
ep = zipfile.ZipFile('book.epub', 'w'); ep.writestr('mimetype', 'application/epub+zip', compress_type=zipfile.ZIP_STORED); ep.writestr('META-INF/container.xml', '<c/>', compress_type=zipfile.ZIP_DEFLATED); ep.close()
t = tarfile.open('bundle.tar.gz', 'w:gz')
for name, data in [('bundle/a.txt', b'tar a\\n'), ('bundle/sub/b.txt', b'tar b, longer\\n'), ('../up.txt', b'up')]:
  info = tarfile.TarInfo(name); info.size = len(data); info.mtime = 1700000000; t.addfile(info, io.BytesIO(data))
t.close()
t = tarfile.open('plain.tar', 'w')
info = tarfile.TarInfo('x/' + 'long-name-' * 12 + '.txt'); data = b'long name works'; info.size = len(data); t.addfile(info, io.BytesIO(data)); t.close()
with gzip.open('notes.txt.gz', 'wb') as g: g.write(b'gzipped notes\\n' * 100)
# Over 1 GiB of zeros once unpacked, about 1 MB packed.
with zipfile.ZipFile('huge.zip', 'w', zipfile.ZIP_DEFLATED) as z:
  for n in ('a.bin', 'b.bin'):
    with z.open(n, 'w', force_zip64=True) as w:
      chunk = bytes(1 << 20)
      for _ in range(600): w.write(chunk)
open('really-7z.zip', 'wb').write(bytes([0x37, 0x7a, 0xbc, 0xaf, 0x27, 0x1c, 0, 4]) + bytes(40))
`);
Object.assign(F, { zip: join(dir, 'mixed.zip'), docx: join(dir, 'letter.docx'), epub: join(dir, 'book.epub'), tgz: join(dir, 'bundle.tar.gz'), tar: join(dir, 'plain.tar'), gz: join(dir, 'notes.txt.gz'), huge: join(dir, 'huge.zip'), sevenz: join(dir, 'really-7z.zip') });
// A folder to pick as a whole.
const tree = join(dir, 'project'); for (const [p, c] of [['src/main.js', 'x'.repeat(3000)], ['src/util/str.js', 'y'.repeat(1000)], ['README.md', '# hi\n'], ['assets/logo.png', PNG1]]) { mkdirSync(join(tree, p, '..'), { recursive: true }); writeFileSync(join(tree, p), c); }
utimesSync(join(tree, 'README.md'), new Date(), new Date('2030-01-01T10:00:00'));
const pickFolder = (path) => async ({ page }) => page.setInputFiles('#picker-dir', path);

export default {
  'file-inspector': [
    { files: [F.crlf], check: (r) => {
      eq(r.stat('Type'), 'Plain text'); match(r.stat('Size'), /\(17 bytes\)/); const t = r.table(0).rows; const v = (k) => t.find((x) => x[0] === k)?.[1];
      eq(v('SHA-256'), sha(readFileSync(F.crlf))); eq(v('MD5'), createHash('md5').update(readFileSync(F.crlf)).digest('hex')); eq(v('Line endings'), 'Windows (CRLF)'); eq(v('Lines'), '3'); eq(v('Ends with a new line'), 'Yes');
      match(r.text(0), /^00000000  6f 6e 65 0d 0a 74 77 6f  0d 0a 74 68 72 65 65 0d  one\.\.two\.\.three\./);
    } },
    { files: [F.pngAsPdf], check: (r) => { eq(r.stat('Type'), 'PNG image'); has(r.all(), 'The name ends in .pdf, but the contents are a PNG image'); } },
    { files: [F.bin], check: (r) => { const e = Number(r.table(0).rows.find((x) => x[0] === 'Entropy')[1].split(' ')[0]); ok(e > 7.9, `entropy ${e}`); has(r.all(), 'looks random'); } },
  ],
  'file-type-detector': { files: [F.png, F.pngAsPdf, F.exe, F.docx, F.epub, F.json, F.csv, F.tgz, F.zip], check: (r) => {
    const rows = r.table(0).rows; const row = (n) => rows.find((x) => x[0] === n);
    eq(row('pixel.png')[1], 'PNG image (1 × 1)'); eq(row('pixel.png')[4], '✓'); eq(row('report.pdf')[4], '✗ should be .png'); match(row('invoice.pdf.exe')[1], /^Windows program/); eq(row('letter.docx')[1], 'Word document'); eq(row('book.epub')[1], 'EPUB e-book');
    eq(row('data.json')[1], 'JSON (UTF-8)'); eq(row('table.csv')[1], 'CSV table (UTF-8)'); eq(row('bundle.tar.gz')[1], 'GZIP compressed file'); match(row('mixed.zip')[1], /^ZIP archive/);
    eq(r.stat('Name doesn’t match'), '1'); has(r.all(), 'two extensions'); } },
  'hex-viewer': [
    { files: [F.bin], opts: { start: '0x10', len: 32, per: '16' }, check: (r) => { const l = r.text(0).split('\n'); eq(l.length, 2); const b = readFileSync(F.bin); eq(l[0], `00000010  ${[...b.subarray(16, 24)].map((x) => x.toString(16).padStart(2, '0')).join(' ')}  ${[...b.subarray(24, 32)].map((x) => x.toString(16).padStart(2, '0')).join(' ')}  ${[...b.subarray(16, 32)].map((c) => (c >= 32 && c < 127 ? String.fromCharCode(c) : '.')).join('')}`); } },
    { opts: { start: '0', find: 'fc eb', as: 'hex' }, check: (r) => { const b = readFileSync(F.bin); const want = []; for (let i = 0; i + 2 <= b.length; i++) if (b[i] === 0xfc && b[i + 1] === 0xeb) want.push(i); ok(want.length > 0, 'fixture has the pattern'); eq(r.table(0).rows.map((x) => x[2]).join(), want.join()); match(r.text(0), new RegExp(`^${(Math.floor(want[0] / 16) * 16).toString(16).padStart(8, '0')} `)); } },
    { opts: { find: 'zz', as: 'hex' }, error: /pairs of 0–9 and A–F/ },
    { opts: { find: '', start: '999999' }, error: /only 4,096 bytes long/ },
  ],
  'file-compare': [
    { files: [F.v1, F.v2], check: (r) => { eq(r.stat('Identical'), 'No'); has(r.note(0).text, 'starting at byte 14 (0xe)'); eq(r.table(0).rows[3][1], sha(readFileSync(F.v1))); ok(r.of('node').some((n) => n.html.includes('line 2')), 'line diff shown'); } },
    { files: [F.a, F.aCopy], check: (r) => { eq(r.stat('Identical'), 'Yes'); has(r.note(0).text, 'identical, byte for byte'); } },
  ],
  'duplicate-file-finder': { files: [F.a, F.b, F.aCopy, F.aOther], check: (r) => {
    eq(r.stat('Duplicate sets'), '1'); eq(r.stat('Extra copies'), '1'); eq(r.stat('Space wasted'), '11 B'); has(r.table(0).rows[0][1], 'copy-of-alpha.txt');
    const z = unzip(r.file(0)); eq(Object.keys(z).sort().join(), 'alpha-2.txt,alpha.txt,bravo.txt'); eq(strFromU8(z['alpha.txt']), 'alpha file\n'); eq(r.table(1).rows[0].join('|'), 'alpha.txt\nalpha.txt|11 B, 18 B', 'same name, different contents');
  } },
  'file-size-analyzer': { files: [F.a, F.b, F.bin, F.png], check: (r) => {
    eq(r.stat('Files'), '4'); eq(r.stat('Total'), `${((11 + 28 + 4096 + PNG1.length) / 1024).toFixed(1)} KB`); eq(r.stat('Largest'), '4.0 KB'); eq(r.table(1).rows[0][0], 'bytes.bin'); eq(r.table(1).rows[0][3], '4096');
    eq(r.stat('Median'), `${Math.round((28 + PNG1.length) / 2)} B`); ok(r.table(0).rows.some((x) => x[0] === 'Image'), 'by kind');
  } },
  'folder-overview': { before: pickFolder(tree), check: (r) => {
    eq(r.stat('Folder'), 'project'); eq(r.stat('Files'), '4'); eq(r.stat('Sub-folders'), '3'); const t = r.text(0); has(t, 'project/'); has(t, '├─ assets/  (1 file'); has(t, '│  ├─ util/  (1 file, 1000 B)'); has(t, '└─ README.md  5 B');
    eq(r.table(0).rows[0].join('|'), 'src/|2|3.9 KB'); eq(r.table(3).rows[0][0], 'README.md');
  } },
  'zip-creator': [
    { files: [F.a, F.b, F.png], opts: { name: 'pack', level: '9', dir: 'bundle' }, check: (r) => { const f = r.file(0); eq(f.name, 'pack.zip'); const z = unzip(f); eq(Object.keys(z).sort().join(), 'bundle/alpha.txt,bundle/bravo.txt,bundle/pixel.png'); ok(Buffer.from(z['bundle/pixel.png']).equals(PNG1), 'exact bytes'); } },
    { files: [F.aOther], opts: { dir: '../../up' }, check: (r) => { const z = unzip(r.file(0)); eq(Object.keys(z).sort().join(), 'up/alpha-2.txt,up/alpha.txt,up/bravo.txt,up/pixel.png', '“..” is dropped; the same name gets “-2”'); } },
    { before: pickFolder(tree), opts: { dir: '' }, check: (r) => { const z = unzip(r.file(0)); ok(z['project/src/util/str.js'], `keeps folders: ${Object.keys(z)}`); } },
  ],
  'zip-extractor': [
    { files: [F.zip], check: (r) => {
      eq(r.stat('Files'), '6'); const z = unzip(r.file(0)); const names = Object.keys(z).sort(); eq(names.join(), 'café/naïve.txt,docs/readme.md,etc/abs.txt,evil.txt,hello.txt,img/pixel.png');
      for (const n of names) ok(!n.startsWith('/') && !n.includes('..'), `safe path ${n}`); eq(strFromU8(z['docs/readme.md']), '# Read me\n'.repeat(50)); ok(Buffer.from(z['img/pixel.png']).equals(PNG1), 'png bytes');
      has(r.all(), 'were made safe'); eq(r.table(0).rows.find((x) => x[0] === 'hello.txt')[2], '2023-01-02 03:04'); eq(r.of('file').length, 7);
    } },
    { opts: { only: 'img/' }, check: (r) => { eq(r.of('file').length, 1); eq(r.file(0).name, 'pixel.png'); } },
    { opts: { only: 'nothing-like-this' }, check: (r) => has(r.all(), 'No files match') },
    { files: [F.tgz], opts: { only: '' }, check: (r) => { eq(r.stat('Format'), 'TAR.GZ'); const z = unzip(r.file(0)); eq(Object.keys(z).sort().join(), 'bundle/a.txt,bundle/sub/b.txt,up.txt'); eq(strFromU8(z['bundle/sub/b.txt']), 'tar b, longer\n'); eq(r.table(0).rows[0][2].slice(0, 4), '2023'); } },
    { files: [F.tar], check: (r) => { eq(r.of('file').length, 1); eq(r.table(0).rows[0][0], `x/${'long-name-'.repeat(12)}.txt`); } },
    { files: [F.gz], check: (r) => { eq(r.file(0).name, 'notes.txt'); eq(r.file(0).bytes.toString(), 'gzipped notes\n'.repeat(100)); } },
    { files: [F.huge], error: /too much to open safely/ },
    { files: [F.sevenz], error: /7-Zip archive/ },
  ],
  'archive-browser': [
    { files: [F.zip], check: async (r, { page }) => {
      eq(r.stat('Files'), '6'); has(r.text(0), '├─ docs/  (1 file, 500 B)'); has(r.textBy('Archive comment'), 'made for the tests'); const row = r.table(0).rows.find((x) => x[0] === 'hello.txt'); eq(row[3], 'Stored'); eq(r.table(0).rows.find((x) => x[0] === 'docs/readme.md')[3], 'Deflate');
      await page.click('.arch-item[data-path="docs/readme.md"]'); await page.waitForFunction(() => document.querySelector('#arch-preview pre'));
      eq((await page.textContent('#arch-preview pre')), '# Read me\n'.repeat(50)); await page.click('.arch-item[data-path="img/pixel.png"]'); await page.waitForSelector('#arch-preview img');
      ok(await page.$eval('#arch-preview img', (i) => i.src.startsWith('blob:')), 'image preview from a blob');
    } },
    { opts: { sort: 'size' }, check: (r) => eq(r.table(0).rows[0][0], 'docs/readme.md') },
  ],
  'batch-rename': [
    { files: [F.b, F.a, F.png], opts: { pattern: 'holiday-{n}', start: 1, pad: 3, order: 'name' }, check: (r) => {
      eq(r.table(0).rows.map((x) => x.join('>')).join('|'), 'alpha.txt>holiday-001.txt|bravo.txt>holiday-002.txt|pixel.png>holiday-003.png'); eq(Object.keys(unzip(r.file(0))).sort().join(), 'holiday-001.txt,holiday-002.txt,holiday-003.png'); } },
    { opts: { pattern: '{name}', find: 'a', replace: 'A', order: 'picked' }, check: (r) => eq(r.table(0).rows.map((x) => x[1]).join(), 'brAvo.txt,AlphA.txt,pixel.png') },
    { opts: { find: '^(\\w)(\\w+)', replace: '$2-$1', regex: true }, check: (r) => eq(r.table(0).rows[0][1], 'ravo-b.txt') },
    { opts: { find: '', pattern: 'Same Name', case: 'slug' }, check: (r) => { eq(r.stat('Clashes'), '1'); eq(r.table(0).rows.map((x) => x[1]).join(), 'same-name.txt,same-name.txt,same-name.png'); eq(Object.keys(unzip(r.file(0))).sort().join(), 'same-name-2.txt,same-name.png,same-name.txt'); has(r.all(), 'Add {n}'); } },
    { opts: { find: '(', regex: true }, error: /valid regular expression/ },
  ],
  'batch-image-processor': { files: [F.png, F.png], opts: { resize: 'w', px: 10, up: true, fmt: 'png', pattern: 'img-{n}' }, check: (r) => {
    eq(r.table(0).rows.map((x) => x[1]).join(), 'img-1.png,img-2.png'); eq(r.table(0).rows[0][2], '1×1 → 10×10'); const z = unzip(r.file(0)); eq(Object.keys(z).sort().join(), 'img-1.png,img-2.png'); eq(r.image(0).w, 10);
  } },
};
