// Helpers the company page's tabs share: escaping, local storage, number formats for the tables, the heatmap and the statement table.
import {bpOf} from './model.js';
import {vfOf, srcOf} from './checks.js';
import {segmentView, segModel, shortName, revenueConcept, cleanLabel} from './segments.js';
import {signed, f0, f1, short, fmt} from './fmt.js';
import {segsOf} from './compute.js';
import {SRC as SRC_NAME} from './forecast.js';
import {retailKpisApply} from './retail.js';

export const $ = (s, el = document) => el.querySelector(s);
export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
export const num = v => typeof v === 'number' && isFinite(v);
export const store = {
  get(k, d) { try { const v = localStorage.getItem('td:' + k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem('td:' + k, JSON.stringify(v)); } catch { /* private mode */ } },
};
export const etTime = ms => new Date(ms).toLocaleString('en-US', {month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: 'America/New_York'}) + ' ET';
export function ago(ms) {
  if (!ms) return '';
  const m = Math.round((Date.now() - ms) / 60000);
  if (m < 1) return 'just now'; if (m < 60) return m + ' min ago';
  const h = Math.round(m / 60); if (h < 24) return h + ' h ago';
  const d = Math.round(h / 24); return d + (d === 1 ? ' day ago' : ' days ago');
}

// ---------- formatting for type sections ----------
export const FMT = {
  m: v => fmt.m(v), neg: v => fmt.m(-v), pct: v => fmt.pct1(v), '%': v => fmt.pct1(v), ps: v => fmt.ps(v), '$': v => fmt.ps(v), sh: v => fmt.sh(v), x: v => signed(f1.format(Math.abs(v)) + 'x', v),
  vol: v => short(Math.abs(v)), n1: v => f1.format(v), int: v => f0.format(v), k: v => signed('$' + short(Math.abs(v)), v),
};
// Heatmap: growth and sign rows by sign and size; level rows by where the value sits in its row.
export function heatOf(hm, v, st) {
  if (!hm || !num(v) || !st) return '';
  const lv = a => a > 0.66 ? 3 : a > 0.33 ? 2 : 1;
  if (hm === 'growth' || hm === 'sign') { if (!st.abs) return ''; const a = Math.min(1, Math.abs(v) / st.abs); return v > 0 ? ' hp' + lv(a) : v < 0 ? ' hn' + lv(a) : ''; }
  if (!(st.max > st.min)) return '';
  let t = (v - st.min) / (st.max - st.min) * 2 - 1; if (hm === 'lowGood') t = -t;
  if (Math.abs(t) < 0.2) return '';
  return t > 0 ? ' hp' + lv(Math.abs(t)) : ' hn' + lv(Math.abs(t));
}
export const statsOf = vs => { const a = vs.filter(num); if (a.length < 2) return null; return {min: Math.min(...a), max: Math.max(...a), abs: Math.max(...a.map(Math.abs))}; };
// Default heatmap hint for a statement row
const hmFor = (line, f) => /YoY$/.test(line) ? 'growth' : /Margin$|^roic$|^roe$|fcfToNI|^rotce$/.test(line) ? 'level' : f === 'pct' && /taxRate|sbcPct/.test(line) ? '' : '';

// ---------- snapshot ----------
// EV/sales only where no earnings multiple works: losses on EPS, EBIT and EBITDA and no positive free cash flow
export const salesOnly = (v, ntm) => !(num(v.pe) || num(v.evEbit) || num(v.evEbitda) || (num(v.fcfYield) && v.fcfYield > 0)
  || ntm?.eps?.v > 0 || ntm?.ebit?.v > 0 || ntm?.ebitda?.v > 0);

// Every chart's hover values: an element's <title> becomes a quick tooltip (and its accessible name), so the
// numbers show on hover with a mouse and on tap with a finger
export function tipify(root) {
  if (!root) return;
  for (const t of root.querySelectorAll('svg title')) { const p = t.parentElement; if (!p || p.tagName.toLowerCase() === 'svg') continue;
    p.setAttribute('data-tip', t.textContent); p.setAttribute('aria-label', t.textContent); t.remove(); }
}
export function niceStep(x) { const p = Math.pow(10, Math.floor(Math.log10(x || 1))); const n = x / p; return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10) * p; }

