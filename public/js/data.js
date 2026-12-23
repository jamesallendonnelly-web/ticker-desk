// Fetches everything one company page needs, through the site's own /api pass-throughs.
import {pickStatements, parseR, buildAsReported, laterQuarters, periodicFromFacts} from './asreported.js';
import {parseCompanyFacts, revenueGap, revenueFromFilings, withFilingRevenue, REV_WANT} from './sec.js';
import {prospectusDocs, prospectusFacts, withProspectus} from './prospectus.js';
import {parseIx, capitalFacts, fillClassPerShare, withTextRatios} from './fdso.js';
import {htmlToText, extractOutlook, extractMarket, parseForm4} from './text.js';
import {parseInstance, parseLabels, instanceName, labelsName, pickSegmentFilings, buildSegments} from './segments.js';
import {parseDebtInstance, buildDebt, pickDebtFilings, mergeDebt} from './debt.js';
import {OPS_TAGS, breakdowns, employeesFrom, propertiesFrom, capitalFrom, capitalHeadline, cet1FromText, reservesFrom, loansFrom, proxyPay, covenantsFromText, capitalReqFromText, bdcCoverageFromText, premiumLimitFromText, creditAgreementLinks} from './ops.js';
import {companyType} from './layouts.js';
import {afterTaxFromText, floatFromText, uwPretaxFromText, eqGainsFromText} from './brk.js';
import {extractRetailKpis, storesFromFacts} from './retail.js';
import {naicFor, tokens} from './naic.js';
import {rng} from './quality.js';
import {parse13} from './owners.js';
// Bump when parsing changes, so copies saved on a device are re-read from the (fast) server store.
export const PARSER = 76;
import {parseChart} from './yahoo.js';
import {parseStooq, parseNasdaq, parseTreasury, parseFred, parseFx, parseFilingIndex, pickExhibits, materialKind} from './sources.js';

let tickers = null;          // [{t, n, cik, x}]
export async function getTickers() {
  if (tickers) return tickers;
  // A copy saved at deploy time comes first (fast); the live SEC list is the fallback.
  let j = null, status = 0;
  for (const url of ['/tickers.json', '/api/sec?f=tickers']) {
    try { const r = await fetch(url); status = r.status; if (r.ok) { const x = await r.json(); if (x && Array.isArray(x.data) && x.data.length) { j = x; break; } } } catch { /* try next */ }
  }
  if (!j) throw new Error('SEC ticker list unavailable (' + status + ')');
  const f = j.fields, iC = f.indexOf('cik'), iN = f.indexOf('name'), iT = f.indexOf('ticker'), iX = f.indexOf('exchange');
  tickers = j.data.map(d => ({t: String(d[iT]).toUpperCase(), n: d[iN], cik: d[iC], x: d[iX] || ''}));
  return tickers;
}

// Local search over the SEC list: exact ticker, then ticker prefix, then name words.
export function searchLocal(list, q, n = 8) {
  q = q.trim().toUpperCase(); if (!q) return [];
  const exact = [], pre = [], name = [];
  for (const c of list) {
    if (c.t === q) exact.push(c);
    else if (c.t.startsWith(q)) pre.push(c);
    else if (q.length >= 2 && c.n.toUpperCase().includes(q)) name.push(c);
    if (exact.length + pre.length > 40 && name.length > 40) break;
  }
  pre.sort((a, b) => a.t.length - b.t.length || a.t.localeCompare(b.t));
  const rank = c => /^(NYSE|Nasdaq)$/i.test(c.x) ? 0 : 1;
  name.sort((a, b) => rank(a) - rank(b) || a.n.length - b.n.length);
  const seen = new Set(), out = [];
  for (const c of [...exact, ...pre, ...name]) { if (seen.has(c.cik + c.t)) continue; seen.add(c.cik + c.t); out.push(c); if (out.length >= n) break; }
  return out;
}

// Every /api answer says when its data was fetched from the source (x-fetched) and which source
// answered (x-source). fresh=true asks the server to skip its saved copy (the Refresh button).
async function getSaved(url, {fresh, text} = {}) {
  const r = await fetch(url + (fresh ? (url.includes('?') ? '&' : '?') + 'fresh=1' : ''), fresh ? {cache: 'no-store'} : {});
  if (!r.ok) throw new Error((url.split('?')[1] || url) + ' → ' + r.status);
  const t = Date.parse(r.headers.get('x-fetched') || '');
  return {body: text ? await r.text() : await r.json(), t: isFinite(t) ? t : Date.now(), src: r.headers.get('x-source') || ''};
}

// Financial companies (banks, insurers, lenders, BDCs): ROE instead of ROIC, no FCFF DCF.
export const isFinancialSIC = sic => { sic = +sic; return (sic >= 6000 && sic <= 6411) || sic === 6726 || sic === 6799; };

let IR = null;
const getIR = () => IR || (IR = fetch('/ir.json').then(r => r.ok ? r.json() : {}).catch(() => ({})));
// Your own research per ticker (summary, value range, NTM numbers, TAM, guidance notes, call notes,
// links to your docs), read from your Stock Research Drive folder. It comes through /api/research,
// which only answers someone signed in through Cloudflare Access (or everyone, if you've opened it).
let RES = null;
export const researchLock = {locked: false, why: null, asOf: null};
export const getResearch = () => RES || (RES = fetch('/api/research', {cache: 'no-store'}).then(r => r.ok ? r.json() : {})
  .then(j => { if (j && j.locked) { Object.assign(researchLock, {locked: true, why: j.why, asOf: j.asOf}); return {}; } researchLock.asOf = j?._meta?.syncedAt || null; return j || {}; })
  .catch(() => ({})));

// Company pages built ahead of time by a GitHub job (scripts/build-co.mjs): the same loaders, run
// once per new SEC filing, saved at /data/co/<TICKER>.json. A built page opens at once; only the
// price, the risk-free rate and your research are fetched live on top.
let BUILT = null;
export const builtIndex = () => BUILT || (BUILT = fetch('/data/co/index.json', {cache: 'no-cache'}).then(r => r.ok ? r.json() : {}).catch(() => ({})));
export async function loadBuilt(sym) {
  const r = await fetch(`/data/co/${encodeURIComponent(sym)}.json`, {cache: 'no-cache'}).catch(() => null);
  if (!r || !r.ok) return null;
  const co = await r.json().catch(() => null);
  if (!co || co.parser !== PARSER || co.deep?.parser !== PARSER) return null;
  const research = await getResearch();
  co.research = research?.[co.sym] || research?.[co.entry?.t] || null;
  co.savedAt = Date.now();
  return co;
}
export async function livePrice(co) {
  const [p, rf] = await Promise.all([loadPrice(co.entry ? co.entry.t : co.sym, false).catch(() => null), loadRf(false).catch(() => null)]);
  co.fetched = {...(co.fetched || {})}; co.sources = {...(co.sources || {})};
  if (p) { co.price = p.px; co.fetched.price = p.t; co.sources.price = p.px.source; }
  if (rf && typeof rf.rf === 'number') { co.rf = rf.rf; co.rfDate = rf.date || co.rfDate; co.fetched.rf = rf.t; co.sources.rf = rf.src; }
  if (co.stm?.currency && co.price && (co.price.currency || 'USD') !== co.stm.currency) co.fx = await loadFx(co.price.currency, co.stm.currency, false).catch(() => null) || co.fx || null;
  co.priceAt = Date.now();
  return co;
}
// A company with no built page yet goes on the build job's list (one storage write per new name)
export const requestBuild = sym => fetch('/api/build?s=' + encodeURIComponent(sym), {method: 'POST'}).catch(() => null);

