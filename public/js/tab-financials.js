// The Financials tab: the statements (IS, segments, CF, BS), debt and leverage, as reported, the layout's own sections, ROIC or ROE, capital allocation.
import {TAX} from './model.js';
import {capitalAllocation} from './capalloc.js';
import {breakdownView, segModel, shortName} from './segments.js';
import {f0, f2, big, fmt, dateFmt} from './fmt.js';
import {segsOf} from './compute.js';
import {esc, keepOpen, num, segBlock, store, table} from './ui.js';
import {st} from './state.js';
import {basisSection} from './bases.js';

// ---------- capital allocation: where each year's normalized earnings went ----------
const CAPK = {organic: 'a0', inorganic: 'a1', debt: 'a2', dividends: 'a3', buybacks: 'a4', kept: 'a5'};
// Shares of earnings mean little when earnings are near zero: a bar past 10× earnings is shown as n/m
const capOk = a => a.total != null && a.total - a.below <= 10;
function capSvg(ca, cur) {
  const cols = ca.cols, uses = ca.uses, n = cols.length;
  const shown = cols.filter(c => capOk(c.a));
  if (shown.length < 2) return '';
  const CAP = 2.5, FLOOR = -1.5, top = Math.min(CAP, Math.max(1, ...shown.map(c => c.a.total))), bot = Math.max(FLOOR, Math.min(0, ...shown.map(c => c.a.below)));
  const span = top - bot, st = span > 1.5 ? 0.5 : 0.25, yMax = Math.ceil(top / st - 1e-9) * st, yMin = Math.floor(bot / st + 1e-9) * st;
  const W = 400, H = 236, L = 8, R = 40, T = 16, B = 34, pw = W - L - R, ph = H - T - B, bw = pw / n;
  const y = v => T + (yMax - Math.max(yMin, Math.min(v, yMax))) / (yMax - yMin) * ph, cx = i => L + bw * (i + 0.5) + (cols[i].isTotal ? bw * 0.12 : 0);
  let g = '';
  for (let v = yMin; v <= yMax + 1e-9; v += st) g += `<line class="cg" x1="${L}" x2="${W - R}" y1="${y(v).toFixed(1)}" y2="${y(v).toFixed(1)}"/><text class="ca" x="${W - R + 4}" y="${(y(v) + 3.5).toFixed(1)}">${f0.format(v * 100)}%</text>`;
  if (yMin < 0) g += `<line class="c0" x1="${L}" x2="${W - R}" y1="${y(0).toFixed(1)}" y2="${y(0).toFixed(1)}"/>`;
  cols.forEach((c, i) => {
    const a = c.a, x = cx(i) - bw * 0.33, w = bw * 0.66;
    const lab = c.isTotal ? c.label : c.isLTM ? 'LTM' : String(c.label).replace(/^FY/, "'");
    g += `<text class="cx${c.isTotal ? ' tot' : ''}" x="${cx(i).toFixed(1)}" y="${H - 19}">${esc(lab)}</text>`;
    g += `<text class="cv" x="${cx(i).toFixed(1)}" y="${H - 4}">${fmt.money(a.earnings, cur)}</text>`;
    if (!capOk(a)) { g += `<text class="cn" x="${cx(i).toFixed(1)}" y="${(y(0) - 6).toFixed(1)}">n/m</text>`; return; }
    const when = esc(c.isTotal ? `${c.from} to ${c.to}` : c.label);
    const seg = (k, label, lo, hi, p) => {
      const y1 = y(hi), y0 = y(lo), h = y0 - y1; if (h <= 0) return;
      g += `<rect class="${CAPK[k]}" x="${x.toFixed(1)}" y="${y1.toFixed(1)}" width="${w.toFixed(1)}" height="${Math.max(h, 0.6).toFixed(1)}"><title>${when} · ${esc(label)}: ${fmt.pct(p)} of normalized earnings (${fmt.money(k === 'kept' ? a.kept : a[k], cur)})</title></rect>`;
      if (h >= 13 && w >= 26) g += `<text class="sv ${CAPK[k]}t" x="${cx(i).toFixed(1)}" y="${(y1 + h / 2 + 3.5).toFixed(1)}">${f0.format(p * 100)}</text>`;
    };
    let acc = 0;
    for (const [k, label] of uses) { const p = a.pct[k] || 0; if (p <= 0) continue; seg(k, label, acc, acc + p, p); acc += p; }
    // Organic reinvestment below zero: D&A above capex, or working capital released
    if ((a.pct.organic || 0) < 0) seg('organic', 'Organic reinvestment, net (capital released)', a.pct.organic, 0, a.pct.organic);
    if (a.total > yMax) g += `<text class="cn" x="${cx(i).toFixed(1)}" y="${(T - 4).toFixed(1)}">↑${f0.format(a.total * 100)}%</text>`;
    if (a.below < yMin) g += `<text class="cn" x="${cx(i).toFixed(1)}" y="${(H - B + 11).toFixed(1)}">↓${f0.format(a.below * 100)}%</text>`;
  });
  const y1 = y(1).toFixed(1);
  g += `<line class="c100" x1="${L}" x2="${W - R}" y1="${y1}" y2="${y1}"/>`;
  const sep = cols.findIndex(c => c.isTotal); if (sep > 0) { const xs = (L + bw * sep + bw * 0.06).toFixed(1); g += `<line class="csep" x1="${xs}" x2="${xs}" y1="${T}" y2="${H - B + 2}"/>`; }
  const tot = cols.find(c => c.isTotal)?.a;
  const totOk = tot && capOk(tot);
  const key = uses.map(([k, label]) => `<span><i class="ks ${CAPK[k]}"></i>${esc(label)}${totOk ? ` <b>${fmt.pct(tot.pct[k] || 0)}</b>` : ''}</span>`).join('') + '<span><i class="kl100"></i>100% = normalized earnings</span>';
  const base = ca.financial ? 'normalized net income' : 'normalized earnings';
  return `<figure class="combo cap"><figcaption>Where earnings went, % of ${base}</figcaption><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(`Capital allocation by year as a percent of ${base}`)}">${g}</svg><div class="ckey">${key}</div></figure>`;
}
export function capSection({m, co, cur, deep}) {
  const ca = m ? capitalAllocation(m, {financial: !!co.financial, bdc: !!co.bdc, asRep: deep?.asRep || co.deep?.asRep, oneOffs: co.research?.model?.oneOffs || []}) : null;
  if (!ca) return '';
  const cols = ca.cols, money = v => fmt.cm(v, cur);
  const head = cols.map(c => `<th scope="col"${c.isTotal ? ' class="tot" title="' + esc(c.from + ' to ' + c.to) + '"' : ''}>${esc(c.label)}</th>`).join('');
  const row = (label, f, cls = '', tip = '') => { const cells = cols.map(c => f(c.a, c)); if (cells.every(x => x == null)) return '';
    return `<tr${cls ? ` class="${cls}"` : ''}><th scope="row" class="lft"${tip ? ` title="${esc(tip)}"` : ''}>${label}</th>${cells.map((x, i) => `<td${cols[i].isTotal ? ' class="tot"' : ''}>${x ?? '—'}</td>`).join('')}</tr>`; };
  const pctOr = (a, k) => capOk(a) ? fmt.pct(a.pct[k] || 0) : a.pct ? 'n/m' : null;
  const anyOver = cols.some(c => c.a.over > 0 && capOk(c.a));
  const pre = it => `${it.label}: ${fmt.money(it.pre, cur)}${it.tax ? ' before tax' : ''}`;
  // One-offs: what was taken out, item by item in the tooltip; years before the statements as reported, not checked
  const ooCell = (a, c) => {
    if (!a.checked && !c.isTotal) return `<span class="calc" title="Before the statements as reported this page reads, so one-offs weren't checked; reported net income is used">n/c</span>`;
    const its = c.isTotal ? [] : a.items;
    const v = money(-a.oneOff);
    return its.length ? `<span class="calc" title="${esc(its.map(pre).join('\n'))}">${v}</span>` : a.oneOff ? v : '–';
  };
  const fin = ca.financial;
  const body = [
    row(fin ? 'Net income to common' : 'Net income to common, reported', a => money(a.reported)),
    row('One-off charges added back, gains taken out (after tax)', ooCell, 'ind'),
    row(fin ? 'Normalized net income = 100%' : 'Normalized earnings = 100%', a => `<b>${money(a.earnings)}</b>`, 'sub'),
    ...ca.uses.map(([k, label]) => row(label, a => pctOr(a, k))),
    row('Total spent', a => capOk(a) ? `<b>${fmt.pct(a.spent / a.earnings)}</b>` : a.pct ? 'n/m' : null, 'sub'),
    ...(anyOver ? [
      row('Spent beyond earnings', a => !capOk(a) ? null : a.over > 0 ? money(a.over) : '0'),
      row('… from new debt', a => capOk(a) && a.funded ? money(a.funded.debt) : null, 'ind'),
      row('… from new stock', a => capOk(a) && a.funded ? money(a.funded.stock) : null, 'ind'),
      row('… from cash on hand or other', a => capOk(a) && a.funded ? money(a.funded.other) : null, 'ind')] : []),
    ...(fin ? [] : [
      row('Net borrowing (+) or paydown (−)', a => a.netBorrow == null ? null : a.debtFromBalance ? `<span class="calc" title="Change in total debt on the balance sheet">${money(a.netBorrow)}</span>` : money(a.netBorrow)),
      row('Organic reinvestment, built up', () => '', 'sub'),
      row('Capex', a => a.capex == null ? null : money(a.capex), 'ind'),
      row('Less D&amp;A', a => a.da == null ? null : money(-a.da), 'ind'),
      row('Working capital and other operating items', a => a.wcOther == null ? null : money(a.wcOther), 'ind',
        'Cash from operations not explained by net income, D&A, stock pay and the non-cash one-offs, sign turned: a build is a use'),
      row('Net organic reinvestment', a => `<b>${money(a.organic)}</b>`, 'ind'),
      row('Memo: change in invested capital, less acquisitions', a => a.icLessDeals == null ? null : money(a.icLessDeals), 'ind',
        'Debt + lease liabilities + equity − cash − short-term investments, change over the period, less businesses bought')]),
  ].join('');
  const nm = cols.some(c => !capOk(c.a));
  const tax = fmt.pct(ca.taxRate);
  const unc = ca.unchecked.length ? ` ${esc(ca.unchecked.join(', '))} come before the statements as reported this page reads, so they stay at reported net income (n/c).` : '';
  const note = fin
    ? `Normalized net income is net income to common with one-offs taken out after tax: goodwill impairments, deal and integration costs, litigation, debt extinguishment, divestitures and discontinued operations, as the company shows them in its cash flow and income statements. ${co.bdc ? 'For a BDC, realized and unrealized gains and losses on its investments come out too, which leaves net investment income, and no tax applies, since it pays out its income as a regulated investment company.' : `Gains and losses on investments, loans and securities stay in, since they're the business.`} For a bank or insurer, cash from operations mixes in lending, trading and investment flows, so it isn't earnings; the chart shows payout (dividends and buybacks), deals, and what was kept to grow capital. Debt is part of a financial company's funding, so it isn't treated as a use.`
    : `Normalized earnings is net income to common with one-offs taken out after tax at the company's own ${tax} effective rate (goodwill impairments and discontinued operations carry none): the non-cash items the company adds back in its cash flow statement (impairments, gains and losses on sales, divestitures and debt extinguishment, fair-value marks, discontinued operations) and the cash charges on the face of its income statement (restructuring, deal and integration costs, litigation). Hover a one-off figure for the items. Stock pay stays in as a cost.
       Organic reinvestment, net, is capex less D&amp;A plus the investment in working capital and other operating items, which is the cash flow statement's own reconciliation left after net income, D&amp;A, stock pay and the non-cash one-offs. So normalized earnings less organic reinvestment ties to cash from operations less capex, apart from stock pay and the one-offs. When D&amp;A runs above capex or working capital is released, it's negative and drawn below zero: capital the business handed back. The memo row is the same idea measured on the balance sheet (the change in invested capital less acquisitions); the two part with currency, other comprehensive income and one-offs.
       Acquisitions are businesses bought net of cash acquired, plus property bought for REITs. Debt paydown is debt repaid less debt issued, when positive; where a company doesn't tag those, it's the fall in total debt on the balance sheet (shown as computed). Kept or other is what's left: cash build, investments, the cash cost of one-offs and everything else.`;
  return `<section id="cap"><h2>Capital allocation</h2>
    <div class="combos">${capSvg(ca, cur)}</div>
    <div class="tw"><table class="gtab cap"><thead><tr><th class="corner lft" scope="col">${esc(cur)}</th>${head}</tr></thead><tbody>${body}</tbody></table></div>
    <p class="note">${note}${unc} When a year's uses are more than its earnings, the bar runs past the 100% line and the table shows how the gap was paid for: new debt first, then new stock, then cash on hand or other.${nm ? ' n/m: normalized earnings were negative, or so small that the uses ran past ten times them, so shares of earnings mean little that year.' : ''} From SEC cash flow and income statements; LTM is the last four quarters.</p></section>`;
}

