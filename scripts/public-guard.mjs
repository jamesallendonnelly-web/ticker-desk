// This repository is public. James's rule: his personal holdings and any detail of his portfolio (positions,
// share counts, dollar amounts, account numbers) are never made public. This guard fails when a file carries
// a holdings marker, a Google account number in a Drive link, or quoted earnings-call text in research.json.
// Run by tests/public-guard.test.mjs and as the first step of every workflow, so nothing is built, pushed
// or deployed when it fails. Usage: node scripts/public-guard.mjs [folder]   (prints file and marker only)
import {readdirSync, readFileSync, statSync, writeFileSync} from 'node:fs';
import {join, relative, resolve, dirname} from 'node:path';
import {gunzipSync} from 'node:zlib';
import {fileURLToPath} from 'node:url';

// The patterns are written in pieces so this file doesn't match itself
const P = (...a) => new RegExp(a.join(''), 'i');
export const MARKERS = [
  ['positions export', P('portfolio', '_positions')], ['positions file', P('ibkr', '_positions')],
  ['cash line', P('cash', '_usd')], ['cost basis', P('cost', '\\s+basis')],
  ['IBKR account number', /\bU\d{7,8}\b/], ['brokerage account', P('(fidelity|ibkr|interactive brokers|schwab|brokerage)', '[^\\n]{0,40}', 'account\\s*(no|number|#|:)')],
  ['retirement account', P('\\b(roth\\s+)?ira\\s+', 'account')], ['first-person holding', P("\\b(my|our) (position|holding|stake|shares|cost)s?\\b")],
  ['first-person trade', P("\\bI (bought|sold|own|hold|added|trimmed)\\b")], ['risk report', P('portfolio', '[-_ ]risk', '[-_ ]rerun')],
  ['Drive account number', P('[?&]ou', 'id=')],
];
const SKIP = new Set(['.git', 'node_modules', '.wrangler']);
const SELF = new Set(['scripts/public-guard.mjs', 'tests/public-guard.test.mjs']);

function* files(dir, root) {
  for (const n of readdirSync(dir)) {
    if (SKIP.has(n)) continue;
    const p = join(dir, n);
    if (statSync(p).isDirectory()) yield* files(p, root); else yield p;
  }
}
export function scan(root) {
  const out = [];
  for (const p of files(root, root)) {
    const rel = relative(root, p).split('\\').join('/');
    if (SELF.has(rel)) continue;
    let b = readFileSync(p);
    if (p.endsWith('.gz')) { try { b = gunzipSync(b); } catch {} }
    if (b.length > 20e6) continue;
    const t = b.toString('utf8');
    for (const [name, re] of MARKERS) if (re.test(t)) out.push({file: rel, marker: name});
    if (rel === 'research/research.json') {
      let d = {}; try { d = JSON.parse(t); } catch { out.push({file: rel, marker: 'unreadable JSON'}); }
      for (const [k, e] of Object.entries(d)) for (const tr of e?.transcripts || [])
        if ((tr.items || []).some(it => it.text) || ['comps', 'stores', 'auv'].some(x => tr.kpi?.[x]?.text)) out.push({file: rel, marker: `call quote (${k})`});
    }
  }
  return out;
}
// Takes Google account numbers out of Drive links and quoted call text out of transcripts in a research file
export function cleanResearch(d) {
  const url = u => String(u).replace(/([?&])ouid=[^&#"]*&?/g, (m, p) => m.endsWith('&') ? p : '').replace(/[?&]$/, '');
  const walk = o => { if (Array.isArray(o)) return o.map(walk); if (o && typeof o === 'object') return Object.fromEntries(Object.entries(o).map(([k, v]) => [k, walk(v)]));
    return typeof o === 'string' && /^https:\/\/(docs|drive)\.google\.com\//.test(o) ? url(o) : o; };
  const out = walk(d);
  for (const e of Object.values(out)) for (const tr of e?.transcripts || []) {
    for (const it of tr.items || []) delete it.text;
    for (const x of ['comps', 'stores', 'auv']) if (tr.kpi?.[x]) delete tr.kpi[x].text;
  }
  return out;
}
if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1]) && process.argv[2] === '--clean') {
  const f = resolve(process.argv[3]);
  writeFileSync(f, JSON.stringify(cleanResearch(JSON.parse(readFileSync(f, 'utf8'))), null, 1) + '\n');
  console.log('cleaned', relative(process.cwd(), f));
} else if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  const root = resolve(process.argv[2] || join(dirname(fileURLToPath(import.meta.url)), '..'));
  const bad = scan(root);
  for (const b of bad) console.log(`${b.file}: ${b.marker}`);
  console.log(bad.length ? `public guard: ${bad.length} problem(s); nothing may be published` : 'public guard: clean');
  process.exit(bad.length ? 1 : 0);
}
