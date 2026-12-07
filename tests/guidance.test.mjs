// Guidance history (longer history, signed % ranges, outlook headings) and retail KPIs, on small synthetic inputs
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {extractOutlook, pctRange} from '../public/js/text.js';
import {guidanceHistory} from '../public/js/guidance.js';
import {extractRetailKpis, retailSeries, storesFromFacts, compsLookup} from '../public/js/retail.js';
import {companyType} from '../public/js/layouts.js';

const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} vs ${b}`);

test('signed % ranges', () => {
  assert.deepEqual(pctRange('Net sales decrease of 2.5% to 3.5%'), [-0.035, -0.025]);
  assert.deepEqual(pctRange('In the range of flat to 0.5%'), [0, 0.005]);
  assert.deepEqual(pctRange('flat to down 2%'), [-0.02, 0]);
  assert.deepEqual(pctRange('down 1% to up 1%'), [-0.01, 0.01]);
  assert.equal(pctRange('in 2026 to 4%'), null);
});

// A release whose headline mentions the outlook long before the outlook section (KSS, Nov 2026)
const KSS = `Kohl's Reports Third Quarter Fiscal 2026 Financial Results
• | Net sales increased 1.3% and comparable sales increased 1.2% |
• | Raises full year 2026 financial outlook |
${'Results discussion. '.repeat(300)}
2026 Financial and Capital Allocation Outlook
The Company raises its guidance. For the full year 2026, the Company now expects the following GAAP outlook:
• | Net sales and Comparable sales: In the range of flat to 0.5% |
• | Operating margin: In the range of 4.7% to 4.9% which includes the benefit of: |
• | 0.4% from gain on real estate |
• | Diluted EPS: In the range of $4.30 to $4.50 which includes the benefit of: |
• | Capital Expenditures: In the range of $365 million to $375 million |
Fourth Quarter 2026 Financial Outlook
Based on the updated full year outlook, The Company expects the following GAAP outlook for the fourth quarter:
• | Net sales and Comparable sales: In the range of flat to up 2.0% |
• | Diluted EPS: In the range of $0.95 to $1.15 which includes the benefit of: |
Cautionary Statement Regarding Forward-Looking Information`;

test('outlook under a heading, with comps, margins and the quarter', () => {
  const o = extractOutlook(KSS, '2026-11-24');
  const k = x => o.items.find(i => i.metric === x.metric && i.period.label === x.p);
  assert.ok(k({metric: 'eps', p: 'FY2026'}));
  close(k({metric: 'eps', p: 'FY2026'}).low, 4.3);
  close(k({metric: 'capex', p: 'FY2026'}).high, 375e6);
  close(k({metric: 'comps', p: 'FY2026'}).high, 0.005);
  close(k({metric: 'revenueGrowth', p: 'FY2026'}).low, 0);
  close(k({metric: 'opIncomeMargin', p: 'FY2026'}).low, 0.047);
  close(k({metric: 'eps', p: 'Q4 2026'}).low, 0.95);
  close(k({metric: 'comps', p: 'Q4 2026'}).high, 0.02);
  assert.ok(!o.items.some(i => i.period.kind === '?'));
});

test('guidance history: moves, words and actuals', () => {
  const fy = {kind: 'FY', year: 2025, label: 'FY2025'};
  const it = (low, high, held) => ({metric: 'eps', label: 'EPS', low, high, unit: '$', period: fy, held});
  const outlooks = {
    a: {date: '2025-03-01', url: 'u1', items: [it(1, 1.4), {metric: 'opIncomeMargin', label: 'Operating margin', low: 0.03, high: 0.035, unit: '%', period: fy}]},
    b: {date: '2025-05-28', url: 'u2', items: [it(1, 1.4, true)]},
    c: {date: '2025-08-27', url: 'u3', items: [it(1.2, 1.5), {metric: 'opIncomeMargin', label: 'Operating margin', low: 0.035, high: 0.04, unit: '%', period: fy}]},
    d: {date: '2025-11-25', url: 'u4', items: [it(1.3, 1.4)]},
  };
  const m = {lines: {eps: {FY2025: {v: 1.5}}, opMargin: {FY2025: {v: 0.04}}}, quarters: []};
  const gs = guidanceHistory(outlooks, m);
  const e = gs.find(g => g.metric === 'eps');
  assert.deepEqual(e.rows.map(r => r.word), ['First', 'Reaffirmed', 'Raised', 'Narrowed']);
  close(e.rows[2].chg, 1.35 / 1.2 - 1);
  close(e.actual, 1.5);
  close(e.vsLast, 1.5 / 1.35 - 1);
  const om = gs.find(g => g.metric === 'opIncomeMargin');
  close(om.rows[1].chg, 0.005);
  close(om.vsLast, 0.04 - 0.0375);
});

test('retail KPIs from release text', () => {
  const k = extractRetailKpis(`Chipotle Announces Third Quarter 2026 Results for its third quarter ended September 30, 2026.
