// Multiples by year for the company header: today's price and EV (from the capital structure) against each year's
// earnings in the model, the latest reported year and three estimate years, on fiscal or calendar years, with the
// year's leverage and the limit the filings set on it. Pure: no page, storage or network.
//
// Fiscal years of 53 weeks are scaled to 52 so the extra week doesn't flatter that year's multiple. Calendar years
// for a company whose year doesn't end in December are built from the fiscal years by days: each fiscal year's
// earnings spread evenly over its days (which also takes care of a 53rd week), and balances read at December 31
// on a straight line between the two fiscal year ends around it.
const num = x => typeof x === 'number' && Number.isFinite(x);
const DAY = 864e5;
const t = d => Date.parse(d + 'T00:00:00Z');

function periods(m) {
  const act = (m.allAnnual || m.annual || []).filter(a => !a.est), est = m.estAnnual || (m.annual || []).filter(a => a.est);
  const all = [...act, ...est].filter(a => a.end);
  return all.map((a, i) => {
    const end = t(a.end), prevEnd = i ? t(all[i - 1].end) : null;
    const wk = m.lines.periodWeeks?.[a.key]?.v;
    const days = prevEnd && end - prevEnd > 300 * DAY && end - prevEnd < 380 * DAY ? Math.round((end - prevEnd) / DAY) : num(wk) ? Math.round(wk * 7) : 365;
    return {key: a.key, end, start: end - days * DAY, days, est: !!a.est, fy: a.fy || +(String(a.key || '').match(/\d{4}/)?.[0]) || new Date(end).getUTCFullYear(), weeks53: num(wk) && Math.abs(wk - 53) < 0.01};
  });
}
const yy = y => String(y).slice(-2);

// The four columns on one basis, each with how to read a flow (a year's earnings) and a balance (at the year's end)
function columns(m, basis) {
  const P = periods(m); if (!P.length) return null;
  const li = P.map(p => !p.est).lastIndexOf(true); if (li < 0) return null;
  const fyCols = P.slice(li, li + 4);
  const lastEnd = new Date(P[li].end), mon = lastEnd.getUTCMonth();
  const cal = mon === 11 || (mon === 0 && lastEnd.getUTCDate() <= 7);
  if (basis === 'fy' || cal) {
    // a December year end: the same years either way, labelled as asked
    const pre = basis === 'cy' ? 'CY' : 'FY';
    return {cal, cols: fyCols.map(p => ({label: pre + yy(p.fy) + (p.est ? 'E' : 'A'), est: p.est, end: p.end, key: p.key,
      note: p.weeks53 ? `${pre}${yy(p.fy)} had 53 weeks: its earnings are scaled to 52 weeks (× 52/53).` : '',
      flow: (line, scale = true) => { const v = m.lines[line]?.[p.key]?.v; return num(v) ? v * (scale && p.weeks53 ? 52 / 53 : 1) : null; },
      bal: line => { const v = m.lines[line]?.[p.key]?.v; return num(v) ? v : null; }}))};
  }
  // Calendar years: the year each fiscal column mostly covers, built from every fiscal year that overlaps it
  const years = [...new Set(fyCols.map(p => new Date((p.start + p.end) / 2).getUTCFullYear()))];
  const cols = years.map(Y => {
    const a = Date.UTC(Y, 0, 1) - DAY, b = Date.UTC(Y, 11, 31);   // the year's days: (Dec 31 of the year before, Dec 31]
    const parts = P.map(p => ({p, d: Math.max(0, Math.min(b, p.end) - Math.max(a, p.start)) / DAY})).filter(x => x.d > 0.5);
    const covered = parts.reduce((s, x) => s + x.d, 0) >= (b - a) / DAY - 1;
    const est = parts.some(x => x.p.est);
    const mo = d => Math.max(1, Math.round(d / 30.44));
    const note = parts.length > 1 ? `CY${yy(Y)} = ${parts.map(x => `${mo(x.d)} month${mo(x.d) > 1 ? 's' : ''} of FY${yy(x.p.fy)}${x.p.est ? 'E' : ''}`).join(' + ')}, by days.` : '';
    const before = [...P].reverse().find(p => p.end <= b), after = P.find(p => p.end > b);
    return {label: 'CY' + yy(Y) + (est ? 'E' : 'A'), est, end: b, note,
      flow: line => { if (!covered) return null; let s = 0; for (const x of parts) { const v = m.lines[line]?.[x.p.key]?.v; if (!num(v)) return null; s += v * x.d / x.p.days; } return s; },
      bal: line => {
        const g = p => { const v = p && m.lines[line]?.[p.key]?.v; return num(v) ? v : null; };
        if (before && b - before.end < 8 * DAY) return g(before);
        if (!before || !after) return null;
        const x0 = g(before), x1 = g(after); if (!num(x0) || !num(x1)) return null;
        return x0 + (x1 - x0) * (b - before.end) / (after.end - before.end);
      }};
  });
  return {cal, cols};
}