// ---------- statement tables ----------
// Row spec: [label, line, format, rowClass, heat]; format: m (millions), neg (shown negative), pct, ps, sh, x, …
const PL = [
  ['Revenue', 'revenue', 'm', 'total'], ['YoY', 'revenueYoY', 'pct', 'ratio'], ['YoY, same number of days', 'revenueYoYSame', 'pct', 'ratio'],
  ['Cost of revenue', 'cogs', 'neg'], ['Gross profit', 'grossProfit', 'm', 'total'], ['Gross margin', 'grossMargin', 'pct', 'ratio'],
  ['R&D', 'rnd', 'neg'], ['SG&A', 'sga', 'neg'], ['Other operating expenses', 'otherOpex', 'neg'],
  ['Operating income (EBIT)', 'opIncome', 'm', 'total'], ['Operating margin', 'opMargin', 'pct', 'ratio'],
  ['Interest expense', 'interestExp', 'neg'], ['Other income (expense)', 'otherNonop', 'm'], ['Pretax income', 'pretax', 'm'], ['Income tax', 'tax', 'neg'], ['Effective tax rate', 'taxRate', 'pct', 'ratio'],
  ['Equity-method, discontinued and other', 'otherBelowTax', 'm'], ['  of which discontinued operations', 'discOps', 'm'],
  ['Net income incl. NCI', 'netIncomeTotal', 'm'], ['To noncontrolling interests and preferred', 'nciPref', 'neg'], ['Net income to common', 'netIncome', 'm', 'total'], ['Net margin', 'netMargin', 'pct', 'ratio'],
  ['Diluted shares', 'sharesDiluted', 'sh'], ['Diluted EPS (continuing operations where a business was sold)', 'eps', 'ps', 'total'], ['EPS YoY', 'epsYoY', 'pct', 'ratio'],
  ['Diluted EPS as reported, incl. discontinued', 'epsTotal', 'ps'],
  ['#Other', null], ['D&A', 'da', 'm'], ['EBITDA (EBIT + D&A)', 'ebitda', 'm'], ['EBITDA margin', 'ebitdaMargin', 'pct', 'ratio'],
  ['Stock-based comp', 'sbc', 'm'], ['SBC % revenue', 'sbcPct', 'pct', 'ratio', 'lowGood'],
  ['#Period length', null], ['Days in period', 'periodDays', 'int'], ['Revenue per week', 'revPerWeek', 'm'],
];
const CF = [
  ['Net income incl. NCI', 'netIncomeTotal', 'm'], ['D&A', 'da', 'm'], ['Stock-based comp', 'sbc', 'm'], ['Working capital and other', 'wcOther', 'm'],
  ['Cash from operations', 'cfo', 'm', 'total'], ['Capex (PP&E + software)', 'capex', 'neg'],
  ['Free cash flow', 'fcf', 'm', 'total'], ['FCF margin', 'fcfMargin', 'pct', 'ratio'], ['FCF YoY', 'fcfYoY', 'pct', 'ratio'],
  ['FCF after SBC', 'fcfAfterSbc', 'm'], ['Acquisitions', 'acquisitions', 'neg'], ['FCF after acquisitions', 'fcfAfterAcq', 'm'],
  ['FCF per diluted share', 'fcfPerShare', 'ps', 'total'], ['FCF % net income', 'fcfToNI', 'pct', 'ratio'], ['Capex ÷ D&A', 'capexToDA', 'x', 'ratio'],
  ['#Capital allocation', null], ['Buybacks', 'buybacks', 'neg'], ['Dividends', 'dividends', 'neg'], ['Debt issued', 'debtIssued', 'm'], ['Debt repaid', 'debtRepaid', 'neg'],
  ['#Totals', null], ['Other investing', 'cfiOther', 'm'], ['Cash from investing', 'cfi', 'm'], ['Other financing', 'cffOther', 'm'], ['Cash from financing', 'cff', 'm'],
  ['FX and other', 'fx', 'm'], ['Change in cash', 'cashChange', 'm', 'total'], ['Check: change in cash − CFO − CFI − CFF − FX', 'cashCheck', 'm', 'chk'],
];
const BS = [
  ['Cash & equivalents', 'cash', 'm'], ['Short-term investments', 'stInvest', 'm'], ['Receivables', 'receivables', 'm'], ['Inventory', 'inventory', 'm'], ['Other current assets', 'otherCA', 'm'],
  ['Current assets', 'currentAssets', 'm', 'total'], ['PP&E', 'ppe', 'm'], ['Operating lease ROU assets', 'rou', 'm'], ['Goodwill', 'goodwill', 'm'], ['Intangibles', 'intangibles', 'm'], ['Other assets', 'otherNCA', 'm'],
  ['Total assets', 'assets', 'm', 'total'], ['Accounts payable', 'payables', 'm'], ['Other current liabilities', 'otherCL', 'm'], ['Current liabilities', 'currentLiab', 'm', 'total'],
  ['Debt (incl. current)', 'debt', 'm'], ['  of which revolver drawn (estimate)', 'fc_revolver', 'm'], ['Operating lease liabilities', 'lease', 'm'], ['Other liabilities', 'otherNCL', 'm'], ['Total liabilities', 'liabilities', 'm', 'total'],
  ['Redeemable (temporary) equity', 'tempEquity', 'm'], ['Equity to common', 'equity', 'm'], ['Noncontrolling interests', 'nci', 'm'], ['Equity incl. NCI', 'equityTotal', 'm', 'total'],
  ['Check: assets − liabilities − equity', 'balanceCheck', 'm', 'chk'],
  ['#Derived', null], ['Net debt', 'netDebt', 'm'], ['Net debt ÷ EBITDA', 'netDebtToEbitda', 'x', 'ratio', 'lowGood'], ['Invested capital', 'investedCap', 'm', 'total'],
  ['Operating lease liabilities', 'lease', 'm'], ['Rent (operating lease cost)', 'leaseRent', 'm'], ['EBITDAR', 'ebitdar', 'm'], ['Lease-adjusted net debt', 'netDebtLeaseAdj', 'm'],
  ['Lease-adjusted net debt ÷ EBITDAR', 'netDebtLeaseAdjToEbitdar', 'x', 'ratio', 'lowGood'], ['Lease-adjusted invested capital', 'investedCapLeaseAdj', 'm'], ['Book value per share', 'bvps', 'ps'],
];
// The statements' rows, for the Sources tab's tag map
export const STATEMENT_ROWS = [['Income statement', PL], ['Cash flow', CF], ['Balance sheet', BS]];
const LNAME = {revenue: 'revenue', cogs: 'cost of revenue', grossProfit: 'gross profit', opIncome: 'operating income', pretax: 'pretax income', sga: 'SG&A', otherOpIncome: 'other operating income'};
// Years the company filed in another currency only (CRON's IFRS 40-Fs in CAD before it moved to US GAAP in USD):
// shown as filed, not converted
function curNote(m, lines) {
  const by = {};
  for (const l of lines) for (const [k, c] of Object.entries(m.lines[l] || {})) if (c?.cur) (by[c.cur] ||= new Set()).add(k);
  const lab = k => [...(m.allAnnual || []), ...(m.quarters || [])].find(p => p.key === k)?.label || k;
  const parts = Object.entries(by).map(([cur, ks]) => `${[...ks].filter(k => /^FY/.test(k)).map(lab).join(', ') || [...ks].map(lab).join(', ')} in ${cur}`);
  return parts.length ? `<p class="note"><b>Currency.</b> Some figures exist only in filings made in another currency and are shown as filed, not converted: ${esc(parts.join('; '))}. Growth across the change isn't comparable.</p>` : '';
}
// What the filings restated, and what that means for the tables, in a sentence or two
function restatedNote(m) {
  const lab = k => [...(m.allAnnual || []), ...(m.quarters || [])].find(p => p.key === k)?.label || k;
  const recent = (m.restated || []).filter(r => r.line === 'revenue' && Date.parse(r.end) > Date.now() - 6 * 365 * 864e5);
  const parts = recent.map(r => {
    const yr = r.changes.filter(c => (Date.parse(c.end) - Date.parse(c.start)) / 864e5 > 350).sort((a, b) => Math.abs(b.to - b.from) - Math.abs(a.to - a.from))[0];
    const years = [...new Set(r.changes.map(c => c.end.slice(0, 4)))].sort();
    const fl = [...new Set(r.forms)].map(f => f + 's').join(' and ').replace(/(10-[KQ])s(?=$| and)/g, (x, f) => r.forms.filter(y => y === f).length > 1 ? f + 's' : f);
    return `${r.start !== r.end ? `The ${esc(fl)} filed ${dateFmt(r.start)} to ${dateFmt(r.end)}` : `The ${esc(fl)} filed ${dateFmt(r.end)}`} restated ${esc(years.length > 1 ? years[0] + '–' + years.at(-1) : years[0])}${yr ? `: revenue for ${yr.end.slice(0, 4)} went from ${fmt.money(yr.from)} to ${fmt.money(yr.to)}` : ''}${Math.abs((yr?.to ?? 0) - (yr?.from ?? 0)) > 0.05 * Math.abs(yr?.from || 1) ? ', most likely a business moved to discontinued operations' : ''}.`;
  });
  const held = (m.held || []).filter(h => !h.fixed), fixed = (m.held || []).filter(h => h.fixed);
  const by = list => Object.entries(list.reduce((o, h) => ((o[h.line] ||= []).push(lab(h.key)), o), {})).map(([l, ks]) => `${LNAME[l] || l} for ${ks.join(', ')}`).join('; ');
  if (!parts.length && !held.length && !fixed.length) return '';
  return `<p class="note"><b>Restatements.</b> ${parts.join(' ')} Figures with a dotted underline are as first reported, before a restatement, and growth isn't shown across the change.${held.length ? ` Left blank (marked !) because the restating filing didn't re-report them, so only old-basis figures exist: ${esc(by(held))}.` : ''}${fixed.length ? ` Rebuilt from the restated lines: ${esc(by(fixed))}.` : ''}</p>`;
}
// For companies with no SEC segment data, the segment table from the person's own documents, with its page
function researchSegs(co, m) {
  const r = co.research?.segments; if (!r) return '';
  const cur = r.currency || co.stm?.currency || '', cell = v => num(v) ? `<td class="${v < 0 ? 'neg' : ''}">${(v < 0 ? '−' : '') + big(Math.abs(v))}</td>` : '<td class="gap">—</td>';
  const groups = [...new Set(r.rows.map(x => x.measure))];
  const tabs = groups.map(g => {
    const rs = r.rows.filter(x => x.measure === g);
    const title = /^revenue$/i.test(g) ? 'Segment revenue' : /^profit$/i.test(g) ? `Segment profit${r.profitLabel ? ' as ' + shortName(co.name) + ' measures it: ' + r.profitLabel : ''}` : g;
    return `<h3>${esc(title)}</h3><div class="tw"><table class="st"><thead><tr><th scope="col" class="corner">${esc(cur)}</th>${r.periods.map(p => `<th scope="col">${esc(p)}</th>`).join('')}</tr></thead><tbody>
      ${rs.map(x => `<tr><th scope="row">${esc(x.segment)}</th>${x.values.map(cell).join('')}</tr>`).join('')}</tbody></table></div>`;
  }).join('');
  return `<section id="seg"><h2>Segments</h2>${r.basis ? `<p class="lead">${esc(r.basis)}</p>` : ''}${tabs}
    <p class="note">No SEC segment data exists for this company, so these figures come from your research: ${esc(r.source || 'your documents')}${r.page ? ', ' + esc(r.page) : ''}. As written there, not checked against a filing.</p></section>`;
}
function segSection(ctx) {
  const {co, m, deep} = ctx, seg = segsOf(deep);
  if (m && co.research?.segments && !(seg?.main || seg?.prod || seg?.geo)) return researchSegs(co, m);
  if (!m || !seg) return '';
  const all = store.get('view', '5y') === 'all';
  const parts = [];
  const main = seg.main;
  const src = b => b?.filed ? ` From ${b.files?.length || 'the'} filings, ${dateFmt(b.filed.from)} to ${dateFmt(b.filed.to)}.` : '';
  if (seg.one || (seg.untagged && !(main?.basis?.length > 1))) {
    parts.push(`<p class="lead"><b>One reportable segment.</b> ${esc(shortName(co.name))} reports its business as a single segment${seg.reported === 1 ? ' (it says so in its filings)' : ''}, so the income statement is the segment.</p>`);
    const one = main?.rows?.length ? segBlock(ctx, main, {id: 's1', all}) : '';
    if (one) parts.push(`<h3>What the chief operating decision maker sees</h3><p class="note">The significant expenses and other lines tagged for the one segment (ASU 2023-07).</p>` + one);
  } else if (main) {
    parts.push(`<p class="lead">${main.basis.length} reportable segments: ${esc(main.basis.join(', '))}.${seg.reported && seg.reported !== main.basis.length ? ` The company says it has ${seg.reported}.` : ''}</p>`);
    parts.push(segBlock(ctx, main, {id: 's', all, isLines: true}));
    parts.push(`<p class="note">${esc(src(main))} Each period shows the newest filing's figure, so restated history uses the current segments. Quarter 4 is the full year less the first nine months (grey).</p>`);
    for (const [i, b] of (seg.old || []).entries()) {
      const yrs = [...b.ends.A, ...b.ends.Q].sort();
      parts.push(`<details class="more"><summary>Before the change in segments: ${esc(b.basis.join(', '))}${yrs.length ? ` (${esc(yrs[0].slice(0, 4))} to ${esc(yrs.at(-1).slice(0, 4))})` : ''}</summary>
        <p class="note">The company reported on a different set of segments then and didn't restate these years, so they're kept apart rather than joined to the lines above.${esc(src(b))}</p>${segBlock(ctx, b, {id: 'o' + i, all: true})}</details>`);
    }
  } else parts.push('<p class="note">No segment figures are tagged in the 10-K and 10-Q filings read.</p>');
  // Products and services, and regions: separate tables, % only inside groups that add up
  for (const [ax, title] of [['prod', 'Revenue by product or service'], ['geo', 'By region']]) {
    const b = seg[ax]; if (!b) continue;
    const sm = segModel(co.stm, b, {all}); if (!sm) continue;
    const v = breakdownView(b, sm.P, {id: ax});
    Object.assign(sm.m.lines, v.lines);
    const one = t => { const h = table(sm.m, t.spec, co.stm.currency || 'USD', {noBp: true}); if (/^<p class="note">No data/.test(h)) return '';
      return `<h3>${esc(title === 'By region' ? t.label + ' by region' : t.kind === 'revenue' ? title : t.label + ' by product or service')}</h3>${t.note ? `<p class="note">${esc(t.note)}</p>` : ''}${h}`; };
    // revenue stays in view; the same split of other lines (assets, pretax income by region) sits behind a summary
    const first = v.tables.find(t => t.kind === 'revenue') || v.tables[0], rest = v.tables.filter(t => t !== first).map(t => [t, one(t)]).filter(x => x[1]);
    const ts = one(first) + (rest.length ? `<details class="more"${keepOpen('seg' + ax)}><summary>${esc(title === 'By region' ? 'Other figures by region' : 'Other figures by product or service')}: ${esc(rest.map(([t]) => t.label.toLowerCase()).join(', '))}</summary>${rest.map(x => x[1]).join('')}</details>` : '');
    if (ts) parts.push(ts);
  }
  return `<section id="seg"><h2>Segments</h2>${viewsBar(m)}${parts.join('')}
    <p class="note">As each company defines them: segment profit is the measure the company reports to its chief operating decision maker, which may not be operating income. Reconciling items (corporate, eliminations) are shown, never spread across segments, and a gap between the segments and the consolidated figure is flagged in Checks.</p></section>`;
}
function viewsBar(m) {
  const v = store.get('view', '5y'), q = store.get('qs', false);
  const first = m.allAnnual[0]?.label, n = m.quarters.length;
  return `<div class="views" role="group" aria-label="Columns"><span class="cl">Show</span>
    <button type="button" data-view="5y" aria-pressed="${v === '5y'}">5 years</button><button type="button" data-view="all" aria-pressed="${v === 'all'}">Every year${v === 'all' && first ? ' (from ' + esc(first) + ')' : ''}</button>
    <button type="button" data-qs="1" aria-pressed="${q}">Every quarter${n ? ' (' + n + ')' : ''}</button>${m.restated?.length ? `
    <button type="button" data-fr="1" aria-pressed="${!!store.get('asfr', false)}" title="Each restated figure as the company first filed it; margins and growth stay on today's basis">As first reported</button>` : ''}</div>`;
}

