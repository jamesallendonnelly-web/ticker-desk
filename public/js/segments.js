// Segments: revenue, profit, expenses, D&A, capex and assets by reportable segment, plus revenue by
// product or service and by region, read from the XBRL instance of every 10-K and 10-Q in the window
// (about ten years of annual figures and three years of quarters). Pure functions; data.js fetches.
//
// How it works
// - Each filing's facts are kept when their only dimensions are one breakdown axis (segment, product,
//   region) and optionally the consolidation-items axis, or none at all (the consolidated total).
// - Segment members are compared by name across filings. The newest filing sets the current basis.
//   Older filings whose segments are a subset of it are read as the same basis; the first one that
//   isn't starts the old basis, shown in its own block and never spliced onto the new one.
// - Every figure comes from the newest filing that reports it (so recast years replace the originals).
// - Q4 = full year − 9 months, only when both come from the same basis; marked computed.
// - The profit measure is whichever profit fact the company tags by segment, under its own label.
// - Corporate, eliminations and reconciling items are rows of their own, then the consolidated total.
//   Nothing is plugged: a gap shows as a gap and goes to Checks.
// - Products and regions are split into groups that each add up to the total; % of total is shown
//   only inside a group that ties.
import {memberName} from './ops.js';

const num = v => typeof v === 'number' && isFinite(v);
const DAY = 86400000;
const days = (s, e) => s ? (Date.parse(e) - Date.parse(s)) / DAY + 1 : 0;

export const AXES = {
  StatementBusinessSegmentsAxis: 'seg', SegmentsAxis: 'seg',
  ProductOrServiceAxis: 'prod', ProductsAndServicesAxis: 'prod',
  StatementGeographicalAxis: 'geo', GeographicalAreasAxis: 'geo',
};
const CIA = /^(ConsolidationItemsAxis|SegmentConsolidationItemsAxis)$/;

// ---------------------------------------------------------------- reading an XBRL instance
// Numeric facts whose dimensions are one breakdown axis (± the consolidation-items axis), or the
// consolidation-items axis alone, or none. [{n, ns, v, s, e, i, ax, m, cia, u}]
export function parseInstance(xml) {
  if (!xml || !/contextRef=/.test(xml)) return null;
  const ctx = {};
  for (const m of xml.matchAll(/<(?:[\w-]+:)?context\b[^>]*\bid="([^"]+)"[^>]*>([\s\S]*?)<\/(?:[\w-]+:)?context>/g)) {
    const b = m[2];
    if (/typedMember/.test(b)) continue;
    const dims = {};
    for (const d of b.matchAll(/<(?:[\w-]+:)?explicitMember[^>]*dimension="([^"]+)"[^>]*>\s*([^<\s]+)\s*</g)) dims[d[1].split(':').pop()] = d[2].split(':').pop();
    const keys = Object.keys(dims);
    const axes = keys.filter(k => AXES[k]), cia = keys.filter(k => CIA.test(k));
    if (axes.length > 1 || cia.length > 1 || axes.length + cia.length !== keys.length) continue;
    const t = tag => (b.match(new RegExp(`<(?:[\\w-]+:)?${tag}>\\s*([^<\\s]+)\\s*<`)) || [])[1] || null;
    const inst = t('instant');
    ctx[m[1]] = {s: inst ? null : t('startDate'), e: (inst || t('endDate') || '').slice(0, 10), i: !!inst,
      ax: axes[0] ? AXES[axes[0]] : null, m: axes[0] ? dims[axes[0]] : null, cia: cia[0] ? dims[cia[0]] : null};
  }
  const units = {};
  for (const m of xml.matchAll(/<(?:[\w-]+:)?unit\b[^>]*\bid="([^"]+)"[^>]*>([\s\S]*?)<\/(?:[\w-]+:)?unit>/g)) {
    const ms = [...m[2].matchAll(/<(?:[\w-]+:)?measure>\s*([^<\s]+)\s*</g)].map(x => x.at(1).split(':').pop());
    units[m[1]] = /divide/.test(m[2]) && ms.length === 2 ? ms[0] + '/' + ms[1] : ms[0] || m[1];
  }
  const facts = [];
  for (const m of xml.matchAll(/<([A-Za-z][\w.-]*):([A-Za-z][\w.-]*)\s([^>]*?\bcontextRef="([^"]+)"[^>]*)>([^<]{0,40})<\/\1:\2>/g)) {
    const c = ctx[m[4]]; if (!c || !c.e) continue;
    const raw = m[5].trim(); if (!/^-?\d+(\.\d+)?([eE][+-]?\d+)?$/.test(raw)) continue;
    const u = (m[3].match(/\bunitRef="([^"]+)"/) || [])[1];
    facts.push({n: m[2], ns: m[1], v: +raw, s: c.s, e: c.e, i: c.i, ax: c.ax, m: c.m, cia: c.cia, u: units[u] || u || null});
  }
  return facts;
}

// Labels from a filing's label linkbase: {localName: label}; the terse label where there is one.
export function parseLabels(xml) {
  const out = {};
  if (!xml) return out;
  const loc = {}, arc = {}, lab = {};
  for (const m of xml.matchAll(/<(?:[\w-]+:)?loc\b([^>]*)\/?>/g)) {
    const href = (m[1].match(/xlink:href="([^"]+)"/) || [])[1], l = (m[1].match(/xlink:label="([^"]+)"/) || [])[1];
    if (href && l) loc[l] = href.split('#').pop().replace(/^[^_]+_/, '');
  }
  for (const m of xml.matchAll(/<(?:[\w-]+:)?labelArc\b([^>]*)\/?>/g)) {
    const f = (m[1].match(/xlink:from="([^"]+)"/) || [])[1], t = (m[1].match(/xlink:to="([^"]+)"/) || [])[1];
    if (f && t) (arc[t] = arc[t] || []).push(f);
  }
  for (const m of xml.matchAll(/<(?:[\w-]+:)?label\b([^>]*)>([\s\S]*?)<\/(?:[\w-]+:)?label>/g)) {
    const l = (m[1].match(/xlink:label="([^"]+)"/) || [])[1], role = ((m[1].match(/xlink:role="([^"]+)"/) || [])[1] || '').split('/').pop();
    const lang = (m[1].match(/xml:lang="([^"]+)"/) || [])[1] || 'en';
    if (!l || !/^en/i.test(lang)) continue;
    const text = m[2].replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/&#39;|&apos;/g, "'").replace(/&quot;/g, '"').replace(/\s+/g, ' ').trim();
    (lab[l] = lab[l] || {})[role] = text;
  }
  const best = {};
  for (const [l, roles] of Object.entries(lab)) for (const f of arc[l] || []) {
    const n = loc[f]; if (!n) continue;
    const t = roles.terseLabel || roles.label || roles.verboseLabel; if (!t) continue;
    const rank = roles.terseLabel ? 2 : roles.label ? 1 : 0;
    if (!best[n] || rank > best[n]) { best[n] = rank; out[n] = t.replace(/\s*\[(Member|Axis|Domain|Line Items|Table|Abstract)\]\s*$/i, '').trim(); }
  }
  return out;
}

// Which files of a filing hold the instance and the labels (from its index.json items)
export function instanceName(items) {
  const xs = (items || []).filter(x => /\.xml$/i.test(x.name));
  const ix = xs.find(x => /_htm\.xml$/i.test(x.name));
  if (ix) return ix.name;
  const c = xs.filter(x => !/(_cal|_def|_lab|_pre|_ref)\.xml$|^FilingSummary|^R\d+\.xml$|^MetaLinks|^Financial_Report|^primary_doc|index/i.test(x.name))
    .sort((a, b) => (+b.size || 0) - (+a.size || 0));
  return c[0]?.name || null;
}
export const labelsName = items => (items || []).find(x => /_lab\.xml$/i.test(x.name))?.name || null;