• Comparable restaurant sales increased 0.3%
• Opened 84 new company-owned restaurants
• Average restaurant sales reached $3.2 million.
The Company ended the quarter with 4,032 restaurants.`);
  assert.equal(k.end, '2026-09-30'); assert.equal(k.q, 3); assert.equal(k.fy, 2026);
  close(k.comps.v, 0.003); assert.equal(k.stores.n, 4032); assert.equal(k.opened, 84); close(k.auv.v, 3.2e6);
  const n = extractRetailKpis('Results for the fourth quarter of fiscal 2025, the quarter ended February 1, 2026. Comparable store sales decreased (2.4)%. The company closed 12 stores and opened five new stores. Kohl\'s has more than 1,100 stores.');
  close(n.comps.v, -0.024); assert.equal(n.netNew, -7); assert.equal(n.stores, null);
  const w = extractRetailKpis('Warby Parker results for the third quarter ended September 30, 2026. Opened 16 net new stores, ending the quarter with 342 stores.');
  assert.equal(w.netNew, 16); assert.equal(w.stores.n, 342);
});

test('retail series: unit growth computed, AUV estimated and tagged', () => {
  const facts = {facts: {'us-gaap': {NumberOfStores: {units: {store: [
    {end: '2025-09-30', val: 300, form: '10-Q', filed: '2025-11-05', accn: '0001-25-1'},
    {end: '2026-09-30', val: 342, form: '10-Q', filed: '2026-11-05', accn: '0001-26-1'}]}}}}};
  const st = storesFromFacts(facts);
  assert.equal(st.length, 2);
  const qs = ['2025-12-31', '2026-03-31', '2026-06-30', '2026-09-30'].map((end, i) => ({key: `Q${(i + 3) % 4 + 1}-${i ? 2026 : 2025}`, end, q: (i + 3) % 4 + 1, fy: i ? 2026 : 2025}));
  const m = {quarters: qs, lines: {revenue: Object.fromEntries(qs.map(q => [q.key, {v: 200e6}]))}};
  const rel = [{date: '2026-11-06', url: 'r', kpi: {end: '2026-09-30', q: 3, fy: 2026, comps: {v: 0.05, text: ''}, netNew: 16}}];
  const rows = retailSeries({releases: rel, facts: st, m, cik: '1'});
  const r = rows[0];
  assert.equal(r.label, '3Q26'); assert.equal(r.stores.n, 342); close(r.nug.v, 342 / 300 - 1);
  assert.equal(r.auv, undefined); assert.ok(r.auvEst.est); close(r.auvEst.v, 800e6 / 321);
  assert.equal(r.stores.src.kind, 'Tag'); assert.equal(r.comps.src.kind, 'Release');
  close(compsLookup(rows)({kind: 'Q', q: 3, year: 2026}), 0.05);
});

test('retail and restaurant types by SIC', () => {
  assert.equal(companyType(5311), 'retail');
  assert.equal(companyType(5812), 'restaurant');
  assert.equal(companyType(5961), 'standard');
});

test('Drive check: newer documents and new company folders, names and links only', async () => {
  const {applyListing, tickerOf} = await import('../scripts/drive-refresh.mjs');
  assert.equal(tickerOf("KSS - Kohl's"), 'KSS'); assert.equal(tickerOf("Kohl's (KSS)"), 'KSS'); assert.equal(tickerOf('misc notes'), null);
  const research = {_meta: {syncedAt: '2026-11-30T00:00:00Z', tickers: 1},
    KSS: {name: "Kohl's", folder: 'https://drive.google.com/drive/folders/F1', asOf: '2026-11-20', summary: 's', docs: []}};
  const f = (name, date, link = 'https://docs.google.com/document/d/x/edit') => ({name, modifiedTime: date + 'T10:00:00Z', webViewLink: link, mimeType: 'application/vnd.google-apps.document'});
  const out = applyListing(research, [
    {folder: {id: 'F1', name: 'KSS'}, files: [f('Q3 notes', '2026-11-25'), f('Old', '2026-11-01'), f('Bad link', '2026-11-26', 'https://evil.example/x')]},
    {folder: {id: 'F2', name: 'Chipotle (CMG)'}, files: [f('Value review', '2026-11-10')]},
  ]);
  assert.deepEqual(out.KSS.newDocs.map(d => d.title), ['Q3 notes']);
  assert.equal(out.KSS.summary, 's');
  assert.equal(out.CMG.pending, true); assert.equal(out.CMG.name, 'Chipotle'); assert.equal(out.CMG.docs.length, 1);
  assert.equal(out._meta.tickers, 2);
});

test('bracketed negatives and quarter comps beside the year', () => {
  assert.deepEqual(pctRange('Net sales: A decrease of (5%) to a decrease of (7%)'), [-0.07, -0.05]);
  assert.deepEqual(pctRange('Comparable sales: (2)% to 1%'), [-0.02, 0.01]);
  { const r = pctRange('In the range of 2.2% to 2.6%'); close(r[0], 0.022); close(r[1], 0.026); }
  const k = extractRetailKpis(`Kohl's Reports Fourth Quarter and Full Year Fiscal 2024 Financial Results. Results for the quarter and year ended February 1, 2025.
