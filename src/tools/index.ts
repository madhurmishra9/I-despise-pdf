import { compress, repair } from './optimize';
import { grayscale, imagesToPdf, pdfToImages, pdfToText } from './convert';
import { editPdf } from './editpdf';
import { crop, flatten, metadata, pageNumbers, watermark } from './edit';
import { ocr } from './ocr';
import { extract, merge, organize, remove, rotate, split } from './organize';
import { protect, unlock } from './security';
import { sign } from './sign';
import type { Tool } from './types';

export const TOOLS: Tool[] = [
  merge, split, compress, editPdf, organize, imagesToPdf, pdfToImages, sign, ocr,
  rotate, remove, extract, watermark, pageNumbers, protect, unlock,
  pdfToText, grayscale, crop, metadata, flatten, repair,
];

export const toolById = (id: string) => TOOLS.find((t) => t.id === id);
