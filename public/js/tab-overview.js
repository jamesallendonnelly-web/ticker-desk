// The Overview tab: price chart, capital structure, key financials, the header's multiples, guidance, KPIs and charts.
import {loadBench, loadMax, loadShort} from './data.js';
import {claimsOf} from './model.js';
import {insiderBuckets} from './text.js';
import {RANGES, rangeStart, rebase, bigMoves, filingEvents, reasonFor, quarterFor, sectorEtf} from './movechart.js';
import {guidanceHistory, guideMatrix, spotOf, spotKpi} from './guidance.js';
import {periodTable} from './ptable.js';
import {compsLookup} from './retail.js';
import {calendarEvents} from './watch.js';
import {MINUS, f0, f1, short, fmt, dateFmt} from './fmt.js';
import {stmPrice, latestOutlook} from './compute.js';
import {$, esc, etTime, niceStep, num, showKpis, store, tipify} from './ui.js';

// The price chart comes first on the page
export function priceSection({co}) {  // the short interest line under it is filled by shortLine
  const px = co.price;
  const rng = px && num(px.hi52) ? `<p class="note">52-week range ${fmt.price(px.lo52, px.currency)} to ${fmt.price(px.hi52, px.currency)}; <span class="${px.last >= px.hi52 ? 'up' : 'dn'}">${fmt.pct(px.last / px.hi52 - 1)}</span> from the high.</p>` : '';
  return `<section id="snap"><h2>Price</h2>${px ? `<div class="chart"><div class="rng" role="group" aria-label="Chart range">${RANGES.map(r => `<button type="button" data-r="${r}">${r.toUpperCase()}</button>`).join('')}</div><div id="chlg" class="chlg"></div><div id="chart"></div><div id="moves" class="moves"></div><div id="insl" class="insl"></div><div id="insch"></div><div id="instop" class="instop"></div></div>${rng}<p id="si" class="note" hidden></p>` : '<p class="note">No price.</p>'}</section>`;
}

// Hover or touch on the relative chart: a line at the nearest day, with the date and each line's change
function relHover(box, lines, X, Y, W, ts, te) {
  const svg = box.querySelector('svg'), xh = svg?.querySelector('.xh'), dot = box.querySelector('.pdot'), tip = box.querySelector('.ptip');
  if (!svg || !xh || !dot || !tip) return;
  const s = lines[0].pts, pct = v => `<span class="${v >= 0 ? 'up' : 'dn'}">${v >= 0 ? '+' : MINUS}${(Math.abs(v) * 100).toFixed(1)}%</span>`;
  const near = (p, t) => { let lo = 0, hi = p.length - 1; if (!p.length) return null; if (t <= p[0][0]) return p[0]; if (t >= p[hi][0]) return p[hi];
    while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (p[mid][0] <= t) lo = mid; else hi = mid; } return t - p[lo][0] <= p[hi][0] - t ? p[lo] : p[hi]; };
  const hide = () => { xh.setAttribute('visibility', 'hidden'); dot.hidden = tip.hidden = true; };
  const show = e => {
    const r = svg.getBoundingClientRect(); if (!r.width) return;
    const k = r.width / W, x0 = Math.min(Math.max((e.clientX - r.left) / k, 0), X(te));
    const p = near(s, ts + x0 / (X(te) || 1) * (te - ts)); if (!p) return;
    const x = X(p[0]); xh.setAttribute('x1', x); xh.setAttribute('x2', x); xh.setAttribute('visibility', 'visible');
    dot.hidden = tip.hidden = false; dot.style.left = x * k + 'px'; dot.style.top = (Y(p[1]) * k) + 'px';
    tip.innerHTML = `${esc(new Date(p[0]).toLocaleDateString('en-US', {month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC'}))}`
      + lines.map(l => { const q = near(l.pts, p[0]); return q ? ` <span class="tl">${esc(l.k)} ${pct(q[1])}</span>` : ''; }).join('');
    tip.style.left = Math.min(Math.max(x * k, tip.offsetWidth / 2 + 2), r.width - tip.offsetWidth / 2 - 2) + 'px';
  };
  // a finger keeps the readout after lifting; it goes with the next tap elsewhere
  svg.addEventListener('pointermove', show); svg.addEventListener('pointerdown', show); svg.addEventListener('pointerleave', e => { if (e.pointerType === 'mouse') hide(); });
  relHide = e => { if (!svg.contains(e.target)) hide(); };
}
let relHide = null;
if (typeof document !== 'undefined') document.addEventListener('pointerdown', e => relHide?.(e));

