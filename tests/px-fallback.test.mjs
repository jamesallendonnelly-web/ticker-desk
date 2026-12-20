import test from 'node:test';
import assert from 'node:assert/strict';
import {pick, secondary, run, urls, validTicker} from '../scripts/px-fallback.mjs';

const NOW = new Date('2026-12-12T12:00:00Z');
const STOOQ_HIST = 'Date,Open,High,Low,Close,Volume\n2026-12-10,7,8,7,7.9,100\n2026-12-11,7.5,7.7,7.0,7.58,100\n';
const STOOQ_Q = 'Symbol,Date,Time,Open,High,Low,Close,Volume\nQVCG.US,2026-12-11,22:59:59,7.5,7.7,7.0,7.58,100\n';
const NQ_HIST = JSON.stringify({data: {tradesTable: {rows: [{date: '12/11/2026', close: '$7.58'}, {date: '12/10/2026', close: '$7.90'}]}}});
const NQ_INFO = JSON.stringify({data: {primaryData: {lastSalePrice: '$7.58', lastTradeTimestamp: 'Dec 11, 2026 4:00 PM ET'}}});

test('Stooq answers first and every price is marked secondary', () => {
  const r = pick({stooqHist: STOOQ_HIST, stooqQuote: STOOQ_Q});
  assert.equal(r.price, 7.58); assert.equal(r.prev_close, 7.9); assert.equal(r.source, 'Stooq');
  assert.equal(r.secondary_price, true); assert.equal(r.asof, '2026-12-11'); assert.deepEqual(r.tried, ['Stooq: ok']);
});

test('Nasdaq is used when Stooq has no answer or no data', () => {
  const r = pick({stooqHist: null, nasdaqHist: NQ_HIST, nasdaqInfo: NQ_INFO});
  assert.equal(r.price, 7.58); assert.equal(r.source, 'Nasdaq'); assert.equal(r.secondary_price, true);
  assert.deepEqual(r.tried, ['Stooq: no answer', 'Nasdaq: ok']);
  assert.equal(pick({stooqHist: 'No data', nasdaqHist: NQ_HIST}).source, 'Nasdaq');
  // an after-hours print (7:59 PM ET) belongs to that New York trading day, not the next UTC date
  const late = JSON.stringify({data: {primaryData: {lastSalePrice: '$8.39', lastTradeTimestamp: 'Dec 11, 2026 7:59 PM ET'}}});
  assert.equal(pick({stooqHist: null, nasdaqHist: NQ_HIST, nasdaqInfo: late}).asof, '2026-12-11');
});

test('no source: a null price, still flagged, with what was tried', () => {
  const r = pick({stooqHist: null, nasdaqHist: '{"data":null}', nasdaqInfo: null});
  assert.equal(r.price, null); assert.equal(r.secondary_price, true); assert.match(r.error, /no secondary price/);
  assert.deepEqual(r.tried, ['Stooq: no answer', 'Nasdaq: no data']);
});

test('URLs: Stooq .us symbols, Nasdaq class shares with a dot, 14 days of history', () => {
  const u = urls('BRK-B', NOW);
  assert.equal(u.stooqQuote, 'https://stooq.com/q/l/?s=brk-b.us&f=sd2t2ohlcv&h&e=csv');
  assert.match(u.stooqHist, /s=brk-b\.us&i=d&d1=20261128$/);
  assert.match(u.nasdaqInfo, /\/quote\/BRK\.B\/info\?assetclass=stocks$/);
  assert.match(u.nasdaqHist, /fromdate=2026-11-28&todate=2026-12-12/);
  assert.ok(validTicker('QVCG') && validTicker('BRK-B'));
  assert.ok(!validTicker('RGS.AX') && !validTicker('a;rm -rf') && !validTicker(''));
});

test('fetch order: Stooq, then both Nasdaq calls only when Stooq fails; foreign tickers are skipped', async () => {
  const asked = [];
  const down = async u => { asked.push(u.split('/')[2]); return u.includes('nasdaq') ? (u.includes('/info') ? NQ_INFO : NQ_HIST) : null; };
  const r = await secondary('QVCG', down, NOW);
  assert.equal(r.source, 'Nasdaq'); assert.deepEqual(asked, ['stooq.com', 'api.nasdaq.com', 'api.nasdaq.com']);
  const all = await run(['qvcg', 'RGS.AX', 'QVCG'], down, NOW);
  assert.deepEqual(Object.keys(all), ['QVCG', 'RGS.AX']);
  assert.equal(all['RGS.AX'].price, null); assert.equal(all['RGS.AX'].secondary_price, true);
});
