// A company that moves its top line to a tag of its own (NRP) keeps a revenue line: the total is read
// from the filings' own tables, and the switch-over falls on a fiscal year start. Synthetic facts only.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {parseCompanyFacts, revenueGap, revenueFromFilings, withFilingRevenue} from '../public/js/sec.js';

const qEnd = {1: '03-31', 2: '06-30', 3: '09-30', 4: '12-31'};
const Q = (y, q, val, acc, form = '10-Q') => ({start: `${y}-${String(q * 3 - 2).padStart(2, '0')}-01`, end: `${y}-${qEnd[q]}`, val, form, fy: y, fp: 'Q' + q, filed: `${y}-11-01`, accn: acc});
const YTD = (y, q, val, acc) => ({start: `${y}-01-01`, end: `${y}-${qEnd[q]}`, val, form: q === 4 ? '10-K' : '10-Q', fy: y, fp: q === 4 ? 'FY' : 'Q' + q, filed: `${y}-11-01`, accn: acc});
const std = [], op = [], assets = [];
for (const y of [2023, 2024, 2025, 2026]) for (const q of [1, 2, 3, 4]) {
  if (y === 2026 && q === 4) break;
  const acc = `a${y}q${q}`;
  if (y < 2025 || (y === 2025 && q === 1)) { std.push(Q(y, q, 50e6, acc)); if (q > 1) std.push(YTD(y, q, 50e6 * q, acc)); }
  op.push(Q(y, q, 20e6, acc)); if (q > 1) op.push(YTD(y, q, 20e6 * q, acc));
  assets.push({end: `${y}-${qEnd[q]}`, val: 700e6, form: q === 4 ? '10-K' : '10-Q', fy: y, fp: q === 4 ? 'FY' : 'Q' + q, filed: `${y}-11-01`, accn: acc});
}
const facts = {'us-gaap': {RevenueFromContractWithCustomerExcludingAssessedTax: {units: {USD: std}}, OperatingIncomeLoss: {units: {USD: op}}, Assets: {units: {USD: assets}}}};
// Filings newest first, as SEC's submissions list has them
const recent = {form: [], accessionNumber: [], primaryDocument: [], filingDate: [], reportDate: []};
const ix = {};
for (const [y, q] of [[2026, 3], [2026, 2], [2026, 1], [2025, 4], [2025, 3], [2025, 2], [2025, 1], [2024, 4]]) {
  const acc = `a${y}q${q}`, form = q === 4 ? '10-K' : '10-Q';
  recent.form.push(form); recent.accessionNumber.push(acc); recent.primaryDocument.push('x.htm'); recent.filingDate.push(`${y}-11-01`); recent.reportDate.push(`${y}-${qEnd[q]}`);
  const own = (s, e, v) => ({n: 'RevenueNetIncludingGainLossOnDispositionOfAssets', ns: 'nrp', v, s, e, i: false, d: {}});
  const f = [];
  for (const yy of [y, y - 1]) {
    if (q === 4) f.push(own(`${yy}-01-01`, `${yy}-12-31`, 240e6));
    else { f.push(own(`${yy}-${String(q * 3 - 2).padStart(2, '0')}-01`, `${yy}-${qEnd[q]}`, 60e6)); if (q > 1) f.push(own(`${yy}-01-01`, `${yy}-${qEnd[q]}`, 60e6 * q)); }
  }
  // the standard tag only for a segment (dimensioned) and, before the gap, as a smaller undimensioned subtotal
  f.push({n: 'Revenues', ns: 'us-gaap', v: 45e6, s: `${y}-07-01`, e: `${y}-09-30`, i: false, d: {StatementBusinessSegmentsAxis: 'X'}});
  if (y === 2025 && q === 1) f.push({n: 'RevenueFromContractWithCustomerExcludingAssessedTax', ns: 'us-gaap', v: 50e6, s: '2025-01-01', e: '2025-03-31', i: false, d: {}});
  ix[acc] = {facts: f};
}

test('revenue read from the filings where companyfacts stops, switching over at a fiscal year start', () => {
  const gap = revenueGap(facts, recent);
  assert.deepEqual(gap.map(g => g.acc), ['a2026q3', 'a2026q2', 'a2026q1', 'a2025q4', 'a2025q3', 'a2025q2', 'a2025q1']);
  const r = revenueFromFilings(facts, gap.map(g => ({...g, ix: ix[g.acc]})));
  assert.deepEqual(r.tags, ['nrp:RevenueNetIncludingGainLossOnDispositionOfAssets']);
  assert.equal(r.cutoff, '2024-01-01');
  const stm = parseCompanyFacts(withFilingRevenue(facts, r, 'USD'));
  const rev = stm.data.revenue, v = k => rev[k]?.v ?? rev[k];
  assert.equal(v('FY2023'), 200e6);           // before the switch: the standard tag
  assert.equal(v('FY2024'), 240e6);           // the whole year on the filings' total
  assert.equal(v('Q1-2024'), 60e6);
  assert.equal(v('FY2025'), 240e6);
  assert.equal(v('Q4-2025'), 60e6);           // full year less nine months, both on the same total
  assert.equal(v('Q3-2026'), 60e6);
});

