import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {parseR, buildAsReported, pickStatements, laterQuarters, reconcile} from '../public/js/asreported.js';

const fx = n => readFileSync(new URL('./fixtures/' + n, import.meta.url), 'utf8');

test('parseR reads columns, scale and every row of a statement page', () => {
  const r = parseR(fx('nrp-r4.htm'));
  assert.deepEqual(r.cols.map(c => [c.end, c.months]), [['2026-09-30', 3], ['2025-09-30', 3], ['2026-09-30', 9], ['2025-09-30', 9]]);
  const tot = r.rows.find(x => x.label === 'Total revenues and other income');
  assert.equal(tot.vals[0], 44820000); assert.equal(tot.total, true);
  const eps = r.rows.find(x => /Diluted/.test(x.label));
  assert.equal(eps.kind, 'ps'); assert.equal(eps.vals[0], 1.95);
});

test('breakdown rows sit under the header they split; empty headers drop', () => {
  const st = {is: parseR(fx('nrp-r4.htm')), bs: parseR(fx('nrp-r2.htm'))};
  const periods = {annual: [{key: 'FY2025', end: '2025-12-31'}], quarters: [{key: 'Q3-2026', fy: 2026, q: 3, end: '2026-09-30'}, {key: 'Q3-2025', fy: 2025, q: 3, end: '2025-09-30'}]};
  const a = buildAsReported([{form: '10-Q', st}], periods);
  const labels = a.is.rows.map(r => r.label);
  assert.equal(labels[0], 'Revenues and other income');
  assert.match(labels[1], /Royalty and Other Mineral Rights/);
  assert.equal(a.is.vals[a.is.rows[1].key]['Q3-2026'], 46989000);
  assert.ok(!a.bs.rows.some(r => /Commitments/.test(r.label)));
  const ta = a.bs.rows.find(r => r.label === 'Total assets');
  assert.equal(a.bs.vals[ta.key].FY2025, 748365000);
});

const page = (cols, rows) => ({title: 'S', cols, rows: rows.map(([label, concept, vals, o = {}]) => ({cls: 're', label, concept, member: null, abstract: false, total: false, kind: 'm', vals, ...o})), scale: {}});

test('quarters given only year to date are worked out; an older line keeps its place', () => {
  const periods = {annual: [{key: 'FY2025', end: '2025-12-31'}], quarters: [1, 2, 3, 4].map(q => ({key: `Q${q}-2025`, fy: 2025, q, end: ['2025-03-31', '2025-06-30', '2025-09-30', '2025-12-31'][q - 1]}))};
  const k = {form: '10-K', st: {cf: page([{end: '2025-12-31', months: 12}], [['CFO', 'us-gaap:CFO', [100]], ['Capex', 'us-gaap:Capex', [-40]]])}};
  const q3 = {form: '10-Q', st: {cf: page([{end: '2025-09-30', months: 9}], [['CFO', 'us-gaap:CFO', [70]], ['Old line', 'us-gaap:Old', [5]], ['Capex', 'us-gaap:Capex', [-30]]])}};
  const q2 = {form: '10-Q', st: {cf: page([{end: '2025-06-30', months: 6}], [['CFO', 'us-gaap:CFO', [40]], ['Old line', 'us-gaap:Old', [2]], ['Capex', 'us-gaap:Capex', [-18]]])}};
  const q1 = {form: '10-Q', st: {cf: page([{end: '2025-03-31', months: 3}], [['CFO', 'us-gaap:CFO', [15]], ['Capex', 'us-gaap:Capex', [-8]]])}};
  const a = buildAsReported([k, q3, q2, q1], periods);
  assert.deepEqual(a.cf.rows.map(r => r.label), ['CFO', 'Old line', 'Capex']);
  const cfo = a.cf.vals['us-gaap:CFO'];
  assert.deepEqual([cfo['Q1-2025'], cfo['Q2-2025'], cfo['Q3-2025'], cfo['Q4-2025'], cfo.FY2025], [15, 25, 30, 30, 100]);
  assert.equal(a.cf.vals['us-gaap:Old']['Q3-2025'], 3);
  assert.ok(a.cf.derived['us-gaap:CFO']['Q4-2025']); assert.ok(!a.cf.derived['us-gaap:CFO']['Q1-2025']);
});

