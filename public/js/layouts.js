// Layouts by company type. Every company gets the standard page; banks, insurers, REITs and commodity
// producers also get the lines and valuation their industry is judged on. Pure functions: they add
// computed lines to a built model (marked computed) and return the sections to show.

const num = v => typeof v === 'number' && isFinite(v);
const C = v => num(v) ? {v, c: true} : null;

const BANK_SIC = new Set([6021, 6022, 6029, 6035, 6036]);
const INS_SIC = new Set([6311, 6321, 6324, 6331, 6351, 6361, 6399]);
const LIFE_SIC = new Set([6311, 6321]);
const OIL_SIC = new Set([1311, 1381, 1382, 1389]);
const REFINE_SIC = new Set([2911]);
const MINE_SIC = new Set([1000, 1040, 1090, 1220, 1221, 1400, 3330, 3331, 3334, 3339]);
const STEEL_SIC = new Set([3310, 3312, 3313, 3315, 3316, 3317]);

// What kind of company this is, from its SEC industry code, checked against the lines it reports.
export function companyType(sic, data = {}) {
  sic = +sic;
  const has = n => data[n] && Object.keys(data[n]).length > 0;
  if (sic === 6798) return 'reit';
  if (BANK_SIC.has(sic) || (sic >= 6000 && sic < 6300 && has('nii') && has('deposits') && has('loans'))) return 'bank';
  if (INS_SIC.has(sic) || (sic >= 6300 && sic < 6400 && has('premiumsEarned'))) return LIFE_SIC.has(sic) ? 'life' : 'insurer';
  // oil and gas revenue in one of the last three fiscal years, not only long ago (Natural Resource Partners, a coal
  // royalty owner, sold its oil and gas business after 2015)
  const fys = Object.values(data).flatMap(r => Object.keys(r || {})).filter(k => /^FY\d{4}$/.test(k)).map(k => +k.slice(2));
  const lastFy = fys.length ? Math.max(...fys) : 0;
  const ogNow = Object.keys(data.ogRevenue || {}).some(k => /^FY\d{4}$/.test(k) && +k.slice(2) >= lastFy - 2);
  if (OIL_SIC.has(sic) || (ogNow && !REFINE_SIC.has(sic))) return 'oilgas';
  if (REFINE_SIC.has(sic)) return 'refiner';
  if (MINE_SIC.has(sic)) return 'mining';
  if (STEEL_SIC.has(sic)) return 'steel';
  // Restaurants (eating and drinking places) and store-based retailers; online and catalog sellers (5960s) stay standard
  if (sic >= 5810 && sic <= 5813) return 'restaurant';
  if (sic >= 5200 && sic <= 5999 && !(sic >= 5960 && sic <= 5969)) return 'retail';
  return 'standard';
}
export const TYPE_NAME = {bank: 'Bank', insurer: 'Property and casualty insurer', life: 'Life and health insurer', reit: 'REIT',
  oilgas: 'Oil and gas producer', refiner: 'Refiner', mining: 'Miner', steel: 'Steel producer', retail: 'Retailer', restaurant: 'Restaurant', standard: 'Standard'};
export const isCommodity = t => ['oilgas', 'refiner', 'mining', 'steel'].includes(t);