export function statements(ctx) {
  const {co, m} = ctx;
  const cur = co.stm.currency; const unit = cur || 'USD';
  return `<section id="pl"><h2>P&amp;L to EPS</h2><p class="xlrow"><button type="button" class="xlbtn" data-xlsx title="Every statement, cash conversion, SBC and dilution, and debt, years left to right, one unit per sheet">Download the model (Excel)</button></p>${viewsBar(m)}${table(m, PL, unit)}${restatedNote(m)}${curNote(m, ['revenue', 'opIncome', 'netIncome'])}
    <p class="note">Tap a year to open its quarters, or show every year and every quarter the SEC data has (XBRL starts around 2009). Grey italic cells are computed here: ratios, LTM sums, and quarters worked out as year-to-date differences (for example Q4 = full year − 9 months). Shaded cells are a heatmap within each row: green better, red worse; growth rows by sign. Reported as filed: one-offs stay in. Tap a reported figure to open the SEC filing it came from.${m.vf ? ' Figures underlined in green were checked by hand against the filing named when you hover over them; the rest are read from the filings and pass the automatic checks.' : ''}</p></section>
  ${basisSection(ctx)}
  ${segSection(ctx)}
  <section id="cf"><h2>Cash flow to FCF per share</h2>${viewsBar(m)}${table(m, CF, unit)}
    <p class="formula">FCF = cash from operations − capex (PP&amp;E + capitalized software). FCF per share uses diluted weighted-average shares.</p></section>
  <section id="bs"><h2>Balance sheet and invested capital</h2>${viewsBar(m)}${table(m, BS, unit)}${curNote(m, ['assets', 'liabilities', 'equity'])}
    <p class="formula">Invested capital = debt + total equity − cash − short-term investments (operating leases left out; the lease-adjusted line adds the lease liabilities).<br>Net debt = debt − cash − short-term investments, before operating leases.</p>
    <p class="note">The LTM column is the latest quarter-end balance.</p></section>
  ${wcSection(ctx)}
  ${sbcSection(ctx)}
  ${debtSection(ctx)}`;
}

