// Input files for the per-tool tests, generated fresh into a private temp dir.
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);

export const dir = mkdtempSync(join(tmpdir(), 'i-despise-pdf-tools-'));
process.on('exit', () => { if (!process.env.KEEP_TEST_FILES) rmSync(dir, { recursive: true, force: true }); });

export const put = (name, data) => { const p = join(dir, name); writeFileSync(p, data); return p; };

export async function fixtures() {
  const fx = {};
  fx.txt = put('notes.txt', 'Hello from a file.\nSecond line.\n');
  // QR codes made by the reference encoder, to check the scanner independently of the app's generator.
  const QR = require('qrcode'); const { PNG } = require('pngjs');
  fx.qr = put('qr-link.png', await QR.toBuffer('https://example.org/offline?x=1', { margin: 4, scale: 8 }));
  fx.qrWifi = put('qr-wifi.png', await QR.toBuffer('WIFI:T:WPA;S:Guest\\;Net;P:hunter22;;', { margin: 4, scale: 8 }));
  // A small code in the corner of a big, noisy photo-like image.
  const small = PNG.sync.read(await QR.toBuffer('PHOTO-QR-42', { margin: 4, scale: 5 }));
  const big = new PNG({ width: 1800, height: 1300 });
  let seed = 7; const rnd = () => ((seed = (seed * 1103515245 + 12345) >>> 0) / 2 ** 32);
  for (let i = 0; i < big.data.length; i += 4) { const v = 150 + Math.floor(rnd() * 60); big.data[i] = v; big.data[i + 1] = v - 10; big.data[i + 2] = v - 30; big.data[i + 3] = 255; }
  for (let y = 0; y < small.height; y++) for (let x = 0; x < small.width; x++) { const s = (y * small.width + x) * 4, d = ((y + 900) * big.width + x + 1300) * 4; big.data[d] = small.data[s]; big.data[d + 1] = small.data[s + 1]; big.data[d + 2] = small.data[s + 2]; }
  fx.qrPhoto = put('photo-with-qr.png', PNG.sync.write(big));
  const blank = new PNG({ width: 300, height: 200 }); blank.data.fill(230);
  fx.noQr = put('no-qr.png', PNG.sync.write(blank));
  // Pure red | green | blue thirds, for the colour-vision simulator.
  const rgb = new PNG({ width: 300, height: 100 });
  for (let y = 0; y < 100; y++) for (let x = 0; x < 300; x++) { const i = (y * 300 + x) * 4, k = Math.floor(x / 100); rgb.data[i] = k === 0 ? 255 : 0; rgb.data[i + 1] = k === 1 ? 255 : 0; rgb.data[i + 2] = k === 2 ? 255 : 0; rgb.data[i + 3] = 255; }
  fx.rgb = put('rgb-thirds.png', PNG.sync.write(rgb));
  fx.font = '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf';
  return fx;
}
