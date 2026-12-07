// The screen: every company built here in one sortable table per kind (companies, banks, insurers, BDCs, other
// financials), on calendar years, from the figures the build saves (index.json "pr", peers.js), re-priced with
// today's quotes as they arrive. Like the peer table, every row is the model on filed figures: no research numbers.
import {builtIndex, quote} from './data.js';
import {atYear, median, PEER_V, repriced} from './peers.js';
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

function draw(idx) {
  const y1 = new Date().getUTCFullYear(), y2 = y1 + 1;
  const all = Object.entries(idx).filter(([, v]) => v?.pr?.v === PEER_V).map(([t, v]) => ({t, name: nameOf(v.name || t), s: px.get(t)?.last ? repriced(v.pr, px.get(t).last) : v.pr, at: v.at}));
  const sort = store.get('screenSort', {});
  const tables = KINDS.map(([k, title]) => {
    const rows = all.filter(r => r.s.k === k);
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
  return `<div class="wrap"><p class="eyebrow" style="margin-top:1rem"><a href="#/">Ticker Desk</a></p><h1>Screen</h1>
    <p class="sub">Every company built here, on calendar years so different fiscal years line up, at ${priced}. Tap a column to sort.</p>${tables || '<p>No companies are built yet.</p>'}
    <p class="note">Every row is the model on the company's filed figures and guidance; your own numbers aren't used here, so the rows compare like with like. Enterprise value and net debt leave operating leases out. A dash is a loss, a negative figure or a year the company's model doesn't reach. Market caps are in each company's statement currency.</p></div>`;
}

export async function showScreen() {
  document.title = 'Screen · Ticker Desk'; window.scrollTo(0, 0);
  const idx = await builtIndex().catch(() => ({}));
  if (!/^#\/s\b/.test(location.hash)) return;
  const paint = () => { if (!/^#\/s\b/.test(location.hash)) return; $('#app').innerHTML = draw(idx); wire(); };
  const wire = () => document.querySelectorAll('#app button.srt').forEach(b => b.addEventListener('click', () => {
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
