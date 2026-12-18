// Retail and restaurant KPIs: comparable (same-store) sales, store count, openings and closings, and
// average unit volume (AUV), read from earnings releases and filings, plus net unit growth worked out
// from store counts a year apart. Pure functions.

import {kpiChecks} from './quality.js';

const num = v => typeof v === 'number' && isFinite(v);
const DAY = 864e5;
const WORDS = {one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12,
  thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19, twenty: 20, thirty: 30, forty: 40, fifty: 50};
const toN = s => { const w = WORDS[String(s).toLowerCase()]; return w != null ? w : +String(s).replace(/,/g, ''); };
const UNITS = 'stores|restaurants|locations|units|showrooms|clubs|shops|studios|warehouses|boutiques|outlets|cafes|caf[ée]s|bakery-cafes|galleries|retail stores';
const MONTHS = {jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5, jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11};
const isoOf = (mon, d, y) => { const mi = MONTHS[mon.slice(0, 3).toLowerCase()]; return mi == null ? null : new Date(Date.UTC(+y, mi, +d)).toISOString().slice(0, 10); };
const amount = (v, u) => { const x = +String(v).replace(/,/g, ''); const k = {billion: 1e9, b: 1e9, million: 1e6, m: 1e6, mm: 1e6, thousand: 1e3, k: 1e3}[(u || '').toLowerCase()] || 1; return num(x) ? x * k : null; };
const ORD = {first: 1, second: 2, third: 3, fourth: 4};

// Sentences that report a result, not a plan or a year-to-date figure
const FORWARD = /\b(expects?|expected|outlook|guidance|anticipat|forecast|plans? to|will (?:be|open)|target|projected|intends?)\b/i;
const YTD = /\b(nine|six|twenty-six|thirty-nine|39|26)[- ](?:months|weeks)|year[- ]to[- ]date|first half|fiscal year|full[- ]year|for the year|twelve months|52[- ]weeks?|53[- ]weeks?|\bannual\b|\b(?:during|in|for)\s+(?:the\s+)?(?:fiscal\s+)?(?:year|20\d\d)\b(?!\s*(?:first|second|third|fourth|Q[1-4]))/i;

// "Store weeks and comparable restaurant sales increased 6.6% and 16.0%, respectively": the comps figure is
// the one in the same place in the list of figures as comparable sales is in the list of measures.
function respectively(s) {
  const m = s.match(/^(.*?)\b(increased|decreased|declined|grew|rose|fell|were|was)\b(.*?)\brespectively\b/i);
  if (!m) return null;
  const names = m[1].split(/,\s*(?:and\s+)?|\s+and\s+/).map(x => x.trim()).filter(Boolean);
  const vals = [...m[3].matchAll(/(\(|-|−)?\s*([\d.]+)\s*\)?\s*%/g)];
  const i = names.findIndex(x => /\b(comparable|same[- ]store|same[- ]restaurant|comps?)\b/i.test(x));
  if (i < 0 || names.length !== vals.length) return null;
  const v = vals[i], neg = /decreas|declin|fell/i.test(m[2]) || !!v[1];
  return (neg ? -1 : 1) * +v[2] / 100;
}

// One release (as text): the quarter it reports, and the KPIs it states.
// Store counts and comparable sales are KPIs only for a retailer or restaurant chain, or for a company typed
// 'standard' that reports them (a store-based business its SIC code doesn't name). A bank's branches (First
// Citizens tags them as NumberOfStores), an insurer's "comparable quarter" or a REIT's same-store NOI are not.
const RETAIL_KPI_TYPES = new Set(['retail', 'restaurant', 'standard']);
export const retailKpisApply = (type, co = {}) => RETAIL_KPI_TYPES.has(type || 'standard') && !co?.financial && !co?.bdc;

