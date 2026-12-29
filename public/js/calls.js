// Calls: one row per covered name from the Coverage scoreboard in the Stock Research folder (research/calls.json,
// handed out by /api/research to you signed in, never as a public file). Today's price comes in live; the distance to
// the buy level is worked out here from it. The scenario values, odds, buy level, expected returns and the call are
// the scoreboard's, as of its date. Research values only: nothing about holdings.
import {getResearch, researchLock, quote} from './data.js';
import {fmt, dateFmt} from './fmt.js';
import {$, esc, num} from './ui.js';

const px = new Map();
const ps = v => num(v) ? '$' + v.toFixed(2) : '—';
const pc = v => num(v) ? fmt.pct(v) : '—';

// Distance from the buy level (negative: below it) and the sort, worked out from today's price where it has come in
export function rowsOf(calls, live = new Map()) {
  return (calls?.rows || []).map(r => {
    const q = live.get(r.t), price = q?.last > 0 ? q.last : r.price;
    return {...r, live: q?.last > 0, priceNow: price, vsBuy: num(price) && r.buy > 0 ? price / r.buy - 1 : null};
  }).sort((a, b) => (a.vsBuy ?? 9) - (b.vsBuy ?? 9));
}

function draw(calls) {
  const rows = rowsOf(calls, px);
  const head = ['Company', 'Price', 'Buy level', 'Price vs buy level', 'Downside', 'Base', 'Upside', 'Odds (down / base / up)', 'Weighted value',
    'Expected return, 12 months', 'Expected return, 3 years a year', 'Call'].map((h, i) => `<th scope="col"${i ? '' : ' class="corner lft"'}>${esc(h)}</th>`).join('');
  const body = rows.map(r => `<tr><th scope="row" class="lft"><a href="#/t/${encodeURIComponent(r.t)}">${esc(r.t)}</a></th>
    <td${r.live ? '' : ' class="calc" title="The scoreboard\'s price: today\'s hasn\'t come in"'}>${ps(r.priceNow)}</td><td>${ps(r.buy)}</td>
    <td class="${num(r.vsBuy) ? (r.vsBuy <= 0 ? 'pos' : 'neg') : ''}">${pc(r.vsBuy)}</td>
    <td>${ps(r.down)}</td><td>${ps(r.base)}</td><td>${ps(r.up)}</td>
    <td>${r.odds ? r.odds.map(x => Math.round(x * 100)).join(' / ') : '—'}</td>
    <td>${ps(r.weighted)}${r.mismatch ? ` <span class="flag" title="The odds and the three values give ${ps(r.weightedCalc)}">≠ ${ps(r.weightedCalc)}</span>` : ''}</td>
    <td>${pc(r.ret12)}</td><td>${pc(r.ret3y)}</td><td class="lft">${esc(r.call)}</td></tr>`).join('');
  const notes = rows.filter(r => r.note).map(r => `<li><b>${esc(r.t)}:</b> ${esc(r.note)} <span class="s">(${esc(r.src)})</span></li>`).join('');
  return `<div class="tw"><table class="gtab calls"><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table></div>
    <p class="formula">Price vs buy level = today's price ÷ buy level − 1, worked out here as prices come in; below zero means under the buy level. The buy level is the price at which the weighted return equals the 10% hurdle, and a Buy needs 12% or more, so a name a little under its buy level can still be a Hold. Values, odds, expected returns and calls are the scoreboard's${calls.pricesAsOf ? `, on prices of ${esc(calls.pricesAsOf)}` : ''}; the weighted value is checked here against the odds and the three values.</p>
    ${notes ? `<h2>Notes</h2><ul class="facts">${notes}</ul>` : ''}
    ${calls.pending?.length ? `<p class="note">Not yet on the 10% framework: ${calls.pending.map(t => `<a href="#/t/${encodeURIComponent(t)}">${esc(t)}</a>`).join(', ')}.</p>` : ''}
    <p class="note">From <a href="${esc(calls.link || '#')}" target="_blank" rel="noopener">${esc(calls.title || 'the Coverage scoreboard')}</a>${calls.modified ? `, saved ${esc(dateFmt(calls.modified))}` : ''}. Research, not advice.</p>`;
}

export async function showCalls() {
  document.title = 'Calls · Ticker Desk'; window.scrollTo(0, 0);
  const res = await getResearch().catch(() => ({}));
  if (!/^#\/calls\b/.test(location.hash)) return;
  const calls = res?._calls;
  $('#app').innerHTML = `<div class="wrap"><p class="eyebrow" style="margin-top:1rem"><a href="#/">Ticker Desk</a></p><h1>Calls</h1><div id="callt">${
    calls?.rows?.length ? draw(calls) : `<p class="note">${researchLock.locked ? 'Sign in to see your calls: they come from your research, which is only shown to you.' : 'No Coverage scoreboard has been read from the Stock Research folder yet.'}</p>`}</div></div>`;
  if (!calls?.rows?.length) return;
  const need = calls.rows.map(r => r.t).filter(t => !px.has(t));
  for (let i = 0; i < need.length; i += 4) {
    await Promise.all(need.slice(i, i + 4).map(t => quote(t).then(q => px.set(t, q), () => px.set(t, null))));
    if (!/^#\/calls\b/.test(location.hash) || !$('#callt')) return;
    $('#callt').innerHTML = draw(calls);
  }
}
