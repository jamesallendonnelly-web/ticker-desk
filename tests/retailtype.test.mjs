// Retail KPIs (store counts, comparable sales) belong to retailers and restaurant chains only. James saw them on
// First Citizens (FCNCA), a bank that tags its branch count as NumberOfStores.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {extractRetailKpis, retailKpisApply, retailSeries, storesFromFacts} from '../public/js/retail.js';
import {showKpis} from '../public/js/ui.js';

const bankRelease = `First Citizens BancShares Reports Third Quarter 2026 Results. For the quarter ended September 30, 2026,
net interest income was $1.7 billion, up 5.2% from the comparable quarter of 2025. Noninterest income increased 3.1% compared
to the comparable period. Total deposits grew 2.4% from the prior quarter. The company operated 548 branch locations
at quarter end.`;

test('a bank release: "comparable quarter" is not comparable sales', () => {
  assert.equal(extractRetailKpis(bankRelease).comps, null);
  // the old reading took these as comps of 5.2% and 3.1%
  for (const s of ['For the quarter ended September 30, 2026, against the comparable quarter net interest income increased 5.2%.',
    'For the quarter ended September 30, 2026, compared with the comparable period noninterest income rose 3.1%.'])
    assert.equal(extractRetailKpis(s).comps, null, s);
});

test('retail wording still reads as comps', () => {
  for (const [s, v] of [['For the quarter ended May 3, 2026, comparable sales increased 1.2%.', 0.012],
    ['For the quarter ended May 3, 2026, a 3.2% increase in comparable restaurant sales drove results.', 0.032],
    ['For the quarter ended May 3, 2026, same-store sales were flat.', 0],
    ['For the quarter ended May 3, 2026, comparable store sales decreased 2.5%.', -0.025]])
    assert.equal(extractRetailKpis(s).comps?.v, v, s);
});

test('banks, insurers, BDCs, REITs and other financial companies never get the retail KPI block', () => {
  const facts = {'us-gaap': {NumberOfStores: {units: {pure: ['2025-03-31', '2025-06-30', '2025-09-30'].map((end, i) => ({end, val: 548 + i, form: '10-Q', filed: end, accn: 'a' + i}))}}}};
  const kpis = retailSeries({facts: storesFromFacts(facts)});
  assert.ok(kpis.filter(r => r.stores).length >= 2, 'the tagged counts do make a series');
  for (const [type, co] of [['bank', {financial: true}], ['insurer', {financial: true}], ['life', {}], ['reit', {}], ['standard', {financial: true}], ['standard', {bdc: true}]]) {
    assert.equal(retailKpisApply(type, co), false, type);
    assert.equal(showKpis({type, kpis, co}), false, type);
  }
  assert.equal(showKpis({type: 'standard', kpis, co: {}}), false, 'a tagged count alone (shops that sell its products) is not a retail KPI');
  const fromReleases = [1, 2, 3, 4].map(i => ({stores: {n: 100 + i, src: {kind: 'Release'}}}));
  assert.equal(showKpis({type: 'standard', kpis: fromReleases, co: {}}), true, 'a store-based company the SIC code calls standard');
  assert.equal(showKpis({type: 'standard', kpis: [{comps: {v: 0.01}}, {comps: {v: 0.02}}], co: {}}), true);
  assert.equal(showKpis({type: 'retail', kpis: [], co: {}}), true);
});
