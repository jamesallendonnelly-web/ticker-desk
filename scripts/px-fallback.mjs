#!/usr/bin/env node
// Secondary prices for James's Saturday routines (net-net screen, special situations) when the IBKR session
// has expired. IBKR stays the primary source: run this only for the tickers IBKR could not price because of an
// authentication or session error. Order: Stooq, then Nasdaq (the same feeds and parsers as /api/px).
// Every price returned carries secondary_price: true so the routine can mark it in its output.
// US listings only (BRK-B style class shares are fine); exchange-suffixed tickers (RGS.AX) are skipped.
//
// Usage: node scripts/px-fallback.mjs QVCG BRK-B SEER        (or: --file tickers.txt, one per line)
// Prints {"QVCG": {"price": 7.1, "prev_close": 7.58, "asof": "2026-12-11", "source": "Nasdaq",
//         "secondary_price": true, "tried": ["Stooq: ...", "Nasdaq: ok"]}, "X": {"price": null, ...}}
// Note (Dec 17, 2026): Stooq closes connections from Claude's cloud containers, so Nasdaq usually answers there.
import {execFile} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {parseStooq, parseNasdaq} from '../public/js/sources.js';

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36';
const NASDAQ_H = ['-H', 'Accept: application/json, text/plain, */*', '-H', 'Origin: https://www.nasdaq.com', '-H', 'Referer: https://www.nasdaq.com/'];
const ymd = d => d.toISOString().slice(0, 10);
// The trading day in New York (an after-hours print at 7:59 PM ET is still that day, not the next UTC day).
const nyDay = ts => new Intl.DateTimeFormat('en-CA', {timeZone: 'America/New_York'}).format(new Date(ts));

export const validTicker = t => /^[A-Z][A-Z0-9]{0,9}(-[A-Z0-9]{1,3})?$/.test(t);

// The URLs to ask, for one ticker and a run date (14 days of history so a quote can be checked against closes).
export function urls(t, now = new Date()) {
  const d1 = new Date(now.getTime() - 14 * 864e5);
  return {
    stooqHist: `https://stooq.com/q/d/l/?s=${t.toLowerCase()}.us&i=d&d1=${ymd(d1).replace(/-/g, '')}`,
    stooqQuote: `https://stooq.com/q/l/?s=${t.toLowerCase()}.us&f=sd2t2ohlcv&h&e=csv`,
    nasdaqHist: `https://api.nasdaq.com/api/quote/${t.replace('-', '.')}/historical?assetclass=stocks&fromdate=${ymd(d1)}&todate=${ymd(now)}&limit=30`,
    nasdaqInfo: `https://api.nasdaq.com/api/quote/${t.replace('-', '.')}/info?assetclass=stocks`,
  };
}

const json = s => { try { return JSON.parse(s); } catch { return null; } };

// Turn the raw answers into one result: Stooq first, then Nasdaq. raw holds strings, or null where a fetch failed.
export function pick(raw) {
  const tried = [];
  const stooq = raw.stooqHist ? parseStooq(raw.stooqHist, raw.stooqQuote || '') : null;
  tried.push(stooq ? 'Stooq: ok' : `Stooq: ${raw.stooqHist == null ? 'no answer' : 'no data'}`);
  const nasdaq = stooq ? null : parseNasdaq(json(raw.nasdaqHist), json(raw.nasdaqInfo));
  if (!stooq) tried.push(nasdaq ? 'Nasdaq: ok' : `Nasdaq: ${raw.nasdaqHist == null && raw.nasdaqInfo == null ? 'no answer' : 'no data'}`);
  const p = stooq || nasdaq;
  if (!p || !(p.last > 0)) return {price: null, secondary_price: true, error: 'no secondary price', tried};
  return {price: p.last, prev_close: p.prevClose, asof: nyDay(p.ts), source: p.source, secondary_price: true, tried};
}

// curl honours the container's HTTPS proxy settings; Node's own fetch does not on every version.
function curl(url, extra = []) {
  return new Promise(res => execFile('curl', ['-s', '-f', '-L', '-m', '25', '-A', UA, ...extra, url], {maxBuffer: 8 << 20},
    (err, out) => res(err || !out ? null : out)));
}

export async function secondary(t, get = curl, now = new Date()) {
  if (!validTicker(t)) return {price: null, secondary_price: true, error: 'not a US ticker; no secondary source', tried: []};
  const u = urls(t, now);
  const raw = {stooqHist: await get(u.stooqHist), stooqQuote: null, nasdaqHist: null, nasdaqInfo: null};
  if (raw.stooqHist && /^Date,/.test(raw.stooqHist)) raw.stooqQuote = await get(u.stooqQuote);
  else [raw.nasdaqHist, raw.nasdaqInfo] = await Promise.all([get(u.nasdaqHist, NASDAQ_H), get(u.nasdaqInfo, NASDAQ_H)]);
  return pick(raw);
}

export async function run(tickers, get = curl, now = new Date(), width = 4) {
  const list = [...new Set(tickers.map(t => String(t).trim().toUpperCase()).filter(Boolean))], got = {};
  for (let i = 0; i < list.length; i += width)
    await Promise.all(list.slice(i, i + width).map(async t => { got[t] = await secondary(t, get, now); }));
  return Object.fromEntries(list.map(t => [t, got[t]]));
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const a = process.argv.slice(2), fi = a.indexOf('--file');
  const tickers = fi >= 0 ? readFileSync(a[fi + 1], 'utf8').split(/\s+/) : a;
  if (!tickers.filter(Boolean).length) { console.error('usage: node scripts/px-fallback.mjs TICKER ... | --file tickers.txt'); process.exit(2); }
  console.log(JSON.stringify(await run(tickers), null, 1));
}