// The filings to read: the newest eight 10-Qs (three years of quarters with their comparatives) and
// annual reports at 0, 1, 2, 3, 5 and 8 years back (each carries three years: about ten in all).
export function pickSegmentFilings(all) {
  const s = [...all].sort((a, b) => b.date.localeCompare(a.date));
  const ks = s.filter(f => /^(10-K|10-KT|20-F|40-F)$/.test(f.form)), qs = s.filter(f => f.form === '10-Q');
  const pick = [0, 1, 2, 3, 5, 8].map(i => ks[i]).filter(Boolean);
  return [...qs.slice(0, 8), ...pick].sort((a, b) => b.date.localeCompare(a.date));
}

// ---------------------------------------------------------------- classifying
const RECON = /NonSegment|Eliminat|Reconcil|Unallocat|Intersegment|Consolidation(Adjustment|Item)|^Corporate(Segment|Other|AndOther|AndUnallocated|AndEliminations|Items|Activities|Expenses|Costs|Functions|Overhead)?Member$|^CorporateAnd(Other|Eliminations|Unallocated)|Headquarter|Unassigned|^Adjustments?Member$|^OtherReconciling/i;
const OPS_TOTAL = /^(Total)?(Reportable|Operating)Segments?(Total)?Member$/;
const ALL_OTHER = /^AllOther|^Other(Segments?|Businesses|Operations)?(Member)?$|OtherSegmentsMember$|NonreportableSegment|NonReportable/i;
export const roleOfMember = m => !m ? null : OPS_TOTAL.test(m) ? 'opsTotal' : ALL_OTHER.test(m) && !RECON.test(m) ? 'other' : RECON.test(m) ? 'recon' : 'seg';
const roleOf = x => x.agg ? 'agg' : roleOfMember(x.m);
const ciaRole = c => !c ? null : /OperatingSegment/i.test(c) ? 'ops' : /Intersegment/i.test(c) ? 'inter' : 'recon';
export const memberKey = m => memberName(String(m || '').replace(/(Reportable|Operating|Business)?Segments?Member$/, 'Member')).toLowerCase().replace(/and|[^a-z0-9]/g, '');
const monetary = u => /^[A-Z]{3}$/.test(u || '');

export function kindOf(n, f) {
  n = String(n).replace(/\d+$/, '');
  if (/Intersegment|InterSegment/.test(n)) return 'interseg';
  if (/^(Revenues?|RevenueFromContractWithCustomer(Excluding|Including)AssessedTax|SalesRevenueNet|SalesRevenueGoodsNet|SalesRevenueServicesNet|RevenuesNetOfInterestExpense|RevenueNet|OperatingRevenue|TotalRevenues?|RevenueFromExternalCustomers|RevenuesFromExternalCustomers.*|RevenueFromSegments.*|SegmentRevenue.*|NetSales|Sales|RevenueFromContractsWithCustomers|SupplementaryInsuranceInformationPremiumRevenue|PremiumsEarnedNet)$/.test(n)) return 'revenue';
  if (!monetary(f?.u)) return 'kpi';
  if (/Accumulated/.test(n)) return 'other';
  if (/Depreciation|Amortization|Depletion/.test(n) && !/Intangible.*Net$/.test(n)) return 'da';
  if (/^(PaymentsToAcquire(Productive|Property|Other).*|SegmentExpenditureAdditionToLongLivedAssets|CapitalExpenditures?.*|PropertyPlantAndEquipmentAdditions|AdditionsToPropertyPlantAndEquipment.*|PurchaseOfPropertyPlantAndEquipment.*|AdditionsToNoncurrentAssets.*)$/.test(n)) return 'capex';
  if (f?.i && /^(Assets|AssetsNoncurrent|LongLivedAssets|NoncurrentAssets.*|PropertyPlantAndEquipmentNet|Goodwill|IntangibleAssetsNet.*|Loans.*|Deposits)$/.test(n)) return 'assets';
  if (f?.i && /Equity|AllocatedCapital|CapitalAllocated/.test(n)) return 'equity';
  if (/InterestIncomeExpense|InterestAndDividendIncome|NoninterestIncome|InterestIncome|FeesAndCommissions|PremiumsEarned|InvestmentIncome|FeeIncome|CommissionsAndFees|RevenueOther|OtherIncome|RevenueFrom/.test(n)) return 'revcomp';
  if (/(IncomeLoss|ProfitLoss|NetIncome|GrossProfit|OperatingIncome|EBITDA|Ebitda|SegmentProfit|Profit|Earnings|Contribution|OperatingResult|Income$)/.test(n) && !/Expense|Tax(es)?(Paid|Payable)|PerShare|Ratio|Percent|Comprehensive|AttributableToNoncontrollingInterest|^NetIncomeLossAttributableToNoncontrolling|^MinorityInterest/.test(n)) return 'profit';
  if (/Expense|Cost|Costs|Provision|Losses|Benefit|Claims|Compensation|SellingGeneral|Charges|Impairment/.test(n)) return 'expense';
  return 'other';
}
const PROFIT_PREF = n => /Segment/.test(n) ? 4 : /^(OperatingIncomeLoss|SegmentReportingInformationOperatingIncomeLoss)$/.test(n) ? 3
  : /BeforeIncomeTaxes|PreTax|Pretax/.test(n) ? 2 : /Ebitda|EBITDA/.test(n) ? 2 : /GrossProfit/.test(n) ? 1 : 0;

