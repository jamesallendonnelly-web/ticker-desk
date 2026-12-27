// Forecast model: extends the reported statements with estimate periods (quarters through the third
// fiscal year, then two more fiscal years), so every section that reads the model shows them.
// Pure functions. Estimate cells are {v, e: true, s} where s is the source: 'Y' your numbers (Drive),
// 'G' company guidance, 'U' edited by you on the page, 'C' Claude's driver model.
//
// How it ties
// - Each quarter's cash comes from its cash flow statement: opening cash + operations + investing + financing.
// - Every balance-sheet line that moves has its movement in the cash flow statement, so assets − liabilities −
//   equity is zero in every estimate period (checked, and shown on the page).
// - Interest uses average debt and cash for the period; the quarter is re-run until interest and ending cash
//   agree (a few passes), so there is no circular reference to manage.
// - Debt repays on the maturities in the latest 10-K. If cash would fall below the minimum the company runs
//   with, short-term investments are sold first, then a revolver draws; it repays first when cash allows.
// - Flows scale with the days in each period (a 14-week quarter or a 53-week year gets the extra days).

import {CR_AVG} from './brk.js';

const num = v => typeof v === 'number' && isFinite(v);
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const isQ = k => /^Q\d-/.test(k);
export const SRC = {Y: 'your numbers', G: 'company guidance', U: 'edited by you', C: "Claude's estimate"};

// Drivers shown and editable on the page: [key, label, unit, which engines ('all', or a space-separated list)]
export const DRIVERS = [
  ['g', 'Revenue growth (same-length basis)', '%', 'std'],
  ['gVol', 'Volume growth', '%', 'build'], ['gPrice', 'Revenue per unit growth', '%', 'build'],
  ['gm', 'Gross margin', '%', 'std'], ['em', 'Operating (EBIT) margin', '%', 'std'],
  ['capexPct', 'Capex % revenue', '%', 'std'], ['sbcPct', 'Stock comp % revenue', '%', 'std'],
  ['gNpe', 'Premiums earned growth', '%', 'ins grp'], ['lossRatio', 'Loss ratio (losses and loss expenses ÷ premiums earned)', '%', 'ins grp'],
  ['expRatio', 'Expense ratio (acquisition and other underwriting costs ÷ premiums earned)', '%', 'ins grp'], ['invYield', 'Investment yield', '%', 'ins grp'],
  ['gOps', 'Operating businesses\' revenue growth (all but insurance)', '%', 'grp'], ['opsMargin', 'Operating businesses\' pretax margin (after their interest and corporate costs)', '%', 'grp'],
  ['capexOps', 'Capex % operating businesses\' revenue', '%', 'grp'],
  ['pts', 'Premiums earned ÷ equity target', 'x', 'ins'],
  ['yld', 'Portfolio yield (investment income ÷ average portfolio)', '%', 'bdc'], ['opexRate', 'Fees and operating costs ÷ average portfolio', '%', 'bdc'],
  ['gainRate', 'Net gains or losses ÷ average portfolio', '%', 'bdc'], ['lev', 'Debt ÷ equity target', 'x', 'bdc'],
  ['taxRate', 'Tax rate', '%', 'std bank ins grp'], ['intRate', 'Interest rate on debt', '%', 'std bdc ins'],
  ['bbPct', 'Buybacks % free cash flow', '%', 'std'], ['dps', 'Dividend per share', 'ps', 'all'],
  ['gLoans', 'Loan growth', '%', 'bank'], ['gDep', 'Deposit growth', '%', 'bank'], ['nim', 'NII ÷ average earning assets', '%', 'bank'],
  ['gFee', 'Noninterest income growth', '%', 'bank'], ['eff', 'Efficiency ratio', '%', 'bank'], ['ncoRate', 'Net charge-offs ÷ loans', '%', 'bank'],
  ['aclRatio', 'Allowance ÷ loans', '%', 'bank'], ['cet1', 'CET1 ratio target', '%', 'bank'],
];
export const drvFor = (w, kind, build) => w === 'all' || (w === 'build' ? build && kind === 'std' : w.split(' ').includes(kind));

// ---------------------------------------------------------------------------------------------
// m0: a model built on the reported statements (buildModel with every year); cv: conventions().
// opts: {bank, price, spec, overrides, guide, kpis, cet1}
// The payout ratio dividends grow at: the lower of the latest year's and the 3-year average, so a dividend the board
// has just cut isn't raised back to its old payout (and one year's dip in earnings doesn't set it either)
export function payoutOf(m0, H, dflt) {
  const vs = m0.allAnnual.slice(-3).map(a => { const dv = H('dividends', a.key), ni = H('netIncome', a.key); return num(dv) && num(ni) && ni > 0 ? dv / ni : null; });
  const ok = vs.filter(num); if (!ok.length) return dflt;
  const avg = clamp(ok.reduce((s, v) => s + v, 0) / ok.length, 0, 1), last = vs[vs.length - 1];
  return num(last) ? Math.min(clamp(last, 0, 1), avg) : avg;
}
export function forecast(p, m0, cv, opts = {}) {
  const kind = opts.kind || (opts.bank ? 'bank' : 'std'), bank = kind === 'bank';
  const H = (n, k) => { const v = m0.lines[n]?.[k]?.v; return num(v) ? v : null; };
  const actQ = (p.quarters || []).filter(q => !q.est);
  const lastFY = p.annual[p.annual.length - 1]; if (!lastFY || !cv.future.length) return null;
  const quarterly = actQ.length >= 4 && actQ.at(-1).end >= lastFY.end;
  const lastQ = quarterly ? actQ.at(-1) : null;
  const balKey = lastQ ? lastQ.key : lastFY.key;            // opening balance sheet
  const trail = m0.latestKey;                               // LTM (or latest year) for ratios
  if (!num(H('assets', balKey))) return null;
  // What each engine needs from the filings; without it the page says why instead of guessing
  const need = {bank: ['nii', 'net interest income'], std: ['opIncome', 'operating income'], ins: ['premiumsEarned', 'premiums earned'], bdc: ['netInvIncome', 'net investment income'], grp: ['revenue', 'revenue']}[kind];
  if (!num(H(kind === 'bank' ? 'nii' : 'revenue', trail))) return {why: `The filings don't give ${kind === 'bank' ? 'net interest income' : 'revenue'} for the latest period, so estimates aren't built.`};
  if (!num(H(need[0], trail))) return {why: `The filings don't tag ${need[1]} for the latest period${p.ifrs ? ' (an IFRS filer)' : ''}, so estimates aren't built rather than guessed.`};
  // a group that is mostly not insurance (Berkshire: premiums are about a quarter of revenue) isn't run off premiums,
  // which would grow its railroad, utilities and manufacturing with the insurance book and hold its investment gains
  if (kind === 'ins') { const rv = H('revenue', trail), pe = H('premiumsEarned', trail);
    if (num(rv) && rv > 0 && pe < rv / 3) return {why: `Premiums earned are ${Math.round(pe / rv * 100)}% of revenue for the latest period, so most of the business isn't insurance: the insurer model, which runs everything off premiums, would misstate it.`}; }

  // Periods to estimate
  const fut = cv.future.slice(0, 5);
  const qPer = [], aPer = [];
  fut.forEach((y, j) => {
    const yy = String(y.fy).slice(-2);
    const a = {key: 'FY' + y.fy, label: y.fy + 'E', fy: y.fy, start: y.start, end: y.end, days: y.days, extra: y.extra, est: true, j};
    aPer.push(a);
    if (quarterly && j < 3) for (const q of y.quarters) if (q.end > lastQ.end)
      qPer.push({key: `Q${q.q}-${q.fy}`, label: `${q.q}Q${yy}E`, fy: q.fy, q: q.q, end: q.end, days: q.days, est: true, j});
  });
  const fys = aPer.map(a => a.fy);
  // One-off operating costs your model names (deal costs, say) come out of the margin the forecast starts from:
  // every estimate reads operating income with them added back; the reported periods keep them
  const one = opts.oneOffs || {};
  const oneAt = k => num(one[k]) ? one[k] : k === 'LTM' ? actQ.slice(-4).reduce((s, q) => s + (num(one[q.key]) ? one[q.key] : 0), 0) : 0;
  const HX = Object.keys(one).length ? (n, k) => { const v = H(n, k); return n === 'opIncome' && num(v) ? v + oneAt(k) : v; } : H;
  // A group (Berkshire): its trailing run rates and opening balance sheet, read once
  if (kind === 'grp') { const g = grpBaseOf(p, m0, H, trail, balKey, opts.grp || null);
    if (!g) return {why: 'The filings don\'t give the group\'s revenue, costs and balance sheet for the latest period, so estimates aren\'t built.'};
    opts = {...opts, grpBase: g}; }
  const D = resolveDrivers(p, m0, cv, opts, {kind, bank, trail, balKey, lastQ, aPer, fys, H: HX});
  const eng = {std: runStd, bank: runBank, bdc: runBdc, ins: runIns, grp: runGrp}[kind];
  const run = drv => eng(p, m0, cv, opts, {drv, src: D.src, trail, balKey, lastQ, qPer, aPer, H: HX, quarterly});
  // Targets (your numbers, then guidance) set the driver they pin down, year by year
  let res = run(D.val);
  for (const t of D.targets) {
    const set = x => { D.val[t.driver][t.fy] = x; }, orig = D.val[t.driver]?.[t.fy];
    const f = x => { set(x); return run(D.val).flows[t.flow || t.metric]?.['FY' + t.fy]; };
    // an operating margin can't leave the operating costs under half their usual share of revenue (a full-year
    // guide whose remaining quarter would need it, say, when the guide's adjustments aren't in the reported figures)
    let hi = t.hi, capped = false;
    if (t.driver === 'em' && num(D.val.gm?.[t.fy])) {
      const g = HX('grossProfit', trail), o = HX('opIncome', trail), r = HX('revenue', trail);
      if (num(g) && num(o) && r > 0 && g > o) hi = Math.min(hi, D.val.gm[t.fy] - 0.5 * (g - o) / r);
    }
    let sol = solve(f, t.v, t.lo, hi);
    if (!num(sol) && hi < t.hi && num(f(hi)) && f(hi) < t.v) { sol = hi; capped = true; }
    if (num(sol)) { set(sol); D.src[t.driver][t.fy] = t.s;
      D.note[t.driver][t.fy] = capped ? `${t.note}, capped: the rest of the year can't reach it without operating costs falling below half their usual share of revenue` : t.note; }
    else set(orig);   // out of reach either way: the driver keeps its own value
  }
  res = run(D.val);
  // Reported EPS below net income ÷ diluted shares: earnings allocated to participating securities (two-class
  // method), a general partner's share (NRP) or preferred dividends taken below the line (GFL). The share it took
  // last year (reported EPS × diluted shares vs net income) comes off each estimate year's EPS too, so estimates stay
  // on the reported basis, unless an EPS target already set them.
  { const ni = H('netIncome', lastFY.key), e = H('epsDiluted', lastFY.key), sh = H('sharesDiluted', lastFY.key), pf = ni > 0 && e > 0 && sh > 0 ? e * sh / ni : null;
    if (num(pf) && pf > 0.97 && pf < 0.999 && !D.targets.some(t => t.metric === 'eps') && res.flows?.epsDiluted) {
      for (const k of Object.keys(res.flows.epsDiluted)) if (num(res.flows.epsDiluted[k])) res.flows.epsDiluted[k] *= pf;
      res.twoClass = 1 - pf; } }
  // Overrides from the page win over everything
  return {...res, kind, drivers: D, qPer, aPer, quarterly, balKey, adjShown: kind === 'std' && (!!opts.spec?.adjEbitdaAdds || D.targets.some(t => t.metric === 'adjEbitda'))};
}

function solve(f, target, lo, hi) {
  let a = lo, b = hi, fa = f(a) - target, fb = f(b) - target;
  if (!num(fa) || !num(fb) || fa * fb > 0) return null;
  for (let i = 0; i < 50; i++) { const mid = (a + b) / 2, fm = f(mid) - target; if (!num(fm)) return null; if (Math.abs(fm) < Math.abs(target) * 1e-7) return mid; if (fa * fm <= 0) { b = mid; fb = fm; } else { a = mid; fa = fm; } }
  return (a + b) / 2;
}

