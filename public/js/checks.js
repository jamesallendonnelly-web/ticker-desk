// Tie-out checks: the statements against themselves, the model against the statements, and the
// valuation against its own arithmetic. Pure functions. Each check covers every period it can and
// reports the ones that don't tie.

import {KNOWN} from './known.js';
const num = v => typeof v === 'number' && isFinite(v);

export function runChecks(m, ctx = {}) {
  const out = [];
  const L = (n, k) => m.lines[n]?.[k]?.v;
  const R = (n, k) => { const c = m.lines[n]?.[k]; return c && num(c.v) && !c.c ? c.v : null; };   // reported, not computed
  const ann = m.allAnnual || m.annual, qs = m.quarters || [];
  const per = [...ann, ...qs];
  const lab = k => (per.find(p => p.key === k) || {}).label || k;
  // figures and explanations read from the company's own filing (public/js/known.js), listed with the check
  const known = KNOWN[String(ctx.sym || '').toUpperCase()] || {}, read = {};
  const readNote = id => (read[id] || []).map(x => `${x.label}: ${x.why} (${x.src})`).join('; ');
  const add = (id, label, rule, tested, bad, note) => { const r = readNote(id);
    out.push({id, label, rule, tested, bad, status: !tested ? 'na' : bad.length ? 'flag' : 'pass',
      note: [note, r ? 'Read from the filing: ' + r + '.' : ''].filter(Boolean).join(' '), ...(read[id] ? {explained: read[id]} : {})}); };
  const tie = (a, b, tol) => Math.abs(a - b) <= tol;

  // 1. Gross profit = revenue − cost of revenue (all three reported)
  { let t = 0; const bad = [];
    for (const p of per) { const r = R('revenue', p.key), c = R('cogs', p.key), g = R('grossProfit', p.key);
      if (![r, c, g].every(num)) continue; t++; if (!tie(r - c, g, Math.max(0.005 * Math.abs(r), 1e6))) bad.push(`${p.label}: ${fm(r)} − ${fm(c)} ≠ ${fm(g)}`); }
    add('gp', 'Gross profit = revenue − cost of revenue', 'within 0.5% of revenue', t, bad); }

  // 2. Assets = liabilities + equity (incl. NCI and temporary equity)
  { let t = 0; const bad = [];
    for (const p of per) { const a = R('assets', p.key), l = R('liabilities', p.key), e = L('equityTotal', p.key) ?? L('equity', p.key);
      if (![a, l, e].every(num)) continue; t++; const te = L('tempEquity', p.key) || 0;
      if (!tie(a, l + e + te, 0.01 * a)) bad.push(`${p.label}: assets ${fm(a)} vs liabilities + equity ${fm(l + e + te)}`); }
    add('bs', 'Assets = liabilities + equity', 'within 1% of assets (temporary equity counted)', t, bad); }

  // 3. Cash flow: CFO + CFI + CFF + FX = change in cash (fiscal years)
  { let t = 0; const bad = [];
    for (let i = 0; i < ann.length; i++) { const p = ann[i];
      const o = L('cfo', p.key), v = L('cfi', p.key), f = L('cff', p.key); if (![o, v, f].every(num)) continue;
      const fx = L('fx', p.key) || 0; const sum = o + v + f + fx;
      let chg = R('cashChange', p.key);
      if (!num(chg) && i > 0) { const c1 = L('cashTotal', p.key), c0 = L('cashTotal', ann[i - 1].key); if (num(c1) && num(c0)) chg = c1 - c0; }
      if (!num(chg)) continue; t++;
      if (!tie(sum, chg, Math.max(0.02 * (Math.abs(o) + Math.abs(v) + Math.abs(f)), 2e6))) bad.push(`${p.label}: flows ${fm(sum)} vs change in cash ${fm(chg)}`); }
    add('cf', 'Operating + investing + financing + FX = change in cash', 'fiscal years, within 2% of gross flows', t, bad, 'A gap often means restricted cash or discontinued operations sit outside the tagged cash line.'); }

  // 4. Four quarters add up to the fiscal year (revenue, operating income, net income, CFO)
  { let t = 0; const bad = [];
    for (const a of ann) { const q4 = qs.filter(q => q.fy === a.fy); if (q4.length !== 4) continue;
      for (const n of ['revenue', 'opIncome', 'netIncome', 'cfo']) { const y = L(n, a.key), vs = q4.map(q => L(n, q.key));
        if (!num(y) || !vs.every(num)) continue;
        // a year restated later while its quarters stay as first reported: not the same figures, so not tested
        const B = k => m.lines[n]?.[k]?.b || 0; if (q4.some(q => B(q.key) !== B(a.key))) continue;
        // a year reported while none of its quarters were (Carvana showed no operating income line before its 2024
        // 10-K): the quarters are worked out another way (pretax + interest), so they aren't the year's figures split up
        if (q4.every(q => m.lines[n]?.[q.key]?.c) && !m.lines[n]?.[a.key]?.c) continue;
        t++; const s = vs.reduce((x, z) => x + z, 0);
        if (tie(s, y, Math.max(0.005 * Math.abs(y), 1e6))) continue;
        // net income to common is worked out period by period (earnings allocated to participating securities and
        // preferred dividends don't add across quarters): the quarters of net income before it must add up instead
        if (n === 'netIncome') { const py = L('netIncomeParent', a.key), pv = q4.map(q => L('netIncomeParent', q.key));
          if (num(py) && pv.every(num) && tie(pv.reduce((x, z) => x + z, 0), py, Math.max(0.005 * Math.abs(py), 1e6))) continue; }
        bad.push(`${a.label} ${n}: quarters ${fm(s)} vs year ${fm(y)}`); } }
    add('qsum', 'Quarters sum to the fiscal year', 'revenue, EBIT, net income, CFO; within 0.5%; years restated after their quarters, or whose quarters were never reported, are left out', t, bad, 'A gap means a quarter was restated after the 10-K, or Q4 was worked out from the year.'); }

  // 5. EPS × diluted shares ≈ net income to common (reported values)
  { let t = 0; const bad = [];
    for (const p of per) { const kn = known.eps?.[p.label], e = R('epsDiluted', p.key), s = R('sharesDiluted', p.key), n = kn ? kn.n : R('netIncomeDiluted', p.key) ?? R('netIncome', p.key);
      if (kn && num(e)) (read.eps ||= []).push({label: p.label, why: kn.why, src: kn.src});
      // EPS restated by a filing that didn't re-file the period's net income: not on one basis, so not tested
      if (![e, s, n].every(num) || Math.abs(n) < 1e6 || m.lines.epsDiluted?.[p.key]?.nb) continue; t++;
      const imp = e * s; if (tie(imp, n, Math.max(0.04 * Math.abs(n), (imp < n ? 0.025 : 0.011) * s))) continue;
      // conversion antidilutive, so diluted EPS is basic EPS, while the tagged diluted count still includes it (NRP 1Q17)
      const eb = R('epsBasic', p.key), sb = R('sharesBasic', p.key), nb = R('netIncome', p.key);
      if ([eb, sb, nb].every(num) && Math.abs(eb - e) < 0.005 && tie(eb * sb, nb, Math.max(0.04 * Math.abs(nb), 0.011 * sb))) continue;
      // the filing's own lines, worked through: net income less preferred dividends (GFL FY24), or a Q4 diluted
      // numerator that is the filed year less the filed nine months (NRP 4Q17)
      const pd = R('prefDiv', p.key), ni = R('netIncome', p.key), q4 = m.lines.netIncomeDiluted?.[p.key];
      const alt = [num(pd) && num(ni) ? ni - pd : null, q4?.q4 && num(q4.v) ? q4.v : null];
      if (!kn && alt.some(a => num(a) && tie(imp, a, Math.max(0.04 * Math.abs(a), 0.011 * s)))) continue;
      bad.push(`${p.label}: ${e.toFixed(2)} × ${fm(s)} = ${fm(imp)} vs ${fm(n)}`); }
    add('eps', 'Diluted EPS × diluted shares = net income to common', 'within 4%, or 1 cent a share (2.5 cents where EPS × shares is below net income: the two-class method moves small quarters most)', t, bad, 'Where EPS × shares sits below net income, preferred dividends or earnings allocated to participating securities usually explain it; net income to common uses the company\'s own "available to common" line where it tags one, and its diluted numerator (convertible preferred added back) where it tags that.'); }

  // 6. Operating income ≤ gross profit
  { let t = 0; const bad = [];
    // other operating income (gains on selling assets or businesses, say) can lift EBIT above gross profit
    for (const p of per) { const g = L('grossProfit', p.key), o = L('opIncome', p.key); if (![g, o].every(num)) continue; t++;
      const oo = Math.max(0, L('otherOpIncome', p.key) || 0) + Math.max(0, L('gainOnSale', p.key) || 0) + Math.max(0, L('equityIncome', p.key) || 0); // EBIT that ties to the company's own revenue less total costs and expenses (credits netted in them: RYN 2009)
      const rv = L('revenue', p.key), tc = R('totalCosts', p.key);
      if (o > g + oo + 1e6 && [rv, tc].every(num) && tie(rv - tc + Math.max(0, L('equityIncome', p.key) || 0), o, Math.max(0.01 * Math.abs(rv), 1e6))) continue;
      if (o > g + oo + 1e6) bad.push(`${p.label}: EBIT ${fm(o)} above gross profit ${fm(g)}${oo ? ` plus other operating income, gains and equity earnings ${fm(oo)}` : ''}`); }
    add('opgp', 'Operating income is below gross profit plus other operating income', 'gains on sales and equity-method earnings count as other operating income', t, bad); }

  // 7. Invested capital is positive (ROIC is meaningless otherwise)
  { let t = 0; const bad = [];
    for (const p of ctx.financial ? [] : ann) { const c = L('investedCap', p.key); if (!num(c)) continue; t++; if (c <= 0) bad.push(`${p.label}: ${fm(c)}`); }
    add('ic', 'Invested capital is positive', 'every fiscal year', t, bad, 'Negative invested capital (big cash pile, or equity wiped out by losses) makes ROIC n/m for the years around it.'); }

  // 8. ROIC decomposition multiplies back to ROIC
  { let t = 0; const bad = [];
    for (const c of m.cols || []) { const r = L('roic', c.key), p = L('roicProduct', c.key); if (![r, p].every(num)) continue; t++; if (!tie(r, p, 0.0005)) bad.push(`${c.label}: ${(p * 100).toFixed(2)}% vs ${(r * 100).toFixed(2)}%`); }
    add('roic', 'EBIT margin × (1 − tax) × turnover × assets ÷ IC = ROIC', 'to 0.05 points', t, bad); }

  // 9. Stock splits found and put on today's basis
  if (ctx.splits?.length) add('split', 'Stock splits put on today\'s share basis', '', ctx.splits.length, [],
    ctx.splits.map(s => `${s.factor >= 1 ? s.factor + '-for-1' : '1-for-' + Math.round(1 / s.factor)} split around ${s.after}: earlier share counts × ${fx(s.factor)}, per-share values ÷ ${fx(s.factor)} (marked computed)`).join('; '));
  else { // a jump in diluted shares that no split explains
    const bad = []; let t = 0;
    for (let i = 1; i < ann.length; i++) { const a = L('sharesDiluted', ann[i].key), b = L('sharesDiluted', ann[i - 1].key); if (![a, b].every(num)) continue; t++; const r = a / b; if (!(r > 1.8 || r < 0.55)) continue;
      const lb = `${ann[i - 1].label} to ${ann[i].label}`, kn = known.split?.[lb];
      if (kn) { (read.split ||= []).push({label: lb, why: kn.why, src: kn.src}); continue; }
      bad.push(`${lb}: ${(b / 1e6).toFixed(0)}mm to ${(a / 1e6).toFixed(0)}mm`); }
    add('split', 'No unexplained jumps in diluted shares', 'year to year, under 1.8x', t, bad, 'A jump can be a split the filings don\'t show, a big issuance, or a change in which share classes count.'); }

  // 10. Fully diluted count vs the company's own diluted count
  if (ctx.fdso) { const c = ctx.fdso.check, off = c && Math.abs(c.diff) > 0.1;
    // a gap that the other share classes (e.g. Up-C LLC units, left out of diluted EPS) account for is expected, not an error
    const why = off && c.explained ? `The built count is ${(c.diff * 100).toFixed(0)}% above the company's diluted count for ${c.period} because it counts the other share classes as converted (${fm(c.otherShares)}); the company leaves them out of diluted EPS. Without them the build is within ${Math.max(1, Math.round(Math.abs(c.diffExOther) * 100))}%.` : '';
    add('fdso', 'Fully diluted count vs the company\'s diluted count', 'within 10%, or the gap is the other share classes', c ? 1 : 0, off && !c.explained ? [`built ${fm(ctx.fdso.total)} vs reported ${(c.reported / 1e6).toFixed(1)}mm (${c.period})`] : [], [why, ...(ctx.fdso.flags || [])].filter(Boolean).join(' ')); }

  // 11. Valuation identities
  if (ctx.val && num(ctx.val.mcap)) { const v = ctx.val, k = m.latestKey; const bad = [];
    if (num(v.ev)) { const c = v.claims || {}, e = v.mcap + (L('debt', k) || 0) + (c.pref || 0) + (c.nci || 0) + (c.tempEquity || 0) - (L('cash', k) || 0) - (L('stInvest', k) || 0) - (c.ltInvest || 0); if (!tie(e, v.ev, 1)) bad.push(`EV ${fm(v.ev)} vs bridge ${fm(e)}`); }
    if (num(ctx.price) && num(ctx.shares)) { const mc = ctx.price * ctx.shares; if (!tie(mc, v.mcap, 1)) bad.push(`market cap ${fm(v.mcap)} vs price × shares ${fm(mc)}`); }
    add('ev', 'Market cap = price × fully diluted shares; EV = market cap + debt, preferred and minority interests − cash and investments', '', 1, bad); }
  if (ctx.dcf) { const bad = []; for (const [k, r] of Object.entries(ctx.dcf)) {
      if (!num(r.equity)) continue;
      if (!tie(r.opValue + ctx.dcfNetCash, r.equity, 1)) bad.push(`${k}: operating value + net cash ≠ equity`);
      if (num(r.perShare) && !tie(r.perShare * ctx.dcfShares, r.equity, Math.abs(r.equity) * 1e-9 + 1)) bad.push(`${k}: value per share × shares ≠ equity`);
      if (!tie(r.pvFCFF + r.pvTV, r.opValue, 1)) bad.push(`${k}: PV of cash flows + PV of terminal ≠ operating value`); }
    add('dcf', 'DCF bridge adds up (PV → operating value → equity → per share)', 'Base, Bull and Bear', Object.keys(ctx.dcf).length, bad); }

  // 12. Your own numbers (Drive / Claude project) against SEC
  if (ctx.research?.numbers) { const bad = []; let t = 0;
    for (const [line, byPer] of Object.entries(ctx.research.numbers)) for (const [k, v] of Object.entries(byPer)) {
      const s = L(line, k); if (!num(s) || !num(v)) continue; t++;
      const tol = /eps|PerShare/i.test(line) ? 0.011 : Math.max(0.005 * Math.abs(s), 1e6);
      if (!tie(s, v, tol)) bad.push(`${lab(k)} ${line}: yours ${/eps/i.test(line) ? v.toFixed(2) : fm(v)} vs SEC ${/eps/i.test(line) ? s.toFixed(2) : fm(s)}`); }
    add('mine', 'Your model\'s numbers tie to SEC filings', 'within 0.5%', t, bad, ctx.research.source ? 'From ' + ctx.research.source : ''); }

  // 13. The statements as the company reports them: their totals match the standardized lines, and each
  // statement adds up (assets = liabilities + equity; the cash flow sections add to the change in cash)
  if (ctx.asRep) { const a = ctx.asRep, bad = []; let t = 0;
    const rowOf = (sk, re) => a[sk]?.rows?.find(r => !r.member && !r.abstract && re.test(r.concept));
    const pairs = [['bs', /:Assets$/, 'assets', 'Total assets'], ['bs', /:(Liabilities)$/, 'liabilities', 'Total liabilities'],
      ['is', /:(ProfitLoss|NetIncomeLoss)$/, 'netIncomeTotal', 'Net income'], ['cf', /:(NetCashProvidedByUsedInOperatingActivities|CashFlowsFromUsedInOperatingActivities)$/, 'cfo', 'Cash from operations'],
      ['cf', /:(NetCashProvidedByUsedInInvestingActivities|CashFlowsFromUsedInInvestingActivities)$/, 'cfi', 'Cash from investing'],
      ['cf', /:(NetCashProvidedByUsedInFinancingActivities|CashFlowsFromUsedInFinancingActivities)$/, 'cff', 'Cash from financing']];
    for (const [sk, re, line, name] of pairs) { const r = rowOf(sk, re); if (!r) continue; const v = a[sk].vals[r.key] || {};
      for (const [k, x] of Object.entries(v)) { if (a[sk].derived?.[r.key]?.[k]) continue; const c = m.lines[line]?.[k]; if (!c || c.c) continue; const y = c.v; if (!num(x) || !num(y)) continue;
        // a zero in the row where another row of the statement shows the figure: a misread cell, not a mismatch (asreported.js reconcile)
        if (x === 0 && y !== 0 && a[sk].rows.some(o => !o.member && o.key !== r.key && num(a[sk].vals[o.key]?.[k]) && tie(Math.abs(a[sk].vals[o.key][k]), Math.abs(y), Math.max(0.005 * Math.abs(y), 1e6)))) continue;
        // a balance-sheet total of zero is a column the filing left blank (Forgent Power, June 2026), as reconcile reads it
        if (x === 0 && y !== 0 && sk === 'bs') continue;
        t++;
        if (!tie(x, y, Math.max(0.005 * Math.abs(x), 1e6))) bad.push(`${lab(k)} ${name}: reported ${fm(x)} vs standardized ${fm(y)}`); } }
    const tl = rowOf('bs', /:(LiabilitiesAndStockholdersEquity|LiabilitiesAndPartnersCapital|EquityAndLiabilities)$/), ta = rowOf('bs', /:Assets$/);
    if (tl && ta) for (const [k, x] of Object.entries(a.bs.vals[ta.key] || {})) { const y = a.bs.vals[tl.key]?.[k]; if (!num(y) || (y === 0 && x !== 0)) continue; t++;
      if (!tie(x, y, Math.max(0.001 * Math.abs(x), 1e5))) bad.push(`${lab(k)}: reported assets ${fm(x)} vs liabilities and equity ${fm(y)}`); }
    const fx = ctx.asFixes || [];
    add('asrep', 'Statements as reported tie to the standardized lines', 'totals within 0.5%; reported assets = liabilities + equity', t, bad,
      fx.length ? `${fx.length} figure${fx.length > 1 ? 's' : ''} taken from the company's own statement tables where SEC's tagged data was missing or disagreed: ${fx.slice(0, 6).map(f => `${f.label} ${f.name} ${f.was == null ? 'filled' : fm(f.was) + ' → ' + fm(f.now)}`).join('; ')}${fx.length > 6 ? '; and more' : ''}` : ''); }
  return out;
}
const fm = v => { const a = Math.abs(v), [d, u] = a >= 1e9 ? [1e9, 'B'] : a >= 1e6 ? [1e6, 'M'] : [1e3, 'K']; return (v < 0 ? '−' : '') + (a / d).toLocaleString('en-US', {maximumFractionDigits: a / d < 100 ? 1 : 0}) + u; };
const fx = f => f >= 1 ? String(f) : '1/' + Math.round(1 / f);

