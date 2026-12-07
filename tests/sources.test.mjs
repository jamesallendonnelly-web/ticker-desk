import {test} from 'node:test';
import assert from 'node:assert/strict';
import {parseStooq, parseFred, parseFilingIndex, pickExhibits, materialKind, tzOffset} from '../public/js/sources.js';
import {stored} from '../lib/store.js';

test('Stooq daily CSV -> chart shape, with the latest quote on top', () => {
  const csv = 'Date,Open,High,Low,Close,Volume\n2026-11-24,1,1,1,100,10\n2026-11-25,1,1,1,110,10\n2026-11-26,1,1,1,121,10\n';
  const p = parseStooq(csv);
  assert.equal(p.last, 121); assert.equal(p.prevClose, 110); assert.ok(Math.abs(p.chgPct - 0.1) < 1e-12);
  assert.equal(p.series.length, 3); assert.equal(p.source, 'Stooq'); assert.equal(p.hi52, 121); assert.equal(p.lo52, 100);
  // Quote for a later day: appended, previous close is the last daily close
  const q = 'Symbol,Date,Time,Open,High,Low,Close,Volume\nCVNA.US,2026-11-27,19:00:09,1,1,1,133.1,5\n';
  const p2 = parseStooq(csv, q);
  assert.equal(p2.last, 133.1); assert.equal(p2.prevClose, 121); assert.equal(p2.series.length, 4);
  assert.equal(new Date(p2.ts).toISOString(), '2026-11-27T18:00:09.000Z');   // Warsaw is UTC+1 in November
  // Quote with no data is ignored
  assert.equal(parseStooq(csv, 'Symbol,Date,Time,Open,High,Low,Close,Volume\nX.US,N/D,N/D,N/D,N/D,N/D,N/D,N/D').last, 121);
  assert.equal(parseStooq('No data'), null);
});

test('time zone offset', () => {
  assert.equal(tzOffset(Date.parse('2026-01-15T12:00:00Z'), 'Europe/Warsaw'), 60);
  assert.equal(tzOffset(Date.parse('2026-07-15T12:00:00Z'), 'Europe/Warsaw'), 120);
});

test('FRED DGS10 CSV -> latest yield, skipping missing days', () => {
  const r = parseFred('observation_date,DGS10\n2026-11-24,4.12\n2026-11-25,4.08\n2026-11-26,.\n');
  assert.deepEqual(r, {rf: 0.0408, date: '2026-11-25'});
  assert.equal(parseFred('observation_date,DGS10\n'), null);
});

test('SEC filing index -> 99-series exhibits', () => {
  const html = `<html><body><table class="tableFile" summary="Document Format Files">
  <tr><th scope="col">Seq</th><th scope="col">Description</th><th scope="col">Document</th><th scope="col">Type</th><th scope="col">Size</th></tr>
  <tr class="blueRow"><td scope="row">1</td><td scope="row">8-K</td><td scope="row"><a href="/ix?doc=/Archives/edgar/data/1690820/000169082026000066/cvna-20261028.htm">cvna-20261028.htm</a></td><td scope="row">8-K</td><td scope="row">30000</td></tr>
  <tr><td scope="row">2</td><td scope="row">SHAREHOLDER LETTER</td><td scope="row"><a href="/Archives/edgar/data/1690820/000169082026000066/ex991.htm">ex991.htm</a></td><td scope="row">EX-99.1</td><td scope="row">90000</td></tr>
  <tr><td scope="row">3</td><td scope="row">EX-99.2</td><td scope="row"><a href="/Archives/edgar/data/1690820/000169082026000066/ex992.pdf">ex992.pdf</a></td><td scope="row">EX-99.2</td><td scope="row">90000</td></tr>
  <tr><td scope="row">4</td><td scope="row">GRAPHIC</td><td scope="row"><a href="/Archives/edgar/data/1690820/000169082026000066/img1.jpg">img1.jpg</a></td><td scope="row">GRAPHIC</td><td scope="row">9000</td></tr>
  </table></body></html>`;
  const docs = parseFilingIndex(html);
  assert.equal(docs.length, 4);
  assert.equal(docs[0].url, 'https://www.sec.gov/Archives/edgar/data/1690820/000169082026000066/cvna-20261028.htm');
  const ex = pickExhibits(docs);
  assert.deepEqual(ex.map(e => [e.type, e.label]), [['EX-99.1', 'Shareholder letter'], ['EX-99.2', 'Exhibit 99.2']]);
  assert.equal(materialKind('2.02,9.01'), 'Results');
  assert.equal(materialKind('7.01,9.01'), 'Investor material');
  assert.equal(materialKind('5.07'), null);
});

