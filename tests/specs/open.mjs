// "Open Any File": every kind of file it can show, mostly under a wrong or missing
// name. Fixtures come from open_fixtures.py (Pillow, reportlab, python-docx,
// python-pptx, openpyxl, sqlite3) and ffmpeg.
import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { eq, has, lacks, ok, match } from './_assert.mjs';
import { dir } from './_fixtures.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const out = join(dir, 'open'); execFileSync('mkdir', ['-p', out]);
execFileSync('python3', ['-I', join(here, 'open_fixtures.py'), out]);
execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc=size=160x120:rate=10:duration=1', '-pix_fmt', 'yuv420p', '-c:v', 'libx264', '-f', 'mp4', join(out, 'clip')]);
const F = (n) => join(out, n);
writeFileSync(F('broken.json'), '{"a": <img src=x onerror="document.title=1">}');
const rowsHave = (t, row) => ok(t.rows.some((r) => row.every((c, i) => r[i] === c)), `no row ${JSON.stringify(row)} in ${JSON.stringify(t.rows.slice(0, 8))}`);
const shownAs = (r, v) => eq(r.stat('Shown as'), v, 'shown as');
/** Click a file inside an archive view and wait for it to open in the pane at that depth. */
async function openEntry(page, path, depth, wait) {
  await page.click(`.arch-item[data-path="${path}"]`);
  await page.waitForFunction(([d, w]) => { const e = document.querySelector(`#fv-inner-${d}`); return !!e && (e.textContent + [...e.querySelectorAll('textarea')].map((t) => t.value).join('\n')).includes(w); }, [depth, wait], { timeout: 15000 });
  return page.$eval(`#fv-inner-${depth}`, (e) => ({ text: e.textContent + [...e.querySelectorAll('textarea')].map((t) => t.value).join('\n'), html: e.innerHTML }));
}

