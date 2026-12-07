// Segments: reading an XBRL instance, bases and resegmentation, Q4, reconciliation, groups that tie
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {parseInstance, parseLabels, buildSegments, tieGaps, tieSubset, kindOf, instanceName, flatSegments, revenueConcept, segmentView, breakdownView, periodValues, shortName} from '../public/js/segments.js';

const ctx = (id, {s, e, i, dims = {}}) => `<xbrli:context id="${id}"><xbrli:entity><xbrli:identifier scheme="x">1</xbrli:identifier>${Object.keys(dims).length ? '<xbrli:segment>' + Object.entries(dims).map(([a, m]) => `<xbrldi:explicitMember dimension="${a}">${m}</xbrldi:explicitMember>`).join('') + '</xbrli:segment>' : ''}</xbrli:entity><xbrli:period>${i ? `<xbrli:instant>${e}</xbrli:instant>` : `<xbrli:startDate>${s}</xbrli:startDate><xbrli:endDate>${e}</xbrli:endDate>`}</xbrli:period></xbrli:context>`;
const SEG = 'us-gaap:StatementBusinessSegmentsAxis', CIA = 'srt:ConsolidationItemsAxis', PROD = 'srt:ProductOrServiceAxis';
const UNIT = '<xbrli:unit id="usd"><xbrli:measure>iso4217:USD</xbrli:measure></xbrli:unit>';
// Build an instance from [{n, v, ctx: {s, e, dims}}]
function inst(facts) {
  const cs = [], fs = [];
  facts.forEach((f, k) => { cs.push(ctx('c' + k, f.ctx)); fs.push(`<${f.ns || 'us-gaap'}:${f.n} contextRef="c${k}" unitRef="usd" decimals="-6">${f.v}</${f.ns || 'us-gaap'}:${f.n}>`); });
  return `<xbrli:xbrl>${cs.join('')}${UNIT}${fs.join('')}</xbrli:xbrl>`;
}
const FY = y => ({s: `${y}-01-01`, e: `${y}-12-31`});
const Q = (y, q) => ({s: `${y}-${String(q * 3 - 2).padStart(2, '0')}-01`, e: `${y}-${['03-31', '06-30', '09-30'][q - 1]}`});
const N9 = y => ({s: `${y}-01-01`, e: `${y}-09-30`});
const seg = (p, m, extra = {}) => ({...p, dims: {[SEG]: 'x:' + m, ...extra}});

test('parses an instance: dims, units, scale-free values, and skips other axes', () => {
  const xml = inst([
    {n: 'Revenues', v: 100, ctx: seg(FY(2024), 'NorthAmericaSegmentMember')},
    {n: 'Revenues', v: 999, ctx: {...FY(2024), dims: {[SEG]: 'x:A', 'us-gaap:OtherAxis': 'x:B'}}},
    {n: 'Revenues', v: 300, ctx: FY(2024)},
  ]);
  const f = parseInstance(xml);
  assert.equal(f.length, 2);
  assert.deepEqual({ax: f[0].ax, m: f[0].m, u: f[0].u, v: f[0].v}, {ax: 'seg', m: 'NorthAmericaSegmentMember', u: 'USD', v: 100});
  assert.equal(f[1].ax, null);
});

test('labels: terse first, [Member] dropped', () => {
  const xml = `<link:labelLink><link:loc xlink:type="locator" xlink:href="a.xsd#amzn_AwsSegmentMember" xlink:label="l1"/><link:labelArc xlink:from="l1" xlink:to="t1"/>
  <link:label xlink:label="t1" xlink:role="http://www.xbrl.org/2003/role/label" xml:lang="en-US">AWS Segment [Member]</link:label>
  <link:label xlink:label="t1" xlink:role="http://www.xbrl.org/2003/role/terseLabel" xml:lang="en-US">AWS</link:label></link:labelLink>`;
  assert.equal(parseLabels(xml).AwsSegmentMember, 'AWS');
  assert.equal(instanceName([{name: 'a_lab.xml'}, {name: 'amzn-20240930_htm.xml'}, {name: 'R1.xml'}]), 'amzn-20240930_htm.xml');
});