export function extractRetailKpis(text, {doc = false} = {}) {
  const t = String(text || '').replace(/\s*\|\s*/g, ' ').replace(/[ \t]+/g, ' ');
  const flat = t.replace(/\n+/g, ' ');
  const top = flat.slice(0, 2500);
  const out = {end: null, q: null, fy: null, comps: null, stores: null, opened: null, closed: null, netNew: null, auv: null};
  const pe = top.match(/\b(?:quarter|period|weeks?|year)\s+ended\s+([A-Z][a-z]{2,8})\.?\s+(\d{1,2}),?\s+(20\d\d)/);
  if (pe) out.end = isoOf(pe[1], pe[2], pe[3]);
  const qm = top.match(/\b(first|second|third|fourth)\s+quarter(?:\s+(?:of\s+)?(?:fiscal\s+)?(?:year\s+)?(20\d\d))?/i) || top.match(/\b(?:Q([1-4])|([1-4])Q)\s*(?:FY|fiscal\s*)?'?(20\d\d|\d\d)\b/i);
  if (qm) {
    if (ORD[String(qm[1]).toLowerCase()]) { out.q = ORD[qm[1].toLowerCase()]; out.fy = qm[2] ? +qm[2] : null; }
    else { out.q = +(qm[1] || qm[2]); out.fy = qm[3] ? (qm[3].length === 2 ? 2000 + +qm[3] : +qm[3]) : null; }
  }
  // Only the quarter's results: stop at the year-to-date or outlook part
  const cut = flat.search(/\b(?:nine|six|twenty-six|thirty-nine)[- ]months?\s+(?:fiscal\s+)?(?:year\s+)?(?:20\d\d\s+)?results|year[- ]to[- ]date\s+results|\b20\d\d\s+(?:financial\s+)?(?:outlook|guidance)\b|cautionary statement|forward-looking statements/i);
  // A 10-Q or 10-K: the whole document (results sentences are told apart from plans by their wording)
  const body = doc ? flat.slice(0, 600000) : flat.slice(0, cut > 1500 ? cut : 30000);
  const ss = body.split(/(?=\b(?:(?:fiscal\s+|full[- ]year\s+)?20\d\d\s+(?:financial\s+(?:and\s+[\w\s]{0,30})?)?(?:outlook|guidance)|forward-looking statements|cautionary statement)\b)/i)
    .flatMap(p => p.split(/(?<=[.;!?])\s+(?=[A-Z•])|•/)).map(s => s.trim()).filter(s => s.length > 12);

  // Comparable sales: "comparable sales increased 1.2%", "a 3.2% increase in comparable restaurant sales",
  // "same-store sales were flat", "comps of (2.1)%"
  // The measure has to be named: "comparable quarter", "comparable period" or a REIT's "same-store NOI" are not comps
  const CMP = /^(?:(?:comparable|comp|same[- ](?:store|restaurant|club))\s+(?:(?:store|restaurant|club|brand|owned|digital)\s+)?(?:sales|revenues?|transactions)\b|comps\b(?!\s+(?:quarter|period|year)))/i;
  // A sentence can report the quarter and the year ("…comparable sales decreased 6.7%; fiscal year 2024 …"),
  // so each clause is read alone, without asides like ", which compare the 13-week period …,"
  let headComps = null;
  for (const raw of ss.flatMap(s => s.split(/;\s+/))) {
    if (!/\b(comparable|same[- ]store|same[- ]restaurant|comps?)\b/i.test(raw) || FORWARD.test(raw) || YTD.test(raw)) continue;
    const s = raw.replace(/,\s*which\s+compares?\b.{0,200}?,\s*(?=(?:increased|decreased|declined|grew|rose|fell|improved|were|was)\b)/gi, ' ');
    if (/\brespectively\b/i.test(s)) {
      const r = respectively(s);
      if (r == null) continue;
      out.comps = {v: r, text: s.slice(0, 300)}; break;
    }
    const segs = [...s.matchAll(/\b(?:comparable|same[- ]store|same[- ]restaurant|comps?\b)/gi)];
    let hit = null;
    for (const g of segs) {
      const after = s.slice(g.index, g.index + 120), before = s.slice(Math.max(0, g.index - 60), g.index);
      if (!CMP.test(after)) continue;
      // "a 5.4% increase in comparable restaurant sales due to higher transactions of 4.0%": the figure before wins
      let m = before.match(/(\(|-|−|\+)?\s*([\d.]+)\s*\)?\s*%\s+(increase|decrease|decline|growth|rise|gain)\s+in\s+$/i);
      if (m) { const neg = /decreas|declin/i.test(m[3]) || m[1] === '(' || m[1] === '-' || m[1] === '−'; hit = {v: (neg ? -1 : 1) * +m[2] / 100, at: g.index}; break; }
      m = after.match(/^[\w\s-]{0,45}?\b(?:were\s+|was\s+)?(?:also\s+)?(flat|unchanged)\b/i);
      if (m) { hit = {v: 0, at: g.index}; break; }
      m = after.match(/^[\w\s-]{0,60}?\b(increased|increase of|increases|increase|grew|growth of|growth|rose|up|improved|gained|positive|decreased|decrease of|decreased by|declined|decline of|decline|fell|down|negative|of|were|was)\s+(?:by\s+|a\s+)?(?:approximately\s+|about\s+)?(\(|-|−|\+)?\s*([\d.]+)\s*\)?\s*%/i);
      if (m) { const neg = /decreas|declin|fell|down|negative/i.test(m[1]) || m[2] === '(' || m[2] === '-' || m[2] === '−'; hit = {v: (neg ? -1 : 1) * +m[3] / 100, at: g.index}; break; }
      m = before.match(/(\(|-|−|\+)?\s*([\d.]+)\s*\)?\s*%\s+(increase|decrease|decline|growth|rise|gain)?\s*(?:in\s+)?$/i);
      if (m) { const neg = /decreas|declin/i.test(m[3] || '') || m[1] === '(' || m[1] === '-' || m[1] === '−'; hit = {v: (neg ? -1 : 1) * +m[2] / 100, at: g.index}; break; }
    }
    if (!hit || Math.abs(hit.v) >= 1) continue;
    // An all-caps headline rounds ("COMPARABLE SALES INCREASE 11%"): kept only if no sentence gives the figure
    const letters = s.slice(Math.max(0, hit.at - 30), hit.at + 60).replace(/[^A-Za-z]/g, '');
    if (letters.length > 15 && letters === letters.toUpperCase()) { if (!headComps) headComps = {v: hit.v, text: s.slice(0, 300)}; continue; }
    out.comps = {v: hit.v, text: s.slice(0, 300)}; break;
  }
  if (!out.comps && headComps) out.comps = headComps;

  // Store count at the end of the period (not "more than 1,100 stores", which is a rounded description)
  const U = new RegExp(`(${UNITS})\\b`, 'i');
  const SUB = /\b(international|partner|franchis\w*|licens\w*|non-\w+|pizzeria|domestic|joint|venture|airport|drive-?thru|international|owned\s+and)\b/i;
  const SRE = [
    new RegExp(`\\b(?:ended|ending|closed|closing|finished|concluded|exited)\\s+(?:the\\s+(?:(?:first|second|third|fourth)\\s+)?(?:quarter|period|year|fiscal\\s+(?:quarter|year))(?:\\s+(?:of\\s+)?(?:fiscal\\s+)?20\\d\\d)?|(?:Q[1-4]|[1-4]Q)(?:\\s*(?:FY)?'?\\d{2,4})?|(?:fiscal\\s+)?20\\d\\d)\\s+with\\s+(?:a\\s+total\\s+of\\s+)?([\\d,]{2,7})\\s+(?:[\\w-]+\\s+){0,3}?(${UNITS})\\b`, 'i'),
    new RegExp(`\\b(?:store|restaurant|unit|location|club|showroom)\\s+count\\s+(?:at\\s+(?:the\\s+)?(?:end\\s+of\\s+(?:the\\s+)?)?(?:quarter|period|year)(?:[- ]end)?\\s+)?(?:was|of|totaled|reached|stood\\s+at|to)\\s+([\\d,]{2,7})`, 'i'),
    new RegExp(`\\b(?:operated|operating|operates|had|has|owned|total\\s+of)\\s+(?:a\\s+total\\s+of\\s+)?([\\d,]{2,7})\\s+(?:[\\w-]+\\s+){0,3}?(${UNITS})\\b`, 'i'),
    new RegExp(`\\b(?:bringing|brings|brought)\\s+(?:our|the|its)\\s+(?:total\\s+)?(?:store|restaurant|unit|location|club|showroom)?\\s*(?:count|total|base|fleet|footprint|portfolio)\\s+to\\s+([\\d,]{2,7})|\\bfor\\s+a\\s+total\\s+of\\s+([\\d,]{2,7})\\s+(${UNITS})\\b`, 'i'),
    new RegExp(`\\b(?:total\\s+)?(?:${UNITS})\\s+(?:open\\s+)?(?:at|as\\s+of)\\s+(?:the\\s+)?(?:end\\s+of\\s+(?:the\\s+)?)?(?:quarter|period)(?:[- ]end)?\\s*:?\\s*([\\d,]{2,7})\\b`, 'i'),
  ];
  for (const s of ss) {
    if (FORWARD.test(s)) continue;
    for (const re of SRE) {
      let m = s.match(re); if (!m) continue;
      if (m[1] == null && m[2] != null) m = [m[0], m[2], m[3]];
      const pre = s.slice(Math.max(0, m.index - 2), m.index + m[0].indexOf(m[1]));
      if (/more than|over|approximately|nearly|about|almost|some|roughly/i.test(pre)) continue;
      // A sub-count ("14 international partner-operated restaurants", "300 franchised restaurants"), or shares
      const mid = m[0].slice(m[0].indexOf(m[1]) + m[1].length);
      if (SUB.test(mid) || /^\s*shares\b/i.test(s.slice(m.index + m[0].length - (m[2] ? m[2].length : 0)))) continue;
      const n = toN(m[1]); if (!(n >= 10 && n < 200000)) continue;
      // "3,983 Chipotle restaurants throughout the United States and 107 international Chipotle restaurants": the total
      let tot = n;
      const rest = s.slice(m.index + m[0].length);
      const intl = rest.match(new RegExp(`^([^.;]{0,80}?)\\band\\s+(?:an?\\s+additional\\s+)?([\\d,]{1,6})\\s+(?:[\\w-]+\\s+){0,2}?(?:international|outside\\s+(?:of\\s+)?the\\s+U)`, 'i'));
      if (intl && /united states|\bU\.S\.|domestic|north america/i.test(m[0] + intl[1]) && !/includ|franchis|licens|\d/i.test(intl[1]) && !/includ/i.test(m[0])) tot = n + toN(intl[2]);
      out.stores = {n: tot, what: (m[2] || (s.match(U) || [, 'stores'])[1]).toLowerCase(), text: s.slice(0, 300)}; break;
    }
    if (out.stores) break;
  }

  // Openings and closings in the quarter
  const OPEN = new RegExp(`\\bopened\\s+(?:a\\s+(?:total|record)\\s+of\\s+)?(\\d[\\d,]*|${Object.keys(WORDS).join('|')})\\s+(net\\s+)?(?:new\\s+)?(?:[\\w-]+\\s+){0,2}?(${UNITS})\\b`, 'i');
  const CLOSE = new RegExp(`\\bclosed\\s+(\\d[\\d,]*|${Object.keys(WORDS).join('|')})\\s+(?:[\\w-]+\\s+){0,2}?(${UNITS})\\b`, 'i');
  const NETNEW = new RegExp(`\\b(\\d[\\d,]*|${Object.keys(WORDS).join('|')})\\s+net\\s+new\\s+(?:[\\w-]+\\s+){0,2}?(${UNITS})\\b`, 'i');
  for (const s of ss) {
    if (FORWARD.test(s) || YTD.test(s)) continue;
    const o = s.match(OPEN); if (o && out.opened == null) { const n = toN(o[1]); if (n >= 0 && n < 5000) { if (o[2]) out.netNew = n; else out.opened = n; } }
    const c = s.match(CLOSE); if (c && out.closed == null) { const n = toN(c[1]); if (n >= 0 && n < 5000) out.closed = n; }
    const nn = s.match(NETNEW); if (nn && out.netNew == null) { const n = toN(nn[1]); if (n >= 0 && n < 5000) out.netNew = n; }
  }
  if (out.netNew == null && out.opened != null && out.closed != null) out.netNew = out.opened - out.closed;

  // Average unit volume: "average unit volume (AUV) of $3.2 million", "AUVs were $2.1 million",
  // "average restaurant sales of $3.2 million"
  const AUV = /\b(?:average\s+unit\s+volumes?|AUVs?|average\s+(?:annual\s+)?(?:restaurant|store|unit)\s+(?:sales|revenue|volume))\b(?:\s*\([^)]{0,20}\))?([^$.]{0,60}?)\$\s?([\d.,]+)\s*(million|thousand|billion|[mk])?\b/i;
  for (const s of ss) {
    if (FORWARD.test(s)) continue;
    const m = s.match(AUV); if (!m) continue;
    // An aim, not a result: "growing our AUVs beyond $4 million", "goal of $3.5 million AUVs"
    if (/\b(goals?|aim|aspir|ambiti|beyond|reach(?:ing)?|toward|long[- ]term|over time|path to)\b/i.test(s.slice(Math.max(0, m.index - 80), m.index + m[0].length))) continue;
    // A change, not a level ("an increase in average unit volume and … $1.8 million"); a rounded floor
    // ("AUVs exceeded $2 million"); or a figure for something else in between ("AUV and sales of $…")
    if (/\b(increase|decrease|growth|higher|lower|improve\w*|change|grew)\s+(?:in\s+)?(?:our\s+)?$/i.test(s.slice(Math.max(0, m.index - 30), m.index))) continue;
    if (/\b(exceed\w*|more than|over|surpass\w*|nearly|approximately|about|almost|above|over|and|increase\w*|grew|growth|up)\b/i.test(m[1])) continue;
    const v = amount(m[2], m[3]); if (!(v > 1e4 && v < 1e9)) continue;
    out.auv = {v, text: s.slice(0, 300), weekly: /week/i.test(s.slice(0, m.index + m[0].length))}; break;
  }
  return out;
}

