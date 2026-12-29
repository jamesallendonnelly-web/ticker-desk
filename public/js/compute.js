// Everything a company page shows, worked out from the saved company in one pass (docs/tabs.md). It touches no page,
// storage or network, so it runs in a background worker (worker.js) and, where workers aren't available, on the page.
// Inputs that live on the device come in `o`: view ('5y' or 'all'), your forecast and DCF edits, the earnings calls
// read at build time and the company's adjusted figures (public/data/adjusted.json).
import {buildModel, valuation, claimsOf} from './model.js';
import {dcf, defaultCases} from './dcf.js';
import {buildFdso} from './fdso.js';
import {runChecks} from './checks.js';
import {reconcile, withDerived} from './asreported.js';
import {applyLayout, typeValuation, employeeLines} from './layouts.js';
import {withTranscripts} from './guidance.js';
import {retailSeries, kpiSources, retailKpisApply} from './retail.js';
import {conventions, periodLines} from './periods.js';
import {tieGaps, segModel, isTie, revenueConcept, flatSegments} from './segments.js';
import {forecast, extend, guideTargets, kpiSeries, oneOffSeries, groupInputs} from './forecast.js';
import {big, dateFmt} from './fmt.js';
import {headMultiples} from './hmult.js';
import {brkValue, opEarningsLines} from './brk.js';

const num = v => typeof v === 'number' && isFinite(v);
export const latestOutlook = deep => Object.values(deep?.outlooks || {}).filter(o => o.items?.length && o.kind !== 'IM').sort((a, b) => b.date.localeCompare(a.date))[0] || null;
export const segsOf = deep => flatSegments(deep?.segments);

