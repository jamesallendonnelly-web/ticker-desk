import test from 'node:test';
import assert from 'node:assert/strict';
import {guideCheck, jumpOutliers, kpiChecks, modelIssues, periodEnd} from '../public/js/quality.js';
import {guidanceHistory} from '../public/js/guidance.js';
import {mergeExhibits} from '../public/js/data.js';
import {extractRetailKpis, retailSeries} from '../public/js/retail.js';

// A small model: fiscal years 2024-2025, revenue $16B a year
const m = {allAnnual: [{key: 'FY2024', label: 'FY2024', fy: 2024, end: '2025-02-01'}, {key: 'FY2025', label: 'FY2025', fy: 2025, end: '2026-01-31'}],
  quarters: [{key: 'Q3-2025', q: 3, fy: 2025, end: '2025-11-01', label: '3Q25'}],
  lines: {revenue: {FY2024: {v: 16e9}, FY2025: {v: 16e9}}}};
const g = (metric, low, high, unit = '$', period = {kind: 'FY', year: 2025, label: 'FY2025'}) => ({metric, label: metric, low, high, unit, period});

test('guidance checks hold back misreads and pass real guides', () => {
  assert.equal(guideCheck(g('revenue', 15e9, 15.5e9), '2025-03-11', m), null);
  assert.match(guideCheck(g('revenue', 1, 1.6), '2025-03-11', m), /scale/);              // EPS read as revenue
  assert.match(guideCheck(g('revenue', 2e9, 2e9), '2025-03-11', m), /far from/);         // a segment, not the total
  assert.match(guideCheck(g('opIncomeMargin', 0.82, 0.82, '%'), '2025-03-11', m) || '', /^$/);
  assert.match(guideCheck(g('opIncomeMargin', 1.5, 2, '%'), '2025-03-11', m), /percent/);
  assert.match(guideCheck(g('capex', 200, 200), '2021-07-29', m), /scale/);
  assert.match(guideCheck(g('adjEps', 1500, 1600), '2025-03-11', m), /per-share/);
  assert.match(guideCheck(g('revenue', 15e9, 16e9), '2026-04-20', m), /after the period ended/);
  assert.equal(guideCheck(g('revenue', 15e9, 16e9), '2026-02-05', m), null);             // a pre-announcement days after
  assert.match(guideCheck(g('revenue', 15e9, 16e9), '2026-03-05', m), /after the period ended/);   // the year's result, not a guide
  assert.match(guideCheck(g('revenue', 15e9, 16e9, '$', {kind: '?', label: 'Period not stated'}), '2025-03-11', m), /period not stated/);
  assert.match(guideCheck(g('revenueGrowth', 0.49, 0.53, '%'), '2025-03-11', m, {actual: 0.1}), /25 points/);
  assert.match(guideCheck(g('revenue', 4e9, 4.2e9), '2025-03-11', {...m, lines: {revenue: {FY2024: {v: 4e9}, FY2025: {v: 16e9}}}}, {actual: 16e9}), /reported revenue|scale/);
  assert.equal(periodEnd({kind: 'Q', q: 3, year: 2025}, m), '2025-11-01');
});

test('a guide 4x away from its others is held back, quietly', () => {
  const rows = [{low: 3, high: 3.2}, {low: 3.1, high: 3.3}, {low: 31, high: 33}, {low: 3.2, high: 3.4}];
  assert.deepEqual(jumpOutliers(rows), [2]);
  const issues = [];
  const out = (d, lo, hi) => ({date: d, kind: 'Results', url: d, items: [g('adjEps', lo, hi)]});
  const gs = guidanceHistory({a: out('2025-03-01', 3, 3.2), b: out('2025-05-01', 3.1, 3.3), c: out('2025-08-01', 31, 33), d: out('2025-11-01', 3.2, 3.4)}, m, {issues});
  assert.equal(gs[0].rows.length, 3);
  assert.equal(issues.length, 1);
});

test('the same figure stated two ways in one filing keeps the release and logs it', () => {
  const conflicts = [];
  const items = mergeExhibits([{kind: 'Release', url: 'r', items: [g('revenue', 15e9, 15.5e9)]}, {kind: 'Deck', url: 'd', items: [g('revenue', 14e9, 14.5e9)]}], conflicts);
  assert.equal(items.length, 1); assert.equal(items[0].src.kind, 'Release');
  assert.equal(conflicts.length, 1);
});

test('KPI checks: comps beyond 50% held back, a count off the tagged one logged', () => {
  const rows = [{label: '2Q25', comps: {v: 0.62, src: {kind: 'Release'}}, stores: {n: 1200, src: {kind: 'Release'}}, storesTag: 1150}, {label: '1Q25', stores: {n: 1150, src: {kind: 'Tag'}}}];
  const issues = kpiChecks(rows);
  assert.equal(rows[0].comps, null);
  assert.ok(issues.some(x => /beyond/.test(x)) && issues.some(x => /tagged/.test(x)));
});