// Add the type's lines to m.lines. Returns the sections to show: [{id, title, rows: [[line, label, fmt, opts]], note}].
export function applyLayout(type, m, ctx = {}) {
  const per = [...(m.allAnnual || m.annual), ...(m.estAnnual || []), ...(m.quarters || []), ...(m.ltm ? [m.ltm] : []), ...(m.ltmPrev ? [m.ltmPrev] : [])];
  const isQ = k => /^Q\d-/.test(k);
  const L = (n, k) => m.lines[n]?.[k]?.v ?? null;
  const def = (name, fn) => { const out = {}; for (const p of per) { const c = fn(p.key, p); if (c && num(c.v)) out[p.key] = p.est && !c.e ? {...c, e: true} : c; } m.lines[name] = out; };
  const qAt = end => (m.quarters || []).find(q => q.end === end)?.key || null;
  const prevBal = k => k === 'LTM' ? (m.ltmPrev ? qAt(m.ltmPrev.end) : null) : k === 'LTMp' ? null
    : isQ(k) ? prevQ(k) : m.prevOf?.[k] || null;
  const qs = m.quarters || [];
  function prevQ(k) { const i = qs.findIndex(q => q.key === k); return i > 0 ? qs[i - 1].key : null; }
  // Average balance over the period; quarters use the quarter before, and their flows are annualized.
  const avg = n => k => { const a = L(n, k), pk = prevBal(k), b = pk ? L(n, pk) : null; return num(a) && num(b) ? (a + b) / 2 : null; };
  const ann = k => isQ(k) ? 4 : 1;
  const ratioAvg = (name, flow, bal) => { const A = avg(bal); def(name, k => { const f = L(flow, k), b = A(k); return num(f) && num(b) && b > 0 ? C(f * ann(k) / b) : null; }); };
  const ratio = (name, a, b) => def(name, k => { const x = L(a, k), y = L(b, k); return num(x) && num(y) && y !== 0 ? C(x / y) : null; });
  const sum = (name, parts, needAll = 1) => def(name, k => { const vs = parts.map(([n, s]) => [L(n, k), s]); if (vs.filter(([v]) => num(v)).length < needAll) return null; return C(vs.reduce((t, [v, s]) => t + (num(v) ? v * s : 0), 0)); });
  const growth = (name, a) => def(name, k => { const pk = m.prevOf?.[k]; const x = L(a, k), y = pk ? L(a, pk) : null; return num(x) && num(y) && y > 0 ? C(x / y - 1) : null; });
  const sections = [];

  if (type === 'bank') {
    sum('bankRevenue', [['nii', 1], ['nonIntIncome', 1]], 2);
    sum('ppnr', [['bankRevenue', 1], ['nonIntExpense', -1]], 2);
    ratio('efficiency', 'nonIntExpense', 'bankRevenue');
    ratio('feeShare', 'nonIntIncome', 'bankRevenue');
    ratioAvg('niiToAssets', 'nii', 'assets');
    sum('earningAssets', [['cash', 1], ['secTotal', 1], ['loans', 1]], 3);
    ratioAvg('niiToEa', 'nii', 'earningAssets');
    ratioAvg('roa', 'netIncome', 'assets');
    ratioAvg('provisionRate', 'provision', 'loans');
    ratioAvg('ncoRate', 'nco', 'loans');
    ratio('reserveRatio', 'allowance', 'loans');
    ratio('loanToDeposit', 'loans', 'deposits');
    ratio('loansToAssets', 'loans', 'assets');
    sum('tce', [['equity', 1], ['preferred', -1], ['goodwill', -1], ['intangibles', -1]], 1);
    ratioAvg('rotce', 'netIncome', 'tce');
    ratio('tceRatio', 'tce', 'assets');
    ratio('tbvps', 'tce', 'sharesEnd');
    growth('loansYoY', 'loans'); growth('depositsYoY', 'deposits'); growth('niiYoY', 'nii');
    sections.push({id: 'bank', title: 'Bank: spread, credit and returns', rows: [
      ['nii', 'Net interest income', 'm', {flow: 1}], ['niiYoY', '  growth', '%', {hm: 'growth'}], ['nonIntIncome', 'Noninterest income', 'm', {flow: 1}],
      ['bankRevenue', 'Revenue (NII + fees)', 'm', {flow: 1}], ['feeShare', '  fees share of revenue', '%'], ['nonIntExpense', 'Noninterest expense', 'm', {flow: 1}],
      ['efficiency', 'Efficiency ratio', '%', {hm: 'lowGood'}], ['ppnr', 'Pre-provision net revenue', 'm', {flow: 1}], ['provision', 'Provision for credit losses', 'm', {flow: 1}],
      ['netIncome', 'Net income', 'm', {flow: 1}],
      ['niiToEa', 'NII ÷ average cash, securities and loans (GAAP NIM, approx.)', '%', {hm: 'level'}], ['niiToAssets', 'NII ÷ average assets', '%', {hm: 'level'}], ['provisionRate', 'Provision ÷ average loans', '%', {hm: 'lowGood'}],
      ['ncoRate', 'Net charge-offs ÷ average loans', '%', {hm: 'lowGood'}], ['reserveRatio', 'Allowance ÷ loans', '%'],
      ['loans', 'Loans', 'm'], ['loansYoY', '  growth', '%', {hm: 'growth'}], ['deposits', 'Deposits', 'm'], ['depositsYoY', '  growth', '%', {hm: 'growth'}],
      ['loanToDeposit', 'Loans ÷ deposits', '%'], ['tce', 'Tangible common equity', 'm'], ['tceRatio', 'TCE ÷ assets', '%'],
      ['roa', 'ROA', '%', {hm: 'level'}], ['roe', 'ROE', '%', {hm: 'level'}], ['rotce', 'ROTCE', '%', {hm: 'level'}], ['tbvps', 'Tangible book per share', '$']],
      note: 'Quarter ratios are annualized (× 4) over the average of the quarter\'s opening and closing balances. The NIM line uses cash, securities and loans as earning assets, since XBRL doesn\'t tag earning assets; it is a GAAP figure, so it can differ from a NIM the company adjusts (Ally\'s excludes its bond discount, OID). The bank-level NIM from FDIC call reports is in the regulatory section.'});
  }

  if (type === 'insurer' || type === 'life') {
    ratio('lossRatio', 'lossesIncurred', 'premiumsEarned');
    def('expenseRatio', k => { const e = (L('acqCost', k) || 0) + (L('otherUwExp', k) || 0), p = L('premiumsEarned', k); return num(p) && p > 0 && (num(L('acqCost', k)) || num(L('otherUwExp', k))) ? C(e / p) : null; });
    sum('combinedRatio', [['lossRatio', 1], ['expenseRatio', 1]], 2);
    // Accident-year ratios take out the reserve releases or charges on earlier years' claims
    ratio('pydRatio', 'pyd', 'premiumsEarned');
    def('ayLossRatio', k => { const a = L('lossRatio', k), b = L('pydRatio', k); return num(a) && num(b) ? C(a - b) : null; });
    def('ayCombined', k => { const a = L('combinedRatio', k), b = L('pydRatio', k); return num(a) && num(b) ? C(a - b) : null; });
    def('uwIncome', k => { const p = L('premiumsEarned', k), c = L('combinedRatio', k); return num(p) && num(c) ? C(p * (1 - c)) : null; });
    sum('float', [['claimReserves', 1], ['unearnedPrem', 1]], 1);
    ratioAvg('invYield', 'netInvIncome', 'investments');
    ratio('premToEquity', 'premiumsWritten', 'equity');
    ratio('floatToEquity', 'float', 'equity');
    growth('nwpYoY', 'premiumsWritten'); growth('nepYoY', 'premiumsEarned');
    const life = type === 'life';
    sections.push({id: 'ins', title: life ? 'Insurer: premiums, benefits and investments' : 'Insurer: underwriting and float', rows: [
      ['premiumsWritten', 'Net premiums written', 'm', {flow: 1}], ['nwpYoY', '  growth', '%', {hm: 'growth'}], ['premiumsEarned', 'Net premiums earned', 'm', {flow: 1}],
      ['nepYoY', '  growth', '%', {hm: 'growth'}], ['lossesIncurred', life ? 'Benefits and claims' : 'Losses and loss expenses', 'm', {flow: 1}],
      ['lossRatio', life ? 'Benefits ratio' : 'Loss ratio', '%', {hm: 'lowGood'}],
      ...(life ? [] : [['expenseRatio', 'Expense ratio', '%', {hm: 'lowGood'}], ['combinedRatio', 'Combined ratio', '%', {hm: 'lowGood'}],
        ['pyd', 'Prior-year reserve development (− favorable)', 'm', {flow: 1}], ['pydRatio', '  points of earned premiums', '%'], ['ayLossRatio', 'Accident-year loss ratio', '%', {hm: 'lowGood'}], ['ayCombined', 'Accident-year combined ratio', '%', {hm: 'lowGood'}],
        ['uwIncome', 'Underwriting income', 'm', {flow: 1, hm: 'sign'}]]),
      ['netInvIncome', 'Net investment income', 'm', {flow: 1}], ['investments', 'Investments', 'm'], ['invYield', 'Investment yield', '%'],
      ['claimReserves', 'Claim reserves', 'm'], ['unearnedPrem', 'Unearned premiums', 'm'], ['float', 'Float (reserves + unearned premiums)', 'm'],
      ['floatToEquity', 'Float ÷ equity', 'x'], ['premToEquity', 'Premiums written ÷ equity', 'x'], ['roe', 'ROE', '%', {hm: 'level'}], ['rotce', 'ROTCE', '%', {hm: 'level'}], ['bvps', 'Book value per share', '$'], ['tbvps', 'Tangible book per share', '$']],
      note: life ? 'Life insurers book long-duration reserves, so a combined ratio means little; the benefits ratio and investment income carry the story.'
        : 'The expense ratio uses acquisition costs plus other underwriting expenses as tagged; where a company doesn\'t tag the second, it understates the ratio and is marked. Accident-year ratios take out prior-year reserve development (negative is a release, which flatters the reported ratio). Catastrophe losses aren\'t in the SEC data, so the accident-year ratio still includes them.'});
  }

  if (type === 'reit') {
    def('reDep', k => C(L('reDA', k) ?? L('da', k)));
    def('ffo', k => { const n = L('netIncome', k), d = L('reDep', k); if (!num(n) || !num(d)) return null; return C(n + d + (L('reImpair', k) || 0) - (L('reGain', k) || 0)); });
    ratio('ffoPerShare', 'ffo', 'sharesDiluted');
    ratio('ffoPayout', 'dividends', 'ffo');
    ratio('debtToRE', 'debt', 'reGross');
    ratio('reYield', 'ebitda', 'reGross');
    growth('ffoYoY', 'ffo');
    sections.push({id: 'reit', title: 'REIT: FFO and property returns', rows: [
      ['revenue', 'Revenue', 'm', {flow: 1}], ['netIncome', 'Net income', 'm', {flow: 1}], ['reDep', '+ Real estate D&A', 'm', {flow: 1}],
      ['reImpair', '+ Impairments', 'm', {flow: 1}], ['reGain', '− Gains on property sales', 'm', {flow: 1}], ['ffo', 'FFO (NAREIT style)', 'm', {flow: 1}],
      ['ffoYoY', '  growth', '%', {hm: 'growth'}], ['ffoPerShare', 'FFO per share', '$'], ['ffoPayout', 'Dividends ÷ FFO', '%'],
      ['reGross', 'Real estate at cost', 'm'], ['reNet', 'Real estate, net', 'm'], ['reYield', 'EBITDA ÷ real estate at cost', '%', {hm: 'level'}],
      ['debtToRE', 'Debt ÷ real estate at cost', '%']],
      note: 'FFO = net income + real estate depreciation + impairments − gains on sales, from tagged lines. Where a company doesn\'t split real estate D&A, all D&A is used, which overstates FFO a little. Company-reported FFO and AFFO are in the earnings releases.'});
  }

  if (type === 'oilgas') {
    const R = ctx.reserves || [];
    const pick = (re, prod) => { const out = {}; for (const r of R) if (re.test(r.tag) && (!prod || prod.test(r.product)) && toBoe(r) != null && !(out[r.e] && /MMBoe/i.test(out[r.e].unit))) out[r.e] = r; return out; };
    const boe = re => { const e = pick(re, /Total/); if (Object.keys(e).length) return e; return {}; };
    const prodB = boe(/ReserveProductionEnergy$|ReservesProduction$/), resB = boe(/ReserveNetEnergy$|ReservesNet$/);
    const addsB = [boe(/ExtensionAndDiscoveryEnergy|ExtensionsDiscoveriesAndAdditions/), boe(/RevisionOfPreviousEstimateEnergy|RevisionsOfPreviousEstimates/), boe(/PurchaseOfMineralInPlaceEnergy|PurchasesOfMineralsInPlace/)];
    const atYear = (map, p) => { if (!p || isQ(p.key) || p.qs) return null; const k = Object.keys(map).find(e => Math.abs(Date.parse(e) - Date.parse(p.end)) < 20 * 864e5); return k ? map[k] : null; };
    def('prodBoe', (k, p) => { const r = atYear(prodB, p); return r ? C(toBoe(r)) : null; });
    def('reservesBoe', (k, p) => { const r = atYear(resB, p); return r ? C(toBoe(r)) : null; });
    def('reserveLife', k => { const a = L('reservesBoe', k), b = L('prodBoe', k); return num(a) && num(b) && b > 0 ? C(a / b) : null; });
    def('replacement', (k, p) => { const vs = addsB.map(mp => atYear(mp, p)); const b = L('prodBoe', k); if (!num(b) || !vs.some(Boolean)) return null; return C(vs.reduce((t, r) => t + (r ? toBoe(r) : 0), 0) / b); });
    const perBoe = (name, line) => def(name, k => { const x = L(line, k), b = L('prodBoe', k); return num(x) && num(b) && b > 0 ? C(x / b) : null; });
    perBoe('revPerBoe', 'ogRevenue'); perBoe('liftPerBoe', 'liftingCost'); perBoe('prodTaxPerBoe', 'prodTax'); perBoe('ddaPerBoe', 'da'); perBoe('capexPerBoe', 'capex');
    def('marginPerBoe', k => { const r = L('revPerBoe', k), c = L('liftPerBoe', k); return num(r) && num(c) ? C(r - c - (L('prodTaxPerBoe', k) || 0)) : null; });
    ratio('finding', 'ogCapex', 'prodBoe');
    sections.push({id: 'oil', title: 'Producer: volumes, reserves and unit costs', rows: [
      ['prodBoe', 'Production (BOE)', 'vol'], ['reservesBoe', 'Proved reserves (BOE)', 'vol'], ['reserveLife', 'Reserve life (years)', 'n1'],
      ['replacement', 'Reserve replacement', '%', {hm: 'level'}], ['ogRevenue', 'Oil and gas revenue', 'm', {flow: 1}], ['revPerBoe', 'Revenue per BOE', '$'],
      ['liftPerBoe', 'Lifting cost per BOE', '$', {hm: 'lowGood'}], ['prodTaxPerBoe', 'Production taxes per BOE', '$'], ['marginPerBoe', 'Cash margin per BOE', '$', {hm: 'level'}],
      ['ddaPerBoe', 'DD&A per BOE', '$'], ['capexPerBoe', 'Capex per BOE', '$'], ['hedgeGain', 'Hedge gains (losses)', 'm', {flow: 1, hm: 'sign'}],
      ['explorationExp', 'Exploration expense', 'm', {flow: 1}], ['aro', 'Asset retirement obligations', 'm']],
      note: 'Volumes and reserves come from the 10-K reserve tables (fiscal years only). Gas converts at 6 Mcf per barrel. Revenue, lifting cost and production taxes per BOE use the 10-K\'s oil and gas results-of-operations lines.'});
  }

  // Commodity producers: through-cycle margins, since one year's margin tells you little.
  if (isCommodity(type)) {
    const yrs = (m.allAnnual || m.annual).map(a => a.key);
    const om = yrs.map(k => L('opMargin', k)).filter(num), em = yrs.map(k => L('ebitdaMargin', k)).filter(num);
    const stat = a => a.length ? {avg: a.reduce((s, x) => s + x, 0) / a.length, min: Math.min(...a), max: Math.max(...a), n: a.length} : null;
    m.cycle = {op: stat(om), ebitda: stat(em), rev: L('revenue', m.latestKey)};
    if (m.cycle.op && num(m.cycle.rev)) m.cycle.midEbit = m.cycle.op.avg * m.cycle.rev;
    sections.push({id: 'cycle', title: 'Through the cycle', cycle: true, rows: [['opMargin', 'Operating margin', '%', {hm: 'level'}], ['ebitdaMargin', 'EBITDA margin', '%', {hm: 'level'}], ['capexToDA', 'Capex ÷ D&A', 'x']],
      note: 'Mid-cycle EBIT = the average operating margin over every year shown × the latest revenue. Prices for the commodity move the margin more than anything the company does, so compare the stock on mid-cycle, not peak or trough, earnings.'});
  }
  return sections;
}

