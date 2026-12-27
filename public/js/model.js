// Builds the standard page's tables from parsed statements (sec.js or yahoo.js output).
// Pure functions. Every cell is {v, c} where c = true means "computed here" (italic on the page).
// Conventions (also printed on the page):
// - Money in the filer's currency, shown in millions. Expenses and cash outflows are negative.
// - LTM = sum of the last four quarters (flows); latest quarter-end balance (balance sheet).
// - EV = market cap + debt − cash − short-term investments (operating leases excluded; lease cost stays in EBIT).
// - Invested capital = debt + total equity − cash − short-term investments (operating leases excluded).
// - Lease-adjusted figures sit beside them, numerator and denominator matched: EV and net debt + operating lease
//   liabilities over EBITDAR (EBITDA + rent) or EBIT + the interest part of rent; invested capital + leases with
//   NOPAT on EBIT + lease interest. Under IFRS 16 the reported EBITDA is already before rent, so the regular
//   EBITDA takes rent (lease principal + interest paid) back out.
// - NOPAT = operating income × (1 − 25%) notional tax.

export const TAX = 0.25;
const num = v => typeof v === 'number' && isFinite(v);
const g = (row, k) => (row && row[k] && num(row[k].v)) ? row[k].v : null;

export function buildModel(p, opts = {}) {
  const years = opts.years || 5;
  // Skip leading years with no revenue (the Yahoo fallback often has a stray early year with a few balance lines).
  // Estimate periods (from forecast.js) carry est: true; LTM and the history windows use reported periods only.
  const actA = p.annual.filter(a => !a.est), estA = p.annual.filter(a => a.est);
  let first = actA.findIndex(a => g(p.data.revenue, a.key) != null || g(p.data.nii, a.key) != null); if (first < 0) first = 0;
  const actual = actA.slice(first).slice(-years - 1);       // one extra year for growth and averages
  const annual = [...actual, ...estA];
  const shownAnnual = actual.slice(-years);
  const quarters = p.quarters;
  const actQ = quarters.filter(q => !q.est), estQ = quarters.filter(q => q.est);
  const d = p.data;

  // LTM: the last four consecutive quarters, if the latest quarter is newer than the latest FY.
  const lastFY = actA[actA.length - 1];
  const lastQ = actQ[actQ.length - 1];
  const ltmQs = lastQ ? actQ.slice(-4) : [];
  // (four quarters that span a year: a gap in the filings would otherwise sum into a bogus LTM)
  const span = ltmQs.length === 4 ? (Date.parse(ltmQs[3].end) - Date.parse(ltmQs[0].end)) / 864e5 : 0;
  const hasLTM = !!(lastQ && lastFY && lastQ.end > lastFY.end && ltmQs.length === 4 && span > 250 && span < 300);
  const ltm = hasLTM ? {key: 'LTM', label: 'LTM ' + lastQ.label, end: lastQ.end, qs: ltmQs.map(q => q.key), isLTM: true} : null;
  // The same window a year earlier (for LTM growth and incremental ROIC)
  let ltmPrev = null;
  if (ltm) {
    const i = actQ.length - 1;
    const prevQs = actQ.slice(Math.max(0, i - 7), i - 3);
    if (prevQs.length === 4 && actQ[i - 4] && Math.abs(Date.parse(actQ[i - 4].end) - Date.parse(lastQ.end) + 365 * 86400000) < 20 * 86400000)
      ltmPrev = {key: 'LTMp', end: actQ[i - 4].end, qs: prevQs.map(q => q.key)};
  }

  // Fill quarterly EPS and diluted shares for quarters where only the year is reported (Q4).
  const rows = {};
  for (const k of Object.keys(d)) rows[k] = {...d[k]};
  // Some filers stop tagging diluted EPS (e.g. per share class only). Where net income to common and
  // diluted shares are both there, EPS = net income ÷ diluted shares, marked computed.
  const fillEps = () => {
    const e = rows.epsDiluted = rows.epsDiluted || {}, ni = rows.netIncome, sh = rows.sharesDiluted;
    for (const per of [...p.annual, ...quarters]) {
      if (num(g(e, per.key))) continue;
      const n = g(ni, per.key), s = g(sh, per.key);
      if (num(n) && num(s) && s > 0) e[per.key] = {v: n / s, d: true};
    }
  };
  fillEps();
  for (const name of ['epsDiluted', 'epsBasic', 'sharesDiluted', 'sharesBasic']) {
    const r = rows[name];
    for (const a of p.annual) {
      const qs = quarters.filter(q => q.fy === a.fy);
      if (qs.length !== 4 || !num(g(r, a.key))) continue;
      const missing = qs.filter(q => !num(g(r, q.key)));
      if (missing.length !== 1) continue;
      const known = qs.filter(q => num(g(r, q.key))).reduce((s, q) => s + r[q.key].v, 0);
      // EPS: FY − other quarters. Average shares: 4 × FY average − other quarters.
      const v = name.startsWith('eps') ? r[a.key].v - known : 4 * r[a.key].v - known;
      r[missing[0].key] = {v, d: true};
    }
  }

  fillEps();                                          // again, now that Q4 shares may be filled

  // Period list for derived rows: every annual (incl. hidden extra), every quarter, LTM, LTM prev
  const periods = [...annual, ...quarters, ...(ltm ? [ltm] : []), ...(ltmPrev ? [ltmPrev] : [])];
  const prevOf = {};                                 // key -> key of the same period a year earlier
  annual.forEach((a, i) => { if (i > 0) prevOf[a.key] = annual[i - 1].key; });
  quarters.forEach(q => { const pq = quarters.find(x => x.fy === q.fy - 1 && x.q === q.q); if (pq) prevOf[q.key] = pq.key; });
  if (ltm && ltmPrev) prevOf.LTM = 'LTMp';
  const isQ = k => /^Q\d-/.test(k);

  // Value of a base line at a period (LTM sums quarters for flows; balance = latest quarter end)
  const FLOW = new Set(Object.keys(d).filter(k => p.flows ? p.flows.has(k) : FLOWS.has(k)));
  function val(name, per) {
    const r = rows[name];
    if (per.qs) {
      if (FLOW.has(name)) {
        if (name === 'sharesDiluted' || name === 'sharesBasic') {
          const vs = per.qs.map(k => g(r, k)); if (vs.every(num)) return {v: vs.reduce((a, b) => a + b, 0) / 4, c: true};
          // A quarter missing: use the latest quarter's count rather than leave per-share LTM blank.
          const last = vs[vs.length - 1]; return num(last) ? {v: last, c: true} : null;
        }
        const vs = per.qs.map(k => g(r, k)); if (!vs.every(num)) return null;
        // quarters on different bases (some restated, some as first reported) don't add up to anything
        const bs = new Set(per.qs.map(k => r[k]?.b || 0)); if (bs.size > 1) return null;
        const b = [...bs][0];
        return {v: vs.reduce((a, b) => a + b, 0), c: true, ...(b ? {b} : {})};
      }
      const last = per.qs[per.qs.length - 1]; const v = g(r, last); return num(v) ? {v} : null;
    }
    const c = r && r[per.key]; return c && num(c.v) ? (c.e ? {v: c.v, c: true, e: true, s: c.s} : {v: c.v, c: !!(c.d || c.c), ...(c.b ? {b: c.b} : {}), ...(c.cur ? {cur: c.cur} : {}), ...(c.nb ? {nb: true} : {}), ...(c.d && !c.c && /^Q4/.test(per.key) ? {q4: true} : {})}) : null;
  }

  const lines = {};                                  // name -> {key: cell}
  // Cells for estimate periods are marked e: true wherever they come from
  const def = (name, fn) => { const out = {}; for (const per of periods) { const c = fn(per); if (c && num(c.v)) out[per.key] = per.est && !c.e ? {...c, e: true} : c; } lines[name] = out; };
  const L = (name, k) => lines[name] && lines[name][k] ? lines[name][k].v : null;
  const rep = (per, name) => { const c = rows[name]?.[per.key]; return per.qs ? per.qs.every(k => rows[name]?.[k]) : !!c; };
  const C = (v) => num(v) ? {v, c: true} : null;
  const base = name => def(name, per => val(name, per));

  for (const n of Object.keys(d)) base(n);
  // Goodwill and intangibles that a filer tags only in its 10-K (American Express's 10-Qs from 2026; its preferred liquidation value too): a quarter with
  // equity but no figure takes the last one reported within a year, marked as carried forward
  for (const n of ['goodwill', 'intangibles', 'prefLiqPerShare']) {
    const bal = [...annual, ...quarters].filter(x => x.end && !x.est).sort((a, b) => a.end.localeCompare(b.end) || (quarters.includes(a) ? 1 : 0) - (quarters.includes(b) ? 1 : 0));
    let last = null;
    for (const x of bal) {
      const c = (lines[n] ||= {})[x.key];
      if (c && num(c.v)) { last = {v: c.v, end: x.end}; continue; }
      if (!quarters.includes(x)) { last = null; continue; }     // a 10-K with no figure: it's gone
      if (!last || !last.v || !num(L('equity', x.key))) continue;
      if ((Date.parse(x.end) - Date.parse(last.end)) / 864e5 > 370) continue;
      lines[n][x.key] = {v: last.v, c: true, carried: last.end};
    }
    if (ltm?.qs) { const lq = ltm.qs[ltm.qs.length - 1]; if (lines[n][lq] && !lines[n].LTM) lines[n].LTM = {...lines[n][lq]}; }
  }
  // Preferred carried inside paid-in capital at a nominal par (American Express's $1.6B Series D from 2026): take
  // it at shares outstanding × liquidation preference, so common equity, TBVPS and ROTCE leave it out
  def('preferred', per => {
    const c = val('preferred', per); if (c && Math.abs(c.v) > 1e6) return c;
    const s = L('prefSharesOut', per.key), q = L('prefLiqPerShare', per.key);
    return num(s) && num(q) && s * q > 1e6 ? {v: s * q, c: true, basis: 'liquidation'} : c;
  });

  // Fixes that need several base lines
  def('grossProfit', per => val('grossProfit', per) || (num(L('revenue', per.key)) && num(L('cogs', per.key)) ? C(L('revenue', per.key) - L('cogs', per.key)) : null));
  def('cogs', per => val('cogs', per) || (num(L('revenue', per.key)) && num(L('grossProfit', per.key)) ? C(L('revenue', per.key) - L('grossProfit', per.key)) : null));
  def('capex', per => { const a = L('capexPPE', per.key), b = L('capexSoftware', per.key); return num(a) || num(b) ? {v: (a || 0) + (b || 0), c: num(a) && num(b)} : null; });
  def('fcf', per => num(L('cfo', per.key)) && num(L('capex', per.key)) ? C(L('cfo', per.key) - L('capex', per.key)) : null);
  def('fcfAfterSbc', per => num(L('fcf', per.key)) && num(L('sbc', per.key)) ? C(L('fcf', per.key) - L('sbc', per.key)) : null);
  def('fcfAfterAcq', per => num(L('fcf', per.key)) ? C(L('fcf', per.key) - (L('acquisitions', per.key) || 0)) : null);
  // EBIT when the filer tags no operating income (common for producers and some industrials):
  // pretax income + interest expense, marked as computed. Not for banks, where interest is the business.
  // Filled period by period, since many filers tag operating income in some years and not others.
  { const bank = opts.financial || ['nonIntExpense', 'deposits'].some(n => Object.keys(lines[n] || {}).length > 2);
    const rep = lines.opIncome || {};
    // IFRS filers that present expenses by function often tag no operating profit: revenue less cost of sales,
    // SG&A and R&D, so finance costs, FX and disposal gains stay below the line as they do in the filing
    const byFn = k => p.ifrs && num(L('revenue', k)) && num(L('cogs', k)) && num(L('sga', k)) ? C(L('revenue', k) - L('cogs', k) - L('sga', k) - (L('rnd', k) || 0)) : null;
    if (!bank) def('opIncome', per => { if (rep[per.key]) return rep[per.key]; const f = byFn(per.key); if (f) return f; const p = L('pretax', per.key), i = L('interestExp', per.key), n = L('interestNonopNet', per.key); if (!num(p)) return null; if (num(i)) return C(p + Math.abs(i)); return num(n) ? C(p - n) : null; }); }
  def('ebitda', per => num(L('opIncome', per.key)) && num(L('da', per.key)) ? C(L('opIncome', per.key) + L('da', per.key)) : null);
  // Diluted EPS including everything, as the company reports it at the bottom of the income statement
  def('epsTotal', per => {
    if (per.qs) {
      const vs = per.qs.map(k => g(rows.epsDiluted, k)); if (vs.every(num)) return C(vs.reduce((a, b) => a + b, 0));
      const n = val('netIncome', per), s = val('sharesDiluted', per);
      return n && s && s.v > 0 ? C(n.v / s.v) : null;
    }
    return val('epsDiluted', per);
  });
  // Diluted EPS used everywhere else (P/E, growth, the forecast): from continuing operations wherever the company
  // has discontinued operations (a business sold or held for sale), so a one-off gain on the sale isn't earnings.
  // The company's own continuing-operations EPS; otherwise (net income − discontinued) ÷ diluted shares, computed
  const hasDisc = k => num(g(rows.discOps, k)) && g(rows.discOps, k) !== 0;
  const contEps = k => { const e = g(rows.epsContDiluted, k); if (num(e)) return {v: e};
    const n = g(rows.netIncome, k), d = g(rows.discOps, k), s = g(rows.sharesDiluted, k); return num(n) && num(s) && s > 0 ? {v: (n - (d || 0)) / s, c: true} : null; };
  def('eps', per => {
    const ks = per.qs || [per.key];
    if (!ks.some(hasDisc)) return lines.epsTotal[per.key] || null;
    const vs = ks.map(k => hasDisc(k) ? contEps(k) : (num(g(rows.epsDiluted, k)) ? {v: g(rows.epsDiluted, k)} : contEps(k)));
    if (!vs.every(x => x && num(x.v))) return null;
    return {v: vs.reduce((a, x) => a + x.v, 0), c: !!per.qs || vs.some(x => x.c), cont: true};
  });
  def('netIncomeCont', per => { const n = L('netIncome', per.key), d = L('discOps', per.key); return num(n) && num(d) && d !== 0 ? C(n - d) : null; });
  def('debt', per => {
    const t = L('debtTotal', per.key), n = L('debtNoncurrent', per.key), cu = L('debtCurrent', per.key), s = L('stBorrow', per.key);
    if (num(t)) return {v: t + (s || 0), c: num(s)};
    if (num(n) || num(cu)) return C((n || 0) + (cu || 0) + (s || 0));
    // REITs and others that tag notes, mortgages and the revolver separately, with no debt total
    const np = L('notesPay', per.key), sd = L('securedDebt', per.key);
    if (num(np) || num(sd) || num(s)) return C((np || 0) + (sd || 0) + (s || 0));
    return null;
  });
  def('lease', per => { const t = L('leaseLiab', per.key); if (num(t)) return {v: t}; const a = L('leaseLiabCur', per.key), b = L('leaseLiabNon', per.key); return num(a) || num(b) ? C((a || 0) + (b || 0)) : null; });
  const qAt = end => quarters.find(q => q.end === end)?.key || null;
  // Balance a year before the period end: LTM -> the quarter ending a year earlier; LTMp -> two years earlier.
  const prevBalKey = k => k === 'LTM' ? (ltmPrev ? qAt(ltmPrev.end) : null)
    : k === 'LTMp' ? (ltmPrev && qAt(ltmPrev.end) ? prevOf[qAt(ltmPrev.end)] || null : null) : prevOf[k];
  // ---------- operating leases: regular figures leave them out, lease-adjusted ones put them in, matched ----------
  // Rent: US GAAP operating lease cost; IFRS 16, lease principal + interest. A missing LTM uses the latest year's.
  const lastFYKey = lastFY?.key;
  const rentOf = k => { const c = L('leaseCost', k); if (!num(c)) return null; return Math.abs(c) + (p.ifrs ? Math.abs(L('leaseInt', k) || 0) : 0); };
  def('leaseRent', per => { const r = rentOf(per.key); if (num(r)) return {v: r, c: true};
    return per.key === 'LTM' && lastFYKey && num(rentOf(lastFYKey)) && num(L('lease', per.key)) ? {v: rentOf(lastFYKey), c: true, fy: true} : null; });
  // Interest part of rent: IFRS reports it; US GAAP, the lease discount rate × the average lease liability
  def('leaseInterest', per => {
    if (isQ(per.key)) return null;
    if (p.ifrs) { const i = L('leaseInt', per.key) ?? (per.key === 'LTM' && lastFYKey ? L('leaseInt', lastFYKey) : null); return num(i) ? C(Math.abs(i)) : null; }
    const r = L('leaseRate', per.key) ?? (lastFYKey ? L('leaseRate', lastFYKey) : null), a = L('lease', per.key), pk = prevBalKey(per.key), b = pk ? L('lease', pk) : null;
    return num(r) && r > 0 && r < 0.25 && num(a) ? C(r * (num(b) ? (a + b) / 2 : a)) : null;
  });
  // IFRS 16: the reported EBITDA is before rent, so the regular one takes rent back out
  if (p.ifrs) def('ebitda', per => { const o = L('opIncome', per.key), d = L('da', per.key); if (!num(o) || !num(d)) return null;
    const r = L('leaseRent', per.key); return C(o + d - (num(r) ? r : 0)); });
  def('ebitdar', per => { const e = L('ebitda', per.key), r = L('leaseRent', per.key); return num(e) && num(r) ? C(e + r) : null; });
  // Lease-adjusted EBIT: US GAAP adds back the interest part of rent; under IFRS 16 it is already below EBIT
  def('ebitLeaseAdj', per => { const o = L('opIncome', per.key); if (!num(o) || !num(L('lease', per.key))) return null;
    if (p.ifrs) return C(o); const i = L('leaseInterest', per.key); return num(i) ? C(o + i) : null; });
  // Every reported total broken into its named lines plus "other", so each statement adds up in every period
  // (a line a company stops reporting, or renames to a tag we don't map, lands in "other" instead of vanishing).
  const Z = (n, k) => L(n, k) || 0;
  def('otherOpex', per => { const k = per.key, gp = L('grossProfit', k) ?? L('revenue', k), o = L('opIncome', k); if (!num(gp) || !num(o) || !rep(per, 'opIncome')) return null; return C(gp - Z('rnd', k) - Z('sga', k) - o); });
  def('otherNonop', per => { const k = per.key, pt = L('pretax', k), o = L('opIncome', k); return num(pt) && num(o) && !(opts.financial) ? C(pt - o + Z('interestExp', k)) : null; });
  def('otherBelowTax', per => { const k = per.key, t = L('netIncomeTotal', k) ?? L('netIncome', k), pt = L('pretax', k); return num(t) && num(pt) ? C(t - (pt - Z('tax', k))) : null; });
  def('nciPref', per => { const k = per.key, t = L('netIncomeTotal', k), n = L('netIncome', k); return num(t) && num(n) ? C(t - n) : null; });
  def('liabilities', per => { const r = val('liabilities', per); if (r) return r; const k = per.key, le = L('liabAndEquity', k), e = L('equityTotal', k) ?? L('equity', k); return num(le) && num(e) ? C(le - e - Z('tempEquity', k)) : null; });
  def('otherCA', per => { const k = per.key, ca = L('currentAssets', k); return num(ca) ? C(ca - Z('cash', k) - Z('stInvest', k) - Z('receivables', k) - Z('inventory', k)) : null; });
  def('otherNCA', per => { const k = per.key, a = L('assets', k); if (!num(a)) return null; const ca = L('currentAssets', k);
    const named = Z('ppe', k) + Z('rou', k) + Z('goodwill', k) + Z('intangibles', k) + (num(ca) ? ca : Z('cash', k) + Z('stInvest', k) + Z('receivables', k) + Z('inventory', k));
    return opts.financial && !num(ca) ? null : C(a - named); });
  def('otherCL', per => { const k = per.key, cl = L('currentLiab', k); return num(cl) ? C(cl - Z('payables', k) - Z('debtCurrent', k) - Z('stBorrow', k) - Z('leaseLiabCur', k)) : null; });
  def('otherNCL', per => { const k = per.key, l = L('liabilities', k); if (!num(l)) return null; const cl = L('currentLiab', k);
    if (opts.financial && !num(cl)) return null;
    const debtNC = Z('debt', k) - (num(cl) ? Z('debtCurrent', k) + Z('stBorrow', k) : 0), leaseNC = Z('lease', k) - (num(cl) ? Z('leaseLiabCur', k) : 0);
    return C(l - (num(cl) ? cl : Z('payables', k)) - debtNC - leaseNC); });
  def('nci', per => { const k = per.key, t = L('equityTotal', k), e = L('equity', k); return num(t) && num(e) ? C(t - e) : null; });
  def('balanceCheck', per => { const k = per.key, a = L('assets', k); if (!num(a)) return null;
    const le = L('liabAndEquity', k); if (num(le) && !per.est) return C(a - le);
    const l = L('liabilities', k), e = L('equityTotal', k) ?? L('equity', k); return num(l) && num(e) ? C(a - l - e - Z('tempEquity', k)) : null; });
  def('wcOther', per => { const k = per.key, c = L('cfo', k), n = L('netIncomeTotal', k) ?? L('netIncome', k); return num(c) && num(n) && !opts.financial ? C(c - n - Z('da', k) - Z('sbc', k)) : null; });
  def('cfiOther', per => { const k = per.key, c = L('cfi', k); return num(c) && !opts.financial ? C(c + Z('capex', k) + Z('acquisitions', k)) : null; });
  def('cffOther', per => { const k = per.key, c = L('cff', k); return num(c) ? C(c - Z('debtIssued', k) + Z('debtRepaid', k) - Z('stDebtNet', k) + Z('buybacks', k) + Z('dividends', k) - Z('stockIssued', k)) : null; });
  def('cashCheck', per => { const k = per.key, ch = L('cashChange', k), a = L('cfo', k), b = L('cfi', k), c = L('cff', k); return [ch, a, b, c].every(num) ? C(ch - a - b - c - Z('fx', k)) : null; });
  def('bankRev', per => { const k = per.key, a = L('nii', k), b = L('nonIntIncome', k); return num(a) && num(b) ? C(a + b) : null; });
  def('secTotal', per => { const r = val('secTotal', per); if (r) return r; const k = per.key, a = L('securitiesAfs', k), b = L('securitiesHtm', k); return num(a) || num(b) ? C((a || 0) + (b || 0)) : null; });
  def('netDebt', per => {
    const cash = L('cash', per.key); if (!num(cash)) return null;
    return C((L('debt', per.key) || 0) - cash - (L('stInvest', per.key) || 0));
  });
  def('investedCap', per => {
    const eq = L('equityTotal', per.key) ?? L('equity', per.key), cash = L('cash', per.key);
    if (!num(eq) || !num(cash)) return null;
    // Redeemable preferred (temporary equity, e.g. pre-IPO convertible preferred) is capital too
    return C((L('debt', per.key) || 0) + eq + (L('tempEquity', per.key) || 0) - cash - (L('stInvest', per.key) || 0));
  });
  def('netDebtLeaseAdj', per => { const n = L('netDebt', per.key), l = L('lease', per.key); return num(n) && num(l) && l > 0 ? C(n + l) : null; });
  def('investedCapLeaseAdj', per => { const c = L('investedCap', per.key), l = L('lease', per.key); return num(c) && num(l) && l > 0 ? C(c + l) : null; });
  def('nopat', per => num(L('opIncome', per.key)) ? C(L('opIncome', per.key) * (1 - TAX)) : null);
  // Average invested capital: annual = (this + prior year end) / 2; LTM = (latest + a year earlier) / 2
  const icAt = k => L('investedCap', k);
  def('avgIC', per => { if (isQ(per.key)) return null; const a = icAt(per.key), pk = prevBalKey(per.key), b = pk ? icAt(pk) : null; return num(a) && num(b) && (a > 0) === (b > 0) ? C((a + b) / 2) : null; }); // a sign flip makes the average meaningless
  def('roic', per => { const n = L('nopat', per.key), c = L('avgIC', per.key); return num(n) && num(c) && c > 0 ? C(n / c) : null; });
  // Lease-adjusted ROIC: leases in the capital, the interest part of rent out of the costs
  def('avgICLeaseAdj', per => { if (isQ(per.key)) return null; const a = L('investedCapLeaseAdj', per.key), pk = prevBalKey(per.key), b = pk ? L('investedCapLeaseAdj', pk) : null;
    return num(a) && num(b) && a > 0 && b > 0 ? C((a + b) / 2) : null; });
  def('nopatLeaseAdj', per => num(L('ebitLeaseAdj', per.key)) ? C(L('ebitLeaseAdj', per.key) * (1 - TAX)) : null);
  def('roicLeaseAdj', per => { const n = L('nopatLeaseAdj', per.key), c = L('avgICLeaseAdj', per.key); return num(n) && num(c) && c > 0 ? C(n / c) : null; });
  // ROIC decomposition: EBIT margin × (1 − tax) × revenue ÷ average assets × average assets ÷ average IC.
  const asAt = k => L('assets', k);
  def('avgAssets', per => { if (isQ(per.key)) return null; const a = asAt(per.key), pk = prevBalKey(per.key), b = pk ? asAt(pk) : null; return num(a) && num(b) ? C((a + b) / 2) : null; });
  def('taxKeep', per => num(L('roic', per.key)) ? C(1 - TAX) : null);
  def('assetTurn', per => { const r = L('revenue', per.key), a = L('avgAssets', per.key); return num(r) && num(a) && a > 0 ? C(r / a) : null; });
  def('capLev', per => { const a = L('avgAssets', per.key), c = L('avgIC', per.key); return num(a) && num(c) && c > 0 ? C(a / c) : null; });
  def('ebitMargin', per => { const o = L('opIncome', per.key), r = L('revenue', per.key); return num(o) && num(r) && r !== 0 && !isQ(per.key) ? C(o / r) : null; });
  def('roicProduct', per => { const a = L('ebitMargin', per.key), b = L('assetTurn', per.key), c = L('capLev', per.key); return [a, b, c].every(num) ? C(a * (1 - TAX) * b * c) : null; });
  // ROE on common equity (preferred out), matching net income to common and ROTCE's basis
  def('commonEquity', per => { const e = L('equity', per.key); return num(e) ? C(e - (L('preferred', per.key) || 0)) : null; });
  const eqAt = k => L('commonEquity', k) ?? L('equity', k);
  def('avgEquity', per => { if (isQ(per.key)) return null; const a = eqAt(per.key), pk = prevBalKey(per.key), b = pk ? eqAt(pk) : null; return num(a) && num(b) ? C((a + b) / 2) : null; });
  def('roe', per => { const n = L('netIncome', per.key), c = L('avgEquity', per.key); return num(n) && num(c) && c > 0 ? C(n / c) : null; });
  // Tangible common equity = equity − preferred − goodwill − other intangibles; ROTCE = net income to common ÷ average TCE
  def('tce', per => { const e = L('equity', per.key); return num(e) ? C(e - (L('preferred', per.key) || 0) - (L('goodwill', per.key) || 0) - (L('intangibles', per.key) || 0)) : null; });
  def('avgTce', per => { if (isQ(per.key)) return null; const a = L('tce', per.key), pk = prevBalKey(per.key), b = pk ? L('tce', pk) : null; return num(a) && num(b) && a > 0 && b > 0 ? C((a + b) / 2) : null; });
  // Book value per share: common equity (preferred out) over the shares outstanding at the period's end, not the
  // period's weighted average, which lags a year of large issuance (Capital One's 2025, with Discover's shares)
  def('sharesEnd', per => { const o = L('sharesOut', per.key); return num(o) && o > 0 ? C(o) : (num(L('sharesDiluted', per.key)) ? C(L('sharesDiluted', per.key)) : null); });
  def('rotce', per => { const n = L('netIncome', per.key), c = L('avgTce', per.key); return num(n) && num(c) && c > 0 ? C(n / c) : null; });

  // Ratios
  // A ratio carries the bases of its two parts, so a change from a year earlier is only taken on the same bases
  const Bk = (n, k) => lines[n]?.[k]?.b || 0;
  const ratio = (name, a, b) => def(name, per => { const x = L(a, per.key), y = L(b, per.key); if (!(num(x) && num(y) && y !== 0)) return null;
    const ba = Bk(a, per.key), bb = Bk(b, per.key), c = C(x / y); if (ba || bb) c.b = ba + '/' + bb; return c; });
  // Growth only between figures on the same basis (see restatements in sec.js)
  const growth = (name, a) => def(name, per => { const pk = prevOf[per.key]; const x = L(a, per.key), y = pk ? L(a, pk) : null;
    if (num(x) && num(y) && Bk(a, per.key) !== Bk(a, pk)) return {v: NaN, na: true, basis: true};
    return num(x) && num(y) && y > 0 && x > 0 ? C(x / y - 1) : (num(x) && num(y) ? {v: NaN, na: true} : null); });
  growth('revenueYoY', 'revenue'); growth('epsYoY', 'eps'); growth('fcfYoY', 'fcf');
  ratio('grossMargin', 'grossProfit', 'revenue'); ratio('opMargin', 'opIncome', 'revenue'); ratio('netMargin', 'netIncome', 'revenue');
  ratio('fcfMargin', 'fcf', 'revenue'); ratio('sbcPct', 'sbc', 'revenue'); ratio('taxRate', 'tax', 'pretax'); ratio('ebitdaMargin', 'ebitda', 'revenue');
  ratio('fcfPerShare', 'fcf', 'sharesDiluted'); ratio('fcfToNI', 'fcf', 'netIncome'); ratio('bvps', 'commonEquity', 'sharesEnd'); ratio('tbvps', 'tce', 'sharesEnd');
  ratio('netDebtToEbitda', 'netDebt', 'ebitda');
  ratio('netDebtLeaseAdjToEbitdar', 'netDebtLeaseAdj', 'ebitdar');
  // Debt and leverage: gross leverage, coverage, the interest rate the income statement implies, and the capital mix
  ratio('grossDebtToEbitda', 'debt', 'ebitda');
  def('interestCover', per => { const o = L('opIncome', per.key), i = L('interestExp', per.key); return num(o) && num(i) && Math.abs(i) > 0 ? C(o / Math.abs(i)) : null; });
  def('ebitdaInterestCover', per => { const o = L('ebitda', per.key), i = L('interestExp', per.key); return num(o) && num(i) && Math.abs(i) > 0 ? C(o / Math.abs(i)) : null; });
  def('avgDebt', per => { if (isQ(per.key)) return null; const a = L('debt', per.key), pk = prevBalKey(per.key), b = pk ? L('debt', pk) : null; return num(a) && num(b) && a + b > 0 ? C((a + b) / 2) : null; });
  def('impliedRate', per => { const i = L('interestExp', per.key), d = L('avgDebt', per.key); return num(i) && num(d) && d > 0 ? C(Math.abs(i) / d) : null; });
  def('debtToEquity', per => { const d = L('debt', per.key), e = L('equityTotal', per.key) ?? L('equity', per.key); return num(d) && num(e) && e > 0 ? C(d / e) : null; });
  def('debtToCapital', per => { const d = L('debt', per.key), e = L('equityTotal', per.key) ?? L('equity', per.key); return num(d) && num(e) && d + e > 0 ? C(d / (d + e)) : null; });
  // Quarterly ratio cells for balance-vs-flow ratios make no sense; drop them.
  for (const n of ['netDebtToEbitda', 'netDebtLeaseAdjToEbitdar', 'grossDebtToEbitda', 'interestCover', 'ebitdaInterestCover', 'impliedRate']) for (const k of Object.keys(lines[n] || {})) if (isQ(k)) delete lines[n][k];
  ratio('capexToDA', 'capex', 'da');

  // ---------- working capital and cash conversion (House Style V2, 3.1) ----------
  // Days on the average of the opening and closing balances for years and LTM; quarters use the closing balance
  // (the balance a year earlier is no opening balance), so quarters compare with quarters. Not for financials.
  if (!opts.financial) {
    const DAYS = per => isQ(per.key) ? 91.25 : 365.25;
    const avgBal = (n, per) => { const a = L(n, per.key); if (!num(a)) return null; if (isQ(per.key)) return a;
      const pk = prevBalKey(per.key), b = pk ? L(n, pk) : null; return num(b) ? (a + b) / 2 : a; };
    const daysOn = (name, bal, flow) => def(name, per => { const b = avgBal(bal, per), f = L(flow, per.key); return num(b) && num(f) && f > 0 ? C(b / f * DAYS(per)) : null; });
    // With no cost of revenue (Visa, Mastercard), payables are measured against cash operating costs: operating
    // expenses less D&A and stock pay; the WC note says so
    def('cashOpex', per => { if (num(L('cogs', per.key))) return null; const o = L('opex', per.key); if (!num(o) || o <= 0) return null;
      const c = o - (L('da', per.key) || 0) - (L('sbc', per.key) || 0); return c > 0 ? C(c) : null; });
    daysOn('dso', 'receivables', 'revenue'); daysOn('dio', 'inventory', 'cogs'); daysOn('dpo', 'payables', 'cogs'); daysOn('dpoOpex', 'payables', 'cashOpex');
    for (const k of Object.keys(lines.dpoOpex || {})) if (!num(L('dpo', k))) (lines.dpo ||= {})[k] = {...lines.dpoOpex[k], c: true, basis: 'opex'};
    // (the forecast's own zero inventory for a service business doesn't count as having one)
    const hasInv = Object.values(lines.inventory || {}).some(c => num(c?.v) && c.v !== 0);
    // no inventory line at all (a service business): DIO counts as zero; a gap in a company that has one leaves CCC blank
    def('ccc', per => { const s = L('dso', per.key), i = L('dio', per.key), d = L('dpo', per.key);
      return num(s) && num(d) && (num(i) || !hasInv) ? C(s + (num(i) ? i : 0) - d) : null; });
  }
  ratio('fcfToEbitda', 'fcf', 'ebitda');
  // Trailing three fiscal years: the three years' FCF over the three years' net income (or EBITDA), so one odd year
  // moves it less than an average of three ratios would
  const three = (name, a, b) => def(name, per => { if (per.est || per.qs || isQ(per.key)) return null;
    const k1 = prevOf[per.key], k2 = k1 ? prevOf[k1] : null; if (!k2) return null;
    const xs = [per.key, k1, k2].map(k => L(a, k)), ys = [per.key, k1, k2].map(k => L(b, k));
    if (!xs.every(num) || !ys.every(num) || ys.some(v => v <= 0)) return null; const y = ys.reduce((s, v) => s + v, 0);
    return y > 0 ? C(xs.reduce((s, v) => s + v, 0) / y) : null; });
  three('fcfToNI3y', 'fcf', 'netIncome'); three('fcfToEbitda3y', 'fcf', 'ebitda');
  // ---------- SBC and the share-count bridge (House Style V2, 3.2), fiscal years only ----------
  ratio('fcfAfterSbcPerShare', 'fcfAfterSbc', 'sharesDiluted'); ratio('sbcToFcf', 'sbc', 'fcf');
  const fyOnly = per => !(per.est || per.qs || isQ(per.key));
  def('shStart', per => { if (!fyOnly(per)) return null; const pk = prevOf[per.key], v = pk ? L('sharesOut', pk) : null; return num(v) && v > 0 ? C(v) : null; });
  def('shEnd', per => { const v = fyOnly(per) ? L('sharesOut', per.key) : null; return num(v) && v > 0 ? C(v) : null; });
  def('shNet', per => { const a = L('shStart', per.key), b = L('shEnd', per.key); return num(a) && num(b) ? C(b - a) : null; });
  // Shares bought back: as tagged, or none when the cash flow statement shows no buyback spending that year
  def('shBought', per => { if (!fyOnly(per)) return null; const t = L('shRepurchased', per.key), d = L('buybacks', per.key);
    return num(t) ? C(t) : num(L('shStart', per.key)) && num(d) && Math.abs(d) < 5e5 ? C(0) : null; });
  // Gross issuance = net change + shares bought back; a negative result means the tags don't cover every movement
  def('shIssued', per => { const n = L('shNet', per.key), b = L('shBought', per.key), s0 = L('shStart', per.key);
    return num(n) && num(b) && n + b >= -0.002 * s0 ? C(Math.max(0, n + b)) : null; });
  const ISS = ['shIssOptions', 'shIssAwards', 'shIssEspp', 'shIssConvert', 'shIssAcq', 'shIssNew'];
  def('shIssOther', per => { const g = L('shIssued', per.key); if (!num(g)) return null; const ts = ISS.map(n => L(n, per.key)).filter(num);
    if (!ts.length) return null; const r = g - ts.reduce((s, v) => s + v, 0); return r >= -0.002 * L('shStart', per.key) ? C(Math.max(0, r)) : null; });
  for (const [name, n] of [['shNetPct', 'shNet'], ['shIssuedPct', 'shIssued'], ['shBoughtPct', 'shBought']])
    def(name, per => { const a = L(n, per.key), s0 = L('shStart', per.key); return num(a) && num(s0) && s0 > 0 ? C(a / s0) : null; });
  def('avgBuybackPx', per => { const b = L('shBought', per.key), d = L('buybacks', per.key); return num(b) && b > 0 && num(d) && d > 0 ? C(Math.abs(d) / b) : null; });
  growth('sharesDilutedYoY', 'sharesDiluted');
  def('dilutiveShares', per => { const d = L('sharesDiluted', per.key), b = L('sharesBasic', per.key); return num(d) && num(b) && d >= b ? C(d - b) : null; });

  // Incremental ROIC windows (or incremental ROE for financials)
  const fin = !!opts.financial;
  const incr = [];
  const nameN = fin ? 'netIncome' : 'nopat', nameC = fin ? 'avgEquity' : 'avgIC';
  const win = (label, a, b) => {
    const n1 = L(nameN, a), n0 = L(nameN, b), c1 = L(nameC, a), c0 = L(nameC, b);
    if (![n1, n0, c1, c0].every(num)) return;
    const dn = n1 - n0, dc = c1 - c0;
    incr.push({label, dN: dn, dC: dc, v: dc > 0 ? dn / dc : null});
  };
  const ak = actual.map(a => a.key), n = ak.length;
  if (n >= 2) win(`${actual[n - 1].label} vs ${actual[n - 2].label}`, ak[n - 1], ak[n - 2]);
  if (ltm && ltmPrev) win('LTM vs a year earlier', 'LTM', 'LTMp');
  if (n >= 4) win(`${actual[n - 1].label} vs ${actual[n - 4].label} (3 yr)`, ak[n - 1], ak[n - 4]);
  const all = actA.map(a => a.key);
  if (all.length >= 6) { win(`${actA[all.length - 1].label} vs ${actA[all.length - 6].label} (5 yr)`, all[all.length - 1], all[all.length - 6]); }
  // Forward windows: the last reported year to the last estimate year
  if (estA.length && n) win(`${estA.at(-1).label} vs ${actual[n - 1].label} (estimate)`, estA.at(-1).key, ak[n - 1]);

  const cols = [...shownAnnual, ...(ltm ? [ltm] : []), ...estA];
  return {cols, annual: shownAnnual, allAnnual: actual, estAnnual: estA, estQuarters: estQ, estPeriods: [...estA, ...estQ], quarters, ltm, ltmPrev, lines, incr,
    latestKey: ltm ? 'LTM' : shownAnnual[shownAnnual.length - 1].key, prevOf};
}

