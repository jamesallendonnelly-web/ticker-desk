// The Valuation tab: value, the Value review for Berkshire, the model and its drivers, the EPS bridge and the DCF.
import {adjustedNow} from './data.js';
import {TAX} from './model.js';
import {dcf, impliedGrowth, impliedRate, impliedMargin, growthGrid, justifiedMultiple, HURDLE} from './dcf.js';
import {TYPE_NAME} from './layouts.js';
import {epsBridge, bridgeSVG} from './bridge.js';
import {MINUS, f0, f1, f2, short, fmt, dateFmt} from './fmt.js';
import {AT_LABELS, OP_KEYS, PRE_LABELS} from './brk.js';
import {stmPrice, FC_TYPES, segsOf, pxSameCur} from './compute.js';
import {DRIVERS, drvFor, SRC as SRC_NAME} from './forecast.js';
import {$, FMT, esc, num, salesOnly, segBlock, shareFmt, store} from './ui.js';
import {st} from './state.js';

// The company's own adjusted EPS over the last four reported quarters (public/data/adjusted.json), when it has them
function ltmAdjEps(co, m) {
  const a = adjustedNow()?.[co.sym]; if (!a?.quarters?.length || !m?.quarters) return null;
  const qa = m.quarters.filter(q => !q.est).slice(-4); if (qa.length < 4) return null;
  const xs = qa.map(q => a.quarters.find(x => Math.abs(Date.parse(x.end) - Date.parse(q.end)) < 20 * 864e5)?.adjEps);
  return xs.every(num) ? xs.reduce((s, v) => s + v, 0) : null;
}
// Reported segment revenue and profit under the Model, so the consolidated estimates can be read against
// the mix. The forecast itself runs on the consolidated lines; segments aren't estimated.
function modelSegs(ctx) {
  const seg = segsOf(ctx.deep), main = seg?.main;
  if (!ctx.m || !main || seg.one || main.basis.length < 2) return '';
  const body = segBlock(ctx, main, {id: 'ms', all: false, isLines: true, only: ['revenue', 'profit']});
  return body ? `<h3>By segment, as reported</h3><p class="note">${main.basis.length} reportable segments. The estimates above run on the consolidated lines; segments aren't estimated separately. <a href="#seg" data-sec="seg">Full segment detail</a></p>${body}` : '';
}
export function modelSection(ctx) {
  const {co, m, fc, cv, cur, type, fcWhy} = ctx;
  const per = cv ? periodSummary(cv, m) : '';
  const segs = modelSegs(ctx);
  if (!fc) {
    const why = fcWhy ? esc(fcWhy) : !FC_TYPES.has(type) ? `Estimates for ${esc(TYPE_NAME[type] || 'this kind of company').toLowerCase()}s need their own model (reserves and benefits run decades out), which isn't built yet.` : 'Not enough reported history to build estimates yet.';
    return `<section id="mdl"><h2>Model</h2><p class="note">${why}</p>${segs}${per}</section>`;
  }
  const D = fc.drivers, years = fc.aPer, kind = fc.kind || 'std', bank = kind === 'bank';
  const rows = DRIVERS.filter(([k, , , w]) => D.val[k] && drvFor(w, kind, !!D.build) && !(k === 'g' && D.build) && !(k === 'gm' && !num(D.val.gm?.[years[0].fy]) ));
  const cellIn = (k, u, fy) => {
    const v = D.val[k]?.[fy], s = D.src[k]?.[fy] || 'C', note = D.note[k]?.[fy] || '';
    const shown = u === '%' ? (v * 100).toFixed(1) : num(v) ? v.toFixed(2) : '';   // 'x' and per-share drivers as typed
    return `<td class="est"><input class="drv" inputmode="decimal" data-k="${k}" data-fy="${fy}" data-u="${u}" value="${esc(shown)}" aria-label="${esc(k)} ${fy}" title="${esc(SRC_NAME[s] + (note ? ': ' + note : ''))}"><sup class="src">${esc(s)}</sup></td>`;
  };
  const head = `<th scope="col" class="corner">Driver</th>${years.map(a => `<th scope="col" class="est">${esc(a.label)}</th>`).join('')}`;
  const body = rows.map(([k, label, u]) => `<tr><th scope="row">${esc(label)}${u === '%' ? ', %' : ''}</th>${years.map(a => cellIn(k, u, a.fy)).join('')}</tr>`).join('');
  // Outputs: the last reported year, then the estimate years
  const lastA = m.allAnnual.at(-1);
  const outCols = [...(lastA ? [lastA] : []), ...(m.ltm ? [m.ltm] : []), ...years];
  const OUT = {
    bank: [['Revenue (NII + fees)', 'bankRev', 'm'], ['Net interest income', 'nii', 'm'], ['Provision for credit losses', 'provision', 'm'], ['Net income to common', 'netIncome', 'm'], ['Diluted EPS', 'eps', 'ps'],
       ['ROTCE', 'rotce', 'pct'], ['Tangible book per share', 'tbvps', 'ps'], ['CET1 ratio (≈ TCE ÷ RWA)', 'fc_cet1Ratio', 'pct'], ['Buybacks', 'buybacks', 'm'], ['Loans', 'loans', 'm'], ['Deposits', 'deposits', 'm']],
    bdc: [['Total investment income', 'revenue', 'm'], ['Net investment income (NII)', 'netInvIncome', 'm'], ['NII per share', 'fc_niiPs', 'ps'], ['Distributions', 'dividends', 'm'],
       ['NII ÷ distributions (coverage)', 'fc_divCover', 'x'], ['Net income (NII + gains or losses)', 'netIncome', 'm'], ['NAV per share', 'fc_navPs', 'ps'], ['Debt ÷ equity', 'fc_debtToEquity', 'x'],
       ['Portfolio', 'fc_portfolio', 'm'], ['ROE', 'roe', 'pct'], ['ROTCE', 'rotce', 'pct']],
    ins: [['Premiums earned', 'premiumsEarned', 'm'], ['  growth', 'nepYoY', 'pct'], ['Combined ratio', 'combinedRatio', 'pct'], ['Underwriting income', 'uwIncome', 'm'], ['Net investment income', 'netInvIncome', 'm'],
       ['Net income to common', 'netIncome', 'm'], ['Diluted EPS', 'eps', 'ps'], ['ROE', 'roe', 'pct'], ['ROTCE', 'rotce', 'pct'], ['Book value per share', 'bvps', 'ps'],
       ['Premiums earned ÷ equity', 'fc_ptsRatio', 'x'], ['Buybacks', 'buybacks', 'm'], ['Dividends', 'dividends', 'm'], ['Investments', 'investments', 'm']],
    grp: [['Premiums earned', 'premiumsEarned', 'm'], ['Combined ratio', 'combinedRatio', 'pct'], ['Underwriting income', 'uwIncome', 'm'], ['Investment income', 'fc_invIncome', 'm'],
       ['Operating businesses\' revenue', 'fc_opsRevenue', 'm'], ['Operating businesses\' pretax earnings', 'fc_opsPretax', 'm'], ['Equity-method earnings', 'equityIncome', 'm'],
       ['Net income to common', 'netIncome', 'm'], ['EPS', 'eps', 'ps'], ['ROE', 'roe', 'pct'], ['Buybacks', 'buybacks', 'm'], ['Treasury bills and fixed maturities', 'fc_grpBills', 'm'], ['Stocks', 'fc_grpEquities', 'm']],
    std: [['Revenue', 'revenue', 'm'], ['  growth', 'revenueYoY', 'pct'], ['  growth, same number of days', 'revenueYoYSame', 'pct'], ['EBIT', 'opIncome', 'm'], ['  margin', 'opMargin', 'pct'], ['Net income to common', 'netIncome', 'm'], ['Diluted EPS', 'eps', 'ps'],
       ['Free cash flow', 'fcf', 'm'], ['Buybacks', 'buybacks', 'm'], ['Net debt', 'netDebt', 'm'], ['ROIC', 'roic', 'pct'], ['Diluted shares', 'sharesDiluted', 'sh']],
  }[kind];
  if (type === 'reit' && kind === 'std') OUT.splice(7, 0, ['FFO', 'ffo', 'm'], ['FFO per share', 'ffoPerShare', 'ps']);
  if (D.build && kind === 'std') OUT.splice(1, 0, [D.build.label || 'Volume', 'fc_volume', 'int']);
  const oc = (n, f, k) => { const c = m.lines[n]?.[k]; if (!c || !num(c.v)) return '<td class="gap">—</td>'; return `<td class="${c.e ? 'est' : 'calc'}${c.v < 0 ? ' neg' : ''}">${(FMT[f] || FMT.m)(c.v)}</td>`; };
  const outTab = `<div class="tw"><table class="st"><thead><tr><th scope="col" class="corner">${esc(cur)}</th>${outCols.map(c => `<th scope="col"${c.est ? ' class="est"' : ''}>${esc(c.label)}</th>`).join('')}</tr></thead><tbody>
    ${OUT.map(([l, n, f]) => Object.keys(m.lines[n] || {}).length ? `<tr><th scope="row">${esc(l)}</th>${outCols.map(c => oc(n, f, c.key)).join('')}</tr>` : '').join('')}</tbody></table></div>`;
  // Ties: the balance-sheet check and the cash check in every estimate period
  // The model's own periods: estimate quarters, and years with no reported quarter in them. A year that mixes reported
  // and estimate quarters carries whatever its reported quarters don't explain (restricted cash, say), shown apart.
  const qKeys = new Set(fc.qPer.map(q => q.key));
  const mixed = fc.quarterly ? years.filter(a => a.j < 3 && [1, 2, 3, 4].some(q => !qKeys.has(`Q${q}-${a.fy}`))) : [];
  const ks = m.estPeriods.map(x => x.key).filter(k => !mixed.some(a => a.key === k)), worst = (n, kk = ks) => Math.max(0, ...kk.map(k => Math.abs(m.lines[n]?.[k]?.v ?? 0)));
  const bc = worst('balanceCheck'), cc = worst('cashCheck'), mc = worst('cashCheck', mixed.map(a => a.key));
  const tie = `<p class="note"><b>${bc < 1 && cc < 1 ? 'Ties in every estimate period.' : 'Does not tie: check the inputs.'}</b> Assets − liabilities − equity is ${bc < 1 ? 'zero' : fmt.money(bc)} in all ${ks.length} estimate periods, and each period's change in cash equals cash from operations, investing and financing${cc < 1 ? '' : ' (off by up to ' + fmt.money(cc) + ')'}.${mc >= 1 ? ` ${esc(mixed.map(a => a.label).join(' and '))} also holds reported quarters, whose own filings leave ${fmt.money(mc)} of the change in cash outside the three sections (restricted cash or exchange rates); the estimate quarter adds nothing to it.` : ''} Cash is never a plug: it comes out of the cash flow statement${bank ? ', with cash held at its usual share of assets, extra funding put into securities and any gap borrowed' : kind === 'bdc' ? ', with investment purchases and borrowing set by the leverage target' : kind === 'ins' ? ', with what operations leave after dividends and buybacks invested' : kind === 'grp' ? ', with what operations leave after capex, buybacks and dividends put into Treasury bills, as investing cash flow' : `, and a revolver draws only if cash would fall below ${fmt.money(fc.minCash)}`}.</p>`;
  const q0 = fc.qPer[0], qN = fc.qPer.at(-1);
  const span = `${q0 ? `Quarters ${esc(q0.label)} to ${esc(qN.label)}, then ` : ''}fiscal years ${esc(years[0].label)} to ${esc(years.at(-1).label)}.`;
  const policy = {
    bank: `Buybacks keep CET1 at its target: CET1 capital is taken as tangible common equity, and risk-weighted assets as a fixed share of assets (${fmt.pct(fc.density)}) from the latest reported ratio. Credit costs: provision = net charge-offs + the change in the allowance. ${fc.feeFlat ? 'Noninterest income has been too uneven by quarter to show a steady pattern, so each quarter gets the prior year\'s fees per day, grown.' : fc.feeSeasonal ? `Each quarter's noninterest income is the prior year's per day, grown, times the quarter's seasonal index from the typical years of the last three (${fc.feeSeasonal.map((v, i) => 'Q' + (i + 1) + ' ' + v.toFixed(2)).join(', ')}), so a one-off gain doesn't repeat.` : ''}`,
    bdc: `The portfolio is total assets less cash, and earns its yield on the average balance; interest runs on average debt, and fees and operating costs (management and incentive fees, excise tax) on the average portfolio. Net income = NII + net gains or losses, so NAV moves with income less distributions. Purchases size the portfolio so debt ÷ equity stays at target and cash at ${fmt.pct(fc.cashRatio)} of assets; as in BDC filings, purchases are operating cash flows and borrowing is financing. Share count held flat (no issuance below or above NAV assumed).`,
    ins: `Losses and underwriting expenses run at their ratios to premiums earned, with each quarter's usual offset so catastrophe seasons carry through. Reserves, unearned premiums and other balances move with premiums in cash from operations; cash stays at ${fmt.pct(fc.cashRatio)} of assets and the rest is invested at the investment yield. Other revenue (fees, service revenue, realized gains) runs at ${fmt.pct(fc.oRev)} of premiums and other expense at ${fmt.pct(fc.oExp)}. Buybacks return equity above what premiums ÷ equity needs; premiums written = earned + the change in unearned premiums.`,
    grp: `Three blocks, each on its own driver. Insurance: premiums earned grow, and losses and underwriting expenses run at their ratios to premiums; the loss ratio fades so the combined ratio reaches Berkshire's 20-year average by the fourth year, the through-the-cycle level its letters judge underwriting by (2015, 2025). Investment income: the investment yield on the average pile of cash, Treasury bills, fixed maturities and stocks. The operating businesses (everything but insurance, investment income and equity-method earnings): their revenue grows, and their pretax margin, after their own interest and the group's corporate costs, holds. Equity-method earnings run at ${fmt.money(fc.grp?.eqInc)} a year, the median of the last three years, so one year's impairment doesn't set them. Investment gains and losses aren't forecast, so estimates are operating earnings, and stocks stay at their latest fair value, moving only with equity-method earnings. Buybacks hold at the last twelve months' pace. Insurance reserves move with premiums, and the businesses' other assets and liabilities with their revenue; PP&E and the other fixed assets grow by capex less D&A; debt and deferred taxes hold. ${fc.grp?.fromSeg ? 'The opening pieces of the balance sheet come from the segment note\'s balance sheet by group.' : ''} Each quarter is its year's run rate by days (no seasonal pattern).`,
    std: `Interest runs on average debt and cash for each period, re-solved each quarter. ${fc.hasMats ? `Debt repays on the maturity schedule in the latest 10-K${fc.refinance ? ' and is refinanced as it comes due' : ''}.` : 'No maturity schedule is tagged, so debt stays flat unless cash falls short.'} ${fc.seasonFlat ? 'Quarterly revenue has been too uneven over the last three years to show a steady seasonal pattern, so each quarter gets the prior year\'s revenue per day, grown; margins carry each quarter\'s usual gap to its year.' : fc.seasonal ? `Each quarter's revenue is the prior year's revenue per day, grown, times that quarter's seasonal index (its revenue per day against its year's, averaged over the typical years of the last three, leaving out any year that strays from the usual pattern: ${fc.seasonal.map((v, i) => 'Q' + (i + 1) + ' ' + v.toFixed(2)).join(', ')}); margins carry each quarter's usual gap to its year, averaged the same way.` : 'Each quarter\'s revenue grows from the same quarter a year earlier, per day.'} Working capital moves with revenue (or cost of revenue) against the same quarter a year earlier, so seasonality carries through. D&A runs on the opening PP&E and intangibles, and capex adds to PP&E.${pxSameCur(co, co.stm) ? '' : ` The share price is quoted in ${esc(co.price?.currency || 'USD')}, apart from the ${esc(co.stm?.currency || '')} statements, so buybacks are counted at their cash cost and the share count is held flat.`}${type === 'reit' ? ' FFO adds real estate D&A back to net income; estimates assume no property sales or impairments.' : ''}`,
  }[kind];
  return `<section id="mdl"><h2>Model</h2>
    <p class="note">${span} Every statement, ratio, chart, multiple and ROIC or ROE figure on this page includes these columns, marked E.</p>
    <h3>Drivers</h3><p class="note">Type over any driver to change it; everything re-runs. Letters show where each number comes from: <b>Y</b> your numbers, <b>G</b> company guidance, <b>U</b> edited by you, <b>C</b> Claude's estimate. Hover or long-press a cell for the reason.</p>
    <div class="tw"><table class="st drvt"><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table></div>
    <div class="views"><button type="button" id="drvreset">Reset my edits</button></div>
    ${co.research?.model?.notes?.length ? `<ul class="rlist">${co.research.model.notes.map(n => `<li>${esc(n)}</li>`).join('')}</ul>` : ''}
    <h3>What the drivers give</h3>${outTab}${tie}<p class="formula">${policy}</p>${kind === 'std' ? marketTie(co, m, years) : ''}${segs}${per}</section>`;
}
// Market share the estimates imply: each market grows at its stated rate from its size year, and the company's share
// moves with its estimate revenue against the revenue in the share year (so a share built on one segment stays on that basis)
function marketTie(co, m, years) {
  const ms = (st.MARKET[co.sym]?.markets || []).filter(x => num(x.size) && x.size > 0 && num(x.share) && x.share > 0 && num(x.shareYear)).slice(0, 3);
  if (!ms.length) return '';
  const revOf = fy => m.lines.revenue?.['FY' + fy]?.v;
  const cols = [...new Set([ms[0].shareYear, ...years.map(a => a.fy)])];
  const rows = ms.map(x => { const r0 = revOf(x.shareYear), g = num(x.growth) ? x.growth : 0;
    if (!num(r0) || r0 <= 0) return '';
    const cell = fy => { const r = revOf(fy); if (!num(r)) return '<td class="gap">—</td>'; const sh = x.share * (r / r0) / Math.pow(1 + g, fy - x.shareYear);
      return `<td class="${fy > x.shareYear ? 'est' : 'calc'}">${shareFmt(sh)}</td>`; };
    return `<tr><th scope="row">${esc(x.name)}<span class="yr">${num(x.growth) ? 'market +' + fmt.pct1(x.growth) + ' a year' : 'market held flat (no growth figure)'}</span></th>${cols.map(cell).join('')}</tr>`; }).join('');
  if (!rows) return '';
  return `<h3>Market share the estimates imply</h3><div class="tw"><table class="st"><thead><tr><th scope="col" class="corner">Market</th>${cols.map(fy => `<th scope="col"${fy > ms[0].shareYear ? ' class="est"' : ''}>${fy}${fy > ms[0].shareYear ? 'E' : ''}</th>`).join('')}</tr></thead><tbody>${rows}</tbody></table></div>
    <p class="note">Starts from each market's size and share in the Market section, grows the market at its stated rate, and moves the share with estimate revenue. A share that climbs fast is a check on the revenue drivers.</p>`;
}
// Period lengths and what they do to comparisons
function periodSummary(cv, m) {
  const ys = cv.years.slice(-6), fut = cv.future.slice(0, 3);
  const cols = [...ys.map(y => ({label: y.label, days: y.days, extra: y.extra})), ...fut.map(f => ({label: f.fy + 'E', days: f.days, extra: f.extra, est: true}))];
  const tab = `<div class="tw"><table class="st"><thead><tr><th scope="col" class="corner">Fiscal year</th>${cols.map(c => `<th scope="col"${c.est ? ' class="est"' : ''}>${esc(c.label)}</th>`).join('')}</tr></thead><tbody>
    <tr><th scope="row">Days</th>${cols.map(c => `<td class="${c.est ? 'est' : 'calc'}">${c.days}</td>`).join('')}</tr>
    ${cv.kind === 'weekly' ? `<tr><th scope="row">Weeks</th>${cols.map(c => `<td class="${c.est ? 'est' : 'calc'}${c.extra ? ' hp2' : ''}">${f0.format(c.days / 7)}</td>`).join('')}</tr>` : ''}</tbody></table></div>`;
  const extra = cv.kind === 'weekly'
    ? (cv.extraYears.length || cv.futureExtra.length ? ` 53-week years: ${[...cv.extraYears, ...cv.futureExtra.map(x => x + 'E')].join(', ')}. An extra week adds about 1.9% to that year's sales (about 7.7% to its quarter) and makes the next year's growth look weaker by the same amount, so the IS shows growth on the same number of days and revenue per week.` : ' No 53-week year in the history shown.')
    : ' Growth on the same number of days takes out the leap day and the 90 vs 92-day quarters.';
  return `<h3>Period conventions</h3><p class="note">${esc(cv.text)}${esc(extra)}</p>${tab}`;
}
export function wireModel(co) {
  document.querySelectorAll('input.drv').forEach(inp => inp.addEventListener('change', () => {
    const x = parseFloat(inp.value.replace(/[,%\s]/g, '')); const ov = store.get('fc:' + co.sym, {}); const k = inp.dataset.k, fy = inp.dataset.fy;
    if (num(x)) (ov[k] = ov[k] || {})[fy] = inp.dataset.u === '%' ? x / 100 : x; else if (ov[k]) delete ov[k][fy];
    store.set('fc:' + co.sym, ov); st.redraw();
  }));
  $('#drvreset')?.addEventListener('click', () => { store.set('fc:' + co.sym, {}); st.redraw(); });
}

