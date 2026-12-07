// Debt and leverage: each debt tranche with its rate, rolled up to a weighted average rate; the maturity
// ladder; and what sits outside net debt (underfunded pensions, purchase obligations, guarantees, letters
// of credit, unfunded commitments), called out on its own and never added to the headline figures.
// Read from the XBRL instance of the latest 10-K, and of a newer 10-Q where that tags the tranches too.
import {memberName} from './ops.js';

const num = v => typeof v === 'number' && isFinite(v);
const DAY = 86400000;
export const DEBT_AXIS = /^(DebtInstrumentAxis|LongtermDebtTypeAxis|ShortTermDebtTypeAxis|LineOfCreditFacilityAxis|CreditFacilityAxis|DebtInstrumentNameAxis)$/;
const PLAN_AXIS = /^RetirementPlanTypeAxis$/;
const RANGE_AXIS = /^(RangeAxis|StatementScenarioAxis)$/;

// Facts with no dimensions, or one debt or retirement-plan axis (plus a minimum/maximum range).
// Values are numbers or dates. [{n, v, s, e, i, ax, m, rng, u}]
export function parseDebtInstance(xml) {
  if (!xml || !/contextRef=/.test(xml)) return null;
  const ctx = {};
  for (const m of xml.matchAll(/<(?:[\w-]+:)?context\b[^>]*\bid="([^"]+)"[^>]*>([\s\S]*?)<\/(?:[\w-]+:)?context>/g)) {
    const b = m[2];
    if (/typedMember/.test(b)) continue;
    const dims = {};
    for (const d of b.matchAll(/<(?:[\w-]+:)?explicitMember[^>]*dimension="([^"]+)"[^>]*>\s*([^<\s]+)\s*</g)) dims[d[1].split(':').pop()] = d[2].split(':').pop();
    const keys = Object.keys(dims), dx = keys.filter(k => DEBT_AXIS.test(k)), px = keys.filter(k => PLAN_AXIS.test(k)), rg = keys.filter(k => RANGE_AXIS.test(k));
    // a note is often tagged on both the instrument axis and the debt-type axis: the instrument names it
    if (dx.length > 2 || px.length > 1 || (dx.length && px.length) || rg.length > 1 || dx.length + px.length + rg.length !== keys.length) continue;
    const ax = px.length ? px : dx.sort((a, b) => (b === 'DebtInstrumentAxis') - (a === 'DebtInstrumentAxis'));
    const t = tag => (b.match(new RegExp(`<(?:[\\w-]+:)?${tag}>\\s*([^<\\s]+)\\s*<`)) || [])[1] || null;
    const inst = t('instant');
    ctx[m[1]] = {s: inst ? null : t('startDate'), e: (inst || t('endDate') || '').slice(0, 10), i: !!inst,
      ax: ax[0] ? (PLAN_AXIS.test(ax[0]) ? 'plan' : 'debt') : null, m: ax[0] ? dims[ax[0]] : null, axn: ax[0] || null, rng: rg[0] ? dims[rg[0]] : null};
  }
  const units = {};
  for (const m of xml.matchAll(/<(?:[\w-]+:)?unit\b[^>]*\bid="([^"]+)"[^>]*>([\s\S]*?)<\/(?:[\w-]+:)?unit>/g)) {
    const ms = [...m[2].matchAll(/<(?:[\w-]+:)?measure>\s*([^<\s]+)\s*</g)].map(x => x.at(1).split(':').pop());
    units[m[1]] = /divide/.test(m[2]) && ms.length === 2 ? ms[0] + '/' + ms[1] : ms[0] || m[1];
  }
  const facts = [];
  for (const m of xml.matchAll(/<([A-Za-z][\w.-]*):([A-Za-z][\w.-]*)\s([^>]*?\bcontextRef="([^"]+)"[^>]*)>([^<]{0,40})<\/\1:\2>/g)) {
    const c = ctx[m[4]]; if (!c || !c.e) continue;
    const raw = m[5].trim();
    const isNum = /^-?\d+(\.\d+)?([eE][+-]?\d+)?$/.test(raw), isDate = /^\d{4}-\d{2}-\d{2}$/.test(raw);
    if (!isNum && !isDate) continue;
    const u = (m[3].match(/\bunitRef="([^"]+)"/) || [])[1];
    facts.push({n: m[2], v: isNum ? +raw : raw, s: c.s, e: c.e, i: c.i, ax: c.ax, m: c.m, axn: c.axn, rng: c.rng, u: units[u] || u || null});
  }
  return facts;
}

