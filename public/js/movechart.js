// The first chart on a company page: total price change from the start of a range, against the S&P 500 (SPY)
// and a sector ETF, with callouts on the days the stock moved most against the market, each matched to the
// SEC filing that explains it where one exists. Pure functions; app.js draws.

export const RANGES = ['1m', '3m', 'ytd', '1y', '3y', '5y', 'max'];
const DAY = 864e5;

// First day of a range, ending at the latest close (t1, ms).
export function rangeStart(range, t1) {
  if (range === 'max') return -Infinity;
  const d = new Date(t1);
  if (range === 'ytd') return Date.UTC(d.getUTCFullYear(), 0, 1);
  const m = {'1m': 1, '3m': 3}[range];
  if (m) return Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - m, d.getUTCDate());
  const y = {'1y': 1, '3y': 3, '5y': 5}[range] || 1;
  return Date.UTC(d.getUTCFullYear() - y, d.getUTCMonth(), d.getUTCDate());
}

const dayKey = t => new Date(t).toISOString().slice(0, 10);

// Change from the first close in the range: [[t, fraction]]. The base is the last close on or before t0, so
// YTD starts from the prior year's last close, as quoted elsewhere.
export function rebase(series, t0) {
  const s = (series || []).filter(x => Number.isFinite(x[1]) && x[1] > 0);
  let b = -1;
  for (let i = 0; i < s.length; i++) { if (s[i][0] <= t0 + DAY / 2) b = i; else break; }
  if (b < 0) b = 0;
  const base = s[b]?.[1];
  return base ? s.slice(b).map(([t, v]) => [t, v / base - 1]) : [];
}

// Benchmark change on the stock's dates (the last benchmark close on or before each date).
export function alignTo(dates, bench) {
  const out = []; let j = 0;
  const b = (bench || []).filter(x => Number.isFinite(x[1]));
  for (const t of dates) { while (j + 1 < b.length && b[j + 1][0] <= t + DAY / 2) j++; out.push(b[j] && b[j][0] <= t + DAY / 2 ? b[j][1] : null); }
  return out;
}

// The days the stock moved most against the market: daily return less the benchmark's, kept where it is at
// least 3 standard deviations of that excess return over the range and at least 4%. Moves within 5 trading
// days of a bigger one are the same event. Returns up to n, biggest first: {t, ret, mkt, ex}.
export function bigMoves(series, bench, t0, n = 5) {
  const s = (series || []).filter(x => Number.isFinite(x[1]) && x[1] > 0 && x[0] >= t0 - 7 * DAY);
  if (s.length < 3) return [];
  const bm = alignTo(s.map(x => x[0]), bench);
  const d = [];
  for (let i = 1; i < s.length; i++) {
    if (s[i][0] < t0) continue;
    const ret = s[i][1] / s[i - 1][1] - 1, mkt = bm[i] != null && bm[i - 1] ? bm[i] / bm[i - 1] - 1 : 0;
    d.push({t: s[i][0], i, ret, mkt, ex: ret - mkt});
  }
  if (d.length < 2) return [];
  const mean = d.reduce((a, x) => a + x.ex, 0) / d.length;
  const sd = Math.sqrt(d.reduce((a, x) => a + (x.ex - mean) ** 2, 0) / (d.length - 1));
  const cut = Math.max(3 * sd, 0.04);
  const out = [];
  for (const x of d.filter(x => Math.abs(x.ex) >= cut).sort((a, b) => Math.abs(b.ex) - Math.abs(a.ex))) {
    if (out.some(o => Math.abs(o.i - x.i) <= 5)) continue;
    out.push(x); if (out.length >= n) break;
  }
  return out.map(({i, ...x}) => x);
}

// 8-K items (SEC Form 8-K instructions), in the order a reason is chosen when a filing has several
const ITEMS = [
  ['2.02', 'Results'], ['4.02', 'Past financial statements no longer to be relied on'], ['1.03', 'Bankruptcy'],
  ['2.01', 'Completed an acquisition or sale'], ['1.01', 'Signed a material agreement'], ['2.06', 'Impairment'],
  ['2.05', 'Restructuring or exit costs'], ['3.01', 'Listing notice'], ['5.02', 'Director or officer change'],
  ['2.03', 'New debt'], ['3.02', 'Unregistered share sale'], ['5.07', 'Shareholder vote'],
  ['7.01', 'Investor materials (Reg FD)'], ['8.01', 'Other events'],
];
const itemName = items => { const set = String(items || '').split(',').map(x => x.trim()); const it = ITEMS.find(([k]) => set.includes(k)); return it ? it[1] : null; };