// Guided figures and KPIs said on earnings calls, read at build time from the saved call transcripts
// (numbers, periods and labels only). Loaded once; callsFor answers from it once it has arrived.
let CALLS = null, CALLS_P = null;
export const getCalls = () => CALLS_P || (CALLS_P = fetch('/data/calls.json').then(r => r.ok ? r.json() : {}).catch(() => ({})).then(j => (CALLS = j || {})));
// Fed funds history and the Fed's median projections (FRED), saved with the site by the deploy; used for bank betas
let RATES = null, RATES_P = null;
export const getRates = () => RATES_P || (RATES_P = fetch('/data/rates.json').then(r => r.ok ? r.json() : null).catch(() => null).then(j => (RATES = j || {})));
export const ratesNow = () => RATES;
// The company's own non-GAAP reconciliation by quarter, for the EPS bridge (public figures from its releases)
let ADJ = null, ADJ_P = null;
export const getAdjusted = () => ADJ_P || (ADJ_P = fetch('/data/adjusted.json').then(r => r.ok ? r.json() : null).catch(() => null).then(j => (ADJ = j || {})));
export const adjustedNow = () => ADJ;
export const callsFor = (...syms) => { for (const s of syms) if (s && CALLS?.[s]) return CALLS[s]; return null; };

// SEC documents (10-Q/10-K text, earnings releases, Form 4s) come through one queue, a few at a
// time, to stay well inside SEC's request-rate rule.
let active = 0; const waiting = [];
const slot = () => new Promise(res => { const go = () => { active++; res(); }; active < 4 ? go() : waiting.push(go); });
const release = () => { active--; const n = waiting.shift(); if (n) n(); };
async function getDoc(cik, acc, doc, fresh) {
  await slot();
  try { return (await getSaved(`/api/sec?f=doc&cik=${cik}&acc=${acc}&doc=${encodeURIComponent(doc)}`, {fresh, text: true})).body; }
  finally { release(); }
}
const docName = url => decodeURIComponent(String(url).split('/').pop() || '');

