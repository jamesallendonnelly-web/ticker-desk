import {BASES} from './bases.js';
import {quote, getTickers, searchLocal, loadCompany, loadDeep, PARSER, researchLock, getCalls, callsFor, getRates, getAdjusted, adjustedNow, builtIndex, loadBuilt, livePrice, requestBuild, canonSym, resolveSym} from './data.js';
import {getCompany, saveCompany, listCompanies} from './saved.js';
import {buildModel, valuation, yearMultiples} from './model.js';
import {buildFdso} from './fdso.js';
import {TYPE_NAME} from './layouts.js';
import {COMMODITY, commodityView} from './commodity.js';
import {MINUS, f2, fmt, setCoUnit, dateFmt} from './fmt.js';
import {stmPrice, computeCtx} from './compute.js';
import {asRepSection, capSection, roeSection, roicSection, statements, typeSection} from './tab-financials.js';
import {showScreen} from './screen.js';
import {showCalls} from './calls.js';
import {bankSection, betasHas, betasSection, commoditySection, marketSection, naicSection, opsSection, peersHas, peersLive, peersSection} from './tab-industry.js';
import {calendarSection, capStructSection, chartsSection, firstChart, guideSection, headTable, keyFinancials, priceSection, retailSection, shortLine, wireHead} from './tab-overview.js';
import {eventsSection, insidersSection, ownersSection, paySection, researchSection} from './tab-research.js';
import {checksSection, filingsSection, materialsSection, notesSection, tagMapSection} from './tab-sources.js';
import {bridgeOf, bridgeSection, brkSection, ctxB, dcfUI, modelSection, valueSection, wireModel} from './tab-valuation.js';
import {$, ago, esc, etTime, num, salesOnly, showKpis, store, tipify} from './ui.js';
import {st} from './state.js';
import {watchSummary, nextResults, newSince} from './watch.js';
// what the tabs reach back for through state.js (function declarations are hoisted)
Object.assign(st, {redraw: () => redraw(true)});   // a redraw you asked for (an edit) never waits

