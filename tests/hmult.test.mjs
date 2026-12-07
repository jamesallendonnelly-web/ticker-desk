// Multiples by year in the company header (public/js/hmult.js) and the leverage limits read from filings (ops.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {headMultiples} from '../public/js/hmult.js';
import {covenantsFromText, capitalReqFromText, bdcCoverageFromText, premiumLimitFromText, creditAgreementLinks} from '../public/js/ops.js';
import {payoutOf} from '../public/js/forecast.js';
import {computeCtx} from '../public/js/compute.js';

const near = (a, b, tol = 1e-9) => assert.ok(Math.abs(a - b) < tol, `${a} vs ${b}`);

// A retailer whose year ends around January 31, with a 53-week year in FY2028. Earnings run at r a day, so any
// calendar year earns 365r (366r in a leap year) and any 52-week fiscal year 364r.
const r = 10;
const ends = {FY2023: '2024-02-03', FY2024: '2025-02-01', FY2025: '2026-01-31', FY2026: '2027-01-30', FY2027: '2028-01-29', FY2028: '2029-02-03', FY2029: '2030-02-02'};
const weeks = {FY2023: 53, FY2024: 52, FY2025: 52, FY2026: 52, FY2027: 52, FY2028: 53, FY2029: 52};
const keys = Object.keys(ends), est = new Set(['FY2026', 'FY2027', 'FY2028', 'FY2029']);
const L = f => Object.fromEntries(keys.map(k => [k, {v: f(k)}]));
const retailer = {
  allAnnual: keys.filter(k => !est.has(k)).map(k => ({key: k, end: ends[k]})),
  estAnnual: keys.filter(k => est.has(k)).map(k => ({key: k, end: ends[k], est: true})),
  lines: {periodWeeks: L(k => weeks[k]), ebitda: L(k => weeks[k] * 7 * r), eps: L(k => weeks[k] * 7 * r / 1000),
    dividends: L(() => 100), sharesDiluted: L(() => 100),
    // net debt falls by one a day: whatever date it's read at, it's on the line
    netDebt: L(k => 5000 - (Date.parse(ends[k]) - Date.parse('2024-01-01')) / 864e5)},
};

test('fiscal years: a 53-week year is scaled to 52 weeks', () => {
  const h = headMultiples(retailer, {price: 50, ev: 3640}, 'fy');
  assert.equal(h.cal, false);
  assert.deepEqual(h.cols.map(c => c.label), ['FY25A', 'FY26E', 'FY27E', 'FY28E']);
  const ev = h.rows.find(x => x.id === 'ev').vals;
  for (const v of ev) near(v, 3640 / (364 * r));          // every year, FY28's 53 weeks included, earns 364r
  assert.match(h.cols[3].note, /53 weeks/);
  near(h.rows.find(x => x.id === 'pe').vals[0], 50 / (364 * r / 1000));
  near(h.rows.find(x => x.id === 'dy').vals[0], 1 / 50);
});

test('calendar years are built from the fiscal years by days, and balances read at December 31', () => {
  const h = headMultiples(retailer, {price: 50, ev: 3650}, 'cy');
  assert.deepEqual(h.cols.map(c => c.label), ['CY25A', 'CY26E', 'CY27E', 'CY28E']);
  const ev = h.rows.find(x => x.id === 'ev').vals;
  near(ev[0], 3650 / (365 * r)); near(ev[1], 3650 / (365 * r)); near(ev[3], 3650 / (366 * r));   // 2028 is a leap year
  // net debt on December 31, 2026 sits on the straight line between the fiscal year ends around it
  const nd26 = 5000 - (Date.parse('2026-12-31') - Date.parse('2024-01-01')) / 864e5;
  near(h.lev.vals[1], nd26 / (365 * r), 1e-6);
  assert.match(h.cols[0].note, /CY25 = 1 month of FY24 \+ 11 months of FY25/);
  assert.match(h.cols[1].note, /FY26E/);
});