export function computeCtx(co0, o = {}) {
  const view = o.view || '5y';
  const pxS = stmPrice(co0), fxr = pxS?.fx || null, co = fxr ? {...co0, price: pxS} : co0;
  // Transcripts in your Drive research and the earnings calls read at build time add the guidance and KPIs
  // given only on the call; your own transcripts come first
  const tr = [...(co.research?.transcripts || []), ...(o.calls || [])];
  const deep = tr.length ? {...(co.deep || {}), outlooks: withTranscripts(co.deep?.outlooks, tr)} : (co.deep || {});
  // The company's own statement tables correct or fill the standardized totals
  // (per-share rows shown only by class: the traded class's, Berkshire's B shares on BRK.B)
  const cls = (String(co.capital?.traded || '').match(/Class([A-Z])(?:Member)?$/) || [])[1];
  const rec = reconcile(withDerived(co.stm, co.type), deep.asRep, cls ? {cls} : {});
  const p = rec.stm, px = co.price, cur = p?.currency || px?.currency || 'USD';
  const type = co.type || 'standard';
  const fd = co.capital && px ? buildFdso(co.capital, px.last) : null;
  // A traded share class (Berkshire's B) with no fully diluted count built: the filing's own count may be in another
  // class's units (Berkshire reports Class A equivalents, 1,500 B each), so no market cap beats one 1,500x too small
  const shares = fd?.total > 0 ? {value: fd.total, basis: 'fully diluted, built here', date: fd.date} : (cls ? null : p?.shares);
  // Period conventions, then the forecast: estimate periods added to the statements, so every section reads them
  const cv = p ? conventions(p) : null;
  const fcRun = p ? runForecast(co, p, cv, type, deep, o) : null;
  const fc = fcRun?.why ? null : fcRun, fcWhy = fcRun?.why || '';
  const pE = fc ? extend(p, fc) : p;
  // One model on five years for valuation and the DCF; the tables can show every year
  const mv = pE ? buildModel(pE, {years: 5, financial: co.financial}) : null;
  const m = pE ? buildModel(pE, {years: view === 'all' ? 60 : 5, financial: co.financial}) : null;
  if (m) { m.fc = fc; m.cv = cv; m.held = p.held || []; m.restated = p.restated || []; m.proForma = p.proForma || null; periodLines(m, cv); }
  if (mv) { mv.fc = fc; mv.proForma = p.proForma || null; periodLines(mv, cv); }
  const val = mv ? valuation(mv, px?.last, shares, co.financial) : {};
  // Berkshire: the yardsticks its shareholder letters use (brk.js, docs/berkshire.md), from the figures read at build time
  const brk = co.brk && mv ? brkValue(co, {m: mv, shares: shares?.value, price: pxSameCur(co, p) ? px?.last : null, seg: segsOf(deep), rf: co.rf}) : null;
  // A company that listed with no 10-K yet: its prospectus years' dividends went to private owners before the
  // listing (Liftoff's pre-IPO recap distributions), so they make no yield on today's price
  const listedOn = (() => { const d = (co.stm?.fromProspectus || []).filter(x => x.form === '424B4').map(x => Date.parse(x.filed)).filter(num); return d.length ? Math.min(...d) : null; })();
  if (listedOn && mv?.latestKey && [...(mv.cols || [])].find(c => c.key === mv.latestKey)?.end < listedOn) val.divYield = null;
  let typeSecs = [], empRows = [], tv = {};
  if (m) {
    typeSecs = applyLayout(type, m, {reserves: co.ops?.reserves});
    // Headcount from each past 10-K's text, where the cover-page tag is missing
    const emp = m.lines.employees = m.lines.employees || {};
    for (const h of Object.values(deep.headcount || {})) { if (!h?.n || !h.period) continue;
      const a = m.allAnnual.find(x => Math.abs(Date.parse(x.end) - Date.parse(h.period)) < 20 * 86400000); if (a && !emp[a.key]) emp[a.key] = {v: h.n}; }
    empRows = employeeLines(m, co.ops?.employees);
    tv = typeValuation(type, m, val, px?.last, shares?.value, {capital: co.bankCapital?.head});
  }
  const dc = mv && !co.financial ? dcfCases(co, mv, shares, o.dcfEdits) : null;
  const dcfRes = dc ? {b: dcf(dc.cases.b), u: dcf(dc.cases.u), r: dcf(dc.cases.r)} : null;
  const ntm = mv ? ntmOf(co, mv, dc, dcfRes, deep) : null;
  const checks = m ? runChecks(m, {sym: co.sym, financial: co.financial, splits: p.splits, fdso: fd, val, price: px?.last, shares: shares?.value, research: co.research,
    dcf: dcfRes, dcfNetCash: dc?.ctx.netCash, dcfShares: dc?.ctx.shares, asRep: deep.asRep, asFixes: rec.fixes}) : [];
  if (m && segsOf(deep)) checks.push(...segChecks(co, m, segsOf(deep)));
  // Retail KPIs from the releases read so far, the latest 10-Q and 10-K, and the tagged store counts
  const kpis = retailKpisApply(type, co) ? retailSeries({releases: kpiSources(deep, co), facts: co.storeFacts || [], m, cik: co.entry?.cik}) : [];
  // Multiples by year for the header, on fiscal and calendar years (the page switches between them without a recount)
  const hk = type === 'bank' ? 'bank' : type === 'insurer' ? 'ins' : co.bdc ? 'bdc' : co.financial ? 'cap' : 'std';
  const ho = {price: pxSameCur(co, p) ? px?.last : null, ev: val.ev, mcap: val.mcap, kind: hk, terms: co.terms, listedOn, cet1Now: hk === 'bank' ? latestCet1(co, o.adj) : null, cet1Fy: hk === 'bank' ? co.bankCapital?.fy || null : null, cet1Min: co.bankCapital?.head?.cet1Min?.v};
  // Berkshire's header P/E on operating earnings, the letters' measure (2018, 2025), not GAAP net income with its gains
  if (brk) opEarningsLines(mv, brk);
  const hm = mv && num(val.mcap) ? {fy: headMultiples(mv, ho, 'fy'), cy: headMultiples(mv, ho, 'cy')} : null;
  return {co: co0, px: co.price, fx: fxr, p, m, mv, val, cur, fd, shares, type, deep, typeSecs, empRows, tv, ntm, dc, dcfRes, checks, kpis, fc, cv, fcWhy, tr, hm, brk};
}