// Filings that can explain a move: 8-Ks (by item), 10-Qs and 10-Ks, and results releases read earlier
// ({date, kind, label, url}).
export function filingEvents(recentForms, cik, outlooks) {
  const ev = [], url = f => cik ? `https://www.sec.gov/Archives/edgar/data/${+cik}/${String(f.acc).replace(/-/g, '')}/${f.doc}` : null;
  for (const f of recentForms || []) {
    if (f.form === '8-K') { const n = itemName(f.items); if (n) ev.push({date: f.date, kind: n === 'Results' ? 'results' : '8-K', label: n, url: url(f), items: f.items, period: f.period}); }
    else if (/^(10-K|10-Q)$/.test(f.form)) ev.push({date: f.date, kind: 'periodic', label: f.form, url: url(f), period: f.period});
  }
  for (const o of Object.values(outlooks || {})) if (o?.kind === 'Results' && o.date && !ev.some(e => e.kind === 'results' && e.date === o.date)) ev.push({date: o.date, kind: 'results', label: 'Results', url: o.url});
  return ev;
}

// The filing that explains a move: one filed from 3 days before to the day of the move (a release after the
// close moves the stock the next session), results first, then deals and other 8-K items, then a 10-Q/10-K.
export function reasonFor(move, events) {
  const day = dayKey(move.t), lo = dayKey(move.t - 4 * DAY);
  const near = (events || []).filter(e => e.date >= lo && e.date <= day);
  if (!near.length) return null;
  const rank = e => e.kind === 'results' ? 0 : e.kind === '8-K' ? 1 + ITEMS.findIndex(([, n]) => n === e.label) / 100 : 2;
  return near.sort((a, b) => rank(a) - rank(b) || b.date.localeCompare(a.date))[0];
}

// The quarter a results release reports: the latest quarter ending within 100 days before it.
export function quarterFor(date, quarters) {
  const t = Date.parse(date);
  return [...(quarters || [])].reverse().find(q => { const e = Date.parse(q.end); return e < t && t - e < 100 * DAY; }) || null;
}

// SPDR sector ETF for an SEC industry code (SIC), the sector benchmark beside the S&P 500.
export function sectorEtf(sic) {
  const s = +sic; if (!s) return null;
  const R = (a, b) => s >= a && s <= b;
  if (R(6798, 6798)) return {sym: 'XLRE', name: 'Real estate (XLRE)'};
  if (R(6000, 6799)) return {sym: 'XLF', name: 'Financials (XLF)'};
  if (R(4900, 4949) || R(4950, 4991)) return {sym: 'XLU', name: 'Utilities (XLU)'};
  if (R(1300, 1399) || R(2900, 2999)) return {sym: 'XLE', name: 'Energy (XLE)'};
  if (R(2830, 2836) || R(3841, 3851) || R(8000, 8099) || R(8731, 8731) || R(5122, 5122)) return {sym: 'XLV', name: 'Health care (XLV)'};
  if (R(3570, 3579) || R(3600, 3699) || R(3670, 3679) || R(7370, 7379) || R(3825, 3829)) return {sym: 'XLK', name: 'Technology (XLK)'};
  if (R(4800, 4899) || R(2710, 2741) || R(7810, 7819)) return {sym: 'XLC', name: 'Communication (XLC)'};
  if (R(1000, 1299) || R(1400, 1499) || R(2600, 2699) || R(2800, 2829) || R(2840, 2899) || R(3200, 3399)) return {sym: 'XLB', name: 'Materials (XLB)'};
  if (R(2000, 2199) || R(5400, 5499) || R(5140, 5149) || R(2840, 2844)) return {sym: 'XLP', name: 'Consumer staples (XLP)'};
  if (R(2200, 2399) || R(2500, 2599) || R(3710, 3716) || R(3750, 3751) || R(5200, 5999) || R(7000, 7099) || R(7900, 7999) || R(1520, 1531) || R(3940, 3949)) return {sym: 'XLY', name: 'Consumer discretionary (XLY)'};
  if (R(1500, 1799) || R(3400, 3569) || R(3580, 3599) || R(3700, 3799) || R(4000, 4799) || R(8700, 8748) || R(7300, 7369) || R(3800, 3824) || R(3830, 3840)) return {sym: 'XLI', name: 'Industrials (XLI)'};
  return null;
}
