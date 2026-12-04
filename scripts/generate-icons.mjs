// Generates every icon/splash asset (Android, iOS sources, desktop, stores) for I-despise-pdf from one vector design.
import { createRequire } from 'node:module';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
// Usage: node scripts/generate-icons.mjs   (needs Playwright + Chromium)
const { chromium } = createRequire(import.meta.url)('playwright');
const REPO = join(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = join(REPO, 'assets', 'icon');

// ---- "PDF" lettering as outlines (Inter Display Black, OFL) ----
const [meta, d] = readFileSync(join(OUT, 'pdf-lettering.txt'), 'utf8').split('\n');
const [tw, cap] = meta.split(' ').map(Number);
const INK = '#2B1A1F', RED = '#F0392B';

// ---- Design (1024 grid). Page bbox: x 292..732, y 140..884 ----
const tagW = 236, tagH = 92, tagY = 742;
const k = 48 / cap;                                  // cap height 48px
const pdfText = `<path transform="translate(${512 - (tw * k) / 2} ${tagY + tagH / 2 + 24}) scale(${k})" d="${d}" fill="#fff"/>`;
const PAGE = 'M352 140h276l168 168v516a60 60 0 0 1-60 60H352a60 60 0 0 1-60-60V200a60 60 0 0 1 60-60z';
const FOLD = 'M628 140v112a56 56 0 0 0 56 56h112z';
const FACE = (c) => `
  <path d="M388 452l100 38M636 452l-100 38" stroke="${c}" stroke-width="36" stroke-linecap="round"/>
  <circle cx="440" cy="548" r="31" fill="${c}"/><circle cx="584" cy="548" r="31" fill="${c}"/>
  <path d="M428 676q84-62 168 0" fill="none" stroke="${c}" stroke-width="36" stroke-linecap="round"/>`;
const TAG = `<rect x="${512 - tagW / 2}" y="${tagY}" width="${tagW}" height="${tagH}" rx="24" fill="${RED}"/>${pdfText}`;
const DEFS = `<defs>
  <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#FF7A45"/><stop offset=".55" stop-color="#F0392B"/><stop offset="1" stop-color="#C21D3A"/></linearGradient>
  <filter id="sh" x="-30%" y="-30%" width="160%" height="160%"><feDropShadow dx="0" dy="20" stdDeviation="24" flood-color="#5a0a14" flood-opacity=".35"/></filter>
  <mask id="mono"><path d="${PAGE}" fill="#fff"/><path d="${FOLD}" fill="#000" fill-opacity=".45"/>${FACE('#000')}<rect x="${512 - tagW / 2}" y="${tagY}" width="${tagW}" height="${tagH}" rx="24" fill="#000"/>${pdfText}</mask>
</defs>`;
const BG = `<rect width="1024" height="1024" fill="url(#bg)"/>`;
const ART = `<g filter="url(#sh)"><path d="${PAGE}" fill="#fff"/><path d="${FOLD}" fill="#FFD0C7"/>${FACE(INK)}${TAG}</g>`;
const svg = (body, size = 1024, vb = '0 0 1024 1024') => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${vb}" width="${size}" height="${size}">${DEFS}${body}</svg>`;
// Content scaled about the centre (for adaptive-icon safe zone, mac margins).
const scaled = (s, body) => `<g transform="translate(512 512) scale(${s}) translate(-512 -512)">${body}</g>`;

const icons = {
  full: svg(BG + ART),                                           // iOS / stores: square, OS applies mask
  adaptiveFg: svg(scaled(0.68, ART)),                            // Android adaptive foreground (66dp safe zone)
  adaptiveBg: svg(BG),                                           // Android adaptive background
  adaptiveMono: svg(scaled(0.68, `<rect width="1024" height="1024" fill="#fff" mask="url(#mono)"/>`)), // Android 13 themed
  legacySquare: svg(`<clipPath id="c"><rect x="64" y="64" width="896" height="896" rx="200"/></clipPath><g clip-path="url(#c)">${BG}${scaled(0.9, ART)}</g>`),
  legacyRound: svg(`<clipPath id="c"><circle cx="512" cy="512" r="448"/></clipPath><g clip-path="url(#c)">${BG}${scaled(0.82, ART)}</g>`),
  // macOS / Windows / Linux: rounded square on transparent with Apple's 824px grid
  desktop: svg(`<clipPath id="c"><rect x="100" y="100" width="824" height="824" rx="185"/></clipPath><g filter="url(#sh)"><g clip-path="url(#c)">${BG}${scaled(0.8, ART)}</g></g>`),
};
// In-app logo / favicon: small rounded tile, font-free.
const favicon = svg(`<clipPath id="c"><rect width="1024" height="1024" rx="230"/></clipPath><g clip-path="url(#c)">${BG}${scaled(1.0, ART)}</g>`, 64).replace(/ width="64" height="64"/, '');
writeFileSync(join(REPO, 'public', 'favicon.svg'), favicon);
writeFileSync(join(OUT, 'icon.svg'), icons.full);

const b = await chromium.launch();
const page = await b.newPage();
async function png(svgStr, file, size, bg = 'transparent') {
  mkdirSync(dirname(file), { recursive: true });
  await page.setViewportSize({ width: size, height: size });
  await page.setContent(`<html><body style="margin:0;background:${bg}">${svgStr.replace(/width="1024" height="1024"/, `width="${size}" height="${size}"`)}</body></html>`);
  await page.screenshot({ path: file, omitBackground: bg === 'transparent', clip: { x: 0, y: 0, width: size, height: size } });
}
// Android launcher icons
const res = join(REPO, 'android/app/src/main/res');
const dens = { ldpi: 0.75, mdpi: 1, hdpi: 1.5, xhdpi: 2, xxhdpi: 3, xxxhdpi: 4 };
for (const [dn, f] of Object.entries(dens)) {
  const dir = join(res, `mipmap-${dn}`);
  await png(icons.legacySquare, join(dir, 'ic_launcher.png'), 48 * f);
  await png(icons.legacyRound, join(dir, 'ic_launcher_round.png'), 48 * f);
  await png(icons.adaptiveFg, join(dir, 'ic_launcher_foreground.png'), 108 * f);
  await png(icons.adaptiveBg, join(dir, 'ic_launcher_background.png'), 108 * f);
  if (dn !== 'ldpi') await png(icons.adaptiveMono, join(dir, 'ic_launcher_monochrome.png'), 108 * f);
}
// Sources for iOS icon + splash generation, stores, desktop
await png(icons.full, join(REPO, 'assets/icon-only.png'), 1024, '#F0392B');
await png(icons.adaptiveFg, join(REPO, 'assets/icon-foreground.png'), 1024);
await png(icons.adaptiveBg, join(REPO, 'assets/icon-background.png'), 1024);
await png(icons.full, join(REPO, 'assets/store-icon-512.png'), 512, '#F0392B');
await png(icons.desktop, join(REPO, 'desktop/build/icon.png'), 1024);
for (const [name, bgc] of [['splash.png', '#ffffff'], ['splash-dark.png', '#0f1115']]) {
  await page.setViewportSize({ width: 2732, height: 2732 });
  await page.setContent(`<body style="margin:0;width:2732px;height:2732px;display:grid;place-items:center;background:${bgc}">${icons.legacySquare.replace(/width="1024" height="1024"/, 'width="640" height="640"')}</body>`);
  await page.screenshot({ path: join(REPO, 'assets', name) });
}
// Google Play feature graphic (1024x500)
await page.setViewportSize({ width: 1024, height: 500 });
await page.setContent(`<body style="margin:0;width:1024px;height:500px;display:flex;align-items:center;gap:56px;padding:0 72px;box-sizing:border-box;
  background:linear-gradient(135deg,#FF7A45,#F0392B 55%,#C21D3A);font-family:'Inter Display','Inter',sans-serif;color:#fff">
  ${svg(scaled(1.15, ART), 300)}
  <div><div style="font-weight:900;font-size:64px;letter-spacing:-2px;line-height:1">I-despise-pdf</div>
  <div style="font-weight:600;font-size:30px;margin-top:18px;opacity:.95">Every PDF tool. 100% offline.</div>
  <div style="font-weight:500;font-size:22px;margin-top:10px;opacity:.85">Merge · Split · Compress · Sign · OCR · and more</div></div></body>`);
await page.screenshot({ path: join(REPO, 'assets/play-feature-graphic.png') });
await b.close();
console.log('generated');
