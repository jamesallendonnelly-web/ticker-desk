// The screen: every company built here in one sortable table per kind (companies, banks, insurers, BDCs, other
// financials), on calendar years, from the figures the build saves (index.json "pr", peers.js), re-priced with
// today's quotes as they arrive. Like the peer table, every row is the model on filed figures: no research numbers.
import {builtIndex, quote} from './data.js';
import {atYear, divOf, median, PEER_V, repriced} from './peers.js';
import {fmt} from './fmt.js';
import {$, esc, num, store} from './ui.js';

const KINDS = [['std', 'Companies'], ['bank', 'Banks'], ['ins', 'Insurers'], ['bdc', 'Business development companies'], ['cap', 'Other financials']];
const px = new Map();   // ticker → today's quote (or null)
const nameOf = n => /[a-z]/.test(n || '') ? n : String(n || '').toLowerCase().replace(/\b[a-z]/g, c => c.toUpperCase());
const X = v => num(v) && v > 0 ? fmt.x(v) : '—', P = v => num(v) ? fmt.pct(v) : '—';

// The columns for a kind: [id, header, value(s, y1, y2), format]; the leverage column takes its label from the rows
function columns(k, y1, y2, levL, levU) {
  const cy = y => `CY${String(y).slice(-2)}`, L = v => !num(v) ? '—' : levU === 'p' ? fmt.pct(v) : fmt.x(v);
  const pe = [['pe1', `P / E ${cy(y1)}`, s => atYear(s, s.m.pe, y1), X], ['pe2', `P / E ${cy(y2)}`, s => atYear(s, s.m.pe, y2), X]];
  const tail = [['lev', `${levL} ${cy(y1)}`, s => s.lev?.label === levL ? atYear(s, s.lev?.vals, y1) : null, L], ['ret', k === 'std' ? 'ROIC, LTM' : 'ROE, LTM', s => s.ret, P], ['g', 'Revenue growth, last FY', s => s.g, P]];
  if (k === 'std') return [...pe, ['ev1', `EV / EBITDA ${cy(y1)}`, s => atYear(s, s.m.ev, y1), X], ['ev2', `EV / EBITDA ${cy(y2)}`, s => atYear(s, s.m.ev, y2), X], ...tail];
  return [...pe, ['tbv', `${k === 'bdc' ? 'P / NAV' : 'P / TBV'} ${cy(y1)}`, s => atYear(s, s.m.tbv, y1), X], ['dy', `Dividend yield ${cy(y1)}`, s => atYear(s, s.m.dy, y1), P], ...tail];
}

// The filters: a name or ticker, the SIC division, and limits on the figures every kind shares (P/E, the main
// multiple, the return, revenue growth, the leverage measure). A limit leaves out a row without that figure.
const FILT = [['pe', 'P / E this year, at most', 'x'], ['mm', 'EV / EBITDA or P / TBV this year, at most', 'x'], ['ret', 'ROIC or ROE, at least', '%'], ['g', 'Revenue growth, at least', '%'], ['lev', 'Leverage this year, at most', 'x']];
const fnum = v => { const x = parseFloat(String(v ?? '').replace(/[%x,\s]/gi, '')); return isFinite(x) ? x : null; };
export function passes(r, f, y1) {
  const s = r.s;
  if (f.q) { const q = f.q.trim().toLowerCase(); if (q && !r.t.toLowerCase().includes(q) && !r.name.toLowerCase().includes(q)) return false; }
  if (f.div && (divOf(s.sic)?.[2] || 'other') !== f.div) return false;
  const lim = (id, v, ok) => { const L = fnum(f[id]); return L == null || (num(v) && ok(v, L)); };
  const mm = s.k === 'std' ? atYear(s, s.m.ev, y1) : atYear(s, s.m.tbv, y1), pe = atYear(s, s.m.pe, y1), lev = atYear(s, s.lev?.vals, y1);
  return lim('pe', pe, (v, L) => v > 0 && v <= L) && lim('mm', mm, (v, L) => v > 0 && v <= L) && lim('ret', s.ret, (v, L) => v * 100 >= L) &&
    lim('g', s.g, (v, L) => v * 100 >= L) && lim('lev', s.lev?.unit === 'p' ? null : lev, (v, L) => v <= L);
}