test('a December year end: calendar and fiscal years are the same', () => {
  const m = {allAnnual: [{key: 'FY2024', end: '2024-12-31'}, {key: 'FY2025', end: '2025-12-31'}],
    estAnnual: [2026, 2027, 2028].map(y => ({key: 'FY' + y, end: y + '-12-31', est: true})),
    lines: {ebitda: {FY2024: {v: 90}, FY2025: {v: -5}, FY2026: {v: 110}, FY2027: {v: 120}, FY2028: {v: 130}}, eps: {FY2025: {v: 2}}, netDebt: {FY2025: {v: 50}}}};
  const fy = headMultiples(m, {price: 20, ev: 1000}, 'fy'), cy = headMultiples(m, {price: 20, ev: 1000}, 'cy');
  assert.equal(fy.cal, true);
  assert.deepEqual(fy.cols.map(c => c.label), ['FY25A', 'FY26E', 'FY27E', 'FY28E']);
  assert.deepEqual(cy.cols.map(c => c.label), ['CY25A', 'CY26E', 'CY27E', 'CY28E']);
  assert.deepEqual(cy.rows, fy.rows);
  assert.equal(fy.rows[0].vals[0], false);                 // negative EBITDA: n/m
  assert.equal(fy.lev.vals[0], false);
  assert.equal(fy.rows[1].vals[0], 10);
});

test('covenants: the level the company must keep, not an incremental facility\'s test or a pricing grid', () => {
  const evc = covenantsFromText('In addition, the Amended Credit Agreement provides that the Company may increase the aggregate principal amount thereof by an additional amount equal to $100.0 million plus the amount that would result in the Company\'s First Lien Net Leverage Ratio (as defined in the Amended Credit Agreement) not exceeding 2.25 to 1.0, subject to certain conditions. In addition, the Amended Credit Agreement requires compliance with financial covenants related to Total Net Leverage Ratio, not to exceed 4.00 to 1.00, and Interest Coverage Ratio (as defined in the Amended Credit Agreement) with a minimum permitted ratio of 2.00 to 1.00 (calculated as set forth in the Amended Credit Agreement). Other text.');
  assert.equal(evc.lev.v, 4); assert.equal(evc.cover.v, 2); assert.equal(evc.lev.springing, false);
  const wrby = covenantsFromText('The 2024 Credit Facility contains a financial maintenance covenant which only applies while total borrowings exceed $30.0 million, which requires the Company to maintain a maximum consolidated senior net leverage ratio of 3:1. Next.');
  assert.equal(wrby.lev.v, 3); assert.equal(wrby.lev.springing, true);
  const tpb = covenantsFromText('Applicable Margin | Level | Historical Excess Availability | I | Greater than or equal to 66.66% | 1.75 % | The 2023 ABL Facility also requires the Company and its restricted subsidiaries to maintain a fixed charge coverage ratio of at least 1.00 to 1.00 as of the end of any four consecutive fiscal quarters if excess availability is less than the greater of (a) 12.5% of the line cap and (b) $9.4 million. Next.');
  assert.equal(tpb.cover.v, 1); assert.equal(tpb.cover.springing, true);
  const ryn = covenantsFromText('The most significant financial covenants are summarized below: Covenant Requirement | Actual Ratio | Covenant EBITDA to consolidated interest expense shall not be less than | 2.5 to 1 | 8.5 to 1 | Covenant debt to covenant net worth plus covenant debt shall not exceed | 65 | % | 28 | %. Next.');
  assert.equal(ryn.cover.v, 2.5); assert.equal(ryn.cap.v, 0.65);
  assert.ok(covenantsFromText('We are not subject to any financial covenants under the Notes. Next.').none);
  assert.ok(covenantsFromText('Our Credit Agreement requires us to maintain a specified net leverage ratio, which may require us to reduce our debt. Next.').unstated);
  const ca = covenantsFromText('7.15 Financial Covenant. During the continuance of a Covenant Compliance Event, permit the Consolidated Fixed Charge Coverage Ratio, calculated as of the last day of each quarter, to be less than 1.00 : 1.00. 7.16 Other. The Borrower shall not permit the Total Leverage Ratio as of the last day of any fiscal quarter to be greater than 3.50 to 1.00; provided, that if the Borrower consummates an Acquisition, the maximum shall be 4.00 to 1.00 for the four fiscal quarters following. Next.');
  assert.equal(ca.cover.v, 1); assert.equal(ca.cover.springing, true);
  assert.equal(ca.lev.v, 3.5); assert.equal(ca.lev.steps, undefined);   // a step up after an acquisition isn't a step down
  const mlm = covenantsFromText('Our revolving facility provides that our maximum Leverage Ratio (as defined in the revolving credit agreement) may not exceed 4.75:1.00 for the first three fiscal quarters ending after the closing date, 4.25:1.00 for the next three succeeding fiscal quarters and 3.75:1.00 thereafter. Next.');
  assert.deepEqual(mlm.lev.steps, [4.75, 4.25, 3.75]);
  assert.equal(covenantsFromText('Borrowings bear interest at SOFR plus an applicable margin of 1.25% to 1.90% depending on the Company\'s leverage ratio. Next.'), null);
});