const ratio = (a, b) => num(a) && num(b) ? (b > 0 ? a / b : false) : null;

// What a row's limit cell shows: a number per column when the limit is on the same measure as the row, else words
function limitOf(kind, co, terms, cet1Min) {
  const src = x => x ? {form: x.form, url: x.url, date: x.date} : null;
  // a page saved before the filings' limits were read (terms undefined): say so rather than "none"
  if (terms === undefined && kind !== 'bdc') return {label: {bank: 'Required', ins: 'Guideline max'}[kind] || 'Covenant', text: 'Not read yet: refresh the company', tip: 'This page was saved before the 10-Q and 10-K were read for leverage limits. Refresh to read them.'};
  if (kind === 'bank') {
    const r = terms?.bankReq;
    if (r) return {label: 'Required', v: r.v, unit: 'p', tip: (r.how === 'stated' ? 'The company\'s CET1 requirement including buffers, as its filing states it: ' : `4.5% minimum + ${r.scb ? 'stress capital buffer ' + (r.scb * 100).toFixed(1) + '%' : '2.5% conservation buffer'}${r.gsib ? ' + G-SIB surcharge ' + (r.gsib * 100).toFixed(1) + '%' : ''}, from the filing: `) + r.text, src: src(r)};
    if (num(cet1Min) && cet1Min >= 0.07) return {label: 'Required', v: cet1Min, unit: 'p', tip: 'The CET1 minimum with buffers the filing tags.'};
    return {label: 'Required', v: 0.07, unit: 'p', tip: 'The floor for any US bank: 4.5% minimum + 2.5% buffer. The filing didn\'t state the company\'s own requirement (stress capital buffer, G-SIB surcharge), which can be higher.'};
  }
  if (kind === 'bdc') {
    const b = terms?.bdc, floor = b?.floor ?? 2;
    return {label: '1940 Act max', v: 1 / (floor - 1), unit: 'x', tip: `Asset coverage must stay at or above ${Math.round(floor * 100)}% (${floor === 1.5 ? 'the reduced level the company has adopted' : 'the standard level'}), which caps debt at ${(1 / (floor - 1)).toFixed(1)}x equity.${num(b?.now) ? ` Asset coverage at the latest filing: ${Math.round(b.now * 100)}%.` : ''}`, src: src(b)};
  }
  if (kind === 'ins') {
    const p = terms?.pts;
    if (num(p?.limit)) return {label: 'Guideline max', v: p.limit, unit: 'x', tip: `Regulators' usual limit on premiums written to statutory surplus, as the filing states it: ${p.limitText}${num(p.now) ? ` The company reports ${p.now.toFixed(1)}x on statutory surplus; this row uses equity, which is larger.` : ''}`, src: src(p)};
    return {label: 'Guideline max', text: 'Not stated in the 10-K or 10-Q', tip: 'Regulators usually look for premiums of no more than about 3x statutory surplus; the filing doesn\'t state the limit.'};
  }
  const c = terms?.cov;
  if (!c) return {label: 'Covenant', text: 'None found in the 10-K or 10-Q', tip: 'The latest 10-K and 10-Q don\'t state a leverage or coverage covenant. The credit agreement itself (an exhibit) may set one.'};
  const words = [];
  if (c.lev) words.push(`debt ÷ EBITDA ≤ ${c.lev.v}x`);
  if (c.cover) words.push(`${/fixed charge/i.test(c.cover.text) ? 'fixed charge' : 'interest'} cover ≥ ${c.cover.v}x`);
  if (c.cap) words.push(`debt ÷ capital ≤ ${Math.round(c.cap.v * 100)}%`);
  const spring = x => (x?.springing ? ' Springing: tested only in the case the sentence describes.' : '') + (c.desc ? ` From ${c.desc.replace(/\s*[(,]?\s*(?:incorporated|filed as) .*$/i, '')}${c.date ? '' : ''}; a later amendment that doesn't restate the level leaves it as is.` : '');
  const tip = [c.lev, c.cover, c.cap].filter(Boolean).map(x => x.text + spring(x)).join(' … ');
  if (kind === 'std' && c.lev?.steps) return {label: 'Covenant max', text: `${c.lev.steps[0]}x now, stepping down to ${c.lev.steps.at(-1)}x`, tip: `The maximum steps down over time (${c.lev.steps.map(x => x + 'x').join(', then ')}), on the credit agreement's own definitions: ${c.lev.text}`, src: src(c)};
  if (kind === 'std' && c.lev) return {label: 'Covenant max', v: c.lev.v, unit: 'x', springing: !!c.lev.springing, tip: `On the credit agreement's own definitions of debt and EBITDA, which add back items, so not the same as the row above. ${c.lev.text}${spring(c.lev)}${c.cover ? ` Also ${words[1]}.` : ''}`, src: src(c)};
  if (kind === 'cap' && c.cap) return {label: 'Covenant max', v: c.cap.v, unit: 'p', tip: c.cap.text, src: src(c)};
  if (words.length) return {label: 'Covenant', text: words.join('; ') + (c.cover?.springing || c.lev?.springing ? ' (springing)' : ''), tip, src: src(c)};
  if (c.springFcc) return {label: 'Covenant', text: 'Springing fixed charge cover only', tip: c.springFcc.text + ' The level is in the credit agreement.', src: src(c)};
  if (c.none) return {label: 'Covenant', text: 'No financial covenants', tip: c.none, src: src(c)};
  if (c.unstated) return {label: 'Covenant', text: 'Level not stated in the filing', tip: c.unstated + ' The level is set in the credit agreement.', src: src(c)};
  return {label: 'Covenant', text: 'None found in the 10-K or 10-Q', tip: ''};
}

