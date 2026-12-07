// Prints what live sources look like, so parsers can be checked against them. Read-only.
import {parseIx} from '../public/js/fdso.js';
import {htmlToText, extractOutlook} from '../public/js/text.js';
import {OPS_TAGS, breakdowns, employeesFrom, propertiesFrom, capitalFrom, capitalHeadline, reservesFrom, loansFrom, proxyPay} from '../public/js/ops.js';
import {execSync} from 'node:child_process';
import {writeFileSync} from 'node:fs';
const UA = process.env.SEC_UA || 'TickerDesk personal research';
const H = {'User-Agent': UA, 'Accept-Encoding': 'gzip, deflate'};
const sleep = ms => new Promise(r => setTimeout(r, ms));
const get = async (u, text, h = H) => { await sleep(150); const r = await fetch(u, {headers: h}); if (!r.ok) throw new Error(u + ' ' + r.status); return text ? r.text() : r.json(); };
const pad = c => String(c).padStart(10, '0');
const J = o => JSON.stringify(o, (k, v) => typeof v === 'number' && Math.abs(v) >= 1e5 ? +(v / 1e6).toFixed(1) + 'm' : v);
const doc = async (cik, r, i) => get(`https://www.sec.gov/Archives/edgar/data/${cik}/${r.accessionNumber[i].replace(/-/g, '')}/${r.primaryDocument[i]}`, true);
const safe = async (label, f) => { try { await f(); } catch (e) { console.log('ERR', label, e.message); } };