// ---------------------------------------------------------------- figures checked by hand
// V: one company's entry in verified.json ({tol, src, marks: {line: {key: [value, source]}}}), from the golden
// files of the verification pass. A cell is marked only when the figure the page shows matches the one read from
// the filing, so a mark never vouches for a figure that has since changed. The page's diluted EPS is continuing
// operations where a business was sold; capex is PP&E (plus capitalized software, which then won't match).
const VF_ALIAS = {eps: ['epsDiluted', 'epsContDiluted'], capex: ['capexPPE'], debt: ['debtTotal']};
export function vfOf(V, line, k, v) {
  if (!V?.marks || typeof v !== 'number' || !isFinite(v)) return null;
  const tol = V.tol || {amount: 0.5, perShare: 0.005, shares: 0.05};
  for (const g of [line, ...(VF_ALIAS[line] || [])]) {
    const x = V.marks[g]?.[k]; if (!x) continue;
    const ps = /eps|bvps/i.test(g), sh = /^shares/.test(g);
    const got = ps ? v : v / 1e6, t = ps ? tol.perShare : sh ? tol.shares : tol.amount;
    const ok = Math.abs(got - x[0]) <= t + 1e-9 || (line === 'capex' && Math.abs(Math.abs(got) - Math.abs(x[0])) <= t + 1e-9);
    if (ok) return V.src?.[x[1]] || x[1];
  }
  return null;
}

