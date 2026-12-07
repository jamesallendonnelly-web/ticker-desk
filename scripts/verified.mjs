// Writes public/verified.json from the golden files (tests/golden/<TICKER>.json): for each company checked by hand
// against its filings (docs/plan.md, Phase 1), the date and how many figures, so its page can say so, and each
// figure with the filing it came from, so the statements can mark the cells that match it (app.js, vfOf).
// Usage: node scripts/verified.mjs   (tests/golden.test.mjs fails if the file is out of date)
import {readdirSync, readFileSync, writeFileSync} from 'node:fs';
export function verifiedIndex() {
  const dir = new URL('../tests/golden/', import.meta.url), out = {};
  for (const f of readdirSync(dir).filter(f => f.endsWith('.json')).sort()) {
    const g = JSON.parse(readFileSync(new URL(f, dir)));
    const n = Object.values(g.figures).reduce((a, ks) => a + Object.keys(ks).length, 0);
    // the filing each figure came from, in a few words ("10-K FY2025"), without the notes some sources carry
    const src = Object.fromEntries(Object.entries(g.sources || {}).map(([k, v]) => [k, String(v).split(/:|;/)[0].trim()]));
    const marks = {};
    for (const [line, ks] of Object.entries(g.figures)) for (const [k, [v, s]] of Object.entries(ks)) (marks[line] ||= {})[k] = [v, s];
    out[g.ticker] = {date: g.verified, figures: n, tol: g.tolerance, src, marks};
  }
  return out;
}
if (import.meta.url === `file://${process.argv[1]}`) {
  writeFileSync(new URL('../public/verified.json', import.meta.url), JSON.stringify(verifiedIndex(), null, 1) + '\n');
  console.log('public/verified.json:', Object.keys(verifiedIndex()).join(', '));
}