// First chart: change since the start of the range against the S&P 500 (SPY) and the company's sector ETF,
// callouts on the days it moved most against the market with the filing behind each, and open-market insider
// buys and sells in dollars underneath (movechart.js, docs/first-screen.md).
const benchCache = new Map();
function getBench(sym) {
  if (!benchCache.has(sym)) benchCache.set(sym, loadBench(sym).catch(() => null));
  return benchCache.get(sym);
}
let chartArgs = null, chartRz = null;
addEventListener('resize', () => { clearTimeout(chartRz); chartRz = setTimeout(() => { if (chartArgs && $('#chart')) firstChart(...chartArgs); }, 150); });
export function firstChart(co, m, range) {
  chartArgs = [co, m, range];
  const sec = sectorEtf(co.sic), syms = ['SPY', ...(sec ? [sec.sym] : [])];
  const draw = () => drawChart(co, m, range, Object.fromEntries(syms.map(x => [x, benchCache.get(x)?.v])), sec);
  draw();
  syms.forEach(x => { const p = getBench(x); if (!p.done) p.then(v => { p.v = v; p.done = true; if ($('#chart')) draw(); }); });
  // Max: every close there is, for the stock and its benchmarks, fetched only when Max is pressed
  if (range === 'max') [co.sym, ...syms].forEach(x => { if (!maxV.has(x)) loadMax(x).then(v => { maxV.set(x, v); if ($('#chart') && chartArgs?.[2] === 'max') draw(); }); });
}
const maxV = new Map();
function drawChart(co, m, range, bench, sec) {
  const box = $('#chart'); if (!box) return;
  const px = co.price, insider = co.deep?.insider;
  document.querySelectorAll('.rng button').forEach(b => { b.setAttribute('aria-pressed', b.dataset.r === range); b.onclick = () => { store.set('range2', b.dataset.r); firstChart(co, m, b.dataset.r); }; });
  const isMax = range === 'max', full = isMax && maxV.get(co.sym);
  const all = (full || px.series || []).filter(x => num(x[1]) && x[1] > 0);
  if (all.length < 2) { box.innerHTML = '<p class="note">Not enough price history.</p>'; return; }
  const tEnd = all[all.length - 1][0], t0 = rangeStart(range, tEnd);
  let s = rebase(all, t0);
  if (s.length < 2) { box.innerHTML = '<p class="note">Not enough price history for this range.</p>'; return; }
  const ts = s[0][0], te = s[s.length - 1][0];
  const lines = [{k: co.sym, name: co.sym, cls: 'ln', pts: s}];
  // On Max, a benchmark that starts well after the stock is left off rather than drawn from a later zero
  const late = [];
  // (and isn't drawn at all until its own full history has loaded, so a five-year series isn't taken for its start)
  const bs = (k, name) => { if (isMax && !maxV.has(k)) return null; const v = (isMax && maxV.get(k)) || bench[k]?.series; if (v && isMax && v[0]?.[0] > ts + 31 * 864e5) { late.push(`${name} starts ${new Date(v[0][0]).getUTCFullYear()}`); return null; } return v; };
  const spy = bs('SPY', 'S&P 500'), sx = sec ? bs(sec.sym, sec.name) : null;
  if (spy) lines.push({k: 'SPY', name: 'S&P 500', cls: 'b1', pts: rebase(spy, isMax ? ts : t0).filter(x => x[0] <= te)});
  if (sec && sx) lines.push({k: sec.sym, name: sec.name, cls: 'b2', pts: rebase(sx, isMax ? ts : t0).filter(x => x[0] <= te)});
  const thin = p => { const st = Math.ceil(p.length / 400); return st > 1 ? p.filter((_, i) => i % st === 0 || i === p.length - 1) : p; };
  const W = Math.max(280, Math.round(box.clientWidth) || 600), H = W > 900 ? 300 : 210, top = 12, bot = 16;
  const vals = lines.flatMap(l => l.pts.map(x => x[1]));
  let lo = Math.min(0, ...vals), hi = Math.max(0, ...vals); const pad = (hi - lo) * 0.08 || 0.02; lo -= pad; hi += pad;
  const nice = niceStep((hi - lo) / 4), yLo = Math.floor(lo / nice) * nice, yHi = Math.ceil(hi / nice) * nice;
  const PW = W - 42, X = t => (t - ts) / (te - ts || 1) * PW, Y = v => top + (yHi - v) / (yHi - yLo) * (H - top - bot);
  const path = p => thin(p).map((x, i) => (i ? 'L' : 'M') + X(x[0]).toFixed(1) + ' ' + Y(x[1]).toFixed(1)).join('');
  let grid = '';
  for (let v = yLo; v <= yHi + 1e-9; v += nice) { const z = Math.abs(v) < 1e-9; grid += `<line class="${z ? 'zl' : 'gl'}" x1="0" x2="${PW}" y1="${Y(v).toFixed(1)}" y2="${Y(v).toFixed(1)}"/><text x="${W - 2}" y="${(Y(v) + 3).toFixed(1)}" text-anchor="end">${z ? '0%' : (v > 0 ? '+' : '−') + Math.abs(v * 100).toFixed(nice < 0.01 ? 1 : 0) + '%'}</text>`; }
  const short = /^(1m|3m)$/.test(range);
  const fmtD = t => new Date(t).toLocaleDateString('en-US', short ? {month: 'short', day: 'numeric', timeZone: 'UTC'} : {month: 'short', year: '2-digit', timeZone: 'UTC'});
  // Callouts: the biggest moves against the S&P 500 (or the stock's own moves until SPY loads)
  // Callouts: the biggest moves against the S&P 500 that a filing explains. A move with no filing behind it
  // gets no callout at all. Found only once SPY has loaded, so they don't jump around.
  const nMoves = {'1m': 2, '3m': 3, ytd: 3, '1y': 4, '3y': 5, '5y': 5, max: 6}[range] || 4;
  const ev = filingEvents(co.recentForms, co.entry?.cik, co.deep?.outlooks);
  const moves = spy ? bigMoves(all, spy, ts + 1, nMoves * 3).map(mv => ({...mv, r: reasonFor(mv, ev)})).filter(mv => mv.r).slice(0, nMoves).sort((a, b) => a.t - b.t) : [];
  const at = t => { let j = 0; for (let i = 0; i < s.length; i++) if (s[i][0] <= t + 432e5) j = i; return s[j][1]; };
  // Numbered dots just off the line (above a rise, below a fall), nudged apart so none overlap each other,
  // the axis labels or the edges
  const R = 7, placed = [];
  const marks = moves.map((mv, i) => {
    const x = Math.min(Math.max(X(mv.t), R + 1), PW - R - 1), y0 = Y(at(mv.t)), up = mv.ex >= 0;
    let y = up ? y0 - 13 : y0 + 13;
    const clash = yy => placed.some(p => Math.abs(p.x - x) < 2 * R + 3 && Math.abs(p.y - yy) < 2 * R + 3);
    for (let k = 0; k < 12 && clash(y); k++) y += up ? -(2 * R + 3) : 2 * R + 3;
    if (y < top + R) y = Math.max(y0 + 13, top + R); if (y > H - bot - R) y = Math.min(y0 - 13, H - bot - R);
    for (let k = 0; k < 12 && clash(y); k++) y += y < y0 ? -(2 * R + 3) : 2 * R + 3;
    y = Math.min(Math.max(y, top + R), H - bot - R); placed.push({x, y});
    return `<g class="co ${up ? 'cu' : 'cd'}"><title>${i + 1}: ${esc(new Date(mv.t).toLocaleDateString('en-US', {month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC'}))}, ${co.sym} ${mv.ret >= 0 ? '+' : MINUS}${(Math.abs(mv.ret) * 100).toFixed(1)}%, S&amp;P ${mv.mkt >= 0 ? '+' : MINUS}${(Math.abs(mv.mkt) * 100).toFixed(1)}%</title><line x1="${x.toFixed(1)}" x2="${x.toFixed(1)}" y1="${y0.toFixed(1)}" y2="${(y + (y < y0 ? R : -R)).toFixed(1)}"/><circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${R}"/><text x="${x.toFixed(1)}" y="${(y + 3.5).toFixed(1)}" text-anchor="middle">${i + 1}</text></g>`;
  }).join('');
  box.innerHTML = `<svg class="rel" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="Change since ${esc(fmtD(ts))}: ${lines.map(l => `${l.name} ${fmt.pct1(l.pts.at(-1)?.[1] ?? 0)}`).join(', ')}">
    ${grid}${lines.slice().reverse().map(l => `<path class="${l.cls}" d="${path(l.pts)}"/>`).join('')}${marks}
    <text x="2" y="${H - 3}">${fmtD(Math.max(ts, t0))}</text><text x="${PW / 2}" y="${H - 3}" text-anchor="middle">${fmtD((ts + te) / 2)}</text><text x="${PW}" y="${H - 3}" text-anchor="end">${fmtD(te)}</text>
    <line class="xh" x1="0" x2="0" y1="${top}" y2="${H - bot}" visibility="hidden"/></svg><div class="pdot" hidden></div><div class="ptip" hidden></div>`;
  relHover(box, lines, X, Y, W, ts, te); tipify(box);
  const sg = v => `<span class="${v >= 0 ? 'up' : 'dn'}">${v >= 0 ? '+' : '−'}${(Math.abs(v) * 100).toFixed(1)}%</span>`;
  $('#chlg').innerHTML = lines.map(l => `<span class="lk ${l.cls}"><i></i>${esc(l.name)} ${sg(l.pts.at(-1)?.[1] ?? 0)}</span>`).join('')
    + (spy ? `<span class="lk">vs S&amp;P ${sg((1 + s.at(-1)[1]) / (1 + (lines.find(l => l.k === 'SPY').pts.at(-1)?.[1] ?? 0)) - 1)}</span>` : late.length || isMax ? '' : '<span class="lk mut">loading S&amp;P 500…</span>')
    + (isMax && [co.sym, 'SPY', ...(sec ? [sec.sym] : [])].some(k => !maxV.has(k)) ? '<span class="lk mut">loading the full history…</span>' : isMax && !full ? '<span class="lk mut">no history before five years</span>' : '')
    + (late.length ? `<span class="lk mut">${esc(late.join('; '))}, so left off</span>` : '');
  // Reasons, folded away: the filing behind each move; a results release shows the quarter it reported
  const L = (n, k) => m?.lines?.[n]?.[k]?.v;
  const mvBox = $('#moves'), wasOpen = mvBox?.querySelector('details')?.open;
  if (mvBox) mvBox.innerHTML = moves.length ? `<details${wasOpen ? ' open' : ''}><summary>Why it moved: ${moves.length} callout${moves.length > 1 ? 's' : ''}</summary><ol>${moves.map((mv, i) => {
    const r = mv.r, d = new Date(mv.t).toLocaleDateString('en-US', {month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC'});
    let what = esc(r.kind === 'periodic' ? (r.label === '10-K' ? 'Annual report (10-K)' : 'Quarterly report (10-Q)') : r.label);
    if (r.kind === 'results') { const q = quarterFor(r.date, m?.quarters); if (q) {
      const rv = L('revenue', q.key), g = L('revenueYoY', q.key), e = L('eps', q.key);
      what = `${esc(q.label)} results${num(rv) ? `: revenue ${fmt.money(rv)}${num(g) ? ` (${g >= 0 ? '+' : '−'}${fmt.pct(Math.abs(g))} YoY)` : ''}` : ''}${num(e) ? `, diluted EPS ${fmt.ps(e)}` : ''}`; } }
    const src = `<a class="src" href="${esc(r.url || '#')}" target="_blank" rel="noopener" title="${esc(r.kind === 'periodic' ? r.label : '8-K items ' + (r.items || '2.02'))} filed ${esc(dateFmt(r.date))}">${r.kind === 'results' ? 'R' : r.kind === 'periodic' ? (r.label === '10-K' ? 'K' : 'Q') : '8'}</a>`;
    return `<li><b>${i + 1}</b> ${esc(d)}: ${sg(mv.ret)}, S&amp;P ${sg(mv.mkt)}. ${what} ${src}</li>`;
  }).join('')}</ol></details>` : '';
  // Insider buys and sells in dollars, open market only
  const lg = $('#insl'), ib = $('#insch'), tp = $('#instop'); if (!lg || !ib) return;
  if (!insider) { lg.innerHTML = '<span class="mut">Insider buys and sells: reading Form 4s…</span>'; ib.innerHTML = ''; if (tp) tp.innerHTML = ''; return; }
  const nb = short ? 20 : 40, b = insiderBuckets(insider.txs, ts, te, nb);
  const old = insider.from && Date.parse(insider.from) > ts + 30 * 864e5 ? ` Form 4s were read from ${dateFmt(insider.from)}, so earlier trades are missing.` : '';
  const tOpen = tp?.querySelector('details')?.open;
  const big = (insider.txs || []).filter(x => !x.ex && x.px && Date.parse(x.d) >= ts && Date.parse(x.d) <= te + 864e5).map(x => ({...x, v: x.sh * x.px})).sort((a, b) => b.v - a.v).slice(0, 5);
  const memo = `<details${tOpen ? ' open' : ''}><summary>Insider detail</summary>
    <p class="note">Open-market purchases and sales only (Form 4 codes P and S), in dollars. Left out: grants and awards, option exercises and conversions, shares withheld for tax, gifts, and transfers between a person's own accounts or entities${b.nex ? `, and ${b.nex} sale${b.nex > 1 ? 's' : ''} (${fmt.money(b.exS)}) of shares from a same-day option exercise` : ''}.${old}</p>
    ${big.length ? `<ul>${big.map(x => `<li><span class="${x.c === 'P' ? 'up' : 'dn'}">${x.c === 'P' ? 'Bought' : 'Sold'} ${fmt.money(x.v)}</span> ${esc(x.own)} (${esc(x.role)}), ${esc(dateFmt(x.d))}, ${f0.format(x.sh)} sh at ${fmt.ps(x.px)}${x.plan ? ', 10b5-1 plan' : ''}</li>`).join('')}</ul>` : ''}</details>`;
  if (tp) tp.innerHTML = memo;
  if (!b.nb && !b.ns) { lg.innerHTML = '<span>Insiders, open market: no buys or sells in this range.</span>'; ib.innerHTML = ''; return; }
  const mx = Math.max(1, ...b.bins.map(x => Math.max(x.buy, x.sell)));
  const IH = 56, mid = IH / 2, bw = PW / b.bins.length;
  const bars = b.bins.map((x, i) => (x.buy ? `<rect class="bu" x="${(i * bw + 0.5).toFixed(1)}" width="${Math.max(bw - 1, 1).toFixed(1)}" y="${(mid - x.buy / mx * (mid - 2)).toFixed(1)}" height="${(x.buy / mx * (mid - 2)).toFixed(1)}"><title>Bought ${fmt.money(x.buy)} (${x.nb})</title></rect>` : '')
    + (x.sell ? `<rect class="bs" x="${(i * bw + 0.5).toFixed(1)}" width="${Math.max(bw - 1, 1).toFixed(1)}" y="${mid}" height="${(x.sell / mx * (mid - 2)).toFixed(1)}"><title>Sold ${fmt.money(x.sell)} (${x.ns})</title></rect>` : '')).join('');
  ib.innerHTML = `<svg class="ins" viewBox="0 0 ${W} ${IH}" width="${W}" height="${IH}" role="img" aria-label="Insider open-market buys and sells">${bars}<line class="zl" x1="0" x2="${PW}" y1="${mid}" y2="${mid}"/></svg>`;
  tipify(ib);
  lg.innerHTML = `<span>Insiders, open market:</span><span class="u">▲ bought ${fmt.money(b.buy)} (${b.nb})</span><span class="s">▼ sold ${fmt.money(b.sell)} (${b.ns})</span>`;
}

