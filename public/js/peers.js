// Peers: the other companies built here in the same line of business, on the same calendar years.
// The build saves each page's multiples at its build price (index.json, "pr"); the page re-prices them
// with today's quotes, so a comparison costs one quote per peer and no SEC calls.
// Your research is never in a built page, so every row is the model on the filed figures and guidance:
// like with like, even for the company you're looking at.
export const PEER_V = 1;
const num = v => typeof v === 'number' && isFinite(v);
const r4 = v => num(v) ? +v.toPrecision(4) : null;

// The multiples that make sense for each kind of company (the header's own split, hmult.js)
export const peerKind = co => co.type === 'bank' ? 'bank' : co.type === 'insurer' ? 'ins' : co.bdc ? 'bdc' : co.financial ? 'cap' : 'std';

// From a page's computeCtx result, the figures a peer table needs, at the page's own price
export function peerSummary(c) {
  const {co, mv, val, hm} = c || {};
  const h = hm?.cy;
  if (!mv || !h?.cols?.length || !num(val?.mcap) || val.mcap <= 0 || !num(co?.price?.last) || co.price.last <= 0) return null;
  const k = peerKind(co), L = n => mv.lines[n]?.[mv.latestKey]?.v;
  const yrs = h.cols.map(x => +String(x.label).replace(/\D/g, '') + 2000), est = h.cols.map(x => !!x.est);
  const row = id => { const r = h.rows.find(x => x.id === id); return r ? r.vals.map(r4) : null; };
  const pe = h.rows.find(x => x.id === 'pe');
  const A = mv.allAnnual || [], rv = A.slice(-2).map(a => mv.lines.revenue?.[a.key]?.v);
  return {
    v: PEER_V, k, sic: co.sic ? +co.sic : null, desc: String(co.sicDesc || '').replace(/\s+/g, ' ').trim(), cur: c.cur || 'USD',
    px: co.price.last, mcap: r4(val.mcap), ev: k === 'std' ? r4(val.ev) : null, yrs, est,
    m: {ev: k === 'std' ? row('ev') : null, tbv: k === 'std' ? null : row('tbv'), pe: row('pe'), dy: row('dy')},
    peL: pe && pe.label !== 'P / E' ? pe.label : null,
    lev: h.lev ? {label: h.lev.label, unit: h.lev.unit, vals: h.lev.vals.map(r4)} : null,
    ret: r4(co.financial ? L('roe') : L('roic')), g: rv.length === 2 && num(rv[0]) && num(rv[1]) && rv[0] > 0 ? r4(rv[1] / rv[0] - 1) : null,
    h: histOf(mv, k),
  };
}

// The last three reported fiscal years, oldest first (left to right): revenue growth, operating and FCF margins
// (or ROE for a financial company), worked out from the model, so peers compare over time and not at one point
export function histOf(mv, k) {
  const fy = (mv?.allAnnual || []).filter(a => !a.est).slice(-4), V = (n, key) => mv.lines[n]?.[key]?.v;
  if (fy.length < 2) return null;
  const last3 = fy.slice(-3), div = (a, b) => num(a) && num(b) && b !== 0 ? r4(a / b) : null;
  const g = last3.map(a => { const i = fy.indexOf(a), p = i > 0 ? fy[i - 1] : null; const x = V('revenue', a.key), y = p ? V('revenue', p.key) : null; return num(x) && num(y) && y > 0 ? r4(x / y - 1) : null; });
  const out = {fy: last3.map(a => a.fy), g};
  if (k === 'std') { out.om = last3.map(a => div(V('opIncome', a.key), V('revenue', a.key))); out.fm = last3.map(a => div(V('fcf', a.key), V('revenue', a.key))); }
  else out.roe = last3.map(a => num(V('roe', a.key)) ? r4(V('roe', a.key)) : null);
  return out;
}