// Base lines that are flows (summed over quarters); the rest are balances.
export const FLOWS = new Set(['revenue', 'cogs', 'grossProfit', 'rnd', 'sga', 'opex', 'opIncome', 'otherOpIncome', 'discOps', 'epsContDiluted', 'interestExp', 'pretax', 'tax',
  'netIncomeTotal', 'netIncome', 'epsDiluted', 'epsBasic', 'sharesDiluted', 'sharesBasic', 'da', 'sbc', 'cfo', 'capexPPE', 'capexSoftware',
  'leaseCost', 'leaseInt', 'acquisitions', 'reAcquisitions', 'reDevelop', 'stockIssued', 'optionsExercised', 'shRepurchased', 'shIssOptions', 'shIssAwards', 'shIssEspp', 'shIssConvert', 'shIssAcq', 'shIssNew', 'stDebtNet', 'cfi', 'buybacks', 'dividends', 'debtIssued', 'debtRepaid', 'cff', 'fx', 'cashChange',
  'interestIncome', 'depIntExp', 'loanIntInc', 'nii', 'provision', 'nonIntIncome', 'nonIntExpense', 'nco', 'premiumsEarned', 'premiumsWritten', 'lossesIncurred',
  'acqCost', 'otherUwExp', 'netInvIncome', 'reImpair', 'reGain', 'reDA', 'explorationExp', 'liftingCost', 'prodTax', 'ogRevenue',
  'ogResults', 'hedgeGain', 'impairOG', 'ogCapex']);