// FDIC (no key): all fields of one quarter's financials, so the loan-type and capital fields can be picked
await safe('fdic', async () => {
  const inst = await get('https://api.fdic.gov/banks/institutions?filters=' + encodeURIComponent('CERT:628') + '&limit=1&format=json', false, {});
  const id = inst.data?.[0]?.data || {}; console.log('inst keys', Object.keys(id).join(','));
  console.log('inst', J(Object.fromEntries(Object.entries(id).filter(([k]) => /NAME|HCR|RSSD|CERT|ASSET|DEP|STALP|ACTIVE|REPDTE|OFFDOM|SPEC/.test(k)))));
  const fin = await get('https://api.fdic.gov/banks/financials?filters=CERT:628&sort_by=REPDTE&sort_order=DESC&limit=1&format=json', false, {});
  const d = fin.data?.[0]?.data || {}; const ks = Object.keys(d).sort();
  console.log('fin keys', ks.length); console.log(ks.join(','));
  console.log('fin vals', J(Object.fromEntries(ks.filter(k => /^(REPDTE|ASSET|DEP|DEPDOM|LN|RBC|IDT|RWA|NTLN|NCLN|NIM|ROA|ROE|EEFF|EQ|INTAN|NETINC|ELNATR|SC)/.test(k)).map(k => [k, d[k]]))));
  const agg = await get('https://api.fdic.gov/banks/financials?filters=' + encodeURIComponent('REPDTE:20250630') + '&agg_by=REPDTE&agg_sum_fields=ASSET,DEP,LNLSGR&limit=1&format=json', false, {}).catch(e => ({err: e.message}));
  console.log('agg', J(agg).slice(0, 600));
  const hc = await get('https://api.fdic.gov/banks/institutions?filters=' + encodeURIComponent('NAMEHCR:"U S BANCORP" AND ACTIVE:1') + '&fields=CERT,NAME,NAMEHCR,RSSDHCR,ASSET&limit=5&format=json', false, {}).catch(e => ({err: e.message}));
  console.log('hc USB', J(hc).slice(0, 800));
  const sod = await get('https://api.fdic.gov/banks/sod?filters=' + encodeURIComponent('CERT:628 AND YEAR:2025') + '&limit=1&format=json', false, {}).catch(e => ({err: e.message}));
  console.log('sod', J(sod).slice(0, 1200));
});
// SEC parsers
const run = async (sym, cik, opts) => safe(sym, async () => {
  console.log('\n#####', sym);
  const s = await get(`https://data.sec.gov/submissions/CIK${pad(cik)}.json`); const r = s.filings.recent;
  const ik = r.form.findIndex(x => x === '10-K'), iq = r.form.findIndex(x => /^10-[KQ]$/.test(x));
  let hk = await doc(cik, r, ik); let ixk = parseIx(hk, OPS_TAGS); let tk = htmlToText(hk);
  if ((ixk?.facts.length || 0) < 300) {   // the annual report may sit in an exhibit (EX-13)
    const dir = `https://www.sec.gov/Archives/edgar/data/${cik}/${r.accessionNumber[ik].replace(/-/g, '')}/`;
    const idx = await get(dir + 'index.json');
    const items = idx.directory.item.filter(x => /\.htm$/i.test(x.name) && x.name !== r.primaryDocument[ik]).sort((a, b) => (+b.size || 0) - (+a.size || 0));
    console.log(' INDEX', items.slice(0, 6).map(x => x.name + ':' + x.size).join(', '));
    for (const it of items.slice(0, 2)) { const h2 = await get(dir + it.name, true); const ix2 = parseIx(h2, OPS_TAGS); console.log('  ex', it.name, 'facts', ix2?.facts.length); if ((ix2?.facts.length || 0) > (ixk?.facts.length || 0)) { ixk = {facts: [...(ixk?.facts || []), ...ix2.facts], symbols: ixk?.symbols, texts: ixk?.texts}; tk = tk + '\n' + htmlToText(h2); } }
  }
  const empS = tk.replace(/\n+/g, ' ').split(/(?<=[.;])\s+(?=[A-Z])/).filter(x => /employ|teammate|headcount|workforce/i.test(x) && /\d{1,3},\d{3}|\d{3,}/.test(x)).slice(0, 6);
  console.log(' EMPS', J(empS.map(x => x.slice(0, 220))));
  console.log(' ITEM2', J([...tk.matchAll(/Items?\s*1?\s*(?:and|&)?\s*2\b.{0,60}/gi)].slice(0, 8).map(m => m.index + ': ' + m[0].replace(/\s+/g, ' '))));
  console.log('10-K', r.filingDate[ik], 'size', hk.length, 'ops facts', ixk?.facts.length);
  const b = breakdowns(ixk); for (const [ax, ms] of Object.entries(b)) for (const [k, m] of Object.entries(ms)) console.log(' BD', ax, k, m.periods.join(','), J(Object.fromEntries(Object.entries(m.members).slice(0, 12).map(([n, v]) => [n, v[m.periods.at(-1)]]))));
  console.log(' EMP', J(employeesFrom(ixk, tk)));
  const p = propertiesFrom(tk); console.log(' PROP', p ? J({counts: p.counts.map(c => [c.n, c.what]), rows: p.rows.slice(0, 8), text: p.text.slice(0, 400)}) : null);
  if (opts?.bank) { const hq = await doc(cik, r, iq); const ixq = parseIx(hq, OPS_TAGS); const c = capitalFrom(ixq); console.log(' CAP', c?.date, c?.rows.length); for (const x of (c?.rows || []).slice(0, 60)) console.log('   ', x.tag, '|', x.dims, '|', x.v, x.unit); console.log(' CAPH', J(capitalHeadline(c))); console.log(' LOANS', J(loansFrom(ixq))); console.log(' LOANS10K', J(loansFrom(ixk))); const lax = {}; for (const f of [...ixq.facts, ...ixk.facts]) if (/FinancingReceivable|LoansAndLeases/.test(f.n)) for (const k of Object.keys(f.d)) lax[k] = (lax[k] || 0) + 1; console.log(' LOANAXES', J(lax)); }
  if (opts?.oil) { const rs = reservesFrom(ixk); console.log(' RES', rs?.length); for (const x of (rs || []).slice(0, 30)) console.log('   ', J(x)); }
  if (opts?.ins) { const tri = ixk.facts.filter(f => /ShortDuration/.test(f.n)); console.log(' TRI', tri.length, [...new Set(tri.map(f => f.n))].slice(0, 15).join(','), J(tri.slice(0, 3).map(f => ({n: f.n, d: f.d, e: f.e, v: f.v})))); }
  const ip = r.form.findIndex(x => x === 'DEF 14A');
  if (ip >= 0) { const hp = await doc(cik, r, ip); const pp = proxyPay(hp, htmlToText(hp)); console.log(' PROXY', r.filingDate[ip], 'size', hp.length, J({years: pp.years, names: pp.peoNames, measure: pp.measure, ratio: pp.payRatio, median: pp.medianPay, sct: pp.sct && {head: pp.sct.head, rows: pp.sct.rows.slice(0, 6)}})); }
  else console.log(' no DEF 14A in recent filings');
  if (opts?.outlook) { const i = r.form.findIndex((f, j) => f === '8-K' && /2\.02/.test(r.items[j])); const idx = await get(`https://www.sec.gov/Archives/edgar/data/${cik}/${r.accessionNumber[i].replace(/-/g, '')}/${r.accessionNumber[i]}-index.htm`, true); const m = idx.match(/href="(\/Archives\/[^"]+\.htm)"[^<]*<\/a>\s*<\/td>\s*<td[^>]*>\s*EX-99\.1/i); if (m) { const o = extractOutlook(htmlToText(await get('https://www.sec.gov' + m[1], true)), r.filingDate[i]); console.log(' OUTLOOK', J(o.items.map(x => [x.label, x.period.label, x.low, x.high]))); } else console.log(' no ex99 link'); }
});
// NRP: the revenue read from its filings' own total, and what each period's product lines and other income add up to
await safe('NRP rev', async () => {
  const {revenueGap, revenueFromFilings, REV_WANT} = await import('../public/js/sec.js');
  const cik = 1171486, facts = await get(`https://data.sec.gov/api/xbrl/companyfacts/CIK${pad(cik)}.json`), s = await get(`https://data.sec.gov/submissions/CIK${pad(cik)}.json`);
  const gap = revenueGap(facts.facts, s.filings.recent); console.log('NRP gap', gap.map(g => g.form + ' ' + g.period).join(', '));
  const docs = [];
  for (const g of gap) { const h = await get(`https://www.sec.gov/Archives/edgar/data/${cik}/${g.acc.replace(/-/g, '')}/${g.doc}`, true); docs.push({...g, ix: parseIx(h, REV_WANT)}); }
  for (const d of docs) {
    const rows = {};
    for (const f of d.ix.facts) { if (f.i) continue; const k = f.s + '..' + f.e; const dk = Object.entries(f.d || {}).map(([a, m]) => a + '=' + m).join('&'); (rows[k] = rows[k] || {})[f.ns + ':' + f.n + (dk ? '|' + dk : '')] = f.v; }
    console.log('NRP', d.form, d.period); for (const [k, v] of Object.entries(rows)) console.log('  ', k, J(v));
  }
  const r = revenueFromFilings(facts.facts, docs); console.log('NRP result', r.cutoff, J(r.entries.map(e => [e.start, e.end, e.val])));
});
await run('CVNA', 1690820);
await run('V', 1403161);
await run('NUE', 73309);
await run('JPM', 19617, {bank: true});
await run('USB', 36104, {bank: true});
await run('DVN', 1090012, {oil: true});
await run('PGR', 80661, {ins: true});
