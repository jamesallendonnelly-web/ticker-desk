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
