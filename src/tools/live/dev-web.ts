// Developer tools: URLs, HTTP requests, references, git and versions.
import { I } from '../icons';
import type { Block, LiveTool } from '../types';
import { fArea, fChk, fNum, fSel, fSeg, fText, fail, formTool, lines, note, out, stats, table, textTool } from './kit';

const T = (d: Parameters<typeof textTool>[1]) => textTool('dev', d);

// ---------- URLs ----------
export function parseUrl(s: string) {
  const t = s.trim();
  if (!t) fail('Paste a URL');
  try { return new URL(/^[a-z][a-z0-9+.-]*:/i.test(t) ? t : `https://${t}`); } catch { return fail('That doesn’t look like a URL'); }
}
export const TRACKING = /^(utm_[a-z_]+|fbclid|gclid|gclsrc|dclid|gbraid|wbraid|msclkid|mc_cid|mc_eid|yclid|igshid|igsh|twclid|ttclid|li_fat_id|_hsenc|_hsmi|__hssc|__hstc|__hsfp|hsCtaTracking|mkt_tok|oly_anon_id|oly_enc_id|vero_id|_ga|_gl|ref_src|ref_url|s_cid|spm|scm|si|feature|trk|trkCampaign|cmpid|campaign_id|ad_id|adset_id)$/i;
const cleanUrl = (u: URL, utmOnly: boolean) => {
  const removed: string[] = [];
  for (const k of [...u.searchParams.keys()]) if (utmOnly ? /^utm_/i.test(k) : TRACKING.test(k)) { removed.push(k); u.searchParams.delete(k); }
  return { url: u.toString().replace(/\?$/, ''), removed: [...new Set(removed)] };
};