// Store and restaurant counts the company tags in its filings (us-gaap NumberOfStores and
// NumberOfRestaurants, no dimensions), as [{end, n, what, form, accn, filed}], one per period end.
export function storesFromFacts(facts) {
  const g = (facts?.facts || facts)?.['us-gaap'] || {};
  const out = new Map();
  for (const [tag, what] of [['NumberOfStores', 'stores'], ['NumberOfRestaurants', 'restaurants']]) {
    for (const arr of Object.values(g[tag]?.units || {})) for (const f of arr) {
      if (!num(f.val) || f.val < 10 || !f.end || !/^10-[KQ]/.test(f.form || '')) continue;
      const prev = out.get(f.end);
      // The latest filing for each period end wins; between tags, the larger count (the total)
      if (!prev || (f.filed || '') > (prev.filed || '') || (f.filed === prev.filed && f.val > prev.n)) out.set(f.end, {end: f.end, n: f.val, what, form: f.form, accn: f.accn, filed: f.filed});
    }
  }
  return [...out.values()].sort((a, b) => a.end.localeCompare(b.end));
}

const near = (a, b, d) => a && b && Math.abs(Date.parse(a) - Date.parse(b)) <= d * DAY;

// Quarterly KPI rows, newest first: comps, store count, net new units, net unit growth (YoY, computed),
// AUV as the company states it, and Claude's estimate of sales per unit on its own row (LTM revenue ÷ the
// average unit count), so each row stays on one basis. Every figure keeps its source document.
// releases: [{date, url, kind, kpi}] where kind is Release, Supplement, Letter, Deck, Transcript, 10-Q or 10-K;
// facts: storesFromFacts(), m: the model (for revenue and quarter labels), cik for links.
const RANK = {Release: 0, Supplement: 1, Letter: 1, Deck: 2, '10-Q': 3, '10-K': 4, Transcript: 5, Tag: 6};
export function retailSeries({releases = [], facts = [], m = null, cik = null} = {}) {
  const rows = [];
  const find = (end, q, fy) => rows.find(r => (end && r.end && near(r.end, end, 12)) || (!end && q && fy && r.q === q && r.fy === fy));
  const factUrl = f => cik && f.accn ? `https://www.sec.gov/Archives/edgar/data/${+cik}/${f.accn.replace(/-/g, '')}/` : null;
  // Map each document to a quarter of the model (by end date) for its label and fiscal year
  const qOf = end => end ? (m?.quarters || []).find(q => near(q.end, end, 12)) : null;
  const kindOf = r => r.kind === 'release' || !r.kind ? 'Release' : /^10-K/.test(r.kind) ? '10-K' : /^10-Q/.test(r.kind) ? '10-Q' : r.kind;
  const docs = [...releases].map(r => ({...r, kind: kindOf(r)})).sort((a, b) => (RANK[a.kind] ?? 9) - (RANK[b.kind] ?? 9) || a.date.localeCompare(b.date));
  for (const r of docs) {
    const k = r.kpi; if (!k) continue;
    if (!k.comps && !k.stores && k.netNew == null && !k.auv) continue;
    // The period: its stated end, else the model's quarter with the stated quarter and fiscal year
    const mq = qOf(k.end) || (!k.end && k.q && k.fy ? (m?.quarters || []).find(q => q.q === k.q && q.fy === k.fy) : null);
    const end = k.end || mq?.end || null;
    if (!end) continue;   // no period that can be placed: left out rather than guessed
    let row = find(end, k.q, k.fy);
    if (!row) { row = {end, q: mq?.q || k.q || null, fy: mq?.fy || k.fy || null, date: r.date, cands: []}; rows.push(row); }
    const src = {kind: r.kind, url: r.url, date: r.date};
    // A 10-K's comps and openings are for the year, not its last quarter: only its store count and AUV
    const annual = r.kind === '10-K';
    if (k.comps && !row.comps && !annual) row.comps = {v: k.comps.v, src, text: k.comps.text};
    else if (k.comps && row.comps && !annual && !row.compsAlt && row.comps.src.kind !== r.kind) row.compsAlt = {v: k.comps.v, src};
    if (k.stores) row.cands.push({n: k.stores.n, what: k.stores.what, src, text: k.stores.text});
    if (k.netNew != null && row.netNew == null && !annual) row.netNew = {n: k.netNew, src, opened: k.opened, closed: k.closed};
    if (k.opened != null && row.opened == null && !annual) row.opened = {n: k.opened, src};
    if (k.auv && !(k.auv.weekly ? row.awv : row.auv)) row[k.auv.weekly ? 'awv' : 'auv'] = {v: k.auv.v, weekly: k.auv.weekly, src, text: k.auv.text};
  }
  for (const f of facts) {
    let row = find(f.end);
    if (!row) { const mq = qOf(f.end); row = {end: f.end, q: mq?.q || null, fy: mq?.fy || null, date: f.filed, cands: []}; rows.push(row); }
    row.cands.push({n: f.n, what: f.what, src: {kind: 'Tag', url: factUrl(f), date: f.filed}});
    row.storesTag = f.n;
  }
  rows.sort((a, b) => (a.end || a.date).localeCompare(b.end || b.date));
  // Store count: the first source by rank, unless it is out of line with the neighbouring quarters and another
  // source agrees with them (a sub-count such as "1,000 restaurants with a drive-thru lane" misread as the total)
  const ln = (a, b) => Math.abs(Math.log(a / b));
  rows.forEach((r, i) => {
    if (!r.cands.length) return;
    // Neighbours: up to two quarters each side, and only those within about two quarters of this one
    const close = x => x.end && r.end && Math.abs(Date.parse(x.end) - Date.parse(r.end)) <= 200 * DAY;
    const near2 = rows.slice(Math.max(0, i - 2), i).concat(rows.slice(i + 1, i + 3)).filter(close).flatMap(x => x.cands.map(c => c.n)).sort((a, b) => a - b);
    const ref = near2.length ? near2[Math.floor(near2.length / 2)] : null;
    let pick = r.cands[0];
    if (ref) {
      const best = [...r.cands].sort((a, b) => ln(a.n, ref) - ln(b.n, ref))[0];
      if (ln(pick.n, ref) > 0.1 && ln(best.n, ref) < ln(pick.n, ref) - 0.05) pick = best;
      // Nothing near the quarters around it: not confirmed, so not shown
      if (ln(pick.n, ref) > 0.3 && near2.length >= 2) { r.storesDropped = r.cands; pick = null; }
    }
    if (pick) r.stores = pick;
  });
  for (const r of rows) {
    r.label = r.q && r.fy ? `${r.q}Q${String(r.fy).slice(-2)}` : r.end ? r.end.slice(0, 7) : r.date;
    // A year earlier: the row whose period ended about 52 weeks before
    const ya = r.end ? rows.find(x => x !== r && x.end && Math.abs(Date.parse(r.end) - Date.parse(x.end) - 364 * DAY) <= 12 * DAY) : null;
    if (r.stores && ya?.stores) r.nug = {v: r.stores.n / ya.stores.n - 1, prev: ya.stores.n, computed: true};
    // Net new in the quarter, when not stated: the change from the quarter before (about 13 weeks earlier)
    const pq = r.end ? rows.find(x => x !== r && x.end && Math.abs(Date.parse(r.end) - Date.parse(x.end) - 91 * DAY) <= 12 * DAY) : null;
    if (r.stores && pq?.stores && r.netNew == null) r.netNew = {n: r.stores.n - pq.stores.n, computed: true};
    // A stated net new that the counts don't bear out (a year's openings read as the quarter's): the counts win
    else if (r.stores && pq?.stores && r.netNew && !r.netNew.computed) {
      const d = r.stores.n - pq.stores.n;
      if (Math.abs(d - r.netNew.n) > Math.max(3, 0.3 * Math.abs(d))) { r.netNewOff = r.netNew; r.netNew = {n: d, computed: true}; }
    }
    // Sales per unit, LTM: the last four quarters' revenue ÷ the average of this and last year's counts
    if (r.stores && ya?.stores && m && r.end) {
      const qs = m.quarters || [], i = qs.findIndex(q => near(q.end, r.end, 12));
      if (i >= 3) {
        const rev = qs.slice(i - 3, i + 1).map(q => m.lines?.revenue?.[q.key]?.v);
        if (rev.every(num)) r.auvEst = {v: rev.reduce((a, b) => a + b, 0) / ((r.stores.n + ya.stores.n) / 2), est: true};
      }
    }
    // A stated AUV far from revenue per unit is a different figure misread (a check average, a target)
    for (const k of ['auv', 'awv']) {
      if (!r[k] || !r.auvEst) continue;
      const x = r[k].v * (k === 'awv' ? 52 : 1) / r.auvEst.v;
      if (x < 0.3 || x > 2.5) { (r.dropped ||= []).push({what: k, ...r[k]}); r[k] = null; }
    }
    delete r.cands;
  }
  // Fourth-quarter releases often state the year's openings ("opened 271 restaurants in 2023"): a fourth
  // quarter's openings well above its net new are the year's, so the quarter's are the year less the first
  // three quarters' when all three are stated, and held back otherwise
  for (const r of rows) {
    // Fewer openings than the count grew by: a sub-brand's openings ("opened 2 Bubba's 33 restaurants"), held back
    if (r.opened && r.netNew && !r.opened.computed && r.opened.n < r.netNew.n - Math.max(3, 0.3 * r.netNew.n)) { r.openedOff = r.opened; r.opened = null; continue; }
    if (r.q !== 4 || !r.opened || !r.netNew) continue;
    if (r.opened.n <= 1.5 * Math.abs(r.netNew.n) + 10) continue;
    const prior = [1, 2, 3].map(q => rows.find(x => x.fy === r.fy && x.q === q)?.opened?.n);
    const rest = r.opened.n - prior.reduce((a, b) => a + (b ?? NaN), 0);
    r.openedYear = r.opened;
    r.opened = num(rest) && rest >= 0 && rest <= 1.5 * Math.abs(r.netNew.n) + 10 ? {n: rest, src: r.opened.src, computed: true} : null;
  }
  const out = rows.reverse();
  // Back-end checks (quality.js): hold-backs applied, issues kept on the array for the daily check, never shown
  out.issues = kpiChecks(out);
  return out;
}