// Today's price on the saved figures: P/E, P/TBV and market cap move with the price, EV by the change in
// market cap (net debt held), the yield inversely; leverage and returns don't move
export function repriced(s, last) {
  if (!s || !num(last) || last <= 0 || !(s.px > 0)) return s;
  const f = last / s.px, ev = num(s.ev) ? s.ev + s.mcap * (f - 1) : null, fe = num(ev) && s.ev ? ev / s.ev : null;
  const sc = (vs, x) => vs ? vs.map(v => num(v) && num(x) ? v * x : null) : null;
  return {...s, px: last, mcap: s.mcap * f, ev, m: {ev: sc(s.m.ev, fe), tbv: sc(s.m.tbv, f), pe: sc(s.m.pe, f), dy: s.m.dy ? s.m.dy.map(v => num(v) ? v / f : null) : null}};
}

// A row's figure for a calendar year (null when the company's columns don't reach it)
export const atYear = (s, vals, y) => { const i = (s?.yrs || []).indexOf(y); return i < 0 || !vals ? null : vals[i] ?? null; };

const DIVS = [[100, 999, 'agriculture'], [1000, 1499, 'mining'], [1500, 1799, 'construction'], [2000, 3999, 'manufacturing'],
  [4000, 4999, 'transportation and utilities'], [5000, 5199, 'wholesale trade'], [5200, 5999, 'retail trade'], [6000, 6799, 'finance'],
  [7000, 8999, 'services'], [9100, 9999, 'public administration']];
export const divOf = s => DIVS.find(([a, b]) => s >= a && s <= b) || null;

// SIC divisions coherent enough to compare across (a department store and an online retailer, a bank and a card
// issuer); manufacturing, mining or transportation as a whole would put a biotech next to a tobacco company
const WIDE = new Set(['retail trade', 'wholesale trade', 'finance']);

// The peers of sym among the built pages: the same kind of company (the multiples must mean the same thing),
// closest first: the same four-digit industry code, then three digits, two, then the SIC division where that's
// still one business. Tiers are added until there are three peers or none are left. Larger companies first in a
// tier. {tiers: [{basis, list}]}, or null when there's nothing to compare.
export function peersOf(sym, idx, max = 8) {
  const me = idx?.[sym]?.pr;
  if (!me || me.v !== PEER_V) return null;
  const pool = Object.entries(idx).filter(([t, v]) => t !== sym && v?.pr?.v === PEER_V && v.pr.k === me.k).map(([t, v]) => ({t, s: v.pr, name: v.name || t}));
  const big = a => a.sort((x, y) => (y.s.mcap || 0) - (x.s.mcap || 0));
  if (me.k === 'bdc') return pool.length ? {tiers: [{basis: 'Other business development companies', list: big(pool).slice(0, max)}]} : null;
  if (!me.sic) return null;
  const d = divOf(me.sic), p = String(me.sic).padStart(4, '0');
  const levels = [
    [x => x === me.sic, `Same industry code (SIC ${p}${me.desc ? ', ' + me.desc.toLowerCase() : ''})`],
    [x => Math.floor(x / 10) === Math.floor(me.sic / 10), `Same industry group (SIC ${p.slice(0, 3)}x)`],
    [x => Math.floor(x / 100) === Math.floor(me.sic / 100), `Same major group (SIC ${p.slice(0, 2)}xx)`],
    [x => !!d && WIDE.has(d[2]) && x >= d[0] && x <= d[1], d ? `Same SIC division (${d[2]})` : ''],
  ];
  const tiers = [], used = new Set();
  let n = 0;
  for (const [f, basis] of levels) {
    if (n >= 3 || n >= max) break;
    const list = big(pool.filter(x => !used.has(x.t) && x.s.sic && f(x.s.sic))).slice(0, max - n);
    if (!list.length) continue;
    list.forEach(x => used.add(x.t)); n += list.length; tiers.push({basis, list});
  }
  return tiers.length ? {tiers} : null;
}

export const median = vs => { const a = vs.filter(num).sort((x, y) => x - y); if (!a.length) return null; const i = a.length >> 1; return a.length % 2 ? a[i] : (a[i - 1] + a[i]) / 2; };
