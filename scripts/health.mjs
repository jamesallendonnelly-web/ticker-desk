// Daily health check of the live site: opens a few companies through the same API the app uses,
// parses them with the app's own code, and exits non-zero (so GitHub emails you) if a source breaks.
// Usage: node scripts/health.mjs [https://td-a36557b4.pages.dev]
import {parseCompanyFacts} from '../public/js/sec.js';
import {buildModel} from '../public/js/model.js';
import {parseStooq, parseNasdaq, parseTreasury, parseFred} from '../public/js/sources.js';
import {parseChart} from '../public/js/yahoo.js';
import {appendFileSync} from 'node:fs';

const BASE = (process.argv[2] || process.env.TD_URL || 'https://td-a36557b4.pages.dev').replace(/\/$/, '');
const TICKERS = (process.env.TD_TICKERS || 'V,JPM,WRBY,MLM').split(',');
const rows = [], fails = [], warns = [];
const ok = (what, detail) => rows.push(`| ok | ${what} | ${detail} |`);
const bad = (what, detail) => { rows.push(`| BROKEN | ${what} | ${detail} |`); fails.push(`${what}: ${detail}`); };
const warn = (what, detail) => { rows.push(`| warning | ${what} | ${detail} |`); warns.push(`${what}: ${detail}`); };

async function get(path, fresh = true) {
  const url = BASE + path + (fresh ? (path.includes('?') ? '&' : '?') + 'fresh=1' : '');
  // Through the site's sign-in with the checks' service token, when one is set
  const ah = process.env.TD_ACCESS_ID ? {'cf-access-client-id': process.env.TD_ACCESS_ID, 'cf-access-client-secret': process.env.TD_ACCESS_SECRET} : {};
  const r = await fetch(url, {headers: {'user-agent': 'TickerDesk health check', ...ah}, redirect: 'manual'});
  return {ok: r.ok, status: r.status, src: r.headers.get('x-source') || '', text: await r.text()};
}
const J = t => { try { return JSON.parse(t); } catch { return null; } };

async function main() {
  const t = await get('/tickers.json', false);
  let list = J(t.text);
  if (!t.ok || !list?.data?.length) { const s = await get('/api/sec?f=tickers', false); list = J(s.text); }
  if (!list?.data?.length) { bad('SEC ticker list', `HTTP ${t.status}`); return; }
  ok('SEC ticker list', `${list.data.length} companies`);
  const f = list.fields, iC = f.indexOf('cik'), iT = f.indexOf('ticker');
  for (const sym of TICKERS) {
    const row = list.data.find(d => String(d[iT]).toUpperCase() === sym);
    if (!row) { bad(sym, 'not in the SEC list'); continue; }
    const cik = String(row[iC]).padStart(10, '0');
    try {
      const facts = await get(`/api/sec?f=facts&cik=${cik}`);
      if (!facts.ok) bad(`${sym} statements`, `SEC facts HTTP ${facts.status}`);
      else {
        const p = parseCompanyFacts(J(facts.text)), m = buildModel(p);
        const rev = m.lines.revenue?.[m.latestKey]?.v;
        if (!(rev > 0)) bad(`${sym} statements`, `no revenue for ${m.latestKey}`);
        else ok(`${sym} statements`, `${m.latestKey} revenue $${rev >= 1e9 ? (rev / 1e9).toFixed(rev < 1e10 ? 1 : 0) + 'B' : (rev / 1e6).toFixed(0) + 'M'}, ${m.quarters.length} quarters`);
      }
      const subs = await get(`/api/sec?f=subs&cik=${cik}`);
      const recent = J(subs.text)?.filings?.recent;
      if (!subs.ok || !recent?.form?.length) bad(`${sym} filings`, `HTTP ${subs.status}`);
      else ok(`${sym} filings`, `latest ${recent.form[0]} filed ${recent.filingDate[0]}`);
      const c = await get(`/api/px?f=chart&s=${sym}`);
      let px = null;
      if (c.ok) px = c.src === 'Stooq' ? parseStooq(c.text) : c.src === 'Nasdaq' ? parseNasdaq(J(c.text)) : parseChart(J(c.text));
      if (!px || !(px.last > 0)) bad(`${sym} price`, `HTTP ${c.status} from ${c.src || 'unknown'}`);
      else if (!c.src || c.src === 'Yahoo') warn(`${sym} price`, `$${px.last.toFixed(2)}, but from Yahoo: Stooq and Nasdaq both failed`);
      else ok(`${sym} price`, `$${px.last.toFixed(2)} from ${c.src}`);
    } catch (e) { bad(sym, e.message); }
  }
  const rf = await get('/api/px?f=rf');
  const r = rf.src === 'Treasury' ? parseTreasury(rf.text) : rf.src === 'FRED' ? parseFred(rf.text) : null;
  if (!rf.ok) bad('10-year yield', `HTTP ${rf.status}`);
  else if (!r) warn('10-year yield', `came from ${rf.src || 'Yahoo'}, not Treasury or FRED`);
  else ok('10-year yield', `${(r.rf * 100).toFixed(2)}% from ${rf.src}`);
  const res = await get('/api/research', false);
  // The checks never get your research: it must answer locked to them
  if (!res.ok || !J(res.text)) bad('Your research', `HTTP ${res.status}`);
  else if (!J(res.text).locked) bad('Your research', 'answered unlocked to the health check: it should only open for you, signed in');
  else ok('Your research', `answers locked to the check (${J(res.text).why || 'locked'})`);
  const home = await get('/', false);
  if (!home.ok) bad('Home page', `HTTP ${home.status}`); else ok('Home page', 'loads');
}

await main().catch(e => bad('health check', e.message));
const head = `### Ticker Desk health: ${fails.length ? fails.length + ' broken' : 'all sources working'}${warns.length ? `, ${warns.length} warning(s)` : ''}`;
const md = [head, '', '| | Check | Result |', '|---|---|---|', ...rows].join('\n');
console.log(md);
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, md + '\n');
for (const x of fails) console.log(`::error::${x}`);
for (const x of warns) console.log(`::warning::${x}`);
process.exit(fails.length ? 1 : 0);
