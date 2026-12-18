# Local Toolbox

569 free tools that run entirely on your device: PDF, images, audio & video, text, developer, data and more. No uploads, no account, no ads, and it works offline. One codebase builds the two store apps:

| Platform | Store name | Bundle / package ID |
|---|---|---|
| Android (Google Play) | **Local Toolbox** | `io.github.madhurmishra9.idespisepdf` |
| iOS / iPadOS (App Store) | **Local Toolbox** | `io.github.madhurmishra9.idespisepdf` |

The app was called *I-despise-pdf* before it grew beyond PDFs. The bundle and package IDs keep the original name on purpose: changing them would make the stores treat it as a different app.

Everything runs on the device. No uploads, no account, no ads, no analytics, and it works with no internet connection.

The same app also ships as **desktop installers**: Windows `.exe`, macOS `.dmg`, and Linux AppImage / `.deb`. See [docs/DESKTOP.md](docs/DESKTOP.md).

## Tools (569)

Every tool runs on the device, offline. The home screen groups them into twelve sections, with search.

| Section | Count | Highlights |
|---|---|---|
| PDF | 80 | Merge · Split (by pages, text, bookmarks, size, in half) · Compress · **Edit PDF** · Organize · Sign · Fill forms · OCR · Watermark (add / remove) · Page numbers · Headers & footers · Bates · Redact & auto-redact PII · Protect / unlock / change password / restrict permissions · Viewer · Presentation mode · Compare PDFs · Font, colour-space, version and structure inspectors · Attachment extractor · Booklet maker · Resize pages · Add margins · Word / PowerPoint / Excel / HTML / Markdown / text / CSV / EPUB → PDF · PDF → images, PNG, WebP, TIFF, text, Excel, HTML, EPUB |
| Image | 88 | Compress · Convert (JPG, PNG, WebP, AVIF, BMP, GIF, HEIC*) · Resize · Crop · Batch tools · Filters & effects · Photo editor · Screenshot studio · Blur & redact · Mockups & window frames · Favicons & app icons · Background removal · Memes & captions · GIF maker · ASCII art |
| Text | 61 | Markdown editor / preview / conversions · LaTeX editor · Word, character and sentence counters · Cleaners · Line tools · Find & replace · Extractors (URLs, emails, numbers…) · Case converters · Fancy text · Text diff |
| Data | 25 | CSV studio, analyzer, cleaner and charts · CSV ⇄ JSON / TSV · JSON studio, formatter, validator, diff, schema · Statistics |
| Developer | 90 | Regex tools · Diff · JWT · SQL / YAML / XML / HTML / CSS formatters · Encoders & decoders · Hashes · UUID / Nano ID · Timestamps · URL & query tools · cURL / fetch / Axios generators · HTTP references · Git helpers · SemVer · Cron · Subnet / IPv6 · chmod · Playgrounds · Code to image |
| Design | 33 | Colour picker · Palettes · Gradients · Shadows · Contrast checker · Type scale · SVG tools · CSS generators · Colour-blindness simulator · Patterns & textures · Unit converters |
| Audio & video | 40 | Audio trimmer, joiner, volume, fade, normalize, speed, tempo, pitch · Tone / noise / sweep / DTMF generators · Video trim, crop, resize, compress, rotate, speed, convert (WebM / MP4) · Video → GIF · Frame extractor · Screen, webcam and voice recorders · Webcam photo · Metronome |
| Files | 13 | Open any file (documents, e-books, email, archives, code, media — whatever the extension) · File inspector · Type detector · Hex viewer · File compare · Duplicate finder · Batch rename · ZIP create / extract · Archive browser |
| Privacy & security | 20 | Password & passphrase generators · EXIF viewer / remover · File & text encryption (AES-GCM) · TOTP codes · SSH / RSA key pairs · Checksums |
| Calculators & utilities | 79 | Unit converters · Scientific calculator · Finance (loan, EMI, SIP, CAGR…) · Health · Date & time · Timers · QR and barcode generators · QR scanner · Random pickers · Number converters |
| Business | 23 | Invoice, receipt, quote, purchase order, proforma and credit note generators · Expense report · Margin, markup, break-even, ROI / ROAS and ad-metric calculators |
| Social media | 17 | Social image maker and resizer with platform presets · Profile picture maker · Character counter · Caption, hashtag and thread formatters |

\* HEIC decoding uses the operating system's own decoder (iOS, macOS, recent Android). It is not bundled, because the available open-source decoders are GPL / LGPL.

**Settings** (gear icon on the home screen): light / dark / system theme, six accent colours, text size, reduce motion, vibration feedback, recently used tools, confirm-before-leaving, and default options for Images → PDF and Compress. Settings live only in the device's local storage.

Results can be saved to the device (Android: `Documents/Local Toolbox`; iOS: Files › On My iPhone › Local Toolbox), shared through the system share sheet, or passed straight into another tool.

**Office files:** Word (.docx), PowerPoint (.pptx) and Excel (.xlsx / .csv) → PDF are rebuilt on the device from the file's contents: text, headings, lists, tables and pictures for Word; shapes, text, pictures and tables for PowerPoint; every sheet as a table for Excel. Complex layouts, charts, SmartArt and effects are simplified, because a full office engine isn't practical inside a phone app. PDF → Word and PDF → PowerPoint are not included. (PDF → Excel extracts the tables from text-based PDFs.)

**Camera and microphone** are used only by the screen, webcam and voice recorders, the webcam photo tool and the QR scanner, and only after you start one and allow access. Recordings and photos stay on the device.

Text → PDF, Markdown → PDF, CSV → PDF and EPUB → PDF write real, selectable PDF text when the content is Latin script. Other scripts (Hindi, Tamil, Arabic, Chinese…) are drawn with the device's own fonts and embedded as page images, because the app ships no font files.

Redact and Auto-redact turn only the pages that contain a match into images, with the boxes burned in, so the removed text is gone from the file rather than hidden under a shape.

## How it works

- UI: TypeScript + Vite, no framework, system fonts, light and dark mode, safe-area aware.
- PDF editing: [`@cantoo/pdf-lib`](https://www.npmjs.com/package/@cantoo/pdf-lib), a maintained pdf-lib fork with AES encryption.
- Rendering and text extraction: [PDF.js](https://mozilla.github.io/pdf.js/) (legacy build, for older WebViews).
- OCR: [Tesseract.js](https://tesseract.projectnaptha.com/) with the English model bundled.
- ZIP, EPUB, XLSX and TIFF files are written with [fflate](https://github.com/101arrowz/fflate) and small built-in encoders; hashes use Web Crypto with a plain-JS fallback.
- Audio and video: Web Audio for decoding and effects; WebCodecs for video, written into MP4 / WebM with the MIT-licensed [mp4-muxer](https://github.com/Vanilagy/mp4-muxer) and [webm-muxer](https://github.com/Vanilagy/webm-muxer). GIFs use [gifenc](https://github.com/mattdesl/gifenc). Where the device can't encode AAC, MP4 files carry Opus audio.
- Office files: small built-in readers for .docx, .pptx and .xlsx (ZIP + XML), laid out with the same engine as Text → PDF.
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

MIT. Third-party components keep their own licenses (MIT, BSD-3-Clause and Apache-2.0; DOMPurify is used under Apache-2.0). No GPL or LGPL code is bundled.
