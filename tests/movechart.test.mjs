import test from 'node:test';
import assert from 'node:assert/strict';
import {rangeStart, rebase, alignTo, bigMoves, filingEvents, reasonFor, quarterFor, sectorEtf} from '../public/js/movechart.js';
import {parseForm4, insiderBuckets} from '../public/js/text.js';

const D = s => Date.parse(s + 'T00:00:00Z');
// Business days from a start date with a daily return function
function walk(from, n, f, start = 100) {
  const out = []; let v = start; const d = new Date(D(from));
  while (out.length < n) { if (![0, 6].includes(d.getUTCDay())) { const k = d.toISOString().slice(0, 10); v *= 1 + f(k, out.length); out.push([D(k), v]); } d.setUTCDate(d.getUTCDate() + 1); }
  return out;
}

test('range starts: YTD from Jan 1, months and years back from the last close', () => {
  const t1 = D('2026-12-04');
  assert.equal(rangeStart('ytd', t1), D('2026-01-01'));
  assert.equal(rangeStart('3m', t1), D('2026-09-04'));
  assert.equal(rangeStart('1y', t1), D('2025-12-04'));
  assert.equal(rangeStart('5y', t1), D('2021-12-04'));
  assert.equal(rangeStart('max', t1), -Infinity);
  assert.deepEqual(rebase([[D('1999-01-04'), 10], [D('2026-12-04'), 25]], rangeStart('max', t1)).map(x => x[1]), [0, 1.5], 'Max starts at the first close');
});

test('rebase starts at 0% from the last close on or before the range start (YTD: prior year-end close)', () => {
  const s = [[D('2025-12-30'), 90], [D('2025-12-31'), 100], [D('2026-01-02'), 110], [D('2026-01-05'), 120]];
  const r = rebase(s, D('2026-01-01'));
  assert.equal(r[0][0], D('2025-12-31')); assert.equal(r[0][1], 0);
  assert.ok(Math.abs(r[2][1] - 0.2) < 1e-12);
  // a benchmark with a missing day takes the prior close
  assert.deepEqual(alignTo([D('2026-01-02'), D('2026-01-05')], [[D('2026-01-02'), 5]]), [5, 5]);
});

test('big moves: excess over the S&P 500, market-wide days ignored, nearby days one event', () => {
  const jump = {'2026-03-10': 0.09, '2026-03-11': 0.05, '2026-06-02': -0.08, '2026-08-03': 0.05};
  const mkt = {'2026-08-03': 0.05};   // a market-wide day: the stock only kept pace
  const wig = i => (i % 2 ? 0.004 : -0.004);
  const s = walk('2026-01-02', 230, (k, i) => wig(i) + (jump[k] || 0));
  const b = walk('2026-01-02', 230, (k, i) => wig(i) * 0.5 + (mkt[k] || 0));
  const m = bigMoves(s, b, D('2026-01-01'), 5);
  const days = m.map(x => new Date(x.t).toISOString().slice(0, 10)).sort();
  assert.deepEqual(days, ['2026-03-10', '2026-06-02']);
  assert.ok(m.find(x => x.ex < 0).ret < -0.07);
});

test('reasons: results first, filed up to 4 days before the move; quarter and items read', () => {
  const ev = filingEvents([
    {form: '8-K', date: '2026-11-04', acc: '0001-26-1', doc: 'a.htm', items: '2.02,9.01'},
    {form: '10-Q', date: '2026-11-04', acc: '0001-26-2', doc: 'q.htm', period: '2026-09-30'},
    {form: '8-K', date: '2026-08-21', acc: '0001-26-3', doc: 'b.htm', items: '2.01,9.01'},
    {form: '4', date: '2026-08-21', acc: '0001-26-4', doc: 'f.xml'},
  ], '916076', {});
  const r1 = reasonFor({t: D('2026-11-05')}, ev);
  assert.equal(r1.kind, 'results');
  assert.match(r1.url, /^https:\/\/www\.sec\.gov\/Archives\/edgar\/data\/916076\/0001261\/a\.htm$/);
  assert.equal(reasonFor({t: D('2026-08-24')}, ev).label, 'Completed an acquisition or sale');
  assert.equal(reasonFor({t: D('2026-10-01')}, ev), null);
  assert.equal(quarterFor('2026-11-04', [{key: 'Q2-2026', end: '2026-06-30'}, {key: 'Q3-2026', end: '2026-09-30'}]).key, 'Q3-2026');
});

test('sector ETF from the SEC industry code', () => {
  assert.equal(sectorEtf(1400).sym, 'XLB');   // MLM: mining, quarrying of nonmetallic minerals
  assert.equal(sectorEtf(6021).sym, 'XLF');
  assert.equal(sectorEtf(6798).sym, 'XLRE');
  assert.equal(sectorEtf(7372).sym, 'XLK');
  assert.equal(sectorEtf(5812).sym, 'XLY');
  assert.equal(sectorEtf(null), null);
});

test('Form 4: a sale on the day of an option exercise is flagged and left out of the dollars', () => {
  const x = `<ownershipDocument><reportingOwner><reportingOwnerId><rptOwnerName>Doe Jane</rptOwnerName></reportingOwnerId>
    <reportingOwnerRelationship><isOfficer>1</isOfficer><officerTitle>CFO</officerTitle></reportingOwnerRelationship></reportingOwner>
    <nonDerivativeTable>
      <nonDerivativeTransaction><transactionDate><value>2026-05-01</value></transactionDate><transactionCoding><transactionCode>M</transactionCode></transactionCoding><transactionAmounts><transactionShares><value>1000</value></transactionShares><transactionPricePerShare><value>50</value></transactionPricePerShare></transactionAmounts></nonDerivativeTransaction>
      <nonDerivativeTransaction><transactionDate><value>2026-05-01</value></transactionDate><transactionCoding><transactionCode>S</transactionCode></transactionCoding><transactionAmounts><transactionShares><value>1000</value></transactionShares><transactionPricePerShare><value>200</value></transactionPricePerShare></transactionAmounts></nonDerivativeTransaction>
      <nonDerivativeTransaction><transactionDate><value>2026-06-01</value></transactionDate><transactionCoding><transactionCode>S</transactionCode></transactionCoding><transactionAmounts><transactionShares><value>500</value></transactionShares><transactionPricePerShare><value>210</value></transactionPricePerShare></transactionAmounts></nonDerivativeTransaction>
      <nonDerivativeTransaction><transactionDate><value>2026-06-02</value></transactionDate><transactionCoding><transactionCode>G</transactionCode></transactionCoding><transactionAmounts><transactionShares><value>300</value></transactionShares><transactionPricePerShare><value>0</value></transactionPricePerShare></transactionAmounts></nonDerivativeTransaction>
    </nonDerivativeTable></ownershipDocument>`;
  const t = parseForm4(x);
  assert.equal(t.length, 2);
  assert.equal(t[0].ex, true); assert.equal(t[1].ex, undefined);
  const b = insiderBuckets(t, D('2026-01-01'), D('2026-12-31'), 12);
  assert.equal(b.sell, 105000); assert.equal(b.ns, 1);
  assert.equal(b.exS, 200000); assert.equal(b.nex, 1);
});
