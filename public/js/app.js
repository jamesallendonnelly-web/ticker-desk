// Ticker Desk app shell: search box, home (watchlist + recents), and the standard company page.
import {getTickers, searchLocal, loadCompany, loadBench, loadDeep, PARSER, researchLock, getCalls, callsFor, getRates, ratesNow, getAdjusted, adjustedNow, builtIndex, loadBuilt, livePrice, requestBuild, canonSym, resolveSym} from './data.js';
import {getCompany, saveCompany, listCompanies} from './saved.js';
import {buildModel, valuation, claimsOf, yearMultiples, TAX, bpOf} from './model.js';
import {dcf, defaultCases, impliedGrowth, impliedRate} from './dcf.js';
import {buildFdso} from './fdso.js';
import {insiderBuckets} from './text.js';
import {RANGES, rangeStart, rebase, bigMoves, filingEvents, reasonFor, quarterFor, sectorEtf} from './movechart.js';
import {runChecks, vfOf, srcOf} from './checks.js';
import {reconcile, withDerived} from './asreported.js';
import {applyLayout, typeValuation, employeeLines, TYPE_NAME, isCommodity} from './layouts.js';
import {guidanceHistory, guideMatrix, withTranscripts} from './guidance.js';
import {periodTable} from './ptable.js';
import {bankBetas, betaComments} from './betas.js';
import {epsBridge, bridgeSVG} from './bridge.js';
import {retailSeries, compsLookup, kpiSources} from './retail.js';
import {capitalAllocation} from './capalloc.js';
import {conventions, periodLines} from './periods.js';
import {COMMODITY, commodityView} from './commodity.js';
import {marketHistory, kpiMarket} from './markethist.js';
import {segmentView, breakdownView, tieGaps, segModel, shortName, isTie, revenueConcept, cleanLabel, flatSegments} from './segments.js';
import {MINUS, signed, f0, f1, f2, big, short, fmt, setCoUnit, dateFmt} from './fmt.js';
import {AT_LABELS, OP_KEYS, PRE_LABELS} from './brk.js';
import {stmPrice, computeCtx, FC_TYPES, latestCet1, latestOutlook, segsOf, pxSameCur} from './compute.js';
import {forecast, extend, guideTargets, kpiSeries, oneOffSeries, DRIVERS, drvFor, SRC as SRC_NAME} from './forecast.js';

const $ = (s, el = document) => el.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
const num = v => typeof v === 'number' && isFinite(v);
const store = {
  get(k, d) { try { const v = localStorage.getItem('td:' + k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem('td:' + k, JSON.stringify(v)); } catch { /* private mode */ } },
};
let MODELS = {};          // ticker -> link to a hand-built model page (models.json)
fetch('/models.json').then(r => r.ok ? r.json() : {}).then(j => { MODELS = j || {}; if (!/^#\/[tc]\//.test(location.hash)) showHome(); }).catch(() => {});
let VERIFIED = {};        // ticker -> {date, figures, marks}: figures checked by hand against the filings (verified.json, docs/plan.md)
fetch('/verified.json').then(r => r.ok ? r.json() : {}).then(j => { VERIFIED = j || {}; if (current && VERIFIED[current.sym]) { bumpExt(); redraw(); } }).catch(() => {});
// Market size, growth and share per company (public sources, with Claude estimates labelled): market.json
let MARKET = {}, lastCtx = null;
fetch('/market.json').then(r => r.ok ? r.json() : {}).then(j => { MARKET = j || {}; bumpExt(); redraw(); }).catch(() => {});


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
function hideSug() { sug.hidden = true; items = []; input.setAttribute('aria-expanded', 'false'); }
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
      if (sym !== raw) location.replace(tabHref(sym, tab));   // BRK-B, BRKB -> BRK.B
      else if (onPage(raw)) showCompany(raw);
    });
  }
  else if (c) showCompare(canonSym(decodeURIComponent(c[1] || '')), canonSym(decodeURIComponent(c[2] || '')));
  else showHome();
}