// ---------------------------------------------------------------------------------------------
// Drivers: default (Claude) for every estimate year, then your spec, guidance targets and page edits.
function resolveDrivers(p, m0, cv, opts, {kind, bank, trail, balKey, lastQ, aPer, fys, H}) {
  const val = {}, src = {}, note = {};
  const put = (k, fy, v, s, n) => { if (!num(v)) return; (val[k] = val[k] || {})[fy] = v; (src[k] = src[k] || {})[fy] = s; (note[k] = note[k] || {})[fy] = n || ''; };
  const all = (k, f, s = 'C', n) => fys.forEach((fy, j) => put(k, fy, f(j), s, n));
  const R = (a, b) => { const x = H(a, trail), y = H(b, trail); return num(x) && num(y) && y !== 0 ? x / y : null; };
  const avgYears = (fn, n = 3) => { const vs = m0.allAnnual.slice(-n).map(a => fn(a.key)).filter(num); return vs.length ? vs.reduce((s, v) => s + v, 0) / vs.length : null; };
  const fade = (a, b) => j => a + (b - a) * Math.min(1, j / 4);
  const rev = bank ? 'bankRev' : 'revenue';

  // Latest growth on a same-length basis: the latest quarter vs a year earlier, else LTM, else the last year
  const sameG = k => m0.lines.revenueYoYSame?.[k]?.v ?? m0.lines.revenueYoY?.[k]?.v;
  // starting growth: the latest quarter's year-on-year growth and the last twelve months', averaged, so one quarter's
  // weather or timing doesn't set the path on its own
  const gQ = sameG(lastQ?.key), gL = sameG(trail);
  const g0 = clamp(num(gQ) && num(gL) ? (gQ + gL) / 2 : num(gQ) ? gQ : num(gL) ? gL : 0.05, -0.25, 0.6);
  // Pretax income where the statements leave it out: net income (incl. NCI) + tax
  // A partnership or other pass-through files no income tax line: net income is pretax income, and the rate is 0
  const lastYrs = m0.allAnnual.slice(-3).map(a => a.key), lastQs = (p.quarters || []).filter(q => !q.est).slice(-8).map(q => q.key);
  const noTax = lastYrs.filter(k => num(H('netIncomeTotal', k))).length >= 2 && ![...lastYrs, ...lastQs].some(k => num(H('tax', k)));
  const PT = k => H('pretax', k) ?? (num(H('netIncomeTotal', k)) && num(H('tax', k)) ? H('netIncomeTotal', k) + H('tax', k) : noTax ? H('netIncomeTotal', k) : null);
  // Tax rate: the last four reported quarters, leaving out quarters with a tax benefit (a valuation allowance
  // release, say) so a one-off doesn't set the run rate; else the last 3 years; else 24%
  const recentQ = (p.quarters || []).filter(q => !q.est).slice(-4).filter(q => H('tax', q.key) >= 0 && PT(q.key) > 0);
  const qTax = recentQ.length >= 2 ? recentQ.reduce((s, q) => s + H('tax', q.key), 0) / recentQ.reduce((s, q) => s + PT(q.key), 0) : null;
  const taxR = num(qTax) ? qTax : avgYears(k => { const t = H('tax', k), pt = PT(k); return num(t) && t >= 0 && num(pt) && pt > 0 ? t / pt : null; });
  if (noTax) all('taxRate', () => 0, 'C', 'no income tax line in the last 3 years of filings (a pass-through, such as a partnership): taxed at the owners\' level');
  else all('taxRate', () => clamp(num(taxR) ? taxR : 0.24, 0, 0.3), 'C', num(qTax) ? `last ${recentQ.length} reported quarters${recentQ.length < 4 ? ' (quarters with a tax benefit left out)' : ''}, capped at 30%` : 'average of the last 3 years, capped at 30%');
  const shares = H('sharesDiluted', trail) ?? shares0(m0, H, balKey, trail);
  const dps0 = num(H('dividends', trail)) && shares > 0 ? H('dividends', trail) / shares : 0;
  // Dividend per share: hold the latest annual rate, and raise it with earnings at the recent payout ratio (never cut)
  all('dps', () => dps0, 'C', 'latest rate held, raised with earnings at the recent payout ratio');

  // A year before the opening balance sheet, for average balances
  const yAgo = lastQ ? `Q${lastQ.q}-${lastQ.fy - 1}` : m0.allAnnual.at(-2)?.key;
  const avgBal = n => { const a = H(n, balKey), b = H(n, yAgo); return num(a) ? (a + (num(b) ? b : a)) / 2 : null; };
  const debtOf = k => H('debt', k) ?? H('debtTotal', k);
  const ir0 = (() => { const a = debtOf(balKey), b = debtOf(yAgo), i = H('interestExp', trail), avg = num(a) ? (a + (num(b) ? b : a)) / 2 : null; return num(i) && avg > 0 ? clamp(i / avg, 0.01, 0.15) : 0.06; })();

  if (kind === 'std') {
    // Bought growth: when acquisitions in the latest year top 5% of revenue, or assets grew more than 25% in a year,
    // the latest growth is mostly the deal, so start from the median of the last five years' reported growth
    const acq = H('acquisitions', trail), rv = H('revenue', trail), a0 = H('assets', balKey), a1 = H('assets', yAgo);
    const bought = (num(acq) && rv > 0 && acq / rv > 0.05) || (num(a0) && a1 > 0 && a0 / a1 - 1 > 0.25);
    const ys = m0.allAnnual.slice(-5).map(a => m0.lines.revenueYoYSame?.[a.key]?.v ?? m0.lines.revenueYoY?.[a.key]?.v).filter(num).sort((x, y) => x - y);
    const med = ys.length ? ys[Math.floor((ys.length - 1) / 2)] : null;
    const gStart = bought && num(med) ? clamp(Math.min(g0, med), -0.25, 0.6) : g0;
    all('g', fade(gStart, 0.04), 'C', bought && num(med) ? 'recent growth includes acquisitions, so it starts from the median of the last five years (organic proxy), fading to 4% by the fifth year' : 'latest quarter and last twelve months growth, averaged, fading to 4% by the fifth year');
    const gm = R('grossProfit', 'revenue'), em = R('opIncome', 'revenue');
    if (num(gm)) all('gm', () => gm, 'C', 'held at LTM');
    const oneNote = opts.oneOffs && Object.keys(opts.oneOffs).length ? `held at LTM, without ${opts.oneOffLabel || 'one-off costs'}` : 'held at LTM';
    all('em', () => num(em) ? em : 0, 'C', oneNote);
    const cx = avgYears(k => { const c = H('capex', k), r = H('revenue', k); return num(c) && num(r) && r > 0 ? c / r : null; });
    all('capexPct', () => num(cx) ? cx : 0.03, 'C', 'average of the last 3 years');
    all('sbcPct', () => clamp(R('sbc', 'revenue') ?? 0, 0, 0.5), 'C', 'held at LTM');
    const avgDebt = ((H('debt', trail) || 0) + (H('debt', m0.prevOf?.[trail] || 'LTMp') ?? H('debt', trail) ?? 0)) / 2;
    const ir = num(H('interestExp', trail)) && avgDebt > 0 ? H('interestExp', trail) / avgDebt : 0.06;
    all('intRate', () => clamp(ir, 0.01, 0.15), 'C', 'LTM interest ÷ average debt');
    const bb = avgYears(k => { const b = H('buybacks', k), f = H('fcf', k); return num(b) && num(f) && f > 0 ? b / f : null; });
    all('bbPct', () => clamp(num(bb) ? bb : 0, 0, 1), 'C', 'average share of FCF over the last 3 years');
  } else if (bank) {
    const L0 = H('loans', balKey), Lp = H('loans', m0.prevOf?.[trail] || 'LTMp') ?? H('loans', m0.allAnnual.at(-1).key);
    const gl = num(L0) && num(Lp) && Lp > 0 ? clamp(L0 / Lp - 1, -0.1, 0.2) : 0.04;
    all('gLoans', fade(gl, 0.04), 'C', 'latest year fading to 4%');
    const D0 = H('deposits', balKey), Dp = H('deposits', m0.prevOf?.[trail] || 'LTMp') ?? H('deposits', m0.allAnnual.at(-1).key);
    const gd = num(D0) && num(Dp) && Dp > 0 ? clamp(D0 / Dp - 1, -0.1, 0.2) : 0.04;
    all('gDep', fade(gd, 0.04), 'C', 'latest year fading to 4%');
    const ea = k => (H('cash', k) || 0) + (H('secTotal', k) || 0) + (H('loans', k) || 0);
    const prevK = m0.prevOf?.[trail] === undefined ? null : m0.prevOf[trail];
    const eaAvg = (ea(balKey) + (prevK ? ea(prevK) : ea(balKey))) / 2;
    all('nim', () => num(H('nii', trail)) && eaAvg > 0 ? H('nii', trail) / eaAvg : 0.025, 'C', 'LTM NII ÷ average cash, securities and loans');
    all('gFee', () => 0.04, 'C', '4% a year');
    all('eff', () => clamp(R('nonIntExpense', 'bankRev') ?? 0.6, 0.3, 0.9), 'C', 'held at LTM');
    const lAvg = num(L0) ? (L0 + (num(Lp) ? Lp : L0)) / 2 : null;
    // charge-offs not tagged (some card lenders): the LTM provision stands in for them
    const ncoTagged = num(H('nco', trail)), provL = H('provision', trail);
    if (ncoTagged || !(num(provL) && lAvg > 0)) all('ncoRate', () => ncoTagged && lAvg > 0 ? H('nco', trail) / lAvg : 0.005, 'C', 'LTM net charge-offs ÷ average loans');
    else all('ncoRate', () => clamp(provL / lAvg, 0, 0.2), 'C', 'LTM provision ÷ average loans (the filings don\'t tag charge-offs)');
    // no reserve reported apart from the loans: loans are carried net, so no separate reserve is built
    const aclEver = [m0.allAnnual.at(-1)?.key, balKey].some(k => k && num(H('allowance', k)));
    if (aclEver || !num(L0)) all('aclRatio', () => num(H('allowance', balKey)) && L0 > 0 ? H('allowance', balKey) / L0 : 0.015, 'C', 'held at the latest quarter');
    else all('aclRatio', () => 0, 'C', 'loans are reported net of reserves, so the reserve stays inside them');
    const c = opts.cet1; all('cet1', () => num(c) ? c : 0.12, 'C', num(c) ? 'held at the latest reported CET1 ratio' : 'no CET1 found, 12% assumed');
  } else if (kind === 'bdc') {
    // BDC: the portfolio is everything but cash; income, costs and marks run on its average
    const port = k => { const a = H('assets', k), c = H('cashTotal', k) ?? H('cash', k); return num(a) ? a - (c || 0) : null; };
    const pAvg = (port(balKey) + (port(yAgo) ?? port(balKey))) / 2;
    const tii = H('revenue', trail), nii = H('netInvIncome', trail);
    all('yld', () => pAvg > 0 ? tii / pAvg : 0.1, 'C', 'LTM investment income ÷ average portfolio');
    all('opexRate', () => pAvg > 0 ? clamp((tii - (H('interestExp', trail) || 0) - nii) / pAvg, 0, 0.1) : 0.02, 'C', 'LTM fees, operating costs and excise tax ÷ average portfolio');
    const gr = avgYears(k => { const ni = H('netIncome', k), n = H('netInvIncome', k), pp = port(k); return num(ni) && num(n) && pp > 0 ? (ni - n) / pp : null; });
    all('gainRate', () => clamp(num(gr) ? gr : -0.005, -0.05, 0.02), 'C', 'average net gains or losses of the last 3 years ÷ portfolio');
    const lv = debtOf(balKey) / H('equity', balKey);
    all('lev', () => num(lv) && lv > 0 ? lv : 1, 'C', 'held at the latest quarter');
    all('intRate', () => ir0, 'C', 'LTM interest ÷ average debt');
  } else if (kind === 'ins') {
    // P&C insurer: premiums earned grow, losses and expenses run at their ratios, investments earn their yield
    const npe = H('premiumsEarned', trail), npeP = H('premiumsEarned', m0.prevOf?.[trail] || 'LTMp') ?? H('premiumsEarned', m0.allAnnual.at(-2)?.key);
    const gn = num(npeP) && npeP > 0 ? clamp(npe / npeP - 1, -0.2, 0.4) : 0.05;
    all('gNpe', fade(gn, 0.04), 'C', 'LTM growth fading to 4% by the fifth year');
    all('lossRatio', () => H('lossesIncurred', trail) / npe, 'C', 'held at LTM');
    all('expRatio', () => ((H('acqCost', trail) || 0) + (H('otherUwExp', trail) || 0)) / npe, 'C', 'held at LTM');
    const ia = avgBal('investments');
    all('invYield', () => num(H('netInvIncome', trail)) && ia > 0 ? H('netInvIncome', trail) / ia : 0.035, 'C', 'LTM net investment income ÷ average investments');
    const eq = H('equity', balKey);
    all('pts', () => eq > 0 ? npe / eq : 2, 'C', 'held at LTM premiums earned ÷ latest equity; buybacks return capital above it');
    all('intRate', () => ir0, 'C', 'LTM interest ÷ average debt');
  } else if (kind === 'grp') {
    const g = opts.grpBase;
    const gn = num(g.npeP) && g.npeP > 0 ? clamp(g.npe / g.npeP - 1, -0.2, 0.4) : 0.05;
    all('gNpe', fade(gn, 0.04), 'C', 'LTM growth fading to 4% by the fifth year');
    // Underwriting through the cycle: the loss ratio fades so the combined ratio reaches the 20-year average the
    // 2025 letter gives, since one good year isn't the run rate (letters 2015, 2025); the expense ratio holds
    const crT = CR_AVG.y20, lrT = crT - g.er;
    if (num(g.lr) && num(g.er) && lrT > 0) all('lossRatio', fade(g.lr, lrT), 'C', `LTM, fading by the fourth year to a combined ratio of ${(crT * 100).toFixed(1)}%, Berkshire's 20-year average to ${CR_AVG.at} (${CR_AVG.src} letter)`);
    else all('lossRatio', () => g.lr, 'C', 'held at LTM');
    all('expRatio', () => g.er, 'C', 'held at LTM');
    // growth bought with acquisitions (more than 2% of the businesses' revenue spent on them in the year) isn't
    // repeated: the acquired revenue is already in the run rate, and the businesses grow with the economy
    const go = num(g.opsP) && g.opsP > 0 ? clamp(g.ops / g.opsP - 1, -0.15, 0.15) : null, bought = g.acq > 0.02 * g.ops;
    if (num(go) && !bought) all('gOps', fade(go, 0.04), 'C', 'LTM growth of revenue other than premiums and investment income, fading to 4% by the fifth year');
    else all('gOps', () => 0.04, 'C', num(go) ? `4%, roughly nominal GDP: LTM growth of ${(go * 100).toFixed(1)}% includes businesses bought for ${(g.acq / 1e9).toFixed(1)}B in the year, whose revenue is already in the run rate` : '4%, roughly nominal GDP');
    all('opsMargin', () => g.opsPt / g.ops, 'C', 'held at LTM: revenue less costs, less underwriting income and investment income, ÷ that revenue');
    all('invYield', () => (g.pile + g.pileP) / 2 > 0 ? g.inv / ((g.pile + g.pileP) / 2) : 0.03, 'C', 'LTM interest, dividend and other investment income ÷ average cash, Treasury bills, fixed maturities and stocks');
    all('capexOps', () => g.ops > 0 ? g.capex / g.ops : 0, 'C', 'held at LTM');
  }

  // Revenue build from a KPI (units × revenue per unit) when the spec names one
  const build = opts.spec?.build;
  if (build && kind === 'std') { all('gVol', fade(g0, 0.04), 'C', 'latest quarter and last twelve months growth, averaged, fading to 4%'); all('gPrice', () => 0, 'C', 'held flat'); }

  // Spec values (your Drive model 'Y' or guidance 'G'), and targets the engine solves for
  const targets = [];
  const spec = opts.spec || {};
  for (const [k, byFy] of Object.entries(spec.drivers || {})) for (const [fy, c] of Object.entries(byFy || {}))
    if (fys.includes(+fy) && num(c?.v)) put(k, +fy, c.v, ['Y', 'G', 'C'].includes(c.s) ? c.s : 'G', c.note);
  // metric: [driver it solves, low, high, flow it reads if named differently]
  const TGT = {
    bank: {revenue: ['gFee', -0.6, 2, 'bankRev'], nii: ['nim', 0, 0.1], nonIntExpense: ['eff', 0.1, 1.5], netIncome: ['eff', 0.1, 1.5], eps: ['eff', 0.1, 1.5, 'epsDiluted']},
    std: {revenue: [build ? 'gVol' : 'g', -0.6, 3], opIncome: ['em', -1, 1], ebitda: ['em', -1, 1], adjEbitda: ['em', -1, 1], eps: ['em', -1, 1, 'epsDiluted']},
    bdc: {nii: ['yld', 0, 0.4, 'netInvIncome'], netInvIncome: ['yld', 0, 0.4], revenue: ['yld', 0, 0.4], netIncome: ['gainRate', -0.3, 0.2], eps: ['gainRate', -0.3, 0.2, 'epsDiluted']},
    ins: {premiumsEarned: ['gNpe', -0.6, 2], revenue: ['gNpe', -0.6, 2], netIncome: ['lossRatio', 0, 2], eps: ['lossRatio', 0, 2, 'epsDiluted'], netInvIncome: ['invYield', 0, 0.2]},
    grp: {premiumsEarned: ['gNpe', -0.6, 2], netIncome: ['opsMargin', -0.5, 0.5], eps: ['opsMargin', -0.5, 0.5, 'epsDiluted']},
  }[kind];
  const addT = (metric, fy, v, s, n) => { const d = TGT[metric]; if (!d || !fys.includes(fy) || !num(v)) return; if (targets.some(t => t.driver === d[0] && t.fy === fy)) return;
    targets.push({metric, flow: d[3], fy, v, s, note: n, driver: d[0], lo: d[1], hi: d[2]}); };
  for (const t of spec.targets || []) addT(t.metric, +t.fy, t.v, ['Y', 'G', 'C'].includes(t.s) ? t.s : 'G', t.note);
  for (const t of opts.guide || []) addT(t.metric, t.fy, t.v, 'G', t.note);
  // Page edits
  const ov = opts.overrides || {};
  for (const [k, byFy] of Object.entries(ov)) for (const [fy, v] of Object.entries(byFy || {})) if (fys.includes(+fy) && num(v)) put(k, +fy, v, 'U', 'edited on the page');
  // A level you, the company or a page edit set (a dividend, leverage, a ratio) holds in the later years Claude would
  // otherwise fill; growth rates are left to fade
  const HOLD = ['dps', 'lev', 'nim', 'ncoRate', 'aclRatio', 'cet1', 'pts', 'lossRatio', 'expRatio', 'invYield', 'yld', 'opexRate', 'gainRate', 'taxRate', 'intRate', 'capexPct', 'sbcPct', 'bbPct', 'opsMargin', 'capexOps'];
  for (const k of HOLD) { if (!src[k]) continue; let from = null;
    for (const fy of fys) { const s = src[k][fy];
      if (s && s !== 'C') from = fy; else if (from != null && num(val[k][from])) { val[k][fy] = val[k][from]; note[k][fy] = `held at the ${from} level`; } } }
  // A dividend set by you or the company carries into later Claude years (dividends aren't cut by default)
  for (let i = 1; i < fys.length; i++) if (src.dps?.[fys[i]] === 'C' && val.dps[fys[i - 1]] > val.dps[fys[i]]) { val.dps[fys[i]] = val.dps[fys[i - 1]]; note.dps[fys[i]] = 'carried from the year before, raised with earnings at the recent payout ratio'; }
  // An edited driver stops a target from overwriting it
  const kept = targets.filter(t => src[t.driver]?.[t.fy] !== 'U');
  // Solved in time order, and within a year the top line before margins, so a later solve can't pull an
  // earlier-solved target off (an EPS target solved before a revenue target in the same year would drift)
  const TOP = new Set(['g', 'gVol', 'gPrice', 'gNpe', 'gFee', 'gLoans', 'gDep', 'yld', 'nim']);
  kept.sort((x, y) => x.fy - y.fy || (TOP.has(y.driver) ? 1 : 0) - (TOP.has(x.driver) ? 1 : 0));
  return {val, src, note, targets: kept, build};
}

