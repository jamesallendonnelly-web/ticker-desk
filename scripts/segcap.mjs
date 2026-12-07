// Saves the SEC files the Segments section reads (filing lists, file lists, XBRL instances, labels) for a
// few companies, plus what the section builds from them, so the parser can be checked offline. Read-only.
// Usage: SEC_UA=... node scripts/segcap.mjs OUT [TICKERS]
import {writeFileSync, mkdirSync} from 'node:fs';
import {join} from 'node:path';
await import('./secshim.mjs');
const {readSegments} = await import('../public/js/data.js');
const {periodicFromFacts} = await import('../public/js/asreported.js');
const out = process.argv[2], syms = (process.argv[3] || 'AMZN,PGR,JPM,COF,VMC,MLM,GFL,V,AXP,KSS,WRBY').split(',');
const shim = globalThis.fetch;
let rec = null;
globalThis.fetch = async (url, o) => {
  const r = await shim(url, o);
  if (rec && String(url).startsWith('/api/sec?')) { const b = await r.clone().text(); rec[String(url)] = b; }
  return r;
};
const tick = await (await fetch('/tickers.json')).json();
const cikOf = Object.fromEntries(tick.data.map(r => [r[2], r[0]]));
for (const sym of syms) {
  const cik = cikOf[sym] || cikOf[sym.replace('.', '-')]; if (!cik) { console.log(sym, 'no cik'); continue; }   // SEC writes BRK.B as BRK-B
  const dir = join(out, sym); mkdirSync(dir, {recursive: true});
  try {
    const subs = await (await fetch('/api/sec?f=subs&cik=' + cik)).json();
    const facts = await (await fetch('/api/sec?f=facts&cik=' + cik)).json();
    const r = subs.filings.recent;
    const recentForms = r.form.map((form, i) => /^(10-K|10-KT|10-Q|20-F|40-F)$/.test(form) ? {form, date: r.filingDate[i], acc: r.accessionNumber[i], doc: r.primaryDocument[i], period: r.reportDate[i]} : null).filter(Boolean);
    const pf = periodicFromFacts(facts);
    const co = {sym, entry: {cik}, recentForms, periodicForms: pf.slice(0, 16), annualForms: pf.filter(f => /^(10-K|10-KT|20-F|40-F)$/.test(f.form)).slice(0, 12)};
    rec = {};
    const t0 = Date.now();
    const seg = await readSegments(co, {});
    writeFileSync(join(dir, 'co.json'), JSON.stringify(co));
    writeFileSync(join(dir, 'files.json'), JSON.stringify(rec));
    writeFileSync(join(dir, 'seg.json'), JSON.stringify(seg));
    console.log(sym, 'files', Object.keys(rec).length, 'secs', Math.round((Date.now() - t0) / 1000), 'segs', seg?.seg?.main?.basis?.join('; '), 'old', seg?.seg?.old?.length, 'prod', seg?.prod?.rows?.length, 'geo', seg?.geo?.rows?.length, 'KB', Math.round(JSON.stringify(seg).length / 1024));
  } catch (e) { console.log(sym, 'ERR', e.message); }
  rec = null;
}