// ---------------------------------------------------------------- the filing behind a figure
// S: the statements' src ({f: [[accession, form, filed]], t: tags, c: {line: {period: filing | [filing, tag]}}, lt})
// with the company's cik and data. A cell links only when the figure the page shows is the parser's own for that
// line and period (within 0.05%), so the link never vouches for a figure the model replaced or adjusted.
export function srcOf(S, line, k, v) {
  const x = S?.c?.[line]?.[k];
  if (x == null || !S.cik || typeof v !== 'number' || !isFinite(v)) return null;
  const c = S.data?.[line]?.[k]; if (!c || Math.abs(c.v - v) > 0.0005 * Math.abs(c.v) + 1e-9) return null;
  const [fi, ti] = Array.isArray(x) ? x : [x, S.lt[line]], f = S.f[fi]; if (!f) return null;
  const [accn, form, filed] = f, tag = S.t[ti] || '';
  const worked = (c.d && !c.s) || c.c;
  const href = `https://www.sec.gov/Archives/edgar/data/${S.cik}/${accn.replace(/-/g, '')}/${accn}-index.htm`;
  const title = `${worked ? 'Worked out from the year-to-date figure in the' : 'From the'} ${form || 'filing'}${filed ? ' filed ' + filed : ''}${tag ? ' (' + tag + ')' : ''}. Opens the filing on SEC EDGAR.`;
  return {href, title};
}