// ---------------------------------------------------------------------------------------------
// Shared helpers for both engines
function scaffold(p, m0, ctx) {
  const {qPer, aPer, quarterly, lastQ} = ctx;
  const flows = {}, bal = {};
  const setF = (n, k, v) => { (flows[n] = flows[n] || {})[k] = v; };
  const setB = (n, k, v) => { (bal[n] = bal[n] || {})[k] = v; };
  const adjAdd = ctx.adjAdd || ['da', 'sbc'];
  const F = (n, k) => { const e = flows[n]?.[k]; if (num(e)) return e; const v = m0.lines[n]?.[k]?.v; if (num(v)) return v;
    // Reported periods without adjusted EBITDA: EBIT plus the add-backs the model uses
    if (n === 'adjEbitda') { if (num(ctx.adjActual?.[k])) return ctx.adjActual[k];
      const o = m0.lines.opIncome?.[k]?.v, r = m0.lines.revenue?.[k]?.v; return num(o) ? o + adjAdd.reduce((s, a) => s + (m0.lines[a]?.[k]?.v || 0), 0) + (ctx.adjGap || 0) * (r || 0) : null; }
    if (n === 'fx') return 0;
    return null; };
  const B = (n, k) => { const e = bal[n]?.[k]; if (num(e)) return e; const v = m0.lines[n]?.[k]?.v; return num(v) ? v : null; };
  // Same quarter a year earlier, the quarter before, and the days in any period
  const qKey = (q, fy) => `Q${q}-${fy}`;
  const days = {};
  for (const y of ctx.cv.years) days[y.key] = y.days;
  for (const q of ctx.cv.quarters) if (num(q.days)) days[q.key] = q.days;
  for (const x of [...qPer, ...aPer]) days[x.key] = x.days;
  const seq = [...(p.quarters || []).filter(q => !q.est).map(q => q.key), ...qPer.map(q => q.key)];
  const prevQ = k => { const i = seq.indexOf(k); return i > 0 ? seq[i - 1] : null; };
  // A quarter's share of the year's dividend: the same quarter's share a year earlier when all four were paid
  // (a special or variable dividend paid once a year stays in its quarter), else by days
  const divShare = (per, annual) => { if (annual) return 1;
    const ly = [1, 2, 3, 4].map(q => m0.lines.dividends?.[qKey(q, per.fy - 1)]?.v ?? flows.dividends?.[qKey(q, per.fy - 1)]);
    const tot = ly.every(v => num(v) && v >= 0) ? ly.reduce((a, b) => a + b, 0) : 0;
    return tot > 0 ? ly[per.q - 1] / tot : days[per.key] / (days['FY' + per.fy] || 365); };
  // Last year's EPS for the payout rule: reported diluted EPS, else net income over diluted shares (none if neither)
  // Earnings per share a payout ratio applies to. A reported year whose net income is mostly a one-off below the
  // tax line (a gain on discontinued operations, say) uses its continuing earnings, so a sale doesn't set the dividend.
  const epsOf = k => { const n = F('netIncome', k), t = F('netIncomeTotal', k) ?? n, pt = F('pretax', k), tx = F('tax', k), sh = F('sharesDiluted', k) ?? F('sharesBasic', k);
    if (num(n) && num(pt) && num(t) && Math.abs(t - (pt - (tx || 0))) > 0.25 * Math.max(Math.abs(t), 1) && sh > 0) return (pt - (tx || 0)) * (Math.abs(t) > 0 ? n / t : 1) / sh;
    const e = F('epsDiluted', k); if (num(e)) return e; return num(n) && sh > 0 ? n / sh : null; };
  return {flows, bal, setF, setB, F, B, qKey, days, prevQ, quarterly, lastQ, divShare, epsOf};
}

// Fill each estimate fiscal year from its quarters (flows summed, balances at Q4), or leave it for the annual step.
// Seasonality of a flow: each quarter's amount per day against its fiscal year's, over up to the last three complete
// years. A year whose quarters all sit within 0.15 of the median pattern counts as typical; the index is the average of
// the typical years, so one odd year (a one-off gain or sale, a mis-filed quarter) doesn't set it. With fewer than two
// typical years the line is too uneven by quarter to forecast a pattern (flat: each quarter gets the year's rate per day)
function seasIdx(m0, S, H, line) {
  const idx = {}; let flat = false;
  const yrs = m0.allAnnual.slice(-3).filter(a => [1, 2, 3, 4].every(qn => num(H(line, S.qKey(qn, a.fy))) && H(line, S.qKey(qn, a.fy)) > 0 && S.days[S.qKey(qn, a.fy)] > 0));
  const pats = yrs.map(a => { const ks = [1, 2, 3, 4].map(x => S.qKey(x, a.fy)); const tot = ks.reduce((t, k) => t + H(line, k), 0), td = ks.reduce((t, k) => t + S.days[k], 0);
    return ks.map(k => (H(line, k) / S.days[k]) / (tot / td)); });
  if (pats.length >= 2) {
    const med = [0, 1, 2, 3].map(i => { const v = pats.map(x => x[i]).sort((a, b) => a - b); return v.length % 2 ? v[(v.length - 1) / 2] : (v[v.length / 2 - 1] + v[v.length / 2]) / 2; });
    const typ = pats.filter(x => x.every((v, i) => Math.abs(v - med[i]) <= 0.15));
    if (typ.length >= 2) { [1, 2, 3, 4].forEach((qn, i) => { idx[qn] = typ.reduce((t, x) => t + x[i], 0) / typ.length; });
      const mean = [1, 2, 3, 4].reduce((a, qn) => a + idx[qn], 0) / 4; for (const qn of [1, 2, 3, 4]) idx[qn] /= mean; }
    else { flat = true; for (const qn of [1, 2, 3, 4]) idx[qn] = 1; } }
  return {idx, flat};
}
// Opening share count: shares outstanding at the last balance sheet, else the latest quarter's diluted shares, else
// diluted shares over the trailing period, else
// the latest period that has either (a filer whose quarterly reports leave the count out, Nintendo's say)
function shares0(m0, H, balKey, trail) {
  const ok = v => num(v) && v > 0;
  // (the latest quarter's diluted count before the trailing average, which lags a buyback or a merger: Rayonier's
  // 2026 issue for PotlatchDeltic would otherwise open the forecast a quarter of the way back to the old count)
  for (const v of [H('sharesOut', balKey), H('sharesDiluted', balKey), H('sharesDiluted', trail)]) if (ok(v)) return v;
  const pers = [...(m0.quarters || []), ...(m0.allAnnual || [])].filter(x => !x.est).sort((a, b) => (b.end > a.end ? 1 : b.end < a.end ? -1 : 0));
  for (const x of pers) for (const n of ['sharesOut', 'sharesDiluted', 'sharesBasic']) if (ok(H(n, x.key))) return H(n, x.key);
  return null;
}
function rollUpYear(S, a, flowNames, balNames) {
  const ks = [1, 2, 3, 4].map(q => S.qKey(q, a.fy));
  for (const n of flowNames) { const vs = ks.map(k => S.F(n, k)); if (vs.every(num)) S.setF(n, a.key, vs.reduce((s, v) => s + v, 0)); }
  for (const n of balNames) { const v = S.B(n, ks[3]); if (num(v)) S.setB(n, a.key, v); }
  // Diluted shares: the average of the quarters that have them (a reported quarter can be missing the figure), and EPS on it
  const sh = ks.map(k => S.F('sharesDiluted', k)).filter(num);
  if (sh.length) { S.setF('sharesDiluted', a.key, sh.reduce((s, v) => s + v, 0) / sh.length); const ni = S.F('netIncome', a.key); if (num(ni)) S.setF('epsDiluted', a.key, ni / S.F('sharesDiluted', a.key)); }
}

// ---------------------------------------------------------------------------------------------
// Standard companies
const STD_FLOWS = ['revenue', 'cogs', 'grossProfit', 'rnd', 'sga', 'otherOpex', 'opIncome', 'interestExp', 'otherNonop', 'pretax', 'tax', 'netIncomeTotal', 'nciPref', 'netIncome',
  'da', 'sbc', 'wcChange', 'cfo', 'capex', 'acquisitions', 'cfi', 'buybacks', 'dividends', 'debtIssued', 'debtRepaid', 'cff', 'fx', 'cashChange', 'fcf', 'adjEbitda', 'ebitda', 'volume'];
