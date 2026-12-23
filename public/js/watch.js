// The watchlist on the home page (docs/plan.md, Phase 3): a few figures per company that need no model, so the
// home page reads them from the built pages' index (build-co.mjs) or a saved copy, without opening every page.
// Pure: no page, storage or network (build-co.mjs runs it in Node).
const DAY = 864e5;
// sum: LTM diluted EPS (the last four quarters, else the latest year) in the statements' currency, the dates of the
// company's results releases (last two years), and its latest filings (form and date)
export function watchSummary(co) {
  const s = co?.stm, q = s?.quarters || [], a = s?.annual || [], e = s?.data?.epsDiluted || {};
  const last4 = q.slice(-4).map(x => e[x.key]?.v);
  const lastQ = q.at(-1), lastA = a.at(-1);
  let eps = null, epsTo = null;
  if (last4.length === 4 && last4.every(v => typeof v === 'number' && isFinite(v)) && (!lastA || lastQ.end >= lastA.end)) { eps = last4.reduce((t, v) => t + v, 0); epsTo = lastQ.end; }
  else if (lastA && typeof e[lastA.key]?.v === 'number') { eps = e[lastA.key].v; epsTo = lastA.end; }
  const cutoff = new Date(Date.now() - 730 * DAY).toISOString().slice(0, 10);
  const res = [...new Set((co?.materials || []).filter(x => x.kind === 'Results' && x.date >= cutoff).map(x => x.date))].sort();
  const fil = (co?.filings || []).slice(0, 12).map(f => [f.form, f.date]);
  return {eps: eps == null ? null : Math.round(eps * 1e4) / 1e4, epsTo, cur: s?.currency || null, res, fil};
}
// The next results date, estimated: a year after the matching release last year (companies keep their calendar),
// else about a quarter after the last one. {date, est: true}; null with no releases.
export function nextResults(res, today = new Date().toISOString().slice(0, 10)) {
  if (!res?.length) return null;
  const add = (d, n) => new Date(Date.parse(d) + n * DAY).toISOString().slice(0, 10);
  const ahead = res.map(d => add(d, 364)).filter(d => d >= today).sort()[0];
  const last = res.at(-1), q = add(last, 91);
  // the anniversary only when no release came since that one (otherwise the next quarter's is nearer)
  const d = ahead && ahead <= add(last, 120) ? ahead : q >= today ? q : ahead || q;
  return {date: d, est: true};
}
// New filings since the date you last opened the company
export const newSince = (fil, seen) => seen ? (fil || []).filter(([, d]) => d > seen).length : 0;

// ---------- calendar: what's next for the company, and its latest results and filings ----------
// Next results are estimated from the company's own release dates (a year after last year's, else a quarter after
// the latest); your research's dated catalysts come from your documents and show only to you, signed in.
export function calendarEvents(co, today = new Date().toISOString().slice(0, 10)) {
  const add = (d, n) => new Date(Date.parse(d) + n * 864e5).toISOString().slice(0, 10);
  const res = [...new Set((co.materials || []).filter(x => x.kind === 'Results').map(x => x.date))].sort();
  const ahead = [];
  if (res.length) {
    const yr = res.map(d => add(d, 364)).filter(d => d >= today).sort()[0], last = res.at(-1), q = add(last, 91);
    const d = yr && yr <= add(last, 120) ? yr : q >= today ? q : yr || q;
    if (d >= today) ahead.push({date: d, what: 'Next results (estimated from the company\'s past release dates)', est: true});
  }
  for (const c of co.research?.catalysts || []) if (c.date >= today) ahead.push({date: c.date, what: c.what, mine: true});
  ahead.sort((a, b) => a.date.localeCompare(b.date));
  const recent = [
    ...(co.materials || []).filter(x => x.kind === 'Results').slice(0, 4).map(x => ({date: x.date, what: 'Results release', url: x.docs?.[0]?.url || null})),
    ...(co.filings || []).filter(f => /^(10-K|10-Q|20-F|40-F|DEF 14A)/.test(f.form || '')).slice(0, 4).map(f => ({date: f.date, what: f.form === 'DEF 14A' ? 'Proxy statement' : f.form, period: f.form === 'DEF 14A' ? null : f.period || null, url: f.url || f.index || null})),
  ].sort((a, b) => b.date.localeCompare(a.date)).slice(0, 6);
  return {ahead, recent};
}