test('a later report that mislabels its cash flow columns does not overwrite the quarters', () => {
  const periods = {annual: [], quarters: [1, 2, 3].map(q => ({key: `Q${q}-2026`, fy: 2026, q, end: ['2026-03-31', '2026-06-30', '2026-09-30'][q - 1]}))};
  // the third-quarter report labels its nine-month total as three months, and tags a stray three-month column at March
  const q3 = {form: '10-Q', period: '2026-09-30', st: {cf: page([{end: '2026-09-30', months: 3}, {end: '2026-03-31', months: 3}, {end: '2026-09-30', months: 9}], [['CFO', 'us-gaap:CFO', [-20.1, -20.1, -20.094]]])}};
  const q2 = {form: '10-Q', period: '2026-06-30', st: {cf: page([{end: '2026-06-30', months: 6}], [['CFO', 'us-gaap:CFO', [-14.982]]])}};
  const q1 = {form: '10-Q', period: '2026-03-31', st: {cf: page([{end: '2026-03-31', months: 3}], [['CFO', 'us-gaap:CFO', [-7.967]]])}};
  const cfo = buildAsReported([q3, q2, q1], periods).cf.vals['us-gaap:CFO'];
  assert.deepEqual([cfo['Q2-2026'], cfo['Q3-2026']], [-7.015, -5.112]);
});

test('a blank is nil only in a column that shows most of the statement (Cronos)', () => {
  const periods = {annual: [], quarters: [1, 2].map(q => ({key: `Q${q}-2023`, fy: 2023, q, end: ['2023-03-31', '2023-06-30'][q - 1]}))};
  // a second-quarter report with a column of its own for the first quarter's net loss and opening cash, blank elsewhere
  const rows = [['Net loss', 'us-gaap:NetIncomeLoss', [-19, -30]], ['Depreciation', 'us-gaap:DA', [null, 9]], ['CFO', 'us-gaap:CFO', [null, -59]],
    ['Capex', 'us-gaap:Capex', [null, -4]], ['Buybacks', 'us-gaap:Buy', [null, -2]], ['Leases', 'us-gaap:Lease', [null, -1]], ['Other', 'us-gaap:Oth', [null, 3]],
    ['Cash at beginning', 'us-gaap:CashBeg', [764, 764]]];
  const q2 = {form: '10-Q', period: '2023-06-30', st: {cf: page([{end: '2023-03-31', months: 3}, {end: '2023-06-30', months: 6}], rows)}};
  const cf = buildAsReported([q2], periods).cf;
  assert.equal(cf.vals['us-gaap:CFO']?.['Q1-2023'], undefined);
  assert.equal(cf.vals['us-gaap:CFO']?.['Q2-2023'], undefined);   // no first quarter, so no second quarter from the half year
  assert.equal(cf.vals['us-gaap:NetIncomeLoss']['Q1-2023'], -19);
});

test('quarters the data feed lags on are filled from the filings, sign included', () => {
  const stm = {ok: true, fyEndMonth: 12, annual: [{key: 'FY2025', fy: 2025, start: '2025-01-01', end: '2025-12-31'}],
    quarters: [{key: 'Q4-2025', fy: 2025, q: 4, end: '2025-12-31'}, {key: 'Q1-2026', fy: 2026, q: 1, end: '2026-03-31', yStart: '2026-01-01', prevEnd: null, first: true}],
    data: {revenue: {'Q4-2025': {v: 117}, 'Q1-2026': {v: 277}, FY2025: {v: 484}}, cogs: {'Q4-2025': {v: 68}, 'Q1-2026': {v: 230}}}};
  const later = laterQuarters(stm, [{form: '10-Q', period: '2026-09-30'}, {form: '10-Q', period: '2026-06-30'}, {form: '10-Q', period: '2026-03-31'}]);
  assert.deepEqual(later.map(q => [q.key, q.prevEnd, q.yStart]), [['Q2-2026', '2026-03-31', '2026-01-01'], ['Q3-2026', '2026-06-30', '2026-01-01']]);
  const asRep = {laterQuarters: later, is: {rows: [{key: 'r', concept: 'us-gaap:Revenues', label: 'Sales'}, {key: 'c', concept: 'us-gaap:CostOfRevenue', label: 'Cost of sales'}],
    vals: {r: {'Q4-2025': 117, 'Q1-2026': 277, 'Q2-2026': 300, 'Q3-2026': 320}, c: {'Q4-2025': -68, 'Q1-2026': -230, 'Q2-2026': -240}}, derived: {}}};
  const out = reconcile(stm, asRep).stm;
  assert.deepEqual(out.quarters.map(q => q.key), ['Q4-2025', 'Q1-2026', 'Q2-2026', 'Q3-2026']);
  assert.equal(out.data.revenue['Q3-2026'].v, 320); assert.equal(out.data.cogs['Q2-2026'].v, 240);
  assert.equal(out.lastPeriodEnd, '2026-09-30');
});

