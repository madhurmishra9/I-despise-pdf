// Copies the offline runtime assets (pdf.js fonts/cmaps/wasm, Tesseract OCR
// engine + English model) into public/vendor so the app never needs a network.
import { cpSync, mkdirSync, rmSync, readdirSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const nm = join(root, 'node_modules');
const out = join(root, 'public', 'vendor');

rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });

const pdfjs = join(nm, 'pdfjs-dist');
for (const dir of ['cmaps', 'standard_fonts', 'wasm', 'iccs']) {
  if (existsSync(join(pdfjs, dir))) cpSync(join(pdfjs, dir), join(out, 'pdfjs', dir), { recursive: true });
}

// Worker shipped as .js (not .mjs): every WebView serves .js as JavaScript,
// which module workers require.
cpSync(join(pdfjs, 'legacy', 'build', 'pdf.worker.min.mjs'), join(out, 'pdfjs', 'pdf.worker.min.js'));

mkdirSync(join(out, 'tesseract', 'core'), { recursive: true });
mkdirSync(join(out, 'tesseract', 'lang'), { recursive: true });
cpSync(join(nm, 'tesseract.js', 'dist', 'worker.min.js'), join(out, 'tesseract', 'worker.min.js'));
const core = join(nm, 'tesseract.js-core');
for (const f of readdirSync(core)) {
  // OEM 1 (LSTM only) needs only the *-lstm builds.
  if (/^tesseract-core.*lstm\.wasm\.js$/.test(f)) cpSync(join(core, f), join(out, 'tesseract', 'core', f));
}
// Shipped uncompressed: Android's asset packager strips ".gz" files' suffix,
// and the app archive is compressed anyway.
writeFileSync(
  join(out, 'tesseract', 'lang', 'eng.traineddata'),
  gunzipSync(readFileSync(join(nm, '@tesseract.js-data', 'eng', '4.0.0_best_int', 'eng.traineddata.gz'))),
);
console.log('Offline assets copied to public/vendor');
