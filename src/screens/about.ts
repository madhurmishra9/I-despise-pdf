import { h, icon } from '../lib/dom';
import { I } from '../tools/icons';
import { TOOLS } from '../tools';

declare const __APP_VERSION__: string;

export function renderAbout(root: HTMLElement) {
  root.append(
    h('header', { class: 'bar' },
      h('a', { class: 'icon-btn', href: '#/', 'aria-label': 'Back' }, icon(I.back, 20)),
      h('h1', { class: 'bar-title' }, 'About & privacy')),
    h('main', { class: 'page prose' },
      h('div', { class: 'about-hero' }, h('img', { src: './favicon.svg', alt: '', width: 64, height: 64 }),
        h('h2', null, 'Local Toolbox'), h('p', { class: 'muted' }, `Version ${__APP_VERSION__} · ${TOOLS.length} tools`)),
      h('h3', null, 'Your privacy'),
      h('ul', null,
        h('li', null, 'Every tool runs entirely on your device. Files are never uploaded anywhere.'),
        h('li', null, 'The app works with no internet connection at all.'),
        h('li', null, 'No accounts, no analytics, no ads, no tracking, no cookies.'),
        h('li', null, 'The app only reads the files you pick, and only saves files when you tap Save or Share.'),
        h('li', null, 'Your settings and recently used tools are stored only on this device. Reset them any time in Settings.'),
      ),
      h('h3', null, 'Where are my files?'),
      h('p', null, 'On Android, saved files go to Documents/Local Toolbox. On iPhone and iPad, open the Files app › On My iPhone › Local Toolbox. Use Share to send a file straight to another app, Drive, iCloud or email. On Windows, macOS and Linux, Save as… lets you choose the folder.'),
      h('h3', null, 'Open-source components'),
      h('p', { class: 'small muted' }, 'Built with pdf-lib (@cantoo/pdf-lib, MIT), PDF.js (Apache-2.0), Tesseract.js and Tesseract OCR (Apache-2.0), fflate (MIT) and Capacitor (MIT). Also: DOMPurify (Apache-2.0), jsQR (Apache-2.0), diff and highlight.js (BSD-3-Clause), and marked, turndown, KaTeX, js-yaml, js-beautify, sql-formatter, SVGO, JSONPath-Plus, QRCode, JsBarcode, exifr, gifenc, mp4-muxer, webm-muxer, @noble/hashes, @noble/curves and @scure/bip39 (MIT).'),
    ),
  );
}
