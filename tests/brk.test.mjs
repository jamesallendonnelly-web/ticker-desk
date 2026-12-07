// Berkshire: figures it states only in its 10-K and 10-Q text (public/js/brk.js, docs/berkshire.md)
import test from 'node:test';
import assert from 'node:assert/strict';
import {afterTaxFromText, floatFromText} from '../public/js/brk.js';

// as htmlToText leaves the 10-K's MD&A table (2025 10-K)
const K = `Net earnings attributable to Berkshire shareholders for each of the past three years are disaggregated in the table that follows. Amounts are after deducting income taxes and exclude earnings attributable to noncontrolling interests (in millions).|2025|
2024|
2023|
Insurance – underwriting|$|7,258|
$|9,020|
$|5,428|
Insurance – investment income|
12,513|13,670|9,567|
BNSF|
5,476|5,031|5,087|
Berkshire Hathaway Energy ("BHE")|
3,979|3,730|2,331|
Manufacturing, service and retailing|
13,647|13,072|13,362|
Investment gains (losses)|
30,737|41,558|58,873|
Other-than-temporary impairment of investments in Kraft Heinz and Occidental|
(8,255|)|
–|–|
Other|
1,613|2,914|1,575|
Net earnings attributable to Berkshire shareholders|$|66,968|
$|88,995|
$|96,223|
Through our subsidiaries`;
const Q = `Net earnings attributable to Berkshire shareholders are disaggregated in the table that follows. Amounts are after deducting income taxes and exclude earnings attributable to noncontrolling interests (in millions).|Third Quarter|First Nine Months|2026|2025|2026|2025|
Insurance – underwriting|$|1,352|$|2,369|$|4,800|$|5,697|
Insurance – investment income|
2,734|
3,181|
8,472|
9,441|
BNSF|
1,729|
1,449|
4,664|
4,129|
Berkshire Hathaway Energy ("BHE")|
1,612|
1,489|
3,617|
3,288|
Manufacturing, service and retailing|
4,042|
3,616|
11,711|
10,277|
Investment gains (losses)|
9,407|
17,311|
20,851|
17,243|
Other-than-temporary impairment of investment in Kraft Heinz|
–|
–|
–|
(3,760|)|Other|
1,236|
1,381|
3,770|
1,454|
Net earnings attributable to Berkshire shareholders|$|22,112|$|30,796|$|57,885|$|47,769|`;

test('after-tax earnings by business from the 10-K: three years, each row adds to net earnings', () => {
  const a = afterTaxFromText(K);
  assert.deepEqual(a.cols.map(c => c.year), [2025, 2024, 2023]);
  assert.equal(a.rows.uw[0], 7258e6); assert.equal(a.rows.impair[0], -8255e6); assert.equal(a.rows.impair[1], 0);
  for (let i = 0; i < 3; i++) assert.equal(['uw', 'inv', 'bnsf', 'bhe', 'msr', 'gains', 'impair', 'other'].reduce((s, k) => s + a.rows[k][i], 0), a.rows.ni[i]);
});
test('after-tax earnings from a 10-Q: the quarter and the year to date, each with the year before', () => {
  const a = afterTaxFromText(Q);
  assert.deepEqual(a.cols, [{kind: 'Q', year: 2026, q: 3}, {kind: 'Q', year: 2025, q: 3}, {kind: 'YTD', year: 2026, q: 3}, {kind: 'YTD', year: 2025, q: 3}]);
  assert.deepEqual(a.rows.impair, [0, 0, 0, -3760e6]);
  assert.equal(a.rows.other[3], 1454e6); assert.equal(a.rows.ni[2], 57885e6);
});
test('float as the filing states it', () => {
  assert.deepEqual(floatFromText('Float was approximately $176 billion at December 31, 2025, $171 billion at December 31, 2024 and $169 billion at December 31, 2023. The cost'),
    [{end: '2025-12-31', v: 176e9}, {end: '2024-12-31', v: 171e9}, {end: '2023-12-31', v: 169e9}]);
  assert.deepEqual(floatFromText('Float was approximately $178.5 billion at September 30, 2026, an increase'), [{end: '2026-09-30', v: 178.5e9}]);
  assert.deepEqual(floatFromText('float has increased from approximately $138 billion at the end of 2020 to approximately $176 billion at the end of 2025.'),
    [{end: '2025-12-31', v: 176e9}, {end: '2020-12-31', v: 138e9}]);
  assert.equal(afterTaxFromText('no table here'), null);
});

test('pre-tax underwriting by group, 10-K years and 10-Q quarter and year to date', async () => {
  const {uwPretaxFromText} = await import('../public/js/brk.js');
  const K2 = `Underwriting results of our insurance businesses are summarized below (dollars in millions).|2025|
2024|
2023|
Pre-tax underwriting earnings:|
GEICO|$|6,824|
$|7,813|
$|3,635|
BH Primary|785|855|1,374|
BHRG|1,851|2,737|1,904|
Pre-tax underwriting earnings|9,460|11,405|6,913|
Income taxes|2,202|2,385|1,485|
Net underwriting earnings|$|7,258|$|9,020|$|5,428|`;
  const k = uwPretaxFromText(K2);
  assert.deepEqual(k.cols.map(c => c.year), [2025, 2024, 2023]);
  assert.deepEqual(k.rows.total, [9460e6, 11405e6, 6913e6]);
  assert.equal(k.rows.geico[0] + k.rows.primary[0] + k.rows.bhrg[0], k.rows.total[0]);
  const Q2 = `summarized below (dollars in millions).|Third Quarter|First Nine Months|2026|2025|2026|2025|
Pre-tax underwriting earnings:|GEICO|$|982|$|1,773|$|3,392|$|5,767|
BH Primary|119|506|868|425|
BHRG|582|884|1,868|1,227|
Pre-tax underwriting earnings|1,683|3,163|6,128|7,419|
Income taxes|331|794|1,328|1,722|`;
  const q = uwPretaxFromText(Q2);
  assert.deepEqual(q.cols.map(c => c.kind), ['Q', 'Q', 'YTD', 'YTD']);
  assert.deepEqual(q.rows.total, [1683e6, 3163e6, 6128e6, 7419e6]);
  assert.equal(uwPretaxFromText('no table here'), null);
});

test('stocks at cost and market: the total row of the equity securities note', async () => {
  const {eqGainsFromText} = await import('../public/js/brk.js');
  const T = `Investments in equity securities are summarized as follows (in millions).|Cost Basis|Net Unrealized Gains|Fair Value|
September 30, 2026|Banks, insurance and finance|$|15,357|$|70,511|$|85,868|
Consumer products|8,654|103,808|112,462|
Commercial, industrial and other|84,451|52,734|137,185|
|$|108,462|$|227,053|$|335,515|
December 31, 2025|Banks, insurance and finance|$|15,454|$|88,675|$|104,129|`;
  assert.deepEqual(eqGainsFromText(T), {end: '2026-09-30', cost: 108462e6, gains: 227053e6, fv: 335515e6});
  assert.equal(eqGainsFromText('nothing'), null);
});
