import test from 'node:test';
import assert from 'node:assert/strict';
import {statementTables, prospectusFacts, withProspectus, prospectusDocs, normLabel, rowValues} from '../public/js/prospectus.js';
import {parseCompanyFacts} from '../public/js/sec.js';

// A cut-down prospectus in the shape of LFTO's 424B4: an MD&A summary (ignored), the auditor's report, the audited
// statements (two years) and the unaudited interim ones, with "$" and ")" in cells of their own.
const td = v => `<td>${v}</td>`;
const row = (label, ...vs) => `<tr>${td(label)}${vs.map(v => td('$') + td(String(v).startsWith('(') ? String(v) : v) + (String(v).startsWith('(') ? td(')') : '')).join('')}</tr>`;
const neg = n => `(${n}`;
const html = `
<p>The following table sets forth our consolidated statements of operations (in thousands)</p>
<table><tr>${td('')}${td('2025')}${td('2024')}</tr>${row('Revenue', '685,744', '519,250')}</table>
<p>Report of Independent Registered Public Accounting Firm</p>
<p>F- 2 Table of Contents CONSOLIDATED B ALANCE SHEETS As of December 31, 2025 and 2024 (In thousands of dollars, except share and per share data)</p>
<table><tr>${td('As of December 31,')}</tr><tr>${td('')}${td('2025')}${td('')}${td('2024')}</tr><tr>${td('ASSETS')}</tr>
${row('Cash and cash equivalents', '133,306', '98,299')}${row('Total assets', '1,901,329', '1,778,511')}
<tr>${td("Stockholders' deficit:")}</tr>${row("Total stockholders' deficit", neg('951,488'), neg('185,197'))}</table>
<p>F- 3 Table of Contents CONSOLIDATED S TATEMENTS OF OPERATIONS For the years ended December 31, 2025 and 2024 (In thousands of dollars, except share and per share data)</p>
<table><tr>${td('Year Ended December 31,')}</tr><tr>${td('2025')}${td('2024')}</tr>
${row('Revenue', '685,744', '519,250')}${row('Income from operations', '166,805', '92,903')}${row('Interest expense, net', neg('127,039'), neg('97,898'))}
${row('Net loss', neg('23,145'), neg('48,233'))}<tr>${td('Net loss per share:')}</tr>${row('Basic', neg('0.17'), neg('0.33'))}
<tr>${td('Weighted average common shares outstanding:')}</tr>${row('Basic', '134,100,000', '145,100,000')}</table>
<p>within the consolidated statements of operations (in thousands):</p>
<table><tr>${td('2025')}${td('2024')}</tr>${row('Interest expense', '143,725', '130,016')}</table>
<p>Parent Only Condensed Statements of Operations For the years ended December 31, 2025 and 2024 (In thousands of dollars)</p>
<table><tr>${td('2025')}${td('2024')}</tr>${row('Net loss', neg('23,145'), neg('48,233'))}</table>
<p>F- 36 Liftoff Mobile, Inc. Condensed Consolidated Statements of Operations For the three and nine months ended September 30, 2026 and 2025 (In thousands, except share and per share data) (Unaudited)</p>
<table><tr>${td('Three Months Ended September 30,')}${td('Nine Months Ended September 30,')}</tr><tr>${td('2026')}${td('2025')}${td('2026')}${td('2025')}</tr>
${row('Revenue', '237,521', '179,532', '662,668', '491,585')}${row('Income from operations', '103,761', '47,753', '267,109', '92,798')}
${row('Interest expense, net', neg('24,965'), neg('31,508'), neg('93,279'), neg('91,150'))}${row('Net income (loss)', '86,711', neg('5,730'), '131,811', neg('25,645'))}
<tr>${td('Net income (loss) per share:')}</tr>${row('Basic', '0.51', neg('0.05'), '0.84', neg('0.19'))}
<tr>${td('Weighted average common shares outstanding:')}</tr>${row('Basic', '169,344,153', '122,867,399', '143,338,981', '137,823,560')}</table>`;

const E = (start, end, val, extra = {}) => ({...(start ? {start} : {}), end, val, form: '10-Q', filed: '2026-11-13', accn: 'q3', fy: 2026, fp: 'Q3', ...extra});
const facts = {'us-gaap': {
  RevenueFromContractWithCustomerExcludingAssessedTax: {units: {USD: [E('2026-07-01', '2026-09-30', 237521e3), E('2025-07-01', '2025-09-30', 179532e3), E('2026-01-01', '2026-09-30', 662668e3), E('2025-01-01', '2025-09-30', 491585e3)]}},
  OperatingIncomeLoss: {units: {USD: [E('2026-01-01', '2026-09-30', 267109e3), E('2025-01-01', '2025-09-30', 92798e3)]}},
  InterestIncomeExpenseNonoperatingNet: {units: {USD: [E('2026-01-01', '2026-09-30', -93279e3), E('2025-01-01', '2025-09-30', -91150e3)]}},
  NetIncomeLoss: {units: {USD: [E('2026-01-01', '2026-09-30', 131811e3), E('2025-01-01', '2025-09-30', -25645e3), E('2026-07-01', '2026-09-30', 86711e3)]}},
  EarningsPerShareBasic: {units: {'USD/shares': [E('2026-01-01', '2026-09-30', 0.84), E('2025-01-01', '2025-09-30', -0.19)]}},
  WeightedAverageNumberOfSharesOutstandingBasic: {units: {shares: [E('2026-01-01', '2026-09-30', 143338981), E('2025-01-01', '2025-09-30', 137823560)]}},
  CashAndCashEquivalentsAtCarryingValue: {units: {USD: [E(null, '2025-12-31', 133306e3), E(null, '2026-09-30', 385651e3)]}},
  Assets: {units: {USD: [E(null, '2025-12-31', 1901329e3), E(null, '2026-09-30', 2146937e3)]}},
  StockholdersEquity: {units: {USD: [E(null, '2025-12-31', -951488e3), E(null, '2026-09-30', 100025e3)]}},
}};