test('a total including equity earnings and gains is revenue only after taking them out, where the product lines confirm it (NRP)', () => {
  const withLines = (drop = null) => Object.fromEntries(Object.entries(ix).map(([acc, v]) => [acc, {facts: v.facts.flatMap(x => {
    if (x.ns !== 'nrp') return [x];
    const p = (n, val, d = {}) => ({n, ns: 'us-gaap', v: val, s: x.s, e: x.e, i: false, d});
    const eq = x.v * 0.1, gain = x.v * 0.02, rest = x.v - eq - gain;
    const seg = {StatementBusinessSegmentsAxis: 'MineralRightsSegmentMember'};   // NRP tags its one segment on the lines too
    const lines = drop === acc ? [] : [p('Revenues', rest * 0.95, {ProductOrServiceAxis: 'RoyaltyMember', ...seg}), p('Revenues', rest * 0.05, {ProductOrServiceAxis: 'TransportMember', ...seg}),
      p('RevenueFromContractWithCustomerExcludingAssessedTax', rest * 0.7, {ProductOrServiceAxis: 'CoalMember', ...seg})];
    return [x, p('IncomeLossFromEquityMethodInvestments', eq), p('GainLossOnDispositionOfAssets1', gain), ...lines];
  })}]));
  const gap = revenueGap(facts, recent);
  const r = revenueFromFilings(facts, gap.map(g => ({...g, ix: withLines()[g.acc]})));
  const rev = parseCompanyFacts(withFilingRevenue(facts, r, 'USD')).data.revenue, v = k => rev[k]?.v ?? rev[k];
  assert.ok(Math.abs(v('FY2025') - 240e6 * 0.88) < 1);
  assert.ok(Math.abs(v('Q3-2026') - 60e6 * 0.88) < 1);
  // one filing without product lines: the whole series stays on the filings' total
  const r2 = revenueFromFilings(facts, gap.map(g => ({...g, ix: withLines('a2025q2')[g.acc]})));
  assert.equal(parseCompanyFacts(withFilingRevenue(facts, r2, 'USD')).data.revenue.FY2025.v, 240e6);
});

test('no gap, nothing read', () => {
  const full = {'us-gaap': {...facts['us-gaap'], RevenueFromContractWithCustomerExcludingAssessedTax: {units: {USD: [...std, Q(2026, 3, 50e6, 'a2026q3')]}}}};
  assert.deepEqual(revenueGap(full, recent), []);
});

test('mineral rights fill PP&E where a company tags no PP&E (NRP), and never replace a PP&E line', () => {
  const bal = (val, acc, y) => ({end: `${y}-12-31`, val, form: '10-K', fy: y, fp: 'FY', filed: `${y + 1}-02-20`, accn: acc});
  const min = [2024, 2025].map(y => bal(380e6 - (y - 2024) * 13e6, 'k' + y, y));
  const base = {...facts['us-gaap'], MineralPropertiesNet: {units: {USD: min}}};
  const only = parseCompanyFacts({facts: {'us-gaap': base}});
  assert.equal(only.data.ppe?.FY2025?.v, 367e6);
  const both = parseCompanyFacts({facts: {'us-gaap': {...base, PropertyPlantAndEquipmentNet: {units: {USD: [bal(900e6, 'k2025', 2025)]}}}}});
  assert.equal(both.data.ppe?.FY2025?.v, 900e6);
});

test("a quarter under a lower tag than its year to date's is the difference on the line's own tag (Cronos D&A)", () => {
  const f = (start, end, val, fp) => ({start, end, val, form: '10-Q', fy: 2025, fp, filed: '2025-11-06', accn: 'q' + fp});
  const dda = [f('2025-01-01', '2025-03-31', 2.84e6, 'Q1'), f('2025-01-01', '2025-06-30', 7.04e6, 'Q2'), f('2025-01-01', '2025-09-30', 10.57e6, 'Q3')];
  const part = [f('2025-04-01', '2025-06-30', 0.87e6, 'Q2'), f('2025-07-01', '2025-09-30', 0.35e6, 'Q3')];
  const p = parseCompanyFacts({facts: {'us-gaap': {...facts['us-gaap'], DepreciationDepletionAndAmortization: {units: {USD: dda}}, DepreciationAndAmortization: {units: {USD: part}}}}});
  assert.deepEqual(['Q1-2025', 'Q2-2025', 'Q3-2025'].map(k => Math.round(p.data.da?.[k]?.v / 1e4) / 100), [2.84, 4.2, 3.53]);
});