test('a line whose tag changes between reports keeps its quarters', () => {
  const periods = {annual: [], quarters: [1, 2, 3].map(q => ({key: `Q${q}-2026`, fy: 2026, q, end: ['2026-03-31', '2026-06-30', '2026-09-30'][q - 1]}))};
  const q3 = {form: '10-Q', period: '2026-09-30', st: {cf: page([{end: '2026-09-30', months: 9}], [['Dividends paid', 'us-gaap:PaymentsOfDividends', [-160]], ['Other', 'us-gaap:OtherX', [3]]])}};
  const q2 = {form: '10-Q', period: '2026-06-30', st: {cf: page([{end: '2026-06-30', months: 6}], [['Dividends paid', 'us-gaap:PaymentsOfDividends', [-100]], ['Other', 'us-gaap:OtherY', [1]]])}};
  const q1 = {form: '10-Q', period: '2026-03-31', st: {cf: page([{end: '2026-03-31', months: 3}], [['Dividends paid', 'us-gaap:PaymentsOfDividendsCommonStock', [-45]], ['Other', 'us-gaap:OtherX', [1]], ['Other', 'us-gaap:OtherY', [2]]])}};
  const a = buildAsReported([q3, q2, q1], periods).cf;
  assert.equal(a.vals['us-gaap:PaymentsOfDividends']['Q2-2026'], -55);
  assert.equal(a.vals['us-gaap:PaymentsOfDividends']['Q3-2026'], -60);
  assert.equal(a.vals['us-gaap:OtherX']['Q2-2026'], undefined);   // two lines side by side keep apart
});

test('a tag switch whose new report restates the year before under the new tag still counts', () => {
  const ends = {'Q1-2026': '2026-03-31', 'Q2-2026': '2026-06-30', 'Q2-2025': '2025-06-30'};
  const periods = {annual: [], quarters: Object.entries(ends).map(([key, end]) => ({key, fy: +key.slice(3), q: +key[1], end}))};
  const q2 = {form: '10-Q', period: '2026-06-30', st: {cf: page([{end: '2026-06-30', months: 6}, {end: '2025-06-30', months: 6}], [['Dividends paid', 'us-gaap:PaymentsOfDividends', [-100, -90]]])}};
  const q1 = {form: '10-Q', period: '2026-03-31', st: {cf: page([{end: '2026-03-31', months: 3}], [['Dividends paid', 'us-gaap:PaymentsOfDividendsCommonStock', [-45]]])}};
  const old = {form: '10-Q', period: '2025-06-30', st: {cf: page([{end: '2025-06-30', months: 6}], [['Dividends paid', 'us-gaap:PaymentsOfDividendsCommonStock', [-90]]])}};
  const a = buildAsReported([q2, q1, old], periods).cf;
  assert.equal(a.vals['us-gaap:PaymentsOfDividends']['Q2-2026'], -55);
});

