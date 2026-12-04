// The Edit PDF document model, shared by the on-screen editor and the PDF
// writer so that what you see is exactly what gets saved.
//
// Coordinates are PDF points in the page's *visual* space: origin at the
// top-left corner of the page as the reader sees it, y growing downwards.

export type FontId = 'sans' | 'serif' | 'mono';

interface Base { id: number; page: number; color: string }
export interface TextAnn extends Base { kind: 'text'; x: number; y: number; text: string; size: number; font: FontId; bold: boolean }
export interface DrawAnn extends Base { kind: 'draw'; pts: number[]; width: number }
export interface BoxAnn extends Base { kind: 'rect' | 'ellipse' | 'highlight' | 'whiteout'; x: number; y: number; w: number; h: number; width: number; fill?: string }
export interface LineAnn extends Base { kind: 'line' | 'arrow'; x1: number; y1: number; x2: number; y2: number; width: number }
export interface ImageAnn extends Base { kind: 'image'; x: number; y: number; w: number; h: number; img: number }
export type Ann = TextAnn | DrawAnn | BoxAnn | LineAnn | ImageAnn;

export interface EditImage { bytes: Uint8Array; mime: 'image/png' | 'image/jpeg' }
export interface EditState {
  anns: Ann[];
  images: Record<number, EditImage>;
  /** Visual page size (points) the editor used, by page index. */
  sizes: Record<number, [number, number]>;
  burnIn?: boolean;
}

/** Baseline of the first line, from the top of a text box, in ems. */
export const TEXT_BASELINE = 0.88;
export const LINE_HEIGHT = 1.22;
export const HIGHLIGHT_OPACITY = 0.38;

export const FONT_CSS: Record<FontId, string> = {
  sans: 'Helvetica, Arial, "Liberation Sans", sans-serif',
  serif: '"Times New Roman", Times, "Liberation Serif", serif',
  mono: '"Courier New", Courier, "Liberation Mono", monospace',
};

const n = (v: number) => Math.round(v * 100) / 100;

export const isBox = (a: Ann): a is BoxAnn | ImageAnn => a.kind === 'rect' || a.kind === 'ellipse' || a.kind === 'highlight' || a.kind === 'whiteout' || a.kind === 'image';

/** Make width/height positive after a drag that went up or left. */
export function normalizeBox(a: { x: number; y: number; w: number; h: number }) {
  if (a.w < 0) { a.x += a.w; a.w = -a.w; }
  if (a.h < 0) { a.y += a.h; a.h = -a.h; }
}

function rectPath(x: number, y: number, w: number, h: number) {
  const x0 = Math.min(x, x + w), y0 = Math.min(y, y + h), x1 = Math.max(x, x + w), y1 = Math.max(y, y + h);
  return `M${n(x0)} ${n(y0)} L${n(x1)} ${n(y0)} L${n(x1)} ${n(y1)} L${n(x0)} ${n(y1)} Z`;
}

function ellipsePath(x: number, y: number, w: number, h: number) {
  const rx = Math.abs(w) / 2, ry = Math.abs(h) / 2;
  const cx = Math.min(x, x + w) + rx, cy = Math.min(y, y + h) + ry;
  const k = 0.5522847498, ox = rx * k, oy = ry * k;
  return `M${n(cx - rx)} ${n(cy)} C${n(cx - rx)} ${n(cy - oy)} ${n(cx - ox)} ${n(cy - ry)} ${n(cx)} ${n(cy - ry)} ` +
    `C${n(cx + ox)} ${n(cy - ry)} ${n(cx + rx)} ${n(cy - oy)} ${n(cx + rx)} ${n(cy)} ` +
    `C${n(cx + rx)} ${n(cy + oy)} ${n(cx + ox)} ${n(cy + ry)} ${n(cx)} ${n(cy + ry)} ` +
    `C${n(cx - ox)} ${n(cy + ry)} ${n(cx - rx)} ${n(cy + oy)} ${n(cx - rx)} ${n(cy)} Z`;
}

const headLen = (width: number) => Math.max(9, width * 3.6);