test('segments: newest figure wins, Q4 = FY − 9M, recon rows, and a resegmentation starts an old block', () => {
  // 2024 10-K (new basis A, B); 2024 Q3 10-Q (A, B); 2022 10-K (old basis A, C)
  const k24 = inst([
    {n: 'Revenues', v: 60, ctx: seg(FY(2024), 'AMember')}, {n: 'Revenues', v: 50, ctx: seg(FY(2024), 'BMember')},
    {n: 'Revenues', v: 55, ctx: seg(FY(2023), 'AMember')}, {n: 'Revenues', v: 40, ctx: seg(FY(2023), 'BMember')},
    {n: 'Revenues', v: -5, ctx: {...FY(2024), dims: {[CIA]: 'us-gaap:IntersegmentEliminationMember'}}},
    {n: 'Revenues', v: 105, ctx: FY(2024)}, {n: 'Revenues', v: 95, ctx: FY(2023)},
    {n: 'OperatingIncomeLoss', v: 12, ctx: seg(FY(2024), 'AMember')}, {n: 'OperatingIncomeLoss', v: 8, ctx: seg(FY(2024), 'BMember')},
    {n: 'OperatingIncomeLoss', v: -3, ctx: seg(FY(2024), 'CorporateNonSegmentMember')}, {n: 'OperatingIncomeLoss', v: 17, ctx: FY(2024)},
  ]);
  const q3 = inst([
    {n: 'Revenues', v: 44, ctx: seg(N9(2024), 'AMember')}, {n: 'Revenues', v: 36, ctx: seg(N9(2024), 'BMember')},
    {n: 'Revenues', v: 15, ctx: seg(Q(2024, 3), 'AMember')}, {n: 'Revenues', v: 12, ctx: seg(Q(2024, 3), 'BMember')},
  ]);
  const k22 = inst([
    {n: 'Revenues', v: 30, ctx: seg(FY(2022), 'AMember')}, {n: 'Revenues', v: 33, ctx: seg(FY(2022), 'CMember')},
    {n: 'Revenues', v: 99, ctx: seg(FY(2023), 'AMember')}, {n: 'Revenues', v: 63, ctx: FY(2022)},
  ]);
  const out = buildSegments([
    {form: '10-K', date: '2023-02-01', acc: 'k22', facts: parseInstance(k22)},
    {form: '10-Q', date: '2024-10-30', acc: 'q3', facts: parseInstance(q3)},
    {form: '10-K', date: '2025-02-01', acc: 'k24', facts: parseInstance(k24)},
  ], {AMember: 'Alpha'});
  const main = out.seg.main;
  assert.deepEqual(main.basis, ['Alpha', 'B']);
  const revA = main.rows.find(r => r.c === 'Revenues' && r.role === 'seg' && r.m === 'a');
  assert.equal(revA.A['2023-12-31'], 55);            // the 2024 10-K's recast figure, not the old 99
  assert.equal(revA.Q['2024-12-31'], 16);            // 60 − 44
  assert.deepEqual(revA.q4, ['2024-12-31']);
  assert.ok(main.rows.some(r => r.role === 'interTotal' && r.c === 'Revenues'));
  assert.ok(main.rows.some(r => r.role === 'recon' && r.c === 'OperatingIncomeLoss' && /Corporate/i.test(r.name)));
  assert.equal(out.seg.profit.c, 'OperatingIncomeLoss');
  // Old basis: only 2022, the year the new basis doesn't cover
  assert.equal(out.seg.old.length, 1);
  assert.deepEqual(out.seg.old[0].ends.A, ['2022-12-31']);
  { const g = tieGaps(main); assert.deepEqual([...g], []); assert.equal(g.tested, 3); }
});

