// Forecast model and period conventions: `node --test tests/`
// Fixtures are the parsed statements (public SEC data only) for one standard company and one bank.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {buildModel} from '../public/js/model.js';
import {conventions, periodLines, fiscalRule} from '../public/js/periods.js';
import {forecast, extend, kpiSeries, guideTargets} from '../public/js/forecast.js';
import {cleanModel, merge} from '../scripts/merge-research.mjs';

const load = t => JSON.parse(readFileSync(new URL(`./fixtures/fc-${t}.json`, import.meta.url)));
function run(t, opts = {}) {
  const co = load(t), p = co.stm, cv = conventions(p);
  const m0 = buildModel(p, {years: 60, financial: co.financial}); periodLines(m0, cv);
  const kind = co.type === 'bank' ? 'bank' : co.type === 'insurer' ? 'ins' : co.bdc ? 'bdc' : 'std';
  const fc = forecast(p, m0, cv, {kind, price: co.price.last, cet1: co.cet1, ...opts});
  const m = buildModel(extend(p, fc), {years: 5, financial: co.financial});
  return {co, p, cv, fc, m};
}
const worst = (m, n) => Math.max(...m.estPeriods.map(x => Math.abs(m.lines[n]?.[x.key]?.v ?? 0)));

test('52/53-week calendars: the rule, the 13-week pattern and the extra week', () => {
  const r = fiscalRule(['2020-02-01', '2021-01-30', '2022-01-29', '2023-01-28', '2024-02-03', '2025-02-01']);
  assert.equal(r.kind, 'weekly'); assert.equal(r.weekday, 6); assert.equal(r.month, 0);
  const annual = [], quarters = [];
  const ends = ['2022-01-29', '2023-01-28', '2024-02-03', '2025-02-01'];
  let prev = '2021-01-30';
  ends.forEach((end, i) => {
    const fy = 2021 + i, start = new Date(Date.parse(prev + 'T00:00:00Z') + 864e5).toISOString().slice(0, 10);
    annual.push({key: 'FY' + fy, label: 'FY' + String(fy).slice(-2), fy, start, end});
    const extra = end === '2024-02-03';
    let qe = prev;
    for (let q = 1; q <= 4; q++) { const w = q === 4 && extra ? 14 : 13; qe = q === 4 ? end : new Date(Date.parse(qe + 'T00:00:00Z') + w * 7 * 864e5).toISOString().slice(0, 10);
      quarters.push({key: `Q${q}-${fy}`, label: `${q}Q`, fy, q, end: qe, prevEnd: q === 1 ? prev : quarters.at(-1).end}); }
    prev = end;
  });
  const cv = conventions({annual, quarters});
  assert.equal(cv.kind, 'weekly'); assert.equal(cv.pattern, '13-13-13-13'); assert.equal(cv.extraQ, 4);
  assert.deepEqual(cv.extraYears, ['FY23']);
  assert.equal(cv.years.find(y => y.fy === 2023).days, 371);
  assert.ok(cv.future.every(f => f.days === 364 || f.days === 371));
  assert.ok(cv.future.every(f => f.quarters.reduce((s, q) => s + q.days, 0) === f.days), 'quarters add up to the year');
});

test('standard company: estimate periods, E labels, and all three statements tie', () => {
  const {fc, m} = run('WRBY');
  assert.ok(fc.qPer.length >= 4 && fc.aPer.length === 5);
  assert.ok(fc.aPer.every(a => /^\d{4}E$/.test(a.label)) && fc.qPer.every(q => /^\dQ\d\dE$/.test(q.label)));
  assert.ok(worst(m, 'balanceCheck') < 1, 'assets = liabilities + equity in every estimate period');
  const full = m.estPeriods.filter(x => /^Q/.test(x.key) || !fc.qPer.length || fc.aPer.find(a => a.key === x.key)?.j >= 3);
  assert.ok(Math.max(...full.map(x => Math.abs(m.lines.cashCheck?.[x.key]?.v ?? 0))) < 1, 'change in cash = CFO + CFI + CFF');
  // Every estimate cell is marked, with a source
  const c = m.lines.revenue[fc.aPer[1].key]; assert.equal(c.e, true); assert.ok(['Y', 'G', 'U', 'C'].includes(c.s));
  // Cash is never negative and never a plug: it equals opening cash plus the cash flow statement
  for (const q of fc.qPer) assert.ok(fc.bal.cash[q.key] >= fc.minCash - 1);
});

