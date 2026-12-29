// Ten-year FCFF DCF (Damodaran style) plus a reverse DCF. Pure functions.
// Year 1 starts from LTM. Revenue growth g1 holds for years 1–5 and fades in a straight line to the
// terminal rate by year 10. Operating margin moves in a straight line from today's to the target by
// year 5, then holds. Reinvestment = Δrevenue ÷ sales-to-capital. Terminal value assumes ROIC = WACC,
// so terminal reinvestment rate = g ÷ WACC. Value per share = (operating value − net claims) ÷ shares, where net claims are model.js claimsOf: debt,
// preferred, minority interests and temporary equity, less cash and non-operating investments.

// James's hurdle (Dec 24 2026): one 10% rate for every name, so the site matches the research documents. A stock whose
// research gives a higher cost of equity uses that instead (ctx.costOfEquity).
export const HURDLE = 0.10;

export function dcf(inp) {
  const {rev0, margin0, g1, gT, mT, s2c, wacc, tax = 0.25, netCash, shares} = inp;
  const yrs = [];
  let rev = rev0, pv = 0, ic = inp.ic0;
  for (let t = 1; t <= 10; t++) {
    const g = t <= 5 ? g1 : g1 + (gT - g1) * (t - 5) / 5;
    const m = t <= 5 ? margin0 + (mT - margin0) * t / 5 : mT;
    const r = rev * (1 + g);
    const ebit = r * m, nopat = ebit * (1 - tax), reinv = (r - rev) / s2c, fcff = nopat - reinv;
    const df = Math.pow(1 + wacc, -t);
    const roic = ic > 0 ? nopat / ic : null;
    if (ic != null) ic += reinv;
    pv += fcff * df;
    yrs.push({t, g, m, rev: r, ebit, nopat, reinv, fcff, df, pv: fcff * df, roic});
    rev = r;
  }
  const last = yrs[9];
  const nopat11 = last.rev * (1 + gT) * mT * (1 - tax);
  const tv = wacc > gT ? nopat11 * (1 - gT / wacc) / (wacc - gT) : NaN;
  const pvTV = tv * last.df;
  const opValue = pv + pvTV;
  const equity = opValue + netCash;
  return {yrs, tv, pvTV, pvFCFF: pv, opValue, equity, perShare: equity / shares, tvShare: pvTV / opValue};
}

// Solve f(x) = target for x in [lo, hi] by bisection (f assumed monotonic). Null if no root.
export function solve(f, target, lo, hi, it = 80) {
  let flo = f(lo) - target, fhi = f(hi) - target;
  if (!isFinite(flo) || !isFinite(fhi) || flo * fhi > 0) return null;
  for (let i = 0; i < it; i++) {
    const mid = (lo + hi) / 2, fm = f(mid) - target;
    if (Math.abs(fm) < 1e-9) return mid;
    if (fm * flo > 0) { lo = mid; flo = fm; } else { hi = mid; fhi = fm; }
  }
  return (lo + hi) / 2;
}

// Growth in years 1–5 that makes value per share equal the price, holding the other inputs.
export const impliedGrowth = (inp, price) => solve(g1 => dcf({...inp, g1}).perShare, price, -0.3, 0.8);
// Target operating margin (by year 5) that makes value per share equal the price, holding growth and the rest.
export const impliedMargin = (inp, price) => solve(mT => dcf({...inp, mT}).perShare, price, -0.2, 0.8);
// The reverse DCF grid: the year 1–5 growth the price needs, by discount rate (rows) and target margin (columns).
export const growthGrid = (inp, price, rates = [0.08, 0.09, 0.10, 0.11, 0.12], dm = [-0.03, -0.015, 0, 0.015, 0.03]) =>
  ({rates, margins: dm.map(d => inp.mT + d), cells: rates.map(w => dm.map(d => impliedGrowth({...inp, wacc: w, mT: inp.mT + d}, price)))});