const STD_BAL = ['cash', 'stInvest', 'receivables', 'inventory', 'otherCA', 'currentAssets', 'ppe', 'rou', 'goodwill', 'intangibles', 'otherNCA', 'assets',
  'payables', 'otherCL', 'debtCurrent', 'leaseLiabCur', 'currentLiab', 'debt', 'revolver', 'leaseNC', 'otherNCL', 'liabilities', 'tempEquity', 'equity', 'nci', 'equityTotal', 'sharesOut', 'balanceCheck'];

function runStd(p, m0, cv, opts, ctx) {
  const {drv, trail, balKey, qPer, aPer, H, quarterly} = ctx;
  let adjAdd = opts.spec?.adjEbitdaAdds || ['da', 'sbc'];    // adjusted EBITDA = EBIT + these (D&A and stock comp unless your model says otherwise)
  // The company's own adjusted EBITDA (from your KPI rows) sets what the other add-backs run at, as a share of revenue:
  // the trailing four quarters if all are there, else the latest fiscal year. An add-back the statements don't
  // report for those periods is left to that share too, so nothing is counted twice.
  const adjActual = opts.adjActual || null;
  const adjGap = (() => { if (!adjActual) return 0;
    const lq = (p.quarters || []).filter(q => !q.est).slice(-4).map(q => q.key);
    const sets = [lq.length === 4 && lq.every(k => num(adjActual[k])) ? lq : null, ...m0.allAnnual.slice().reverse().map(a => num(adjActual[a.key]) ? [a.key] : null)].filter(Boolean);
    for (const ks of sets) {
      if (!ks.every(k => num(H('opIncome', k)) && H('revenue', k) > 0)) continue;
      adjAdd = adjAdd.filter(a => ks.every(k => num(H(a, k))));
      const r = ks.reduce((s, k) => s + H('revenue', k), 0), x = ks.reduce((s, k) => s + H('opIncome', k) + adjAdd.reduce((t, a) => t + H(a, k), 0), 0);
      return clamp((ks.reduce((s, k) => s + adjActual[k], 0) - x) / r, -0.2, 0.2);
    }
    return 0; })();
  const S = scaffold(p, m0, {...ctx, cv, adjAdd, adjActual, adjGap});
  const d = (k, fy) => drv[k]?.[fy];
  const price = num(opts.price) && opts.price > 0 ? opts.price : null;
  const R = (a, b, k = trail) => { const x = H(a, k), y = H(b, k); return num(x) && num(y) && y !== 0 ? x / y : null; };
  const classified = num(H('currentAssets', balKey)) && num(H('currentLiab', balKey));
  // Opening balance sheet, every line (the "other" lines are what the named lines leave of each reported total)
  const z = v => num(v) ? v : 0;
  const open = {
    cash: z(H('cash', balKey)), stInvest: z(H('stInvest', balKey)), receivables: z(H('receivables', balKey)), inventory: z(H('inventory', balKey)),
    otherCA: classified ? z(H('otherCA', balKey)) : 0, ppe: z(H('ppe', balKey)), rou: z(H('rou', balKey)), goodwill: z(H('goodwill', balKey)), intangibles: z(H('intangibles', balKey)),
    payables: z(H('payables', balKey)), otherCL: classified ? z(H('otherCL', balKey)) : 0, leaseLiabCur: z(H('leaseLiabCur', balKey)),
    debt: z(H('debt', balKey)), revolver: 0, tempEquity: z(H('tempEquity', balKey)),
    equity: z(H('equity', balKey)), nci: z(H('nci', balKey)), sharesOut: shares0(m0, H, balKey, trail),
  };
  open.leaseNC = z(H('lease', balKey)) - open.leaseLiabCur;
  const assets0 = H('assets', balKey), liab0 = H('liabilities', balKey) ?? (assets0 - open.equity - open.nci - open.tempEquity);
  open.currentAssets = classified ? H('currentAssets', balKey) : null;
  const caNamed = open.cash + open.stInvest + open.receivables + open.inventory + open.otherCA;
  open.otherNCA = assets0 - caNamed - open.ppe - open.rou - open.goodwill - open.intangibles;
  // (short-term borrowings are in debt and out of other current liabilities, so they count as current)
  const dcShare = open.debt > 0 ? clamp((z(H('debtCurrent', balKey)) + z(H('stBorrow', balKey))) / open.debt, 0, 1) : 0;
  const clNamed = open.payables + open.otherCL + open.leaseLiabCur + open.debt * dcShare;
  open.otherNCL = liab0 - clNamed - open.debt * (1 - dcShare) - open.leaseNC;
  // Seasonal offsets: how far each quarter's margins sit from the four quarters ending with it, averaged over up to
  // the last three years, so one odd quarter doesn't set the pattern; a quarter over 10 points off its own
  // year (a write-down, say) is left out
  const tGM = R('grossProfit', 'revenue'), tEM = R('opIncome', 'revenue');
  const off = {gm: {}, em: {}};
  const actQ = (p.quarters || []).filter(q => !q.est);
  const sums = {gm: {}, em: {}};
  actQ.slice(-12).forEach(q => {
    const i = actQ.indexOf(q), win = actQ.slice(Math.max(0, i - 3), i + 1);
    if (win.length < 4) return;
    const tot = k => win.reduce((s, w) => s + (num(H(k, w.key)) ? H(k, w.key) : NaN), 0);
    const r = H('revenue', q.key), rw = tot('revenue'); if (!(r > 0) || !(rw > 0)) return;
    for (const [o, k] of [['gm', 'grossProfit'], ['em', 'opIncome']]) {
      const v = H(k, q.key), vw = tot(k); if (!num(v) || !num(vw)) continue;
      const d = v / r - vw / rw; if (Math.abs(d) > 0.1) continue;
      (sums[o][q.q] ||= []).push(d);
    }
  });
  for (const o of ['gm', 'em']) for (const [qn, ds] of Object.entries(sums[o])) off[o][qn] = ds.reduce((a, b) => a + b, 0) / ds.length;
  // the offsets net to zero over a year, so the year's margin stays the driver's
  for (const o of ['gm', 'em']) { const qs4 = [1, 2, 3, 4].filter(qn => num(off[o][qn])); if (qs4.length === 4) { const mean = qs4.reduce((a, qn) => a + off[o][qn], 0) / 4; for (const qn of qs4) off[o][qn] -= mean; } }
  // Opex split by line (R&D, SG&A, other) in their trailing shares
  const opex = (H('grossProfit', trail) ?? H('revenue', trail)) - (H('opIncome', trail) ?? 0);
  const share = {rnd: opex > 0 ? z(H('rnd', trail)) / opex : 0, sga: opex > 0 ? z(H('sga', trail)) / opex : 0};
  share.otherOpex = 1 - share.rnd - share.sga;
  const hasCogs = num(tGM) && num(H('cogs', trail));
  const daRate = (() => { const da = H('da', trail), b = (open.ppe + open.intangibles); return num(da) && b > 0 ? da / b : 0.1; })();
  const yld = (() => { const o = H('otherNonop', trail), c = open.cash + open.stInvest; return num(o) && c > 0 ? clamp(o / c, 0, 0.05) : 0.03; })();
  const nciShare = (() => { const t = H('netIncomeTotal', trail), n = H('netIncome', trail); return num(t) && num(n) && Math.abs(t) > 0 ? clamp((t - n) / t, -0.5, 0.95) : 0; })();
  const trailRev = H('revenue', trail);
  const minCash = opts.spec?.policy?.minCash ?? Math.min(open.cash, 0.03 * z(trailRev));
  const refinance = !!opts.spec?.policy?.refinance;
  const payout = payoutOf(m0, H, 0);
  // Maturities (as of the latest annual report) by year after that report
  const mk = m0.allAnnual.at(-1).key, mats = [1, 2, 3, 4, 5].map(i => z(H('debtMat' + i, mk)));
  const hasMats = mats.some(v => v > 0);
  const build = opts.spec?.build && opts.kpis?.volume ? opts.kpis : null;

  const {idx: seas, flat: seasonFlat} = seasIdx(m0, S, H, 'revenue');
  const seasonal = num(seas[1]);

  // A step change in size (a merger: Rayonier's with PotlatchDeltic in January 2026): when each of the latest two
  // reported quarters runs over 1.5x its year-ago quarter, a quarter forecast from a year-ago quarter before the step
  // takes that ratio instead of the growth rate, so the year's last quarter isn't forecast at the old company's size
  const stepUp = (() => { const lq = S.lastQ || ctx.lastQ; if (!lq) return null;
    const k1 = S.qKey(lq.q, lq.fy), k0 = S.prevQ(k1); if (!k0) return null;
    const ya = k => { const m = /^Q(\d)-(\d+)$/.exec(k); return m ? S.qKey(+m[1], +m[2] - 1) : null; };
    const r = [k0, k1].map(k => { const a = S.F('revenue', k), b = S.F('revenue', ya(k)); return num(a) && num(b) && b > 0 ? a / b : null; });
    if (!r.every(x => num(x) && x > 1.5)) return null;
    const a = S.F('revenue', k0) + S.F('revenue', k1), b = S.F('revenue', ya(k0)) + S.F('revenue', ya(k1));
    return {ratio: a / b, from: k0}; })();
  let st = {...open}, prevKey = balKey;
  let dpsByFy = {};
  const step = (per, annual) => {
    const fy = per.fy, k = per.key, dd = S.days[k];
    // Revenue: the same period a year earlier, per day, grown, times this period's days
    const pk = annual ? 'FY' + (fy - 1) : S.qKey(per.q, fy - 1);
    const lastRev = S.F('revenue', pk), lastDays = S.days[pk] || (annual ? 365 : 91);
    let rev, vol = null;
    if (build) {
      const v0 = S.F('volume', pk) ?? build.volume[pk], r0 = lastRev;
      if (num(v0) && v0 > 0 && num(r0)) { vol = v0 / lastDays * dd * (1 + d('gVol', fy)); rev = vol * (r0 / v0) * (1 + d('gPrice', fy)); }
    }
    // ...the year before's revenue per day, shaped by the quarter's seasonal index, when four full quarters are there
    if (!num(rev) && !annual && seasonal) { const ks = [1, 2, 3, 4].map(x => S.qKey(x, fy - 1)), rs = ks.map(k => S.F('revenue', k)), ds = ks.map(k => S.days[k]);
      if (rs.every(num) && ds.every(x => x > 0)) rev = rs.reduce((a, b) => a + b, 0) / ds.reduce((a, b) => a + b, 0) * seas[per.q] * dd * (1 + d('g', fy)); }
    if (!num(rev)) rev = num(lastRev) ? lastRev / lastDays * dd * (1 + d('g', fy)) : z(trailRev) / 365 * dd * (1 + d('g', fy));   // no year-ago quarter (annual-only filers): the trailing year, grown
    if (stepUp && !annual && num(rev) && S.F('revenue', stepUp.from) != null) {
      const before = S.qKey(per.q, fy - 1), seqAll = [...(p.quarters || []).filter(q => !q.est).map(q => q.key)];
      if (seqAll.indexOf(before) >= 0 && seqAll.indexOf(before) < seqAll.indexOf(stepUp.from) - 1) rev = rev / (1 + d('g', fy)) * stepUp.ratio; }
    const gmv = hasCogs ? d('gm', fy) + (annual ? 0 : (off.gm[per.q] || 0)) : null;
    const emv = d('em', fy) + (annual ? 0 : (off.em[per.q] || 0));
    const gp = hasCogs ? rev * gmv : rev, cogs = hasCogs ? rev - gp : 0;
    const ebit = rev * emv, opx = gp - ebit;
    const da = daRate * (st.ppe + st.intangibles) * dd / 365;
    const sbc = rev * d('sbcPct', fy), capex = rev * d('capexPct', fy), acq = 0;
    // Working capital: each balance moves with revenue (or cost of revenue) vs the same period a year earlier
    // ...or, with no year-ago period, vs the period before; with neither (annual-only filers), vs the latest fiscal year
    const fyK = m0.allAnnual.at(-1).key, fyDays = S.days[fyK] || 365;
    // a balance runs at its share of the same period a year earlier (its seasonal level), unless that share is over
    // twice or under half the latest period's, a one-off then (assets held for sale at a year end, say)
    const ratioTo = (n, base) => { const b0 = S.B(n, pk), r0 = S.F(base, pk), rp = S.F(base, prevKey);
      const last = num(st[n]) && num(rp) && rp ? st[n] / rp : null, lastP = num(last) ? last * (S.days[prevKey] || dd) / dd : null;   // per the same days
      if (num(b0) && num(r0) && r0 !== 0) { const y = b0 / r0;
        if (num(lastP) && Math.abs(lastP) > 0 && (Math.abs(y) > 2 * Math.abs(lastP) || Math.abs(y) < 0.5 * Math.abs(lastP)) && n !== 'receivables' && n !== 'inventory' && n !== 'payables') return lastP;
        return y; }
      if (num(last)) return last;
      const ra = S.F(base, fyK); return num(st[n]) && num(ra) && ra ? st[n] / ra * (annual ? 1 : fyDays / dd) : 0; };
    const costBase = hasCogs ? 'cogs' : 'revenue', cb = hasCogs ? cogs : rev;
    const ar = ratioTo('receivables', 'revenue') * rev, inv = ratioTo('inventory', costBase) * cb, oca = classified ? ratioTo('otherCA', 'revenue') * rev : 0;
    const ap = ratioTo('payables', costBase) * cb, ocl = classified ? ratioTo('otherCL', 'revenue') * rev : 0;
    const dWC = (ar - st.receivables) + (inv - st.inventory) + (oca - st.otherCA) - (ap - st.payables) - (ocl - st.otherCL);
    // Scheduled repayments: maturities in the year after the latest 10-K, spread across that year's quarters
    const yIdx = fy - m0.allAnnual.at(-1).fy;     // 1 = the year after the latest 10-K
    const sched = hasMats && yIdx >= 1 && yIdx <= 5 ? mats[yIdx - 1] * dd / (S.days['FY' + fy] || 365) : 0;
    const repay = Math.min(sched, st.debt);
    const issue = refinance ? repay : 0;
    // Dividends per share: this year's rate
    if (!(fy in dpsByFy)) { const prior = dpsByFy[fy - 1] ?? d('dps', fy); const epsPrior = S.epsOf('FY' + (fy - 1));
      dpsByFy[fy] = (ctx.src?.dps?.[fy] || 'C') !== 'C' && num(d('dps', fy)) ? d('dps', fy) : Math.max(prior, num(epsPrior) && epsPrior > 0 ? payout * epsPrior : 0); }
    // Iterate: interest on average balances, then cash, revolver and buybacks
    let intExp = d('intRate', fy) * st.debt * dd / 365, onop = yld * (st.cash + st.stInvest) * dd / 365, out;
    for (let it = 0; it < 6; it++) {
      const pretax = ebit - intExp + onop;
      const tax = Math.max(0, pretax) * d('taxRate', fy);
      const nit = pretax - tax, nciInc = nit * nciShare, ni = nit - nciInc;
      const shBeg = st.shares ?? shares0(m0, H, balKey, trail);
      const cfo = nit + da + sbc - dWC;
      const fcf = cfo - capex;
      const divs = (dpsByFy[fy] || 0) * S.divShare(per, annual) * shBeg;
      const debtAfter = st.debt - repay + issue;
      let pre = st.cash + cfo - capex - acq + issue - repay - divs;
      let bb = Math.max(0, Math.min(d('bbPct', fy) * Math.max(fcf, 0), pre - minCash));
      pre -= bb;
      // short of cash: sell short-term investments before drawing a revolver (uniQure holds most of its cash in them)
      const sell = pre < minCash ? Math.min(Math.max(st.stInvest, 0), minCash - pre) : 0; pre += sell;
      let rv = st.revolver, draw = 0, rvPay = 0;
      if (pre < minCash) { draw = minCash - pre; rv += draw; pre = minCash; }
      else if (rv > 0) { rvPay = Math.min(rv, pre - minCash); rv -= rvPay; pre -= rvPay; }
      const cash = pre, debtEnd = debtAfter;      // term debt; the revolver is rv
      const intNew = d('intRate', fy) * ((st.debt + st.revolver) + (debtEnd + rv)) / 2 * dd / 365;
      const onopNew = yld * ((st.cash + st.stInvest) + (cash + st.stInvest - sell)) / 2 * dd / 365;
      const sh = price ? Math.max(shBeg * 0.5, shBeg + (sbc - bb) / price) : shBeg;
      out = {rev, cogs, gp, ebit, opx, intExp, onop, pretax, tax, nit, nciInc, ni, da, sbc, capex, acq, sell, dWC, cfo, fcf, divs, bb, issue: issue + draw, repay: repay + rvPay, cash, rv, debtEnd, ar, inv, oca, ap, ocl, shBeg, sh, vol};
      if (Math.abs(intNew - intExp) < 0.5 && Math.abs(onopNew - onop) < 0.5) break;
      intExp = intNew; onop = onopNew;
    }
    const o = out;
    const daPPE = (st.ppe + st.intangibles) > 0 ? o.da * st.ppe / (st.ppe + st.intangibles) : o.da;
    const ns = {...st, cash: o.cash, stInvest: st.stInvest - o.sell, receivables: o.ar, inventory: o.inv, otherCA: o.oca, payables: o.ap, otherCL: o.ocl,
      ppe: st.ppe + o.capex - daPPE, intangibles: st.intangibles - (o.da - daPPE), goodwill: st.goodwill + o.acq,
      debt: o.debtEnd, revolver: o.rv, equity: st.equity + o.ni + o.sbc - o.bb - o.divs, nci: st.nci + o.nciInc, shares: o.sh, sharesOut: o.sh};
    const debtAll = ns.debt + ns.revolver;
    const ca = ns.cash + ns.stInvest + ns.receivables + ns.inventory + ns.otherCA;
    const assets = ca + ns.ppe + ns.rou + ns.goodwill + ns.intangibles + ns.otherNCA;
    const cl = ns.payables + ns.otherCL + ns.leaseLiabCur + debtAll * dcShare;
    const liab = cl + debtAll * (1 - dcShare) + ns.leaseNC + ns.otherNCL;
    const check = assets - liab - ns.tempEquity - ns.equity - ns.nci;
    // Record
    const F = (n, v) => S.setF(n, k, v), B = (n, v) => S.setB(n, k, v);
    F('revenue', o.rev); if (hasCogs) { F('cogs', o.cogs); F('grossProfit', o.gp); }
    F('rnd', o.opx * share.rnd); F('sga', o.opx * share.sga); F('otherOpex', o.opx * share.otherOpex); F('opIncome', o.ebit);
    F('interestExp', o.intExp); F('otherNonop', o.onop); F('pretax', o.pretax); F('tax', o.tax); F('netIncomeTotal', o.nit); F('nciPref', o.nciInc); F('netIncome', o.ni);
    F('sharesDiluted', (o.shBeg + o.sh) / 2); F('epsDiluted', o.ni / ((o.shBeg + o.sh) / 2));
    F('da', o.da); F('sbc', o.sbc); F('ebitda', o.ebit + o.da); F('fx', 0); F('adjEbitda', o.ebit + adjAdd.reduce((s, n) => s + z({da: o.da, sbc: o.sbc}[n]), 0) + adjGap * o.rev);
    F('wcChange', -o.dWC); F('cfo', o.cfo); F('capex', o.capex); F('acquisitions', o.acq); F('cfi', -o.capex - o.acq + o.sell); F('fcf', o.fcf);
    F('buybacks', o.bb); F('dividends', o.divs); F('debtIssued', o.issue); F('debtRepaid', o.repay); F('cff', o.issue - o.repay - o.bb - o.divs);
    F('cashChange', o.cash - st.cash); if (num(o.vol)) F('volume', o.vol);
    for (const n of ['cash', 'stInvest', 'receivables', 'inventory', 'otherCA', 'ppe', 'rou', 'goodwill', 'intangibles', 'otherNCA', 'payables', 'otherCL', 'leaseLiabCur', 'leaseNC', 'otherNCL', 'tempEquity', 'equity', 'nci', 'sharesOut', 'revolver']) B(n, ns[n]);
    B('debt', debtAll); B('debtCurrent', debtAll * dcShare); B('currentAssets', classified ? ca : null); B('assets', assets);
    B('currentLiab', classified ? cl : null); B('liabilities', liab); B('equityTotal', ns.equity + ns.nci); B('balanceCheck', check);
    st = ns; prevKey = k;
  };
  for (const q of qPer) step(q, false);
  for (const a of aPer) {
    if (quarterly && a.j < 3) rollUpYear(S, a, STD_FLOWS, STD_BAL);
    else step(a, true);
  }
  return {flows: S.flows, bal: S.bal, minCash, hasMats, refinance, classified, adjGap, adjAdd, seasonal: seasonal ? [1, 2, 3, 4].map(qn => seas[qn]) : null, seasonFlat};
}