test('pickStatements finds the three statements and skips parentheticals', () => {
  const rep = (f, s, l) => `<Report instance="x"><HtmlFileName>${f}</HtmlFileName><LongName>${l}</LongName><ShortName>${s}</ShortName><MenuCategory>Statements</MenuCategory></Report>`;
  const xml = rep('R2.htm', 'Consolidated Balance Sheets', '0002 - Statement - Consolidated Balance Sheets') + rep('R3.htm', 'Consolidated Balance Sheets (Parenthetical)', '0003 - Statement - Consolidated Balance Sheets (Parenthetical)')
    + rep('R4.htm', 'Consolidated Statements of Comprehensive Income', '0004 - Statement - x') + rep('R5.htm', 'Consolidated Statements of Partners\' Capital', '0005 - Statement - y') + rep('R6.htm', 'Consolidated Statements of Cash Flows', '0006 - Statement - z');
  const p = pickStatements(xml);
  assert.deepEqual([p.bs.file, p.is.file, p.cf.file], ['R2.htm', 'R4.htm', 'R6.htm']);
});

test('footnote cells and two-column dates (a 10-K with notes) keep each figure under its own date', () => {
  const html = `<table><tr><th class="tl" colspan="2" rowspan="2"><div><strong>Consolidated Statements of Income - USD ($)<br> $ in Thousands</strong></div></th><th class="th" colspan="5">12 Months Ended</th></tr>
<tr><th class="th"><div>Dec. 31, 2025</div></th><th class="th" colspan="2"><div>Dec. 31, 2024</div></th><th class="th" colspan="2"><div>Dec. 31, 2023</div></th></tr>
<tr class="re"><td class="pl"><a onclick="Show.showAR( this, 'defref_us-gaap_ProfitLoss', window );">Net income</a></td><td class="th"><sup></sup></td><td class="nump">$ 136,367</td><td class="nump">$ 183,644</td><td class="fn">[1]</td><td class="nump">$ 278,435</td><td class="fn"></td></tr></table>`;
  const r = parseR(html);
  assert.deepEqual(r.cols.map(c => [c.end, c.months]), [['2025-12-31', 12], ['2024-12-31', 12], ['2023-12-31', 12]]);
  assert.deepEqual(r.rows[0].vals, [136367000, 183644000, 278435000]);
});

test('reconcile: the statement table corrects a mis-dated tagged total and says so', async () => {
  const {reconcile} = await import('../public/js/asreported.js');
  const stm = {annual: [], quarters: [{key: 'Q1-2025', label: '1Q25'}], data: {assets: {'Q1-2025': {v: 748e6}}}};
  const asRep = {bs: {rows: [{key: 'us-gaap:Assets', concept: 'us-gaap:Assets', label: 'Total assets'}], vals: {'us-gaap:Assets': {'Q1-2025': 772e6}}, derived: {}}};
  const {stm: s2, fixes} = reconcile(stm, asRep);
  assert.equal(s2.data.assets['Q1-2025'].v, 772e6); assert.equal(fixes.length, 1); assert.equal(stm.data.assets['Q1-2025'].v, 748e6);
});

test('reconcile: held-to-maturity securities the data feed gives only as one total fill the investment lines (uniQure)', async () => {
  const {reconcile} = await import('../public/js/asreported.js');
  const stm = {annual: [], quarters: [{key: 'Q3-2026', label: '3Q26'}], data: {cash: {'Q3-2026': {v: 98.4e6}}}};
  const C = 'us-gaap:DebtSecuritiesHeldToMaturityAmortizedCostAfterAllowanceForCreditLoss';
  const asRep = {bs: {rows: [{key: C + 'Current', concept: C + 'Current', label: 'Current investment securities'}, {key: C + 'Noncurrent', concept: C + 'Noncurrent', label: 'Non-current investment securities'}],
    vals: {[C + 'Current']: {'Q3-2026': 570.0e6}, [C + 'Noncurrent']: {'Q3-2026': 100.0e6}}, derived: {}}};
  const {stm: s2} = reconcile(stm, asRep);
  assert.equal(s2.data.stInvest['Q3-2026'].v, 570e6); assert.equal(s2.data.ltInvest['Q3-2026'].v, 100e6);
});

