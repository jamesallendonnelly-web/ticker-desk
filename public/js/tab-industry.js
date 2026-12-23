// The Industry tab: market size and share, commodity prices, deposit and loan betas, FDIC and Fed or NAIC data, operations.
import {ratesNow, adjustedNow} from './data.js';
import {bankBetas, betaComments} from './betas.js';
import {commodityView} from './commodity.js';
import {marketHistory, kpiMarket} from './markethist.js';
import {MINUS, f0, f1, f2, short, fmt, dateFmt} from './fmt.js';
import {latestCet1} from './compute.js';
import {atYear, median, peersOf, repriced} from './peers.js';
import {quote} from './data.js';
import {ago, esc, heatOf, niceStep, num, shareFmt, statsOf, table} from './ui.js';
import {st} from './state.js';

// ---------- market size and share ----------
export function marketSection({co, deep, type, m, cur}) {
  const it = (co.market?.items || []).filter(x => x.usd || x.units || x.share != null), r = co.research;
  const naic = deep.naic?.rows?.length ? deep.naic.rows : null, fdic = deep.fdic?.matched ? deep.fdic : null;
  const parts = [];
  const mEntry = st.MARKET[co.sym] || st.MARKET[co.entry?.t], tam = tamTable(mEntry);
  if (tam) parts.push(tam);
  const hist = shareHistory(mEntry, m, type, co, cur);
  if (hist) parts.push(hist);
  if (r?.tam) parts.push(`<p class="quote">${esc(r.tam)}<span class="qs">Your research${r.asOf ? ', ' + esc(dateFmt(r.asOf)) : ''}</span></p>`);
  if (it.length) parts.push(`<div class="tw"><table class="gtab"><thead><tr><th class="corner lft" scope="col">What the 10-K says</th><th scope="col">Size</th><th scope="col">Share</th></tr></thead><tbody>${it.map(x => `<tr><td class="lft">${esc(x.text.slice(0, 420))}</td><td>${x.usd ? fmt.money(x.usd) : x.units ? short(x.units.n) + ' ' + esc(x.units.what) : '—'}${x.year ? ' (' + x.year + ')' : ''}</td><td>${x.share != null ? fmt.pct(x.share) : '—'}</td></tr>`).join('')}</tbody></table></div>`);
  if (fdic?.agg) { const q = fdic.quarters.at(-1), a = fdic.agg; parts.push(`<p class="note"><b>Share of US banking (FDIC, ${fdDate(q.REPDTE)}):</b> deposits ${fmt.pct(q.DEP / a.sum_DEP)}, loans ${fmt.pct(q.LNLSGR / a.sum_LNLSGR)}, assets ${fmt.pct(q.ASSET / a.sum_ASSET)} of every FDIC-insured bank. Details under FDIC and Fed.</p>`); }
  if (naic) { const top = [...naic].sort((a, b) => (b.share || 0) - (a.share || 0)).slice(0, 4); parts.push(`<p class="note"><b>US market share (NAIC, ${esc(naic[0].year)} direct premiums):</b> ${top.map(x => `${esc(x.line)} ${fmt.pct(x.share)} (#${x.rank})`).join('; ')}. Every line is under NAIC.</p>`); }
  const where = co.market ? ` (${co.market.form} filed ${dateFmt(co.market.date)})` : '';
  return `<section id="mkt"><h2>Market size and share</h2>${parts.join('') || `<p class="note">No market size or share figures found in the latest annual report${where}.</p>`}
    <p class="note">Read from the annual report${where}${type === 'bank' ? ', FDIC call reports' : type === 'insurer' || type === 'life' ? ', NAIC market share reports' : ''} ${tam ? ', public industry and regulator sources' : ''} and your research file. Paid sources (industry research, Euromonitor, IBISWorld) aren't used.</p></section>`;
}
const fdDate = d => d ? dateFmt(`${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6, 8)}`) : '';

// market size and the company's share year by year, oldest to newest
// card networks: market = the company's yearly volume ÷ its share, both from your research file
const KPI_MARKETS = {
  V: [{name: 'Global card purchase volume, four largest networks', volume: 'Payments volume', share: 'Global four-network volume share'},
    {name: 'Visa plus Mastercard purchase volume', volume: 'Payments volume', share: 'Share of V+MA purchase volume'}],
  MA: [{name: 'Global card purchase volume, four largest networks', volume: 'Purchase volume', share: 'Global four-network volume share'}],
  AXP: [{name: 'Global card purchase volume, four largest networks', volume: 'Worldwide network volume', share: 'Global four-network volume share'},
    {name: 'US card volume, Visa plus Mastercard plus Amex', volume: 'US volume', share: 'Share of V+MA+AXP US volume'}],
};
const LINE_NAME = {revenue: 'revenue', assets: 'total assets', deposits: 'total deposits', loans: 'total loans', volume: 'volume'};
function shareHistory(entry, m, type, co, cur) {
  if (!m) return '';
  const fin = type === 'bank' || co.bdc;
  // a share counted in tons, units or volume can't follow revenue (price moves it too): it shows only the years a source gives
  const volume = mk => mk.driver === 'none' || (type === 'bank' && !mk.driver) || (!['deposits', 'loans'].includes(mk.driver) && /\b(units?|volumes?|shipments?|tons?|tonnes|Mt|orders|patients|harvest|BBF|lbs|carloads|users|purchase volume|billed business)\b/i.test(mk.shareBasis || ''));
  const yearly = id => { const y = st.commod?.markets?.[id]?.years; return y ? Object.fromEntries(Object.entries(y).map(([k, v]) => [+k, v])) : null; };
  const hs = (entry?.markets || []).map(mk => { const by = mk.driver && mk.driver !== 'none' ? mk.driver : fin ? 'assets' : 'revenue';
      const h = marketHistory(mk, m, {by, series: mk.series ? yearly(mk.series) : null, scaleShare: type !== 'life' && !volume(mk)});
      return h && {...h, scaled: !volume(mk) && type !== 'life', vol0: volume(mk) && !mk.history?.length && (mk.driver === 'none' || (type === 'bank' && !mk.driver) ? 'line' : 'vol'), srcName: mk.series ? st.commod?.markets?.[mk.series] : null}; })
    .filter(h => h && h.years.length > 1 && (h.size.filter(num).length > 1 || h.share.filter(num).length > 1));
  const sym = co.sym || co.entry?.t;
  for (const k of KPI_MARKETS[sym] || []) { const h = kpiMarket(co.research?.kpis, k); if (h) hs.push(h); }
  if (!hs.length) return '';
  const ctag = '<span class="ctag" title="Claude estimate, worked out from the sources">Claude</span>';
  const cell = (txt, tag) => txt == null ? '<td>—</td>' : `<td${tag === 'cl' ? ' class="cl"' : tag === 'fed' || tag === 'kpi' ? ` class="${tag}"` : ''}>${txt}</td>`;
  const units = (v, what) => short(v) + (what ? ' ' + esc(what) : '');
  const blocks = hs.map(h => {
    const head = h.years.map((y, i) => `<th scope="col">${y}${h.est[i] ? 'E' : ''}</th>`).join('');
    const row = (label, vals, f, tags) => !vals?.some(num) ? '' : `<tr><td class="lft">${label}</td>${vals.map((v, i) => cell(num(v) ? f(v) : null, tags ? tags[i] : 'src')).join('')}</tr>`;
    const gTag = h.sizeTag.map((t, i) => !i ? null : t === 'cl' || h.sizeTag[i - 1] === 'cl' ? 'cl' : t);
    let body = row('Market size', h.size, v => fmt.money(v, h.currency), h.sizeTag) + row('Market growth', h.growth, v => fmt.pct(v), gTag);
    if (h.vol) body += row(`Market volume`, h.vol, v => units(v, h.unitWhat), null);
    if (h.coVol) body += row(`Company volume`, h.coVol, v => units(v, h.unitWhat), null);
    else if (h.scaled || h.kpi) body += row(`Company ${LINE_NAME[h.by] || h.by}`, h.rev, v => fmt.money(v, h.kpi ? 'USD' : cur), h.kpi ? h.shareTag : null);
    body += row('Share', h.share, shareFmt, h.shareTag);
    const notes = [h.note && esc(h.note), h.series && h.srcName && `Market size moves with the ${esc(h.srcName.label.toLowerCase())} (${esc(h.srcName.src)}), scaled to the sourced year.`,
      h.kpi && `From your research file: ${esc(h.kpi.volume)} and ${esc(h.kpi.share)}; the market is the volume divided by the share.`,
      h.vol0 === 'vol' && 'The share is counted in volume, so only the sourced year is shown: prices move revenue too, so it can’t stand in for volume.',
      h.vol0 === 'line' && 'The company reports no line that matches this market alone, so only the sourced year is shown.'].filter(Boolean);
    return `<figure class="combo">${shareSvg(h)}</figure><div class="tw"><table class="gtab mhist"><thead><tr><th class="corner lft" scope="col">${esc(h.name)}</th>${head}</tr></thead><tbody>${body}</tbody></table></div>${notes.length ? `<p class="note">${notes.join(' ')}</p>` : ''}`;
  }).join('');
  return `<h3>Market and share over time</h3>${blocks}<p class="note">Years run oldest to newest; E marks the model's estimate years. Figures in plain type come from a source; grey ones tagged ${ctag} are Claude's: the market runs at the source's growth rate, and the share moves with the company's own line against the market.</p>`;
}
function shareSvg(h) {
  const W = 400, H = 150, L = 8, R = 40, T = 10, B = 22, pw = W - L - R, ph = H - T - B, n = h.years.length, bw = pw / n, cx = i => L + bw * (i + 0.5);
  const sz = h.size.filter(num), sMax = Math.max(...sz, 0) || 1, yb = v => T + (1 - v / sMax) * ph;
  const sh = h.share.filter(num); let g = '';
  h.size.forEach((v, i) => { if (num(v)) g += `<rect class="cb${h.est[i] ? ' est' : ''}" x="${(cx(i) - bw * 0.3).toFixed(1)}" y="${yb(v).toFixed(1)}" width="${(bw * 0.6).toFixed(1)}" height="${(T + ph - yb(v)).toFixed(1)}"><title>${h.years[i]} market: ${esc(fmt.money(v, h.currency))}</title></rect>`; });
  if (sh.length) {
    let lo = Math.min(...sh), hi = Math.max(...sh); const pad = (hi - lo) * 0.15 || hi * 0.1 || 0.01; lo = Math.max(0, lo - pad); hi += pad;
    const yp = v => T + (hi - v) / (hi - lo) * ph; let d = '', on = false;
    h.share.forEach((v, i) => { if (!num(v)) { on = false; return; } d += (on ? 'L' : 'M') + cx(i).toFixed(1) + ' ' + yp(v).toFixed(1); on = true; });
    g += `<path class="cl0" d="${d}"/>` + h.share.map((v, i) => num(v) ? `<circle class="cd0" cx="${cx(i).toFixed(1)}" cy="${yp(v).toFixed(1)}" r="2.4"><title>${h.years[i]} share: ${esc(shareFmt(v))}</title></circle>` : '').join('');
    for (const v of [hi - pad, lo + (lo > 0 ? pad : 0)]) g += `<text class="ca" x="${W - R + 4}" y="${(yp(v) + 3.5).toFixed(1)}">${esc(shareFmt(v))}</text>`;
  }
  g += h.years.map((y, i) => `<text class="cx" x="${cx(i).toFixed(1)}" y="${H - 8}">${y}${h.est[i] ? 'E' : ''}</text>`).join('');
  return `<figcaption>${esc(h.name)}: market size and share</figcaption><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(h.name)} market size by year with the company's share">${g}</svg><div class="ckey"><span><i class="kb"></i>Market size (${esc(h.currency || 'USD')})</span><span><i class="kl0"></i>Share</span></div>`;
}

// ---------- banks: FDIC call reports, the Fed's H.8, regulatory capital, loan book ----------
const LOAN_TYPES = [['LNRECONS', 'Construction and land'], ['LNREMULT', 'Multifamily'], ['LNRENRES', 'Other commercial real estate (nonfarm nonresidential)'], ['LNRERES', 'Residential (1–4 family)'],
  ['LNREAG', 'Farmland'], ['LNCI', 'Commercial and industrial'], ['LNCRCD', 'Credit card'], ['LNAUTO', 'Auto'], ['LNCONOTH', 'Other consumer'], ['LNAG', 'Agricultural'], ['LNMUNI', 'Municipal'], ['LS', 'Leases']];
// Deposit and loan betas: how much of each move in fed funds the bank passed through to its deposit costs and loan yields
const rate2 = v => num(v) ? (v * 100).toFixed(2) + '%' : '—';
const beta0 = v => num(v) ? (v < 0 ? '−' : '') + Math.abs(Math.round(v * 100)) + '%' : '—';
const BETA_KIND = {deposit: 'Deposit beta', 'interest-bearing': 'Interest-bearing deposit beta', 'liquid deposit': 'Liquid deposit beta', loan: 'Loan beta', asset: 'Asset beta'};

// Shown when the filings carry interest on deposits or on loans, or management has given a beta on a call
const betaNotes = sym => adjustedNow()?._betaNotes?.[sym] || [];
export const betasHas = (m, calls, sym) => ['depIntExp', 'loanIntInc'].some(n => Object.values(m.lines[n] || {}).some(x => num(x?.v))) || betaComments(calls).length > 0 || betaNotes(sym).length > 0;
export function betasSection({co, m}, calls) {
  const rates = ratesNow();
  const parts = [];
  if (!rates) return `<section id="betas"><h2>Deposit and loan betas</h2><p class="note">Loading the fed funds history…</p></section>`;
  if (!rates.ff?.length) return `<section id="betas"><h2>Deposit and loan betas</h2><p class="note">The fed funds history didn't load, so betas can't be worked out just now.</p></section>`;
  const b = bankBetas(m, rates);
  const said = betaComments(calls);
  if (!b || b.none) {
    parts.push(`<p class="note">${esc(co.sym)} doesn't tag interest expense on deposits or interest and fees on loans in its filings, so betas can't be worked out from them${said.length ? '. What management has said is below' : ''}.</p>`);
  } else {
    const {rows, cycles, est} = b;
    const cur = cycles.at(-1), done = [...cycles].reverse().find(c => !c.open);
    const leg = c => `${c.up ? 'rose' : 'fell'} ${(Math.abs(c.dff) * 100).toFixed(2)} points from ${c.from} to ${c.to}`;
    const say = (c, k, what) => num(c?.[k]) ? `${what} moved <b>${beta0(c[k])}</b> as much` : null;
    const lead = c => [say(c, 'dep', 'the cost of deposits'), say(c, 'loan', 'the loan yield')].filter(Boolean).join(' and ');
    const s = [];
    if (cur) s.push(`Fed funds ${leg(cur)}${cur.open ? ' (the latest quarter)' : ''}; ${lead(cur) || 'the bank\'s rates aren\'t tagged at both ends'}.`);
    if (done && done !== cur) s.push(`In the cycle before, when fed funds ${leg(done)}, ${lead(done)}.`);
    if (s.length) parts.push(`<p class="lead">${s.join(' ')}</p>`);
    // Cycles, oldest to newest, left to right
    if (cycles.length) {
      const cs = cycles.slice(-6);
      const r = (label, f) => `<tr><th scope="row">${label}</th>${cs.map(c => `<td class="calc">${f(c)}</td>`).join('')}</tr>`;
      const KN = {dep: 'deposit beta', ibDep: 'interest-bearing deposit beta', loan: 'loan yield beta'};
      const bc = (c, k) => beta0(c[k]) + (c[k + 'Span'] ? '†' : '');
      const spans = cs.flatMap(c => Object.keys(KN).filter(k => c[k + 'Span']).map(k => `${KN[k]}, ${c.up ? 'hiking' : 'cutting'} cycle: ${esc(c[k + 'Span'][0])} to ${esc(c[k + 'Span'][1])}`));
      const neg = cs.flatMap(c => Object.keys(KN).filter(k => num(c[k]) && c[k] < 0).map(k => `${KN[k]}, ${c.up ? 'hiking' : 'cutting'} ${esc(c.from)}–${esc(c.to)}`));
      parts.push(`<h3>By rate cycle</h3><div class="tw"><table class="st"><thead><tr><th scope="col" class="corner">Cycle</th>${cs.map(c => `<th scope="col">${c.up ? 'Hiking' : 'Cutting'} ${esc(c.from)}–${esc(c.to)}${c.open ? '*' : ''}</th>`).join('')}</tr></thead><tbody>
        ${r('Fed funds change', c => (c.dff >= 0 ? '+' : '−') + (Math.abs(c.dff) * 100).toFixed(2) + ' pts')}
        ${r('Deposit beta', c => bc(c, 'dep'))}
        ${cs.some(c => num(c.ibDep)) ? r('Interest-bearing deposit beta', c => bc(c, 'ibDep')) : ''}
        ${r('Loan yield beta', c => bc(c, 'loan'))}</tbody></table></div>
        <p class="formula">Beta = change in the rate from the cycle's first quarter to its last ÷ change in average fed funds over the same quarters. A cycle starts where fed funds turned by at least 0.75 points.${cs.some(c => c.open) ? ' * Still running: measured to the latest quarter, so a lagging beta can keep rising.' : ''}${spans.length ? ` † The filings lack that figure at the turn, so the nearest quarter at the same fed funds level is used: ${spans.join('; ')}.` : ''}${neg.length ? ` A negative beta means the rate moved against fed funds, which points to a change in the mix (an acquisition, or a shift toward higher-yielding loans or costlier deposits) rather than pricing: ${neg.join('; ')}.` : ''}</p>`);
    }
    // Quarterly, the last 12 reported quarters and the next 8 estimates, left to right
    const act = rows.filter(r => !r.est), shown = [...act.slice(-12), ...rows.filter(r => r.est && num(r.ff)).slice(0, 8)];
    const td = (r, k, f) => { const v = r[k]; if (!num(v)) return '<td class="gap">—</td>'; return `<td class="${r.est ? 'est' : 'calc'}${v < 0 ? ' neg' : ''}">${f(v)}</td>`; };
    const line = (label, k, f) => shown.some(r => num(r[k])) ? `<tr><th scope="row">${label}</th>${shown.map(r => td(r, k, f)).join('')}</tr>` : '';
    parts.push(`<h3>By quarter</h3><div class="tw"><table class="st"><thead><tr><th scope="col" class="corner">Annualized</th>${shown.map(r => `<th scope="col"${r.est ? ' class="est"' : ''}>${esc(r.label)}</th>`).join('')}</tr></thead><tbody>
      ${line('Fed funds (quarter average)', 'ff', rate2)}
      ${line('Cost of deposits', 'dep', rate2)}
      ${line('Cost of interest-bearing deposits', 'ibDep', rate2)}
      ${line('Loan yield', 'loan', rate2)}
      ${line('Deposit beta, quarter on quarter', 'depQ', beta0)}
      ${line('Loan yield beta, quarter on quarter', 'loanQ', beta0)}</tbody></table></div>`);
    const why = Object.entries(est).map(([k, v]) => `${k === 'dep' ? 'deposit cost' : k === 'ibDep' ? 'interest-bearing deposit cost' : 'loan yield'} ${v.flat ? `: ${esc(v.from)}` : ` at ${beta0(v.v)}, the beta of ${esc(v.from)}`}`);
    const path = b.sep ? `the Fed's median projections for year-end fed funds (${b.sep.path.map(([y, v]) => `${y} ${v.toFixed(2)}%`).join(', ')}${num(b.sep.longer) ? `, longer run ${b.sep.longer.toFixed(2)}%` : ''}), straight-line from the latest month` : 'fed funds held at the latest month, since the Fed\'s projections didn\'t load';
    parts.push(`<p class="formula">Cost of deposits = interest expense on deposits, annualized for the days in the quarter, ÷ the average of opening and closing deposits; interest-bearing uses interest-bearing deposits only. Loan yield = interest and fees on loans ÷ average loans, before the allowance. Fed funds = the average of the quarter's monthly effective rates (FRED). Quarter-on-quarter betas show only where fed funds moved at least 0.10 points.${why.length ? ` Estimates take fed funds from ${path}, and move the ${why.join('; ')}. They are separate from the model's NII estimates, which run on the net interest margin.` : ''}</p>`);
  }
  if (said.length) {
    const what = c => (c.lo != null ? `${beta0(c.lo)}–${beta0(c.hi)}` : beta0(c.v));
    const sense = {achieved: 'so far', expected: 'expected', 'prior cycle': 'last cycle'};
    parts.push(`<h3>What management said</h3><ul class="facts">${said.slice(0, 12).map(c => `<li><b>${esc(BETA_KIND[c.kind] || 'Beta')}</b> ${what(c)}${c.cycle ? ` (${c.cycle === 'hiking' ? 'rising rates' : 'falling rates'}, ${esc(sense[c.sense] || c.sense)})` : c.sense ? ` (${esc(sense[c.sense] || c.sense)})` : ''} · ${esc(c.title || 'call')}, ${dateFmt(c.date)}</li>`).join('')}</ul>
      <p class="formula">Read from management's remarks and answers on the earnings calls; figures only.</p>`);
  }
  const notes = betaNotes(co.sym);
  if (notes.length) parts.push(`<h3>${said.length ? 'Management\'s comments, summarized' : 'What management said'}</h3><ul class="facts">${notes.map(n => n.points.map(x => `<li>${esc(x)} <span class="note">· ${esc(n.call)}${n.date ? `, ${dateFmt(n.date)}` : ''}</span></li>`).join('')).join('')}</ul>
      <p class="formula">Claude's summaries of management's remarks on the calls, not quotes.</p>`);
  return `<section id="betas"><h2>Deposit and loan betas</h2>${parts.join('')}</section>`;
}

export function bankSection({co, deep}) {
  const f = deep.fdic, parts = [];
  const head = co.bankCapital?.head;
  if (head) {
    const cap = [['CET1 ratio', head.cet1], ['CET1 minimum (incl. buffers)', head.cet1Min], ['Tier 1 ratio', head.tier1], ['Total capital ratio', head.total], ['Tier 1 leverage', head.leverage], ['Supplementary leverage', head.slr]].filter(([, r]) => r);
    const bc = co.bankCapital, c1 = latestCet1(co, adjustedNow()?.[co.sym]), c1Later = c1 && c1.end > bc.date;
    parts.push(`<h3>Regulatory capital (${esc(bc.form || co.latestQ?.form || '10-K')}, ${dateFmt(bc.date)})</h3>${c1Later ? `<p class="note">CET1 ratio at ${dateFmt(c1.end)}: <b>${fmt.pct(c1.v)}</b> (${esc(c1.from === 'financial supplement' ? "the company's financial supplement" : c1.from + ' text')}); the table below is the last filing that tags the full set.</p>` : ''}<div class="tw"><table class="gtab"><tbody>${cap.map(([l, r]) => `<tr><th scope="row">${l}</th><td>${fmt.pct(r.v)}</td><td class="lft note">${esc(r.dims || 'consolidated')}</td></tr>`).join('')}
      ${head.rwa ? `<tr><th scope="row">Risk-weighted assets</th><td>${fmt.money(head.rwa.v)}</td><td class="lft note">${esc(head.rwa.dims || '')}</td></tr>` : ''}${head.cet1Cap ? `<tr><th scope="row">CET1 capital</th><td>${fmt.money(head.cet1Cap.v)}</td><td></td></tr>` : ''}</tbody></table></div>`);
  }
  const lq = co.latestQ?.loans || co.ops?.loans;
  if (lq?.axes?.length) {
    const ax = lq.axes[0];
    // The same loans can be tagged under two names (card receivables and card portfolio): keep one
    const seen = new Set(); const mems = Object.entries(ax.members).sort((a, b) => b[1] - a[1]).filter(([, v]) => { const k = Math.round(v / 1e6); if (seen.has(k)) return false; seen.add(k); return true; });
    const tot = lq.total || mems.reduce((s, [, v]) => s + v, 0);
    parts.push(`<h3>Loan book by type, as the company reports it (${dateFmt(lq.date)})</h3><div class="tw"><table class="gtab"><thead><tr><th class="corner lft" scope="col">Class</th><th scope="col">Amount</th><th scope="col">% of loans</th></tr></thead><tbody>
      ${mems.slice(0, 20).map(([k, v]) => `<tr><th scope="row" class="lft">${esc(k)}</th><td>${fmt.m(v)}</td><td class="calc">${tot ? fmt.pct(v / tot) : '—'}</td></tr>`).join('')}
      ${lq.total ? `<tr class="total"><th scope="row">Total loans</th><td>${fmt.m(lq.total)}</td><td></td></tr>` : ''}</tbody></table></div>`);
  }
  if (!f) parts.push('<p class="note">Reading FDIC call reports and the Fed\'s H.8…</p>');
  else if (f.error) parts.push(`<p class="note">FDIC data didn't load: ${esc(f.error)}</p>`);
  else if (!f.matched) parts.push(`<p class="note">No FDIC-insured bank with $500M+ of assets is owned by a holding company named like "${esc(f.tried)}", so there's no call-report data.</p>`);
  else {
    const qs = f.quarters.slice(-12), q = qs.at(-1), a = f.agg;
    const pc = (x, y) => num(x) && y ? fmt.pct(x / y) : '—';
    const t = (x) => num(x) ? fmt.m(x * 1e3) : '—';   // FDIC reports thousands
    if (a) {
      const h8 = f.h8;
      parts.push(`<h3>Share of US banking (${fdDate(q.REPDTE)})</h3><div class="tw"><table class="gtab"><thead><tr><th class="corner lft" scope="col"></th><th scope="col">${esc(co.sym)} banks</th><th scope="col">All FDIC-insured</th><th scope="col">Share</th><th scope="col">vs Fed H.8</th></tr></thead><tbody>
        <tr><th scope="row">Deposits</th><td>${t(q.DEP)}</td><td>${t(a.sum_DEP)}</td><td class="calc">${pc(q.DEP, a.sum_DEP)}</td><td class="calc">${h8?.deposits ? pc(q.DEP * 1e3, h8.deposits.v) : '—'}</td></tr>
        <tr><th scope="row">Loans and leases</th><td>${t(q.LNLSGR)}</td><td>${t(a.sum_LNLSGR)}</td><td class="calc">${pc(q.LNLSGR, a.sum_LNLSGR)}</td><td class="calc">${h8?.loans ? pc(q.LNLSGR * 1e3, h8.loans.v) : '—'}</td></tr>
        <tr><th scope="row">Assets</th><td>${t(q.ASSET)}</td><td>${t(a.sum_ASSET)}</td><td class="calc">${pc(q.ASSET, a.sum_ASSET)}</td><td></td></tr></tbody></table></div>
        <p class="note">${esc(co.sym)} banks: ${f.banks.map(b => esc(b.name) + ' (' + esc(b.state) + ')').join(', ')}. FDIC totals cover ${a.count ? f0.format(a.count) + ' ' : ''}insured banks and savings institutions; the Fed's H.8 covers all commercial banks in the US${h8?.deposits ? `, week of ${dateFmt(h8.deposits.date)}: deposits ${fmt.money(h8.deposits.v)}, loans ${fmt.money(h8.loans?.v)}` : ''}.</p>`);
    }
    // Loan book by type vs the industry
    const lt = LOAN_TYPES.filter(([k]) => num(q[k]) && q[k] > 0);
    if (lt.length) {
      const tot = q.LNLSGR || lt.reduce((s, [k]) => s + q[k], 0);
      parts.push(`<h3>Loan book exposure (call report, ${fdDate(q.REPDTE)})</h3><div class="tw"><table class="gtab"><thead><tr><th class="corner lft" scope="col">Type</th><th scope="col">Amount</th><th scope="col">% of loans</th><th scope="col">Industry %</th><th scope="col">Share of US</th></tr></thead><tbody>
        ${lt.map(([k, l]) => { const mine = q[k] / tot, ind = a?.['sum_' + k] && a.sum_LNLSGR ? a['sum_' + k] / a.sum_LNLSGR : null; const d = num(ind) ? mine - ind : null;
          return `<tr><th scope="row" class="lft">${l}</th><td>${t(q[k])}</td><td class="calc${num(d) ? (Math.abs(d) > 0.05 ? (d > 0 ? ' hn2' : ' hp1') : '') : ''}">${fmt.pct(mine)}</td><td>${num(ind) ? fmt.pct(ind) : '—'}</td><td class="calc">${a?.['sum_' + k] ? fmt.pct(q[k] / a['sum_' + k]) : '—'}</td></tr>`; }).join('')}
        ${num(q.LNRE) ? `<tr class="total"><th scope="row" class="lft">All real estate</th><td>${t(q.LNRE)}</td><td class="calc">${fmt.pct(q.LNRE / tot)}</td><td>${a?.sum_LNRE ? fmt.pct(a.sum_LNRE / a.sum_LNLSGR) : '—'}</td><td class="calc">${a?.sum_LNRE ? fmt.pct(q.LNRE / a.sum_LNRE) : '—'}</td></tr>` : ''}
        ${num(q.EQ) && num(q.LNRECONS) ? `<tr class="ratio"><th scope="row" class="lft">CRE (construction + multifamily + other) ÷ equity</th><td colspan="4" class="calc">${fmt.pct(((q.LNRECONS || 0) + (q.LNREMULT || 0) + (q.LNRENRES || 0)) / q.EQ)} (regulators look closer above 300%)</td></tr>` : ''}</tbody></table></div>`);
    }
    const R = [['Assets', 'ASSET', 't'], ['Deposits', 'DEP', 't'], ['Uninsured deposits', 'DEPUNINS', 't'], ['Loans and leases', 'LNLSGR', 't'], ['Securities', 'SC', 't'], ['Equity', 'EQ', 't'],
      ['Net interest margin', 'NIMY', 'p', 'level'], ['Efficiency ratio', 'EEFFR', 'p', 'lowGood'], ['Return on assets', 'ROA', 'p', 'level'], ['Return on equity', 'ROE', 'p', 'level'],
      ['Net charge-offs ÷ loans', 'NTLNLSR', 'p', 'lowGood'], ['Noncurrent loans ÷ loans', 'NCLNLSR', 'p', 'lowGood'], ['Reserves ÷ loans', 'LNATRESR', 'p', 'level'],
      ['Noncurrent CRE ÷ CRE loans', 'NCCOMRER', 'p', 'lowGood'], ['Noncurrent multifamily', 'NCREMULR', 'p', 'lowGood'], ['Noncurrent construction', 'NCRECONR', 'p', 'lowGood'],
      ['CET1 ratio (bank level)', 'IDT1CER', 'p', 'level'], ['Tier 1 leverage (bank level)', 'RBC1AAJ', 'p', 'level'], ['Total risk-based capital', 'RBCRWAJ', 'p', 'level'], ['Employees', 'NUMEMP', 'i']];
    const rows = R.filter(([, k]) => qs.some(x => num(x[k]))).map(([l, k, ff, hm]) => {
      const st = hm ? statsOf(qs.map(x => x[k])) : null;
      return `<tr class="${ff === 'p' ? 'ratio' : ''}"><th scope="row">${l}</th>${qs.map(x => { const v = x[k]; if (!num(v)) return '<td class="gap">—</td>';
        const s = ff === 't' ? fmt.m(v * 1e3) : ff === 'p' ? f2.format(v) + '%' : f0.format(v); return `<td class="${heatOf(hm, v, st).trim()}">${s}</td>`; }).join('')}</tr>`; }).join('');
    parts.push(`<h3>Call report history, ${esc(co.sym)}'s banks combined</h3><div class="tw" tabindex="0"><table class="st"><thead><tr><th class="corner" scope="col">USD</th>${qs.map(x => `<th scope="col">${esc(x.REPDTE.slice(2, 4) + '-' + x.REPDTE.slice(4, 6))}</th>`).join('')}</tr></thead><tbody>${rows}</tbody></table></div>
      <p class="note">FDIC BankFind call reports for each insured bank the holding company owns, summed; ratios are asset-weighted. Bank-level capital ratios differ from the holding company's. Free, no key; updated quarterly about two months after quarter end.</p>`);
  }
  return `<section id="reg"><h2>FDIC, Fed and regulatory capital</h2>${parts.join('')}</section>`;
}

// ---------- insurers: NAIC market share by line ----------
export function naicSection({co, deep}) {
  const n = deep.naic;
  if (!n) return `<section id="reg"><h2>NAIC market share</h2><p class="note">Reading the NAIC's market share reports…</p></section>`;
  if (!n.rows?.length) return `<section id="reg"><h2>NAIC market share</h2><p class="note">${esc(co.name)} isn't among the top 25 groups in any line of the NAIC's ${esc(n.year || '')} market share reports (the free reports list only the top 25).</p></section>`;
  const pc = n.rows.filter(r => r.kind === 'pc'), life = n.rows.filter(r => r.kind === 'life');
  const tb = (rs, isPc) => `<div class="tw"><table class="gtab"><thead><tr><th class="corner lft" scope="col">Line</th><th scope="col">Rank</th><th scope="col">Direct premiums</th><th scope="col">Share</th>${isPc ? '<th scope="col">Loss ratio</th><th scope="col">Loss + DCC</th>' : ''}</tr></thead><tbody>
    ${rs.map(r => { const lr = num(r.lossRatio) ? r.lossRatio : null; return `<tr><th scope="row" class="lft">${esc(r.line)}</th><td>#${r.rank}</td><td>${num(r.dpw ?? r.premiums) ? fmt.money(r.dpw ?? r.premiums) : '—'}</td><td class="calc">${num(r.share) ? fmt.pct(r.share) : '—'}</td>${isPc ? `<td class="${num(lr) ? (lr > 0.75 ? 'hn2' : lr < 0.55 ? 'hp2' : '') : ''}">${num(lr) ? fmt.pct(lr) : '—'}</td><td>${num(r.lossDccRatio) ? fmt.pct(r.lossDccRatio) : '—'}</td>` : ''}</tr>`; }).join('')}</tbody></table></div>`;
  return `<section id="reg"><h2>NAIC market share and underwriting</h2>
    ${pc.length ? `<h3>Property and casualty, ${esc(pc[0].year)}</h3>${tb(pc, true)}` : ''}${life.length ? `<h3>Life, annuity and health, ${esc(life[0].year)}</h3>${tb(life, false)}` : ''}
    <p class="note">The NAIC's free market share reports: countrywide direct premiums written and the group's direct loss ratio by line, top 25 groups only, matched to ${esc(co.name)} by group name (${esc(pc[0]?.group || life[0]?.group || '')}). Statutory statements by company and state are paid data and aren't used. Saved with the site ${n.fetched ? esc(ago(Date.parse(n.fetched))) : ''}.</p></section>`;
}

// ---------- operations: employees, regions, segments, plants ----------
export function opsSection({co, m, empRows, deep}) {
  const o = co.ops, parts = [];
  if (m && empRows.length) parts.push(`<h3>Employees and per-employee economics</h3>${table(m, empRows.map(([line, label, f, x = {}]) => [label, line, f === '%' ? 'pct' : f, f === '%' ? 'ratio' : '', x.hm || '']), 'per employee', {noQ: true})}`);
  if (o?.employees) { const e = o.employees; parts.push(`<p class="quote">${esc(e.text || '')}<span class="qs">${esc(o.form)} filed ${dateFmt(o.date)}${e.src === 'tagged' ? ' · cover-page count' : ''}</span></p>${(e.detail || []).map(d => `<p class="quote">${esc(d)}</p>`).join('')}`); }
  const AX = {StatementGeographicalAxis: 'By region', StatementBusinessSegmentsAxis: 'By segment', ProductOrServiceAxis: 'By product or service'};
  const ML = {revenue: 'Revenue', opIncome: 'Operating income', longLived: 'Long-lived assets', assets: 'Assets', capex: 'Capex', da: 'D&A'};
  // Segments, products and regions now live in their own section, over every filing; the older
  // three-year view from the latest 10-K stays only until that section has loaded
  if (deep?.segments) parts.push('<p class="note">Segment, product and region figures are in <a href="#seg" data-sec="seg">Segments</a>.</p>');
  for (const [axis, mets] of deep?.segments ? [] : Object.entries(o?.breakdowns || {})) {
    for (const key of ['revenue:year', 'opIncome:year', 'longLived:instant', 'assets:instant', 'capex:year']) {
      const b = mets[key]; if (!b) continue;
      const ps = b.periods.slice(-3), lastP = ps.at(-1);
      const mem = Object.entries(b.members).filter(([, v]) => num(v[lastP])).sort((a, c) => Math.abs(c[1][lastP]) - Math.abs(a[1][lastP]));
      if (mem.length < 2) continue;
      const tot = mem.reduce((s, [, v]) => s + (v[lastP] > 0 ? v[lastP] : 0), 0);
      const prevP = ps.at(-2);
      parts.push(`<h3>${ML[b.metric]} ${AX[axis].toLowerCase()}</h3><div class="tw"><table class="gtab"><thead><tr><th class="corner lft" scope="col">${esc(AX[axis].replace('By ', ''))}</th>${ps.map(p => `<th scope="col">${esc(p.slice(0, 7))}</th>`).join('')}<th scope="col">% of total</th>${prevP ? '<th scope="col">YoY</th>' : ''}</tr></thead><tbody>
        ${mem.slice(0, 15).map(([nm, v]) => { const g = prevP && num(v[prevP]) && v[prevP] > 0 ? v[lastP] / v[prevP] - 1 : null; return `<tr><th scope="row" class="lft">${esc(nm)}</th>${ps.map(p => `<td class="${v[p] < 0 ? 'neg' : ''}">${num(v[p]) ? fmt.m(v[p]) : '—'}</td>`).join('')}<td class="calc">${tot && v[lastP] > 0 ? fmt.pct(v[lastP] / tot) : '—'}</td>${prevP ? `<td class="calc${heatOf('growth', g, {abs: 0.3})}">${num(g) ? fmt.pct(g) : '—'}</td>` : ''}</tr>`; }).join('')}</tbody></table></div>`);
    }
  }
  const pr = o?.properties;
  if (pr) {
    if (pr.counts?.length) parts.push(`<h3>Plants, sites and properties</h3><div class="tiles">${pr.counts.map(c => `<div class="tile"><div class="tl">${esc(c.what)}</div><div class="tv">${f0.format(c.n)}</div><div class="ts">&nbsp;</div></div>`).join('')}</div>`);
    if (pr.rows?.length) parts.push(`<div class="tw"><table class="gtab"><tbody>${pr.rows.slice(0, 30).map(r => `<tr>${r.map((c, i) => i ? `<td class="lft">${esc(c)}</td>` : `<th scope="row" class="lft">${esc(c)}</th>`).join('')}</tr>`).join('')}</tbody></table></div>`);
    parts.push(`<details class="more"><summary>Item 2, Properties, as filed</summary><p class="note">${esc(pr.text)}</p></details>`);
  }
  if (!parts.length) parts.push('<p class="note">No employee, segment, region or property detail found in the latest annual report.</p>');
  return `<section id="ops"><h2>Operations, employees and plants</h2>${parts.join('')}
    <p class="note">From the latest ${esc(o?.form || 'annual report')}${o?.date ? ' filed ' + dateFmt(o.date) : ''}: segment and geographic notes (tagged), the human capital section and Item 2. Headcount history comes from each of the last ten 10-Ks. Per-employee figures use the year-end headcount.</p></section>`;
}   // small shares need the extra digit
function tamTable(entry) {
  const ms = entry?.markets;
  if (!ms?.length) return '';
  const ctag = '<span class="ctag" title="Claude estimate, worked out from the sources">Claude</span>';
  const cell = (m, f, txt, when) => txt == null ? '<td>—</td>' : `<td${m.claude.includes(f) ? ' class="cl"' : ''}>${txt}${when ? `<span class="yr">${esc(when)}</span>` : ''}${m.claude.includes(f) ? ctag : ''}</td>`;
  const src = (m, f) => m.sources.map((s, i) => [s, i]).filter(([s]) => s.what === f);
  let n = 0; const nums = new Map();
  for (const m of ms) for (const s of m.sources) if (!nums.has(s.url)) nums.set(s.url, ++n);
  const refs = (m, f) => src(m, f).map(([s]) => `<a class="ref" href="${esc(s.url)}" target="_blank" rel="noopener" title="${esc([s.publisher, s.title, s.date].filter(Boolean).join(' · '))}">${nums.get(s.url)}</a>`).join('');
  const rows = ms.map(m => {
    const size = m.size != null ? fmt.money(m.size, m.currency) : m.sizeUnits ? short(m.sizeUnits.n) + ' ' + esc(m.sizeUnits.what) : null;
    return `<tr><td class="lft">${esc(m.name)}${m.geo ? `<span class="yr">${esc(m.geo)}</span>` : ''}</td>
      ${cell(m, 'size', size && size + refs(m, 'size'), m.sizeYear)}
      ${cell(m, 'growth', m.growth != null ? fmt.pct(m.growth) + refs(m, 'growth') : null, m.growthPeriod)}
      ${cell(m, 'share', m.share != null ? shareFmt(m.share) + refs(m, 'share') : null, m.shareYear)}</tr>`;
  }).join('');
  const notes = ms.map(m => (m.shareBasis || m.note) ? `<li><b>${esc(m.name)}:</b> ${m.shareBasis ? 'Share = ' + esc(m.shareBasis) + '. ' : ''}${esc(m.note || '')}</li>` : '').join('');
  const list = [...nums].map(([url, i]) => { const s = ms.flatMap(m => m.sources).find(x => x.url === url);
    return `<li value="${i}"><a href="${esc(url)}" target="_blank" rel="noopener">${esc(s.title || s.publisher || new URL(url).hostname)}</a>${s.publisher ? ', ' + esc(s.publisher) : ''}${s.date ? ' (' + esc(s.date) + ')' : ''}</li>`; }).join('');
  return `<div class="tw"><table class="gtab tam"><thead><tr><th class="corner lft" scope="col">Market</th><th scope="col">Size</th><th scope="col">Growth</th><th scope="col">Share</th></tr></thead><tbody>${rows}</tbody></table></div>
    <p class="note">Numbered figures link to the source they came from. Figures tagged ${ctag} are Claude's own estimates, worked out from those sources (a share is usually the company's own figure divided by the market size), so weigh them accordingly.</p>
    <details class="mnotes"><summary>How each figure was worked out, and the sources</summary>${notes ? `<ul>${notes}</ul>` : ''}<ol class="srcs">${list}</ol></details>`;
}

// ---------- commodity prices against revenue and operating profit, by quarter ----------
export function commoditySection({co, m, cur}) {
  const v = commodityView(co.sym, m, st.commod); if (!v) return '';
  const cmon = d => { const [y, mo] = d.split('-'); return new Date(Date.UTC(+y, +mo - 1, 1)).toLocaleString('en-US', {month: 'short', year: 'numeric', timeZone: 'UTC'}); };
  const pf = (x, unit) => unit === 'index' ? f0.format(x) : (x >= 100 ? f0 : f1).format(x);
  const figs = v.charts.map(c => commoditySvg(c, cur, pf));
  const fit = c => { const t = (x, what) => x ? `${what} ${x.r >= 0 ? '' : MINUS}${Math.abs(x.r).toFixed(2)}` : null;
    const parts = [t(c.cRev, 'revenue'), t(c.cOp, 'operating profit')].filter(Boolean);
    return parts.length ? `<li><b>${esc(c.label)}</b>: year-over-year changes correlate with ${parts.join(', ')} (${c.cRev?.n || c.cOp?.n} quarters). Latest ${esc(pf(c.last[1], c.unit))}${c.unit === 'index' ? '' : ' ' + esc(c.unit)}, ${esc(cmon(c.last[0]))}; ${esc(c.src)}.</li>`
      : `<li><b>${esc(c.label)}</b>: latest ${esc(pf(c.last[1], c.unit))}${c.unit === 'index' ? '' : ' ' + esc(c.unit)}, ${esc(cmon(c.last[0]))}; ${esc(c.src)}.</li>`; };
  let curve = '';
  if (v.curve) {
    const P = v.curve.points, W = 400, H = 170, L = 8, R = 44, T = 12, B = 30, pw = W - L - R, ph = H - T - B, n = P.length, bw = pw / n;
    const vs = P.map(p => p[1]); let lo = Math.min(...vs), hi = Math.max(...vs); const st = niceStep((hi - lo) / 3 || 10); lo = Math.floor(lo / st) * st; hi = Math.ceil(hi / st) * st;
    const y = x => T + (hi - x) / (hi - lo || 1) * ph, cx = i => L + bw * (i + 0.5);
    let g = ''; for (let t = lo; t <= hi + st / 2; t += st) g += `<line class="cg" x1="${L}" x2="${W - R}" y1="${y(t).toFixed(1)}" y2="${y(t).toFixed(1)}"/><text class="ca" x="${W - R + 4}" y="${(y(t) + 3.5).toFixed(1)}">${f0.format(t)}</text>`;
    g += `<path class="cl0" d="${P.map((p, i) => (i ? 'L' : 'M') + cx(i).toFixed(1) + ' ' + y(p[1]).toFixed(1)).join('')}"/>`;
    g += P.map((p, i) => `<circle class="cd0" cx="${cx(i).toFixed(1)}" cy="${y(p[1]).toFixed(1)}" r="2.6"><title>${esc(cmon(p[0]))}: ${f1.format(p[1])}</title></circle><text class="cv" x="${cx(i).toFixed(1)}" y="${(y(p[1]) - 6).toFixed(1)}">${f0.format(p[1])}</text><text class="cx" x="${cx(i).toFixed(1)}" y="${H - 10}">${esc(cmon(p[0]).replace(' 20', " '"))}</text>`).join('');
    curve = `<figure class="combo"><figcaption>${esc(v.curve.label)} (${esc(v.curve.unit)})</figcaption><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(v.curve.label)} by contract month">${g}</svg>
      <div class="ckey"><span>Each listed contract month's latest settle, ${esc(v.curve.src)}${P.at(-1)[2] ? ', as of ' + esc(dateFmt(P.at(-1)[2])) : ''}</span></div></figure>`;
  }
  const lis = v.charts.map(fit).join('');
  return `<section id="cmdty"><h2>Commodity</h2><div class="combos">${figs.join('')}${curve}</div>
    ${lis ? `<ul class="note">${lis}</ul>` : ''}
    <p class="note">Bars are quarterly revenue and operating profit (${esc(cur)}); the line is the price's average over each quarter's three months, on the right-hand axis. Correlations compare year-over-year changes. Callouts mark market events (dashed box), the company's deals and one-off quarters from its filings (dark box) and the price's peak, low and biggest swing. ${esc(v.note || '')}</p></section>`;
}
function commoditySvg(c, cur, pf) {
  const ev = c.events || [], W = 400, H = 250, L = 8, R = 44, T = ev.length ? 40 : 10, B = 34, pw = W - L - R, ph = H - T - B, n = c.cols.length, bw = pw / n;
  const bv = [...c.rev, ...c.op].filter(num), bMax = Math.max(0, ...bv), bMin = Math.min(0, ...bv), bSpan = bMax - bMin || 1, yb = v => T + (bMax - v) / bSpan * ph;
  const pv = c.price.filter(num); let pMax = Math.max(...pv), pMin = Math.min(...pv); const st = niceStep((pMax - pMin) / 4 || 1); pMax = Math.ceil(pMax / st) * st; pMin = Math.floor(pMin / st) * st;
  const yp = v => T + (pMax - v) / (pMax - pMin || 1) * ph, cx = i => L + bw * (i + 0.5);
  let g = '';
  for (let v = pMin; v <= pMax + st / 2; v += st) g += `<line class="cg" x1="${L}" x2="${W - R}" y1="${yp(v).toFixed(1)}" y2="${yp(v).toFixed(1)}"/><text class="ca" x="${W - R + 4}" y="${(yp(v) + 3.5).toFixed(1)}">${esc(pf(v, c.unit))}</text>`;
  c.cols.forEach((q, i) => { for (const [vals, cls, off] of [[c.rev, 'cb', -0.36], [c.op, 'cb op', 0.02]]) { const v = vals[i]; if (!num(v)) continue;
    const y0 = yb(Math.max(v, 0)), h = Math.abs(yb(v) - yb(0));
    g += `<rect class="${cls}${v < 0 ? ' neg' : ''}" x="${(cx(i) + bw * off).toFixed(1)}" y="${y0.toFixed(1)}" width="${(bw * 0.34).toFixed(1)}" height="${Math.max(h, 0.5).toFixed(1)}"><title>${esc(q.label)}: ${v < 0 ? MINUS : ''}${esc(short(Math.abs(v)))}</title></rect>`; } });
  const pts = c.price.map((v, i) => num(v) ? [cx(i), yp(v)] : null); let d = '', on = false;
  for (const p of pts) { if (!p) { on = false; continue; } d += (on ? 'L' : 'M') + p[0].toFixed(1) + ' ' + p[1].toFixed(1); on = true; }
  g += `<path class="cl0" d="${d}"/>` + pts.map((p, i) => p ? `<circle class="cd0" cx="${p[0].toFixed(1)}" cy="${p[1].toFixed(1)}" r="2.2"><title>${esc(c.label)} ${esc(c.cols[i].label)}: ${esc(pf(c.price[i], c.unit))}</title></circle>` : '').join('');
  // callouts: a boxed note over the plot, its leader line down to the price (or the bars, for the company's own events)
  ev.forEach((e, j) => {
    const w = Math.min(150, e.text.length * 4.7 + 8), bh = 13, by = 3 + (j % 2) * 17, ax = cx(e.i);
    const bx = Math.max(L, Math.min(W - R - w, ax - w / 2));
    const ay = e.kind === 'co' ? yb(Math.max(c.rev[e.i] ?? 0, c.op[e.i] ?? 0, 0)) : num(c.price[e.i]) ? yp(c.price[e.i]) : T;
    g += `<line class="cld" x1="${ax.toFixed(1)}" y1="${by + bh}" x2="${ax.toFixed(1)}" y2="${(ay - 2).toFixed(1)}"/><rect class="cbx ${e.kind}" x="${bx.toFixed(1)}" y="${by}" width="${w.toFixed(1)}" height="${bh}" rx="2"/><text class="ctx" x="${(bx + w / 2).toFixed(1)}" y="${by + 9.4}">${esc(e.text)}</text>`; });
  g += c.cols.map((q, i) => i % 2 === (n - 1) % 2 ? `<text class="cx" x="${cx(i).toFixed(1)}" y="${H - 19}">${esc(q.label)}</text>` : '').join('');
  const sv = x => num(x) ? (x < 0 ? MINUS : '') + esc(short(Math.abs(x))) : '—';
  g += c.cols.map((q, i) => `<rect class="hit" x="${(L + bw * i).toFixed(1)}" y="${T}" width="${bw.toFixed(1)}" height="${ph}"><title>${esc(q.label)}
Revenue: ${sv(c.rev[i])}
Operating profit: ${sv(c.op[i])}
${esc(c.label)}: ${num(c.price[i]) ? esc(pf(c.price[i], c.unit)) : '—'}</title></rect>`).join('');
  const lastI = c.price.map(num).lastIndexOf(true);
  const key = `<span><i class="kb"></i>Revenue (${esc(cur)})</span><span><i class="kb op"></i>Operating profit</span><span><i class="kl0"></i>${esc(c.label)}${c.unit === 'index' ? ' (index)' : ` (${esc(c.unit)})`}${lastI >= 0 ? ` <b>${esc(pf(c.price[lastI], c.unit))}</b>` : ''}</span>`;
  return `<figure class="combo"><figcaption>${esc(c.label)} vs revenue and operating profit</figcaption><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(c.label)} by quarter with revenue and operating profit">${g}</svg><div class="ckey">${key}</div></figure>`;
}

// ---------- peers: the companies built here in the same line of business, re-priced with today's quotes ----------
const peerPx = new Map();   // ticker → today's quote (or null), fetched once a session
// SEC names come in capitals for many filers (AMAZON COM INC): those read better in title case
const nameOf = n => /[a-z]/.test(n || '') ? n : String(n || '').toLowerCase().replace(/\b[a-z]/g, c => c.toUpperCase());
export const peersHas = co => !!peersOf(co.sym, st.idx || {});
export function peersSection({co}) {
  const pp = peersOf(co.sym, st.idx || {});
  if (!pp) return '';
  return `<section id="peers"><h2>Peers</h2><div id="peerbox">${peerTable(co, pp)}</div></section>`;
}
function peerTable(co, pp) {
  const me0 = st.idx[co.sym].pr, live = t => peerPx.get(t);
  const at = (t, s) => { const q = live(t); return q?.last ? repriced(s, q.last) : s; };
  const me = at(co.sym, me0), y1 = me.yrs[me.est.indexOf(true)] ?? me.yrs[0], y2 = y1 + 1;
  const std = me.k === 'std', cy = y => `CY${String(y).slice(-2)}${me.est[me.yrs.indexOf(y)] === false ? 'A' : 'E'}`;
  const valL = std ? 'EV / EBITDA' : me.k === 'bdc' ? 'P / NAV' : 'P / TBV';
  const levL = me.lev?.label || (std ? 'Net debt / EBITDA' : 'Leverage'), levU = me.lev?.unit || 'x';
  const X = v => num(v) && v > 0 ? fmt.x(v) : '—', P = v => num(v) ? fmt.pct(v) : '—', L = v => !num(v) ? '—' : levU === 'p' ? fmt.pct(v) : fmt.x(v);
  // one row's cells; n is the row's figures (each a number or null), so the median row can reuse the layout
  const cols = std
    ? [[`P / E ${cy(y1)}`, s => atYear(s, s.m.pe, y1), X], [`P / E ${cy(y2)}`, s => atYear(s, s.m.pe, y2), X], [`${valL} ${cy(y1)}`, s => atYear(s, s.m.ev, y1), X], [`${valL} ${cy(y2)}`, s => atYear(s, s.m.ev, y2), X],
      [`${levL} ${cy(y1)}`, s => atYear(s, s.lev?.vals, y1), L], ['ROIC, LTM', s => s.ret, P], ['Revenue growth, last FY', s => s.g, P]]
    : [[`P / E ${cy(y1)}`, s => atYear(s, s.m.pe, y1), X], [`P / E ${cy(y2)}`, s => atYear(s, s.m.pe, y2), X], [`${valL} ${cy(y1)}`, s => atYear(s, s.m.tbv, y1), X], [`Dividend yield ${cy(y1)}`, s => atYear(s, s.m.dy, y1), P],
      [`${levL} ${cy(y1)}`, s => s.lev?.label === me.lev?.label ? atYear(s, s.lev?.vals, y1) : null, L], ['ROE, LTM', s => s.ret, P], ['Revenue growth, last FY', s => s.g, P]];
  const row = (name, t, s, cls = '') => `<tr${cls ? ` class="${cls}"` : ''}><th scope="row" class="lft">${t ? `<a href="#/t/${encodeURIComponent(t)}/industry">${esc(t)}</a> <span class="s">${esc(nameOf(name))}</span>` : esc(name)}</th>
    <td>${num(s.mcap) ? fmt.money(s.mcap, s.cur) : '—'}</td>${cols.map(([, f, F]) => `<td>${F(f(s))}</td>`).join('')}</tr>`;
  const peers = pp.tiers.flatMap(x => x.list.map(p => ({...p, s: at(p.t, p.s)})));
  const med = {mcap: median(peers.map(p => p.s.mcap)), cur: me.cur};
  const medRow = `<tr class="sub"><th scope="row" class="lft">Peer median</th><td>${peers.every(p => p.s.cur === me.cur) && num(med.mcap) ? fmt.money(med.mcap, me.cur) : '—'}</td>${cols.map(([, f, F]) => `<td>${F(median(peers.map(p => f(p.s)).filter(v => num(v) && (F !== X || v > 0))))}</td>`).join('')}</tr>`;
  const head = `<tr><th scope="col" class="corner lft">Company</th><th scope="col">Market cap</th>${cols.map(([l]) => `<th scope="col">${esc(l)}</th>`).join('')}</tr>`;
  const tiers = pp.tiers.map(x => `<tr class="ind"><th scope="row" class="lft" colspan="${cols.length + 2}">${esc(x.basis)}</th></tr>${x.list.map(p => row(p.name, p.t, at(p.t, p.s))).join('')}`).join('');
  const nLive = [co.sym, ...peers.map(p => p.t)].filter(t => live(t)?.last).length, nAll = peers.length + 1;
  const priced = nLive === nAll ? 'today\'s prices' : nLive ? `today's prices for ${nLive} of ${nAll}, the rest at the price when their page was built` : 'the price when each page was built (today\'s quotes are loading)';
  return `<div class="tw"><table class="gtab"><thead>${head}</thead><tbody>${row(co.name, co.sym, me, 'sub')}${tiers}${peers.length > 1 ? medRow : ''}</tbody></table></div>${peerHistory(co, me, peers)}
    <p class="note">The companies built here that compare with ${esc(co.sym)}, on calendar years so different fiscal years line up, at ${priced}. Every row, ${esc(co.sym)}'s included, is the model on each company's filed figures and guidance; your own numbers aren't used here, so the rows compare like with like (the header uses yours). ${std ? 'Enterprise value and net debt leave operating leases out. ' : ''}A dash is a loss, a negative figure or a year the company's model doesn't reach. Industry codes are the SEC's.${me.peL ? ` ${esc(co.sym)}'s P / E is on operating earnings, as its letters measure it.` : ''}</p>`;
}
// Peers over time: each company's last three fiscal years, oldest first, and the peer median of each column
function peerHistory(co, me, peers) {
  const all = [{name: co.name, t: co.sym, s: me, self: true}, ...peers].filter(p => p.s?.h);
  if (all.length < 2) return '';
  const std = me.k === 'std';
  const groups = std ? [['Revenue growth', 'g'], ['Operating margin', 'om'], ['FCF margin', 'fm']] : [['Revenue growth', 'g'], ['ROE', 'roe']];
  const P = v => num(v) ? fmt.pct1(v) : '—';   // margins and growth keep a decimal (house style)
  const head1 = `<tr><th scope="col" class="corner lft" rowspan="2">Company</th>${groups.map(([l]) => `<th scope="colgroup" colspan="3">${esc(l)}</th>`).join('')}</tr>`;
  const head2 = `<tr>${groups.map(() => ['FY −2', 'FY −1', 'Latest FY'].map(x => `<th scope="col">${x}</th>`).join('')).join('')}</tr>`;
  const at3 = (a, i) => a ? a[a.length - 3 + i] : null;   // the last three, right-aligned when a company has fewer years
  const cells = h => groups.map(([, id]) => [0, 1, 2].map(i => `<td>${P(at3(h?.[id], i))}</td>`).join('')).join('');
  const rows = all.map(p => `<tr${p.self ? ' class="sub"' : ''}><th scope="row" class="lft">${p.self ? esc(p.t) : `<a href="#/t/${encodeURIComponent(p.t)}/industry">${esc(p.t)}</a>`} <span class="s">${esc(nameOf(p.name))} · FY${String(p.s.h.fy.at(-1)).slice(-2)}</span></th>${cells(p.s.h)}</tr>`).join('');
  const med = groups.map(([, id]) => [0, 1, 2].map(i => `<td>${P(median(peers.map(p => at3(p.s?.h?.[id], i)).filter(num)))}</td>`).join('')).join('');
  return `<h3>Over the last three fiscal years</h3><div class="tw"><table class="gtab"><thead>${head1}${head2}</thead><tbody>${rows}${peers.length > 1 ? `<tr class="sub"><th scope="row" class="lft">Peer median</th>${med}</tr>` : ''}</tbody></table></div>
    <p class="note">Each company's own fiscal years, oldest first; the label shows its latest. Margins are operating income and free cash flow over revenue, worked out from each company's filed figures.</p>`;
}
// Today's quotes for the company and its peers, then the table again
export async function peersLive(co) {
  const pp = peersOf(co.sym, st.idx || {});
  if (!pp) return;
  const need = [co.sym, ...pp.tiers.flatMap(x => x.list.map(p => p.t))].filter(t => !peerPx.has(t));
  if (need.length) await Promise.all(need.map(t => quote(t).then(q => peerPx.set(t, q?.last > 0 ? q : null), () => peerPx.set(t, null))));
  const box = document.getElementById('peerbox');
  if (box && st.lastCtx?.co?.sym === co.sym) box.innerHTML = peerTable(co, pp);
}
