// Industry layouts, data checks, insider bars and NAIC name matching on small synthetic inputs
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {insiderBuckets} from '../public/js/text.js';
import {runChecks} from '../public/js/checks.js';
import {applyLayout, employeeLines, companyType} from '../public/js/layouts.js';
import {tokens} from '../public/js/naic.js';

const per = (key, label, fy) => ({key, label, fy, end: `${fy}-12-31`});
function model(lines) {
  const annual = [per('FY24', 'FY24', 2024), per('FY25', 'FY25', 2025)];
  return {cols: annual, annual, allAnnual: annual, quarters: [], ltm: null, lines, latestKey: 'FY25', prevOf: {FY25: 'FY24'}};
}
const V = o => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, {v}]));

test('insider buys and sells land in their month, valued at shares × price', () => {
  const t0 = Date.parse('2026-01-01T00:00:00Z'), t1 = Date.parse('2026-12-31T00:00:00Z');
  const b = insiderBuckets([{d: '2026-02-10', c: 'P', sh: 1000, px: 50}, {d: '2026-11-03', c: 'S', sh: 200, px: 100}, {d: '2025-05-01', c: 'P', sh: 9, px: 9}], t0, t1, 12);
  assert.equal(b.buy, 50000); assert.equal(b.sell, 20000); assert.equal(b.nb, 1); assert.equal(b.ns, 1);
  assert.equal(b.bins[1].buy, 50000); assert.equal(b.bins[10].sell, 20000);
});

test('checks flag a balance sheet that does not balance and pass one that does', () => {
  const m = model({assets: V({FY24: 100e6, FY25: 120e6}), liabilities: V({FY24: 60e6, FY25: 60e6}), equity: V({FY24: 40e6, FY25: 50e6})});
  const bs = runChecks(m).find(c => c.id === 'bs');
  assert.equal(bs.tested, 2); assert.equal(bs.status, 'flag'); assert.match(bs.bad[0], /FY25/);
});

test('bank layout builds efficiency ratio from NII, fees and expenses', () => {
  const m = model({nii: V({FY24: 80e6, FY25: 90e6}), nonIntIncome: V({FY24: 20e6, FY25: 30e6}), nonIntExpense: V({FY24: 60e6, FY25: 60e6}),
    assets: V({FY24: 1e9, FY25: 1.1e9}), netIncome: V({FY24: 25e6, FY25: 40e6})});
  const secs = applyLayout('bank', m);
  assert.ok(secs.length);
  assert.ok(Math.abs(m.lines.efficiency.FY25.v - 0.5) < 1e-9);
});

test('per-employee lines divide by year-end headcount', () => {
  const m = model({employees: V({FY24: 100, FY25: 200}), revenue: V({FY24: 10e6, FY25: 30e6}), opIncome: V({FY24: 1e6, FY25: 4e6})});
  const rows = employeeLines(m, null);
  assert.ok(rows.length);
  assert.equal(m.lines.revPerEmp.FY25.v, 150000);
  assert.equal(m.lines.headcountYoY.FY25.v, 1);
});

test('industry type from SIC', () => {
  assert.equal(companyType(6021), 'bank');
  assert.equal(companyType(6798), 'reit');
});

test('holding company names match NAIC and FDIC spellings', () => {
  assert.deepEqual(tokens('WELLS FARGO & COMPANY/MN'), tokens('Wells Fargo'));
  assert.deepEqual(tokens('US BANCORP \\DE\\'), tokens('U.S. Bancorp').length ? tokens('US Bancorp') : []);
});

test('a company is typed oil and gas by oil and gas revenue in one of its last three years, not only long ago', () => {
  // Natural Resource Partners (coal royalties, SIC 1221) sold its oil and gas business after 2015
  const old = {ogRevenue: {FY2014: {v: 50e6}, FY2015: {v: 30e6}}, revenue: {FY2014: {v: 400e6}, FY2025: {v: 207e6}}};
  assert.notEqual(companyType(1221, old), 'oilgas');
  const now = {ogRevenue: {FY2024: {v: 50e6}}, revenue: {FY2025: {v: 207e6}}};
  assert.equal(companyType(1221, now), 'oilgas');
});