// Snapshot numbers that combine the model with the price.
// What sits between market cap and EV at one balance-sheet date. Operating leases are kept apart:
// headline EV leaves them out, and the lease-adjusted EV adds them back with EBITDAR to match.
export function claimsOf(m, k = m.latestKey) {
  const L = n => { const v = m.lines[n]?.[k]?.v; return num(v) ? v : null; };
  const pos = n => { const v = L(n); return num(v) && v > 0 ? v : 0; };
  const c = {debt: L('debt'), pref: pos('preferred'), nci: pos('nci'), tempEquity: pos('tempEquity'),
    cash: L('cash') || 0, stInvest: L('stInvest') || 0, ltInvest: pos('ltInvest'), lease: L('lease')};
  // other capital (debt, preferred, minority holders) less non-core assets
  c.net = (c.debt || 0) + c.pref + c.nci + c.tempEquity - c.cash - c.stInvest - c.ltInvest;
  return c;
}

export function valuation(m, price, shares, financial) {
  const k = m.latestKey, L = n => m.lines[n] && m.lines[n][k] ? m.lines[n][k].v : null;
  const out = {key: k};
  if (!num(price) || !shares || !num(shares.value)) return out;
  out.mcap = price * shares.value;
  const c = out.claims = claimsOf(m, k);
  out.debtMissing = !num(c.debt);
  out.ev = financial ? null : out.mcap + c.net;
  out.pe = num(L('eps')) && L('eps') > 0 ? price / L('eps') : null;
  out.evSales = num(out.ev) && num(L('revenue')) && L('revenue') > 0 ? out.ev / L('revenue') : null;
  out.evEbit = num(out.ev) && num(L('opIncome')) && L('opIncome') > 0 ? out.ev / L('opIncome') : null;
  out.evEbitda = num(out.ev) && num(L('ebitda')) && L('ebitda') > 0 ? out.ev / L('ebitda') : null;
  // Lease-adjusted: operating lease liabilities in EV, over EBITDAR or EBIT + the interest part of rent
  const lease = L('lease');
  out.evLeaseAdj = num(out.ev) && num(lease) && lease > 0 ? out.ev + lease : null;
  out.evEbitdar = num(out.evLeaseAdj) && num(L('ebitdar')) && L('ebitdar') > 0 ? out.evLeaseAdj / L('ebitdar') : null;
  out.evEbitLeaseAdj = num(out.evLeaseAdj) && num(L('ebitLeaseAdj')) && L('ebitLeaseAdj') > 0 ? out.evLeaseAdj / L('ebitLeaseAdj') : null;
  out.fcfYield = num(L('fcf')) ? L('fcf') / out.mcap : null;
  // FCF after stock pay (House Style V2, 3.2): EV before operating leases, over FCF − SBC when positive
  out.fcfAfterSbcYield = num(L('fcfAfterSbc')) ? L('fcfAfterSbc') / out.mcap : null;
  out.evFcfAfterSbc = num(out.ev) && num(L('fcfAfterSbc')) && L('fcfAfterSbc') > 0 ? out.ev / L('fcfAfterSbc') : null;
  { const ce = L('commonEquity') ?? L('equity'); out.pb = num(ce) && ce > 0 ? out.mcap / ce : null; }   // common equity: preferred out
  out.divYield = num(L('dividends')) ? L('dividends') / out.mcap : null;
  return out;
}