// Latest 10-Q or 10-K: share classes, conversion rates, converts (for the fully diluted count) and
// per-class EPS. The latest 10-K: what the company says about its market (TAM, share).
async function loadFilingFacts(cik, recent, factsBody, stm, sym, fresh) {
  const out = {capital: null, market: null};
  const find = re => { for (let i = 0; i < recent.form.length; i++) if (re.test(recent.form[i]) && /\.htm/i.test(recent.primaryDocument[i])) return i; return -1; };
  const iq = find(/^(10-Q|10-K|10-KT)$/), ik = find(/^(10-K|10-KT|20-F|40-F)$/);
  const ref = i => ({form: recent.form[i], date: recent.filingDate[i], acc: recent.accessionNumber[i], doc: recent.primaryDocument[i],
    url: `https://www.sec.gov/Archives/edgar/data/${+cik}/${recent.accessionNumber[i].replace(/-/g, '')}/${recent.primaryDocument[i]}`});
  const [hq, hk] = await Promise.all([
    iq >= 0 ? getDoc(cik, recent.accessionNumber[iq], recent.primaryDocument[iq], fresh).catch(() => null) : null,
    ik >= 0 && ik !== iq ? getDoc(cik, recent.accessionNumber[ik], recent.primaryDocument[ik], fresh).catch(() => null) : null]);
  if (hq) {
    const ix = parseIx(hq);
    if (ix) {
      out.capital = withTextRatios(capitalFacts(ix, factsBody?.facts, sym, ref(iq)), htmlToText(hq) + (hk ? '\n' + htmlToText(hk) : ''), recent.reportDate?.[iq] || null);
      if (stm && out.capital) out.filledPerShare = fillClassPerShare(stm, ix, out.capital.traded);
    }
  }
  const kText = ik === iq ? hq : hk;
  let kPlain = null;
  if (kText) {
    // The annual report can sit in an exhibit (EX-13), with most of the tagged facts in it
    let ixk = parseIx(kText, OPS_TAGS), text = htmlToText(kText);
    if ((ixk?.facts.length || 0) < 200) {
      const extra = await bigExhibit(cik, recent.accessionNumber[ik], recent.primaryDocument[ik], fresh);
      if (extra) { const ix2 = parseIx(extra, OPS_TAGS); if ((ix2?.facts.length || 0) > (ixk?.facts.length || 0)) { ixk = {facts: [...(ixk?.facts || []), ...ix2.facts]}; text += '\n' + htmlToText(extra); } }
    }
    kPlain = text;
    out.market = {items: extractMarket(text), ...ref(ik)};
    out.kpiDocs = [{...ref(ik), kpi: slimKpi(extractRetailKpis(text, {doc: true}))}];
    out.ops = {...ref(ik), breakdowns: breakdowns(ixk), employees: employeesFrom(ixk, text), properties: propertiesFrom(text),
      reserves: reservesFrom(ixk), loans: loansFrom(ixk), capital: capitalFrom(ixk)};
  }
  // Regulatory capital and the loan book at the latest quarter end (banks tag these in the 10-Q)
  if (hq && iq !== ik) {
    let ixq = parseIx(hq, OPS_TAGS);
    if ((ixq?.facts.length || 0) < 50) { const extra = await bigExhibit(cik, recent.accessionNumber[iq], recent.primaryDocument[iq], fresh); if (extra) ixq = parseIx(extra, OPS_TAGS) || ixq; }
    out.latestQ = {...ref(iq), capital: capitalFrom(ixq), loans: loansFrom(ixq)};
    out.kpiDocs = [...(out.kpiDocs || []), {...ref(iq), kpi: slimKpi(extractRetailKpis(htmlToText(hq), {doc: true}))}];
  }
  const fromQ = !!out.latestQ?.capital?.rows?.length, capRows = fromQ ? out.latestQ.capital : out.ops?.capital;
  out.bankCapital = capRows?.rows?.length ? {date: capRows.date, form: fromQ ? out.latestQ.form : out.ops?.form, head: capitalHeadline(capRows), rows: capRows.rows.slice(0, 80)} : null;
  // A 10-Q that doesn't tag its capital table: the CET1 ratio from its text, so the model starts from the latest quarter
  if (out.bankCapital && !fromQ && hq && iq !== ik) {
    const qEnd = recent.reportDate?.[iq] || out.latestQ?.loans?.date, v = cet1FromText(htmlToText(hq));
    if (typeof v === 'number' && qEnd && qEnd > out.bankCapital.date) { out.bankCapital.cet1Text = {v, end: qEnd, form: recent.form[iq]}; }
  }
  // The CET1 ratio at the last fiscal year end as well, so the header's reported year shows that year's figure, not
  // the latest quarter's: the 10-K's tagged table, else its text
  if (out.bankCapital && ik >= 0) {
    const kc = out.ops?.capital, kh = kc?.rows?.length ? capitalHeadline(kc) : null;
    const isN = x => typeof x === 'number' && Number.isFinite(x);
    const kv = isN(kh?.cet1?.v) ? kh.cet1.v : kPlain ? cet1FromText(kPlain) : null, kEnd = kc?.date || recent.reportDate?.[ik];
    if (isN(kv) && kEnd) out.bankCapital.fy = {v: kv, end: kEnd, form: recent.form[ik], rwa: kh?.rwa?.v ?? null, cet1Cap: kh?.cet1Cap?.v ?? null};
  }
  if (out.ops) delete out.ops.capital;
  // Leverage limits the filings state (loan covenants, a bank's CET1 requirement, a BDC's asset coverage floor, an
  // insurer's premiums-to-surplus limit): the latest 10-Q first, else the 10-K, each with the document it came from
  const docs = [hq && iq !== ik ? {...ref(iq), text: htmlToText(hq)} : null, kPlain && ik >= 0 ? {...ref(ik), text: kPlain} : null].filter(Boolean);
  const pick = f => { for (const d of docs) { const x = f(d.text); if (x) return {...x, form: d.form, date: d.date, url: d.url}; } return null; };
  const terms = {cov: pick(covenantsFromText), bankReq: pick(capitalReqFromText), bdc: pick(bdcCoverageFromText), pts: pick(premiumLimitFromText)};
  // No level in the 10-Q or 10-K: the newest credit agreement or amendment in the 10-K's exhibits that states one
  const levelled = c => c && (c.lev || c.cover || c.cap);
  if (!levelled(terms.cov) && kText) {
    for (const x of creditAgreementLinks(kText).slice(0, 5)) {
      const h = await getDoc(x.cik, x.acc, x.doc, false).catch(() => null);
      const c = h ? covenantsFromText(htmlToText(h)) : null;
      if (levelled(c)) {
        // the 10-K's word that the fixed charge test springs carries over to the level the agreement sets
        if (c.cover && terms.cov?.springFcc) c.cover.springing = true;
        terms.cov = {...c, none: undefined, unstated: undefined, form: 'Credit agreement', date: x.date, url: x.url, desc: x.desc}; break;
      }
    }
  }
  // Berkshire states its after-tax earnings by business and its float only in the text (brk.js, docs/berkshire.md)
  const atK = kPlain ? afterTaxFromText(kPlain) : null;
  if (atK) {
    const qT = hq && iq !== ik ? htmlToText(hq) : '', atQ = qT ? afterTaxFromText(qT) : null;
    out.brk = {k: {...atK, uwPre: uwPretaxFromText(kPlain), ...ref(ik)}, q: atQ ? {...atQ, uwPre: uwPretaxFromText(qT), ...ref(iq)} : null, float: floatFromText(qT + '\n' + kPlain), eqGains: eqGainsFromText(qT) || eqGainsFromText(kPlain)};
  }
  out.terms = terms;   // always set once read, so a page built before this reader shows "not read yet", not "none"
  return out;
}
// The largest inline-XBRL document in a filing other than its primary one (an EX-13 annual report).
// How many results releases are read for guidance history and retail KPIs
export const RESULTS = 40;
// A release's KPIs, kept small for the saved copy
const slimKpi = k => !k || (!k.comps && !k.stores && k.netNew == null && !k.auv) ? (k ? {end: k.end, q: k.q, fy: k.fy} : null)
  : {...k, comps: k.comps && {v: k.comps.v, text: k.comps.text.slice(0, 240)}, stores: k.stores && {...k.stores, text: k.stores.text.slice(0, 240)}, auv: k.auv && {...k.auv, text: k.auv.text.slice(0, 240)}};

async function bigExhibit(cik, acc, primary, fresh) {
  try {
    const d = JSON.parse((await getSaved(`/api/sec?f=dir&cik=${cik}&acc=${acc}`, {fresh, text: true})).body);
    const it = (d.directory?.item || []).filter(x => /\.htm$/i.test(x.name) && x.name !== primary && !/^R\d+\.htm$/i.test(x.name) && +x.size > 300000)
      .sort((a, b) => +b.size - +a.size)[0];
    if (!it) return null;
    const h = await getDoc(cik, acc, it.name, fresh);
    return /<ix:/i.test(h.slice(0, 200000)) ? h : null;
  } catch { return null; }
}

// What an exhibit is, for the source letter shown beside each figure
export function exhibitKind(d, i, materialKind) {
  const l = String(d.label || '').toLowerCase();
  if (/transcript/.test(l)) return 'Transcript';
  if (/letter/.test(l)) return 'Letter';
  if (/presentation|slides|deck/.test(l)) return 'Deck';
  if (materialKind === 'Results') return i === 0 || /press release/.test(l) ? 'Release' : 'Supplement';
  return 'Other';
}
// Merge what each exhibit of one 8-K says: the release first, then the others fill what it leaves out
// conflicts (optional array): the same figure stated differently in two documents of one filing (kept: the first)
export function mergeExhibits(parts, conflicts = []) {
  const items = [], seen = new Map();
  for (const p of parts) for (const it of p.items || []) {
    const k = [it.metric, it.period?.kind, it.period?.q || '', it.period?.year || ''].join('|');
    const was = seen.get(k);
    if (was) {
      const d = Math.max(Math.abs(was.low - it.low), Math.abs(was.high - it.high)), s = Math.max(Math.abs(was.high), 1e-9);
      if (it.unit === was.unit && (it.unit === '%' ? d > 0.0005 : d / s > 0.02)) conflicts.push(`${it.label} ${it.period?.label || ''}: ${was.src.kind} ${rng(was)} vs ${p.kind} ${rng(it)} (${was.src.kind} kept)`);
      continue;
    }
    const x = {...it, src: {kind: p.kind, url: p.url}}; seen.set(k, x); items.push(x);
  }
  return items;
}

