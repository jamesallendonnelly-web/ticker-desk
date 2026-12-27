// GET /api/px?f=chart&s=CVNA   five years of daily closes: Stooq CSV, then Nasdaq's public quote API,
//                              then Yahoo as the last resort.
// GET /api/px?f=max&s=CVNA     every daily close there is (the chart's Max range): Stooq's whole history, then
//                              Nasdaq's (back to 1990), then Yahoo's range=max. Loaded only when Max is pressed.
// GET /api/px?f=quote&s=CVNA   latest quote: Stooq, then Nasdaq.
// GET /api/px?f=si&s=CVNA      short interest, the last 13 months of FINRA's twice-monthly reports (its public API,
//                              no key): shares short, average daily volume, days to cover.
// GET /api/px?f=rf             10-year Treasury yield: Treasury.gov's daily yield curve, then FRED
//                              (DGS10), then Yahoo's ^TNX.
// GET /api/px?f=fx&s=CAD       the currency's daily rate against the dollar from FRED (the Fed's H.10 series), else
//                              Yahoo's CAD=X quote, for
//                              companies whose statements and share price are in different currencies.
// Saved like the SEC data (lib/store.js); x-source names the source that answered, and the browser
// picks its parser from it. &fresh=1 refetches; &debug=1 shows what each source returned.
import {stored, grab, head} from '../../lib/store.js';
import {json} from '../../lib/proxy.js';

const SYM = /^[A-Za-z0-9][A-Za-z0-9.\-]{0,14}$/;
const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36';
const BROWSER = {'User-Agent': UA};
const NASDAQ = {'User-Agent': UA, 'Accept': 'application/json, text/plain, */*', 'Accept-Language': 'en-US,en;q=0.9',
  'Origin': 'https://www.nasdaq.com', 'Referer': 'https://www.nasdaq.com/'};
const YAHOO = ['https://query1.finance.yahoo.com', 'https://query2.finance.yahoo.com'];
const ymd = d => d.toISOString().slice(0, 10);
// FRED's H.10 series: DEXUS.. is dollars per unit of the currency, the others units per dollar (the browser reads which)
const FX = {CAD: 'DEXCAUS', EUR: 'DEXUSEU', GBP: 'DEXUSUK', AUD: 'DEXUSAL', NZD: 'DEXUSNZ', JPY: 'DEXJPUS', CHF: 'DEXSZUS', SEK: 'DEXSDUS',
  NOK: 'DEXNOUS', DKK: 'DEXDNUS', CNY: 'DEXCHUS', HKD: 'DEXHKUS', KRW: 'DEXKOUS', INR: 'DEXINUS', MXN: 'DEXMXUS', BRL: 'DEXBZUS',
  ZAR: 'DEXSFUS', SGD: 'DEXSIUS', TWD: 'DEXTAUS'};

// US listings: CVNA -> cvna.us on Stooq, CVNA on Nasdaq; BRK-B -> brk-b.us / BRK.B. Exchange suffixes
// (YOU.L, SHOP.TO) go straight to Yahoo.
const us = s => !s.includes('.');
const yahooSym = s => s.replace(/\.(?=[A-Z]$)/, '-');
const isJSON = b => head(b, 1) === '{';
const nasdaqOK = b => isJSON(b) && !/"data"\s*:\s*null/.test(head(b, 200));

async function first(loaders) {
  let last = null;
  for (const l of loaders) { try { const r = await l(); if (r && r.body) return r; last = r; } catch (e) { last = {error: String(e)}; } }
  return last || {error: 'no source'};
}
async function debug(loaders) {
  const out = [];
  for (const l of loaders) {
    try { const r = await l(); out.push(r.body ? {source: r.source, ok: true, head: head(r.body, 160)} : {ok: false, ...r}); }
    catch (e) { out.push({ok: false, error: String(e)}); }
  }
  return json(out);
}