// Short, plain names for the profit measure a company reports ("Income (Loss) from Continuing
// Operations before Income Taxes, Noncontrolling Interest" -> "Pretax income").
export function cleanLabel(l) {
  let t = String(l || '').replace(/\s*\[[^\]]*\]/g, '').replace(/\s*\((Loss|Losses|Deficit)\)/gi, '').replace(/\bLoss\b(?=\s*$)/i, '').trim();
  if (/^(income|earnings)\b.*before\s+income\s+tax/i.test(t) || /^pre-?tax (income|earnings)$/i.test(t)) return 'Pretax income';
  if (/^operating income/i.test(t)) return 'Operating income';
  if (/^gross (profit|margin)/i.test(t)) return 'Gross profit';
  if (/^net income/i.test(t) && !/interest income/i.test(t)) return 'Net income';
  if (/ebitda/i.test(t)) return t.replace(/\bebitda\b/i, 'EBITDA');
  t = t.replace(/,\s*$/, '');
  return t ? t[0].toUpperCase() + t.slice(1).toLowerCase().replace(/\bebit\b/g, 'EBIT') : t;
}
// ---------------------------------------------------------------- building
// files: [{form, date, acc, facts}] (any order). labels: {localName: label}.
// Returns {seg, prod, geo, read, labels} where seg = {main, old[], one} and each block is
// {basis: [member names], ends: {A: [], Q: []}, rows: [...]} (see blockOf).
export function buildSegments(files, labels = {}) {
  const F = normalizeMembers(files.filter(f => f?.facts?.length).sort((a, b) => b.date.localeCompare(a.date)));
  const out = {read: F.map(f => ({form: f.form, date: f.date, acc: f.acc, n: f.facts.length}))};
  const lab = n => labels[n] || null;
  // ---- segments
  // A basis is the set of segments that carry a P&L (revenue, profit or expense lines). Members tagged
  // only for goodwill or a commitment (MLM's East Group, Texas Cement) aren't segments of the basis.
  const PL = new Set(['revenue', 'profit', 'revcomp', 'expense']);
  const segMembers = f => {
    const xs = f.facts.filter(x => x.ax === 'seg' && roleOf(x) === 'seg' && !x.i && (x.cia == null || ciaRole(x.cia) === 'ops') && monetary(x.u));
    // Where the filing marks segment figures with the Operating segments member, only those count
    // (MLM tags goodwill by reporting unit, East Group and West Group, with no such member)
    const ops = xs.filter(x => x.cia && ciaRole(x.cia) === 'ops');
    const base = new Set(ops.map(x => memberKey(x.m))).size >= 2 ? ops : xs;
    const pl = base.filter(x => PL.has(kindOf(x.n, x)));
    return new Set((pl.length ? pl : base).map(x => memberKey(x.m)));
  };
  const withSeg = F.map(f => ({f, set: segMembers(f)})).filter(x => x.set.size);
  // A 10-Q that tags only one segment (some insurers' 10-Qs carry no segment note) doesn't set a basis:
  // it joins the newest basis that has its segment
  // So does a 10-Q that tags fewer segments than the annual report before it (PGR's 10-Qs leave out
  // Personal Lines): it's the same basis, partly tagged.
  const annualBefore = x => withSeg.find(y => y.f.form !== '10-Q' && y.f.date < x.f.date);
  const thin = x => x.f.form === '10-Q' && (x.set.size < 2 || (a => a && a.set.size > x.set.size && [...x.set].every(m => a.set.has(m)))(annualBefore(x)));
  const blocks = [];
  for (const x of withSeg.filter(x => !thin(x))) {
    const b = blocks.find(b => [...x.set].every(m => b.set.has(m)));
    if (b) b.files.push(x.f);
    else if (blocks.length < 4) blocks.push({set: x.set, files: [x.f]});
  }
  for (const x of withSeg.filter(thin)) { const b = blocks.find(b => [...x.set].every(m => b.set.has(m))); if (b) b.files.push(x.f); }
  for (const b of blocks) b.files.sort((a, c) => c.date.localeCompare(a.date));
  const seg = blocks.map((b, i) => blockOf(b.files, 'seg', lab, i ? new Set(blocks.slice(0, i).flatMap(p => p.covered || [])) : null, b));
  out.seg = seg.length ? {main: seg[0], old: seg.slice(1).filter(b => b.rows.length && b.basis.length >= 2 && (b.ends.A.length || b.ends.Q.length))} : null;
  // Companies with one reportable segment: say so, and keep what they tag (ASU 2023-07 expenses)
  const nSeg = F.map(f => f.facts.find(x => x.n === 'NumberOfReportableSegments' && !x.ax)?.v).find(num);
  if (out.seg) out.seg.count = out.seg.main.basis.length;
  if (!out.seg && F.length) {
    // No breakdown tagged: one reportable segment (or none tagged); keep the undimensioned lines the CODM sees
    const one = blockOf(F, 'seg', lab, null, null, true);
    out.seg = {main: one.rows.length ? one : null, old: [], one: nSeg === 1 || nSeg == null, untagged: true};
  } else if (out.seg && nSeg === 1) out.seg.one = true;
  if (out.seg) out.seg.reported = nSeg ?? null;
  // ---- products and regions: newest figure per member and period; groups that tie
  for (const ax of ['prod', 'geo']) {
    const b = blockOf(F, ax, lab);
    if (b.rows.length) { b.groups = groupsOf(b); out[ax] = b; }
  }
  // Profit measure, with its label
  if (out.seg?.main) {
    // Only a measure tagged for at least two segments in the latest years counts as the segment
    // profit measure; one segment's figure alone (PGR tags Personal Lines once) is not a breakdown.
    const P = out.seg.main.rows.filter(r => r.kind === 'profit' && (r.role === 'seg' || r.role === 'other'));
    const A3 = out.seg.main.ends.A.slice(-3), segN = {}, by = {};
    for (const r of P) if (A3.some(e => r.A[e] != null) || Object.keys(r.Q).length >= 2) segN[r.c] = (segN[r.c] || 0) + 1;
    for (const r of P) if (segN[r.c] >= 2 || (out.seg.main.basis.length < 2 && segN[r.c])) by[r.c] = (by[r.c] || 0) + Object.keys(r.A).length * 4 + Object.keys(r.Q).length;
    const best = Object.keys(by).sort((a, b) => by[b] - by[a] || PROFIT_PREF(b) - PROFIT_PREF(a))[0] || null;
    const R = out.seg.main.rows.filter(r => r.kind === 'revenue' && (r.role === 'seg' || r.role === 'other'));
    const byR = {};
    for (const r of R) byR[r.c] = (byR[r.c] || 0) + Object.keys(r.A).length * 4 + Object.keys(r.Q).length;
    out.seg.profit = best ? {c: best, label: cleanLabel(lab(best) || humanize(best))} : null;
    if (!best && P.length) out.seg.profitUntagged = true;
    out.seg.revenue = Object.keys(byR).sort((a, b) => byR[b] - byR[a])[0] || null;
  }
  return out;
}

export const humanize = n => String(n || '').replace(/([a-z])([A-Z])/g, '$1 $2').replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
  .replace(/\bLoss\b/, '(loss)').replace(/^(.)(.*)$/, (m, a, b) => a + b.toLowerCase()).replace(/\bebitda\b/i, 'EBITDA').replace(/\bu s\b/i, 'US');
const COUNTRY = {US: 'United States', CA: 'Canada', GB: 'United Kingdom', JP: 'Japan', DE: 'Germany', CN: 'China', FR: 'France', IN: 'India', MX: 'Mexico',
  AU: 'Australia', BR: 'Brazil', IT: 'Italy', ES: 'Spain', NL: 'Netherlands', CH: 'Switzerland', SE: 'Sweden', IE: 'Ireland', KR: 'South Korea', SG: 'Singapore',
  HK: 'Hong Kong', TW: 'Taiwan', NO: 'Norway', DK: 'Denmark', BE: 'Belgium', PR: 'Puerto Rico', NONUS: 'Outside the US'};
// Standard us-gaap members used for reconciling items, in plain words
const STD = [[/^(us-gaap:)?CorporateNonSegmentMember$/, 'Corporate and other (outside the segments)'], [/^(us-gaap:)?CorporateMember$/, 'Corporate'],
  [/^(us-gaap:)?SegmentReconcilingItemsMember$/, 'Reconciling items'], [/^(us-gaap:)?MaterialReconcilingItemsMember$/, 'Reconciling items'],
  [/^(us-gaap:)?IntersegmentEliminationMember$/, 'Intersegment eliminations'], [/^(us-gaap:)?ConsolidationEliminationsMember$/, 'Eliminations'],
  [/^(us-gaap:)?AllOtherSegmentsMember$/, 'All other'], [/^(us-gaap:)?OperatingSegmentsMember$/, 'Total segments']];
const stdName = m => (STD.find(([re]) => re.test(String(m || ''))) || [])[1];
export const nameOf = (m, lab) => stdName(m) || (m && lab(m)) || (m && COUNTRY[m]) || memberName(m);