// ---------------------------------------------------------------------------------------------
// Banks: loans and deposits grow, NII on average earning assets, credit costs from charge-offs and the
// allowance, expenses at an efficiency ratio, and buybacks that keep CET1 at its target.
// Liquidity: cash held at its trailing share of assets; extra funding buys securities and a shortfall is
// borrowed. Both run through the cash flow statement.
const BANK_FLOWS = ['nii', 'interestIncome', 'interestExp', 'nonIntIncome', 'bankRev', 'revenue', 'nonIntExpense', 'provision', 'nco', 'pretax', 'tax', 'netIncomeTotal', 'nciPref', 'netIncome',
  'cfo', 'cfi', 'cff', 'buybacks', 'dividends', 'debtIssued', 'debtRepaid', 'fx', 'cashChange'];
const BANK_BAL = ['cash', 'secTotal', 'loans', 'allowance', 'otherAssetsBank', 'assets', 'deposits', 'debt', 'otherLiabBank', 'liabilities', 'equity', 'nci', 'equityTotal', 'tce', 'rwa', 'cet1Ratio', 'sharesOut', 'balanceCheck'];

function runBank(p, m0, cv, opts, ctx) {
  const {drv, trail, balKey, qPer, aPer, H, quarterly} = ctx;
  const S = scaffold(p, m0, {...ctx, cv});
  const d = (k, fy) => drv[k]?.[fy];
  const z = v => num(v) ? v : 0;
  const price = num(opts.price) && opts.price > 0 ? opts.price : null;
  const assets0 = H('assets', balKey);
  const open = {cash: z(H('cash', balKey)), sec: z(H('secTotal', balKey)), loans: z(H('loans', balKey)), acl: z(H('allowance', balKey)),
    dep: z(H('deposits', balKey)), debt: z(H('debt', balKey)), equity: z(H('equity', balKey)), nci: z(H('nci', balKey)), gw: z(H('goodwill', balKey)) + z(H('intangibles', balKey)),
    pref: z(H('preferred', balKey)), shares: shares0(m0, H, balKey, trail)};
  const liab0 = H('liabilities', balKey) ?? (assets0 - open.equity - open.nci);
  open.oa = assets0 - open.cash - open.sec - (open.loans - open.acl);
  open.ol = liab0 - open.dep - open.debt;
  const cashRatio = assets0 > 0 ? open.cash / assets0 : 0.05;
  // CET1 capital ≈ tangible common equity; RWA density from the latest reported CET1 ratio
  const tce0 = open.equity - open.pref - open.gw;
  const cet10 = num(opts.cet1) && opts.cet1 > 0 ? opts.cet1 : null;
  const density = cet10 && assets0 > 0 ? (tce0 / cet10) / assets0 : 0.6;
  const iiShare = (() => { const ii = H('interestIncome', trail), n = H('nii', trail); return num(ii) && num(n) && n > 0 ? ii / n : null; })();
  const prefDivQ = z(H('nciPref', trail)) / 4;
  const payout = payoutOf(m0, H, 0.3);
  let st = {...open};
  const dpsByFy = {};
  const {idx: feeSeas, flat: feeFlat} = seasIdx(m0, S, H, 'nonIntIncome');
  const step = (per, annual) => {
    const fy = per.fy, k = per.key, dd = S.days[k], yf = dd / 365;
    const pk = annual ? 'FY' + (fy - 1) : S.qKey(per.q, fy - 1);
    const loans = st.loans * Math.pow(1 + d('gLoans', fy), yf), dep = st.dep * Math.pow(1 + d('gDep', fy), yf);
    const nco = d('ncoRate', fy) * (st.loans + loans) / 2 * yf;
    const acl = d('aclRatio', fy) * loans, prov = acl - st.acl + nco;
    const lastFee = S.F('nonIntIncome', pk), lastDays = S.days[pk] || (annual ? 365 : 91);
    let fee = num(lastFee) ? lastFee / lastDays * dd * (1 + d('gFee', fy)) : z(H('nonIntIncome', trail)) * yf;
    // a quarter's fees: the four quarters just before it, each per day and divided by its own seasonal index, averaged,
    // then times this quarter's index and days, grown over the 2.5 quarters from that window's middle. A rolling window
    // picks up a step change (an acquisition's fees, say) within a year rather than waiting for a full fiscal year, and a
    // one-off in one quarter counts a quarter, not a year
    if (!annual && num(feeSeas[per.q])) {
      const rs = [1, 2, 3, 4].map(j => { let q = per.q - j, y = fy; while (q < 1) { q += 4; y--; } const x = S.qKey(q, y), f = S.F('nonIntIncome', x), dx = S.days[x];
        return num(f) && dx > 0 && feeSeas[q] > 0 ? f / dx / feeSeas[q] : null; });
      if (rs.every(num)) fee = rs.reduce((a, b) => a + b, 0) / 4 * feeSeas[per.q] * dd * Math.pow(1 + d('gFee', fy), 2.5 / 4); }
    if (!(fy in dpsByFy)) { const prior = dpsByFy[fy - 1] ?? d('dps', fy); const e = S.epsOf('FY' + (fy - 1)); dpsByFy[fy] = (ctx.src?.dps?.[fy] || 'C') !== 'C' && num(d('dps', fy)) ? d('dps', fy) : Math.max(prior, num(e) && e > 0 ? payout * e : 0); }
    // Acquired intangibles amortize out of goodwill and intangibles, so tangible equity (and CET1) grows by the
    // amortization as well as by net income; it's a non-cash charge
    const amort = Math.min(Math.max(0, st.gw), num(opts.intangAmortQ) && opts.intangAmortQ > 0 ? opts.intangAmortQ * dd / 91.25 : 0);
    let sec = st.sec, cash = st.cash, debt = st.debt, out;
    for (let it = 0; it < 8; it++) {
      const ea = ((st.cash + st.sec + st.loans) + (cash + sec + loans)) / 2;
      const nii = d('nim', fy) * ea * yf, rev = nii + fee, nie = d('eff', fy) * rev;
      const pretax = rev - nie - prov, tax = Math.max(0, pretax) * d('taxRate', fy), nit = pretax - tax;
      const pdiv = prefDivQ * dd / 91.25, ni = nit - pdiv;
      const shBeg = st.shares;
      const cdiv = dpsByFy[fy] * S.divShare(per, annual) * shBeg;
      // Buybacks keep CET1 (≈ tangible common equity) at the target on risk-weighted assets
      const tceBefore = st.equity - st.pref - (st.gw - amort) + ni - cdiv;
      const assetsGuess = cash + sec + loans - acl + st.oa - amort;
      const rwa = density * assetsGuess;
      const bb = Math.max(0, tceBefore - d('cet1', fy) * rwa);
      const cfo = nit + prov + amort;
      const cfiLoans = -((loans - st.loans) + nco);
      const cffCore = (dep - st.dep) - cdiv - pdiv - bb;
      // Liquidity policy: cash at its trailing share of assets; securities take the rest, borrowing covers a gap
      let c = st.cash + cfo + cfiLoans + cffCore, s = st.sec, b = st.debt;
      const target = cashRatio * assetsGuess;
      if (c > target) { s += c - target; c = target; } else if (c < target) { const need = target - c; const fromSec = 0; b += need - fromSec; c = target; }
      out = {nii, fee, rev, nie, prov, nco, pretax, tax, nit, pdiv, ni, cdiv, bb, cfo, cfi: cfiLoans - (s - st.sec), cff: cffCore + (b - st.debt), cash: c, sec: s, debt: b, loans, acl, dep, rwa, shBeg};
      if (Math.abs(c - cash) < 1 && Math.abs(s - sec) < 1) break;
      cash = c; sec = s; debt = b;
    }
    const o = out;
    const sh = price ? Math.max(o.shBeg * 0.5, o.shBeg - o.bb / price) : o.shBeg;
    const ns = {...st, cash: o.cash, sec: o.sec, loans: o.loans, acl: o.acl, dep: o.dep, debt: o.debt, equity: st.equity + o.ni - o.cdiv - o.bb, shares: sh, gw: st.gw - amort, oa: st.oa - amort};
    const assets = ns.cash + ns.sec + ns.loans - ns.acl + ns.oa, liab = ns.dep + ns.debt + ns.ol;
    const tce = ns.equity - ns.pref - ns.gw, rwa = density * assets;
    const F = (n, v) => S.setF(n, k, v), B = (n, v) => S.setB(n, k, v);
    F('nii', o.nii); if (num(iiShare)) { F('interestIncome', o.nii * iiShare); F('interestExp', o.nii * (iiShare - 1)); }
    F('nonIntIncome', o.fee); F('bankRev', o.rev); F('revenue', o.rev); F('nonIntExpense', o.nie); F('provision', o.prov); F('nco', o.nco);
    F('pretax', o.pretax); F('tax', o.tax); F('netIncomeTotal', o.nit); F('nciPref', o.pdiv); F('netIncome', o.ni);
    F('sharesDiluted', (o.shBeg + sh) / 2); F('epsDiluted', o.ni / ((o.shBeg + sh) / 2));
    F('cfo', o.cfo); F('cfi', o.cfi); F('cff', o.cff); F('fx', 0); F('buybacks', o.bb); F('dividends', o.cdiv); F('debtIssued', Math.max(0, o.debt - st.debt)); F('debtRepaid', Math.max(0, st.debt - o.debt)); F('cashChange', o.cash - st.cash);
    B('cash', ns.cash); B('secTotal', ns.sec); B('loans', ns.loans); B('allowance', ns.acl); B('otherAssetsBank', ns.oa); B('assets', assets);
    B('deposits', ns.dep); B('debt', ns.debt); B('otherLiabBank', ns.ol); B('liabilities', liab); B('equity', ns.equity); B('nci', ns.nci); B('equityTotal', ns.equity + ns.nci);
    B('tce', tce); B('rwa', rwa); B('cet1Ratio', rwa > 0 ? tce / rwa : null); B('sharesOut', sh);
    // goodwill held; the amortization comes off intangibles, so the model's TCE (equity − preferred − goodwill −
    // intangibles) matches the engine's
    { const gw0 = z(H('goodwill', balKey)); B('goodwill', gw0); B('intangibles', Math.max(0, ns.gw - gw0)); } B('preferred', ns.pref);
    B('balanceCheck', assets - liab - ns.equity - ns.nci);
    st = ns;
  };
  for (const q of qPer) step(q, false);
  for (const a of aPer) {
    if (quarterly && a.j < 3) rollUpYear(S, a, BANK_FLOWS, BANK_BAL.concat(['goodwill', 'intangibles', 'preferred']));
    else step(a, true);
  }
  return {flows: S.flows, bal: S.bal, cashRatio, density, cet10, feeSeasonal: num(feeSeas[1]) ? [1, 2, 3, 4].map(qn => feeSeas[qn]) : null, feeFlat};
}

