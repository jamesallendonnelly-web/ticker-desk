// Berkshire Hathaway, the way its shareholder letters value it (docs/berkshire.md). Pure functions: readers for the
// figures Berkshire states only in its 10-K and 10-Q text (after-tax earnings by business, float), run at build time,
// and the yardsticks the letters use, worked out on the page.
const num = v => typeof v === 'number' && Number.isFinite(v);
const MONTHS = {january: 1, february: 2, march: 3, april: 4, may: 5, june: 6, july: 7, august: 8, september: 9, october: 10, november: 11, december: 12};
const iso = s => { const m = String(s).match(/([A-Za-z]+)\s+(\d{1,2}),\s*(\d{4})/); if (!m || !MONTHS[m[1].toLowerCase()]) return null; return `${m[3]}-${String(MONTHS[m[1].toLowerCase()]).padStart(2, '0')}-${m[2].padStart(2, '0')}`; };

// A table's columns from the words above its first row: "Third Quarter First Nine Months 2026 2025 2026 2025" (the
// quarter and the year to date, each with the year before) or "2025 2024 2023" (fiscal years)
function colsOf(head) {
  const qm = head.match(/(First|Second|Third|Fourth) Quarter/i), years = (head.match(/\b(?:19|20)\d\d\b/g) || []).map(Number);
  if (!qm) return years.map(year => ({kind: 'FY', year}));
  const q = {first: 1, second: 2, third: 3, fourth: 4}[qm[1].toLowerCase()], ys = years.slice(0, 2);
  return [...ys.map(year => ({kind: 'Q', year, q})), ...(q > 1 && /Months/i.test(head) ? years.slice(2, 4).map(year => ({kind: 'YTD', year, q})) : [])];
}
const figs = (body, n) => (body.match(/\(\s*[\d,]+\s*\)|[\d,]*\d|–/g) || []).slice(0, n).map(x => x === '–' ? 0 : (/\(/.test(x) ? -1 : 1) * +x.replace(/[(),\s]/g, ''));

// The MD&A table "Net earnings attributable to Berkshire shareholders … disaggregated in the table that follows",
// after tax and after noncontrolling interests, in millions. The 10-K gives three years; a 10-Q gives the quarter and
// the year to date, each with the year before. Returns {cols: [{kind: 'FY'|'Q'|'YTD', year, q}], rows: {key: [v…]}}.
const ROWS = [
  ['uw', /Insurance\s*[–-]\s*underwriting/i],
  ['inv', /Insurance\s*[–-]\s*investment income/i],
  ['bnsf', /\bBNSF\b/],
  ['bhe', /Berkshire Hathaway Energy|\bBHE\b/],
  ['msr', /Manufacturing, service and retailing/i],
  ['gains', /Investment (?:and derivative (?:contract )?)?gains(?: \(losses\))?/i],
  ['impair', /Other-than-temporary impairments? of [^0-9(–]*/i],
  ['other', /\bOther\b(?!-than)/],
  ['ni', /Net earnings attributable to Berkshire shareholders/i],
];
export const AT_LABELS = {uw: 'Insurance underwriting', inv: 'Insurance investment income', bnsf: 'BNSF', bhe: 'BHE', msr: 'Manufacturing, service and retailing',
  gains: 'Investment gains', impair: 'Impairments of investments', other: 'Other', ni: 'Net earnings'};
// Names for the segments in the two-column yardstick's second column
export const PRE_LABELS = {burlingtonnorthernsantafecorporation: 'BNSF', berkshirehathawayenergycompany: 'BHE', manufacturingbusinesses: 'Manufacturing',
  serviceretailingbusinesses: 'Service and retailing', mclanecompany: 'McLane', pilottravelcentersllc: 'Pilot'};
export function afterTaxFromText(t) {
  const s0 = String(t || ''), at = s0.search(/disaggregated in the table that follows/i);
  if (at < 0) return null;
  const s = s0.slice(at, at + 4000).replace(/[|$/]/g, ' ').replace(/\s+/g, ' ');
  const head = s.slice(0, s.search(ROWS[0][1]));
  if (!head) return null;
  const cols = colsOf(head);
  if (!cols.length) return null;
  // each row's figures sit between its label and the next row's label
  let pos = 0; const found = [];
  for (const [k, re] of ROWS) { const m = s.slice(pos).match(re); if (!m) continue; const i = pos + m.index; found.push({k, i, j: i + m[0].length}); pos = i + m[0].length; if (k === 'ni') break; }
  const rows = {};
  found.forEach((f, n) => {
    const body = s.slice(f.j, n + 1 < found.length ? found[n + 1].i : f.j + 200);
    const vals = figs(body, cols.length);
    if (vals.length === cols.length) rows[f.k] = vals.map(v => v * 1e6);
  });
  return rows.ni && rows.uw ? {cols, rows} : null;
}

// The MD&A table of pre-tax underwriting earnings by insurance group ("Pre-tax underwriting earnings: GEICO … BH
// Primary … BHRG … Pre-tax underwriting earnings …"), in dollars, the columns as in afterTaxFromText. The cost of
// float the filings and letters use is this pre-tax figure against float.
export function uwPretaxFromText(t) {
  const s0 = String(t || ''), at = s0.search(/Pre-tax underwriting earnings:/i);
  if (at < 0) return null;
  const s = s0.slice(Math.max(0, at - 300), at + 2500).replace(/[|$/]/g, ' ').replace(/\s+/g, ' ');
  const k = s.search(/Pre-tax underwriting earnings:/i), cols = colsOf(s.slice(0, k).split(/\(dollars in millions\)\.?/i).pop());
  if (!cols.length) return null;
  const b = s.slice(k + 30), rows = {};
  for (const [key, re, nx] of [['geico', /\bGEICO\b/, /BH Primary/], ['primary', /BH Primary/, /\bBHRG\b/], ['bhrg', /\bBHRG\b/, /Pre-tax underwriting earnings/i], ['total', /Pre-tax underwriting earnings/i, /Income taxes/i]]) {
    const m = b.match(re); if (!m) continue; const rest = b.slice(m.index + m[0].length), e = rest.search(nx);
    const v = figs(e > 0 ? rest.slice(0, e) : rest.slice(0, 120), cols.length); if (v.length === cols.length) rows[key] = v.map(x => x * 1e6);
  }
  return rows.total ? {cols, rows} : null;
}

// Equity securities at cost and at market: the note "Investments in equity securities are summarized as follows (in
// millions)", then columns of cost, net unrealized gains and fair value at <date> … $ cost $ gains $ fair value", the first date's
// totals, in dollars. The 2018 letter values the stocks net of the tax on selling them, which is the tax on these gains.
export function eqGainsFromText(t) {
  const s0 = String(t || ''), at = s0.search(/Investments in equity securities are summarized/i);
  if (at < 0) return null;
  const s = s0.slice(at, at + 3000).replace(/[|]/g, ' ').replace(/\s+/g, ' ');
  const end = iso(s); if (!end) return null;
  // the rows by industry, then their total: the first set of three that adds up the sets before it
  const v = x => (/\(/.test(x) ? -1 : 1) * +x.replace(/[(),$\s]/g, '') * 1e6;
  const tr = [...s.matchAll(/\$?\s*(\(?[\d,]{3,}\)?)\s+\$?\s*(\(?[\d,]{3,}\)?)\s+\$?\s*(\(?[\d,]{3,}\)?)(?![\d,])/g)].map(m => [v(m[1]), v(m[2]), v(m[3])]);
  for (let i = 2; i < tr.length; i++) {
    const sum = [0, 1, 2].map(j => tr.slice(0, i).reduce((a, r) => a + r[j], 0));
    if (sum.every((x, j) => Math.abs(x - tr[i][j]) <= 3e6)) { const [cost, gains, fv] = tr[i]; return Math.abs(cost + gains - fv) <= 2e6 ? {end, cost, gains, fv} : null; }
  }
  return null;
}

// Float as the filing states it ("Float was approximately $176 billion at December 31, 2025, $171 billion at …"),
// newest first, in dollars.
export function floatFromText(t) {
  const s = String(t || '').replace(/\s+/g, ' '), out = new Map();
  for (const m of s.matchAll(/Float was approximately ((?:,? (?:and )?\$[\d.]+ billion at [A-Z][a-z]+ \d{1,2}, \d{4})+|\$[\d.]+ billion at [A-Z][a-z]+ \d{1,2}, \d{4}(?:(?:,| and|, and) \$[\d.]+ billion at [A-Z][a-z]+ \d{1,2}, \d{4})*)/g))
    for (const x of m[1].matchAll(/\$([\d.]+) billion at ([A-Z][a-z]+ \d{1,2}, \d{4})/g)) { const d = iso(x[2]); if (d && !out.has(d)) out.set(d, +x[1] * 1e9); }
  for (const m of s.matchAll(/float has increased from approximately \$([\d.]+) billion at the end of (\d{4}) to approximately \$([\d.]+) billion at the end of (\d{4})/gi)) {
    for (const [v, y] of [[m[1], m[2]], [m[3], m[4]]]) { const d = `${y}-12-31`; if (!out.has(d)) out.set(d, +v * 1e9); }
  }
  return [...out].map(([end, v]) => ({end, v})).sort((a, b) => b.end.localeCompare(a.end));
}

// ---------- the yardsticks, worked out on the page ----------
// Each part names the letter it comes from (docs/berkshire.md). All amounts in dollars; per share means per Class B
// share (a Class A share is 1,500 B).
export const OP_KEYS = ['uw', 'inv', 'bnsf', 'bhe', 'msr', 'other'];
// The 2005-2015 letters' two yardsticks, per Class A share: investments, and pre-tax earnings of the businesses other
// than insurance and investments (2015: including underwriting). Decades from the 2010 letter, then each year's update.
export const TWO_COL_HIST = [
  {y: 1970, inv: 66, pre: 2.87, src: 2010}, {y: 1980, inv: 754, pre: 19.01, src: 2010}, {y: 1990, inv: 7798, pre: 102.58, src: 2010},
  {y: 2000, inv: 50229, pre: 918.66, src: 2010}, {y: 2010, inv: 94730, pre: 5926.04, src: 2010}, {y: 2011, inv: 98366, pre: 6990, src: 2011},
  {y: 2012, inv: 113786, pre: 8085, src: 2012}, {y: 2013, inv: 129253, pre: 9116, src: 2013}, {y: 2014, inv: 140123, pre: 10847, src: 2014},
  {y: 2015, inv: 159794, pre: 12304, src: 2015, uw: true},
];
// Combined ratio averages the 2025 letter gives (Abel): 5, 10 and 20 years to 2025
export const CR_AVG = {y5: 0.907, y10: 0.930, y20: 0.922, at: 2025, src: 2025};
export const CASH_FLOOR = 30e9;   // 2021 letter; the 3Q26 10-Q makes it the floor for buybacks
export const GAINS_TAX = 0.21;    // 2018 letter: the federal rate on gains, at which the deferred tax on the stocks is accrued

const sumQ = (r, end) => {   // the four quarters to `end` of a segment row, or null
  const ks = Object.keys(r?.Q || {}).filter(k => k <= end).sort().slice(-4);
  if (ks.length < 4 || Date.parse(end) - Date.parse(ks[0]) > 300 * 864e5) return null;
  return ks.reduce((s, k) => s + r.Q[k], 0);
};
const lastOf = o => { const ks = Object.keys(o || {}).sort(); return ks.length ? {k: ks.at(-1), v: o[ks.at(-1)]} : null; };

// co: the page (co.brk read at build time). m: the five-year model. shares: fully diluted B-equivalent shares today.
// seg: the flattened segment blocks. rf: the 10-year Treasury yield.
export function brkValue(co, {m, shares, price, seg, rf} = {}) {
  const b = co?.brk; if (!b?.k?.rows) return null;
  const K = b.k, Q = b.q, ky = K.cols.map(c => c.year);
  // LTM = the 10-K year + this year to date − last year to date, when the 10-Q is the year after the 10-K
  const ytd = Q?.cols ? [Q.cols.findIndex(c => c.kind === 'YTD' && c.year === ky[0] + 1), Q.cols.findIndex(c => c.kind === 'YTD' && c.year === ky[0])] : [-1, -1];
  const hasL = ytd[0] >= 0 && ytd[1] >= 0;
  const fyIdx = ky.map((y, i) => i).reverse();   // oldest first: time runs left to right
  const qEnd = hasL ? `${ky[0] + 1}-${String(Q.cols[ytd[0]].q * 3).padStart(2, '0')}-${Q.cols[ytd[0]].q === 1 || Q.cols[ytd[0]].q === 4 ? '31' : '30'}` : null;
  const cols = [...fyIdx.map(i => ({key: 'FY' + ky[i], label: 'FY' + String(ky[i]).slice(-2), end: `${ky[i]}-12-31`, fy: ky[i]})),
    ...(hasL ? [{key: 'LTM', label: `LTM ${Q.cols[ytd[0]].q}Q${String(ky[0] + 1).slice(-2)}`, end: qEnd, ltm: true}] : [])];
  const series = (rows, k) => { const r = rows?.[k]; if (!r) return cols.map(() => null);
    return cols.map(c => c.ltm ? null : r[ky.indexOf(c.fy)]); };
  const ltmOf = (KR, QR, k) => { const a = KR?.[k], q = QR?.[k]; return a && q && hasL ? a[0] + q[ytd[0]] - q[ytd[1]] : null; };
  // After-tax earnings by business (letters 2017, 2018, 2022, 2024; Abel 2025: "the best measure")
  const at = {};
  for (const k of [...OP_KEYS, 'gains', 'impair', 'ni']) { const s = series(K.rows, k); if (hasL) s[s.length - 1] = ltmOf(K.rows, Q.rows, k); at[k] = s; }
  at.op = cols.map((c, i) => OP_KEYS.every(k => num(at[k][i])) ? OP_KEYS.reduce((s, k) => s + at[k][i], 0) : null);
  // Average B-equivalent shares in each year, from the model's net income and EPS per B share
  const L = (n, key) => m?.lines?.[n]?.[key]?.v;
  const sh = cols.map(c => { const ni = L('netIncome', c.key), e = L('epsBasic', c.key) ?? L('epsDiluted', c.key); return num(ni) && num(e) && e !== 0 ? ni / e : null; });
  const opPs = at.op.map((v, i) => num(v) && sh[i] > 0 ? v / sh[i] : null);
  const iL = cols.length - 1, opNow = at.op[iL];
  const out = {cols, at, sh, opPs, price, shares, asOf: qEnd || `${ky[0]}-12-31`, src: {k: K, q: Q}};
  out.pOp = num(price) && opPs[iL] > 0 ? price / opPs[iL] : null;
  out.opYield = num(opNow) && num(price) && shares > 0 ? opNow / (price * shares) : null;
  // Float and its cost: pre-tax underwriting ÷ average float, against the long Treasury (letters 1990-1997 tables,
  // 1993 "the risk-free, long-term rate", 2018-2021 "costless"; the 10-Q measures it the same way)
  const fl = (b.float || []).slice().sort((x, y) => x.end.localeCompare(y.end));
  const fAt = d => fl.find(x => x.end === d)?.v ?? null;
  const uwPre = series(K.uwPre?.rows, 'total'); if (hasL) uwPre[iL] = ltmOf(K.uwPre?.rows, Q?.uwPre?.rows, 'total');
  const flEnd = cols.map(c => fAt(c.end));
  const flAvg = cols.map((c, i) => { const e = flEnd[i]; if (!num(e)) return null;
    const p = c.ltm ? fAt(`${ky[0]}-12-31`) : fAt(`${c.fy - 1}-12-31`); return num(p) ? (e + p) / 2 : e; });
  const cost = uwPre.map((u, i) => num(u) && flAvg[i] > 0 ? -u / flAvg[i] : null);
  const fNow = fl.at(-1) || null;
  out.float = {end: flEnd, avg: flAvg, uwPre, cost, now: fNow, perShare: fNow && shares > 0 ? fNow.v / shares : null, rf, hist: fl,
    byGroup: K.uwPre?.rows ? {geico: series(K.uwPre.rows, 'geico'), primary: series(K.uwPre.rows, 'primary'), bhrg: series(K.uwPre.rows, 'bhrg')} : null};
  if (hasL && out.float.byGroup) for (const g of ['geico', 'primary', 'bhrg']) out.float.byGroup[g][iL] = ltmOf(K.uwPre.rows, Q.uwPre.rows, g);
  // The two yardsticks (letters 1995-2015): investments per share, and pre-tax earnings of the businesses other than
  // insurance and investments; insurance is left out because its float already sits in the investments (2008).
  const rows = []; for (const bk of Object.values(seg || {})) for (const r of (bk?.rows || [])) if (r?.role === 'seg') rows.push(r);
  const grp = c => rows.find(r => r.c === c && /insurance/i.test(r.m || '') && /other/i.test(r.m || '') && r.I);
  const invParts = {cash: 'CashAndCashEquivalentsAtCarryingValue', bills: 'USTreasuryBills', payable: 'OtherPayablesToBrokerDealersAndClearingOrganizations',
    afs: 'AvailableForSaleSecuritiesDebtSecurities', eq: 'EquitySecuritiesFvNi', eqm: 'EquityMethodInvestments'};
  const at0 = lastOf(grp(invParts.bills)?.I)?.k;
  if (at0) {
    const g = c => { const r = grp(c); const v = r?.I?.[at0]; return num(v) ? v : 0; };
    const inv = Object.fromEntries(Object.entries(invParts).map(([k, c]) => [k, g(c)]));
    inv.total = inv.cash + inv.bills - inv.payable + inv.afs + inv.eq + inv.eqm;
    const pre = [];
    for (const r of rows) if (/IncomeLossFromContinuingOperationsBefore/.test(r.c) && !/insurance/i.test(r.m || '')) {
      const v = sumQ(r, at0); if (num(v) && !pre.some(x => x.m === r.m)) pre.push({m: r.m, v}); }
    const preT = pre.length ? pre.reduce((s, x) => s + x.v, 0) : null;
    // the 2015 form adds underwriting; here through the cycle, the fiscal years' average pre-tax underwriting
    const uwYrs = uwPre.slice(0, hasL ? -1 : undefined).filter(num), uwAvg = uwYrs.length ? uwYrs.reduce((s, x) => s + x, 0) / uwYrs.length : null;
    const ps = v => num(v) && shares > 0 ? v / shares : null;
    const eqg = b.eqGains && b.eqGains.end === at0 ? b.eqGains : null, tax = eqg ? Math.max(0, eqg.gains) * GAINS_TAX : null;
    const mults = [8, 10, 12].map(k => ({k, v: ps(inv.total) + k * ps(preT), vUw: num(uwAvg) ? ps(inv.total) + k * ps(preT + uwAvg) : null,
      vTax: num(tax) ? ps(inv.total - tax) + k * ps(preT) : null}));
    out.two = {at: at0, inv, invPs: ps(inv.total), pre, preT, prePs: ps(preT), uwAvg, uwAvgPs: ps(uwAvg), uwYears: uwYrs.length, eqGains: eqg, tax, taxPs: ps(tax), mults,
      hist: TWO_COL_HIST.map(h => ({...h, invB: h.inv / 1500, preB: h.pre / 1500}))};
    // compounding since the letters' last update (2015) and since 1970, per B share
    const h15 = TWO_COL_HIST.find(h => h.y === 2015), h70 = TWO_COL_HIST[0], yrs = (Date.parse(at0) - Date.UTC(2015, 11, 31)) / (365.25 * 864e5);
    const cagr = (a, z, n) => a > 0 && z > 0 && n > 0 ? (z / a) ** (1 / n) - 1 : null;
    out.two.cagr = {inv15: cagr(h15.inv / 1500, out.two.invPs, yrs), inv70: cagr(h70.inv / 1500, out.two.invPs, yrs + 45),
      pre70: cagr(h70.pre / 1500, out.two.prePs, yrs + 45), years15: yrs};
    // Cash and Treasury bills above the $30B floor (2021 letter; the 10-Q's floor for buybacks); some of the rest backs
    // the insurers (2016, 2025)
    out.cash = {liquid: inv.cash + inv.bills - inv.payable, floor: CASH_FLOOR, above: inv.cash + inv.bills - inv.payable - CASH_FLOOR, float: fNow?.v ?? null};
  }
  // Buybacks against value (letters 1999, 2011-2016: 110% then 120% of book; 2018 on: below intrinsic value,
  // conservatively determined)
  const eq = L('equity', m?.latestKey), bbL = L('buybacks', 'LTM') ?? L('buybacks', m?.latestKey);
  const bookPs = num(eq) && shares > 0 ? eq / shares : null;
  const low = out.two?.mults?.[0], ivLow = num(low?.vTax) ? low.vTax : low?.v ?? null;
  out.buy = {book: eq, bookPs, pb: num(price) && bookPs > 0 ? price / bookPs : null, x120: num(bookPs) ? 1.2 * bookPs : null,
    ivLow, pIv: num(price) && ivLow > 0 ? price / ivLow : null, bb: num(bbL) ? Math.abs(bbL) : null};
  return out;
}

// The model's operating earnings line (after tax, investment gains and impairments out) for the header's P/E:
// reported years from the 10-K table, the year in progress as the model's net income less this year's gains to date,
// later estimate years as the model's net income (it forecasts no gains)
export function opEarningsLines(m, v) {
  if (!m || !v) return;
  const line = m.lines.opEarnings = m.lines.opEarnings || {};
  const ps = m.lines.opEps = m.lines.opEps || {};
  v.cols.forEach((c, i) => { if (!c.ltm && num(v.at.op[i])) { line[c.key] = {v: v.at.op[i]}; if (num(v.opPs[i])) ps[c.key] = {v: v.opPs[i]}; } });
  const Q = v.src.q, ytd = Q?.cols?.findIndex(c => c.kind === 'YTD' && c.year === (v.cols.find(c => c.ltm) ? +v.cols.at(-2).fy + 1 : -1));
  for (const a of m.estAnnual || []) {
    const ni = m.lines.netIncome?.[a.key]?.v; if (!num(ni)) continue;
    const fy = a.fy || +(String(a.key).match(/\d{4}/) || [])[0];
    const g = Q && ytd >= 0 && Q.cols[ytd].year === fy ? (Q.rows.gains?.[ytd] || 0) + (Q.rows.impair?.[ytd] || 0) : 0;
    line[a.key] = {v: ni - g};
  }
}