• Fourth quarter net sales decreased 9.4% and comparable sales decreased 6.7%; fiscal year 2024 net sales decreased 7.2% and comparable sales decreased 6.5%`);
  close(k.comps.v, -0.067);
  const k2 = extractRetailKpis(`Results for the quarter ended February 1, 2025, the fourth quarter.
• Comparable sales, which compare the 13-week period ending February 1, 2025 versus the 13-week period ended January 27, 2024, decreased 6.7%.`);
  close(k2.comps.v, -0.067);
  const o = extractOutlook(`Kohl's results.
2025 Financial and Capital Allocation Outlook
For the full year 2025, the Company currently expects the following:
• Net sales: A decrease of (5%) to a decrease of (7%)
• Comparable sales: A decrease of (4%) to a decrease of (6%)
• Operating margin: In the range of 2.2% to 2.6%
Cautionary Statement`, '2025-03-11');
  const c = o.items.find(i => i.metric === 'comps');
  assert.ok(c); close(c.low, -0.06); close(c.high, -0.04); assert.equal(c.period.label, 'FY2025');
  close(o.items.find(i => i.metric === 'revenueGrowth').low, -0.07);
});

test('adjusted labels kept, and store counts beside an outlook heading', () => {
  const t = `Warby Parker Announces Third Quarter 2026 Results
Warby Parker today announced financial results for the third quarter ended September 30, 2026.
•Opened 12 net new stores during the quarter, ending Q3 with 364 stores.
2026 Outlook
For the full year 2026, Warby Parker is narrowing its revenue guidance and reaffirming its Adjusted EBITDA(1) guidance as follows:
•Net revenue of $966 to $976 million, representing approximately 11% to 12% growth versus full year 2025.
•Adjusted EBITDA(1) of $117 to $119 million.
Forward-Looking Statements`;
  const o = extractOutlook(t, '2026-11-05');
  assert.ok(o.items.some(i => i.metric === 'adjEbitda' && i.low === 117e6));
  assert.ok(!o.items.some(i => i.metric === 'ebitda'));
  const k = extractRetailKpis(t);
  assert.equal(k.stores.n, 364); assert.equal(k.netNew, 12);
  assert.equal(extractRetailKpis('Results for the third quarter ended Oct 4, 2026. We ended the third quarter of 2026 with 1,150 stores.').stores.n, 1150);
});

test('a headline that names the company is not the outlook; unit openings are guided', () => {
  const t = `CHIPOTLE RAISES FULL YEAR COMPARABLE SALES GUIDANCE ON STRONG Q2 MOMENTUM