// ---------- NTM: your numbers, then the company's guidance, then the Base case ----------
function ntmOf(co, m, dc, dcfRes, deep) {
  const L = n => m.lines[n]?.[m.latestKey]?.v;
  const out = {};
  // Your numbers count only when they're in the same currency as the statements
  const r = (co.research?.ntmCurrency || 'USD') === (co.stm?.currency || 'USD') ? co.research?.ntm : null;
  const rAdj = /adjust|non-gaap|core|operating/i.test(co.research?.ntmBasis || ''), rFy = (co.research?.ntmBasis || '').match(/\bFY\s?(?:20)?(\d{2})E?\b/i);
  if (r) for (const k of ['revenue', 'ebit', 'eps', 'ebitda', 'fcf']) if (num(r[k])) out[k] = {v: r[k], src: co.research.ntmBasis ? 'your model' : 'your numbers', adj: rAdj, srcLabel: rFy ? `your FY${rFy[1]}E` : null};
  // Guidance for the fiscal year in progress (or the next one, late in the year), midpoint
  const fyNow = (m.allAnnual.at(-1)?.fy || 0) + 1;
  const o = latestOutlook(deep);
  if (o) for (const it of o.items) {
    if (it.unit !== '$' || it.period?.kind !== 'FY' || !(it.period.year === fyNow || it.period.year === fyNow + 1)) continue;
    const key = {revenue: 'revenue', opIncome: 'ebit', adjOpIncome: 'ebit', eps: 'eps', adjEps: 'eps', ebitda: 'ebitda', adjEbitda: 'ebitda', fcf: 'fcf'}[it.metric];
    if (!key || out[key]) continue;
    out[key] = {v: (it.low + it.high) / 2, src: `guidance midpoint, FY${String(it.period.year).slice(-2)}`, guide: true, adj: /^adj/.test(it.metric)};
  }
  // The forecast model's next four quarters (or next fiscal year when there are no quarters)
  const fc = m.estQuarters?.length >= 4 ? m.estQuarters.slice(0, 4) : m.estAnnual?.length ? [m.estAnnual[0]] : [];
  if (fc.length) {
    const S = n => { const vs = fc.map(q => m.lines[n]?.[q.key]?.v); return vs.every(num) ? vs.reduce((a, b) => a + b, 0) : null; };
    const src = fc.length === 4 ? `model, ${fc[0].label}–${fc[3].label}` : `model, ${fc[0].label}`;
    for (const [k, n] of [['revenue', 'revenue'], ['ebit', 'opIncome'], ['eps', 'eps'], ['ebitda', 'ebitda'], ['fcf', 'fcf']]) if (!out[k] && num(S(n))) out[k] = {v: S(n), src, est: true};
  }
  if (dcfRes) {
    const y = dcfRes.b.yrs[0];
    if (!out.revenue) out.revenue = {v: y.rev, src: 'Base case, year 1', est: true};
    if (!out.ebit) out.ebit = {v: y.rev * y.m, src: 'Base case, year 1', est: true};
    if (!out.eps && num(L('eps')) && L('eps') > 0 && num(L('opIncome')) && L('opIncome') > 0) out.eps = {v: L('eps') * (out.ebit.v / L('opIncome')), src: 'LTM EPS × Base-case EBIT growth', est: true};
  }
  return out;
}
// ---------- forecast model ----------
export const FC_TYPES = new Set(['standard', 'retail', 'restaurant', 'bank', 'insurer', 'reit', 'oilgas', 'refiner', 'mining', 'steel']);
// Which engine: banks, P&C insurers and BDCs have their own; every other company (an exchange or a card network
// that SEC codes as financial included) runs the standard three-statement engine
const fcKind = (co, type) => type === 'bank' ? 'bank' : type === 'insurer' ? 'ins' : co.bdc ? 'bdc' : 'std';
// The share price can retire shares only when it is quoted in the statements' currency (an ADR quoted in dollars
// against yen statements, Nintendo's, is in another currency and on another share basis)
// A share price quoted in another currency than the statements (GFL: US dollars against Canadian dollar statements),
// converted at FRED's latest rate, so market cap, EV, the multiples and the forecast's buybacks are in one currency.
// The price as quoted when the currencies match or no rate was found.
export function stmPrice(co) {
  const px = co?.price, to = co?.stm?.currency, from = px?.currency || 'USD', fx = co?.fx;
  if (!px || !to || from === to || !fx || fx.to !== to || fx.from !== from || !num(fx.rate) || fx.rate <= 0 || !num(px.last)) return px;
  const k = x => num(x) ? x * fx.rate : x;
  return {...px, last: k(px.last), hi52: k(px.hi52), lo52: k(px.lo52), currency: to, quoted: {last: px.last, currency: from}, fx};
}
export const pxSameCur = (co, p) => (co.price?.currency || 'USD') === (p?.currency || 'USD');
// The latest CET1 ratio: the filings' (tagged, or read from a 10-Q's text) or the company's own supplement's, whichever is newer
export function latestCet1(co, adj) {
  const bc = co.bankCapital, a = adj?.cet1;
  const xs = [num(bc?.head?.cet1?.v) ? {v: bc.head.cet1.v, end: bc.date, from: bc.form || 'filing'} : null,
    num(bc?.cet1Text?.v) ? {v: bc.cet1Text.v, end: bc.cet1Text.end, from: bc.cet1Text.form || '10-Q', text: true} : null,
    num(a?.v) && a.end ? {v: a.v, end: a.end, from: 'financial supplement'} : null].filter(Boolean);
  return xs.sort((x, y) => (y.end > x.end ? 1 : y.end < x.end ? -1 : 0))[0] || null;
}
function runForecast(co, p, cv, type, deep, o = {}) {
  if (!FC_TYPES.has(type) || !cv?.future?.length) return null;
  try {
    const m0 = buildModel(p, {years: 60, financial: co.financial});
    periodLines(m0, cv);
    const spec = co.research?.model || null, kind0 = fcKind(co, type);
    const run = kind => forecast(p, m0, cv, {kind, price: pxSameCur(co, p) ? co.price?.last : null, spec, overrides: o.fcEdits || {},
      guide: kind === 'std' || kind === 'bank' ? guideTargets(latestOutlook(deep)) : [], kpis: spec?.build ? kpiSeries(co.research?.kpis, spec.build.kpi) : null, adjActual: spec?.adjKpi ? kpiSeries(co.research?.kpis, spec.adjKpi)?.volume : null, cet1: latestCet1(co, o.adj)?.v, intangAmortQ: (a => num(a) ? a * 1e6 : null)(o.adj?.quarters?.at(-1)?.amort), oneOffs: oneOffSeries(deep?.asRep || co.deep?.asRep, spec), oneOffLabel: spec?.oneOffLabel});
    const r = run(kind0);
    // A group that is mostly not insurance (Berkshire) runs the group engine: underwriting, investment income and the
    // operating businesses each on their own driver, the balance sheet from the segment note's groups
    if (kind0 === 'ins' && r?.why && /premium/i.test(r.why)) {
      const g = forecast(p, m0, cv, {kind: 'grp', price: pxSameCur(co, p) ? co.price?.last : null, spec, overrides: o.fcEdits || {}, grp: groupInputs(segsOf(deep))});
      if (g && !g.why) return {...g, insFallback: r.why};
      const s = run('std'); if (s && !s.why) return {...s, insFallback: r.why}; }
    return r;
  } catch (e) { console.warn('forecast', e); return null; }
}