// Multiples on today's price and EV against each fiscal year's earnings: the latest reported year and the
// next three estimate years. Calendar-year labels when the fiscal year ends in December.
export function yearMultiples(m, v, price, n = 3) {
  const act = (m.allAnnual || m.annual).filter(a => !a.est), est = (m.estAnnual || m.annual.filter(a => a.est));
  const last = act[act.length - 1]; if (!last) return null;
  const pers = [last, ...est.slice(0, n)];
  const mon = new Date(last.end + 'T00:00:00Z').getUTCMonth();
  const cal = mon === 11 || (mon === 0 && new Date(last.end + 'T00:00:00Z').getUTCDate() <= 7);
  const pre = 'FY';   // the header says FY = CY for December year ends, so both tables read the same
  const fyOf = a => a.fy || +String(a.label).replace(/\D/g, '').slice(-4) || null;
  const cols = pers.map(a => ({key: a.key, est: !!a.est, fy: fyOf(a), label: pre + String(fyOf(a)).slice(-2) + (a.est ? 'E' : 'A')}));
  const G = (l, k) => { const x = m.lines[l]?.[k]?.v; return num(x) ? x : null; };
  // Negative earnings give n/m (false); a missing figure gives null
  const ratio = (a, b) => num(a) && num(b) ? (b > 0 ? a / b : false) : null;
  // Estimate years carry the latest reported year's rent, so EBITDAR stays matched with today's lease liability
  const rent = G('leaseRent', last.key);
  const ebitdar = c => G('ebitdar', c.key) ?? (c.est && num(rent) && num(G('ebitda', c.key)) ? G('ebitda', c.key) + rent : null);
  return {cal, pre, end: last.end, cols, rent,
    ebitdar: cols.map(ebitdar),
    pe: cols.map(c => ratio(price, G('eps', c.key))),
    evEbitda: cols.map(c => ratio(v?.ev, G('ebitda', c.key))),
    evEbitdar: cols.map(c => ratio(v?.evLeaseAdj, ebitdar(c)))};
}

// Change from the same period a year earlier, in basis points (a quarter vs the same quarter, LTM vs the LTM a year earlier).
export function bpOf(r, k, prevOf) {
  const pk = prevOf?.[k], a = r?.[k]?.v, b = pk ? r?.[pk]?.v : null;
  if (pk && (r?.[k]?.b || 0) !== (r?.[pk]?.b || 0)) return null;   // one side restated, the other as first reported
  // a ratio past ±150% (a tiny denominator) gives a meaningless change
  return Number.isFinite(a) && Number.isFinite(b) && Math.abs(a) <= 1.5 && Math.abs(b) <= 1.5 ? Math.round((a - b) * 1e4) : null;
}