test('a bank\'s CET1 requirement: as stated, else 4.5% + its stress capital buffer + any G-SIB surcharge', () => {
  const jpm = capitalReqFromText('Under the rules currently in effect, the Firm\'s GSIB surcharge, calculated as of December 31, 2025, would be 5.5% with an effective date of January 1, 2028. The Firm\'s Standardized CET1 capital ratio requirement, including regulatory buffers, was 11.5% as of September 30, 2026. Next.');
  assert.equal(jpm.how, 'stated'); near(jpm.v, 0.115);
  const cof = capitalReqFromText('Therefore, the Company\'s minimum capital requirements plus the standardized approach capital conservation buffer for CET1 capital, Tier 1 capital and total capital ratios under the stress capital buffer framework will remain at 9.0%, 10.5% and 12.5%, respectively, through January 1, 2028. Next.');
  near(cof.v, 0.09);
  const ally = capitalReqFromText('As of September 30, 2026, the stress capital buffer requirement for Ally was 2.6%. Next.');
  assert.equal(ally.how, 'built'); near(ally.v, 0.071);
  const gsib = capitalReqFromText('The Firm\'s SCB requirement is 3.0%. The CET1 requirement includes a GSIB surcharge of 4.5% as calculated under Method 2. Next.');
  near(gsib.v, 0.12);
});

test('a BDC\'s asset coverage floor and latest coverage; an insurer\'s premiums-to-surplus limit', () => {
  const b = bdcCoverageFromText('Under the 1940 Act we are permitted to borrow so long as our asset coverage ratio is at least 150% after such borrowing. The Company pays 1.50% of average gross assets that is above an asset coverage ratio of 200%. As of September 30, 2026, the Company\'s asset coverage was 188%. Next.');
  assert.equal(b.floor, 1.5); near(b.now, 1.88);
  const p = premiumLimitFromText('Although the ratio of written premiums to surplus that the regulators will allow is a function of a number of factors, regulators limit premiums to a multiple of the insurer\'s total surplus, generally 3 to 1 for property and casualty insurance. The combined premiums-to-surplus ratio for all of our insurance companies was 2.9 to 1 at December 31, 2025. Next.');
  assert.equal(p.limit, 3); assert.equal(p.now, 2.9);
});

test('dividends grow at the lower of the latest and the 3-year payout, so a cut isn\'t undone', () => {
  const H = (l, k) => ({dividends: {a: 220, b: 222, c: 56}, netIncome: {a: 317, b: 109, c: 272}})[l][k];
  near(payoutOf({allAnnual: [{key: 'a'}, {key: 'b'}, {key: 'c'}]}, H, 0), 56 / 272);
});

