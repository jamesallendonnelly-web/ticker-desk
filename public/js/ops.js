// Operations, people and pay: what a 10-K and a proxy say about employees, plants and properties,
// revenue and assets by segment and region, bank regulatory capital, oil and gas reserves, and
// management pay (the proxy's pay-versus-performance table). Pure functions.
import {parseIx} from './fdso.js';

const num = v => typeof v === 'number' && isFinite(v);
const DAY = 86400000;
const days = f => f.s ? (Date.parse(f.e) - Date.parse(f.s)) / DAY + 1 : 0;

// Tags read from a 10-K's (or 10-Q's) inline XBRL for this page
export const OPS_TAGS = /(?:^|:)(Revenues|RevenueFromContractWithCustomer(?:Excluding|Including)AssessedTax|SalesRevenueNet|OperatingIncomeLoss|SegmentReportingInformationOperatingIncomeLoss|Assets|LongLivedAssets|NoncurrentAssets|PropertyPlantAndEquipmentNet|DepreciationDepletionAndAmortization|PaymentsToAcquirePropertyPlantAndEquipment|EntityNumberOfEmployees|NumberOfEmployees|NumberOfStores|NumberOfRealEstateProperties|NumberOfReportableSegments|NumberOfOperatingSegments|AreaOfRealEstateProperty|NumberOfUnitsInRealEstateProperty|[A-Za-z]*(Tier|RiskWeighted|LeverageCapital|CapitalToRisk)[A-Za-z0-9]*|[A-Za-z]*ProvedDevelopedAndUndevelopedReserve[A-Za-z0-9]*|[A-Za-z]*Production(Volume|Quantity)[A-Za-z0-9]*|FinancingReceivable(Excluding|Before|After)[A-Za-z]*|LoansAndLeasesReceivable[A-Za-z]*|ShortDurationInsuranceContracts[A-Za-z]*)$/;

const AXES = {StatementBusinessSegmentsAxis: 'Segment', StatementGeographicalAxis: 'Region', ProductOrServiceAxis: 'Product or service'};
const METRIC = n => /^(Revenues|RevenueFromContract|SalesRevenueNet)/.test(n) ? 'revenue' : /OperatingIncomeLoss$/.test(n) ? 'opIncome'
  : n === 'Assets' ? 'assets' : /^(LongLivedAssets|NoncurrentAssets|PropertyPlantAndEquipmentNet)$/.test(n) ? 'longLived'
  : n === 'DepreciationDepletionAndAmortization' ? 'da' : n === 'PaymentsToAcquirePropertyPlantAndEquipment' ? 'capex' : null;
export const memberName = m => String(m || '').replace(/Member$/, '').replace(/Segment$/, '').replace(/^Country/, '')
  .replace(/([a-z])([A-Z])/g, '$1 $2').replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2').replace(/\bU S\b/, 'US').trim() || m;

// Revenue, operating income, assets and long-lived assets by segment, by region and by product:
// {axis: {metric: {periods:[end], members:{name:{end:v}}}}}, from facts whose only dimension is that
// axis (or that axis plus the consolidation axis set to operating segments).
export function breakdowns(ix) {
  const out = {};
  if (!ix) return out;
  for (const f of ix.facts) {
    const metric = METRIC(f.n); if (!metric) continue;
    const keys = Object.keys(f.d); if (!keys.length) continue;
    const axis = keys.find(k => AXES[k]); if (!axis) continue;
    const rest = keys.filter(k => k !== axis);
    if (rest.some(k => !(k === 'ConsolidationItemsAxis' && /OperatingSegments/.test(f.d[k])))) continue;
    if (!f.i && !(days(f) > 350 && days(f) < 380) && !(days(f) > 80 && days(f) < 100)) continue;
    const kind = f.i ? 'instant' : days(f) > 350 ? 'year' : 'quarter';
    const a = out[axis] = out[axis] || {}, mm = a[metric + ':' + kind] = a[metric + ':' + kind] || {metric, kind, periods: new Set(), members: {}};
    mm.periods.add(f.e);
    const name = memberName(f.d[axis]);
    (mm.members[name] = mm.members[name] || {})[f.e] = f.v;
  }
  for (const a of Object.values(out)) for (const m of Object.values(a)) m.periods = [...m.periods].sort();
  return out;
}

