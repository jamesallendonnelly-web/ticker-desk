// Capital allocation: where each year's normalized earnings went. Pure functions (tested in node).
//
// Earnings, the 100% line: normalized net income to common.
// - Reported net income less one-off items, after tax. One-offs are read from the company's own statements:
//   the non-cash items it adds back in its cash flow statement (impairments, gains and losses on sales,
//   divestitures and debt extinguishment, fair-value marks, discontinued operations) and the cash charges it
//   shows on the face of the income statement (restructuring, deal and integration costs, litigation), plus
//   any line your model names as a one-off. Tax is the company's own effective rate over the years shown;
//   goodwill impairments and discontinued operations (already after tax) carry none.
// - Banks, insurers and BDCs: the same, but gains and losses on investments, loans and securities are their
//   business, so only deal, litigation, goodwill, debt extinguishment and discontinued items come out. For a BDC,
//   realized and unrealized gains and losses come out as well, leaving net investment income.
// - Years older than the statements as reported cover stay at reported net income and are marked.
//
// Uses, each as a share of normalized earnings:
// - Organic reinvestment, net: capex − D&A + investment in working capital and other operating items.
//   The last is the cash flow statement's own reconciliation left after net income, D&A, stock pay and the
//   non-cash one-offs: cfo − net income − D&A − stock pay − non-cash one-offs, with the sign turned so a build
//   is a use. So earnings − organic reinvestment ties to cash from operations − capex, apart from stock pay
//   (a real cost, kept in earnings) and the one-offs. It can be negative (D&A above capex, working capital
//   released): capital the business handed back, drawn below zero. Checked against the change in invested
//   capital less acquisitions (a memo row).
// - Acquisitions: businesses bought (net of cash acquired) and, for REITs, property bought
// - Debt paydown: long-term debt repaid − debt issued + net short-term repayments, when that is positive
//   (filers that tag none of these: the fall in total debt on the balance sheet)
// - Dividends, buybacks: as paid
// - Kept or other: earnings left after the uses above (cash build, investments, the cash cost of one-offs)
// When the uses are more than earnings, the gap was funded by new debt, new stock or cash on hand.

const num = v => typeof v === 'number' && isFinite(v);
export const USES = [
  ['organic', 'Organic reinvestment, net'], ['inorganic', 'Acquisitions'], ['debt', 'Debt paydown'],
  ['dividends', 'Dividends'], ['buybacks', 'Buybacks'], ['kept', 'Kept or other'],
];
export const FIN_USES = [['inorganic', 'Acquisitions'], ['dividends', 'Dividends'], ['buybacks', 'Buybacks'], ['kept', 'Kept to grow capital']];

// ---------- one-off items from the statements as reported ----------
// Non-cash one-offs, as added back in the cash flow statement's operating section
const CF_ONE_OFF = /impair|write[- ]?(off|down)|restructur|extinguish|discontinued|divest|bargain purchase|litigation|legal settlement|lease abandon|held[- ]for[- ]sale|unrealized|mark[- ]to[- ]market|revaluation|fair value|equity (securities|investments)|(gain|loss)[^,;]*\b(sales?|disposals?|dispositions?)\b|\b(sales?|disposals?) of (a )?(business|businesses|assets|real estate|propert)|\blarge dispositions?\b/i;
const CF_NOT = /receivable|\bloans?\b|bad debt|credit loss|doubtful|inventor|issuance costs|financing costs|debt (issuance|discount)|foreign|currency|exchange rate|securitiz|noncontrolling|non-controlling|deferred (income )?tax|client incentive|payable|accrued|proceeds|^amortization(?! and write)/i;
// For financials only these, since investment and loan gains are their business
const FIN_ONE_OFF = /goodwill[^,;]*impair|impairment of (goodwill|intangible)|extinguish|discontinued|bargain purchase|litigation|legal settlement|merger[- ](related|costs)|acquisition[- ]related|integration (costs|expenses)|divestiture|sale of (the )?business|share exchange/i;
// BDCs: net investment income is the earnings; realized and unrealized gains and losses come out too
const BDC_ONE_OFF = /realized|unrealized|appreciation|net change in (the )?fair value/i;
// Cash one-off charges on the face of the income statement
const IS_ONE_OFF = /restructur|severance|acquisition[- ](related|and integration|, divestiture)|integration (costs|expenses)|transaction(-related)? (costs|expenses)|merger[- ](related|costs)|litigation|legal settlement|store clos|separation costs|spin[- ]?off costs/i;
const IS_NOT = /per share|attributable to non|noncontrolling|non-controlling|payable|accrued|reserve/i;
const noTax = l => /discontinued|goodwill/i.test(l);