test('every kind of company gets its own row of multiples and leverage', () => {
  const fx = n => JSON.parse(readFileSync(new URL(`./fixtures/fc-${n}.json`, import.meta.url), 'utf8'));
  const want = {WRBY: ['EV / EBITDA', 'Net debt / EBITDA'], JPM: ['P / TBV', 'CET1 ratio'], PGR: ['P / TBV', 'Premiums / equity'], ARCC: ['P / NAV', 'Debt / equity']};
  for (const [n, [first, lev]] of Object.entries(want)) {
    const f = fx(n), co = {...f, filings: [], problems: []};
    if (!co.price) co.price = {last: 20, currency: 'USD'};
    const ctx = computeCtx(co, {view: '5y'});
    assert.ok(ctx.hm?.fy, n);
    assert.equal(ctx.hm.fy.rows[0].label, first, n);
    assert.equal(ctx.hm.fy.lev.label, lev, n);
    assert.equal(ctx.hm.fy.cols.length, 4, n);
    if (n === 'ARCC') assert.equal(ctx.hm.fy.limit.v, 1);   // no filing text in the fixture: the standard 200% floor
  }
});

test('credit agreements from the 10-K\'s exhibit index, newest first, any registrant\'s filing', () => {
  const html = `<table><tr><td>10.16</td><td>Credit Agreement, dated as of January 19, 2023, among the Company and Wells Fargo <a href="https://www.sec.gov/Archives/edgar/data/885639/000119312523010989/d428855dex101.htm">Exhibit 10.1</a></td></tr>
    <tr><td>10.17</td><td>Guaranty Agreement, dated as of January 19, 2023 <a href="https://www.sec.gov/Archives/edgar/data/885639/000119312523010989/d428855dex102.htm">x</a></td></tr>
    <tr><td>10.42</td><td>Amendment No .1 to Credit Agreement, entered into on May 9, 2025 <a href="https://www.sec.gov/Archives/edgar/data/885639/000119312525118325/d95999dex101.htm">Exhibit 10.1</a></td></tr></table>`;
  const l = creditAgreementLinks(html);
  assert.deepEqual(l.map(x => x.date), ['2025-05-09', '2023-01-19']);
  assert.equal(l[0].acc, '0001193125-25-118325'); assert.equal(l[0].cik, 885639); assert.equal(l[0].doc, 'd95999dex101.htm');
});