async function showHome() {
  document.title = 'Ticker Desk';
  const watch = store.get('watch', []);
  const saved = await listCompanies();
  if (/^#\/[tc]\//.test(location.hash)) return;
  const recent = store.get('recent', []);
  const chip = t => `<a class="chip" href="#/t/${encodeURIComponent(t)}">${esc(t)}</a>`;
  $('#app').innerHTML = `<div class="wrap home">
    <h1>Look up a company</h1>
    <p>Type a ticker or a company name above. Each company gets the same page, laid out for its industry: price with insider buying and selling, a fully diluted share count, P&amp;L to EPS, cash flow to FCF per share, balance sheet, ROIC broken into its parts, guidance against a base case, market size and share, operations and employees, management pay, regulator data for banks and insurers, and a Base / Bull / Bear DCF.</p>
    ${recent.length ? `<p class="lbl">Recent</p><div class="chips">${recent.map(chip).join('')}</div>` : ''}
    <p class="lbl">Watchlist</p>${watch.length ? `<div class="chips">${watch.map(chip).join('')}</div>` : '<p>Tap the star on a company page to add it here.</p>'}
    ${saved.length ? `<p class="lbl">Saved companies</p><p class="sub">Everything you've opened is kept, so it opens instantly. Each page shows when it was last refreshed.</p>
      <ul class="saved">${saved.map(c => `<li><a href="#/t/${encodeURIComponent(c.sym)}"><span class="st">${esc(c.sym)}</span><span class="sn">${esc(c.name || '')}</span><span class="sx">${esc(ago(c.refreshedAt))}</span></a></li>`).join('')}</ul>` : ''}
    <p class="lbl">Compare</p><p><a href="#/c/${recent[0] ? encodeURIComponent(recent[0]) + '/' + (recent[1] ? encodeURIComponent(recent[1]) : '') : ''}">Put two companies side by side</a>: valuation, growth, margins and returns in one table.</p>
    ${Object.keys(MODELS).length ? `<p class="lbl">Your hand-built model pages</p><div class="chips">${Object.entries(MODELS).map(([t, u]) => `<a class="chip" href="${esc(u)}" target="_blank" rel="noopener">${esc(t)} <small>model</small></a>`).join('')}</div>` : ''}
    <p class="foot">Data: SEC EDGAR filings, FDIC call reports, the Fed's H.8, NAIC market share reports, Stooq or Nasdaq prices and the Treasury's 10-year yield, with Yahoo Finance only as a last resort for prices. Analysis, not investment advice.</p></div>`;
}

// ---------- company page ----------
let current = null;
// Commodity prices saved with the site, loaded once for the companies that chart against them
let commod = null, commodP = null;
const loadCommod = () => commodP ||= fetch('/data/commodities.json').then(r => r.ok ? r.json() : null).then(d => (commod = d)).catch(() => null);
async function showCompany(sym) {
  if ((COMMODITY[sym] || (MARKET[sym]?.markets || []).some(x => x.series)) && !commod) loadCommod().then(d => { if (d) { bumpExt(); if (current?.sym === sym) redraw(); } });
  document.title = sym + ' · Ticker Desk';
  window.scrollTo(0, 0);
  const [local, idx] = await Promise.all([getCompany(sym), builtIndex()]);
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
const etTime = ms => new Date(ms).toLocaleString('en-US', {month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: 'America/New_York'}) + ' ET';
function ago(ms) {
  if (!ms) return '';
  const m = Math.round((Date.now() - ms) / 60000);
  if (m < 1) return 'just now'; if (m < 60) return m + ' min ago';
  const h = Math.round(m / 60); if (h < 24) return h + ' h ago';
  const d = Math.round(h / 24); return d + (d === 1 ? ' day ago' : ' days ago');
}

// Earnings releases, Form 4s, the proxy, past 10-Ks and regulator data: read after the page is up,
// then the page redraws in place. Kept with the saved company so the next visit is instant.
const deepRunning = new Set();
async function runDeep(co, fresh) {
  const sym = co.sym; if (deepRunning.has(sym)) return; deepRunning.add(sym);
  setDeepNote('Reading the last 40 earnings releases, 5 years of insider filings, the proxy and past annual reports…');
  let last = 0;
  const redraw = (force) => { if (!onPage(sym) || current?.sym !== sym) return; const t = Date.now(); if (!force && t - last < 1500) return; last = t;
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

// ---------- formatting for type sections ----------
const FMT = {
  m: v => fmt.m(v), neg: v => fmt.m(-v), pct: v => fmt.pct1(v), '%': v => fmt.pct1(v), ps: v => fmt.ps(v), '$': v => fmt.ps(v), sh: v => fmt.sh(v), x: v => signed(f1.format(Math.abs(v)) + 'x', v),
  vol: v => short(Math.abs(v)), n1: v => f1.format(v), int: v => f0.format(v), k: v => signed('$' + short(Math.abs(v)), v),
};
// Heatmap: growth and sign rows by sign and size; level rows by where the value sits in its row.
function heatOf(hm, v, st) {
  if (!hm || !num(v) || !st) return '';
  const lv = a => a > 0.66 ? 3 : a > 0.33 ? 2 : 1;
  if (hm === 'growth' || hm === 'sign') { if (!st.abs) return ''; const a = Math.min(1, Math.abs(v) / st.abs); return v > 0 ? ' hp' + lv(a) : v < 0 ? ' hn' + lv(a) : ''; }
  if (!(st.max > st.min)) return '';
  let t = (v - st.min) / (st.max - st.min) * 2 - 1; if (hm === 'lowGood') t = -t;
  if (Math.abs(t) < 0.2) return '';
  return t > 0 ? ' hp' + lv(Math.abs(t)) : ' hn' + lv(Math.abs(t));
}
const statsOf = vs => { const a = vs.filter(num); if (a.length < 2) return null; return {min: Math.min(...a), max: Math.max(...a), abs: Math.max(...a.map(Math.abs))}; };
// Default heatmap hint for a statement row
const hmFor = (line, f) => /YoY$/.test(line) ? 'growth' : /Margin$|^roic$|^roe$|fcfToNI|^rotce$/.test(line) ? 'level' : f === 'pct' && /taxRate|sbcPct/.test(line) ? '' : '';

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
    S('overview', [showKpis(ctx) && ['kpi', 'KPIs']], () => retailSection(ctx)),
    S('overview', [m && ['trend', 'Charts']], () => m ? chartsSection(ctx) : ''),
    S('financials', [['pl', 'IS'], m && (deep.segments || co.research?.segments) && ['seg', 'Segments'], ['cf', 'CF'], ['bs', 'BS'], m && ['debt', 'Debt'], m && deep.asRep && ['ar', 'As reported']],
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
    S('industry', [m && commodityView(co.sym, m, commod) && ['cmdty', 'Commodity']], () => commoditySection(ctx)),
    S('industry', [type === 'bank' && m && betasHas(m, tr, co.sym) && ['betas', 'Betas']], () => type === 'bank' && m && betasHas(m, tr, co.sym) ? betasSection(ctx, tr) : ''),
    S('industry', [type === 'bank' ? ['reg', 'FDIC and Fed'] : (type === 'insurer' || type === 'life') && ['reg', 'NAIC']],
      () => type === 'bank' ? bankSection(ctx) : type === 'insurer' || type === 'life' ? naicSection(ctx) : ''),
    S('industry', [['ops', 'Operations']], () => opsSection(ctx)),
    S('research', [(co.research || researchLock.locked) && ['mine', 'Your research']], () => researchSection(ctx)
      || `<section id="mine"><h2>Your research</h2><p class="note">No notes in your Stock Research folder for ${esc(co.sym)} yet.</p></section>`),
    S('research', [['ev', 'Events']], () => eventsSection(ctx)),
    S('research', [['pay', 'Pay']], () => paySection(ctx)),
    S('sources', [ctx.checks.length && ['chk', 'Checks']], () => checksSection(ctx)),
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
  const ctx = lastCtx, tab = ctx && tabOfSec(ctx, id);
  if (!tab || !current) return;
  pendingSec = id; location.hash = tabHref(current.sym, tab);
}

// Redraws asked for while one is pending are folded into one, keeping the scroll position
let redrawQ = 0;
function redraw() {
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
  setCoUnit(m); lastCtx = ctx;
  if (m) m.vf = VERIFIED[co.sym] || null;   // the statements mark the figures checked by hand (table, vfOf)
  if (m) m.src = co.stm?.src && co.entry?.cik ? {...co.stm.src, cik: co.entry.cik, data: co.stm.data} : null;   // tap a figure to open its filing (srcOf)
  const recent = store.get('recent', []); if (recent[0] !== co.sym) store.set('recent', [co.sym, ...recent.filter(t => t !== co.sym)].slice(0, 8));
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
  const body = (ctx.html ||= {})[tab + '|' + store.get('qs', false)] ||= secs.map(s => s.html()).join('');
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
  document.querySelectorAll('.views button[data-qs]').forEach(b => b.addEventListener('click', () => {
    const open = b.getAttribute('aria-pressed') !== 'true'; store.set('qs', open);
    document.querySelectorAll('table.st').forEach(t => t.classList.toggle('qopen', open));
    document.querySelectorAll('.views button[data-qs]').forEach(x => x.setAttribute('aria-pressed', open));
    newestCols();
  }));
  wireTables();
  wireModel(co);
  if (px && $('#chart')) firstChart(co, ctx.mv || m, store.get('range2', 'ytd'));
  if ($('#dcfbox') && m && !co.financial && ctx.dc) dcfUI(co, ctx.mv, val, cur, ctx.dc);
  tipify($('#app'));
  wireHead(ctx);
  if (pendingSec) { const id = pendingSec; pendingSec = null; requestAnimationFrame(() => document.getElementById(id)?.scrollIntoView({block: 'start'})); }
}

// ---------- Your research: what your Stock Research Drive folder says about this company ----------
const driveUrl = u => typeof u === 'string' && /^https:\/\/(docs|drive)\.google\.com\/[^\s"'<>]*$/.test(u) ? u : null;
function researchSection(ctx) {
  const {co} = ctx, px = co.price, r = co.research;
  if (!r) return researchLock.locked ? `<section id="mine"><h2>Your research</h2>
    <p class="note">${researchLock.why === 'sign-in' ? 'Your notes from Drive show here once this browser is signed in as you. Reload the page to sign in again.' : 'Your notes from Drive are on the site but hidden until sign-in is on. Once Cloudflare Access protects this site, they show here for you alone.'}</p></section>` : '';
  const v = r.value, cur = v?.currency || 'USD', last = px?.last;
  const up = x => num(x) && num(last) && (px.currency || 'USD') === cur ? `<span class="${x >= last ? 'up' : 'dn'}">${fmt.pct(x / last - 1)}</span> vs price` : '';
  const tiles = v ? [['Bear', v.bear], ['Base', v.base], ['Bull', v.bull]].filter(([, x]) => num(x))
    .map(([l, x]) => `<div class="tile"><div class="tl">${l} value</div><div class="tv">${fmt.price(x, cur)}</div><div class="ts">${up(x) || '&nbsp;'}</div></div>`) : [];
  const facts = [];
  if (v && tiles.length) facts.push(`<b>Values:</b> per share, from ${esc(v.doc || 'your value review')}${v.date ? ', ' + esc(dateFmt(v.date)) : ''}.`);
  const nk = {revenue: 'revenue', ebit: 'EBIT', ebitda: 'EBITDA', eps: 'EPS', fcf: 'free cash flow'};
  const ntm = Object.keys(nk).filter(k => num(r.ntm?.[k])).map(k => `${nk[k]} ${k === 'eps' ? (r.ntmCurrency && r.ntmCurrency !== 'USD' ? r.ntmCurrency + ' ' : '') + fmt.ps(r.ntm[k]) : fmt.money(r.ntm[k], r.ntmCurrency || cur)}`);
  if (ntm.length) facts.push(`<b>Your estimates:</b> ${ntm.join(', ')}${r.ntmBasis ? ' (' + esc(r.ntmBasis) + ')' : ''}.`);
  if (r.guidance) facts.push(`<b>Against guidance:</b> ${esc(r.guidance)}`);
  if (r.tam && r.thesis) facts.push(`<b>Market:</b> ${esc(r.tam)}`);
  const docs = (r.docs || []).filter(d => driveUrl(d.url)).slice(0, 8);
  const newer = (r.newDocs || []).filter(d => driveUrl(d.url)).slice(0, 6);
  const folder = driveUrl(r.folder);
  const ul = (h, a) => a?.length ? `<div class="rcol"><h3>${h}</h3><ul class="facts">${a.map(x => `<li>${esc(x)}</li>`).join('')}</ul></div>` : '';
  const cols = [ul('Thesis', r.thesis), ul('Risks', r.risks), ul('What to watch', r.watch)].filter(Boolean);
  const valRows = (r.valuation || []).map(x => `<tr><th scope="row" class="lft">${esc(x.label)}</th><td>${esc(x.value)}</td></tr>`).join('');
  const cats = (r.catalysts || []).map(c => `<li><b>${esc(dateFmt(c.date))}:</b> ${esc(c.what)}</li>`).join('');
  const docList = d => `<li><a href="${esc(driveUrl(d.url))}" target="_blank" rel="noopener">${esc(d.title || 'Document')}</a>${d.date ? ' · ' + esc(dateFmt(d.date)) : ''}</li>`;
  return `<section id="mine"><h2>Your research</h2>
    ${r.view ? `<p class="view">${esc(r.view)}</p>` : r.summary ? `<p class="quote">${esc(r.summary)}<span class="qs">Summary of your Drive notes${r.asOf ? ', newest ' + esc(dateFmt(r.asOf)) : ''}</span></p>` : ''}
    ${tiles.length ? `<div class="tiles">${tiles.join('')}</div>` : ''}
    ${cols.length ? `<div class="rgrid">${cols.join('')}</div>` : ''}
    ${valRows ? `<h3>Valuation</h3><div class="tw"><table class="gtab"><tbody>${valRows}</tbody></table></div>` : ''}
    ${kpiTable(r.kpis)}
    ${facts.length ? `<ul class="facts">${facts.map(f => `<li>${f}</li>`).join('')}</ul>` : ''}
    ${cats ? `<h3>Coming up</h3><ul class="facts">${cats}</ul>` : ''}
    ${r.pending ? `<p class="warn">This company's folder has no summary yet, only its newest documents. Ask Claude to refresh your research to add the summary, values and estimates.</p>` : ''}
    ${newer.length ? `<h3>Newer in Drive than this summary</h3><ul class="facts">${newer.map(docList).join('')}</ul>` : ''}
    ${docs.length ? `<details class="rdocs"><summary>Source documents (${docs.length})</summary><ul class="facts">${docs.map(docList).join('')}</ul></details>` : ''}
    <p class="note">From your Stock Research folder in Drive${r.asOf ? ', newest note ' + esc(dateFmt(r.asOf)) : ''}${folder ? ` (<a href="${esc(folder)}" target="_blank" rel="noopener">open folder</a>)` : ''}${researchLock.asOf ? ', synced ' + esc(ago(Date.parse(researchLock.asOf))) : ''}.</p></section>`;
}
// Your tracked KPIs, oldest period on the left, newest on the right
const curSym = c => ({USD: '$', CAD: 'C$', JPY: '¥', GBP: '£', EUR: '€', SEK: 'SEK '}[c || 'USD'] ?? c + ' ');
const kpiCell = (v, u, c) => !num(v) ? '—' : u === '%' ? fmt.pct1(v) : u === 'x' ? fmt.x(v) : u === 'bp' ? signed(f0.format(Math.abs(v)) + 'bp', v)
  : u === '$' ? signed(curSym(c) + (Math.abs(v) >= 1e5 ? short(Math.abs(v)) : (Math.abs(v) < 100 ? f2 : f0).format(Math.abs(v))), v) : Math.abs(v) >= 1e5 ? fmt.sh(v) : signed(f0.format(Math.abs(v)), v);
function kpiTable(k) {
  if (!k?.rows?.length || !(k.periods?.length > 1)) return '';
  return `<h3>Your KPIs</h3><div class="tw"><table class="gtab"><thead><tr><th class="corner lft" scope="col"></th>${k.periods.map(p => `<th scope="col">${esc(p)}</th>`).join('')}</tr></thead><tbody>
    ${k.rows.map(r => `<tr><th scope="row" class="lft">${esc(r.label)}</th>${r.values.map(v => `<td>${kpiCell(v, r.unit, k.currency)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>
    ${k.source ? `<p class="note">From ${esc(k.source)}.</p>` : ''}`;
}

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
function modelSection(ctx) {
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
  const ms = (MARKET[co.sym]?.markets || []).filter(x => num(x.size) && x.size > 0 && num(x.share) && x.share > 0 && num(x.shareYear)).slice(0, 3);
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
function wireModel(co) {
  document.querySelectorAll('input.drv').forEach(inp => inp.addEventListener('change', () => {
    const x = parseFloat(inp.value.replace(/[,%\s]/g, '')); const ov = store.get('fc:' + co.sym, {}); const k = inp.dataset.k, fy = inp.dataset.fy;
    if (num(x)) (ov[k] = ov[k] || {})[fy] = inp.dataset.u === '%' ? x / 100 : x; else if (ov[k]) delete ov[k][fy];
    store.set('fc:' + co.sym, ov); redraw();
  }));
  $('#drvreset')?.addEventListener('click', () => { store.set('fc:' + co.sym, {}); redraw(); });
}

// ---------- snapshot ----------
// EV/sales only where no earnings multiple works: losses on EPS, EBIT and EBITDA and no positive free cash flow
const salesOnly = (v, ntm) => !(num(v.pe) || num(v.evEbit) || num(v.evEbitda) || (num(v.fcfYield) && v.fcfYield > 0)
  || ntm?.eps?.v > 0 || ntm?.ebit?.v > 0 || ntm?.ebitda?.v > 0);
// The price chart comes first on the page
function priceSection({co}) {
  const px = co.price;
  const rng = px && num(px.hi52) ? `<p class="note">52-week range ${fmt.price(px.lo52, px.currency)} to ${fmt.price(px.hi52, px.currency)}; <span class="${px.last >= px.hi52 ? 'up' : 'dn'}">${fmt.pct(px.last / px.hi52 - 1)}</span> from the high.</p>` : '';
  return `<section id="snap"><h2>Price</h2>${px ? `<div class="chart"><div class="rng" role="group" aria-label="Chart range">${RANGES.map(r => `<button type="button" data-r="${r}">${r.toUpperCase()}</button>`).join('')}</div><div id="chlg" class="chlg"></div><div id="chart"></div><div id="moves" class="moves"></div><div id="insl" class="insl"></div><div id="insch"></div><div id="instop" class="instop"></div></div>${rng}` : '<p class="note">No price.</p>'}</section>`;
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

// Every chart's hover values: an element's <title> becomes a quick tooltip (and its accessible name), so the
// numbers show on hover with a mouse and on tap with a finger
function tipify(root) {
  if (!root) return;
  for (const t of root.querySelectorAll('svg title')) { const p = t.parentElement; if (!p || p.tagName.toLowerCase() === 'svg') continue;
    p.setAttribute('data-tip', t.textContent); p.setAttribute('aria-label', t.textContent); t.remove(); }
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
function firstChart(co, m, range) {
  chartArgs = [co, m, range];
  const sec = sectorEtf(co.sic), syms = ['SPY', ...(sec ? [sec.sym] : [])];
  const draw = () => drawChart(co, m, range, Object.fromEntries(syms.map(x => [x, benchCache.get(x)?.v])), sec);
  draw();
  syms.forEach(x => { const p = getBench(x); if (!p.done) p.then(v => { p.v = v; p.done = true; if ($('#chart')) draw(); }); });
}
function drawChart(co, m, range, bench, sec) {
  const box = $('#chart'); if (!box) return;
  const px = co.price, insider = co.deep?.insider;
  document.querySelectorAll('.rng button').forEach(b => { b.setAttribute('aria-pressed', b.dataset.r === range); b.onclick = () => { store.set('range2', b.dataset.r); firstChart(co, m, b.dataset.r); }; });
  const all = (px.series || []).filter(x => num(x[1]) && x[1] > 0);
  if (all.length < 2) { box.innerHTML = '<p class="note">Not enough price history.</p>'; return; }
  const tEnd = all[all.length - 1][0], t0 = rangeStart(range, tEnd);
  let s = rebase(all, t0);
  if (s.length < 2) { box.innerHTML = '<p class="note">Not enough price history for this range.</p>'; return; }
  const ts = s[0][0], te = s[s.length - 1][0];
  const lines = [{k: co.sym, name: co.sym, cls: 'ln', pts: s}];
  const spy = bench.SPY?.series, sx = bench[sec?.sym]?.series;
  if (spy) lines.push({k: 'SPY', name: 'S&P 500', cls: 'b1', pts: rebase(spy, t0).filter(x => x[0] <= te)});
  if (sec && sx) lines.push({k: sec.sym, name: sec.name, cls: 'b2', pts: rebase(sx, t0).filter(x => x[0] <= te)});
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
  const nMoves = {'1m': 2, '3m': 3, ytd: 3, '1y': 4, '3y': 5, '5y': 5}[range] || 4;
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
    + (lines.length > 1 ? `<span class="lk">vs S&amp;P ${sg((1 + s.at(-1)[1]) / (1 + (lines[1].pts.at(-1)?.[1] ?? 0)) - 1)}</span>` : '<span class="lk mut">loading S&amp;P 500…</span>');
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
function niceStep(x) { const p = Math.pow(10, Math.floor(Math.log10(x || 1))); const n = x / p; return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10) * p; }

// ---------- multiples by year, in the header ----------
// EV/EBITDA (P/TBV for a bank or other balance-sheet business), P/E and dividend yield on today's price and the
// capital structure's EV, the year's leverage, and the limit the filings set on it (headMultiples in hmult.js).
const fmtLim = (v, u) => u === 'p' ? fmt.pct1(v) : (Math.round(v * 100) / 100).toString().replace(/^(\d+)$/, '$1.0') + 'x';
const SRCK = f => /^10-Q/.test(f || '') ? '10-Q' : /agreement/i.test(f || '') ? 'Agreement' : '10-K';
function headTable(ctx, basis = store.get('hmb', 'fy')) {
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
function wireHead(ctx) {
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
function capStructSection({co, mv: m, val: v, cur, fd, shares}) {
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
function keyFinancials(co, m, ym, cur) {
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

// ---------- Berkshire: valued the way its shareholder letters value it (brk.js, docs/berkshire.md) ----------
// Every money figure in billions, every per-share figure per Class B share; each table names the letters it follows
const bB = v => v === 0 ? '–' : num(v) ? (v < 0 ? MINUS : '') + '$' + f1.format(Math.abs(v) / 1e9) + 'B' : '—';
const bPs = v => num(v) ? (v < 0 ? MINUS : '') + '$' + f0.format(Math.abs(v)) : '—';
const cPs = v => num(v) ? (v < 0 ? MINUS : '') + '$' + f2.format(Math.abs(v)) : '—';
const cite = ys => `<span class="cite">letters ${ys}</span>`;
function brkSection(ctx) {
  const v = ctx.brk, parts = [];
  const head = v.cols.map(c => `<th scope="col"${c.ltm ? ' class="ltm"' : ''}>${esc(c.label)}</th>`).join('');
  const row = (label, vals, f = bB, cls = '') => `<tr${cls ? ` class="${cls}"` : ''}><th scope="row" class="lft">${label}</th>${vals.map(x => `<td${cls === 'total' ? ' class="calc"' : ''}>${f(x)}</td>`).join('')}</tr>`;
  // 1. Operating earnings by business
  const opRows = OP_KEYS.map(k => row(esc(AT_LABELS[k]), v.at[k])).join('')
    + row('Operating earnings', v.at.op, bB, 'total') + row('Per B share', v.opPs, x => num(x) ? '$' + f2.format(x) : '—', 'total')
    + row(esc(AT_LABELS.gains), v.at.gains) + row(esc(AT_LABELS.impair), v.at.impair) + row('Net earnings (GAAP)', v.at.ni, bB, 'total');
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
function valueSection({co, mv: m, val: v, cur, fd, shares, tv, type, ntm}) {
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

// ---------- guidance vs Base case, and how guidance moved ----------
function guideSection({co, mv: m, m: mAll, deep, ntm, dcfRes, cur, kpis}) {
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
  const rows = o.items.filter(sane).map(it => {
    const fy = it.period?.kind !== 'Q', mid = (it.low + it.high) / 2, b = it.unit === '$' && !stale && fy ? base[it.metric] : null, a = it.unit === '$' && fy ? actual[it.metric] : null;
    const diff = num(b) && mid ? b / mid - 1 : null;
    return `<tr><th scope="row" class="lft">${esc(it.label)}</th><td class="lft">${esc(it.period?.label || '')}</td><td>${fv(it, it.low)}</td><td>${fv(it, it.high)}</td><td class="calc">${fv(it, mid)}</td>
      <td class="est">${fv(it, b)}</td><td class="calc${num(diff) ? (diff >= 0 ? ' pos' : ' neg') : ''}">${num(diff) ? fmt.pct(diff) : '—'}</td><td>${fv(it, a)}</td></tr>`;
  }).join('');
  const hist = guideHistory(deep, mAll || m, kpis, fv);
  return `<section id="guide"><h2>Guidance vs Base case</h2>
    ${stale ? `<p class="warn">The newest release with guided figures is from ${dateFmt(o.date)}, so this is history, not current guidance. The company's recent releases give no ranges, so there's nothing current to set the Base case against.</p>` : ''}
    <p class="note">From the ${dateFmt(o.date)} <a href="${esc(o.url)}" target="_blank" rel="noopener">earnings release</a>. Base case = the DCF's Base inputs for the next twelve months, which is close to, not the same as, the guided fiscal year. Per-share figures in dollars, amounts with B and M.</p>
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

// ---------- retail and restaurant KPIs ----------
const showKpis = ({type, kpis}) => type === 'retail' || type === 'restaurant' || (kpis || []).filter(r => r.stores || r.comps).length >= 2;
function retailSection({co, type, kpis, cur}) {
  if (!showKpis({type, kpis})) return '';
  const deep = co.deep || {};
  const unit = (kpis.find(r => r.stores)?.stores.what || (type === 'restaurant' ? 'restaurants' : 'stores'));
  const Unit = unit[0].toUpperCase() + unit.slice(1);
  const ctag = '<span class="ctag" title="Claude estimate, worked out from the figures shown">Claude</span>';
  const rows = kpis.slice(0, 24);
  if (!rows.length) return `<section id="kpi"><h2>${type === 'restaurant' ? 'Restaurant' : 'Retail'} KPIs</h2><p class="note">${deep.outlooks ? `No comparable sales, ${unit} counts or AUV found in the ${Object.keys(deep.outlooks).length} earnings releases read, the latest 10-Q and 10-K, or the company's tagged filings.` : 'Reading the earnings releases…'}</p></section>`;
  const money = v => fmt.cm(v, cur);
  const tag = x => x?.src ? srcTag(x.src.kind, x.src.url, x.src.date) : '';
  const cols = rows.map(r => ({key: r.label, sort: r.end || r.date, label: esc(r.label), r}));
  const has = f => rows.some(f);
  const def = [
    has(r => r.comps) && {label: 'Comparable sales', cell: c => c.r.comps ? {html: fmt.pct1(c.r.comps.v) + tag(c.r.comps), cls: c.r.comps.v < 0 ? 'neg' : ''} : null},
    has(r => r.stores) && {label: `${esc(Unit)} at quarter end`, cell: c => c.r.stores ? c.r.stores.n.toLocaleString('en-US') + tag(c.r.stores) : null},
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
    <p class="note">Comps, ${unit} at the quarter end, openings, net new ${unit} and AUV are as the company states them (a fourth quarter's openings stated for the whole year are cut to the quarter, shaded), read from every earnings release, the supplements and decks filed with them, the earnings calls, each 10-Q and 10-K, and the counts it tags in its filings. ${srcKey(kinds)} Net unit growth is worked out here (${unit} at the quarter end ÷ a year earlier − 1), and so is net new where the company doesn't state it (shaded: the change from the quarter before). AUV stays on the basis the company gives; ${ctag} sales per ${unit === 'restaurants' ? 'restaurant' : 'unit'} is Claude's figure on its own row: the last four quarters' revenue ÷ the average of this and last year's ${unit} counts, so it includes online and other revenue.</p></section>`;
}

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
function capSection({m, co, cur, deep}) {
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

// ---------- market size and share ----------
function marketSection({co, deep, type, m, cur}) {
  const it = (co.market?.items || []).filter(x => x.usd || x.units || x.share != null), r = co.research;
  const naic = deep.naic?.rows?.length ? deep.naic.rows : null, fdic = deep.fdic?.matched ? deep.fdic : null;
  const parts = [];
  const mEntry = MARKET[co.sym] || MARKET[co.entry?.t], tam = tamTable(mEntry);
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
  const yearly = id => { const y = commod?.markets?.[id]?.years; return y ? Object.fromEntries(Object.entries(y).map(([k, v]) => [+k, v])) : null; };
  const hs = (entry?.markets || []).map(mk => { const by = mk.driver && mk.driver !== 'none' ? mk.driver : fin ? 'assets' : 'revenue';
      const h = marketHistory(mk, m, {by, series: mk.series ? yearly(mk.series) : null, scaleShare: type !== 'life' && !volume(mk)});
      return h && {...h, scaled: !volume(mk) && type !== 'life', vol0: volume(mk) && !mk.history?.length && (mk.driver === 'none' || (type === 'bank' && !mk.driver) ? 'line' : 'vol'), srcName: mk.series ? commod?.markets?.[mk.series] : null}; })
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

// Year-over-year change in basis points under each margin and ratio row (not under growth rows).
// A quarter compares with the same quarter a year earlier, LTM with the LTM a year earlier.
const LOW_GOOD = /^(sbcPct|efficiency|expenseRatio|combinedRatio|lossRatio|ncoRate|provisionRate|debtToRE|netDebtToEbitda|netDebtLeaseAdjToEbitdar)$/;
const bpRow = (line, f) => (f === 'pct' || f === '%') && !/YoY$|Growth$|growth|^taxKeep$|^fcfToNI$/.test(line);
function bpTr(m, r, line, hm, cols, qs, qOf) {
  const low = hm === 'lowGood' || LOW_GOOD.test(line), heat = hm !== '' || low;
  const all = [...cols.map(c => bpOf(r, c.key, m.prevOf)), ...qs.map(q => bpOf(r, q.key, m.prevOf))].filter(num);
  if (!all.length) return '';
  const st = statsOf(all);
  const cell = (k, extra) => {
    const d = bpOf(r, k, m.prevOf);
    if (!num(d)) return `<td class="gap${extra}">—</td>`;
    const h = heat ? heatOf('growth', low ? -d : d, st) : '';
    return `<td class="calc${h}${extra}">${d > 0 ? '+' : ''}${signed(f0.format(Math.abs(d)), d)}</td>`;
  };
  let tds = '';
  for (const c of cols) { const g = c.isLTM ? 'cur' : c.fy; for (const q of qOf(c)) tds += cell(q.key, ` q y${g}`); tds += cell(c.key, ''); }
  return `<tr class="ratio bp"><th scope="row">YoY change, bp</th>${tds}</tr>`;
}

// Figures held back by the parser (sec.js repairStale): blank cells that say why
const heldOf = (m, line, k) => (m.held || []).find(h => h.line === line && h.key === k && !h.fixed);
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
    return `${r.start !== r.end ? `The ${fl} filed ${dateFmt(r.start)} to ${dateFmt(r.end)}` : `The ${fl} filed ${dateFmt(r.end)}`} restated ${years.length > 1 ? years[0] + '–' + years.at(-1) : years[0]}${yr ? `: revenue for ${yr.end.slice(0, 4)} went from ${fmt.money(yr.from)} to ${fmt.money(yr.to)}` : ''}${Math.abs((yr?.to ?? 0) - (yr?.from ?? 0)) > 0.05 * Math.abs(yr?.from || 1) ? ', most likely a business moved to discontinued operations' : ''}.`;
  });
  const held = (m.held || []).filter(h => !h.fixed), fixed = (m.held || []).filter(h => h.fixed);
  const by = list => Object.entries(list.reduce((o, h) => ((o[h.line] ||= []).push(lab(h.key)), o), {})).map(([l, ks]) => `${LNAME[l] || l} for ${ks.join(', ')}`).join('; ');
  if (!parts.length && !held.length && !fixed.length) return '';
  return `<p class="note"><b>Restatements.</b> ${parts.join(' ')} Figures with a dotted underline are as first reported, before a restatement, and growth isn't shown across the change.${held.length ? ` Left blank (marked !) because the restating filing didn't re-report them, so only old-basis figures exist: ${esc(by(held))}.` : ''}${fixed.length ? ` Rebuilt from the restated lines: ${esc(by(fixed))}.` : ''}</p>`;
}
function table(m, spec, caption, opts = {}) {
  const cols = m.cols, qs = opts.noQ ? [] : m.quarters;
  const lastFy = m.annual[m.annual.length - 1].fy;
  // With estimates, the year in progress shows its reported and estimate quarters under its E column, so LTM gets none
  const qOf = c => c.isLTM ? (m.estAnnual?.length ? [] : qs.filter(q => q.fy > lastFy)) : qs.filter(q => q.fy === c.fy);
  const rows = spec.filter(r => !r[1] || Object.keys(m.lines[r[1]] || {}).some(k => cols.some(c => c.key === k) || qs.some(q => q.key === k)));
  // An "incl. NCI" line adds nothing when it is mostly blank or the same as the line to common
  const twin = {netIncomeTotal: 'netIncome', equityTotal: 'equity', epsTotal: 'eps'};
  const keep = r => { const t = twin[r[1]]; if (!t) return true; const a = m.lines[r[1]] || {}, b = m.lines[t] || {}, tol = r[1] === 'epsTotal' ? 0.005 : 0.5;
    const V = (x, k) => x[k]?.v ?? x[k];
    const all = [...cols.map(c => c.key), ...qs.map(q => q.key)], ks = all.filter(k => num(V(a, k)));
    // shown only where it differs from its twin by more than rounding (half a cent of EPS, 0.5% of an amount)
    return (r[1] === 'epsTotal' || ks.length > cols.length / 2) && ks.some(k => Math.abs(V(a, k) - (V(b, k) ?? NaN)) > (r[1] === 'epsTotal' ? tol : Math.max(tol, 0.005 * Math.abs(V(b, k) ?? 0)))); };
  const cleaned = rows.filter(keep).filter((r, i, rs) => r[1] || (rs[i + 1] && rs[i + 1][1]));
  if (!cleaned.some(r => r[1])) return '<p class="note">No data.</p>';
  let head = '<th scope="col" class="corner">' + (caption || '') + '</th>';
  for (const c of cols) {
    const g = c.isLTM ? 'cur' : c.fy;
    for (const q of qOf(c)) head += `<th scope="col" class="q y${g}${q.est ? ' est' : ''}">${esc(q.label)}</th>`;
    const hasQ = qOf(c).length > 0;
    head += `<th scope="col"${c.est ? ' class="est"' : ''}>${hasQ ? `<button type="button" class="yt" data-g="${g}" aria-expanded="false" title="Show quarters">${esc(c.label)}<span class="pm" aria-hidden="true">+</span></button>` : esc(c.label)}</th>`;
  }
  let body = '';
  for (const [label, line, f, cls, hmIn] of cleaned) {
    if (!line) { body += `<tr class="grp"><th colspan="999">${esc(label.slice(1))}</th></tr>`; continue; }
    const r = m.lines[line] || {};
    const hm = hmIn === undefined ? hmFor(line, f) : hmIn;
    const stA = hm ? statsOf(cols.filter(c => !c.isLTM && !c.est).map(c => r[c.key]?.v)) : null, stQ = hm ? statsOf(qs.filter(q => !q.est).map(q => r[q.key]?.v)) : null;
    const cell = (k, extra, st) => {
      const c = r[k];
      if (!c || !num(c.v)) {
        const h = heldOf(m, line, k);
        if (h) return `<td class="gap held${extra}" title="${esc('Held back: ' + h.why)}">—<sup class="src">!</sup></td>`;
        if (c?.basis) return `<td class="gap${extra}" title="Not comparable: one period is restated, the other as first reported">—</td>`;
        return `<td class="gap${extra}" title="Not reported or n/m">—</td>`;
      }
      const v = f === 'neg' ? -c.v : c.v;
      const s = (FMT[f] || FMT.m)(f === 'neg' ? c.v : v);
      const h = c.e ? '' : heatOf(hm, c.v, st);
      const sign = !h && v < 0 && f !== 'neg' ? ' neg' : '';
      if (c.e) return `<td class="est${sign}${extra}" title="Estimate: ${esc(SRC_NAME[c.s] || SRC_NAME.C)}">${s}<sup class="src">${esc(c.s || 'C')}</sup></td>`;
      const ob = typeof c.b === 'number' && c.b > 0 ? ' ob' : '';
      const vf = vfOf(m.vf, line, k, c.v);
      const sr = srcOf(m.src, line, k, c.v);
      const tip = [ob ? 'As first reported: a later filing restated this line for other periods (see the note under the table)' : '', vf ? 'Checked by hand against the ' + vf : '', sr ? sr.title : ''].filter(Boolean).join('. ');
      const shown = sr ? `<a class="fl" href="${esc(sr.href)}" target="_blank" rel="noopener noreferrer">${s}</a>` : s;
      return `<td class="${c.c ? 'calc' : c.s ? 'calc' : ''}${h}${sign}${ob}${vf ? ' vf' : ''}${extra}"${tip ? ` title="${esc(tip)}"` : ''}>${shown}</td>`;
    };
    let tds = '';
    for (const c of cols) {
      const g = c.isLTM ? 'cur' : c.fy;
      for (const q of qOf(c)) tds += cell(q.key, ` q y${g}`, stQ);
      tds += cell(c.key, '', c.isLTM ? stA : stA);
    }
    body += `<tr class="${cls || ''}"><th scope="row">${esc(label)}</th>${tds}</tr>`;
    if (!opts.noBp && bpRow(line, f)) body += bpTr(m, r, line, hm, cols, qs, qOf);
  }
  return `<div class="tw" tabindex="0" aria-label="${esc(caption || 'table')}, scrolls sideways"><table class="st${store.get('qs', false) ? ' qopen' : ''}"><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table></div>`;
}
// ---------- segments ----------
function segBlock(ctx, block, opt) {
  const {co, m} = ctx, seg = segsOf(ctx.deep), p = co.stm;
  const sm = segModel(p, block, {all: opt.all}); if (!sm) return '';
  const revC = revenueConcept(block, sm.P, m.lines.revenue, seg.revenue);
  const v = segmentView(block, sm.P, {id: opt.id, revenue: revC, profit: seg.profit?.c, isLines: opt.isLines ? {revenue: m.lines.revenue, opIncome: m.lines.opIncome} : null});
  Object.assign(sm.m.lines, v.lines);
  const unit = p.currency || 'USD', parts = [];
  const T = (spec, cap) => { if (!spec.some(r => r[1])) return ''; const h = table(sm.m, spec, cap, {noBp: true}); return /^<p class="note">No data/.test(h) ? '' : h; };
  const only = opt.only ? new Set(opt.only) : null; if (only) for (const k of Object.keys(v.specs)) if (!only.has(k)) v.specs[k] = [];
  const H = (h, t) => { if (t) parts.push(h + t); return !!t; };
  if (v.specs.revenue.length) H(`<h3>Segment revenue${(l => l && !/^(total )?revenues?$/i.test(l) ? ': ' + esc(l) : '')(revC && revC !== seg.revenue ? cleanLabel(block.rows.find(r => r.c === revC)?.label || revC) : '')}</h3>`, T(v.specs.revenue, unit));
  if (v.specs.growth.length) H(`<h3>Growth and mix</h3>`, T(v.specs.growth, '%'));
  if (v.specs.profit.length && H(`<h3>Segment profit as ${esc(shortName(co.name))} measures it: ${esc(seg.profit?.label || 'segment profit')}</h3>`, T(v.specs.profit, unit))) {}
  else if (seg.profitUntagged && (opt.id === 's' || opt.id === 'ms')) parts.push(`<h3>Segment profit</h3><p class="note">${esc(shortName(co.name))} doesn't tag its segment profit measure for each segment in the XBRL data, so it isn't shown here rather than worked out from other lines. The filing's segment note has it in text.</p>`);
  if (v.specs.other.length) H(`<h3>Other figures by segment</h3><p class="note">Significant expenses the chief operating decision maker sees (ASU 2023-07), D&amp;A, capex, assets and other lines the company tags by segment.</p>`, T(v.specs.other, unit));
  if (v.specs.kpi.length) H(`<h3>Segment KPIs</h3>`, T(v.specs.kpi, ''));
  return parts.join('');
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
    const ts = v.tables.map(t => { const h = table(sm.m, t.spec, co.stm.currency || 'USD', {noBp: true}); if (/^<p class="note">No data/.test(h)) return '';
      return `<h3>${esc(title === 'By region' ? t.label + ' by region' : t.kind === 'revenue' ? title : t.label + ' by product or service')}</h3>${t.note ? `<p class="note">${esc(t.note)}</p>` : ''}${h}`; }).join('');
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
    <button type="button" data-qs="1" aria-pressed="${q}">Every quarter${n ? ' (' + n + ')' : ''}</button></div>`;
}

function statements(ctx) {
  const {co, m} = ctx;
  const cur = co.stm.currency; const unit = cur || 'USD';
  return `<section id="pl"><h2>P&amp;L to EPS</h2>${viewsBar(m)}${table(m, PL, unit)}${restatedNote(m)}${curNote(m, ['revenue', 'opIncome', 'netIncome'])}
    <p class="note">Tap a year to open its quarters, or show every year and every quarter the SEC data has (XBRL starts around 2009). Grey italic cells are computed here: ratios, LTM sums, and quarters worked out as year-to-date differences (for example Q4 = full year − 9 months). Shaded cells are a heatmap within each row: green better, red worse; growth rows by sign. Reported as filed: one-offs stay in. Tap a reported figure to open the SEC filing it came from.${m.vf ? ' Figures underlined in green were checked by hand against the filing named when you hover over them; the rest are read from the filings and pass the automatic checks.' : ''}</p></section>
  ${segSection(ctx)}
  <section id="cf"><h2>Cash flow to FCF per share</h2>${viewsBar(m)}${table(m, CF, unit)}
    <p class="formula">FCF = cash from operations − capex (PP&amp;E + capitalized software). FCF per share uses diluted weighted-average shares.</p></section>
  <section id="bs"><h2>Balance sheet and invested capital</h2>${viewsBar(m)}${table(m, BS, unit)}${curNote(m, ['assets', 'liabilities', 'equity'])}
    <p class="formula">Invested capital = debt + total equity − cash − short-term investments (operating leases left out; the lease-adjusted line adds the lease liabilities).<br>Net debt = debt − cash − short-term investments, before operating leases.</p>
    <p class="note">The LTM column is the latest quarter-end balance.</p></section>
  ${debtSection(ctx)}`;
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
function asRepSection({co, m, deep}) {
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
function typeSection({co, m}, s) {
  const unit = co.stm.currency || 'USD';
  const spec = s.rows.map(([line, label, f, o = {}]) => [label, line, f === '%' ? 'pct' : f, o.flow ? '' : 'ratio', o.hm || '']);
  let extra = '';
  if (s.cycle && m.cycle?.op) { const c = m.cycle; extra = `<div class="decomp">Operating margin over ${c.op.n} years: low <b class="dn">${fmt.pct(c.op.min)}</b> · average <b>${fmt.pct(c.op.avg)}</b> · high <b class="up">${fmt.pct(c.op.max)}</b>${num(c.midEbit) ? ` · mid-cycle EBIT on latest revenue <b>${fmt.money(c.midEbit)}</b>` : ''}</div>`; }
  return `<section id="${s.id}"><h2>${esc(s.title)}</h2>${table(m, spec, unit)}${extra}${s.note ? `<p class="note">${esc(s.note)}</p>` : ''}</section>`;
}

function roicSection(m) {
  const R = [['NOPAT (EBIT × 75%)', 'nopat', 'm'], ['Average invested capital', 'avgIC', 'm'], ['ROIC', 'roic', 'pct', 'total', 'level'],
    ['#ROIC broken into its parts', null], ['EBIT margin', 'ebitMargin', 'pct', 'ratio', 'level'], ['× (1 − tax rate)', 'taxKeep', 'pct', 'ratio', ''], ['× asset turnover (revenue ÷ avg assets)', 'assetTurn', 'x', 'ratio', 'level'],
    ['× assets ÷ invested capital', 'capLev', 'x', 'ratio', ''], ['= ROIC (product)', 'roicProduct', 'pct', 'total', 'level'],
    ['#Lease-adjusted (operating leases in capital, lease interest out of costs)', null], ['NOPAT on EBIT + lease interest', 'nopatLeaseAdj', 'm'],
    ['Average invested capital + leases', 'avgICLeaseAdj', 'm'], ['Lease-adjusted ROIC', 'roicLeaseAdj', 'pct', 'total', 'level']];
  const k = m.latestKey, L = n => m.lines[n]?.[k]?.v;
  const dec = [L('ebitMargin'), L('assetTurn'), L('capLev'), L('roicProduct')].every(num)
    ? `<div class="decomp"><span>${m.ltm ? 'LTM' : 'Latest year'}:</span> <b>${fmt.pct(L('ebitMargin'))}</b> EBIT margin × <b>75%</b> × <b>${f2.format(L('assetTurn'))}x</b> turnover × <b>${f2.format(L('capLev'))}x</b> assets ÷ IC = <b class="${L('roicProduct') >= 0 ? 'up' : 'dn'}">${fmt.pct(L('roicProduct'))}</b> ROIC</div>` : '';
  const cards = m.incr.map(w => `<div class="inc"><div class="il">${esc(w.label)}</div><div class="iv${num(w.v) && w.v < 0 ? ' neg' : ''}">${num(w.v) ? fmt.pct(w.v) : 'n/m'}</div><div class="is">ΔNOPAT ${fmt.m(w.dN)} · Δcapital ${fmt.m(w.dC)}</div></div>`).join('');
  return `<section id="roic"><h2>ROIC and incremental ROIC</h2>${dec}${table(m, R, lastCtx?.cur || 'USD', {noQ: true})}
    ${cards ? `<h3>Incremental ROIC</h3><div class="incs">${cards}</div>` : ''}
    <p class="formula">ROIC = NOPAT ÷ average invested capital = EBIT margin × (1 − ${TAX * 100}%) × revenue ÷ average assets × average assets ÷ average invested capital.<br>Incremental ROIC = ΔNOPAT ÷ Δaverage invested capital ("n/m" when capital shrank).</p>
    <p class="note">Uses reported EBIT, not a normalized one, so one-offs, impairments and peak or trough margins flow straight through. Goodwill from acquisitions sits in capital; operating leases don't, since rent sits in EBIT (the lease-adjusted rows put both in). Assets ÷ invested capital above 1 means suppliers, customers and other non-debt liabilities fund part of the asset base.</p></section>`;
}
function roeSection(m) {
  const R = [['Net income to common', 'netIncome', 'm'], ['Average common equity', 'avgEquity', 'm'], ['ROE', 'roe', 'pct', 'total', 'level'],
    ['Average tangible common equity', 'avgTce', 'm'], ['ROTCE', 'rotce', 'pct', 'total', 'level'], ['Book value per share', 'bvps', 'ps'], ['Tangible book per share', 'tbvps', 'ps']];
  const cards = m.incr.map(w => `<div class="inc"><div class="il">${esc(w.label)}</div><div class="iv">${num(w.v) ? fmt.pct(w.v) : 'n/m'}</div><div class="is">ΔNI ${fmt.m(w.dN)} · Δequity ${fmt.m(w.dC)}</div></div>`).join('');
  return `<section id="roe"><h2>ROE, ROTCE and incremental ROE</h2>${table(m, R, lastCtx?.cur || 'USD', {noQ: true})}${cards ? `<h3>Incremental ROE</h3><div class="incs">${cards}</div>` : ''}
    <p class="note">A financial company (bank, insurer, lender or BDC by its SEC industry code), so the page uses returns on equity instead of ROIC and skips the cash-flow DCF. ROTCE takes out preferred stock, goodwill and other intangibles, so acquisitions don't flatter or depress it.</p></section>`;
}

// ---------- banks: FDIC call reports, the Fed's H.8, regulatory capital, loan book ----------
const LOAN_TYPES = [['LNRECONS', 'Construction and land'], ['LNREMULT', 'Multifamily'], ['LNRENRES', 'Other commercial real estate (nonfarm nonresidential)'], ['LNRERES', 'Residential (1–4 family)'],
  ['LNREAG', 'Farmland'], ['LNCI', 'Commercial and industrial'], ['LNCRCD', 'Credit card'], ['LNAUTO', 'Auto'], ['LNCONOTH', 'Other consumer'], ['LNAG', 'Agricultural'], ['LNMUNI', 'Municipal'], ['LS', 'Leases']];
// Deposit and loan betas: how much of each move in fed funds the bank passed through to its deposit costs and loan yields
const rate2 = v => num(v) ? (v * 100).toFixed(2) + '%' : '—';
const beta0 = v => num(v) ? (v < 0 ? '−' : '') + Math.abs(Math.round(v * 100)) + '%' : '—';
const BETA_KIND = {deposit: 'Deposit beta', 'interest-bearing': 'Interest-bearing deposit beta', 'liquid deposit': 'Liquid deposit beta', loan: 'Loan beta', asset: 'Asset beta'};
// ---------- EPS bridge: LTM to NTM by driver, for banks with the company's adjusted reconciliation ----------
const ctxB = (co, mv) => ({co, mv});
const BR_CACHE = new WeakMap();
function bridgeOf({co, mv}) {
  if (!mv || co.type !== 'bank') return null;
  const a = adjustedNow()?.[co.sym];
  if (!a) return null;
  if (!BR_CACHE.has(mv)) BR_CACHE.set(mv, epsBridge(mv, a));
  return BR_CACHE.get(mv);
}
function bridgeSection(ctx) {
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

// Shown when the filings carry interest on deposits or on loans, or management has given a beta on a call
const betaNotes = sym => adjustedNow()?._betaNotes?.[sym] || [];
const betasHas = (m, calls, sym) => ['depIntExp', 'loanIntInc'].some(n => Object.values(m.lines[n] || {}).some(x => num(x?.v))) || betaComments(calls).length > 0 || betaNotes(sym).length > 0;
function betasSection({co, m}, calls) {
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

function bankSection({co, deep}) {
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
function naicSection({co, deep}) {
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
function opsSection({co, m, empRows, deep}) {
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
}

// ---------- management pay ----------
function paySection({co, m, deep}) {
  const p = deep.pay;
  if (!deep.pay && !deep.at) return `<section id="pay"><h2>Management pay</h2><p class="note">Reading the latest proxy statement…</p></section>`;
  if (!p) return `<section id="pay"><h2>Management pay</h2><p class="note">No proxy statement (DEF 14A) in the recent SEC filings.</p></section>`;
  const yrs = p.years.slice(-5);
  const peoVal = (r, tag) => { if (num(r[tag])) return r[tag]; const vs = Object.values(r.peo || {}).map(x => x[tag]).filter(num); return vs.length ? vs.reduce((s, v) => s + v, 0) : null; };
  const row = (l, f, cls = '') => `<tr class="${cls}"><th scope="row">${l}</th>${yrs.map(r => { const v = f(r); const ok = num(v) || (typeof v === 'string' && v); return `<td class="${(num(v) && v < 0) || (typeof v === 'string' && /^[−-]/.test(v)) ? 'neg' : ''}">${ok ? v : '—'}</td>`; }).join('')}</tr>`;
  const $m = v => num(v) ? fmt.money(v) : null;
  const ni = r => { const a = m?.allAnnual.find(x => Math.abs(Date.parse(x.end) - Date.parse(r.end)) < 20 * 86400000); return a ? m.lines.netIncome?.[a.key]?.v : r.NetIncomeLoss; };
  const tbl = yrs.length ? `<div class="tw"><table class="gtab"><thead><tr><th class="corner lft" scope="col"></th>${yrs.map(r => `<th scope="col">${esc(r.end.slice(0, 4))}</th>`).join('')}</tr></thead><tbody>
    ${row('CEO pay, summary table', r => $m(peoVal(r, 'PeoTotalCompAmt')), 'total')}
    ${row('CEO pay actually paid', r => $m(peoVal(r, 'PeoActuallyPaidCompAmt')))}
    ${row('Other executives, average', r => $m(r.NonPeoNeoAvgTotalCompAmt))}
    ${row('Other executives, actually paid', r => $m(r.NonPeoNeoAvgCompActuallyPaidAmt))}
    ${row('CEO pay ÷ net income', r => { const a = peoVal(r, 'PeoTotalCompAmt'), n = ni(r); return num(a) && num(n) && n > 0 ? fmt.pct(a / n) : null; }, 'ratio')}
    ${row('Value of $100 in the stock', r => num(r.TotalShareholderRtnAmt) ? '$' + f0.format(r.TotalShareholderRtnAmt) : null)}
    ${row('Value of $100 in peers', r => num(r.PeerGroupTotalShareholderRtnAmt) ? '$' + f0.format(r.PeerGroupTotalShareholderRtnAmt) : null)}
    ${p.measure ? row(esc(p.measure) + ' (company-chosen measure)', r => num(r.CoSelectedMeasureAmt) ? (Math.abs(r.CoSelectedMeasureAmt) > 1000 ? fmt.money(r.CoSelectedMeasureAmt) : f2.format(r.CoSelectedMeasureAmt)) : null) : ''}
  </tbody></table></div>` : '';
  // Summary compensation: one row per executive, fiscal years left to right
  const sctRows = p.sct ? p.sct.rows.filter(r => r.year >= Math.max(...p.sct.rows.map(x => x.year)) - 2) : [];
  const sctYears = [...new Set(sctRows.map(r => r.year))];
  const execs = [...new Set(sctRows.map(r => r.name))].slice(0, 10);
  const sct = sctRows.length ? `<h3>Summary compensation table, latest years</h3>${periodTable({corner: 'Executive', caption: 'Summary compensation',
    cols: sctYears.map(y => ({key: y, sort: String(y), label: String(y)})),
    rows: execs.map(n => ({label: esc(n), cell: c => { const r = sctRows.find(x => x.name === n && x.year === c.key); return r ? fmt.money(r.total * (p.scaledFromThousands ? 1000 : 1)) : null; }}))})}` : '';
  const ratio = p.payRatio ? `<p class="note"><b>CEO pay ratio:</b> ${f0.format(p.payRatio)} to 1${p.medianPay ? `; median employee ${fmt.money(p.medianPay)}` : ''}.</p>` : '';
  return `<section id="pay"><h2>Management pay</h2>
    <p class="note">From the <a href="${esc(p.url)}" target="_blank" rel="noopener">proxy filed ${dateFmt(p.date)}</a>${p.peoNames?.length ? ', CEO ' + esc(p.peoNames.join(', ')) : ''}. "Actually paid" is the SEC's measure that marks equity awards to market, so it moves with the stock.${p.scaledFromThousands ? ' The company tagged pay in thousands; shown here in dollars.' : ''}</p>
    ${tbl}${ratio}${sct}</section>`;
}

// ---------- events: the last 20 results releases ----------
function eventsSection({co, deep}) {
  const rel = (co.materials || []).filter(x => x.kind === 'Results').slice(0, 20), ir = (co.materials || []).filter(x => x.kind !== 'Results').slice(0, 10);
  if (!rel.length && !ir.length) return `<section id="ev"><h2>Events</h2><p class="note">No earnings releases or investor materials in recent SEC filings.</p></section>`;
  const os = deep.outlooks || {};
  const prevMid = {};
  const sorted = [...rel].sort((a, b) => a.date.localeCompare(b.date));
  const notes = {};
  for (const r of sorted) { const o = os[r.acc]; if (!o) continue; const ch = [];
    for (const it of o.items || []) { const k = it.metric + '|' + (it.period?.label || ''), mid = (it.low + it.high) / 2;
      if (num(prevMid[k]) && prevMid[k]) { const d = mid / prevMid[k] - 1; if (Math.abs(d) > 0.002) ch.push(`<span class="${d > 0 ? 'up' : 'dn'}">${esc(it.label)} ${esc(it.period?.label || '')} ${d > 0 ? 'raised' : 'cut'} ${fmt.pct(Math.abs(d))}</span>`); }
      prevMid[k] = mid; }
    notes[r.acc] = {n: o.items?.length || 0, ch, s: o.sentences?.[0]}; }
  const callNotes = co.research?.events || {};
  const li = rel.map(r => { const n = notes[r.acc], d = r.docs.find(x => /^EX-99/i.test(x.type)) || r.docs[0];
    return `<li><div class="eh"><b>${dateFmt(r.date)}</b>${d ? `<a href="${esc(d.url)}" target="_blank" rel="noopener">Results release</a>` : ''}${r.docs.filter(x => x !== d && x.url).slice(0, 2).map(x => `<a href="${esc(x.url)}" target="_blank" rel="noopener">${esc(x.label)}</a>`).join('')}
      <span class="note">${n ? (n.n ? `${n.n} guided figure${n.n === 1 ? '' : 's'}` : 'no figures in the outlook') : os && deep.at ? 'not readable' : 'reading…'}</span></div>
      ${n?.ch?.length ? `<ul class="eo">${n.ch.map(c => `<li>${c}</li>`).join('')}</ul>` : ''}${n?.s ? `<p class="quote">${esc(n.s.slice(0, 300))}</p>` : ''}${callNotes[r.date] ? `<p class="quote">${esc(callNotes[r.date])}<span class="qs">Your notes</span></p>` : ''}</li>`; }).join('');
  return `<section id="ev"><h2>Events: the last ${rel.length} results</h2><ul class="evl">${li}</ul>
    ${ir.length ? `<h3>Investor days, conferences and other materials</h3><ul class="evl">${ir.map(r => `<li><div class="eh"><b>${dateFmt(r.date)}</b>${r.docs.slice(0, 3).map(x => `<a href="${esc(x.url)}" target="_blank" rel="noopener">${esc(x.label)}</a>`).join('')}</div></li>`).join('')}</ul>` : ''}
    <p class="note">Each results release's outlook is read for guided figures and compared with the one before. Guided figures said on earnings calls are read from the call transcripts saved each day (numbers only; the transcripts aren't shown here) and marked T; investor days and conferences come in through the slides companies file (8-K item 7.01) and your own call notes in the research file.</p></section>`;
}

// ---------- data checks ----------
function checksSection({checks}) {
  if (!checks.length) return '';
  const pass = checks.filter(c => c.status === 'pass').length, flag = checks.filter(c => c.status === 'flag').length;
  return `<section id="chk"><h2>Data checks</h2><div class="ctot"><span class="up">${pass} pass</span><span class="${flag ? 'dn' : ''}">${flag} flag</span><span>${checks.length - pass - flag} not testable</span></div>
    <ul class="checks">${checks.map(c => `<li><span class="vd ${c.status === 'pass' ? 'ok' : c.status === 'flag' ? 'fl' : ''}">${c.status === 'pass' ? 'Pass' : c.status === 'flag' ? 'Flag' : 'n/a'}</span> ${esc(c.label)}${c.tested ? ` <span class="note">(${c.tested} tested${c.rule ? ', ' + esc(c.rule) : ''})</span>` : ''}
      ${c.bad.length ? `<span class="ex">${c.bad.slice(0, 6).map(esc).join('<br>')}${c.bad.length > 6 ? `<br>and ${c.bad.length - 6} more` : ''}</span>` : ''}${c.note && (c.bad.length || c.id === 'split' || c.id === 'fdso' || c.id === 'mine' || c.id === 'asrep') ? `<span class="ex">${esc(c.note)}</span>` : ''}</li>`).join('')}</ul></section>`;
}
function refreshTitle(co) {
  const f = co.fetched || {}, s = co.sources || {};
  const part = (l, k) => f[k] ? `${l}: ${etTime(f[k])}${s[k] ? ' (' + s[k] + ')' : ''}` : null;
  return [part('Statements', 'statements'), part('Filings', 'filings'), part('Price', 'price'), part('10-year yield', 'rf')].filter(Boolean).join('\n');
}

function materialsSection(co) {
  const ms = co.materials || [];
  const site = co.ir ? `<p class="note"><a href="${esc(co.ir)}" target="_blank" rel="noopener">${esc(co.name)} investor relations site →</a></p>` : '';
  if (!ms.length) return `<section id="ir"><h2>Company materials</h2>${site || ''}<p class="note">No earnings releases or investor materials found in recent SEC filings.</p></section>`;
  return `<section id="ir"><h2>Company materials</h2>${site}
    <ul class="fil mat">${ms.map(m => `<li><span class="ff">${esc(m.kind === 'Results' ? 'Results' : 'IR')}</span><span class="fd">${dateFmt(m.date)}</span><span class="docs">${m.docs.map(d => `<a href="${esc(d.url)}" target="_blank" rel="noopener">${esc(d.label)}</a>`).join('')}</span></li>`).join('')}</ul>
    <p class="note">Earnings releases, shareholder letters and presentations the company filed with the SEC (8-K exhibits, items 2.02 and 7.01). Companies post the same documents on their IR sites; decks they only post there, and call webcasts, are on the site linked above.</p></section>`;
}

function filingsSection(co) {
  if (!co.filings.length) return `<section id="fil"><h2>Filings</h2><p class="note">No SEC filings index for this ticker.</p></section>`;
  return `<section id="fil"><h2>Filings</h2><ul class="fil">${co.filings.map(f => `<li><span class="ff">${esc(f.form)}</span><span class="fd">${dateFmt(f.date)}</span><a href="${esc(f.url)}" target="_blank" rel="noopener">${esc(f.desc || f.form)}${f.period ? ' · period ' + esc(f.period) : ''}</a></li>`).join('')}</ul>
    ${co.edgar ? `<p class="note"><a href="${esc(co.edgar)}" target="_blank" rel="noopener">All filings on EDGAR</a></p>` : ''}</section>`;
}

function notesSection(co, ctx = {}) {
  const items = [];
  if (co.stm?.revFromFilings) { const rf = co.stm.revFromFilings; items.push(`Revenue from ${rf.from ? 'the year starting ' + dateFmt(rf.from) : 'the latest filings'} is the total ${esc(co.name || co.sym)} reports on its income statement (${esc(rf.tags.map(t => t.split(':').pop().replace(/([a-z])([A-Z])/g, '$1 $2')).join(', '))}), read from its last ${rf.filings} 10-Q and 10-K filings' own tables, because it stopped using a standard revenue tag that SEC's company facts carry. Earlier years use the standard tag, so the two may be defined differently.`); }
  if (co.stm?.fromProspectus?.length) { const ps = co.stm.fromProspectus; items.push(`${esc(co.name || co.sym)} has not filed a 10-K yet, so its audited years (${esc([...new Set(ps.flatMap(p => p.years))].map(y => 'FY' + String(y).slice(-2)).join(', '))}) and the balance sheets at those year ends are read from the financial statements in its prospectus (${ps.map(p => `<a href="${esc(p.url)}" target="_blank" rel="noopener">${esc(p.form)} filed ${dateFmt(p.filed)}</a>`).join(', ')}). Each line is filed under the tag the company uses for the same line in its 10-Qs; the quarters come from the 10-Qs.`); }
  if (co.stm?.source === 'SEC') items.push('Statements come from the numbers each company tags in its 10-K and 10-Q (SEC XBRL "company facts"). When a filing restates a period, the latest filing wins. Line names are standardized, so a company\'s own subtotals may differ.');
  items.push('EV = market cap + debt − cash − short-term investments. Operating leases are left out of EV because lease cost stays inside EBIT.');
  if (ctx.fd) items.push('Share count is fully diluted, built here from the latest 10-Q or 10-K cover page plus options (treasury stock method), RSUs, PSUs, other share classes and in-the-money convertibles. It drives market cap, EV, per-share values and the DCF.');
  else if (co.stm?.shares?.basis?.includes('diluted')) items.push('No share count on the cover page, so market cap uses the latest diluted weighted-average share count. Companies with several share classes or Up-C structures can be off.');
  if (co.price?.source === 'Yahoo') items.push('Prices come from Yahoo Finance because Stooq and Nasdaq had no data for this ticker.');
  else if (co.price?.source) items.push(`Prices come from ${co.price.source}${co.price.source === 'Nasdaq' ? '\'s public quote data' : ''}.`);
  if (co.sources?.rf === 'Yahoo') items.push('The 10-year Treasury yield comes from Yahoo (^TNX) because Treasury.gov and FRED didn\'t answer.');
  else if (co.sources?.rf) items.push(`The 10-year Treasury yield is from ${co.sources.rf === 'Treasury' ? 'Treasury.gov\'s daily yield curve' : 'FRED (DGS10)'}${co.rfDate ? ', ' + dateFmt(co.rfDate) : ''}.`);
  if (co.problems.length) items.push('Didn\'t load: ' + co.problems.map(esc).join(' · '));
  return `<section id="notes"><h2>Notes</h2><ul class="facts">${items.map(i => `<li>${i}</li>`).join('')}</ul>
    <p class="foot">Analysis, not investment advice. Prices from ${esc(co.price?.source || 'Stooq')} can be delayed.</p></section>`;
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

// ---------- DCF ----------
function dcfUI(co, m, val, cur, dc) {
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
    const up = v => num(price) && num(v) ? ` (${fmt.pct(v / price - 1)})` : '';
    const histM = m.allAnnual.map(a => m.lines.roic?.[a.key]?.v).filter(num);
    const avgRoic = histM.length ? histM.reduce((s, x) => s + x, 0) / histM.length : null;
    const y10 = res.yrs[9];
    box.innerHTML = `
    <div class="seg" role="group" aria-label="Case"><span class="cl">Case</span>${'bur'.split('').map(k => `<button type="button" data-k="${k}" aria-pressed="${k === which}">${NAMES[k]}</button>`).join('')}</div>
    <div class="tiles">${'bur'.split('').map(k => `<div class="tile"><div class="tl">${NAMES[k]} value / share</div><div class="tv calc">${num(r[k].perShare) ? fmt.price(r[k].perShare, cur) : 'n/m'}</div><div class="ts">${up(r[k].perShare).replace(/[()]/g, '')}${num(price) ? ' vs price' : ''}</div></div>`).join('')}
      <div class="tile"><div class="tl">Price implies</div><div class="tv calc">${num(ig) ? fmt.pct(ig) : 'n/m'}</div><div class="ts">yr 1–5 growth at Base margins</div></div></div>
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

// Service worker for offline use and the installed app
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
function edgeFade(row) {
  const f = () => { row.classList.toggle('ml', row.scrollLeft > 4); row.classList.toggle('mr', row.scrollLeft + row.clientWidth < row.scrollWidth - 4); };
  row.addEventListener('scroll', f, {passive: true}); addEventListener('resize', f, {passive: true}); f();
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

// ---------- market size and share table (market.json) ----------
const shareFmt = v => v < 0.01 ? (v * 100).toFixed(2) + '%' : fmt.pct(v);   // small shares need the extra digit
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

// ---------- commodity prices against revenue and operating profit, by quarter ----------
function commoditySection({co, m, cur}) {
  const v = commodityView(co.sym, m, commod); if (!v) return '';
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
function chartsSection({m, co, type, cur}) {
  if (!m) return '';
  const set = CHARTS[type] || (co.financial ? CHARTS.financial : CHARTS.standard);
  const figs = set.map(s => comboSvg(m, s, cur)).filter(Boolean);
  return figs.length ? `<section id="trend"><h2>Charts</h2><div class="combos">${figs.join('')}</div>
    <p class="note">Bars are amounts, lines are ratios on the right-hand % axis. Same years as the tables below (the last column is the latest twelve months); the key shows the latest value.</p></section>` : '';
}