// Before anything else: segment members renamed between filings (Magnesia Specialties became
// Specialties) take the newest name when their figures for the same periods match, and members that
// are the sum of other members in the same filing (Building Materials = East + West) are subtotals.
function normalizeMembers(F) {
  const isSeg = x => x.ax === 'seg' && !x.i && monetary(x.u) && (!x.cia || ciaRole(x.cia) === 'ops') && roleOfMember(x.m) === 'seg';
  const vals = {}, inFile = {}, firstSeen = {};
  F.forEach((f, fi) => {
    const by = {};
    for (const x of f.facts) {
      if (!isSeg(x)) continue;
      const mk = memberKey(x.m), cp = x.n + '|' + x.s + '|' + x.e + '|' + (x.cia ? 'o' : '');
      (vals[mk] = vals[mk] || {})[cp] ??= x.v;
      (inFile[mk] = inFile[mk] || new Set()).add(fi);
      if (firstSeen[mk] === undefined) firstSeen[mk] = fi;
      ((by[cp] = by[cp] || {})[mk] ??= x.v);
    }
    f._by = by;
  });
  // Subtotals: a member equal (within 0.1%) to two or more other members in the same filing and period
  const aggHits = {}, aggTests = {};
  for (const f of F) for (const set of Object.values(f._by)) {
    const ms = Object.keys(set); if (ms.length < 3) continue;
    for (const m of ms) {
      const others = ms.filter(o => o !== m);
      aggTests[m] = (aggTests[m] || 0) + 1;
      if (set[m] && tieSubset(others.map(o => set[o]), set[m], 0.001)) aggHits[m] = (aggHits[m] || 0) + 1;
    }
  }
  const agg = new Set(Object.keys(aggHits).filter(m => aggHits[m] >= 2 && aggHits[m] >= aggTests[m] * 0.6));
  // Renames: two members never in the same filing whose shared periods all match
  const alias = {};
  const ms = Object.keys(vals).filter(m => !agg.has(m)).sort((a, b) => firstSeen[a] - firstSeen[b]);
  for (let i = 0; i < ms.length; i++) for (let j = i + 1; j < ms.length; j++) {
    const a = ms[i], b = ms[j]; if (alias[b] || alias[a]) continue;
    if ([...inFile[a]].some(fi => inFile[b].has(fi))) continue;
    const shared = Object.keys(vals[a]).filter(cp => vals[b][cp] !== undefined && vals[a][cp]);
    if (shared.length >= 2 && shared.every(cp => Math.abs(vals[a][cp] - vals[b][cp]) <= Math.abs(vals[a][cp]) * 0.001)) alias[b] = a;
  }
  const rawOf = {};
  for (const f of F) for (const x of f.facts) if (x.ax === 'seg' && !rawOf[memberKey(x.m)]) rawOf[memberKey(x.m)] = x.m;
  return F.map(f => { delete f._by; return {...f, facts: f.facts.map(x => {
    if (x.ax !== 'seg') return x;
    const mk = memberKey(x.m);
    if (agg.has(mk)) return {...x, agg: true};
    if (alias[mk]) return {...x, m: rawOf[alias[mk]] || x.m};
    return x;
  })}; });
}

// One block: rows for every concept tagged on the axis, each taking a period's figure from the newest
// file that has it. skip: periods already in a newer block (an old basis shows only what's older).
function blockOf(files, ax, lab, skip = null, b = null, single = false) {
  const rows = new Map(), ytd = new Map();
  const used = new Set();
  const keyOf = (x, role) => [x.c, x.u, role, x.mk || ''].join('|');
  // Totals are read from the same files, so the block reconciles within itself
  const conceptsOnAxis = new Set();
  for (const f of files) for (const x of f.facts) if (x.ax === ax || (!x.ax && x.cia && ax === 'seg')) conceptsOnAxis.add(x.n);
  for (const f of files) {
    for (const x of f.facts) {
      let role, mk = null, name = null;
      if (single) {
        if (x.ax || x.cia) continue;
        role = 'total';
        if (!SINGLE.test(x.n)) continue;
      } else if (x.ax === ax) {
        const r = roleOf(x), c = ciaRole(x.cia);
        if (r === 'opsTotal' && (!c || c === 'ops')) { role = 'opsTotal'; mk = 'ops'; name = 'Total segments'; }
        else if (c === 'inter') { role = 'inter'; mk = memberKey(x.m); name = nameOf(x.m, lab); }
        else if (c === 'recon' || r === 'recon') { role = 'recon'; mk = memberKey(x.m) + (x.cia ? ':' + memberKey(x.cia) : ''); name = c === 'recon' && r !== 'recon' ? nameOf(x.cia, lab) + ': ' + nameOf(x.m, lab) : nameOf(r === 'recon' ? x.m : x.cia, lab); }
        // A segment tagged both plain and as an operating segment with different figures: the plain one is
        // external revenue, the other includes intersegment (shown as "gross")
        else { role = c === 'ops' ? r + ':ops' : r; mk = memberKey(x.m); name = nameOf(x.m, lab) + (r === 'agg' ? ' (subtotal)' : ''); }
      } else if (!x.ax && x.cia && ax === 'seg') {
        const c = ciaRole(x.cia);
        role = c === 'ops' ? 'opsTotal' : c === 'inter' ? 'interTotal' : 'recon'; mk = memberKey(x.cia); name = c === 'ops' ? 'Total segments' : nameOf(x.cia, lab);
      } else if (!x.ax && !x.cia && conceptsOnAxis.has(x.n)) { role = 'total'; }
      else continue;
      const dur = x.i ? 0 : days(x.s, x.e);
      const per = x.i ? 'I' : dur > 350 && dur < 380 ? 'A' : dur > 80 && dur < 100 ? 'Q' : dur > 260 && dur < 285 ? 'Y9' : null;
      if (!per) continue;
      if (skip && per !== 'Y9' && skip.has(per + ':' + x.e)) continue;
      const k = keyOf({c: x.n, u: x.u, mk}, role);
      let row = rows.get(k);
      if (!row) { row = {c: x.n, u: x.u, role, m: mk, name, kind: kindOf(x.n, x), A: {}, Q: {}, I: {}, start: {}}; rows.set(k, row); }
      if (!row.name && name) row.name = name;
      const bucket = per === 'Y9' ? (ytd.get(k) || ytd.set(k, {}).get(k)) : row[per];
      if (bucket[x.e] === undefined) { bucket[x.e] = x.v; if (per === 'A') row.start[x.e] = x.s; if (per === 'Y9') bucket['s:' + x.e] = x.s; used.add(per + ':' + x.e); }
    }
  }
  // Q4 = full year − 9 months (same start), marked computed
  for (const [k, row] of rows) {
    const y = ytd.get(k); if (!y) continue;
    row.q4 = [];
    for (const [e, v] of Object.entries(row.A)) {
      if (row.Q[e] !== undefined) continue;
      const s = row.start[e];
      const nine = Object.keys(y).find(k2 => !k2.startsWith('s:') && Math.abs(Date.parse(y['s:' + k2]) - Date.parse(s)) < 6 * DAY && days(e, k2) < 0 && Math.abs(Date.parse(e) - Date.parse(k2) - 91 * DAY) < 12 * DAY);
      if (nine && num(y[nine])) { row.Q[e] = v - y[nine]; row.q4.push(e); used.add('Q:' + e); }
    }
    if (!row.q4.length) delete row.q4;
  }
  for (const [k, row] of rows) {
    if (!/:ops$/.test(row.role)) continue;
    const plain = rows.get(k.replace(/\|([a-z]+):ops\|/, '|$1|'));
    const same = plain && ['A', 'Q', 'I'].every(p => Object.keys(row[p]).every(e => plain[p][e] === undefined || Math.abs(plain[p][e] - row[p][e]) <= Math.abs(row[p][e]) * 1e-6));
    if (!plain) row.role = row.role.replace(/:ops$/, '');
    else if (same) { for (const p of ['A', 'Q', 'I']) for (const e of Object.keys(row[p])) if (plain[p][e] === undefined) plain[p][e] = row[p][e]; if (row.q4) plain.q4 = [...new Set([...(plain.q4 || []), ...row.q4])]; rows.delete(k); }
    else {
      // Periods tagged only as an operating segment, with no intersegment for that member or in total (before
      // a merger brought intersegment sales, say): there gross is external, so the plain row takes it
      const [c, u, , m] = k.split('|');
      const zero = (r, p, e) => !r || !num(r[p][e]) || r[p][e] === 0;
      const inter = rows.get([c, u, 'inter', m].join('|'));
      const iTot = [...rows.values()].filter(r => r.c === c && r.u === u && r.role === 'interTotal');
      for (const p of ['A', 'Q', 'I']) for (const e of Object.keys(row[p])) {
        if (!inter && !iTot.length) break;
        if (plain[p][e] !== undefined || !zero(inter, p, e) || !iTot.every(r => zero(r, p, e))) continue;
        plain[p][e] = row[p][e];
        if (row.q4?.includes(e)) plain.q4 = [...new Set([...(plain.q4 || []), e])];
      }
      row.role = 'gross'; row.name = row.name + ', including intersegment';
    }
  }
  // The same eliminations tagged twice, as intersegment and as consolidation eliminations (Janus): when the two
  // agree in most periods they share, they are one line; the intersegment figure wins where they differ
  const same = (a, b) => Math.abs(a - b) <= Math.abs(a) * 1e-6;
  for (const it of [...rows.values()].filter(r => r.role === 'interTotal')) {
    for (const [k, r] of rows) {
      if (r.role !== 'recon' || r.c !== it.c || r.u !== it.u || !/elimination/.test(r.m || '')) continue;
      let both = 0, eq = 0;
      for (const p of ['A', 'Q', 'I']) for (const e of Object.keys(r[p])) if (num(it[p][e]) && num(r[p][e])) { both++; if (same(it[p][e], r[p][e])) eq++; }
      if (both < 2 || eq * 2 <= both) continue;
      for (const p of ['A', 'Q', 'I']) for (const e of Object.keys(r[p])) if (it[p][e] === undefined) {
        it[p][e] = r[p][e];
        if (r.q4?.includes(e)) it.q4 = [...new Set([...(it.q4 || []), e])];
      }
      rows.delete(k);
    }
  }
  const list =[...rows.values()].map(r => { delete r.start; return r; }).filter(r => Object.keys(r.A).length + Object.keys(r.Q).length + Object.keys(r.I).length);
  // Drop concepts that are only a consolidated total (no breakdown in this block)
  const broken = new Set(list.filter(r => r.role !== 'total').map(r => r.c + '|' + r.u));
  const kept = single ? list : list.filter(r => broken.has(r.c + '|' + r.u));
  for (const r of kept) r.label = lab(r.c) || humanize(r.c);
  const PLK = new Set(['revenue', 'profit', 'revcomp', 'expense']);
  const segRows = kept.filter(r => r.role === 'seg' || r.role === 'gross');
  const plRows = segRows.filter(r => PLK.has(r.kind));
  const segs = [...new Set((plRows.length ? plRows : segRows).map(r => r.m))].filter(m => !b?.set || b.set.has(m));
  const names = {};
  for (const r of kept) if (r.m && r.name && r.role === 'seg' && !names[r.m]) names[r.m] = r.name;
  for (const r of segRows) if (r.m && !names[r.m]) names[r.m] = r.name.replace(/, including intersegment$/, '');
  const ends = {A: [...new Set(kept.flatMap(r => Object.keys(r.A)))].sort(), Q: [...new Set(kept.flatMap(r => Object.keys(r.Q)))].sort(), I: [...new Set(kept.flatMap(r => Object.keys(r.I)))].sort()};
  if (b) b.covered = [...ends.A.map(e => 'A:' + e), ...ends.Q.map(e => 'Q:' + e)];
  const from = files.map(f => f.date).sort();
  return {basis: segs.map(m => names[m] || m), keys: segs, ends, rows: kept, filed: {from: from[0], to: from[from.length - 1]}, files: files.map(f => f.acc)};
}
// One-segment companies: the expense lines the CODM sees are tagged undimensioned (ASU 2023-07)
const SINGLE = /^(Revenues|RevenueFromContractWithCustomerExcludingAssessedTax|CostOfRevenue|CostOfGoodsAndServicesSold|SellingGeneralAndAdministrativeExpense|ResearchAndDevelopmentExpense|MarketingAndAdvertisingExpense|LaborAndRelatedExpense|OperatingExpenses|OperatingIncomeLoss|NetIncomeLoss|SegmentExpenditureAdditionToLongLivedAssets|OtherSegmentItems|SegmentReportingOtherItemAmount|DepreciationDepletionAndAmortization)$/;