/** SVG path data for a shape's outline / stroke (not for text or images). */
export function shapePath(a: Ann): string {
  switch (a.kind) {
    case 'rect': case 'highlight': case 'whiteout': return rectPath(a.x, a.y, a.w, a.h);
    case 'ellipse': return ellipsePath(a.x, a.y, a.w, a.h);
    case 'line': return `M${n(a.x1)} ${n(a.y1)} L${n(a.x2)} ${n(a.y2)}`;
    case 'arrow': {
      // Stop the shaft inside the head so the round cap doesn't poke through.
      const len = Math.hypot(a.x2 - a.x1, a.y2 - a.y1) || 1;
      const back = Math.min(len, headLen(a.width) * 0.7);
      const ex = a.x2 - ((a.x2 - a.x1) / len) * back, ey = a.y2 - ((a.y2 - a.y1) / len) * back;
      return `M${n(a.x1)} ${n(a.y1)} L${n(ex)} ${n(ey)}`;
    }
    case 'draw': {
      const p = a.pts;
      if (p.length < 2) return '';
      let d = `M${n(p[0])} ${n(p[1])}`;
      if (p.length === 2) return `${d} L${n(p[0] + 0.01)} ${n(p[1])}`;
      for (let i = 2; i < p.length; i += 2) d += ` L${n(p[i])} ${n(p[i + 1])}`;
      return d;
    }
    default: return '';
  }
}

/** Filled triangle at the end of an arrow. */
export function arrowHeadPath(a: LineAnn): string {
  const L = headLen(a.width), ang = Math.atan2(a.y2 - a.y1, a.x2 - a.x1), spread = Math.PI / 7;
  const p1 = [a.x2 - L * Math.cos(ang - spread), a.y2 - L * Math.sin(ang - spread)];
  const p2 = [a.x2 - L * Math.cos(ang + spread), a.y2 - L * Math.sin(ang + spread)];
  return `M${n(a.x2)} ${n(a.y2)} L${n(p1[0])} ${n(p1[1])} L${n(p2[0])} ${n(p2[1])} Z`;
}

export const textLines = (a: TextAnn) => a.text.replace(/\r/g, '').split('\n');

/** Bounding box; text needs a width measurer (fonts differ per platform). */
export function annBBox(a: Ann, measure: (a: TextAnn, line: string) => number) {
  switch (a.kind) {
    case 'text': {
      const lines = textLines(a);
      const w = Math.max(a.size * 0.5, ...lines.map((l) => measure(a, l)));
      return { x: a.x, y: a.y, w, h: a.size * (TEXT_BASELINE + 0.25 + (lines.length - 1) * LINE_HEIGHT) };
    }
    case 'draw': {
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      for (let i = 0; i < a.pts.length; i += 2) { x0 = Math.min(x0, a.pts[i]); x1 = Math.max(x1, a.pts[i]); y0 = Math.min(y0, a.pts[i + 1]); y1 = Math.max(y1, a.pts[i + 1]); }
      const p = a.width / 2;
      return { x: x0 - p, y: y0 - p, w: x1 - x0 + 2 * p, h: y1 - y0 + 2 * p };
    }
    case 'line': case 'arrow': {
      const p = a.kind === 'arrow' ? headLen(a.width) / 2 : a.width / 2;
      return { x: Math.min(a.x1, a.x2) - p, y: Math.min(a.y1, a.y2) - p, w: Math.abs(a.x2 - a.x1) + 2 * p, h: Math.abs(a.y2 - a.y1) + 2 * p };
    }
    default: return { x: Math.min(a.x, a.x + a.w), y: Math.min(a.y, a.y + a.h), w: Math.abs(a.w), h: Math.abs(a.h) };
  }
}

export function moveAnn(a: Ann, dx: number, dy: number) {
  switch (a.kind) {
    case 'draw': for (let i = 0; i < a.pts.length; i += 2) { a.pts[i] += dx; a.pts[i + 1] += dy; } break;
    case 'line': case 'arrow': a.x1 += dx; a.y1 += dy; a.x2 += dx; a.y2 += dy; break;
    default: a.x += dx; a.y += dy;
  }
}
