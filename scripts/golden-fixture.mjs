// Saves the fixture a company's golden file (tests/golden/<TICKER>.json) is checked against: SEC's companyfacts,
// trimmed to the tags the parser reads, and the statement pages (R files) of the same 4 annual and 8 quarterly
// reports the company page reads, parsed as the page parses them. tests/golden.test.mjs then runs the page's own
// steps on it (parse, the filing's statements filling and correcting the totals) offline.
//
// Usage: SEC_UA="..." node scripts/golden-fixture.mjs TICKER
//   writes tests/fixtures/sec-<TICKER>.json.gz ({cik, entityName, facts, filings: [{form, date, acc, st}]}), or into
//   $FIXTURE_DIR when set (to check a parser change against many companies)
import {readFileSync, writeFileSync} from 'node:fs';
import {gzipSync} from 'node:zlib';
await import('./secshim.mjs');
const {parseCompanyFacts} = await import('../public/js/sec.js');
const {pickStatements, parseR, periodicFromFacts} = await import('../public/js/asreported.js');

const sym = (process.argv[2] || '').toUpperCase();
if (!sym) { console.error('usage: golden-fixture.mjs TICKER'); process.exit(2); }
const j = r => r.ok ? r.json() : Promise.reject(new Error(r.status + ' ' + r.url));
const tick = Object.values(await j(await fetch('/api/sec?f=tickers')).then(t => t.data ? t.data.map(([cik, , ticker]) => ({cik, ticker})) : Object.values(t).map(x => ({cik: x.cik_str, ticker: x.ticker}))))
  .find(t => String(t.ticker).toUpperCase() === sym.replace('.', '-'));
if (!tick) { console.error('no SEC ticker', sym); process.exit(1); }
const cik = String(tick.cik);
const facts = await j(await fetch(`/api/sec?f=facts&cik=${cik}`));
const subs = await j(await fetch(`/api/sec?f=subs&cik=${cik}`));

// the tags the parser can read: every tag name written in sec.js
const src = readFileSync(new URL('../public/js/sec.js', import.meta.url), 'utf8');
const named = new Set(src.match(/[A-Z][A-Za-z0-9]{2,}/g));
const trimmed = {};
for (const [ns, tags] of Object.entries(facts.facts)) for (const [t, v] of Object.entries(tags)) if (named.has(t)) (trimmed[ns] ||= {})[t] = v;
// the trim must not change what the parser makes of the filing
const full = parseCompanyFacts(facts), cut = parseCompanyFacts({...facts, facts: trimmed});
const diff = Object.keys(full.data).filter(l => JSON.stringify(full.data[l]) !== JSON.stringify(cut.data[l]));
if (diff.length) { console.error('trimming changes', diff.join(', ')); process.exit(1); }

// the same filings readAsReported (public/js/data.js) picks
const r = subs.filings.recent;
let all = r.form.map((form, i) => ({form, date: r.filingDate[i], acc: r.accessionNumber[i]})).filter(f => /^(10-K|10-KT|20-F|40-F|10-Q)$/.test(f.form));
for (const f of periodicFromFacts(facts).slice(0, 16)) if (!all.some(x => x.acc === f.acc)) all.push(f);
all = all.sort((a, b) => b.date.localeCompare(a.date));
const picks = [...all.filter(f => f.form !== '10-Q').slice(0, 4), ...all.filter(f => f.form === '10-Q').slice(0, 8)].sort((a, b) => b.date.localeCompare(a.date));
const doc = async (acc, d) => (await fetch(`/api/sec?f=doc&cik=${cik}&acc=${acc}&doc=${encodeURIComponent(d)}`)).text();
const filings = [];
for (const f of picks) {
  const want = pickStatements(await doc(f.acc, 'FilingSummary.xml')), st = {};
  for (const k of ['is', 'bs', 'cf']) if (want[k]) st[k] = parseR(await doc(f.acc, want[k].file));
  if (Object.keys(st).length) filings.push({form: f.form, date: f.date, acc: f.acc, st});
}
const out = process.env.FIXTURE_DIR ? `${process.env.FIXTURE_DIR}/sec-${sym}.json.gz` : new URL(`../tests/fixtures/sec-${sym}.json.gz`, import.meta.url);
const body = gzipSync(JSON.stringify({cik: facts.cik, entityName: facts.entityName, facts: trimmed, filings}), {level: 9});
writeFileSync(out, body);
console.log(sym, 'tags', Object.values(trimmed).reduce((n, t) => n + Object.keys(t).length, 0), 'filings', filings.length, 'bytes', body.length);
