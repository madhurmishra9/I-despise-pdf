// Input files for the per-tool tests, generated fresh into a private temp dir.
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

export const dir = mkdtempSync(join(tmpdir(), 'i-despise-pdf-tools-'));
process.on('exit', () => { if (!process.env.KEEP_TEST_FILES) rmSync(dir, { recursive: true, force: true }); });

export const put = (name, data) => { const p = join(dir, name); writeFileSync(p, data); return p; };

export async function fixtures() {
  const fx = {};
  fx.txt = put('notes.txt', 'Hello from a file.\nSecond line.\n');
  return fx;
}