test('targets: guidance and your numbers pin the driver, page edits win', () => {
  const fy = load('WRBY').stm.annual.at(-1).fy + 1;
  const {m, fc} = run('WRBY', {spec: {targets: [{metric: 'revenue', fy, v: 971e6, s: 'G', note: 'midpoint'}]}});
  assert.ok(Math.abs(m.lines.revenue['FY' + fy].v - 971e6) < 1e3);
  assert.equal(fc.drivers.src.g[fy], 'G');
  const ed = run('WRBY', {spec: {targets: [{metric: 'revenue', fy, v: 971e6, s: 'G'}]}, overrides: {g: {[fy]: 0.05}}});
  assert.equal(ed.fc.drivers.src.g[fy], 'U'); assert.equal(ed.fc.drivers.val.g[fy], 0.05);
  // Adjusted EBITDA calibrated to the company's own figure, then solved to a target
  const adj = run('WRBY', {spec: {adjKpi: 'x', targets: [{metric: 'adjEbitda', fy, v: 118e6, s: 'G'}]}, adjActual: {['FY' + (fy - 1)]: 95.2e6}});
  assert.ok(Math.abs(adj.fc.flows.adjEbitda['FY' + fy] - 118e6) < 1e3);
  assert.ok(worst(adj.m, 'balanceCheck') < 1);
});

test('bank: NII target, CET1 held by buybacks, balance sheet ties', () => {
  const fy = load('JPM').stm.annual.at(-1).fy + 1;
  const {fc, m} = run('JPM', {spec: {targets: [{metric: 'nii', fy, v: 106.2e9, s: 'Y'}], drivers: {dps: {[fy]: {v: 6.6, s: 'Y'}}}}});
  assert.ok(Math.abs(m.lines.nii['FY' + fy].v - 106.2e9) < 1e6);
  assert.ok(worst(m, 'balanceCheck') < 1);
  for (const a of fc.aPer) assert.ok(Math.abs(fc.bal.cet1Ratio[a.key] - 0.14) < 0.002, 'CET1 held at target');
  assert.equal(fc.drivers.val.dps[fy + 1], 6.6, 'a set dividend carries forward');
});

test('KPI series and guidance targets', () => {
  const k = kpiSeries({periods: ['2026Q1', '2026Q2', '2026Q3', '2026Q4', 'FY2025'], rows: [{label: 'Units', unit: 'n', values: [1, 2, 3, 4, 7]}, {label: 'Margin', unit: '%', values: [.1, .1, .1, .1, .1]}]}, 'Units');
  assert.equal(k.volume['Q3-2026'], 3); assert.equal(k.volume.FY2026, 10); assert.equal(k.volume.FY2025, 7);
  assert.equal(kpiSeries({periods: ['2026Q1', '2026Q2', '2026Q3', '2026Q4'], rows: [{label: 'M', unit: '%', values: [.1, .1, .1, .1]}]}, 'M').volume.FY2026, undefined, 'ratios are not summed');
  const g = guideTargets({date: '2026-11-05', items: [{metric: 'revenue', unit: '$', period: {kind: 'FY', year: 2026}, low: 966e6, high: 976e6}, {metric: 'revenue', unit: '%', period: {kind: 'FY', year: 2026}, low: .1, high: .12}]});
  assert.equal(g.length, 1); assert.equal(g[0].v, 971e6);
});

test('model specs: only known drivers, metrics and sources get through', () => {
  const c = cleanModel({drivers: {g: {2027: {v: 0.1, s: 'Y', note: 'x'}}, evil: {2027: {v: 1, s: 'Y'}}, em: {2027: {v: 'a', s: 'Y'}}},
    targets: [{metric: 'revenue', fy: 2026, v: 1, s: 'G'}, {metric: 'price', fy: 2026, v: 1, s: 'G'}, {metric: 'nii', fy: 2026, v: 1, s: 'Z'}],
    build: {kpi: 'Units'}, policy: {refinance: true, x: 1}, notes: ['a', 7], script: '<script>'});
  assert.deepEqual(Object.keys(c.drivers), ['g']); assert.equal(c.targets.length, 1);
  assert.deepEqual(c.policy, {refinance: true}); assert.equal(c.script, undefined); assert.deepEqual(c.notes, ['a']);
  const r = merge([{ABC: {name: 'Abc'}}], {}, false, {ABC: {targets: [{metric: 'revenue', fy: 2026, v: 5, s: 'Y'}]}, ZZZ: {targets: []}});
  assert.equal(r.ABC.model.targets[0].v, 5); assert.equal(r.ZZZ, undefined);
});

test('BDC: NII target, leverage held, NAV moves with income less distributions, everything ties', () => {
  const fy = load('ARCC').stm.annual.at(-1).fy + 2;
  const {fc, m} = run('ARCC', {spec: {targets: [{metric: 'nii', fy, v: 1.6e9, s: 'Y'}], drivers: {dps: {[fy]: {v: 1.92, s: 'G'}}}}});
  assert.ok(Math.abs(m.lines.netInvIncome['FY' + fy].v - 1.6e9) < 1e3, 'NII solved through the portfolio yield');
  assert.ok(worst(m, 'balanceCheck') < 1 && worst(m, 'cashCheck') < 1);
  const lev = fc.drivers.val.lev[fy];
  for (const a of fc.aPer) assert.ok(Math.abs(fc.bal.debtToEquity[a.key] - lev) < 1e-6, 'debt ÷ equity at target');
  const k0 = fc.aPer[1].key, k1 = fc.aPer[2].key;
  assert.ok(Math.abs(fc.bal.equity[k1] - fc.bal.equity[k0] - (fc.flows.netIncome[k1] - fc.flows.dividends[k1])) < 1, 'NAV roll-forward');
  assert.ok(fc.bal.navPs[k1] > 0 && fc.bal.divCover[k1] > 0);
});