Results for its second quarter ended June 30, 2026.
•Diluted earnings per share remained flat at $0.32
•Adjusted diluted earnings per share1 remained flat at $0.33
${'Results text. '.repeat(100)}
Outlook
For 2026, management is anticipating the following:
•Full year comparable restaurant sales growth in the low single digit range
•350 to 370 new restaurant openings, which includes 10 to 15 international partner-operated restaurants.
Definitions`;
  const o = extractOutlook(t, '2026-07-29');
  assert.ok(!o.items.some(i => /eps|Eps/.test(i.metric)));
  const op = o.items.find(i => i.metric === 'openings');
  assert.equal(op.low, 350); assert.equal(op.high, 370); assert.equal(op.unit, '#'); assert.equal(op.period.label, 'FY2026');
  assert.equal(extractOutlook('2025 Outlook\nWe expect to open between 315 and 345 new restaurants in 2025.\nRisk', '2025-02-04').items[0].high, 345);
  assert.equal(extractOutlook('Results. We opened 100 new restaurants in the quarter.', '2026-07-29').items.length, 0);
});

test('comps named after the figure, and AUV goals left out', () => {
  close(extractRetailKpis('Results for the quarter ended December 31, 2024. Revenue grew on new restaurant openings and a 5.4% increase in comparable restaurant sales due to higher transactions of 4.0% and a 1.4% increase in average check.').comps.v, 0.054);
  close(extractRetailKpis('Results for the quarter ended December 31, 2024. FOURTH QUARTER COMPARABLE SALES INCREASE 5.4% DRIVEN BY 4.0% TRANSACTION GROWTH').comps.v, 0.054);
  close(extractRetailKpis('Results for the quarter ended June 30, 2024. Earnings release PR Contact: Laurie (949) 524-4035 CHIPOTLE ANNOUNCES SECOND QUARTER 2024 RESULTS COMPARABLE SALES INCREASE 11% DRIVEN BY OVER 8% TRANSACTION GROWTH. Comparable restaurant sales increased 11.1%.').comps.v, 0.111);
  assert.equal(extractRetailKpis('Results for the quarter ended December 31, 2024. "Our goals are reaching 7,000 restaurants and growing our AUVs beyond $4 million."').auv, null);
});

test('a deploy keeps the Drive check findings committed after the local copy', async () => {
  const {mergeDrive} = await import('../scripts/merge-drive.mjs');
  const local = {KSS: {name: "Kohl's", asOf: '2026-11-01', value: 1}, _meta: {driveCheckedAt: '2026-11-29T00:00:00Z'}};
  const branch = {KSS: {name: "Kohl's", value: 0, newDocs: [{title: 'Q3 notes', url: 'https://docs.google.com/document/d/x', date: '2026-11-30'}]},
    NEW: {name: 'New Co', pending: true, docs: []}, _meta: {driveCheckedAt: '2026-11-30T17:20:06Z'}};
  const m = mergeDrive(branch, local);
  assert.equal(m.KSS.value, 1);
  assert.equal(m.KSS.newDocs.length, 1);
  assert.ok(m.NEW.pending);
  assert.equal(m._meta.driveCheckedAt, '2026-11-30T17:20:06Z');
  assert.equal(mergeDrive({...branch, _meta: {driveCheckedAt: '2026-11-01'}}, local), local);
});

test('retail series: a misread sub-count is dropped, stated AUV stays on its own row', () => {
  // Store counts around 3,800, with one quarter misread as 1,383 (a sub-count) from a 10-Q
  const ends = ['2025-03-31', '2025-06-30', '2025-09-30', '2025-12-31', '2026-03-31', '2026-06-30', '2026-09-30'];
  const qs = ends.map((end, i) => ({key: 'k' + i, end, q: i % 4 + 1, fy: 2025 + Math.floor(i / 4)}));
  const m = {quarters: qs, lines: {revenue: Object.fromEntries(qs.map(q => [q.key, {v: 3e9}]))}};
  const counts = [3500, 3560, 3620, 3700, 3760, 3820, null];
  const rel = ends.map((end, i) => ({date: end.replace(/-\d\d$/, '-28'), url: 'r' + i, kind: 'Release',
    kpi: {end, q: qs[i].q, fy: qs[i].fy, comps: {v: 0.01, text: ''}, stores: counts[i] ? {n: counts[i], what: 'restaurants', text: ''} : null,
      auv: i === 3 ? {v: 3.1e6, weekly: false, text: ''} : null}}));
  rel.push({date: '2026-10-29', url: 'q', kind: '10-Q', kpi: {end: '2026-09-30', stores: {n: 1383, what: 'restaurants', text: ''}}});
  const rows = retailSeries({releases: rel, m});
  const last = rows[0];
  assert.equal(last.label, '3Q26'); assert.equal(last.stores, undefined); assert.ok(last.storesDropped);
  assert.equal(last.auvEst, undefined);
  const q4 = rows.find(r => r.label === '4Q25');
  close(q4.auv.v, 3.1e6); assert.ok(!q4.auv.est); const q2 = rows.find(r => r.label === '2Q26'); assert.ok(q2.auvEst.v > 2.5e6 && q2.auvEst.v < 4e6);
  // A second source that agrees with the neighbours wins over an outlier first source
  const rel2 = rel.slice(0, 6).concat([{date: '2026-10-28', url: 'x', kind: 'Release', kpi: {end: '2026-09-30', stores: {n: 1383, what: 'restaurants', text: ''}}},
    {date: '2026-10-29', url: 'q', kind: '10-Q', kpi: {end: '2026-09-30', stores: {n: 3880, what: 'restaurants', text: ''}}}]);
  const r2 = retailSeries({releases: rel2, m})[0];
  assert.equal(r2.stores.n, 3880); assert.equal(r2.stores.src.kind, '10-Q');
});

test('a quarter named as the comparison is not the guided quarter (Amazon, Oct 2026)', async () => {
  const {extractOutlook} = await import('../public/js/text.js');
  const t = 'Fourth Quarter 2026 Guidance\n• Net sales are expected to be between $240.0 billion and $247.0 billion, or to grow between 12% and 16% compared with fourth quarter 2025. This guidance anticipates a favorable impact of approximately 140 basis points from foreign exchange rates.\n• Operating income is expected to be between $28.5 billion and $33.5 billion, compared with $21.2 billion in fourth quarter 2025.\n';
  const items = extractOutlook(t, '2026-10-29').items;
  assert.deepEqual(items.map(i => [i.metric, i.period.label]), [['revenue', 'Q4 2026'], ['opIncome', 'Q4 2026']]);
});

test('a result set against last year\'s amount is not guidance, even under a guidance headline', async () => {
  const {extractOutlook} = await import('../public/js/text.js');
  const t = 'Updated Full-year 2025 Revenue and Adjusted EBITDA Guidance\nAdjusted EBITDA of $43.6 million, a 1.2% increase compared to $43.1 million for the third quarter of 2024.\n';
  assert.equal(extractOutlook(t, '2025-11-06').items.length, 0);
});

test('the guided quarter comes from the heading nearest above, not the first outlook heading (Amazon, Oct 2026)', async () => {
  const {extractOutlook} = await import('../public/js/text.js');
  const t = 'Financial Guidance\nThe following forward-looking statements reflect Amazon.com\'s expectations as of October 29, 2026, and are subject to substantial uncertainty. Our results are inherently unpredictable and may be materially affected by many factors, such as fluctuations in foreign exchange rates and energy prices, changes in global economic conditions and customer demand and spending, inflation, interest rates, regional labor market constraints, world events, the rate of growth of the internet, online commerce, cloud services, and new and emerging technologies, and the various factors detailed below.\nFourth Quarter 2026 Guidance\nNet sales are expected to be between $240.0 billion and $247.0 billion, or to grow between 12% and 16% compared with fourth quarter 2025. This guidance anticipates an unfavorable impact of approximately 60 basis points from foreign exchange rates.\nOperating income is expected to be between $28.5 billion and $33.5 billion, compared with $25.0 billion in fourth quarter 2025.\nWe continue to expect 2026 cash capital expenditures to be approximately $220 billion.\n';
  const by = Object.fromEntries(extractOutlook(t, '2026-10-29').items.map(i => [i.metric, i.period.label]));
  assert.equal(by.revenue, 'Q4 2026'); assert.equal(by.opIncome, 'Q4 2026');
  assert.equal(by.capex, 'FY2026');
});
