// Period conventions: how long each reported period is, and what that means for comparisons.
// Pure functions. Works from the period dates the statements carry (annual start/end, quarter ends).
//
// - Calendar companies report calendar months: quarters run 90 to 92 days, years 365 or 366.
// - 52/53-week companies close on a set weekday (e.g. the Saturday nearest January 31): years are 364 days,
//   or 371 in a 53-week year, and quarters are usually 13 weeks (4-4-5, 4-5-4 or 5-4-4 months), with the extra
//   week landing in one quarter (usually the fourth). Some use 16-12-12-12 or 12-12-12-16 weeks.
// - Growth on a same-length basis divides each period's flows by its days, so a 14-week quarter or a
//   53-week year doesn't flatter growth, and the year after doesn't look weak.

const DAY = 86400000;
const num = v => typeof v === 'number' && isFinite(v);
const t = s => Date.parse(s + 'T00:00:00Z');
const iso = ms => new Date(ms).toISOString().slice(0, 10);
const days = (a, b) => Math.round((t(b) - t(a)) / DAY) + 1;     // inclusive
const WD = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MON = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const lastDay = (y, m) => new Date(Date.UTC(y, m + 1, 0)).getUTCDate();   // m 0-based

// Days in a quarter: from the day after the previous quarter end (or the fiscal year start) to its end.
export function quarterDays(q) {
  if (q.days) return q.days;
  if (q.prevEnd) return days(iso(t(q.prevEnd) + DAY), q.end);
  if (q.yStart) return days(q.yStart, q.end);
  return null;
}

// The fiscal calendar rule behind a list of fiscal year ends.
export function fiscalRule(ends) {
  const ds = ends.map(e => new Date(t(e)));
  const wds = new Set(ds.map(d => d.getUTCDay()));
  // Month the year "belongs" to: the month whose end is nearest each date
  const monthOf = d => { const y = d.getUTCFullYear(), m = d.getUTCMonth(); return d.getUTCDate() <= 7 ? (m + 11) % 12 : m; };
  const months = ds.map(monthOf); const month = mode(months);
  const lens = [];
  for (let i = 1; i < ds.length; i++) lens.push(Math.round((ds[i] - ds[i - 1]) / DAY));
  const weekly = ds.length >= 2 && wds.size === 1 && lens.length && lens.every(l => l === 364 || l === 371);
  if (weekly) {
    const wd = [...wds][0];
    // "Last <weekday> of month" if every end falls in the month's last 7 days; otherwise "nearest the month end"
    const allIn = ds.every(d => monthOf(d) === month && d.getUTCMonth() === month && d.getUTCDate() > lastDay(d.getUTCFullYear(), month) - 7);
    return {kind: 'weekly', weekday: wd, month, how: allIn ? 'last' : 'nearest',
      text: `the ${WD[wd]} ${allIn ? 'that is the last of' : 'nearest the end of'} ${MON[month]}`};
  }
  const monthEnd = ds.every(d => d.getUTCDate() === lastDay(d.getUTCFullYear(), d.getUTCMonth()));
  if (monthEnd) return {kind: 'monthly', month, text: `${MON[month]} ${month === 1 ? '28 or 29' : lastDay(2001, month)}`};
  return {kind: 'other', month, text: 'irregular year ends'};
}
function mode(a) { const c = {}; let best = a[0], n = 0; for (const x of a) { c[x] = (c[x] || 0) + 1; if (c[x] > n) { n = c[x]; best = x; } } return +best; }

// Fiscal year end for fiscal year `fy` under a weekly rule (fy named by the calendar year the year ends in,
// matching how the statements label it; `shift` lines the rule up with the company's own labels).
function weeklyEnd(rule, year) {
  const m = rule.month, last = new Date(Date.UTC(year, m, lastDay(year, m)));
  const back = (last.getUTCDay() - rule.weekday + 7) % 7;
  let d = new Date(last - back * DAY);                         // last <weekday> of the month
  if (rule.how === 'nearest' && back > 3) d = new Date(+d + 7 * DAY); // nearest: may fall in the next month
  return iso(+d);
}

