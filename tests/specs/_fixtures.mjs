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
  // Photo metadata. The EXIF block is written here by hand (TIFF, big-endian) so the viewer and
  // remover are checked against known bytes: camera, date, author and a GPS position in Paris.
  const baseJpg = Buffer.from('/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAMCAgMCAgMDAwMEAwMEBQgFBQQEBQoHBwYIDAoMDAsKCwsNDhIQDQ4RDgsLEBYQERMUFRUVDA8XGBYUGBIUFRT/2wBDAQMEBAUEBQkFBQkUDQsNFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBT/wAARCAAYACADASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwD4e0nwT0/d/pXZ6T4J+7+7/SvStJ8E9P3f6V2ek+Cen7v9K/TcZn2+p8/w3xN8PvHmuk+Cfu/u/wBK7PSfBX3f3f6V6VpPgrp+7/Suz0nwV0/d/pXw2Mz7fU/qvhvib4feMPSfBP3f3f6V2ek+Cfu/u/0oor4HGYytrqf5e8N5hiPd1Oz0nwV9393+ldnpPgr7v7v9KKK+GxmMra6n9V8N5hiPd1P/2Q==', 'base64');
  fx.exifJpg = put('photo-gps.jpg', withExif(baseJpg, 1));
  fx.exifJpgRot = put('photo-rotated.jpg', withExif(baseJpg, 6));
  fx.plainJpg = put('plain.jpg', baseJpg);
  fx.metaPng = put('meta.png', pngWithText(PNG.sync.write(rgb), { Author: 'Jane Doe', Comment: 'shot at home' }));
  fx.metaWebp = put('meta.webp', Buffer.from('UklGRuwBAABXRUJQVlA4WAoAAAAMAAAAHwAAFwAAVlA4II4AAACwBQCdASogABgAPmUqkEWkIqGb/VQAQAZEtR3DxAn/I6EkSh+cvpqeoAAsXQ9SoWX7xc2kbXAA/v2yrGpK6c5wR6ExDZ//5aNHKsOOt/mbWemIzav06X/6ff8k1/mu0X8lmcnOdaofpvic56FRPi2MrE29G1Q0UZxvOIzJ1NdzyTsSA50B1O0CNnj0tAAARVhJRkQAAABNTQAqAAAACAADAQ8AAgAAAAgAAAAyARAAAgAAAANXMQAAATsAAgAAAAkAAAA6AAAAAFdlYlBDYW0ASmFuZSBEb2UAAFhNUCDrAAAAPHg6eG1wbWV0YSB4bWxuczp4PSJhZG9iZTpuczptZXRhLyI+PHJkZjpSREYgeG1sbnM6cmRmPSJodHRwOi8vd3d3LnczLm9yZy8xOTk5LzAyLzIyLXJkZi1zeW50YXgtbnMjIj48cmRmOkRlc2NyaXB0aW9uIHhtbG5zOmRjPSJodHRwOi8vcHVybC5vcmcvZGMvZWxlbWVudHMvMS4xLyI+PGRjOmNyZWF0b3I+SmFuZSBEb2U8L2RjOmNyZWF0b3I+PC9yZGY6RGVzY3JpcHRpb24+PC9yZGY6UkRGPjwveDp4bXBtZXRhPgA=', 'base64'));
  fx.bin = put('random.bin', Buffer.from(Array.from({ length: 70000 }, (_, i) => (i * 7919 + 13) & 255)));
  return fx;
}