// ---------------------------------------------------------------------------------------------
// BDCs: the portfolio (everything but cash) earns its yield; interest runs on debt held at a debt-to-equity
// target; fees and operating costs run on the portfolio; net investment income less distributions, plus marks,
// moves NAV. Purchases size the portfolio so debt ÷ equity stays at target and cash at its usual share of assets.
// Ties: NAV moves only through the income statement and distributions; purchases are operating cash flows (as
// BDCs report them), borrowing is financing, so the change in cash is CFO + CFF exactly.
const BDC_FLOWS = ['revenue', 'interestExp', 'bdcOpex', 'netInvIncome', 'gains', 'netIncomeTotal', 'netIncome', 'netPurchases', 'cfo', 'cfi', 'cff',
  'dividends', 'debtIssued', 'debtRepaid', 'stockIssued', 'buybacks', 'fx', 'cashChange'];
const BDC_BAL = ['cash', 'cashTotal', 'portfolio', 'otherLiabBdc', 'debt', 'liabilities', 'equity', 'equityTotal', 'assets', 'sharesOut', 'balanceCheck'];

function runBdc(p, m0, cv, opts, ctx) {
  const {drv, trail, balKey, qPer, aPer, H, quarterly} = ctx;
  const S = scaffold(p, m0, {...ctx, cv});
  const d = (k, fy) => drv[k]?.[fy];
  const z = v => num(v) ? v : 0;
  const assets0 = H('assets', balKey), cash0 = H('cashTotal', balKey) ?? z(H('cash', balKey));
  const debt0 = H('debt', balKey) ?? z(H('debtTotal', balKey)), eq0 = H('equity', balKey), liab0 = H('liabilities', balKey) ?? (assets0 - eq0);
  const open = {cash: cash0, port: assets0 - cash0, debt: debt0, ol: liab0 - debt0, equity: eq0, shares: shares0(m0, H, balKey, trail)};
  const cashRatio = assets0 > 0 ? clamp(cash0 / assets0, 0, 0.2) : 0.03;
  let st = {...open};
  const step = (per, annual) => {
    const fy = per.fy, k = per.key, yf = S.days[k] / 365;
    const dps = d('dps', fy);
    let pe = st.port, de = st.debt, out;
    for (let it = 0; it < 12; it++) {
      const pAvg = (st.port + pe) / 2;
      const tii = d('yld', fy) * pAvg * yf, intE = d('intRate', fy) * (st.debt + de) / 2 * yf, opx = d('opexRate', fy) * pAvg * yf;
      const nii = tii - intE - opx, gains = d('gainRate', fy) * pAvg * yf, ni = nii + gains;
      const divs = z(dps) * S.divShare(per, annual) * st.shares;
      const eqE = st.equity + ni - divs;
      const debtE = Math.max(0, d('lev', fy) * eqE);
      const assetsE = eqE + debtE + st.ol;
      const cashE = cashRatio * assetsE, portE = assetsE - cashE;
      const buy = portE - st.port - gains;
      out = {tii, intE, opx, nii, gains, ni, divs, eqE, debtE, assetsE, cashE, portE, buy};
      if (Math.abs(portE - pe) < 1 && Math.abs(debtE - de) < 1) break;
      pe = portE; de = debtE;
    }
    const o = out;
    const F = (n, v) => S.setF(n, k, v), B = (n, v) => S.setB(n, k, v);
    const cfo = o.nii - o.buy, cff = (o.debtE - st.debt) - o.divs;
    F('revenue', o.tii); F('interestExp', o.intE); F('bdcOpex', o.opx); F('netInvIncome', o.nii); F('gains', o.gains); F('netIncomeTotal', o.ni); F('netIncome', o.ni);
    F('sharesDiluted', st.shares); F('epsDiluted', o.ni / st.shares);
    F('netPurchases', o.buy); F('cfo', cfo); F('cfi', 0); F('cff', cff); F('dividends', o.divs); F('debtIssued', Math.max(0, o.debtE - st.debt)); F('debtRepaid', Math.max(0, st.debt - o.debtE));
    F('stockIssued', 0); F('buybacks', 0); F('fx', 0); F('cashChange', o.cashE - st.cash);
    B('cash', o.cashE); B('cashTotal', o.cashE); B('portfolio', o.portE); B('otherLiabBdc', st.ol); B('debt', o.debtE); B('liabilities', o.debtE + st.ol);
    B('equity', o.eqE); B('equityTotal', o.eqE); B('assets', o.assetsE); B('sharesOut', st.shares);
    B('balanceCheck', (o.cashE + o.portE) - (o.debtE + st.ol) - o.eqE);
    st = {...st, cash: o.cashE, port: o.portE, debt: o.debtE, equity: o.eqE};
  };
  for (const q of qPer) step(q, false);
  for (const a of aPer) { if (quarterly && a.j < 3) rollUpYear(S, a, BDC_FLOWS, BDC_BAL); else step(a, true); }
  // Per-share figures and coverage for every estimate period (ratios, so not summed)
  for (const x of [...qPer, ...aPer]) {
    const sh = S.B('sharesOut', x.key), nii = S.F('netInvIncome', x.key), dv = S.F('dividends', x.key);
    S.setB('navPs', x.key, S.B('equity', x.key) / sh); S.setB('niiPs', x.key, nii / (S.F('sharesDiluted', x.key) || sh));
    S.setB('divCover', x.key, dv > 0 ? nii / dv : null); S.setB('debtToEquity', x.key, S.B('debt', x.key) / S.B('equity', x.key));
  }
  return {flows: S.flows, bal: S.bal, cashRatio};
}

// ---------------------------------------------------------------------------------------------
// P&C insurers: premiums earned grow; losses and underwriting expenses run at their ratios (with each quarter's
// usual offset, so catastrophe seasons carry through); investments earn their yield; other revenue and expense
// hold their share of premiums. Reserves, unearned premiums and the other balances move with premiums through
// cash from operations; cash holds its usual share of assets and the rest is invested. Buybacks return equity above
// what premiums ÷ equity (the leverage the company runs at) needs, so capital ties to the business it writes.
const INS_FLOWS = ['revenue', 'premiumsEarned', 'premiumsWritten', 'lossesIncurred', 'acqCost', 'otherUwExp', 'netInvIncome', 'insOtherRev', 'insOtherExp', 'interestExp',
  'pretax', 'tax', 'netIncomeTotal', 'netIncome', 'cfo', 'cfi', 'cff', 'buybacks', 'dividends', 'debtIssued', 'debtRepaid', 'fx', 'cashChange'];
const INS_BAL = ['cash', 'investments', 'otherAssetsIns', 'assets', 'claimReserves', 'unearnedPrem', 'debt', 'otherLiabIns', 'liabilities', 'equity', 'equityTotal', 'sharesOut', 'balanceCheck'];

