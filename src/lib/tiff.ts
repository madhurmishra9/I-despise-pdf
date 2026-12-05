import { zlibSync } from 'fflate';

export interface TiffPage { width: number; height: number; gray: boolean; dpi: number; data: Uint8Array }

/** Compress one page's pixels right away so only compressed data is kept in memory. */
export function tiffPage(rgba: Uint8ClampedArray, width: number, height: number, gray: boolean, dpi: number): TiffPage {
  const spp = gray ? 1 : 3;
  const raw = new Uint8Array(width * height * spp);
  for (let i = 0, j = 0; i < rgba.length; i += 4) {
    if (gray) raw[j++] = Math.round(0.2126 * rgba[i] + 0.7152 * rgba[i + 1] + 0.0722 * rgba[i + 2]);
    else { raw[j++] = rgba[i]; raw[j++] = rgba[i + 1]; raw[j++] = rgba[i + 2]; }
  }
  return { width, height, gray, dpi, data: zlibSync(raw, { level: 6 }) };
}

/**
 * Write a multi-page baseline TIFF (8-bit RGB or grayscale, Deflate
 * compression, one strip per page). Readable by Windows Photos, Preview,
 * fax and document-management systems.
 */
export function encodeTiff(pages: TiffPage[]): Uint8Array {
  const chunks: Uint8Array[] = [];
  let offset = 8;
  const push = (b: Uint8Array) => {
    chunks.push(b);
    offset += b.length;
    if (offset % 2) { chunks.push(new Uint8Array(1)); offset++; }
  };
  const header = new DataView(new ArrayBuffer(8));
  header.setUint16(0, 0x4949, true); // "II": little-endian
  header.setUint16(2, 42, true);
  chunks.push(new Uint8Array(header.buffer));
  let prevNextPtr: { view: DataView; at: number } | null = null;
  let firstIfd = 0;

  for (const p of pages) {
    const spp = p.gray ? 1 : 3;
    const data = p.data;
    const dataOff = offset; push(data);
    const bpsOff = offset;
    if (!p.gray) { const b = new DataView(new ArrayBuffer(6)); [8, 8, 8].forEach((v, i) => b.setUint16(i * 2, v, true)); push(new Uint8Array(b.buffer)); }
    const resOff = offset;
    const r = new DataView(new ArrayBuffer(8)); r.setUint32(0, Math.round(p.dpi), true); r.setUint32(4, 1, true); push(new Uint8Array(r.buffer));

    // [tag, type (3 = SHORT, 4 = LONG, 5 = RATIONAL), count, value]
    const entries: [number, number, number, number][] = [
      [256, 4, 1, p.width],
      [257, 4, 1, p.height],
      [258, 3, spp, p.gray ? 8 : bpsOff],
      [259, 3, 1, 8], // Deflate
      [262, 3, 1, p.gray ? 1 : 2], // BlackIsZero / RGB
      [273, 4, 1, dataOff],
      [277, 3, 1, spp],
      [278, 4, 1, p.height],
      [279, 4, 1, data.length],
      [282, 5, 1, resOff],
      [283, 5, 1, resOff],
      [284, 3, 1, 1],
      [296, 3, 1, 2], // inches
    ];
    const ifd = new DataView(new ArrayBuffer(2 + entries.length * 12 + 4));
    ifd.setUint16(0, entries.length, true);
    entries.forEach(([tag, type, count, value], i) => {
      const o = 2 + i * 12;
      ifd.setUint16(o, tag, true); ifd.setUint16(o + 2, type, true); ifd.setUint32(o + 4, count, true);
      if (type === 3 && count === 1) ifd.setUint16(o + 8, value, true); else ifd.setUint32(o + 8, value, true);
    });
    const ifdOff = offset;
    if (prevNextPtr) prevNextPtr.view.setUint32(prevNextPtr.at, ifdOff, true); else firstIfd = ifdOff;
    prevNextPtr = { view: ifd, at: 2 + entries.length * 12 };
    push(new Uint8Array(ifd.buffer));
  }
  header.setUint32(4, firstIfd, true);
  const out = new Uint8Array(offset);
  let at = 0;
  for (const c of chunks) { out.set(c, at); at += c.length; }
  return out;
}
