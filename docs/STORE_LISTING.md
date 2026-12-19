# Store listing copy

## Names

| | Google Play | App Store |
|---|---|---|
| App name (≤30 chars) | Local Toolbox | Local Toolbox |
| Subtitle (iOS, ≤30) | — | 569 offline tools, no uploads |
| Category | Productivity | Productivity (secondary: Business) |
| Price | Free, no in-app purchases, no ads | Free, no in-app purchases, no ads |

## Short description (Play, ≤80 chars)

> 569 offline tools: PDF, image, video, text & dev. Nothing is ever uploaded.

## Promotional text (iOS, ≤170 chars)

> 569 tools that run entirely on your iPhone or iPad: PDF, images, audio & video, text, developer and more. No uploads, no account, no ads, works in airplane mode.

## Full description (both stores)

```
Every PDF tool you need, and hundreds more, and your files never leave your phone.

Local Toolbox works completely offline. There are no uploads, no servers, no account, no ads and no tracking. Your documents stay private on your device.

ORGANIZE
• Merge PDF — combine files in any order
• Split PDF — by ranges, single pages or every N pages
• Organize — drag to reorder, rotate, delete or insert blank pages
• Remove pages / Extract pages — tap the pages you want
• Rotate PDF — all, odd, even or chosen pages
• Split by text, bookmarks, size or down the middle of each page
• Flip, pages per sheet (2 to 16-up), alternate & mix two scans
• Bundle PDFs into a ZIP

OPTIMIZE
• Compress PDF — lossless, or stronger compression for scans and photos
• Repair PDF — recover damaged files
• Why is my PDF so big? — see what takes up the space

CONVERT
• Images to PDF — JPG, PNG, HEIC, WebP, with page size and margin options
• PDF to JPG / PNG — screen, standard or print quality
• PDF to text
• OCR — turn scans into searchable, copyable PDFs (English)
• Grayscale — print-friendly black and white
• PDF to Excel / CSV, HTML, EPUB and multi-page TIFF
• Extract the images from a PDF
• Text, Markdown, CSV and EPUB e-books to PDF
• Word, PowerPoint, Excel and HTML to PDF
• PDF to PNG or WebP, page screenshots

EDIT
• Edit PDF — rewrite existing text, add text, draw, highlight, shapes, arrows, images and whiteout
• Sign PDF — draw, type or upload your signature and place it anywhere
• Watermark — center, tiled, top or bottom, with any colour and opacity
• Page numbers — 6 positions, several formats
• Fill PDF forms, headers & footers, Bates numbering
• Invert colours — dark mode, sepia, high contrast
• Thumbmark maker — a clean transparent thumb impression for forms
• Crop, Flatten forms, Edit or remove metadata
• Remove watermarks, add dates, add margins, resize pages, booklet maker

VIEW & INSPECT
• PDF viewer with zoom and find, full-screen presentation mode
• Compare two PDFs (text and visual)
• Page counter, page sizes, fonts, colour spaces, PDF version and structure
• Extract attachments, count words

SECURITY
• Protect PDF — AES-256 password encryption with permission controls
• Unlock PDF — remove a password you know
• Redact — permanently black out words you choose
• Auto-redact — find and remove Aadhaar, PAN, card numbers, emails and phone numbers
• Privacy risk scanner and redaction checker
• File fingerprint — SHA-256, SHA-1 and MD5
• Change password or restrict printing and copying

AND 488 MORE OFFLINE TOOLS
• Images (88): compress, convert, resize, crop, filters, photo editor, mockups, favicons, background removal, memes, GIFs
• Audio & video (40): trim, join, change speed, pitch, volume; trim, crop, compress and convert video; screen, webcam and voice recorders
• Text (61): Markdown and LaTeX editors, counters, cleaners, case converters, text diff
• Developer (90): JSON, regex, JWT, SQL, YAML, encoders, hashes, UUIDs, cron, subnets, playgrounds
• Data (25): CSV and JSON studios, charts, statistics
• Design (33): palettes, gradients, shadows, contrast checker, SVG tools, CSS generators
• Privacy (20): passwords, file and text encryption, 2FA codes, SSH keys, EXIF remover
• Calculators & utilities (79): units, finance, dates, timers, QR codes and scanner, barcodes
• Business (23): invoices, receipts, quotes, purchase orders, margin and ROI calculators
• Social media (17): post and banner images for every platform, caption tools
• Files (13): open any file whatever its extension, ZIP, hex viewer, batch rename, duplicate finder

Save results to your device, share them to any app, or send them straight into another tool.

Make it yours: light, dark or system theme, six accent colours, larger text, reduced motion and default tool options in Settings.
```

## Keywords (iOS, ≤100 chars, comma-separated)

```
pdf,merge,compress,sign,ocr,converter,editor,image,video,offline,qr,json,invoice,word,excel
```

## Google Play — Data safety form

- Does your app collect or share any of the required user data types? **No**. The camera and microphone are used only on the device, by the recorder, webcam photo and QR scanner tools; nothing is transmitted or stored by the developer, so under Play's definitions this is not collection.
- Is all user data encrypted in transit? **Not applicable** (no data is transmitted)
- Do you provide a way for users to request that their data is deleted? **Not applicable** (no data collected)

## Google Play — other declarations

- **Ads:** No ads
- **Content rating (IARC):** Utility/Productivity. Answer *No* to every content question → rated Everyone / PEGI 3
- **Target audience:** 13+ (choosing an under-13 audience brings Families Policy requirements this utility does not need)
- **App access:** All functionality is available without login
- **Government app / financial features / health:** No
- **Advertising ID:** No, the app does not use an advertising ID

## App Store Connect — App Privacy

- Data collection: **Data Not Collected** (camera and microphone input is processed only on the device and never leaves it)
- Tracking: **No**

## App Store Connect — other answers

- **Age rating:** answer *None* to every question → 4+
- **Sign-in required for review:** No
- **Review notes:** "All features work offline with no account. To test, use any PDF from the Files app; for Images to PDF, use any photo. The camera and microphone are used only by the Webcam Photo, Webcam Recorder, Voice Recorder and QR Code Scanner tools, after the user starts them."
- **Export compliance (encryption):** see docs/PUBLISHING.md § Export compliance

## Screenshots

Required sizes:

- iPhone 6.9" (1320×2868)
- iPad 13" (2064×2752), because the app supports iPad
- Play: at least 2 phone screenshots

Capture the home screen, Merge (file list), Organize (page grid), Sign (placement), Compress result and OCR result. `npm run dev` with browser device emulation works for drafts; for final shots, use a simulator or a real device.

## Assets in this repo

The icon is an open toolbox, with a wrench and a screwdriver, on the brand's red gradient. Its source is `assets/icon/icon.svg`; regenerate every size with `node scripts/generate-icons.mjs` (needs Playwright).

- `assets/icon-only.png`: 1024×1024 App Store icon (no transparency)
- `assets/store-icon-512.png`: 512×512 Play Store icon
- `assets/play-feature-graphic.png`: 1024×500 Play Store feature graphic
- `desktop/build/icon.png`: desktop icon (Windows, macOS and Linux icons are made from it at build time)