let MODELS = {};          // ticker -> link to a hand-built model page (models.json)
fetch('/models.json').then(r => r.ok ? r.json() : {}).then(j => { MODELS = j || {}; if (!/^#\/([tc]\/|s\b)/.test(location.hash)) showHome(); }).catch(() => {});
let VERIFIED = {};        // ticker -> {date, figures, marks}: figures checked by hand against the filings (verified.json, docs/plan.md)
fetch('/verified.json').then(r => r.ok ? r.json() : {}).then(j => { VERIFIED = j || {}; if (current && VERIFIED[current.sym]) { bumpExt(); redraw(); } }).catch(() => {});
let SPOT = {};            // ticker -> guidance figures checked by reading the release (spotcheck.json, docs/spotcheck.md)
fetch('/spotcheck.json').then(r => r.ok ? r.json() : {}).then(j => { SPOT = j || {}; if (current && SPOT[current.sym]) { bumpExt(); redraw(); } }).catch(() => {});
fetch('/market.json').then(r => r.ok ? r.json() : {}).then(j => { st.MARKET = j || {}; bumpExt(); redraw(); }).catch(() => {});


// ---------- search box ----------
const input = $('#q'), sug = $('#sug');
let sel = -1, items = [], seq = 0;
async function suggest() {
  const q = input.value.trim(); const my = ++seq;
  if (!q) { hideSug(); return; }
  let list = [];
  try { list = searchLocal(await getTickers(), q); } catch { /* SEC's list unavailable: no suggestions */ }
  if (my !== seq) return;
  items = list.slice(0, 8); sel = items.length ? 0 : -1; renderSug();
}
function renderSug() {
  if (!items.length) { hideSug(); return; }
  sug.innerHTML = items.map((c, i) => `<li role="option" id="o${i}" aria-selected="${i === sel}" data-t="${esc(c.t)}"><span class="st">${esc(c.t)}</span><span class="sn">${esc(c.n)}</span><span class="sx">${esc(c.x)}</span></li>`).join('');
  sug.hidden = false; input.setAttribute('aria-expanded', 'true');
  input.setAttribute('aria-activedescendant', sel >= 0 ? 'o' + sel : '');
}
function hideSug() { sug.hidden = true; items = []; input.setAttribute('aria-expanded', 'false'); input.removeAttribute('aria-activedescendant'); }
let deb;
input.addEventListener('input', () => { clearTimeout(deb); deb = setTimeout(suggest, 120); });
input.addEventListener('keydown', e => {
  if (e.key === 'ArrowDown' && items.length) { sel = (sel + 1) % items.length; renderSug(); e.preventDefault(); }
  else if (e.key === 'ArrowUp' && items.length) { sel = (sel - 1 + items.length) % items.length; renderSug(); e.preventDefault(); }
  else if (e.key === 'Escape') hideSug();
});
$('#sform').addEventListener('submit', e => {
  e.preventDefault();
  const t = sel >= 0 && items[sel] ? items[sel].t : input.value.trim().toUpperCase();
  if (t) go(t);
});
sug.addEventListener('mousedown', e => { const li = e.target.closest('li'); if (li) { e.preventDefault(); go(li.dataset.t); } });
input.addEventListener('blur', () => setTimeout(hideSug, 150));
function go(t) { hideSug(); input.value = ''; input.blur(); location.hash = '#/t/' + encodeURIComponent(t.toUpperCase()); }

// If drawing a page fails, say so on the page instead of leaving it blank.
addEventListener('unhandledrejection', e => { const a = $('#app'); if (a && !a.textContent.trim()) a.innerHTML = `<div class="wrap"><div class="msg err">Something went wrong drawing this page: ${esc(e.reason?.message || e.reason)}. Try Refresh, or reload.</div></div>`; });
// ---------- routing ----------
window.addEventListener('hashchange', route);
queueMicrotask(route);   // once the whole module has run
// The earnings-call figures arrive once per visit; redraw the open company if it has any
getCalls().then(() => { bumpExt(); if (current && callsFor(current.sym, current.entry?.t)) redraw(); });
getAdjusted().then(a => { bumpExt(); if (a && current && (a[current.sym] || a._betaNotes?.[current.sym])) redraw(); });
getRates().then(r => { bumpExt(); if (r && current?.type === 'bank') redraw(); });
function route() {
  const m = location.hash.match(/^#\/t\/([^/?#]+)/), c = location.hash.match(/^#\/c\/([^/?#]*)(?:\/([^/?#]*))?/);
  if (m) {
    const raw = decodeURIComponent(m[1]).toUpperCase();
    const tab = tabNow();
    // the same company on another tab: draw that tab from what's already worked out
    if (current?.sym === raw && onPage(raw)) { if (!pendingSec) window.scrollTo({top: 0, behavior: 'instant'}); render(current); return; }
    resolveSym(raw).catch(() => canonSym(raw)).then(sym => {
      if (!onPage(raw)) return;   // moved on while the name was looked up: don't pull the page back
      if (sym !== raw) location.replace(tabHref(sym, tabNow()));   // BRK-B, BRKB -> BRK.B
      else showCompany(raw);
    });
  }
  else if (/^#\/calls\b/.test(location.hash)) showCalls();
  else if (/^#\/s\b/.test(location.hash)) showScreen();
  else if (c) showCompare(canonSym(decodeURIComponent(c[1] || '')), canonSym(decodeURIComponent(c[2] || '')));
  else showHome();
}

async function showHome() {
  document.title = 'Ticker Desk';
  const watch = store.get('watch', []);
  const saved = await listCompanies();
  if (/^#\/([tc]\/|s\b|calls\b)/.test(location.hash)) return;
  const recent = store.get('recent', []);
  const chip = t => `<a class="chip" href="#/t/${encodeURIComponent(t)}">${esc(t)}</a>`;
  $('#app').innerHTML = `<div class="wrap home">
    <h1>Look up a company</h1>
    <p>Type a ticker or a company name above. Each company gets the same page, laid out for its industry: price with insider buying and selling, a fully diluted share count, P&amp;L to EPS, cash flow to FCF per share, balance sheet, ROIC broken into its parts, guidance against a base case, market size and share, operations and employees, management pay, regulator data for banks and insurers, and a Base / Bull / Bear DCF.</p>
    ${recent.length ? `<p class="lbl">Recent</p><div class="chips">${recent.map(chip).join('')}</div>` : ''}
    <p class="lbl">Watchlist</p>${watch.length ? `<div class="tw"><table class="gtab wl" id="wl"><thead><tr><th scope="col" class="corner lft">Company</th><th scope="col">Price</th><th scope="col">Day</th><th scope="col"><span class="tipd" tabindex="0" data-tip="Price ÷ diluted EPS of the last four reported quarters (or the latest year)">P/E</span></th><th scope="col"><span class="tipd" tabindex="0" data-tip="Estimated: a year after the same release last year, or a quarter after the last one">Next results</span></th><th scope="col"><span class="tipd" tabindex="0" data-tip="SEC filings since you last opened the company here">New filings</span></th></tr></thead>
      <tbody>${watch.map(t => `<tr data-s="${esc(t)}"><th scope="row" class="lft"><a href="#/t/${encodeURIComponent(t)}">${esc(t)}</a>${VERIFIED[t] ? ' <span class="vbadge" title="Figures checked by hand against the filings">checked</span>' : ''}</th><td class="px">…</td><td class="chg"></td><td class="pe"></td><td class="nr"></td><td class="nf"></td></tr>`).join('')}</tbody></table></div>` : '<p>Tap the star on a company page to add it here.</p>'}
    ${saved.length ? `<p class="lbl">Saved companies</p><p class="sub">Everything you've opened is kept, so it opens instantly. Each page shows when it was last refreshed.</p>
      <ul class="saved">${saved.map(c => `<li><a href="#/t/${encodeURIComponent(c.sym)}"><span class="st">${esc(c.sym)}</span><span class="sn">${esc(c.name || '')}</span><span class="sx">${esc(ago(c.refreshedAt))}</span></a></li>`).join('')}</ul>` : ''}
    <p class="lbl">Calls</p><p><a href="#/calls">Every covered name against its buy level</a>: scenario values and odds, weighted value, distance to the buy level at today's price, expected return and the call, from your Coverage scoreboard.</p>
    <p class="lbl">Screen</p><p><a href="#/s">Every company built here in one table</a>: calendar-year P / E and EV / EBITDA (P / TBV for financials), leverage, returns and growth, sortable.</p>
    <p class="lbl">Compare</p><p><a href="#/c/${recent[0] ? encodeURIComponent(recent[0]) + '/' + (recent[1] ? encodeURIComponent(recent[1]) : '') : ''}">Put two companies side by side</a>: valuation, growth, margins and returns in one table.</p>
    ${Object.keys(MODELS).length ? `<p class="lbl">Your hand-built model pages</p><div class="chips">${Object.entries(MODELS).map(([t, u]) => `<a class="chip" href="${esc(u)}" target="_blank" rel="noopener">${esc(t)} <small>model</small></a>`).join('')}</div>` : ''}
    <p class="foot">Data: SEC EDGAR filings, FDIC call reports, the Fed's H.8, NAIC market share reports, Stooq or Nasdaq prices and the Treasury's 10-year yield, with Yahoo Finance only as a last resort for prices. Analysis, not investment advice.</p></div>`;
  if (watch.length) fillWatch(watch);
}

// The watchlist's figures: from the built pages' index (or a newer saved copy), then each price live
async function fillWatch(watch) {
  const idx = await builtIndex().catch(() => ({})), seen = store.get('seen', {});
  const row = t => document.querySelector(`#wl tr[data-s="${CSS.escape(t)}"]`);
  await Promise.all(watch.map(async t => {
    const saved = await getCompany(t).catch(() => null);
    const sum = saved?.stm && (!idx[t]?.at || (saved.refreshedAt || 0) > idx[t].at) ? watchSummary(saved) : idx[t]?.sum || null;
    const r = row(t); if (!r) return;
    if (sum) { const n = nextResults(sum.res), k = newSince(sum.fil, seen[t]);
      r.querySelector('.nr').textContent = n ? dateFmt(n.date) : '—'; if (n) r.querySelector('.nr').title = 'Estimated from last year\'s release dates';
      r.querySelector('.nf').innerHTML = seen[t] ? (k ? `<b>${k}</b>` : '0') : '<span class="calc" title="Not opened here yet">—</span>'; }
    const px = await quote(t), rr = row(t); if (!rr) return;
    if (!px) { rr.querySelector('.px').textContent = '—'; return; }
    rr.querySelector('.px').textContent = fmt.price(px.last, px.currency);
    if (num(px.chgPct)) { const c = rr.querySelector('.chg'); c.textContent = (px.chgPct >= 0 ? '+' : MINUS) + fmt.pct1(Math.abs(px.chgPct)).replace(MINUS, ''); c.className = 'chg ' + (px.chgPct >= 0 ? 'up' : 'dn'); }
    const pe = sum && num(sum.eps) && (sum.cur || 'USD') === (px.currency || 'USD') ? px.last / sum.eps : null;
    rr.querySelector('.pe').textContent = pe == null ? '—' : pe > 0 && pe < 1000 ? fmt.x(pe) : 'n/m';
  }));
}

// ---------- company page ----------
let current = null;
const loadCommod = () => st.commodP ||= fetch('/data/commodities.json').then(r => r.ok ? r.json() : null).then(d => (st.commod = d)).catch(() => null);
async function showCompany(sym) {
  if ((COMMODITY[sym] || (st.MARKET[sym]?.markets || []).some(x => x.series)) && !st.commod) loadCommod().then(d => { if (d) { bumpExt(); if (current?.sym === sym) redraw(); } });
  document.title = sym + ' · Ticker Desk';
  window.scrollTo(0, 0);
  const [local, idx] = await Promise.all([getCompany(sym), builtIndex()]);
  st.idx = idx;
  const b = idx[sym] && idx[sym].parser === PARSER ? idx[sym] : null;
  const localOk = local && local.savedAt && local.parser === PARSER;
  // A page built ahead of time that's newer than this device's copy: open it, then add the live price.
  if (b && (!localOk || Math.max(local.built?.at || 0, local.refreshedAt || 0) < b.at)) {
    if (localOk) { current = local; render(local); }
    else $('#app').innerHTML = `<div class="wrap" aria-busy="true"><p class="eyebrow" style="margin-top:1rem">Opening ${esc(sym)}…</p><div class="skel" style="width:60%"></div><div class="skel"></div></div>`;
    const co = await loadBuilt(sym);
    if (co) {
      if (!onPage(sym)) return;
      await saveCompany(co); current = co; render(co); updatePrice(co);
      return;
    }
  }
  if (localOk) {
    // Saved on this device: show it at once. A built page only needs its price kept current;
    // a page loaded live is updated quietly once it's more than STALE old.
    current = local; render(local);
    if (local.built && b && local.built.at >= b.at) { if (Date.now() - (local.priceAt || local.fetched?.price || 0) > PRICE_STALE) updatePrice(local); }
    else if (Date.now() - (local.refreshedAt || 0) > STALE) refresh(sym, false);
    else if (!local.deep || local.deep.parser !== PARSER) runDeep(local, false);
    if (!b) requestBuild(sym);
    return;
  }
  $('#app').innerHTML = `<div class="wrap" aria-busy="true"><p class="eyebrow" style="margin-top:1rem">Loading ${esc(sym)}…</p><p class="meta">The first look at a company pulls its filings, prices and company materials, which can take a little while. After that it's saved and opens straight away.</p><div class="skel" style="width:60%"></div><div class="skel"></div><div class="skel" style="width:80%"></div></div>`;
  let co;
  try { co = await loadCompany(sym); }
  catch (e) { $('#app').innerHTML = `<div class="wrap"><div class="msg err"><b>${esc(sym)}</b>: ${esc(e.message)}</div></div>`; return; }
  if (!onPage(sym)) return;  // user moved on
  await saveCompany(co);
  current = co;
  render(co);
  runDeep(co, false);
  if (!b) requestBuild(sym);    // the next build (every 6 hours) makes its page
}
const STALE = 12 * 3600 * 1000, PRICE_STALE = 15 * 60 * 1000;
async function updatePrice(co) {
  await livePrice(co).catch(() => null);
  await saveCompany(co);
  if (onPage(co.sym) && current === co) redraw();
}
const onPage = sym => { const m = location.hash.match(/^#\/t\/([^/?#]+)/); return m && decodeURIComponent(m[1]).toUpperCase() === sym; };
// fresh=true is the Refresh button: skip every saved copy and go back to the sources.
let refreshing = null;
async function refresh(sym, fresh) {
  if (refreshing === sym) return;
  refreshing = sym; setRefreshUI(true, fresh);
  try {
    const co = await loadCompany(sym, {fresh});
    if (current?.sym === sym && current.deep) co.deep = current.deep;   // keep what was read; runDeep tops it up
    await saveCompany(co);
    if (onPage(sym)) { const y = window.scrollY; current = co; render(co); window.scrollTo(0, y); }
    refreshing = null;
    runDeep(co, fresh);
  } catch (e) {
    if (onPage(sym)) { setRefreshUI(false); const el = $('#refmsg'); if (el) el.textContent = 'Couldn\'t refresh: ' + e.message; }
  } finally { refreshing = null; }
}
function setRefreshUI(on, fresh) {
  const b = $('#refresh'), t = $('#reft');
  if (b) { b.disabled = on; b.classList.toggle('spin', on); }
  if (t && on) t.textContent = fresh ? 'Refreshing from the sources…' : 'Updating…';
}

// Earnings releases, Form 4s, the proxy, past 10-Ks and regulator data: read after the page is up,
// then the page redraws in place. Kept with the saved company so the next visit is instant.
const deepRunning = new Set();
async function runDeep(co, fresh) {
  const sym = co.sym; if (deepRunning.has(sym)) return; deepRunning.add(sym);
  setDeepNote('Reading the last 40 earnings releases, 5 years of insider filings, the proxy and past annual reports…');
  let last = 0;
  const redraw = (force) => { if (!onPage(sym) || current?.sym !== sym) return; if (editing()) { document.activeElement.addEventListener('blur', () => redraw(true), {once: true}); return; }
    const t = Date.now(); if (!force && t - last < 1500) return; last = t;
    const y = window.scrollY; render(current); window.scrollTo(0, y); };
  try {
    const d = await loadDeep(co, {fresh, prev: co, onStep: part => { co.deep = {...(co.deep || {}), ...part}; redraw(false); }});
    co.deep = {...d, parser: PARSER, at: Date.now()};
    await saveCompany(co);
    redraw(true);
  } catch (e) { setDeepNote('Couldn\'t read everything: ' + e.message); }
  finally { deepRunning.delete(sym); }
}
function setDeepNote(t) { const el = $('#deepnote'); if (el) el.textContent = t; }

// ---------- company page: worked out once, drawn one tab at a time ----------
// Everything the page shows is worked out by computeCtx() (compute.js) in a background worker and kept until its
// inputs change (a new filing, the price, releases read, your edits). Switching tabs only draws the open tab from
// the kept figures. Where a worker can't run, the same code runs on the page.
let ctxCache = null, lastGood = null, extVer = 0;
const bumpExt = () => { extVer++; };   // calls, betas, rates, commodity prices or market data arrived
const sameKey = (a, b) => a && b && a.length === b.length && a.every((x, i) => x === b[i]);
function ctxInputs(co) {
  return {view: store.get('view', '5y'), fcEdits: store.get('fc:' + co.sym, {}), dcfEdits: store.get('dcf:' + co.sym, null),
    calls: callsFor(co.sym, co.entry?.t) || [], adj: adjustedNow()?.[co.sym] || null};
}
let worker = null, workerOff = typeof Worker !== 'function', wJob = null, wSeq = 0;
function getWorker() {
  if (workerOff) return null;
  if (!worker) try {
    worker = new Worker(new URL('./worker.js', import.meta.url), {type: 'module'});
    worker.onmessage = onWorker;
    worker.onerror = e => { e.preventDefault?.(); workerOff = true; worker = null; wJob = null; redraw(); };   // fall back to the page
  } catch { workerOff = true; return null; }
  return worker;
}
function onWorker({data}) {
  const job = wJob?.id === data.id ? wJob : null;
  if (data.error) { if (job) { console.warn('worker', data.error); workerOff = true; wJob = null; redraw(); } return; }
  const co = data.sym === current?.sym ? (job?.co || current) : null; if (!co) return;
  const ctx = {...data.ctx, co}; if (data.same) for (const k of data.same) ctx[k] = co[k === 'p' ? 'stm' : k];
  if (job) { ctxCache = {key: job.key, ctx}; wJob = null; }
  if (job || lastGood?.co?.sym !== co.sym) { lastGood = ctx; redraw(); }   // an older answer still beats a blank page
}
function ctxFor(co) {
  const o = ctxInputs(co);
  const key = [co, co.deep, co.price, co.price?.last, co.research, co.capital, co.stm, extVer, o.view, JSON.stringify([o.fcEdits, o.dcfEdits]), researchLock.locked];
  if (ctxCache && sameKey(ctxCache.key, key)) return ctxCache.ctx;
  const w = getWorker();
  if (!w) { const ctx = computeCtx(co, o); ctxCache = {key, ctx}; lastGood = ctx; return ctx; }
  if (!wJob || !sameKey(wJob.key, key)) { wJob = {id: ++wSeq, key, co}; w.postMessage({id: wJob.id, sym: co.sym, co, o}); }
  // until the worker answers, the last figures worked out for this company stand in (before a new price, say)
  return lastGood?.co?.sym === co.sym ? lastGood : null;
}

// The tabs. Phone: a bar along the bottom. Desktop: a column on the left, with the open tab's sections under it.
export const TABS = [['overview', 'Overview', 'Overview'], ['financials', 'Financials', 'Financials'], ['valuation', 'Valuation & DCF', 'Valuation'],
  ['industry', 'Industry', 'Industry'], ['research', 'Research', 'Research'], ['sources', 'Sources', 'Sources']];
const tabNow = () => { const t = location.hash.match(/^#\/t\/[^/?#]+\/([a-z]+)/)?.[1]; return TABS.some(x => x[0] === t) ? t : 'overview'; };
const tabHref = (sym, tab) => '#/t/' + encodeURIComponent(sym) + (tab === 'overview' ? '' : '/' + tab);

// Every section of the company page: its tab, its entries in the jump bar, and how to draw it. Sections that
// don't apply to a company leave nothing in the jump bar.
function sectionsOf(ctx) {
  const {co, m, mv, val, type, deep, typeSecs, tr} = ctx;
  const S = (tab, nav, html) => ({tab, nav: nav.filter(Boolean), html});
  return [
    S('overview', [['snap', 'Price'], m && num(val.mcap) && ['cs', 'Cap structure'], m && num(val.mcap) && ['kf', 'Key financials']], () => `<div class="lead">${priceSection(ctx)}<div class="csgrid">${capStructSection(ctx)}${m && num(val.mcap) && co.price ? keyFinancials(co, ctx.mv, yearMultiples(ctx.mv, val, co.price.last), ctx.cur) : ''}</div></div>`),
    S('overview', [['guide', 'Guidance']], () => guideSection(ctx)),
    S('overview', [['cal', 'Calendar']], () => calendarSection(ctx)),
    S('overview', [showKpis(ctx) && ['kpi', 'KPIs']], () => retailSection(ctx)),
    S('overview', [m && ['trend', 'Charts']], () => m ? chartsSection(ctx) : ''),
    S('financials', [['pl', 'IS'], m && BASES[String(co.sym || '').toUpperCase()] && ['basis', 'Merger'], m && (deep.segments || co.research?.segments) && ['seg', 'Segments'], ['cf', 'CF'], ['bs', 'BS'], m && !co.financial && ['wc', 'WC'], m && ['sbc', 'SBC'], m && ['debt', 'Debt'], m && deep.asRep && ['ar', 'As reported']],
      () => m ? statements(ctx) + asRepSection(ctx) : `<div class="msg">No financial statements were found for ${esc(co.sym)}. ${esc(co.problems.join(' · '))}</div>`),
    S('financials', m ? typeSecs.map(s => [s.id, s.title.split(':')[0]]) : [], () => m ? typeSecs.map(s => typeSection(ctx, s)).join('') : ''),
    S('financials', [m && (co.financial ? ['roe', 'ROE'] : ['roic', 'ROIC'])], () => m ? (co.financial ? roeSection(m) : roicSection(m)) : ''),
    S('financials', [['cap', 'Capital']], () => capSection(ctx) || ''),
    S('valuation', [['val', 'Value']], () => valueSection(ctx)),
    S('valuation', [ctx.brk && ['brk', 'Value review']], () => ctx.brk ? brkSection(ctx) : ''),
    S('valuation', [m && ['mdl', 'Model']], () => m ? modelSection(ctx) : ''),
    S('valuation', [bridgeOf(ctxB(co, mv)) && ['bridge', 'EPS bridge']], () => bridgeSection(ctx)),
    S('valuation', [m && !co.financial && ['dcf', 'DCF']], () => m && !co.financial ? '<section id="dcf"><h2>DCF</h2><div id="dcfbox"></div></section>'
      : `<section id="dcf"><h2>DCF</h2><p class="note">${co.financial ? 'No DCF for banks, insurers and other financials: their debt is raw material, not financing, so free cash flow to the firm doesn\'t mean much. Value and ROE carry the valuation.' : 'Needs financial statements.'}</p></section>`),
    S('industry', [['mkt', 'Market']], () => marketSection(ctx)),
    S('industry', [peersHas(co) && ['peers', 'Peers']], () => peersSection(ctx)),
    S('industry', [m && commodityView(co.sym, m, st.commod) && ['cmdty', 'Commodity']], () => commoditySection(ctx)),
    S('industry', [type === 'bank' && m && betasHas(m, tr, co.sym) && ['betas', 'Betas']], () => type === 'bank' && m && betasHas(m, tr, co.sym) ? betasSection(ctx, tr) : ''),
    S('industry', [type === 'bank' ? ['reg', 'FDIC and Fed'] : (type === 'insurer' || type === 'life') && ['reg', 'NAIC']],
      () => type === 'bank' ? bankSection(ctx) : type === 'insurer' || type === 'life' ? naicSection(ctx) : ''),
    S('industry', [['ops', 'Operations']], () => opsSection(ctx)),
    S('research', [(co.research || researchLock.locked) && ['mine', 'Your research']], () => researchSection(ctx)
      || `<section id="mine"><h2>Your research</h2><p class="note">No notes in your Stock Research folder for ${esc(co.sym)} yet.</p></section>`),
    S('research', [['ev', 'Events']], () => eventsSection(ctx)),
    // (jump-bar entries whose section isn't on the page are dropped when it's drawn, so these needn't be built to ask)
    S('research', [['own', 'Holders']], () => ownersSection(ctx)),
    S('research', [['ins', 'Insiders']], () => insidersSection(ctx)),
    S('research', [['pay', 'Pay']], () => paySection(ctx)),
    S('sources', [ctx.checks.length && ['chk', 'Checks']], () => checksSection(ctx)),
    S('sources', [co.stm?.src && ['tags', 'Tag map']], () => tagMapSection(co)),
    S('sources', [['ir', 'Materials']], () => materialsSection(co)),
    S('sources', [['fil', 'Filings']], () => filingsSection(co)),
    S('sources', [['notes', 'Notes']], () => notesSection(co, ctx)),
  ];
}
const tabOfSec = (ctx, id) => sectionsOf(ctx).find(s => s.nav.some(n => n[0] === id))?.tab;

// A link to a section: scroll to it if it's on this tab, else open its tab and scroll there once it's drawn
let pendingSec = null;
function goSec(id) {
  const el = document.getElementById(id);
  if (el) { el.scrollIntoView({block: 'start'}); return; }
  const ctx = st.lastCtx, tab = ctx && tabOfSec(ctx, id);
  if (!tab || !current) return;
  pendingSec = id; location.hash = tabHref(current.sym, tab);
}

// Redraws asked for while one is pending are folded into one, keeping the scroll position
let redrawQ = 0;
// A field you're typing in (a model or DCF input): a background redraw waits until you leave it, since redrawing
// the page would drop what you've typed and close the phone's keyboard
const editing = () => { const a = document.activeElement; return !!(a?.closest?.('#app') && /^(INPUT|SELECT|TEXTAREA)$/.test(a.tagName)); };
function redraw(user) {
  if (!user && editing()) { document.activeElement.addEventListener('blur', () => redraw(), {once: true}); return; }
  if (redrawQ) return;
  redrawQ = requestAnimationFrame(() => { redrawQ = 0; if (!current || !onPage(current.sym)) return; const y = window.scrollY; render(current); window.scrollTo(0, y); });
}

// Until the first figures are worked out: the company's name and price, the tabs, and a placeholder
function renderWaiting(co, tab) {
  const px = co.price;
  $('#app').innerHTML = `<header class="top slim"><div class="wrap"><p class="eyebrow">${esc(co.name)}${co.exchange ? ' · ' + esc(co.exchange) : ''}</p>
    <div class="hrow"><div><h1 class="t">${esc(co.sym)}</h1><div>${px ? `<span class="px">${fmt.price(px.last, px.currency)}</span>` : ''}</div></div></div></div></header>
    <div class="cobody"><nav class="tabbar" aria-label="${esc(co.sym)} tabs">${TABS.map(([id, long, sh]) => `<a href="${tabHref(co.sym, id)}" data-tab="${id}"${id === tab ? ' aria-current="page"' : ''}><span class="tl">${esc(long)}</span><span class="ts">${esc(sh)}</span></a>`).join('')}</nav>
    <div class="comain"><main class="wrap" aria-busy="true"><p class="meta" style="margin-top:1rem">Working out the figures…</p><div class="skel" style="width:60%"></div><div class="skel"></div><div class="skel" style="width:80%"></div></main></div></div>`;
}

function render(co) {
  const ctx = ctxFor(co), tab = tabNow();
  if (!ctx) return renderWaiting(co, tab);
  const {m, val, cur, p, deep, checks, type} = ctx, px = co.price;
  setCoUnit(m); st.lastCtx = ctx;
  ctx.spot = SPOT[co.sym] || null;   // guidance figures checked by reading the release (guideSection, spotOf)
  if (m) m.vf = VERIFIED[co.sym] || null;   // the statements mark the figures checked by hand (table, vfOf)
  if (m) m.src = co.stm?.src && co.entry?.cik ? {...co.stm.src, cik: co.entry.cik, data: co.stm.data} : null;   // tap a figure to open its filing (srcOf)
  const recent = store.get('recent', []); if (recent[0] !== co.sym) store.set('recent', [co.sym, ...recent.filter(t => t !== co.sym)].slice(0, 8));
  { const seen = store.get('seen', {}), today = new Date().toISOString().slice(0, 10); if (seen[co.sym] !== today) store.set('seen', {...seen, [co.sym]: today}); }   // the watchlist's new filings count from here
  const watch = store.get('watch', []), starred = watch.includes(co.sym);
  const chg = px && num(px.chgPct) ? `<span class="chg ${px.chg >= 0 ? 'up' : 'dn'}">${px.chg >= 0 ? '+' : MINUS}${f2.format(Math.abs(px.chg))} (${fmt.pct(px.chgPct).replace(MINUS, '')})</span>` : '';
  const lastFiling = co.filings.find(f => /^(10-K|10-Q|20-F|40-F)/.test(f.form));
  const meta = [
    p ? `Statements through ${p.quarters.length ? p.quarters[p.quarters.length - 1].label : p.annual[p.annual.length - 1].label} (period ended ${dateFmt(p.lastPeriodEnd)}), from ${p.source === 'SEC' ? 'SEC XBRL filings' : 'Yahoo Finance (no SEC data)'}` : 'No financial statements found',
    lastFiling ? `latest ${lastFiling.form} filed ${dateFmt(lastFiling.date)}` : null,
    px?.ts ? `price as of ${etTime(px.ts)} (${px.source || 'Yahoo'})` : null,
    cur !== 'USD' ? `figures in ${cur}` : null,
    p ? (VERIFIED[co.sym] ? `${VERIFIED[co.sym].figures} figures checked by hand against the company's filings ${dateFmt(VERIFIED[co.sym].date)}` : 'not yet checked by hand against the filings') : null,
  ].filter(Boolean).join(' · ');
  const model = MODELS[co.sym];
  const flags = checks.filter(c => c.status === 'flag').length;
  const full = tab === 'overview';
  const secs = sectionsOf(ctx).filter(s => s.tab === tab);
  // a tab's markup is kept with the figures it was drawn from, so going back to a tab doesn't rebuild its tables
  const body = (ctx.html ||= {})[tab + '|' + store.get('qs', false) + '|' + store.get('asfr', false)] ||= secs.map(s => s.html()).join('');
  // the jump bar lists the sections this company has (a section that doesn't apply draws nothing)
  const nav = secs.flatMap(s => s.nav).filter(([id]) => body.includes(`id="${id}"`)).map(([id, t]) => id === 'chk' && flags ? [id, `Checks (${flags})`] : [id, t]);
  const tabLabel = (id, long, sh) => id === 'sources' && flags ? `${sh} <i class="tbn">${flags}</i>` : `<span class="tl">${esc(long)}</span><span class="ts">${esc(sh)}</span>`;
  $('#app').innerHTML = `
  <header class="top${full ? '' : ' slim'}"><div class="wrap">
    <p class="eyebrow">${esc(co.name)}${co.exchange ? ' · ' + esc(co.exchange) : ''}${co.sicDesc ? ' · ' + esc(co.sicDesc) : ''}${type !== 'standard' ? ' · <b>' + esc(TYPE_NAME[type]) + ' layout</b>' : ''}</p>
    <div class="hrow"><div><h1 class="t">${esc(co.sym)}</h1>
      <div>${px ? `<span class="px">${fmt.price(px.last, px.currency)}</span>${chg}` : '<span class="meta">No price</span>'}</div></div>
      <button class="iconbtn star" id="star" aria-pressed="${starred}" aria-label="${starred ? 'Remove from' : 'Add to'} watchlist" title="Watchlist"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"><path d="M12 3.5l2.6 5.3 5.9.9-4.3 4.1 1 5.8L12 16.9l-5.2 2.7 1-5.8L3.5 9.7l5.9-.9z"/></svg></button></div>
    ${full ? `<p class="meta">${esc(meta)}</p>
    <div class="refrow"><span id="reft" title="${esc(refreshTitle(co))}">Last refreshed ${esc(etTime(co.refreshedAt))} · ${esc(ago(co.refreshedAt))}</span>
      <button class="rbtn" id="refresh" type="button" aria-label="Refresh this company's data"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 11a8 8 0 1 0-2.3 5.7"/><path d="M20 5v6h-6"/></svg>Refresh</button>
      <span id="refmsg" class="refmsg" role="status"></span>
      <a class="rbtn" href="#/c/${encodeURIComponent(co.sym)}/">Compare</a></div>
    ${dataWarnings(ctx)}` : ''}
    ${full ? headTable(ctx) : ''}
    <p class="meta" id="deepnote" role="status">${deep.at ? (full ? `Releases, insider filings, proxy and past 10-Ks read ${esc(ago(deep.at))}.` : '') : deepRunning.has(co.sym) ? 'Reading the last 40 earnings releases, 5 years of insider filings, the proxy and past annual reports…' : ''}</p>
    ${tab === 'financials' || tab === 'valuation' ? `<div class="legend"><span><i class="k r"></i>Reported</span><span><i class="k c"></i>Computed here</span><span><i class="k e"></i>Estimate</span><span><i class="k x">—</i>Gap</span><span class="hk"><i class="hp3"></i><i class="hp1"></i><i class="hn1"></i><i class="hn3"></i>Better or worse within the row</span></div>` : ''}
    ${full && model ? `<a class="mlink" href="${esc(model)}" target="_blank" rel="noopener">Your hand-built <b>${esc(co.sym)} model</b> page has KPIs, normalized P&amp;L and organic growth →</a>` : ''}
  </div></header>
  <div class="cobody">
  <nav class="tabbar" aria-label="${esc(co.sym)} tabs">${TABS.map(([id, long, sh]) => `<a href="${tabHref(co.sym, id)}" data-tab="${id}"${id === tab ? ' aria-current="page"' : ''}>${tabLabel(id, long, sh)}</a>`).join('')}
    ${nav.length > 1 ? `<div class="sidesecs">${nav.map(([id, t]) => `<a href="#${id}" data-sec="${id}">${esc(t)}</a>`).join('')}</div>` : ''}</nav>
  <div class="comain">
  ${nav.length > 1 ? `<nav class="nav" aria-label="Sections"><div class="wrap navrow">${nav.map(([id, t]) => `<a href="#${id}" data-sec="${id}">${esc(t)}</a>`).join('')}</div></nav>` : ''}
  <main class="wrap" data-tab="${tab}">${body}</main></div></div>`;
  document.querySelectorAll('#app a[data-sec]').forEach(a => a.addEventListener('click', e => { e.preventDefault(); goSec(a.dataset.sec); }));
  spy();
  $('#star').addEventListener('click', e => {
    let w = store.get('watch', []); const on = !w.includes(co.sym);
    w = on ? [...w, co.sym] : w.filter(t => t !== co.sym); store.set('watch', w);
    e.currentTarget.setAttribute('aria-pressed', on); e.currentTarget.setAttribute('aria-label', (on ? 'Remove from' : 'Add to') + ' watchlist');
  });
  $('#refresh')?.addEventListener('click', () => refresh(co.sym, true));
  document.querySelectorAll('.views button[data-view]').forEach(b => b.addEventListener('click', () => { store.set('view', b.dataset.view); redraw(); }));
  document.querySelectorAll('.views button[data-fr]').forEach(b => b.addEventListener('click', () => { store.set('asfr', !store.get('asfr', false)); redraw(); }));
  document.querySelectorAll('.views button[data-qs]').forEach(b => b.addEventListener('click', () => {
    const open = b.getAttribute('aria-pressed') !== 'true'; store.set('qs', open);
    document.querySelectorAll('table.st').forEach(t => t.classList.toggle('qopen', open));
    document.querySelectorAll('.views button[data-qs]').forEach(x => x.setAttribute('aria-pressed', open));
    newestCols();
  }));
  wireTables();
  wireModel(co);
  if (px && $('#chart')) firstChart(co, ctx.mv || m, store.get('range2', 'ytd'));
  if (px && $('#si')) shortLine(co, ctx.shares?.value);
  if ($('#peerbox')) peersLive(co);
  if ($('#dcfbox') && m && !co.financial && ctx.dc) dcfUI(co, ctx.mv, val, cur, ctx.dc);
  tipify($('#app'));
  wireHead(ctx);
  if (pendingSec) { const id = pendingSec; pendingSec = null; requestAnimationFrame(() => document.getElementById(id)?.scrollIntoView({block: 'start'})); }
}
let tipEl = null;
function wireTips() {
  if (typeof document === 'undefined') return;
  const get = () => tipEl || (tipEl = Object.assign(document.createElement('div'), {className: 'htip', hidden: true}), document.body.appendChild(tipEl), tipEl);
  const place = (e, el) => { const t = get(); t.textContent = el.getAttribute('data-tip'); t.hidden = false;
    const w = t.offsetWidth, h = t.offsetHeight, vw = document.documentElement.clientWidth;
    t.style.left = Math.max(4, Math.min(vw - w - 4, e.clientX - w / 2)) + 'px';
    t.style.top = (e.clientY - h - 12 < 4 ? e.clientY + 16 : e.clientY - h - 12) + 'px'; };
  const target = e => e.target?.closest?.('svg [data-tip], .tipd[data-tip]');
  document.addEventListener('pointermove', e => { const el = target(e); if (el) place(e, el); else if (tipEl && e.pointerType === 'mouse') tipEl.hidden = true; });
  document.addEventListener('pointerdown', e => { const el = target(e); if (el) place(e, el); else if (tipEl) tipEl.hidden = true; });
  addEventListener('scroll', () => { if (tipEl) tipEl.hidden = true; }, {passive: true});
  // keyboard: a focused label shows its explanation above it
  document.addEventListener('focusin', e => { const el = e.target?.closest?.('.tipd[data-tip]'); if (!el) return; const r = el.getBoundingClientRect(); place({clientX: r.left + r.width / 2, clientY: r.top}, el); });
  document.addEventListener('focusout', e => { if (tipEl && e.target?.closest?.('.tipd[data-tip]')) tipEl.hidden = true; });
}
wireTips();
function refreshTitle(co) {
  const f = co.fetched || {}, s = co.sources || {};
  const part = (l, k) => f[k] ? `${l}: ${etTime(f[k])}${s[k] ? ' (' + s[k] + ')' : ''}` : null;
  return [part('Statements', 'statements'), part('Filings', 'filings'), part('Price', 'price'), part('10-year yield', 'rf')].filter(Boolean).join('\n');
}

function wireTables() {
  document.querySelectorAll('.yt').forEach(b => b.addEventListener('click', () => {
    const tbl = b.closest('table'), g = b.dataset.g, open = b.getAttribute('aria-expanded') !== 'true';
    tbl.querySelectorAll('.y' + g).forEach(el => { el.style.display = open ? 'table-cell' : ''; });
    b.setAttribute('aria-expanded', open); b.querySelector('.pm').textContent = open ? '−' : '+';
  }));
  // Start each table scrolled to its newest column, as it comes near the screen (sections off screen aren't laid
  // out until then, so reading their width up front would lay out the whole tab)
  newestCols();
}
let twObs = null;
function newestCols() {
  twObs?.disconnect();
  const all = document.querySelectorAll('.tw');
  if (typeof IntersectionObserver !== 'function') { all.forEach(w => { w.scrollLeft = w.scrollWidth; }); return; }
  twObs = new IntersectionObserver(es => { for (const e of es) if (e.isIntersecting) { e.target.scrollLeft = e.target.scrollWidth; twObs.unobserve(e.target); } }, {rootMargin: '800px 0px'});
  all.forEach(w => twObs.observe(w));
}

// Service worker for offline use and the installed app
// ---------- keyboard: / search, 1–6 tabs, [ and ] sections, e Excel, ? the list ----------
const KEYS = [['/', 'Search for a ticker'], ['1 to 6', 'Overview, Financials, Valuation, Industry, Research, Sources'], ['[ and ]', 'Previous and next section'],
  ['e', 'Download the model (Excel)'], ['h', 'Home and watchlist'], ['?', 'Show or hide this list'], ['Esc', 'Close']];
function keyHelp(show) {
  let d = $('#keyhelp');
  if (!show) { const back = d?._back; d?.remove(); back?.focus?.(); return; }   // focus goes back where it was
  if (d) return;
  d = document.createElement('div'); d.id = 'keyhelp'; d.setAttribute('role', 'dialog'); d.setAttribute('aria-label', 'Keyboard shortcuts');
  d.tabIndex = -1; d._back = document.activeElement;
  d.innerHTML = `<p class="dwh">Keyboard shortcuts</p><table>${KEYS.map(([k, t]) => `<tr><th scope="row"><kbd>${esc(k)}</kbd></th><td>${esc(t)}</td></tr>`).join('')}</table>`;
  d.addEventListener('click', () => keyHelp(false)); document.body.append(d); d.focus();
}
document.addEventListener('keydown', e => {
  const el = e.target, typing = el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName));
  if (e.key === 'Escape') { keyHelp(false); return; }
  if (typing || e.metaKey || e.ctrlKey || e.altKey) return;
  const sym = location.hash.match(/^#\/t\/([^/?#]+)/)?.[1];
  if (e.key === '/') { e.preventDefault(); input.focus(); input.select(); }
  else if (e.key === '?') keyHelp(!$('#keyhelp'));
  else if (e.key === 'h') location.hash = '#/';
  else if (sym && /^[1-6]$/.test(e.key)) location.hash = tabHref(decodeURIComponent(sym), TABS[+e.key - 1][0]);
  else if (sym && e.key === 'e' && st.lastCtx?.m) import('./export.js').then(x => x.download(st.lastCtx)).catch(err => console.error(err));
  else if (sym && (e.key === ']' || e.key === '[')) {
    const secs = [...document.querySelectorAll('main section[id], #app section[id]')], y = window.scrollY + 120;
    const i = secs.findIndex(x => x.getBoundingClientRect().top + window.scrollY > y);
    const t = e.key === ']' ? secs[i < 0 ? secs.length - 1 : i] : secs[Math.max(0, (i < 0 ? secs.length : i) - 2)];
    t?.scrollIntoView({behavior: 'smooth', block: 'start'});
  } else return;
  e.preventDefault();
});

// The model as an Excel workbook, built in the browser from the figures on the page (export.js)
document.addEventListener('click', e => {
  const b = e.target.closest?.('[data-xlsx]'); if (!b || !st.lastCtx?.m) return;
  b.disabled = true; import('./export.js').then(x => x.download(st.lastCtx)).catch(err => { console.error(err); b.textContent = 'Could not build the workbook'; }).finally(() => { b.disabled = false; });
});
if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});

// ---------- data warnings: what on this page didn't come from the primary source ----------
function dataWarnings({co, checks}) {
  const w = [];
  if (co.price && (!co.price.source || co.price.source === 'Yahoo')) w.push('<b>The price is from Yahoo Finance</b>, because Stooq and Nasdaq had nothing. Market cap and every multiple use it.');
  if (co.sources?.rf === 'Yahoo') w.push('<b>The 10-year yield is from Yahoo Finance</b>, because Treasury.gov and FRED didn\'t answer. The DCF discount rate uses it.');
  const bad = checks.filter(c => c.status === 'flag');
  if (bad.length) w.push(`<b>${bad.length} data check${bad.length > 1 ? 's' : ''} failed:</b> ${bad.slice(0, 4).map(c => esc(c.label)).join('; ')}${bad.length > 4 ? `; and ${bad.length - 4} more` : ''}. <a href="#chk" data-sec="chk">See the checks</a>`);
  return w.length ? `<div class="dwarn" role="note"><p class="dwh">Check before relying on these figures</p><ul>${w.map(x => `<li>${x}</li>`).join('')}</ul></div>` : '';
}

// ---------- sticky jump bar: highlight the section in view and keep its link visible ----------
let spyOn = null;
// The app bar's and jump bar's real heights, so the jump bar sits right under the app bar (whatever the
// font size or safe area) and a jump lands below both
const sizeBars = () => { const r = document.documentElement.style, b = document.querySelector('.bar'), n = document.querySelector('.nav');
  if (b) r.setProperty('--bar-h', b.getBoundingClientRect().height + 'px');
  if (n) r.setProperty('--nav-h', n.getBoundingClientRect().height + 'px'); };
let barObs = null;
function watchBars() {
  barObs?.disconnect(); sizeBars();
  if (typeof ResizeObserver === 'function') { barObs = new ResizeObserver(sizeBars); for (const el of document.querySelectorAll('.bar,.nav')) barObs.observe(el); }
}
// Fade the jump bar's edge wherever more tabs are past it
let edgeOff = null;   // the window resize listener of the current jump bar (one at a time, not one per render)
function edgeFade(row) {
  const f = () => { row.classList.toggle('ml', row.scrollLeft > 4); row.classList.toggle('mr', row.scrollLeft + row.clientWidth < row.scrollWidth - 4); };
  if (edgeOff) removeEventListener('resize', edgeOff);
  edgeOff = f; row.addEventListener('scroll', f, {passive: true}); addEventListener('resize', f, {passive: true}); f();
}
function spy() {
  if (spyOn) removeEventListener('scroll', spyOn);
  const links = [...document.querySelectorAll('.navrow a')], row = links[0]?.parentElement;
  watchBars(); if (row) edgeFade(row);
  const secs = links.map(a => [a, document.getElementById(a.dataset.sec)]).filter(([, s]) => s);
  if (!secs.length) return;
  let cur = null, raf = 0;
  const mark = () => { raf = 0;
    // below the app bar and the jump bar (on desktop the jump bar is hidden and the sections are in the left column)
    const bar = Math.max(document.querySelector('.nav')?.getBoundingClientRect().bottom || 0, document.querySelector('.bar')?.getBoundingClientRect().bottom || 0) + 24;
    let hit = secs[0];
    for (const x of secs) if (x[1].getBoundingClientRect().top <= bar) hit = x;
    if (hit[0] === cur) return; cur?.classList.remove('on'); cur = hit[0]; cur.classList.add('on');
    document.querySelectorAll('.sidesecs a').forEach(a => a.classList.toggle('on', a.dataset.sec === cur.dataset.sec));
    if (cur.offsetLeft < row.scrollLeft || cur.offsetLeft + cur.offsetWidth > row.scrollLeft + row.clientWidth) row.scrollTo({left: cur.offsetLeft - 16, behavior: 'smooth'}); };
  spyOn = () => { if (!raf) raf = requestAnimationFrame(mark); };
  addEventListener('scroll', spyOn, {passive: true}); mark();
}

// ---------- compare two companies side by side ----------
async function loadFor(sym) {
  const local = await getCompany(sym);
  if (local?.savedAt && local.parser === PARSER) return local;
  const co = await loadCompany(sym); await saveCompany(co); return co;
}
function keyMetrics(co) {
  const p = co.stm, px = stmPrice(co);
  const fd = co.capital && px ? buildFdso(co.capital, px.last) : null;
  const shares = fd?.total > 0 ? {value: fd.total} : p?.shares;
  const m = p ? buildModel(p, {years: 5, financial: co.financial}) : null;
  const val = m ? valuation(m, px?.last, shares, co.financial) : {};
  const L = n => m?.lines[n]?.[m.latestKey]?.v;
  return {co, m, val, L, cur: p?.currency || px?.currency || 'USD'};
}
const CMP = [
  ['#Valuation'], ['Price', k => k.co.price ? fmt.price(k.co.price.last, k.co.price.currency) : null], ['Market cap', k => k.val.mcap ? fmt.money(k.val.mcap, k.cur) : null],
  ['Enterprise value', k => k.val.ev ? fmt.money(k.val.ev, k.cur) : null], ['P/E', k => k.val.pe && fmt.x(k.val.pe)], 
  ['EV / EBIT', k => k.val.evEbit && fmt.x(k.val.evEbit)], ['EV / EBITDA', k => k.val.evEbitda && fmt.x(k.val.evEbitda)], ['Lease-adj. EV / EBITDAR', k => k.val.evEbitdar && fmt.x(k.val.evEbitdar)], ['FCF yield', k => num(k.val.fcfYield) ? fmt.pct(k.val.fcfYield) : null], ['EV / sales (no earnings multiple)', k => salesOnly(k.val) && k.val.evSales ? fmt.x(k.val.evSales) : null],
  ['P / book', k => k.val.pb && fmt.x(k.val.pb)], ['Dividend yield', k => num(k.val.divYield) ? fmt.pct(Math.abs(k.val.divYield)) : null],
  ['#Growth and margins'], ['Revenue', k => num(k.L('revenue')) ? fmt.money(k.L('revenue'), k.cur) : null], ['Revenue YoY', k => num(k.L('revenueYoY')) ? fmt.pct1(k.L('revenueYoY')) : null],
  ['EPS YoY', k => num(k.L('epsYoY')) ? fmt.pct1(k.L('epsYoY')) : null], ['Gross margin', k => num(k.L('grossMargin')) ? fmt.pct1(k.L('grossMargin')) : null],
  ['Operating margin', k => num(k.L('opMargin')) ? fmt.pct1(k.L('opMargin')) : null], ['Net margin', k => num(k.L('netMargin')) ? fmt.pct1(k.L('netMargin')) : null],
  ['FCF margin', k => num(k.L('fcfMargin')) ? fmt.pct1(k.L('fcfMargin')) : null], ['SBC % revenue', k => num(k.L('sbcPct')) ? fmt.pct1(k.L('sbcPct')) : null],
  ['#Returns and balance sheet'], ['ROIC', k => k.co.financial ? null : num(k.L('roic')) ? fmt.pct1(k.L('roic')) : null], ['ROE', k => num(k.L('roe')) ? fmt.pct1(k.L('roe')) : null], ['ROTCE', k => k.co.financial && num(k.L('rotce')) ? fmt.pct1(k.L('rotce')) : null],
  ['Net debt / EBITDA', k => k.co.financial ? null : num(k.L('netDebtToEbitda')) ? fmt.x(k.L('netDebtToEbitda')) : null],
  ['Lease-adj. net debt / EBITDAR', k => k.co.financial ? null : num(k.L('netDebtLeaseAdjToEbitdar')) ? fmt.x(k.L('netDebtLeaseAdjToEbitdar')) : null],
  ['Lease-adj. ROIC', k => k.co.financial ? null : num(k.L('roicLeaseAdj')) ? fmt.pct1(k.L('roicLeaseAdj')) : null],
  ['#Data'], ['Figures as of', k => k.m ? (k.m.latestKey === 'LTM' ? '12 months to ' : 'Year to ') + dateFmt(k.co.stm.lastPeriodEnd) : null],
  ['Statements from', k => k.co.stm ? 'SEC filings' : null], ['Price from', k => k.co.price ? k.co.price.source || 'Yahoo' : null],
];
async function showCompare(a, b) {
  document.title = 'Compare · Ticker Desk'; window.scrollTo(0, 0);
  const recent = [...new Set([...store.get('recent', []), ...store.get('watch', [])])].slice(0, 10);
  const form = `<form class="cform" id="cform"><label>First <input name="a" value="${esc(a)}" autocapitalize="characters" autocomplete="off" spellcheck="false" placeholder="V"></label>
    <label>Second <input name="b" value="${esc(b)}" autocapitalize="characters" autocomplete="off" spellcheck="false" placeholder="MA"></label><button class="rbtn" type="submit">Compare</button></form>
    ${recent.length ? `<div class="chips">${recent.map(t => `<button type="button" class="chip" data-t="${esc(t)}">${esc(t)}</button>`).join('')}</div>` : ''}`;
  const wire = () => {
    $('#cform').addEventListener('submit', e => { e.preventDefault(); const f = new FormData(e.target), x = String(f.get('a')).trim().toUpperCase(), y = String(f.get('b')).trim().toUpperCase();
      if (x) location.hash = `#/c/${encodeURIComponent(x)}/${encodeURIComponent(y)}`; });
    document.querySelectorAll('#app .chips button[data-t]').forEach(c => c.addEventListener('click', () => { const i = $('#cform input[name=a]'), j = $('#cform input[name=b]');
      if (!i.value) i.value = c.dataset.t; else if (!j.value && c.dataset.t !== i.value.toUpperCase()) { j.value = c.dataset.t; $('#cform').requestSubmit(); } else j.value = c.dataset.t; }));
  };
  const head = `<div class="wrap"><p class="eyebrow" style="margin-top:1rem"><a href="#/">Ticker Desk</a></p><h1>Compare two companies</h1>${form}`;
  if (!a || !b) { $('#app').innerHTML = head + `<p class="sub">Pick two tickers, or tap the chips. Companies you've opened before load straight away.</p></div>`; wire(); return; }
  $('#app').innerHTML = head + `<p class="meta" aria-busy="true">Loading ${esc(a)} and ${esc(b)}…</p></div>`; wire();
  const got = await Promise.allSettled([loadFor(a), loadFor(b)]);
  if (location.hash !== `#/c/${encodeURIComponent(a)}/${encodeURIComponent(b)}`) return;
  const err = got.map((g, i) => g.status === 'rejected' ? `<div class="msg err"><b>${esc([a, b][i])}</b>: ${esc(g.reason?.message || 'could not load')}</div>` : '').join('');
  if (err) { $('#app').innerHTML = head + err + '</div>'; wire(); return; }
  const k = got.map(g => keyMetrics(g.value));
  const rows = CMP.map(([l, f]) => l.startsWith('#') ? `<tr class="sec"><th colspan="3" scope="colgroup">${esc(l.slice(1))}</th></tr>`
    : (() => { const v = k.map(x => { try { return f(x); } catch { return null; } }); return v.every(x => x == null) ? '' : `<tr><th scope="row" class="lft">${esc(l)}</th>${v.map(x => `<td>${x == null ? '—' : esc(x)}</td>`).join('')}</tr>`; })()).join('');
  const curNote = k[0].cur !== k[1].cur ? `<p class="warn">${esc(a)} reports in ${esc(k[0].cur)} and ${esc(b)} in ${esc(k[1].cur)}, so compare the ratios, not the dollar amounts.</p>` : '';
  $('#app').innerHTML = head + `<div class="tw"><table class="gtab cmp"><thead><tr><th class="corner lft" scope="col"></th>${k.map(x => `<th scope="col"><a href="#/t/${encodeURIComponent(x.co.sym)}">${esc(x.co.sym)}</a><span class="yr">${esc(x.co.name)}</span></th>`).join('')}</tr></thead><tbody>${rows}</tbody></table></div>
    ${curNote}<p class="note">Built from each company's saved page: last 12 months where quarterly filings allow, fully diluted shares where the latest filing has them. Open either company for the full detail and its data checks.</p></div>`;
  wire();
}
