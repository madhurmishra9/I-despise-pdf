# I-despise-pdf

A free, offline PDF toolkit for phones and tablets, built from one codebase as two store apps:

| Platform | Store name | Bundle / package ID |
|---|---|---|
| Android (Google Play) | **I-despise-pdf** | `io.github.madhurmishra9.idespisepdf` |
| iOS / iPadOS (App Store) | **I-despise-pdf** | `io.github.madhurmishra9.idespisepdf` |

Everything runs on the device. No uploads, no account, no ads, no analytics, and it works with no internet connection.

The same app also ships as **desktop installers**: Windows `.exe`, macOS `.dmg`, and Linux AppImage / `.deb`. See [docs/DESKTOP.md](docs/DESKTOP.md).

## Tools (22)

| Organize | Optimize | Convert | Edit | Security |
|---|---|---|---|---|
| Merge PDF | Compress PDF | Images → PDF (JPG, PNG, HEIC, WebP…) | **Edit PDF** (rewrite existing text, add text, draw, highlight, shapes, arrows, images, whiteout) | Protect PDF (AES-256) |
| Split PDF | Repair PDF | PDF → JPG / PNG | Add watermark | Unlock PDF |
| Remove pages | | PDF → text | Page numbers | |
| Extract pages | | OCR PDF (searchable PDF or text, English) | Edit / remove metadata | |
| Organize (drag, rotate, delete, insert blank) | | Grayscale PDF | Crop PDF | |
| Rotate PDF | | | Flatten forms | |
| | | | Sign PDF (draw / type / image) | |

**Settings** (gear icon on the home screen): light / dark / system theme, six accent colours, text size, reduce motion, vibration feedback, recently used tools, confirm-before-leaving, and default options for Images → PDF and Compress. Settings live only in the device's local storage.

Results can be saved to the device (Android: `Documents/I-despise-pdf`; iOS: Files › On My iPhone › I-despise-pdf), shared through the system share sheet, or passed straight into another tool.

**Not included:** converting Word, Excel or PowerPoint files to and from PDF. Doing that offline needs a full office engine, which is not practical inside a phone app.

## How it works

- UI: TypeScript + Vite, no framework, system fonts, light and dark mode, safe-area aware.
- PDF editing: [`@cantoo/pdf-lib`](https://www.npmjs.com/package/@cantoo/pdf-lib), a maintained pdf-lib fork with AES encryption.
- Rendering and text extraction: [PDF.js](https://mozilla.github.io/pdf.js/) (legacy build, for older WebViews).
- OCR: [Tesseract.js](https://tesseract.projectnaptha.com/) with the English model bundled.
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
