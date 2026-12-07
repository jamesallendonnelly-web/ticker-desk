// Audited statements from a prospectus (S-1 / 424B4). A company that has just listed has no 10-K yet,
// so its annual statements exist only as HTML tables in its registration statement (the F-pages).
// These turn those tables into rows of label and values. Pure functions.

const dec = s => String(s || '').replace(/<[^>]+>/g, ' ')
  .replace(/&nbsp;|&#160;|&#xa0;/gi, ' ').replace(/&amp;|&#38;/g, '&').replace(/&#8217;|&rsquo;|&#x2019;/gi, "'")
  .replace(/&#8211;|&ndash;|&#8212;|&mdash;|&#x2014;|&#x2013;/gi, '—').replace(/&#36;/g, '$').replace(/&#40;/g, '(').replace(/&#41;/g, ')')
  .replace(/&#?[a-z0-9]+;/gi, ' ').replace(/\s+/g, ' ').trim();

// Every <table> with its rows (cells as text) and the text just before it (the title and unit line).
export function htmlTables(h) {
  const out = [], re = /<table\b[\s\S]*?<\/table>/gi; let m, last = 0;
  h = String(h || '');
  while ((m = re.exec(h))) {
    const before = dec(h.slice(Math.max(last, m.index - 6000), m.index)).slice(-700);
    const rows = [];
    for (const tr of m[0].match(/<tr\b[\s\S]*?<\/tr>/gi) || []) {
      const cells = (tr.match(/<t[dh]\b[\s\S]*?<\/t[dh]>/gi) || []).map(dec);
      if (cells.some(c => c)) rows.push(cells);
    }
    out.push({at: m.index, before, rows});
    last = m.index + m[0].length;
  }
  return out;
}

const NUM = /\(\s*\$?\s*[\d,]+(?:\.\d+)?\s*\)|\$?\s*[\d,]*\d(?:\.\d+)?|—|–|(?<![\w])-(?![\w])/g;
const toNum = t => { if (/^[—–-]$/.test(t)) return 0; const neg = t.startsWith('('); const v = +t.replace(/[()$,\s]/g, ''); return isFinite(v) ? (neg ? -v : v) : null; };

// One row: its label and the numbers after it (split "$" and ")" cells joined back up).
export function rowValues(cells) {
  const i = cells.findIndex(c => c && !/^[$()]$/.test(c));
  if (i < 0) return null;
  const label = cells[i].replace(/\s*\(\d\)\s*$/, '').replace(/:$/, '').trim();
  const rest = cells.slice(i + 1).join(' ').replace(/\(\s+/g, '(').replace(/\s+\)/g, ')').replace(/\$\s+/g, '$');
  const vals = (rest.match(NUM) || []).map(s => s.trim()).filter(s => s && s !== '$').map(toNum);
  return {label, vals};
}

// ---- Statements: which table is which, and the period of each column ----
const MON = {january: 1, february: 2, march: 3, april: 4, may: 5, june: 6, july: 7, august: 8, september: 9, october: 10, november: 11, december: 12};
const iso = (y, m, d) => `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
const monthEnd = (y, m) => new Date(Date.UTC(y, m, 0)).getUTCDate();
// The first day of a period of `months` months ending on y-m-d (a month end), e.g. 9 months to Sep 30 -> Jan 1
const startOf = (y, m, d, months) => { let mm = m - months + 1, yy = y; while (mm < 1) { mm += 12; yy--; } return d >= monthEnd(y, m) - 3 ? iso(yy, mm, 1) : null; };
const KIND = [['bs', /CONSOLIDATEDBALANCESHEETS?/], ['is', /CONSOLIDATEDSTATEMENTSOFOPERATIONS|CONSOLIDATEDSTATEMENTSOF(?:COMPREHENSIVE)?INCOME|CONSOLIDATEDSTATEMENTSOFOPERATIONSANDCOMPREHENSIVE/], ['cf', /CONSOLIDATEDSTATEMENTSOFCASHFLOWS?/]];

// The company's own statements in the document (not the parent-only ones, not summaries in the prospectus body):
// [{kind, annual, columns: [{start, end}], scale, rows: [{label, vals}]}]
export function statementTables(h) {
  const out = [];
  h = String(h || '');
  // the financial statements come after the auditor's report (the F-pages); tables before it are the prospectus's own summaries
  const from = h.search(/Report\s+of\s+Independent\s+Registered\s+Public\s+Accounting\s+Firm/i);
  for (const t of htmlTables(h)) {
    if (from >= 0 && t.at < from) continue;
    const title = t.before.slice(-420).toUpperCase().replace(/[^A-Z]/g, '');
    const hit = KIND.map(([k, re]) => { const m = [...title.matchAll(new RegExp(re.source, 'g'))].at(-1); return m ? {k, at: m.index, end: m.index + m[0].length} : null; }).filter(Boolean).sort((a, b) => b.at - a.at)[0];
    // a statement's title is followed by its period ("For the years ended", "As of"); a note that only names the statement isn't
    if (!hit || !/^(?:ANDCOMPREHENSIVE(?:INCOME|LOSS)+)?(?:FORTHE|ASOF|ASAT)/.test(title.slice(hit.end)) || /PARENTONLY|PARENTCOMPANY|CONDENSEDFINANCIALINFORMATIONOFREGISTRANT/.test(title.slice(Math.max(0, hit.at - 60), hit.at))) continue;
    const tail = t.before.slice(-420);
    const scale = /in\s+millions/i.test(tail) ? 1e6 : /in\s+thousands/i.test(tail) ? 1e3 : 1;
    // header: the rows before the first row with figures in it (a row of years only is a header row)
    const parsed = t.rows.map(c => ({cells: c, rv: rowValues(c)}));
    const first = parsed.findIndex(p => p.rv && p.rv.vals.length && !/^(19|20)\d\d$/.test(p.rv.label) && !/^\(?in /i.test(p.rv.label) && !/^(three|six|nine|twelve|year|as of)/i.test(p.rv.label) && !/^[A-Z][a-z]+ \d{1,2},?( \d{4})?$/.test(p.rv.label));
    if (first < 0) continue;
    const head = tail + ' ' + parsed.slice(0, first).map(p => p.cells.join(' ')).join(' ');
    const columns = periodsOf(head, t.rows.slice(0, first).map(c => c.join(' ')).join(' '), hit.k === 'bs');
    if (!columns.length) continue;
    // each row keeps the heading it sits under ("Basic" under per-share figures vs under share counts)
    const rows = []; let sect = '';
    for (const p of parsed.slice(first)) {
      if (!p.rv) continue;
      if (!p.rv.vals.length) { sect = p.rv.label; continue; }
      if (p.rv.vals.length === columns.length && p.rv.label) rows.push({...p.rv, sect});
    }
    out.push({kind: hit.k, annual: !/CONDENSED|UNAUDITED/i.test(tail.slice(-300)), columns, scale, rows, at: t.at});
  }
  return out;
}

// Column periods from the header text: explicit dates ("September 30, 2026") or a month-day plus a list of years,
// grouped under "Three Months Ended", "Nine Months Ended", "Year Ended" in order.
function periodsOf(context, head, instant) {
  const md = [...(head + ' ' + context).matchAll(/\b(January|February|March|April|May|June|July|August|September|October|November|December)\s+(\d{1,2})\b/gi)];
  const explicit = [...head.matchAll(/\b(January|February|March|April|May|June|July|August|September|October|November|December)\s+(\d{1,2}),?\s+((?:19|20)\d\d)\b/gi)].map(m => ({m: MON[m[1].toLowerCase()], d: +m[2], y: +m[3]}));
  const ys = [...head.matchAll(/\b((?:19|20)\d\d)\b/g)].map(m => +m[1]);
  let dates = explicit.length === ys.length ? explicit : [];
  if (!dates.length) {
    const last = md.at(-1);
    if (!ys.length || !last) return [];
    dates = ys.map(y => ({m: MON[last[1].toLowerCase()], d: +last[2], y}));
  }
  if (instant) return dates.map(x => ({end: iso(x.y, x.m, x.d)}));
  const groups = [...(head + ' ').matchAll(/\b(three|six|nine|twelve)\s+months|\byears?\s+ended/gi)].map(m => ({three: 3, six: 6, nine: 9, twelve: 12}[(m[1] || '').toLowerCase()] || 12));
  const g = groups.length ? groups : [/three months/i.test(context) ? 3 : /six months/i.test(context) ? 6 : /nine months/i.test(context) ? 9 : 12];
  const per = Math.max(1, Math.round(dates.length / g.length));
  return dates.map((x, i) => { const months = g[Math.min(g.length - 1, Math.floor(i / per))]; const s = startOf(x.y, x.m, x.d, months); return s ? {start: s, end: iso(x.y, x.m, x.d)} : null; }).filter(Boolean).length === dates.length
    ? dates.map((x, i) => ({start: startOf(x.y, x.m, x.d, g[Math.min(g.length - 1, Math.floor(i / per))]), end: iso(x.y, x.m, x.d)})) : [];
}

// ---- Facts: the statements as companyfacts-style entries, each row under the tag the company itself uses ----
// A row's tag is learned from the figures the company has already tagged in its 10-Qs: a row whose value for a
// period equals a tagged fact for that period (the 10-Qs carry last year's year-end balance sheet and the
// nine-month figures that sit beside the audited years) is that tag, and its other columns are added as facts.
// Only periods and tags companyfacts doesn't already have are added. Form 'PROSPECTUS' marks them (no real
// filing uses it), so nothing else a company filed changes.
export const PROSPECTUS_FORM = 'PROSPECTUS';
const STEM = w => ({loss: 'inc', losses: 'inc', income: 'inc', earnings: 'inc', profit: 'inc', expense: 'inc', expenses: 'inc',
  operation: 'operating', operations: 'operating', costs: 'cost', provided: 'flow', used: 'flow'}[w] || w.replace(/s$/, ''));
export const normLabel = s => String(s || '').toLowerCase().replace(/\([^)]*\)/g, ' ').replace(/[^a-z ]+/g, ' ').split(/\s+/)
  .filter(w => w && !/^(and|of|the|in|by|for|from|to|net)$/.test(w)).map(STEM).join(' ');
const keyOf = (kind, r) => kind + ':' + normLabel(r.sect) + '|' + normLabel(r.label);
const keyLoose = (kind, r) => kind + ':|' + normLabel(r.label);
const pkey = c => (c.start || '') + '|' + c.end;

export function prospectusFacts(h, facts, meta = {}) {
  const tabs = statementTables(h), g = facts?.['us-gaap'] || {};
  const have = new Map();                          // period -> [{tag, unit, val}]
  const has = new Set();                           // tag|unit|period
  for (const [tag, o] of Object.entries(g)) for (const [unit, arr] of Object.entries(o.units || {})) for (const e of arr) {
    const k = pkey(e); has.add(tag + '|' + unit + '|' + k);
    if (typeof e.val === 'number' && e.val !== 0) (have.get(k) || have.set(k, []).get(k)).push({tag, unit, val: e.val});
  }
  const money = u => !/\//.test(u) && u !== 'shares' && u !== 'pure';
  // learn: label -> {tag|unit|sign|scale: periods matched}
  const votes = new Map(), vote = (k, v) => { const m = votes.get(k) || votes.set(k, new Map()).get(k); m.set(v, (m.get(v) || 0) + 1); };
  for (const t of tabs) for (const r of t.rows) t.columns.forEach((c, i) => {
    const v = r.vals[i]; if (!v) return;
    for (const x of have.get(pkey(c)) || []) {
      const sc = money(x.unit) ? t.scale : 1, target = v * sc;
      const tol = money(x.unit) ? Math.max(0.5 * sc, 1e-9) : x.unit === 'shares' ? 0.5 : 0.006;
      if (Math.abs(Math.abs(x.val) - Math.abs(target)) > tol) continue;
      const sign = Math.sign(x.val) === Math.sign(target) ? 1 : -1;
      for (const k of [keyOf(t.kind, r), keyLoose(t.kind, r)]) vote(k, [x.tag, x.unit, sign, sc].join('|'));
    }
  });
  // a loose (heading-free) label only counts when one heading's rows carry it
  const looseCount = new Map(); for (const t of tabs) for (const r of t.rows) { const k = keyLoose(t.kind, r); looseCount.set(k, new Set([...(looseCount.get(k) || []), normLabel(r.sect)])); }
  const pickFor = (kind, r) => {
    for (const k of [keyOf(kind, r), keyLoose(kind, r)]) {
      if (k.includes(':|') && (looseCount.get(k)?.size || 0) > 1) continue;
      const m = votes.get(k); if (!m) continue;
      const best = Math.max(...m.values());
      return [...m].filter(([, n]) => n === best).map(([v]) => { const [tag, unit, sign, sc] = v.split('|'); return {tag, unit, sign: +sign, sc: +sc}; });
    }
    return [];
  };
  // tags per row; where a row's tie holds several tags, keep those whose names share words with the row's label,
  // and a tag two rows of one table tie on goes to the row whose label shares more of its words
  const words = s => new Set(normLabel(s.replace(/([a-z])([A-Z])/g, '$1 $2')).split(' ').filter(Boolean));
  const overlap = (label, tag) => { const a = words(label), b = words(tag); let n = 0; for (const w of a) if (b.has(w)) n++; return n; };
  const picked = tabs.map(t => t.rows.map(r => pickFor(t.kind, r)));
  tabs.forEach((t, ti) => {
    const best = new Map();   // tag -> best overlap among this table's rows
    t.rows.forEach((r, ri) => { for (const x of picked[ti][ri]) best.set(x.tag, Math.max(best.get(x.tag) ?? -1, overlap(r.label, x.tag))); });
    t.rows.forEach((r, ri) => { const l = picked[ti][ri]; if (l.length < 2) return;
      const keep = l.filter(x => overlap(r.label, x.tag) >= best.get(x.tag)); picked[ti][ri] = keep.length ? keep : l; });
  });
  // a row the learning didn't reach (an audited year's wording differs from the 10-Q's) takes the tags of the most
  // alike row of the same statement that has them
  const tok = r => new Set(normLabel(r.label).split(' ').filter(Boolean));
  const jac = (a, b) => { let n = 0; for (const w of a) if (b.has(w)) n++; return n / (a.size + b.size - n || 1); };
  const tagged = []; tabs.forEach((t, ti) => t.rows.forEach((r, ri) => { if (picked[ti][ri].length) tagged.push({kind: t.kind, w: tok(r), tags: picked[ti][ri]}); }));
  tabs.forEach((t, ti) => t.rows.forEach((r, ri) => {
    if (picked[ti][ri].length) return;
    const w = tok(r); let top = null, sc = 0.5;
    for (const x of tagged) if (x.kind === t.kind) { const j = jac(w, x.w); if (j > sc + 1e-9) { sc = j; top = x; } }
    if (top) picked[ti][ri] = top.tags;
  }));
  const add = {}, rows = [];
  tabs.forEach((t, ti) => t.rows.forEach((r, ri) => {
    const tags = picked[ti][ri];
    rows.push({kind: t.kind, label: r.label, sect: r.sect, tags: tags.map(x => x.tag), annual: t.annual});
    for (const x of tags) t.columns.forEach((c, i) => {
      const v = r.vals[i], k = x.tag + '|' + x.unit + '|' + pkey(c);
      if (typeof v !== 'number' || has.has(k)) return; has.add(k);
      const months = c.start ? Math.round((Date.parse(c.end) - Date.parse(c.start)) / (30.44 * 864e5)) : null;
      const e = {...(c.start ? {start: c.start} : {}), end: c.end, val: x.sign * v * x.sc, form: PROSPECTUS_FORM, filed: meta.filed, accn: meta.accn,
        fy: +c.end.slice(0, 4), fp: months == null ? (t.annual ? 'FY' : 'Q') : months >= 11 ? 'FY' : 'Q' + Math.round(months / 3)};
      const u = ((add[x.tag] ||= {units: {}}).units[x.unit] ||= []); u.push(e);
    });
  }));
  return {facts: add, rows, tables: tabs.length};
}

// companyfacts with the prospectus's entries added
export function withProspectus(facts, add) {
  const g = {...(facts['us-gaap'] || {})};
  for (const [tag, o] of Object.entries(add)) {
    const units = {...(g[tag]?.units || {})};
    for (const [u, l] of Object.entries(o.units)) units[u] = [...(units[u] || []), ...l];
    g[tag] = {...(g[tag] || {}), units};
  }
  return {...facts, 'us-gaap': g};
}

// The prospectuses to read for a company with no 10-K: the two latest final prospectuses (424B4, which carry the
// audited years and the latest interim quarter), else the latest registration statement (S-1, S-1/A).
export function prospectusDocs(recent) {
  if (!recent?.form) return [];
  const pick = re => recent.form.map((f, i) => ({form: f, acc: recent.accessionNumber[i], doc: recent.primaryDocument[i], filed: recent.filingDate[i]}))
    .filter(x => re.test(x.form) && /\.html?$/i.test(x.doc || '')).sort((a, b) => b.filed.localeCompare(a.filed));
  const has10K = recent.form.some(f => /^(10-K|20-F|40-F)/.test(f));
  if (has10K) return [];
  const b4 = pick(/^424B4$/);
  return b4.length ? b4.slice(0, 2) : pick(/^S-1(\/A)?$/).slice(0, 1);
}