function draw(idx) {
  const y1 = new Date().getUTCFullYear(), y2 = y1 + 1;
  const all = Object.entries(idx).filter(([, v]) => v?.pr?.v === PEER_V).map(([t, v]) => ({t, name: nameOf(v.name || t), s: px.get(t)?.last ? repriced(v.pr, px.get(t).last) : v.pr, at: v.at}));
  const sort = store.get('screenSort', {}), f = store.get('screenFilter', {});
  const shown = all.filter(r => passes(r, f, y1));
  const tables = KINDS.map(([k, title]) => {
    const rows = shown.filter(r => r.s.k === k);
    if (!rows.length) return '';
    // the most common leverage measure for the kind (CET1 for banks, debt ÷ equity for BDCs)
    const levs = rows.map(r => r.s.lev?.label).filter(Boolean), levL = levs.sort((a, b) => levs.filter(x => x === b).length - levs.filter(x => x === a).length)[0] || 'Leverage';
    const levU = rows.find(r => r.s.lev?.label === levL)?.s.lev.unit || 'x';
    const cols = columns(k, y1, y2, levL, levU), by = sort[k] || {id: 'mcap', dir: -1};
    const val = (r, id) => id === 'mcap' ? r.s.mcap : id === 't' ? r.t : cols.find(c => c[0] === id)?.[2](r.s, y1, y2);
    // blanks (losses, missing years) sort last either way
    rows.sort((a, b) => { const x = val(a, by.id), y = val(b, by.id), ok = v => by.id === 't' ? true : num(v) && (!['pe1', 'pe2', 'ev1', 'ev2', 'tbv'].includes(by.id) || v > 0);
      if (!ok(x) || !ok(y)) return ok(x) ? -1 : ok(y) ? 1 : 0; return by.id === 't' ? by.dir * String(x).localeCompare(String(y)) : by.dir * (x - y); });
    const th = (id, label) => `<th scope="col"${id === 't' ? ' class="corner lft"' : ''} aria-sort="${by.id === id ? (by.dir > 0 ? 'ascending' : 'descending') : 'none'}"><button type="button" class="srt" data-k="${k}" data-id="${id}">${esc(label)}${by.id === id ? (by.dir > 0 ? ' ▲' : ' ▼') : ''}</button></th>`;
    const med = `<tr class="sub"><th scope="row" class="lft">Median</th><td>${new Set(rows.map(r => r.s.cur)).size === 1 && num(median(rows.map(r => r.s.mcap))) ? fmt.money(median(rows.map(r => r.s.mcap)), rows[0].s.cur) : '—'}</td>${cols.map(([, , f, F]) => `<td>${F(median(rows.map(r => f(r.s, y1, y2)).filter(v => num(v) && (F !== X || v > 0))))}</td>`).join('')}</tr>`;
    return `<h2>${esc(title)} <span class="sub">(${rows.length})</span></h2><div class="tw"><table class="gtab scr"><thead><tr>${th('t', 'Company')}${th('mcap', 'Market cap')}${cols.map(([id, l]) => th(id, l)).join('')}</tr></thead>
      <tbody>${rows.map(r => `<tr><th scope="row" class="lft"><a href="#/t/${encodeURIComponent(r.t)}">${esc(r.t)}</a> <span class="s">${esc(r.name)}</span></th><td>${num(r.s.mcap) ? fmt.money(r.s.mcap, r.s.cur) : '—'}</td>${cols.map(([, , f, F]) => `<td>${F(f(r.s, y1, y2))}</td>`).join('')}</tr>`).join('')}${rows.length > 2 ? med : ''}</tbody></table></div>`;
  }).join('');
  const nLive = all.filter(r => px.get(r.t)?.last).length;
  const priced = nLive === all.length ? 'today\'s prices' : nLive ? `today's prices for ${nLive} of ${all.length} so far, the rest at the price when their page was built` : 'the price when each page was built, while today\'s quotes load';
  const nf = Object.values(f).filter(v => String(v ?? '').trim()).length;
  return `<p class="sub">${nf ? `${shown.length} of ${all.length} companies pass the filters` : `All ${all.length} companies built here`}, on calendar years so different fiscal years line up, at ${priced}. Tap a column to sort.</p>${tables || (all.length ? '<p>No company passes these filters.</p>' : '<p>No companies are built yet.</p>')}
    <p class="note">Every row is the model on the company's filed figures and guidance; your own numbers aren't used here, so the rows compare like with like. Enterprise value and net debt leave operating leases out. A dash is a loss, a negative figure or a year the company's model doesn't reach. Market caps are in each company's statement currency. A limit leaves out a company without that figure; leverage limits apply to multiples of EBITDA or equity, not to capital ratios.</p>`;
}

