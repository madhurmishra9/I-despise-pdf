# I-despise-pdf

A free, offline PDF toolkit for phones and tablets, built from one codebase as two store apps:

| Platform | Store name | Bundle / package ID |
|---|---|---|
| Android (Google Play) | **I-despise-pdf** | `io.github.madhurmishra9.idespisepdf` |
| iOS / iPadOS (App Store) | **I-despise-pdf** | `io.github.madhurmishra9.idespisepdf` |

Everything runs on the device. No uploads, no account, no ads, no analytics, and it works with no internet connection.

The same app also ships as **desktop installers**: Windows `.exe`, macOS `.dmg`, and Linux AppImage / `.deb`. See [docs/DESKTOP.md](docs/DESKTOP.md).

## Tools (50)

| Category | Tools |
|---|---|
| Organize | Merge · Split · Split by text · Split by bookmarks · Split in half · Split by size · Remove pages · Extract pages · Organize (drag, rotate, delete, insert blank) · Rotate · Flip · Pages per sheet (2/4/6/9/16-up) · Alternate & mix · PDFs to ZIP |
| Optimize | Compress · Repair · Why is my PDF so big? |
| Convert | Images → PDF (JPG, PNG, HEIC, WebP…) · PDF → JPG / PNG · PDF → TIFF · PDF → text · PDF → Excel / CSV (tables) · PDF → HTML · PDF → EPUB · Extract images · OCR (searchable PDF or text, English) · Grayscale · Text → PDF · Markdown → PDF · CSV → PDF · EPUB → PDF |
| Edit | **Edit PDF** (rewrite existing text, add text, draw, highlight, shapes, arrows, images, whiteout) · Sign (draw / type / image) · Fill PDF form · Watermark · Page numbers · Headers & footers · Bates numbering · Edit / remove metadata · Crop · Flatten forms · Invert colours (dark mode, sepia, high contrast) · Thumbmark maker |
| Security & privacy | Protect (AES-256) · Unlock · Redact · Auto-redact PII (Aadhaar, PAN, cards, email, phone) · Privacy risk scanner · Redaction checker · File fingerprint (SHA-256, SHA-1, MD5) |

**Settings** (gear icon on the home screen): light / dark / system theme, six accent colours, text size, reduce motion, vibration feedback, recently used tools, confirm-before-leaving, and default options for Images → PDF and Compress. Settings live only in the device's local storage.

Results can be saved to the device (Android: `Documents/I-despise-pdf`; iOS: Files › On My iPhone › I-despise-pdf), shared through the system share sheet, or passed straight into another tool.

**Not included:** converting Word, Excel or PowerPoint files to PDF, and PDF to Word or PowerPoint. Doing that faithfully offline needs a full office engine, which is not practical inside a phone app. (PDF → Excel extracts the tables from text-based PDFs; it does not need one.)

Text → PDF, Markdown → PDF, CSV → PDF and EPUB → PDF write real, selectable PDF text when the content is Latin script. Other scripts (Hindi, Tamil, Arabic, Chinese…) are drawn with the device's own fonts and embedded as page images, because the app ships no font files.

Redact and Auto-redact turn only the pages that contain a match into images, with the boxes burned in, so the removed text is gone from the file rather than hidden under a shape.

## How it works

- UI: TypeScript + Vite, no framework, system fonts, light and dark mode, safe-area aware.
- PDF editing: [`@cantoo/pdf-lib`](https://www.npmjs.com/package/@cantoo/pdf-lib), a maintained pdf-lib fork with AES encryption.
- Rendering and text extraction: [PDF.js](https://mozilla.github.io/pdf.js/) (legacy build, for older WebViews).
- OCR: [Tesseract.js](https://tesseract.projectnaptha.com/) with the English model bundled.
- ZIP, EPUB, XLSX and TIFF files are written with [fflate](https://github.com/101arrowz/fflate) and small built-in encoders; hashes use Web Crypto with a plain-JS fallback.
- Native shell: [Capacitor 9](https://capacitorjs.com/), with the Filesystem and Share plugins.

All engines, fonts, cmaps and the OCR model are copied into the app by `scripts/copy-assets.mjs`. A strict Content-Security-Policy (`default-src 'self'`) stops the app from reaching any remote host.

## Develop

Requires Node 24+.

```bash
npm install          # also copies offline engine assets into public/vendor
npm run dev          # browser preview at http://localhost:5173
npm run build        # type-check + production build into dist/
npm test             # end-to-end test of every tool in Chromium, network blocked
```

Native projects:

```bash
npm run sync                 # build + copy web assets into android/ and ios/
npx cap open android         # Android Studio
npx cap open ios             # Xcode (macOS only)
cd android && ./gradlew assembleDebug   # APK without Android Studio
```

## Desktop

```bash
npm run build && cd desktop && npm ci && npm start      # run
npm run dist:linux   # or dist:win / dist:mac           # installers in desktop/release/
```

CI builds all three on every push (Actions › *Desktop installers* › Artifacts). Tagging `v*` publishes a GitHub Release with the installers.

## Release

Changes reach `main` only through reviewed pull requests; see [docs/REPO_SECURITY.md](docs/REPO_SECURITY.md).

See [docs/PUBLISHING.md](docs/PUBLISHING.md) for signing, CI secrets and the store submission checklists. Store listing copy is in [docs/STORE_LISTING.md](docs/STORE_LISTING.md), and the privacy policy is in [docs/privacy.html](docs/privacy.html).

## License

MIT. Third-party components keep their own licenses (MIT and Apache-2.0).
