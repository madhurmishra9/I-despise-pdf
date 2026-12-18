// Small assertion helpers shared by the per-tool specs.
export const eq = (a, b, what = 'value') => { if (a !== b) throw new Error(`${what}: got ${JSON.stringify(a)}, wanted ${JSON.stringify(b)}`); };
export const has = (s, part, what = 'output') => { if (!String(s).includes(part)) throw new Error(`${what} lacks ${JSON.stringify(part)}: ${JSON.stringify(String(s).slice(0, 400))}`); };
export const lacks = (s, part, what = 'output') => { if (String(s).includes(part)) throw new Error(`${what} still has ${JSON.stringify(part)}`); };
export const ok = (c, msg) => { if (!c) throw new Error(msg); };
export const match = (s, re, what = 'output') => { if (!re.test(String(s))) throw new Error(`${what} doesn't match ${re}: ${JSON.stringify(String(s).slice(0, 300))}`); };