test('reconcile: D&A under the company\'s own tag, and capex split by continuing and discontinued operations', async () => {
  const {reconcile} = await import('../public/js/asreported.js');
  const stm = {annual: [{key: 'FY2024', label: 'FY24'}, {key: 'FY2025', label: 'FY25'}], quarters: [],
    data: {da: {FY2024: {v: 3e6}}, capexPPE: {FY2024: {v: 80e6}}}};
  const row = (concept, label, member = null) => ({key: member ? concept + '|' + member : concept, concept, label, member});
  const asRep = {cf: {rows: [
    // Turning Point Brands: "depreciation and other amortization" with intangibles beside it
    row('tpb:DepreciationAndOtherAmortizationExpense', 'Depreciation and other amortization expense'),
    row('us-gaap:AmortizationOfIntangibleAssets', 'Amortization of other intangible assets'),
    // Rayonier 2025: capex only by continuing and discontinued operations
    row('us-gaap:PaymentsToAcquireOtherPropertyPlantAndEquipment', 'Capital expenditures'),
    row('us-gaap:PaymentsToAcquireOtherPropertyPlantAndEquipment', 'Continuing Operations', 'us-gaap:SegmentContinuingOperationsMember'),
    row('us-gaap:PaymentsToAcquireOtherPropertyPlantAndEquipment', 'Discontinued Operations', 'us-gaap:SegmentDiscontinuedOperationsMember')],
  vals: {'tpb:DepreciationAndOtherAmortizationExpense': {FY2024: 4.4e6, FY2025: 6.2e6}, 'us-gaap:AmortizationOfIntangibleAssets': {FY2024: 1.2e6, FY2025: 1.2e6},
    'us-gaap:PaymentsToAcquireOtherPropertyPlantAndEquipment': {FY2024: -79.8e6},
    'us-gaap:PaymentsToAcquireOtherPropertyPlantAndEquipment|us-gaap:SegmentContinuingOperationsMember': {FY2025: -50e6},
    'us-gaap:PaymentsToAcquireOtherPropertyPlantAndEquipment|us-gaap:SegmentDiscontinuedOperationsMember': {FY2025: -7.1e6}}, derived: {}}};
  const {stm: s2} = reconcile(stm, asRep);
  assert.equal(s2.data.da.FY2024.v, 3e6);                    // a standard tag's figure stays
  assert.ok(Math.abs(s2.data.da.FY2025.v - 7.4e6) < 1);      // the company's own row + amortization of intangibles
  assert.equal(s2.data.capexPPE.FY2024.v, 80e6);             // the feed's figure stays
  assert.ok(Math.abs(s2.data.capexPPE.FY2025.v - 57.1e6) < 1);   // the two parts added, not a zero
});

test('reconcile: D&A from continuing operations, and the row the company later split that way', async () => {
  const {reconcile} = await import('../public/js/asreported.js');
  const stm = {annual: [{key: 'FY2022', label: 'FY22'}, {key: 'FY2024', label: 'FY24'}], quarters: [],
    data: {da: {FY2022: {v: 155.7e6}, FY2024: {v: 140.2e6}}}};
  const row = (concept, label) => ({key: concept, concept, label, member: null});
  // Rayonier: its own row excludes depletion from large timberland sales; from 2023 it is split by operations
  const asRep = {cf: {rows: [row('ryn:DepreciationDepletionAndAmortizationExcludingLargeDispositions', 'Depreciation, depletion and amortization'),
    row('ryn:DepreciationDepletionAndAmortizationExcludingLargeDispositionsContinuingOperations', 'Depreciation, depletion and amortization from continuing operations'),
    row('ryn:DepreciationDepletionAndAmortizationExcludingLargeDispositionsDiscontinuedOperations', 'Depreciation, depletion and amortization from discontinued operations')],
  vals: {'ryn:DepreciationDepletionAndAmortizationExcludingLargeDispositions': {FY2022: 147.3e6}, 'ryn:DepreciationDepletionAndAmortizationExcludingLargeDispositionsContinuingOperations': {FY2024: 113.9e6},
    'ryn:DepreciationDepletionAndAmortizationExcludingLargeDispositionsDiscontinuedOperations': {FY2024: 26.4e6}}, derived: {}}};
  const {stm: s2} = reconcile(stm, asRep);
  assert.ok(Math.abs(s2.data.da.FY2022.v - 147.3e6) < 1);
  assert.ok(Math.abs(s2.data.da.FY2024.v - 113.9e6) < 1);
});