// Valuation by type: the multiples and simple intrinsic values each industry is judged on.
export function typeValuation(type, m, v, price, shares, opts = {}) {
  const L = n => m.lines[n]?.[m.latestKey]?.v ?? null;
  const out = {};
  if (!num(price) || !num(shares)) return out;
  const mcap = price * shares;
  const ke = opts.ke ?? 0.10, g = opts.g ?? 0.04;
  const justified = (ret, bookPerShare) => num(ret) && num(bookPerShare) && ke > g ? Math.max(0, (ret - g) / (ke - g)) * bookPerShare : null;
  if (type === 'bank') {
    const tbv = L('tce'), tbvps = num(tbv) ? tbv / shares : null, rotce = L('rotce');
    out.ptbv = num(tbvps) && tbvps > 0 ? price / tbvps : null;
    out.tbvps = tbvps; out.rotce = rotce;
    out.cases = num(rotce) ? [['Bear', rotce - 0.03], ['Base', rotce], ['Bull', rotce + 0.03]].map(([n, r]) => ({name: n, ret: r, ptbv: Math.max(0, (r - g) / (ke - g)), perShare: justified(r, tbvps)})) : null;
    const cap = opts.capital;
    if (cap?.cet1 && cap?.rwa && num(cap.cet1.v) && num(cap.rwa.v)) {
      const target = opts.cet1Target ?? Math.max(0.10, (cap.cet1Min?.v || 0) + 0.01);
      out.capital = {cet1: cap.cet1.v, target, rwa: cap.rwa.v, excess: (cap.cet1.v - target) * cap.rwa.v, excessPerShare: (cap.cet1.v - target) * cap.rwa.v / shares, pctMcap: (cap.cet1.v - target) * cap.rwa.v / mcap};
    }
  }
  if (type === 'insurer' || type === 'life') {
    const bvps = L('equity') / shares, roe = L('roe');
    out.pb = num(bvps) && bvps > 0 ? price / bvps : null; out.bvps = bvps; out.roe = roe; out.rotce = L('rotce');
    const tb = L('tce') / shares; out.tbvps = num(tb) && tb > 0 ? tb : null; out.ptbv = out.tbvps ? price / out.tbvps : null;
    out.cases = num(roe) ? [['Bear', roe - 0.03], ['Base', roe], ['Bull', roe + 0.03]].map(([n, r]) => ({name: n, ret: r, pb: Math.max(0, (r - g) / (ke - g)), perShare: justified(r, bvps)})) : null;
    out.floatPerShare = num(L('float')) ? L('float') / shares : null;
  }
  if (type === 'reit') {
    const ffo = L('ffo');
    out.pffo = num(ffo) && ffo > 0 ? mcap / ffo : null; out.ffoYield = num(ffo) ? ffo / mcap : null;
    const ev = mcap + (L('debt') || 0) - (L('cash') || 0);
    out.ev = ev; out.impliedCap = num(L('ebitda')) && ev > 0 ? L('ebitda') / ev : null;
    out.debtToEv = num(L('debt')) ? L('debt') / ev : null;
  }
  if (type === 'oilgas' && num(v?.ev)) {
    const resv = lastVal(m, 'reservesBoe'), prod = lastVal(m, 'prodBoe');
    out.evPerBoeReserves = num(resv) && resv > 0 ? v.ev / resv : null;
    out.evPerFlowingBoe = num(prod) && prod > 0 ? v.ev / (prod / 365) : null;
    // Sensitivity: each $1 a barrel on a year's production, before tax and hedges
    out.perDollar = num(prod) ? prod : null;
  }
  if (isCommodity(type) && m.cycle?.midEbit && num(v?.ev)) { out.evMidEbit = m.cycle.midEbit > 0 ? v.ev / m.cycle.midEbit : null; out.midMargin = m.cycle.op?.avg ?? null; out.midYears = m.cycle.op?.n ?? null; }
  return out;
}
// Barrels of oil equivalent from a reserves fact's unit (6 Mcf of gas = 1 barrel)
export function toBoe(r) { const u = r?.unit || '', v = r?.v; if (!num(v)) return null;
  if (/MMBoe/i.test(u)) return v * 1e6; if (/MBoe/i.test(u)) return v * 1e3; if (/Bcfe/i.test(u)) return v * 1e9 / 6; if (/MMcfe/i.test(u)) return v * 1e6 / 6; return null; }
