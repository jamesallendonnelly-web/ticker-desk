// Guidance history: every guided figure, by metric and period, across the earnings releases read, with
// how it moved from the guide before it and the actual once the period is reported. Pure functions.

import {guideCheck, jumpOutliers, rng} from './quality.js';

const num = v => typeof v === 'number' && isFinite(v);

// Guided metric -> the model line its actual is read from. Adjusted (non-GAAP) figures aren't in the
// tagged statements, so they get no actual here.
const ACTUAL = {revenue: 'revenue', opIncome: 'opIncome', eps: 'eps', netIncome: 'netIncome', ebitda: 'ebitda', fcf: 'fcf', capex: 'capex',
  revenueGrowth: 'revenueYoY', opIncomeMargin: 'opMargin', ebitdaMargin: 'ebitdaMargin', netIncomeMargin: 'netMargin', fcfMargin: 'fcfMargin'};
const SUMMABLE = new Set(['revenue', 'opIncome', 'netIncome', 'eps', 'ebitda', 'fcf', 'capex']);

// The reported value for a guided metric and period, from the model (and comps from the retail KPIs).
export function actualFor(metric, per, m, compsOf) {
  if (!per || !per.year) return null;
  if (metric === 'comps') return compsOf ? compsOf(per) : null;
  const line = ACTUAL[metric]; if (!line || !m?.lines?.[line]) return null;
  const r = m.lines[line];
  const key = per.kind === 'FY' ? 'FY' + per.year : per.kind === 'Q' ? `Q${per.q}-${per.year}` : null;
  if (!key) return null;
  if (num(r[key]?.v)) return r[key].v;
  // An older fiscal year the model doesn't show: the sum of its four quarters
  if (per.kind === 'FY' && SUMMABLE.has(line)) {
    const qs = (m.quarters || []).filter(q => q.fy === per.year).map(q => r[q.key]?.v);
    if (qs.length === 4 && qs.every(num)) return qs.reduce((a, b) => a + b, 0);
  }
  return null;
}

