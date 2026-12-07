// Offline tests on a synthetic SEC "companyfacts" file: `node --test tests/`
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {parseCompanyFacts} from '../public/js/sec.js';
import {buildModel, valuation, bpOf} from '../public/js/model.js';
import {dcf, impliedGrowth, defaultCases} from '../public/js/dcf.js';
import {parseChart} from '../public/js/yahoo.js';

// A December fiscal year company: FY2022–FY2025 in 10-Ks, 2026 Q1–Q3 in 10-Qs.
// Quarterly revenue = 100 + 10 × quarter index; CFO is reported only year-to-date in 10-Qs.
function fixture() {
  const rev = [], cfo = [], eps = [], sh = [], assets = [], cash = [], debt = [], eq = [], op = [], cover = [];
  const qEnd = (y, q) => ['03-31', '06-30', '09-30', '12-31'][q - 1].replace(/^/, y + '-');
  const qRev = (y, q) => 100 + 10 * ((y - 2022) * 4 + q);
  const add = (arr, start, end, val, form, fy, fp, filed, accn) => arr.push({start, end, val, form, fy, fp, filed, accn});
  for (let y = 2022; y <= 2026; y++) {
    const qs = y === 2026 ? 3 : 4;
    for (let q = 1; q <= qs; q++) {
      const accn = `A-${y}-${q}`, filed = `${y}-${String(q * 3 + 1).padStart(2, '0')}-28`.replace('-13-', '-12-');
      const form = q === 4 ? '10-K' : '10-Q', fp = q === 4 ? 'FY' : 'Q' + q;
      const fil = q === 4 ? `${y + 1}-02-20` : filed;
      if (q < 4) add(rev, `${y}-${['01-01', '04-01', '07-01'][q - 1]}`, qEnd(y, q), qRev(y, q), form, y, fp, fil, accn);  // discrete quarter
      let ytd = 0; for (let k = 1; k <= q; k++) ytd += qRev(y, k);
      if (q > 1) add(rev, `${y}-01-01`, qEnd(y, q), ytd, form, y, fp, fil, accn);                // YTD (FY when q = 4)
      add(cfo, `${y}-01-01`, qEnd(y, q), ytd * 0.2, form, y, fp, fil, accn);
      add(op, `${y}-01-01`, qEnd(y, q), ytd * 0.15, form, y, fp, fil, accn);
      if (q < 4) { add(op, `${y}-${['01-01', '04-01', '07-01'][q - 1]}`, qEnd(y, q), qRev(y, q) * 0.15, form, y, fp, fil, accn); }
      if (q < 4) add(eps, `${y}-${['01-01', '04-01', '07-01'][q - 1]}`, qEnd(y, q), 1, form, y, fp, fil, accn);
      if (q < 4) add(sh, `${y}-${['01-01', '04-01', '07-01'][q - 1]}`, qEnd(y, q), 100e6, form, y, fp, fil, accn);
      if (q === 4) { add(eps, `${y}-01-01`, qEnd(y, 4), 4.5, form, y, fp, fil, accn); add(sh, `${y}-01-01`, qEnd(y, 4), 100e6, form, y, fp, fil, accn); }
      assets.push({end: qEnd(y, q), val: 1000 + y, form, fy: y, fp, filed: fil, accn});
      cash.push({end: qEnd(y, q), val: 100, form, fy: y, fp, filed: fil, accn});
      debt.push({end: qEnd(y, q), val: 300, form, fy: y, fp, filed: fil, accn});
      eq.push({end: qEnd(y, q), val: 500 + 10 * ((y - 2022) * 4 + q), form, fy: y, fp, filed: fil, accn});
    }
  }
  // Discrete Q2/Q3 revenue (filers report both 3M and YTD)
  for (let y = 2022; y <= 2026; y++) for (const q of [2, 3]) rev.push({start: `${y}-${q === 2 ? '04-01' : '07-01'}`, end: qEnd(y, q), val: qRev(y, q), form: '10-Q', fy: y, fp: 'Q' + q, filed: `${y}-${q === 2 ? '08' : '11'}-01`, accn: `A-${y}-${q}`});
  // A later 10-K restates FY2023 revenue: the later filing must win.
  const fy23 = rev.find(e => e.start === '2023-01-01' && e.end === '2023-12-31');
  rev.push({...fy23, val: fy23.val + 7, filed: '2025-02-20', accn: 'A-2024-4', fy: 2024});
  cover.push({end: '2026-10-25', val: 60e6, form: '10-Q', accn: 'A-2026-3', filed: '2026-11-01'}, {end: '2026-10-25', val: 40e6, form: '10-Q', accn: 'A-2026-3', filed: '2026-11-01'});
  const U = (arr, unit = 'USD') => ({units: {[unit]: arr}});
  return {cik: 1, entityName: 'Test Co', facts: {
    dei: {EntityCommonStockSharesOutstanding: U(cover, 'shares')},
    'us-gaap': {Revenues: U(rev), NetCashProvidedByUsedInOperatingActivities: U(cfo), OperatingIncomeLoss: U(op),
      EarningsPerShareDiluted: U(eps, 'USD/shares'), WeightedAverageNumberOfDilutedSharesOutstanding: U(sh, 'shares'),
      Assets: U(assets), CashAndCashEquivalentsAtCarryingValue: U(cash), LongTermDebt: U(debt), StockholdersEquity: U(eq)}}};
}

