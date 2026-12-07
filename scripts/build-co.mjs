// Builds company pages ahead of time: runs the site's own loaders (statements, filings, 40 results
// releases with their decks and supplements, 10-Qs and 10-Ks, insider filings, proxy, headcount) for
// each company and saves the result as OUT/<TICKER>.json, plus OUT/index.json listing what's built.
// The app opens a built page at once and only fetches the live price on top.
// Your research is never put in these files; the page adds it through /api/research after sign-in.
//
// Usage: SEC_UA=... TD_SITE=https://... node scripts/build-co.mjs OUT [CVNA,WRBY,...] [--changed]
//   no tickers: every company in research/research.json, any listed in TD_BUILD_REQ, and every page already built
//   --changed:  skip a company whose built page is current: same newest SEC filing, same parser,
//               built in the last 7 days
// Prints counts and tickers only. Writes OUT/built.txt with the tickers it built this run.
import {readFileSync, writeFileSync, mkdirSync, existsSync} from 'node:fs';
import {join} from 'node:path';
await import('./secshim.mjs');
const {loadCompany, loadDeep, PARSER} = await import('../public/js/data.js');
const {watchSummary} = await import('../public/js/watch.js');
const {computeCtx} = await import('../public/js/compute.js');
const {peerSummary, PEER_V} = await import('../public/js/peers.js');
// the peer table's figures at the build price (peers.js); null when the page can't value the company
const peerOf = co => { try { return peerSummary(computeCtx(co)); } catch { return null; } };

const args = process.argv.slice(2), out = args[0], changedOnly = args.includes('--changed');
if (!out) { console.error('usage: build-co.mjs OUT [TICKERS] [--changed]'); process.exit(2); }
mkdirSync(out, {recursive: true});
const SYM = /^[A-Z][A-Z0-9.\-]{0,9}$/;
const listArg = args.slice(1).find(a => !a.startsWith('--'));
let syms = listArg ? listArg.split(',') : [];
if (!syms.length) {
  try { syms = Object.keys(JSON.parse(readFileSync(new URL('../research/research.json', import.meta.url)))).filter(k => k !== '_meta'); } catch { /* none */ }
  syms.push(...(process.env.TD_BUILD_REQ || '').split(','));
}
const idxPath = join(out, 'index.json');
const index = existsSync(idxPath) ? JSON.parse(readFileSync(idxPath, 'utf8')) : {};
// and every page built before on request (opened once, not in research.json): kept current, so none sits on an
// older parser (KSS, JBI, M and YOU stayed on parser 68 through three bumps)
if (!listArg) syms.push(...Object.keys(index).filter(k => index[k]?.cik));
syms = [...new Set(syms.map(s => s.trim().toUpperCase()).filter(s => SYM.test(s)))];
const WEEK = 7 * 86400e3, MAX_BYTES = 20e6;
const built = [], skipped = [], failed = [];

async function newestFiling(cik) {
  const r = await fetch('/api/sec?f=subs&cik=' + cik);
  if (!r.ok) return null;
  const j = await r.json();
  return j?.filings?.recent?.accessionNumber?.[0] || null;
}

for (const sym of syms) {
  const was = index[sym];
  try {
    if (changedOnly && was && was.parser === PARSER && Date.now() - was.at < WEEK && was.cik) {
      const acc = await newestFiling(was.cik);
      if (acc && acc === was.acc) { skipped.push(sym); continue; }
    }
    const t0 = Date.now();
    const co = await loadCompany(sym);
    if (!co?.stm && !co?.price) throw new Error('nothing loaded');
    const deep = await loadDeep(co, {});
    co.deep = {...deep, parser: PARSER, at: Date.now()};
    co.research = null;                       // never in a built file
    const acc = co.recentForms?.[0]?.acc || null;
    const newest = co.entry?.cik ? await newestFiling(co.entry.cik).catch(() => null) : null;
    co.built = {at: Date.now(), acc: newest || acc, secs: Math.round((Date.now() - t0) / 1000)};
    const body = JSON.stringify(co);
    if (body.length > MAX_BYTES) throw new Error('too large: ' + Math.round(body.length / 1e6) + 'MB');
    writeFileSync(join(out, sym + '.json'), body);
    index[sym] = {at: co.built.at, acc: co.built.acc, cik: co.entry?.cik || null, parser: PARSER, name: co.name, kb: Math.round(body.length / 1024), sum: watchSummary(co), pr: peerOf(co)};
    built.push(sym);
    console.log(`${sym}: built in ${co.built.secs}s, ${index[sym].kb} KB`);
  } catch (e) {
    failed.push(sym);
    console.log(`${sym}: failed (${String(e && e.message || e).slice(0, 120)})`);
  }
}
// the watchlist's figures for pages built before the index carried them (read from the saved page, no SEC call)
// and the peer figures for pages built before the index carried them, or on an older layout
for (const [sym, v] of Object.entries(index)) if (v && (!v.sum || v.pr === undefined || (v.pr && v.pr.v !== PEER_V)) && existsSync(join(out, sym + '.json')))
  try { const co = JSON.parse(readFileSync(join(out, sym + '.json'), 'utf8')); if (!v.sum) v.sum = watchSummary(co); v.pr = peerOf(co); } catch { /* left without */ }
writeFileSync(idxPath, JSON.stringify(index));
writeFileSync(join(out, 'built.txt'), built.join(','));
console.log(`Built ${built.length}, current ${skipped.length}, failed ${failed.length}${failed.length ? ': ' + failed.join(',') : ''}`);