// Employees: the 10-K's own count (dei:EntityNumberOfEmployees where tagged, else its human capital
// section), plus the sentences that break it down (full/part time, by country or region, unions).
export function employeesFrom(ix, text) {
  const tagged = ix?.facts.find(f => /NumberOfEmployees$/.test(f.n) && !Object.keys(f.d).length);
  const t = text || '';
  const hcs = [...t.matchAll(/human capital|our (?:employees|people|workforce|teammates)|employees\b[^.]{0,40}\bas of/gi)].map(m => m.index);
  const re = /(?:had|employ(?:ed)?|approximately|about|over|more than|nearly|roughly|around|total of)\s+(?:approximately\s+|about\s+)?([\d,]{2,9}(?:\.\d+)?)\s*(thousand)?\s+(?:full[- ]time(?:\s+(?:and|or)\s+part[- ]time)?\s+|total\s+|global\s+|permanent\s+|active\s+|U\.S\.\s+)?((?:\w+\s+){0,2}?)(employees|team members|teammates|associates|colleagues|people|workers|personnel|crew members|partners|headcount)\b/i;
  // Look in each human-capital mention (the table of contents and risk factors mention it too), then everywhere
  const zones = [...hcs.map(i => t.slice(i, i + 12000)), t];
  // Take the first zone that gives a whole-workforce count; a zone with only part counts ("1,270 claims employees") doesn't settle it
  let main = null, detail = [];
  for (const z of zones) {
    const ss = z.replace(/\n+/g, ' ').split(/(?<=[.;])\s+(?=[A-Z])/);
    if (!ss.some(x => re.test(x) && /employ|teammate|headcount|workforce/i.test(x))) continue;
    main = null; detail = [];
    for (const s of ss) {
      const m = s.match(re); if (!m) continue;
      const n = +m[1].replace(/,/g, '') * (m[2] ? 1000 : 1);
      if (!(n >= 10 && n < 5e6)) continue;
      if (/customers|members of our|people with|stockholders|holders of record|million people|users/i.test(s.slice(0, (m.index || 0) + m[0].length + 20)) && !/employ/i.test(s)) continue;
      // "1,270 claims employees" is a part of the workforce, not the total
      const part = m[3] && /\S/.test(m[3]) && !/^(?:approximately|about|of|our|its|total|full|time|regular|worldwide|global|permanent|active|employees?)\s/i.test(m[3]);
      if (!main && !part) main = {n, text: s.trim().slice(0, 500)};
      else if (detail.length < 5 && /union|collective|part[- ]time|full[- ]time|outside|countr|region|international|united states|u\.s\.|europe|asia|china|india|mexico|canada|percent|%/i.test(s)) detail.push(s.trim().slice(0, 400));
    }
    if (main) break;
  }
  if (tagged && num(tagged.v) && tagged.v > 0) return {n: tagged.v, src: 'tagged', text: main?.text || '', detail, date: tagged.e};
  return main ? {n: main.n, src: 'text', text: main.text, detail} : null;
}