test('fiscal years, quarters, YTD differencing and restatements', () => {
  const p = parseCompanyFacts(fixture());
  assert.equal(p.ok, true);
  assert.deepEqual(p.annual.map(a => a.key), ['FY2022', 'FY2023', 'FY2024', 'FY2025']);
  assert.equal(p.quarters.length, 19);
  assert.deepEqual(p.quarters.slice(-3).map(q => q.label), ['1Q26', '2Q26', '3Q26']);
  const r = p.data.revenue;
  assert.equal(r.FY2022.v, 110 + 120 + 130 + 140);
  assert.equal(r.FY2023.v, 150 + 160 + 170 + 180 + 7, 'restated value wins');
  assert.equal(r['Q4-2024'].v, 100 + 10 * 12, 'Q4 = FY − 9M');
  assert.equal(r['Q4-2024'].d, true);
  assert.equal(r['Q2-2026'].v, 100 + 10 * 18);
  const c = p.data.cfo;
  assert.ok(Math.abs(c['Q2-2026'].v - (100 + 10 * 18) * 0.2) < 1e-9, 'CFO Q2 = 6M − 3M');
  assert.equal(c['Q2-2026'].d, true);
  assert.equal(p.data.assets['Q3-2026'].v, 1000 + 2026);
  assert.equal(p.shares.value, 100e6, 'two share classes on the cover are added');
});

test('model: LTM, derived Q4 EPS, ROIC, valuation', () => {
  const p = parseCompanyFacts(fixture());
  const m = buildModel(p);
  assert.equal(m.ltm.label, 'LTM 3Q26');
  const ltmRev = [16, 17, 18, 19].map(i => 100 + 10 * i).reduce((a, b) => a + b, 0);  // 4Q25..3Q26
  assert.equal(m.lines.revenue.LTM.v, ltmRev);
  assert.equal(m.lines.revenue.LTM.c, true);
  assert.equal(m.lines.eps['Q4-2025'].v, 1.5, 'Q4 EPS = FY − 3 quarters');
  assert.equal(m.lines.eps.LTM.v, 1.5 + 3);
  // invested capital = debt + equity − cash
  assert.equal(m.lines.investedCap['Q3-2026'].v, 300 + 500 + 10 * 19 - 100);
  assert.ok(m.lines.roic.FY2025.v > 0);
  assert.ok(m.incr.length >= 2);
  const v = valuation(m, 50, p.shares, false);
  assert.equal(v.mcap, 50 * 100e6);
  assert.equal(v.ev, 50 * 100e6 + 300 - 100);
  assert.ok(Math.abs(v.pe - 50 / 4.5) < 1e-9);
});