// ---------- working capital and cash conversion (House Style V2, 3.1) ----------
const WC = [
  ['Receivables', 'receivables', 'm'], ['Inventory', 'inventory', 'm'], ['Accounts payable', 'payables', 'm'],
  ['#Days', null], ['Days sales outstanding (DSO)', 'dso', 'int', 'ratio', 'lowGood'], ['Days inventory outstanding (DIO)', 'dio', 'int', 'ratio', 'lowGood'],
  ['Days payable outstanding (DPO)', 'dpo', 'int', 'ratio', 'level'], ['Cash conversion cycle (DSO + DIO − DPO)', 'ccc', 'int', 'total', 'lowGood'],
  ['#Cash conversion', null], ['Net income to common', 'netIncome', 'm'], ['EBITDA (EBIT + D&A)', 'ebitda', 'm'], ['Free cash flow', 'fcf', 'm'],
  ['FCF ÷ net income', 'fcfToNI', 'pct', 'ratio', 'level'], ['FCF ÷ net income, 3 years', 'fcfToNI3y', 'pct', 'ratio', 'level'],
  ['FCF ÷ EBITDA', 'fcfToEbitda', 'pct', 'ratio', 'level'], ['FCF ÷ EBITDA, 3 years', 'fcfToEbitda3y', 'pct', 'ratio', 'level'],
];
// Days that rose against the same period a year earlier in each of the latest quarters (or years): the drift
// House Style V2 asks to flag. Returns how many periods in a row, counting back from the latest.
export function driftRun(m, line, {min = 1} = {}) {
  const v = k => m.lines[line]?.[k]?.v;
  const run = keys => { let n = 0; for (let i = keys.length - 1; i >= 0; i--) { const pk = m.prevOf?.[keys[i]], a = v(keys[i]), b = pk ? v(pk) : null;
    if (num(a) && num(b) && a - b >= min) n++; else break; } return n; };
  return {q: run(m.quarters.filter(q => !q.est).map(q => q.key)), y: run((m.allAnnual || m.annual).filter(a => !a.est).map(a => a.key))};
}
export function wcSection(ctx) {
  const {co, m} = ctx;
  if (!m || co.financial) return '';
  const has = n => Object.keys(m.lines[n] || {}).length > 0;
  if (!has('dso') && !has('dpo') && !has('fcfToNI')) return '';
  const unit = co.stm.currency || 'USD', act = (m.allAnnual || m.annual).filter(a => !a.est), last = act.at(-1)?.key;
  const L = (n, k = last) => { const x = m.lines[n]?.[k]?.v; return num(x) ? x : null; }, d0 = v => (Math.round(v) < 0 ? '−' : '') + Math.abs(Math.round(v)) + ' days';
  const lead = [], flags = [];
  if (num(L('ccc'))) lead.push(`In ${esc(act.at(-1).label)} the cash conversion cycle was <b>${d0(L('ccc'))}</b>${num(L('dso')) ? `: ${Math.round(L('dso'))} days to collect` : ''}${num(L('dio')) ? `, ${Math.round(L('dio'))} days of inventory` : ''}${num(L('dpo')) ? `, less ${Math.round(L('dpo'))} days to pay suppliers` : ''}.`);
  const c3 = L('fcfToNI3y'), e3 = L('fcfToEbitda3y');
  if (num(c3)) lead.push(`Over the last three years free cash flow was <b>${fmt.pct(c3)}</b> of net income${num(e3) ? ` and <b>${fmt.pct(e3)}</b> of EBITDA` : ''}.`);
  for (const [line, name] of [['dso', 'DSO'], ['dio', 'DIO']]) {
    const r = driftRun(m, line);
    if (r.q >= 2) flags.push(`<li><b>${name} drifting up:</b> above the same quarter a year earlier in each of the last ${r.q} quarters (now ${d0(m.lines[line][m.quarters.filter(q => !q.est).at(-1).key].v)}). Rising ${line === 'dso' ? 'receivables can mean looser terms or revenue booked ahead of cash' : 'inventory can mean slowing sell-through or stock building ahead of markdowns'}.</li>`);
    else if (r.y >= 2) flags.push(`<li><b>${name} drifting up:</b> higher than the year before in each of the last ${r.y} years.</li>`);
  }
  if (num(c3) && c3 < 0.8 && num(L('netIncome')) && L('netIncome') > 0) {
    const ks = [last, m.prevOf[last], m.prevOf[m.prevOf[last]]].filter(Boolean), sum = n => ks.reduce((s, k) => s + (L(n, k) || 0), 0);
    const why = [];
    if (sum('capex') > 0 && sum('da') > 0) why.push(`capex ran ${fmt.x(sum('capex') / sum('da'))} D&amp;A`);
    if (has('wcOther')) why.push(`working capital and other operating items ${sum('wcOther') < 0 ? 'used' : 'added'} ${fmt.cm(Math.abs(sum('wcOther')), unit)}`);
    if (sum('sbc') > 0) why.push(`stock pay of ${fmt.cm(sum('sbc'), unit)} was added back`);
    flags.push(`<li><b>FCF below 80% of net income</b> over three years (${fmt.pct(c3)}). For a mature business that gap needs explaining: ${why.length ? why.join('; ') + ' over the same three years' : 'see capex and working capital in the cash flow statement'}.</li>`);
  }
  return `<section id="wc"><h2>Working capital and cash conversion</h2>${lead.length ? `<p class="lead">${lead.join(' ')}</p>` : ''}${flags.length ? `<ul class="note">${flags.join('')}</ul>` : ''}
    ${viewsBar(m)}${table(m, WC, unit)}
    <p class="formula">DSO = receivables ÷ revenue × days; DIO = inventory ÷ cost of revenue × days; DPO = payables ÷ cost of revenue × days. Years and LTM use the average of the opening and closing balances over 365.25 days; quarters use the closing balance over 91.25 days, so compare a quarter with the same quarter a year earlier. With no inventory line (a service business) the cycle is DSO − DPO. FCF = cash from operations − capex; the 3-year ratios are three years' FCF over three years' net income or EBITDA.</p>
    ${co.research?.cashConv ? `<p class="note"><b>Your research:</b> ${esc(co.research.cashConv)}</p>` : ''}
    ${Object.values(m.lines.dpo || {}).some(c => c?.basis === 'opex') ? '<p class="note">There is no cost of revenue, so DPO is payables ÷ cash operating costs (operating expenses less D&amp;A and stock pay) × days, and there is no inventory, so DIO doesn\'t apply.</p>' : ''}
    <p class="note">Payables are the company's accounts payable line; where it tags only payables and accrued liabilities together, DPO reads high. Drift is flagged when DSO or DIO is above the same period a year earlier in two or more periods running.</p></section>`;
}