// ---------------------------------------------------------------- groups that tie
// For a product or region breakdown: per measure (concept), split its members into groups that each
// add up to the consolidated total (within 0.5%), using the newest period with the most members.
export function groupsOf(b) {
  const out = {};
  const byC = {};
  for (const r of b.rows) (byC[r.c + '|' + r.u] = byC[r.c + '|' + r.u] || []).push(r);
  for (const [ck, rs] of Object.entries(byC)) {
    const total = rs.find(r => r.role === 'total');
    const mem = rs.filter(r => r.role === 'seg' || r.role === 'other');
    if (!total || mem.length < 2) { out[ck] = {groups: [], loose: mem.map(r => r.m)}; continue; }
    const per = rs[0].kind === 'assets' || Object.keys(total.I).length ? 'I' : Object.keys(total.A).length ? 'A' : 'Q';
    const ends = Object.keys(total[per]).sort().reverse();
    // the newest period where the most members report
    let best = null, bestN = 0;
    for (const e of ends.slice(0, 6)) { const n = mem.filter(r => num(r[per][e])).length; if (n > bestN) { best = e; bestN = n; } }
    if (!best) { out[ck] = {groups: [], loose: mem.map(r => r.m)}; continue; }
    let pool = mem.filter(r => num(r[per][best]));
    const T = total[per][best];
    const groups = [];
    while (pool.length >= 2 && pool.length <= 18 && groups.length < 3) {
      const g = tieSubset(pool.map(r => r[per][best]), T);
      if (!g) break;
      groups.push(g.map(i => pool[i].m));
      pool = pool.filter((r, i) => !g.includes(i));
    }
    const inG = new Set(groups.flat());
    out[ck] = {groups, loose: mem.filter(r => !inG.has(r.m)).map(r => r.m), at: best, per};
  }
  return out;
}
// The largest subset of xs that sums to T within 0.5%
export function tieSubset(xs, T, tol = 0.005) {
  if (!num(T) || T === 0) return null;
  const n = xs.length; let best = null;
  for (let mask = 1; mask < (1 << n); mask++) {
    let s = 0, c = 0;
    for (let i = 0; i < n; i++) if (mask & (1 << i)) { s += xs[i]; c++; }
    if (c >= 2 && Math.abs(s - T) <= Math.abs(T) * tol && (!best || c > best.c)) best = {mask, c};
  }
  if (!best) return null;
  const out = []; for (let i = 0; i < n; i++) if (best.mask & (1 << i)) out.push(i);
  return out;
}

// ---------------------------------------------------------------- checks
// Does each period's segments + reconciling items add up to the consolidated figure?
// [{c, label, per, end, sum, total, diff}] for the ones that don't (beyond 0.5%), newest first.
export function tieGaps(block) {
  if (!block) return Object.assign([], {tested: 0});
  const out = [];
  let tested = 0;
  const byC = {};
  for (const r of block.rows) (byC[r.c + '|' + r.u] = byC[r.c + '|' + r.u] || []).push(r);
  for (const rs of Object.values(byC)) {
    const total = rs.find(r => r.role === 'total'); if (!total) continue;
    if (!/revenue|profit/.test(rs[0].kind)) continue;
    // A member outside the block's segments (Berkshire's "Insurance, corporate and other", which overlaps its
    // insurance segment) is not a part
    const parts = rs.filter(r => /^(seg|other|recon|interTotal)$/.test(r.role) && !(r.role === 'seg' && block.keys && !block.keys.includes(r.m)));
    const inter = rs.filter(r => r.role === 'inter');
    for (const per of ['A', 'Q']) for (const [e, T] of Object.entries(total[per])) {
      const segs = parts.filter(r => r.role === 'seg' && num(r[per][e]));
      if (segs.length < 2 || !num(T)) continue;
      tested++;
      let s = parts.reduce((a, r) => a + (num(r[per][e]) ? r[per][e] : 0), 0);
      // Intersegment shown per segment but not netted elsewhere: segments include it, take it out
      const it = inter.reduce((a, r) => a + (num(r[per][e]) ? r[per][e] : 0), 0);
      const ok = v => Math.abs(v - T) <= Math.abs(T) * 0.005;
      // eliminations tagged as a total, or per segment, or both: any consistent reading that ties is a tie
      const et = parts.filter(r => r.role === 'interTotal').reduce((a, r) => a + (num(r[per][e]) ? r[per][e] : 0), 0);
      if (ok(s) || (it && ok(s - it)) || (et && ok(s - et)) || (it && et && ok(s - it - et))) continue;
      out.push({c: rs[0].c, label: rs[0].label, per, end: e, sum: s, total: T, diff: s - T});
    }
  }
  out.sort((a, b) => b.end.localeCompare(a.end));
  out.tested = tested;
  return out;
}