// [{metric, label, unit, period, rows:[{date, acc, url, low, high, mid, word, chg}], actual, vsLast}],
// newest period first. chg is the % change of the midpoint ($ figures) or its change in points (% figures).
// issues: an array that collects the figures held back by the data checks (quality.js); never shown.
export function guidanceHistory(outlooks, m, {compsOf, issues = []} = {}) {
  const rel = Object.entries(outlooks || {}).map(([acc, o]) => ({acc, ...o})).filter(o => o.items?.length && o.date)
    .sort((a, b) => a.date.localeCompare(b.date));
  const groups = new Map();
  for (const r of rel) for (const it of r.items) {
    // A quarter's figure equal to the year's figure for the same measure in the same release: the year's, misread
    if (it.period?.kind === 'Q' && r.items.some(x => x !== it && x.metric === it.metric && x.period?.kind === 'FY' && x.low === it.low && x.high === it.high)) {
      issues.push(`${r.date} ${it.label} ${it.period.label || ''} held back: same figures as the year's guide`); continue; }
    if (!num(it.low) || !num(it.high)) continue;
    // A per-share figure in the thousands is a misread (a share count or dollar amount picked up as EPS)
    if (/eps|Eps/.test(it.metric) && Math.max(Math.abs(it.low), Math.abs(it.high)) > 1000) continue;
    const why = guideCheck(it, r.date, m, {actual: actualFor(it.metric, it.period, m, compsOf)});
    if (why) { issues.push(`${r.date} ${it.label} ${it.period?.label || ''} ${rng(it)} held back: ${why}`); continue; }
    const per = it.period || {kind: '?', label: 'Period not stated'};
    const ry = r.date.slice(0, 4);
    const key = [it.metric, per.kind, per.q || '', per.year || 'r' + ry].join('|');
    const label = per.year ? (per.kind === 'Q' ? `Q${per.q} FY${per.year}` : 'FY' + per.year)
      : `${per.kind === '?' ? 'Period not stated' : per.label} (${ry} releases)`;
    if (!groups.has(key)) groups.set(key, {metric: it.metric, label: it.label, unit: it.unit, period: {...per, label}, rows: []});
    const g = groups.get(key);
    // The same figure twice in one release (a table and a sentence) is one row
    if (g.rows.some(x => x.acc === r.acc || x.date === r.date)) continue;
    g.rows.push({date: r.date, acc: r.acc, url: it.src ? it.src.url || null : r.url, relUrl: r.url, kind: it.src?.kind || 'Release', low: it.low, high: it.high, held: !!it.held});
  }
  for (const r of rel) for (const c of r.conflicts || []) issues.push(`${r.date} ${c}`);
  const out = [];
  for (const g of groups.values()) {
    const odd = jumpOutliers(g.rows);
    for (const i of odd) issues.push(`${g.rows[i].date} ${g.label} ${g.period.label} ${rng({...g.rows[i], unit: g.unit})} held back: 4× away from its other guides`);
    if (odd.length) g.rows = g.rows.filter((_, i) => !odd.includes(i));
    if (!g.rows.length) continue;
    g.rows.forEach((x, i) => {
      x.mid = (x.low + x.high) / 2;
      const p = g.rows[i - 1];
      if (!p) { x.word = 'First'; x.chg = null; return; }
      const same = g.unit === '%' ? Math.abs(x.mid - p.mid) <= 0.0005 : Math.abs(x.mid - p.mid) <= 0.002 * Math.max(Math.abs(p.mid), 1e-9);
      x.chg = g.unit === '%' ? x.mid - p.mid : p.mid ? x.mid / Math.abs(p.mid) - Math.sign(p.mid) : null;
      if (!same) x.word = x.mid > p.mid ? 'Raised' : 'Cut';
      else if (x.low > p.low && x.high < p.high) x.word = 'Narrowed';
      else if (x.low < p.low && x.high > p.high) x.word = 'Widened';
      else x.word = x.held ? 'Reaffirmed' : 'Held';
      if (same) x.chg = null;
    });
    g.actual = actualFor(g.metric, g.period, m, compsOf);
    const last = g.rows[g.rows.length - 1];
    g.vsLast = num(g.actual) && last ? (g.unit === '%' ? g.actual - last.mid : last.mid ? g.actual / Math.abs(last.mid) - Math.sign(last.mid) : null) : null;
    g.lastDate = last.date;
    out.push(g);
  }
  // Newest period first: by year, full year before its quarters, later quarters first
  const rank = g => (g.period.year || +g.lastDate.slice(0, 4)) * 10 + (g.period.kind === 'FY' ? 5 : g.period.kind === 'Q' ? g.period.q : 0);
  const ORDER = ['revenue', 'revenueGrowth', 'comps', 'openings', 'adjEbitda', 'ebitda', 'adjEbitdaMargin', 'ebitdaMargin', 'adjOpIncome', 'opIncome', 'adjOpIncomeMargin', 'opIncomeMargin', 'netIncome', 'adjEps', 'eps', 'ffoEps', 'affoEps', 'fcf', 'capex'];
  const ord = k => { const i = ORDER.indexOf(k); return i < 0 ? 99 : i; };
  return out.sort((a, b) => rank(b) - rank(a) || ord(a.metric) - ord(b.metric));
}

// Guidance laid out left to right: one row per guided figure (metric and period), one column per release
// that gave guidance, oldest to newest. Each cell is that release's range for the figure.
// gs: guidanceHistory(); returns {cols: [{key, sort, date, url}], rows: [{g, byDate: {date: row}}]}.
const ORDER = ['revenue', 'revenueGrowth', 'comps', 'openings', 'adjEbitda', 'ebitda', 'adjEbitdaMargin', 'ebitdaMargin', 'adjOpIncome', 'opIncome', 'adjOpIncomeMargin', 'opIncomeMargin', 'netIncome', 'adjEps', 'eps', 'ffoEps', 'affoEps', 'fcf', 'capex'];
export function guideMatrix(gs) {
  const cols = new Map();
  for (const g of gs) for (const x of g.rows) if (!cols.has(x.date)) cols.set(x.date, {key: x.date, sort: x.date, date: x.date, url: x.relUrl || x.url});
  const rank = g => (g.period.year || +g.lastDate.slice(0, 4)) * 10 + (g.period.kind === 'FY' ? 5 : g.period.kind === 'Q' ? g.period.q : 0);
  const ord = k => { const i = ORDER.indexOf(k); return i < 0 ? 99 : i; };
  const rows = [...gs].sort((a, b) => ord(a.metric) - ord(b.metric) || String(a.label).localeCompare(String(b.label)) || rank(b) - rank(a))
    .map(g => ({g, byDate: Object.fromEntries(g.rows.map(x => [x.date, x]))}));
  return {cols: [...cols.values()].sort((a, b) => a.sort.localeCompare(b.sort)), rows};
}