function runIns(p, m0, cv, opts, ctx) {
  const {drv, trail, balKey, qPer, aPer, H, quarterly} = ctx;
  const S = scaffold(p, m0, {...ctx, cv});
  const d = (k, fy) => drv[k]?.[fy];
  const z = v => num(v) ? v : 0;
  const price = num(opts.price) && opts.price > 0 ? opts.price : null;
  const npeT = H('premiumsEarned', trail);
  const assets0 = H('assets', balKey), eq0 = H('equity', balKey), nci0 = z(H('nci', balKey));
  const open = {cash: z(H('cash', balKey)), inv: z(H('investments', balKey)), res: z(H('claimReserves', balKey)), upr: z(H('unearnedPrem', balKey)),
    debt: H('debt', balKey) ?? z(H('debtTotal', balKey)), equity: eq0, shares: shares0(m0, H, balKey, trail)};
  const liab0 = H('liabilities', balKey) ?? (assets0 - eq0 - nci0);
  open.oa = assets0 - open.cash - open.inv;
  open.ol = liab0 - open.res - open.upr - open.debt + nci0;      // any NCI rides with the other liabilities
  const cashRatio = assets0 > 0 ? clamp(open.cash / assets0, 0, 0.2) : 0.01;
  // Balances that move with premiums (annual premiums earned basis)
  const per$ = v => npeT > 0 ? v / npeT : 0;
  const rRes = per$(open.res), rUpr = per$(open.upr), rOa = per$(open.oa), rOl = per$(open.ol);
  // Other revenue (fees, service revenue, realized gains) and other expense, as shares of premiums earned
  const rev = H('revenue', trail), nii = z(H('netInvIncome', trail)), pt = H('pretax', trail);
  const oRev = per$(Math.max(0, z(rev) - npeT - nii));
  const uw = npeT - z(H('lossesIncurred', trail)) - z(H('acqCost', trail)) - z(H('otherUwExp', trail));
  const oExp = num(pt) ? per$(uw + nii + oRev * npeT - z(H('interestExp', trail)) - pt) : 0;
  const acqShare = (() => { const a = z(H('acqCost', trail)), b = z(H('otherUwExp', trail)); return a + b > 0 ? a / (a + b) : 0.5; })();
  // Each quarter's loss and expense ratio vs the trailing year, from the latest four reported quarters
  const lrT = z(H('lossesIncurred', trail)) / npeT, erT = (z(H('acqCost', trail)) + z(H('otherUwExp', trail))) / npeT;
  const off = {lr: {}, er: {}};
  for (const q of (p.quarters || []).filter(q => !q.est).slice(-4)) { const n = H('premiumsEarned', q.key); if (!(n > 0)) continue;
    if (num(H('lossesIncurred', q.key))) off.lr[q.q] = H('lossesIncurred', q.key) / n - lrT;
    if (num(H('acqCost', q.key)) || num(H('otherUwExp', q.key))) off.er[q.q] = (z(H('acqCost', q.key)) + z(H('otherUwExp', q.key))) / n - erT; }
  const payout = payoutOf(m0, H, 0.2);
  const dpsByFy = {};
  let st = {...open, npeRun: npeT};
  const step = (per, annual) => {
    const fy = per.fy, k = per.key, dd = S.days[k], yf = dd / 365;
    const pk = annual ? 'FY' + (fy - 1) : S.qKey(per.q, fy - 1);
    const lastN = S.F('premiumsEarned', pk), lastDays = S.days[pk] || (annual ? 365 : 91);
    const npe = num(lastN) ? lastN / lastDays * dd * (1 + d('gNpe', fy)) : npeT * yf;
    const npeAnn = npe / yf;
    const lr = d('lossRatio', fy) + (annual ? 0 : (off.lr[per.q] || 0)), er = d('expRatio', fy) + (annual ? 0 : (off.er[per.q] || 0));
    const loss = npe * lr, exp = npe * er, oR = npe * oRev, oX = npe * oExp;
    if (!(fy in dpsByFy)) { const prior = dpsByFy[fy - 1] ?? d('dps', fy); const e = S.epsOf('FY' + (fy - 1));
      dpsByFy[fy] = (ctx.src?.dps?.[fy] || 'C') !== 'C' && num(d('dps', fy)) ? d('dps', fy) : Math.max(prior, num(e) && e > 0 ? payout * e : 0); }
    const res = rRes * npeAnn, upr = rUpr * npeAnn, oa = rOa * npeAnn, ol = rOl * npeAnn;
    let inv = st.inv, out;
    for (let it = 0; it < 10; it++) {
      const ni_ = d('invYield', fy) * (st.inv + inv) / 2 * yf, intE = d('intRate', fy) * st.debt * yf;
      const pretax = npe - loss - exp + ni_ + oR - oX - intE, tax = Math.max(0, pretax) * d('taxRate', fy), ni = pretax - tax;
      const divs = dpsByFy[fy] * S.divShare(per, annual) * st.shares;
      const eqPre = st.equity + ni - divs;
      const bb = Math.max(0, eqPre - npeAnn / d('pts', fy));
      const eqE = eqPre - bb;
      const liabE = res + upr + st.debt + ol;
      const assetsE = liabE + eqE, cashE = cashRatio * assetsE, invE = assetsE - cashE - oa;
      out = {ni_, intE, pretax, tax, ni, divs, bb, eqE, liabE, assetsE, cashE, invE};
      if (Math.abs(invE - inv) < 1) break;
      inv = invE;
    }
    const o = out;
    const sh = price ? Math.max(st.shares * 0.5, st.shares - o.bb / price) : st.shares;
    const cfo = o.ni + (res - st.res) + (upr - st.upr) + (ol - st.ol) - (oa - st.oa), cfi = -(o.invE - st.inv), cff = -o.divs - o.bb;
    const F = (n, v) => S.setF(n, k, v), B = (n, v) => S.setB(n, k, v);
    F('premiumsEarned', npe); F('premiumsWritten', npe + (upr - st.upr)); F('lossesIncurred', loss); F('acqCost', exp * acqShare); F('otherUwExp', exp * (1 - acqShare));
    F('netInvIncome', o.ni_); F('insOtherRev', oR); F('insOtherExp', oX); F('revenue', npe + o.ni_ + oR); F('interestExp', o.intE);
    F('pretax', o.pretax); F('tax', o.tax); F('netIncomeTotal', o.ni); F('netIncome', o.ni);
    F('sharesDiluted', (st.shares + sh) / 2); F('epsDiluted', o.ni / ((st.shares + sh) / 2));
    F('cfo', cfo); F('cfi', cfi); F('cff', cff); F('buybacks', o.bb); F('dividends', o.divs); F('debtIssued', 0); F('debtRepaid', 0); F('fx', 0); F('cashChange', o.cashE - st.cash);
    B('cash', o.cashE); B('investments', o.invE); B('otherAssetsIns', oa); B('assets', o.assetsE); B('claimReserves', res); B('unearnedPrem', upr); B('debt', st.debt);
    B('otherLiabIns', ol); B('liabilities', o.liabE); B('equity', o.eqE); B('equityTotal', o.eqE); B('sharesOut', sh);
    B('balanceCheck', o.assetsE - o.liabE - o.eqE);
    st = {...st, cash: o.cashE, inv: o.invE, res, upr, oa, ol, equity: o.eqE, shares: sh};
  };
  for (const q of qPer) step(q, false);
  for (const a of aPer) { if (quarterly && a.j < 3) rollUpYear(S, a, INS_FLOWS, INS_BAL); else step(a, true); }
  for (const x of [...qPer, ...aPer]) { const n = S.F('premiumsEarned', x.key), e = S.B('equity', x.key), yf = S.days[x.key] / 365;
    S.setB('ptsRatio', x.key, e > 0 ? n / yf / e : null);
    S.setB('combined', x.key, n > 0 ? (S.F('lossesIncurred', x.key) + S.F('acqCost', x.key) + S.F('otherUwExp', x.key)) / n : null); }
  return {flows: S.flows, bal: S.bal, cashRatio, oRev, oExp};
}

// ---------------------------------------------------------------------------------------------
// A group that is mostly not insurance (Berkshire): three blocks, each on its own driver.
// - Insurance underwriting: premiums earned grow, losses and underwriting expenses run at their ratios.
// - Investment income: a yield on the average pile of cash, Treasury bills, fixed maturities and stocks.
// - The operating businesses (railroad, utilities, manufacturing, retail, distribution): their revenue grows, and
//   their pretax margin (after their own interest and the group's corporate costs) holds.
// Investment gains and losses aren't forecast (estimates are operating earnings), and stocks are held at their
// latest fair value, so they move only with equity-method earnings. What's left after capex, buybacks and dividends
// goes into Treasury bills (investing cash flow), as the group reports its own purchases.
// The pieces of the balance sheet come from the segment note's balance sheet by group, where the filer tags one.
const GRP_SEG = {
  liquid: ['CashAndCashEquivalentsAtCarryingValue', 'USTreasuryBills', 'AvailableForSaleSecuritiesDebtSecurities', 'ShortTermInvestments'],
  equities: ['EquitySecuritiesFvNi', 'EquityMethodInvestments', 'MarketableSecuritiesEquitySecurities'],
  fixed: ['PropertyPlantAndEquipmentNet', 'PropertySubjectToOrAvailableForOperatingLeaseNet', 'Goodwill', 'IntangibleAssetsNetExcludingGoodwill'],
  reserves: ['LiabilityForClaimsAndClaimsAdjustmentExpense', 'LiabilityForUnpaidClaimsAndClaimAdjustmentExpenseRetroactiveReinsurance', 'UnearnedPremiums',
    'LiabilityForFuturePolicyBenefits', 'PolicyholderFunds'],
  debt: ['DebtAndCapitalLeaseObligations'],
  liabExTax: ['LiabilitiesExcludingIncomeTaxesPrincipallyDeferred'],
};
// From the flattened segment blocks: the group balance sheet at a date (each piece summed over the groups), and
// interest, dividend and other investment income over the four quarters to a date. Null where nothing is tagged.
export function groupInputs(seg) {
  if (!seg) return null;
  const rows = [], seen = new Set();
  for (const b of Object.values(seg)) for (const r of (b?.rows || [])) {
    if (r?.role !== 'seg') continue; const id = `${r.c}|${r.m || r.name || ''}`; if (seen.has(id)) continue; seen.add(id); rows.push(r); }
  const at = (cs, date) => { let s = 0, any = false; for (const r of rows) if (cs.includes(r.c)) { const v = r.I?.[date] ?? r.Q?.[date] ?? r.A?.[date]; if (num(v)) { s += v; any = true; } } return any ? s : null; };
  if (!rows.some(r => GRP_SEG.liquid.includes(r.c) && r.c !== 'CashAndCashEquivalentsAtCarryingValue')) return null;
  const inv = rows.filter(r => r.c === 'InvestmentIncomeInterestDividendAndOther');
  return {
    bal: date => { const o = {}; for (const [k, cs] of Object.entries(GRP_SEG)) o[k] = at(cs, date); return o.liquid == null ? null : o; },
    invLTM: end => { if (!inv.length) return null; const e = Date.parse(end); let s = 0, n = 0;
      const qs = new Set();
      for (const r of inv) for (const [d, v] of Object.entries(r.Q || {})) { const t = Date.parse(d); if (num(v) && t <= e && t > e - 360 * 864e5) { s += v; qs.add(d); } }
      return qs.size >= 4 ? s : null; },
  };
}
const GRP_FLOWS = ['revenue', 'premiumsEarned', 'lossesIncurred', 'otherUwExp', 'invIncome', 'opsRevenue', 'opsCost', 'opsPretax', 'opex', 'totalCosts', 'equityIncome', 'gains',
  'interestExp', 'pretax', 'tax', 'netIncomeTotal', 'nciPref', 'netIncome', 'netIncomeParent', 'da', 'wcChange', 'cfo', 'capex', 'billsBought', 'cfi', 'buybacks', 'dividends', 'cff', 'fx', 'cashChange'];
const GRP_BAL = ['cash', 'grpBills', 'grpEquities', 'grpFixed', 'grpOtherA', 'assets', 'grpReserves', 'grpDebt', 'grpTaxL', 'grpOtherL', 'liabilities', 'equity', 'nci', 'equityTotal', 'sharesOut', 'balanceCheck'];
function grpOpen(m0, H, balKey, trail, G, endOf) {
  const z = v => num(v) ? v : 0;
  const assets = H('assets', balKey), liab = H('liabilities', balKey) ?? (num(assets) && num(H('equityTotal', balKey)) ? assets - H('equityTotal', balKey) : null);
  if (!num(assets) || !num(liab)) return null;
  const b = G?.bal(endOf(balKey)) || null;
  const cash = z(H('cash', balKey));
  const liquid = num(b?.liquid) ? Math.max(b.liquid, cash) : cash + z(H('stInvest', balKey));
  const equities = num(b?.equities) ? b.equities : 0, fixed = num(b?.fixed) ? b.fixed : 0;
  const reserves = num(b?.reserves) ? b.reserves : z(H('claimReserves', balKey)) + z(H('unearnedPrem', balKey));
  const debt = num(b?.debt) ? b.debt : z(H('debt', balKey) ?? H('debtTotal', balKey));
  const taxL = num(b?.liabExTax) && b.liabExTax < liab ? liab - b.liabExTax : 0;
  const nci = z(H('nci', balKey));
  return {cash, bills: liquid - cash, equities, fixed, otherA: assets - liquid - equities - fixed, reserves, debt, taxL, otherL: liab - reserves - debt - taxL,
    equityTotal: assets - liab, nci, fromSeg: !!b};
}
function runGrp(p, m0, cv, opts, ctx) {
  const {drv, trail, balKey, qPer, aPer, H, quarterly} = ctx;
  const S = scaffold(p, m0, {...ctx, cv});
  const d = (k, fy) => drv[k]?.[fy];
  const z = v => num(v) ? v : 0;
  const DAYMS = 864e5, T = s => Date.parse(String(s).slice(0, 10));
  const g = opts.grpBase;
  const o0 = g.open;
  const price = num(opts.price) && opts.price > 0 ? opts.price : null;
  // annual run rates at the trailing period, per day from its middle
  const c0 = T(g.end) - 182.5 * DAYMS;
  let lv = {npe: g.npe / 365, ops: g.ops / 365, at: c0};
  const cashShare = o0.cash + o0.bills > 0 ? o0.cash / (o0.cash + o0.bills) : 1;
  const rRes = g.npe > 0 ? o0.reserves / g.npe : 0, rOA = g.ops > 0 ? o0.otherA / g.ops : 0, rOL = g.ops > 0 ? o0.otherL / g.ops : 0, rDA = g.ops > 0 ? g.da / g.ops : 0;
  const nciShare = g.nciShare, bbYear = g.bb;
  let st = {...o0, shares: g.shares};
  const step = (per, annual) => {
    const fy = per.fy, k = per.key, dd = S.days[k], yf = dd / 365;
    const c = T(per.end) - dd / 2 * DAYMS;
    const adv = (x, gr) => x * Math.pow(1 + gr, (c - lv.at) / (365 * DAYMS));
    lv = {npe: adv(lv.npe, d('gNpe', fy)), ops: adv(lv.ops, d('gOps', fy)), at: c};
    const npe = lv.npe * dd, ops = lv.ops * dd;
    const loss = npe * d('lossRatio', fy), uwExp = npe * d('expRatio', fy);
    const opsPt = ops * d('opsMargin', fy), opsCost = ops - opsPt;
    const eqInc = g.eqInc * yf, intE = g.intE * yf;
    const da = ops * rDA, capex = ops * d('capexOps', fy);
    const res = rRes * npe / yf, otherA = rOA * ops / yf, otherL = rOL * ops / yf;
    const divs = z(d('dps', fy)) * st.shares * yf, bb = bbYear * yf;
    // investment income on the average pile: solved with the period's ending cash and bills (a few passes)
    let liq = st.cash + st.bills, out;
    for (let it = 0; it < 12; it++) {
      const pile0 = st.cash + st.bills + st.equities, pile1 = liq + st.equities + eqInc;
      const inv = d('invYield', fy) * (pile0 + pile1) / 2 * yf;
      const revenue = npe + inv + ops, costs = loss + uwExp + opsCost;
      const pretax = revenue - costs + eqInc, tax = pretax * d('taxRate', fy), niT = pretax - tax, nciP = niT * nciShare, ni = niT - nciP;
      const wc = (res - st.reserves) + (otherL - st.otherL) - (otherA - st.otherA);
      const cfo = niT + da - eqInc + wc;
      const liquidE = st.cash + st.bills + cfo - capex - bb - divs;
      const cashE = liquidE * cashShare, billsE = liquidE - cashE;
      out = {inv, revenue, costs, pretax, tax, niT, nciP, ni, wc, cfo, cashE, billsE};
      if (Math.abs(liquidE - liq) < 1) break;
      liq = liquidE;
    }
    const o = out;
    const billsBought = o.billsE - st.bills, cfi = -capex - billsBought, cff = -bb - divs;
    const equities = st.equities + eqInc, fixed = st.fixed + capex - da;
    const assets = o.cashE + o.billsE + equities + fixed + otherA;
    const liab = res + st.debt + st.taxL + otherL;
    const nci = st.nci + o.nciP, eqT = st.equityTotal + o.niT - bb - divs;
    const sh = price ? Math.max(st.shares * 0.5, st.shares - bb / price) : st.shares, shAvg = (st.shares + sh) / 2;
    const F = (n, v) => S.setF(n, k, v), B = (n, v) => S.setB(n, k, v);
    F('premiumsEarned', npe); F('lossesIncurred', loss); F('otherUwExp', uwExp); F('invIncome', o.inv); F('opsRevenue', ops); F('opsCost', opsCost); F('opsPretax', opsPt);
    F('revenue', o.revenue); F('opex', o.costs); F('totalCosts', o.costs); F('equityIncome', eqInc); F('gains', 0); F('interestExp', intE);
    F('pretax', o.pretax); F('tax', o.tax); F('netIncomeTotal', o.niT); F('nciPref', o.nciP); F('netIncome', o.ni); F('netIncomeParent', o.ni);
    F('sharesDiluted', shAvg); F('epsDiluted', o.ni / shAvg); F('epsBasic', o.ni / shAvg);
    F('da', da); F('wcChange', o.wc); F('cfo', o.cfo); F('capex', capex); F('billsBought', billsBought); F('cfi', cfi); F('acquisitions', 0);
    F('buybacks', bb); F('dividends', divs); F('cff', cff); F('fx', 0); F('cashChange', o.cashE - st.cash);
    B('cash', o.cashE); B('grpBills', o.billsE); B('grpEquities', equities); B('grpFixed', fixed); B('grpOtherA', otherA); B('assets', assets);
    B('grpReserves', res); B('grpDebt', st.debt); B('grpTaxL', st.taxL); B('grpOtherL', otherL); B('liabilities', liab);
    B('equity', eqT - nci); B('nci', nci); B('equityTotal', eqT); B('sharesOut', sh); B('balanceCheck', assets - liab - eqT);
    st = {...st, cash: o.cashE, bills: o.billsE, equities, fixed, otherA, reserves: res, otherL, nci, equityTotal: eqT, shares: sh};
  };
  for (const q of qPer) step(q, false);
  for (const a of aPer) { if (quarterly && a.j < 3) rollUpYear(S, a, GRP_FLOWS, GRP_BAL); else step(a, true); }
  // epsBasic on the year's average shares
  for (const a of aPer) { const ni = S.F('netIncome', a.key), sh = S.F('sharesDiluted', a.key); if (num(ni) && sh > 0) S.setF('epsBasic', a.key, ni / sh); }
  return {flows: S.flows, bal: S.bal, grp: {fromSeg: o0.fromSeg, cashShare, eqInc: g.eqInc, eqIncNote: g.eqIncNote}};
}

