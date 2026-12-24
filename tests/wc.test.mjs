// Working capital and cash conversion (House Style V2, 3.1): days, the cycle and the 3-year cash ratios
import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import zlib from 'node:zlib';
import {parseCompanyFacts} from '../public/js/sec.js';
import {buildModel, valuation} from '../public/js/model.js';
import {driftRun} from '../public/js/tab-financials.js';

const model = t => buildModel(parseCompanyFacts(JSON.parse(zlib.gunzipSync(fs.readFileSync(new URL(`./fixtures/sec-${t}.json.gz`, import.meta.url))))), {});
const v = (m, l, k) => m.lines[l]?.[k]?.v;

test('MLM: days on average balances, the cycle adds up, 3-year ratios are sums over sums', () => {
  const m = model('MLM'), k = 'FY2025', p = 'FY2024';
  const avg = l => (v(m, l, k) + v(m, l, p)) / 2;
  assert.ok(Math.abs(v(m, 'dso', k) - avg('receivables') / v(m, 'revenue', k) * 365.25) < 0.01);
  assert.ok(Math.abs(v(m, 'dio', k) - avg('inventory') / v(m, 'cogs', k) * 365.25) < 0.01);
  assert.ok(Math.abs(v(m, 'dpo', k) - avg('payables') / v(m, 'cogs', k) * 365.25) < 0.01);
  assert.ok(Math.abs(v(m, 'ccc', k) - (v(m, 'dso', k) + v(m, 'dio', k) - v(m, 'dpo', k))) < 1e-6);
  const ks = ['FY2023', 'FY2024', 'FY2025'], sum = l => ks.reduce((s, x) => s + v(m, l, x), 0);
  assert.ok(Math.abs(v(m, 'fcfToNI3y', k) - sum('fcf') / sum('netIncome')) < 1e-9);
  assert.ok(Math.abs(v(m, 'fcfToEbitda3y', k) - sum('fcf') / sum('ebitda')) < 1e-9);
  assert.equal(v(m, 'fcfToNI3y', 'LTM'), undefined, '3-year ratios are for fiscal years only');
});

test('GFL: no 3-year FCF/NI when net income was negative in any of the three years', () => {
  const m = model('GFL');
  assert.equal(v(m, 'fcfToNI3y', 'FY2025'), undefined);
  assert.ok(v(m, 'ccc', 'FY2025') < 0, 'pays suppliers later than it collects');
});

test('drift counts periods running above the same period a year earlier', () => {
  const lines = {dso: {A: {v: 40}, B: {v: 42}, C: {v: 45}, D: {v: 47}}};
  const m = {lines, prevOf: {B: 'A', C: 'B', D: 'C'}, quarters: [], allAnnual: ['A', 'B', 'C', 'D'].map(key => ({key}))};
  assert.deepEqual(driftRun(m, 'dso'), {q: 0, y: 3});
  lines.dso.C.v = 41;
  assert.deepEqual(driftRun(m, 'dso'), {q: 0, y: 1});
});

// SBC and the share-count bridge (House Style V2, 3.2)
test('GFL: the bridge runs year end to year end, and a year with no buyback spending shows none bought', () => {
  const m = model('GFL');
  assert.equal(v(m, 'shStart', 'FY2025'), v(m, 'shEnd', 'FY2024'));
  assert.ok(Math.abs(v(m, 'shNet', 'FY2025') - (v(m, 'shEnd', 'FY2025') - v(m, 'shStart', 'FY2025'))) < 1);
  assert.equal(v(m, 'shBought', 'FY2024'), 0);
  assert.equal(v(m, 'shIssued', 'FY2024'), v(m, 'shNet', 'FY2024'));
  assert.equal(v(m, 'shBought', 'FY2025'), undefined, 'bought back with no share count tagged: not guessed');
  assert.equal(v(m, 'shStart', 'LTM'), undefined);
});

test('EV ÷ (FCF − SBC) uses EV before leases and is blank when FCF − SBC is not positive', () => {
  const m = model('MLM'), val = valuation(m, 400, {value: 60e6}, false), f = v(m, 'fcfAfterSbc', m.latestKey);
  assert.ok(f > 0);
  assert.ok(Math.abs(val.evFcfAfterSbc - val.ev / f) < 1e-9);
  assert.ok(Math.abs(val.fcfAfterSbcYield - f / val.mcap) < 1e-12);
  m.lines.fcfAfterSbc[m.latestKey] = {v: -5};
  assert.equal(valuation(m, 400, {value: 60e6}, false).evFcfAfterSbc, null);
});

test('no cost of revenue and no inventory: DPO on cash operating costs, cycle is DSO − DPO', () => {
  const m = model('MLM');
  // remove cost of revenue and inventory to stand in for a payments network
  const p = parseCompanyFacts(JSON.parse(zlib.gunzipSync(fs.readFileSync(new URL('./fixtures/sec-MLM.json.gz', import.meta.url)))));
  p.data.cogs = {}; p.data.inventory = {}; p.data.grossProfit = {};
  p.data.opex = Object.fromEntries(Object.entries(p.data.revenue).map(([kk, c]) => [kk, {...c, v: (c.v ?? c) * 0.6}]));
  const n = buildModel(p, {}), k = 'FY2025', pk = 'FY2024';
  const V = (l, kk = k) => n.lines[l]?.[kk]?.v;
  assert.ok(V('opex') > 0, 'the fixture has operating expenses');
  const cash = V('opex') - (V('da') || 0) - (V('sbc') || 0);
  {
    assert.ok(Math.abs(V('dpo') - (V('payables') + V('payables', pk)) / 2 / cash * 365.25) < 0.01);
    assert.equal(n.lines.dpo[k].basis, 'opex');
    assert.ok(Math.abs(n.lines.ccc[k].v - (n.lines.dso[k].v - n.lines.dpo[k].v)) < 1e-9);
  }
  assert.ok(m.lines.dpo[k].basis === undefined, 'a company with cost of revenue keeps DPO on it');
});
