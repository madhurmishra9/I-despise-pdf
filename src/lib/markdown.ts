import type { Block, Family, Run, Style } from './layout';

/** Inline Markdown (bold, italic, code, links, images) to styled runs. */
export function inline(src: string, base: Style): Run[] {
  const runs: Run[] = [];
  const re = /(\*\*|__)(.+?)\1|(\*|_)(?!\s)(.+?)\3|`([^`]+)`|!\[([^\]]*)\]\([^)]*\)|\[([^\]]+)\]\(([^)]*)\)/g;
  let last = 0;
  const plain = (t: string) => { if (t) runs.push({ text: t.replace(/\\([\\`*_{}[\]()#+\-.!|])/g, '$1'), style: base }); };
  for (const m of src.matchAll(re)) {
    plain(src.slice(last, m.index));
    if (m[2] !== undefined) runs.push(...inline(m[2], { ...base, bold: true }));
    else if (m[4] !== undefined) runs.push(...inline(m[4], { ...base, italic: true }));
    else if (m[5] !== undefined) runs.push({ text: m[5], style: { ...base, fam: 'mono', size: base.size * 0.92, color: '#b42318' } });
    else if (m[6] !== undefined) runs.push({ text: m[6] ? `[${m[6]}]` : '[image]', style: { ...base, italic: true, color: '#646a78' } });
    else if (m[7] !== undefined) {
      runs.push(...inline(m[7], { ...base, color: '#1d4ed8' }));
      if (m[8] && !m[8].startsWith('#') && m[8] !== m[7]) runs.push({ text: ` (${m[8]})`, style: { ...base, size: base.size * 0.85, color: '#646a78' } });
    }
    last = m.index! + m[0].length;
  }
  plain(src.slice(last));
  return runs.length ? runs : [{ text: '', style: base }];
}

const HEADING = [2, 1.6, 1.3, 1.15, 1, 0.9];

/** Block-level Markdown (CommonMark subset plus GitHub tables) to layout blocks. */
export function markdownToBlocks(md: string, size: number, fam: Family = 'sans'): Block[] {
  const base: Style = { fam, size };
  const lines = md.replace(/\r\n?/g, '\n').split('\n');
  const out: Block[] = [];
  let para: string[] = [];
  const flush = () => {
    if (para.length) out.push({ kind: 'text', runs: inline(para.join(' '), base), after: size * 0.6 });
    para = [];
  };
  // Split a table row on unescaped pipes.
  const cells = (l: string) => {
    const row: string[] = [];
    let cur = '';
    const src = l.trim().replace(/^\|/, '').replace(/(?:^|[^\\])\|$/, (m) => m.slice(0, -1));
    for (let k = 0; k < src.length; k++) {
      if (src[k] === '\\' && src[k + 1] === '|') { cur += '|'; k++; }
      else if (src[k] === '|') { row.push(cur.trim()); cur = ''; }
      else cur += src[k];
    }
    row.push(cur.trim());
    return row;
  };
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const t = line.trim();
    if (!t) { flush(); continue; }
    const fence = t.match(/^(```|~~~)/);
    if (fence) {
      flush();
      const code: string[] = [];
      while (++i < lines.length && !lines[i].trim().startsWith(fence[1])) code.push(lines[i]);
      out.push({ kind: 'text', runs: [{ text: code.join('\n'), style: { fam: 'mono', size: size * 0.85 } }], preserve: true, shade: true, before: size * 0.3, after: size * 0.8 });
      continue;
    }
    const h = t.match(/^(#{1,6})\s+(.*?)\s*#*$/);
    if (h) {
      flush();
      const lv = h[1].length;
      out.push({ kind: 'text', runs: inline(h[2], { ...base, bold: true, size: size * HEADING[lv - 1] }), before: size * (lv <= 2 ? 1.1 : 0.8), after: size * 0.45 });
      if (lv <= 2) out.push({ kind: 'rule' });
      continue;
    }
    if (/^([-*_])(\s*\1){2,}$/.test(t)) { flush(); out.push({ kind: 'rule' }); continue; }
    if (i + 1 < lines.length && /^=+\s*$/.test(lines[i + 1]) && !para.length) { out.push({ kind: 'text', runs: inline(t, { ...base, bold: true, size: size * 2 }), before: size, after: size * 0.45 }); i++; continue; }
    if (i + 1 < lines.length && /^-+\s*$/.test(lines[i + 1]) && !para.length) { out.push({ kind: 'text', runs: inline(t, { ...base, bold: true, size: size * 1.6 }), before: size, after: size * 0.45 }); i++; continue; }
    if (t.startsWith('|') && i + 1 < lines.length && /^\s*\|?\s*:?-{2,}/.test(lines[i + 1])) {
      flush();
      const rows = [cells(t)];
      i++;
      while (i + 1 < lines.length && lines[i + 1].trim().startsWith('|')) rows.push(cells(lines[++i]));
      out.push({ kind: 'table', rows: rows.map((r) => r.map((c) => c.replace(/\*\*|__|`/g, ''))), header: true, style: { fam, size: size * 0.9 } });
      continue;
    }
    if (t.startsWith('>')) {
      flush();
      const q: string[] = [t.replace(/^>\s?/, '')];
      while (i + 1 < lines.length && lines[i + 1].trim().startsWith('>')) q.push(lines[++i].trim().replace(/^>\s?/, ''));
      out.push({ kind: 'text', runs: inline(q.join(' '), { ...base, italic: true, color: '#3f4450' }), quote: true, after: size * 0.6 });
      continue;
    }
    const li = line.match(/^(\s*)([-*+]|\d+[.)])\s+(.*)$/);
    if (li) {
      flush();
      const depth = Math.floor(li[1].replace(/\t/g, '    ').length / 2);
      let text = li[3];
      const task = text.match(/^\[([ xX])\]\s+(.*)$/);
      const bullet = task ? (task[1] === ' ' ? '[ ]' : '[x]') : /\d/.test(li[2]) ? li[2].replace(')', '.') : '•';
      if (task) text = task[2];
      while (i + 1 < lines.length && lines[i + 1].trim() && /^\s{2,}\S/.test(lines[i + 1]) && !/^\s*([-*+]|\d+[.)])\s/.test(lines[i + 1])) text += ' ' + lines[++i].trim();
      out.push({ kind: 'text', runs: inline(text, base), indent: 18 + depth * 16, bullet, after: size * 0.25 });
      continue;
    }
    para.push(t.replace(/\s{2,}$/, ''));
  }
  flush();
  return out;
}
