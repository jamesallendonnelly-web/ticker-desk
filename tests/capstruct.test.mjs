// Market cap to EV, and multiples by fiscal year
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {valuation, claimsOf, yearMultiples} from '../public/js/model.js';

const V = o => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, {v}]));
function model({est = true, end = '2025-12-31'} = {}) {
  const act = [{key: 'FY2024', label: 'FY24', fy: 2024, end: '2024-12-31'}, {key: 'FY2025', label: 'FY25', fy: 2025, end}];
  const estA = est ? [2026, 2027, 2028, 2029].map(y => ({key: 'FY' + y, label: y + 'E', fy: y, end: `${y}-12-31`, est: true})) : [];
  return {latestKey: 'LTM', allAnnual: act, annual: act, estAnnual: estA, lines: {
    debt: V({LTM: 500}), preferred: V({LTM: 50}), nci: V({LTM: 30}), tempEquity: V({LTM: 20}),
    cash: V({LTM: 100}), stInvest: V({LTM: 40}), ltInvest: V({LTM: 60}), lease: V({LTM: 80}),
    eps: V({LTM: 2, FY2025: 2, FY2026: 2.5, FY2027: -1, FY2028: 4}),
    ebitda: V({LTM: 300, FY2025: 300, FY2026: 330, FY2027: 360}), leaseRent: V({FY2025: 12}), ebitdar: V({LTM: 312, FY2025: 312})}};
}

test('EV adds debt, preferred and minority holders, less cash and non-core investments; leases kept apart', () => {
  const m = model(), c = claimsOf(m);
  assert.equal(c.net, 500 + 50 + 30 + 20 - 100 - 40 - 60);
  const v = valuation(m, 10, {value: 100}, false);
  assert.equal(v.mcap, 1000);
  assert.equal(v.ev, 1000 + 400);
  assert.equal(v.evLeaseAdj, 1480);
  assert.equal(valuation(m, 10, {value: 100}, true).ev, null);
});

test('multiples by year: latest reported year and three estimate years, FY labels as the header (FY = CY for December years)', () => {
  const m = model(), v = valuation(m, 10, {value: 100}, false), y = yearMultiples(m, v, 10);
  assert.deepEqual(y.cols.map(c => c.label), ['FY25A', 'FY26E', 'FY27E', 'FY28E']);
  assert.deepEqual(y.pe, [5, 4, false, 2.5]);            // false = negative earnings (n/m)
  assert.equal(y.evEbitda[0], 1400 / 300);
  assert.equal(y.evEbitda[3], null);                      // no EBITDA estimate
  // estimate years carry the latest year's rent so EBITDAR matches today's lease liability
  assert.equal(y.ebitdar[1], 342);
  assert.equal(y.evEbitdar[1], 1480 / 342);
  const s = yearMultiples(model({end: '2025-09-27'}), v, 10);
  assert.equal(s.cal, false);
  assert.equal(s.cols[0].label, 'FY25A');
  assert.equal(yearMultiples(model({est: false}), v, 10).cols.length, 1);
});