test('DCF: no growth and no reinvestment gives NOPAT ÷ WACC', () => {
  const inp = {rev0: 1000, margin0: 0.2, g1: 0, gT: 0, mT: 0.2, s2c: 2, wacc: 0.1, tax: 0.25, netCash: 0, shares: 1};
  const r = dcf(inp);
  assert.ok(Math.abs(r.opValue - 1000 * 0.2 * 0.75 / 0.1) < 1e-6);
  const price = r.perShare * 1.3;
  const g = impliedGrowth(inp, price);
  assert.ok(g > 0 && Math.abs(dcf({...inp, g1: g}).perShare - price) < 1e-4);
});

test('default cases are ordered bear < base < bull', () => {
  const p = parseCompanyFacts(fixture());
  const m = buildModel(p);
  const c = defaultCases(m, {rf: 0.042, netCash: -200, shares: 100e6});
  const v = k => dcf(c[k]).perShare;
  assert.ok(v('r') < v('b') && v('b') < v('u'));
  assert.equal(c.b.gT, 0.042);
});

test('Yahoo chart parsing (last-resort prices)', () => {
  const t0 = Date.UTC(2026, 10, 25, 21) / 1000;
  const ch = parseChart({chart: {result: [{meta: {regularMarketPrice: 11, regularMarketTime: t0 + 86400 * 2, currency: 'USD'},
    timestamp: [t0, t0 + 86400, t0 + 86400 * 2], indicators: {quote: [{close: [9, 10, 11]}]}}]}});
  assert.equal(ch.prevClose, 10); assert.ok(Math.abs(ch.chgPct - 0.1) < 1e-12);
});

// Carvana-style filer: no cover-page count, a balance-sheet count tagged only years ago, and
// diluted EPS no longer tagged in the latest 10-Qs (diluted shares and net income still are).
test('stale share counts lose to current ones; EPS computed when untagged', () => {
  const f = fixture();
  delete f.facts.dei;
  f.facts['us-gaap'].CommonStockSharesOutstanding = {units: {shares: [{end: '2022-03-31', val: 1000, form: '10-Q', fy: 2022, fp: 'Q1', filed: '2022-04-28', accn: 'A-2022-1'}]}};
  const g = f.facts['us-gaap'];
  g.EarningsPerShareDiluted.units['USD/shares'] = g.EarningsPerShareDiluted.units['USD/shares'].filter(e => e.fy !== 2026);
  g.NetIncomeLoss = {units: {USD: [1, 2, 3].map(q => ({start: `2026-${['01', '04', '07'][q - 1]}-01`, end: `2026-${['03-31', '06-30', '09-30'][q - 1]}`, val: 200e6, form: '10-Q', fy: 2026, fp: 'Q' + q, filed: '2026-11-01', accn: 'A-2026-' + q}))}};
  const p = parseCompanyFacts(f);
  assert.equal(p.shares.value, 100e6);
  assert.match(p.shares.basis, /diluted/);
  assert.equal(p.shares.date, '2026-09-30');
  const m = buildModel(p);
  assert.equal(m.lines.eps['Q3-2026'].v, 2, 'EPS = net income ÷ diluted shares');
  assert.equal(m.lines.eps['Q3-2026'].c, true);
  assert.ok(Number.isFinite(m.lines.eps.LTM.v));
});

test('YoY change in basis points for a margin line', () => {
  const m = buildModel(parseCompanyFacts(fixture()));
  const g = m.lines.opMargin;
  for (const k of ['FY2025', 'Q3-2026', 'LTM']) {
    const pk = m.prevOf[k];
    if (!pk || !Number.isFinite(g[pk]?.v) || !Number.isFinite(g[k]?.v)) { assert.equal(bpOf(g, k, m.prevOf), null); continue; }
    assert.equal(bpOf(g, k, m.prevOf), Math.round((g[k].v - g[pk].v) * 1e4), k);
  }
  assert.ok(Number.isFinite(bpOf(g, 'FY2025', m.prevOf)), 'annual change is there');
  assert.equal(bpOf(g, 'FY2022', m.prevOf), null, 'first year has nothing to compare with');
});