// ---------- multiples by year, in the header ----------
// EV/EBITDA (P/TBV for a bank or other balance-sheet business), P/E and dividend yield on today's price and the
// capital structure's EV, the year's leverage, and the limit the filings set on it (headMultiples in hmult.js).
const fmtLim = (v, u) => u === 'p' ? fmt.pct1(v) : (Math.round(v * 100) / 100).toString().replace(/^(\d+)$/, '$1.0') + 'x';
const SRCK = f => /^10-Q/.test(f || '') ? '10-Q' : /agreement/i.test(f || '') ? 'Agreement' : '10-K';
export function headTable(ctx, basis = store.get('hmb', 'fy')) {
  const hm = ctx.hm; if (!hm?.fy) return '';
  // a December year end: calendar and fiscal years are the same, so there is nothing to switch
  const cal = !!hm.fy.cal, h = (!cal && basis === 'cy' ? hm.cy : hm.fy) || hm.fy;
  // a value that rounds to zero shows as zero, not −0.0
  const F = (v, u) => v === false ? 'n/m' : !num(v) ? '—' : u === 'p' ? fmt.pct1(Math.abs(v) < 5e-4 ? 0 : v) : fmt.x(Math.abs(v) < 0.05 ? 0 : v);
  const line = r => `<tr><th scope="row">${tipd(esc(r.label), r.tip)}</th>${h.cols.map((c, i) => `<td class="${c.est ? 'est' : ''}${negCls(F(r.vals[i], r.unit).startsWith(MINUS) ? -1 : 0)}">${F(r.vals[i], r.unit)}${r.at?.[i] ? `<span class="s">at ${esc(dateFmt(r.at[i]))}</span>` : ''}</td>`).join('')}</tr>`;
  const L = h.limit, tag = L?.src?.url ? srcTag(SRCK(L.src.form), L.src.url, L.src.date) : '';
  const limRow = !L ? '' : num(L.v) ? `<tr class="lim"><th scope="row">${tipd(esc(L.label), L.tip)}${tag}</th>${h.cols.map(() => `<td>${fmtLim(L.v, L.unit)}${L.springing ? '*' : ''}</td>`).join('')}</tr>`
    : `<tr class="lim"><th scope="row">${tipd(esc(L.label), L.tip)}${tag}</th><td colspan="${h.cols.length}" class="lft">${esc(L.text)}</td></tr>`;
  const head = h.cols.map(c => `<th scope="col"${c.est ? ' class="est"' : ''}>${c.note ? tipd(esc(c.label), c.note) : esc(c.label)}</th>`).join('');
  const tog = cal ? `<span class="hmb1" title="The fiscal year ends in December, so calendar and fiscal years are the same years">FY = CY (Dec year end)</span>`
    : `<div class="seg hmb" role="group" aria-label="Calendar or fiscal years" title="Recalculates these multiples on calendar years (fiscal years spread by days) or the company's fiscal years">${['cy', 'fy'].map(b => `<button type="button" data-hb="${b}" aria-pressed="${basis === b}">${b.toUpperCase()}</button>`).join('')}</div>`;
  const qp = ctx.co.price, sp = ctx.px;
  return `<div class="hm" id="hm"><div class="hmh"><span>Multiples at ${fmt.price(qp.last, qp.currency)}${sp?.quoted ? ` (${fmt.price(sp.last, sp.currency)})` : ''}</span>${tog}</div>
    <div class="tw"><table class="gtab hmt"><thead><tr><th class="corner lft" scope="col"></th>${head}</tr></thead><tbody>${h.rows.map(line).join('')}${line(h.lev)}${limRow}</tbody></table></div></div>`;
}
// The CY/FY switch redraws only this table: both bases were worked out with the rest of the page
export function wireHead(ctx) {
  document.querySelectorAll('#hm button[data-hb]').forEach(b => b.addEventListener('click', () => {
    store.set('hmb', b.dataset.hb);
    const box = $('#hm'); if (!box) return;
    box.outerHTML = headTable(ctx, b.dataset.hb); tipify($('#hm')); wireHead(ctx);
  }));
}