test('free cash flow yields, a 0% dividend yield for a company that pays none, and ratios from totals', () => {
  const m = {allAnnual: [{key: 'FY2025', end: '2025-12-31'}], estAnnual: [2026, 2027, 2028].map(y => ({key: 'FY' + y, end: y + '-12-31', est: true})),
    lines: {ebitda: {FY2025: {v: 200}, FY2026: {v: 220}, FY2027: {v: 240}, FY2028: {v: 260}},
      fcf: {FY2025: {v: 50}, FY2026: {v: 60}, FY2027: {v: 70}, FY2028: {v: 80}},
      interestExp: {FY2025: {v: 20}, FY2026: {v: 20}, FY2027: {v: 20}, FY2028: {v: 20}},
      sbc: {FY2025: {v: 10}, FY2026: {v: 10}, FY2027: {v: 10}, FY2028: {v: 10}},
      cfo: {FY2025: {v: 90}, FY2026: {v: 100}, FY2027: {v: 110}, FY2028: {v: 120}},
      netIncome: {FY2025: {v: 40}, FY2026: {v: 50}, FY2027: {v: 60}, FY2028: {v: 70}}}};
  const h = headMultiples(m, {price: 10, ev: 1500, mcap: 1000}, 'fy');
  const row = id => h.rows.find(x => x.id === id).vals;
  near(row('lfcf')[0], (50 - 10) / 1000);                    // burdened by stock-based compensation
  near(row('ufcf')[0], (50 - 10 + 20 * 0.75) / 1500);
  assert.deepEqual(row('dy'), [0, 0, 0, 0]);                 // a cash flow statement with no dividend line paid none
  near(row('pe')[1], 1000 / 50);                            // no EPS line: market cap ÷ net income
  // a bank: CET1 at the reported year's end from the 10-K, the latest quarter's dated only when that's all there is
  const b = {...m, lines: {...m.lines, fc_cet1Ratio: {FY2026: {v: 0.14}, FY2027: {v: 0.14}, FY2028: {v: 0.14}}}};
  const hb = headMultiples(b, {price: 10, mcap: 1000, kind: 'bank', terms: {}, cet1Now: {v: 0.14, end: '2026-09-30'}, cet1Fy: {v: 0.146, end: '2025-12-31'}}, 'fy');
  assert.deepEqual(hb.lev.vals, [0.146, 0.14, 0.14, 0.14]);
  assert.equal(hb.lev.at[0], null);
  const hb2 = headMultiples(b, {price: 10, mcap: 1000, kind: 'bank', terms: {}, cet1Now: {v: 0.14, end: '2026-09-30'}}, 'fy');
  assert.equal(hb2.lev.vals[0], 0.14); assert.equal(hb2.lev.at[0], '2026-09-30');
});

test('a price in another currency than the statements is converted at FRED\'s rate; class rates from the text', async () => {
  const {stmPrice} = await import('../public/js/compute.js');
  const {parseFx} = await import('../public/js/sources.js');
  const {classRatiosFromText, withTextRatios} = await import('../public/js/fdso.js');
  const cad = parseFx('observation_date,DEXCAUS\n2026-11-20,1.4300\n2026-11-23,1.4367\n2026-11-24,\n');
  assert.deepEqual(cad, {perUSD: 1.4367, date: '2026-11-23', series: 'DEXCAUS'});
  near(parseFx('observation_date,DEXUSEU\n2026-11-23,1.25\n').perUSD, 0.8);   // dollars per euro, turned round
  const co = {price: {last: 42.99, currency: 'USD', hi52: 50}, stm: {currency: 'CAD'}, fx: {from: 'USD', to: 'CAD', rate: 1.4367, date: '2026-11-23', series: 'DEXCAUS'}};
  const p = stmPrice(co);
  near(p.last, 42.99 * 1.4367); assert.equal(p.currency, 'CAD'); assert.equal(p.quoted.last, 42.99); near(p.hi52, 50 * 1.4367);
  assert.equal(stmPrice({...co, fx: null}), co.price);                 // no rate: the price as quoted
  assert.equal(stmPrice({...co, stm: {currency: 'USD'}}), co.price);
  const t = 'Each share of Class A common stock is convertible, at the option of the holder, into 1,500 shares of Class B common stock. Class B common stock possesses dividend rights equal to one-fifteen-hundredth.';
  assert.deepEqual(classRatiosFromText(t).map(x => [x.from, x.to, x.v]), [['A', 'B', 1500]]);
  const cap = withTextRatios({traded: 'CommonClassBMember', classes: [{cls: 'CommonClassAMember', shares: 480476}, {cls: 'CommonClassBMember', shares: 1.4038e9}], ratios: {}}, t, '2026-09-30');
  assert.equal(cap.ratios.CommonClassAMember.v, 1500);
  // a tagged rate wins over the text
  assert.equal(withTextRatios({traded: 'CommonClassAMember', classes: [{cls: 'CommonClassAMember'}, {cls: 'CommonClassBMember'}], ratios: {CommonClassBMember: {v: 0.8}}}, 'Each share of Class B common stock is convertible into one share of Class A common stock.', 'x').ratios.CommonClassBMember.v, 0.8);
});
