// Builds public/data/naic.json at deploy time from the NAIC's free market share reports (top 25
// groups by line of business, countrywide direct premiums). Needs pdftotext (poppler-utils).
// Usage: node scripts/naic.mjs <out.json>
import {execFileSync} from 'node:child_process';
import {writeFileSync, mkdtempSync, mkdirSync} from 'node:fs';
import {join, dirname} from 'node:path';
import {tmpdir} from 'node:os';
import {parseNaic} from '../public/js/naic.js';

const SRC = {
  pc: 'https://content.naic.org/sites/default/files/research-actuarial-property-casualty-market-share.pdf',
  life: 'https://content.naic.org/sites/default/files/research-actuarial-life-fraternal-market-share.pdf',
};
const out = {fetched: new Date().toISOString(), sources: SRC, pc: null, life: null};
const dir = mkdtempSync(join(tmpdir(), 'naic-'));
for (const [k, u] of Object.entries(SRC)) {
  try {
    const r = await fetch(u); if (!r.ok) throw new Error('HTTP ' + r.status);
    const f = join(dir, k + '.pdf'); writeFileSync(f, Buffer.from(await r.arrayBuffer()));
    const t = execFileSync('pdftotext', ['-layout', f, '-']).toString();
    out[k] = parseNaic(t, k);
    console.log(k, out[k].year, out[k].lines.length, 'lines', out[k].lines.map(l => l.line).join('; ').slice(0, 300));
  } catch (e) { console.log('::warning::NAIC', k, e.message); }
}
const file = process.argv[2] || 'public/data/naic.json';
mkdirSync(dirname(file), {recursive: true});
writeFileSync(file, JSON.stringify(out));
