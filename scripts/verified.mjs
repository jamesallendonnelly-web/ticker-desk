// Writes public/verified.json from the golden files (tests/golden/<TICKER>.json): for each company checked by hand
// against its filings (docs/plan.md, Phase 1), the date and how many figures, so its page can say so.
// Usage: node scripts/verified.mjs   (tests/golden.test.mjs fails if the file is out of date)
import {readdirSync, readFileSync, writeFileSync} from 'node:fs';
export function verifiedIndex() {
  const dir = new URL('../tests/golden/', import.meta.url), out = {};
  for (const f of readdirSync(dir).filter(f => f.endsWith('.json')).sort()) {
    const g = JSON.parse(readFileSync(new URL(f, dir)));
    const n = Object.values(g.figures).reduce((a, ks) => a + Object.keys(ks).length, 0);
    out[g.ticker] = {date: g.verified, figures: n};
  }
  return out;
}
if (import.meta.url === `file://${process.argv[1]}`) {
  writeFileSync(new URL('../public/verified.json', import.meta.url), JSON.stringify(verifiedIndex(), null, 1) + '\n');
  console.log('public/verified.json:', Object.keys(verifiedIndex()).join(', '));
}