// Transcripts from your Drive research (private; shown only when your research is): each one's guided
// figures and KPIs join the results release for the same quarter, filling only what the filings leave out.
// Calls read at build time (public/data/calls.json) come in the same shape, with an id and no link when the
// transcript isn't the company's own file. issues: where a call's figure differs from the release's (release kept).
export function withTranscripts(outlooks, transcripts, {issues} = {}) {
  if (!transcripts?.length) return outlooks || {};
  const out = {...(outlooks || {})};
  const results = Object.entries(out).filter(([, o]) => o.kind !== 'IM');
  const key = it => [it.metric, it.period?.kind, it.period?.q || '', it.period?.year || ''].join('|');
  for (const t of transcripts) {
    const ref = t?.url || t?.id; if (!ref) continue;
    const src = {kind: 'Transcript', url: t.url || null};
    // The release for the quarter the transcript names, else the latest release on or before it
    let hit = t.q && t.fy ? results.find(([, o]) => o.kpi?.q === t.q && o.kpi?.fy === t.fy) : null;
    if (!hit && t.date) hit = results.filter(([, o]) => o.date <= t.date && o.date >= new Date(Date.parse(t.date) - 45 * 864e5).toISOString().slice(0, 10)).sort((a, b) => b[1].date.localeCompare(a[1].date))[0];
    const items = (t.items || []).map(it => ({...it, src}));
    const kpi = t.kpi ? {...t.kpi, q: t.kpi.q || t.q, fy: t.kpi.fy || t.fy} : null;
    if (hit) {
      const [acc, o] = hit, have = new Set((o.items || []).map(key));
      if (issues) for (const it of items) { const r = (o.items || []).find(x => key(x) === key(it)); if (!r) continue;
        const a = (it.low + it.high) / 2, b = (r.low + r.high) / 2;
        if (it.unit === '%' ? Math.abs(a - b) > 0.005 : Math.abs(a / b - 1) > 0.05) issues.push(`${it.label} ${it.period?.label}: ${t.title || 'call'} says ${rng(it)}, the release says ${rng({...r, unit: r.unit})} (release kept)`); }
      out[acc] = {...o, items: [...(o.items || []), ...items.filter(it => !have.has(key(it)))],
        docs: [...(o.docs || [{kind: 'Release', url: o.url, kpi: o.kpi}]), {kind: 'Transcript', url: t.url || null, kpi: kpi && {...kpi, end: kpi.end || o.kpi?.end, q: kpi.q || o.kpi?.q, fy: kpi.fy || o.kpi?.fy}}]};
    } else if (t.date) out['t:' + ref] = {date: t.date, kind: 'Results', url: t.url || null, items, sentences: [], kpi, docs: [{kind: 'Transcript', url: t.url || null, kpi}]};
  }
  return out;
}

// A guided figure checked by reading the release (spotcheck.json, docs/spotcheck.md): the same release, figure and
// period, and the same range within 0.5%. Only a match counts, so a figure read differently later shows as unchecked.
// A retail KPI cell (comps, store count) checked against its source: same quarter, field, source date and value
export function spotKpi(spot, label, field, x) {
  if (!x) return null;
  const v = field === 'stores' ? x.n : x.v, tol = field === 'stores' ? 0.5 : 0.0005;
  return (spot?.kpis || []).find(k => k.label === label && k.field === field && k.date === x.src?.date && Math.abs(k.v - v) <= tol) || null;
}
export function spotOf(spot, date, it) {
  const near = (a, b) => Math.abs(a - b) <= 0.005 * Math.max(Math.abs(a), Math.abs(b)) + 1e-9;
  return (spot?.guidance || []).find(g => g.date === date && g.metric === it.metric && g.period === it.period?.label && near(g.low, it.low) && near(g.high, it.high)) || null;
}