// The multiples a required return justifies on next year's earnings: P/E = (1 − g ÷ ROE) ÷ (r − g), and the same on
// NOPAT with ROIC for EV ÷ NOPAT (the growth has to be paid for out of earnings at that return).
export const justifiedMultiple = (r, g, ret) => (Number.isFinite(ret) && ret > 0 && r > g) ? (1 - g / ret) / (r - g) : null;
// Discount rate at which value equals the price (null if outside 6–16%).
export const impliedRate = (inp, price) => solve(w => dcf({...inp, wacc: w}).perShare, price, Math.max(0.06, inp.gT + 0.005), 0.16);

const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const num = v => typeof v === 'number' && isFinite(v);

// Default Base / Bull / Bear inputs from the company's own history. They are a starting point to
// edit, not a forecast: the page says so.
export function defaultCases(m, ctx) {
  const k = m.latestKey, L = (n, kk = k) => m.lines[n]?.[kk]?.v, B = (n, kk) => m.lines[n]?.[kk]?.b || 0;
  // Start from pro forma LTM revenue when an acquisition closed inside the LTM window and moves revenue by more
  // than 5%: the balance sheet (debt, shares) already carries the whole deal, reported LTM revenue only part of it.
  const a = m.allAnnual;
  const pf = m.proForma, repLTM = L('revenue');
  const usePF = !!(pf && num(pf.v) && num(repLTM) && repLTM > 0 && Math.abs(pf.v / repLTM - 1) > 0.05 && (m.ltm ? pf.end === m.ltm.end : pf.end === a[a.length - 1]?.end));
  const rev0 = usePF ? pf.v : repLTM;
  const margin0 = num(L('opMargin')) ? L('opMargin') : 0;
  // Revenue CAGR over up to 3 years, only between years on the same basis (no span across a restatement)
  let cagr = null;
  const n = a.length;
  for (const span of [3, 2, 1]) {
    if (n > span) { const k1 = a[n - 1].key, k0 = a[n - 1 - span].key, x = L('revenue', k1), y = L('revenue', k0);
      if (x > 0 && y > 0 && B('revenue', k1) === B('revenue', k0)) { cagr = Math.pow(x / y, 1 / span) - 1; break; } }
  }
  const margins = a.map(p => L('opMargin', p.key)).filter(num);
  const avgM = margins.length ? margins.reduce((s, v) => s + v, 0) / margins.length : null;
  const bestM = margins.length ? Math.max(...margins) : null;
  let mBase = margin0 > 0 ? (num(avgM) && avgM > 0 ? (margin0 + avgM) / 2 : margin0) : (bestM > 0 ? bestM : 0.08);
  mBase = clamp(mBase, 0.02, 0.6);
  // Sales-to-capital from history: Δrevenue / Δinvested capital over the span, clamped
  let s2c = null;
  if (n >= 4) {
    const dr = L('revenue', a[n - 1].key) - L('revenue', a[n - 4].key), di = L('investedCap', a[n - 1].key) - L('investedCap', a[n - 4].key);
    if (num(dr) && num(di) && dr > 0 && di > 0 && B('revenue', a[n - 1].key) === B('revenue', a[n - 4].key)) s2c = dr / di;
  }
  if (!num(s2c)) { const r = L('revenue'), ic = L('investedCap'); if (r > 0 && ic > 0) s2c = r / ic; }
  s2c = clamp(num(s2c) ? s2c : 2, 0.6, 5);
  const gBase = clamp(num(cagr) ? cagr : 0.05, -0.05, 0.3);
  const gT = clamp(num(ctx.rf) ? ctx.rf : 0.04, 0.01, 0.05);
  const wacc = num(ctx.costOfEquity) && ctx.costOfEquity > HURDLE && ctx.costOfEquity < 0.25 ? ctx.costOfEquity : HURDLE;
  const common = {rev0, margin0, gT, wacc, tax: 0.25, netCash: ctx.netCash, shares: ctx.shares, ic0: L('investedCap')};
  return {
    b: {...common, g1: gBase, mT: mBase, s2c},
    u: {...common, g1: Math.min(gBase + 0.05, 0.5), mT: mBase + 0.03, s2c: s2c * 1.25},
    r: {...common, g1: Math.max(gBase - 0.05, -0.1), mT: Math.max(mBase - 0.03, 0.01), s2c: s2c * 0.75},
    basis: {cagr, avgM, margins: margins.length, s2c, proForma: usePF ? pf : null, reportedRev0: repLTM},
  };
}