// basis: 'fy' or 'cy'. price: today's price in the statements' currency. ev: the capital structure's EV.
// kind: 'std' (EV/EBITDA, net debt/EBITDA), 'bank' (P/TBV, CET1), 'ins' (P/TBV, premiums ÷ equity),
// 'bdc' (P/NAV, debt ÷ equity), 'cap' (other financials: P/TBV, debt ÷ capital).
export function headMultiples(m, {price, ev, mcap = null, kind = 'std', terms, cet1Now = null, cet1Fy = null, cet1Min = null, listedOn = null}, basis = 'fy') {
  if (!m || !num(price) || price <= 0) return null;
  const C = columns(m, basis); if (!C) return null;
  const {cols} = C;
  const per = f => cols.map(c => f(c));
  // a year with a cash flow statement and no dividend line paid none
  const divs = c => c.flow('dividends', false) ?? (num(c.flow('cfo', false)) ? 0 : null);
  const dps = c => { const d = divs(c), s = c.flow('sharesDiluted', false); return d === 0 ? 0 : num(d) && num(s) && s > 0 ? Math.abs(d) / s : null; };
  const rows = [];
  // Where the per-share lines are missing (Berkshire reports them per Class A share), the same ratio from totals:
  // today's market cap ÷ the year's net income or tangible book value
  const tbv = c => { const e = c.bal('equity'); if (!num(e)) return null; return e - (c.bal('preferred') || 0) - (c.bal('goodwill') || 0) - (c.bal('intangibles') || 0); };
  if (kind === 'std') rows.push({id: 'ev', label: 'EV / EBITDA', unit: 'x', vals: per(c => ratio(ev, c.flow('ebitda'))), tip: 'Today\'s enterprise value (capital structure) ÷ the year\'s EBITDA'});
  else rows.push({id: 'tbv', label: kind === 'bdc' ? 'P / NAV' : 'P / TBV', unit: 'x', vals: per(c => ratio(price, c.bal('tbvps')) ?? ratio(mcap, kind === 'bdc' ? c.bal('equity') : tbv(c))), tip: `Today's price ÷ ${kind === 'bdc' ? 'net asset value' : 'tangible book value'} per share at the year's end (market cap ÷ the total where per-share figures aren't reported)`});
  // Berkshire: operating earnings, which leave out investment gains and losses (its letters, 2018 and 2025)
  if (m.lines.opEarnings && cols.some(c => num(c.flow('opEarnings', false)))) rows.push({id: 'pe', label: 'P / operating earnings', unit: 'x', vals: per(c => ratio(mcap, c.flow('opEarnings'))),
    tip: 'Today\'s market cap ÷ the year\'s operating earnings: net earnings without investment gains, losses and impairments, the measure Berkshire\'s letters use (2018, 2025). Reported years from the 10-K; the year in progress is the model\'s net income less this year\'s gains to date; later years the model\'s net income, which forecasts no gains'});
  else rows.push({id: 'pe', label: 'P / E', unit: 'x', vals: per(c => ratio(price, c.flow('eps')) ?? ratio(mcap, c.flow('netIncome'))), tip: 'Today\'s price ÷ the year\'s diluted EPS (market cap ÷ net income where EPS isn\'t reported per traded share)'});
  // years that ended before the listing paid their dividends to private owners: no yield on today's price
  const pre = c => num(listedOn) && num(c.end) && c.end < listedOn;
  const dv = per(c => { if (pre(c)) return null; const d = dps(c); return num(d) ? d / price : null; });
  const preNote = cols.some(pre) ? `. Years before the listing (${new Date(listedOn).toLocaleDateString('en-US', {month: 'short', year: 'numeric', timeZone: 'UTC'})}) show none: their dividends were distributions to the private owners` : '';
  rows.push({id: 'dy', label: 'Dividend yield', unit: 'p', vals: dv, tip: 'The year\'s dividends per share (common dividends ÷ diluted shares) ÷ today\'s price' + preNote + (dv.every(v => v === 0) ? '. The company pays no dividend and none is forecast.' : '')});
  // Free cash flow yields: levered to equity holders on market cap, unlevered (before after-tax interest) on EV
  if (kind === 'std') {
    // burdened by stock pay: SBC is a real cost that cash from operations adds back, so it comes off FCF
    const lf = c => { const f = c.flow('fcf'), b = c.flow('sbc'); return num(f) ? f - (num(b) ? b : 0) : null; }, intr = c => { const i = c.flow('interestExp'); return num(i) ? Math.abs(i) : 0; };
    rows.push({id: 'lfcf', label: 'LFCF yield', unit: 'p', vals: per(c => { const f = lf(c); return num(f) && num(mcap) && mcap > 0 ? f / mcap : null; }), tip: 'Levered free cash flow (cash from operations − capex − stock-based compensation, after interest) ÷ today\'s market cap'});
    rows.push({id: 'ufcf', label: 'UFCF yield', unit: 'p', vals: per(c => { const f = lf(c); return num(f) && num(ev) && ev > 0 ? (f + intr(c) * 0.75) / ev : null; }), tip: 'Unlevered free cash flow (levered FCF after stock-based compensation + interest expense × (1 − 25% tax)) ÷ today\'s enterprise value'});
  }
  // Leverage in each year, from the model's balance sheet
  let lev;
  if (kind === 'std') lev = {label: 'Net debt / EBITDA', unit: 'x', vals: per(c => { const nd = c.bal('netDebt'), e = c.flow('ebitda'); return num(nd) && num(e) ? (e > 0 ? nd / e : false) : null; }), tip: 'Net debt at the year\'s end (the model\'s estimate in estimate years; operating leases left out) ÷ the year\'s EBITDA. Below zero means net cash.'};
  else if (kind === 'bank') {
    // the reported year: the ratio filed at that year's end (10-K), else the latest filed ratio, dated
    const filed = c => [cet1Fy, cet1Now].find(x => num(x?.v) && x.end && Math.abs(t(x.end) - c.end) <= 10 * DAY) || (num(cet1Now?.v) ? {...cet1Now, off: true} : null);
    const mod = c => { const e = c.bal('fc_cet1Ratio') ?? c.bal('cet1Ratio'); return num(e) ? e : null; };
    lev = {label: 'CET1 ratio', unit: 'p', vals: per(c => mod(c) ?? (!c.est ? filed(c)?.v ?? null : null)),
      at: per(c => !c.est && mod(c) == null && filed(c)?.off ? cet1Now.end : null),
      tip: `Common equity tier 1 capital ÷ risk-weighted assets at the year's end. Estimate years follow the model: CET1 capital (tangible common equity) grows with earnings less dividends, risk-weighted assets with the balance sheet at today's density, and buybacks hold the ratio at its target (the latest reported ratio unless the research sets one).${num(cet1Now?.v) ? ` Latest reported: ${(cet1Now.v * 100).toFixed(1)}% at ${cet1Now.end}.` : ''}`};
  }
  else if (kind === 'ins') lev = {label: 'Premiums / equity', unit: 'x', vals: per(c => c.bal('fc_ptsRatio') ?? ratio(c.flow('premiumsWritten', false) ?? c.flow('premiums', false), c.bal('equity')) ?? null), tip: 'Net premiums written in the year ÷ shareholders\' equity at its end: how much business each dollar of capital carries'};
  else if (kind === 'bdc') lev = {label: 'Debt / equity', unit: 'x', vals: per(c => ratio(c.bal('debt'), c.bal('equity'))), tip: 'Debt ÷ net assets at the year\'s end, the model\'s path in estimate years'};
  else lev = {label: 'Debt / capital', unit: 'p', vals: per(c => { const d = c.bal('debt'), e = c.bal('equity'); return num(d) && num(e) && d + e > 0 ? d / (d + e) : null; }), tip: 'Debt ÷ (debt + equity) at the year\'s end'};
  const limit = limitOf(kind, null, terms, cet1Min);
  return {basis, cal: C.cal, cols: cols.map(c => ({label: c.label, est: c.est, note: c.note})), rows, lev, limit};
}
