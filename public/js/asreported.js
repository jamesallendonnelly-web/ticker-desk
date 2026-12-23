// The three statements exactly as each company presents them: every line, in its order and with its
// labels, read from the statement tables SEC renders for each 10-K, 10-Q, 20-F and 40-F (the R pages
// listed in the filing's FilingSummary.xml). Values are as shown (a cost shown in brackets stays
// negative), scaled to units. Quarters a filing gives only year to date (cash flows, a fourth quarter)
// are worked out as the difference, and marked so. Pure: parsing and merging only.

const ENT = {amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' '};
export const unent = s => String(s || '').replace(/&#(\d+);/g, (_, n) => String.fromCharCode(+n)).replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCharCode(parseInt(n, 16))).replace(/&(\w+);/g, (m, n) => ENT[n] ?? m);
const text = h => unent(String(h || '').replace(/<br\s*\/?>/gi, ' ').replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ').trim();
const MON = {jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12};
const iso = s => { const m = String(s).match(/([A-Z][a-z]{2})\.?\s+(\d{1,2}),\s+(\d{4})/); if (!m || !MON[m[1].toLowerCase()]) return null; return `${m[3]}-${String(MON[m[1].toLowerCase()]).padStart(2, '0')}-${m[2].padStart(2, '0')}`; };
const SCALE = {thousands: 1e3, millions: 1e6, billions: 1e9};

// Which reports in FilingSummary.xml are the balance sheet, income statement and cash flow statement
export function pickStatements(xml) {
  const reps = [...String(xml || '').matchAll(/<Report\b[^>]*>([\s\S]*?)<\/Report>/g)].map(m => {
    const g = t => (m[1].match(new RegExp(`<${t}>([^<]*)</${t}>`)) || [])[1] || '';
    return {file: g('HtmlFileName'), long: unent(g('LongName')), name: unent(g('ShortName')), cat: g('MenuCategory'), pos: +g('Position') || 0};
  }).filter(r => r.file && (r.cat === 'Statements' || / - Statement - /i.test(r.long)) && !/parenthetical/i.test(r.long));
  const pick = (re, not) => reps.find(r => re.test(r.name) && !(not && not.test(r.name))) || null;
  const bs = pick(/balance sheet|financial position|financial condition|statements? of condition|net assets|assets and liabilities/i, /parenthetical|average|changes/i);
  const ops = /operations|income|earnings|(?<!comprehensive )loss|profit/i, notOps = /comprehensive income$|changes in|equity|partners.? capital|stockholders|shareholders|members.? capital|cash flow|parenthetical|net assets\b(?! resulting)/i;
  let is = reps.find(r => ops.test(r.name) && !notOps.test(r.name) && !/^consolidated statements? of comprehensive/i.test(r.name)) || null;
  if (!is) is = reps.find(r => ops.test(r.name) && !/changes in|equity|partners.? capital|stockholders|shareholders|cash flow|parenthetical/i.test(r.name)) || null;
  const cf = pick(/cash flow/i, /parenthetical|supplemental/i);
  return {is, bs, cf};
}

// One R page: its columns (period length and end date) and every row
export function parseR(html) {
  const h = String(html || '').replace(/<script[\s\S]*?<\/script>/gi, '');
  const trs = [...h.matchAll(/<tr\b([^>]*)>([\s\S]*?)<\/tr>/gi)];
  const head = [], rows = [];
  for (const [, a, body] of trs) {
    if (/<th\b/i.test(body) && !/class="(re|ro|reu|rou|rh)"/.test(a)) { head.push([...body.matchAll(/<th\b([^>]*)>([\s\S]*?)<\/th>/gi)].map(m => ({span: +(m[1].match(/colspan="(\d+)"/) || [])[1] || 1, row: +(m[1].match(/rowspan="(\d+)"/) || [])[1] || 1, tl: /class="tl"/.test(m[1]), t: text(m[2])}))); continue; }
    const cls = (a.match(/class="([^"]*)"/) || [])[1] || '';
    if (!/^(re|ro|reu|rou|rh)$/.test(cls)) continue;
    const pl = body.match(/<td class="pl[^"]*"[^>]*>([\s\S]*?)<\/td>/i); if (!pl) continue;
    const ref = (body.match(/defref_([A-Za-z0-9_\-]+(?:=[A-Za-z0-9_\-]+)?)/) || [])[1] || '';
    // value cells only: a footnote-marker cell (class th) can follow the label, and footnote cells (class fn)
    // sit between values when the dates span two columns
    const vals = [...body.matchAll(/<td class="(num|nump|text)\b[^"]*"[^>]*>([\s\S]*?)<\/td>/gi)].map(m => {
      const t = text(m[2]); if (!t || m[1] === 'text') return null;
      if (/^[—–-]+$/.test(t)) return 0;   // a dash on the face of a statement is nil
      const n = t.replace(/[$€£¥,\s]/g, '').replace(/^[A-Z]{3}/, ''); const neg = /^\(.*\)$/.test(n); const v = +n.replace(/[()]/g, '');
      return Number.isFinite(v) && n !== '' ? (neg ? -v : v) : null;
    });
    rows.push({cls, label: text(pl[1]), concept: ref.replace(/_/, ':').replace(/=.*/, ''), member: cls === 'rh' ? ref.split('=')[1]?.replace(/_/, ':') || ref : null,
      abstract: /Abstract$/.test(ref) || vals.every(v => v == null), total: /u$/.test(cls), vals});
  }
  // Columns: a group row ("3 Months Ended", colspan) over a row of dates, or dates alone (a balance sheet)
  const title = head[0]?.[0]?.t || '';
  const dates = head.length > 1 ? head[head.length - 1] : head[0]?.slice(1) || [];
  const groups = head.length > 1 ? head[0].filter(x => !x.tl) : [];
  const cols = []; let gi = 0, left = groups[0]?.span || 0;
  for (const d of dates) {
    if (d.tl) continue;
    let months = null;
    if (groups.length) { while (left <= 0 && gi < groups.length - 1) { gi++; left = groups[gi].span; } const g = groups[gi]?.t || ''; left -= d.span || 1;
      const mm = g.match(/(\d+)\s+Months?\s+Ended/i), wk = g.match(/(\d+)\s+Weeks?\s+Ended/i);
      months = mm ? +mm[1] : wk ? Math.round(+wk[1] / 4.345) : null; }
    else { const mm = d.t.match(/(\d+)\s+Months?\s+Ended/i); months = mm ? +mm[1] : null; }
    cols.push({end: iso(d.t), months, label: d.t});
  }
  // a currency code is upper case: "shares in Thousands" must not read as money in thousands
  const scale = {money: SCALE[(title.match(/\$\s*in\s+(Thousands|Millions|Billions)/i) || title.match(/(?:\b[A-Z]{3}|€|£|¥)\s*in\s+([Tt]housands|[Mm]illions|[Bb]illions)/) || [])[1]?.toLowerCase()] || 1,
    shares: SCALE[(title.match(/shares\s+in\s+(Thousands|Millions|Billions)/i) || [])[1]?.toLowerCase()] || 1};
  for (const r of rows) {
    const perShare = /per (common |limited partnership |ordinary )?(share|unit)|\(in dollars|\/ shares|per ADS/i.test(r.label) || /Per(Basic|Diluted|BasicAndDiluted)?(Share|Unit)|PerOutstanding|EarningsPer|PerLimitedPartnershipUnit/i.test(r.concept);
    const shares = !perShare && (/\(in shares\)|units outstanding|shares outstanding|weighted.average/i.test(r.label) || /NumberOf.*Shares|SharesOutstanding|WeightedAverage.*(Shares|Units)/i.test(r.concept));
    r.kind = perShare ? 'ps' : shares ? 'sh' : 'm';
    const f = perShare ? 1 : shares ? scale.shares : scale.money;
    r.vals = r.vals.slice(0, cols.length).map(v => v == null ? null : Math.round(v * f * 1e4) / 1e4);
  }
  // the reporting currency the viewer prints in the title ("Consolidated Balance Sheets - USD ($)")
  const currency = (title.match(/\s-\s([A-Z]{3})\s*\(/) || [])[1] || null;
  return {title: title.replace(/\s*-\s*(USD|[A-Z]{3}).*$/, '').trim(), cols, rows, scale, currency};
}

// Labels: the words that tell two lines apart, without the viewer's unit notes or filler words
export const normLabel = s => String(s || '').toLowerCase().replace(/\([^)]*\)/g, ' ').replace(/[^a-z0-9]+/g, ' ')
  .replace(/\b(net|total|the|of|and|from|for|in|a|an)\b/g, ' ').replace(/\s+/g, ' ').trim();
// the viewer's unit notes ("(in dollars per share)", "(in shares)") say nothing the table doesn't
const cleanLabel = s => String(s || '').replace(/\s*\((?:in (?:dollars|shares|usd|\$|[a-z]{3}\b)[^)]*|\$ per share|usd per share)\)/gi, '').replace(/\s*\[Member\]\s*/i, '').trim();

// Row identity across filings: the tag, the member for a breakdown row, and for a tag that repeats in a
// statement (cash at the start and at the end of the period) the label of the later ones
function keyRows(rows) {
  const seen = {}, out = []; let member = null, axis = null, ml = null, grpAbs = null;
  for (const r of rows) {
    if (r.cls === 'rh') { member = r.member; axis = r.concept; ml = cleanLabel(r.label.split('|')[0]); grpAbs = null; continue; }
    // a breakdown group repeats the statement's headers; keep the header only as a hint for placement
    if (member && r.abstract) { grpAbs = r.concept; continue; }
    const base = r.concept + (member ? '|' + member : '');
    seen[base] = (seen[base] || 0) + 1;
    out.push({...r, label: cleanLabel(r.label), member, axis: member ? axis : null, memberLabel: member ? ml : null, grpAbs: member ? grpAbs : null,
      key: base + (seen[base] > 1 ? '#' + (normLabel(r.label).replace(/ /g, '') || seen[base]) : '')});
  }
  return out;
}

const annualForm = f => /^(10-K|20-F|40-F)/.test(f || '');
const near = (a, b, d = 12) => a && b && Math.abs(Date.parse(a) - Date.parse(b)) <= d * 864e5;
const close = (a, b) => Math.abs(a - b) <= Math.max(0.5, 0.005 * Math.max(Math.abs(a), Math.abs(b)));


// filings: newest first, [{form, filed, st: {is, bs, cf}}] with each st.x from parseR.
// Quarters a company has filed that the SEC's data feed doesn't carry yet (it can lag a filing, as after a merger):
// one per newer 10-Q, numbered from the fiscal year end, so the statements can fill them from the filing itself
export function laterQuarters(stm, filings) {
  const qs = stm?.quarters || [], last = [qs.at(-1)?.end, stm?.annual?.at(-1)?.end].filter(Boolean).sort().at(-1) || '';
  const fye = stm?.fyEndMonth || 12, out = [];
  const ends = [...new Set((filings || []).filter(f => f.form === '10-Q' && f.period && f.period > last).map(f => f.period))].sort();
  for (const end of ends) {
    const y = +end.slice(0, 4), m = +end.slice(5, 7), after = ((m - fye + 11) % 12) + 1, q = Math.ceil(after / 3);
    if (q > 3) continue;
    const fy = m <= fye ? y : y + 1, ys = new Date(Date.UTC(fy - 1, fye, 1)).toISOString().slice(0, 10);   // the day after the year before ended
    const prev = [...qs, ...out].filter(x => x.fy === fy && x.q === q - 1).at(-1);
    out.push({key: `Q${q}-${fy}`, label: `${q}Q${String(fy).slice(-2)}`, fy, q, end, yStart: ys, prevEnd: prev?.end || null, first: q === 1, later: true});
  }
  return out;
}

// periods: {annual: [{key, start, end}], quarters: [{key, fy, q, end}]} (the standardized statements')
// The standard each statement is held to (docs/statements-standard.md):
//  1. one row per line: a line whose tag or label changed over the years is one row under the newest label
//  2. no holes: a nil on the face is 0 (a dash, or a blank cell in a row the filing shows), and the quarters a
//     filing gives only year to date are worked out (flows by difference; Q4 share counts and per-share figures
//     from the full year and nine months; cash at the start and end of each quarter from the quarters around it)
//  3. breakdowns only where they are on the face: rows by member that add up to their line sit under it, a single
//     member that only repeats its line folds into it, and a partial "of which" member is left out
//  4. each figure is the newest filing's (a restatement wins over the original)
export function buildAsReported(filings, periods) {
  const out = {};
  const annualAt = end => periods.annual.find(a => near(a.end, end)), quarterAt = end => periods.quarters.find(q => near(q.end, end));
  // share counts and per-share figures from a filing made before a stock split go on the post-split basis, as the
  // standardized lines do (Carvana's 5-for-1 split of May 2026: the Q1 2026 10-Q's figures are pre-split)
  const splits = periods.splits || [];
  const splitAdj = (r, f, c, v) => {
    if (!splits.length || (r.kind !== 'sh' && r.kind !== 'ps')) return v;
    let k = 1; for (const sp of splits) if ((f.date || '') < sp.after && (c.end || '') < sp.after) k *= sp.factor;
    return k === 1 ? v : r.kind === 'sh' ? v * k : v / k;
  };
  for (const sk of ['is', 'bs', 'cf']) {
    let order = [];
    const meta = {}, vals = {}, ytd = {}, derived = {}, zv = {}, zy = {}, cover = [], dense = []; const ownSeen = new Set();
    let title = '';
    // where a cell goes: a balance at a date, a full year, a quarter, or year to date
    const place = (r, f, c, v, V, Y, strict, fi) => {
      if (strict && dense[fi]?.has(c)) { const cv = (cover[fi] ||= new Map()); cv.set(c.end + '|' + c.months, c); }
      if (sk === 'bs' || c.months == null) { const p = quarterAt(c.end) || annualAt(c.end); if (p) set(V, r.key, p.key, v); const a = annualAt(c.end); if (a) set(V, r.key, a.key, v); return; }
      if (c.months >= 11) { const a = annualAt(c.end); if (a) set(V, r.key, a.key, v); const q4 = quarterAt(c.end); if (q4) set(Y, r.key, q4.fy + '|12', v); return; }
      const q = quarterAt(c.end); if (!q) return;
      // cash flow: the figure in that quarter's own report wins, since a later report can mislabel its columns
      const own = strict && sk === 'cf' && near(f.period, c.end), put = (o, p) => {
        if (!own) return set(o, r.key, p, v);
        const id = (o === V ? 'v' : 'y') + r.key + '|' + p; if (!ownSeen.has(id)) { (o[r.key] ||= {})[p] = v; ownSeen.add(id); } };
      if (c.months === 3) put(V, q.key);
      if (c.months === q.q * 3) put(Y, q.fy + '|' + c.months);   // year to date only when the months match the quarter
    };
    filings.forEach((f, fi) => {
      const t = f.st?.[sk]; if (!t?.rows?.length) return;
      // a filing in another reporting currency than the statements (51Talk reported in yuan to 2021, then in dollars,
      // recasting 2021 in dollars) would put dollars into a yuan column: its figures are left out
      if (periods.currency && t.currency && t.currency !== periods.currency) return;
      title ||= t.title;
      const rows = keyRows(t.rows);
      // a column that shows most of the statement's lines: only there is a blank a nil. Cronos's 2024 10-Qs put
      // the first quarter's net loss and opening cash in columns of their own, blank everywhere else
      const filled = t.cols.map((c, i) => t.rows.filter(r => !r.abstract && r.vals?.[i] != null).length), most = Math.max(0, ...filled);
      dense[fi] = new Set(t.cols.filter((c, i) => filled[i] * 3 >= most));
      // order: the newest filing's order; a row only older filings have goes after the row before it there
      let prev = null, sec = '';
      for (const r of rows) {
        if (!r.member && r.abstract) sec = normLabel(r.label);
        if (!meta[r.key]) {
          meta[r.key] = {key: r.key, label: r.label, concept: r.concept, member: r.member, axis: r.axis, memberLabel: r.memberLabel, grpAbs: r.grpAbs,
            abstract: r.abstract, total: r.total, kind: r.kind, sub: !!r.member, sec: r.member ? null : sec, first: fi, files: new Set()};
          if (r.member) order.push(r.key); else order.splice(prev ? order.indexOf(prev) + 1 : 0, 0, r.key); }
        meta[r.key].files.add(fi);
        if (!r.member) prev = r.key;
        // a line shown with no figures at all in this filing (not a header): nil in each of its columns
        const blank = r.abstract && !r.member && r.kind === 'm' && !/Abstract$|CommitmentsAndContingencies/.test(r.concept);
        if (blank) t.cols.forEach(c => { if (c.end && dense[fi].has(c)) place(r, f, c, 0, zv, zy, false); });
        if (r.abstract) continue;
        meta[r.key].abstract = false;
        const shown = !r.member && r.kind === 'm' && r.vals.some(v => v != null);
        t.cols.forEach((c, i) => {
          if (!c.end) return; const v = r.vals[i];
          if (v != null) place(r, f, c, splitAdj(r, f, c, v), vals, ytd, true, fi);
          else if (shown && dense[fi].has(c)) place(r, f, c, 0, zv, zy, false);   // a blank in a line the filing shows is nil
        });
      }
    });
    const live = k => order.includes(k);
    const agree = (a, b) => { let n = 0;   // overlapping figures: -1 if any differ, else how many non-zero agree
      for (const [A, B] of [[vals[a], vals[b]], [ytd[a], ytd[b]]]) for (const p in A || {}) if (B?.[p] != null) { if (!close(A[p], B[p])) return -1; if (A[p]) n++; }
      return n; };
    const fold = (a, b) => {   // b's figures fill a's gaps; b goes
      for (const [O, Z] of [[vals, zv], [ytd, zy]]) { for (const p in O[b] || {}) set(O, a, p, O[b][p]); for (const p in Z[b] || {}) set(Z, a, p, Z[b][p]); }
      for (const x of meta[b].files) meta[a].files.add(x); if (meta[b].total) meta[a].total = true;
      order = order.filter(k => k !== b); };
    // 1. one row per line. Two rows are one line when no filing shows both, no period gives them different
    // figures, they sit under the same header, and they share a tag and most words, or the same words, or a figure
    const words = l => new Set(normLabel(l).split(' ').filter(Boolean));
    const sim = (a, b) => { const A = words(a), B = words(b); let i = 0; for (const w of A) if (B.has(w)) i++; return i / Math.max(1, Math.min(A.size, B.size)); };
    const flip = (a, b) => [/\bbeginning\b|\bstart\b/i, /\bend of\b|\bat end\b/i].some(re => re.test(a) !== re.test(b));
    const rank = [...order].sort((a, b) => meta[a].first - meta[b].first);
    for (const b of rank) {
      const B = meta[b]; if (B.abstract || !live(b)) continue;
      const a = rank.find(a => { const A = meta[a];
        if (a === b || !live(a) || A.abstract || A.first > B.first || (A.first === B.first && rank.indexOf(a) > rank.indexOf(b))) return false;
        if (A.kind !== B.kind || A.member !== B.member || (A.sec && B.sec && A.sec !== B.sec) || flip(A.label, B.label)) return false;
        if ([...B.files].some(x => A.files.has(x))) return false;
        const n = agree(a, b); if (n < 0) return false;
        const s = sim(A.label, B.label);
        return normLabel(A.label) === normLabel(B.label) || (A.concept === B.concept && (s >= 0.5 || n >= 1)) || (n >= 1 && s >= 0.3);
      });
      if (a) fold(a, b);
    }
    // 3. breakdown rows
    const mains = () => order.filter(k => !meta[k].member && !meta[k].abstract);
    const latestSum = (p, g) => { const ps = [...periods.annual, ...periods.quarters].filter(x => vals[p]?.[x.key] != null && g.some(m => vals[m]?.[x.key] != null)).sort((x, y) => x.end < y.end ? -1 : 1);
      const x = ps.at(-1); if (!x) return null; return {sum: g.reduce((s, m) => s + (vals[m]?.[x.key] || 0), 0), whole: vals[p][x.key]}; };
    for (const m of order.filter(k => meta[k].member && !meta[k].abstract)) {
      if (!live(m)) continue;
      const M = meta[m], p = mains().find(k => meta[k].concept === M.concept);
      const g = order.filter(k => meta[k].member && !meta[k].abstract && meta[k].concept === M.concept && meta[k].axis === M.axis);
      if (p) {
        if (g.length === 1 && agree(p, m) >= 0) { fold(p, m); continue; }   // the line itself, given by class or segment in some filings
        const s = latestSum(p, g);
        if (!s || Math.abs(s.sum - s.whole) > Math.max(1, 0.01 * Math.abs(s.whole))) { for (const k of g) order = order.filter(o => o !== k); continue; }   // an "of which"
        for (const k of g) meta[k].parent = p;
      } else if (Object.values(vals[m] || {}).every(v => v === 0)) order = order.filter(o => o !== m);   // nil for every class
    }
    // placement: under its line; else grouped by tag in its section (a share or per-share row after the statement's last one)
    const subs = order.filter(k => meta[k].member), base = order.filter(k => !meta[k].member);
    for (const m of subs) {
      const M = meta[m]; M.label = M.memberLabel ? (M.parent ? M.memberLabel : `${M.label}: ${M.memberLabel}`) : M.label;
      let at;
      const kin = base.filter(k => meta[k].member && meta[k].concept === M.concept && (meta[k].parent || null) === (M.parent || null));
      if (kin.length) at = base.indexOf(kin.at(-1)) + 1;
      else if (M.parent) at = base.indexOf(M.parent) + 1;
      else if (M.kind !== 'm') { const same = base.filter(k => !meta[k].abstract && meta[k].kind === M.kind); at = same.length ? base.indexOf(same.at(-1)) + 1 : base.length; }
      else { const h = M.grpAbs ? base.findIndex(k => meta[k].abstract && !meta[k].member && meta[k].concept === M.grpAbs) : -1;
        // the breakdown block repeats a header for context: a row that shares its words opens that section (revenue by
        // product under "Revenues"); one that doesn't follows the section's own total (loans after "Total cash")
        const hl = h >= 0 ? normLabel(meta[base[h]].label) : '';
        const shut = h >= 0 && base.slice(h + 1).find(k => meta[k].total && !meta[k].member && hl && normLabel(meta[k].label).includes(hl));
        at = h < 0 ? base.length : sim(M.label, meta[base[h]].label) > 0 || !shut ? h + 1 : base.indexOf(shut) + 1; }
      base.splice(at, 0, m);
    }
    order = base;
    // 2. nils: a blank in a line the filing shows, where no filing gives a figure; and a line a filing leaves out
    // between periods that have it (Visa shows no current debt in the years it had none)
    const endOf = {}; for (const p of [...periods.annual, ...periods.quarters]) endOf[p.key] = p.end;
    const yEnd = y => { const [fy, mm] = y.split('|'); return periods.quarters.find(q => q.fy === +fy && q.q === mm / 3)?.end || (mm === '12' ? periods.annual.find(a => +a.end.slice(0, 4) === +fy || a.key.endsWith(fy))?.end : null); };
    for (const k of order) {
      const m = meta[k]; if (m.abstract || m.kind !== 'm') continue;
      // a breakdown member a filing leaves out while it shows the others is nil there too
      const sibs = m.member ? order.filter(o => o !== k && meta[o].member && meta[o].concept === m.concept && meta[o].axis === m.axis) : null;
      const dates = [...Object.keys({...vals[k], ...zv[k]}).map(p => endOf[p]), ...Object.keys({...ytd[k], ...zy[k]}).map(yEnd)].filter(Boolean).sort();
      const lo = dates[0], hi = dates.at(-1);
      // only where the line shows in filings of the same kind: a condensed 10-Q that folds a 10-K line into
      // "other" hasn't reported it as nil, it just hasn't broken it out
      const kinds = new Set([...m.files].map(fi => annualForm(filings[fi].form)));
      cover.forEach((cv, fi) => { if (!cv || m.files.has(fi) || !filings[fi].st?.[sk] || !kinds.has(annualForm(filings[fi].form)) || (sibs && !sibs.some(o => meta[o].files.has(fi)))) return;
        for (const c of cv.values()) { if (!(c.end > lo && c.end < hi)) continue;
          // year to date: only while the year so far has had none of it (a line can't fall back to nil)
          const q = sk !== 'bs' && c.months > 3 && c.months < 11 && quarterAt(c.end);
          if (q && [3, 6].some(mm => mm < c.months && ytd[k]?.[q.fy + '|' + mm])) continue;
          place({key: k}, filings[fi], c, 0, zv, zy, false); } });
    }
    for (const k of order) { if (meta[k].abstract) continue; for (const p in zv[k] || {}) set(vals, k, p, zv[k][p]); for (const p in zy[k] || {}) set(ytd, k, p, zy[k][p]); }
    const mark = (k, p, v) => { (vals[k] ||= {})[p] = Math.round(v * 1e4) / 1e4; (derived[k] ||= {})[p] = true; };
    // Quarters given only year to date: the difference from the period before (never for per-share,
    // share counts, or balances shown in the cash flow statement)
    const balance = m => /beginning|end of (the )?(period|year)|at end|at beginning|\bending\b/i.test(m.label);
    const alts = k => { const m = meta[k]; return order.filter(o => o !== k && !meta[o].abstract && !meta[o].member === !m.member && meta[o].label.toLowerCase() === m.label.toLowerCase() && meta[o].kind === m.kind
      && !clash(ytd[o], ytd[k]) && !clash(vals[o], vals[k])); };   // never side by side with other figures: a tag switch, not two lines
    // two rows clash when a period has both with different figures (a later filing restating the year before under the new tag agrees)
    const clash = (a, b) => Object.keys(a || {}).some(p => b?.[p] != null && Math.abs(a[p] - b[p]) > 0.005 * Math.max(Math.abs(a[p]), Math.abs(b[p])));
    if (sk !== 'bs') for (const k of order) {
      const m = meta[k]; if (m.abstract || m.kind !== 'm' || balance(m)) continue;
      for (const q of periods.quarters) {
        // a company that switches the tag of a line keeps its label: the earlier year-to-date figure under the other tag counts
        const yv = key => ytd[k]?.[key] ?? alts(k).map(a => ytd[a]?.[key]).find(v => v != null);
        const cur = ytd[k]?.[q.fy + '|' + q.q * 3], before = q.q === 1 ? 0 : yv(q.fy + '|' + (q.q - 1) * 3);
        const have = vals[k]?.[q.key];
        if (have != null) {
          // a quarter's cash flow that disagrees with its year-to-date figures is a mislabeled column: use the difference
          if (!(sk === 'cf' && q.q > 1 && cur != null && before != null)) continue;
          const dv = cur - before; if (Math.abs(have - dv) <= Math.max(0.01 * Math.abs(dv), 0.002 * Math.abs(cur))) continue;
          mark(k, q.key, dv); continue;
        }
        if (cur != null && before != null) mark(k, q.key, cur - before);
      }
    }
    // Q4 share counts and per share: weighted shares for the year are about a quarter Q4's and three quarters the
    // nine months'; Q4 earnings per share are the year's earnings less the nine months', over Q4's shares
    if (sk === 'is') {
      const dil = m => /dilut/i.test(m.concept + ' ' + m.label);
      const shareRows = order.filter(k => meta[k].kind === 'sh' && /weighted|average/i.test(meta[k].concept + meta[k].label));
      for (const q of periods.quarters.filter(q => q.q === 4)) {
        const a = annualAt(q.end); if (!a) continue;
        for (const k of shareRows) { if (vals[k]?.[q.key] != null) continue;
          const fy = vals[k]?.[a.key], n9 = ytd[k]?.[q.fy + '|9']; if (fy == null || n9 == null) continue;
          const v = 4 * fy - 3 * n9; if (v > 0 && Math.abs(v / n9 - 1) < 0.25) mark(k, q.key, v); }
        for (const k of order.filter(k => meta[k].kind === 'ps' && !/dividend|distribution/i.test(meta[k].concept + meta[k].label))) { if (vals[k]?.[q.key] != null) continue;
          const s = shareRows.find(x => meta[x].member === meta[k].member && dil(meta[x]) === dil(meta[k]));
          const e = vals[k]?.[a.key], e9 = ytd[k]?.[q.fy + '|9'], n = vals[s]?.[a.key], n9 = ytd[s]?.[q.fy + '|9'], n4 = vals[s]?.[q.key];
          if (e == null || e9 == null) continue;
          // without the share counts: the year less nine months (exact for dividends per share, close for earnings)
          const v = [n, n9, n4].every(x => x != null) && n4 ? (e * n - e9 * n9) / n4 : e - e9;
          (vals[k] ||= {})[q.key] = Math.round(v * 100) / 100; (derived[k] ||= {})[q.key] = true; }
        for (const k of order.filter(k => meta[k].kind === 'ps' && /dividend|distribution/i.test(meta[k].concept + meta[k].label))) { if (vals[k]?.[q.key] != null) continue;
          const e = vals[k]?.[a.key], e9 = ytd[k]?.[q.fy + '|9']; if (e != null && e9 != null) { (vals[k] ||= {})[q.key] = Math.round((e - e9) * 1e4) / 1e4; (derived[k] ||= {})[q.key] = true; } }
      }
    }
    // cash at the end of a quarter is the year-to-date column's; at its start, the quarter before's end
    if (sk === 'cf') {
      const ends = order.filter(k => !meta[k].abstract && /end of|at end|\bending\b/i.test(meta[k].label)), starts = order.filter(k => !meta[k].abstract && /beginning|at start|start of/i.test(meta[k].label));
      // only quarters the statement covers (a full year's closing cash is not a quarter of its own)
      const qs = [...periods.quarters].filter(q => order.some(k => !meta[k].abstract && !ends.includes(k) && !starts.includes(k) && vals[k]?.[q.key] != null)).sort((x, y) => x.end < y.end ? -1 : 1);
      for (const k of ends) for (const q of qs) if (vals[k]?.[q.key] == null) { const v = ytd[k]?.[q.fy + '|' + q.q * 3] ?? (q.q === 4 ? vals[k]?.[annualAt(q.end)?.key] : null); if (v != null) mark(k, q.key, v); }
      for (const k of starts) { const e = ends.find(x => meta[x].concept === meta[k].concept) || ends[0];
        for (const [i, q] of qs.entries()) if (vals[k]?.[q.key] == null) { const v = q.q === 1 ? ytd[k]?.[q.fy + '|3'] : null, pq = qs[i - 1];
          const w = v ?? (pq && pq.end < q.end && e ? vals[e]?.[pq.key] : null); if (w != null) mark(k, q.key, w); } }
    }
    // keep headers only when a line under them has figures
    const all = order.map(k => meta[k]);
    const rows = all.filter((m, i) => { if (!m.abstract) return true; for (const n of all.slice(i + 1)) { if (n.abstract) return false; if (vals[n.key]) return true; } return false; });
    // figures the company transposed between two lines of its own balance sheet go back where they belong
    const fixed = {};
    if (sk === 'bs') {
      const lines = Object.fromEntries(order.filter(k => !meta[k].abstract && !meta[k].member && meta[k].kind === 'm' && vals[k]).map(k => [k, vals[k]]));
      // only lines next to each other in the same section of the statement
      const at = k => order.indexOf(k), ok = (a, b) => (meta[a].sec || '') === (meta[b].sec || '') && Math.abs(at(a) - at(b)) <= 3;
      for (const {a, b, p} of findSwaps(lines, ok)) { [vals[a][p], vals[b][p]] = [vals[b][p], vals[a][p]];
        (fixed[a] ||= {})[p] = meta[b].label; (fixed[b] ||= {})[p] = meta[a].label; }
    }
    out[sk] = {title, rows: rows.filter(m => m.abstract || vals[m.key]).map(({files, first, sec, grpAbs, memberLabel, ...m}) => ({...m, ...(m.abstract ? {} : {nf: first})})), vals, derived, ...(Object.keys(fixed).length ? {fixed} : {})};
  }
  out.filings = filings.length;
  return out;
}
// filings come newest first, so the first figure for a period wins (a later restatement over the original)
function set(o, k, p, v) { const r = (o[k] ||= {}); if (r[p] === undefined) r[p] = v; }

// Reported totals the standardized statements should match: [{line, label, reported, standard}]
export const TIE_TAGS = {
  assets: /:(Assets)$/, liabAndEquity: /:(LiabilitiesAndStockholdersEquity|EquityAndLiabilities)$/,
  netIncomeTotal: /:(ProfitLoss|NetIncomeLoss)$/, cfo: /:(NetCashProvidedByUsedInOperatingActivities|CashFlowsFromUsedInOperatingActivities)$/,
  cfi: /:(NetCashProvidedByUsedInInvestingActivities|CashFlowsFromUsedInInvestingActivities)$/, cff: /:(NetCashProvidedByUsedInFinancingActivities|CashFlowsFromUsedInFinancingActivities)$/,
};

// Totals in the statements as reported that override the standardized lines where those are missing or
// disagree (SEC's company facts can carry a mis-dated tag, which then wins as the latest filed): the
// company's own statement table for that period is the source of record.
const FIX = [
  ['bs', /:Assets$/, 'assets'], ['bs', /:Liabilities$/, 'liabilities'],
  ['bs', /:(StockholdersEquity|PartnersCapital|MembersEquity|EquityAttributableToOwnersOfParent)$/, 'equity'],
  ['bs', /:(StockholdersEquityIncludingPortionAttributableToNoncontrollingInterest|PartnersCapitalIncludingPortionAttributableToNoncontrollingInterest|Equity)$/, 'equityTotal'],
  ['is', /:(ProfitLoss)$/, 'netIncomeTotal'],
  // with no noncontrolling interests in the statement, net income is the total
  ['is', /:(NetIncomeLoss)$/, 'netIncomeTotal', {fill: true, unless: /:(ProfitLoss|NetIncomeLossAttributableToNoncontrollingInterest)$/}],
  ['cf', /:(NetCashProvidedByUsedInOperatingActivities|CashFlowsFromUsedInOperatingActivities)$/, 'cfo'],
  ['cf', /:(NetCashProvidedByUsedInInvestingActivities|CashFlowsFromUsedInInvestingActivities)$/, 'cfi'],
  ['cf', /:(NetCashProvidedByUsedInFinancingActivities|CashFlowsFromUsedInFinancingActivities)$/, 'cff'],
  // outflows shown negative in the statement, positive in the standardized lines; these only fill gaps
  ['cf', /:(PaymentsOfDividends|PaymentsOfDividendsCommonStock|DistributionMadeToLimitedPartnerCashDistributionsPaid|PaymentsOfCapitalDistribution|DistributionMadeToLimitedLiabilityCompanyLLCMemberCashDistributionsPaid|DividendsPaidClassifiedAsFinancingActivities)$/, 'dividends', {neg: true, fill: true}],
  ['cf', /:(PaymentsForRepurchaseOfCommonStock|PaymentsForRepurchaseOfEquity)$/, 'buybacks', {neg: true, fill: true, zero: true}],
  // capex: a statement that drops the row in a period with none had none; one shown only split between continuing
  // and discontinued operations (Rayonier 2025) is the two added
  ['cf', /:(PaymentsToAcquirePropertyPlantAndEquipment|PaymentsToAcquireOtherPropertyPlantAndEquipment|PaymentsToAcquireProductiveAssets)$/, 'capexPPE', {neg: true, fill: true, zero: true, parts: /^(?:continuing|discontinued) operations$/i}],
  ['is', /:(InterestExpense|InterestExpenseNonoperating|InterestExpenseDebt|InterestAndDebtExpense|InterestExpenseOperating)$/, 'interestExp', {fill: true, zero: true}],
  ['is', /:(IncomeLossFromContinuingOperationsBeforeIncomeTaxesExtraordinaryItemsNoncontrollingInterest|IncomeLossFromContinuingOperationsBeforeIncomeTaxesMinorityInterestAndIncomeLossFromEquityMethodInvestments|IncomeLossFromContinuingOperationsBeforeIncomeTaxesDomestic)$/, 'pretax', {fill: true}],
  ['is', /:(NetInvestmentIncome)$/, 'pretax', {fill: true, label: /before income tax/i}],
  // Carvana tags its "net income before income taxes" row with the net income (with noncontrolling interests) concept
  ['is', /:(IncomeLossIncludingPortionAttributableToNoncontrollingInterest|ProfitLoss)$/, 'pretax', {fill: true, label: /before (?:provision for )?income tax/i}],
  ['is', /:(IncomeTaxExpenseBenefit|InvestmentIncomeOperatingTaxExpenseBenefit)$/, 'tax', {fill: true}],
  ['cf', /:(ShareBasedCompensation|AllocatedShareBasedCompensationExpense|RestrictedStockExpense)$/, 'sbc', {fill: true}],
  ['cf', /:(DepreciationDepletionAndAmortization(ExcludingLargeDispositions(ContinuingOperations)?)?|DepreciationAmortizationAndAccretionNet|DepreciationAndAmortization)$/, 'da', {fill: true}],
  // cash as the balance sheet shows it: the tagged figure can be the cash flow statement's, which counts cash held
  // for sale (TPB 2024: $48.9M against $46.2M on the face); the newest filing's row first (a recast balance sheet), and
  // a nil filled in where a filing has no such row is no figure
  ['bs', /:(Cash|CashAndCashEquivalentsAtCarryingValue)$/, 'cash', {unless: /:CashEquivalentsAtCarryingValue$/, nz: true, newest: true}],
  // held-to-maturity securities, which the data feed gives only as one total (uniQure holds its cash in them: $570M
  // current, $100M noncurrent at 3Q26); these only fill gaps
  ['bs', /:(DebtSecuritiesHeldToMaturityAmortizedCostAfterAllowanceForCreditLossCurrent|HeldToMaturitySecuritiesCurrent)$/, 'stInvest', {fill: true}],
  ['bs', /:(DebtSecuritiesHeldToMaturityAmortizedCostAfterAllowanceForCreditLossNoncurrent|HeldToMaturitySecuritiesNoncurrent)$/, 'ltInvest', {fill: true}],
  ['bs', /:(AccountsReceivableNetCurrent|ReceivablesNetCurrent)$/, 'receivables', {fill: true, zero: true}],
  ['bs', /:(InventoryNet)$/, 'inventory', {fill: true, zero: true}],
  // per-share figures and share counts don't add up over quarters, so only periods the statement shows itself fill
  ['is', /:(EarningsPerShareDiluted|EarningsPerShareBasicAndDiluted|IncomeLossFromContinuingOperationsPerDilutedShare)$/, 'epsDiluted', {fill: true, noDer: true}],
  ['is', /:(EarningsPerShareBasic|EarningsPerShareBasicAndDiluted)$/, 'epsBasic', {fill: true, noDer: true}],
  ['is', /:(WeightedAverageNumberOfDilutedSharesOutstanding|WeightedAverageNumberOfShareOutstandingBasicAndDiluted)$/, 'sharesDiluted', {fill: true, noDer: true}],
  // insurance lines a company shows only under one of its business groups (Berkshire's "Insurance and Other"): that
  // group's row, when it is the only one (never one of several segments)
  ['is', /:(PremiumsEarnedNet|PremiumsEarnedNetPropertyAndCasualty)$/, 'premiumsEarned', {fill: true, lone: true}],
  ['is', /:(PolicyholderBenefitsAndClaimsIncurredNet|IncurredClaimsPropertyCasualtyAndLiability|LiabilityForUnpaidClaimsAndClaimsAdjustmentExpenseIncurredClaims1)$/, 'lossesIncurred', {fill: true, lone: true}],
  ['is', /:(OtherUnderwritingExpense|InsuranceUnderwritingExpenses)$/, 'otherUwExp', {fill: true, lone: true}],
];
// A line the company reports in some periods but whose statement for another period has no such row was nil then
// (no buybacks that quarter, no debt that year): those periods get a reported zero, so every period has the line
// opt.cls: the traded share class's letter (Berkshire's B shares), whose per-share row fills a line shown only by class
const BS_TOTALS = new Set(['assets', 'currentAssets', 'liabilities', 'currentLiab', 'liabAndEquity', 'equity', 'equityTotal']);
export function reconcile(stm, asRep, opt = {}) {
  if (!stm?.data || !asRep) return {stm, fixes: []};
  const data = {...stm.data}, fixes = [];
  const held = new Set((stm.held || []).filter(h => !h.fixed).map(h => h.line + '|' + h.key));
  // the same transposed figures in the standardized lines (the data feed carries the filing's figures as filed),
  // only for a pair of lines the statements as reported show were swapped
  const fx = asRep.bs?.fixed;
  if (fx) {
    const lab = k => [...(stm.annual || []), ...(stm.quarters || [])].find(p => p.key === k)?.label || k;
    const ser = Object.fromEntries(Object.entries(data).map(([l, c]) => [l, Object.fromEntries(Object.entries(c || {}).filter(([, x]) => typeof x?.v === 'number').map(([k, x]) => [k, x.v]))]));
    // the statement row a standardized line follows: the same figure in at least two periods the row wasn't corrected in
    const rowOf = l => Object.keys(fx).find(r => Object.entries(asRep.bs.vals[r] || {}).filter(([k, v]) => !fx[r][k] && v && typeof ser[l][k] === 'number' && Math.abs(ser[l][k] - v) <= 0.005 * Math.abs(v)).length >= 2);
    const rows = {}; for (const l of Object.keys(ser)) { const r = rowOf(l); if (r) rows[l] = r; }
    const ok = (a, b) => rows[a] && rows[b] && Object.values(fx[rows[a]]).length && Object.keys(fx[rows[a]]).some(k => fx[rows[b]]?.[k]);
    for (const {a, b, p} of findSwaps(ser, ok)) { const va = data[a][p].v, vb = data[b][p].v;
      data[a] = {...data[a], [p]: {...data[a][p], v: vb, r: true}}; data[b] = {...data[b], [p]: {...data[b][p], v: va, r: true}};
      fixes.push({line: a, key: p, label: lab(p), was: va, now: vb, name: `swapped with ${b} in the company's filing`}, {line: b, key: p, label: lab(p), was: vb, now: va, name: `swapped with ${a} in the company's filing`}); }
  }
  // Quarters the data feed hasn't caught up to: each standardized line takes the statement row that matches it, sign
  // included, in the two latest periods both have, and that row's figure for the newer quarter
  const later = (asRep.laterQuarters || []).filter(q => !(stm.quarters || []).some(x => x.key === q.key));
  if (later.length) {
    stm = {...stm, quarters: [...(stm.quarters || []), ...later], lastPeriodEnd: later.at(-1).end};
    const rows = ['is', 'bs', 'cf'].flatMap(sk => (asRep[sk]?.rows || []).filter(x => !x.member && !x.abstract).map(x => ({sk, x})));
    for (const [line, cells] of Object.entries(stm.data)) {
      const both = Object.keys(cells).filter(k => typeof cells[k]?.v === 'number' && cells[k].v !== 0);
      for (const {sk, x} of rows) {
        const rv = asRep[sk].vals[x.key] || {}, ov = both.filter(k => typeof rv[k] === 'number' && rv[k] !== 0)
          .sort((a, b) => ((stm.quarters.find(q => q.key === b) || stm.annual.find(q => q.key === b))?.end || '').localeCompare((stm.quarters.find(q => q.key === a) || stm.annual.find(q => q.key === a))?.end || '')).slice(0, 2);
        if (ov.length < 2) continue;
        const sg = Math.sign(cells[ov[0]].v / rv[ov[0]]);
        if (!ov.every(k => Math.abs(sg * rv[k] - cells[k].v) <= 0.005 * Math.abs(cells[k].v))) continue;
        let put = false;
        const same = [x, ...rows.filter(y => y.sk === sk && y.x !== x && y.x.label.toLowerCase() === x.label.toLowerCase()).map(y => y.x)];
        for (const q of later) for (const y of same) { const v = asRep[sk].vals[y.key]?.[q.key];
          if (typeof v !== 'number' || typeof data[line]?.[q.key]?.v === 'number') continue;
          data[line] = {...(data[line] || {}), [q.key]: {v: sg * v, r: true, ...(asRep[sk].derived?.[y.key]?.[q.key] ? {d: true} : {})}}; put = true; }
        if (put) { fixes.push({line, key: later.map(q => q.key).join(', '), label: later.map(q => q.label).join(', '), was: null, now: null, name: `${x.label} (from the filing; the SEC data feed doesn't have it yet)`}); break; }
      }
    }
  }
  const lab = k => [...(stm.annual || []), ...(stm.quarters || [])].find(p => p.key === k)?.label || k;
  for (const [sk, re, line, o = {}] of FIX) {
    // the total rows (a company that changes tags over the years has one per tag, the newest filing's first); for a
    // filling line with no total (EPS shown only by share class), the common or Class A row
    const t = asRep[sk]; if (!t?.rows) continue;
    if (o.unless && t.rows.some(x => !x.member && o.unless.test(x.concept))) continue;
    const ok = x => re.test(x.concept) && (!o.label || o.label.test(x.label));
    const mains = t.rows.filter(x => !x.member && !x.abstract && ok(x));
    if (o.newest) mains.sort((a, b) => (a.nf ?? 0) - (b.nf ?? 0));   // the row of the newest filing first
    const cls = new RegExp(`class ${/^[A-Z]$/.test(opt.cls || '') ? opt.cls : 'a'}\\b`, 'i');
    const r = mains[0] || (o.fill ? (t.rows.find(x => x.member && ok(x) && cls.test(x.label))
        || (!opt.cls || opt.cls === 'A' ? t.rows.find(x => x.member && ok(x) && /common/i.test(x.label) && !/class [b-z]\b/i.test(x.label)) : null)) : null);
    // a line shown only under one business group: one row per tag (losses beside life and health benefits, added),
    // in the periods every one of them has a figure
    let one = null;
    if (!r && o.lone) {
      const ls = t.rows.filter(x => x.member && !x.abstract && ok(x)), cs = ls.map(x => x.concept);
      if (ls.length && new Set(cs).size === cs.length) {
        one = {label: ls[0].label, vals: {}, der: {}};
        for (const k of new Set(ls.flatMap(x => Object.keys(t.vals[x.key] || {})))) {
          const vs = ls.map(x => t.vals[x.key]?.[k]); if (!vs.every(v => typeof v === 'number')) continue;
          one.vals[k] = vs.reduce((a, b) => a + b, 0); if (ls.some(x => t.derived?.[x.key]?.[k])) one.der[k] = true;
        }
      }
    }
    // no total row in a period: the parts it is split into there (continuing and discontinued operations), added
    if (o.parts) {
      const ps = t.rows.filter(x => x.member && !x.abstract && ok(x) && o.parts.test(x.label.split(':').pop().trim()));
      for (const k of new Set(ps.flatMap(x => Object.keys(t.vals[x.key] || {})))) {
        const vs = ps.map(x => t.vals[x.key]?.[k]);
        if (!vs.some(v => typeof v === 'number') || mains.some(b => typeof t.vals[b.key]?.[k] === 'number') || typeof data[line]?.[k]?.v === 'number' || held.has(line + '|' + k)) continue;
        const v = vs.reduce((a, b) => a + (typeof b === 'number' ? b : 0), 0) * (o.neg ? -1 : 1);
        (data[line] = {...(data[line] || {})})[k] = {v, r: true, c: true, ...(ps.some(x => t.derived?.[x.key]?.[k]) ? {d: true} : {})};
        fixes.push({line, key: k, label: lab(k), was: null, now: v, name: (mains[0]?.label || line) + ', continuing and discontinued operations added'});
      }
    }
    if (o.zero && t?.vals && Object.values(data[line] || {}).some(c => typeof c?.v === 'number' && c.v !== 0)) {
      const pers = new Set(); for (const rv of Object.values(t.vals)) for (const [k, v] of Object.entries(rv || {})) if (typeof v === 'number') pers.add(k);
      for (const k of pers) {
        if (typeof data[line]?.[k]?.v === 'number' || mains.some(b => typeof t.vals[b.key]?.[k] === 'number' || t.derived?.[b.key]?.[k])) continue;
        data[line] = {...(data[line] || {}), [k]: {v: 0, r: true, z: true}};
        fixes.push({line, key: k, label: lab(k), was: null, now: 0, name: 'not in that period\'s statement'});
      } }
    if (!r && !one) continue;
    // a filling line also takes the common holders' breakdown row where the total isn't shown (older filings
    // that split distributions between common and preferred holders)
    const vals = one ? {...one.vals} : {...(t.vals[r.key] || {})}, der = one ? {...one.der} : {...(t.derived?.[r.key] || {})};
    for (const b of mains.slice(1)) for (const [k, v] of Object.entries(t.vals[b.key] || {})) if (vals[k] == null) { vals[k] = v; if (t.derived?.[b.key]?.[k]) der[k] = true; }
    if (o.fill && r) for (const b of t.rows.filter(x => x.member && x.concept === r.concept && /common/i.test(x.label) && !/class [b-z]\b/i.test(x.label)))
      for (const [k, v] of Object.entries(t.vals[b.key] || {})) if (vals[k] == null) { vals[k] = v; if (t.derived?.[b.key]?.[k]) der[k] = true; }
    let row = null;
    for (let [k, v] of Object.entries(vals)) {
      if ((der[k] && (!o.fill || o.noDer)) || typeof v !== 'number' || (o.nz && v === 0)) continue;
      // a figure the parser held back (a later filing restated the period but not this line): the statement as first
      // filed has only the old-basis figure, so it stays blank
      if (held.has(line + '|' + k)) continue;
      const cur = data[line]?.[k]?.v;
      if (o.fill && typeof cur === 'number') continue;
      if (o.neg) v = -v;
      if (typeof cur === 'number' && Math.abs(cur - v) <= Math.max(0.005 * Math.abs(v), 5e5)) continue;
      // a zero in the row doesn't overwrite a figure another row of the same statement shows for that period (Playboy's
      // ProfitLoss reads 0 for 2025 and 1Q24 while its NetIncomeLoss row shows the loss the data feed has)
      if (v === 0 && typeof cur === 'number' && cur !== 0 && t.rows.some(x => !x.member && x.key !== r?.key && typeof t.vals[x.key]?.[k] === 'number'
        && Math.abs(Math.abs(t.vals[x.key][k]) - Math.abs(cur)) <= Math.max(0.005 * Math.abs(cur), 5e5))) continue;
      // a balance-sheet total can't be zero while the company has assets: a zero there is a column the filing left
      // blank (Forgent Power's 10-Q read 0 for its liabilities and equity at June 2026, a quarter before its listing)
      if (v === 0 && typeof cur === 'number' && cur !== 0 && sk === 'bs' && BS_TOTALS.has(line)) continue;
      row ||= (data[line] = {...(data[line] || {})});
      row[k] = der[k] ? {v, r: true, d: true} : {v, r: true};
      fixes.push({line, key: k, label: lab(k), was: typeof cur === 'number' ? cur : null, now: v, name: (r || one).label});
    }
  }
  // D&A the company tags with its own concept (Carvana; Turning Point Brands from 2024): the cash flow statement's
  // row, by its label, for the periods the standard tags leave empty. Where that row is "depreciation and other
  // amortization", the amortization of intangibles row beside it is added, so EBITDA adds back the same as before.
  {
    const t = asRep.cf, rows = (t?.rows || []).filter(x => !x.member && !x.abstract && !/^us-gaap:/.test(x.concept) && /:Depreciation\w*$/i.test(x.concept)
      && /^depreciation(?:,|\s+and|\s*&)?\s*(?:other\s+|depletion\s+and\s+)?amortization(?:\s+expense)?(?:\s+from\s+continuing\s+operations)?$/i.test(x.label.trim()))
      .sort((a, b) => (a.nf ?? 0) - (b.nf ?? 0));   // the newest filing's row first (it carries any recast)
    // the statement shows no standard D&A row, so a tagged D&A figure came from elsewhere (Rayonier's tag adds the timber
    // depleted in large land sales: $249.4M for 2023 against $158.2M on the cash flow statement); the statement's row wins
    // (only where the row is labeled continuing operations, or is the older row the company later split that way,
    // as Rayonier's is: its standard tag adds depletion from large timberland sales. Entravision's row includes its
    // discontinued operations and stays out, and elsewhere a standard tag's figure stays)
    const own = rows.length && !(t?.rows || []).some(x => !x.member && /^us-gaap:Depreciation/.test(x.concept));
    const intang = (t?.rows || []).find(x => !x.member && !x.abstract && /:AmortizationOfIntangibleAssets$/.test(x.concept));
    const filled = [];
    // periods whose income statement a later filing recast (discontinued operations): there the company's own row,
    // from that filing on, replaces a tagged figure from the filing before (TPB 2022-23, without the business sold)
    // (only where the cash flow statement shows operating cash flow from continuing operations, so its adjustments are
    // those of the business kept; Entravision's D&A row includes the discontinued operations and stays out)
    const contOnly = (t?.rows || []).some(x => !x.member && /:NetCashProvidedByUsedInOperatingActivitiesContinuingOperations$/.test(x.concept));
    const recast = new Set(), near = (a, b) => Math.abs(Date.parse(a) - Date.parse(b)) <= 10 * 864e5;
    if (contOnly && rows.every(r => !/discontinued/i.test(r.concept + ' ' + r.label))) for (const g of (stm.restated || []).filter(g => g.line === 'revenue')) for (const c of g.changes) {
      const days = (Date.parse(c.end) - Date.parse(c.start)) / 864e5;
      for (const a of stm.annual || []) if (days > 340 && near(a.end, c.end) && near(a.start, c.start)) recast.add(a.key);
      for (const q of stm.quarters || []) if (days > 75 && days < 105 && near(q.end, c.end)) recast.add(q.key);
    }
    for (const r of rows) for (const [k, v0] of Object.entries(t.vals[r.key] || {})) {
      if (typeof v0 !== 'number' || held.has('da|' + k) || filled.includes(k)) continue;
      const was = data.da?.[k]?.v;
      const mine = own && (/continuing operations/i.test(r.label) || t.rows.some(x => x.concept === r.concept + 'ContinuingOperations'));
      if (typeof was === 'number' && !((recast.has(k) || mine) && !t.derived?.[r.key]?.[k] && v0 !== 0)) continue;
      const other = /other\s+amortization/i.test(r.label), add = other ? t.vals[intang?.key]?.[k] : 0;
      if (other && typeof add !== 'number') continue;
      const der = t.derived?.[r.key]?.[k] || (other && t.derived?.[intang.key]?.[k]);
      if (typeof was === 'number' && Math.abs(was - v0 - add) <= Math.max(0.005 * Math.abs(v0 + add), 5e5)) continue;
      (data.da = {...(data.da || {})})[k] = {v: v0 + add, r: true, ...(der ? {d: true} : {}), ...(other ? {c: true} : {})};
      filled.push(k);
    }
    if (filled.length) fixes.push({line: 'da', key: filled.join(', '), label: filled.map(lab).join(', '), was: null, now: null,
      name: rows[0].label + (/other\s+amortization/i.test(rows[0].label) ? ' + ' + intang.label.toLowerCase() : '') + ' (the company\'s own tag)'});
  }
  // Debt as the balance sheet shows it: the current portion and the long-term debt rows on its face win over tags
  // read from the debt note (Carvana tags the note's current portion without finance leases, and its total as the
  // principal maturities, before issuance costs). Where the debt total then disagrees with the two, the two are it.
  {
    const t = asRep.bs, face = (re, not) => (t?.rows || []).find(x => !x.member && !x.abstract && x.kind === 'm' && re.test(x.label.trim()) && !(not && not.test(x.label)));
    const cur = face(/^current (?:portion|maturities|installments) of long[- ]term (?:debt|borrowings)\b/i, /lease|related part/i);
    const non0 = face(/^long[- ]term (?:debt|borrowings)(?:, net)?(?:,|\s)*(?:net of|less|excluding|excluding the) (?:the )?current (?:portion|maturities|installments)\b/i, /lease|related part/i);
    // ("notes payable and long-term debt" or plain "long-term debt" below total current liabilities is the noncurrent part)
    const rows = (t?.rows || []).filter(x => !x.member && !x.abstract), tcl = rows.findIndex(x => /:LiabilitiesCurrent$/.test(x.concept));
    const non = non0 || (tcl >= 0 && rows.slice(tcl + 1).find(x => x.kind === 'm' && /^(?:notes payable and )?long[- ]term (?:debt|borrowings)(?:, net)?$/i.test(x.label.replace(/\s*\((?:note|notes)\s[\w ,and]+\)\s*$/i, '').trim())
      && /:(LongTermDebtNoncurrent|LongTermNotesPayable|LongTermDebtAndCapitalLeaseObligations)$/.test(x.concept)));
    const fixed = new Set(Object.keys(non ? t.vals[non.key] || {} : {}).filter(k => typeof t.vals[non.key][k] === 'number' && t.vals[non.key][k] !== 0));
    for (const [r, line] of [[cur, 'debtCurrent'], [non, 'debtNoncurrent']]) if (r) for (const [k, v] of Object.entries(t.vals[r.key] || {})) {
      if (typeof v !== 'number' || held.has(line + '|' + k)) continue;
      const was = data[line]?.[k]?.v;
      if (typeof was === 'number' && Math.abs(was - v) <= Math.max(0.0005 * Math.abs(v), 5e5)) continue;
      (data[line] = {...(data[line] || {})})[k] = {v, r: true};
      fixes.push({line, key: k, label: lab(k), was: typeof was === 'number' ? was : null, now: v, name: r.label});
      fixed.add(k);
    }
    for (const k of fixed) {
      // no current portion on the face or tagged for the date: none (TPB 2025, all of its notes long-term)
      const a = data.debtCurrent?.[k]?.v ?? (cur && typeof t.vals[cur.key]?.[k] !== 'number' ? 0 : undefined), b = data.debtNoncurrent?.[k]?.v, tot = data.debtTotal?.[k]?.v;
      if (typeof a !== 'number' || typeof b !== 'number' || typeof tot !== 'number' || Math.abs(tot - a - b) <= Math.max(0.0005 * Math.abs(a + b), 5e5)) continue;
      data.debtTotal = {...data.debtTotal, [k]: {v: a + b, r: true, c: true}};
      fixes.push({line: 'debtTotal', key: k, label: lab(k), was: tot, now: a + b, name: `${cur?.label || 'current portion'} + ${non?.label || 'long-term debt'} (the balance sheet)`});
    }
  }
  // A lender that shows its loans on the balance sheet only by kind (card loans, card receivables, other loans),
  // net of reserves, with no total: the kinds added up, leaving out a kind that is itself the sum of others
  let loansNet = false;
  // (only after the last period the loan total is tagged, as when a lender stopped tagging it)
  const endOf = k => [...(stm.annual || []), ...(stm.quarters || [])].find(p => p.key === k)?.end || '';
  const lastLoans = Object.entries(data.loans || {}).filter(([, c]) => typeof c?.v === 'number').map(([k]) => endOf(k)).sort().at(-1) || '';
  if (Object.values(data.nii || {}).some(c => typeof c?.v === 'number')) {
    const t = asRep.bs, parts = (t?.rows || []).filter(x => x.member && !x.abstract && /:(NotesReceivableNet|LoansAndLeasesReceivableNetReportedAmount|FinancingReceivableExcludingAccruedInterestAfterAllowanceForCreditLoss)$/.test(x.concept));
    const pers = new Set(parts.flatMap(x => Object.keys(t.vals[x.key] || {})));
    for (const k of pers) {
      if (endOf(k) <= lastLoans || typeof data.loans?.[k]?.v === 'number') continue;
      const vs = parts.map(x => t.vals[x.key]?.[k]).filter(v => typeof v === 'number' && v > 0);
      if (!vs.length) continue;
      const sub = (i) => { const rest = vs.filter((_, j) => j !== i); for (let m = 1; m < 1 << rest.length; m++) { if ((m & (m - 1)) === 0) continue; let s = 0; rest.forEach((v, j) => { if (m >> j & 1) s += v; }); if (Math.abs(s - vs[i]) <= 0.001 * vs[i]) return true; } return false; };
      const v = vs.filter((_, i) => !sub(i)).reduce((a, b) => a + b, 0);
      (data.loans = {...(data.loans || {})})[k] = {v, r: true, c: true};
      loansNet = true;
      fixes.push({line: 'loans', key: k, label: lab(k), was: null, now: v, name: 'loans by kind, added up (net of reserves)'});
    }
  }
  const out = fixes.length ? {...stm, data, ...(loansNet ? {loansNet: true} : {})} : stm;
  return {stm: afterFill(out), fixes};
}

// After the statements fill in: pretax where only net income and tax are there, and the fourth quarter's per-share
// figures (a 10-K gives the year, not the quarter)
function afterFill(p) {
  if (!p?.data) return p;
  const cell = (r, k) => r?.[k]?.v ?? r?.[k];
  const ends = Object.fromEntries([...(p.annual || []), ...(p.quarters || [])].map(x => [x.key, x.end || '']));
  let data = p.data;
  // pretax = net income (with noncontrolling interests) + tax, only where that sum matches pretax in the latest
  // periods that have all three (a BDC's "pretax" is income before gains, so the sum isn't it)
  { const pt = data.pretax || {}, t = data.netIncomeTotal || {}, x = data.tax || {};
    const all3 = Object.keys(pt).filter(k => num(cell(pt, k)) && num(cell(t, k)) && num(cell(x, k))).sort((a, b) => (ends[a] < ends[b] ? -1 : 1)).slice(-3);
    if (all3.length >= 2 && all3.every(k => Math.abs(cell(pt, k) - cell(t, k) - cell(x, k)) <= Math.max(0.005 * Math.abs(cell(pt, k)), 5e5))) {
      const add = Object.keys(t).filter(k => !num(cell(pt, k)) && num(cell(t, k)) && num(cell(x, k)));
      if (add.length) data = {...data, pretax: {...pt, ...Object.fromEntries(add.map(k => [k, {v: cell(t, k) + cell(x, k), c: true}]))}}; } }
  // net income with noncontrolling interests: where the statements show none (no such line in the balance sheet at
  // that date, and the line already equals net income in its latest periods), it is net income
  { const t = data.netIncomeTotal || {}, n = data.netIncome || {}, nci = data.nci || {};
    const both = Object.keys(t).filter(k => num(cell(t, k)) && num(cell(n, k))).sort((a, b) => (ends[a] < ends[b] ? -1 : 1)).slice(-3);
    if (both.length >= 2 && both.every(k => Math.abs(cell(t, k) - cell(n, k)) <= Math.max(0.005 * Math.abs(cell(n, k)), 5e5))) {
      const add = Object.keys(n).filter(k => num(cell(n, k)) && !num(cell(t, k)) && !cell(nci, k) && ends[k] >= '2015');
      if (add.length) data = {...data, netIncomeTotal: {...t, ...Object.fromEntries(add.map(k => [k, {v: cell(n, k), c: true}]))}}; } }
  // ...and where it is net income before preferred dividends (a bank with preferred stock, JPMorgan's), the company's
  // own net income line before them fills the periods outside the statements read
  { const t = data.netIncomeTotal || {}, n = data.netIncomeParent || {}, nci = data.nci || {};
    const both = Object.keys(t).filter(k => num(cell(t, k)) && num(cell(n, k))).sort((a, b) => (ends[a] < ends[b] ? -1 : 1)).slice(-3);
    if (both.length >= 2 && both.every(k => Math.abs(cell(t, k) - cell(n, k)) <= Math.max(0.005 * Math.abs(cell(n, k)), 5e5))) {
      const add = Object.keys(n).filter(k => num(cell(n, k)) && !num(cell(t, k)) && !cell(nci, k) && ends[k] >= '2015');
      if (add.length) data = {...data, netIncomeTotal: {...t, ...Object.fromEntries(add.map(k => [k, {v: cell(n, k), c: true}]))}}; } }
  // Q4 diluted shares = 4 × the year's − the first three quarters' (kept when within 10% of the third quarter's), and
  // Q4 EPS = Q4 net income ÷ those shares
  { const sd = {...(data.sharesDiluted || {})}, eps = {...(data.epsDiluted || {})}, ni = data.netIncome || {}; let ch = false;
    for (const a of p.annual || []) {
      const q = [1, 2, 3, 4].map(n => `Q${n}-${a.fy}`); if (!q.every(k => k in ends)) continue;
      const fy = cell(sd, a.key), s3 = q.slice(0, 3).map(k => cell(sd, k));
      if (!num(cell(sd, q[3])) && num(fy) && s3.every(num)) { const v = 4 * fy - s3[0] - s3[1] - s3[2];
        if (v > 0 && Math.abs(v / s3[2] - 1) <= 0.1) { sd[q[3]] = {v, c: true}; ch = true; }
        // a year whose diluted count isn't the average of its quarters (shares that convert only when dilutive):
        // the fourth quarter takes the third's count
        else if (s3[2] > 0) { sd[q[3]] = {v: s3[2], c: true, q3: true}; ch = true; } }
      if (!num(cell(eps, q[3])) && num(cell(ni, q[3])) && num(cell(sd, q[3])) && cell(sd, q[3]) > 0) { eps[q[3]] = {v: cell(ni, q[3]) / cell(sd, q[3]), c: true}; ch = true; }
    }
    if (ch) data = {...data, sharesDiluted: sd, epsDiluted: eps}; }
  // diluted shares a quarter's statement leaves out (shown only in a note): net income ÷ diluted EPS
  { const sd = {...(data.sharesDiluted || {})}, eps = data.epsDiluted || {}, ni = data.netIncome || {}; let ch = false;
    for (const q of p.quarters || []) { const e = cell(eps, q.key), n = cell(ni, q.key);
      if (!num(cell(sd, q.key)) && num(e) && Math.abs(e) >= 0.01 && num(n) && n / e > 0) { sd[q.key] = {v: n / e, c: true}; ch = true; } }
    if (ch) data = {...data, sharesDiluted: sd}; }
  return data === p.data ? p : {...p, data};
}

const num = v => typeof v === 'number' && isFinite(v);
// A bank that tags total net revenue and noninterest income but not net interest income (Ally, say): NII is the difference
export function withDerived(p, type) {
  if (!p?.data) return p;
  // No noncontrolling interests (net income with them equals net income wherever both are tagged): the periods
  // that tag only net income get the same figure for the total, so the line runs through every period
  // (judged on the latest three periods with both, so an interest sold years ago doesn't block it); filled only after them
  const ends = Object.fromEntries([...(p.annual || []), ...(p.quarters || [])].map(x => [x.key, x.end || '']));
  { const t = p.data.netIncomeTotal || {}, n = p.data.netIncome || {}, cell = (r, k) => r[k]?.v ?? r[k];
    const both = Object.keys(t).filter(k => num(cell(t, k)) && num(cell(n, k))).sort((a, b) => (ends[a] < ends[b] ? -1 : ends[a] > ends[b] ? 1 : 0)).slice(-3);
    if (both.length >= 2 && both.every(k => Math.abs(cell(t, k) - cell(n, k)) <= Math.max(0.005 * Math.abs(cell(n, k)), 5e5))) {
      const after = ends[both.at(-1)] || '';
      const add = Object.keys(n).filter(k => num(cell(n, k)) && !num(cell(t, k)) && (ends[k] || '') > after);
      if (add.length) p = {...p, data: {...p.data, netIncomeTotal: {...t, ...Object.fromEntries(add.map(k => [k, {v: cell(n, k), c: true}]))}}}; } }
  // Shares outstanding on another basis from EPS (a depositary receipt: Nintendo's EPS is per ADR, a quarter of a share,
  // while shares outstanding count ordinary shares): when diluted shares are the same whole multiple of shares outstanding
  // in every year with both, shares outstanding are restated on the EPS basis so the two lines agree
  { const so = p.data.sharesOut || {}, sd = p.data.sharesDiluted || {}, cell = (r, k) => r[k]?.v ?? r[k];
    const ks = Object.keys(so).filter(k => /^FY/.test(k) && num(cell(so, k)) && cell(so, k) > 0 && num(cell(sd, k)));
    const rs = ks.map(k => cell(sd, k) / cell(so, k)), n = rs.length ? Math.round(rs[0]) : 0;
    if (ks.length >= 2 && n >= 2 && rs.every(r => Math.abs(r - n) / n < 0.03))
      { const re = r => Object.fromEntries(Object.entries(r || {}).map(([k, c]) => [k, num(cell(r, k)) ? {v: cell(r, k) * n, c: true} : c]));
      const sh = ['shRepurchased', 'shIssOptions', 'shIssAwards', 'shIssEspp', 'shIssConvert', 'shIssAcq', 'shIssNew'].filter(l => p.data[l]);
      p = {...p, sharesBasis: n, data: {...p.data, sharesOut: re(so), ...Object.fromEntries(sh.map(l => [l, re(p.data[l])]))}}; } }
  if (type !== 'bank') return p;
  const has = n => Object.keys(p.data[n] || {}).length > 0;
  // A bank's revenue is net interest income plus noninterest income, as the model forecasts it; a revenue tag that
  // covers only part of it (American Express tags its fee revenue alone) gives way to the sum
  if (has('nii') && has('nonIntIncome')) {
    const rev = {...(p.data.revenue || {})}; let ch = false;
    for (const [k, c] of Object.entries(p.data.nii)) { const a = c?.v ?? c, f = p.data.nonIntIncome[k]?.v ?? p.data.nonIntIncome[k], r = rev[k]?.v ?? rev[k];
      if (num(a) && num(f) && !(num(r) && Math.abs(r - (a + f)) <= 0.01 * Math.abs(a + f))) { rev[k] = {v: a + f, c: true}; ch = true; } }
    return ch ? {...p, data: {...p.data, revenue: rev}} : p;
  }
  if (has('nii') || !has('revenue') || !has('nonIntIncome')) return p;
  const nii = {};
  for (const [k, c] of Object.entries(p.data.revenue)) { const r = c?.v ?? c, f = p.data.nonIntIncome[k]?.v ?? p.data.nonIntIncome[k]; if (num(r) && num(f)) nii[k] = {v: r - f, c: true}; }
  return {...p, data: {...p.data, nii}};
}

// The 10-Ks and 10-Qs a company has filed, from its XBRL facts (each fact names the filing it came from).
// For companies whose filing list runs to dozens of pages (big banks' note offerings), this is the cheap
// way to find reports older than the recent list.
export function periodicFromFacts(facts) {
  const ns = (facts?.facts || facts) || {}, out = new Map();
  for (const tag of ['us-gaap:Assets', 'ifrs-full:Assets', 'us-gaap:LiabilitiesAndStockholdersEquity', 'dei:EntityCommonStockSharesOutstanding']) {
    const [n, t] = tag.split(':');
    for (const arr of Object.values(ns[n]?.[t]?.units || {})) for (const f of arr) {
      if (!f.accn || !/^(10-K|10-KT|10-Q|20-F|40-F)$/.test(f.form || '')) continue;
      const o = out.get(f.accn) || {form: f.form, date: f.filed, acc: f.accn, period: f.end};
      if (f.end > o.period) o.period = f.end;
      out.set(f.accn, o);
    }
  }
  return [...out.values()].sort((a, b) => b.date.localeCompare(a.date));
}

// Two figures a company transposed in its own filing (Clear Secure's June 2024 10-Q put its 630M of
// marketable securities on the receivables line and its 1M of receivables on the securities line). A pair
// is swapped at a period when each figure is 20 times off its own line's usual level and within 3 times of
// the other line's. series: {name: {period: value}}. Returns [{a, b, p}].
export function findSwaps(series, ok = () => true) {
  const med = xs => { const s = [...xs].sort((x, y) => x - y); return s.length ? s[s.length >> 1] : null; };
  const names = Object.keys(series).filter(n => Object.values(series[n] || {}).filter(v => typeof v === 'number' && v > 0).length >= 5);
  const off = (v, m) => v / m > 20 || m / v > 20, near = (v, m) => v / m <= 3 && m / v <= 3;
  const out = [], done = new Set();
  for (const a of names) for (const p of Object.keys(series[a])) {
    const va = series[a][p]; if (!(va > 0) || done.has(a + '|' + p)) continue;
    const ma = med(Object.entries(series[a]).filter(([k, v]) => k !== p && v > 0).map(([, v]) => v));
    if (!ma || !off(va, ma)) continue;
    for (const b of names) { if (b === a || done.has(b + '|' + p) || !ok(a, b)) continue;
      const vb = series[b][p]; if (!(vb > 0)) continue;
      const mb = med(Object.entries(series[b]).filter(([k, v]) => k !== p && v > 0).map(([, v]) => v));
      if (mb && off(vb, mb) && near(va, mb) && near(vb, ma)) { out.push({a, b, p}); done.add(a + '|' + p); done.add(b + '|' + p); break; } }
  }
  return out;
}
