// Copies the built web app (../dist) into ./www for packaging.
const { cpSync, rmSync, existsSync } = require('node:fs');
const { join } = require('node:path');
const src = join(__dirname, '..', 'dist');
const dst = join(__dirname, 'www');
if (!existsSync(join(src, 'index.html'))) {
  console.error('Build the web app first: run "npm run build" in the repository root.');
  process.exit(1);
}
rmSync(dst, { recursive: true, force: true });
cpSync(src, dst, { recursive: true });
console.log('Copied web app into desktop/www');
