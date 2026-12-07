// Prints what live sources look like (also the Max-range and short interest sources, "P" lines), so parsers can be checked against them. Read-only.
// Now: the outlook section of a few recent earnings releases (public SEC filings) beside what the site reads from
// it, for the hand spot-check of guidance (docs/spotcheck.md). Prints "L <ticker> <line>" for the release's outlook
// lines, "K <ticker> <line>" for its KPI lines and "R <ticker> <metric> <low> <high> <period>" for each figure read.
import {htmlToText, extractOutlook} from '../public/js/text.js';
const UA = process.env.SEC_UA || 'TickerDesk personal research';
const H = {'User-Agent': UA, 'Accept-Encoding': 'gzip, deflate'};
const sleep = ms => new Promise(r => setTimeout(r, ms));
const RELEASES = [
  ['AMZN', '2026-10-29', 'https://www.sec.gov/Archives/edgar/data/1018724/000101872426000038/amzn-20260930xex991.htm'],
  ['WRBY', '2026-11-05', 'https://www.sec.gov/Archives/edgar/data/1504776/000150477626000022/warbyparkerincearningsrele.htm'],
  ['KSS', '2026-11-24', 'https://www.sec.gov/Archives/edgar/data/885639/000119312526473133/d168523dex991.htm'],
  ['CVNA', '2026-10-28', 'https://www.sec.gov/Archives/edgar/data/1690820/000169082026000066/ex99_1q32026.htm'],
];
for (const [sym, date, url] of RELEASES) {
  try {
    await sleep(400);
    const r = await fetch(url, {headers: H}); if (!r.ok) throw new Error('http ' + r.status);
    const text = htmlToText(await r.text()), lines = text.split('\n').map(l => l.replace(/\s+/g, ' ').trim()).filter(Boolean);
    // the outlook section: from each line naming outlook or guidance (not the safe-harbor boilerplate), the next 14 lines
    const keep = new Set();
    lines.forEach((l, i) => { if (/\b(outlook|guidance)\b/i.test(l) && !/forward-looking|safe harbor/i.test(l)) for (let k = i; k < Math.min(lines.length, i + 14); k++) keep.add(k); });
    for (const i of [...keep].sort((a, b) => a - b).slice(0, 60)) console.log('L', sym, lines[i].slice(0, 400));
    // retail KPI lines (comparable sales, store counts), for the KPI spot-check
    for (const l of lines.filter(l => /comparable sales|ending Q\d with|stores? (?:as of|at (?:the )?(?:end|quarter))|operat\w+ [\d,]+ (?:stores|restaurants)/i.test(l)).slice(0, 8)) console.log('K', sym, l.slice(0, 300));
    for (const it of extractOutlook(text, date).items) console.log('R', sym, it.metric, it.low, it.high, it.unit, it.period.label);
    console.log('END', sym);
  } catch (e) { console.log('ERR', sym, e.message); }
}

// Max range and short interest sources: what Stooq's whole history and FINRA's short interest data look like
const UAB = {'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36'};
for (const [name, url, opt] of [
  ['nasdaq-max', 'https://api.nasdaq.com/api/quote/AMZN/historical?assetclass=stocks&fromdate=1990-01-01&todate=2026-12-07&limit=9999', {headers: {...UAB, Accept: 'application/json', Origin: 'https://www.nasdaq.com', Referer: 'https://www.nasdaq.com/'}}],
  ['finra-si', 'https://api.finra.org/data/group/otcMarket/name/consolidatedShortInterest', {method: 'POST', headers: {...UAB, 'Content-Type': 'application/json', Accept: 'application/json'},
    body: JSON.stringify({limit: 60, compareFilters: [{compareType: 'equal', fieldName: 'symbolCode', fieldValue: 'AMZN'}], dateRangeFilters: [{fieldName: 'settlementDate', startDate: '2025-11-01', endDate: '2026-12-31'}]})}],
  ['finra-si-brk-space', 'https://api.finra.org/data/group/otcMarket/name/consolidatedShortInterest', {method: 'POST', headers: {...UAB, 'Content-Type': 'application/json', Accept: 'application/json'},
    body: JSON.stringify({limit: 60, compareFilters: [{compareType: 'equal', fieldName: 'symbolCode', fieldValue: 'BRK B'}], dateRangeFilters: [{fieldName: 'settlementDate', startDate: '2025-11-01', endDate: '2026-12-31'}]})}],
  ['finra-si-brk-name', 'https://api.finra.org/data/group/otcMarket/name/consolidatedShortInterest', {method: 'POST', headers: {...UAB, 'Content-Type': 'application/json', Accept: 'application/json'},
    body: JSON.stringify({limit: 5, compareFilters: [{compareType: 'equal', fieldName: 'issueName', fieldValue: 'Berkshire Hathaway Inc. Class B'}], dateRangeFilters: [{fieldName: 'settlementDate', startDate: '2026-10-01', endDate: '2026-12-31'}]})}],
  ['finra-si-brkb', 'https://api.finra.org/data/group/otcMarket/name/consolidatedShortInterest', {method: 'POST', headers: {...UAB, 'Content-Type': 'application/json', Accept: 'application/json'},
    body: JSON.stringify({limit: 5, compareFilters: [{compareType: 'equal', fieldName: 'symbolCode', fieldValue: 'BRKB'}], dateRangeFilters: [{fieldName: 'settlementDate', startDate: '2026-10-01', endDate: '2026-12-31'}]})}],
  ['finra-si-csv', 'https://api.finra.org/data/group/otcMarket/name/consolidatedShortInterest?limit=2', {headers: {...UAB, Accept: 'text/plain'}}],
]) {
  try { const r = await fetch(url, opt); const t = await r.text(); const ls = t.split('\n');
    console.log('P', name, r.status, r.headers.get('content-type'), ls.length, 'lines |', ls.slice(0, 3).join(' / ').slice(0, 500), '| …', ls.slice(-3).join(' / ').slice(-300)); }
  catch (e) { console.log('P', name, 'ERR', e.message); }
}
