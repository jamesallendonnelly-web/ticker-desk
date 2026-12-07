// The standard the as-reported statements are held to (docs/statements-standard.md)
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {parseR, buildAsReported} from '../public/js/asreported.js';

const fx = n => readFileSync(new URL('./fixtures/' + n, import.meta.url), 'utf8');
const row = ([label, concept, vals, o = {}]) => ({cls: 're', label, concept, member: null, abstract: false, total: false, kind: 'm', vals, ...o});
const page = (cols, rows) => ({title: 'S', cols, rows: rows.map(row), scale: {}});
const Q = (y, q) => ({key: `Q${q}-${y}`, fy: y, q, end: `${y}-${['03-31', '06-30', '09-30', '12-31'][q - 1]}`});

test('a dash on the face is nil, and a lower-case currency word is not read as the money scale', () => {
  const html = fx('nrp-r2.htm');
  const r = parseR(html.replace('$ 51,692', '—'));
  const cash = r.rows.find(x => /^Cash and cash equivalents/.test(x.label));
  assert.equal(cash.vals[0], 0);
  assert.equal(parseR(html).scale.money, 1000);
  // "shares in Thousands" must not scale the dollars (the title's money part says dollars)
  const t = parseR(html.replace('$ in Thousands', '$ in Dollars, shares in Thousands'));
  assert.equal(t.scale.money, 1);
});

test('one row per line: a line retagged between reports (Visa APIC, preferred) is one row under the newest label', () => {
  const periods = {annual: [], quarters: [Q(2025, 4), Q(2026, 1), Q(2026, 2)]};
  const cols = e => [{end: e, months: 0}];
  const f = (e, rows) => ({form: '10-Q', period: e, st: {bs: page(cols(e), rows)}});
  const a = buildAsReported([
    f('2026-06-30', [['Cash', 'us-gaap:Cash', [10]], ['Preferred stock and additional paid-in capital', 'v:PreferredAndApic', [507]], ['Total equity', 'us-gaap:Eq', [600], {total: true}]]),
    f('2026-03-31', [['Cash', 'us-gaap:Cash', [11]], ['Preferred stock and additional paid-in capital', 'us-gaap:PreferredStockValue', [514]], ['Total equity', 'us-gaap:Eq', [610], {total: true}]]),
    f('2025-12-31', [['Cash', 'us-gaap:Cash', [12]], ['Preferred stock, additional paid-in capital', 'us-gaap:PreferredStockValue', [528]], ['Total equity', 'us-gaap:Eq', [620], {total: true}]]),
  ], periods).bs;
  const pref = a.rows.filter(r => /Preferred/.test(r.label));
  assert.equal(pref.length, 1);
  assert.equal(pref[0].label, 'Preferred stock and additional paid-in capital');
  assert.deepEqual(['Q4-2025', 'Q1-2026', 'Q2-2026'].map(p => a.vals[pref[0].key][p]), [528, 514, 507]);
});

test('no holes: a line a report leaves out between reports that show it is nil, but a 10-K line a condensed 10-Q folds away stays not shown', () => {
  const periods = {annual: [{key: 'FY2025', end: '2025-12-31'}], quarters: [Q(2025, 1), Q(2025, 2), Q(2025, 3), Q(2025, 4), Q(2026, 1)]};
  const f = (form, e, rows) => ({form, period: e, st: {bs: page([{end: e, months: 0}], rows)}});
  const a = buildAsReported([
    f('10-Q', '2026-03-31', [['Cash', 'us-gaap:Cash', [5]], ['Current maturities of debt', 'us-gaap:Dc', [40]], ['Other current liabilities', 'us-gaap:Ocl', [9]]]),
    f('10-K', '2025-12-31', [['Cash', 'us-gaap:Cash', [6]], ['Current maturities of debt', 'us-gaap:Dc', [30]], ['Accrued interest', 'us-gaap:Ai', [3]], ['Other current liabilities', 'us-gaap:Ocl', [5]]]),
    f('10-Q', '2025-09-30', [['Cash', 'us-gaap:Cash', [7]], ['Other current liabilities', 'us-gaap:Ocl', [8]]]),
    f('10-Q', '2025-06-30', [['Cash', 'us-gaap:Cash', [8]], ['Current maturities of debt', 'us-gaap:Dc', [20]], ['Other current liabilities', 'us-gaap:Ocl', [8]]]),
    f('10-K', '2024-12-31', [['Cash', 'us-gaap:Cash', [9]], ['Current maturities of debt', 'us-gaap:Dc', [10]], ['Accrued interest', 'us-gaap:Ai', [2]], ['Other current liabilities', 'us-gaap:Ocl', [4]]]),
  ], {annual: [{key: 'FY2024', end: '2024-12-31'}, ...periods.annual], quarters: periods.quarters}).bs;
  assert.equal(a.vals['us-gaap:Dc']['Q3-2025'], 0);              // between 10-Qs that show it: nil
  assert.equal(a.vals['us-gaap:Ai']?.['Q3-2025'], undefined);    // only the 10-Ks break it out: not shown
  assert.equal(a.vals['us-gaap:Ai'].FY2025, 3);
});