// What each concept means for a tranche
const AMT = ['DebtInstrumentCarryingAmount', 'LongTermDebt', 'DebtLongtermAndShorttermCombinedAmount', 'SeniorNotes', 'SeniorLongTermNotes', 'NotesPayable', 'UnsecuredDebt', 'SecuredDebt',
  'ConvertibleNotesPayable', 'ConvertibleDebt', 'LineOfCredit', 'LongTermLineOfCredit', 'LoansPayable', 'CommercialPaper', 'ShortTermBorrowings', 'OtherLongTermDebt', 'LongTermDebtNoncurrent', 'DebtInstrumentFaceAmount'];
const RATE = ['DebtInstrumentInterestRateStatedPercentage', 'DebtInstrumentInterestRateEffectivePercentage', 'LongtermDebtWeightedAverageInterestRate', 'DebtWeightedAverageInterestRate',
  'LineOfCreditFacilityInterestRateAtPeriodEnd', 'ShortTermDebtWeightedAverageInterestRate', 'DebtInstrumentInterestRateDuringPeriod'];
const MAT = ['DebtInstrumentMaturityDate', 'DebtInstrumentMaturityDateRangeEnd', 'LineOfCreditFacilityExpirationDate', 'LongTermDebtMaturityDate'];
const LADDER = [['LongTermDebtMaturitiesRepaymentsOfPrincipalInNextTwelveMonths', 'Next 12 months'], ['LongTermDebtMaturitiesRepaymentsOfPrincipalInYearTwo', 'Year 2'],
  ['LongTermDebtMaturitiesRepaymentsOfPrincipalInYearThree', 'Year 3'], ['LongTermDebtMaturitiesRepaymentsOfPrincipalInYearFour', 'Year 4'],
  ['LongTermDebtMaturitiesRepaymentsOfPrincipalInYearFive', 'Year 5'], ['LongTermDebtMaturitiesRepaymentsOfPrincipalAfterYearFive', 'After year 5']];
const TOTAL = ['LongTermDebt', 'DebtLongtermAndShorttermCombinedAmount', 'DebtInstrumentCarryingAmount', 'LongTermDebtAndCapitalLeaseObligationsIncludingCurrentMaturities'];
// Outside net debt: called out, never added to the headline
const OUTSIDE = [
  [/^UnrecordedUnconditionalPurchaseObligationBalanceSheetAmount$|^PurchaseObligation$/, 'Purchase obligations (not on the balance sheet)'],
  [/^GuaranteeObligationsMaximumExposure$/, 'Guarantees, maximum exposure'],
  [/^LettersOfCreditOutstandingAmount$/, 'Letters of credit outstanding'],
  [/^VariableInterestEntity\w*Maximum\w*Loss\w*$/, 'Unconsolidated entities, maximum exposure to loss'],
  [/LeaseNotYetCommenced\w*(Amount|Payments)/, 'Leases signed but not yet started'],
  [/UnfundedCommitment/i, 'Unfunded commitments'],
  [/^AssetRetirementObligation$/, 'Asset retirement obligations (on the balance sheet, debt-like)'],
  [/^BusinessCombinationContingentConsiderationLiability$/, 'Contingent consideration from acquisitions'],
];