function form(idx) {
  const f = store.get('screenFilter', {});
  const divs = [...new Set(Object.values(idx).filter(v => v?.pr?.v === PEER_V).map(v => divOf(v.pr.sic)?.[2] || 'other'))].sort();
  const opt = d => `<option value="${esc(d)}"${f.div === d ? ' selected' : ''}>${esc(d[0].toUpperCase() + d.slice(1))}</option>`;
  return `<form class="inputs scrf" role="search" aria-label="Filter the screen">
    <label>Name or ticker<input name="q" type="search" autocomplete="off" value="${esc(f.q || '')}"></label>
    <label>Industry division<select name="div"><option value="">All</option>${divs.map(opt).join('')}</select></label>
    ${FILT.map(([id, l, u]) => `<label>${esc(l)}<input name="${id}" inputmode="decimal" placeholder="${u === '%' ? 'e.g. 15%' : 'e.g. 12x'}" value="${esc(f[id] || '')}"></label>`).join('')}
    <button type="reset" class="clr">Clear filters</button></form>`;
}

export async function showScreen() {
  document.title = 'Screen · Ticker Desk'; window.scrollTo(0, 0);
  const idx = await builtIndex().catch(() => ({}));
  if (!/^#\/s\b/.test(location.hash)) return;
  // the filter form is drawn once (typing keeps its focus); the tables under it redraw
  $('#app').innerHTML = `<div class="wrap"><p class="eyebrow" style="margin-top:1rem"><a href="#/">Ticker Desk</a></p><h1>Screen</h1>${form(idx)}<div id="scrt"></div></div>`;
  const paint = () => { if (!/^#\/s\b/.test(location.hash) || !$('#scrt')) return; $('#scrt').innerHTML = draw(idx); wire(); };
  const fm = $('form.scrf');
  let tm;
  const save = () => { const o = {}; for (const [k, v] of new FormData(fm)) if (String(v).trim()) o[k] = String(v).trim(); store.set('screenFilter', o); paint(); };
  fm.addEventListener('input', () => { clearTimeout(tm); tm = setTimeout(save, 200); });
  fm.addEventListener('change', save);
  fm.addEventListener('submit', e => e.preventDefault());
  fm.addEventListener('reset', () => setTimeout(save, 0));
  const wire = () => document.querySelectorAll('#scrt button.srt').forEach(b => b.addEventListener('click', () => {
    const s = store.get('screenSort', {}), cur = s[b.dataset.k];
    s[b.dataset.k] = {id: b.dataset.id, dir: cur?.id === b.dataset.id ? -cur.dir : b.dataset.id === 't' ? 1 : -1};
    store.set('screenSort', s); paint();
  }));
  paint();
  // today's quotes, four at a time, the table redrawn as each batch lands
  const need = Object.keys(idx).filter(t => idx[t]?.pr?.v === PEER_V && !px.has(t));
  for (let i = 0; i < need.length; i += 4) {
    await Promise.all(need.slice(i, i + 4).map(t => quote(t).then(q => px.set(t, q?.last > 0 ? q : null), () => px.set(t, null))));
    paint();
  }
}