test('breakdowns: a single class that repeats its line folds in; a partial "of which" member is left out; a full split sits under its line', () => {
  const periods = {annual: [{key: 'FY2025', end: '2025-12-31'}, {key: 'FY2024', end: '2024-12-31'}], quarters: []};
  const cols = [{end: '2025-12-31', months: 12}, {end: '2024-12-31', months: 12}];
  // a statement page lists each breakdown after a header row (cls "rh") naming the axis and member
  const rh = (axis, member, label) => ['', axis, [null, null], {cls: 'rh', member, label, abstract: true}];
  const k = {form: '10-K', period: '2025-12-31', st: {is: page(cols, [
    ['Revenue', 'us-gaap:Rev', [100, 90]], ['Net income', 'us-gaap:Ni', [20, 18]],
    ['Diluted EPS', 'us-gaap:EarningsPerShareDiluted', [2.1, 1.9], {kind: 'ps'}],
    rh('srt:Geo', 'x:US', 'US'), ['Revenue', 'us-gaap:Rev', [60, 50]],
    rh('srt:Geo', 'x:Intl', 'International'), ['Revenue', 'us-gaap:Rev', [40, 40]],
    rh('srt:Cons', 'x:Vie', 'Consolidated VIEs'), ['Net income', 'us-gaap:Ni', [5, 4]],
    rh('us-gaap:StatementClassOfStockAxis', 'us-gaap:CommonClassAMember', 'Class A'), ['Diluted EPS', 'us-gaap:EarningsPerShareDiluted', [2.1, 1.9], {kind: 'ps'}],
  ])}};
  const a = buildAsReported([k], periods).is;
  const labels = a.rows.map(r => r.label);
  assert.deepEqual(labels.slice(0, 3), ['Revenue', 'US', 'International']);
  assert.ok(a.rows.find(r => r.sub && r.label === 'US'));
  assert.equal(labels.indexOf('US'), labels.indexOf('Revenue') + 1);
  assert.equal(a.rows.filter(r => /Net income/.test(r.label)).length, 1);
  assert.equal(a.rows.filter(r => /EPS/.test(r.label)).length, 1);
});

test('Q4 share counts and per-share figures are worked out from the full year and nine months', () => {
  const periods = {annual: [{key: 'FY2025', end: '2025-12-31'}], quarters: [Q(2025, 1), Q(2025, 2), Q(2025, 3), Q(2025, 4)]};
  const k = {form: '10-K', period: '2025-12-31', st: {is: page([{end: '2025-12-31', months: 12}], [
    ['Net income', 'us-gaap:Ni', [400]], ['Diluted EPS', 'us-gaap:EarningsPerShareDiluted', [4], {kind: 'ps'}],
    ['Diluted shares', 'us-gaap:WeightedAverageNumberOfDilutedSharesOutstanding', [100], {kind: 'sh'}]])}};
  const q3 = {form: '10-Q', period: '2025-09-30', st: {is: page([{end: '2025-09-30', months: 3}, {end: '2025-09-30', months: 9}], [
    ['Net income', 'us-gaap:Ni', [100, 295.8]], ['Diluted EPS', 'us-gaap:EarningsPerShareDiluted', [0.98, 2.9], {kind: 'ps'}],
    ['Diluted shares', 'us-gaap:WeightedAverageNumberOfDilutedSharesOutstanding', [102, 102], {kind: 'sh'}]])}};
  const a = buildAsReported([k, q3], periods).is;
  const sh = a.vals['us-gaap:WeightedAverageNumberOfDilutedSharesOutstanding'], eps = a.vals['us-gaap:EarningsPerShareDiluted'];
  assert.equal(sh['Q4-2025'], 94); assert.ok(a.derived['us-gaap:WeightedAverageNumberOfDilutedSharesOutstanding']['Q4-2025']);
  assert.equal(eps['Q4-2025'], 1.11); assert.ok(a.derived['us-gaap:EarningsPerShareDiluted']['Q4-2025']);
});