test('statement checks: failed tie-outs and revenue jumps are logged', () => {
  const issues = modelIssues({allAnnual: [{key: 'A', label: 'FY1'}, {key: 'B', label: 'FY2'}], lines: {revenue: {A: {v: 1e9}, B: {v: 9e9}}}}, [{status: 'flag', label: 'Assets = liabilities + equity', bad: ['FY2: off']}]);
  assert.equal(issues.length, 2);
});

test('extractor: respectively pairing, sub-counts, AUV changes and floors, year openings', () => {
  const x = s => extractRetailKpis(s, {doc: true});
  assert.ok(Math.abs(x('Store weeks and comparable restaurant sales increased 6.6% and 16.0%, respectively.').comps.v - 0.16) < 1e-9);
  assert.equal(x('We ended the quarter with 14 international partner-operated restaurants.').stores, null);
  assert.equal(x('The increase reflects an increase in average unit volume and new restaurants of $1.8 million.').auv, null);
  assert.equal(x('AUVs exceeded $3 million for the first time.').auv, null);
  assert.equal(x('Average unit volumes were $3.2 million.').auv.v, 3.2e6);
  assert.equal(x('During the year we opened 304 new restaurants.').opened, null);
  assert.equal(x('We opened 86 new restaurants in the quarter.').opened, 86);
});

test('KPI series: net new is quarterly (stated, or the change from the quarter before), openings on their own row', () => {
  const rel = (end, stores, opened) => ({date: end, url: end, kind: 'Release', kpi: {end, stores: {n: stores, what: 'restaurants'}, opened}});
  const rows = retailSeries({releases: [rel('2025-03-31', 1000, 20), rel('2025-06-30', 1015, 18)]});
  assert.equal(rows[0].netNew.n, 15); assert.ok(rows[0].netNew.computed);
  assert.equal(rows[0].opened.n, 18);
  assert.ok(Array.isArray(rows.issues));
});

test('store totals add international, and a stated net new the counts do not bear out gives way', () => {
  assert.equal(extractRetailKpis('As of March 31, 2026, we owned 3,983 Chipotle restaurants throughout the United States and 107 international Chipotle restaurants.', {doc: true}).stores.n, 4090);
  assert.equal(extractRetailKpis('As of June 30, 2026, we owned 4,186 restaurants including 4,074 Chipotle restaurants within the United States, and 112 international Chipotle restaurants.', {doc: true}).stores.n, 4186);
  assert.equal(extractRetailKpis('We owned and operated 723 restaurants and franchised an additional 99 restaurants.', {doc: true}).stores.n, 723);
  assert.equal(extractRetailKpis('As of December 28, 2021, we owned and operated 566 restaurants and franchised an additional 70 domestic restaurants and 31 international restaurants.', {doc: true}).stores.n, 566);
  const rel = (end, stores, netNew) => ({date: end, url: end, kind: 'Release', kpi: {end, stores: {n: stores, what: 'stores'}, netNew}});
  const rows = retailSeries({releases: [rel('2021-09-30', 154), rel('2021-12-31', 161, 35)]});
  assert.equal(rows[0].netNew.n, 7); assert.ok(rows[0].netNew.computed);
  assert.ok(rows.issues.some(x => /not borne out/.test(x)));
});

test("a fourth quarter's openings that are the year's become the quarter's, or are held back", () => {
  const rel = (end, q, stores, opened) => ({date: end, url: end, kind: 'Release', kpi: {end, q, fy: 2023, stores: {n: stores, what: 'restaurants'}, opened}});
  const rows = retailSeries({releases: [rel('2022-12-31', 4, 3187), rel('2023-03-31', 1, 3224, 41), rel('2023-06-30', 2, 3268, 47), rel('2023-09-30', 3, 3321, 62), rel('2023-12-31', 4, 3437, 271)]});
  assert.equal(rows[0].opened.n, 121); assert.ok(rows[0].opened.computed);
  assert.ok(rows.issues.some(x => /are the year's/.test(x)));
  const two = retailSeries({releases: [rel('2023-09-30', 3, 3321, 62), rel('2023-12-31', 4, 3437, 271)]});
  assert.equal(two[0].opened, null);
  const fine = retailSeries({releases: [rel('2023-09-30', 3, 3321, 62), rel('2023-12-31', 4, 3437, 119)]});
  assert.equal(fine[0].opened.n, 119);
});

test('openings fewer than the count grew by are a sub-brand and held back', () => {
  const rel = (end, stores, opened) => ({date: end, url: end, kind: 'Release', kpi: {end, stores: {n: stores, what: 'restaurants'}, opened}});
  const rows = retailSeries({releases: [rel('2021-12-28', 566), rel('2022-03-29', 576, 2)]});
  assert.equal(rows[0].opened, null);
  assert.ok(rows.issues.some(x => /fewer than/.test(x)));
});
