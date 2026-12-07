// Saves the raw SEC sources behind each company's statements (company facts, submissions, and the statement
// pages of the filings the As reported section reads), so parser changes can be checked offline against
// every company. Read-only; writes OUT/<TICKER>/... for the workflow to keep as an artifact.
// Usage: SEC_UA=... node scripts/capture.mjs OUT [TICKERS]
import {readFileSync, writeFileSync, mkdirSync} from 'node:fs';
import {join} from 'node:path';
import {pickStatements} from '../public/js/asreported.js';
const UA = process.env.SEC_UA || 'TickerDesk personal research';
const out = process.argv[2]; if (!out) { console.error('usage: capture.mjs OUT [TICKERS]'); process.exit(2); }
let syms = (process.argv[3] || '').split(',').filter(Boolean);
if (!syms.length) syms = Object.keys(JSON.parse(readFileSync(new URL('../research/research.json', import.meta.url)))).filter(k => k !== '_meta');
let last = 0;
const get = async (u, text) => {
  const w = Math.max(0, last + 130 - Date.now()); last = Date.now() + w; await new Promise(r => setTimeout(r, w));
  for (let i = 0; i < 4; i++) { const r = await fetch(u, {headers: {'User-Agent': UA}}); if (r.ok) return text ? r.text() : r.json();
    if (r.status !== 429 && r.status !== 503) throw new Error(r.status + ' ' + u); await new Promise(r => setTimeout(r, 1500 * (i + 1))); }
  throw new Error('retries ' + u);
};
const tick = await get('https://www.sec.gov/files/company_tickers_exchange.json');
const cikOf = Object.fromEntries(tick.data.map(r => [r[2], r[0]]));
const IR = JSON.parse(readFileSync(new URL('../public/ir.json', import.meta.url), 'utf8') || '{}');
for (const sym of syms) {
  const cik = cikOf[sym] || cikOf[sym.replace('.', '-')] || cikOf[sym.replace(/\..*$/, '')] || IR[sym]?.cik;   // SEC writes BRK.B as BRK-B
  if (!cik) { console.log(sym, 'no CIK'); continue; }
  const dir = join(out, sym); mkdirSync(join(dir, 'r'), {recursive: true});
  try {
    const c10 = String(cik).padStart(10, '0');
    const subs = await get(`https://data.sec.gov/submissions/CIK${c10}.json`);
    writeFileSync(join(dir, 'subs.json'), JSON.stringify(subs));
    writeFileSync(join(dir, 'facts.json'), JSON.stringify(await get(`https://data.sec.gov/api/xbrl/companyfacts/CIK${c10}.json`)));
    const rows = r => r.form.map((form, i) => ({form, date: r.filingDate[i], acc: r.accessionNumber[i], period: r.reportDate[i]}));
    let all = rows(subs.filings.recent).filter(f => /^(10-K|10-KT|20-F|40-F|10-Q)$/.test(f.form));
    // a heavy filer (a bank's note offerings) pushes its 10-Qs out of the recent list: read the older pages too
    for (const f of subs.filings.files || []) { if (all.filter(x => x.form === '10-Q').length >= 8 && all.filter(x => x.form !== '10-Q').length >= 4) break;
      const more = await get('https://data.sec.gov/submissions/' + f.name); writeFileSync(join(dir, f.name), JSON.stringify(more));
      all.push(...rows(more).filter(x => /^(10-K|10-KT|20-F|40-F|10-Q)$/.test(x.form))); }
    const picks = [...all.filter(f => f.form !== '10-Q').slice(0, 4), ...all.filter(f => f.form === '10-Q').slice(0, 8)].sort((a, b) => b.date.localeCompare(a.date));
    const list = [];
    for (const f of picks) {
      const base = `https://www.sec.gov/Archives/edgar/data/${+cik}/${f.acc.replace(/-/g, '')}/`;
      try {
        const xml = await get(base + 'FilingSummary.xml', true); writeFileSync(join(dir, 'r', f.acc + '.FilingSummary.xml'), xml);
        const want = pickStatements(xml), files = {};
        for (const k of ['is', 'bs', 'cf']) if (want[k]) { writeFileSync(join(dir, 'r', `${f.acc}.${k}.htm`), await get(base + want[k].file, true)); files[k] = want[k].file; }
        list.push({...f, files});
      } catch (e) { console.log(sym, f.acc, e.message.slice(0, 80)); }
    }
    writeFileSync(join(dir, 'filings.json'), JSON.stringify({cik, picks: list}));
    console.log(sym, 'saved', list.length, 'filings');
  } catch (e) { console.log(sym, 'ERR', e.message.slice(0, 100)); }
}