test('reconciliation gaps go to checks; product groups tie', () => {
  const k = inst([
    {n: 'Revenues', v: 60, ctx: seg(FY(2024), 'AMember')}, {n: 'Revenues', v: 50, ctx: seg(FY(2024), 'BMember')}, {n: 'Revenues', v: 120, ctx: FY(2024)},
    {n: 'RevenueFromContractWithCustomerExcludingAssessedTax', v: 70, ctx: {...FY(2024), dims: {[PROD]: 'x:GoodsMember'}}},
    {n: 'RevenueFromContractWithCustomerExcludingAssessedTax', v: 50, ctx: {...FY(2024), dims: {[PROD]: 'x:ServicesMember'}}},
    {n: 'RevenueFromContractWithCustomerExcludingAssessedTax', v: 20, ctx: {...FY(2024), dims: {[PROD]: 'x:SubscriptionsMember'}}},
    {n: 'RevenueFromContractWithCustomerExcludingAssessedTax', v: 120, ctx: FY(2024)},
  ]);
  const out = buildSegments([{form: '10-K', date: '2025-02-01', acc: 'k', facts: parseInstance(k)}]);
  const gaps = tieGaps(out.seg.main);
  assert.equal(gaps.length, 1); assert.equal(gaps[0].diff, -10);
  const g = Object.values(out.prod.groups)[0];
  assert.deepEqual(g.groups[0].sort(), ['goods', 'services']);
  assert.deepEqual(g.loose, ['subscriptions']);
});

test('kinds and subsets', () => {
  assert.equal(kindOf('OperatingIncomeLoss', {u: 'USD'}), 'profit');
  assert.equal(kindOf('GrossProfit', {u: 'USD'}), 'profit');
  assert.equal(kindOf('CostOfRevenue', {u: 'USD'}), 'expense');
  assert.equal(kindOf('InterestIncomeExpenseNet', {u: 'USD'}), 'revcomp');
  assert.equal(kindOf('Revenue', {u: 'CAD'}), 'revenue');
  assert.equal(kindOf('ShipmentsTons', {u: 'ton'}), 'kpi');
  assert.deepEqual(tieSubset([5, 3, 2, 9], 10), [0, 1, 2]);
});

test('one reportable segment: undimensioned lines, flagged as one', () => {
  const k = inst([{n: 'Revenues', v: 100, ctx: FY(2024)}, {n: 'CostOfRevenue', v: 60, ctx: FY(2024)}, {n: 'Goodwill', v: 5, ctx: FY(2024)}]);
  const out = buildSegments([{form: '10-K', date: '2025-02-01', acc: 'k', facts: parseInstance(k)}]);
  assert.equal(out.seg.one, true); assert.equal(out.seg.untagged, true);
  assert.deepEqual(out.seg.main.rows.map(r => r.c).sort(), ['CostOfRevenue', 'Revenues']);
});

// ---- the page's view of the segments (Dec 2026: banks showed only their product tables)
const P2 = {annual: [{key: 'FY24', end: '2024-12-31'}, {key: 'FY25', end: '2025-12-31'}], quarters: [], ltm: null, prevOf: {FY25: 'FY24'}};
const row = (c, m, role, A, extra = {}) => ({c, m, role, name: m, label: c, u: 'USD', kind: kindOf(c, {u: 'USD'}), A, Q: {}, I: {}, ...extra});

test('the saved segments (basis under .seg, products and regions beside it) read as one flat object', () => {
  const saved = {read: [], seg: {main: {basis: ['A', 'B']}, revenue: 'Revenues', profit: {c: 'X'}}, prod: {rows: [1]}, parser: 49};
  const f = flatSegments(saved);
  assert.deepEqual(f.main.basis, ['A', 'B']);
  assert.equal(f.revenue, 'Revenues');
  assert.deepEqual(f.prod.rows, [1]);
  assert.equal(f.geo, null);
  assert.equal(flatSegments(null), null);
  const flat = {main: {basis: ['A']}, one: true};
  assert.equal(flatSegments(flat), flat);
});

test('segment revenue is the line that ties to the income statement (AXP: net of interest expense, not contract revenue)', () => {
  const block = {basis: ['US', 'Intl'], rows: [
    row('RevenueFromContractWithCustomerExcludingAssessedTax', 'US', 'seg', {'2024-12-31': 30, '2025-12-31': 33}),
    row('RevenueFromContractWithCustomerExcludingAssessedTax', 'Intl', 'seg', {'2024-12-31': 10, '2025-12-31': 11}),
    row('RevenueFromContractWithCustomerExcludingAssessedTax', null, 'total', {'2024-12-31': 40, '2025-12-31': 44}),
    row('RevenuesNetOfInterestExpense', 'US', 'seg', {'2024-12-31': 60, '2025-12-31': 66}),
    row('RevenuesNetOfInterestExpense', 'Intl', 'seg', {'2024-12-31': 20, '2025-12-31': 22}),
    row('RevenuesNetOfInterestExpense', null, 'total', {'2024-12-31': 80, '2025-12-31': 88})]};
  const isLine = {FY24: {v: 80}, FY25: {v: 88}};
  assert.equal(revenueConcept(block, P2, isLine, 'RevenueFromContractWithCustomerExcludingAssessedTax'), 'RevenuesNetOfInterestExpense');
  // when the reader's pick already ties, it stays
  assert.equal(revenueConcept(block, P2, {FY24: {v: 40}, FY25: {v: 44}}, 'RevenueFromContractWithCustomerExcludingAssessedTax'), 'RevenueFromContractWithCustomerExcludingAssessedTax');
  // insurers keep premiums
  assert.equal(revenueConcept(block, P2, isLine, 'PremiumsEarnedNet'), 'PremiumsEarnedNet');
});