// The operating rows of the cash flow statement: from the top up to cash from operations
function cfOperating(cf) {
  const out = [];
  for (const r of cf?.rows || []) {
    if (/(NetCashProvidedByUsedInOperatingActivities|CashFlowsFromUsedInOperatingActivities)(ContinuingOperations)?$/.test(r.concept || '') && !r.abstract) break;
    out.push(r);
  }
  return out;
}

// One-off items by period key: [{label, pre (effect on pre-tax income, a charge negative), nc (the cash flow
// statement's add-back for it, the non-cash part), tax}], and the
// periods the statements cover. extra: your model's one-off label patterns (strings).
export function oneOffItems(asRep, {financial = false, bdc = false, extra = []} = {}) {
  const cf = asRep?.cf, is = asRep?.is, by = {}, covered = new Set(), da = {}, capex = {};
  if (!cf?.rows) return null;
  // Capex as the company shows it: the line's own figure, else the sum of its members (Rayonier tags it only
  // by continuing and discontinued operations, so the standard line misses it)
  const CAPEX = /:(PaymentsToAcquire(Other)?PropertyPlantAndEquipment|PaymentsForCapitalImprovements|PaymentsToAcquireProductiveAssets)$/;
  const byConcept = {};
  for (const r of cf.rows) if (!r.abstract && CAPEX.test(r.concept || '')) (byConcept[r.concept] ||= []).push(r);
  for (const rows of Object.values(byConcept)) {
    const ks = new Set(rows.flatMap(r => Object.keys(cf.vals[r.key] || {})));
    for (const k of ks) {
      const own = rows.filter(r => !r.member).map(r => cf.vals[r.key]?.[k]).find(num);
      const mem = rows.filter(r => r.member).map(r => cf.vals[r.key]?.[k]).filter(num);
      const v = num(own) ? own : mem.length ? mem.reduce((a, b) => a + b, 0) : null;
      if (num(v)) capex[k] = (capex[k] || 0) + Math.abs(v);
    }
  }
  const xs = (extra || []).map(x => { try { return new RegExp(x, 'i'); } catch { return null; } }).filter(Boolean);
  const plain = r => r && !r.abstract && !r.member && !r.total && (r.kind || 'm') === 'm';
  const add = (k, it) => {
    const list = (by[k] ||= []);
    // The same figure under a retagged or repeated line counts once
    if (list.some(x => x.label.toLowerCase() === it.label.toLowerCase() && Math.abs(x.pre - it.pre) <= 0.005 * Math.max(Math.abs(x.pre), Math.abs(it.pre)))) return;
    list.push(it);
  };
  const ops = cfOperating(cf);
  // Periods covered: those the cash flow statement's net income rows have (a retag can split them)
  const isNi = r => !r.abstract && !r.member && /ProfitLoss|NetIncomeLoss|IncomeLossFromContinuingOperations$/.test(r.concept || '');
  const niRows = ops.filter(isNi);
  if (!niRows.length) return null;
  for (const r of niRows) for (const [k, v] of Object.entries(cf.vals[r.key] || {})) if (num(v)) covered.add(k);
  // A statement that starts from income from continuing operations and builds up to net income: the rows in
  // between are discontinued operations as they went into net income, not add-backs
  const first = ops.indexOf(niRows[0]), last = ops.indexOf(niRows.at(-1));
  const contFirst = /IncomeLossFromContinuingOperations$/.test(niRows[0].concept || '');
  const cfConcepts = new Set(), cfVals = {};
  ops.forEach((r, i) => {
    if (!plain(r) && !(contFirst && i > first && i < last && !r.abstract && !r.member)) return;
    if (isNi(r)) return;
    const l = r.label || '';
    if (i < last) {
      if (contFirst && i > first && /discontinued/i.test(l) && !/noncontrolling|non-controlling/i.test(l))
        for (const [k, v] of Object.entries(cf.vals[r.key] || {})) if (num(v) && v !== 0) add(k, {label: l, pre: v, nc: 0, tax: false});
      return;
    }
    // D&A as the company shows it, for filers whose D&A tag the standard lines don't read
    if (/^depreciation(,| and)?( depletion)?( and)? amorti[sz]ation( expense)?$|^depreciation and amorti[sz]ation/i.test(l) && !/debt|financing|right[- ]of[- ]use/i.test(l))
      for (const [k, v] of Object.entries(cf.vals[r.key] || {})) if (num(v) && da[k] == null) da[k] = v;
    if (/IncreaseDecrease/.test(r.concept || '') && !/Deferred/.test(r.concept)) return;   // working capital lines
    // Discontinued operations already taken out above, where the statement starts from continuing operations
    if (contFirst && /discontinued/i.test(l)) return;
    const hit = financial ? FIN_ONE_OFF.test(l) || (bdc && BDC_ONE_OFF.test(l) && !/incentive fee|payable|receivable/i.test(l)) || xs.some(re => re.test(l)) : (CF_ONE_OFF.test(l) || xs.some(re => re.test(l))) && !CF_NOT.test(l);
    if (!hit) return;
    cfConcepts.add(r.concept);
    for (const [k, v] of Object.entries(cf.vals[r.key] || {})) {
      if (!num(v) || v === 0) continue;
      // An add-back of v means net income was v lower than cash
      add(k, {label: l, pre: -v, nc: v, tax: !noTax(l)});
      (cfVals[k] ||= []).push(Math.abs(v));
    }
  });
  const key = l => l.toLowerCase().replace(/[^a-z]+/g, ' ').trim();
  for (const r of is?.rows || []) {
    if (!plain(r) || cfConcepts.has(r.concept)) continue;
    const l = r.label || '';
    if (!(IS_ONE_OFF.test(l) || xs.some(re => re.test(l))) || IS_NOT.test(l)) continue;
    if (financial && !FIN_ONE_OFF.test(l) && !xs.some(re => re.test(l))) continue;
    if (/gain/i.test(l) && /loss/i.test(l)) continue;                 // sign can't be read from the label
    const gain = /^\(?gains?\)?\b/i.test(l);
    for (const [k, v] of Object.entries(is.vals[r.key] || {})) {
      if (!num(v) || v === 0) continue;
      // Already counted from the cash flow statement under another tag
      if ((cfVals[k] || []).some(x => Math.abs(x - Math.abs(v)) <= 0.005 * Math.abs(v))) continue;
      const pre = gain ? Math.abs(v) : -Math.abs(v);
      // The same line in the cash flow statement is only its non-cash part: the income statement has the whole charge
      const twin = (by[k] || []).find(x => x.nc && key(x.label) === key(l));
      if (twin) { twin.pre = pre; continue; }
      add(k, {label: l, pre, nc: 0, tax: !noTax(l)});
    }
  }
  // A pass-through (REIT, partnership) shows no income tax line
  const taxLine = (is?.rows || []).some(r => /income tax|tax (expense|provision|benefit)|taxes on income/i.test(r.label || ''));
  return {by, covered, da, capex, taxLine};
}

