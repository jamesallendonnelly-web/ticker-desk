// Ticker Desk's use of Cloudflare's free plan, per day (counts only): Pages Functions requests (the /api calls,
// which count against Workers' 100,000 a day) and Workers KV operations. Fails when today's use of any of them
// passes 70% of the free daily allowance, so a creeping rise shows up in the daily health run long before the
// site could fail. With --gate, it never fails: it writes over=true or over=false to $GITHUB_OUTPUT (and prints it)
// so a job that uses the site can stop before a cap is hit (the build and screenshot workflows, at 80%).
// Needs CLOUDFLARE_API_TOKEN and CLOUDFLARE_ACCOUNT_ID (the token must be allowed to read account analytics).
// Usage: node scripts/usage.mjs [days=3] [--no-fail] [--gate [percent=80]]
import {appendFileSync} from 'node:fs';
export const FREE = {functions: 100000, read: 100000, write: 1000, delete: 1000, list: 1000};
const args = process.argv.slice(2), gi = args.indexOf('--gate'), gate = gi >= 0;
const days = Number(args.find((a, i) => /^\d+$/.test(a) && !(gate && i === gi + 1)) || 3);
const WARN = gate ? Number(/^\d+$/.test(args[gi + 1] || '') ? args[gi + 1] : 80) / 100 : 0.7;
const noFail = args.includes('--no-fail');
const out = over => { console.log('over=' + over); if (gate && process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `over=${over}\n`); };
const {CLOUDFLARE_API_TOKEN: token, CLOUDFLARE_ACCOUNT_ID: acct} = process.env;
if (!token || !acct) { console.log('usage: no Cloudflare token in this run, skipped'); out(false); process.exit(0); }
const day = d => new Date(Date.now() - d * 86400e3).toISOString().slice(0, 10);
const q = `query($a:String!,$s:Date!,$e:Date!,$h:Time!){viewer{accounts(filter:{accountTag:$a}){
  ops: kvOperationsAdaptiveGroups(limit:2000, filter:{date_geq:$s, date_leq:$e}) { sum { requests } dimensions { date actionType } }
  hours: kvOperationsAdaptiveGroups(limit:2000, filter:{datetimeHour_geq:$h}) { sum { requests } dimensions { datetimeHour actionType } }
  store: kvStorageAdaptiveGroups(limit:100, filter:{date_geq:$s, date_leq:$e}) { max { keyCount byteCount } dimensions { date } }
}}}`;
// Functions requests in a query of their own, so an account without that dataset still gets the KV figures
const qf = `query($a:String!,$s:Date!,$e:Date!){viewer{accounts(filter:{accountTag:$a}){
  fn: pagesFunctionsInvocationsAdaptiveGroups(limit:2000, filter:{date_geq:$s, date_leq:$e}) { sum { requests } dimensions { date } }
}}}`;
const ask = async (query, variables) => {
  const r = await fetch('https://api.cloudflare.com/client/v4/graphql', {method: 'POST',
    headers: {authorization: 'Bearer ' + token, 'content-type': 'application/json'}, body: JSON.stringify({query, variables})});
  const j = await r.json().catch(() => ({}));
  if (!r.ok || j.errors) return {error: (j.errors || []).map(e => e.message).join('; ') || 'http ' + r.status};
  return j.data.viewer.accounts[0] || {};
};
const v = {a: acct, s: day(days - 1), e: day(0)};
const [a, f] = await Promise.all([ask(q, {...v, h: new Date(Date.now() - 36 * 3600e3).toISOString().slice(0, 13) + ':00:00Z'}), ask(qf, v)]);
if (a.error) { console.log('usage: analytics query refused:', a.error); out(false); process.exit(0); }   // a token without analytics access shouldn't fail a run
if (f.error) console.log('usage: Functions requests not available:', f.error);
const byDay = {};
for (const g of a.ops || []) { const d = g.dimensions.date, t = g.dimensions.actionType; (byDay[d] ||= {})[t] = (byDay[d][t] || 0) + g.sum.requests; }
for (const g of f.fn || []) { const d = g.dimensions.date; (byDay[d] ||= {}).functions = (byDay[d].functions || 0) + g.sum.requests; }
const types = ['functions', 'read', 'write', 'delete', 'list'];
console.log('| day (UTC) | ' + ['Functions requests', 'KV read', 'KV write', 'KV delete', 'KV list'].join(' | ') + ' |\n|---|' + types.map(() => '---').join('|') + '|');
const over = [];
for (const d of Object.keys(byDay).sort()) {
  console.log(`| ${d} | ` + types.map(t => `${byDay[d][t] || 0} (${Math.round(100 * (byDay[d][t] || 0) / FREE[t])}%)`).join(' | ') + ' |');
  for (const t of types) if ((byDay[d][t] || 0) > WARN * FREE[t] && d === day(0)) over.push(`${t} ${byDay[d][t]} of ${FREE[t]}`);
}
if (gate) {
  if (over.length) console.log(`Over ${Math.round(WARN * 100)}% of the free daily allowance today: ${over.join(', ')}. Stopping here; the allowance resets at midnight UTC.`);
  out(over.length > 0); process.exit(0);
}
const byHour = {};
for (const g of a.hours || []) { const h = g.dimensions.datetimeHour.slice(0, 13), t = g.dimensions.actionType; (byHour[h] ||= {})[t] = (byHour[h][t] || 0) + g.sum.requests; }
console.log('\nBy hour, last 36 hours (UTC): hour read/write');
for (const h of Object.keys(byHour).sort()) if ((byHour[h].write || 0) + (byHour[h].read || 0) > 0) console.log(`${h} ${byHour[h].read || 0}/${byHour[h].write || 0}`);
for (const s of (a.store || []).sort((x, y) => x.dimensions.date < y.dimensions.date ? -1 : 1))
  console.log(`stored ${s.dimensions.date}: ${s.max.keyCount} keys, ${Math.round(s.max.byteCount / 1e6)}MB`);
if (over.length && !noFail) { console.log('\nOver 70% of the free daily allowance today: ' + over.join(', ')); process.exit(1); }