// ---------- HTTP requests ----------
type Req = { method: string; url: string; headers: [string, string][]; body: string; user?: string; form?: [string, string][]; insecure?: boolean; follow?: boolean; compressed?: boolean };
/** Split a shell command into words, honouring quotes, $'…' and line continuations. */
export function shellWords(s: string) {
  const src = s.replace(/\\\r?\n/g, ' ').replace(/\^\r?\n/g, ' ');
  const words: string[] = []; let cur = '', has = false, i = 0;
  while (i < src.length) {
    const c = src[i];
    if (/\s/.test(c)) { if (has) { words.push(cur); cur = ''; has = false; } i++; continue; }
    has = true;
    if (c === "'") { const j = src.indexOf("'", i + 1); if (j < 0) fail('A single quote is never closed'); cur += src.slice(i + 1, j); i = j + 1; continue; }
    if (c === '$' && src[i + 1] === "'") { let j = i + 2; while (j < src.length && src[j] !== "'") { if (src[j] === '\\') { const n = src[j + 1]; cur += n === 'n' ? '\n' : n === 't' ? '\t' : n === 'r' ? '\r' : n; j += 2; } else cur += src[j++]; } i = j + 1; continue; }
    if (c === '"') { let j = i + 1; while (j < src.length && src[j] !== '"') { if (src[j] === '\\' && /["\\$`]/.test(src[j + 1])) { cur += src[j + 1]; j += 2; } else cur += src[j++]; } if (j >= src.length) fail('A double quote is never closed'); i = j + 1; continue; }
    if (c === '\\') { cur += src[i + 1] ?? ''; i += 2; continue; }
    cur += c; i++;
  }
  if (has) words.push(cur);
  return words;
}
export function parseCurl(cmd: string): Req {
  const w = shellWords(cmd.trim());
  if (!w.length || !/(^|\/)curl(\.exe)?$/.test(w[0])) fail('Paste a command that starts with curl');
  const r: Req = { method: '', url: '', headers: [], body: '' };
  const data: string[] = []; let get = false;
  for (let i = 1; i < w.length; i++) {
    const a = w[i]; const next = () => { const v = w[++i]; if (v === undefined) fail(`${a} needs a value`); return v; };
    const long = a.match(/^(--[a-z-]+)=(.*)$/s); const [flag, inline] = long ? [long[1], long[2]] : [a, undefined];
    const val = () => inline ?? next();
    switch (flag) {
      case '-X': case '--request': r.method = val().toUpperCase(); break;
      case '-H': case '--header': { const hv = val(); const k = hv.indexOf(':'); if (k > 0) r.headers.push([hv.slice(0, k).trim(), hv.slice(k + 1).trim()]); break; }
      case '-d': case '--data': case '--data-ascii': case '--data-binary': case '--data-raw': data.push(val()); break;
      case '--data-urlencode': { const v = val(); const k = v.indexOf('='); data.push(k > 0 ? `${v.slice(0, k)}=${encodeURIComponent(v.slice(k + 1))}` : encodeURIComponent(v)); break; }
      case '--json': data.push(val()); r.headers.push(['Content-Type', 'application/json'], ['Accept', 'application/json']); break;
      case '-F': case '--form': { const v = val(); const k = v.indexOf('='); (r.form ??= []).push([v.slice(0, k), v.slice(k + 1)]); break; }
      case '-u': case '--user': r.user = val(); break;
      case '-A': case '--user-agent': r.headers.push(['User-Agent', val()]); break;
      case '-e': case '--referer': r.headers.push(['Referer', val()]); break;
      case '-b': case '--cookie': r.headers.push(['Cookie', val()]); break;
      case '-G': case '--get': get = true; break;
      case '-I': case '--head': r.method = 'HEAD'; break;
      case '-k': case '--insecure': r.insecure = true; break;
      case '-L': case '--location': r.follow = true; break;
      case '--compressed': r.compressed = true; break;
      case '--url': r.url = val(); break;
      case '-o': case '--output': case '-m': case '--max-time': case '--connect-timeout': case '-w': case '--write-out': case '--retry': case '-x': case '--proxy': case '--cacert': case '--cert': case '--key': val(); break;
      default:
        if (/^-[a-zA-Z]+$/.test(a) || /^--/.test(a)) break; // other boolean flags: -s, -v, --silent…
        if (!r.url) r.url = a;
    }
  }
  if (!r.url) fail('No URL found in that curl command');
  if (get && data.length) { r.url += (r.url.includes('?') ? '&' : '?') + data.join('&'); data.length = 0; }
  r.body = data.join('&');
  r.method ||= r.body || r.form ? 'POST' : 'GET';
  if (r.body && !r.headers.some(([k]) => /^content-type$/i.test(k)) && !/^\s*[[{]/.test(r.body)) r.headers.push(['Content-Type', 'application/x-www-form-urlencoded']);
  return r;
}
const q1 = (s: string) => `'${s.replace(/'/g, `'\\''`)}'`;
/**
 * A JSON value written as source code. JSON.stringify alone leaves <, >, U+2028
 * and U+2029 as they are, so a value like "</script>" could end a <script> block
 * if the generated code is pasted into a page. Escaping them keeps the literal
 * valid in JavaScript, Python and Go, and inert inside HTML.
 */
const jsv = (v: unknown, indent?: number) => (JSON.stringify(v, null, indent) ?? 'null').replace(/[<>\u2028\u2029]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`);
const js = (s: string) => jsv(s);
/** A Python literal for a parsed JSON value (True / False / None, never touching the text inside strings). */
const py = (v: unknown): string => v === null ? 'None' : v === true ? 'True' : v === false ? 'False' : typeof v === 'number' ? jsv(v)
  : typeof v === 'string' ? jsv(v) : Array.isArray(v) ? `[${v.map(py).join(',')}]` : `{${Object.entries(v as object).map(([k, x]) => `${jsv(k)}:${py(x)}`).join(',')}}`;
/** A PHP single-quoted string: nothing inside it is interpolated ("$x" stays text). */
const php = (s: string) => `'${s.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`;
const isJson = (s: string) => { try { JSON.parse(s); return /^\s*[[{]/.test(s); } catch { return false; } };
const authHeader = (r: Req): [string, string][] => (r.user ? [['Authorization', `Basic ${btoa(r.user.includes(':') ? r.user : `${r.user}:`)}`]] : []);
export function codeFor(r: Req, lang: string): string {
  const hs = r.headers;
  switch (lang) {
    case 'curl': {
      // -X is only needed when curl wouldn't pick the method itself (GET, or POST with a body).
      const implied = r.method === 'GET' || (r.method === 'POST' && (r.body || r.form?.length));
      const parts = [`curl ${implied ? '' : `-X ${r.method} `}${q1(r.url)}`];
      for (const [k, v] of hs) parts.push(`-H ${q1(`${k}: ${v}`)}`);
      if (r.user) parts.push(`-u ${q1(r.user)}`);
      for (const [k, v] of r.form ?? []) parts.push(`-F ${q1(`${k}=${v}`)}`);
      if (r.body) parts.push(`--data-raw ${q1(r.body)}`);
      if (r.follow) parts.push('-L'); if (r.compressed) parts.push('--compressed'); if (r.insecure) parts.push('-k');
      return parts.join(' \\\n  ');
    }
    case 'fetch': {
      const all = [...hs, ...authHeader(r)];
      const opt: string[] = [`  method: ${js(r.method)},`];
      if (all.length) opt.push(`  headers: {\n${all.map(([k, v]) => `    ${js(k)}: ${js(v)},`).join('\n')}\n  },`);
      let pre = '';
      if (r.form?.length) { pre = `const form = new FormData();\n${r.form.map(([k, v]) => `form.append(${js(k)}, ${js(v.replace(/^@/, ''))});${v.startsWith('@') ? ' // file: attach a File/Blob here' : ''}`).join('\n')}\n\n`; opt.push('  body: form,'); }
      else if (r.body) opt.push(isJson(r.body) ? `  body: JSON.stringify(${jsv(JSON.parse(r.body), 2).replace(/\n/g, '\n  ')}),` : `  body: ${js(r.body)},`);
      if (r.follow === false) opt.push("  redirect: 'manual',");
      return `${pre}const res = await fetch(${js(r.url)}, {\n${opt.join('\n')}\n});\nif (!res.ok) throw new Error(\`HTTP \${res.status}\`);\nconst data = await res.${/json/i.test(hs.find(([k]) => /^accept$/i.test(k))?.[1] ?? '') || isJson(r.body) ? 'json' : 'text'}();\nconsole.log(data);`;
    }
    case 'axios': {
      const o: string[] = [`  method: ${js(r.method.toLowerCase())},`, `  url: ${js(r.url)},`];
      if (hs.length) o.push(`  headers: {\n${hs.map(([k, v]) => `    ${js(k)}: ${js(v)},`).join('\n')}\n  },`);
      if (r.user) { const [u, ...p] = r.user.split(':'); o.push(`  auth: { username: ${js(u)}, password: ${js(p.join(':'))} },`); }
      if (r.form?.length) o.push(`  data: (() => { const f = new FormData(); ${r.form.map(([k, v]) => `f.append(${js(k)}, ${js(v)});`).join(' ')} return f; })(),`);
      else if (r.body) o.push(isJson(r.body) ? `  data: ${jsv(JSON.parse(r.body), 2).replace(/\n/g, '\n  ')},` : `  data: ${js(r.body)},`);
      if (r.follow === false) o.push('  maxRedirects: 0,');
      return `import axios from 'axios';\n\nconst { data } = await axios({\n${o.join('\n')}\n});\nconsole.log(data);`;
    }
    case 'httpie': {
      const parts = ['http'];
      if (r.form?.length) parts.push('--form');
      else if (r.body && !isJson(r.body)) parts.push('--form');
      if (r.follow) parts.push('--follow'); if (r.insecure) parts.push('--verify=no');
      if (r.user) parts.push(`-a ${q1(r.user)}`);
      parts.push(r.method, q1(r.url));
      for (const [k, v] of hs) if (!/^content-type$/i.test(k) || !isJson(r.body)) parts.push(q1(`${k}:${v}`));
      for (const [k, v] of r.form ?? []) parts.push(v.startsWith('@') ? q1(`${k}@${v.slice(1)}`) : q1(`${k}=${v}`));
      if (r.body) {
        if (isJson(r.body)) { const v = JSON.parse(r.body); if (v && typeof v === 'object' && !Array.isArray(v)) for (const [k, x] of Object.entries(v)) parts.push(typeof x === 'string' ? q1(`${k}=${x}`) : q1(`${k}:=${JSON.stringify(x)}`)); else parts.push(`--raw ${q1(r.body)}`); }
        else for (const kv of r.body.split('&')) { const [k, ...v] = kv.split('='); parts.push(q1(`${decodeURIComponent(k)}=${decodeURIComponent(v.join('='))}`)); }
      }
      return parts.join(' ');
    }
    case 'python': {
      const lines2 = ['import requests', ''];
      if (hs.length) lines2.push(`headers = {\n${hs.map(([k, v]) => `    ${js(k)}: ${js(v)},`).join('\n')}\n}`);
      const args = [js(r.url)]; if (hs.length) args.push('headers=headers');
      if (r.user) { const [u, ...p] = r.user.split(':'); args.push(`auth=(${js(u)}, ${js(p.join(':'))})`); }
      if (r.form?.length) args.push(`files={${r.form.map(([k, v]) => (v.startsWith('@') ? `${js(k)}: open(${js(v.slice(1))}, "rb")` : `${js(k)}: (None, ${js(v)})`)).join(', ')}}`);
      else if (r.body) args.push(isJson(r.body) ? `json=${py(JSON.parse(r.body))}` : `data=${js(r.body)}`);
      if (r.insecure) args.push('verify=False');
      lines2.push(`${hs.length ? '\n' : ''}response = requests.${r.method.toLowerCase()}(${args.join(', ')})`, 'response.raise_for_status()', 'print(response.text)');
      return lines2.join('\n');
    }
    case 'php': return `<?php\n$ch = curl_init(${php(r.url)});\ncurl_setopt($ch, CURLOPT_CUSTOMREQUEST, ${php(r.method)});\ncurl_setopt($ch, CURLOPT_RETURNTRANSFER, true);\n${hs.length ? `curl_setopt($ch, CURLOPT_HTTPHEADER, [\n${hs.map(([k, v]) => `    ${php(`${k}: ${v}`)},`).join('\n')}\n]);\n` : ''}${r.body ? `curl_setopt($ch, CURLOPT_POSTFIELDS, ${php(r.body)});\n` : ''}${r.user ? `curl_setopt($ch, CURLOPT_USERPWD, ${php(r.user)});\n` : ''}$response = curl_exec($ch);\ncurl_close($ch);\necho $response;`;
    case 'go': return `package main\n\nimport (\n\t"fmt"\n\t"io"\n\t"net/http"${r.body ? '\n\t"strings"' : ''}\n)\n\nfunc main() {\n\treq, err := http.NewRequest(${js(r.method)}, ${js(r.url)}, ${r.body ? `strings.NewReader(${js(r.body)})` : 'nil'})\n\tif err != nil {\n\t\tpanic(err)\n\t}\n${hs.map(([k, v]) => `\treq.Header.Set(${js(k)}, ${js(v)})\n`).join('')}${r.user ? `\treq.SetBasicAuth(${r.user.split(':').map((x) => js(x)).concat(r.user.includes(':') ? [] : ['""']).slice(0, 2).join(', ')})\n` : ''}\tres, err := http.DefaultClient.Do(req)\n\tif err != nil {\n\t\tpanic(err)\n\t}\n\tdefer res.Body.Close()\n\tbody, _ := io.ReadAll(res.Body)\n\tfmt.Println(string(body))\n}`;
  }
  return '';
}
const LANGS: [string, string][] = [['fetch', 'JavaScript fetch()'], ['axios', 'Axios'], ['python', 'Python requests'], ['httpie', 'HTTPie'], ['curl', 'cURL'], ['php', 'PHP cURL'], ['go', 'Go net/http']];
const SAMPLE_CURL = `curl -X POST 'https://api.example.com/v1/users?notify=true' \\\n  -H 'Content-Type: application/json' \\\n  -H 'Authorization: Bearer TOKEN' \\\n  -d '{"name":"Jane","roles":["admin"],"active":true}'`;
const reqFields = (lang: string) => [fSel('method', 'Method', ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS'].map((m) => [m, m] as [string, string])), fText('url', 'URL', 'https://api.example.com/v1/items'),
  fArea('headers', 'Headers (Name: value per line)', 'Accept: application/json\nAuthorization: Bearer TOKEN'), fArea('body', 'Body', '', { placeholder: '{"name": "Jane"} or a=1&b=2' }),
  fText('user', 'Basic auth user:password (optional)', ''), fChk('follow', 'Follow redirects', true), fSel('lang', 'Output', LANGS, lang)];
const reqFromForm = (o: Record<string, any>): Req => {
  if (!o.url) fail('Enter a URL');
  const headers = lines(o.headers ?? '').map((l) => l.trim()).filter(Boolean).map((l) => { const k = l.indexOf(':'); if (k < 1) fail(`Header “${l}” needs a colon`); return [l.slice(0, k).trim(), l.slice(k + 1).trim()] as [string, string]; });
  if (o.body && !headers.some(([k]) => /^content-type$/i.test(k))) headers.push(['Content-Type', isJson(o.body) ? 'application/json' : 'application/x-www-form-urlencoded']);
  return { method: o.method, url: o.url, headers, body: o.body ?? '', user: o.user || undefined, follow: o.follow };
};
const genTool = (id: string, name: string, lang: string, desc: string, keywords: string): LiveTool => formTool('dev', { id, name, desc, icon: I.terminal, group: 'HTTP', keywords, fields: reqFields(lang), fn: (o) => out(codeFor(reqFromForm(o), o.lang), { label: LANGS.find((l) => l[0] === o.lang)![1] }) });

// ---------- references ----------
export const HTTP_STATUS: [number, string, string][] = [
  [100, 'Continue', 'Keep sending the request body.'], [101, 'Switching Protocols', 'The server is switching protocols, e.g. to WebSocket.'], [103, 'Early Hints', 'Preload hints sent before the final response.'],
  [200, 'OK', 'The request succeeded.'], [201, 'Created', 'A new resource was created.'], [202, 'Accepted', 'Accepted for processing, not finished yet.'], [203, 'Non-Authoritative Information', 'Returned from a transforming proxy.'], [204, 'No Content', 'Success with no body.'], [205, 'Reset Content', 'Reset the form that sent the request.'], [206, 'Partial Content', 'Part of the resource (Range request).'], [207, 'Multi-Status', 'WebDAV: several status codes.'], [208, 'Already Reported', 'WebDAV: already listed.'], [226, 'IM Used', 'Delta encoding applied.'],
  [300, 'Multiple Choices', 'Several options for the resource.'], [301, 'Moved Permanently', 'The URL has changed for good; update links.'], [302, 'Found', 'Temporarily at another URL.'], [303, 'See Other', 'Fetch the result with GET at another URL.'], [304, 'Not Modified', 'Use your cached copy.'], [307, 'Temporary Redirect', 'Temporarily moved; repeat the same method.'], [308, 'Permanent Redirect', 'Moved for good; repeat the same method.'],
  [400, 'Bad Request', 'The request is malformed.'], [401, 'Unauthorized', 'Authentication is required or failed.'], [402, 'Payment Required', 'Reserved; sometimes used for paywalls.'], [403, 'Forbidden', 'Authenticated but not allowed.'], [404, 'Not Found', 'No resource at this URL.'], [405, 'Method Not Allowed', 'This method isn’t supported here.'], [406, 'Not Acceptable', 'No representation matches the Accept headers.'], [407, 'Proxy Authentication Required', 'Authenticate with the proxy first.'], [408, 'Request Timeout', 'The server gave up waiting for the request.'], [409, 'Conflict', 'Conflicts with the current state (e.g. edit clash).'], [410, 'Gone', 'Deleted for good.'], [411, 'Length Required', 'Content-Length header missing.'], [412, 'Precondition Failed', 'An If-* header condition failed.'], [413, 'Content Too Large', 'The body is too big.'], [414, 'URI Too Long', 'The URL is too long.'], [415, 'Unsupported Media Type', 'The body format isn’t supported.'], [416, 'Range Not Satisfiable', 'The requested range is outside the file.'], [417, 'Expectation Failed', 'The Expect header can’t be met.'], [418, "I'm a teapot", 'An April Fools’ joke (RFC 2324).'], [421, 'Misdirected Request', 'Sent to a server that can’t answer it.'], [422, 'Unprocessable Content', 'Well-formed but invalid (validation errors).'], [423, 'Locked', 'WebDAV: the resource is locked.'], [424, 'Failed Dependency', 'WebDAV: a previous request failed.'], [425, 'Too Early', 'Might be replayed; try later.'], [426, 'Upgrade Required', 'Switch to another protocol.'], [428, 'Precondition Required', 'The request must be conditional.'], [429, 'Too Many Requests', 'Rate limited; slow down (see Retry-After).'], [431, 'Request Header Fields Too Large', 'Headers are too big.'], [451, 'Unavailable For Legal Reasons', 'Blocked for legal reasons.'],
  [500, 'Internal Server Error', 'The server hit an unexpected error.'], [501, 'Not Implemented', 'The server doesn’t support this.'], [502, 'Bad Gateway', 'A gateway got a bad response upstream.'], [503, 'Service Unavailable', 'Overloaded or down for maintenance.'], [504, 'Gateway Timeout', 'A gateway timed out waiting upstream.'], [505, 'HTTP Version Not Supported', 'That HTTP version isn’t supported.'], [506, 'Variant Also Negotiates', 'Content negotiation loop.'], [507, 'Insufficient Storage', 'WebDAV: no space to store it.'], [508, 'Loop Detected', 'WebDAV: infinite loop.'], [510, 'Not Extended', 'More extensions required.'], [511, 'Network Authentication Required', 'Log in to the network (captive portal).'],
];
export const MIME: [string, string, string][] = [
  ['html htm', 'text/html', 'Web page'], ['css', 'text/css', 'Stylesheet'], ['js mjs cjs', 'text/javascript', 'JavaScript'], ['json', 'application/json', 'JSON'], ['jsonld', 'application/ld+json', 'JSON-LD'], ['xml', 'application/xml', 'XML'], ['txt', 'text/plain', 'Plain text'], ['csv', 'text/csv', 'CSV'], ['tsv', 'text/tab-separated-values', 'TSV'], ['md markdown', 'text/markdown', 'Markdown'], ['ics', 'text/calendar', 'Calendar'], ['vcf', 'text/vcard', 'Contact card'], ['yaml yml', 'application/yaml', 'YAML'], ['toml', 'application/toml', 'TOML'], ['wasm', 'application/wasm', 'WebAssembly'],
  ['pdf', 'application/pdf', 'PDF'], ['zip', 'application/zip', 'ZIP archive'], ['gz', 'application/gzip', 'Gzip'], ['tar', 'application/x-tar', 'Tar archive'], ['7z', 'application/x-7z-compressed', '7-Zip'], ['rar', 'application/vnd.rar', 'RAR'], ['bz2', 'application/x-bzip2', 'Bzip2'], ['xz', 'application/x-xz', 'XZ'],
  ['doc', 'application/msword', 'Word 97–2003'], ['docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'Word'], ['xls', 'application/vnd.ms-excel', 'Excel 97–2003'], ['xlsx', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'Excel'], ['ppt', 'application/vnd.ms-powerpoint', 'PowerPoint 97–2003'], ['pptx', 'application/vnd.openxmlformats-officedocument.presentationml.presentation', 'PowerPoint'], ['odt', 'application/vnd.oasis.opendocument.text', 'OpenDocument text'], ['ods', 'application/vnd.oasis.opendocument.spreadsheet', 'OpenDocument sheet'], ['odp', 'application/vnd.oasis.opendocument.presentation', 'OpenDocument slides'], ['rtf', 'application/rtf', 'Rich text'], ['epub', 'application/epub+zip', 'EPUB e-book'],
  ['png', 'image/png', 'PNG image'], ['jpg jpeg', 'image/jpeg', 'JPEG image'], ['gif', 'image/gif', 'GIF'], ['webp', 'image/webp', 'WebP image'], ['avif', 'image/avif', 'AVIF image'], ['svg', 'image/svg+xml', 'SVG'], ['ico', 'image/vnd.microsoft.icon', 'Icon'], ['bmp', 'image/bmp', 'Bitmap'], ['tif tiff', 'image/tiff', 'TIFF'], ['heic', 'image/heic', 'HEIC photo'], ['heif', 'image/heif', 'HEIF image'], ['jxl', 'image/jxl', 'JPEG XL'],
  ['mp3', 'audio/mpeg', 'MP3 audio'], ['wav', 'audio/wav', 'WAV audio'], ['ogg oga', 'audio/ogg', 'Ogg audio'], ['opus', 'audio/opus', 'Opus audio'], ['flac', 'audio/flac', 'FLAC audio'], ['aac', 'audio/aac', 'AAC audio'], ['m4a', 'audio/mp4', 'M4A audio'], ['weba', 'audio/webm', 'WebM audio'], ['mid midi', 'audio/midi', 'MIDI'],
  ['mp4 m4v', 'video/mp4', 'MP4 video'], ['webm', 'video/webm', 'WebM video'], ['ogv', 'video/ogg', 'Ogg video'], ['mov', 'video/quicktime', 'QuickTime'], ['avi', 'video/x-msvideo', 'AVI'], ['mkv', 'video/x-matroska', 'Matroska'], ['3gp', 'video/3gpp', '3GPP video'], ['ts', 'video/mp2t', 'MPEG transport stream'],
  ['woff', 'font/woff', 'Web font'], ['woff2', 'font/woff2', 'Web font 2'], ['ttf', 'font/ttf', 'TrueType font'], ['otf', 'font/otf', 'OpenType font'],
  ['apk', 'application/vnd.android.package-archive', 'Android app'], ['dmg', 'application/x-apple-diskimage', 'macOS disk image'], ['exe', 'application/vnd.microsoft.portable-executable', 'Windows program'], ['deb', 'application/vnd.debian.binary-package', 'Debian package'], ['bin', 'application/octet-stream', 'Binary data'], ['sql', 'application/sql', 'SQL'], ['sh', 'application/x-sh', 'Shell script'], ['py', 'text/x-python', 'Python'], ['ts', 'text/x-typescript', 'TypeScript (source)'],
];
export const HTTP_HEADERS: [string, string, string][] = [
  ['Accept', 'Request', 'Formats the client can handle, e.g. application/json'], ['Accept-Encoding', 'Request', 'Compression the client supports (gzip, br, zstd)'], ['Accept-Language', 'Request', 'Preferred languages'], ['Authorization', 'Request', 'Credentials, e.g. Bearer <token> or Basic <base64>'], ['Cache-Control', 'Both', 'Caching rules: no-store, max-age=3600, private'], ['Connection', 'Both', 'keep-alive or close'], ['Content-Disposition', 'Response', 'attachment; filename="report.pdf" to force a download'], ['Content-Encoding', 'Both', 'Compression applied to the body'], ['Content-Length', 'Both', 'Body size in bytes'], ['Content-Type', 'Both', 'Body format, e.g. application/json; charset=utf-8'], ['Cookie', 'Request', 'Cookies sent to the server'],
  ['Content-Security-Policy', 'Response', 'Which scripts, styles, images and connections a page may use'], ['Cross-Origin-Opener-Policy', 'Response', 'Isolate the window from cross-origin popups'], ['Cross-Origin-Embedder-Policy', 'Response', 'Require CORP/CORS for embedded resources'], ['Cross-Origin-Resource-Policy', 'Response', 'Who may embed this resource'], ['Access-Control-Allow-Origin', 'Response', 'CORS: which origins may read the response'], ['Access-Control-Allow-Methods', 'Response', 'CORS: allowed methods for preflight'], ['Access-Control-Allow-Headers', 'Response', 'CORS: allowed request headers'], ['Access-Control-Allow-Credentials', 'Response', 'CORS: allow cookies/auth'], ['Access-Control-Max-Age', 'Response', 'CORS: cache the preflight for N seconds'], ['Origin', 'Request', 'The origin that started the request'],
  ['ETag', 'Response', 'A version tag for caching'], ['If-None-Match', 'Request', 'Send the ETag back; 304 if unchanged'], ['If-Modified-Since', 'Request', 'Only if changed since this date'], ['Last-Modified', 'Response', 'When the resource last changed'], ['Expires', 'Response', 'Old-style cache expiry date'], ['Age', 'Response', 'Seconds the response sat in a cache'], ['Vary', 'Response', 'Which request headers change the response'],
  ['Host', 'Request', 'The domain being requested'], ['Location', 'Response', 'Where to go (redirects, 201 Created)'], ['Referer', 'Request', 'The page that linked here'], ['Referrer-Policy', 'Response', 'How much referrer to send: strict-origin-when-cross-origin'], ['Retry-After', 'Response', 'Wait this long (429/503)'], ['Range', 'Request', 'Ask for part of a file: bytes=0-1023'], ['Content-Range', 'Response', 'Which part is being sent'], ['Accept-Ranges', 'Response', 'Whether ranges are supported'],
  ['Set-Cookie', 'Response', 'Store a cookie (HttpOnly; Secure; SameSite=Lax)'], ['Strict-Transport-Security', 'Response', 'Always use HTTPS: max-age=63072000; includeSubDomains'], ['X-Content-Type-Options', 'Response', 'nosniff: trust Content-Type'], ['X-Frame-Options', 'Response', 'DENY or SAMEORIGIN to block framing'], ['Permissions-Policy', 'Response', 'Turn browser features off, e.g. camera=()'], ['User-Agent', 'Request', 'The client software'], ['Upgrade', 'Both', 'Switch protocol (websocket)'], ['X-Forwarded-For', 'Request', 'Original client IP behind proxies'], ['X-Request-ID', 'Both', 'Trace a request across services'], ['Server', 'Response', 'The server software'], ['Transfer-Encoding', 'Both', 'chunked bodies'], ['Link', 'Response', 'Preload hints and pagination links'], ['Prefer', 'Request', 'Ask for return=minimal or respond-async'], ['DNT', 'Request', 'Do Not Track (deprecated)'], ['Sec-Fetch-Site', 'Request', 'same-origin, same-site or cross-site'], ['Sec-Fetch-Mode', 'Request', 'navigate, cors, no-cors…'], ['Idempotency-Key', 'Request', 'Make retries of POST safe'],
];
export const GIT_COMMANDS: [string, string, string][] = [
  ['Setup', 'git config --global user.name "Your Name"', 'Set your name for commits'], ['Setup', 'git config --global user.email you@example.com', 'Set your email for commits'], ['Setup', 'git init', 'Start a repository here'], ['Setup', 'git clone <url>', 'Copy a remote repository'],
  ['Everyday', 'git status', 'What changed and what is staged'], ['Everyday', 'git add <file>  ·  git add -p', 'Stage a file, or pick hunks'], ['Everyday', 'git commit -m "message"', 'Record staged changes'], ['Everyday', 'git commit --amend', 'Change the last commit (before pushing)'], ['Everyday', 'git diff  ·  git diff --staged', 'See unstaged / staged changes'], ['Everyday', 'git log --oneline --graph --all', 'Compact history with branches'], ['Everyday', 'git show <commit>', 'See one commit'],
  ['Branches', 'git switch -c <branch>', 'Create and switch to a branch'], ['Branches', 'git switch <branch>', 'Switch branch'], ['Branches', 'git branch -d <branch>', 'Delete a merged branch'], ['Branches', 'git merge <branch>', 'Merge a branch into the current one'], ['Branches', 'git rebase <branch>', 'Replay your commits on top of another branch'], ['Branches', 'git cherry-pick <commit>', 'Copy one commit onto this branch'],
  ['Remote', 'git remote -v', 'List remotes'], ['Remote', 'git fetch', 'Download remote changes without merging'], ['Remote', 'git pull --rebase', 'Fetch and rebase your work on top'], ['Remote', 'git push -u origin <branch>', 'Push a new branch and track it'], ['Remote', 'git push --force-with-lease', 'Force-push safely (refuses if someone else pushed)'],
  ['Undo', 'git restore <file>', 'Throw away unstaged changes to a file'], ['Undo', 'git restore --staged <file>', 'Unstage a file'], ['Undo', 'git reset --soft HEAD~1', 'Undo the last commit, keep changes staged'], ['Undo', 'git reset --hard HEAD', 'Discard all local changes (careful)'], ['Undo', 'git revert <commit>', 'Make a new commit that undoes one'], ['Undo', 'git reflog', 'Find lost commits'], ['Undo', 'git clean -fd', 'Delete untracked files (careful)'],
  ['Stash', 'git stash push -m "wip"', 'Shelve changes'], ['Stash', 'git stash list', 'List stashes'], ['Stash', 'git stash pop', 'Re-apply and drop the latest stash'],
  ['Inspect', 'git blame <file>', 'Who last changed each line'], ['Inspect', 'git log -S "text"', 'Commits that added or removed text'], ['Inspect', 'git bisect start / good / bad', 'Binary-search for the commit that broke something'], ['Inspect', 'git shortlog -sn', 'Commits per author'],
  ['Tags', 'git tag v1.2.0  ·  git push --tags', 'Tag a release and push tags'], ['Tags', 'git tag -a v1.2.0 -m "Release"', 'Annotated tag'],
  ['Advanced', 'git worktree add ../dir <branch>', 'Check out another branch in a second folder'], ['Advanced', 'git submodule update --init --recursive', 'Fetch submodules'], ['Advanced', 'git rebase -i HEAD~5', 'Squash, reorder or edit the last 5 commits'], ['Advanced', 'git sparse-checkout set <dir>', 'Only check out part of a big repo'],
];
const CTRL = ['NUL', 'SOH', 'STX', 'ETX', 'EOT', 'ENQ', 'ACK', 'BEL', 'BS', 'TAB', 'LF', 'VT', 'FF', 'CR', 'SO', 'SI', 'DLE', 'DC1', 'DC2', 'DC3', 'DC4', 'NAK', 'SYN', 'ETB', 'CAN', 'EM', 'SUB', 'ESC', 'FS', 'GS', 'RS', 'US'];

export const GITIGNORE: Record<string, string> = {
  Node: 'node_modules/\nnpm-debug.log*\nyarn-debug.log*\nyarn-error.log*\npnpm-debug.log*\n.npm/\n.pnpm-store/\ndist/\nbuild/\ncoverage/\n.cache/\n.parcel-cache/\n.next/\n.nuxt/\n.vite/\n*.tsbuildinfo',
  Python: '__pycache__/\n*.py[cod]\n*.egg-info/\n.eggs/\nbuild/\ndist/\n.venv/\nvenv/\nenv/\n.pytest_cache/\n.mypy_cache/\n.ruff_cache/\n.coverage\nhtmlcov/\n.ipynb_checkpoints/\n*.so',
  Java: '*.class\n*.jar\n*.war\n*.ear\n*.log\ntarget/\nbuild/\n.gradle/\nout/\nhs_err_pid*',
  Go: '*.exe\n*.exe~\n*.dll\n*.so\n*.dylib\n*.test\n*.out\nvendor/\ngo.work',
  Rust: 'target/\n**/*.rs.bk\n*.pdb',
  'C / C++': '*.o\n*.obj\n*.a\n*.lib\n*.so\n*.dll\n*.exe\n*.out\nbuild/\ncmake-build-*/\nCMakeFiles/\nCMakeCache.txt',
  '.NET': 'bin/\nobj/\n*.user\n*.suo\n.vs/\n*.nupkg\nTestResults/',
  Ruby: '*.gem\n.bundle/\nvendor/bundle/\nlog/\ntmp/\ncoverage/\n.byebug_history',
  PHP: 'vendor/\ncomposer.phar\n.phpunit.result.cache\nstorage/*.key\n/public/hot\n/public/storage',
  Android: '*.apk\n*.aab\n*.ap_\n.gradle/\nbuild/\nlocal.properties\ncaptures/\n.externalNativeBuild/\n.cxx/\n*.keystore\n!debug.keystore',
  'iOS / Xcode': 'build/\nDerivedData/\n*.xcuserstate\nxcuserdata/\n*.ipa\n*.dSYM.zip\n*.dSYM\nPods/\nCarthage/Build/\n.swiftpm/\n.build/',
  Flutter: '.dart_tool/\n.flutter-plugins\n.flutter-plugins-dependencies\n.packages\nbuild/\n.pub-cache/\n.pub/',
  Unity: '[Ll]ibrary/\n[Tt]emp/\n[Oo]bj/\n[Bb]uild/\n[Bb]uilds/\n[Ll]ogs/\n[Uu]ser[Ss]ettings/\n*.csproj\n*.sln\n*.pidb\n*.apk',
  Terraform: '.terraform/\n*.tfstate\n*.tfstate.*\ncrash.log\n*.tfvars\n.terraform.lock.hcl',
  'Env & secrets': '.env\n.env.*\n!.env.example\n*.pem\n*.key\nsecrets.json\ncredentials.json',
  macOS: '.DS_Store\n.AppleDouble\n.LSOverride\n._*\n.Spotlight-V100\n.Trashes',
  Windows: 'Thumbs.db\nehthumbs.db\nDesktop.ini\n$RECYCLE.BIN/\n*.lnk',
  Linux: '*~\n.fuse_hidden*\n.directory\n.Trash-*\n.nfs*',
  'VS Code': '.vscode/*\n!.vscode/settings.json\n!.vscode/tasks.json\n!.vscode/launch.json\n!.vscode/extensions.json\n*.code-workspace',
  JetBrains: '.idea/\n*.iml\n*.iws\n*.ipr\nout/',
  Vim: '[._]*.s[a-v][a-z]\n[._]*.sw[a-p]\nSession.vim\ntags',
  Logs: 'logs/\n*.log\n*.log.*',
};

// ---------- semver ----------
type SemVer = { major: number; minor: number; patch: number; pre: string[]; build: string[] };
export function parseSemver(s: string): SemVer {
  const m = s.trim().replace(/^[=v]+/i, '').match(/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-((?:0|[1-9]\d*|\d*[a-zA-Z-][0-9a-zA-Z-]*)(?:\.(?:0|[1-9]\d*|\d*[a-zA-Z-][0-9a-zA-Z-]*))*))?(?:\+([0-9a-zA-Z-]+(?:\.[0-9a-zA-Z-]+)*))?$/);
  if (!m) fail(`“${s.trim()}” isn’t a valid semantic version (like 1.4.2 or 2.0.0-beta.1)`);
  return { major: +m![1], minor: +m![2], patch: +m![3], pre: m![4] ? m![4].split('.') : [], build: m![5] ? m![5].split('.') : [] };
}
export const semverStr = (v: SemVer) => `${v.major}.${v.minor}.${v.patch}${v.pre.length ? `-${v.pre.join('.')}` : ''}${v.build.length ? `+${v.build.join('.')}` : ''}`;
export function semverCmp(a: SemVer, b: SemVer) {
  for (const k of ['major', 'minor', 'patch'] as const) if (a[k] !== b[k]) return a[k] < b[k] ? -1 : 1;
  if (!a.pre.length || !b.pre.length) return a.pre.length === b.pre.length ? 0 : a.pre.length ? -1 : 1;
  for (let i = 0; i < Math.max(a.pre.length, b.pre.length); i++) {
    const x = a.pre[i], y = b.pre[i];
    if (x === undefined) return -1; if (y === undefined) return 1;
    const nx = /^\d+$/.test(x), ny = /^\d+$/.test(y);
    if (nx && ny && +x !== +y) return +x < +y ? -1 : 1;
    if (nx !== ny) return nx ? -1 : 1;
    if (x !== y) return x < y ? -1 : 1;
  }
  return 0;
}
function bump(v: SemVer, kind: string, id = 'beta'): SemVer {
  const r = { ...v, pre: [...v.pre], build: [] as string[] };
  switch (kind) {
    case 'major': if (!(r.pre.length && r.minor === 0 && r.patch === 0)) r.major++; r.minor = 0; r.patch = 0; r.pre = []; break;
    case 'minor': if (!(r.pre.length && r.patch === 0)) r.minor++; r.patch = 0; r.pre = []; break;
    case 'patch': if (!r.pre.length) r.patch++; r.pre = []; break;
    case 'premajor': r.major++; r.minor = 0; r.patch = 0; r.pre = [id, '0']; break;
    case 'preminor': r.minor++; r.patch = 0; r.pre = [id, '0']; break;
    case 'prepatch': r.patch++; r.pre = [id, '0']; break;
    case 'prerelease': if (!r.pre.length) { r.patch++; r.pre = [id, '0']; } else if (r.pre[0] !== id) r.pre = [id, '0']; else { const last = r.pre.length - 1; if (/^\d+$/.test(r.pre[last])) r.pre[last] = String(+r.pre[last] + 1); else r.pre.push('0'); } break;
  }
  return r;
}
/** Does a version satisfy a range like ^1.2.0, ~1.2, >=1 <2, 1.x, 1.2.3 - 2.0.0, || alternatives? */
export function satisfies(v: SemVer, range: string): boolean {
  return range.split('||').some((alt) => {
    let r = alt.trim();
    const hy = r.match(/^(\S+)\s+-\s+(\S+)$/); if (hy) r = `>=${hy[1]} <=${hy[2]}`;
    const comps = r.split(/\s+/).filter(Boolean);
    if (!comps.length) return true;
    return comps.every((c) => {
      const m = c.match(/^(\^|~|>=|<=|>|<|=)?v?(\d+|[xX*])(?:\.(\d+|[xX*]))?(?:\.(\d+|[xX*]))?(?:-([\w.-]+))?$/);
      if (!m) fail(`Can’t read the range part “${c}”`);
      const [, op = '', M, mi, pa, pre] = m!;
      const wild = (x?: string) => x === undefined || /^[xX*]$/.test(x);
      if (wild(M)) return true;
      const base: SemVer = { major: +M, minor: wild(mi) ? 0 : +mi!, patch: wild(pa) ? 0 : +pa!, pre: pre ? pre.split('.') : [], build: [] };
      if (v.pre.length && !(base.pre.length && v.major === base.major && v.minor === base.minor && v.patch === base.patch)) return false;
      const ge = semverCmp(v, base) >= 0;
      const upper = (u: SemVer) => semverCmp(v, u) < 0;
      const sv = (major: number, minor: number, patch: number): SemVer => ({ major, minor, patch, pre: [], build: [] });
      if (op === '^') return ge && upper(base.major > 0 || wild(mi) ? sv(base.major + 1, 0, 0) : base.minor > 0 || wild(pa) ? sv(0, base.minor + 1, 0) : sv(0, 0, base.patch + 1));
      if (op === '~') return ge && upper(wild(mi) ? sv(base.major + 1, 0, 0) : sv(base.major, base.minor + 1, 0));
      if (op === '>') return semverCmp(v, base) > 0; if (op === '>=') return ge; if (op === '<') return semverCmp(v, base) < 0; if (op === '<=') return semverCmp(v, base) <= 0;
      if (wild(mi)) return v.major === base.major; if (wild(pa)) return v.major === base.major && v.minor === base.minor;
      return semverCmp(v, base) === 0;
    });
  });
}

// ---------- cron ----------
const CRON_NAMES: Record<string, string> = { '@yearly': '0 0 1 1 *', '@annually': '0 0 1 1 *', '@monthly': '0 0 1 * *', '@weekly': '0 0 * * 0', '@daily': '0 0 * * *', '@midnight': '0 0 * * *', '@hourly': '0 * * * *' };
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const DOWS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const DOW_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
type CronField = { set: Set<number>; star: boolean; raw: string };
function cronField(raw: string, min: number, max: number, names?: string[]): CronField {
  const set = new Set<number>();
  const val = (x: string) => { const n = names ? names.indexOf(x.toLowerCase()) : -1; const v = n >= 0 ? n + (min === 1 ? 1 : 0) : Number(x); if (!Number.isInteger(v)) fail(`“${x}” isn’t a valid value in “${raw}”`); return v; };
  for (const part of raw.split(',')) {
    const [rng0, stepS] = part.split('/'); const step = stepS === undefined ? 1 : Number(stepS);
    if (!Number.isInteger(step) || step < 1) fail(`Bad step in “${part}”`);
    let a: number, b: number;
    if (rng0 === '*' || rng0 === '?') { a = min; b = max; } else if (rng0.includes('-')) { const [x, y] = rng0.split('-'); a = val(x); b = val(y); } else { a = val(rng0); b = stepS === undefined ? a : max; }
    if (max === 7) { if (a === 7) a = 0; if (b === 7 && a !== 0) b = 6; }
    if (a < min || b > max || a > b) fail(`“${part}” is outside ${min}–${max}`);
    for (let v = a; v <= b; v += step) set.add(max === 7 && v === 7 ? 0 : v);
  }
  return { set, star: raw === '*' || raw === '?', raw };
}
export function parseCron(expr: string) {
  const e = CRON_NAMES[expr.trim().toLowerCase()] ?? expr.trim();
  const p = e.split(/\s+/);
  if (p.length < 5 || p.length > 6) fail('A cron expression has 5 fields (minute hour day month weekday), or 6 with seconds first');
  const sec = p.length === 6 ? cronField(p.shift()!, 0, 59) : null;
  const [mi, ho, dom, mo, dow] = p;
  return { sec, min: cronField(mi, 0, 59), hour: cronField(ho, 0, 23), dom: cronField(dom, 1, 31), mon: cronField(mo, 1, 12, MONTHS), dow: cronField(dow, 0, 7, DOWS) };
}
export function cronNext(c: ReturnType<typeof parseCron>, from: Date, count: number, utc: boolean) {
  const res: Date[] = []; const d = new Date(from); d.setSeconds(0, 0); d.setTime(d.getTime() + 60000);
  const g = (k: 'Month' | 'Date' | 'Day' | 'Hours' | 'Minutes' | 'FullYear') => (utc ? (d as any)[`getUTC${k}`]() : (d as any)[`get${k}`]());
  for (let guard = 0; res.length < count && guard < 600000; guard++) {
    if (!c.mon.set.has(g('Month') + 1)) { utc ? d.setUTCMonth(d.getUTCMonth() + 1, 1) : d.setMonth(d.getMonth() + 1, 1); utc ? d.setUTCHours(0, 0) : d.setHours(0, 0); continue; }
    const domOk = c.dom.set.has(g('Date')), dowOk = c.dow.set.has(g('Day'));
    const dayOk = c.dom.star || c.dow.star ? domOk && dowOk : domOk || dowOk;
    if (!dayOk) { utc ? d.setUTCDate(d.getUTCDate() + 1) : d.setDate(d.getDate() + 1); utc ? d.setUTCHours(0, 0) : d.setHours(0, 0); continue; }
    if (!c.hour.set.has(g('Hours'))) { utc ? d.setUTCHours(d.getUTCHours() + 1, 0) : d.setHours(d.getHours() + 1, 0); continue; }
    if (!c.min.set.has(g('Minutes'))) { d.setTime(d.getTime() + 60000); continue; }
    res.push(new Date(d)); d.setTime(d.getTime() + 60000);
  }
  return res;
}
const listWords = (xs: string[]) => (xs.length <= 1 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`);
export function describeCron(c: ReturnType<typeof parseCron>) {
  const pad = (n: number) => String(n).padStart(2, '0');
  const vals = (f: CronField) => [...f.set].sort((a, b) => a - b);
  const stepOf = (f: CronField) => f.raw.match(/^\*\/(\d+)$/)?.[1];
  let time: string;
  const mins = vals(c.min), hrs = vals(c.hour);
  if (c.min.star && c.hour.star) time = 'every minute';
  else if (stepOf(c.min) && c.hour.star) time = `every ${stepOf(c.min)} minutes`;
  else if (stepOf(c.min) && /^\d+-\d+$/.test(c.hour.raw)) time = `every ${stepOf(c.min)} minutes from ${pad(hrs[0])}:00 to ${pad(hrs[hrs.length - 1])}:59`;
  else if (mins.length === 1 && /^\d+-\d+$/.test(c.hour.raw)) time = `at minute ${mins[0]} past every hour from ${pad(hrs[0])}:00 to ${pad(hrs[hrs.length - 1])}:00`;
  else if (c.hour.star) time = `at minute ${listWords(mins.map(String))} of every hour`;
  else if (stepOf(c.hour) && mins.length === 1) time = `at minute ${mins[0]} past every ${stepOf(c.hour)} hours`;
  else if (mins.length * hrs.length <= 6) time = `at ${listWords(hrs.flatMap((hh) => mins.map((m) => `${pad(hh)}:${pad(m)}`)))}`;
  else time = `at minute ${listWords(mins.map(String))} past hour ${listWords(hrs.map(String))}`;
  if (c.sec && !(c.sec.set.size === 1 && c.sec.set.has(0))) time = `${c.sec.star ? 'every second' : `at second ${listWords(vals(c.sec).map(String))}`}, ${time}`;
  const parts = [time[0].toUpperCase() + time.slice(1)];
  if (!c.dom.star) parts.push(`on day ${listWords(vals(c.dom).map(String))} of the month`);
  if (!c.dow.star) { const d = vals(c.dow); parts.push(`${c.dom.star ? 'on' : 'or on'} ${d.join(',') === '1,2,3,4,5' ? 'weekdays' : d.join(',') === '0,6' ? 'weekends' : listWords(d.map((x) => DOW_NAMES[x]))}`); }
  if (!c.mon.star) parts.push(`in ${listWords(vals(c.mon).map((m) => MONTH_NAMES[m - 1]))}`);
  return parts.join(' ');
}

const ghParse = (s: string) => {
  const t = s.trim();
  const ssh = t.match(/^(?:ssh:\/\/)?git@([^:/]+)[:/]([^/]+)\/([^/#?]+?)(?:\.git)?\/?$/);
  if (ssh) return { host: ssh[1], owner: ssh[2], repo: ssh[3], kind: 'SSH clone URL' as string, extra: [] as [string, string][] };
  const u = parseUrl(t);
  const [owner, repo, kind, ref, ...rest] = u.pathname.split('/').filter(Boolean);
  if (!owner) fail('No owner found in that URL');
  const r = { host: u.host.replace(/^raw\.githubusercontent\.com$/, 'github.com'), owner, repo: (repo ?? '').replace(/\.git$/, ''), kind: 'Repository', extra: [] as [string, string][] };
  if (u.host === 'raw.githubusercontent.com') { r.kind = 'Raw file'; r.extra.push(['Ref', kind ?? ''], ['Path', [ref, ...rest].join('/')]); }
  else if (!repo) r.kind = 'User or organization';
  else if (kind === 'blob' || kind === 'tree') { r.kind = kind === 'blob' ? 'File' : 'Folder'; r.extra.push(['Ref', ref ?? ''], ['Path', rest.join('/')]); const line = u.hash.match(/^#L(\d+)(?:-L(\d+))?/); if (line) r.extra.push(['Lines', line[2] ? `${line[1]}–${line[2]}` : line[1]]); }
  else if (kind === 'pull' || kind === 'issues') { r.kind = kind === 'pull' ? 'Pull request' : 'Issue'; r.extra.push(['Number', ref ?? '']); }
  else if (kind === 'commit') { r.kind = 'Commit'; r.extra.push(['SHA', ref ?? '']); }
  else if (kind === 'releases' && ref === 'tag') { r.kind = 'Release'; r.extra.push(['Tag', rest[0] ?? '']); }
  else if (kind === 'compare') { r.kind = 'Comparison'; r.extra.push(['Range', [ref, ...rest].join('/')]); }
  else if (kind === 'actions') r.kind = 'Actions';
  else if (kind === 'wiki') r.kind = 'Wiki';
  return r;
};

export const DEV_WEB: LiveTool[] = [
  T({ id: 'url-parser', name: 'URL Parser', desc: 'Break a URL into protocol, host, port, path, query parameters and hash', icon: I.link, group: 'URLs', keywords: 'url parse query params components',
    sample: 'https://user:pass@shop.example.com:8443/products/view?id=42&tag=a&tag=b&q=red%20shoes#reviews', rows: 3,
    fn: (s) => {
      const u = parseUrl(s);
      const params = [...u.searchParams].map(([k, v]) => [k, v]);
      return [table(['Part', 'Value'], [['Protocol', u.protocol.replace(':', '')], ['Username', u.username || '—'], ['Password', u.password ? '••••' : '—'], ['Host', u.hostname], ['Port', u.port || `(default${u.protocol === 'https:' ? ' 443' : u.protocol === 'http:' ? ' 80' : ''})`], ['Path', decodeURIComponent(u.pathname)], ['Query', u.search || '—'], ['Hash', u.hash || '—'], ['Origin', u.origin]], { label: 'Parts' }),
        params.length ? table(['Parameter', 'Value'], params, { label: `Query parameters (${params.length})`, name: 'params.csv' }) : note('No query parameters')];
    } }),
  T({ id: 'url-cleaner', name: 'URL Cleaner', desc: 'Strip tracking junk (utm_*, fbclid, gclid, igshid…) from links — one per line', icon: I.link, group: 'URLs', keywords: 'clean url tracking parameters remove fbclid gclid privacy',
    sample: 'https://example.com/article?id=7&utm_source=newsletter&utm_medium=email&fbclid=IwAR123\nhttps://shop.example.com/p/9?gclid=abc&color=red&_ga=1.2', fields: [fChk('hash', 'Drop the #fragment too', false)],
    fn: (s, o) => {
      const res = lines(s).map((l) => l.trim()).filter(Boolean).map((l) => { const u = parseUrl(l); if (o.hash) u.hash = ''; return cleanUrl(u, false); });
      const n = res.reduce((a, r) => a + r.removed.length, 0);
      return [out(res.map((r) => r.url).join('\n')), stats([['Links', res.length], ['Trackers removed', n]]), n ? note(`Removed: ${[...new Set(res.flatMap((r) => r.removed))].join(', ')}`) : note('No tracking parameters found', 'ok')];
    } }),
  T({ id: 'utm-cleaner', name: 'UTM Cleaner', desc: 'Remove only utm_source, utm_medium, utm_campaign and other utm_ tags from links', icon: I.link, group: 'URLs', keywords: 'utm remove campaign tags',
    sample: 'https://example.com/pricing?plan=pro&utm_source=twitter&utm_campaign=launch',
    fn: (s) => { const res = lines(s).map((l) => l.trim()).filter(Boolean).map((l) => cleanUrl(parseUrl(l), true)); return [out(res.map((r) => r.url).join('\n')), stats([['UTM tags removed', res.reduce((a, r) => a + r.removed.length, 0)]])]; } }),
  T({ id: 'query-string-parser', name: 'Query String Parser', desc: 'Decode a query string (or full URL) into a table and JSON', icon: I.link, group: 'URLs', keywords: 'query string parse params decode json',
    sample: '?name=Jane%20Doe&tags[]=a&tags[]=b&page=2&empty=&flag', rows: 3,
    fn: (s) => {
      let q = s.trim(); if (/^[a-z]+:\/\//i.test(q)) q = new URL(q).search; q = q.replace(/^[?#]/, '');
      const sp = new URLSearchParams(q); const obj: Record<string, string | string[]> = {};
      for (const [k0, v] of sp) { const k = k0.replace(/\[\]$/, ''); if (k in obj || k0.endsWith('[]')) obj[k] = ([] as string[]).concat(obj[k] ?? [], v); else obj[k] = v; }
      const rows = [...sp].map(([k, v]) => [k, v]);
      return rows.length ? [table(['Key', 'Value'], rows, { name: 'query.csv' }), out(JSON.stringify(obj, null, 2), { label: 'JSON' })] : note('No parameters found');
    } }),
  T({ id: 'query-string-builder', name: 'Query String Builder', desc: 'Build a correctly encoded query string from key=value lines or JSON', icon: I.link, group: 'URLs', keywords: 'query string build encode params',
    sample: 'q=red shoes\nsize=42\ncolor=navy & white\ntags=a\ntags=b', fields: [fText('base', 'Base URL (optional)', 'https://shop.example.com/search'), fChk('sort', 'Sort keys', false)],
    fn: (s, o) => {
      const sp = new URLSearchParams();
      if (/^\s*\{/.test(s)) { const v = JSON.parse(s); for (const [k, x] of Object.entries(v)) for (const y of Array.isArray(x) ? x : [x]) sp.append(k, typeof y === 'object' ? JSON.stringify(y) : String(y)); }
      else for (const l of lines(s)) { const t = l.trim(); if (!t) continue; const k = t.indexOf('='); sp.append(k < 0 ? t : t.slice(0, k).trim(), k < 0 ? '' : t.slice(k + 1).trim()); }
      if (o.sort) sp.sort();
      const qs = sp.toString().replace(/\+/g, '%20');
      return [out(o.base ? `${o.base.replace(/\?.*$/, '')}${qs ? `?${qs}` : ''}` : qs), stats([['Parameters', [...sp].length]])];
    } }),
  formTool('dev', { id: 'utm-link-builder', name: 'UTM Link Builder', desc: 'Add utm_source, utm_medium and utm_campaign tags to a link for campaign tracking', icon: I.link, group: 'URLs', keywords: 'utm campaign link builder google analytics',
    fields: [fText('url', 'Website URL', 'https://example.com/landing'), fText('source', 'Source (utm_source)', 'newsletter'), fText('medium', 'Medium (utm_medium)', 'email'), fText('campaign', 'Campaign (utm_campaign)', 'spring_sale'), fText('term', 'Term (utm_term)', ''), fText('content', 'Content (utm_content)', ''), fText('id', 'Campaign ID (utm_id)', ''), fChk('lower', 'Lowercase values, spaces → _', true)],
    fn: (o) => {
      const u = parseUrl(o.url); const norm = (v: string) => (o.lower ? v.trim().toLowerCase().replace(/\s+/g, '_') : v.trim());
      for (const k of ['source', 'medium', 'campaign', 'term', 'content', 'id']) { u.searchParams.delete(`utm_${k}`); if (o[k]) u.searchParams.set(`utm_${k}`, norm(o[k])); }
      if (!o.source) return [note('utm_source is required by Google Analytics', 'warn'), out(u.toString())];
      return out(u.toString());
    } }),
  T({ id: 'curl-converter', name: 'cURL Converter', desc: 'Turn a curl command into fetch(), Axios, Python requests, HTTPie, PHP or Go code', icon: I.terminal, group: 'HTTP', keywords: 'curl convert fetch python requests axios code',
    sample: SAMPLE_CURL, mono: true, rows: 6, fields: [fSel('lang', 'Convert to', LANGS.filter((l) => l[0] !== 'curl'))],
    fn: (s, o) => { const r = parseCurl(s); return [out(codeFor(r, o.lang), { label: LANGS.find((l) => l[0] === o.lang)![1] }), table(['Part', 'Value'], [['Method', r.method], ['URL', r.url], ...r.headers.map(([k, v]) => [`Header: ${k}`, v]), ...(r.body ? [['Body', r.body]] : [])], { label: 'Request' })]; } }),
  genTool('curl-generator', 'cURL Generator', 'curl', 'Build a curl command from a method, URL, headers and body', 'curl command build generate'),
  genTool('fetch-code-generator', 'fetch() Code Generator', 'fetch', 'Generate JavaScript fetch() code for an HTTP request', 'fetch javascript code request'),
  genTool('axios-code-generator', 'Axios Code Generator', 'axios', 'Generate Axios code for an HTTP request', 'axios javascript code request'),
  genTool('httpie-command-generator', 'HTTPie Command Generator', 'httpie', 'Generate an HTTPie (http) command for a request', 'httpie http cli command'),
  T({ id: 'http-status-codes', name: 'HTTP Status Codes', desc: 'Every HTTP status code with a plain-English meaning. Search by number or word', icon: I.globe, group: 'Reference', keywords: 'http status code 404 500 meaning',
    optional: true, rows: 1, label: 'Search', placeholder: 'e.g. 404, redirect, auth',
    fn: (s) => { const q = s.trim().toLowerCase(); const rows = HTTP_STATUS.filter(([c, n, d]) => !q || String(c).startsWith(q) || `${n} ${d}`.toLowerCase().includes(q) || (q.length === 3 && /^\dxx$/.test(q) && String(c)[0] === q[0])); return rows.length ? table(['Code', 'Name', 'Meaning'], rows, { name: 'http-status.csv' }) : note('No status code matches'); } }),
  T({ id: 'http-headers-reference', name: 'HTTP Headers Reference', desc: 'Common request and response headers, including security and CORS headers', icon: I.globe, group: 'Reference', keywords: 'http headers reference cors security csp',
    optional: true, rows: 1, label: 'Search', placeholder: 'e.g. cache, cors, cookie',
    fn: (s) => { const q = s.trim().toLowerCase(); const rows = HTTP_HEADERS.filter((r) => !q || r.join(' ').toLowerCase().includes(q)); return rows.length ? table(['Header', 'Used in', 'What it does'], rows) : note('No header matches'); } }),
  T({ id: 'mime-type-lookup', name: 'MIME Type Lookup', desc: 'Find the MIME type for a file extension, or the extension for a MIME type', icon: I.fileText, group: 'Reference', keywords: 'mime type content-type extension lookup',
    optional: true, rows: 1, label: 'Extension, file name or MIME type', placeholder: 'e.g. docx, photo.webp, application/json',
    fn: (s) => { const q = s.trim().toLowerCase().replace(/^.*\.(?=[a-z0-9]+$)/, '').replace(/^\./, ''); const rows = MIME.filter(([e, m, d]) => !q || e.split(' ').includes(q) || m.includes(q) || d.toLowerCase().includes(q)); return rows.length ? table(['Extensions', 'MIME type', 'Kind'], rows.map(([e, m, d]) => [e.split(' ').map((x) => `.${x}`).join(' '), m, d])) : note('Not in the list — application/octet-stream is the safe fallback for unknown binary files'); } }),
  T({ id: 'git-command-reference', name: 'Git Command Reference', desc: 'The git commands you actually need, grouped and searchable', icon: I.git, group: 'Git', keywords: 'git commands cheat sheet reference',
    optional: true, rows: 1, label: 'Search', placeholder: 'e.g. undo, branch, stash',
    fn: (s) => { const q = s.trim().toLowerCase(); const rows = GIT_COMMANDS.filter((r) => !q || r.join(' ').toLowerCase().includes(q)); return rows.length ? table(['Topic', 'Command', 'What it does'], rows) : note('No command matches'); } }),
  T({ id: 'ascii-table', name: 'ASCII Table', desc: 'All 128 ASCII codes in decimal, hex, octal and binary, with control names', icon: I.table, group: 'Reference', keywords: 'ascii table codes chart',
    optional: true, rows: 1, label: 'Search', placeholder: 'A character, a code, or a name like ESC',
    fn: (s) => {
      const q = s.trim();
      const rows = Array.from({ length: 128 }, (_, i) => [i, i.toString(16).toUpperCase().padStart(2, '0'), i.toString(8).padStart(3, '0'), i.toString(2).padStart(8, '0'), i < 32 ? CTRL[i] : i === 127 ? 'DEL' : i === 32 ? 'Space' : String.fromCharCode(i), i < 32 || i === 127 ? '' : `&#${i};`]);
      const f = !q ? rows : rows.filter((r) => String(r[0]) === q || String(r[1]).toLowerCase() === q.toLowerCase().replace(/^0x/, '') || r[4] === q || String(r[4]).toLowerCase() === q.toLowerCase());
      return f.length ? table(['Dec', 'Hex', 'Oct', 'Binary', 'Char', 'HTML'], f, { name: 'ascii.csv' }) : note('Not an ASCII character');
    } }),
  formTool('dev', { id: 'gitignore-generator', name: 'Gitignore Generator', desc: 'Combine .gitignore rules for your languages, tools and OS', icon: I.git, group: 'Git', keywords: 'gitignore generator node python templates',
    fields: Object.keys(GITIGNORE).map((k) => fChk(`t_${k.replace(/[^a-z0-9]/gi, '')}`, k, ['Node', 'Env & secrets', 'macOS', 'Windows', 'VS Code'].includes(k))),
    fn: (o) => { const pick = Object.keys(GITIGNORE).filter((k) => o[`t_${k.replace(/[^a-z0-9]/gi, '')}`]); if (!pick.length) return note('Tick at least one template'); return out(pick.map((k) => `# ---- ${k} ----\n${GITIGNORE[k]}`).join('\n\n') + '\n', { name: '.gitignore', mime: 'text/plain' }); } }),
  formTool('dev', { id: 'conventional-commit-builder', name: 'Conventional Commit Builder', desc: 'Write commit messages in the Conventional Commits format (feat:, fix:, BREAKING CHANGE…)', icon: I.git, group: 'Git', keywords: 'conventional commits message feat fix semantic',
    fields: [fSel('type', 'Type', [['feat', 'feat — new feature'], ['fix', 'fix — bug fix'], ['docs', 'docs'], ['style', 'style'], ['refactor', 'refactor'], ['perf', 'perf'], ['test', 'test'], ['build', 'build'], ['ci', 'ci'], ['chore', 'chore'], ['revert', 'revert']]), fText('scope', 'Scope (optional)', 'parser'), fText('subject', 'Short description', 'support quoted fields'),
      fArea('body', 'Body (optional)', ''), fChk('breaking', 'Breaking change', false), fArea('breakingText', 'What breaks', '', { help: 'Shown as BREAKING CHANGE: in the footer' }), fText('issues', 'Closes issues (e.g. 12, 31)', '')],
    fn: (o) => {
      const subj = String(o.subject).trim().replace(/\.$/, ''); if (!subj) return note('Write a short description');
      const head = `${o.type}${o.scope ? `(${o.scope.trim()})` : ''}${o.breaking ? '!' : ''}: ${subj[0].toLowerCase()}${subj.slice(1)}`;
      const foot = [o.breaking && o.breakingText ? `BREAKING CHANGE: ${o.breakingText.trim()}` : '', ...String(o.issues).split(/[\s,]+/).filter(Boolean).map((n) => `Closes #${n.replace(/^#/, '')}`)].filter(Boolean);
      const msg = [head, o.body?.trim(), foot.join('\n')].filter(Boolean).join('\n\n');
      return [out(msg), head.length > 72 ? note(`The first line is ${head.length} characters; aim for 72 or fewer`, 'warn') : note(`First line: ${head.length}/72 characters`, 'ok')];
    } }),
  formTool('dev', { id: 'git-branch-name-generator', name: 'Git Branch Name Generator', desc: 'Turn a ticket title into a clean branch name like feature/ABC-123-add-login', icon: I.git, group: 'Git', keywords: 'git branch name slug generator',
    fields: [fSel('type', 'Prefix', [['feature', 'feature/'], ['fix', 'fix/'], ['bugfix', 'bugfix/'], ['hotfix', 'hotfix/'], ['chore', 'chore/'], ['docs', 'docs/'], ['release', 'release/'], ['', 'None']]), fText('ticket', 'Ticket (optional)', 'ABC-123'), fText('title', 'Title', 'Add login with magic links!'), fNum('max', 'Max length', 50, { min: 10, max: 200 }), fSel('sep', 'Separator', [['-', 'dash'], ['_', 'underscore']])],
    fn: (o) => {
      const slug = String(o.title).normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/['’]/g, '').replace(/[^a-z0-9]+/g, o.sep).replace(new RegExp(`^\\${o.sep}+|\\${o.sep}+$`, 'g'), '');
      let name = [o.ticket ? String(o.ticket).trim().toUpperCase().replace(/[^A-Z0-9-]+/g, '-') : '', slug].filter(Boolean).join(o.sep);
      const prefix = o.type ? `${o.type}/` : ''; const max = Math.max(10, o.max | 0) - prefix.length;
      if (name.length > max) { name = name.slice(0, max); const k = name.lastIndexOf(o.sep); if (k > max / 2) name = name.slice(0, k); }
      return out(prefix + name);
    } }),
  T({ id: 'semver-parser', name: 'SemVer Parser', desc: 'Check and break down a semantic version, and sort a list of versions', icon: I.git, group: 'Versions', keywords: 'semver version parse validate sort',
    sample: '2.0.0-rc.1+build.5\n1.10.0\n1.2.3\n2.0.0\n1.2.3-alpha', fn: (s) => {
      const vs = lines(s).map((l) => l.trim()).filter(Boolean).map(parseSemver);
      const v = vs[0];
      return [table(['Part', 'Value'], [['Major', v.major], ['Minor', v.minor], ['Patch', v.patch], ['Pre-release', v.pre.join('.') || '—'], ['Build', v.build.join('.') || '—'], ['Stable', v.pre.length || v.major === 0 ? 'No' : 'Yes']], { label: semverStr(v) }),
        vs.length > 1 ? out([...vs].sort(semverCmp).map(semverStr).join('\n'), { label: 'Sorted (lowest first)' }) : note('Valid semantic version', 'ok')];
    } }),
  T({ id: 'semver-calculator', name: 'SemVer Calculator', desc: 'Bump a version (major, minor, patch, pre-release) and test it against ranges like ^1.2.0', icon: I.calculator, group: 'Versions', keywords: 'semver bump range satisfies npm caret tilde',
    sample: '1.4.2', rows: 1, label: 'Version', fields: [fText('pre', 'Pre-release name', 'beta'), fText('range', 'Check against range', '^1.2.0 || >=2.0.0-0 <3')],
    fn: (s, o) => {
      const v = parseSemver(s);
      const rows = ['major', 'minor', 'patch', 'premajor', 'preminor', 'prepatch', 'prerelease'].map((k) => [k, semverStr(bump(v, k, o.pre || 'beta'))]);
      const blocks: Block[] = [table(['Bump', 'Next version'], rows)];
      if (o.range) blocks.unshift(satisfies(v, o.range) ? note(`${semverStr(v)} satisfies ${o.range}`, 'ok') : note(`${semverStr(v)} does not satisfy ${o.range}`, 'warn'));
      return blocks;
    } }),
  T({ id: 'github-url-parser', name: 'GitHub URL Parser', desc: 'Pull owner, repo, branch, path and line numbers out of any GitHub link, plus clone and raw URLs', icon: I.git, group: 'Git', keywords: 'github url parse repo owner clone raw',
    sample: 'https://github.com/octocat/hello-world/blob/main/src/app.js#L10-L20', rows: 2,
    fn: (s) => {
      const r = ghParse(s);
      const rows: [string, string][] = [['Kind', r.kind], ['Host', r.host], ['Owner', r.owner], ...(r.repo ? [['Repository', r.repo] as [string, string]] : []), ...r.extra];
      if (r.repo) rows.push(['Web URL', `https://${r.host}/${r.owner}/${r.repo}`], ['HTTPS clone', `https://${r.host}/${r.owner}/${r.repo}.git`], ['SSH clone', `git@${r.host}:${r.owner}/${r.repo}.git`]);
      const ref = r.extra.find((x) => x[0] === 'Ref')?.[1], path = r.extra.find((x) => x[0] === 'Path')?.[1];
      if (r.kind === 'File' && ref && path) rows.push(['Raw URL', `https://raw.githubusercontent.com/${r.owner}/${r.repo}/${ref}/${path}`]);
      return table(['Part', 'Value'], rows);
    } }),
  T({ id: 'cron-expression-helper', name: 'Cron Expression Helper', desc: 'Explain a cron schedule in plain English and list the next run times', icon: I.clock, group: 'Reference', keywords: 'cron crontab schedule expression next run',
    sample: '*/15 9-17 * * 1-5', rows: 1, mono: true, label: 'Cron expression', fields: [fNum('count', 'Next runs to show', 8, { min: 1, max: 50 }), fSeg('tz', 'Time zone', [['local', 'This device'], ['utc', 'UTC']])],
    fn: (s, o) => {
      const c = parseCron(s);
      const next = cronNext(c, new Date(), Math.max(1, Math.min(50, o.count | 0)), o.tz === 'utc');
      const fmtD = (d: Date) => (o.tz === 'utc' ? d.toISOString().replace('T', ' ').slice(0, 16) + ' UTC' : d.toLocaleString('en-GB', { weekday: 'short', year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }));
      return [out(describeCron(c), { label: 'In words', mono: false }), next.length ? table(['#', 'Next run'], next.map((d, i) => [i + 1, fmtD(d)])) : note('This schedule never runs (e.g. 31 February)', 'warn'),
        table(['Field', 'Value'], [['Minute', c.min.raw], ['Hour', c.hour.raw], ['Day of month', c.dom.raw], ['Month', c.mon.raw], ['Day of week', c.dow.raw]], { label: 'Fields' })];
    } }),
];