// ---------- one period ----------
// get(name) -> value or null. Names: netIncome, netIncomeTotal, oneOffAfterTax (effect on net income, a charge
// negative), oneOffNonCash (the cash flow statement's add-backs for non-cash one-offs), cfo, da, sbc, capex,
// reDevelop, acquisitions, reAcquisitions, debtIssued, debtRepaid, stDebtNet, debtChange, dividends, buybacks,
// stockIssued, optionsExercised, icChange.
export function allocation(get, {financial = false} = {}) {
  const v = n => { const x = get(n); return num(x) ? x : null; };
  const pos = x => num(x) ? Math.abs(x) : 0;
  const reported = v('netIncome');
  if (reported == null) return null;
  const oneOff = v('oneOffAfterTax') || 0;
  const earnings = reported - oneOff;
  let organic = 0, capex = null, da = null, wcOther = null;
  // Without cash from operations there's no reinvestment to measure (a half-year filer's LTM, say)
  if (!financial && v('cfo') == null) return null;
  if (!financial) {
    capex = pos(v('capex')) + pos(v('reDevelop'));
    da = v('da');
    const cfo = v('cfo'), ni = v('netIncomeTotal') ?? reported;
    // Cash from operations not explained by net income, D&A, stock pay and the non-cash one-offs: working
    // capital and other operating items. A build (cash out) is a use, so the sign turns.
    if (cfo != null) wcOther = -(cfo - ni - (da || 0) - (v('sbc') || 0) - (v('oneOffNonCash') || 0));
    organic = capex - (da || 0) + (wcOther || 0);
  }
  const inorganic = pos(v('acquisitions')) + (financial ? 0 : pos(v('reAcquisitions')));
  // Net borrowing this period: + means more debt, − means paid down
  // From the cash flow statement where the company tags it; otherwise the change in the debt balance
  const issued = v('debtIssued'), repaid = v('debtRepaid'), st = v('stDebtNet'), dBal = v('debtChange');
  const tagged = [issued, repaid, st].some(num), hasDebt = tagged || dBal != null;
  const netBorrow = tagged ? (issued || 0) - Math.abs(repaid || 0) + (st || 0) : dBal != null ? dBal : 0;
  const debt = financial ? 0 : Math.max(0, -netBorrow);
  const dividends = pos(v('dividends')), buybacks = pos(v('buybacks'));
  const uses = {organic, inorganic, debt, dividends, buybacks};
  const spent = Object.values(uses).reduce((a, b) => a + b, 0);
  const kept = Math.max(0, earnings - spent);
  // Beyond earnings: new debt first, then stock sold, then cash on hand or other
  const over = earnings > 0 ? Math.max(0, spent - earnings) : null;
  const stock = pos(v('stockIssued')) + pos(v('optionsExercised'));
  let funded = null;
  if (over > 0) {
    const fromDebt = financial ? 0 : Math.min(over, Math.max(0, netBorrow)), fromStock = Math.min(over - fromDebt, stock);
    funded = {debt: fromDebt, stock: fromStock, other: over - fromDebt - fromStock};
  }
  const pct = {};
  if (earnings > 0) { for (const [k] of USES) pct[k] = (k === 'kept' ? kept : uses[k] ?? 0) / earnings; }
  // Bar extent: everything above zero, and organic reinvestment below zero when it is negative
  const up = Object.values(uses).reduce((s, x) => s + Math.max(0, x), 0) + kept;
  const ic = v('icChange');
  return {earnings, reported, oneOff, capex, da, wcOther, ...uses, kept, spent, over, funded, netBorrow: hasDebt ? netBorrow : null, debtFromBalance: !tagged && dBal != null,
    icLessDeals: ic != null && !financial ? ic - inorganic : null,
    pct: earnings > 0 ? pct : null, total: earnings > 0 ? up / earnings : null, below: earnings > 0 ? Math.min(0, organic) / earnings : null,
    missing: financial ? [] : ['capex', 'da', 'cfo', 'dividends', 'buybacks'].filter(n => v(n) == null)};
}