// Everything the page needs about period lengths, plus the calendar for future (estimate) periods.
export function conventions(p, {futureYears = 5} = {}) {
  const annual = p.annual || [], quarters = p.quarters || [];
  const ys = annual.filter(a => a.start && a.end).map(a => ({key: a.key, label: a.label, fy: a.fy, end: a.end, days: days(a.start, a.end)}));
  const rule = fiscalRule(annual.slice(-8).map(a => a.end));
  for (const y of ys) { y.weeks = y.days / 7; y.extra = rule.kind === 'weekly' && y.days >= 370; }
  const qs = quarters.map(q => ({key: q.key, label: q.label, fy: q.fy, q: q.q, end: q.end, days: quarterDays(q)}));
  for (const q of qs) q.weeks = num(q.days) ? q.days / 7 : null;
  // Quarter pattern in weeks (weekly filers) or days (calendar), from the latest complete years
  const byFy = {};
  for (const q of qs) (byFy[q.fy] = byFy[q.fy] || [])[q.q - 1] = q;
  // (every() skips the holes of a sparse array, so each of the four quarters is checked by index: Home Depot
  // has years with a quarter missing, which broke its page)
  const full = Object.entries(byFy).filter(([, a]) => a.length === 4 && [0, 1, 2, 3].every(i => a[i])).sort((a, b) => a[0] - b[0]);
  const weekly = rule.kind === 'weekly';
  const pat = a => a.map(q => weekly ? Math.round(q.weeks) : q.days);
  const normal = full.filter(([fy]) => !ys.find(y => y.fy === +fy)?.extra).map(([, a]) => pat(a).join('-'));
  const pattern = normal.length ? normal[normal.length - 1] : null;
  // Which quarter takes the 53rd week, when there has been one
  const extraQ = (() => { for (const [fy, a] of full) { const y = ys.find(x => x.fy === +fy); if (y?.extra) { const i = a.findIndex(q => q.days >= 97); if (i >= 0) return i + 1; } } return 4; })();
  const extraYears = ys.filter(y => y.extra).map(y => y.label);

  // Future calendar: fiscal years after the latest one, with quarter ends
  const lastY = annual[annual.length - 1];
  const future = [];
  if (lastY) {
    const endYear = +lastY.end.slice(0, 4), fyShift = lastY.fy - endYear;
    let prevEnd = lastY.end;
    const qPat = pattern ? pattern.split('-').map(Number) : null;
    for (let i = 1; i <= futureYears; i++) {
      const y = endYear + i;
      const end = weekly ? weeklyEnd(rule, y) : iso(Date.UTC(y, (+lastY.end.slice(5, 7)) - 1, lastDay(y, +lastY.end.slice(5, 7) - 1)));
      const start = iso(t(prevEnd) + DAY), d = days(start, end);
      const fy = y + fyShift, extra = weekly && d >= 370;
      const fq = [];
      let qPrev = prevEnd;
      for (let k = 1; k <= 4; k++) {
        let qEnd;
        if (k === 4) qEnd = end;
        else if (weekly && qPat) { const w = qPat[k - 1] + (extra && extraQ === k ? 1 : 0); qEnd = iso(t(qPrev) + w * 7 * DAY); }
        else { const s = new Date(t(start)); qEnd = iso(Date.UTC(s.getUTCFullYear(), s.getUTCMonth() + 3 * k, 0)); }
        fq.push({fy, q: k, end: qEnd, days: days(iso(t(qPrev) + DAY), qEnd)});
        qPrev = qEnd;
      }
      future.push({fy, start, end, days: d, extra, quarters: fq});
      prevEnd = end;
    }
  }
  const text = weekly
    ? `Fiscal years end on ${rule.text}, so most years have 52 weeks (364 days) and some have 53.` +
      (pattern ? ` Quarters run ${pattern} weeks${pattern === '13-13-13-13' ? ' (4-4-5 or 4-5-4 months)' : ''}, and the extra week lands in Q${extraQ}.` : '')
    : rule.kind === 'monthly' ? `Fiscal years end on ${rule.text} and quarters are calendar months, so quarters run 90 to 92 days and leap years add a day.`
    : 'Fiscal year ends move around, so compare growth on the same-length basis below.';
  const futureExtra = future.filter(f => f.extra).map(f => 'FY' + String(f.fy).slice(-2));
  return {kind: rule.kind, rule, pattern, extraQ, extraYears, years: ys, quarters: qs, future, futureExtra, text};
}

// Lines for the page: days and weeks in each period, revenue per week, and growth on a same-length basis.
// `m` is a built model (lines keyed by period); `cv` is conventions(). Adds lines in place.
export function periodLines(m, cv) {
  const len = {};
  for (const y of cv.years) len[y.key] = y.days;
  for (const q of cv.quarters) if (num(q.days)) len[q.key] = q.days;
  for (const e of m.estPeriods || []) if (num(e.days)) len[e.key] = e.days;
  if (m.ltm) { const qd = m.ltm.qs.map(k => len[k]); if (qd.every(num)) len.LTM = qd.reduce((a, b) => a + b, 0); }
  if (m.ltmPrev) { const qd = m.ltmPrev.qs.map(k => len[k]); if (qd.every(num)) len.LTMp = qd.reduce((a, b) => a + b, 0); }
  const C = v => num(v) ? {v, c: true} : null;
  const out = (name, fn) => { const o = {}; for (const k of Object.keys(len)) { const c = fn(k); if (c) o[k] = c; } m.lines[name] = o; };
  const est = k => !!m.lines.revenue?.[k]?.e;
  out('periodDays', k => len[k] ? {v: len[k], c: true, e: est(k)} : null);
  out('periodWeeks', k => len[k] ? {v: len[k] / 7, c: true, e: est(k)} : null);
  out('revPerWeek', k => { const r = m.lines.revenue?.[k]?.v; return num(r) && len[k] ? {...C(r / len[k] * 7), e: est(k)} : null; });
  out('revenueYoYSame', k => {
    const pk = m.prevOf?.[k], r = m.lines.revenue?.[k]?.v, r0 = pk ? m.lines.revenue?.[pk]?.v : null;
    if (!num(r) || !num(r0) || r0 <= 0 || !len[k] || !len[pk]) return null;
    return {...C((r / len[k]) / (r0 / len[pk]) - 1), e: est(k)};
  });
  return len;
}