// The documents the KPI series is read from, the same way on the page, in the audit and in the daily check:
// each earnings 8-K's exhibits (investor-material 8-Ks give no KPIs), each 10-Q and 10-K, and kpiDocs.
export function kpiSources(deep = {}, co = {}) {
  return [
    ...Object.values(deep.outlooks || {}).flatMap(o => (o.docs || [{kind: 'Release', url: o.url, kpi: o.kpi}]).map(d => ({date: o.date, url: d.url, kind: d.kind,
      kpi: d.kpi && o.kind !== 'IM' ? {...d.kpi, end: d.kpi.end || o.kpi?.end, q: d.kpi.q || o.kpi?.q, fy: d.kpi.fy || o.kpi?.fy} : null}))),
    ...Object.values(deep.periodic || {}).map(d => ({date: d.date, url: d.url, kind: d.form, kpi: d.kpi})),
    ...(co.kpiDocs || []).map(d => ({date: d.date, url: d.url, kind: d.form, kpi: d.kpi}))];
}

// Comparable sales for a guided period ({kind:'Q', q, year}): the reported quarter, for guidance history
export const compsLookup = rows => per => {
  if (per?.kind !== 'Q') return null;
  const r = rows.find(x => x.q === per.q && x.fy === per.year && x.comps);
  return r ? r.comps.v : null;
};