const near = (e, d, tol = 10) => Math.abs(Date.parse(e) - Date.parse(d)) <= tol * DAY;
const money = u => !u || /^[A-Z]{3}$/.test(u);
const pct = u => /^pure$|percent/i.test(u || '');
// Member names spelled out in words ("FivePointSixTwoFivePercentSeniorNotesDueTwentyThirtySix") read as
// "5.625% senior notes due 2036" when the filing's own label isn't available
const D1 = {Zero: 0, One: 1, Two: 2, Three: 3, Four: 4, Five: 5, Six: 6, Seven: 7, Eight: 8, Nine: 9};
const TEEN = {Ten: 10, Eleven: 11, Twelve: 12, Thirteen: 13, Fourteen: 14, Fifteen: 15, Sixteen: 16, Seventeen: 17, Eighteen: 18, Nineteen: 19};
const TENS = {Twenty: 20, Thirty: 30, Forty: 40, Fourty: 40, Fifty: 50, Sixty: 60, Seventy: 70, Eighty: 80, Ninety: 90};
function wordsToNumbers(w) {
  const out = [];
  for (let i = 0; i < w.length; i++) {
    const t = w[i];
    if (t in D1 && w[i + 1] === 'Point') {                       // 5.625
      let j = i + 2, d = '';
      while (w[j] in D1) d += D1[w[j++]];
      if (d) { out.push(D1[t] + '.' + d); i = j - 1; continue; }
    }
    if (t === 'Twenty' && (w[i + 1] in TENS || w[i + 1] in TEEN)) {   // Twenty Thirty Six -> 2036
      const a = w[i + 1]; let y = 2000 + (TENS[a] ?? TEEN[a]) - (a === 'Twenty' ? 0 : 0), j = i + 2;
      if (a in TENS && w[j] in D1) y += D1[w[j++]];
      if (a === 'Twenty' && !(w[i + 2] in D1)) y = 2020;
      out.push(String(y)); i = j - 1; continue;
    }
    if (t in D1 && w[i + 1] === 'Percent') { out.push(String(D1[t])); continue; }
    if (t in TEEN && w[i + 1] === 'Percent') { out.push(String(TEEN[t])); continue; }
    out.push(t);
  }
  return out.join(' ').replace(/(\d) Percent\b/g, '$1%').replace(/ Percent\b/g, '%');
}
export const trancheName = m => {
  const raw = String(m || '').replace(/Member$/, '');
  const w = raw.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/([A-Za-z])(\d)/g, '$1 $2').replace(/(\d)([A-Za-z])/g, '$1 $2').replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2').split(/\s+/).filter(Boolean);
  const w2 = w.join(' ').replace(/\bPercentage( of)?\b/g, 'Percent').replace(/\bTwo Thousand\b/g, 'Twenty').split(' ');
  const t = /Point|Percent|Twenty|Thirty|Thousand/.test(raw) ? wordsToNumbers(w2) : w.join(' ');
  return t.replace(/\b(Senior|Notes?|Debentures?|Due|Term|Loan|Facility|Credit|Revolving|Secured|Unsecured|Debt|Bonds?|Commercial|Paper|Payable|Other|Line|Of)\b/g,
    (x, _, i) => i === 0 ? x : x.toLowerCase()).replace(/\s+/g, ' ').trim();
};
const keyOf = m => String(m || '').toLowerCase().replace(/member$|[^a-z0-9]/g, '');

// The balance-sheet date the filing reports on: the latest instant with total assets, else the latest instant
export function asOfDate(facts) {
  const a = facts.filter(x => x.i && !x.ax && x.n === 'Assets').map(x => x.e).sort().at(-1);
  return a || facts.filter(x => x.i).map(x => x.e).sort().at(-1) || null;
}