// ---------------------------------------------------------------- the page's lines
// Turns a block into statement lines keyed by the page's own periods, so the Segments section and the
// Model can show them like the income statement (years with their quarters, LTM, the views bar).
// P: {annual: [{key, end}], quarters: [{key, end}], ltm: {key, qs} | null, prevOf: {key: key}}
// isLine: {revenue: {key: {v}}, opIncome: ...} from the income statement, for the tie rows.
const near = (obj, end, tol = 10) => { if (!obj) return null; const t = Date.parse(end); for (const e of Object.keys(obj)) if (Math.abs(Date.parse(e) - t) <= tol * DAY) return [e, obj[e]]; return null; };
export function periodValues(row, P) {
  const out = {};
  const inst = !Object.keys(row.A).length && !Object.keys(row.Q).length;
  for (const a of P.annual) { const x = inst ? near(row.I, a.end) : near(row.A, a.end); if (x && num(x[1])) out[a.key] = {v: x[1]}; }
  for (const q of P.quarters) { const x = inst ? near(row.I, q.end) : near(row.Q, q.end); if (x && num(x[1])) out[q.key] = row.q4?.includes(x[0]) ? {v: x[1], c: true} : {v: x[1]}; }
  if (P.ltm) {
    if (inst) { const last = P.ltm.qs.at(-1); if (out[last]) out[P.ltm.key] = {v: out[last].v}; }
    // Ratios and per-unit figures (return on equity, overhead ratio, $ per ton) don't add across quarters
    else if (!(row.u === 'pure' || /\//.test(row.u || ''))) { const vs = P.ltm.qs.map(k => out[k]?.v); if (vs.length === 4 && vs.every(num)) out[P.ltm.key] = {v: vs.reduce((a, b) => a + b, 0), c: true}; }
  }
  return out;
}
const KIND_ORDER = ['revcomp', 'expense', 'profit', 'da', 'capex', 'assets', 'equity', 'other', 'interseg'];
const fmtOf = u => /^[A-Z]{3}$/.test(u || '') ? 'm' : u === 'pure' ? 'pct' : /\/shares$/i.test(u || '') ? 'ps' : 'n1';
const unitName = u => !u || /^[A-Z]{3}$/.test(u) || u === 'pure' ? '' : ' (' + String(u).replace(/^U[Ss][Dd]\//, '$ per ').replace(/_/g, ' ').toLowerCase() + ')';

// readSegments (data.js) saves the segment basis under .seg beside the product and region tables; the
// page reads one flat object: {main, old, one, profit, revenue, ..., prod, geo}. An already flat object
// passes through.
export function flatSegments(s) {
  if (!s) return null;
  return s.seg !== undefined || s.prod || s.geo || s.read ? {...(s.seg || {}), prod: s.prod || null, geo: s.geo || null, read: s.read} : s;
}
// Two reconciling rows with the same name that never report the same period (a company that renamed
// its Corporate member) are one line
function mergeNamed(xs) {
  const out = [];
  for (const x of xs) {
    // ...and two members tagged with the same figures (ALLY's old Corporate and Other, tagged twice) are one line too
    const same = o => { const ks = Object.keys(x.vals).filter(k => k in o.vals); return ks.length && ks.some(k => x.vals[k].v) && ks.every(k => x.vals[k].v === o.vals[k].v); };
    const y = out.find(o => (o.r.name && o.r.name === x.r.name && !Object.keys(x.vals).some(k => k in o.vals)) || same(o));
    if (y) y.vals = {...x.vals, ...y.vals}; else out.push({...x, vals: {...x.vals}});
  }
  return out;
}
// The segment revenue line to show: the one whose consolidated figure matches revenue on the income
// statement (AXP tags both contract revenue and revenue net of interest expense by segment), else the
// most fully tagged one the reader picked. Insurers keep premiums earned.
export function revenueConcept(block, P, isLine, dflt) {
  if (!block?.rows?.length || !isLine || /Premium/.test(dflt || '')) return dflt;
  const cs = [...new Set(block.rows.filter(r => r.kind === 'revenue' && r.role === 'seg').map(r => r.c))];
  const score = c => { const t = isTie(block, c, P, isLine); return t.tested ? t.tested - 2 * t.length : -1; };
  const best = cs.map(c => [c, score(c)]).filter(x => x[1] > 0).sort((a, b) => b[1] - a[1] || (b[0] === dflt) - (a[0] === dflt))[0];
  return best && score(dflt) < best[1] ? best[0] : dflt;
}

export function segmentView(block, P, opt = {}) {
  const lines = {}, specs = {revenue: [], growth: [], profit: [], other: [], kpi: []};
  if (!block?.rows?.length) return {lines, specs};
  let n = 0;
  const id = opt.id || 's';
  const add = (vals, label, f = 'm', cls = '', hm, suffix = '') => { const k = `${id}${n++}${suffix}`; lines[k] = vals; return [label, k, f, cls, hm]; };
  const has = vals => Object.values(vals).some(c => num(c?.v));
  const rc = opt.revenue, pc = opt.profit;
  const R = block.rows;
  const of = (c, roles) => R.filter(r => r.c === c && roles.includes(r.role));
  const keys = [...P.annual.map(a => a.key), ...P.quarters.map(q => q.key), ...(P.ltm ? [P.ltm.key] : [])];
  const sumOf = rows => { const o = {}; for (const k of keys) { const vs = rows.map(v => v[k]?.v).filter(num); if (vs.length === rows.length && vs.length) o[k] = {v: vs.reduce((a, b) => a + b, 0), c: true}; } return o; };
  const ratio = (a, b) => { const o = {}; for (const k of Object.keys(a)) if (num(a[k]?.v) && num(b[k]?.v) && b[k].v > 0) o[k] = {v: a[k].v / b[k].v, c: true}; return o; };
  const yoy = a => { const o = {}; for (const k of Object.keys(a)) { const p = P.prevOf[k]; if (p && num(a[k]?.v) && num(a[p]?.v) && a[p].v > 0) o[k] = {v: a[k].v / a[p].v - 1, c: true}; } return o; };
  const latest = vals => { for (const a of [...P.annual].reverse()) if (num(vals[a.key]?.v)) return vals[a.key].v; return 0; };
  const segRows = c => of(c, ['seg', 'other']).map(r => ({r, vals: periodValues(r, P)})).filter(x => has(x.vals))
    .sort((a, b) => (a.r.role === 'other') - (b.r.role === 'other') || latest(b.vals) - latest(a.vals));
  const order = rc ? segRows(rc).map(x => x.r.m) : [];
  const byOrder = xs => xs.sort((a, b) => { const i = order.indexOf(a.r.m), j = order.indexOf(b.r.m); return (i < 0 ? 99 : i) - (j < 0 ? 99 : j); });
  // Subtotals the company reports (MLM's Building Materials) and segment figures before intersegment
  // eliminations (GFL), shown apart so they never enter a sum
  const extras = c => {
    const out = [];
    const agg = byOrder(of(c, ['agg']).map(r => ({r, vals: periodValues(r, P)})).filter(x => has(x.vals)));
    const gross = byOrder(of(c, ['gross']).map(r => ({r, vals: periodValues(r, P)})).filter(x => has(x.vals)));
    if (agg.length) { out.push(['+Subtotals the company reports']); for (const x of agg) out.push(add(x.vals, x.r.name.replace(/ \(subtotal\)$/, ''), 'm', '', '')); }
    if (gross.length) { out.push(['+Before intersegment eliminations']); for (const x of gross) out.push(add(x.vals, x.r.name, 'm', '', '')); }
    if (out.length) out.push(['+Reconciliation']);
    return out;
  };
  const tail = (c, segs, label, isLine) => {
    const out = [];
    const recon = mergeNamed(R.filter(r => r.c === c && /^(recon|interTotal)$/.test(r.role)).map(r => ({r, vals: periodValues(r, P)})).filter(x => has(x.vals)));
    const ops = of(c, ['opsTotal']).map(r => periodValues(r, P)).find(has);
    const segSum = sumOf(segs.map(x => x.vals));
    out.push(add(ops || segSum, 'Total segments', 'm', 'sub', ''));
    for (const x of recon) out.push(add(x.vals, x.r.name || 'Reconciling items', 'm', '', ''));
    const tot = of(c, ['total']).map(r => periodValues(r, P)).find(has);
    if (recon.length) out.push(add(sumOf([ops || segSum, ...recon.map(x => x.vals)]), 'Segments + reconciling items', 'm', 'sub', ''));
    if (tot) out.push(add(tot, `Consolidated ${label}, as filed`, 'm', 'total', ''));
    if (isLine && has(isLine)) out.push(add(isLine, `${label[0].toUpperCase() + label.slice(1)} on the income statement`, 'm', '', ''));
    return out;
  };
  // Revenue
  if (rc) {
    const segs = segRows(rc);
    for (const x of segs) specs.revenue.push(add(x.vals, x.r.name, 'm', '', ''));
    const inter = byOrder(of(rc, ['inter']).map(r => ({r, vals: periodValues(r, P)})).filter(x => has(x.vals)));
    const inter2 = byOrder(R.filter(r => r.kind === 'interseg' && (r.role === 'seg' || r.role === 'other')).map(r => ({r, vals: periodValues(r, P)})).filter(x => has(x.vals)));
    const ex = extras(rc);
    if (inter.length || inter2.length) { specs.revenue.push(['+Intersegment revenue (included above)']); for (const x of [...inter, ...inter2]) specs.revenue.push(add(x.vals, x.r.name, 'm', '', '')); if (!ex.length) specs.revenue.push(['+Reconciliation']); }
    specs.revenue.push(...ex);
    specs.revenue.push(...tail(rc, segs, 'revenue', opt.isLines?.revenue));
    const tot = sumOf(segs.map(x => x.vals));
    for (const x of segs) specs.growth.push(add(yoy(x.vals), x.r.name, 'pct', '', 'growth', 'YoY'));
    if (segs.length > 1) { specs.growth.push(add(yoy(tot), 'Total segments', 'pct', 'sub', 'growth', 'YoY')); specs.growth.push(['+Share of total segment revenue']); for (const x of segs) specs.growth.push(add(ratio(x.vals, tot), x.r.name, 'pct', '', '')); }
  }
  // Profit, with margins and return on allocated equity
  if (pc) {
    const segs = byOrder(segRows(pc));
    for (const x of segs) specs.profit.push(add(x.vals, x.r.name, 'm', '', ''));
    specs.profit.push(...extras(pc));
    specs.profit.push(...tail(pc, segs, 'profit', pc === 'OperatingIncomeLoss' ? opt.isLines?.opIncome : null));
    if (rc) {
      const rev = Object.fromEntries(segRows(rc).map(x => [x.r.m, x.vals]));
      const ms = segs.filter(x => rev[x.r.m]).map(x => add(ratio(x.vals, rev[x.r.m]), x.r.name, 'pct', '', 'level', 'Margin'));
      if (ms.length) specs.profit.push(['+Margin (segment profit ÷ segment revenue)'], ...ms);
    }
    const eq = R.filter(r => r.kind === 'equity' && (r.role === 'seg' || r.role === 'other'));
    const ni = byOrder(segRows('NetIncomeLoss'));
    if (eq.length && ni.length) {
      const rs = [];
      for (const x of ni) {
        const e = eq.find(r => r.m === x.r.m); if (!e) continue;
        const ev = periodValues(e, P), o = {};
        for (const a of P.annual) { const p = P.prevOf[a.key]; const avg = num(ev[a.key]?.v) ? (num(ev[p]?.v) ? (ev[a.key].v + ev[p].v) / 2 : ev[a.key].v) : null; if (num(x.vals[a.key]?.v) && avg > 0) o[a.key] = {v: x.vals[a.key].v / avg, c: true}; }
        if (has(o)) rs.push(add(o, x.r.name, 'pct', '', 'level', 'Roe'));
      }
      if (rs.length) specs.profit.push([`+Return on allocated ${eq[0].label.toLowerCase()} (net income ÷ average)`], ...rs);
    }
  }
  // Everything else tagged by segment: significant expenses, D&A, capex, assets, other measures
  const concepts = [...new Set(R.filter(r => r.c !== rc && r.c !== pc && r.kind !== 'kpi' && r.kind !== 'interseg' && (r.role === 'seg' || r.role === 'other')).map(r => r.c + '|' + r.u))];
  const cov = ck => R.filter(r => r.c + '|' + r.u === ck).reduce((s, r) => s + Object.keys(r.A).length + Object.keys(r.Q).length + Object.keys(r.I).length, 0);
  const kOf = ck => R.find(r => r.c + '|' + r.u === ck).kind;
  concepts.sort((a, b) => KIND_ORDER.indexOf(kOf(a)) - KIND_ORDER.indexOf(kOf(b)) || cov(b) - cov(a));
  for (const ck of concepts.slice(0, 30)) {
    const [c] = ck.split('|'); const r0 = R.find(r => r.c + '|' + r.u === ck);
    const segs = byOrder(segRows(c).filter(x => x.r.u === r0.u)); if (!segs.length) continue;
    const rows = segs.map(x => add(x.vals, x.r.name, 'm', '', ''));
    const tot = of(c, ['total']).filter(r => r.u === r0.u).map(r => periodValues(r, P)).find(has);
    const recon = mergeNamed(R.filter(r => r.c === c && r.u === r0.u && /^(recon|interTotal|opsTotal)$/.test(r.role)).map(r => ({r, vals: periodValues(r, P)})).filter(x => has(x.vals)));
    specs.other.push(['+' + r0.label + unitName(r0.u)], ...rows, ...recon.map(x => add(x.vals, x.r.name || 'Reconciling items', 'm', '', '')), ...(tot ? [add(tot, 'Consolidated, as filed', 'm', 'total', '')] : []));
  }
  // Operating measures tagged by segment (tons, ratios, counts)
  for (const ck of [...new Set(R.filter(r => r.kind === 'kpi').map(r => r.c + '|' + r.u))].slice(0, 20)) {
    const [c, u] = ck.split('|'); const r0 = R.find(r => r.c === c && r.u === u);
    const segs = byOrder(segRows(c).filter(x => x.r.u === u)); if (!segs.length || (block.basis.length >= 2 && segs.length < 2)) continue;
    specs.kpi.push(['+' + String(r0.label).replace(/^Segment Reporting Information,\s*/i, '').replace(/^./, x => x.toUpperCase()) + unitName(u)], ...segs.map(x => add(x.vals, x.r.name, fmtOf(u), '', '')));
    const tot = of(c, ['total']).filter(r => r.u === u).map(r => periodValues(r, P)).find(has);
    if (tot) specs.kpi.push(add(tot, 'Consolidated', fmtOf(u), 'total', ''));
  }
  return {lines, specs};
}

// Products or regions: each group that adds up to the total, with % of total where the group ties
// in that period, then members that overlap the groups. One spec per measure.
export function breakdownView(block, P, opt = {}) {
  const lines = {}, tables = [];
  if (!block?.rows?.length) return {lines, tables};
  let n = 0; const id = opt.id || 'b';
  const add = (vals, label, f = 'm', cls = '', hm = '', sfx = '') => { const k = `${id}${n++}${sfx}`; lines[k] = vals; return [label, k, f, cls, hm]; };
  const has = vals => Object.values(vals).some(c => num(c?.v));
  const byC = {};
  // Remaining performance obligations are a backlog at a date, not a split of the year's revenue
  for (const r of block.rows) if (!/RemainingPerformanceObligation/.test(r.c)) (byC[r.c + '|' + r.u] = byC[r.c + '|' + r.u] || []).push(r);
  const rank = ck => { const k = byC[ck][0].kind; return k === 'revenue' ? 0 : k === 'assets' ? 1 : 2; };
  for (const ck of Object.keys(byC).sort((a, b) => rank(a) - rank(b)).slice(0, 4)) {
    const rs = byC[ck], g = block.groups?.[ck] || {groups: [], loose: rs.filter(r => r.role === 'seg' || r.role === 'other').map(r => r.m)};
    const vals = Object.fromEntries(rs.filter(r => r.m && (r.role === 'seg' || r.role === 'other')).map(r => [r.m, {r, v: periodValues(r, P)}]));
    const tot = rs.filter(r => r.role === 'total').map(r => periodValues(r, P)).find(has);
    const spec = []; let netted = false;
    const latest = m => { const v = vals[m]?.v || {}; for (const a of [...P.annual].reverse()) if (num(v[a.key]?.v)) return v[a.key].v; return 0; };
    g.groups.forEach((grp, gi) => {
      if (gi) spec.push(['+Another split that adds up to the total']);
      const ms = grp.filter(m => vals[m] && has(vals[m].v)).sort((a, b) => latest(b) - latest(a));
      for (const m of ms) spec.push(add(vals[m].v, vals[m].r.name, 'm'));
      if (tot) spec.push(add(tot, 'Total, as filed', 'm', 'total'));
      if (tot) {
        // % of total only where this group's members add up to the total in that period
        const ok = {};
        for (const k of Object.keys(tot)) { const vs = ms.map(m => vals[m].v[k]?.v); if (vs.every(num) && Math.abs(vs.reduce((a, b) => a + b, 0) - tot[k].v) <= Math.abs(tot[k].v) * 0.005 && vs.every(v => v * tot[k].v >= 0)) ok[k] = true; }
        const sh = ms.map(m => { const o = {}; for (const k of Object.keys(ok)) if (tot[k].v) o[k] = {v: vals[m].v[k].v / tot[k].v, c: true}; return has(o) ? add(o, vals[m].r.name, 'pct') : null; }).filter(Boolean);
        if (sh.length) spec.push(['+% of total'], ...sh);
        // Costs netted inside the total (JPM's card rewards against interchange): a share of a net figure means nothing
        else if (Object.keys(tot).some(k => ms.some(m => num(vals[m].v[k]?.v) && vals[m].v[k].v * tot[k].v < 0))) netted = true;
        const gr = ms.map(m => { const o = {}; for (const k of Object.keys(vals[m].v)) { const p = P.prevOf[k], a = vals[m].v[k]?.v, b = vals[m].v[p]?.v; if (p && num(a) && num(b) && b > 0) o[k] = {v: a / b - 1, c: true}; } return has(o) ? add(o, vals[m].r.name, 'pct', '', 'growth', 'YoY') : null; }).filter(Boolean);
        if (gr.length && rs[0].kind !== 'assets') spec.push(['+Growth, year over year'], ...gr);
      }
    });
    const loose = g.loose.filter(m => vals[m] && has(vals[m].v)).sort((a, b) => latest(b) - latest(a));
    if (loose.length) { spec.push([g.groups.length ? '+Also disclosed (overlaps the split above, so no % of total)' : '+As disclosed (these don\'t add up to the total, so no % of total)'], ...loose.slice(0, 25).map(m => add(vals[m].v, vals[m].r.name, 'm'))); if (!g.groups.length && tot) spec.push(add(tot, 'Total, as filed', 'm', 'total')); }
    if (spec.some(r => r[1])) tables.push({label: (/^totals?$/i.test(String(rs[0].label || '').trim()) ? humanize(rs[0].c) : rs[0].label) + unitName(rs[0].u), kind: rs[0].kind, spec, ...(netted ? {note: 'Some lines are costs netted against the others, so a share of the net total would mean nothing; no % of total.'} : {})});
  }
  return {lines, tables};
}

// ---------------------------------------------------------------- page periods
const SEG_DAY = 86400000;
export const nearEnd = (list, e) => (list || []).some(x => Math.abs(Date.parse(x) - Date.parse(e)) < 10 * SEG_DAY);
export const shortName = n => { const t = String(n || '').replace(/[,.]?\s+(inc|corp|corporation|co|com|company|holdings?|group|plc|ltd|limited|n\.?v|s\.?a|ab|the)\.?$/gi, '').replace(/[,.]?\s+(inc|corp|corporation|co|com|company|holdings?|ltd)\.?$/gi, '').trim();
  const u = (t === t.toUpperCase() ? t.toLowerCase().replace(/\b[a-z]/g, c => c.toUpperCase()) : t).replace(/\s*&$/, '').trim();
  return u.replace(/^Jpmorgan\b/, 'JPMorgan'); };
// Periods of the statements that a block has figures for, as a small model the table() helper can draw
export function segModel(p, block, {all = false} = {}) {
  const e = block.ends;
  const A = p.annual.filter(a => !a.est && (nearEnd(e.A, a.end) || (!e.A.length && nearEnd(e.I, a.end))));
  const Qall = p.quarters.filter(q => !q.est && (nearEnd(e.Q, q.end) || (!e.Q.length && !e.A.length && nearEnd(e.I, q.end))));
  if (!A.length && !Qall.length) return null;
  const shown = all ? A.slice(-11) : A.slice(-5);
  const lastA = A.at(-1), firstFy = shown[0]?.fy ?? -Infinity;
  const Q = Qall.filter(q => q.fy >= firstFy);
  const after = lastA ? Q.filter(q => q.end > lastA.end) : Q;
  const lq = Q.slice(-4);
  const ltm = after.length && lq.length === 4 && Date.parse(lq[3].end) - Date.parse(lq[0].end) < 300 * SEG_DAY
    ? {key: 'LTM', label: 'LTM ' + lq[3].label, end: lq[3].end, qs: lq.map(q => q.key), isLTM: true} : null;
  const prevOf = {};
  A.forEach((a, i) => { if (i) prevOf[a.key] = A[i - 1].key; });
  Q.forEach(q => { const pq = Qall.find(x => x.fy === q.fy - 1 && x.q === q.q); if (pq) prevOf[q.key] = pq.key; });
  // With no year shown (quarters only), the quarters stand as their own columns
  const cols = shown.length ? [...shown, ...(ltm ? [ltm] : [])] : Q.map(q => ({...q, fy: 'q' + q.key}));
  return {P: {annual: A, quarters: Q, ltm, prevOf}, m: {cols, annual: shown.length ? shown : cols, allAnnual: A, estAnnual: [], quarters: shown.length ? Q : [], lines: {}, prevOf}};
}

// The consolidated figure the segments reconcile to, against the income statement line, per year
export function isTie(block, concept, P, isLine) {
  const tot = block?.rows?.find(r => r.c === concept && r.role === 'total');
  const out = []; let tested = 0;
  if (tot && isLine) for (const a of P.annual) {
    const t = periodValues(tot, P)[a.key]?.v, l = isLine[a.key]?.v;
    if (!num(t) || !num(l)) continue;
    tested++;
    if (Math.abs(t - l) > Math.abs(l) * 0.005) out.push({key: a.key, end: a.end, seg: t, is: l});
  }
  out.tested = tested;
  return out;
}
