// Saves the commodity prices the company pages chart against revenue and profit, as public/data/commodities.json,
// at deploy time: monthly FRED series (IMF and BLS prices, no key) and Yahoo's lumber futures (the front month's
// monthly history and each listed contract month's latest settle, the curve). The site redeploys every Monday.
// Usage: node scripts/commodities.mjs <out.json>
import {writeFileSync, mkdirSync} from 'node:fs';
import {dirname} from 'node:path';
const file = process.argv[2] || 'public/data/commodities.json';
const UA = {'User-Agent': 'Mozilla/5.0'};
const sleep = ms => new Promise(r => setTimeout(r, ms));
const FRED = {
  PCOALAUUSDM: {label: 'Australian thermal coal', unit: '$/t', src: 'IMF via FRED'},
  WPU051: {label: 'US coal producer prices', unit: 'index', src: 'BLS via FRED'},
  WPU085: {label: 'Logs, timber and pulpwood producer prices', unit: 'index', src: 'BLS via FRED'},
  WPU0811: {label: 'Softwood lumber producer prices', unit: 'index', src: 'BLS via FRED'},
  WPU1321: {label: 'Sand, gravel and crushed stone producer prices', unit: 'index', src: 'BLS via FRED'},
  PCU327320327320: {label: 'Ready-mix concrete producer prices', unit: 'index', src: 'BLS via FRED'},
};
const from = (new Date().getUTCFullYear() - 12) + '-01-01';
const out = {asOf: new Date().toISOString().slice(0, 10), series: {}, curves: {}};
for (const [id, meta] of Object.entries(FRED)) {
  try { await sleep(300);
    const r = await fetch(`https://fred.stlouisfed.org/graph/fredgraph.csv?id=${id}&cosd=${from}`, {headers: UA}); const t = await r.text();
    if (!r.ok || !t.startsWith('observation_date')) { console.log('::warning::FRED', id, r.status); continue; }
    const points = t.trim().split('\n').slice(1).map(l => l.split(',')).filter(([, v]) => v && v !== '.').map(([d, v]) => [d.slice(0, 7), +(+v).toFixed(2)]);
    if (points.length) out.series[id] = {...meta, points};
  } catch (e) { console.log('::warning::FRED', id, e.message); }
}
// Yearly market totals for the market share tables: the last reading of each year (the latest one for this year)
const MARKETS = {
  DPSACBW027SBOG: {label: 'Deposits, all commercial banks', unit: '$B', src: 'Federal Reserve H.8 via FRED'},
  REVOLSL: {label: 'Revolving consumer credit outstanding', unit: '$B', src: 'Federal Reserve G.19 via FRED'},
};
out.markets = {};
for (const [id, meta] of Object.entries(MARKETS)) {
  try { await sleep(300);
    const r = await fetch(`https://fred.stlouisfed.org/graph/fredgraph.csv?id=${id}&cosd=${from}`, {headers: UA}); const t = await r.text();
    if (!r.ok || !t.startsWith('observation_date')) { console.log('::warning::FRED', id, r.status); continue; }
    const years = {}, last = {};
    for (const [d, v] of t.trim().split('\n').slice(1).map(l => l.split(','))) if (v && v !== '.') { const y = d.slice(0, 4); years[y] = +(+v).toFixed(2); last[y] = d; }
    if (Object.keys(years).length) out.markets[id] = {...meta, years, asOf: Object.values(last).sort().at(-1)};
  } catch (e) { console.log('::warning::FRED', id, e.message); }
}
const yahoo = async (s, q) => { await sleep(300); const r = await fetch(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(s)}?${q}`, {headers: UA}); if (!r.ok) return null; return (await r.json())?.chart?.result?.[0] || null; };
try {
  const h = await yahoo('LBR=F', 'range=max&interval=1mo'), c = h?.indicators?.quote?.[0]?.close || [];
  const pts = (h?.timestamp || []).map((ts, i) => [new Date(ts * 1000).toISOString().slice(0, 7), c[i]]).filter(([, v]) => v != null).map(([d, v]) => [d, +v.toFixed(1)]);
  const last = new Map(pts.map(p => [p[0], p])); // one per month, the latest
  if (pts.length) out.series.LBR = {label: 'Lumber futures, front month', unit: '$ per 1,000 board feet', src: 'CME via Yahoo Finance', points: [...last.values()]};
  // the curve: every listed contract month over the next three years that settled in the last month
  const yr = new Date().getUTCFullYear() % 100, M = {F: 1, H: 3, K: 5, N: 7, U: 9, X: 11}, curve = [];
  for (const y of [yr, yr + 1, yr + 2]) for (const [k, mo] of Object.entries(M)) {
    const r = await yahoo(`LBR${k}${String(y).padStart(2, '0')}.CME`, 'range=5d&interval=1d').catch(() => null);
    const px = r?.meta?.regularMarketPrice, at = r?.meta?.regularMarketTime;
    if (num(px) && at && Date.now() / 1000 - at < 31 * 86400) curve.push([`20${String(y).padStart(2, '0')}-${String(mo).padStart(2, '0')}`, +px.toFixed(1), new Date(at * 1000).toISOString().slice(0, 10)]);
  }
  if (curve.length >= 2) out.curves.lumber = {label: 'Lumber futures curve', unit: '$ per 1,000 board feet', src: 'CME via Yahoo Finance', points: curve.sort()};
} catch (e) { console.log('::warning::Yahoo lumber', e.message); }
function num(v) { return typeof v === 'number' && isFinite(v); }
mkdirSync(dirname(file), {recursive: true});
writeFileSync(file, JSON.stringify(out));
console.log('commodities saved:', Object.entries(out.series).map(([k, s]) => `${k} ${s.points.length} to ${s.points.at(-1)[0]}`).join(', '), '| curves', Object.keys(out.curves).join(',') || 'none', '| markets', Object.entries(out.markets).map(([k, m]) => `${k} ${Object.keys(m.years).length}y to ${m.asOf} ${JSON.stringify(m.years)}`).join(', ') || 'none');