// ---------- capital structure: share classes and dilution to fully diluted shares, then market cap to EV ----------
// A label whose explanation shows on hover, tap or focus, in place of a footnote (screen readers get it as text)
const tipd = (label, tip) => tip ? `<span class="tipd" tabindex="0" data-tip="${esc(tip)}">${label}<span class="vh"> (${esc(tip)})</span></span>` : label;
const negCls = x => num(x) && x < 0 ? ' neg' : '';

// One table, today's figures: each common class and each adjustment that builds to fully diluted shares, times the
// price for market cap, then the other claims less non-core assets to EV and lease-adjusted EV. The multiples on
// these figures sit in the header (headMultiples); explanations sit behind the labels.
export function capStructSection({co, mv: m, val: v, cur, fd, shares}) {
  const px = stmPrice(co);
  if (!m || !px || !num(v.mcap)) return '';
  const c = v.claims || claimsOf(m);
  const money = x => num(x) ? fmt.m(x) : '—';
  const row = (l, val, cls = '', tip = '', tag = '') => `<tr${cls ? ` class="${cls}"` : ''}><th scope="row">${tipd(l, tip)}${tag}</th><td class="calc${typeof val === 'string' && val.startsWith(MINUS) ? ' neg' : ''}">${val}</td></tr>`;
  const claim = (l, x, sign, tip) => num(x) && x !== 0 ? row(`${sign} ${l}`, money(sign === '−' ? -x : x), '', tip) : '';
  let rows = '';
  if (fd) {
    const vs = fd.check ? ` The company's own diluted count, ${fmt.shm(fd.check.reported)} (${fd.check.period}), is ${fd.check.diff >= 0 ? '+' : ''}${fmt.pct(fd.check.diff)} from this.` : '';
    rows += fd.rows.map((r, i) => row(esc((i ? '+ ' : '') + r.label), fmt.shm(r.shares), '', r.note)).join('')
      + row('Fully diluted shares', fmt.shm(fd.total), 'total', 'Treasury stock method: options and warrants add shares × (1 − strike ÷ price) when in the money; RSUs and PSUs count in full; other share classes at their conversion rate; convertibles only when the stock is above the conversion price.' + vs,
        fd.url ? srcTag(/^10-Q/.test(fd.form || '') ? '10-Q' : '10-K', fd.url, fd.filed || fd.date) : '');
  } else rows += row('Shares', fmt.shm(shares.value), 'total', `No cover-page share count in the latest 10-Q or 10-K, so this is ${shares?.basis || 'the reported count'}.`);
  rows += row('× Share price', fmt.price(px.last, cur), '', [px.quoted ? `${fmt.price(px.quoted.last, px.quoted.currency)} at ${px.fx.rate.toFixed(4)} ${cur} per ${px.quoted.currency} (${px.fx.src || 'FRED'} ${px.fx.series}${px.fx.date ? ', ' + px.fx.date : ''})` : '', px.source, px.ts ? etTime(px.ts) : ''].filter(Boolean).join(', '))
    + row('Market cap', money(v.mcap), 'total');
  if (!co.financial) {
    rows += claim('Debt', c.debt, '+', 'bonds, loans and finance leases') + claim('Preferred stock', c.pref, '+', 'carrying value')
      + claim('Noncontrolling interests', c.nci, '+', 'book value; EBITDA counts 100% of these subsidiaries') + claim('Redeemable equity', c.tempEquity, '+', 'mezzanine, outside shareholders\' equity')
      + claim('Cash and equivalents', c.cash, '−') + claim('Short-term investments', c.stInvest, '−')
      + claim('Long-term investments and stakes', c.ltInvest, '−', 'non-core; their income sits below EBITDA')
      + row('Enterprise value', money(v.ev), 'total', 'operating leases left out, since rent is in EBITDA');
    if (num(v.evLeaseAdj)) rows += row('+ Operating lease liabilities', money(c.lease)) + row('Lease-adjusted EV', money(v.evLeaseAdj), 'total', 'matched with EBITDAR (EBITDA + rent)');
  } else rows += claim('Preferred stock', c.pref, '+', 'carrying value');
  const notes = [...(fd?.flags || []).map(esc),
    v.debtMissing && !co.financial ? '<b>No debt line in the filings data</b>, so EV assumes none: check the balance sheet.' : '',
    co.financial ? 'No EV for a bank, insurer or lender: borrowing and deposits are what it lends and invests.' : ''].filter(Boolean);
  return `<section id="cs"><h2>Capital structure</h2><div class="tw"><table class="gtab cs2 brg"><thead><tr><th class="corner lft" scope="col">${esc(cur)}</th><th scope="col">Today</th></tr></thead><tbody>${rows}</tbody></table></div>${notes.length ? `<p class="note">${notes.join(' ')}</p>` : ''}</section>`;
}