test('reconcile: insurance lines shown under one business group, and per-share rows of the traded class', async () => {
  const {reconcile} = await import('../public/js/asreported.js');
  const stm = {annual: [{key: 'FY2025', label: 'FY25'}], quarters: [], data: {}};
  const row = (concept, label, member) => ({key: concept + '|' + member, concept, label, member});
  // Berkshire: premiums, losses and life benefits only under Insurance and Other; EPS only per Class A and Class B
  const asRep = {is: {rows: [row('us-gaap:PremiumsEarnedNet', 'Insurance premiums earned: Insurance and Other', 'ins'),
    row('us-gaap:LiabilityForUnpaidClaimsAndClaimsAdjustmentExpenseIncurredClaims1', 'Insurance losses and loss adjustment expenses: Insurance and Other', 'ins'),
    row('us-gaap:PolicyholderBenefitsAndClaimsIncurredNet', 'Life, annuity and health insurance benefits: Insurance and Other', 'ins'),
    row('us-gaap:EarningsPerShareBasic', 'Net earnings per average equivalent: Equivalent Class A', 'a'),
    row('us-gaap:EarningsPerShareBasic', 'Net earnings per average equivalent: Equivalent Class B', 'b')],
  vals: {'us-gaap:PremiumsEarnedNet|ins': {FY2025: 88902e6}, 'us-gaap:LiabilityForUnpaidClaimsAndClaimsAdjustmentExpenseIncurredClaims1|ins': {FY2025: 57307e6},
    'us-gaap:PolicyholderBenefitsAndClaimsIncurredNet|ins': {FY2025: 4379e6}, 'us-gaap:EarningsPerShareBasic|a': {FY2025: 46563}, 'us-gaap:EarningsPerShareBasic|b': {FY2025: 31.04}}, derived: {}}};
  const {stm: s2} = reconcile(stm, asRep, {cls: 'B'});
  assert.equal(s2.data.premiumsEarned.FY2025.v, 88902e6);
  assert.equal(s2.data.lossesIncurred.FY2025.v, 61686e6);     // losses and life benefits added
  assert.equal(s2.data.epsBasic.FY2025.v, 31.04);             // Class B, not Class A
  assert.equal(reconcile(stm, asRep).stm.data.epsBasic.FY2025.v, 46563);   // no traded class given: Class A, as before
  // one of several segments is never taken for the total
  const seg = {is: {rows: [row('us-gaap:PremiumsEarnedNet', 'Premiums earned: Personal Lines', 'p'), row('us-gaap:PremiumsEarnedNet', 'Premiums earned: Commercial Lines', 'c')],
    vals: {'us-gaap:PremiumsEarnedNet|p': {FY2025: 60e9}, 'us-gaap:PremiumsEarnedNet|c': {FY2025: 10e9}}, derived: {}}};
  assert.equal(reconcile(stm, seg).stm.data.premiumsEarned, undefined);
});

test('a zero in the statement row does not overwrite a figure another row shows (Playboy 2025)', () => {
  const stm = {annual: [{key: 'FY2025', label: 'FY25', end: '2025-12-31'}], quarters: [],
    data: {netIncomeTotal: {FY2025: {v: -12672000}}, netIncome: {FY2025: {v: -12672000}}}};
  const asRep = {is: {rows: [{key: 'us-gaap:ProfitLoss', concept: 'us-gaap:ProfitLoss', label: 'Net income (loss)', member: null, nf: 0},
    {key: 'us-gaap:NetIncomeLoss', concept: 'us-gaap:NetIncomeLoss', label: 'Net loss attributable', member: null, nf: 3}],
  vals: {'us-gaap:ProfitLoss': {FY2025: 0}, 'us-gaap:NetIncomeLoss': {FY2025: -12672000}}}};
  const r = reconcile(stm, asRep);
  assert.equal(r.stm.data.netIncomeTotal.FY2025.v, -12672000);
  assert.equal(r.fixes.filter(f => f.line === 'netIncomeTotal').length, 0);
  // with no other row showing the figure, the statement's figure still wins
  const lone = reconcile(stm, {is: {rows: [asRep.is.rows[0]], vals: {'us-gaap:ProfitLoss': {FY2025: -12000000}}}});
  assert.equal(lone.stm.data.netIncomeTotal.FY2025.v, -12000000);
});
