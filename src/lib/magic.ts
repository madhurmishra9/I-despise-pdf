// Tell what a file really is from its first bytes ("magic numbers"), not from its name.
export interface Kind { name: string; mime: string; ext: string[]; group: string; detail?: string }

const at = (b: Uint8Array, o: number, sig: number[] | string) => { const s = typeof sig === 'string' ? [...sig].map((c) => c.charCodeAt(0)) : sig; if (o + s.length > b.length) return false; for (let i = 0; i < s.length; i++) if (s[i] >= 0 && b[o + i] !== s[i]) return false; return true; };
const ascii = (b: Uint8Array, o: number, n: number) => String.fromCharCode(...b.subarray(o, o + n));
const K = (name: string, mime: string, ext: string | string[], group: string, detail?: string): Kind => ({ name, mime, ext: Array.isArray(ext) ? ext : [ext], group, detail });

/** Names stored in a ZIP's central directory (enough to tell Office files, EPUB, APK and JAR apart). */
function zipNames(b: Uint8Array): string[] {
  const names: string[] = []; let e = -1;
  for (let i = b.length - 22; i >= Math.max(0, b.length - 65557); i--) if (at(b, i, [0x50, 0x4b, 5, 6])) { e = i; break; }
  if (e < 0) { // no directory (cut short): read local headers instead
    let p = 0; while (p + 30 < b.length && at(b, p, [0x50, 0x4b, 3, 4]) && names.length < 50) { const nl = b[p + 26] | (b[p + 27] << 8), xl = b[p + 28] | (b[p + 29] << 8), cs = (b[p + 18] | (b[p + 19] << 8) | (b[p + 20] << 16)) + b[p + 21] * 0x1000000; names.push(ascii(b, p + 30, nl)); p += 30 + nl + xl + cs; }
    return names;
  }
  let p = (b[e + 16] | (b[e + 17] << 8) | (b[e + 18] << 16)) + b[e + 19] * 0x1000000; const n = b[e + 10] | (b[e + 11] << 8);
  for (let i = 0; i < n && p + 46 < b.length && i < 4000; i++) { const nl = b[p + 28] | (b[p + 29] << 8), xl = b[p + 30] | (b[p + 31] << 8), cl = b[p + 32] | (b[p + 33] << 8); names.push(ascii(b, p + 46, nl)); p += 46 + nl + xl + cl; }
  return names;
}
function zipKind(b: Uint8Array): Kind {
  // EPUB and ODF put an uncompressed "mimetype" file first.
  if (at(b, 30, 'mimetype') && b[26] === 8 && b[27] === 0) { const start = 38 + (b[28] | (b[29] << 8)); const m = ascii(b, start, Math.min(80, b[18] | (b[19] << 8))).trim(); if (m === 'application/epub+zip') return K('EPUB e-book', m, 'epub', 'Document'); if (m.startsWith('application/vnd.oasis.opendocument.')) { const t = m.split('.').pop()!; const map: Record<string, [string, string]> = { text: ['OpenDocument text', 'odt'], spreadsheet: ['OpenDocument spreadsheet', 'ods'], presentation: ['OpenDocument presentation', 'odp'], graphics: ['OpenDocument drawing', 'odg'] }; const [n, x] = map[t] ?? ['OpenDocument file', 'odf']; return K(n, m, x, 'Document'); } }
  const names = zipNames(b); const has = (p: string) => names.some((n) => n === p || n.startsWith(p));
  if (has('word/')) return K('Word document', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'docx', 'Document');
  if (has('xl/')) return K('Excel spreadsheet', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'xlsx', 'Document');
  if (has('ppt/')) return K('PowerPoint presentation', 'application/vnd.openxmlformats-officedocument.presentationml.presentation', 'pptx', 'Document');
  if (has('AndroidManifest.xml') && has('classes')) return K('Android app (APK)', 'application/vnd.android.package-archive', 'apk', 'Program');
  if (has('META-INF/MANIFEST.MF')) return K('Java archive (JAR)', 'application/java-archive', 'jar', 'Program');
  if (has('Payload/')) return K('iOS app (IPA)', 'application/octet-stream', 'ipa', 'Program');
  if (names.some((n) => n.endsWith('.kml')) && names.length < 40) return K('Google Earth (KMZ)', 'application/vnd.google-earth.kmz', 'kmz', 'Data');
  if (has('manifest.json') && names.some((n) => /\.js$/.test(n)) && !has('word/')) return K('ZIP archive (looks like a browser extension)', 'application/zip', ['zip', 'crx'], 'Archive');
  return K('ZIP archive', 'application/zip', 'zip', 'Archive', `${names.length} item${names.length === 1 ? '' : 's'}`);
}
function ftyp(b: Uint8Array): Kind {
  const brand = ascii(b, 8, 4).trim(); const compat = ascii(b, 16, Math.min(32, Math.max(0, ((b[0] << 24) | (b[1] << 16) | (b[2] << 8) | b[3]) - 16)));
  const is = (...x: string[]) => x.includes(brand) || x.some((y) => compat.includes(y));
  if (['heic', 'heix', 'heim', 'heis', 'hevc', 'hevx'].includes(brand)) return K('HEIC image', 'image/heic', ['heic', 'heif'], 'Image');
  if (brand === 'mif1' || brand === 'msf1') return is('avif') ? K('AVIF image', 'image/avif', 'avif', 'Image') : K('HEIF image', 'image/heif', ['heif', 'heic'], 'Image');
  if (brand === 'avif' || brand === 'avis') return K('AVIF image', 'image/avif', 'avif', 'Image');
  if (brand === 'qt') return K('QuickTime video', 'video/quicktime', 'mov', 'Video');
  if (brand.startsWith('M4A') || brand === 'M4B') return K('MPEG-4 audio', 'audio/mp4', ['m4a', 'm4b'], 'Audio');
  if (brand.startsWith('3gp') || brand.startsWith('3g2')) return K('3GP video', 'video/3gpp', '3gp', 'Video');
  if (brand === 'crx') return K('Canon raw photo (CR3)', 'image/x-canon-cr3', 'cr3', 'Image');
  return K('MPEG-4 video', 'video/mp4', ['mp4', 'm4v'], 'Video', brand ? `brand ${brand}` : undefined);
}
function ebml(b: Uint8Array): Kind { const t = ascii(b, 0, Math.min(64, b.length)); return t.includes('webm') ? K('WebM video', 'video/webm', 'webm', 'Video') : K('Matroska video', 'video/x-matroska', ['mkv', 'mka'], 'Video'); }
function ogg(b: Uint8Array): Kind { const t = ascii(b, 28, 8); if (t.startsWith('OpusHead')) return K('Opus audio (Ogg)', 'audio/ogg', ['opus', 'ogg'], 'Audio'); if (t.includes('vorbis')) return K('Vorbis audio (Ogg)', 'audio/ogg', ['ogg', 'oga'], 'Audio'); if (t.includes('theora')) return K('Ogg video', 'video/ogg', 'ogv', 'Video'); if (t.includes('FLAC')) return K('FLAC audio (Ogg)', 'audio/ogg', 'oga', 'Audio'); return K('Ogg media', 'application/ogg', 'ogg', 'Audio'); }