test('rows: split "$" and ")" cells join back up, dashes are zero', () => {
  assert.deepEqual(rowValues(['Net loss', '$', '(23,145', ')', '$', '(48,233', ')']), {label: 'Net loss', vals: [-23145, -48233]});
  assert.deepEqual(rowValues(['Other', '—', '12.5']).vals, [0, 12.5]);
  assert.equal(normLabel('Net income (loss)'), normLabel('Net loss'));
  assert.equal(normLabel('Total costs and operation expenses'), normLabel('Total costs and operating expenses'));
});

test('statements: only the F-pages, each column with its period, the heading kept per row', () => {
  const t = statementTables(html);
  assert.deepEqual(t.map(x => [x.kind, x.annual]), [['bs', true], ['is', true], ['is', false]]);
  assert.deepEqual(t[0].columns, [{end: '2025-12-31'}, {end: '2024-12-31'}]);
  assert.deepEqual(t[1].columns, [{start: '2025-01-01', end: '2025-12-31'}, {start: '2024-01-01', end: '2024-12-31'}]);
  assert.deepEqual(t[2].columns.map(c => c.start), ['2026-07-01', '2025-07-01', '2026-01-01', '2025-01-01']);
  assert.equal(t[1].scale, 1000);
  assert.deepEqual(t[1].rows.filter(r => r.label === 'Basic').map(r => r.sect), ['Net loss per share', 'Weighted average common shares outstanding']);
});

test('facts: each audited row under the tag the 10-Qs use for it, signs and scales as tagged', () => {
  const r = prospectusFacts(html, facts, {filed: '2026-12-03', accn: 'b4'});
  const v = (tag, unit, end, start) => r.facts[tag]?.units[unit]?.find(e => e.end === end && (e.start || null) === (start || null))?.val;
  assert.equal(v('RevenueFromContractWithCustomerExcludingAssessedTax', 'USD', '2024-12-31', '2024-01-01'), 519250e3);
  assert.equal(v('InterestIncomeExpenseNonoperatingNet', 'USD', '2025-12-31', '2025-01-01'), -127039e3);
  assert.equal(v('NetIncomeLoss', 'USD', '2025-12-31', '2025-01-01'), -23145e3);
  assert.equal(v('EarningsPerShareBasic', 'USD/shares', '2024-12-31', '2024-01-01'), -0.33);
  assert.equal(v('WeightedAverageNumberOfSharesOutstandingBasic', 'shares', '2025-12-31', '2025-01-01'), 134.1e6);
  assert.equal(v('Assets', 'USD', '2024-12-31'), 1778511e3);
  assert.equal(v('StockholdersEquity', 'USD', '2024-12-31'), -185197e3);
  assert.equal(v('Assets', 'USD', '2025-12-31'), undefined, 'a period the 10-Qs already tag is left alone');
  assert.equal(r.facts.InterestExpenseNonoperating, undefined, 'note tables are not statements');
  assert.ok(Object.values(r.facts).flatMap(o => Object.values(o.units).flat()).every(e => e.form === 'PROSPECTUS' && e.accn === 'b4'));
});

test('parser: a filer with no 10-K gets its audited years from the prospectus, quarters from the 10-Qs', () => {
  assert.equal(parseCompanyFacts(facts).ok, false);
  const st = parseCompanyFacts(withProspectus(facts, prospectusFacts(html, facts, {filed: '2026-12-03', accn: 'b4'}).facts));
  assert.equal(st.ok, true);
  assert.deepEqual(st.annual.map(a => a.key), ['FY2024', 'FY2025']);
  assert.equal(st.data.revenue.FY2025.v, 685744e3);
  assert.equal(st.data.opIncome.FY2024.v, 92903e3);
  assert.equal(st.data.revenue[st.quarters.find(q => q.end === '2026-09-30').key].v, 237521e3);
});

test('which prospectus: the two latest 424B4s, else the latest S-1, and none once there is a 10-K', () => {
  const recent = {form: ['424B4', 'S-1', '10-Q', '424B4', 'S-1/A', '424B4'], accessionNumber: ['a', 'b', 'c', 'd', 'e', 'f'], primaryDocument: ['x.htm', 'y.htm', 'q.htm', 'z.htm', 'w.htm', 'old.htm'],
    filingDate: ['2026-12-03', '2026-11-30', '2026-11-13', '2026-06-04', '2026-05-29', '2025-01-01']};
  assert.deepEqual(prospectusDocs(recent).map(d => d.acc), ['a', 'd']);
  assert.deepEqual(prospectusDocs({...recent, form: ['S-1/A', 'S-1', '10-Q', 'FWP', 'S-1/A', 'FWP']}).map(d => d.acc), ['a']);
  assert.deepEqual(prospectusDocs({...recent, form: [...recent.form.slice(0, 5), '10-K']}), []);
});
