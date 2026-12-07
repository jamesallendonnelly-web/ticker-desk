// Build step: guidance and KPIs said on earnings calls. Reads the call transcripts saved on the
// "transcripts" branch (transcripts/data/TICKER/YYYYQn.json, fetched daily by their own workflow) and keeps
// only the guided figures and retail KPIs that management states on each call. No transcript text is kept
// or served: the output holds numbers, periods and labels, and the transcripts stay off the site.
// Usage: SEC_UA="name contact" node scripts/calls.mjs <transcripts/data dir> public/data/calls.json
import {readFileSync, writeFileSync, readdirSync, existsSync, mkdirSync} from 'node:fs';
import {join, dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {extractOutlook} from '../public/js/text.js';
import {extractRetailKpis} from '../public/js/retail.js';

const GUIDE = /\b(expect|expects|expected|outlook|guidance|guide|guiding|anticipat\w*|forecast\w*|target\w*|range of|reaffirm\w*|reiterat\w*|rais\w+ our|narrow\w*)\b/i;
const split = t => String(t || '').split(/(?<=[.!?])\s+(?=[A-Z"$(])/).map(s => s.trim()).filter(s => s.length > 20 && s.length < 900);
const mgmt = t => !/analyst|operator/i.test(`${t.title || ''} ${t.speaker || ''}`);

// Spoken periods made explicit for the outlook reader, from the call's own fiscal quarter: on a Q1 to Q3
// call "this year" is the current fiscal year; on a Q4 call (held after the year ended) "this year" and
// "next year" are the new one. "Next quarter" and "this quarter" are the quarter after the one reported.
const ORD = ['', 'first', 'second', 'third', 'fourth'];
export function placeWords(s, q, fy) {
  if (!q || !fy) return s;
  const cur = q === 4 ? fy + 1 : fy, nq = q === 4 ? 1 : q + 1, ny = q === 4 ? fy + 1 : fy;
  return s.replace(/\b(?:for\s+)?(?:this|the\s+current|the\s+full|this\s+full|the\s+fiscal|this\s+fiscal)[- ]year\b/gi, m => `${/^for/i.test(m) ? 'for ' : ''}full year ${cur}`)
    .replace(/\bnext\s+(?:fiscal\s+)?year\b/gi, `full year ${q === 4 ? fy + 1 : fy + 1}`)
    .replace(/\b(?:the\s+)?(?:next|this|current|coming)\s+quarter\b/gi, `the ${ORD[nq]} quarter of ${ny}`)
    // "for 2026" / "for fiscal 2026" said on a call is the full year
    .replace(/\b(for|in)\s+(?:fiscal\s+(?:year\s+)?|FY\s?)?(20\d\d)\b(?!\s*(?:first|second|third|fourth|Q[1-4]|quarter|half))/gi, '$1 full year $2');
}

// Management's guidance sentences, each with the sentence before when that one names the period
export function callSentences(d, q, fy) {
  const turns = d.turns?.length ? d.turns.filter(mgmt) : [{text: d.text}];
  const out = [];
  for (const t of turns) {
    const ss = split(t.text);
    ss.forEach((s, i) => {
      if (!GUIDE.test(s) || !/\d/.test(s) || /forward-looking|safe harbor|non-gaap (?:financial )?measures/i.test(s)) return;
      const prev = ss[i - 1];
      out.push(placeWords(prev && prev.length < 220 && /\b(20\d\d|quarter|full[- ]year|fiscal)\b/i.test(prev) && !GUIDE.test(prev) ? prev + ' ' + s : s, q, fy));
    });
  }
  return out;
}

// One call -> its guided figures (no text), read in pieces with the same outlook reader the releases use
// Speech is looser than a release, so a call's dollar figure is kept only when it is a range with its
// period named (a single number on a call is as often an impact or a segment as a guide); net income and
// operating income are left out, since on calls those words are mostly about a segment, expenses or net
// interest income
export const keepCall = it => !!(it.period?.kind && it.period.kind !== '?' && it.period.year && !['netIncome', 'opIncome'].includes(it.metric)
  && (it.unit !== '$' || (it.high > it.low && (/eps/i.test(it.metric) || Math.max(Math.abs(it.low), Math.abs(it.high)) >= 1e6))));
export let dropped = 0;
// The link for a call's figures: the company's own posted transcript or its SEC filing, else null
export const ownSource = d => d?.source?.url && ['sec', 'company'].includes(d.source.kind) && /^https:\/\//.test(d.source.url) && !/alphavantage\.co/.test(d.source.url) ? d.source.url : null;
export function callOutlook(d, date, q, fy) {
  const ss = callSentences(d, q, fy), items = [], seen = new Set();
  for (let i = 0; i < ss.length;) {
    const chunk = []; let n = 0;
    while (i < ss.length && (n + ss[i].length < 3200 || !chunk.length)) { chunk.push(ss[i]); n += ss[i].length + 1; i++; }
    for (const it of extractOutlook('Call outlook\n' + chunk.join('\n'), date).items) {
      const k = it.metric + '|' + it.period?.label; if (seen.has(k)) continue; seen.add(k);
      // a year that had already ended when the call was held is a result, not guidance
      if (!keepCall(it) || !/20\d\d/.test(it.period.label || '') || (it.period.kind === 'FY' && it.period.year < (q === 4 ? fy + 1 : fy))) { dropped++; continue; }
      const {text, ...x} = it;
      for (const k of ['low', 'high', 'mid']) if (typeof x[k] === 'number') x[k] = +x[k].toPrecision(6);
      items.push(x);
    }
  }
  return items;
}

// One call -> its retail KPIs, numbers only
export function callKpis(d, q, fy) {
  const text = (d.turns?.length ? d.turns.filter(mgmt).map(t => t.text) : [d.text]).join('\n');
  const k = extractRetailKpis(text);
  // A store count said alone on a call is too thin (a lender's "313 portfolio companies" reads the same);
  // a call's KPIs count only with a comp or AUV, or a count with its net openings
  if (!k || !(k.comps || k.auv || (k.stores && k.netNew != null))) return null;
  return {end: k.end || null, q: k.q || q, fy: k.fy || fy, comps: k.comps && {v: k.comps.v}, stores: k.stores && {n: k.stores.n, what: k.stores.what},
    netNew: k.netNew ?? null, auv: k.auv && {v: k.auv.v, weekly: k.auv.weekly}};
}

// The call's date: the earnings 8-K (item 2.02) filed within 80 days after the fiscal quarter ended,
// from SEC's submissions list; else a month after the quarter ended. Calls are held the day of the release
// or the day after, so the 8-K date places relative wording ("next year", "this quarter").
const pad = n => String(n).padStart(2, '0');
function quarterEnd(fye, q, fy) {
  const m = +String(fye || '').slice(0, 2) || 12;
  let mm = m - 3 * (4 - q), yy = fy; while (mm <= 0) { mm += 12; yy--; }
  return new Date(Date.UTC(yy, mm, 0));   // last day of that month
}
export function callDate(subs, q, fy) {
  const fye = subs?.fiscalYearEnd, r = subs?.filings?.recent;
  for (const y of [fy, fy + 1]) {
    // results come at least ten days after the quarter (banks are first, at about two weeks); a 6-K says
    // nothing of what it holds, so one is taken only from three weeks on
    const end = quarterEnd(fye, q, y), day = n => new Date(+end + n * 864e5).toISOString().slice(0, 10), hi = day(80);
    if (r) for (let i = r.form.length - 1; i >= 0; i--) {
      if (!/^(8-K|6-K)$/.test(r.form[i]) || (r.form[i] === '8-K' && !/2\.02/.test(r.items?.[i] || ''))) continue;
      if (r.filingDate[i] >= day(r.form[i] === '6-K' ? 21 : 10) && r.filingDate[i] <= hi) return r.filingDate[i];
    }
    if (y === fy && !r) break;
  }
  const end = quarterEnd(fye, q, fy);
  return new Date(Math.min(+end + 30 * 864e5, Date.now())).toISOString().slice(0, 10);
}

// Betas management states on the call: which beta, the figure (or range), whether it is achieved so far,
// expected, or from a past cycle, and which way rates were moving. Numbers and labels only; no wording kept.
export function callBetas(d) {
  const turns = d.turns?.length ? d.turns.filter(mgmt) : [{text: d.text}];
  const out = [], seen = new Set();
  for (const t of turns) {
    const ss = split(t.text);
    ss.forEach((s, i) => {
      if (!/\bbetas?\b/i.test(s) || !/\d\s?(?:%|percent)/i.test(s)) return;
      const ctx = (ss[i - 1] || '') + ' ' + s;
      const kind = /liquid deposit beta/i.test(s) ? 'liquid deposit' : /interest[- ]bearing deposit beta/i.test(s) ? 'interest-bearing'
        : /\b(?:loan|asset)s? betas?\b/i.test(s) ? (/asset/i.test(s.match(/\b(?:loan|asset)s? betas?\b/i)[0]) ? 'asset' : 'loan')
        : /\bpricing beta\b[^.]{0,40}\b(?:originat\w*|loan)\b/i.test(s) ? 'loan'
        : /deposit|savings|\bCDs?\b/i.test(ctx) ? 'deposit' : null;
      if (!kind) return;
      // The figure nearest after the word beta: a range "60% to 70%" / "60 to 70%" or a single percent
      const at = s.search(/\bbetas?\b/i), rest = s.slice(at), before = s.slice(0, at);
      const P = String.raw`(\d{1,3}(?:\.\d)?)\s?(?:%|percent)`;
      let m = rest.match(new RegExp(String.raw`(\d{1,3}(?:\.\d)?)\s?(?:%|percent)?\s?(?:to|-|–|and)\s?` + P, 'i')), lo = null, hi = null, v = null;
      if (m) { lo = +m[1]; hi = +m[2]; }
      else if ((m = rest.match(new RegExp(P, 'i')))) v = +m[1];
      else if ((m = before.match(new RegExp(P + String.raw`[^.%]{0,25}$`, 'i')))) v = +m[1];
      else return;
      const ok = x => x == null || (x > 0 && x <= 150);
      if (!ok(v) || !ok(lo) || !ok(hi) || (lo != null && hi < lo)) return;
      const sense = /\b(?:prior|previous|last|recent|past)\b[^.]{0,30}\bcycles?\b|\bpreviously\b/i.test(s) ? 'prior cycle'
        : /\b(?:expect\w*|anticipat\w*|outlook|forecast\w*|assum\w*|will|should|would|could|likely|target\w*)\b/i.test(s) ? 'expected' : 'achieved';
      const cycle = /\b(?:hik\w*|ris(?:e|es|ing)|increas\w*|tighten\w*)\b/i.test(s) ? 'hiking' : /\b(?:cut\w*|reduction|fall(?:s|ing)?|declin\w*|decreas\w*|easing|lower rates?)\b/i.test(s) ? 'cutting' : null;
      const key = [kind, v, lo, hi, sense].join('|'); if (seen.has(key)) return; seen.add(key);
      out.push({kind, sense, ...(cycle ? {cycle} : {}), ...(v != null ? {v: v / 100} : {lo: lo / 100, hi: hi / 100})});
    });
  }
  return out;
}

async function main([dir, out]) {
  if (!dir || !existsSync(dir)) { console.log(`No transcripts folder (${dir}); writing an empty file.`); }
  const UA = process.env.SEC_UA || 'TickerDesk personal research';
  let tickers = {};
  const local = join(dirname(fileURLToPath(import.meta.url)), '..', 'public', 'tickers.json');
  try { const t = existsSync(local) ? JSON.parse(readFileSync(local))
      : await (await fetch('https://www.sec.gov/files/company_tickers_exchange.json', {headers: {'User-Agent': UA}})).json();
    const f = t.fields; for (const row of t.data) { const o = Object.fromEntries(f.map((k, i) => [k, row[i]])); tickers[o.ticker] = o.cik; } }
  catch { console.log('::warning::SEC ticker list unavailable; call dates estimated from the quarter end.'); }
  const res = {_meta: {built: new Date().toISOString(), calls: 0, figures: 0, left: 0}};
  const subsCache = {};
  const subsOf = async sym => {
    if (sym in subsCache) return subsCache[sym];
    const cik = tickers[sym]; if (!cik) return (subsCache[sym] = null);
    await new Promise(r => setTimeout(r, 150));
    try { const r = await fetch(`https://data.sec.gov/submissions/CIK${String(cik).padStart(10, '0')}.json`, {headers: {'User-Agent': UA}}); return (subsCache[sym] = r.ok ? await r.json() : null); }
    catch { return (subsCache[sym] = null); }
  };
  for (const sym of dir && existsSync(dir) ? readdirSync(dir).filter(s => !s.startsWith('_')) : []) {
    const list = [];
    for (const fn of readdirSync(join(dir, sym)).filter(f => /^\d{4}Q[1-4]\.json$/.test(f)).sort()) {
      try {
        const d = JSON.parse(readFileSync(join(dir, sym, fn), 'utf8'));
        const [fy, q] = fn.replace('.json', '').split('Q').map(Number);
        const date = d.date ? String(d.date).slice(0, 10) : callDate(await subsOf(sym), q, fy);
        const items = callOutlook(d, date, q, fy), kpi = callKpis(d, q, fy);
        // A company's own posted file is linked; a transcript from a data service is not (it isn't served)
        // Only calls the company posted itself or filed with the SEC count; a transcript from a data service
        // (Alpha Vantage) stays in the private archive for reading, and none of its figures reach the site
        const own = ownSource(d);
        if (!own) { res._meta.thirdParty = (res._meta.thirdParty || 0) + 1; continue; }
        const betas = callBetas(d);
        list.push({id: `call:${sym}:${fy}Q${q}`, url: own, title: `Q${q} ${fy} ${d.event || 'earnings call'}`, date, q, fy, items, kpi, ...(betas.length ? {betas} : {})});
        res._meta.calls++; res._meta.figures += items.length;
      } catch (e) { console.log(`::warning::${sym} ${fn}: ${e.message}`); }
    }
    // Guidance moves by a few percent between calls, not by half: an earlier figure far from a later call's
    // for the same metric and period was misread (a quarter or a segment), so it is left out
    const later = {};
    for (let i = list.length - 1; i >= 0; i--) list[i].items = list[i].items.filter(it => {
      const k = it.metric + '|' + it.period?.label, m = (it.low + it.high) / 2, l = later[k];
      if (l != null && it.unit === '$' && (m / l > 1.5 || l / m > 1.5)) { dropped++; res._meta.figures--; return false; }
      if (l == null) later[k] = m; return true;
    });
    if (list.length) res[sym] = list;
  }
  res._meta.left = dropped;
  if (out) { mkdirSync(dirname(out), {recursive: true}); writeFileSync(out, JSON.stringify(res)); }
  console.log(`Calls read: ${res._meta.calls} from ${Object.keys(res).length - 1} companies; ${res._meta.figures} guided figures kept (numbers only), ${dropped} left out as too loose.`);
  return res;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) await main(process.argv.slice(2));