function text(b: Uint8Array): Kind | null {
  const n = Math.min(b.length, 8192); if (!n) return K('Empty file', 'application/octet-stream', [], 'Other');
  let start = 0; let enc = 'UTF-8';
  if (at(b, 0, [0xef, 0xbb, 0xbf])) start = 3; else if (at(b, 0, [0xff, 0xfe])) { enc = 'UTF-16 LE'; start = 2; } else if (at(b, 0, [0xfe, 0xff])) { enc = 'UTF-16 BE'; start = 2; }
  let s: string;
  if (enc === 'UTF-8') { let bad = 0; for (let i = start; i < n; i++) { const c = b[i]; if (c === 0 || (c < 9) || (c > 13 && c < 32 && c !== 27)) bad++; } if (bad > n * 0.01) return null; s = new TextDecoder('utf-8').decode(b.subarray(start, n)); if ((s.match(/\uFFFD/g)?.length ?? 0) > n * 0.02) return null; }
  else { s = new TextDecoder(enc === 'UTF-16 LE' ? 'utf-16le' : 'utf-16be').decode(b.subarray(start, n - ((n - start) % 2))); if ((s.match(/[\0-\x08\x0e-\x1a\x1c-\x1f\uFFFD\uD800-\uDFFF]/g)?.length ?? 0) > s.length * 0.02) return null; }
  const t = s.trimStart(); const lo = t.slice(0, 400).toLowerCase(); const d = enc + (start && enc === 'UTF-8' ? ' with BOM' : '');
  if (lo.startsWith('<?xml') || lo.startsWith('<svg')) { if (lo.includes('<svg')) return K('SVG image', 'image/svg+xml', 'svg', 'Image', d); if (lo.includes('<gpx')) return K('GPX track', 'application/gpx+xml', 'gpx', 'Data', d); if (lo.includes('<kml')) return K('KML map', 'application/vnd.google-earth.kml+xml', 'kml', 'Data', d); if (lo.includes('<rss') || lo.includes('<feed')) return K('RSS / Atom feed', 'application/rss+xml', ['rss', 'xml'], 'Data', d); if (lo.includes('<plist')) return K('Property list (XML)', 'application/x-plist', 'plist', 'Data', d); return K('XML', 'application/xml', 'xml', 'Data', d); }
  if (lo.startsWith('<!doctype html') || lo.startsWith('<html') || /^<(head|body|meta|div|p|script)[\s>]/.test(lo)) return K('HTML page', 'text/html', ['html', 'htm'], 'Document', d);
  if (t.startsWith('{\\rtf')) return K('Rich Text (RTF)', 'application/rtf', 'rtf', 'Document', d);
  if (t.startsWith('%!PS')) return K('PostScript', 'application/postscript', ['ps', 'eps'], 'Document', d);
  if (t.startsWith('BEGIN:VCARD')) return K('Contact card (vCard)', 'text/vcard', 'vcf', 'Data', d);
  if (t.startsWith('BEGIN:VCALENDAR')) return K('Calendar (iCalendar)', 'text/calendar', 'ics', 'Data', d);
  if (t.startsWith('-----BEGIN ')) { const m = /^-----BEGIN ([A-Z0-9 ]+)-----/.exec(t); return K(`PEM ${m ? m[1].toLowerCase() : 'block'}`, 'application/x-pem-file', ['pem', 'crt', 'key'], 'Security', d); }
  if (t.startsWith('#!')) { const m = /^#!\s*(\S+)(?:\s+(\S+))?/.exec(t); const prog = m ? (m[1].endsWith('/env') ? m[2] : m[1].split('/').pop()) : ''; return K(`Script (${prog})`, 'text/x-script', prog === 'python3' || prog === 'python' ? 'py' : prog === 'node' ? 'js' : 'sh', 'Code', d); }
  if (/^[[{]/.test(t)) { try { JSON.parse(new TextDecoder().decode(b.subarray(start)).replace(/^\uFEFF/, '')); return K('JSON', 'application/json', 'json', 'Data', d); } catch { /* not JSON */ } }
  const first = t.split('\n')[0]; const lines = t.split('\n').slice(0, 6).filter(Boolean);
  if (lines.length >= 2 && [',', '\t', ';'].some((sep) => { const c = lines.map((l) => l.split(sep).length); return c[0] > 1 && c.every((x) => x === c[0]); })) return K(first.includes('\t') ? 'Tab-separated values' : 'CSV table', first.includes('\t') ? 'text/tab-separated-values' : 'text/csv', first.includes('\t') ? 'tsv' : 'csv', 'Data', d);
  if (/^(#{1,6} |---\n|\* |- \[)/m.test(t.slice(0, 2000)) && /\n/.test(t)) return K('Text (looks like Markdown)', 'text/markdown', ['md', 'txt'], 'Document', d);
  return K('Plain text', 'text/plain', ['txt'], 'Document', d);
}

export function detect(b: Uint8Array): Kind {
  if (at(b, 0, '%PDF-')) return K('PDF document', 'application/pdf', 'pdf', 'Document', `version ${ascii(b, 5, 3)}`);
  if (at(b, 0, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return ascii(b, 37, 4) === 'acTL' || ascii(b, 0, Math.min(b.length, 200)).includes('acTL') ? K('Animated PNG', 'image/apng', ['png', 'apng'], 'Image') : K('PNG image', 'image/png', 'png', 'Image', b.length > 24 ? `${(b[16] << 24 | b[17] << 16 | b[18] << 8 | b[19]) >>> 0} × ${(b[20] << 24 | b[21] << 16 | b[22] << 8 | b[23]) >>> 0}` : undefined);
  if (at(b, 0, [0xff, 0xd8, 0xff])) return K('JPEG image', 'image/jpeg', ['jpg', 'jpeg'], 'Image');
  if (at(b, 0, 'GIF87a') || at(b, 0, 'GIF89a')) return K('GIF image', 'image/gif', 'gif', 'Image', `${b[6] | (b[7] << 8)} × ${b[8] | (b[9] << 8)}`);
  if (at(b, 0, 'RIFF') && at(b, 8, 'WEBP')) return K('WebP image', 'image/webp', 'webp', 'Image');
  if (at(b, 0, 'RIFF') && at(b, 8, 'WAVE')) return K('WAV audio', 'audio/wav', 'wav', 'Audio');
  if (at(b, 0, 'RIFF') && at(b, 8, 'AVI ')) return K('AVI video', 'video/x-msvideo', 'avi', 'Video');
  if (at(b, 0, 'FORM') && (at(b, 8, 'AIFF') || at(b, 8, 'AIFC'))) return K('AIFF audio', 'audio/aiff', ['aiff', 'aif'], 'Audio');
  if (at(b, 0, 'BM') && b.length > 26 && (b[2] | (b[3] << 8) | (b[4] << 16)) <= b.length + 16) return K('BMP image', 'image/bmp', 'bmp', 'Image');
  if (at(b, 0, [0, 0, 1, 0]) && b.length > 6 && b[4] > 0) return K('Windows icon (ICO)', 'image/x-icon', 'ico', 'Image', `${b[4] | (b[5] << 8)} image(s)`);
  if (at(b, 0, [0, 0, 2, 0]) && b[4] > 0) return K('Windows cursor (CUR)', 'image/x-icon', 'cur', 'Image');
  if (at(b, 0, 'II*\0') || at(b, 0, 'MM\0*')) { const t = ascii(b, 0, Math.min(b.length, 4096)); if (t.includes('Canon') && at(b, 8, 'CR')) return K('Canon raw photo (CR2)', 'image/x-canon-cr2', 'cr2', 'Image'); if (t.includes('NIKON')) return K('Nikon raw photo (NEF)', 'image/x-nikon-nef', 'nef', 'Image'); return K('TIFF image', 'image/tiff', ['tif', 'tiff'], 'Image'); }
  if (at(b, 4, 'ftyp')) return ftyp(b);
  if (at(b, 0, '8BPS')) return K('Photoshop document', 'image/vnd.adobe.photoshop', 'psd', 'Image');
  if (at(b, 0, [0x00, 0x00, 0x00, 0x0c, 0x6a, 0x50, 0x20, 0x20])) return K('JPEG 2000 image', 'image/jp2', 'jp2', 'Image');
  if (at(b, 0, [0xff, 0x0a]) || at(b, 0, [0, 0, 0, 0x0c, 0x4a, 0x58, 0x4c, 0x20])) return K('JPEG XL image', 'image/jxl', 'jxl', 'Image');
  if (at(b, 0, [0x50, 0x4b, 3, 4]) || at(b, 0, [0x50, 0x4b, 5, 6])) return zipKind(b);
  if (at(b, 0, [0x1f, 0x8b])) return K('GZIP compressed file', 'application/gzip', ['gz', 'tgz'], 'Archive');
  if (b.length >= 262 && at(b, 257, 'ustar')) return K('TAR archive', 'application/x-tar', 'tar', 'Archive');
  if (at(b, 0, 'BZh')) return K('BZIP2 compressed file', 'application/x-bzip2', 'bz2', 'Archive');
  if (at(b, 0, [0xfd, 0x37, 0x7a, 0x58, 0x5a, 0])) return K('XZ compressed file', 'application/x-xz', 'xz', 'Archive');
  if (at(b, 0, [0x28, 0xb5, 0x2f, 0xfd])) return K('Zstandard compressed file', 'application/zstd', 'zst', 'Archive');
  if (at(b, 0, [0x37, 0x7a, 0xbc, 0xaf, 0x27, 0x1c])) return K('7-Zip archive', 'application/x-7z-compressed', '7z', 'Archive');
  if (at(b, 0, 'Rar!')) return K('RAR archive', 'application/vnd.rar', 'rar', 'Archive');
  if (at(b, 0, 'MSCF')) return K('Windows cabinet (CAB)', 'application/vnd.ms-cab-compressed', 'cab', 'Archive');
  if (b.length > 0x8006 && at(b, 0x8001, 'CD001')) return K('Disc image (ISO)', 'application/x-iso9660-image', 'iso', 'Archive');
  if (at(b, 0, [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1])) { const t = ascii(b, 0, Math.min(b.length, 65536)).replace(/\0/g, ''); if (t.includes('WordDocument')) return K('Word 97–2003 document', 'application/msword', 'doc', 'Document'); if (t.includes('Workbook') || t.includes('Book')) return K('Excel 97–2003 spreadsheet', 'application/vnd.ms-excel', 'xls', 'Document'); if (t.includes('PowerPoint')) return K('PowerPoint 97–2003 presentation', 'application/vnd.ms-powerpoint', 'ppt', 'Document'); if (t.includes('__substg1.0_')) return K('Outlook message', 'application/vnd.ms-outlook', 'msg', 'Document'); return K('Microsoft Office 97–2003 file', 'application/x-ole-storage', ['doc', 'xls', 'ppt', 'msi'], 'Document'); }
  if (at(b, 0, [0xff, 0xfe])) { const t = text(b); if (t) return t; } // a UTF-16 byte-order mark also looks like an MPEG frame header
  if (at(b, 0, 'ID3') || (b[0] === 0xff && (b[1] & 0xe0) === 0xe0 && (b[1] & 0x06) !== 0 && (b[1] & 0x18) !== 0x08)) { if (at(b, 0, 'ID3')) return K('MP3 audio', 'audio/mpeg', 'mp3', 'Audio', `ID3v2.${b[3]} tags`); return (b[1] & 0x06) === 0 ? K('AAC audio', 'audio/aac', 'aac', 'Audio') : K('MP3 audio', 'audio/mpeg', 'mp3', 'Audio'); }
  if (b[0] === 0xff && (b[1] & 0xf6) === 0xf0) return K('AAC audio (ADTS)', 'audio/aac', 'aac', 'Audio');
  if (at(b, 0, 'fLaC')) return K('FLAC audio', 'audio/flac', 'flac', 'Audio');
  if (at(b, 0, 'OggS')) return ogg(b);
  if (at(b, 0, 'MThd')) return K('MIDI music', 'audio/midi', ['mid', 'midi'], 'Audio');
  if (at(b, 0, '#!AMR')) return K('AMR voice recording', 'audio/amr', 'amr', 'Audio');
  if (at(b, 0, [0x1a, 0x45, 0xdf, 0xa3])) return ebml(b);
  if (at(b, 0, 'FLV')) return K('Flash video', 'video/x-flv', 'flv', 'Video');
  if (at(b, 0, [0, 0, 1, 0xba]) || at(b, 0, [0, 0, 1, 0xb3])) return K('MPEG video', 'video/mpeg', ['mpg', 'mpeg'], 'Video');
  if (b[0] === 0x47 && b.length > 376 && b[188] === 0x47 && b[376] === 0x47) return K('MPEG transport stream', 'video/mp2t', 'ts', 'Video');
  if (at(b, 0, [0x7f, 0x45, 0x4c, 0x46])) return K('Linux / Android program (ELF)', 'application/x-elf', ['', 'so', 'o'], 'Program', `${b[4] === 2 ? '64' : '32'}-bit`);
  if (at(b, 0, 'MZ')) { const pe = b.length > 64 ? (b[60] | (b[61] << 8) | (b[62] << 16)) : 0; const dll = pe && pe + 24 < b.length && at(b, pe, 'PE\0\0') && (b[pe + 23] & 0x20); return dll ? K('Windows library (DLL)', 'application/x-msdownload', 'dll', 'Program') : K('Windows program (EXE)', 'application/x-msdownload', 'exe', 'Program'); }
  if (at(b, 0, [0xcf, 0xfa, 0xed, 0xfe]) || at(b, 0, [0xce, 0xfa, 0xed, 0xfe]) || (at(b, 0, [0xca, 0xfe, 0xba, 0xbe]) && b[7] < 20)) return K('macOS / iOS program (Mach-O)', 'application/x-mach-binary', ['', 'dylib'], 'Program');
  if (at(b, 0, [0xca, 0xfe, 0xba, 0xbe])) return K('Java class file', 'application/java-vm', 'class', 'Program');
  if (at(b, 0, 'dex\n')) return K('Android bytecode (DEX)', 'application/octet-stream', 'dex', 'Program');
  if (at(b, 0, [0, 0x61, 0x73, 0x6d])) return K('WebAssembly module', 'application/wasm', 'wasm', 'Program');
  if (at(b, 0, 'SQLite format 3\0')) return K('SQLite database', 'application/vnd.sqlite3', ['sqlite', 'db'], 'Data');
  if (at(b, 0, 'bplist')) return K('Property list (binary)', 'application/x-bplist', 'plist', 'Data');
  if (at(b, 0, [0, 1, 0, 0, 0]) || at(b, 0, 'true')) return K('TrueType font', 'font/ttf', 'ttf', 'Font');
  if (at(b, 0, 'OTTO')) return K('OpenType font', 'font/otf', 'otf', 'Font');
  if (at(b, 0, 'wOFF')) return K('WOFF web font', 'font/woff', 'woff', 'Font');
  if (at(b, 0, 'wOF2')) return K('WOFF2 web font', 'font/woff2', 'woff2', 'Font');
  if (at(b, 0, 'ttcf')) return K('Font collection', 'font/collection', 'ttc', 'Font');
  if (at(b, 0, 'AT&TFORM')) return K('DjVu document', 'image/vnd.djvu', 'djvu', 'Document');
  if (at(b, 0, [0x30, 0x82])) return K('Certificate or key (DER)', 'application/x-x509-ca-cert', ['der', 'cer', 'p12'], 'Security');
  if (at(b, 0, [0x99, 0x01]) || at(b, 0, [0x85, 0x01])) return K('PGP data', 'application/pgp-encrypted', ['gpg', 'pgp'], 'Security');
  if (at(b, 0, 'koly') || (b.length > 512 && ascii(b, b.length - 512, 4) === 'koly')) return K('macOS disk image (DMG)', 'application/x-apple-diskimage', 'dmg', 'Archive');
  if (at(b, 0, '!<arch>\n')) return at(b, 8, 'debian-binary') ? K('Debian package', 'application/vnd.debian.binary-package', 'deb', 'Program') : K('Unix archive (ar)', 'application/x-archive', ['a', 'ar'], 'Archive');
  if (at(b, 0, [0xed, 0xab, 0xee, 0xdb])) return K('RPM package', 'application/x-rpm', 'rpm', 'Program');
  return text(b) ?? K('Unknown binary data', 'application/octet-stream', [], 'Other');
}

/** Shannon entropy in bits per byte (0 = all the same byte, 8 = looks random: compressed or encrypted). */
export function entropy(b: Uint8Array): number {
  if (!b.length) return 0; const c = new Array(256).fill(0); for (const x of b) c[x]++;
  let e = 0; for (const n of c) if (n) { const p = n / b.length; e -= p * Math.log2(p); } return e;
}
export const extOf = (name: string) => { const m = /\.([^./\\]+)$/.exec(name); return m ? m[1].toLowerCase() : ''; };
/** Does the file name's extension fit what the bytes say? Unknown types never count as a mismatch. */
export function nameFits(k: Kind, name: string): boolean | null {
  const e = extOf(name); if (k.group === 'Other' || !k.ext.length) return null; if (!e) return k.ext.includes('');
  if (k.ext.includes(e)) return true;
  const same: string[][] = [['jpg', 'jpeg', 'jpe', 'jfif'], ['tif', 'tiff'], ['htm', 'html', 'xhtml'], ['txt', 'text', 'log', 'md', 'csv', 'tsv', 'ini', 'cfg', 'conf', 'js', 'ts', 'css', 'py', 'sh', 'c', 'h', 'java', 'rs', 'go', 'yml', 'yaml', 'toml', 'srt', 'vtt', 'sql', 'json'], ['zip', 'cbz'], ['mp4', 'm4v', 'mov'], ['xml', 'xsl', 'xslt', 'svg', 'plist'], ['ogg', 'oga', 'opus'], ['mkv', 'mka', 'webm']];
  return same.some((g) => g.includes(e) && k.ext.some((x) => g.includes(x)));
}