// A short model on the same years as the multiples: each amount with its growth or margin under it in the same cell
export function keyFinancials(co, m, ym, cur) {
  if (!ym) return '';
  const G = (l, k) => { const x = m.lines[l]?.[k]?.v; return num(x) ? x : null; };
  const div = (a, b) => num(a) && num(b) && b !== 0 ? a / b : null;
  const lev = (a, b) => num(a) && num(b) && b > 0 ? a / b : null;
  const L0 = n => G(n, m.latestKey);
  const leaseLev = (k, i) => { const nd = G('netDebtLeaseAdj', k) ?? (ym.cols[i].est && num(G('netDebt', k)) && num(L0('lease')) ? G('netDebt', k) + L0('lease') : null); return lev(nd, ym.ebitdar[i]); };
  // [label, value, unit, second label, second value, second unit]
  const R = co.financial ? [
    ['Revenue', k => G('bankRevenue', k) ?? G('revenue', k), 'm', 'growth', k => G('revenueYoY', k), 'p'],
    ['Net income to common', k => G('netIncome', k), 'm'], ['Diluted EPS', k => G('eps', k), 's', 'growth', k => G('epsYoY', k), 'p'],
    ...(m.lines.opEarnings ? [['Operating earnings', k => G('opEarnings', k), 'm', 'per share', k => G('opEps', k) ?? div(G('opEarnings', k), G('sharesDiluted', k)), 's']] : []),
    ['ROE', k => G('roe', k), 'p', 'ROTCE', k => G('rotce', k), 'p'], ['Book value / share', k => G('bvps', k), 's', 'tangible', k => G('tbvps', k), 's']]
    : [
    ['Revenue', k => G('revenue', k), 'm', 'growth', k => G('revenueYoY', k), 'p'],
    ['EBITDA', k => G('ebitda', k), 'm', 'margin', k => div(G('ebitda', k), G('revenue', k)), 'p'],
    ['EBIT', k => G('opIncome', k), 'm', 'margin', k => div(G('opIncome', k), G('revenue', k)), 'p'],
    ['Diluted EPS', k => G('eps', k), 's', 'growth', k => G('epsYoY', k), 'p'],
    ['Free cash flow', k => G('fcf', k), 'm', 'margin', k => div(G('fcf', k), G('revenue', k)), 'p'],
    ['Net debt / EBITDA', k => lev(G('netDebt', k), G('ebitda', k)), 'x', 'lease-adjusted', leaseLev, 'x', 'lease-adjusted net debt ÷ EBITDAR (EBITDA + rent)'],
    ['ROIC', k => G('roic', k), 'p']];
  const F = {m: x => fmt.m(x), p: x => fmt.pct1(x), s: x => fmt.ps(x), x: x => fmt.x(x)};
  const rows = R.map(([l, f, u, l2, f2, u2, tip2]) => {
    const vals = ym.cols.map((c, i) => f(c.key, i)), v2 = f2 ? ym.cols.map((c, i) => f2(c.key, i)) : [];
    if (!vals.some(num) && !v2.some(num)) return '';
    const two = v2.some(num);
    return `<tr><th scope="row">${esc(l)}${two ? `<span class="s">${tipd(esc(l2), tip2)}</span>` : ''}</th>${vals.map((x, i) => `<td class="${ym.cols[i].est ? 'est' : ''}${negCls(x)}">${num(x) ? F[u](x) : '—'}${two ? `<span class="s${negCls(v2[i])}">${num(v2[i]) ? F[u2](v2[i]) : '—'}</span>` : ''}</td>`).join('')}</tr>`; }).join('');
  return rows ? `<section id="kf"><h2>Key financials</h2><div class="tw"><table class="gtab kf"><thead><tr><th class="corner lft" scope="col">${esc(cur)}</th>${ym.cols.map(c => `<th scope="col"${c.est ? ' class="est"' : ''}>${esc(c.label)}</th>`).join('')}</tr></thead><tbody>${rows}</tbody></table></div>${ym.cal ? '' : `<p class="note">Fiscal years end ${esc(new Date(ym.end + 'T00:00:00Z').toLocaleString('en-US', {month: 'long', timeZone: 'UTC'}))}.</p>`}</section>` : '';
}

// ---------- guidance vs Base case, and how guidance moved ----------
export function guideSection({co, mv: m, m: mAll, deep, ntm, dcfRes, cur, kpis, spot}) {
  const o = latestOutlook(deep);
  const res = co.research?.guidance;
  if (!deep.outlooks) return `<section id="guide"><h2>Guidance vs Base case</h2><p class="note">Reading the outlook in the last 40 earnings releases…</p></section>`;
  if (!o) return `<section id="guide"><h2>Guidance vs Base case</h2><p class="note">No outlook with figures found in the last ${Object.keys(deep.outlooks).length} earnings releases. Many companies give guidance only on the call or don't give any.</p>${res ? `<p class="note">${esc(res)}</p>` : ''}</section>`;
  const L = n => m?.lines[n]?.[m.latestKey]?.v;
  const actual = {revenue: L('revenue'), opIncome: L('opIncome'), adjOpIncome: L('opIncome'), eps: L('eps'), adjEps: L('eps'), ebitda: L('ebitda'), adjEbitda: L('ebitda'), fcf: L('fcf'), capex: L('capex'), netIncome: L('netIncome')};
  const y = dcfRes?.b?.yrs[0];
  const base = {revenue: y?.rev, opIncome: y ? y.rev * y.m : null, adjOpIncome: y ? y.rev * y.m : null, ebitda: y && num(L('da')) ? y.rev * y.m + L('da') : null, adjEbitda: y && num(L('da')) ? y.rev * y.m + L('da') : null, eps: ntm?.eps?.est ? ntm.eps.v : null, adjEps: ntm?.eps?.est ? ntm.eps.v : null};
  const fv = (it, v) => !num(v) ? '—' : it.unit === '%' ? fmt.pct(v) : /eps|Eps/.test(it.metric) ? fmt.ps(v) : fmt.m(v);
  // Guidance more than about a year old is history, not a view of the next twelve months
  const stale = Date.now() - Date.parse(o.date) > 400 * 864e5;
  // A per-share figure in the millions is a misread (a share count or dollar amount picked up as EPS)
  const sane = it => !(/eps|Eps/.test(it.metric) && Math.max(Math.abs(it.low), Math.abs(it.high)) > 1000);
  // Read automatically from the release text; a figure is marked checked only where a read of the release confirmed it
  const shown = o.items.filter(sane), nChk = shown.filter(it => spotOf(spot, o.date, it)).length;
  const chkNote = nChk ? ` ${nChk === shown.length ? 'Every figure here was' : `${nChk} of ${shown.length} figures here were`} checked against the release ${dateFmt(spot.on)} (✓).` : ' Read automatically from the release text; not yet checked against it.';
  const rows = shown.map(it => {
    const ck = spotOf(spot, o.date, it) ? ' <span class="vchk" title="Checked against the release">✓</span>' : '';
    const fy = it.period?.kind !== 'Q', mid = (it.low + it.high) / 2, b = it.unit === '$' && !stale && fy ? base[it.metric] : null, a = it.unit === '$' && fy ? actual[it.metric] : null;
    const diff = num(b) && mid ? b / mid - 1 : null;
    return `<tr><th scope="row" class="lft">${esc(it.label)}${ck}</th><td class="lft">${esc(it.period?.label || '')}</td><td>${fv(it, it.low)}</td><td>${fv(it, it.high)}</td><td class="calc">${fv(it, mid)}</td>
      <td class="est">${fv(it, b)}</td><td class="calc${num(diff) ? (diff >= 0 ? ' pos' : ' neg') : ''}">${num(diff) ? fmt.pct(diff) : '—'}</td><td>${fv(it, a)}</td></tr>`;
  }).join('');
  const hist = guideHistory(deep, mAll || m, kpis, fv);
  return `<section id="guide"><h2>Guidance vs Base case</h2>
    ${stale ? `<p class="warn">The newest release with guided figures is from ${dateFmt(o.date)}, so this is history, not current guidance. The company's recent releases give no ranges, so there's nothing current to set the Base case against.</p>` : ''}
    <p class="note">From the ${dateFmt(o.date)} <a href="${esc(o.url)}" target="_blank" rel="noopener">earnings release</a>. Base case = the DCF's Base inputs for the next twelve months, which is close to, not the same as, the guided fiscal year. Per-share figures in dollars, amounts with B and M.${chkNote}</p>
    <div class="tw"><table class="gtab"><thead><tr><th class="corner lft" scope="col">Guided</th><th scope="col" class="lft">Period</th><th scope="col">Low</th><th scope="col">High</th><th scope="col">Mid</th><th scope="col">Base</th><th scope="col">Base vs mid</th><th scope="col">LTM</th></tr></thead><tbody>${rows}</tbody></table></div>
    ${o.sentences?.length ? o.sentences.slice(0, 3).map(s => `<p class="quote">${esc(s)}<span class="qs">${esc(co.name)}, ${dateFmt(o.date)}</span></p>`).join('') : ''}
    ${hist}
    ${res ? `<h3>Your notes</h3><p class="note">${esc(res)}</p>` : ''}</section>`;
}