// One filing's debt picture. labels: localName -> label from the filing's label linkbase.
export function buildDebt(facts, labels = {}) {
  if (!facts?.length) return null;
  const at = asOfDate(facts); if (!at) return null;
  const lab = n => labels[n] || null;
  const latest = xs => xs.sort((a, b) => b.e.localeCompare(a.e))[0];
  const instAt = (n, f = x => !x.ax) => latest(facts.filter(x => x.n === n && x.i && f(x) && typeof x.v === 'number' && near(x.e, at)));
  // Tranches: debt-axis members, the same member named on two axes counted once
  const by = {};
  for (const x of facts) if (x.ax === 'debt' && x.m) (by[keyOf(x.m)] = by[keyOf(x.m)] || {m: x.m, xs: []}).xs.push(x);
  const tranches = [], issues = [];
  // Members named only on a debt-type axis (Senior notes, Commercial paper) are totals over the instruments
  // when the filing also names instruments; they're listed by type, and kept out of the roll-up
  const hasInst = facts.some(x => x.ax === 'debt' && x.axn === 'DebtInstrumentAxis');
  const typeOnly = xs => hasInst && !xs.some(x => x.axn === 'DebtInstrumentAxis');
  for (const {m, xs} of Object.values(by)) {
    const pick = (names, ok) => { for (const n of names) { const c = xs.filter(x => x.n === n && ok(x)); if (c.length) return latest(c); } return null; };
    const amt = pick(AMT, x => x.i && typeof x.v === 'number' && money(x.u) && !x.rng && near(x.e, at));
    const rate = pick(RATE, x => typeof x.v === 'number' && pct(x.u) && !x.rng && Date.parse(x.e) <= Date.parse(at) + 10 * DAY && Date.parse(x.e) >= Date.parse(at) - 400 * DAY);
    const lo = pick(RATE, x => typeof x.v === 'number' && pct(x.u) && /Minimum/.test(x.rng || '')), hi = pick(RATE, x => typeof x.v === 'number' && pct(x.u) && /Maximum/.test(x.rng || ''));
    const mat = pick(MAT, x => typeof x.v === 'string');
    const spread = pick(['DebtInstrumentBasisSpreadOnVariableRate1'], x => typeof x.v === 'number' && !x.rng);
    const cap = pick(['LineOfCreditFacilityMaximumBorrowingCapacity'], x => typeof x.v === 'number' && money(x.u) && near(x.e, at, 400));
    const avail = pick(['LineOfCreditFacilityRemainingBorrowingCapacity'], x => typeof x.v === 'number' && money(x.u) && near(x.e, at));
    if (!amt && !cap) {
      // Notes tagged only at issue (face amount and coupon, or a coupon range): listed, never weighted
      const face = latest(xs.filter(x => x.n === 'DebtInstrumentFaceAmount' && typeof x.v === 'number' && money(x.u) && !x.rng));
      const lo2 = lo ?? null, hi2 = hi ?? null;
      if (face && (rate || lo2 || hi2)) issues.push({m, name: lab(m) || trancheName(m), face: face.v, at: face.e, rate: rate?.v ?? null, rateLo: lo2?.v ?? null, rateHi: hi2?.v ?? null, maturity: mat?.v || null});
      continue;
    }
    tranches.push({m, type: typeOnly(xs), name: lab(m) ? lab(m) : trancheName(m), amount: amt?.v ?? null, amountConcept: amt?.n || null, face: amt?.n === 'DebtInstrumentFaceAmount',
      rate: rate?.v ?? null, rateKind: rate ? (/Effective/.test(rate.n) ? 'effective' : /WeightedAverage/.test(rate.n) ? 'weighted average' : /AtPeriodEnd/.test(rate.n) ? 'at period end' : 'stated') : null,
      rateLo: lo?.v ?? null, rateHi: hi?.v ?? null, spread: spread?.v ?? null, maturity: mat?.v || null, capacity: cap?.v ?? null, available: avail?.v ?? null, u: amt?.u || cap?.u || null});
  }
  // A coupon or due year written in the note's own name ("Senior Notes 4.125% Due 2047") fills what isn't tagged
  for (const t of tranches) {
    const nm = String(t.name || '');
    const c = nm.match(/(\d{1,2}(?:\.\d{1,4})?)\s?%/), y = nm.match(/\bdue\s+(?:[A-Za-z]+\s+)?(20\d{2}|19\d{2})\b/i);
    if (!num(t.rate) && !num(t.rateLo) && c && +c[1] > 0 && +c[1] < 25) { t.rate = +c[1] / 100; t.rateKind = 'from the name'; }
    if (!t.maturity && y) t.maturity = y[1];
  }
  tranches.sort((a, b) => (b.amount ?? -1) - (a.amount ?? -1));
  // Total debt the filing tags, for coverage
  let total = null;
  for (const n of TOTAL) { const t = instAt(n); if (t) { total = {v: t.v, n}; break; } }
  if (!total) { const a = instAt('LongTermDebtNoncurrent'), b = instAt('LongTermDebtCurrent'); if (a) total = {v: a.v + (b?.v || 0), n: 'LongTermDebtNoncurrent+LongTermDebtCurrent'}; }
  // Weighted average over the tranches that carry both an amount and a rate; members that hold no rate and
  // overlap the rated ones (a "senior notes" total over each note) are left out of the roll-up
  // A debt-type member that carries its own rate and isn't the sum of the instruments (Capital One's securitized
  // debt beside its senior notes) is a tranche of its own
  const instSum = tranches.filter(t => !t.type && num(t.amount)).reduce((s, t) => s + t.amount, 0);
  for (const t of tranches) if (t.type && num(t.rate) && num(t.amount) && t.amount > 0 && !(instSum > 0 && Math.abs(t.amount - instSum) <= instSum * 0.02)) t.type = false;
  const rated = tranches.filter(t => !t.type && num(t.amount) && t.amount > 0 && num(t.rate));
  const ratedSum = rated.reduce((s, t) => s + t.amount, 0);
  let wavg = ratedSum > 0 ? rated.reduce((s, t) => s + t.amount * t.rate, 0) / ratedSum : null, wavgKind = wavg == null ? null : 'stated';
  // Filings that give each note group only a coupon range (Amazon): an estimate from the range midpoints, labeled so
  let ranged = [], rangedSum = 0;
  if (wavg == null) {
    ranged = tranches.filter(t => !t.type && num(t.amount) && t.amount > 0 && num(t.rateLo) && num(t.rateHi));
    rangedSum = ranged.reduce((s, t) => s + t.amount, 0);
    if (rangedSum > 0) { wavg = ranged.reduce((s, t) => s + t.amount * (t.rateLo + t.rateHi) / 2, 0) / rangedSum; wavgKind = 'range midpoint'; }
  }
  const coveredSum = wavgKind === 'range midpoint' ? rangedSum : ratedSum;
  const overlap = total && coveredSum > total.v * 1.02;
  const own = instAt('LongtermDebtWeightedAverageInterestRate') || instAt('DebtWeightedAverageInterestRate')
    || latest(facts.filter(x => !x.ax && /^(LongtermDebt|LongTermDebt|Debt)WeightedAverageInterestRate$/.test(x.n) && typeof x.v === 'number' && near(x.e, at, 400)));
  // Maturities by year (10-K)
  const ladder = LADDER.map(([n, label]) => { const f = instAt(n); return f ? {label, v: f.v} : null; }).filter(Boolean);
  // Pensions and other post-retirement plans: funded status (negative = underfunded)
  const plans = [];
  const planVal = (n, f) => instAt(n, f)?.v;
  const planOf = (label, f) => {
    const obl = planVal('DefinedBenefitPlanBenefitObligation', f), as = planVal('DefinedBenefitPlanFairValueOfPlanAssets', f);
    let fs = planVal('DefinedBenefitPlanFundedStatusOfPlan', f);
    if (!num(fs) && num(obl) && num(as)) fs = as - obl;
    return num(fs) || num(obl) ? {label, obligation: obl ?? null, assets: as ?? null, funded: fs ?? null} : null;
  };
  const planMembers = [...new Set(facts.filter(x => x.ax === 'plan' && /^DefinedBenefitPlan/.test(x.n)).map(x => x.m))];
  for (const pm of planMembers) {
    const p = planOf(/OtherPostretirement/i.test(pm) ? 'Other post-retirement benefits' : /Pension/i.test(pm) ? 'Pension plans' : trancheName(pm), x => x.ax === 'plan' && x.m === pm && !x.rng);
    if (p) plans.push(p);
  }
  if (!plans.length) { const p = planOf('Defined benefit plans', x => !x.ax); if (p) plans.push(p); }
  // Other items outside net debt
  const outside = [];
  for (const [re, label] of OUTSIDE) {
    const c = facts.filter(x => !x.ax && !x.rng && re.test(x.n) && typeof x.v === 'number' && money(x.u) && x.i && near(x.e, at, 100));
    const f = latest(c); if (f && f.v) outside.push({label, v: f.v, n: f.n});
  }
  issues.sort((a, b) => b.at.localeCompare(a.at));
  return {at, tranches, issues: issues.slice(0, 12), total, wavg, wavgKind, ratedSum: coveredSum, rated: wavgKind === 'range midpoint' ? ranged.length : rated.length, overlap, own: own ? {v: own.v, n: own.n} : null, ladder, plans, outside,
    currency: tranches.find(t => t.u)?.u || null};
}

// The latest 10-K, and the newest 10-Q after it if that tags at least as many rated tranches
export function pickDebtFilings(all) {
  const s = [...all].sort((a, b) => b.date.localeCompare(a.date));
  const k = s.find(f => /^(10-K|10-KT|20-F|40-F)$/.test(f.form)), q = s.find(f => f.form === '10-Q');
  return [k, q && k && q.date > k.date ? q : null].filter(Boolean);
}
// Merge: the 10-Q's tranches win when it rates at least as many; pensions, the ladder and items outside
// net debt come from the 10-K, which is where they're disclosed in full.
export function mergeDebt(k, q) {
  if (!q) return k; if (!k) return q;
  const useQ = q.rated >= Math.max(2, k.rated) && !(q.wavgKind === 'range midpoint' && k.wavgKind === 'stated');
  const base = useQ ? {...q} : {...k};
  base.ladder = k.ladder; base.plans = k.plans.length ? k.plans : q.plans; base.outside = k.outside.length ? k.outside : q.outside;
  base.annualAt = k.at; base.from = useQ ? '10-Q' : '10-K';
  return base;
}