// ---------- Berkshire: valued the way its shareholder letters value it (brk.js, docs/berkshire.md) ----------
// Every money figure in billions, every per-share figure per Class B share; each table names the letters it follows
const bB = v => v === 0 ? '–' : num(v) ? (v < 0 ? MINUS : '') + '$' + f1.format(Math.abs(v) / 1e9) + 'B' : '—';
const bPs = v => num(v) ? (v < 0 ? MINUS : '') + '$' + f0.format(Math.abs(v)) : '—';
const cPs = v => num(v) ? (v < 0 ? MINUS : '') + '$' + f2.format(Math.abs(v)) : '—';
const cite = ys => `<span class="cite">letters ${ys}</span>`;
export function brkSection(ctx) {
  const v = ctx.brk, parts = [];
  const head = v.cols.map(c => `<th scope="col"${c.ltm ? ' class="ltm"' : ''}>${esc(c.label)}</th>`).join('');
  const row = (label, vals, f = bB, cls = '') => `<tr${cls ? ` class="${cls}"` : ''}><th scope="row" class="lft">${label}</th>${vals.map(x => `<td${cls === 'total' ? ' class="calc"' : ''}>${f(x)}</td>`).join('')}</tr>`;
  // 1. Operating earnings by business
  const fcfs = v.cols.map(c => { const x = ctx.m?.lines.fcf?.[c.ltm ? 'LTM' : c.key]?.v; return num(x) ? x : null; });
  const opRows = OP_KEYS.map(k => row(esc(AT_LABELS[k]), v.at[k])).join('')
    + row('Operating earnings', v.at.op, bB, 'total') + row('Per B share', v.opPs, x => num(x) ? '$' + f2.format(x) : '—', 'total')
    + row(esc(AT_LABELS.gains), v.at.gains) + row(esc(AT_LABELS.impair), v.at.impair) + row('Net earnings (GAAP)', v.at.ni, bB, 'total')
    + (fcfs.some(num) ? row('Free cash flow (cash from operations − capex, whole company)', fcfs) + row('FCF ÷ operating earnings', fcfs.map((f, i) => num(f) && v.at.op[i] > 0 ? f / v.at.op[i] : null), x => num(x) ? fmt.pct(x) : '—', 'total') : '');
  parts.push(`<h3>Operating earnings by business, after tax</h3>
    <div class="tw"><table class="gtab"><thead><tr><th class="corner lft" scope="col">After tax</th>${head}</tr></thead><tbody>${opRows}</tbody></table></div>
    <p class="note">Operating earnings leave out investment gains and losses, realized or not: "focus on operating earnings, paying little attention to gains or losses of any variety" (2018); GAAP earnings are "100% misleading when viewed quarterly or even annually" (2022) and "worse-than-useless" (2023), and the 2025 letter calls operating earnings "the best measure". The 10-K and 10-Q table, after tax and minority interests; LTM is the 10-K year plus this year to date less last year's. ${cite('2017, 2018, 2022, 2023, 2024, 2025')}</p>
    <p class="note"><b>P / operating earnings:</b> ${num(v.pOp) ? fmt.x(v.pOp) : '—'} on LTM (an operating earnings yield of ${num(v.opYield) ? fmt.pct(v.opYield) : '—'} on today's market cap), against ${num(v.at.ni.at(-1)) && num(v.price) && v.shares > 0 ? fmt.x(v.price * v.shares / v.at.ni.at(-1)) : '—'} on GAAP net income.</p>`);
  // 2. Float and what it costs
  const F = v.float, pc = x => num(x) ? fmt.pct(x) : '—';
  if (F.now) {
    const fr = row('Float at the year\'s end', F.end) + row('Average float', F.avg)
      + (F.byGroup ? row('Pre-tax underwriting: GEICO', F.byGroup.geico) + row('BH Primary', F.byGroup.primary) + row('Reinsurance (BHRG)', F.byGroup.bhrg) : '')
      + row('Pre-tax underwriting', F.uwPre, bB, 'total') + row('Cost of float', F.cost, pc, 'total');
    parts.push(`<h3>Float and its cost</h3>
      <div class="tw"><table class="gtab"><thead><tr><th class="corner lft" scope="col"></th>${head}</tr></thead><tbody>${fr}</tbody></table></div>
      <p class="note">Cost of float = − pre-tax underwriting ÷ average float, the measure of the 1990s letters' tables and of the 10-Q today; below zero, policyholders pay Berkshire to hold their money. The test is that cost against what borrowing would cost, which the letters take as the long-term Treasury yield (1993): ${num(F.rf) ? fmt.pct(F.rf) + ' on the 10-year today' : 'not loaded'}. Float has "cost us less than nothing" over 55 years (2021) and is worth more than an equal amount of equity while underwriting is profitable (1997, 1998, 2018), so it is not a liability to subtract in full. ${cite('1990–1998, 2018, 2020, 2021, 2024')}</p>
      <p class="note"><b>Float per B share:</b> ${bPs(F.perShare)} (${bB(F.now.v)} at ${dateFmt(F.now.end)}), on today's fully diluted shares.${F.hist.length > 1 ? ' Float as the filings state it: ' + F.hist.map(x => `${x.end.slice(5) === '12-31' ? x.end.slice(0, 4) : dateFmt(x.end)} ${bB(x.v)}`).join(', ') + '.' : ''} The 2000 and 2001 letters add that retroactive reinsurance means float will rarely be free again; the 2025 letter that the market is softening and Berkshire "will write less".</p>`);
  }
  // 3. The two-column yardstick
  const T = v.two;
  if (T) {
    const one = (label, x, cls = '') => `<tr${cls ? ` class="${cls}"` : ''}><th scope="row" class="lft">${label}</th><td${cls ? ' class="calc"' : ''}>${bB(x)}</td></tr>`;
    const I = T.inv, comp = one('Cash', I.cash) + one('Treasury bills', I.bills) + one('Less payable for Treasury bills bought', -I.payable)
      + one('Fixed maturities', I.afs) + one('Stocks at market', I.eq) + one('Equity-method investments', I.eqm)
      + one('Investments', I.total, 'total') + `<tr class="total"><th scope="row" class="lft">Per B share</th><td class="calc">${bPs(T.invPs)}</td></tr>`
      + T.pre.map(x => one(esc(PRE_LABELS[x.m] || x.m), x.v)).join('') + one('Pre-tax earnings outside insurance', T.preT, 'total')
      + `<tr class="total"><th scope="row" class="lft">Per B share</th><td class="calc">${cPs(T.prePs)}</td></tr>`;
    const vr = (label, k, cls = '') => `<tr${cls ? ` class="${cls}"` : ''}><th scope="row" class="lft">${label}</th>${T.mults.map(x => `<td class="calc">${bPs(x[k])}</td>`).join('')}</tr>`;
    const vs = (k) => `<tr><th scope="row" class="lft">Price ÷ value</th>${T.mults.map(x => `<td class="calc">${num(v.price) && x[k] > 0 ? fmt.x(v.price / x[k]) : '—'}</td>`).join('')}</tr>`;
    const hy = T.hist.map(h => `<th scope="col">${h.y}</th>`).join('') + `<th scope="col" class="ltm">${dateFmt(T.at)}</th>`;
    const hr = (label, k, now, f) => `<tr><th scope="row" class="lft">${label}</th>${T.hist.map(h => `<td>${f(h[k])}</td>`).join('')}<td class="calc">${f(num(now) ? now * 1500 : null)}</td></tr>`;
    parts.push(`<h3>Two-column value</h3>
      <p class="note">The letters of 1995 to 2015 value Berkshire by two figures per share: its investments, and the pre-tax earnings of the businesses other than insurance and investments. Insurance's own earnings are left out because its float is already in the first column (2008); the second column is capitalized at a multiple the letters leave to the reader. ${cite('1995–2015, 2008')}</p>
      <div class="tw"><table class="gtab"><thead><tr><th class="corner lft" scope="col">${dateFmt(T.at)}</th><th scope="col">Investments at the date; earnings LTM</th></tr></thead><tbody>${comp}</tbody></table></div>
      <div class="tw"><table class="gtab"><thead><tr><th class="corner lft" scope="col">Per B share</th>${T.mults.map(x => `<th scope="col">${x.k}x</th>`).join('')}</tr></thead><tbody>
        ${vr('Investments + multiple × pre-tax earnings', 'v', 'total')}${vs('v')}
        ${T.mults[0].vUw != null ? vr(`Adding average underwriting (${cPs(T.uwAvgPs)} a B share, ${T.uwYears}-year average)`, 'vUw') : ''}
        ${T.mults[0].vTax != null ? vr(`Net of tax on the stocks' gains (${bPs(T.taxPs)} a B share)`, 'vTax') + vs('vTax') : ''}
      </tbody></table></div>
      <p class="note">Until 2015 the letters assumed underwriting would break even and left it out of the second column; the 2015 letter put it in, citing the decade's average of $1,434 an A share, because insurance had become steadier with fewer catastrophe covers. Here it is the average of the fiscal years shown, since a single year swings with catastrophes (2017, 2022). The last row takes ${fmt.pct(0.21)} tax off the stocks' unrealized gains of ${T.eqGains ? bB(T.eqGains.gains) : '—'}, the deferred tax the 2018 letter says Berkshire accrues against them. Price today: ${num(v.price) ? bPs(v.price) : '—'}. ${cite('2015, 2017, 2018, 2022')}</p>
      <div class="tw"><table class="gtab"><thead><tr><th class="corner lft" scope="col">Per A share</th>${hy}</tr></thead><tbody>
        ${hr('Investments', 'inv', T.invPs, bPs)}${hr('Pre-tax earnings outside insurance', 'pre', T.prePs, x => num(x) && Math.abs(x) < 100 ? cPs(x) : bPs(x))}</tbody></table></div>
      <p class="note">History from the letters (1970 to 2010 from the 2010 letter's table, then each year's letter; 2015 includes underwriting), per A share as the letters print them; today's figures are 1,500 B shares. Investments per share have compounded ${num(T.cagr.inv15) ? fmt.pct(T.cagr.inv15) : '—'} a year since 2015 and ${num(T.cagr.inv70) ? fmt.pct(T.cagr.inv70) : '—'} since 1970; pre-tax earnings per share ${num(T.cagr.pre70) ? fmt.pct(T.cagr.pre70) : '—'} since 1970. The 2015 letter, which put the compounding at 18.9% for investments since 1970, was the last to print the table. ${cite('2010–2015')}</p>`);
  }
  // 4. Price against value, and the buyback test
  const Bu = v.buy, C = v.cash, rv = ctx.co.research?.value;
  if (Bu) {
    const lo = T?.mults?.[0]?.vTax ?? T?.mults?.[0]?.v, hi = T?.mults?.[2]?.vUw ?? T?.mults?.[2]?.v;
    const fr = (label, val, note = '') => `<tr><th scope="row" class="lft">${label}</th><td class="calc">${val}</td><td class="lft note">${note}</td></tr>`;
    const rows = fr('Book value per B share', bPs(Bu.bookPs), `${bB(Bu.book)} of shareholders' equity`)
      + fr('Price ÷ book', num(Bu.pb) ? fmt.x(Bu.pb) : '—', 'The letters dropped book value as the yardstick in 2018: it misses what the businesses are worth')
      + fr('120% of book', bPs(Bu.x120), 'The 2012–2018 buyback limit (110% from 2011); retired in 2018')
      + fr('Value, conservatively', bPs(Bu.ivLow), 'The low end of the two-column range above: 8x, net of tax on the stocks\' gains')
      + fr('Price ÷ that value', num(Bu.pIv) ? fmt.x(Bu.pIv) : '—', Bu.pIv > 1 ? 'Above it: on this yardstick buybacks would not add value per share' : 'Below it: buybacks add value per share')
      + fr('Buybacks, LTM', bB(Bu.bb), 'Cash paid for its own shares')
      + (C ? fr('Cash and T-bills above the $30B floor', bB(C.above), `${bB(C.liquid)} held, net of bills bought and not yet paid`) : '');
    const mine = rv && [rv.bear, rv.base, rv.bull].some(num) && num(lo) && num(hi)
      ? `<p class="note"><b>Against your values:</b> bear ${bPs(rv.bear)}, base ${bPs(rv.base)}, bull ${bPs(rv.bull)}; the letters' yardsticks give ${bPs(lo)} to ${bPs(hi)} (8x net of tax to 12x with average underwriting). ${num(rv.base) ? (rv.base > hi ? 'Your base is above the whole range.' : rv.base < lo ? 'Your base is below the whole range.' : `Your base sits ${fmt.pct((rv.base - lo) / (hi - lo))} of the way up it.`) : ''}</p>` : '';
    parts.push(`<h3>Price against value, and buybacks</h3>
      <div class="tw"><table class="gtab"><tbody>${rows}</tbody></table></div>
      <p class="note">Berkshire buys back stock only below "intrinsic value, conservatively determined" and never if cash, equivalents and Treasury bills would fall under $30 billion (10-Q; the floor is the 2021 letter's). Buying above value destroys it for the holders who stay (2011, 2012, 2016). ${cite('2011, 2012, 2016, 2018, 2021')}</p>${mine}
      <p class="note"><b>The five groves (2018):</b> the operating businesses, the stocks, the equity-method stakes, cash and bonds, and insurance, each to be valued on its own; the first four are the two columns above, and insurance comes in through its float and underwriting. <b>Look-through earnings</b> (1990 to 2000, and since): Berkshire's share of its investees' retained earnings counts as much as the dividends it receives, but the filings do not report it. The letters' own figures: Berkshire's share of the Big Four's 2014 earnings was $4.7B, of which $1.6B came as dividends; the top five retained $6.8B against $3.0B paid out in 2018, the top ten $8.3B against $3.8B in 2019; and its share of Apple's 2021 earnings was $5.6B, against $0.8B of dividends. ${cite('1990–2000, 2014, 2018, 2019, 2021')}</p>`);
  }
  return `<section id="brk"><h2>Value review: Berkshire's own yardsticks</h2>
    <p class="lead">How Berkshire's shareholder letters (1977 to 2025) say to value the company, worked out on the latest 10-K and 10-Q. Per-share figures are per Class B share.</p>${parts.join('')}</section>`;
}

// ---------- value: fully diluted shares, EV, multiples by industry ----------
export function valueSection({co, mv: m, val: v, cur, fd, shares, tv, type, ntm}) {
  const px = stmPrice(co); if (!m || !px) return `<section id="val"><h2>Value</h2><p class="note">Needs a price and financial statements.</p></section>`;
  const L = n => m.lines[n]?.[m.latestKey]?.v;
  const mult = [];
  const add = (l, ltm, nt, note) => mult.push(`<tr><th scope="row">${l}</th><td class="calc">${ltm ?? '—'}</td><td class="${nt?.est ? 'est' : 'calc'}">${nt?.s ?? '—'}</td><td class="lft note">${note || ''}</td></tr>`);
  const pe = ntm?.eps?.v > 0 ? {s: fmt.x(px.last / ntm.eps.v), est: ntm.eps.est} : null;
  const la = ntm?.eps?.adj ? ltmAdjEps(co, m) : null;
  if (ntm?.eps?.adj && num(la) && la > 0) { add('P/E, GAAP', num(v.pe) ? fmt.x(v.pe) : 'n/m', null, ''); add('P/E, adjusted', fmt.x(px.last / la), pe, `LTM: the company's adjusted EPS, ${fmt.ps(la)}; NTM: ${esc(ntm.eps.srcLabel || ntm.eps.src)}`); }
  else add('P/E', num(v.pe) ? fmt.x(v.pe) : 'n/m', pe, ntm?.eps ? esc(ntm.eps.srcLabel || ntm.eps.src) + (ntm.eps.adj ? ', adjusted' : '') : '');
  if (!co.financial) {
    add('EV / EBIT', num(v.evEbit) ? fmt.x(v.evEbit) : 'n/m', ntm?.ebit?.v > 0 && num(v.ev) ? {s: fmt.x(v.ev / ntm.ebit.v), est: ntm.ebit.est} : null, ntm?.ebit ? esc(ntm.ebit.src) : '');
    add('EV / EBITDA', num(v.evEbitda) ? fmt.x(v.evEbitda) : 'n/m', ntm?.ebitda?.v > 0 && num(v.ev) ? {s: fmt.x(v.ev / ntm.ebitda.v)} : null, ntm?.ebitda ? esc(ntm.ebitda.src) : '');
    if (num(v.evLeaseAdj)) {
      const rentFy = m?.lines.leaseRent?.[m.latestKey]?.fy;
      add('Lease-adjusted EV / EBITDAR', num(v.evEbitdar) ? fmt.x(v.evEbitdar) : '—', null, `EV and EBITDA both with operating leases: + lease liabilities, + rent${rentFy ? ' (latest year\'s rent)' : ''}`);
      add('Lease-adjusted EV / EBIT', num(v.evEbitLeaseAdj) ? fmt.x(v.evEbitLeaseAdj) : '—', null, co.stm?.ifrs ? 'IFRS 16: reported EBIT is already before lease interest' : 'EBIT + the interest part of rent (lease discount rate × average lease liability)');
    }
    add('FCF yield', num(v.fcfYield) ? fmt.pct(v.fcfYield) : '—', ntm?.fcf ? {s: fmt.pct(ntm.fcf.v / v.mcap)} : null, '');
    // EV/sales only when no earnings multiple works
    if (salesOnly(v, ntm)) add('EV / Sales', num(v.evSales) ? fmt.x(v.evSales) : '—', ntm?.revenue && num(v.ev) ? {s: fmt.x(v.ev / ntm.revenue.v), est: ntm.revenue.est} : null, 'shown only because earnings, EBIT and EBITDA are all negative' + (ntm?.revenue ? '; ' + esc(ntm.revenue.src) : ''));
  } else add('P / book', num(v.pb) ? fmt.x(v.pb) : '—', null, '');
  if (num(v.divYield)) add('Dividend yield', fmt.pct(v.divYield), null, '');
  // Industry valuation
  let ind = '';
  if ((type === 'bank' || type === 'insurer' || type === 'life') && tv.cases) {
    const bank = type === 'bank';
    ind += `<h3>${bank ? 'Justified price to tangible book' : 'Justified price to book'}</h3><div class="tw"><table class="gtab"><thead><tr><th class="corner lft" scope="col">Case</th><th scope="col">${bank ? 'ROTCE' : 'ROE'}</th><th scope="col">${bank ? 'P/TBV' : 'P/B'}</th><th scope="col">Value / share</th><th scope="col">vs price</th></tr></thead><tbody>
      ${tv.cases.map(c => `<tr><th scope="row">${c.name}</th><td class="est">${fmt.pct(c.ret)}</td><td class="calc">${fmt.x(bank ? c.ptbv : c.pb)}</td><td class="calc">${num(c.perShare) ? fmt.ps(c.perShare) : '—'}</td><td class="calc${c.perShare < px.last ? ' neg' : ' pos'}">${num(c.perShare) ? fmt.pct(c.perShare / px.last - 1) : '—'}</td></tr>`).join('')}
      <tr class="ratio"><th scope="row">Today</th><td>${fmt.pct(bank ? tv.rotce : tv.roe)}</td><td>${fmt.x(bank ? tv.ptbv : tv.pb)}</td><td>${fmt.ps(px.last)}</td><td></td></tr></tbody></table></div>
      <p class="formula">Justified multiple = (return − growth) ÷ (cost of equity − growth), with a 10% cost of equity and 4% growth; Bull and Bear move the return 3 points. Value = multiple × ${bank ? 'tangible' : ''} book per share (${fmt.ps(bank ? tv.tbvps : tv.bvps)}).</p>`;
    if (tv.capital) ind += `<p class="note"><b>Capital above target:</b> CET1 ${fmt.pct(tv.capital.cet1)} vs a ${fmt.pct(tv.capital.target)} target on ${fmt.money(tv.capital.rwa)} of risk-weighted assets is <span class="${tv.capital.excess >= 0 ? 'up' : 'dn'}">${fmt.money(tv.capital.excess)}</span>, ${fmt.ps(tv.capital.excessPerShare)} a share or ${fmt.pct(tv.capital.pctMcap)} of market cap. Target = the larger of 10% and the company's own minimum plus 1 point.</p>`;
    if (num(tv.floatPerShare)) ind += `<p class="note"><b>Float:</b> ${fmt.ps(tv.floatPerShare)} a share (claim reserves + unearned premiums − reinsurance and premium receivables where tagged).</p>`;
  }
  if (type === 'reit') ind += `<p class="note">P/FFO ${num(tv.pffo) ? fmt.x(tv.pffo) : '—'}, FFO yield ${num(tv.ffoYield) ? fmt.pct(tv.ffoYield) : '—'}, implied cap rate (EBITDA ÷ EV) ${num(tv.impliedCap) ? fmt.pct(tv.impliedCap) : '—'}, debt ${num(tv.debtToEv) ? fmt.pct(tv.debtToEv) : '—'} of EV. FFO = net income + real estate depreciation − gains on sale + impairments.</p>`;
  if (num(tv?.evMidEbit)) ind += `<p class="note">EV / mid-cycle EBIT ${fmt.x(tv.evMidEbit)}${num(tv.midYears) ? `, on the ${tv.midYears}-year average margin` : ''}.</p>`;
  if (num(tv?.evPerBoeReserves)) ind += `<p class="note">EV per proved barrel of oil equivalent: $${f2.format(tv.evPerBoeReserves)}.</p>`;
  if (type === 'oilgas' && num(tv.perDollar)) ind += `<p class="note">Each $1 a barrel-equivalent on a year's production (${short(tv.perDollar)} BOE) is about ${fmt.money(tv.perDollar)} of pretax revenue, before hedges.</p>`;
  return `<section id="val"><h2>Value</h2>
    <h3>Multiples, last twelve months and next</h3><div class="tw"><table class="gtab"><thead><tr><th class="corner lft" scope="col"></th><th scope="col">${m.ltm ? 'LTM' : 'Last FY'}</th><th scope="col">NTM</th><th scope="col" class="lft">NTM source</th></tr></thead><tbody>${mult.join('')}</tbody></table></div>${ind}</section>`;
}
// ---------- EPS bridge: LTM to NTM by driver, for banks with the company's adjusted reconciliation ----------
export const ctxB = (co, mv) => ({co, mv});
const BR_CACHE = new WeakMap();
export function bridgeOf({co, mv}) {
  if (!mv || co.type !== 'bank') return null;
  const a = adjustedNow()?.[co.sym];
  if (!a) return null;
  if (!BR_CACHE.has(mv)) BR_CACHE.set(mv, epsBridge(mv, a));
  return BR_CACHE.get(mv);
}
export function bridgeSection(ctx) {
  const {co, mv, ntm} = ctx;
  const b = bridgeOf(ctx);
  if (!b) return '';
  const d2 = x => '$' + Math.abs(x).toFixed(2), chg = (a, z) => { const g = z / a - 1; return (g >= 0 ? '+' : '−') + Math.abs(g * 100).toFixed(1) + '%'; };
  const pp = x => (x * 100).toFixed(2) + '%', p1 = x => (x * 100).toFixed(1) + '%';
  const {ltm: Lt, ntm: Nt} = b;
  const lead = [`The model's next four quarters (${esc(Nt.from)}–${esc(Nt.to)}) earn <b>${d2(Nt.gaap)}</b> a share GAAP against <b>${d2(Lt.gaap)}</b> for the last four (${esc(Lt.from)}–${esc(Lt.to)}), ${chg(Lt.gaap, Nt.gaap)}. On ${esc(co.sym)}'s adjusted basis it's <b>${d2(Nt.adj)}</b> against <b>${d2(Lt.adj)}</b>, ${chg(Lt.adj, Nt.adj)}.`];
  const r = co.research;
  if (ntm?.eps?.src === 'your model' && num(ntm.eps.v)) lead.push(`The P/E NTM tile above uses your <b>${d2(ntm.eps.v)}</b>${r?.ntmBasis ? ' (' + esc(r.ntmBasis) + ')' : ''}${ntm.eps.adj ? ` and sits beside an adjusted LTM P/E, so the two compare like with like: ${chg(Lt.adj, ntm.eps.v)} on adjusted LTM EPS. Against GAAP LTM it would read ${chg(Lt.gaap, ntm.eps.v)}, mostly the change of basis` : `: ${chg(Lt.gaap, ntm.eps.v)} on GAAP LTM EPS`}.`);
  const wf = bridgeSVG(b);
  const src = {company: `${esc(co.sym)}'s own figures`, model: 'Model', assumption: 'Assumption'};
  const rows = b.steps.map(s => `<tr${s.total ? ' class="sub"' : ''}><th scope="row" class="lft">${s.total ? '<b>' + esc(s.label) + '</b>' : esc(s.label)}</th><td class="${s.src === 'company' ? '' : s.src === 'assumption' ? 'est' : 'calc'}${!s.total && s.v < 0 ? ' neg' : ''}">${s.total ? d2(s.v) : (s.v >= 0 ? '+' : '−') + Math.abs(s.v).toFixed(2)}</td><td class="lft">${src[s.src]}${s.note ? ': ' + esc(s.note) : ''}</td></tr>`).join('');
  // Checks of the model's drivers against the latest quarter
  const chk = [], k = (1 - b.rates.tN) / b.N.sh, n = b.nim, c = b.credit;
  if (n && num(n.yQ)) { const eff = (n.yQ - n.yN) * n.avgN * n.dN / 365 * k; chk.push(`<b>Margin:</b> the model earns ${pp(n.yN)} on cash, securities and loans over the next four quarters, against ${pp(n.yL)} over the last four and ${pp(n.yQ)} in ${esc(Lt.to)}. Held at ${esc(Lt.to)}'s rate it would add about ${d2(eff)} a share${Math.abs(n.day) > 0 ? '' : '; both periods have the same number of days'}.${n.seas ? ` The same quarter ran ${n.seas.years.map(y => `${y.dev >= 0 ? '+' : '−'}${Math.abs(Math.round(y.dev * 1e4))}bp in ${esc(y.label)}`).join(', ')} against its own four quarters; ${esc(Lt.to)} ran ${(n.yQ - n.yL) >= 0 ? '+' : '−'}${Math.abs(Math.round((n.yQ - n.yL) * 1e4))}bp${Math.abs(n.seas.med) >= 0.0005 && Math.sign(n.seas.med) === Math.sign(n.yQ - n.yL) ? `, so ${Math.abs(n.seas.med) >= Math.abs(n.yQ - n.yL) ? 'all' : 'about ' + Math.round(Math.min(1, n.seas.med / (n.yQ - n.yL)) * 100) + '%'} of it looks seasonal (the median year) and a whole year at that rate would overstate it` : ''}.` : ''}`); }
  if (num(b.fees.next) && num(b.fees.latest)) chk.push(`<b>Non-interest income:</b> $${short(b.fees.next)} in ${esc(Nt.from)}, against $${short(b.fees.latest)} in ${esc(Lt.to)} and $${short(b.fees.yearAgo)} a year earlier.${b.fees.next < Math.min(b.fees.latest, b.fees.yearAgo) * 0.95 ? ` At ${esc(Lt.to)}'s level it would add about ${d2((b.fees.latest - b.fees.next) * k)} a share.` : ''}`);
  if (num(b.rates.taxQ)) chk.push(`<b>Tax:</b> the model's adjusted rate is ${p1(b.rates.tN)} (the last four quarters' GAAP rate carried forward), against ${p1(b.rates.taxQ)} in ${esc(Lt.to)}. At ${p1(b.rates.taxQ)} NTM EPS would be about ${d2((b.rates.taxQ - b.rates.tN) * (b.N.pre + b.oneN.amort + b.oneN.integ) / b.N.sh)} lower.`);
  if (num(b.cet1.model) && num(b.cet1.actual)) { const same = Math.abs(b.cet1.model - b.cet1.actual) < 0.0005, gap = b.cet1.model - b.cet1.actual;
    chk.push(`<b>Capital:</b> the model holds CET1 at ${p1(b.cet1.model)}${same ? `, the level reported for ${esc(Lt.to)}, and buys back what earnings, intangible amortization and loan growth leave over` : ` against ${p1(b.cet1.actual)} reported for ${esc(Lt.to)}, so it ${gap > 0 ? 'rebuilds capital before buying back stock' : 'runs capital down through buybacks'}`}: $${short(b.buybacks.N)} of buybacks over the next four quarters against $${short(b.buybacks.L)} over the last four ($${short(b.buybacks.latest)} in ${esc(Lt.to)} alone).`); }
  if (num(c.ncoL) && num(c.ncoN)) chk.push(`<b>Credit:</b> net charge-offs run at ${pp(c.ncoN)} of average loans, against ${pp(c.ncoL)} over the last four quarters${num(c.ncoQ) ? ` and ${pp(c.ncoQ)} annualized in ${esc(Lt.to)}` : ''}. The allowance is held at ${pp(c.cover)} of loans, so loan growth of ${p1(c.gLoans)} ${c.resN >= 0 ? `builds $${short(c.resN)} of reserves` : `releases $${short(-c.resN)} of reserves`}, where the last four quarters ${c.resL <= 0 ? `released $${short(-c.resL)}` : `built $${short(c.resL)}`}.`);
  return `<section id="bridge"><h2>EPS bridge, LTM to NTM</h2>
    <p class="lead">${lead.join(' ')}</p>
    <div class="tw wfbox">${wf.svg}</div>
    <p class="legend wfleg"><span><i class="wk tot"></i>Totals</span><span><i class="wk up"></i>Adds</span><span><i class="wk dn"></i>Takes away</span><span><i class="wk asm"></i>Assumption</span><span>Axis starts at $${wf.lo}</span></p>
    <h3>The steps, in dollars a share</h3>
    <div class="tw"><table class="gtab"><thead><tr><th scope="col" class="corner lft">Step</th><th scope="col">$/share</th><th scope="col" class="lft">From</th></tr></thead><tbody>${rows}</tbody></table></div>
    <h3>Checks against the latest quarter</h3><ul class="facts">${chk.map(x => `<li>${x}</li>`).join('')}</ul>
    ${b.commentary.length ? `<h3>What ${esc(co.sym)} has said</h3><ul class="facts">${b.commentary.map(x => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}
    <p class="formula">Each step is net income ÷ average diluted shares. The company's adjustments come from ${esc(b.source)}, after tax at the rate implied by its own tax impacts (${p1(b.rates.r1)}); its reported adjusted EPS summed over the four quarters is ${d2(Lt.adjSumQ)}, a few cents different because each quarter has its own share count. Driver steps are taken at LTM shares and the LTM adjusted tax rate (${p1(b.rates.tL)}); the share-count step carries the change to NTM shares. NII splits into average cash, securities and loans at the LTM margin (balance growth), the number of days, and the change in margin. Net charge-offs for estimate quarters are the model's; the reserve step is provision less net charge-offs.</p>
  </section>`;
}

// ---------- DCF ----------
export function dcfUI(co, m, val, cur, dc) {
  const box = $('#dcfbox'); const price = stmPrice(co)?.last;
  if (!dc) { box.innerHTML = '<p class="note">Needs revenue and a share count.</p>'; return; }
  const {cases, defs, ctx} = dc;
  let which = store.get('case', 'b');
  const NAMES = {b: 'Base', u: 'Bull', r: 'Bear'};
  const FIELDS = [['g1', 'Revenue growth, yrs 1–5', '%'], ['mT', 'Target operating margin (by yr 5)', '%'], ['s2c', 'Sales-to-capital', 'x'], ['wacc', 'Discount rate (WACC)', '%'], ['gT', 'Terminal growth', '%']];
  const toField = (k, v) => k === 's2c' ? (+v).toFixed(2) : (v * 100).toFixed(1);
  const fromField = (k, s) => k === 's2c' ? +s : +s / 100;
  const draw = () => {
    const c = cases[which], r = {b: dcf(cases.b), u: dcf(cases.u), r: dcf(cases.r)}, res = r[which];
    const ig = num(price) ? impliedGrowth(cases.b, price) : null, ir = num(price) ? impliedRate(cases.b, price) : null;
    const im = num(price) ? impliedMargin(cases.b, price) : null;
    // the operating margins the company has actually earned, for what the price needs beside them
    const ms = m.allAnnual.filter(a => !a.est).map(a => [a.label || a.key, m.lines.opMargin?.[a.key]?.v]).filter(([, v]) => num(v)).slice(-10);
    const grid = num(price) ? growthGrid(cases.b, price) : null;
    const lastFY = m.allAnnual.filter(a => !a.est).at(-1)?.key, roe = m.lines.roe?.[lastFY]?.v, roic = m.lines.roic?.[lastFY]?.v;
    const up = v => num(price) && num(v) ? ` (${fmt.pct(v / price - 1)})` : '';
    const histM = m.allAnnual.map(a => m.lines.roic?.[a.key]?.v).filter(num);
    const avgRoic = histM.length ? histM.reduce((s, x) => s + x, 0) / histM.length : null;
    const y10 = res.yrs[9];
    box.innerHTML = `
    <div class="seg" role="group" aria-label="Case"><span class="cl">Case</span>${'bur'.split('').map(k => `<button type="button" data-k="${k}" aria-pressed="${k === which}">${NAMES[k]}</button>`).join('')}</div>
    <div class="tiles">${'bur'.split('').map(k => `<div class="tile"><div class="tl">${NAMES[k]} value / share</div><div class="tv calc">${num(r[k].perShare) ? fmt.price(r[k].perShare, cur) : 'n/m'}</div><div class="ts">${up(r[k].perShare).replace(/[()]/g, '')}${num(price) ? ' vs price' : ''}</div></div>`).join('')}
      <div class="tile"><div class="tl">Price implies</div><div class="tv calc">${num(ig) ? fmt.pct(ig) : 'n/m'}</div><div class="ts">yr 1–5 growth at Base margins</div></div>
      <div class="tile"><div class="tl">Price implies</div><div class="tv calc">${num(im) ? fmt.pct(im) : 'n/m'}</div><div class="ts">yr-5 operating margin at Base growth</div></div></div>
    <h3>${NAMES[which]} inputs</h3>
    <form class="inputs" id="dcfin">${FIELDS.map(([k, l, u]) => `<label>${l} (${u})<input inputmode="decimal" name="${k}" value="${toField(k, c[k])}"></label>`).join('')}
      <label>Starting point<span class="hint">${m.ltm ? m.ltm.label : m.annual[m.annual.length - 1].label} ${defs.basis.proForma ? 'pro forma ' : ''}revenue ${fmt.money(c.rev0, cur)}, EBIT margin ${fmt.pct(c.margin0)}${defs.basis.proForma ? ` (reported ${fmt.money(defs.basis.reportedRev0, cur)}; an acquisition closed inside the period, so the start uses the company's pro forma revenue from its ${esc(defs.basis.proForma.form)} filed ${esc(defs.basis.proForma.filed)}${defs.basis.proForma.est ? `, with last year's remaining months scaled by its pro forma ÷ reported ratio (${f2.format(defs.basis.proForma.scale)}x), an estimate` : ''})` : ''}</span><button type="button" class="btnl" id="dcfreset">Reset this case</button></label></form>
    <p class="note">Defaults come from the company's own history (3-year revenue CAGR, average of LTM and 5-year operating margin, historical sales-to-capital), with Bull and Bear at ±5 points of growth and ±3 points of margin. Terminal growth starts at the 10-year Treasury yield${num(co.rf) ? ` (${fmt.pct(co.rf)})` : ''}. They're a starting point to edit, not a forecast; your edits are saved on this device.</p>
    <h3>Ten years, ${NAMES[which]}</h3>
    <div class="tw" tabindex="0" aria-label="DCF table, scrolls sideways"><table><thead><tr><th class="corner" scope="col">${esc(cur)}</th>${res.yrs.map(y => `<th scope="col" class="f">Yr ${y.t}</th>`).join('')}<th scope="col" class="f">Terminal</th></tr></thead><tbody>
      <tr><th scope="row">Revenue growth</th>${res.yrs.map(y => `<td class="f">${fmt.pct(y.g)}</td>`).join('')}<td class="f">${fmt.pct(c.gT)}</td></tr>
      <tr class="total"><th scope="row">Revenue</th>${res.yrs.map(y => `<td class="f">${fmt.m(y.rev)}</td>`).join('')}<td class="f">${fmt.m(y10.rev * (1 + c.gT))}</td></tr>
      <tr><th scope="row">Operating margin</th>${res.yrs.map(y => `<td class="f">${fmt.pct(y.m)}</td>`).join('')}<td class="f">${fmt.pct(c.mT)}</td></tr>
      <tr><th scope="row">NOPAT</th>${res.yrs.map(y => `<td class="f">${fmt.m(y.nopat)}</td>`).join('')}<td class="f">${fmt.m(y10.rev * (1 + c.gT) * c.mT * 0.75)}</td></tr>
      <tr><th scope="row">Reinvestment</th>${res.yrs.map(y => `<td class="f">${fmt.m(-y.reinv)}</td>`).join('')}<td class="f">${fmt.m(-y10.rev * (1 + c.gT) * c.mT * 0.75 * c.gT / c.wacc)}</td></tr>
      <tr class="total"><th scope="row">FCFF</th>${res.yrs.map(y => `<td class="f">${fmt.m(y.fcff)}</td>`).join('')}<td class="f">${num(res.tv) ? fmt.m(res.tv) + ' TV' : 'n/m'}</td></tr>
      <tr class="ratio"><th scope="row">ROIC on capital</th>${res.yrs.map(y => `<td class="f">${num(y.roic) ? fmt.pct(y.roic) : '—'}</td>`).join('')}<td class="f">${fmt.pct(c.wacc)}</td></tr>
      <tr class="ratio"><th scope="row">PV of FCFF</th>${res.yrs.map(y => `<td class="f">${fmt.m(y.pv)}</td>`).join('')}<td class="f">${num(res.pvTV) ? fmt.m(res.pvTV) : '—'}</td></tr>
    </tbody></table></div>
    <h3>Value bridge</h3>
    <div class="tw"><table><thead><tr><th class="corner" scope="col">${esc(cur)}</th>${'bur'.split('').map(k => `<th scope="col">${NAMES[k]}</th>`).join('')}</tr></thead><tbody>
      ${[['PV of 10-yr FCFF', 'pvFCFF'], ['PV of terminal value', 'pvTV'], ['Operating value', 'opValue', 'total']].map(([l, f, cls]) => `<tr class="${cls || ''}"><th scope="row">${l}</th>${'bur'.split('').map(k => `<td class="calc">${num(r[k][f]) ? fmt.m(r[k][f]) : '—'}</td>`).join('')}</tr>`).join('')}
      <tr><th scope="row">+ Cash and investments − debt, preferred and minority interests</th>${'bur'.split('').map(() => `<td class="calc">${fmt.m(ctx.netCash)}</td>`).join('')}</tr>
      <tr class="total"><th scope="row">Equity value</th>${'bur'.split('').map(k => `<td class="calc">${num(r[k].equity) ? fmt.m(r[k].equity) : '—'}</td>`).join('')}</tr>
      <tr><th scope="row">Shares</th>${'bur'.split('').map(() => `<td>${fmt.sh(ctx.shares)}</td>`).join('')}</tr>
      <tr class="total"><th scope="row">Value per share</th>${'bur'.split('').map(k => `<td class="calc">${num(r[k].perShare) ? fmt.ps(r[k].perShare) : '—'}</td>`).join('')}</tr>
      <tr class="ratio"><th scope="row">Terminal share of value</th>${'bur'.split('').map(k => `<td class="calc">${num(r[k].tvShare) ? fmt.pct(r[k].tvShare) : '—'}</td>`).join('')}</tr>
    </tbody></table></div>
    <h3>Value per share at other discount rates</h3>
    <div class="tw"><table><thead><tr><th class="corner" scope="col">WACC</th>${'bur'.split('').map(k => `<th scope="col">${NAMES[k]}</th>`).join('')}</tr></thead><tbody>
      ${[0.08, 0.09, 0.10, 0.11, 0.12].map(w => `<tr><th scope="row">${fmt.pct(w)}</th>${'bur'.split('').map(k => { const v = dcf({...cases[k], wacc: w}).perShare; return `<td class="calc">${num(v) ? fmt.ps(v) : '—'}</td>`; }).join('')}</tr>`).join('')}
      <tr class="total"><th scope="row">Rate where value = price</th><td class="calc" colspan="3" style="text-align:left">${num(ir) ? fmt.pct(ir) + ' (Base inputs)' : 'n/m (outside 6–16%)'}</td></tr>
    </tbody></table></div>
    ${ms.length && num(im) ? `<h3>What the price implies, beside the margins earned</h3>
    <div class="tw"><table><thead><tr><th class="corner" scope="col">Operating margin</th>${ms.map(([l]) => `<th scope="col">${esc(l)}</th>`).join('')}<th scope="col" class="f">Price implies, yr 5</th></tr></thead><tbody>
      <tr><th scope="row">Actual</th>${ms.map(([, v]) => `<td>${fmt.pct(v)}</td>`).join('')}<td class="calc f"><b>${fmt.pct(im)}</b></td></tr></tbody></table></div>
    <p class="note">The year-5 margin at which Base value equals today's price, holding Base growth (${fmt.pct(cases.b.g1)}), sales-to-capital and the ${fmt.pct(cases.b.wacc)} discount rate. ${num(im) && ms.length ? (im > Math.max(...ms.map(x => x[1])) ? 'It is above every year shown.' : im < Math.min(...ms.map(x => x[1])) ? 'It is below every year shown.' : `It sits inside the range shown (${fmt.pct(Math.min(...ms.map(x => x[1])))} to ${fmt.pct(Math.max(...ms.map(x => x[1])))}).`) : ''}</p>` : ''}
    ${grid ? `<h3>Growth the price needs (reverse DCF)</h3>
    <div class="tw"><table><thead><tr><th class="corner" scope="col">Rate ↓ · margin →</th>${grid.margins.map(x => `<th scope="col">${fmt.pct(x)}</th>`).join('')}</tr></thead><tbody>
      ${grid.rates.map((w, i) => `<tr${Math.abs(w - cases.b.wacc) < 1e-9 ? ' class="total"' : ''}><th scope="row">${fmt.pct(w)}</th>${grid.cells[i].map(g => `<td class="calc">${num(g) ? fmt.pct(g) : 'n/m'}</td>`).join('')}</tr>`).join('')}
    </tbody></table></div>
    <p class="note">Year 1–5 revenue growth at which value equals today's price, by discount rate and target year-5 operating margin (Base ±1.5 and ±3 points); the rest held at Base. n/m: no growth between −30% and 80% gets there.</p>` : ''}
    ${(num(roe) || num(roic)) ? `<h3>Multiples the ${fmt.pct(HURDLE)} hurdle justifies (a check)</h3>
    <div class="tw"><table><thead><tr><th class="corner" scope="col">Growth</th>${[0.02, 0.03, 0.04].map(g => `<th scope="col">${fmt.pct(g)}</th>`).join('')}<th scope="col">Today</th></tr></thead><tbody>
      ${num(roe) ? `<tr><th scope="row">P / E at ${fmt.pct(roe)} ROE</th>${[0.02, 0.03, 0.04].map(g => { const x = justifiedMultiple(HURDLE, g, roe); return `<td class="calc">${num(x) && x > 0 ? fmt.x(x) : 'n/m'}</td>`; }).join('')}<td>${num(val?.pe) && val.pe > 0 ? fmt.x(val.pe) : '—'}</td></tr>` : ''}
      ${num(roic) ? `<tr><th scope="row">EV / NOPAT at ${fmt.pct(roic)} ROIC</th>${[0.02, 0.03, 0.04].map(g => { const x = justifiedMultiple(HURDLE, g, roic); return `<td class="calc">${num(x) && x > 0 ? fmt.x(x) : 'n/m'}</td>`; }).join('')}<td>${num(val?.evEbit) && val.evEbit > 0 ? fmt.x(val.evEbit / (1 - TAX)) : '—'}</td></tr>` : ''}
    </tbody></table></div>
    <p class="note">Justified multiple = (1 − growth ÷ return on capital) ÷ (${fmt.pct(HURDLE)} − growth), on next year's earnings, with the latest fiscal year's ROE or ROIC held. A check beside any exit multiple in your research, not a value: whether scenario multiples should be tied to the hurdle is still open. Today's EV / NOPAT is EV ÷ EBIT ÷ (1 − ${TAX * 100}%).</p>` : ''}
    <h3>Consistency checks</h3>
    <ul class="audit">
      ${check(res.tvShare < 0.75, `Terminal value is ${num(res.tvShare) ? fmt.pct(res.tvShare) : 'n/m'} of operating value${res.tvShare >= 0.75 ? ', so most of the value sits beyond year 10' : ''}.`)}
      ${check(c.gT <= (co.rf ?? 0.045) + 0.0001, `Terminal growth ${fmt.pct(c.gT)} ${c.gT <= (co.rf ?? 0.045) + 0.0001 ? 'is at or below' : 'is above'} the 10-year Treasury${num(co.rf) ? ` (${fmt.pct(co.rf)})` : ''}.`)}
      ${check(c.wacc >= 0.08 && c.wacc <= 0.12, `Discount rate ${fmt.pct(c.wacc)} ${c.wacc >= 0.08 && c.wacc <= 0.12 ? 'is inside' : 'is outside'} the 8–12% band.`)}
      ${check(!num(avgRoic) || !num(y10.roic) || y10.roic < Math.max(avgRoic * 1.5, avgRoic + 0.1), `Year-10 ROIC ${num(y10.roic) ? fmt.pct(y10.roic) : 'n/m'} vs a historical average of ${num(avgRoic) ? fmt.pct(avgRoic) : 'n/a'}.`)}
    </ul>
    <p class="note">FCFF = NOPAT − reinvestment, NOPAT at a ${TAX * 100}% notional tax, reinvestment = Δrevenue ÷ sales-to-capital. Growth holds for years 1–5 and fades in a straight line to terminal growth by year 10; margin moves in a straight line to the target by year 5. Terminal value assumes ROIC = WACC (reinvestment rate = g ÷ WACC). Operating leases stay in EBIT, so they aren't subtracted. Analysis, not investment advice.</p>`;
    box.querySelectorAll('.seg button').forEach(b => b.onclick = () => { which = b.dataset.k; store.set('case', which); draw(); });
    $('#dcfin').addEventListener('change', e => {
      const k = e.target.name, v = fromField(k, e.target.value);
      if (!num(v)) return;
      cases[which][k] = v; save(); draw();
    });
    $('#dcfreset').onclick = () => { Object.assign(cases[which], defs[which]); save(); draw(); };
  };
  const save = () => { const o = {}; for (const k of 'bur') { o[k] = {}; for (const [f] of FIELDS) o[k][f] = cases[k][f]; } store.set('dcf:' + co.sym, o); };
  draw();
}
const check = (ok, text) => `<li><span class="vd ${ok ? 'ok' : 'fl'}">${ok ? 'Pass' : 'Flag'}</span>${text}</li>`;