// ---------- retail and restaurant KPIs ----------
// A company typed 'standard' shows them only when its own reports give them quarter after quarter: comparable sales
// twice, or a store count read from its releases or filings four times. A tag alone isn't enough (Turning Point
// Brands tags the 220,000 shops that sell its products as NumberOfStores), nor are two old mentions (Amazon Fresh).
export const showKpis = ({type, kpis, co}) => retailKpisApply(type, co) && (type === 'retail' || type === 'restaurant'
  || (kpis || []).filter(r => r.comps).length >= 2 || (kpis || []).filter(r => r.stores && r.stores.src?.kind !== 'Tag').length >= 4);

// Year-over-year change in basis points under each margin and ratio row (not under growth rows).
// A quarter compares with the same quarter a year earlier, LTM with the LTM a year earlier.
const LOW_GOOD = /^(sbcPct|efficiency|expenseRatio|combinedRatio|lossRatio|ncoRate|provisionRate|debtToRE|netDebtToEbitda|netDebtLeaseAdjToEbitdar)$/;
const bpRow = (line, f) => (f === 'pct' || f === '%') && !/YoY$|Growth$|growth|^taxKeep$|^fcfTo(NI|Ebitda)(3y)?$|^sh(Net|Issued|Bought)Pct$|^sbcToFcf$/.test(line);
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
// Every filed version (docs/plan.md): sec.js keeps each restatement of a line (stm.restated: from, to, the
// restating filing). As first reported = the value before the earliest restatement of that period. Amount lines
// only; margins and growth stay on today's basis.
export function firstReported(m, line, k) {
  const map = m._fr ||= (() => {
    const o = {}, per = [...(m.allAnnual || m.annual || []), ...(m.quarters || [])];
    const days = (a, b) => (Date.parse(b) - Date.parse(a)) / 864e5;
    for (const r of m.restated || []) for (const c of r.changes) {
      const d = days(c.start, c.end), p = per.find(x => Math.abs(days(x.end, c.end)) <= 10 && (d > 350 ? !x.q : d > 75 && d < 105 && x.q));
      if (!p || typeof c.from !== 'number') continue;
      const e = (o[r.line] ||= {})[p.key];
      if (!e) o[r.line][p.key] = {v: c.from, to: c.to, filed: c.filed, n: 1};
      else { e.n++; if ((c.filed || '') < (e.filed || '')) Object.assign(e, {v: c.from, to: c.to, filed: c.filed}); }
    }
    return o;
  })();
  return map[line]?.[k] || null;
}
export function table(m, spec, caption, opts = {}) {
  const cols = m.cols, qs = opts.noQ ? [] : m.quarters, asFiled = !!store.get('asfr', false);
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
      const c0 = r[k], fr = asFiled && c0 && !c0.e && num(c0.v) ? firstReported(m, line, k) : null;
      const c = fr ? {...c0, v: fr.v} : c0;
      if (fr) { const s = (FMT[f] || FMT.m)(fr.v);
        return `<td class="fr${fr.v < 0 && f !== 'neg' ? ' neg' : ''}${extra}" title="${esc(`As first reported. The filing of ${fr.filed} restated it to ${(FMT[f] || FMT.m)(fr.to)}${fr.n > 1 ? `, and ${fr.n - 1} later filing${fr.n > 2 ? 's' : ''} again` : ''}; today's figure is ${(FMT[f] || FMT.m)(c0.v)}.`)}">${s}</td>`; }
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
// A <details> that stays open or shut across redraws and visits: keepOpen('key') gives its attributes
export const keepOpen = k => ` data-keep="${esc(k)}"${store.get('open:' + k, false) ? ' open' : ''}`;
if (typeof document !== 'undefined' && document.addEventListener) document.addEventListener('toggle', e => {
  const d = e.target; if (d?.dataset?.keep) store.set('open:' + d.dataset.keep, d.open);
}, true);

// ---------- segments ----------
export function segBlock(ctx, block, opt) {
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
  // the long tail (expenses the CODM sees, D&A, capex, assets): behind a summary, so the tab stays short
  const oth = T(v.specs.other, unit);
  if (oth) parts.push(`<details class="more"${keepOpen('segoth')}><summary>Other figures by segment (${v.specs.other.filter(r => r[1] && !String(r[0]).startsWith('#')).length} lines: significant expenses, D&amp;A, capex, assets)</summary><p class="note">Significant expenses the chief operating decision maker sees (ASU 2023-07), D&amp;A, capex, assets and other lines the company tags by segment.</p>${oth}</details>`);
  if (v.specs.kpi.length) H(`<h3>Segment KPIs</h3>`, T(v.specs.kpi, ''));
  return parts.join('');
}

// ---------- market size and share table (market.json) ----------
export const shareFmt = v => v < 0.01 ? (v * 100).toFixed(2) + '%' : fmt.pct(v);