test('reconciling rows: a renamed member is one line, a member tagged twice with the same figures is counted once', () => {
  const block = {basis: ['A', 'B'], rows: [
    row('Revenues', 'A', 'seg', {'2024-12-31': 10, '2025-12-31': 12}),
    row('Revenues', 'B', 'seg', {'2024-12-31': 5, '2025-12-31': 6}),
    {...row('Revenues', 'CorpOld', 'recon', {'2024-12-31': 1}), name: 'Corporate'},
    {...row('Revenues', 'CorpNew', 'recon', {'2025-12-31': 2}), name: 'Corporate'},
    {...row('Revenues', 'CorpDup', 'recon', {'2025-12-31': 2}), name: 'Corporate and other (outside the segments)'},
    row('Revenues', null, 'total', {'2024-12-31': 16, '2025-12-31': 20})]};
  const v = segmentView(block, P2, {revenue: 'Revenues'});
  const labels = v.specs.revenue.filter(r => r[1]).map(r => r[0]);
  assert.equal(labels.filter(l => /^Corporate/.test(l)).length, 1);
  const sum = v.specs.revenue.find(r => r[0] === 'Segments + reconciling items');
  assert.deepEqual([v.lines[sum[1]].FY24.v, v.lines[sum[1]].FY25.v], [16, 20]);
});

test('a ratio tagged by segment is never added up across quarters for the LTM', () => {
  const P = {annual: [], quarters: ['03-31', '06-30', '09-30', '12-31'].map((d, i) => ({key: 'q' + i, end: '2025-' + d})), prevOf: {}};
  P.ltm = {key: 'LTM', qs: ['q0', 'q1', 'q2', 'q3']};
  const Q = {'2025-03-31': 0.2, '2025-06-30': 0.21, '2025-09-30': 0.22, '2025-12-31': 0.2};
  assert.equal(periodValues({A: {}, Q, I: {}, u: 'pure'}, P).LTM, undefined);
  assert.equal(periodValues({A: {}, Q, I: {}, u: 'USD'}, P).LTM.v.toFixed(2), '0.83');
});

test('products: no % of total when costs are netted inside the total (JPM card income)', () => {
  const block = {rows: [
    row('CardIncome', 'Interchange', 'seg', {'2024-12-31': 36, '2025-12-31': 39}),
    row('CardIncome', 'Rewards', 'seg', {'2024-12-31': -31, '2025-12-31': -33}),
    row('CardIncome', null, 'total', {'2024-12-31': 5, '2025-12-31': 6})]};
  block.groups = {'CardIncome|USD': {groups: [['Interchange', 'Rewards']], loose: []}};
  const t = breakdownView(block, P2).tables[0];
  assert.ok(!t.spec.some(r => r[0] === '+% of total'));
  assert.match(t.note, /netted/);
  assert.equal(shortName('JPMORGAN CHASE & CO'), 'JPMorgan Chase');
});

