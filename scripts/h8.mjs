// Saves the Fed's H.8 totals for all US commercial banks (FRED series TOTLL, loans and leases, and
// DPSACBW027SBOG, deposits; weekly, $bn) as public/data/h8.csv at deploy time. Cloudflare's network
// can't always reach FRED, and the site redeploys every Monday, so this copy is at most a week old.
// Usage: node scripts/h8.mjs <out.csv>
import {writeFileSync, mkdirSync} from 'node:fs';
import {dirname} from 'node:path';
const from = (new Date().getUTCFullYear() - 10) + '-01-01';
const file = process.argv[2] || 'public/data/h8.csv';
const r = await fetch(`https://fred.stlouisfed.org/graph/fredgraph.csv?id=TOTLL,DPSACBW027SBOG&cosd=${from}`, {headers: {'User-Agent': 'Mozilla/5.0'}});
const t = await r.text();
if (!r.ok || !/TOTLL/.test(t.slice(0, 80))) { console.log('::warning::FRED H.8 ->', r.status); process.exit(0); }
mkdirSync(dirname(file), {recursive: true});
writeFileSync(file, t);
const last = t.trim().split('\n').pop();
console.log('H.8 saved,', t.trim().split('\n').length - 1, 'weeks, latest', last);