async function readMaterials(co, {fresh, old}) {
  const cik = co.entry?.cik, out = {};
  const picks = (co.materials || []).filter(m => m.kind === 'Results').slice(0, RESULTS).concat((co.materials || []).filter(m => m.kind !== 'Results').slice(0, 10));
  await Promise.all(picks.map(async m => {
    if (old[m.acc]?.parser === PARSER && !fresh) { out[m.acc] = old[m.acc]; return; }
    const docs = m.docs.filter(x => /\.htm/i.test(x.url)).map((d, i) => ({...d, kind: exhibitKind(d, i, m.kind)}));
    if (!docs.length) return;
    const parts = [];
    await Promise.all(docs.slice(0, 6).map(async d => {
      try { const txt = htmlToText(await getDoc(cik, m.acc, docName(d.url), fresh)); const o = extractOutlook(txt, m.date);
        parts.push({kind: d.kind, url: d.url, type: d.type, items: o.items.map(({text, ...x}) => ({...x, text: text.slice(0, 600)})), sentences: o.sentences, kpi: slimKpi(extractRetailKpis(txt))}); }
      catch { /* skip */ }
    }));
    if (!parts.length) return;
    const order = {Release: 0, Supplement: 1, Letter: 1, Deck: 2, Other: 3, Transcript: 4};
    parts.sort((a, b) => (order[a.kind] ?? 5) - (order[b.kind] ?? 5) || String(a.type).localeCompare(String(b.type)));
    const main = parts[0], conflicts = [];
    // A supplement or deck about another quarter than the release (a prior-year table, a different period) gives no KPIs
    for (const p of parts) if (p !== main && p.kpi && main.kpi && ((p.kpi.q && main.kpi.q && p.kpi.q !== main.kpi.q) || (p.kpi.end && main.kpi.end && Math.abs(Date.parse(p.kpi.end) - Date.parse(main.kpi.end)) > 20 * 864e5))) p.kpi = null;
    out[m.acc] = {date: m.date, kind: m.kind === 'Results' ? 'Results' : 'IM', url: main.url, items: mergeExhibits(parts, conflicts), conflicts,
      sentences: main.sentences.slice(0, 6).map(s => s.slice(0, 600)), kpi: main.kpi, parser: PARSER,
      docs: parts.map(p => ({kind: p.kind, url: p.url, kpi: p.kpi, n: p.items.length}))};
  }));
  return out;
}

// KPIs from each 10-Q and 10-K of the last five years (20 filings)
async function readPeriodic(co, {fresh, old}) {
  const cik = co.entry?.cik, out = {};
  const fs = (co.recentForms || []).filter(f => /^(10-Q|10-K|10-KT)$/.test(f.form) && /\.htm/i.test(f.doc)).slice(0, 20);
  await Promise.all(fs.map(async f => {
    if (old[f.acc]?.parser === PARSER && !fresh) { out[f.acc] = old[f.acc]; return; }
    try {
      const k = extractRetailKpis(htmlToText(await getDoc(cik, f.acc, f.doc, false)), {doc: true});
      if (!k.end && f.period) k.end = f.period;
      out[f.acc] = {form: f.form, date: f.date, period: f.period, parser: PARSER,
        url: `https://www.sec.gov/Archives/edgar/data/${+cik}/${f.acc.replace(/-/g, '')}/${f.doc}`, kpi: slimKpi(k)};
    } catch { /* skip */ }
  }));
  return out;
}

// Every line of the three statements, as each company reports them: the statement pages (R files) of the
// last 4 annual reports and 8 quarterly reports, in the company's own order and labels.
async function readAsReported(co, {fresh, old}) {
  const cik = co.entry?.cik; const st = co.stm;
  if (!cik || !st?.ok) return null;
  let all = (co.recentForms || []).filter(f => /^(10-K|10-KT|20-F|40-F|10-Q)$/.test(f.form));
  // a company that files many 8-Ks or note offerings (big banks) runs past the recent list: its XBRL facts
  // name every report they came from
  for (const f of co.periodicForms || []) if (!all.some(x => x.acc === f.acc)) all.push(f);
  all = all.sort((a, b) => b.date.localeCompare(a.date));
  const picks = [...all.filter(f => f.form !== '10-Q').slice(0, 4), ...all.filter(f => f.form === '10-Q').slice(0, 8)].sort((a, b) => b.date.localeCompare(a.date));
  const accs = picks.map(f => f.acc).join(',');
  if (!fresh && old?.parser === PARSER && old.accs === accs) return old;
  const filings = (await Promise.all(picks.map(async f => {
    try {
      const want = pickStatements(await getDoc(cik, f.acc, 'FilingSummary.xml', false));
      const out = {};
      await Promise.all(['is', 'bs', 'cf'].map(async k => { if (want[k]) try { out[k] = parseR(await getDoc(cik, f.acc, want[k].file, false)); } catch { /* skip */ } }));
      return {...f, st: out};
    } catch { return null; }
  }))).filter(f => f && Object.keys(f.st).length);
  if (!filings.length) return null;
  const later = laterQuarters(st, filings);
  const rep = buildAsReported(filings, {annual: st.annual, quarters: [...st.quarters, ...later], splits: st.splits || [], currency: st.currency || null});
  return {...rep, ...(later.length ? {laterQuarters: later} : {}), parser: PARSER, accs, read: filings.map(f => ({form: f.form, date: f.date, acc: f.acc}))};
}

// Segments, products and regions from the XBRL instance of each 10-K and 10-Q in the window
// (segments.js): about ten years of annual figures and three years of quarters. Reused while the
// same filings are picked.
export async function readSegments(co, {fresh, old} = {}) {
  const cik = co.entry?.cik; if (!cik) return null;
  let all = (co.recentForms || []).filter(f => /^(10-K|10-KT|10-Q|20-F|40-F)$/.test(f.form));
  for (const f of [...(co.periodicForms || []), ...(co.annualForms || [])]) if (!all.some(x => x.acc === f.acc)) all.push(f);
  const picks = pickSegmentFilings(all);
  if (!picks.length) return null;
  const accs = picks.map(f => f.acc).join(',');
  if (!fresh && old?.parser === PARSER && old.accs === accs) return old;
  let labFrom = null;
  const files = await Promise.all(picks.map(async f => {
    try {
      const d = JSON.parse((await getSaved(`/api/sec?f=dir&cik=${cik}&acc=${f.acc}`, {fresh: false, text: true})).body);
      const items = d.directory?.item || [];
      const inst = instanceName(items); if (!inst) return null;
      const facts = parseInstance(await getDoc(cik, f.acc, inst, false));
      return facts ? {form: f.form, date: f.date, acc: f.acc, facts, lab: labelsName(items)} : null;
    } catch { return null; }
  }));
  const got = files.filter(Boolean);
  if (!got.length) return null;
  // Labels from the newest filing (and the newest one on an older basis, if any)
  const labels = {};
  for (const f of got.sort((a, b) => b.date.localeCompare(a.date)).slice(0, 1)) {
    if (!f.lab) continue;
    try { Object.assign(labels, parseLabels(await getDoc(cik, f.acc, f.lab, false))); labFrom = f.acc; } catch { /* humanized names */ }
  }
  const seg = buildSegments(got, labels);
  if (seg.seg?.old?.length) {
    const oldAcc = seg.seg.old[0].files?.[0], f = got.find(x => x.acc === oldAcc);
    if (f?.lab) try {
      const more = parseLabels(await getDoc(cik, f.acc, f.lab, false));
      for (const [k, v] of Object.entries(more)) if (!labels[k]) labels[k] = v;
      Object.assign(seg, buildSegments(got, labels));
    } catch { /* keep */ }
  }
  return {...seg, parser: PARSER, accs, labFrom};
}