// ---------- SBC and the share-count bridge (House Style V2, 3.2) ----------
const SBC_CASH = [
  ['Free cash flow', 'fcf', 'm'], ['Stock-based compensation', 'sbc', 'neg'], ['FCF − SBC', 'fcfAfterSbc', 'm', 'total'],
  ['SBC ÷ FCF', 'sbcToFcf', 'pct', 'ratio', 'lowGood'], ['FCF − SBC per diluted share', 'fcfAfterSbcPerShare', 'ps'],
];
const SBC_BRIDGE = [
  ['#Shares outstanding', null], ['Start of year', 'shStart', 'sh'], ['Gross issuance', 'shIssued', 'sh'],
  ['Options exercised', 'shIssOptions', 'sh'], ['Stock awards vested', 'shIssAwards', 'sh'], ['Employee stock purchase plan', 'shIssEspp', 'sh'],
  ['Convertibles converted', 'shIssConvert', 'sh'], ['Issued for acquisitions', 'shIssAcq', 'sh'], ['Offerings', 'shIssNew', 'sh'], ['Other or not split out', 'shIssOther', 'sh'],
  ['Less bought back', 'shBought', 'sh'], ['End of year', 'shEnd', 'sh', 'total'],
  ['Gross issuance, % of start', 'shIssuedPct', 'pct', 'ratio'], ['Bought back, % of start', 'shBoughtPct', 'pct', 'ratio'], ['Net change, % of start', 'shNetPct', 'pct', 'ratio', 'lowGood'],
  ['Buyback spending', 'buybacks', 'neg'], ['Average price paid', 'avgBuybackPx', 'ps'],
  ['#Weighted average shares', null], ['Basic', 'sharesBasic', 'sh'], ['Dilutive securities', 'dilutiveShares', 'sh'], ['Diluted', 'sharesDiluted', 'sh', 'total'],
  ['Diluted, change on the year', 'sharesDilutedYoY', 'pct', 'ratio', 'lowGood'],
];
const x1 = v => v >= 100 ? 'over 100x' : (v < 0 ? '−' : '') + Math.abs(v).toFixed(1) + 'x';
export function sbcSection(ctx) {
  const {co, m, val} = ctx;
  if (!m) return '';
  const has = n => Object.keys(m.lines[n] || {}).length > 0, fin = !!co.financial;
  if (!has('sbc') && !has('shNet') && !has('sharesDiluted')) return '';
  const unit = co.stm.currency || 'USD', k = m.latestKey, L = (n, kk = k) => { const x = m.lines[n]?.[kk]?.v; return num(x) ? x : null; };
  const lead = [];
  if (!fin && num(L('fcfAfterSbc'))) {
    const per = m.cols.find(c => c.key === k)?.label || k;
    lead.push(`FCF − SBC was <b>${fmt.cm(L('fcfAfterSbc'), unit)}</b> in ${esc(per)}${num(L('sbc')) && num(L('fcf')) && L('fcf') > 0 ? `, stock pay taking ${fmt.pct(L('sbc') / L('fcf'))} of free cash flow` : ''}.`);
    if (num(val?.evFcfAfterSbc)) lead.push(`At today's price that is <b>${x1(val.evFcfAfterSbc)}</b> EV ÷ (FCF − SBC)${num(val.fcfAfterSbcYield) ? `, a ${fmt.pct(val.fcfAfterSbcYield)} yield on market value` : ''}.`);
    else if (num(val?.ev) && L('fcfAfterSbc') <= 0) lead.push('With FCF − SBC at or below zero, EV ÷ (FCF − SBC) isn\'t meaningful.');
  }
  // Net dilution over up to five fiscal years: from the first start-of-year count to the last end-of-year count
  const ys = (m.allAnnual || m.annual).filter(a => !a.est && num(L('shEnd', a.key)) && num(L('shStart', a.key))).slice(-5);
  if (ys.length >= 2) {
    const a = L('shStart', ys[0].key), b = L('shEnd', ys.at(-1).key), n = ys.length, cagr = Math.pow(b / a, 1 / n) - 1;
    const gi = ys.map(y => L('shIssuedPct', y.key)), bb = ys.map(y => L('shBoughtPct', y.key)), avg = xs => xs.every(num) ? xs.reduce((s, v) => s + v, 0) / xs.length : null;
    lead.push(`Over ${n} years the share count went from ${fmt.sh(a)} to ${fmt.sh(b)}, <b>${cagr >= 0 ? 'up' : 'down'} ${fmt.pct(Math.abs(cagr))} a year</b>${num(avg(gi)) && num(avg(bb)) ? `: gross issuance of ${fmt.pct(avg(gi))} a year against buybacks of ${fmt.pct(avg(bb))}` : ''}.`);
  }
  const split = ys.some(y => num(L('shIssued', y.key)));
  return `<section id="sbc"><h2>SBC and dilution</h2>${lead.length ? `<p class="lead">${lead.join(' ')}</p>` : ''}
    ${viewsBar(m)}${fin ? '' : table(m, SBC_CASH, unit)}${table(m, SBC_BRIDGE, unit, {noQ: true})}
    <p class="formula">FCF = cash from operations − capex (levered: after interest paid, so EV over it mixes an enterprise value with an equity cash flow, and reads high for a company with much debt); FCF − SBC takes stock pay out as if it were paid in cash. EV ÷ (FCF − SBC) uses today's EV before operating leases and the latest FCF − SBC. The bridge runs from shares outstanding at the start of each fiscal year to the end: gross issuance = net change + shares bought back, so it includes every share issued, whatever the company tags it as; the lines under it are the ones the company tags in its equity statement, and "other" is what they leave out.</p>
    ${co.research?.dilution ? `<p class="note"><b>Your research:</b> ${esc(co.research.dilution)}</p>` : ''}
    ${!has('shEnd') && has('sharesDiluted') ? '<p class="note">The SEC data has no total of shares outstanding at each year end (companies with several share classes, such as Visa and Mastercard, tag each class), so there is no start-to-end bridge; the diluted weighted average below is the share count to follow.</p>' : ''}
    ${split ? '' : '<p class="note">The company doesn\'t tag the number of shares it bought back, so gross issuance can\'t be split from buybacks here; the net change and the buyback spending are shown.</p>'}</section>`;
}

