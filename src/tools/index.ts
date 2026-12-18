import { compress, pdfSize, repair } from './optimize';
import { grayscale, imagesToPdf, pdfToImages, pdfToText } from './convert';
import { csvToPdf, epubToPdf, mdToPdf, thumbmark, txtToPdf } from './create';
import { editPdf } from './editpdf';
import { crop, flatten, metadata, pageNumbers, watermark } from './edit';
import { extractImages, pdfToEpub, pdfToExcel, pdfToHtml, pdfToTiff } from './export';
import { fillForm } from './form';
import { ocr } from './ocr';
import { extract, merge, organize, remove, rotate, split } from './organize';
import { alternate, flip, nUp, splitBookmarks, splitHalf, splitSize, splitText, toZip } from './pages';
import { autoRedact, fingerprint, privacyScan, redact, redactionCheck } from './privacy';
import { protect, unlock } from './security';
import { sign } from './sign';
import { bates, headerFooter, invert } from './stamp';
import type { AnyTool } from './types';
import { TEXT_TOOLS } from './live/text';
import { DEV_ENCODE } from './live/dev-encode';
import { DEV_CODE } from './live/dev-code';
import { DEV_WEB } from './live/dev-web';
import { DEV_NET } from './live/dev-net';
import { DEV_PLAY } from './live/dev-play';
import { DATA_TOOLS } from './live/data';
import { UTIL_CALC } from './live/util-calc';
import { UTIL_MONEY } from './live/util-money';
import { UTIL_TIME } from './live/util-time';
import { UTIL_CODES } from './live/util-codes';
import { UTIL_NUMBERS } from './live/util-numbers';
import { DESIGN_TOOLS } from './live/design';
import { PRIVACY_TOOLS } from './live/privacy';
import { BUSINESS_TOOLS } from './live/business';
import { SOCIAL_TOOLS } from './live/social';
import { IMAGE_CORE } from './live/image-core';
import { IMAGE_FX } from './live/image-fx';
import { IMAGE_MAKE } from './live/image-make';
import { FILE_TOOLS } from './live/files';
import { OPEN_TOOLS } from './live/file-open';
import { MEDIA_AUDIO } from './live/media-audio';
import { MEDIA_VIDEO } from './live/media-video';
import { MEDIA_WIDGETS } from './live/media-rec';
import { PDF_VIEW } from './live/pdf-view';
import { PDF_MORE } from './live/pdf-more';

export const TOOLS: AnyTool[] = [
  merge, split, compress, editPdf, organize, imagesToPdf, pdfToImages, sign, ocr,
  rotate, remove, extract, watermark, pageNumbers, protect, unlock,
  pdfToText, grayscale, crop, metadata, flatten, repair,
  // Organize
  alternate, splitText, splitBookmarks, splitHalf, splitSize, flip, nUp, toZip,
  // Optimize
  pdfSize,
  // Edit
  fillForm, headerFooter, bates, invert, thumbmark,
  // Security & privacy
  redact, autoRedact, privacyScan, redactionCheck, fingerprint,
  // Convert
  pdfToExcel, pdfToHtml, pdfToEpub, pdfToTiff, extractImages, txtToPdf, mdToPdf, csvToPdf, epubToPdf,
  ...PDF_VIEW, ...PDF_MORE,
  ...TEXT_TOOLS,
  ...DEV_CODE, ...DEV_ENCODE, ...DEV_WEB, ...DEV_NET, ...DEV_PLAY,
  ...DATA_TOOLS,
  ...UTIL_CALC,
  ...UTIL_MONEY,
  ...UTIL_TIME,
  ...UTIL_CODES,
  ...UTIL_NUMBERS,
  ...DESIGN_TOOLS,
  ...PRIVACY_TOOLS,
  ...BUSINESS_TOOLS,
  ...SOCIAL_TOOLS,
  ...IMAGE_CORE,
  ...IMAGE_FX,
  ...IMAGE_MAKE, ...OPEN_TOOLS, ...FILE_TOOLS,
  ...MEDIA_AUDIO, ...MEDIA_VIDEO, ...MEDIA_WIDGETS,
];

export const toolById = (id: string) => TOOLS.find((t) => t.id === id);