// The group's trailing run rates and opening balance sheet, which both the drivers and the engine read
function grpBaseOf(p, m0, H, trail, balKey, G) {
  const z = v => num(v) ? v : 0;
  const endOf = k => (p.quarters || []).find(q => q.key === k)?.end ?? (p.annual || []).find(a => a.key === k)?.end ?? (k === 'LTM' ? m0.ltm?.end : null);
  const end = endOf(trail) ?? endOf(balKey); if (!end) return null;
  const open = grpOpen(m0, H, balKey, trail, G, endOf); if (!open) return null;
  const R = H('revenue', trail), costs = H('opex', trail) ?? H('totalCosts', trail); if (!num(R) || !num(costs)) return null;
  const npe = z(H('premiumsEarned', trail)), L = z(H('lossesIncurred', trail)), E = z(H('acqCost', trail)) + z(H('otherUwExp', trail));
  const inv = G?.invLTM(end) ?? z(H('netInvIncome', trail));
  const ops = R - npe - inv; if (!(ops > 0)) return null;
  const opsPt = (R - costs) - (npe - L - E) - inv;
  // a year earlier, for growth
  const pk = m0.prevOf?.[trail] || (trail === 'LTM' ? 'LTMp' : m0.allAnnual.at(-2)?.key);
  const pEnd = new Date(Date.parse(end) - 364 * 864e5).toISOString().slice(0, 10);
  const Rp = H('revenue', pk), npeP = H('premiumsEarned', pk), invP = G?.invLTM(pEnd) ?? H('netInvIncome', pk);
  const opsP = num(Rp) && num(npeP) && num(invP) ? Rp - npeP - invP : null;
  // equity-method earnings: the median of the last three years, so one year's impairment doesn't set it
  const eqs = m0.allAnnual.slice(-3).map(a => H('equityIncome', a.key)).filter(num).sort((a, b) => a - b);
  const eqInc = eqs.length ? eqs[Math.floor((eqs.length - 1) / 2)] + (eqs.length % 2 ? 0 : (eqs[eqs.length / 2] - eqs[eqs.length / 2 - 1]) / 2) : 0;
  const niT = H('netIncomeTotal', trail), nciP = H('nciPref', trail);
  const ni = H('netIncome', trail), eb = H('epsBasic', trail) ?? H('epsDiluted', trail);
  // shares on the traded class's EPS basis (Berkshire reports EPS per Class B equivalent), else the reported count
  const shares = num(ni) && eb > 0 && ni > 0 ? ni / eb : H('sharesDiluted', trail) ?? shares0(m0, H, balKey, trail);
  const capex = H('capexPPE', trail) ?? H('capex', trail) ?? H('capexPPE', m0.allAnnual.at(-1)?.key);
  const da = H('da', trail) ?? H('da', m0.allAnnual.at(-1)?.key);
  // the pile investment income is earned on, now and a year earlier
  const pb = G?.bal(pEnd);
  const pile = open.cash + open.bills + open.equities, pileP = pb && num(pb.liquid) ? pb.liquid + z(pb.equities) : pile;
  return {end, open, npe, npeP, ops, opsP, opsPt, inv, pile, pileP, eqInc, eqIncN: eqs.length,
    nciShare: num(nciP) && niT > 0 ? clamp(nciP / niT, 0, 0.3) : 0, bb: z(H('buybacks', trail)), intE: z(H('interestExp', trail)),
    shares, capex: z(capex), da: z(da), acq: z(H('acquisitions', trail)), lr: npe > 0 ? L / npe : 0, er: npe > 0 ? E / npe : 0};
}

// ---------------------------------------------------------------------------------------------
// Put the estimates into a copy of the parsed statements, as base lines the model and layouts read.
// Every cell carries e: true and the source of the driver that set it for that fiscal year.
const TO_BASE = {capex: 'capexPPE', debt: 'debtTotal', leaseNC: null, revolver: null, balanceCheck: null, otherCA: null, otherNCA: null, otherCL: null, otherNCL: null,
  otherOpex: null, otherNonop: null, nciPref: null, wcChange: null, fcf: null, ebitda: null, nci: null, bankRev: null, otherAssetsBank: null, otherLiabBank: null, tce: null, rwa: null, cet1Ratio: null, volume: null,
  bdcOpex: null, gains: null, netPurchases: null, portfolio: null, otherLiabBdc: null, navPs: null, niiPs: null, divCover: null, debtToEquity: null,
  insOtherRev: null, insOtherExp: null, otherAssetsIns: null, otherLiabIns: null, ptsRatio: null, combined: null,
  invIncome: null, opsRevenue: null, opsCost: null, opsPretax: null, billsBought: null, grpBills: null, grpEquities: null, grpFixed: null, grpOtherA: null,
  grpReserves: null, grpDebt: null, grpTaxL: null, grpOtherL: null};
export function extend(p, fc) {
  const data = {};
  for (const [n, r] of Object.entries(p.data)) data[n] = {...r};
  const srcOf = fy => { const s = fc.drivers.src; const g = s.g?.[fy] || s.gVol?.[fy] || s.gLoans?.[fy] || s.gOps?.[fy] || s.gNpe?.[fy] || s.yld?.[fy] || 'C'; return g; };
  const fyOf = k => +(k.match(/(\d{4})$/) || [])[1];
  const put = (n, k, v) => { if (!num(v)) return; (data[n] = data[n] || {})[k] = {v, e: true, s: srcOf(fyOf(k))}; };
  for (const [n, byK] of Object.entries(fc.flows)) for (const [k, v] of Object.entries(byK)) { if (!isEst(fc, k)) continue; const b = n === 'adjEbitda' && !fc.adjShown ? null : n in TO_BASE ? TO_BASE[n] : n; if (b) put(b, k, v); put('fc_' + n, k, v); }
  for (const [n, byK] of Object.entries(fc.bal)) for (const [k, v] of Object.entries(byK)) { if (!isEst(fc, k)) continue; const b = n in TO_BASE ? TO_BASE[n] : n; if (b) put(b, k, v); put('fc_' + n, k, v); }
  // The lease total and the cash flow statement's capex split
  for (const a of [...fc.qPer, ...fc.aPer]) {
    const lc = fc.bal.leaseLiabCur?.[a.key], ln = fc.bal.leaseNC?.[a.key]; if (num(lc) || num(ln)) put('leaseLiab', a.key, (lc || 0) + (ln || 0));
    if (num(fc.flows.capex?.[a.key])) put('capexSoftware', a.key, 0);
    put('liabAndEquity', a.key, fc.bal.assets?.[a.key]);
  }
  const fl = p.flows ? new Set([...p.flows, ...Object.keys(fc.flows).map(n => 'fc_' + n)]) : null;
  return {...p, data, flows: fl, annual: [...p.annual, ...fc.aPer], quarters: [...p.quarters, ...fc.qPer], estimated: true};
}
const isEst = (fc, k) => fc.qPer.some(q => q.key === k) || fc.aPer.some(a => a.key === k);

// Guidance midpoints the engine can solve for, from the latest outlook read from the company's releases.
// One-off operating costs by period from the as-reported income statement: the lines whose label matches a pattern in
// your model's oneOffs (deal costs, say), an expense shown positive. A line restated under a new tag counts once.
export function oneOffSeries(asRep, spec) {
  const pats = (spec?.oneOffs || []).map(x => new RegExp(x, 'i')), is = asRep?.is; if (!pats.length || !is?.rows) return null;
  const rows = is.rows.filter(r => !r.abstract && !r.member && pats.some(re => re.test(r.label)));
  const out = {};
  for (const r of rows) for (const [k, v] of Object.entries(is.vals[r.key] || {})) {
    if (!num(v)) continue; const seen = (out[k] ||= []);
    if (!seen.some(x => Math.abs(x - v) <= 0.005 * Math.max(Math.abs(x), Math.abs(v)))) seen.push(v); }
  return Object.keys(out).length ? Object.fromEntries(Object.entries(out).map(([k, vs]) => [k, vs.reduce((a, b) => a + b, 0)])) : null;
}

export function guideTargets(outlook) {
  if (!outlook?.items) return [];
  const M = {revenue: 'revenue', opIncome: 'opIncome', adjOpIncome: 'opIncome', ebitda: 'ebitda', adjEbitda: 'adjEbitda', nii: 'nii', nonIntExpense: 'nonIntExpense', eps: 'eps'};
  const out = [];
  for (const it of outlook.items) {
    const metric = M[it.metric]; if (!metric || it.unit !== '$' || it.period?.kind !== 'FY' || !num(it.low) || !num(it.high)) continue;
    out.push({metric, fy: it.period.year, v: (it.low + it.high) / 2, note: `guidance midpoint ${it.low === it.high ? '' : 'of the range '}given ${outlook.date || ''}`.trim()});
  }
  return out;
}

// A KPI row from your research as {volume: {periodKey: value}, label}; research periods read "2026Q3" or "FY2025".
export function kpiSeries(k, label) {
  const row = k?.rows?.find(r => r.label === label); if (!row) return null;
  const volume = {};
  k.periods.forEach((pp, i) => { const v = row.values[i]; if (!num(v)) return; let x = /^(\d{4})Q([1-4])$/.exec(pp); if (x) { volume[`Q${x[2]}-${x[1]}`] = v; return; } x = /^FY(\d{4})$/.exec(pp); if (x) volume['FY' + x[1]] = v; });
  // Years from their quarters where all four are there (flows only: a ratio row shouldn't be summed)
  if (!['%', 'x'].includes(row.unit)) for (const fy of new Set(Object.keys(volume).filter(k2 => k2.startsWith('Q')).map(k2 => k2.slice(3)))) { const q = [1, 2, 3, 4].map(n => volume[`Q${n}-${fy}`]); if (q.every(num) && !num(volume['FY' + fy])) volume['FY' + fy] = q.reduce((a, b) => a + b, 0); }
  return {volume, label};
}
