// Capital allocation: shares of normalized earnings, net organic reinvestment, one-offs, uses beyond earnings,
// financials and the all-years column
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {allocation, capitalAllocation, oneOffItems} from '../public/js/capalloc.js';

const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} vs ${b}`);
const getter = o => n => o[n] ?? null;

test('uses add up to normalized earnings, with organic reinvestment net of D&A and working capital', () => {
  // cfo 130 = NI 100 + D&A 20 + SBC 5 + 5 released from working capital
  const a = allocation(getter({netIncome: 100, cfo: 130, da: 20, sbc: 5, capex: 30, acquisitions: 10, debtIssued: 0, debtRepaid: 15, dividends: 20, buybacks: 5}));
  close(a.wcOther, -5); close(a.organic, 30 - 20 - 5);
  close(a.pct.organic, 0.05); close(a.pct.inorganic, 0.10); close(a.pct.debt, 0.15); close(a.pct.dividends, 0.20); close(a.pct.buybacks, 0.05); close(a.pct.kept, 0.45);
  close(a.total, 1); assert.equal(a.funded, null);
  // Ties: earnings − organic = cfo − capex − stock pay
  close(a.earnings - a.organic, 130 - 30 - 5);
});

test('one-offs come out of earnings, and non-cash ones out of the working capital residual', () => {
  // A 40 impairment (non-cash) at a 25% tax rate: reported NI 70, normalized 100
  const a = allocation(getter({netIncome: 70, oneOffAfterTax: -30, oneOffNonCash: 40, cfo: 130, da: 20, sbc: 0, capex: 20}));
  close(a.earnings, 100); close(a.wcOther, 0); close(a.organic, 0);
});

test('negative organic reinvestment is drawn below zero and adds to what is kept', () => {
  const a = allocation(getter({netIncome: 100, cfo: 150, da: 50, sbc: 0, capex: 10, dividends: 60}));
  close(a.organic, -40); close(a.pct.organic, -0.4); close(a.below, -0.4); close(a.kept, 80); close(a.total, 1.4);
});

test('uses beyond earnings are funded by new debt, then stock, then cash', () => {
  const a = allocation(getter({netIncome: 100, cfo: 100, da: 0, sbc: 0, capex: 60, acquisitions: 120, debtIssued: 50, debtRepaid: 10, stockIssued: 5, dividends: 10, buybacks: 0}));
  close(a.pct.debt, 0); close(a.spent, 190); close(a.over, 90); close(a.total, 1.9); close(a.pct.kept, 0);
  close(a.funded.debt, 40); close(a.funded.stock, 5); close(a.funded.other, 45); close(a.netBorrow, 40);
});

test('negative earnings give no shares', () => {
  const a = allocation(getter({netIncome: -20, cfo: 5, capex: 10}));
  assert.equal(a.pct, null); assert.equal(a.total, null);
});

test('financials use normalized net income and ignore capex and debt', () => {
  const a = allocation(getter({netIncome: 200, oneOffAfterTax: 20, cfo: 900, capex: 50, debtRepaid: 500, dividends: 54, buybacks: 36}), {financial: true});
  close(a.earnings, 180); close(a.pct.dividends, 0.3); close(a.pct.buybacks, 0.2); close(a.pct.kept, 0.5); close(a.pct.organic, 0); close(a.pct.debt, 0);
});

test('debt paydown falls back to the change in the debt balance', () => {
  const a = allocation(getter({netIncome: 100, cfo: 100, capex: 10, debtChange: -25}));
  close(a.pct.debt, 0.25); assert.equal(a.debtFromBalance, true);
  const b = allocation(getter({netIncome: 100, cfo: 100, debtRepaid: 5, debtChange: -25}));
  close(b.pct.debt, 0.05); assert.equal(b.debtFromBalance, false);
});

const cell = v => ({v});
const row = (concept, label, vals, extra = {}) => ({key: concept + label, concept, label, member: null, abstract: false, total: false, kind: 'm', vals, ...extra});
const stmt = rows => ({rows, vals: Object.fromEntries(rows.map(r => [r.key, r.vals || {}]))});

test('one-off items read from the cash flow add-backs and the income statement face', () => {
  const cf = stmt([
    row('us-gaap:NetIncomeLoss', 'Net income', {FY24: 70, FY25: 120}),
    row('us-gaap:DepreciationAndAmortization', 'Depreciation and amortization', {FY24: 20, FY25: 20}),
    row('us-gaap:GoodwillImpairmentLoss', 'Goodwill impairment', {FY24: 40}),
    row('us-gaap:GainLossOnDispositionOfAssets', 'Gain on sale of business', {FY25: -30}),
    row('us-gaap:GainLossOnSalesOfConsumerLoans', 'Gain on loan sales', {FY25: -500}),
    row('us-gaap:IncreaseDecreaseInAccruedLiabilities', 'Accrued litigation', {FY25: 9}),
    row('us-gaap:NetCashProvidedByUsedInOperatingActivities', 'Net cash from operations', {FY24: 130, FY25: 110}, {total: true}),
  ]);
  const is = stmt([row('us-gaap:RestructuringCharges', 'Restructuring costs', {FY25: 8}), row('us-gaap:IncomeTaxExpenseBenefit', 'Income tax expense', {FY25: 10})]);
  const oo = oneOffItems({cf, is});
  assert.deepEqual([...oo.covered].sort(), ['FY24', 'FY25']);
  assert.deepEqual(oo.by.FY24, [{label: 'Goodwill impairment', pre: -40, nc: 40, tax: false}]);
  assert.deepEqual(oo.by.FY25.map(x => [x.label, x.pre, x.nc]), [['Gain on sale of business', 30, -30], ['Restructuring costs', -8, 0]]);
  assert.equal(oo.da.FY25, 20); assert.equal(oo.taxLine, true);
  // A bank keeps loan and investment gains; only deal-type items come out
  // The income statement's whole charge replaces the cash flow statement's non-cash part of the same line
  const cf2 = stmt([cf.rows[0], row('x:Imp', 'Impairments, store closing and other costs', {FY25: 11})]);
  const is2 = stmt([row('x:ImpIS', 'Impairments, store closing, and other costs', {FY25: 15})]);
  assert.deepEqual(oneOffItems({cf: cf2, is: is2}).by.FY25.map(x => [x.pre, x.nc]), [[-15, 11]]);
  // Starting from continuing operations: discontinued operations are the build-up to net income
  const cf3 = stmt([row('us-gaap:IncomeLossFromContinuingOperations', 'Income from continuing operations', {FY25: 90}),
    row('us-gaap:IncomeLossFromDiscontinuedOperationsNetOfTax', 'Income from discontinued operations, net of tax', {FY25: 10}),
    row('us-gaap:NetIncomeLoss', 'Net income', {FY25: 100}, {total: true}), row('x:G', 'Gain on sale of discontinued operations', {FY25: -6})]);
  assert.deepEqual(oneOffItems({cf: cf3}).by.FY25.map(x => [x.pre, x.nc, x.tax]), [[10, 0, false]]);
  const fin = oneOffItems({cf, is}, {financial: true});
  assert.deepEqual(fin.by.FY25.map(x => x.label), ['Gain on sale of business']);
});

test('the all-years column nets borrowing, sums one-offs and leaves the LTM out', () => {
  const m = {annual: [{key: 'FY24', label: 'FY24'}, {key: 'FY25', label: 'FY25'}], ltm: {key: 'LTM', label: 'LTM 3Q26', isLTM: true, qs: []},
    lines: {netIncome: {FY24: cell(100), FY25: cell(100), LTM: cell(110)}, cfo: {FY24: cell(100), FY25: cell(100), LTM: cell(110)},
      capex: {FY24: cell(20), FY25: cell(20), LTM: cell(20)}, pretax: {FY24: cell(125), FY25: cell(125)}, tax: {FY24: cell(25), FY25: cell(25)},
      debtIssued: {FY24: cell(50), FY25: cell(0)}, debtRepaid: {FY24: cell(0), FY25: cell(80)}, dividends: {FY24: cell(10), FY25: cell(10), LTM: cell(10)}}};
  const cf = stmt([row('us-gaap:NetIncomeLoss', 'Net income', {FY24: 100, FY25: 100}), row('us-gaap:AssetImpairmentCharges', 'Asset impairment', {FY25: 40})]);
  const ca = capitalAllocation(m, {asRep: {cf}});
  assert.deepEqual(ca.cols.map(c => c.key), ['FY24', 'FY25', 'LTM', 'ALL']);
  close(ca.taxRate, 0.2);
  const fy25 = ca.cols[1].a; close(fy25.oneOff, -32); close(fy25.earnings, 132); close(fy25.wcOther, 40);
  assert.equal(ca.cols[2].a.checked, false);
  const all = ca.cols.at(-1).a;
  close(all.earnings, 232); close(all.debt, 30); close(all.organic, 40 + 40);
  assert.equal(ca.cols.at(-1).label, '2 yr');
});

test('a BDC takes realized and unrealized gains and losses out, leaving net investment income, with no tax', () => {
  const cf = stmt([row('us-gaap:NetIncomeLoss', 'Net increase in net assets from operations', {FY24: 100, FY25: 80}),
    row('x:U', 'Net change in unrealized (appreciation) depreciation on investments', {FY24: 0, FY25: 30}),
    row('x:R', 'Net realized (gains) losses on investments', {FY24: 0, FY25: -10}),
    row('x:F', 'Increase in incentive fees payable', {FY25: 2})]);
  assert.deepEqual(oneOffItems({cf}, {financial: true}).by.FY25 || [], []);
  const oo = oneOffItems({cf}, {financial: true, bdc: true});
  assert.deepEqual(oo.by.FY25.map(x => [x.label.split(' ')[1], x.pre]), [['change', -30], ['realized', 10]]);
  const m = {annual: [{key: 'FY24', label: 'FY24'}, {key: 'FY25', label: 'FY25'}], ltm: null,
    lines: {netIncome: {FY24: cell(100), FY25: cell(80)}, pretax: {FY24: cell(100), FY25: cell(80)}, tax: {FY24: cell(5), FY25: cell(5)},
      dividends: {FY24: cell(90), FY25: cell(90)}}};
  const ca = capitalAllocation(m, {financial: true, bdc: true, asRep: {cf}});
  close(ca.taxRate, 0); close(ca.cols[1].a.earnings, 100); close(ca.cols[1].a.pct.dividends, 0.9);
});