// Where a figure came from, as a one-letter tag that links to the document
const SRC = {Release: ['R', 'earnings release'], Supplement: ['S', 'supplement filed with the release'], Deck: ['D', 'presentation or investor-day deck'], Letter: ['L', 'shareholder letter'],
  Transcript: ['T', 'call or event transcript'], '10-Q': ['Q', '10-Q'], '10-K': ['K', '10-K'], Agreement: ['A', 'credit agreement filed with the SEC'], Tag: ['X', 'number tagged in the filing'], Claude: ['C', "Claude's estimate"]};
const srcTag = (kind, url, date) => { const [l, w] = SRC[kind] || ['?', kind || 'source']; const t = `${w}${date ? ', ' + dateFmt(date) : ''}`;
  return url ? `<a class="sl" href="${esc(url)}" target="_blank" rel="noopener" title="${esc(t)}">${l}</a>` : `<span class="sl" title="${esc(t)}">${l}</span>`; };
const srcKey = kinds => { const seen = [...new Set(kinds)].filter(k => SRC[k]); return seen.length ? 'Letters show where each figure came from: ' + seen.map(k => `${SRC[k][0]} ${SRC[k][1]}`).join(', ') + '. Tap one to open it.' : ''; };

// Every guided figure left to right: one row per figure and period, one column per release, oldest first.
// Each cell is that release's range, with how it moved from the guide before it.
function guideHistory(deep, m, kpis, fv) {
  const gs = guidanceHistory(deep.outlooks, m, {compsOf: compsLookup(kpis || [])});
  if (!gs.length) return '';
  const nRel = Object.keys(deep.outlooks || {}).length, dates = Object.values(deep.outlooks || {}).map(o => o.date).filter(Boolean).sort();
  const chg = (g, x) => !num(x.chg) ? '' : g.unit === '%' ? ` ${x.chg > 0 ? '+' : MINUS}${f0.format(Math.abs(x.chg) * 1e4)}bp` : ` ${fmt.pct(x.chg).replace(/^(?=\d)/, '+')}`;
  const cls = w => w === 'Raised' ? ' up' : w === 'Cut' ? ' dn' : '';
  const rng = (g, x) => x.low === x.high ? fv(g, x.low) : `${fv(g, x.low)}–${fv(g, x.high)}`;
  const vs = g => !num(g.vsLast) ? '' : g.unit === '%' ? `${g.vsLast >= 0 ? '+' : MINUS}${f0.format(Math.abs(g.vsLast) * 1e4)}bp vs last mid` : `${fmt.pct(g.vsLast).replace(/^(?=\d)/, '+')} vs last mid`;
  const per = p => p.year ? (p.kind === 'Q' ? `Q${p.q} FY${String(p.year).slice(-2)}` : `FY${String(p.year).slice(-2)}`) : p.label;
  const table = (sub, caption) => {
    const {cols, rows} = guideMatrix(sub);
    return periodTable({corner: 'Guided figure', caption, cls: 'gtab ghist',
      cols: cols.map(c => ({key: c.key, sort: c.sort, label: c.url ? `<a href="${esc(c.url)}" target="_blank" rel="noopener">${esc(dateFmt(c.date).replace(/, \d{4}$/, ''))}</a>` : esc(dateFmt(c.date).replace(/, \d{4}$/, '')), sub: c.date.slice(0, 4)})),
      rows: rows.map(({g, byDate}) => ({g, label: `${esc(g.label)} <span class="per">${esc(per(g.period))}</span>`, cell: c => { const x = byDate[c.key]; if (!x) return null;
        const word = x.word === 'First' ? '' : `<span class="gw${cls(x.word)}">${esc(x.word)}${chg(g, x)}</span>`;
        return {html: `${rng(g, x)}${x.kind && x.kind !== 'Release' ? srcTag(x.kind, x.url, x.date) : ''}${word}`}; }})),
      tail: rows.some(r => num(r.g.actual)) ? [{label: 'Actual', cell: r => num(r.g.actual) ? {html: `${fv(r.g, r.g.actual)}${vs(r.g) ? `<span class="gw">${vs(r.g)}</span>` : ''}`, cls: 'calc'} : null}] : []});
  };
  // The releases of the last two years open; older guidance behind a tap
  const cut = dates.length > 8 ? dates[dates.length - 8] : '';
  const open = gs.filter(g => g.lastDate >= cut), older = gs.filter(g => !open.includes(g));
  const kinds = gs.flatMap(g => g.rows.map(x => x.kind || 'Release')).filter(k => k !== 'Release');
  return `<h3>Guidance history</h3>
    <p class="note">Every guided figure in the ${nRel} earnings releases read${dates.length ? ` (${dateFmt(dates[0])} to ${dateFmt(dates.at(-1))})` : ''}, with the supplements and decks filed alongside them, left to right by release date. Each cell is the range given then and how its midpoint moved from the guide before (bp for % figures). Column dates link to the release. ${srcKey(kinds)}</p>
    ${table(open, 'Guidance history')}
    ${older.length ? `<details class="more"><summary>Older guidance (${older.length} figures)</summary>${table(older, 'Older guidance')}</details>` : ''}`;
}
export function retailSection({co, type, kpis, cur, spot}) {
  if (!showKpis({type, kpis, co})) return '';
  const deep = co.deep || {};
  const unit = (kpis.find(r => r.stores)?.stores.what || (type === 'restaurant' ? 'restaurants' : 'stores'));
  const Unit = unit[0].toUpperCase() + unit.slice(1);
  const ctag = '<span class="ctag" title="Claude estimate, worked out from the figures shown">Claude</span>';
  const rows = kpis.slice(0, 24);
  if (!rows.length) return `<section id="kpi"><h2>${type === 'restaurant' ? 'Restaurant' : 'Retail'} KPIs</h2><p class="note">${deep.outlooks ? `No comparable sales, ${unit} counts or AUV found in the ${Object.keys(deep.outlooks).length} earnings releases read, the latest 10-Q and 10-K, or the company's tagged filings.` : 'Reading the earnings releases…'}</p></section>`;
  const money = v => fmt.cm(v, cur);
  let nChk = 0;
  const ck = (r, f) => spotKpi(spot, r.label, f, r[f]) ? (nChk++, ' <span class="vchk" title="Checked against the source">✓</span>') : '';
  const tag = x => x?.src ? srcTag(x.src.kind, x.src.url, x.src.date) : '';
  const cols = rows.map(r => ({key: r.label, sort: r.end || r.date, label: esc(r.label), r}));
  const has = f => rows.some(f);
  const def = [
    has(r => r.comps) && {label: 'Comparable sales', cell: c => c.r.comps ? {html: fmt.pct1(c.r.comps.v) + ck(c.r, 'comps') + tag(c.r.comps), cls: c.r.comps.v < 0 ? 'neg' : ''} : null},
    has(r => r.stores) && {label: `${esc(Unit)} at quarter end`, cell: c => c.r.stores ? c.r.stores.n.toLocaleString('en-US') + ck(c.r, 'stores') + tag(c.r.stores) : null},
    has(r => r.opened) && {label: 'Openings in the quarter', cell: c => !c.r.opened ? null : c.r.opened.computed
      ? {html: c.r.opened.n.toLocaleString('en-US'), cls: 'calc'} : c.r.opened.n.toLocaleString('en-US') + tag(c.r.opened)},
    has(r => r.netNew) && {label: `Net new ${esc(unit)} in the quarter`, cell: c => !c.r.netNew ? null : c.r.netNew.computed
      ? {html: `${c.r.netNew.n >= 0 ? '+' : MINUS}${Math.abs(c.r.netNew.n)}`, cls: 'calc'} : `${c.r.netNew.n >= 0 ? '+' : MINUS}${Math.abs(c.r.netNew.n)}${tag(c.r.netNew)}`},
    has(r => r.nug) && {label: 'Net unit growth, YoY', cell: c => c.r.nug ? {html: fmt.pct1(c.r.nug.v), cls: 'calc'} : null},
    has(r => r.auv) && {label: 'AUV, as stated', cell: c => c.r.auv ? money(c.r.auv.v) + tag(c.r.auv) : null},
    has(r => r.awv) && {label: 'Average weekly sales, as stated', cell: c => c.r.awv ? money(c.r.awv.v) + tag(c.r.awv) : null},
    has(r => r.auvEst) && {label: `Sales per ${unit === 'restaurants' ? 'restaurant' : unit.replace(/s$/, '')}, LTM ${ctag}`, cell: c => c.r.auvEst ? {html: money(c.r.auvEst.v), cls: 'calc'} : null},
  ].filter(Boolean);
  // Chart: store count bars with comps and unit growth lines, oldest to newest
  const ch = [...rows].reverse().slice(-12);
  const pm = {cols: ch.map(r => ({key: r.label, label: r.label})), lines: {stores: {}, comps: {}, nug: {}}};
  for (const r of ch) { if (r.stores) pm.lines.stores[r.label] = {v: r.stores.n}; if (r.comps) pm.lines.comps[r.label] = {v: r.comps.v}; if (r.nug) pm.lines.nug[r.label] = {v: r.nug.v}; }
  const chart = comboSvg(pm, {title: `${Unit}, comparable sales and unit growth`, bar: ['stores', Unit], lines: [['comps', 'Comparable sales'], ['nug', 'Net unit growth']], noCur: true, n: 12}, cur);
  const kinds = rows.flatMap(r => [r.comps, r.stores, r.netNew, r.auv, r.awv].filter(Boolean).map(x => x.src?.kind));
  return `<section id="kpi"><h2>${type === 'restaurant' ? 'Restaurant' : 'Retail'} KPIs</h2>
    ${chart ? `<div class="combos">${chart}</div>` : ''}
    ${periodTable({corner: 'Quarter', cols, rows: def, caption: `${type === 'restaurant' ? 'Restaurant' : 'Retail'} KPIs`})}
    <p class="note">Comps, ${unit} at the quarter end, openings, net new ${unit} and AUV are as the company states them (a fourth quarter's openings stated for the whole year are cut to the quarter, shaded), read from every earnings release, the supplements and decks filed with them, the earnings calls, each 10-Q and 10-K, and the counts it tags in its filings. ${srcKey(kinds)} Net unit growth is worked out here (${unit} at the quarter end ÷ a year earlier − 1), and so is net new where the company doesn't state it (shaded: the change from the quarter before). AUV stays on the basis the company gives; ${ctag} sales per ${unit === 'restaurants' ? 'restaurant' : 'unit'} is Claude's figure on its own row: the last four quarters' revenue ÷ the average of this and last year's ${unit} counts, so it includes online and other revenue.${nChk ? ` ✓ marks a figure checked by reading its source (${dateFmt(spot.on)}).` : ''}</p></section>`;
}

