// Commodity prices against a company's revenue and operating profit, quarter by quarter, for the companies whose
// results follow a commodity price. The prices are saved with the site (scripts/commodities.mjs).
const num = v => typeof v === 'number' && isFinite(v);

// ticker -> the price series that fit it, best first, and what the charts can't show
export const COMMODITY = {
  NRP: {series: ['PCOALAUUSDM', 'WPU051'],
    note: 'Most of NRP\'s coal royalties are on metallurgical coal, which has no free public price series, so the Australian thermal coal price and the US coal producer price index stand in for it. Soda ash (its Sisecam Wyoming stake) has no free price series either.'},
  RYN: {series: ['WPU085', 'WPU0811', 'LBR'], curve: 'lumber',
    note: 'Southern pine stumpage prices (TimberMart-South) are paid data, so the timber and lumber producer price indexes and lumber futures stand in for them.'},
  MLM: {series: ['WPU1321', 'PCU327320327320'], note: 'The aggregates index is the government\'s, across all US producers; the company\'s own price per ton is in its KPIs where your research has it.'},
  VMC: {series: ['WPU1321', 'PCU327320327320'], note: 'The aggregates index is the government\'s, across all US producers; the company\'s own price per ton is in its KPIs where your research has it.'},
};

// Market events worth marking on a price chart, by month, and the series they bear on
export const MARKET_EVENTS = [
  {at: '2021-11', text: 'US infrastructure law signed', on: ['WPU1321', 'PCU327320327320']},
  {at: '2022-02', text: 'Russia invades Ukraine', on: ['PCOALAUUSDM', 'WPU051']},
  {at: '2022-03', text: 'Fed starts raising rates', on: ['WPU085', 'WPU0811', 'LBR', 'WPU1321', 'PCU327320327320']},
  {at: '2024-09', text: 'Fed\'s first rate cut', on: ['WPU085', 'WPU0811', 'LBR', 'WPU1321', 'PCU327320327320']},
];

// the average of the monthly prices in the three months that end with the quarter's end month
export function quarterAvg(points, end) {
  if (!end) return null;
  const y = +end.slice(0, 4), mo = +end.slice(5, 7), want = new Set([0, 1, 2].map(k => { const d = new Date(Date.UTC(y, mo - 1 - k, 1)); return d.toISOString().slice(0, 7); }));
  const vs = points.filter(([d]) => want.has(d)).map(p => p[1]).filter(num);
  return vs.length >= 2 ? vs.reduce((a, b) => a + b, 0) / vs.length : null;
}

// correlation of two equal-length series, pairs with both values only
export function corr(a, b) {
  const pr = a.map((x, i) => [x, b[i]]).filter(([x, y]) => num(x) && num(y)); if (pr.length < 8) return null;
  const n = pr.length, mx = pr.reduce((s, p) => s + p[0], 0) / n, my = pr.reduce((s, p) => s + p[1], 0) / n;
  let sxy = 0, sxx = 0, syy = 0; for (const [x, y] of pr) { sxy += (x - mx) * (y - my); sxx += (x - mx) ** 2; syy += (y - my) ** 2; }
  return sxx > 0 && syy > 0 ? {r: sxy / Math.sqrt(sxx * syy), n} : null;
}
const yoy = (vals, i) => i >= 4 && num(vals[i]) && num(vals[i - 4]) && vals[i - 4] !== 0 ? vals[i] / Math.abs(vals[i - 4]) - Math.sign(vals[i - 4]) : null;