test('P&C insurer: combined ratio, premiums ÷ equity held by buybacks, reserves move with premiums, everything ties', () => {
  const fy = load('PGR').stm.annual.at(-1).fy + 2;
  const {fc, m} = run('PGR', {spec: {drivers: {lossRatio: {[fy]: {v: 0.7, s: 'Y'}}}, targets: [{metric: 'premiumsEarned', fy, v: 95e9, s: 'Y'}]}});
  assert.ok(Math.abs(m.lines.premiumsEarned['FY' + fy].v - 95e9) < 1e4);
  assert.ok(Math.abs(m.lines.lossesIncurred['FY' + fy].v / m.lines.premiumsEarned['FY' + fy].v - 0.7) < 0.01, 'loss ratio as set (quarter offsets sum to about zero)');
  assert.ok(worst(m, 'balanceCheck') < 1 && worst(m, 'cashCheck') < 1);
  const last = fc.aPer.at(-1).key;
  assert.ok(fc.flows.buybacks[last] > 0 && Math.abs(fc.bal.ptsRatio[last] - fc.drivers.val.pts[fc.aPer.at(-1).fy]) < 0.01, 'excess capital returned');
  // A variable dividend paid once a year stays in its quarter
  const q1 = fc.qPer.find(q => q.q === 1), q2 = fc.qPer.find(q => q.q === 2 && q.fy === q1.fy);
  assert.ok(fc.flows.dividends[q1.key] > 10 * fc.flows.dividends[q2.key]);
});

test('no estimates without the line the engine runs on, and the reason says so', () => {
  const co = load('WRBY'), p = JSON.parse(JSON.stringify(co.stm)); delete p.data.opIncome;
  const cv = conventions(p), m0 = buildModel(p, {years: 60}); periodLines(m0, cv);
  const r = forecast(p, m0, cv, {kind: 'std', price: co.price.last});
  assert.match(r.why, /operating income/);
});

test('a level you set holds in the later years; growth is left to fade', () => {
  const fy = load('ARCC').stm.annual.at(-1).fy + 2;
  const {fc} = run('ARCC', {spec: {drivers: {lev: {[fy]: {v: 1.05, s: 'G'}}, dps: {[fy]: {v: 1.5, s: 'G'}}}}});
  for (const a of fc.aPer.filter(a => a.fy > fy)) { assert.equal(fc.drivers.val.lev[a.fy], 1.05); assert.equal(fc.drivers.val.dps[a.fy], 1.5); }
});

test('short of cash, the model sells short-term investments before it draws a revolver, and still ties', () => {
  const co = load('WRBY'), p = co.stm, cv = conventions(p);
  const bk = Object.keys(p.data.cash).filter(k => /^(Q|FY)/.test(k)).sort((a, b) => (p.quarters.find(q => q.key === a)?.end || p.annual.find(x => x.key === a)?.end || '').localeCompare(p.quarters.find(q => q.key === b)?.end || p.annual.find(x => x.key === b)?.end || '')).at(-1);
  const cash = p.data.cash[bk].v; p.data.stInvest = {...(p.data.stInvest || {}), [bk]: {v: 400e6}};
  for (const l of ['assets', 'currentAssets']) if (p.data[l]?.[bk]) p.data[l][bk] = {v: p.data[l][bk].v + 400e6};
  for (const l of ['equity', 'equityTotal']) if (p.data[l]?.[bk]) p.data[l][bk] = {v: p.data[l][bk].v + 400e6};
  const m0 = buildModel(p, {years: 60}); periodLines(m0, cv);
  const fys = cv.future.map(f => f.fy);
  const fc = forecast(p, m0, cv, {kind: 'std', price: co.price.last, spec: {drivers: {capexPct: Object.fromEntries(fys.map(fy => [fy, {v: 0.5, s: 'C'}]))}}});
  const m = buildModel(extend(p, fc), {years: 5});
  const keys = fc.aPer.map(a => a.key), si = keys.map(k => fc.bal.stInvest[k]), rv = keys.map(k => fc.bal.revolver[k] || 0);
  assert.ok(si.at(-1) < 1 && rv.at(-1) > 0, 'investments are sold down, then the revolver draws');
  const firstDraw = rv.findIndex(x => x > 0), firstGone = si.findIndex(x => x < 1);
  assert.ok(firstDraw === -1 || firstDraw >= firstGone, 'no revolver while investments are left');
  assert.ok(worst(m, 'balanceCheck') < 1);
  assert.ok(cash > 0);
});