const zlib = require('node:zlib');
function ifd(entries, start, next = 0) {
  // entries: [tag, type, count, Buffer value]; values over 4 bytes go after the IFD.
  const head = Buffer.alloc(2 + entries.length * 12 + 4); head.writeUInt16BE(entries.length, 0); let data = Buffer.alloc(0); const dataAt = start + head.length;
  entries.sort((a, b) => a[0] - b[0]).forEach(([tag, type, count, val], i) => {
    const o = 2 + i * 12; head.writeUInt16BE(tag, o); head.writeUInt16BE(type, o + 2); head.writeUInt32BE(count, o + 4);
    if (val.length <= 4) val.copy(head, o + 8); else { head.writeUInt32BE(dataAt + data.length, o + 8); data = Buffer.concat([data, val, Buffer.alloc(val.length & 1)]); }
  });
  head.writeUInt32BE(next, head.length - 4); return Buffer.concat([head, data]);
}
const ascii = (s) => Buffer.from(s + '\0', 'latin1');
const short = (n) => { const b = Buffer.alloc(4); b.writeUInt16BE(n, 0); return b; };
const long = (n) => { const b = Buffer.alloc(4); b.writeUInt32BE(n, 0); return b; };
const rats = (...v) => Buffer.concat(v.map(([a, b]) => { const x = Buffer.alloc(8); x.writeUInt32BE(a, 0); x.writeUInt32BE(b, 4); return x; }));
export const EXIF_FACTS = { make: 'TestCam', model: 'X100', software: 'IDP Test Suite', artist: 'Jane Doe', date: '2024:05:06 07:08:09', lat: 48 + 51 / 60 + 29.6 / 3600, lon: 2 + 17 / 60 + 40.2 / 3600 };
function withExif(jpg, orientation) {
  const F = EXIF_FACTS;
  const ifd0 = (exifAt, gpsAt) => [[0x010f, 2, F.make.length + 1, ascii(F.make)], [0x0110, 2, F.model.length + 1, ascii(F.model)], [0x0112, 3, 1, short(orientation)], [0x0131, 2, F.software.length + 1, ascii(F.software)], [0x013b, 2, F.artist.length + 1, ascii(F.artist)], [0x8769, 4, 1, long(exifAt)], [0x8825, 4, 1, long(gpsAt)]];
  const len0 = ifd(ifd0(0, 0), 8).length; const exif = ifd([[0x9003, 2, 20, ascii(F.date)], [0x829a, 5, 1, rats([1, 250])], [0x8827, 3, 1, short(200)]], 8 + len0);
  const gps = ifd([[1, 2, 2, ascii('N')], [2, 5, 3, rats([48, 1], [51, 1], [296, 10])], [3, 2, 2, ascii('E')], [4, 5, 3, rats([2, 1], [17, 1], [402, 10])]], 8 + len0 + exif.length);
  const tiff = Buffer.concat([Buffer.from([0x4d, 0x4d, 0, 42, 0, 0, 0, 8]), ifd(ifd0(8 + len0, 8 + len0 + exif.length), 8), exif, gps]);
  const body = Buffer.concat([Buffer.from('Exif\0\0', 'latin1'), tiff]); const seg = Buffer.concat([Buffer.from([0xff, 0xe1, (body.length + 2) >> 8, (body.length + 2) & 255]), body]);
  const com = Buffer.from('Secret comment'); const comSeg = Buffer.concat([Buffer.from([0xff, 0xfe, 0, com.length + 2]), com]);
  // SOI, APP0 (JFIF, kept), then our APP1 and a comment, then the rest of the original file.
  const app0len = jpg.readUInt16BE(4); return Buffer.concat([jpg.subarray(0, 4 + app0len), seg, comSeg, jpg.subarray(4 + app0len)]);
}
function pngWithText(png, kv) {
  const chunk = (type, data) => { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type, 'latin1'), data]); const crc = Buffer.alloc(4); crc.writeUInt32BE(zlib.crc32(td) >>> 0); return Buffer.concat([len, td, crc]); };
  const extra = Buffer.concat([...Object.entries(kv).map(([k, v]) => chunk('tEXt', Buffer.from(`${k}\0${v}`, 'latin1'))), chunk('tIME', Buffer.from([0x07, 0xe8, 5, 6, 7, 8, 9]))]);
  return Buffer.concat([png.subarray(0, 33), extra, png.subarray(33)]);
}