// m: the company's model; data: the saved prices -> {charts: [{id, label, unit, src, cols, price, rev, op, cRev, cOp}], curve, note}
export function commodityView(sym, m, data, n = 20) {
  const cfg = COMMODITY[sym]; if (!cfg || !data?.series || !m?.quarters?.length) return null;
  const qs = m.quarters.slice(-(n + 4)), V = (l, q) => { const v = m.lines[l]?.[q.key]?.v; return num(v) ? v : null; };
  const revAll = qs.map(q => V('revenue', q)), opAll = qs.map(q => V('opIncome', q));
  const charts = [];
  for (const id of cfg.series) {
    const s = data.series[id]; if (!s?.points?.length) continue;
    const priceAll = qs.map(q => quarterAvg(s.points, q.end));
    const ix = qs.map((_, i) => i);
    const gP = ix.map(i => yoy(priceAll, i)), gR = ix.map(i => yoy(revAll, i)), gO = ix.map(i => yoy(opAll, i));
    const k = Math.max(0, qs.length - n), cols = qs.slice(k);
    const price = priceAll.slice(k); if (price.filter(num).length < 4) continue;
    const ch = {id, label: s.label, unit: s.unit, src: s.src, last: s.points.at(-1), cols, price, rev: revAll.slice(k), op: opAll.slice(k), cRev: corr(gP, gR), cOp: corr(gP, gO)};
    ch.events = keyEvents(ch, m, s.points);
    charts.push(ch);
  }
  const curve = cfg.curve && data.curves?.[cfg.curve]?.points?.length >= 2 ? data.curves[cfg.curve] : null;
  return charts.length || curve ? {charts, curve, note: cfg.note, asOf: data.asOf} : null;
}

// The moments a chart calls out, at most four, by quarter index: market events, the company's deals and one-off
// quarters from its filings, then the price's peak, low and biggest quarterly swing. kind: 'mkt', 'co' or 'px'.
export function keyEvents(c, m, points, max = 4) {
  const out = [], cols = c.cols, V = (l, q) => { const v = m.lines?.[l]?.[q.key]?.v; return num(v) ? v : null; };
  const at = d => cols.findIndex((q, i) => d <= q.end.slice(0, 7) && (i === 0 ? d >= monthsBefore(q.end, 2) : d > cols[i - 1].end.slice(0, 7)));
  const add = (i, text, kind) => { if (i >= 0 && !out.some(e => e.i === i) && out.length < max) out.push({i, text, kind}); };
  for (const e of MARKET_EVENTS) if (e.on.includes(c.id)) add(at(e.at), e.text, 'mkt');
  // deals: acquisitions over a quarter's revenue; one-off gains: operating profit far above the usual margin
  const margins = cols.map((q, i) => num(c.op[i]) && c.rev[i] > 0 ? c.op[i] / c.rev[i] : null).filter(num).sort((a, b) => a - b);
  const medM = margins.length ? margins[Math.floor(margins.length / 2)] : null;
  cols.forEach((q, i) => { const a = V('acquisitions', q), r = c.rev[i];
    if (num(a) && r > 0 && a > r) add(i, `${money(a)} of acquisitions`, 'co');
    if (num(medM) && num(c.op[i]) && r > 0 && c.op[i] / r > Math.max(medM * 2, medM + 0.25)) add(i, 'One-off gain in profit', 'co'); });
  const pv = c.price.map((v, i) => [v, i]).filter(([v]) => num(v));
  if (pv.length >= 4) {
    const hi = pv.reduce((a, b) => b[0] > a[0] ? b : a), lo = pv.reduce((a, b) => b[0] < a[0] ? b : a);
    if (hi[0] / lo[0] > 1.25) { add(hi[1], `Peak ${fmtP(hi[0], c.unit)}`, 'px'); add(lo[1], `Low ${fmtP(lo[0], c.unit)}`, 'px'); }
    let sw = null; for (let j = 1; j < c.price.length; j++) { const a = c.price[j - 1], b = c.price[j]; if (num(a) && num(b) && a > 0) { const g = b / a - 1; if (!sw || Math.abs(g) > Math.abs(sw[0])) sw = [g, j]; } }
    if (sw && Math.abs(sw[0]) >= 0.2) add(sw[1], `${sw[0] > 0 ? '+' : '−'}${Math.round(Math.abs(sw[0]) * 100)}% in a quarter`, 'px');
  }
  return out.sort((a, b) => a.i - b.i);
}
const monthsBefore = (end, k) => { const d = new Date(Date.UTC(+end.slice(0, 4), +end.slice(5, 7) - 1 - k, 1)); return d.toISOString().slice(0, 7); };
const money = v => { const a = Math.abs(v); return '$' + (a >= 1e9 ? (a / 1e9).toFixed(1) + 'B' : Math.round(a / 1e6) + 'M'); };
const fmtP = (v, unit) => unit === '$/t' ? `$${Math.round(v)}/t` : unit.startsWith('$') ? `$${Math.round(v)}` : String(Math.round(v));