test('cash at the start and end of each quarter is filled from the quarters around it', () => {
  const periods = {annual: [{key: 'FY2025', end: '2025-12-31'}], quarters: [Q(2025, 1), Q(2025, 2), Q(2025, 3), Q(2025, 4)]};
  const cf = (e, m, rows) => ({form: m === 12 ? '10-K' : '10-Q', period: e, st: {cf: page([{end: e, months: m}], rows)}});
  const rows = (cfo, beg, end) => [['Net cash from operations', 'us-gaap:Cfo', [cfo]], ['Cash at beginning of period', 'us-gaap:CashBeg', [beg]], ['Cash at end of period', 'us-gaap:CashEnd', [end]]];
  const a = buildAsReported([cf('2025-12-31', 12, rows(40, 100, 140)), cf('2025-09-30', 9, rows(30, 100, 130)), cf('2025-06-30', 6, rows(20, 100, 120)), cf('2025-03-31', 3, rows(10, 100, 110))], periods).cf;
  const beg = a.vals['us-gaap:CashBeg'], end = a.vals['us-gaap:CashEnd'];
  assert.deepEqual(['Q1-2025', 'Q2-2025', 'Q3-2025', 'Q4-2025'].map(p => [beg[p], end[p]]), [[100, 110], [110, 120], [120, 130], [130, 140]]);
  assert.deepEqual(a.vals['us-gaap:Cfo']['Q4-2025'], 10);
});

test('reports older than the recent filing list are found from the XBRL facts', async () => {
  const {periodicFromFacts} = await import('../public/js/asreported.js');
  const facts = {facts: {'us-gaap': {Assets: {units: {USD: [
    {end: '2024-12-31', val: 1, accn: 'a1', form: '10-K', filed: '2025-02-14'},
    {end: '2025-03-31', val: 2, accn: 'a2', form: '10-Q', filed: '2025-05-01'},
    {end: '2024-12-31', val: 1, accn: 'a2', form: '10-Q', filed: '2025-05-01'},
    {end: '2025-03-31', val: 2, accn: 'a3', form: '8-K', filed: '2025-04-14'}]}}}}};
  assert.deepEqual(periodicFromFacts(facts), [{form: '10-Q', date: '2025-05-01', acc: 'a2', period: '2025-03-31'}, {form: '10-K', date: '2025-02-14', acc: 'a1', period: '2024-12-31'}]);
});

test('figures a company transposed between two lines of its own balance sheet go back where they belong', async () => {
  const {reconcile} = await import('../public/js/asreported.js');
  const ends = ['2023-12-31', '2024-03-31', '2024-06-30', '2024-09-30', '2024-12-31', '2025-03-31'];
  const periods = {annual: [], quarters: ends.map((e, i) => ({key: 'P' + i, fy: 2024, q: (i % 4) + 1, end: e}))};
  const sec = [665, 640, 1.124, 512, 600, 610], ar = [0.53, 0.6, 630.51, 0.64, 0.51, 0.7];
  const f = (e, i) => ({form: '10-Q', period: e, st: {bs: page([{end: e, months: 0}], [['Cash', 'us-gaap:Cash', [10 + i]], ['Marketable securities', 'us-gaap:Sec', [sec[i]]], ['Accounts receivable', 'us-gaap:Ar', [ar[i]]], ['Total current assets', 'us-gaap:Tca', [10 + i + sec[i] + ar[i]], {total: true}]])}});
  const a = buildAsReported(ends.map(f).reverse(), periods);
  assert.equal(a.bs.vals['us-gaap:Sec'].P2, 630.51); assert.equal(a.bs.vals['us-gaap:Ar'].P2, 1.124);
  assert.equal(a.bs.fixed['us-gaap:Ar'].P2, 'Marketable securities');
  assert.equal(a.bs.fixed['us-gaap:Cash'], undefined);
  const data = {stInvest: {}, receivables: {}, revenue: {}};
  periods.quarters.forEach((q, i) => { data.stInvest[q.key] = {v: sec[i]}; data.receivables[q.key] = {v: ar[i]}; data.revenue[q.key] = {v: i === 2 ? 500 : 5}; });
  const out = reconcile({...periods, data}, a).stm.data;
  assert.equal(out.stInvest.P2.v, 630.51); assert.equal(out.receivables.P2.v, 1.124); assert.equal(out.revenue.P2.v, 500);
});