// Columns for the page: the model's shown years (last 10), the LTM, and an all-years total of the
// shown fiscal years (the LTM overlaps the last year, so it stays out of the total).
// opts.asRep: the statements as reported (for one-offs); opts.oneOffs: your model's one-off label patterns.
export function capitalAllocation(m, {financial = false, bdc = false, maxYears = 10, asRep = null, oneOffs = []} = {}) {
  if (!m) return null;
  const L0 = (name, k) => m.lines[name]?.[k]?.v;
  const qAt = end => (m.quarters || []).find(q => q.end === end)?.key;
  const prevBal = k => k === 'LTM' ? (m.ltmPrev ? qAt(m.ltmPrev.end) : null) : m.prevOf?.[k];
  const chg = (line, k) => { const a = L0(line, k), pk = prevBal(k), b = pk ? L0(line, pk) : null; return num(a) && num(b) ? a - b : null; };
  const years = m.annual.filter(a => !a.est).slice(-maxYears);
  // Tax on one-offs: the company's own effective rate over these years (0 to 35%), else 25%
  const sum = (n, ks) => ks.reduce((s, k) => s + (num(L0(n, k)) ? L0(n, k) : 0), 0);
  const ptx = sum('pretax', years.map(y => y.key)), tx = sum('tax', years.map(y => y.key));
  const oo = oneOffItems(asRep, {financial, bdc, extra: oneOffs});
  // (a net benefit, from a valuation allowance released say, says nothing about the rate on a one-off: 25%)
  // A BDC pays out its income as a regulated investment company, so it pays no corporate tax
  const taxRate = bdc ? 0 : ptx > 0 && years.some(y => num(L0('tax', y.key))) ? (tx < 0 ? 0.25 : Math.min(0.35, tx / ptx)) : oo && !oo.taxLine ? 0 : 0.25;
  const itemsAt = k => {
    if (!oo) return null;
    if (k === 'LTM') { const qs = m.ltm?.qs || []; if (!qs.length || !qs.every(q => oo.covered.has(q))) return null; return qs.flatMap(q => oo.by[q] || []); }
    return oo.covered.has(k) ? (oo.by[k] || []) : null;
  };
  const L = (name, k) => {
    if (name === 'debtChange') return chg('debt', k);
    if (name === 'icChange') return chg('investedCap', k);
    if (name === 'oneOffAfterTax' || name === 'oneOffNonCash') {
      const its = itemsAt(k); if (!its) return null;
      return name === 'oneOffAfterTax' ? its.reduce((s, x) => s + x.pre * (x.tax ? 1 - taxRate : 1), 0)
        : its.reduce((s, x) => s + (x.nc || 0), 0);
    }
    if (name === 'netIncomeTotal') return L0('netIncomeTotal', k) ?? L0('netIncome', k);
    // Capex: the company's own capex rows where they show more than the standard line read
    if (name === 'capex' && oo) {
      const rep = k === 'LTM' ? (() => { const vs = (m.ltm?.qs || []).map(q => oo.capex[q]); return vs.length && vs.every(num) ? vs.reduce((a, b) => a + b, 0) : null; })() : oo.capex[k];
      const ppe = L0('capexPPE', k), sw = L0('capexSoftware', k);
      if (num(rep) && rep > (num(ppe) ? Math.abs(ppe) : 0) * 1.001) return rep + (num(sw) ? Math.abs(sw) : 0);
      return L0(name, k);
    }
    if (name === 'da' && !num(L0('da', k)) && oo) {
      if (k === 'LTM') { const vs = (m.ltm?.qs || []).map(q => oo.da[q]); return vs.length && vs.every(num) ? vs.reduce((a, b) => a + b, 0) : null; }
      return num(oo.da[k]) ? oo.da[k] : null;
    }
    return L0(name, k);
  };
  const cols = [...years, ...(m.ltm ? [m.ltm] : [])].map(c => {
    const a = allocation(n => L(n, c.key), {financial}); if (!a) return null;
    const its = itemsAt(c.key);
    return {key: c.key, label: c.label, isLTM: !!c.isLTM, a: {...a, checked: !!its, items: its || []}};
  }).filter(Boolean);
  const yrs = cols.filter(c => !c.isLTM);
  if (yrs.length < 2) return null;
  const sumOf = n => yrs.some(c => num(L(n, c.key))) ? yrs.reduce((s, c) => s + (num(L(n, c.key)) ? L(n, c.key) : 0), 0) : null;
  // Net borrowing over the window is the sum of each year's, however each year was measured
  const DEBT = new Set(['debtIssued', 'debtRepaid', 'stDebtNet']);
  const nb = yrs.filter(c => c.a.netBorrow != null);
  const tot = allocation(n => DEBT.has(n) ? null : n === 'debtChange' ? (nb.length ? nb.reduce((s, c) => s + c.a.netBorrow, 0) : null)
    : n === 'icChange' ? (yrs.every(c => num(L('icChange', c.key))) ? sumOf(n) : null) : sumOf(n), {financial});
  if (tot) {
    tot.debtFromBalance = yrs.some(c => c.a.debtFromBalance);
    tot.checked = yrs.every(c => c.a.checked); tot.items = yrs.flatMap(c => c.a.items);
    cols.push({key: 'ALL', label: `${yrs.length} yr`, isTotal: true, a: tot, from: yrs[0].label, to: yrs.at(-1).label});
  }
  return {financial, cols, uses: financial ? FIN_USES : USES, taxRate, unchecked: yrs.filter(c => !c.a.checked).map(c => c.label)};
}