// The three cases on five years of history and fully diluted shares, with this device's edits on top
export function dcfCases(co, m, sh, saved = null) {
  const L = n => m.lines[n]?.[m.latestKey]?.v;
  if (!num(L('revenue')) || !sh?.value) return null;
  // A cost of equity stated in your research's valuation rows ("Cost of equity 11%"), when it's above the 10% hurdle
  const coeRow = (co.research?.valuation || []).find(x => /cost of equity|discount rate|\bWACC\b|hurdle/i.test(x.label || ''));
  const coeM = coeRow && String(coeRow.value).match(/(\d+(?:\.\d+)?)\s*%/);
  const ctx = {rf: co.rf, netCash: -claimsOf(m).net, shares: sh.value, costOfEquity: coeM ? +coeM[1] / 100 : null};
  const defs = defaultCases(m, ctx);
  const cases = {b: {...defs.b, ...(saved?.b || {})}, u: {...defs.u, ...(saved?.u || {})}, r: {...defs.r, ...(saved?.r || {})}};
  for (const k of 'bur') Object.assign(cases[k], {rev0: defs.b.rev0, margin0: defs.b.margin0, netCash: ctx.netCash, shares: ctx.shares, ic0: defs.b.ic0});
  return {cases, defs, ctx};
}

// Checks: segments plus reconciling items add up to the consolidated figure the company tags, and that
// figure matches the income statement. Gaps are flagged, never plugged.
export function segChecks(co, m, seg) {
  const out = [], main = seg.main;
  if (!main || seg.one || main.basis.length < 2) return out;
  const g = tieGaps(main), fmtB = v => (v < 0 ? "−" : "") + big(Math.abs(v));
  const lab = x => `${x.label}, ${x.per === 'Q' ? 'quarter to ' : 'year to '}${dateFmt(x.end)}: segments ${fmtB(x.sum)} vs ${fmtB(x.total)} consolidated`;
  if (g.tested) out.push({id: 'segtie', label: 'Segments plus reconciling items add up to the consolidated revenue and profit the company tags', status: g.length ? 'flag' : 'pass', tested: g.tested, rule: 'within 0.5%', bad: g.map(lab), note: ''});
  const sm = segModel(co.stm, main, {all: true});
  // Insurers report premiums earned by segment; the income statement total adds investment income, so no match is expected
  const rc = sm ? revenueConcept(main, sm.P, m.lines.revenue, seg.revenue) : seg.revenue;
  if (sm && rc && !/Premium/.test(rc)) {
    const t = isTie(main, rc, sm.P, m.lines.revenue);
    if (t.tested) out.push({id: 'segis', label: 'Consolidated segment revenue matches revenue on the income statement', status: t.length ? 'flag' : 'pass', tested: t.tested, rule: 'within 0.5%',
      bad: t.map(x => `${x.key}: ${fmtB(x.seg)} in the segment note vs ${fmtB(x.is)} on the income statement`), note: 'Banks and insurers often use a different revenue line in the segment note (net of interest expense, or premiums only).'});
  }
  return out;
}