function loaders(f, s) {
  if (f === 'rf') {
    const y = new Date().getUTCFullYear(), from = ymd(new Date(Date.now() - 45 * 86400000));
    return [
      () => grab(`https://home.treasury.gov/resource-center/data-chart-center/interest-rates/daily-treasury-rates.csv/${y}/all?type=daily_treasury_yield_curve&field_tdr_date_value=${y}&page&_format=csv`,
        BROWSER, b => /10 Yr/.test(head(b, 300)), 'Treasury', 'text/csv'),
      () => grab(`https://fred.stlouisfed.org/graph/fredgraph.csv?id=DGS10&cosd=${from}`, BROWSER, b => /DGS10/.test(head(b, 80)), 'FRED', 'text/csv'),
      ...YAHOO.map(h => () => grab(`${h}/v8/finance/chart/%5ETNX?range=5d&interval=1d`, BROWSER, isJSON, 'Yahoo'))];
  }
  if (f === 'fx') {
    const id = FX[s], from = ymd(new Date(Date.now() - 45 * 86400000));
    // Yahoo's currency quote (units per dollar) as the last resort, as for prices and the 10-year yield
    return id ? [() => grab(`https://fred.stlouisfed.org/graph/fredgraph.csv?id=${id}&cosd=${from}`, BROWSER, b => head(b, 80).includes(id), 'FRED', 'text/csv'),
      ...YAHOO.map(h => () => grab(`${h}/v8/finance/chart/${s}%3DX?range=5d&interval=1d`, BROWSER, isJSON, 'Yahoo'))] : [];
  }
  const L = [];
  if (f === 'chart' || f === 'max') {
    const d1 = f === 'max' ? new Date(Date.UTC(1990, 0, 1)) : new Date(Date.now() - 5 * 366 * 86400000);
    if (us(s)) {
      L.push(() => grab(`https://stooq.com/q/d/l/?s=${s.toLowerCase()}.us&i=d${f === 'max' ? '' : `&d1=${ymd(d1).replace(/-/g, '')}`}`, BROWSER, b => head(b, 5) === 'Date,', 'Stooq', 'text/csv'));
      L.push(() => grab(`https://api.nasdaq.com/api/quote/${encodeURIComponent(s.replace('-', '.'))}/historical?assetclass=stocks&fromdate=${ymd(d1)}&todate=${ymd(new Date())}&limit=9999`,
        NASDAQ, nasdaqOK, 'Nasdaq', 'application/json'));
    }
    L.push(...YAHOO.map(h => () => grab(`${h}/v8/finance/chart/${encodeURIComponent(yahooSym(s))}?range=${f === 'max' ? 'max' : '5y'}&interval=1d&includePrePost=false`, BROWSER, isJSON, 'Yahoo')));
  }
  if (f === 'si') {
    // the symbol as FINRA writes it: CVNA; a share class as BRKB (FINRA's form for Berkshire's B shares), then BRK-B, BRK.B
    const syms = [...new Set([s.replace(/[.-]/, ''), s, s.replace(/[.-]/, '.')])];
    const from = ymd(new Date(Date.now() - 400 * 86400000)), to = ymd(new Date(Date.now() + 86400000));
    for (const x of syms) L.push(() => grab('https://api.finra.org/data/group/otcMarket/name/consolidatedShortInterest',
      {'User-Agent': UA, 'Content-Type': 'application/json', Accept: 'application/json'}, b => head(b, 2).startsWith('[{'), 'FINRA', 'application/json',
      {method: 'POST', body: JSON.stringify({limit: 60, compareFilters: [{compareType: 'equal', fieldName: 'symbolCode', fieldValue: x}],
        dateRangeFilters: [{fieldName: 'settlementDate', startDate: from, endDate: to}]})}));
  }
  if (f === 'quote' && us(s)) {
    L.push(() => grab(`https://stooq.com/q/l/?s=${s.toLowerCase()}.us&f=sd2t2ohlcv&h&e=csv`, BROWSER,
      b => /^Symbol,/i.test(head(b, 10)) && !/N\/D/.test(head(b, 200)), 'Stooq', 'text/csv'));
    L.push(() => grab(`https://api.nasdaq.com/api/quote/${encodeURIComponent(s.replace('-', '.'))}/info?assetclass=stocks`, NASDAQ, nasdaqOK, 'Nasdaq', 'application/json'));
  }
  return L;
}

export async function onRequestGet(ctx) {
  const p = new URL(ctx.request.url).searchParams, f = p.get('f'), s = (p.get('s') || '').toUpperCase();
  if (f !== 'rf' && !SYM.test(s)) return json({error: 'bad symbol'}, 400);
  if (!['rf', 'chart', 'max', 'quote', 'fx', 'si'].includes(f)) return json({error: 'unknown f'}, 400);
  const L = loaders(f, s);
  if (!L.length) return json({error: 'no source for this symbol'}, 404);
  if (p.has('debug') && (ctx.data?.who === 'service' || !(ctx.env?.ACCESS_TEAM || '').trim())) return debug(L);   // the GitHub checks only
  const key = f === 'rf' ? 'px:rf' : `px:${f}:${s}`;
  // Prices change all day, so they live in the edge cache, not the KV store with its daily write allowance.
  return stored(ctx, key, f === 'rf' || f === 'fx' ? 6 * 3600 : f === 'max' || f === 'si' ? 12 * 3600 : f === 'chart' ? 2 * 3600 : 15 * 60, () => first(L), {edge: true});
}