const lastVal = (m, n) => { const r = m.lines[n] || {}; const ks = (m.allAnnual || m.annual).map(a => a.key).filter(k => num(r[k]?.v)); return ks.length ? r[ks.at(-1)].v : null; };

// Per-employee metrics for every company: employees each fiscal year (cover-page count, or the
// 10-K text for the latest), and revenue, costs, EBIT, SBC and net income per employee.
export function employeeLines(m, latest) {
  const per = [...(m.allAnnual || m.annual)];
  const L = (n, k) => m.lines[n]?.[k]?.v ?? null;
  const emp = {};
  for (const a of per) { const v = L('employees', a.key); if (num(v) && v > 0) emp[a.key] = {v}; }
  if (latest?.n && per.length) { const last = per.at(-1); if (!emp[last.key]) emp[last.key] = {v: latest.n, src: latest.src}; }
  m.lines.headcount = emp;
  // LTM uses the latest year-end headcount
  const lastEmp = Object.keys(emp).length ? emp[Object.keys(emp).filter(k => per.some(p => p.key === k)).sort((a, b) => per.findIndex(p => p.key === a) - per.findIndex(p => p.key === b)).at(-1)]?.v : null;
  if (m.ltm && num(lastEmp)) emp.LTM = {v: lastEmp, c: true};
  const pe = (name, f) => { const out = {}; for (const k of Object.keys(emp)) { const x = f(k); if (num(x)) out[k] = {v: x / emp[k].v, c: true}; } m.lines[name] = out; };
  pe('revPerEmp', k => L('revenue', k)); pe('costPerEmp', k => num(L('revenue', k)) && num(L('opIncome', k)) ? L('revenue', k) - L('opIncome', k) : null);
  pe('ebitPerEmp', k => L('opIncome', k)); pe('sbcPerEmp', k => L('sbc', k)); pe('niPerEmp', k => L('netIncome', k)); pe('assetsPerEmp', k => L('assets', k));
  const g = {}; per.forEach((a, i) => { if (i && emp[a.key] && emp[per[i - 1].key]) g[a.key] = {v: emp[a.key].v / emp[per[i - 1].key].v - 1, c: true}; }); m.lines.headcountYoY = g;
  return Object.keys(emp).length ? [['headcount', 'Employees', 'int'], ['headcountYoY', '  growth', '%', {hm: 'growth'}], ['revPerEmp', 'Revenue per employee', 'k'],
    ['costPerEmp', 'Operating costs per employee', 'k'], ['ebitPerEmp', 'EBIT per employee', 'k', {hm: 'sign'}], ['niPerEmp', 'Net income per employee', 'k', {hm: 'sign'}],
    ['sbcPerEmp', 'Stock pay per employee', 'k'], ['assetsPerEmp', 'Assets per employee', 'k']] : [];
}