// Debt tranches, rates, maturities, pensions and items outside net debt (debt.js): the latest 10-K and a
// newer 10-Q. Reused while the filings and the parser are unchanged.
export async function readDebt(co, {fresh, old} = {}) {
  const cik = co.entry?.cik; if (!cik) return null;
  let all = (co.recentForms || []).filter(f => /^(10-K|10-KT|10-Q|20-F|40-F)$/.test(f.form));
  for (const f of [...(co.periodicForms || []), ...(co.annualForms || [])]) if (!all.some(x => x.acc === f.acc)) all.push(f);
  const picks = pickDebtFilings(all);
  if (!picks.length) return null;
  const accs = picks.map(f => f.acc).join(',');
  if (!fresh && old?.parser === PARSER && old.accs === accs) return old;
  const one = async f => {
    try {
      const d = JSON.parse((await getSaved(`/api/sec?f=dir&cik=${cik}&acc=${f.acc}`, {fresh: false, text: true})).body);
      const items = d.directory?.item || [];
      const inst = instanceName(items); if (!inst) return null;
      const facts = parseDebtInstance(await getDoc(cik, f.acc, inst, false)); if (!facts) return null;
      let labels = {};
      const ln = labelsName(items);
      if (ln) try { labels = parseLabels(await getDoc(cik, f.acc, ln, false)); } catch { /* member names */ }
      const b = buildDebt(facts, labels);
      return b ? {...b, form: f.form, filed: f.date, acc: f.acc} : null;
    } catch { return null; }
  };
  const [k, q] = await Promise.all(picks.map(one));
  const kk = picks[0] && /^(10-K|10-KT|20-F|40-F)$/.test(picks[0].form) ? k : null;
  const out = mergeDebt(kk, picks.length > 1 ? q : (kk ? null : k));
  return out ? {...out, parser: PARSER, accs} : null;
}

