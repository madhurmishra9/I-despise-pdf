// Text tools: each spec feeds real input and checks the exact output.
const eq = (a, b, what = 'value') => { if (a !== b) throw new Error(`${what}: got ${JSON.stringify(a)}, wanted ${JSON.stringify(b)}`); };
const has = (s, part, what = 'output') => { if (!String(s).includes(part)) throw new Error(`${what} lacks ${JSON.stringify(part)}: ${JSON.stringify(String(s).slice(0, 300))}`); };
const lacks = (s, part, what = 'output') => { if (String(s).includes(part)) throw new Error(`${what} still has ${JSON.stringify(part)}`); };

const caseSpec = (input, want) => ({ text: input, check: (r) => { eq(r.text(), want); return r.text(); } });

export default {
  'markdown-editor': { sample: true, check: (r) => {
    has(r.html().html, '<h1 id="project-notes">'); has(r.html().html, '<table'); has(r.html().html, '<blockquote');
    has(r.textBy('HTML'), '<strong>bold</strong>'); has(r.textBy('Markdown'), '# Project notes');
    return 'h1, table, quote rendered'; } },
  'markdown-preview': [
    { text: '# Hi\n\n**b** _i_ ~~s~~\n\n- [x] done', check: (r) => { const x = r.html().html; has(x, '<h1 id="hi">Hi</h1>'); has(x, '<strong>b</strong>'); has(x, '<del>s</del>'); has(x, '☑ done'); } },
    // Untrusted markdown must not smuggle script, handlers or javascript: links into the app.
    { text: '<script>window.__pwned=1</script><img src=x onerror="window.__pwned=1"><a href="javascript:alert(1)">x</a>\n\n[y](javascript:alert(2)) [ok](https://e.com)', check: async (r, { page }) => {
      const x = r.html().html; lacks(x, '<script'); lacks(x, 'onerror'); lacks(x, 'href="javascript'); lacks(x, 'data-href="javascript'); has(x, 'data-href="https://e.com"');
      eq(await page.evaluate(() => window.__pwned), undefined, 'script ran'); return 'sanitized'; } },
  ],
  'markdown-to-html': [
    { text: '## Hello world\n\nA [link](https://e.com).', check: (r) => { eq(r.text().trim(), '<h2 id="hello-world">Hello world</h2>\n<p>A <a href="https://e.com">link</a>.</p>'); } },
    { opts: { full: true, ids: false }, check: (r) => { has(r.text(), '<!doctype html>'); has(r.text(), '<title>Document</title>'); has(r.text(), '<h2>Hello world</h2>'); return 'fragment + full page'; } },
  ],
  'html-to-markdown': { text: '<h1>Title</h1><p>Some <strong>bold</strong> and <em>it</em> <a href="https://e.com">link</a>.</p><ul><li>One</li><li>Two</li></ul><pre><code>x = 1</code></pre><script>bad()</script>',
    check: (r) => { const m = r.text(); has(m, '# Title'); has(m, '**bold**'); has(m, '*it*'); has(m, '[link](https://e.com)'); has(m, '-   One'); has(m, '```\nx = 1\n```'); lacks(m, 'bad()'); return m.split('\n')[0]; } },
  'markdown-toc': [
    { text: '# Doc\n## Intro\n### Deep Dive!\n```\n## not a heading\n```\n## Intro\n#### too deep', check: (r) => eq(r.text(), '- [Intro](#intro)\n  - [Deep Dive!](#deep-dive)\n- [Intro](#intro-1)') },
    { opts: { max: '6', skipH1: false }, check: (r) => { has(r.text(), '- [Doc](#doc)'); has(r.text(), '      - [too deep](#too-deep)'); } },
  ],
  'markdown-link-extractor': { sample: true, check: (r) => {
    eq(r.stat('Links'), '5'); const urls = r.textBy('URLs only').split('\n');
    eq(urls.join(' '), 'https://example.com #project-notes logo.png https://auto.example.org https://ref.example.net', 'urls');
    eq(r.table().rows[2][0], 'Image'); return `${urls.length} links`; } },
  'markdown-formatter': { text: '#Title\n\n\n* one\n+  two\nSome text   \n## Section ##\nmore', check: (r) => eq(r.text(), '# Title\n\n- one\n- two\nSome text\n\n## Section\n\nmore\n') },
  'markdown-diff': { sample: true, check: (r) => { eq(r.stat('Added lines'), '2'); eq(r.stat('Removed lines'), '1'); has(r.node().html, '<ins>- two and a half\n- three\n</ins>'); has(r.textBy('Unified diff'), '+- three'); } },
  'latex-editor': [
    { sample: true, check: (r) => { const n = r.node(); has(n.html, 'class="katex"'); has(n.html, 'katex-display'); has(n.html, '<math'); has(n.text, 'Euler:'); return 'typeset 3 formulas'; } },
    { text: 'Bad: $\\frac{1}{$ ok', check: (r) => { has(r.node().html, 'latex-error'); eq(r.note().kind, 'warn'); } },
  ],

  'word-counter': { text: 'Hello world. This is   a test!\n\nSecond paragraph here.', check: (r) => {
    eq(r.stat('Words'), '9'); eq(r.stat('Sentences'), '3'); eq(r.stat('Paragraphs'), '2'); eq(r.stat('Lines'), '3'); eq(r.stat('Characters'), '54'); eq(r.stat('Reading time'), '2 sec'); return '9 words, 3 sentences'; } },
  'character-counter': { text: 'Héllo 12! 😀', check: (r) => { eq(r.stat('Characters'), '11'); eq(r.stat('Without spaces'), '9'); eq(r.stat('Letters'), '5'); eq(r.stat('Digits'), '2'); eq(r.stat('Emoji'), '1'); eq(r.stat('UTF-8 bytes'), '15'); eq(r.stat('UTF-16 units'), '12'); } },
  'reading-time': [
    { text: Array(476).fill('word').join(' '), check: (r) => { eq(r.stat('Words'), '476'); eq(r.stat('Reading time'), '2 min'); eq(r.stat('Speaking time'), '3 min 10 sec'); } },
    { opts: { wpm: 119 }, check: (r) => eq(r.stat('Reading time'), '4 min') },
  ],
  'text-analyzer': { text: 'The cat sat. The cat ran far away. A dog barked loudly.', check: (r) => {
    eq(r.stat('Words'), '12'); eq(r.stat('Unique words'), '10'); eq(r.stat('Longest word'), 'barked'); eq(r.table().rows[0].join('|'), 'cat|2|16.7%'); return `ease ${r.stat('Reading ease')}`; } },
  'sentence-counter': { text: 'One two three. Four five! Six?', check: (r) => { eq(r.stat('Sentences'), '3'); eq(r.stat('Longest'), '3 words'); eq(r.table().rows[1][2], 'Four five!'); } },
  'paragraph-counter': { text: 'Para one.\n\nPara two has more.\n  \nThird.', check: (r) => { eq(r.stat('Paragraphs'), '3'); eq(r.table().rows[1][1], '4'); } },
  'line-counter': { text: 'a\n\n  \nbbb\nc', check: (r) => { eq(r.stat('Lines'), '5'); eq(r.stat('Non-empty'), '3'); eq(r.stat('Blank'), '2'); eq(r.stat('Longest line'), '3 chars'); } },
  'duplicate-word-finder': { text: 'This is is a test of the the finder. The test is simple.', check: (r) => {
    eq(r.stat('Doubled words'), '2'); eq(r.textBy('Doubled (likely typos)'), 'is is\nthe the'); eq(r.table().rows[0].join(':'), 'test:2'); } },
  'repeated-phrase-finder': [
    { text: 'Offline tools are fast. Offline tools are private. Our offline tools are free.', check: (r) => { eq(r.table().rows[0].join(':'), 'offline tools are:3'); eq(r.table().rows.length, 1); } },
    { opts: { n: 2, min: 3 }, check: (r) => { eq(r.table().rows.map((x) => x[0]).sort().join(','), 'offline tools,tools are'); } },
  ],

  'text-cleaner': [
    { text: '  “Hello”   world!\u200b\n\n\n\n<b>Bold</b>\t\ttabs  \n', check: (r) => eq(r.text(), '"Hello" world!\n\n<b>Bold</b> tabs') },
    { opts: { html: true, empty: true }, check: (r) => eq(r.text(), '"Hello" world!\nBold tabs') },
  ],
  'remove-duplicate-lines': [
    { text: 'b\na\nb\n\n a \nA', check: (r) => { eq(r.text(), 'b\na\nA'); eq(r.stat('Removed'), '3'); } },
    { opts: { ci: true }, check: (r) => eq(r.text(), 'b\na') },
  ],
  'sort-lines': [
    { text: 'item 10\nitem 2\nBanana\napple\n\nitem 1', check: (r) => eq(r.text(), 'apple\nBanana\nitem 1\nitem 2\nitem 10') },
    { opts: { by: 'length', desc: true }, check: (r) => eq(r.text(), 'item 10\nitem 2\nitem 1\nBanana\napple') },
    { opts: { by: 'numeric', desc: false }, text: 'x 3\n-1\n2.5', check: (r) => eq(r.text(), '-1\n2.5\nx 3') },
  ],
  'reverse-lines': [
    { text: 'one two\nthree', check: (r) => eq(r.text(), 'three\none two') },
    { opts: { what: 'chars' }, check: (r) => eq(r.text(), 'eerht\nowt eno') },
    { opts: { what: 'words' }, check: (r) => eq(r.text(), 'two one\nthree') },
  ],
  'remove-empty-lines': [
    { text: 'one\n\n   \ntwo\n\n\n\nthree', check: (r) => eq(r.text(), 'one\ntwo\nthree') },
    { opts: { keepPara: true }, check: (r) => eq(r.text(), 'one\n\ntwo\n\nthree') },
  ],
  'shuffle-lines': { text: 'a\nb\nc\nd\ne\nf\ng\nh', check: async (r, api) => {
    const seen = new Set();
    for (let i = 0; i < 6; i++) { const x = (await api.run()).text(); eq(x.split('\n').sort().join(''), 'abcdefgh', 'same lines'); seen.add(x); }
    if (seen.size < 2) throw new Error('never changed order'); return `${seen.size} different orders in 6 runs`; } },
  'trim-whitespace': [
    { text: '  a  \n\tb\t', check: (r) => eq(r.text(), 'a\nb') },
    { opts: { side: 'start' }, check: (r) => eq(r.text(), 'a  \nb\t') },
    { opts: { side: 'end' }, check: (r) => eq(r.text(), '  a\n\tb') },
  ],
  'remove-extra-spaces': { text: 'Too    many   spaces , here .And  there', check: (r) => eq(r.text(), 'Too many spaces, here. And there') },
  'strip-html-tags': { text: '<h1>Hello</h1><p>This is <b>bold</b> &amp; <i>nice</i>.</p><ul><li>One</li><li>Two</li></ul><script>alert(1)</script><style>p{}</style>', check: (r) => eq(r.text(), 'Hello\n\nThis is bold & nice.\n\n• One\n• Two') },
  'smart-quotes-to-straight': [
    { text: '“Smart” ‘single’ — dash… it’s', check: (r) => eq(r.text(), '"Smart" \'single\' -- dash... it\'s') },
    { opts: { dir: 'smart' }, text: '"Hi" \'yo\' it\'s -- ok...', check: (r) => eq(r.text(), '“Hi” ‘yo’ it’s — ok…') },
  ],
  'whitespace-visualizer': { text: 'a  b\tc\u200b\u00a0\nend ', check: (r) => { eq(r.stat('Spaces'), '3'); eq(r.stat('Tabs'), '1'); eq(r.stat('Zero-width'), '1'); eq(r.stat('Trailing spaces'), '1'); eq(r.text(), 'a··b→   c⟦ZW⟧⍽¶\nend·'); } },
  'line-numbers': [
    { text: 'a\nb\n\nc', check: (r) => eq(r.text(), '1. a\n2. b\n3. \n4. c') },
    { opts: { start: 9, sep: ': ', pad: true, skip: true }, check: (r) => eq(r.text(), ' 9: a\n10: b\n\n11: c') },
    { opts: { mode: 'remove' }, text: '1. a\n 2) b\n10: c', check: (r) => eq(r.text(), 'a\nb\nc') },
  ],
  'find-and-replace': [
    { text: 'The cat. the hat. Theory.', opts: { find: 'the', repl: 'a' }, check: (r) => { eq(r.text(), 'The cat. a hat. Theory.'); eq(r.stat('Replacements'), '1'); } },
    { opts: { ci: true, word: true }, check: (r) => { eq(r.text(), 'a cat. a hat. Theory.'); eq(r.stat('Replacements'), '2'); } },
    { opts: { regex: true, word: false, ci: false, find: '(\\w)at', repl: '$1og' }, check: (r) => eq(r.text(), 'The cog. the hog. Theory.') },
    { opts: { find: '([' }, error: /isn’t valid/ },
  ],

  'extract-urls': { text: 'See https://a.com/x?y=1, and (www.b.org). Also http://c.io/path.\nDup https://a.com/x?y=1', check: (r) => { eq(r.text(), 'https://a.com/x?y=1\nwww.b.org\nhttp://c.io/path'); eq(r.stat('Found'), '3'); } },
  'extract-emails': [
    { text: 'Mail a.b+tag@ex.co.uk or Bob@Example.com; bob@example.com.', check: (r) => eq(r.text(), 'a.b+tag@ex.co.uk\nBob@Example.com') },
    { opts: { unique: false, sort: true }, check: (r) => eq(r.text(), 'a.b+tag@ex.co.uk\nBob@Example.com\nbob@example.com') },
  ],
  'extract-hashtags': { text: '#One and #two_2, not a#b or &#39; or #123 — #Über!', check: (r) => eq(r.text(), '#One\n#two_2\n#Über') },
  'extract-mentions': { text: '@alice and @bob_99. Email me@site.com, hi @carol.d!', check: (r) => eq(r.text(), '@alice\n@bob_99\n@carol.d') },
  'extract-numbers': { text: 'Paid 1,250.50 for 3 items (-2 returned), 12% off, 1e3 total.', check: (r) => eq(r.text(), '1,250.50\n3\n-2\n12%\n1e3') },
  'extract-phone-numbers': { text: 'Call +1 (555) 123-4567 or 020 7946 0958. Not 12345. Order 2024.', check: (r) => eq(r.text(), '+1 (555) 123-4567\n020 7946 0958') },

  'case-converter': [
    { text: 'the lord of the rings', check: (r) => eq(r.text(), 'The Lord of the Rings') },
    { opts: { to: 'snake' }, text: 'userAccountID\nHTTP response code', check: (r) => eq(r.text(), 'user_account_id\nhttp_response_code') },
    { opts: { to: 'sentence' }, text: 'HELLO THERE. i am here', check: (r) => eq(r.text(), 'Hello there. I am here') },
    { opts: { to: 'alternating' }, text: 'abcd', check: (r) => eq(r.text(), 'aBcD') },
    { opts: { to: 'inverse' }, text: 'AbC', check: (r) => eq(r.text(), 'aBc') },
  ],
  'camel-case': caseSpec('hello world-foo_bar\nXMLHttpRequest', 'helloWorldFooBar\nxmlHttpRequest'),
  'pascal-case': caseSpec('hello world', 'HelloWorld'),
  'snake-case': caseSpec('Hello World 2day', 'hello_world_2day'),
  'kebab-case': caseSpec('getUserName', 'get-user-name'),
  'constant-case': caseSpec('max retry count', 'MAX_RETRY_COUNT'),
  'dot-case': caseSpec('Some Value', 'some.value'),
  'path-case': caseSpec('src Components Button', 'src/components/button'),
  'lowercase': caseSpec('MiXeD ÇASE', 'mixed çase'),
  'uppercase': caseSpec('straße', 'STRASSE'),
  'title-case': caseSpec('a tale OF two cities', 'A Tale of Two Cities'),
  'sentence-case': caseSpec('WHAT IS THIS? it is fine.', 'What is this? It is fine.'),
  'slug-generator': [
    { text: 'Crème Brûlée: 10 Tips & Tricks!\n  Hello   World  ', check: (r) => eq(r.text(), 'creme-brulee-10-tips-and-tricks\nhello-world') },
    { opts: { sep: '_', lower: false, max: 12 }, check: (r) => eq(r.text(), 'Creme_Brulee\nHello_World') },
  ],

  'lorem-ipsum': [
    { check: (r) => { const t = r.text(); eq(t.split('\n\n').length, 3, 'paragraphs'); has(t.slice(0, 27), 'Lorem ipsum dolor sit amet'); return `${r.stat('Words')} words`; } },
    { opts: { kind: 'words', count: 7 }, check: (r) => { eq(r.stat('Words'), '7'); has(r.text(), 'Lorem ipsum dolor sit amet'); } },
    { opts: { kind: 'sentences', count: 4, classic: false }, check: (r) => eq(r.text().split(/\.\s*/).filter(Boolean).length, 4, 'sentences') },
    { opts: { kind: 'paragraphs', count: 2, html: true }, check: (r) => { eq(r.text().split('\n').length, 2); has(r.text(), '<p>'); } },
  ],
  'fancy-text-generator': { text: 'Hi 1', check: (r) => {
    const rows = Object.fromEntries(r.table().rows);
    eq(rows.Bold, '𝐇𝐢 𝟏'); eq(rows.Italic, '𝐻𝑖 1'); eq(rows.Cursive, 'ℋ𝒾 1'); eq(rows.Gothic, 'ℌ𝔦 1'); eq(rows['Double-struck'], 'ℍ𝕚 𝟙'); eq(rows.Monospace, '𝙷𝚒 𝟷');
    eq(rows.Bubble, 'Ⓗⓘ ①'); eq(rows['Full width'], 'Ｈｉ　１'); eq(rows['Upside down'], 'Ɩ ᴉH'); eq(rows['Small caps'], 'ʜɪ 1');
    return `${r.table().rows.length} styles`; } },
  'bold-text-generator': caseSpec('Bold 9', '𝐁𝐨𝐥𝐝 𝟗'),
  'italic-text-generator': caseSpec('high', '\u210e\u{1d456}\u{1d454}\u210e'),
  'cursive-text-generator': caseSpec('Hello', 'ℋℯ𝓁𝓁ℴ'),
  'strikethrough-text': caseSpec('ab c', 'a\u0336b\u0336 c\u0336'),
  'upside-down-text': caseSpec('Hello?', '¿ollǝH'),
  'small-caps-text': caseSpec('Small Caps', 'ꜱᴍᴀʟʟ ᴄᴀᴘꜱ'),
  'bubble-text': caseSpec('ab 10', 'ⓐⓑ ①⓪'),
  'fancy-text-to-plain': [
    { text: '𝐇𝐞𝐥𝐥𝐨 𝓦𝓸𝓻𝓵𝓭 ⓣⓔⓧⓣ ＷＩＤＥ ꜱᴍᴀʟʟ 🅰🅱 s\u0336t\u0336', check: (r) => eq(r.text(), 'Hello World text WIDE small AB st') },
    { text: '¿ollǝH', check: (r) => eq(r.text(), 'Hello?') },
  ],

  'text-diff': [
    { text: 'The quick brown fox', text2: 'The quick red fox!', check: (r) => { has(r.node().html, '<del>brown</del><ins>red</ins>'); has(r.node().html, '<ins>!</ins>'); eq(r.stat('Added characters'), '4'); } },
    { opts: { mode: 'lines' }, text: 'a\nb\nc', text2: 'a\nB\nc\nd', check: (r) => { eq(r.stat('Added lines'), '2'); eq(r.stat('Removed lines'), '1'); has(r.textBy('Unified diff'), '-b\n+B'); } },
    { opts: { mode: 'chars' }, text: 'kitten', text2: 'sitting', check: (r) => { eq(r.stat('Added characters'), '3'); eq(r.stat('Removed characters'), '2'); } },
    { text: 'same', text2: 'same', check: (r) => { eq(r.note().kind, 'ok'); } },
  ],
};
