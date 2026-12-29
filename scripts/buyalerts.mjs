// Buy-level alerts: after each US trading day, a phone alert for a covered name whose close crossed its buy level from
// the Coverage scoreboard (research/calls.json): below it (now under the price where the weighted return clears the 10%
// hurdle) or back above it. Run by the daily scheduled deploy, so each close is looked at once; it reads prices through
// the site with the service token and prints one alert per line as JSON for the workflow to send (the site caps alerts
// at 10 a day). Prices and comparisons are worked out here in code. Research values only, no holdings.
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {parseStooq, parseNasdaq} from '../public/js/sources.js';
import {parseChart} from '../public/js/yahoo.js';

const d10 = ms => new Date(ms).toISOString().slice(0, 10);

// rows: the scoreboard's; closes: {SYM: [[ms, close], ...]}; today: YYYY-MM-DD (UTC). Only a close from the last day
// or so counts, so a weekend or holiday run doesn't repeat Friday's crossing.
export function crossings(rows, closes, today, asOf = '') {
  const out = [], t0 = Date.parse(today + 'T00:00:00Z');
  for (const r of rows || []) {
    const s = (closes[r.t] || []).filter(([ms, c]) => Number.isFinite(ms) && c > 0).sort((a, b) => a[0] - b[0]);
    if (!(r.buy > 0) || s.length < 2) continue;
    const [msB, b] = s.at(-2), [msA, a] = s.at(-1);
    if (t0 - Date.parse(d10(msA) + 'T00:00:00Z') > 1.5 * 864e5) continue;   // the latest close is older than yesterday
    const down = b > r.buy && a <= r.buy, up = b <= r.buy && a > r.buy;
    if (!down && !up) continue;
    const pct = a / r.buy - 1, f = v => '$' + v.toFixed(2);
    out.push({kind: 'price', key: `buy:${r.t}:${d10(msA)}`, title: `${r.t} ${down ? 'below' : 'back above'} its buy level`,
      text: `${r.t} closed at ${f(a)} on ${d10(msA)}, ${down ? 'under' : 'over'} its ${f(r.buy)} buy level (${(pct * 100).toFixed(1)}%). Prior close ${f(b)}. ` +
        `Scoreboard call: ${r.call || 'n/a'}; weighted value ${r.weighted != null ? f(r.weighted) : 'n/a'}${asOf ? ` (prices of ${asOf})` : ''}.`,
      url: `https://td-a36557b4.pages.dev/#/calls`});
  }
  return out;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const site = process.env.TD_SITE || 'https://td-a36557b4.pages.dev';
  const h = process.env.TD_ACCESS_ID ? {'cf-access-client-id': process.env.TD_ACCESS_ID, 'cf-access-client-secret': process.env.TD_ACCESS_SECRET} : {};
  let calls; try { calls = JSON.parse(readFileSync(new URL('../research/calls.json', import.meta.url), 'utf8')); } catch { process.exit(0); }
  const closes = {};
  for (const r of calls.rows || []) {
    try {
      const res = await fetch(`${site}/api/px?f=chart&s=${encodeURIComponent(r.t)}`, {headers: h});
      if (!res.ok) continue;
      const src = res.headers.get('x-source') || '', body = await res.text();
      const p = src === 'Stooq' ? parseStooq(body, null) : src === 'Nasdaq' ? parseNasdaq(JSON.parse(body), null) : parseChart(JSON.parse(body));
      if (p?.series?.length) closes[r.t] = p.series.slice(-5);
    } catch { /* one name failing doesn't stop the rest */ }
  }
  const alerts = crossings(calls.rows, closes, new Date().toISOString().slice(0, 10), calls.pricesAsOf);
  for (const a of alerts) console.log(JSON.stringify(a));
  console.error(`buy levels: ${Object.keys(closes).length} of ${calls.rows?.length || 0} prices read, ${alerts.length} crossings`);
}
