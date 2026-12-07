// Prints the capital allocation table for a few tickers from live SEC data, to check it by eye.
// Usage: node scripts/capcheck.mjs AAPL,KSS JPM   (second list: treat as financials). Read-only.
import {parseCompanyFacts} from '../public/js/sec.js';
import {buildModel} from '../public/js/model.js';
import {capitalAllocation} from '../public/js/capalloc.js';
const UA = process.env.SEC_UA || 'TickerDesk personal research';
const H = {'User-Agent': UA};
const sleep = ms => new Promise(r => setTimeout(r, ms));
const tick = await (await fetch('https://www.sec.gov/files/company_tickers.json', {headers: H})).json();
const fin = new Set((process.argv[3] || '').split(',').filter(Boolean));
let bad = 0;
for (const sym of process.argv[2].split(',')) {
  await sleep(200);
  const e = Object.values(tick).find(x => x.ticker === sym); if (!e) { console.log(sym, 'no CIK'); continue; }
  const r = await fetch(`https://data.sec.gov/api/xbrl/companyfacts/CIK${String(e.cik_str).padStart(10, '0')}.json`, {headers: H});
  if (!r.ok) { console.log(sym, 'SEC', r.status); continue; }
  const p = parseCompanyFacts(await r.json());
  if (!p.ok) { console.log(sym, 'parse:', p.error); continue; }
  const m = buildModel(p, {years: 5, financial: fin.has(sym)});
  const ca = capitalAllocation(m, {financial: fin.has(sym)});
  console.log('\n' + sym + (fin.has(sym) ? ' (financial)' : ''));
  if (!ca) { console.log('  no chart'); continue; }
  const f = v => v == null ? '  n/m' : (v * 100).toFixed(0).padStart(5);
  console.log('col'.padEnd(9) + 'earn $B'.padStart(8) + ca.uses.map(u => u[0].slice(0, 6).padStart(7)).join('') + 'total'.padStart(7) + '  netBorrow $B  beyond (debt/stock/other $B)');
  for (const c of ca.cols) {
    const a = c.a, b = x => (x / 1e9).toFixed(2);
    const sum = a.pct ? ca.uses.reduce((s, [k]) => s + (a.pct[k] || 0), 0) : null;
    if (a.pct && Math.abs(sum - a.total) > 1e-6) { bad++; console.log('  SUM MISMATCH', sum, a.total); }
    console.log(String(c.label).padEnd(9) + b(a.earnings).padStart(8) + ca.uses.map(([k]) => f(a.pct?.[k]).padStart(7)).join('') + f(a.total).padStart(7) +
      '  ' + (a.netBorrow == null ? '-' : b(a.netBorrow)).padStart(8) + (a.funded ? `  ${b(a.funded.debt)}/${b(a.funded.stock)}/${b(a.funded.other)}` : '') + (a.missing.length ? '  missing: ' + a.missing.join(',') : ''));
  }
}
process.exit(bad ? 1 : 0);