// A fake KV and context for the saved-data layer
function fakeKV() { const m = new Map(); return {m,
  async getWithMetadata(k) { const x = m.get(k); return x ? {value: x.v, metadata: x.md} : {value: null, metadata: null}; },
  async put(k, v, o) { m.set(k, {v, md: o.metadata}); }}; }
function ctx(url, kv) { const waits = []; return {waits, request: new Request(url), env: {TD: kv}, waitUntil: p => waits.push(p)}; }
const body = s => new TextEncoder().encode(s).buffer;

test('saved data: first load fetches and saves; next load reads the saved copy; fresh refetches', async () => {
  const kv = fakeKV(); let calls = 0;
  const load = async () => ({body: body('{"n":' + (++calls) + '}'), type: 'application/json', source: 'SEC'});
  let c = ctx('https://x/api/sec?f=facts&cik=1', kv);
  let r = await stored(c, 'k', 3600, load); await Promise.all(c.waits);
  assert.equal(r.headers.get('x-store'), 'fresh'); assert.equal(await r.text(), '{"n":1}'); assert.equal(r.headers.get('x-source'), 'SEC');
  c = ctx('https://x/api/sec?f=facts&cik=1', kv);
  r = await stored(c, 'k', 3600, load);
  assert.equal(r.headers.get('x-store'), 'kv'); assert.equal(await r.text(), '{"n":1}'); assert.equal(calls, 1);
  c = ctx('https://x/api/sec?f=facts&cik=1&fresh=1', kv);
  r = await stored(c, 'k', 3600, load); await Promise.all(c.waits);
  assert.equal(await r.text(), '{"n":2}');
  // Stale copy: served at once, refreshed in the background
  kv.m.get('k').md.t -= 7200 * 1000;
  c = ctx('https://x/api/sec?f=facts&cik=1', kv);
  r = await stored(c, 'k', 3600, load); assert.equal(await r.text(), '{"n":2}'); await Promise.all(c.waits);
  assert.equal(calls, 3); assert.equal(new TextDecoder().decode(kv.m.get('k').v), '{"n":3}');
  // Source down on a fresh request: the saved copy still answers
  c = ctx('https://x/api/sec?f=facts&cik=1&fresh=1', kv);
  r = await stored(c, 'k', 3600, async () => ({error: 'http 403', status: 403}));
  assert.equal(r.headers.get('x-store'), 'stale'); assert.equal(await r.text(), '{"n":3}');
  // Nothing saved and source down: 502
  c = ctx('https://x/api/sec?f=facts&cik=2', kv);
  r = await stored(c, 'other', 3600, async () => ({error: 'http 403', status: 403}));
  assert.equal(r.status, 502);
});

import {parseNasdaq, parseTreasury} from '../public/js/sources.js';
test('Nasdaq historical + info -> chart shape', () => {
  const hist = {data: {tradesTable: {rows: [
    {date: '11/26/2026', close: '$1,210.00'}, {date: '11/25/2026', close: '$1,100.00'}, {date: '11/24/2026', close: '$1,000.00'}]}}};
  const p = parseNasdaq(hist);
  assert.equal(p.last, 1210); assert.equal(p.prevClose, 1100); assert.equal(p.series.length, 3); assert.equal(p.source, 'Nasdaq');
  const info = {data: {companyName: 'Carvana Co. Class A Common Stock', primaryData: {lastSalePrice: '$1,250.50', lastTradeTimestamp: 'Nov 27, 2026 4:00 PM ET'}}};
  const p2 = parseNasdaq(hist, info);
  assert.equal(p2.last, 1250.5); assert.equal(p2.prevClose, 1210); assert.equal(new Date(p2.ts).toISOString(), '2026-11-27T21:00:00.000Z');
  assert.equal(parseNasdaq({data: null}), null);
});
test('Treasury yield curve CSV -> latest 10-year', () => {
  const csv = '"Date","1 Mo","2 Mo","10 Yr","30 Yr"\n11/26/2026,4.30,4.31,4.07,4.60\n11/25/2026,4.31,4.32,4.10,4.62\n';
  assert.deepEqual(parseTreasury(csv), {rf: 0.0407, date: '2026-11-26'});
  assert.equal(parseTreasury('Date,1 Mo\n'), null);
});