// Earnings releases (outlook and how it moved) and insider buys and sells: read after the page is
// up, because they take many documents. Anything already read is reused from prev.
export async function loadDeep(co, {fresh = false, prev = null, onStep} = {}) {
  const cik = co.entry?.cik, out = {outlooks: {}, insider: null};
  if (!cik) return out;
  const old = prev?.deep || {};
  // Outlook and KPIs in each of the last 40 results 8-Ks (about ten years), from every exhibit filed with
  // the release (supplements, decks, letters), plus up to 10 investor-material 8-Ks (investor days, decks)
  try { out.asRep = await readAsReported(co, {fresh, old: old.asRep}); } catch { out.asRep = old.asRep || null; }
  onStep?.(out);
  try { out.segments = await readSegments(co, {fresh, old: old.segments}); } catch { out.segments = old.segments || null; }
  try { out.debt = await readDebt(co, {fresh, old: old.debt}); } catch { out.debt = old.debt || null; }
  onStep?.(out);
  out.outlooks = await readMaterials(co, {fresh, old: old.outlooks || {}});
  onStep?.(out);
  // Every 10-Q and 10-K of the last five years, for KPIs the releases leave out (retail and restaurants)
  if (/^(retail|restaurant)$/.test(co.type || '') || Object.values(out.outlooks).filter(o => o.kpi?.stores || o.kpi?.comps).length >= 2) {
    out.periodic = await readPeriodic(co, {fresh, old: old.periodic || {}});
    onStep?.(out);
  }
  // Form 4s: the last 5 years, up to 300 filings
  const r = co.recentForms;
  if (r) {
    const since = new Date(Date.now() - 5 * 365.25 * 86400000).toISOString().slice(0, 10);
    const picks = r.filter(f => f.form === '4' && f.date >= since).slice(0, 300);
    const seen = old.insider?.v === 2 ? old.insider.byAcc || {} : {};   // v2: sales of same-day exercised options flagged
    const byAcc = {};
    await Promise.all(picks.map(async f => {
      if (seen[f.acc] && !fresh) { byAcc[f.acc] = seen[f.acc]; return; }
      const doc = f.doc.replace(/^xslF345X\d+\//i, '');
      if (!/\.xml$/i.test(doc)) { byAcc[f.acc] = []; return; }
      try { byAcc[f.acc] = parseForm4(await getDoc(cik, f.acc, doc, false)) || []; } catch { /* retry next time */ }
    }));
    const txs = Object.values(byAcc).flat().sort((a, b) => a.d.localeCompare(b.d));
    out.insider = {v: 2, byAcc, txs, filings: picks.length, read: Object.keys(byAcc).length, from: picks.length ? picks[picks.length - 1].date : null, all: r.filter(f => f.form === '4').length};
    onStep?.(out);
  }
  // Holders of 5% or more: the structured Schedule 13D and 13G filings naming the company as issuer (owners.js)
  if (r) {
    const picks = r.filter(f => /^SCHEDULE 13[DG](\/A)?$/.test(f.form)).slice(0, 60);
    const seen = old.owners?.v === 1 ? Object.fromEntries((old.owners.filings || []).map(f => [f.acc, f])) : {};
    const filings = (await Promise.all(picks.map(async f => {
      if (seen[f.acc] && !fresh) return seen[f.acc];
      const doc = f.doc.replace(/^xslSCHEDULE_13[DG]_X\d+\//i, '');
      if (!/\.xml$/i.test(doc)) return null;
      try { return {acc: f.acc, date: f.date, doc: f.doc, p: parse13(await getDoc(cik, f.acc, doc, false))}; } catch { return null; }
    }))).filter(Boolean);
    out.owners = {v: 1, filings, all: r.filter(f => /^(SC 13[DG]|SCHEDULE 13[DG])(\/A)?$/.test(f.form)).length};
    onStep?.(out);
  }
  // Management pay: the latest proxy (pay versus performance is tagged; the pay ratio is read from the text)
  const px = r?.find(f => f.form === 'DEF 14A' && /\.htm/i.test(f.doc));
  if (px) {
    if (old.pay?.acc === px.acc && !fresh) out.pay = old.pay;
    else try { const h = await getDoc(cik, px.acc, px.doc, fresh); out.pay = {...proxyPay(h, htmlToText(h)), acc: px.acc, date: px.date,
      url: `https://www.sec.gov/Archives/edgar/data/${+cik}/${px.acc.replace(/-/g, '')}/${px.doc}`}; } catch { /* skip */ }
    onStep?.(out);
  }
  // Headcount in each of the last 10 annual reports (the cover tag is rare, so read the text)
  const tenKs = (r || []).filter(f => /^(10-K|10-KT|20-F)$/.test(f.form) && /\.htm/i.test(f.doc)).slice(0, 10);
  const oldEmp = old.headcount || {};
  out.headcount = {};
  await Promise.all(tenKs.map(async f => {
    if (oldEmp[f.acc]?.parser === PARSER && !fresh) { out.headcount[f.acc] = oldEmp[f.acc]; return; }
    try { const e = employeesFrom(null, htmlToText(await getDoc(cik, f.acc, f.doc, false))); out.headcount[f.acc] = {parser: PARSER, period: f.period, date: f.date, n: e?.n || null, text: e?.text?.slice(0, 300) || ''}; } catch { /* skip */ }
  }));
  // Regulators: FDIC call reports and the Fed's H.8 for banks; the NAIC's market share tables for insurers
  if (co.type === 'bank') { try { out.fdic = await loadFdic(co, fresh); } catch (e) { out.fdic = {error: e.message}; } }
  if (co.type === 'insurer' || co.type === 'life') { try { const d = await (await fetch('/data/naic.json')).json(); out.naic = {rows: naicFor(d, co.name), year: d.pc?.year || d.life?.year, fetched: d.fetched, sources: d.sources}; } catch { out.naic = null; } }
  return out;
}

// A listed bank holding company's insured banks, by name; their call reports; the industry's totals.
async function loadFdic(co, fresh) {
  const banks = JSON.parse((await getSaved('/api/fdic?f=banks', {fresh: false, text: true})).body).data.map(x => x.data);
  const want = tokens(co.name).join(' ');
  const norm = s => tokens(s).join(' ');
  let mine = banks.filter(b => b.NAMEHCR && norm(b.NAMEHCR) === want);
  if (!mine.length) mine = banks.filter(b => norm(b.NAME) === want || norm(b.NAME).startsWith(want + ' '));
  if (!mine.length) { const w = tokens(co.name); mine = banks.filter(b => { const h = tokens(b.NAMEHCR || b.NAME); return h[0] === w[0] && w.every(t => h.includes(t)); }); }
  mine.sort((a, b) => b.ASSET - a.ASSET);
  if (!mine.length) return {matched: false, tried: co.name};
  const certs = mine.slice(0, 20).map(b => b.CERT);
  const fin = JSON.parse((await getSaved(`/api/fdic?f=fin&certs=${certs.join(',')}`, {fresh, text: true})).body).data.map(x => x.data);
  // Sum the banks quarter by quarter (ratios: asset-weighted)
  const byQ = {};
  for (const r of fin) { const q = byQ[r.REPDTE] = byQ[r.REPDTE] || {REPDTE: r.REPDTE, n: 0, w: {}}; q.n++;
    for (const [k, v] of Object.entries(r)) { if (typeof v !== 'number' || k === 'CERT') continue;
      if (/R$|Y$|^ROA|^ROE|^EEFFR|^RBC|^IDT1/.test(k)) { q.w[k] = q.w[k] || [0, 0]; q.w[k][0] += v * (r.ASSET || 0); q.w[k][1] += r.ASSET || 0; } else q[k] = (q[k] || 0) + v; } }
  const quarters = Object.values(byQ).map(q => { const o = {...q}; for (const [k, [a, b]] of Object.entries(q.w)) o[k] = b ? a / b : null; delete o.w; return o; }).sort((a, b) => a.REPDTE.localeCompare(b.REPDTE));
  const last = quarters.at(-1);
  let agg = null, h8 = null;
  if (last) { try { agg = JSON.parse((await getSaved(`/api/fdic?f=agg&date=${last.REPDTE}`, {fresh: false, text: true})).body).totals; } catch { /* skip */ } }
  try { let body; try { body = (await getSaved('/api/fdic?f=h8', {fresh: false, text: true})).body; } catch { body = await (await fetch('/data/h8.csv')).text(); }
    const t = body.trim().split('\n'); if (!/TOTLL/.test(t[0])) throw 0; const rows = t.slice(1).map(l => l.split(',')).filter(x => x[1] && x[1] !== '.');
    const lastOf = i => { for (let j = rows.length - 1; j >= 0; j--) if (rows[j][i] && rows[j][i] !== '.' && rows[j][i] !== '') return {date: rows[j][0], v: +rows[j][i] * 1e9}; return null; };
    h8 = {loans: lastOf(1), deposits: lastOf(2)}; } catch { /* skip */ }
  return {matched: true, banks: mine.slice(0, 20).map(b => ({cert: b.CERT, name: b.NAME, asset: b.ASSET * 1e3, state: b.STALP})), quarters, agg, h8};
}

// Prices: Stooq, then Nasdaq, then Yahoo (the server tries them in that order and says which
// answered). The latest quote comes separately when Stooq or Nasdaq has one.
// A benchmark's daily closes (SPY, a sector ETF) for the relative chart; saved like any other price.
export async function loadBench(sym, fresh = false) { return (await loadPrice(sym, fresh)).px; }
// The price alone (the home page's watchlist)
export const quote = sym => loadPrice(sym, false).then(r => r.px).catch(() => null);
// Short interest: FINRA's twice-monthly reports for the last 13 months, oldest first
export function parseShort(rows) {
  if (!Array.isArray(rows)) return null;
  const out = rows.filter(r => /^\d{4}-\d{2}-\d{2}$/.test(r?.settlementDate) && Number.isFinite(+r.currentShortPositionQuantity))
    .map(r => ({date: r.settlementDate, short: +r.currentShortPositionQuantity, adv: Number.isFinite(+r.averageDailyVolumeQuantity) ? +r.averageDailyVolumeQuantity : null,
      days: Number.isFinite(+r.daysToCoverQuantity) ? +r.daysToCoverQuantity : null}))
    .sort((a, b) => a.date.localeCompare(b.date));
  const d = out.filter((r, i) => i === out.length - 1 || r.date !== out[i + 1].date);   // a revised report: the later row
  return d.length ? d : null;
}
export const loadShort = sym => getSaved(`/api/px?f=si&s=${encodeURIComponent(sym)}`, {}).then(r => parseShort(r.body)).catch(() => null);
// Every daily close there is, for the chart's Max range (loaded only when Max is pressed)
const maxCache = new Map();
export function loadMax(sym) {
  if (!maxCache.has(sym)) maxCache.set(sym, loadPrice(sym, false, 'max').then(r => r.px.series || null).catch(() => null));
  return maxCache.get(sym);
}
async function loadPrice(sym, fresh, f = 'chart') {
  const s = encodeURIComponent(sym);
  const [c, q] = await Promise.all([getSaved(`/api/px?f=${f}&s=${s}`, {fresh, text: true}),
    getSaved(`/api/px?f=quote&s=${s}`, {fresh, text: true}).catch(() => null)]);
  const J = t => { try { return JSON.parse(t); } catch { return null; } };
  const qs = q?.src, qb = q?.body;
  let px = null;
  if (c.src === 'Stooq') px = parseStooq(c.body, qs === 'Stooq' ? qb : null);
  else if (c.src === 'Nasdaq') px = parseNasdaq(J(c.body), qs === 'Nasdaq' ? J(qb) : null);
  else px = parseChart(J(c.body));
  if (!px) throw new Error('no price data');
  px.source = c.src || 'Yahoo';
  return {px, t: Math.min(c.t, q?.t || c.t)};
}
// The rate that turns the share price's currency into the statements' (FRED, both legs through the dollar), for a
// company that reports in one currency and trades in another (GFL: Canadian dollar statements, a US dollar price)
async function loadFx(from, to, fresh) {
  from ||= 'USD'; to ||= 'USD'; if (from === to) return null;
  const leg = async c => {
    if (c === 'USD') return {perUSD: 1};
    const r = await getSaved(`/api/px?f=fx&s=${c}`, {fresh, text: true});
    if (r.src === 'FRED') { const x = parseFx(r.body); if (x) return {...x, src: 'FRED'}; }
    if (r.src === 'Yahoo') { const y = parseChart(JSON.parse(r.body)); if (y && y.last > 0) return {perUSD: y.last, date: y.ts ? new Date(y.ts).toISOString().slice(0, 10) : null, series: c + '=X', src: 'Yahoo'}; }
    throw new Error(`no ${c} rate (source answered: ${r.src || 'none'})`);
  };
  const [a, b] = await Promise.all([leg(from), leg(to)]);
  return {from, to, rate: b.perUSD / a.perUSD, date: [a.date, b.date].filter(Boolean).sort()[0] || null, src: [a.src, b.src].filter(Boolean)[0] || 'FRED', series: [a.series, b.series].filter(Boolean).join(', ')};
}
async function loadRf(fresh) {
  const r = await getSaved('/api/px?f=rf', {fresh, text: true});
  if (r.src === 'Treasury') { const x = parseTreasury(r.body); return x ? {...x, src: 'Treasury', t: r.t} : null; }
  if (r.src === 'FRED') { const x = parseFred(r.body); return x ? {...x, src: 'FRED', t: r.t} : null; }
  const y = parseChart(JSON.parse(r.body)); return y && typeof y.last === 'number' ? {rf: y.last / 100, src: 'Yahoo', t: r.t} : null;
}

// Earnings releases, shareholder letters and decks: the 99-series exhibits of recent 8-Ks
// (items 2.02 and 7.01). These are the same documents companies post on their IR sites.
async function loadMaterials(cik, recent, fresh, older = []) {
  // The last 40 results releases (about ten years, for guidance history) plus up to 10 other investor
  // materials. Companies that file many 8-Ks or note offerings run past the recent list, so older
  // pages are read until 40 are found.
  const picks = []; let nRes = 0, nOther = 0;
  const scan = r => { for (let i = 0; i < r.form.length && nRes < RESULTS; i++) {
    if (r.form[i] !== '8-K') continue;
    const kind = materialKind(r.items?.[i]); if (!kind) continue;
    if (kind === 'Results') nRes++; else if (nOther < 10) nOther++; else continue;
    picks.push({acc: r.accessionNumber[i], date: r.filingDate[i], kind, items: r.items[i]}); } };
  scan(recent);
  for (const f of older.slice(0, 8)) { if (nRes >= RESULTS) break;
    try { const r = await getSaved(`/api/sec?f=subsfile&cik=${cik}&name=${encodeURIComponent(f.name)}`, {fresh: false, text: true}); scan(JSON.parse(r.body)); } catch { break; } }
  const out = await Promise.all(picks.map(async p => {
    try {
      const r = await getSaved(`/api/sec?f=idx&cik=${cik}&acc=${p.acc}`, {fresh, text: true});
      return {...p, docs: pickExhibits(parseFilingIndex(r.body))};
    } catch { return {...p, docs: []}; }
  }));
  return out.filter(m => m.docs.length);
}

// Share classes have one page: BRK.B, BRK-B, BRK/B and "BRK B" all mean BRK.B (research and built
// pages are keyed that way); resolveSym also maps BRKB, with no separator, through SEC's ticker list.
export const canonSym = s => String(s || '').trim().toUpperCase().replace(/^([A-Z]{1,6})[-\/ ]([A-Z])$/, '$1.$2');
export async function resolveSym(s) {
  s = canonSym(s);
  if (!s || s.includes('.')) return s;
  const idx = await builtIndex(); if (idx[s]) return s;
  const list = await getTickers().catch(() => null);
  if (!list || list.some(c => c.t === s)) return s;
  const hit = list.find(c => /[-.]/.test(c.t) && c.t.replace(/[-.]/g, '') === s);
  return hit ? canonSym(hit.t) : s;
}

export async function loadCompany(sym, {fresh = false} = {}) {
  sym = sym.toUpperCase();
  const problems = [], fetched = {}, sources = {};
  let entry = null;
  try { const list = await getTickers(); entry = list.find(c => c.t === sym) || list.find(c => c.t === sym.replace('.', '-')) || null; }
  catch (e) { problems.push(e.message); }

  const priceP = loadPrice(entry ? entry.t : sym, fresh).then(r => { fetched.price = r.t; sources.price = r.px.source; return r.px; })
    .catch(e => { problems.push('Price: ' + e.message); return null; });
  const rfP = loadRf(fresh).then(r => { if (r) { fetched.rf = r.t; sources.rf = r.src; } return r; }).catch(() => null);
  let stm = null, subs = null;
  if (entry) {
    const [facts, s] = await Promise.all([
      getSaved('/api/sec?f=facts&cik=' + entry.cik, {fresh}).catch(e => { problems.push('SEC facts: ' + e.message); return null; }),
      getSaved('/api/sec?f=subs&cik=' + entry.cik, {fresh}).catch(e => { problems.push('SEC filings: ' + e.message); return null; }),
    ]);
    if (s) { subs = s.body; fetched.filings = s.t; }
    let fbody = facts?.body;
    // Revenue moved to a company-specific tag that companyfacts leaves out: read it from the filings' own tables
    const gap = fbody && s ? revenueGap(fbody.facts || fbody, s.body?.filings?.recent) : [];
    if (gap.length) {
      const docs = await Promise.all(gap.map(async f => { try { return {...f, ix: parseIx(await getDoc(entry.cik, f.acc, f.doc, fresh), REV_WANT)}; } catch { return null; } }));
      const r = revenueFromFilings(fbody.facts || fbody, docs.filter(Boolean));
      if (r.entries.length) {
        const fx = fbody.facts || fbody, cur = Object.keys(fx['us-gaap']?.Revenues?.units || fx['us-gaap']?.RevenueFromContractWithCustomerExcludingAssessedTax?.units || {USD: 1})[0] || 'USD';
        const fx2 = withFilingRevenue(fx, r, cur);
        fbody = fbody.facts ? {...fbody, facts: fx2} : fx2;
        var revFilled = {tags: r.tags, filings: gap.length, from: r.cutoff};
      }
    }
    if (facts) {
      stm = parseCompanyFacts(fbody);
      // Just listed, no 10-K yet: the audited years from its prospectus (424B4, else S-1), each row under the tag its 10-Qs use
      const pd = !stm.ok && s ? prospectusDocs(s.body?.filings?.recent) : [];
      if (pd.length) {
        let fx = fbody.facts || fbody; const read = [];
        for (const d of pd) { try { const h = await getDoc(entry.cik, d.acc, d.doc, fresh); const r = prospectusFacts(h, fx, {filed: d.filed, accn: d.acc});
          if (Object.keys(r.facts).length) { fx = withProspectus(fx, r.facts); read.push({...d, url: `https://www.sec.gov/Archives/edgar/data/${+entry.cik}/${d.acc.replace(/-/g, '')}/${d.doc}`,
            years: [...new Set(Object.values(r.facts).flatMap(o => Object.values(o.units).flat()).filter(e => e.fp === 'FY' && e.start).map(e => e.fy))].sort()}); } }
          catch (e) { problems.push(`Prospectus ${d.form} ${d.filed}: ${e.message}`); } }
        if (read.length) { const s2 = parseCompanyFacts(fbody.facts ? {...fbody, facts: fx} : fx); if (s2.ok) { stm = s2; stm.fromProspectus = read; } }
      }
      if (stm.ok && revFilled) stm.revFromFilings = revFilled;
      if (stm.ok) { stm.source = 'SEC'; fetched.statements = facts.t; } else { problems.push(stm.error); stm = null; }
    }
    var factsBody = facts?.body;
  }
  // No SEC XBRL data (a foreign listing, an unsponsored ADR): no statements. Yahoo's are no longer used.
  if (!stm && !entry) problems.push('No SEC filings for this ticker, so no statements: only the price is shown.');
  const recent = subs?.filings?.recent;
  const [price, rfq, materials, ir, ff, research] = await Promise.all([priceP, rfP,
    recent && entry ? loadMaterials(entry.cik, recent, fresh, subs?.filings?.files || []).catch(() => []) : [], getIR(),
    recent && entry ? loadFilingFacts(entry.cik, recent, factsBody, stm?.source === 'SEC' ? stm : null, entry.t, fresh).catch(e => { problems.push('Latest filing: ' + e.message); return {}; }) : {},
    getResearch()]);
  if (!stm && !price) throw new Error(`Couldn't find ${sym}. ` + problems.join(' · '));
  let fxErr = '';
  const fx = stm?.currency && price && (price.currency || 'USD') !== stm.currency ? await loadFx(price.currency, stm.currency, fresh).catch(e => { fxErr = e.message; return null; }) : null;
  if (stm?.currency && price && (price.currency || 'USD') !== stm.currency && !fx) problems.push(`No ${price.currency || 'USD'} to ${stm.currency} exchange rate (${fxErr}), so the multiples can't be worked out.`);
  if (stm) sources.statements = stm.source;

  const filings = [];
  if (recent) {
    for (let i = 0; i < recent.form.length && filings.length < 12; i++) {
      const form = recent.form[i];
      if (!/^(10-K|10-Q|8-K|20-F|40-F|6-K|DEF 14A|ARS|S-1|10-K\/A|10-Q\/A)$/.test(form)) continue;
      const acc = recent.accessionNumber[i].replace(/-/g, '');
      filings.push({form, date: recent.filingDate[i], period: recent.reportDate[i], desc: recent.primaryDocDescription[i] || '',
        url: `https://www.sec.gov/Archives/edgar/data/${+entry.cik}/${acc}/${recent.primaryDocument[i]}`,
        index: `https://www.sec.gov/Archives/edgar/data/${+entry.cik}/${acc}/`});
    }
  }
  const sic = subs?.sic || null;
  const recentForms = recent ? recent.form.map((form, i) => /^(4|8-K|10-K|10-KT|10-Q|20-F|40-F|DEF 14A|SCHEDULE 13[DG](\/A)?)$/.test(form) ? {form, date: recent.filingDate[i], acc: recent.accessionNumber[i], doc: recent.primaryDocument[i], period: recent.reportDate[i],
    ...(form === '8-K' ? {items: recent.items?.[i] || '', desc: recent.primaryDocDescription?.[i] || ''} : {})} : null).filter(Boolean) : null;
  const type = companyType(sic, stm?.data || {});
  // Business development companies usually carry no SEC industry code; their N-2 shelf and N-54A election give them away.
  const bdc = !!recent?.form?.some(f => /^(N-2|N-54A|N-54C|N-6F)/.test(f));
  const times = Object.values(fetched).filter(Number.isFinite);
  return {
    sym, entry, stm, price, problems, materials, fetched, sources,
    refreshedAt: times.length ? Math.min(...times) : Date.now(), savedAt: Date.now(), parser: PARSER,
    ir: ir[sym] || ir[entry?.t] || subs?.investorWebsite || subs?.website || null,
    rf: rfq && typeof rfq.rf === 'number' ? rfq.rf : null, rfDate: rfq?.date || null, fx,
    name: subs?.name || entry?.n || price?.name || sym,
    exchange: subs?.exchanges?.[0] || entry?.x || price?.exchange || '',
    sic, sicDesc: subs?.sicDescription || (bdc ? 'Business development company' : ''), financial: isFinancialSIC(sic) || bdc, bdc,
    fiscalYearEnd: subs?.fiscalYearEnd || null, filings, recentForms, periodicForms: factsBody ? periodicFromFacts(factsBody).slice(0, 16) : null,
    annualForms: factsBody ? periodicFromFacts(factsBody).filter(f => /^(10-K|10-KT|20-F|40-F)$/.test(f.form)).slice(0, 12) : null,
    capital: ff?.capital || null, market: ff?.market || null, filledPerShare: ff?.filledPerShare || 0, type,
    ops: ff?.ops || null, latestQ: ff?.latestQ || null, bankCapital: ff?.bankCapital || null, terms: ff?.terms, brk: ff?.brk || null,
    kpiDocs: ff?.kpiDocs || null, storeFacts: factsBody ? storesFromFacts(factsBody) : null,
    research: research?.[sym] || research?.[entry?.t] || null,
    edgar: entry ? `https://www.sec.gov/cgi-bin/browse-edgar?action=getcompany&CIK=${entry.cik}&type=&dateb=&owner=include&count=40` : null,
  };
}