export default {
  'open-any-file': [
    // Pictures, PDFs and SVG under the wrong name
    { files: [F('photo.dat')], check: (r) => { eq(r.stat('Type'), 'PNG image'); shownAs(r, 'Picture'); eq(r.stat('Name says'), '.dat'); eq(r.image(0).w, 40); eq(r.image(0).h, 30); has(r.note(0).text, 'really a PNG image'); } },
    { files: [F('noext')], check: async (r, { page }) => {
      eq(r.stat('Type'), 'PDF document'); shownAs(r, 'PDF pages'); eq(r.stat('Pages'), '2'); eq(r.stat('Name says'), 'no extension'); has(r.note(0).text, 'no extension');
      await page.waitForSelector('#pv .pv-page[data-drawn]', { timeout: 15000 }); eq(await page.$eval('#pv', (e) => e.dataset.pages), '2', 'viewer pages');
    } },
    { files: [F('logo.txt')], check: (r) => { eq(r.stat('Type'), 'SVG image'); eq(r.image(0).type, 'image/svg+xml'); has(r.node(0).text, '<rect'); } },
    // Text in its many forms
    { files: [F('script.py')], check: (r) => { shownAs(r, 'Code'); has(r.node(0).html, 'hljs-keyword'); has(r.node(0).label, 'python'); has(r.node(0).text, 'def greet(name):'); } },
    { files: [F('settings.conf')], check: (r) => { shownAs(r, 'JSON'); eq(r.stat('JSON'), 'object with 4 keys'); has(r.node(0).text, '"tools": 568,\n'); } },
    { files: [F('people.txt')], check: (r) => { shownAs(r, 'Table'); eq(r.table(0).head.join(), 'name,city,age'); eq(r.stat('Rows'), '3'); rowsHave(r.table(0), ['Chloé', 'Lyon', '44']); } },
    { files: [F('readme.md')], check: (r) => { shownAs(r, 'Formatted Markdown'); has(r.html(0).html, '<h1>Welcome</h1>'); has(r.html(0).html, '<strong>bold</strong>'); } },
    { files: [F('page.htm')], check: (r) => {
      shownAs(r, 'Web page (safe view)'); has(r.html(0).text, 'Safe heading'); has(r.html(0).label, 'Hello page');
      for (const bad of ['<script', 'onclick', 'example.com']) lacks(r.html(0).html, bad, 'safe view');
    } },
    { files: [F('letter.rtf')], check: (r) => { shownAs(r, 'Rich text'); has(r.text(0), 'Dear reader,\nThis is bold and café.\nThe end.'); lacks(r.text(0), 'Hidden'); lacks(r.text(0), 'Times'); } },
    { files: [F('utf16.txt')], check: (r) => { eq(r.stat('Encoding'), 'UTF-16 LE'); has(r.text(0), 'naïve café ✓'); } },
    { files: [F('legacy.txt')], check: (r) => { eq(r.stat('Encoding'), 'Windows-1252'); has(r.text(0), 'Price: 5 € for a café'); } },
    { files: [F('empty.txt')], check: (r) => has(r.of('note').map((n) => n.text).join(' '), 'empty') },
    // Email, contacts, calendar
    { files: [F('message')], check: (r) => {
      shownAs(r, 'Email'); rowsHave(r.table(0), ['Subject', 'Quarterly café plan']); rowsHave(r.table(0), ['From', 'Asha <asha@example.com>']);
      has(r.html(0).html, '<b>Ben</b>'); lacks(r.html(0).html, '<script'); has(r.text(0), 'the plan is réady'); rowsHave(r.table(1), ['plan.pdf', 'application/pdf']);
    } },
    { files: [F('card.vcf')], check: (r) => { shownAs(r, 'Contacts / calendar'); rowsHave(r.table(0), ['Contact 1', 'Phone (cell)', '+91 98765 43210']); rowsHave(r.table(0), ['Contact 1', 'Name', 'Asha Rao']); } },
    { files: [F('meeting.ics')], check: (r) => { rowsHave(r.table(0), ['Event 1', 'Title', 'Planning call']); rowsHave(r.table(0), ['Event 1', 'Starts', '2026-12-18 09:30 UTC']); } },
    // Office and OpenDocument (the Word file is named .zip)
    { files: [F('notes.zip')], check: (r) => {
      eq(r.stat('Type'), 'Word document'); shownAs(r, 'Word document'); const d = r.node(0);
      has(d.html, '<strong>bold words</strong>'); has(d.text, 'Project Notes'); has(d.text, '•First point'); has(d.text, '•Second point'); has(d.html, '<td>568</td>');
    } },
    { files: [F('slides.pptx')], timeout: 60000, check: (r) => { shownAs(r, 'Slides'); eq(r.stat('Slides'), '2'); eq(r.image(0).w, 1280); eq(r.image(1).label, 'Slide 2'); has(r.text(0), 'Remember this'); } },
    { files: [F('budget.xlsx')], check: (r) => { shownAs(r, 'Spreadsheet'); match(r.table(0).label, /^Budget/); rowsHave(r.table(0), ['1', 'Item', 'Cost']); rowsHave(r.table(0), ['3', 'Ink', '30']); } },
    { files: [F('doc.odt')], check: (r) => { shownAs(r, 'OpenDocument'); has(r.text(0), 'OpenDoc heading'); has(r.text(0), 'First  paragraph.'); } },
    // E-book
    { files: [F('novel.bin')], check: async (r, { page }) => {
      eq(r.stat('Type'), 'EPUB e-book'); eq(r.stat('Chapters'), '2'); has(r.node(0).label, 'Tiny Book · A. Writer'); has(r.node(0).text, 'It was a quiet morning.'); match(r.node(0).html, /<img [^>]*src="blob:/);
      await page.click('#fv-next'); await page.waitForFunction(() => document.querySelector('#fv-book')?.textContent.includes('The end came softly.'), null, { timeout: 5000 });
      eq(await page.$eval('#fv-chapter', (e) => e.value), '1', 'chapter picker');
    } },
    // Archives, including one inside another
    { files: [F('bundle.data')], check: async (r, { page }) => {
      eq(r.stat('Type'), 'ZIP archive'); shownAs(r, 'Archive contents'); eq(r.stat('Files'), '3');
      has((await openEntry(page, 'readme.txt', 0, 'Inside the archive.')).text, 'Inside the archive.');
      has((await openEntry(page, 'data/info.json', 0, '"ok": true')).text, '"ok": true');
      has((await openEntry(page, 'nested.zip', 0, 'deep/pic.png')).text, 'deep/pic.png');
      const pic = await openEntry(page, 'deep/pic.png', 1, 'PNG image'); match(pic.html, /<img [^>]*src="blob:/);
    } },
    { files: [F('backup.tgz')], check: async (r, { page }) => { eq(r.stat('Files'), '1'); has((await openEntry(page, 'hello.txt', 0, 'hello from tar')).text, 'hello from tar'); } },
    { files: [F('log.gz')], check: (r) => { has(r.note(0).text, 'compressed file'); has(r.text(0), 'line two of the log'); } },
    // Audio and video with no usable name
    { files: [F('sound.xyz')], check: (r) => { shownAs(r, 'Player'); eq(r.media(0).kind, 'audio'); eq(r.media(0).type, 'audio/wav'); } },
    { files: [F('clip')], check: (r) => { eq(r.media(0).kind, 'video'); eq(r.media(0).type, 'video/mp4'); } },
    // Font, database and plain bytes
    { files: [F('typeface.bin')], check: (r) => { shownAs(r, 'Font preview'); eq(r.node(0).label, 'DejaVu Sans'); rowsHave(r.table(0), ['Family', 'DejaVu Sans']); has(r.node(0).text, 'The quick brown fox'); } },
    { files: [F('store.db')], check: (r) => { shownAs(r, 'Database'); ok(r.table(0).rows.some((x) => x[1] === 'customers' && x[0] === 'table'), `schema ${JSON.stringify(r.table(0).rows)}`); } },
    { files: [F('noise.bin')], check: (r) => { shownAs(r, 'Bytes and readable strings'); has(r.of('note').map((n) => n.text).join(' '), 'compressed or encrypted'); } },
    // Error messages quote the file; they must stay text, never become elements
    { files: [F('broken.json')], check: async (r, { page }) => {
      has(r.note(0).text, 'isn’t valid JSON'); eq(await page.$$eval('#out img, .out-note img', (l) => l.length), 0, 'no <img> made from the error text');
      ok(await page.$$eval('.out-note', (l) => l.some((n) => n.textContent.includes('<img'))), 'the quoted text is shown as text');
    } },
    // "Show as" overrides the automatic choice
    { files: [F('photo.dat')], opts: { as: 'hex' }, check: (r) => { shownAs(r, 'Bytes and readable strings'); has(r.text(0), '00000000  89 50 4e 47'); } },
  ],
};