// Debt and leverage: the ratios over time from the model, then what the debt is made of (from the latest
// 10-K or 10-Q notes), the maturity ladder, and what sits outside net debt (pensions, commitments)
const LEV = [
  ['Debt (incl. current)', 'debt', 'm'], ['Cash & equivalents', 'cash', 'm'], ['Short-term investments', 'stInvest', 'm'], ['Net debt', 'netDebt', 'm', 'total'],
  ['EBITDA', 'ebitda', 'm'], ['Net debt ÷ EBITDA', 'netDebtToEbitda', 'x', 'ratio', 'lowGood'], ['Debt ÷ EBITDA', 'grossDebtToEbitda', 'x', 'ratio', 'lowGood'],
  ['#Interest', null], ['Interest expense', 'interestExp', 'neg'], ['Operating income ÷ interest', 'interestCover', 'x', 'ratio'], ['EBITDA ÷ interest', 'ebitdaInterestCover', 'x', 'ratio'],
  ['Interest ÷ average debt', 'impliedRate', 'pct', 'ratio'],
  ['#Capital mix', null], ['Debt ÷ equity', 'debtToEquity', 'x', 'ratio'], ['Debt ÷ (debt + equity)', 'debtToCapital', 'pct', 'ratio'],
  ['#With operating leases (shown beside, never in the headline)', null], ['Operating lease liabilities', 'lease', 'm'], ['Rent (operating lease cost)', 'leaseRent', 'm'],
  ['Lease-adjusted net debt', 'netDebtLeaseAdj', 'm'], ['EBITDAR', 'ebitdar', 'm'], ['Lease-adjusted net debt ÷ EBITDAR', 'netDebtLeaseAdjToEbitdar', 'x', 'ratio', 'lowGood'],
];
const LEV_FIN = [
  ['Debt (incl. current)', 'debt', 'm'], ['Equity incl. NCI', 'equityTotal', 'm'], ['Debt ÷ equity', 'debtToEquity', 'x', 'ratio'], ['Debt ÷ (debt + equity)', 'debtToCapital', 'pct', 'ratio'],
  ['Interest expense', 'interestExp', 'neg'],
];
const rateFmt = v => num(v) ? (v * 100).toFixed(3).replace(/\.?0+$/, '') + '%' : '';
const monYr = d => { if (/^\d{4}$/.test(String(d))) return String(d); const t = new Date(String(d).slice(0, 10) + 'T12:00:00Z'); return isNaN(t) ? esc(d) : t.toLocaleDateString('en-US', {month: 'short', year: 'numeric', timeZone: 'UTC'}); };
function debtSection(ctx) {
  const {co, m, deep} = ctx;
  if (!m) return '';
  const unit = co.stm.currency || 'USD', fin = !!co.financial, d = deep?.debt, cur = d?.currency || unit;
  const money = v => fmt.cm(v, cur), L = k => { const l = m.lines[k]; return (l?.LTM ?? l?.[m.cols.at(-1)?.key])?.v; };
  const parts = [];
  // The headline
  const nd = L('netDebt'), lev = L('netDebtToEbitda'), cov = L('interestCover'), lad = L('netDebtLeaseAdjToEbitdar');
  const reg = co.type === 'bank' ? ' Regulatory capital is under FDIC and Fed.' : co.type === 'insurer' || co.type === 'life' ? ' Statutory capital is under NAIC.' : '';
  if (fin) parts.push(`<p class="lead">For a financial company, debt is funding rather than a claim on a steady EBITDA, so net debt ÷ EBITDA doesn't apply. Debt ÷ equity is ${num(L('debtToEquity')) ? '<b>' + fmt.x(L('debtToEquity')) + '</b>' : 'not available'}.${reg}</p>`);
  else if (num(nd)) parts.push(`<p class="lead">Net debt is <b>${fmt.money(nd, unit)}</b>${num(lev) ? `, <b>${fmt.x(lev)}</b> EBITDA` : ''}${num(cov) ? `, with operating income covering interest <b>${fmt.x(cov)}</b>` : ''}.${num(lad) ? ` With operating leases added to net debt and rent added back to EBITDA, it's ${fmt.x(lad)} EBITDAR.` : ''}${nd < 0 ? ' Cash and short-term investments exceed debt.' : ''}</p>`);
  parts.push(viewsBar(m) + table(m, fin ? LEV_FIN : LEV, unit));
  parts.push(fin ? '<p class="formula">Debt ÷ (debt + equity) uses total equity including noncontrolling interests.</p>'
    : `<p class="formula">Net debt = debt − cash − short-term investments, before operating leases. EBITDA = operating income + D&amp;A. Interest ÷ average debt is interest expense over the average of the opening and closing debt, a cross-check on the rates below. Lease-adjusted lines add the lease liabilities to net debt and the operating lease cost back to EBITDA, so both sides of the ratio include leases.</p>`);
  if (!d) {
    parts.push('<p class="note">The debt notes in the latest filings aren\'t tagged instrument by instrument, so the composition by tranche isn\'t shown.</p>');
    return `<section id="debt"><h2>Debt and leverage</h2>${parts.join('')}</section>`;
  }
  const src = `${esc(d.form || d.from || 'filing')} for the period ended ${dateFmt(d.at)}${d.annualAt && d.annualAt !== d.at ? `; maturities and pensions from the 10-K at ${dateFmt(d.annualAt)}` : ''}`;
  // Tranches
  const inst = d.tranches.filter(t => !t.type && (num(t.amount) || num(t.capacity))), types = d.tranches.filter(t => t.type && num(t.amount) && t.amount);
  const rateCell = t => num(t.rate) ? rateFmt(t.rate) + (t.rateKind && !/^(stated|from the name)$/.test(t.rateKind) ? ` <span class="calc">${esc(t.rateKind)}</span>` : '')
    : num(t.rateLo) && num(t.rateHi) ? `${rateFmt(t.rateLo)} to ${rateFmt(t.rateHi)}` : num(t.spread) ? `+${rateFmt(t.spread)} spread` : '—';
  if (inst.length) {
    const rows = inst.map(t => `<tr><th scope="row" class="lft">${esc(t.name)}</th><td>${num(t.amount) ? money(t.amount) : '—'}</td><td>${rateCell(t)}</td><td>${t.maturity ? monYr(t.maturity) : '—'}</td><td>${num(t.capacity) ? money(t.capacity) + (num(t.available) ? ` (${money(t.available)} undrawn)` : '') : ''}</td></tr>`).join('');
    const wl = num(d.wavg) ? `<tr class="total"><th scope="row" class="lft">Weighted average${d.wavgKind === 'range midpoint' ? ' (estimate from coupon range midpoints)' : ''}</th><td>${money(d.ratedSum)}</td><td><b>${rateFmt(d.wavg)}</b></td><td></td><td></td></tr>` : '';
    const own = d.own ? `<tr><th scope="row" class="lft">The company's own weighted average rate</th><td></td><td>${rateFmt(d.own.v)}</td><td></td><td></td></tr>` : '';
    parts.push(`<h3>What the debt is made of</h3><div class="tw"><table class="gtab"><thead><tr><th scope="col" class="corner">At ${dateFmt(d.at)}</th><th scope="col">Amount</th><th scope="col">Rate</th><th scope="col">Matures</th><th scope="col">Facility size</th></tr></thead><tbody>${rows}${wl}${own}</tbody></table></div>`);
    const covd = d.total && num(d.ratedSum) && d.total.v > 0 ? d.ratedSum / d.total.v : null;
    const notes = [];
    if (num(d.wavg)) notes.push(`The weighted average is over the ${d.rated} tranches that carry both an amount and a rate, ${money(d.ratedSum)}${num(covd) ? `, ${fmt.pct(Math.min(covd, 9.99))} of the ${money(d.total.v)} of debt the filing totals` : ''}.${d.wavgKind === 'range midpoint' ? ' The filing gives each group of notes only a range of coupons, so each group is weighted at the middle of its range.' : ''}`);
    else notes.push(`No tranche carries both an amount and a rate, so there's no weighted average${d.own ? '' : '; the interest rate the income statement implies is in the table above'}.`);
    if (d.overlap) notes.push('The tranches add to more than the total, so some may overlap (a total tagged beside its parts).');
    notes.push(`From the ${src}.`);
    parts.push(`<p class="note">${notes.join(' ')}</p>`);
  }
  if (types.length) parts.push(`<h3>By type</h3><div class="tw"><table class="gtab"><tbody>${types.map(t => `<tr><th scope="row" class="lft">${esc(t.name)}</th><td>${money(t.amount)}</td></tr>`).join('')}</tbody></table></div><p class="note">${inst.length ? 'Totals by kind of debt, with no rate tagged for each; some overlap the instruments above, so they\'re kept out of the weighted average.' : `Totals by kind of debt, at ${dateFmt(d.at)}. The filing doesn't tag a rate for each, so there's no weighted average; interest ÷ average debt above is the nearest measure.`}</p>`);
  if (d.issues?.length) parts.push(`<details class="more"><summary>Notes issued (${d.issues.length})</summary><div class="tw"><table class="gtab"><thead><tr><th scope="col" class="corner">Issue</th><th scope="col">Face</th><th scope="col">Coupon</th><th scope="col">Matures</th></tr></thead><tbody>${d.issues.map(t => `<tr><th scope="row" class="lft">${esc(t.name)}</th><td>${money(t.face)}</td><td>${num(t.rate) ? rateFmt(t.rate) : num(t.rateLo) ? `${rateFmt(t.rateLo)} to ${rateFmt(t.rateHi)}` : '—'}</td><td>${t.maturity ? monYr(t.maturity) : '—'}</td></tr>`).join('')}</tbody></table></div><p class="note">Face amounts when issued; the filing doesn't tag what's outstanding for these, so they aren't in the weighted average.</p></details>`);
  // Maturity ladder, left to right
  if (d.ladder?.length) {
    const tot = d.ladder.reduce((s, x) => s + x.v, 0);
    const newer = d.annualAt && d.annualAt !== d.at && d.total && tot > 0 && d.total.v > tot * 1.25;
    parts.push(`<h3>When it comes due</h3><div class="tw"><table class="gtab"><thead><tr><th scope="col" class="corner">From ${dateFmt(d.annualAt || d.at)}</th>${d.ladder.map(x => `<th scope="col">${esc(x.label)}</th>`).join('')}<th scope="col">Total</th></tr></thead><tbody><tr><th scope="row" class="lft">Principal due</th>${d.ladder.map(x => `<td>${money(x.v)}</td>`).join('')}<td>${money(tot)}</td></tr><tr><th scope="row" class="lft">Share</th>${d.ladder.map(x => `<td class="calc">${tot > 0 ? fmt.pct(x.v / tot) : ''}</td>`).join('')}<td></td></tr></tbody></table></div>${newer ? `<p class="note">The schedule is from the 10-K at ${dateFmt(d.annualAt)}; debt has grown to ${money(d.total.v)} since, and the new borrowing isn't in it.</p>` : ''}`);
  }
  // Outside net debt
  const call = [];
  for (const p of d.plans || []) if (!num(p.funded) && num(p.obligation)) call.push(`<li><b>${esc(p.label)}:</b> obligation ${money(p.obligation)}; plan assets aren't tagged, so the funded status isn't shown.</li>`);
  for (const p of d.plans || []) if (num(p.funded)) call.push(`<li><b>${esc(p.label)}:</b> ${p.funded < 0 ? `<span class="neg">underfunded by ${money(-p.funded)}</span>` : `overfunded by ${money(p.funded)}`}${num(p.obligation) ? ` (obligation ${money(p.obligation)}${num(p.assets) ? `, assets ${money(p.assets)}` : ''})` : ''}.</li>`);
  for (const o of d.outside || []) call.push(`<li><b>${esc(o.label)}:</b> ${money(o.v)}.</li>`);
  if (!fin && num(L('lease'))) call.push(`<li><b>Operating leases:</b> ${fmt.money(L('lease'), unit)} on the balance sheet, kept out of net debt and EV; the lease-adjusted lines above add them.</li>`);
  if (call.length) parts.push(`<h3>Outside net debt</h3><ul>${call.join('')}</ul><p class="note">Called out, never added to the headline figures. An underfunded pension is a debt-like claim; commitments and guarantees are obligations that may never be drawn.</p>`);
  return `<section id="debt"><h2>Debt and leverage</h2>${parts.join('')}</section>`;
}

// Every line of the three statements as the company reports them, in its order and labels
export function asRepSection({co, m, deep}) {
  const a = deep?.asRep; if (!a || !m) return '';
  const unit = co.stm.currency || 'USD';
  const ttl = {is: 'Worked out here: Q4 = full year − 9 months', ps: 'Worked out here from the full year and 9 months, weighted by shares',
    sh: 'Worked out here: Q4 average shares = 4 × full year − 3 × 9 months', cash: 'Taken from the quarter around it (cash at a quarter\'s start is the last one\'s end)'};
  const one = (sk, name) => {
    const t = a[sk]; if (!t?.rows?.length) return '';
    // each statement shows only the periods it has figures for
    const has = k => t.rows.some(r => t.vals[r.key]?.[k] != null);
    const cols = m.cols.filter(c => !c.isLTM && !c.est && has(c.key));
    const qs = m.quarters.filter(q => !q.est && has(q.key));
    const qOf = c => qs.filter(q => q.fy === c.fy);
    const extraQ = qs.filter(q => !cols.some(c => c.fy === q.fy) && q.fy > (cols[cols.length - 1]?.fy ?? 0));
    if (!cols.length && !qs.length) return '';
    let head = `<th scope="col" class="corner">${esc(unit)}</th>`;
    for (const c of cols) { for (const q of qOf(c)) head += `<th scope="col" class="q y${c.fy}">${esc(q.label)}</th>`;
      head += `<th scope="col">${qOf(c).length ? `<button type="button" class="yt" data-g="${c.fy}" aria-expanded="false" title="Show quarters">${esc(c.label)}<span class="pm" aria-hidden="true">+</span></button>` : esc(c.label)}</th>`; }
    for (const q of extraQ) head += `<th scope="col">${esc(q.label)}</th>`;
    let body = '';
    for (const r of t.rows) {
      if (r.abstract) { body += `<tr class="grp"><th colspan="999">${esc(r.label)}</th></tr>`; continue; }
      const v = t.vals[r.key] || {}, d = t.derived?.[r.key] || {};
      const why = r.kind === 'ps' || r.kind === 'sh' ? ttl[r.kind] : /beginning|end of|at end|start of|\bending\b/i.test(r.label) ? ttl.cash : ttl.is;
      const cell = (k, extra) => { const x = v[k];
        if (x == null) return `<td class="gap${extra}" title="Not shown separately in that period's report">n/d</td>`;
        const s = x === 0 ? '–' : r.kind === 'ps' ? fmt.ps(x) : r.kind === 'sh' ? fmt.sh(x) : fmt.m(x);
        const fx = t.fixed?.[r.key]?.[k], tip = fx ? `The company's filing put this figure on the ${esc(fx)} line; moved back here` : d[k] ? why : '';
        return `<td class="${d[k] || fx ? 'calc' : ''}${x < 0 ? ' neg' : ''}${extra}"${tip ? ` title="${tip}"` : ''}>${s}${fx ? '*' : ''}</td>`; };
      let tds = '';
      for (const c of cols) { for (const q of qOf(c)) tds += cell(q.key, ` q y${c.fy}`); tds += cell(c.key, ''); }
      for (const q of extraQ) tds += cell(q.key, '');
      body += `<tr class="${r.total ? 'total' : ''}${r.sub ? ' sub' : ''}"><th scope="row"${r.sub ? ' class="ind"' : ''}>${esc(r.label)}</th>${tds}</tr>`;
    }
    return `<h3>${esc(t.title || name)}</h3><div class="tw" tabindex="0" aria-label="${esc(name)} as reported, scrolls sideways"><table class="st${store.get('qs', false) ? ' qopen' : ''}"><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table></div>`;
  };
  const read = a.read || [];
  return `<section id="ar"><h2>Statements as reported</h2>
    ${one('is', 'Income statement')}${one('bs', 'Balance sheet')}${one('cf', 'Cash flow statement')}
    <p class="note">Every line of the three statements, in the company's own order and words, from its last ${read.filter(f => f.form !== '10-Q').length} annual and ${read.filter(f => f.form === '10-Q').length} quarterly reports. One row per line: where the company renamed or retagged a line it stays one row under the newest name, and each figure is the newest report's, so restatements win. A dash is nil, as the company shows it; n/d means that report didn't show the line separately (a condensed quarterly report often folds it into another line). Grey italic figures are worked out here: quarters the company gives only year to date (Q4 = full year − 9 months), Q4 average shares and per-share figures from the full year and nine months, and cash at the start or end of a quarter from the quarters around it. Breakdowns by class, segment or product sit indented under the line they add up to.${['is', 'bs', 'cf'].some(sk => a[sk]?.fixed) ? ' * A figure the company transposed between two lines in its own filing, put back on its line (both lines\' history and the cash flow statement show where it belongs).' : ''}</p></section>`;
}

// Industry section from applyLayout
export function typeSection({co, m}, s) {
  const unit = co.stm.currency || 'USD';
  const spec = s.rows.map(([line, label, f, o = {}]) => [label, line, f === '%' ? 'pct' : f, o.flow ? '' : 'ratio', o.hm || '']);
  let extra = '';
  if (s.cycle && m.cycle?.op) { const c = m.cycle; extra = `<div class="decomp">Operating margin over ${c.op.n} years: low <b class="dn">${fmt.pct(c.op.min)}</b> · average <b>${fmt.pct(c.op.avg)}</b> · high <b class="up">${fmt.pct(c.op.max)}</b>${num(c.midEbit) ? ` · mid-cycle EBIT on latest revenue <b>${fmt.money(c.midEbit)}</b>` : ''}</div>`; }
  return `<section id="${s.id}"><h2>${esc(s.title)}</h2>${table(m, spec, unit)}${extra}${s.note ? `<p class="note">${esc(s.note)}</p>` : ''}</section>`;
}

export function roicSection(m) {
  const R = [[`NOPAT (EBIT × ${100 - TAX * 100}%)`, 'nopat', 'm'], ['Average invested capital', 'avgIC', 'm'], ['ROIC', 'roic', 'pct', 'total', 'level'],
    ['#ROIC broken into its parts', null], ['EBIT margin', 'ebitMargin', 'pct', 'ratio', 'level'], ['× (1 − tax rate)', 'taxKeep', 'pct', 'ratio', ''], ['× asset turnover (revenue ÷ avg assets)', 'assetTurn', 'x', 'ratio', 'level'],
    ['× assets ÷ invested capital', 'capLev', 'x', 'ratio', ''], ['= ROIC (product)', 'roicProduct', 'pct', 'total', 'level'],
    ['#Lease-adjusted (operating leases in capital, lease interest out of costs)', null], ['NOPAT on EBIT + lease interest', 'nopatLeaseAdj', 'm'],
    ['Average invested capital + leases', 'avgICLeaseAdj', 'm'], ['Lease-adjusted ROIC', 'roicLeaseAdj', 'pct', 'total', 'level']];
  const k = m.latestKey, L = n => m.lines[n]?.[k]?.v;
  const dec = [L('ebitMargin'), L('assetTurn'), L('capLev'), L('roicProduct')].every(num)
    ? `<div class="decomp"><span>${m.ltm ? 'LTM' : 'Latest year'}:</span> <b>${fmt.pct(L('ebitMargin'))}</b> EBIT margin × <b>${100 - TAX * 100}%</b> × <b>${f2.format(L('assetTurn'))}x</b> turnover × <b>${f2.format(L('capLev'))}x</b> assets ÷ IC = <b class="${L('roicProduct') >= 0 ? 'up' : 'dn'}">${fmt.pct(L('roicProduct'))}</b> ROIC</div>` : '';
  const cards = m.incr.map(w => `<div class="inc"><div class="il">${esc(w.label)}</div><div class="iv${num(w.v) && w.v < 0 ? ' neg' : ''}">${num(w.v) ? fmt.pct(w.v) : 'n/m'}</div><div class="is">ΔNOPAT ${fmt.m(w.dN)} · Δcapital ${fmt.m(w.dC)}</div></div>`).join('');
  return `<section id="roic"><h2>ROIC and incremental ROIC</h2>${dec}${table(m, R, st.lastCtx?.cur || 'USD', {noQ: true})}
    ${cards ? `<h3>Incremental ROIC</h3><div class="incs">${cards}</div>` : ''}
    <p class="formula">ROIC = NOPAT ÷ average invested capital = EBIT margin × (1 − ${TAX * 100}%) × revenue ÷ average assets × average assets ÷ average invested capital.<br>Incremental ROIC = ΔNOPAT ÷ Δaverage invested capital ("n/m" when capital shrank).</p>
    <p class="note">Uses reported EBIT, not a normalized one, so one-offs, impairments and peak or trough margins flow straight through. Goodwill from acquisitions sits in capital; operating leases don't, since rent sits in EBIT (the lease-adjusted rows put both in). Assets ÷ invested capital above 1 means suppliers, customers and other non-debt liabilities fund part of the asset base.</p></section>`;
}
export function roeSection(m) {
  const R = [['Net income to common', 'netIncome', 'm'], ['Average common equity', 'avgEquity', 'm'], ['ROE', 'roe', 'pct', 'total', 'level'],
    ['Average tangible common equity', 'avgTce', 'm'], ['ROTCE', 'rotce', 'pct', 'total', 'level'], ['Book value per share', 'bvps', 'ps'], ['Tangible book per share', 'tbvps', 'ps']];
  const cards = m.incr.map(w => `<div class="inc"><div class="il">${esc(w.label)}</div><div class="iv">${num(w.v) ? fmt.pct(w.v) : 'n/m'}</div><div class="is">ΔNI ${fmt.m(w.dN)} · Δequity ${fmt.m(w.dC)}</div></div>`).join('');
  return `<section id="roe"><h2>ROE, ROTCE and incremental ROE</h2>${table(m, R, st.lastCtx?.cur || 'USD', {noQ: true})}${cards ? `<h3>Incremental ROE</h3><div class="incs">${cards}</div>` : ''}
    <p class="note">A financial company (bank, insurer, lender or BDC by its SEC industry code), so the page uses returns on equity instead of ROIC and skips the cash-flow DCF. ROTCE takes out preferred stock, goodwill and other intangibles, so acquisitions don't flatter or depress it. Where a filer gives goodwill only in its 10-K, the quarters after it carry that figure; preferred held in paid-in capital at a nominal par is taken at its liquidation preference.</p>
    <p class="formula">Basis: net income to common ÷ the average of the opening and closing common equity for the year (a two-point average). Companies often report ROE on a different basis, such as the average of each month's or quarter's equity, so the company's own figure can differ.</p></section>`;
}

export const SPECS = {PL, CF, BS, WC, SBC_CASH, SBC_BRIDGE, LEV, LEV_FIN};