// ---------- trend charts: an amount as bars, with up to two ratios as lines on a % axis ----------
const CHARTS = {
  standard: [{title: 'Revenue, growth and EBITDA margin', bar: ['revenue', 'Revenue'], lines: [['revenueYoY', 'Revenue growth'], ['ebitdaMargin', 'EBITDA margin']]},
    {title: 'Free cash flow and returns', bar: ['fcf', 'Free cash flow'], lines: [['fcfMargin', 'FCF margin'], ['roic', 'ROIC']]}],
  bank: [{title: 'Net interest income and NIM', bar: ['nii', 'Net interest income'], lines: [['niiToAssets', 'NIM (NII ÷ avg assets)']]},
    {title: 'Revenue, returns and efficiency', bar: ['bankRevenue', 'Revenue (NII + fees)'], lines: [['roe', 'ROE'], ['rotce', 'ROTCE'], ['efficiency', 'Efficiency ratio']]},
    {title: 'Loan and deposit growth', bar: ['loans', 'Loans'], lines: [['loansYoY', 'Loan growth'], ['depositsYoY', 'Deposit growth']]}],
  insurer: [{title: 'Premiums, growth and combined ratio', bar: ['premiumsWritten', 'Net premiums written'], lines: [['nwpYoY', 'Premium growth'], ['combinedRatio', 'Combined ratio']]},
    {title: 'Investment income and returns', bar: ['netInvIncome', 'Net investment income'], lines: [['invYield', 'Investment yield'], ['roe', 'ROE'], ['rotce', 'ROTCE']]}],
  life: [{title: 'Premiums and returns', bar: ['premiumsEarned', 'Net premiums earned'], lines: [['nepYoY', 'Premium growth'], ['roe', 'ROE'], ['rotce', 'ROTCE']]}],
  reit: [{title: 'FFO, growth and payout', bar: ['ffo', 'FFO'], lines: [['ffoYoY', 'FFO growth'], ['ffoPayout', 'Dividends ÷ FFO']]},
    {title: 'Revenue and margins', bar: ['revenue', 'Revenue'], lines: [['revenueYoY', 'Revenue growth'], ['ebitdaMargin', 'EBITDA margin']]}],
  financial: [{title: 'Revenue, margin and returns', bar: ['revenue', 'Revenue'], lines: [['netMargin', 'Net margin'], ['roe', 'ROE'], ['rotce', 'ROTCE']]}],
};
function comboSvg(m, spec, cur) {
  const n0 = spec.n || 8, est = m.cols.filter(c => c.est), nE = Math.min(3, est.length);
  const cols = [...m.cols.filter(c => !c.est).slice(-(n0 - nE)), ...est.slice(0, nE)], V = (l, c) => { const v = m.lines[l]?.[c.key]?.v; return num(v) ? v : null; };
  const bars = cols.map(c => V(spec.bar[0], c));
  if (bars.filter(v => v != null).length < 3) return '';
  const lines = spec.lines.map(([k, label]) => ({label, vals: cols.map(c => V(k, c))})).filter(l => l.vals.filter(v => v != null).length >= 2);
  const W = 400, H = 222, L = 8, R = 40, T = 10, B = 34, pw = W - L - R, ph = H - T - B, n = cols.length, bw = pw / n;
  const bMax = Math.max(0, ...bars.filter(num)), bMin = Math.min(0, ...bars.filter(num)), bSpan = bMax - bMin || 1;
  const yb = v => T + (bMax - v) / bSpan * ph;
  const pv = lines.flatMap(l => l.vals.filter(num));
  let pMax = Math.max(0, ...pv), pMin = Math.min(0, ...pv); const st = niceStep((pMax - pMin) / 4 || 0.05); pMax = Math.ceil(pMax / st) * st; pMin = Math.floor(pMin / st) * st;
  const yp = v => T + (pMax - v) / (pMax - pMin || 1) * ph;
  const cx = i => L + bw * (i + 0.5);
  let g = '';
  for (let v = pMin; v <= pMax + st / 2; v += st) g += `<line class="cg" x1="${L}" x2="${W - R}" y1="${yp(v).toFixed(1)}" y2="${yp(v).toFixed(1)}"/><text class="ca" x="${W - R + 4}" y="${(yp(v) + 3.5).toFixed(1)}">${(st < 0.01 ? f1 : f0).format(v * 100)}%</text>`;
  bars.forEach((v, i) => { if (v == null) return; const y0 = yb(Math.max(v, 0)), h = Math.abs(yb(v) - yb(0));
    g += `<rect class="cb${v < 0 ? ' neg' : ''}${cols[i].est ? ' est' : ''}" x="${(cx(i) - bw * 0.32).toFixed(1)}" y="${y0.toFixed(1)}" width="${(bw * 0.64).toFixed(1)}" height="${Math.max(h, 0.5).toFixed(1)}"/>`;
    g += `<text class="cv" x="${cx(i).toFixed(1)}" y="${H - 4}">${v < 0 ? MINUS : ''}${esc(short(Math.abs(v)))}</text>`; });
  lines.forEach((l, j) => { const pts = l.vals.map((v, i) => v == null ? null : [cx(i), yp(v)]);
    let d = '', on = false; for (const p of pts) { if (!p) { on = false; continue; } d += (on ? 'L' : 'M') + p[0].toFixed(1) + ' ' + p[1].toFixed(1); on = true; }
    g += `<path class="cl${j}" d="${d}"/>` + pts.map((p, i) => p ? `<circle class="cd${j}" cx="${p[0].toFixed(1)}" cy="${p[1].toFixed(1)}" r="2.6"><title>${esc(l.label)} ${esc(cols[i].label)}: ${fmt.pct1(l.vals[i])}</title></circle>` : '').join(''); });
  g += cols.map((c, i) => `<text class="cx" x="${cx(i).toFixed(1)}" y="${H - 19}">${esc(c.isLTM ? 'LTM' : c.est ? "'" + String(c.fy).slice(-2) + 'E' : String(c.label).replace(/^FY/, "'").replace(/^'20/, "'"))}</text>`).join('');
  const last = (vals) => { for (let i = vals.length - 1; i >= 0; i--) if (vals[i] != null) return [vals[i], cols[i].label]; return null; };
  const key = [`<span><i class="kb"></i>${esc(spec.bar[1])}${spec.noCur ? '' : ` (${esc(cur)})`}</span>`, ...lines.map((l, j) => { const x = last(l.vals); return `<span><i class="kl${j}"></i>${esc(l.label)}${x ? ` <b>${fmt.pct1(x[0])}</b>` : ''}</span>`; })].join('');
  g += cols.map((c, i) => `<rect class="hit" x="${(L + bw * i).toFixed(1)}" y="${T}" width="${bw.toFixed(1)}" height="${ph}"><title>${esc(c.label)}${c.est ? ' (estimate)' : ''}
${esc(spec.bar[1])}: ${bars[i] == null ? '—' : (bars[i] < 0 ? MINUS : '') + esc(short(Math.abs(bars[i])))}${lines.map(l => `
${esc(l.label)}: ${l.vals[i] == null ? '—' : fmt.pct1(l.vals[i])}`).join('')}</title></rect>`).join('');
  const desc = `${spec.bar[1]} by year${lines.length ? ' with ' + lines.map(l => l.label).join(' and ') : ''}`;
  return `<figure class="combo"><figcaption>${esc(spec.title)}</figcaption><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(desc)}">${g}</svg><div class="ckey">${key}</div></figure>`;
}
export function chartsSection({m, co, type, cur}) {
  if (!m) return '';
  const set = CHARTS[type] || (co.financial ? CHARTS.financial : CHARTS.standard);
  const figs = set.map(s => comboSvg(m, s, cur)).filter(Boolean);
  return figs.length ? `<section id="trend"><h2>Charts</h2><div class="combos">${figs.join('')}</div>
    <p class="note">Bars are amounts, lines are ratios on the right-hand % axis. Same years as the tables below (the last column is the latest twelve months); the key shows the latest value.</p></section>` : '';
}

