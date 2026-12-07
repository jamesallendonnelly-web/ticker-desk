// Back-end data checks. Nothing here is shown on the page: a figure that fails a check is held back (left
// out, or the next source used instead), and every failure is logged so the daily check can file it on
// GitHub, which emails you. Pure functions.
//
// What is checked:
//  - guidance: low ≤ high; % figures between −100% and +100%; dollar figures carry a scale (≥ $1M) and sit
//    within reach of the company's revenue; per-share figures under $1,000; openings under 5,000; nothing
//    "guided" after its period ended (that is a result read as guidance); a guide 4× away from every other
//    guide for the same figure (a misread); the same figure stated two ways in the release and a deck or
//    supplement (the release wins).
//  - retail KPIs: comps within ±50%; the store count against the count the company tags in its filings;
//    quarter-to-quarter jumps in the count; stated AUV against revenue per unit; figures held back by the
//    neighbour check.
//  - statements: the tie-outs in checks.js (balance sheet balances, cash flow reconciles to cash, quarters
//    sum to the year, EPS × shares = net income, …) plus revenue jumps and margins out of range.

const num = v => typeof v === 'number' && isFinite(v);
const DAY = 864e5;
const MONEY = new Set(['revenue', 'adjEbitda', 'ebitda', 'adjOpIncome', 'opIncome', 'netIncome', 'fcf', 'capex']);
const PERSHARE = /eps/i;

// The model's end date for a guided period ({kind: 'FY'|'Q', year, q}), on the same keys actualFor uses
export function periodEnd(per, m) {
  if (!per?.year || !m) return null;
  if (per.kind === 'FY') return ((m.allAnnual || m.annual || []).find(a => a.key === 'FY' + per.year) || {}).end || null;
  if (per.kind === 'Q') return ((m.quarters || []).find(q => q.key === `Q${per.q}-${per.year}` || (q.q === per.q && q.fy === per.year)) || {}).end || null;
  return null;
}

// Revenue scale for a guided period: the fiscal year it names (or, when the model doesn't have it, the
// fiscal year nearest the date the guide was issued); a quarter: a quarter of that
function revScale(m, per, date) {
  const ann = (m?.allAnnual || m?.annual || []).filter(a => num(m.lines?.revenue?.[a.key]?.v) && m.lines.revenue[a.key].v > 0);
  if (!ann.length) return null;
  const own = per?.year ? ann.find(a => a.key === 'FY' + per.year) : null;
  const t = Date.parse(date || '') || Date.now();
  const a = own || [...ann].sort((x, y) => Math.abs(Date.parse(x.end) - t) - Math.abs(Date.parse(y.end) - t))[0];
  const v = m.lines.revenue[a.key].v;
  return per?.kind === 'Q' ? v / 4 : v;
}

// One guided figure: why it fails, or null when it passes. date: when it was issued.
export function guideCheck(it, date, m, {actual} = {}) {
  const {low, high, unit, metric} = it, per = it.period || {};
  if (!num(low) || !num(high)) return 'not a number';
  if (low > high) return 'low above high';
  // A figure whose period can't be told (not stated, or a quarter with no year) can't be placed or checked
  if (!per.kind || per.kind === '?' || !per.year) return 'period not stated';
  const big = Math.max(Math.abs(low), Math.abs(high));
  if (unit === '%' && big > 1) return 'percent beyond ±100%';
  if (unit === '#' && big > 5000) return 'count too large';
  if (unit === '$' && PERSHARE.test(metric) && big > 1000) return 'per-share figure too large';
  if (unit === '$' && MONEY.has(metric)) {
    if (big < 1e6) return 'dollar figure without a scale';
    const ref = revScale(m, per, date);
    if (ref) {
      if (metric === 'revenue' && (high < 0.3 * ref || low > 3 * ref)) return `revenue far from the company's scale (${fm(ref)})`;
      if (metric !== 'revenue' && big > 2 * ref) return `larger than twice revenue (${fm(ref)})`;
    }
  }
  const end = periodEnd(per, m);
  if (end && date && Date.parse(date) > Date.parse(end) + 10 * DAY) return 'issued after the period ended';
  // Against the reported result: a revenue guide off by half or double, or growth or comps off by 25 points,
  // is a different figure misread (real guidance is never that far off)
  if (num(actual)) {
    if (metric === 'revenue' && actual > 0 && ((low + high) / 2 / actual > 2 || (low + high) / 2 / actual < 0.5)) return 'revenue guide far from the reported revenue';
    if ((metric === 'revenueGrowth' || metric === 'comps') && Math.abs((low + high) / 2 - actual) > 0.25) return 'growth guide 25 points from the reported growth';
  }
  return null;
}

