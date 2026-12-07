import test from 'node:test';
import assert from 'node:assert/strict';
import {placeWords, keepCall, callOutlook, callSentences, callDate, ownSource} from '../scripts/calls.mjs';
import {withTranscripts, guidanceHistory} from '../public/js/guidance.js';

test('spoken periods are placed from the call\'s own fiscal quarter', () => {
  assert.match(placeWords('For this year we expect revenue of $8.0 billion to $8.1 billion.', 3, 2026), /full year 2026/);
  assert.match(placeWords('For this year we expect revenue of $8.0 billion to $8.1 billion.', 4, 2026), /full year 2027/);
  assert.match(placeWords('Next quarter we expect EBITDA of $600 million to $620 million.', 4, 2026), /first quarter of 2027/);
});

test('only management speaks guidance: analysts and the operator are left out', () => {
  const d = {turns: [
    {speaker: 'A', title: 'Analyst', text: 'Your guidance implies revenue of $9.0 billion to $9.5 billion for 2026, right?'},
    {speaker: 'B', title: 'CFO', text: 'For 2026, we now expect adjusted EBITDA of $2.7 billion to $3.0 billion.'}]};
  const ss = callSentences(d, 3, 2026);
  assert.equal(ss.length, 1);
  const items = callOutlook(d, '2026-10-29', 3, 2026);
  assert.equal(items.length, 1);
  assert.equal(items[0].metric, 'adjEbitda');
  assert.equal(items[0].low, 2.7e9);
  assert.equal(items[0].period.year, 2026);
  assert.ok(!('text' in items[0]), 'no transcript text is kept');
  const q4 = {turns: [{speaker: 'C', title: 'CFO', text: 'For 2026, adjusted EBITDA came in at $141 million to $149 million, and we expect it again.'}]};
  assert.equal(callOutlook(q4, '2027-02-10', 4, 2026).length, 0, 'a year already ended is not guidance');
});

test('loose call figures are left out', () => {
  const p = {kind: 'FY', year: 2026, label: 'FY2026'};
  assert.equal(keepCall({metric: 'adjEps', unit: '$', low: 0.51, high: 0.51, period: p}), false);           // a single number
  assert.equal(keepCall({metric: 'revenue', unit: '$', low: 13000, high: 20000, period: p}), false);        // no scale
  assert.equal(keepCall({metric: 'netIncome', unit: '$', low: 4e9, high: 4.4e9, period: p}), false);        // segment or NII talk
  assert.equal(keepCall({metric: 'revenue', unit: '$', low: 8e9, high: 8.1e9, period: {kind: '?'}}), false); // no period
  assert.equal(keepCall({metric: 'eps', unit: '$', low: 17.3, high: 17.9, period: p}), true);
  assert.equal(keepCall({metric: 'revenueGrowth', unit: '%', low: 0.09, high: 0.1, period: p}), true);
});

test('a call\'s date is its earnings 8-K, else a month after the quarter', () => {
  const subs = {fiscalYearEnd: '0926', filings: {recent: {form: ['8-K', '8-K', '10-K'], items: ['2.02,9.01', '5.07', ''], filingDate: ['2026-10-28', '2026-10-01', '2026-11-03']}}};
  assert.equal(callDate(subs, 4, 2026), '2026-10-28');
  assert.equal(callDate(null, 2, 2026), '2026-07-30');
  const early = {fiscalYearEnd: '1231', filings: {recent: {form: ['8-K', '8-K'], items: ['2.02', '2.02'], filingDate: ['2026-10-29', '2026-10-01']}}};
  assert.equal(callDate(early, 3, 2026), '2026-10-29', 'a filing the day after the quarter is not the results');
});

test('call figures fill gaps, link nowhere when not the company\'s own file, and log a clash with the release', () => {
  const outlooks = {a: {date: '2026-10-29', kind: 'Results', url: 'r', kpi: {q: 3, fy: 2026},
    items: [{metric: 'revenue', label: 'Revenue', low: 13e9, high: 13.5e9, unit: '$', period: {kind: 'FY', year: 2026, label: 'FY2026'}}]}};
  const calls = [{id: 'call:X:2026Q3', url: null, title: 'Q3 2026 earnings call', q: 3, fy: 2026, date: '2026-10-29', items: [
    {metric: 'revenue', label: 'Revenue', low: 12e9, high: 12.2e9, unit: '$', period: {kind: 'FY', year: 2026, label: 'FY2026'}},
    {metric: 'adjEbitda', label: 'Adjusted EBITDA', low: 2.7e9, high: 3e9, unit: '$', period: {kind: 'FY', year: 2026, label: 'FY2026'}}]}];
  const issues = [];
  const out = withTranscripts(outlooks, calls, {issues});
  assert.equal(out.a.items.length, 2);
  assert.equal(out.a.items[0].low, 13e9, 'the release is kept');
  assert.equal(out.a.items[1].src.kind, 'Transcript');
  assert.equal(out.a.items[1].src.url, null);
  assert.equal(issues.length, 1);
  assert.match(issues[0], /call says \$12B–\$12B, the release says \$13B–\$14B|call says/);
});

test('a call figure in the guidance history links to nothing, not to the release', () => {
  const outlooks = {a: {date: '2026-10-29', kind: 'Results', url: 'https://sec/r', kpi: {q: 3, fy: 2026}, items: []}};
  const calls = [{id: 'call:X:2026Q3', url: null, title: 'Q3 2026 earnings call', q: 3, fy: 2026, date: '2026-10-29',
    items: [{metric: 'capex', label: 'Capex', low: 43e6, high: 46e6, unit: '$', period: {kind: 'FY', year: 2026, label: 'FY2026'}}]}];
  const rows = guidanceHistory(withTranscripts(outlooks, calls), {}).flatMap(g => g.rows);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].kind, 'Transcript');
  assert.equal(rows[0].url, null);
});

test('call figures come only from a transcript the company posted or filed with the SEC', () => {
  assert.equal(ownSource({source: {kind: 'sec', url: 'https://www.sec.gov/Archives/edgar/data/1/x.htm'}}), 'https://www.sec.gov/Archives/edgar/data/1/x.htm');
  assert.equal(ownSource({source: {kind: 'company', url: 'https://s201.q4cdn.com/t.pdf'}}), 'https://s201.q4cdn.com/t.pdf');
  assert.equal(ownSource({source: {kind: 'alphavantage', url: 'https://www.alphavantage.co/documentation/'}}), null);
  assert.equal(ownSource({source: {kind: 'company', url: 'http://insecure.example/t.pdf'}}), null);
  assert.equal(ownSource({}), null);
});
