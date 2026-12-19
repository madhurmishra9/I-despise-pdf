// Generates every icon/splash asset (Android, iOS sources, desktop, stores) for Local Toolbox from one vector design.
import { createRequire } from 'node:module';
import { copyFileSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
// Usage: node scripts/generate-icons.mjs   (needs Playwright + Chromium)
const { chromium } = createRequire(import.meta.url)('playwright');
const REPO = join(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = join(REPO, 'assets', 'icon');

// ---- Design (1024 grid): an open toolbox with a wrench and a screwdriver. ----
const RED = '#E5322D';
// Tools stand behind the box, so only their tops show above the lid.
const WRENCH = '<g transform="rotate(-18 400 420)"><g mask="url(#notch)"><rect x="372" y="250" width="56" height="240" rx="28"/>'
  + '<circle cx="400" cy="220" r="92"/></g></g>';
const DRIVER = '<g transform="rotate(16 632 420)"><rect x="618" y="290" width="28" height="200" rx="10"/>'
  + '<rect x="586" y="150" width="92" height="170" rx="40"/></g>';
const BODY = '<rect x="212" y="392" width="600" height="400" rx="84"/>';
const SEAM = '<rect x="212" y="528" width="600" height="22"/>';            // gap between lid and base
const LATCH = '<rect x="452" y="492" width="120" height="94" rx="26"/>';  // spans the seam
const GLYPH = (fill, tools, cut, latch) => `
  <g fill="${tools}">${WRENCH}${DRIVER}</g>
  <g fill="${fill}">${BODY}</g><g fill="${cut}">${SEAM}</g><g fill="${latch}">${LATCH}</g>`;
const DEFS = `<defs>
  <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#FF6B4A"/><stop offset=".5" stop-color="${RED}"/><stop offset="1" stop-color="#A3123A"/></linearGradient>
  <radialGradient id="glow" cx=".28" cy=".18" r=".75"><stop offset="0" stop-color="#fff" stop-opacity=".28"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></radialGradient>
  <linearGradient id="lid" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff"/><stop offset="1" stop-color="#FFE9E4"/></linearGradient>
  <filter id="sh" x="-30%" y="-30%" width="160%" height="160%"><feDropShadow dx="0" dy="22" stdDeviation="26" flood-color="#4a0712" flood-opacity=".38"/></filter>
  <mask id="notch" maskUnits="userSpaceOnUse" x="0" y="0" width="1024" height="1024"><rect width="1024" height="1024" fill="#fff"/><rect x="372" y="90" width="56" height="112" rx="10" fill="#000"/></mask>
  <mask id="cut" maskUnits="userSpaceOnUse" x="0" y="0" width="1024" height="1024"><rect width="1024" height="1024" fill="#fff"/><g fill="#000">${SEAM}</g></mask>
  <mask id="mono" maskUnits="userSpaceOnUse" x="0" y="0" width="1024" height="1024"><g mask="url(#cut)">${GLYPH('#fff', '#fff', '#000', '#000')}</g></mask>
</defs>`;
const BG = `<rect width="1024" height="1024" fill="url(#bg)"/><rect width="1024" height="1024" fill="url(#glow)"/>`;
// The seam is a real gap (masked), so the background shows through it at every size.
const ART = `<g filter="url(#sh)"><g mask="url(#cut)">${GLYPH('url(#lid)', '#FFD2C8', '#000', RED)}</g></g>`;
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
await png(icons.full, join(REPO, 'assets/icon-only.png'), 1024, RED);
await png(icons.adaptiveFg, join(REPO, 'assets/icon-foreground.png'), 1024);
await png(icons.adaptiveBg, join(REPO, 'assets/icon-background.png'), 1024);
await png(icons.full, join(REPO, 'assets/store-icon-512.png'), 512, RED);
await png(icons.desktop, join(REPO, 'desktop/build/icon.png'), 1024);
for (const [name, bgc] of [['splash.png', '#ffffff'], ['splash-dark.png', '#0f1115']]) {
  await page.setViewportSize({ width: 2732, height: 2732 });
  await page.setContent(`<body style="margin:0;width:2732px;height:2732px;display:grid;place-items:center;background:${bgc}">${icons.legacySquare.replace(/width="1024" height="1024"/, 'width="640" height="640"')}</body>`);
  await page.screenshot({ path: join(REPO, 'assets', name) });
}
// Native splash screens: every existing file is redrawn at its own size, with
// the icon scaled the way a 2732px square splash is cropped to cover it.
const pngSize = (f) => { const b = readFileSync(f); return [b.readUInt32BE(16), b.readUInt32BE(20)]; };
async function splash(file, dark) {
  const [w, h] = pngSize(file); const icon = Math.round((640 * Math.max(w, h)) / 2732);
  await page.setViewportSize({ width: w, height: h });
  await page.setContent(`<body style="margin:0;width:${w}px;height:${h}px;display:grid;place-items:center;background:${dark ? '#0f1115' : '#ffffff'}">${icons.legacySquare.replace(/width="1024" height="1024"/, `width="${icon}" height="${icon}"`)}</body>`);
  await page.screenshot({ path: file });
}
for (const dir of readdirSync(res).filter((d) => /^drawable/.test(d))) {
  for (const f of readdirSync(join(res, dir)).filter((x) => x === 'splash.png')) await splash(join(res, dir, f), /night/.test(dir));
}
const iosSplash = join(REPO, 'ios/App/App/Assets.xcassets/Splash.imageset');
for (const f of readdirSync(iosSplash).filter((x) => x.endsWith('.png'))) copyFileSync(join(REPO, 'assets', /-dark\.png$/.test(f) ? 'splash-dark.png' : 'splash.png'), join(iosSplash, f));
// iOS app icon: 1024px, no transparency
await png(icons.full, join(REPO, 'ios/App/App/Assets.xcassets/AppIcon.appiconset/AppIcon-512@2x.png'), 1024, RED);
// Google Play feature graphic (1024x500)
await page.setViewportSize({ width: 1024, height: 500 });
await page.setContent(`<body style="margin:0;width:1024px;height:500px;display:flex;align-items:center;gap:56px;padding:0 72px;box-sizing:border-box;
  background:linear-gradient(135deg,#FF6B4A,#E5322D 50%,#A3123A);font-family:'Inter Display','Inter',sans-serif;color:#fff">
  ${svg(scaled(1.15, ART), 300)}
  <div><div style="font-weight:900;font-size:64px;letter-spacing:-2px;line-height:1">Local Toolbox</div>
  <div style="font-weight:600;font-size:30px;margin-top:18px;opacity:.95">569 tools. 100% offline.</div>
  <div style="font-weight:500;font-size:22px;margin-top:10px;opacity:.85">PDF · Images · Video · Text · Code · and more</div></div></body>`);
await page.screenshot({ path: join(REPO, 'assets/play-feature-graphic.png') });
await b.close();
console.log('generated');