test('a prior period tagged only as an operating segment, with no intersegment then, is external revenue (Rayonier)', () => {
  const OPS = {[CIA]: 'srt:OperatingSegmentsMember'}, INTER = {[CIA]: 'srt:IntersegmentEliminationMember'};
  const q = inst([
    // 2026: gross, intersegment and external per segment
    {n: 'Revenues', v: 107, ctx: seg(Q(2026, 3), 'TimberMember', OPS)}, {n: 'Revenues', v: -10, ctx: seg(Q(2026, 3), 'TimberMember', INTER)},
    {n: 'Revenues', v: 97, ctx: seg(Q(2026, 3), 'TimberMember')},
    {n: 'Revenues', v: 208, ctx: seg(Q(2026, 3), 'LandMember', OPS)}, {n: 'Revenues', v: 208, ctx: seg(Q(2026, 3), 'LandMember')},
    {n: 'Revenues', v: -10, ctx: {...Q(2026, 3), dims: INTER}}, {n: 'Revenues', v: 305, ctx: Q(2026, 3)},
    // 2025 comparative: tagged only as an operating segment, no intersegment yet
    {n: 'Revenues', v: 67, ctx: seg(Q(2025, 3), 'TimberMember', OPS)},
    {n: 'Revenues', v: 91, ctx: seg(Q(2025, 3), 'LandMember')}, {n: 'Revenues', v: 158, ctx: Q(2025, 3)},
  ]);
  const main = buildSegments([{form: '10-Q', date: '2026-11-01', acc: 'q', facts: parseInstance(q)}]).seg.main;
  const ext = main.rows.find(r => r.c === 'Revenues' && r.role === 'seg' && r.m === 'timber');
  assert.equal(ext.Q['2026-09-30'], 97);
  assert.equal(ext.Q['2025-09-30'], 67);
  assert.equal(main.rows.find(r => r.role === 'gross' && r.m === 'timber').Q['2026-09-30'], 107);
  assert.deepEqual([...tieGaps(main)], []);
});

test('a member outside the block\'s segments is not added into the tie (Berkshire)', () => {
  const row = (role, m, v) => ({c: 'Revenues', u: 'USD', role, m, kind: 'revenue', label: 'Revenues', A: {}, Q: {'2026-09-30': v}, I: {}});
  const block = {keys: ['rail', 'ins'], rows: [row('total', null, 105), row('seg', 'rail', 7), row('seg', 'ins', 98), row('seg', 'inscorpother', 99)]};
  assert.deepEqual([...tieGaps(block)], []);
  assert.equal(tieGaps({...block, keys: undefined}).length, 1);
});

test('eliminations tagged both as intersegment and as consolidation eliminations are one line (Janus)', () => {
  const INTER = {[CIA]: 'srt:IntersegmentEliminationMember'}, ELIM = {[CIA]: 'srt:ConsolidationEliminationsMember'};
  const k = inst([
    {n: 'Revenues', v: 100, ctx: seg(FY(2025), 'NorthAmericaMember')}, {n: 'Revenues', v: 20, ctx: seg(FY(2025), 'InternationalMember')},
    {n: 'Revenues', v: 90, ctx: seg(FY(2024), 'NorthAmericaMember')}, {n: 'Revenues', v: 18, ctx: seg(FY(2024), 'InternationalMember')},
    {n: 'Revenues', v: 80, ctx: seg(FY(2023), 'NorthAmericaMember')}, {n: 'Revenues', v: 15, ctx: seg(FY(2023), 'InternationalMember')},
    {n: 'Revenues', v: -3, ctx: {...FY(2025), dims: INTER}}, {n: 'Revenues', v: -2, ctx: {...FY(2024), dims: INTER}}, {n: 'Revenues', v: -1, ctx: {...FY(2023), dims: INTER}},
    // the same eliminations again, but a different (stray) figure for the latest year
    {n: 'Revenues', v: -6, ctx: {...FY(2025), dims: ELIM}}, {n: 'Revenues', v: -2, ctx: {...FY(2024), dims: ELIM}}, {n: 'Revenues', v: -1, ctx: {...FY(2023), dims: ELIM}},
    {n: 'Revenues', v: 117, ctx: FY(2025)}, {n: 'Revenues', v: 106, ctx: FY(2024)}, {n: 'Revenues', v: 94, ctx: FY(2023)},
  ]);
  const main = buildSegments([{form: '10-K', date: '2026-02-20', acc: 'k', facts: parseInstance(k)}]).seg.main;
  assert.equal(main.rows.filter(r => r.c === 'Revenues' && /^(recon|interTotal)$/.test(r.role)).length, 1);
  assert.equal(main.rows.find(r => r.role === 'interTotal').A['2025-12-31'], -3);
  assert.deepEqual([...tieGaps(main)], []);
});