// Within one guided figure's history: a guide 4× away from the median of the others is a misread
export function jumpOutliers(rows) {
  if (rows.length < 3) return [];
  const out = [];
  rows.forEach((x, i) => {
    const others = rows.filter((_, j) => j !== i).map(y => (y.low + y.high) / 2).sort((a, b) => a - b);
    const med = others[Math.floor(others.length / 2)], mid = (x.low + x.high) / 2;
    if (!med || !mid || Math.sign(med) !== Math.sign(mid)) return;
    const r = Math.abs(mid / med);
    if (r > 4 || r < 0.25) out.push(i);
  });
  return out;
}

// Retail KPI rows (retailSeries output, newest first): applies the hold-backs and returns the issues
export function kpiChecks(rows) {
  const issues = [];
  for (const r of rows) {
    if (r.comps && Math.abs(r.comps.v) > 0.5) { issues.push(`${r.label} comps ${(r.comps.v * 100).toFixed(1)}% held back: beyond ±50%`); r.comps = null; }
    if (r.compsAlt && r.comps && Math.abs(r.compsAlt.v - r.comps.v) > 0.003) issues.push(`${r.label} comps: ${r.comps.src?.kind} says ${(r.comps.v * 100).toFixed(1)}%, ${r.compsAlt.src?.kind} says ${(r.compsAlt.v * 100).toFixed(1)}% (first kept)`);
    if (r.storesDropped) issues.push(`${r.label} store count held back: ${r.storesDropped.map(c => c.n + ' (' + c.src.kind + ')').join(', ')} out of line with the quarters around it`);
    if (r.storesTag && r.stores && r.stores.src?.kind !== 'Tag' && Math.abs(r.stores.n / r.storesTag - 1) > 0.03) issues.push(`${r.label} store count ${r.stores.n} (${r.stores.src.kind}) vs ${r.storesTag} tagged in the filing`);
    if (r.netNewOff) issues.push(`${r.label} net new ${r.netNewOff.n} (${r.netNewOff.src?.kind}) not borne out by the counts; the change in the count (${r.netNew.n}) shown`);
    if (r.openedOff) issues.push(`${r.label} openings ${r.openedOff.n} (${r.openedOff.src?.kind}) held back: fewer than the ${r.netNew.n} the count grew by`);
    if (r.openedYear) issues.push(`${r.label} openings ${r.openedYear.n} (${r.openedYear.src?.kind}) are the year's; ${r.opened ? `the quarter's ${r.opened.n} worked out from the first three quarters` : 'held back: earlier quarters not stated'}`);
    for (const d of r.dropped || []) issues.push(`${r.label} ${d.what === 'awv' ? 'weekly sales' : 'AUV'} ${fm(d.v)} held back: far from revenue per unit`);
  }
  const asc = [...rows].reverse();
  for (let i = 1; i < asc.length; i++) {
    const a = asc[i - 1].stores?.n, b = asc[i].stores?.n;
    const gap = asc[i].end && asc[i - 1].end ? (Date.parse(asc[i].end) - Date.parse(asc[i - 1].end)) / DAY : 999;
    if (num(a) && num(b) && gap < 120 && Math.abs(Math.log(b / a)) > 0.25) issues.push(`${asc[i].label} store count jumps from ${a} to ${b} in a quarter`);
  }
  return issues;
}

// Statements: the tie-out checks that failed, plus revenue jumps and margins out of range
export function modelIssues(m, checks = []) {
  const issues = checks.filter(c => c.status === 'flag').map(c => `${c.label}: ${c.bad.slice(0, 3).join('; ')}${c.bad.length > 3 ? ` (+${c.bad.length - 3} more)` : ''}`);
  const ann = m?.allAnnual || m?.annual || [];
  for (let i = 1; i < ann.length; i++) {
    const a = m.lines?.revenue?.[ann[i - 1].key]?.v, b = m.lines?.revenue?.[ann[i].key]?.v;
    if (num(a) && num(b) && a > 0 && b > 0 && (b / a > 5 || b / a < 0.2)) issues.push(`Revenue ${ann[i - 1].label} to ${ann[i].label}: ${fm(a)} to ${fm(b)}`);
  }
  for (const p of [...ann, ...(m?.quarters || [])]) {
    const om = m.lines?.opMargin?.[p.key]?.v;
    if (num(om) && (om > 1 || om < -5)) issues.push(`${p.label} operating margin ${(om * 100).toFixed(0)}%`);
  }
  return issues;
}

// A guided range as text for the issue list: 7.2%–7.5%, $1.8B, 4.30–4.50
export function rng(it) {
  const f = v => !num(v) ? String(v) : it.unit === '%' ? +(v * 100).toFixed(2) + '%' : Math.abs(v) >= 1e5 ? fm(v) : String(+v.toFixed(2));
  return it.low === it.high ? f(it.low) : `${f(it.low)}–${f(it.high)}`;
}

const fm = v => { const a = Math.abs(v), [d, u] = a >= 1e9 ? [1e9, 'B'] : a >= 1e6 ? [1e6, 'M'] : [1e3, 'K']; return (v < 0 ? '−' : '') + '$' + +(a / d).toFixed(a / d < 10 ? 1 : 0) + u; };