// Short interest under the price chart: FINRA's latest twice-monthly report, against the shares outstanding and a year
// earlier (US listings; loaded after the page draws)
const siCache = new Map();
export function shortLine(co, shares) {
  // SEC filers only (a London or Stockholm listing has no FINRA report); BRK.B asked for as BRK-B
  const el = $('#si'); if (!el || !co?.sym || !co.entry?.cik) return;
  if (!siCache.has(co.sym)) siCache.set(co.sym, loadShort(co.sym.replace('.', '-')));
  siCache.get(co.sym).then(rows => {
    const box = $('#si'); if (!box || !rows?.length) return;
    box.innerHTML = shortText(rows, shares); box.hidden = false;
  });
}
export function shortText(rows, shares) {
  const L = rows.at(-1), P = rows.at(-2), Y = [...rows].reverse().find(r => Date.parse(L.date) - Date.parse(r.date) >= 330 * 864e5);
  const mm = v => v >= 1e9 ? (v / 1e9).toFixed(2) + 'B' : v >= 1e6 ? (v / 1e6).toFixed(1) + 'M' : Math.round(v / 1e3) + 'K';
  const ch = (a, b) => { const c = a / b - 1; return `<span class="${c >= 0 ? 'up' : 'dn'}">${c >= 0 ? '+' : '−'}${(Math.abs(c) * 100).toFixed(0)}%</span>`; };
  const d = new Date(L.date + 'T12:00:00Z').toLocaleDateString('en-US', {month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC'});
  return `Short interest ${mm(L.short)} shares on ${esc(d)}${num(shares) && shares > 0 ? `, ${(L.short / shares * 100).toFixed(1)}% of shares outstanding` : ''}${num(L.days) ? `, ${L.days.toFixed(1)} days to cover` : ''}`
    + `${P ? `; ${ch(L.short, P.short)} on the report before` : ''}${Y ? ` and ${ch(L.short, Y.short)} on a year earlier (${mm(Y.short)})` : ''}. <a href="https://www.finra.org/finra-data/browse-catalog/equity-short-interest" target="_blank" rel="noopener">FINRA</a>, twice a month.`;
}

// ---------- calendar: what's next for the company, and its latest results and filings ----------
export function calendarSection({co}) {
  const {ahead, recent} = calendarEvents(co);
  if (!ahead.length && !recent.length) return '';
  const li = e => `<li><span class="cd">${esc(dateFmt(e.date))}</span> ${(t => e.url ? `<a href="${esc(e.url)}" target="_blank" rel="noopener noreferrer">${t}</a>` : t)(esc(e.what) + (e.period ? ` for the period ended ${esc(dateFmt(e.period))}` : ''))}${e.mine ? ' <span class="s">(your research)</span>' : ''}</li>`;
  return `<section id="cal"><h2>Calendar</h2><div class="calgrid">
    ${ahead.length ? `<div><h3>Coming up</h3><ul class="cal">${ahead.slice(0, 6).map(li).join('')}</ul></div>` : ''}
    ${recent.length ? `<div><h3>Latest results and filings</h3><ul class="cal">${recent.map(li).join('')}</ul></div>` : ''}</div>
    <p class="note">The next results date is an estimate until the company announces it. Every filing links to SEC EDGAR.</p></section>`;
}