// Item 2, Properties: the text (cut to length), any table rows, and counts of facilities by kind.
export function propertiesFrom(text) {
  const t = text || '';
  const starts = [...t.matchAll(/\bItems?\s*(?:1\s*(?:and|&)\s*)?2\s*[.:|]?\s*\|?\s*(?:Business\s*(?:and|&)\s*)?Properties\b(?!\s*" of)/gi)].map(m => m.index);
  let body = null;
  for (const i of starts.reverse()) {   // the real section, not the table of contents
    const rest = t.slice(i + 10), j = rest.search(/\bItem\s*3\s*[.:|]?\s*\|?\s*Legal\s+Proceedings\b/i);
    let b = rest.slice(0, j < 0 ? 8000 : j);
    // Combined "Items 1 and 2": start at the properties discussion inside the business section
    if (b.length > 20000) { const k = b.search(/\n\s*(?:Properties|Description of Properties|Our Properties|Facilities)\s*\n/i); b = k > 0 ? b.slice(k, k + 12000) : b.slice(0, 12000); }
    if (b.replace(/\s+/g, ' ').length > 200) { body = b; break; }
  }
  if (!body) return null;
  const clean = body.replace(/^[\s|.:]*Properties\s*/i, '');
  const rows = clean.split('\n').filter(l => (l.match(/\|/g) || []).length >= 2).map(l => l.split('|').map(c => c.trim()).filter(Boolean)).filter(r => r.length >= 2 && r.join(' ').length < 300).slice(0, 40);
  const counts = [];
  const KIND = /(\d[\d,]*)\s+(?:[a-z-]+\s+){0,3}?(manufacturing (?:plants|facilities|sites)|plants|production facilities|facilities|distribution centers|fulfillment centers|warehouses|stores|retail (?:stores|locations)|showrooms|offices|data centers|mines|refineries|mills|smelters|branches|banking centers|financial centers|hospitals|clinics|restaurants|hotels|properties|campuses|terminals|vending machines|inspection and reconditioning centers|hubs|locations|sites)\b/gi;
  const seen = new Set();
  for (const m of clean.replace(/\n/g, ' ').matchAll(KIND)) {
    const n = +m[1].replace(/,/g, ''); if (!(n > 0 && n < 1e6)) continue;
    const k = m[2].toLowerCase(); if (seen.has(k)) continue; seen.add(k);
    counts.push({n, what: k, text: clean.replace(/\n/g, ' ').slice(Math.max(0, m.index - 120), m.index + 160).replace(/\s*\|\s*/g, ' ').trim()});
    if (counts.length >= 10) break;
  }
  return {text: clean.replace(/\s*\|\s*/g, ' · ').replace(/\s+/g, ' ').trim().slice(0, 3000), rows, counts};
}

// Bank regulatory capital: every capital-ratio and risk-weighted-asset fact in the filing, at its
// latest date, labelled by its tag and dimensions (holding company vs bank, standardized vs advanced).
export function capitalFrom(ix) {
  if (!ix) return null;
  const F = ix.facts.filter(f => /Tier|RiskWeighted|LeverageCapital|CapitalToRisk/.test(f.n) && f.i);
  if (!F.length) return null;
  const end = F.reduce((m, f) => f.e > m ? f.e : m, '');
  const rows = [];
  const seen = new Set();
  for (const f of F.filter(f => f.e === end)) {
    const dims = Object.entries(f.d).map(([k, v]) => memberName(v)).join(', ');
    const key = f.n + '|' + dims; if (seen.has(key)) continue; seen.add(key);
    rows.push({tag: f.n, dims, v: f.v, ratio: f.v > 0 && f.v < 1.5, unit: f.u});
    if (rows.length > 120) break;
  }
  return {date: end, rows};
}
// The CET1 ratio from a filing's text, for a 10-Q that sets its capital table out in MD&A without tagging it (Capital
// One's, American Express's). Every "Common equity Tier 1 (capital) (ratio)" or "CET1 ratio" followed by a percentage,
// a dollar amount allowed in between (the table's capital column); the most frequent value in 6–30% wins, the first on a
// tie, so a minimum (4.5%) or a stress buffer in the prose doesn't
export function cet1FromText(t) {
  if (!t) return null;
  t = String(t).replace(/\s*\|\s*/g, ' ');   // table cells come through as "a | b | c"
  const re = /(?:Common equity Tier (?:1|one)|CET1)(?: capital)?(?: ratio)?(?:\s*\(\w{1,2}\))*[\s:]*(?:(?:was|of|at|is|to)\s+)?(?:\$\s*[\d,.]+\s*(?:billion|million)?\s*)?(\d{1,2}\.\d{1,2})\s*%/gi;
  const n = new Map(); let first = null;
  for (const m of t.matchAll(re)) { const v = +m[1]; if (v < 6 || v > 30) continue; const k = v.toFixed(2); n.set(k, (n.get(k) || 0) + 1); first ??= k; }
  if (first == null) return null;
  let best = first; for (const [k, c] of n) if (c > n.get(best)) best = k;
  return +best / 100;
}
// The headline figures from those rows: holding company (or consolidated) first, standardized approach first.
export function capitalHeadline(cap) {
  if (!cap) return null;
  const score = r => (r.dims ? 0 : 3) + (/parent|consolidat|holding|corporation|inc/i.test(r.dims) ? 2 : 0) - (/bank|subsidiar|n\.?a\b|national association/i.test(r.dims) ? 2 : 0) + (/standardized/i.test(r.dims) ? 1 : 0) - (/advanced/i.test(r.dims) ? 1 : 0);
  const find = (re, not = /Required|WellCapitalized|Minimum|Buffer|ForCapitalAdequacy|ToBeWell|Excess/) => cap.rows.filter(r => re.test(r.tag) && !not.test(r.tag)).sort((a, b) => score(b) - score(a))[0] || null;
  return {
    cet1: find(/CommonEquityTier(One|1).*(ToRiskWeightedAssets|Ratio)/i),
    cet1Min: find(/CommonEquityTier(One|1).*(Required|Minimum|ForCapitalAdequacy)/i, /WellCapitalized|ToBeWell/),
    tier1: find(/^TierOneRiskBasedCapitalToRiskWeightedAssets$|Tier(One|1)RiskBasedCapitalRatio/),
    total: find(/^CapitalToRiskWeightedAssets$|TotalRiskBasedCapitalRatio/),
    leverage: find(/TierOneLeverageCapitalToAverageAssets|Tier(One|1)LeverageRatio/),
    slr: find(/SupplementaryLeverage/),
    rwa: find(/^(Total)?RiskWeightedAssets$/i),
    cet1Cap: find(/^CommonEquityTier(One|1)Capital$/),
  };
}

// Oil and gas reserves and production by product (tagged in the 10-K's supplemental disclosures)
export function reservesFrom(ix) {
  if (!ix) return null;
  const F = ix.facts.filter(f => /ProvedDevelopedAndUndevelopedReserve|Production(Volume|Quantity)/.test(f.n));
  if (!F.length) return null;
  const out = {};
  for (const f of F) {
    const prod = Object.values(f.d).map(memberName).join(', ') || 'Total';
    // Every year the 10-K's roll-forward reports, not just the latest, so the table has history
    const k = f.n + '|' + prod + '|' + (f.u || '') + '|' + f.e;
    if (!out[k]) out[k] = {tag: f.n, product: prod, unit: f.u, v: f.v, e: f.e};
  }
  return Object.values(out).sort((a, b) => (b.product === 'Total') - (a.product === 'Total')).slice(0, 400);
}

// Loan book by type from the 10-K or 10-Q (amortized cost by portfolio segment or class)
export function loansFrom(ix) {
  if (!ix) return null;
  const F = ix.facts.filter(f => /^(FinancingReceivableExcludingAccruedInterestBeforeAllowanceForCreditLoss|LoansAndLeasesReceivableGrossCarryingAmount|LoansAndLeasesReceivableNetOfDeferredIncome|FinancingReceivableBeforeAllowanceForCreditLoss)$/.test(f.n) && f.i);
  if (!F.length) return null;
  const end = F.reduce((m, f) => f.e > m ? f.e : m, '');
  const byAxis = {};
  for (const f of F.filter(f => f.e === end)) {
    const ks = Object.keys(f.d); if (ks.length !== 1) continue;
    const ax = ks[0]; if (!/Portfolio|ClassOfFinancingReceivable|FinancingReceivable|LoansAndLeases|ProductOrService|LoanType|LoanPortfolio/.test(ax) || /PastDue|CreditQuality|Impaired|Nonaccrual|Vintage|OriginationYear|InternalCredit|Risk|Modification|Geograph|Range/i.test(ax)) continue;
    (byAxis[ax] = byAxis[ax] || {})[memberName(f.d[ax])] = f.v;
  }
  const total = F.find(f => f.e === end && !Object.keys(f.d).length)?.v || null;
  // The axis with the most members is the finest breakdown
  const rank = ax => (/ClassOfFinancingReceivable|LoanType/.test(ax) ? 100 : 0);
  const best = Object.entries(byAxis).sort((a, b) => rank(b[0]) - rank(a[0]) || Object.keys(b[1]).length - Object.keys(a[1]).length);
  return {date: end, total, axes: best.slice(0, 2).map(([axis, m]) => ({axis, members: m}))};
}

// Proxy statement (DEF 14A): pay versus performance (tagged since 2023), the CEO pay ratio and the
// summary compensation table where it can be read.
export const PROXY_TAGS = /(?:^|:)(PeoTotalCompAmt|PeoActuallyPaidCompAmt|NonPeoNeoAvgTotalCompAmt|NonPeoNeoAvgCompActuallyPaidAmt|TotalShareholderRtnAmt|PeerGroupTotalShareholderRtnAmt|CoSelectedMeasureAmt|NetIncomeLoss)$/;
export const PROXY_TEXT = /(?:^|:)(PeoName|CoSelectedMeasureName)$/;
export function proxyPay(html, text) {
  const ix = parseIx(html, PROXY_TAGS, PROXY_TEXT);
  const years = {};
  for (const f of ix?.facts || []) {
    const y = f.e?.slice(0, 10); if (!y) continue;
    const who = f.d.IndividualAxis ? memberName(f.d.IndividualAxis) : null;
    if (Object.keys(f.d).some(k => k !== 'IndividualAxis')) continue;
    const r = years[y] = years[y] || {end: y, peo: {}};
    if (who && /^Peo/.test(f.n)) { (r.peo[who] = r.peo[who] || {})[f.n] = f.v; continue; }
    if (!who) r[f.n] = f.v;
  }
  // Some filers tag pay in thousands without a scale: every amount under $200k means thousands
  const COMP = /CompAmt$/;
  const amts = []; for (const r of Object.values(years)) { for (const [k, v] of Object.entries(r)) if (COMP.test(k) && v) amts.push(Math.abs(v)); for (const p of Object.values(r.peo)) for (const [k, v] of Object.entries(p)) if (COMP.test(k) && v) amts.push(Math.abs(v)); }
  const thousands = amts.length > 2 && Math.max(...amts) < 2e5;
  for (const r of Object.values(years)) {
    if (thousands) { for (const k of Object.keys(r)) if (COMP.test(k) && typeof r[k] === 'number') r[k] *= 1000; for (const p of Object.values(r.peo)) for (const k of Object.keys(p)) if (COMP.test(k)) p[k] *= 1000; }
    for (const [w, p] of Object.entries(r.peo)) if (!Object.values(p).some(v => v)) delete r.peo[w];   // a CEO who wasn't CEO that year
  }
  const names = (ix?.texts || []).filter(t => t.n === 'PeoName').map(t => t.v);
  const measure = (ix?.texts || []).find(t => t.n === 'CoSelectedMeasureName')?.v || null;
  const t = text || '';
  const pr = t.match(/(?:pay ratio|ratio of (?:the )?(?:annual )?total compensation)[^.]{0,400}?\b(\d{1,4}(?:,\d{3})?(?:\.\d)?)\s*(?:to|:|-to-)\s*1\b/i);
  const median = t.match(/median (?:of the annual total compensation of all )?employee[^.]{0,200}?\$\s?([\d,]{4,9})/i);
  return {years: Object.values(years).sort((a, b) => a.end.localeCompare(b.end)), peoNames: [...new Set(names)], measure, scaledFromThousands: thousands,
    payRatio: pr ? +pr[1].replace(/,/g, '') : null, payRatioText: pr ? pr[0].slice(-300) : null,
    medianPay: median ? +median[1].replace(/,/g, '') : null, sct: summaryComp(t)};
}
// Summary compensation table rows: name, year and the dollar columns, as printed.
function summaryComp(t) {
  const i = t.search(/Summary Compensation Table\s*\n/i); if (i < 0) return null;
  const ls = t.slice(i, i + 20000).split('\n');
  let head = null, name = null; const rows = [];
  for (const l of ls.slice(1, 160)) {
    const cells = l.split('|').map(c => c.trim()).filter(c => c && c !== '$' && c !== '($)');
    if (!head && cells.length >= 5 && /salary/i.test(l) && /total/i.test(l)) { head = cells; continue; }
    if (!head) continue;
    const yi = cells.findIndex(c => /^20\d\d$/.test(c)); if (yi < 0) { if (rows.length && /Grants of Plan-Based|Outstanding Equity|footnote|^\(\d\)/i.test(l)) break; continue; }
    if (yi > 0) name = cells.slice(0, yi).join(' ').replace(/\s+/g, ' ').slice(0, 120);
    const nums = cells.slice(yi + 1).map(c => c.replace(/[$,\s]/g, '').replace(/^\((\d+)\)$/, '-$1')).map(c => /^-?\d+(\.\d+)?$/.test(c) ? +c : /^[—–-]$/.test(c) ? 0 : null).filter(v => v !== null);
    if (nums.length < 3 || !name) continue;
    rows.push({name, year: +cells[yi], total: nums[nums.length - 1], cols: nums});
    if (rows.length >= 40) break;
  }
  return rows.length >= 2 ? {head, rows} : null;
}

// ---------- leverage limits the filing states: loan covenants, bank capital requirements, the 1940 Act, insurers' premium limits ----------
// Plain text in, sentences out: table cells come through as "a | b | c", so the bars go first
const sentencesOf = t => String(t).replace(/\s*\|\s*/g, ' ').replace(/\s+/g, ' ').split(/(?<=[a-z0-9)”"%])\.\s+(?=[A-Z(“"])/);
const clip = s => s.length > 420 ? s.slice(0, 417).replace(/\s+\S*$/, '') + '…' : s;
// a multiple written as 3.50x, 3.5 to 1.00, 3:1 or 3.0 times
const RX = String.raw`(\d{1,2}(?:\.\d{1,2})?)\s*(?:x\b|×|to\s*1(?:\.0{1,2})?\b|:\s*1(?:\.0{1,2})?\b|times\b)`;
const UNDER = String.raw`(?:to be greater than|not (?:to )?(?:be )?(?:permitted to )?exceed(?:ing)?|shall not exceed|may not exceed|no (?:greater|more) than|not (?:be )?(?:greater|more) than|less than or equal to|equal to or less than|at or below|of no more than|cannot exceed)`;
const OVER = String.raw`(?:to be less than|at least|not (?:to )?(?:be )?less than|no less than|minimum(?: permitted)?(?: ratio)?(?: of)?|greater than or equal to|equal to or greater than|of not less than|of no less than)`;
const COV = [
  ['lev', new RegExp(String.raw`(?:maximum|max\.)\s+[A-Za-z\- ]{0,40}?leverage ratio(?:\s*\([^)]{0,80}\))?(?: covenant)?[^;]{0,120}?(?:of|is|at|to|be)\s+` + RX, 'i')],
  ['lev', new RegExp(String.raw`(?:leverage ratio|ratio of (?:consolidated )?(?:total |net |funded |senior )*(?:debt|indebtedness)[- ]to[- ](?:consolidated )?(?:adjusted )?(?:EBITDA\w*|earnings before[^;]{0,120}?amortization)|(?:consolidated )?(?:total |net |funded )*(?:debt|indebtedness) to (?:consolidated )?(?:adjusted )?EBITDA\w*)[^;]{0,220}?` + UNDER + String.raw`[^;]{0,30}?` + RX, 'i')],
  ['cover', new RegExp(String.raw`(?:(?:consolidated )?(?:interest|fixed charge) coverage ratio|EBITDA\w* to (?:the sum of )?(?:consolidated )?interest expense)[^;]{0,200}?` + OVER + String.raw`[^;]{0,30}?` + RX, 'i')],
  ['cap', new RegExp(String.raw`(?:(?:total )?debt[- ]to[- ](?:total )?(?:capitali[sz]ation|capital)(?: ratio)?|debt to (?:covenant )?net worth plus (?:covenant )?debt|ratio of (?:total |consolidated )*(?:debt|indebtedness) to (?:total |consolidated )*capitali[sz]ation)[^;]{0,160}?` + UNDER + String.raw`[^;]{0,20}?(\d{1,2}(?:\.\d)?)\s*(?:%|percent)`, 'i')],
];
const RANGE = {lev: [1, 10], cover: [0.5, 10], cap: [20, 90]};
// Loan covenants on leverage, interest cover and debt to capital, as the 10-K or 10-Q states them. A sentence that
// says what borrowing an incremental facility allows, or sets a pricing grid, isn't a covenant; one that says the
// company must maintain the ratio is preferred. Also whether the filing says there are no financial covenants, or
// names a leverage covenant without its level (it sits in the credit agreement).
export function covenantsFromText(t) {
  if (!t) return null;
  const out = {}, best = {};
  let none = null, unstated = null;
  for (const s of sentencesOf(t)) {
    if (s.length > 1500) continue;
    for (const [k, re] of COV) {
      const m = s.match(re); if (!m) continue;
      const v = +m[1]; if (v < RANGE[k][0] || v > RANGE[k][1]) continue;
      // judged on the words around the match, since a table run into the sentence can carry a pricing grid
      const w = s.slice(Math.max(0, m.index - 200), m.index + m[0].length + 250);
      const must = /(?:require|maintain|covenant|compliance|must|(?:shall|will) not permit)/i.test(w);
      if (/applicable (?:margin|rate)|basis points|commitment fee/i.test(w) && !must) continue;
      if (/may increase|incremental|additional (?:amount|commitments)|would result in|permitted to incur|ratio (?:debt|basket)/i.test(w) && !/financial covenant/i.test(w)) continue;
      const score = (must ? 2 : 0) + (/financial (?:maintenance )?covenant/i.test(w) ? 1 : 0);
      if (best[k] != null && best[k] >= score) continue;
      best[k] = score;
      // a level that steps down over time ("4.75x for the first three quarters…, 4.25x for the next…, 3.75x thereafter")
      const at = m.index + ([...m[0].matchAll(new RegExp(RX, 'gi'))].at(-1)?.index ?? 0), after = s.slice(at, m.index + m[0].length + 400);
      // (only a falling schedule: a higher level allowed for a while after an acquisition isn't one)
      const steps = k === 'lev' && /thereafter|step(?:s|ping)? down|for the (?:first|next)/i.test(after) ? [...new Set([...after.matchAll(new RegExp(RX, 'gi'))].map(x => +x[1]).filter(x => x >= 1 && x <= 10))] : [];
      const falling = steps.length > 1 && steps.every((x, i) => !i || x < steps[i - 1]);
      out[k] = {v: k === 'cap' ? v / 100 : v, ...(falling ? {steps} : {}), springing: /springing|Covenant (?:Compliance|Trigger|Testing) (?:Event|Period)|if (?:excess )?availability|availability (?:plus [^,]{0,60})?(?:is )?(?:less|below)|only (?:if|while|when|applies)|applies only|triggered/i.test(w), text: clip(s.length > 600 ? w : s)};
    }
    if (!none && /(?:not subject to any|contains? no|(?:are|is) no|without any) financial (?:maintenance )?covenants?/i.test(s)) none = clip(s);
    if (!unstated && /(?:specified|certain) (?:maximum )?(?:total |net |senior |secured )*leverage ratio|financial covenant (?:relating|related) to leverage/i.test(s)) unstated = clip(s);
    if (!out.springFcc && /springing[^.]{0,80}fixed charge coverage/i.test(s)) out.springFcc = {text: clip(s)};
  }
  if (!Object.keys(out).length && !none && !unstated) return null;
  if (none && !out.lev && !out.cover) out.none = none;
  if (unstated && !out.lev) out.unstated = unstated;
  return out;
}

// A bank's CET1 requirement including buffers: as the filing states it, else built from the 4.5% minimum, the stress
// capital buffer (or the 2.5% conservation buffer) and any G-SIB surcharge the filing gives
export function capitalReqFromText(t) {
  if (!t) return null;
  let stated = null, scb = null, gsib = null, cons = null;
  const P = String.raw`(\d{1,2}(?:\.\d{1,2})?)\s*(?:%|percent)`;
  for (const s of sentencesOf(t)) {
    if (s.length > 1500) continue;
    const future = /would be|will be|proposal|proposed|re-proposal|effective date of January 1, 20\d\d|beginning (?:on )?January 1, 20\d\d/i.test(s);
    let m;
    if (!stated && (m = s.match(new RegExp(String.raw`CET1 capital ratio requirement,? including (?:regulatory )?buffers,? (?:was|is|of) ` + P, 'i')))) stated = {v: +m[1] / 100, text: clip(s)};
    if (!stated && (m = s.match(new RegExp(String.raw`(?:Company's|Firm's|Corporation's|our) minimum capital requirements? plus (?:the )?(?:standardized approach )?(?:capital conservation buffer|stress capital buffer)[^;]{0,60}?for CET1 capital[^;]{0,120}?(?:are|is|will remain at|remain at|was|were) ` + P, 'i')))) stated = {v: +m[1] / 100, text: clip(s)};
    if (!scb && !future && (m = s.match(new RegExp(String.raw`(?:stress capital buffer|SCB)(?: requirement)?(?: for [A-Z][\w.]*)?(?: (?:was|is|of|requirement of))+ ` + P, 'i')))) { const v = +m[1]; if (v >= 2.5 && v <= 10) scb = {v: v / 100, text: clip(s)}; }
    if (!gsib && !future && (m = s.match(new RegExp(String.raw`(?:GSIB|G-SIB) surcharge(?: of| is| was| requirement of)+ ` + P, 'i')))) { const v = +m[1]; if (v >= 1 && v <= 6) gsib = {v: v / 100, text: clip(s)}; }
    if (!cons && /capital conservation buffer[^.]{0,80}2\.5\s*%/i.test(s)) cons = {v: 0.025, text: clip(s)};
  }
  if (stated) return {v: stated.v, how: 'stated', text: stated.text};
  const buf = scb || cons;
  if (!buf) return null;
  return {v: 0.045 + buf.v + (gsib?.v || 0), how: 'built', scb: scb?.v ?? null, gsib: gsib?.v ?? null, text: [buf.text, gsib?.text].filter(Boolean).join(' … ')};
}

// A BDC's asset coverage floor under the 1940 Act (150% once it has elected the reduced requirement, else 200%) and
// the latest coverage it reports
export function bdcCoverageFromText(t) {
  if (!t) return null;
  let floor = null, now = null;
  for (const s of sentencesOf(t)) {
    if (s.length > 1500) continue;
    if (!/asset coverage/i.test(s)) continue;
    if (!floor && /150\s*%/.test(s) && /(?:minimum|at least|permitted|allowed|reduced|requirement|apply|applicable|may borrow|1940 Act|Small Business Credit Availability)/i.test(s)) floor = {v: 1.5, text: clip(s)};
    let m;
    if (!now && (m = s.match(/asset coverage(?: ratio)?(?: for borrowed amounts)? was (\d{3}(?:\.\d)?)\s*%/i))) now = {v: +m[1] / 100, text: clip(s)};
  }
  if (!floor && !now) return null;
  return {floor: floor?.v ?? 2, floorText: floor?.text || null, now: now?.v ?? null, nowText: now?.text || null};
}

// A property and casualty insurer's premiums-to-surplus: the limit regulators apply as the company states it, and the
// latest ratio it reports (statutory surplus)
export function premiumLimitFromText(t) {
  if (!t) return null;
  let lim = null, now = null;
  for (const s of sentencesOf(t)) {
    if (s.length > 1500 || !/premiums?[- ]to[- ]surplus|premiums to surplus|written premiums? to surplus/i.test(s)) continue;
    let m;
    if (!now && (m = s.match(new RegExp(String.raw`premiums?[- ]to[- ]surplus ratio[^;]{0,80}?(?:was|of|is) ` + RX + String.raw`[^;]{0,40}?(?:at|as of) (?:December|year-end)`, 'i')))) now = {v: +m[1], text: clip(s)};
    if (!lim && (m = s.match(new RegExp(String.raw`generally ` + RX, 'i')))) lim = {v: +m[1], text: clip(s)};
  }
  return lim || now ? {limit: lim?.v ?? null, limitText: lim?.text || null, now: now?.v ?? null, nowText: now?.text || null} : null;
}

// The credit agreement and its amendments, from the 10-K's exhibit index: where the 10-K and 10-Q only say the
// company complies with its covenants, the levels are in these. Each with the filing it sits in (any registrant's).
export function creditAgreementLinks(html) {
  if (!html) return [];
  const out = [];
  for (const m of String(html).matchAll(/<tr[\s\S]*?<\/tr>/gi)) {
    const row = m[0], text = row.replace(/<[^>]+>/g, ' ').replace(/&#160;|&nbsp;/g, ' ').replace(/&#8217;/g, '’').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
    if (!/credit agreement|loan agreement|credit facility|term loan agreement/i.test(text) || /guarant(?:y|ee) agreement|security agreement|pledge|intercreditor|364-day/i.test(text)) continue;
    const u = row.match(/href="(https?:\/\/www\.sec\.gov\/Archives\/edgar\/data\/(\d+)\/(\d{18})\/([^"#?]+\.html?))"/i); if (!u) continue;
    const a = u[3], acc = `${a.slice(0, 10)}-${a.slice(10, 12)}-${a.slice(12)}`;
    const d = text.match(/(?:dated|entered into|effective)(?: as of| on)?,? ([A-Z][a-z]+ \d{1,2}, ?\d{4})/);
    const when = d ? new Date(d[1].replace(/, ?/, ', ') + ' UTC') : null;
    out.push({url: u[1], cik: +u[2], acc, doc: u[4], desc: text.slice(0, 200), date: when && !isNaN(when) ? when.toISOString().slice(0, 10) : null,
      // undated: the year in the accession number, the year it was filed
      sortKey: when && !isNaN(when) ? when.toISOString().slice(0, 10) : '20' + a.slice(10, 12) + '-12-31'});
  }
  // newest first: by the date in the description, else the order of the index (amendments follow what they amend)
  return out.map((x, i) => ({...x, i})).sort((a, b) => b.sortKey.localeCompare(a.sortKey) || b.i - a.i).map(({i, sortKey, ...x}) => x);
}