test('operating leases: out of invested capital and EV, in the lease-adjusted figures with matched denominators', () => {
  const f = fixture(), g = f.facts['us-gaap'];
  const bal = (val) => ({units: {USD: g.Assets.units.USD.map(e => ({...e, val}))}});
  const yrs = [2022, 2023, 2024, 2025].map(y => ({start: `${y}-01-01`, end: `${y}-12-31`, form: '10-K', fy: y, fp: 'FY', filed: `${y + 1}-02-20`, accn: `A-${y}-4`}));
  g.OperatingLeaseLiability = bal(200);
  g.OperatingLeaseCost = {units: {USD: yrs.map(e => ({...e, val: 40}))}};
  g.OperatingLeaseWeightedAverageDiscountRatePercent = {units: {pure: yrs.map(({start, ...e}) => ({...e, val: 0.05}))}};
  g.DepreciationDepletionAndAmortization = {units: {USD: g.NetCashProvidedByUsedInOperatingActivities.units.USD.map(e => ({...e, val: e.val / 4}))}};
  const p = parseCompanyFacts(f), m = buildModel(p), L = (n, k) => m.lines[n]?.[k]?.v;
  // Invested capital leaves leases out; the lease-adjusted one puts them in
  assert.equal(L('investedCap', 'FY2025'), 300 + L('equity', 'FY2025') - 100);
  assert.equal(L('investedCapLeaseAdj', 'FY2025'), L('investedCap', 'FY2025') + 200);
  // EBITDAR = EBITDA + rent; lease-adjusted net debt over it
  assert.equal(L('ebitdar', 'FY2025'), L('ebitda', 'FY2025') + 40);
  assert.equal(L('netDebtLeaseAdj', 'FY2025'), 200 + 200);
  assert.ok(Math.abs(L('netDebtLeaseAdjToEbitdar', 'FY2025') - 400 / L('ebitdar', 'FY2025')) < 1e-12);
  // EBIT + the interest part of rent (5% × 200)
  assert.ok(Math.abs(L('ebitLeaseAdj', 'FY2025') - (L('opIncome', 'FY2025') + 10)) < 1e-9);
  // The LTM uses the latest year's rent when the quarters don't give it
  assert.equal(m.lines.leaseRent.LTM.fy, true);
  const v = valuation(m, 10, {value: 100e6}, false);
  assert.equal(v.ev, 10 * 100e6 + 300 - 100);
  assert.equal(v.evLeaseAdj, v.ev + 200);
  assert.ok(Math.abs(v.evEbitdar - v.evLeaseAdj / L('ebitdar', 'LTM')) < 1e-12);
});

test('book value per share: common equity over the shares at the period\'s end', () => {
  // a year of large issuance (Capital One's 2025, with Discover's shares): the weighted average lags the year-end count
  const p = parseCompanyFacts(fixture()), k = p.annual.at(-1).key, d = p.data;
  d.equity = {...d.equity, [k]: {v: 113.6e9}}; d.preferred = {[k]: {v: 4.9e9}};
  d.sharesOut = {[k]: {v: 625e6}}; d.sharesDiluted = {...d.sharesDiluted, [k]: {v: 541e6}};
  const m = buildModel(p);
  assert.ok(Math.abs(m.lines.bvps[k].v - (113.6e9 - 4.9e9) / 625e6) < 1e-6);
  // no period-end count: the weighted average, as before
  delete d.sharesOut; const m2 = buildModel(p);
  assert.ok(Math.abs(m2.lines.bvps[k].v - (113.6e9 - 4.9e9) / 541e6) < 1e-6);
});
