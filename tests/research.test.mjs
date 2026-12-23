import test from 'node:test';
import assert from 'node:assert/strict';
import {cleanEntry, merge, ntmCurrency} from '../scripts/merge-research.mjs';

test('keeps known fields and drops unknown ones, bad numbers and non-Drive links', () => {
  const e = cleanEntry({name: 'Warby Parker', summary: ' Good  business. ', secret: 'x', position: 500,
    value: {base: 28, bull: 'lots', bear: null, doc: 'Value review', date: '2026-11-23'},
    ntm: {revenue: 1.06e9, eps: NaN, other: 5}, ntmBasis: 'FY2027 base case',
    docs: [{title: 'A', url: 'https://docs.google.com/document/d/abc/edit', date: '2026-11-23'}, {title: 'B', url: 'https://evil.example/x'}],
    events: {'2026-11-06': 'Q3 fine', 'soon': 'x'}});
  assert.equal(e.summary, 'Good business.');
  assert.equal(e.secret, undefined); assert.equal(e.position, undefined);
  assert.deepEqual(e.value, {base: 28, currency: 'USD', doc: 'Value review', date: '2026-11-23'});
  assert.deepEqual(e.ntm, {revenue: 1.06e9});
  assert.equal(e.docs.length, 1);
  assert.deepEqual(Object.keys(e.events), ['2026-11-06']);
});
test('merge upper-cases tickers, skips junk keys and stamps the sync time', () => {
  const r = merge([{wrby: {name: 'Warby'}}, {'<script>': {name: 'x'}, V: {summary: 'Visa'}}]);
  assert.deepEqual(Object.keys(r).sort(), ['V', 'WRBY', '_meta']);
  assert.equal(r._meta.tickers, 2);
});
test('NTM currency comes from the basis text', () => {
  assert.equal(ntmCurrency('Illustrative FY2027E (C$; adjusted EBITDA)', 'USD'), 'CAD');
  assert.equal(ntmCurrency('FY2028 base case; yen', 'JPY'), 'JPY');
  assert.equal(ntmCurrency('FY2027 base case', undefined), 'USD');
});
test('structured fields: bullets, valuation rows, catalysts and a left-to-right KPI table', () => {
  const e = cleanEntry({name: 'X', thesis: ['  A  ', '', 5, 'B'], risks: 'not a list', watch: ['W'],
    valuation: [{label: 'WACC', value: '8.1%'}, {label: 'x'}], catalysts: [{date: '2027-02-25', what: 'Q4 results'}, {date: 'soon', what: 'x'}],
    kpis: {source: 'KPIs.md', periods: ['2026Q1', '2026Q2', '2026Q3'], rows: [{label: 'Units', unit: 'n', values: [1, 2, 3]}, {label: 'Bad', values: [1, 2]}, {label: 'Odd', unit: '<b>', values: ['a', null, 4]}]}});
  assert.deepEqual(e.thesis, ['A', 'B']);
  assert.equal(e.risks, undefined);
  assert.deepEqual(e.valuation, [{label: 'WACC', value: '8.1%'}]);
  assert.deepEqual(e.catalysts, [{date: '2027-02-25', what: 'Q4 results'}]);
  assert.deepEqual(e.kpis.periods, ['2026Q1', '2026Q2', '2026Q3']);
  assert.deepEqual(e.kpis.rows, [{label: 'Units', unit: 'n', values: [1, 2, 3]}, {label: 'Odd', unit: 'n', values: [null, null, 4]}]);
});
test('one-company part files are merged after group files, so they win', async () => {
  const {partOrder} = await import('../scripts/merge-research.mjs');
  assert.deepEqual(['CVNA.json', 'b.json', 'a.json', 'V.json'].sort(partOrder), ['a.json', 'b.json', 'CVNA.json', 'V.json']);
});

test('House Style V2 notes on cash conversion and dilution come through as short text', () => {
  const e = cleanEntry({name: 'X', cashConv: '  CCC 98 days, FCF/NI 57% over 3 years. ', dilution: 'x'.repeat(600)});
  assert.equal(e.cashConv, 'CCC 98 days, FCF/NI 57% over 3 years.');
  assert.ok(e.dilution.length <= 400);
});

test('a KPI margin is worked out in code from the profit and sales rows, not copied as typed', () => {
  const e = cleanEntry({name: 'X', kpis: {source: 'S', periods: ['Q1', 'Q2'], rows: [
    {label: 'Net sales', unit: '$', values: [400, 500]}, {label: 'Operating profit', unit: '$', values: [100, 150]},
    {label: 'Operating margin', unit: '%', values: [0.3, 0.3]}]}});
  const r = e.kpis.rows.find(x => x.label === 'Operating margin');
  assert.deepEqual(r.values, [0.25, 0.3]);
  assert.equal(r.calc, true);
});
