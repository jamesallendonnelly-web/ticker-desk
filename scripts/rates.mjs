// Saves the fed funds rate for deposit and loan betas as public/data/rates.json at deploy time:
// the effective fed funds rate by month (FRED FEDFUNDS) and the Fed's own projection of it, the median
// year-end rate from the latest Summary of Economic Projections (FRED FEDTARMD, plus FEDTARMDLR for the
// longer run). Cloudflare's network can't always reach FRED, so the copy ships with the site.
// Usage: node scripts/rates.mjs <out.json>
import {writeFileSync, mkdirSync} from 'node:fs';
import {dirname} from 'node:path';
const file = process.argv[2] || 'public/data/rates.json';
const get = async (id, from) => {
  const r = await fetch(`https://fred.stlouisfed.org/graph/fredgraph.csv?id=${id}&cosd=${from}`, {headers: {'User-Agent': 'Mozilla/5.0'}});
  const t = await r.text();
  if (!r.ok || !t.slice(0, 80).includes(id)) throw new Error(`FRED ${id} -> ${r.status}`);
  return t.trim().split('\n').slice(1).map(l => l.split(',')).filter(([, v]) => v && v !== '.' && isFinite(+v)).map(([d, v]) => [d.slice(0, 10), +v]);
};
try {
  const ff = (await get('FEDFUNDS', '2004-01-01')).map(([d, v]) => [d.slice(0, 7), v]);
  let sep = [], longer = null;
  try { sep = (await get('FEDTARMD', (new Date().getUTCFullYear() - 1) + '-01-01')).map(([d, v]) => [+d.slice(0, 4), v]); } catch (e) { console.log('::warning::' + e.message); }
  try { longer = (await get('FEDTARMDLR', (new Date().getUTCFullYear() - 2) + '-01-01')).at(-1)?.[1] ?? null; } catch (e) { console.log('::warning::' + e.message); }
  const out = {built: new Date().toISOString(), source: 'FRED: FEDFUNDS (effective fed funds rate, monthly average, %); FEDTARMD (FOMC projections, median year-end fed funds rate, %)', ff, sep, longer};
  mkdirSync(dirname(file), {recursive: true});
  writeFileSync(file, JSON.stringify(out));
  console.log('Rates saved:', ff.length, 'months, latest', ff.at(-1), '; Fed projections', JSON.stringify(sep), 'longer run', longer);
} catch (e) { console.log('::warning::' + e.message); }
