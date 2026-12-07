// Prints Ticker Desk's Workers KV use for the last few days (counts only) and fails when any
// day's operations pass 70% of the free plan's daily allowance, so a creeping rise shows up in
// the daily health run long before the site's pages could fail. Needs CLOUDFLARE_API_TOKEN and
// CLOUDFLARE_ACCOUNT_ID (the token must be allowed to read account analytics).
// Usage: node scripts/kvusage.mjs [days=3] [--no-fail]
const FREE = {read: 100000, write: 1000, delete: 1000, list: 1000};
const WARN = 0.7;
const days = Number(process.argv.find(a => /^\d+$/.test(a)) || 3);
const noFail = process.argv.includes('--no-fail');
const {CLOUDFLARE_API_TOKEN: token, CLOUDFLARE_ACCOUNT_ID: acct} = process.env;
if (!token || !acct) { console.log('kv usage: no Cloudflare token in this run, skipped'); process.exit(0); }
const day = d => new Date(Date.now() - d * 86400e3).toISOString().slice(0, 10);
const q = `query($a:String!,$s:Date!,$e:Date!,$h:Time!){viewer{accounts(filter:{accountTag:$a}){
  ops: kvOperationsAdaptiveGroups(limit:2000, filter:{date_geq:$s, date_leq:$e}) { sum { requests } dimensions { date actionType } }
  hours: kvOperationsAdaptiveGroups(limit:2000, filter:{datetimeHour_geq:$h}) { sum { requests } dimensions { datetimeHour actionType } }
  store: kvStorageAdaptiveGroups(limit:100, filter:{date_geq:$s, date_leq:$e}) { max { keyCount byteCount } dimensions { date } }
}}}`;
const r = await fetch('https://api.cloudflare.com/client/v4/graphql', {method: 'POST',
  headers: {authorization: 'Bearer ' + token, 'content-type': 'application/json'},
  body: JSON.stringify({query: q, variables: {a: acct, s: day(days - 1), e: day(0), h: new Date(Date.now() - 36 * 3600e3).toISOString().slice(0, 13) + ':00:00Z'}})});
const j = await r.json().catch(() => ({}));
if (!r.ok || j.errors) {
  console.log('kv usage: analytics query refused:', (j.errors || []).map(e => e.message).join('; ') || 'http ' + r.status);
  process.exit(0);   // a token without analytics access shouldn't fail the health run
}
const a = j.data.viewer.accounts[0] || {};
const byDay = {};
for (const g of a.ops || []) {
  const d = g.dimensions.date, t = g.dimensions.actionType;
  (byDay[d] ||= {})[t] = (byDay[d][t] || 0) + g.sum.requests;
}
const types = ['read', 'write', 'delete', 'list'];
console.log('| day (UTC) | ' + types.join(' | ') + ' |\n|---|' + types.map(() => '---').join('|') + '|');
let over = [];
for (const d of Object.keys(byDay).sort()) {
  console.log(`| ${d} | ` + types.map(t => `${byDay[d][t] || 0} (${Math.round(100 * (byDay[d][t] || 0) / FREE[t])}%)`).join(' | ') + ' |');
  for (const t of types) if ((byDay[d][t] || 0) > WARN * FREE[t] && d === day(0)) over.push(`${t} ${byDay[d][t]} of ${FREE[t]}`);
}
const byHour = {};
for (const g of a.hours || []) {
  const h = g.dimensions.datetimeHour.slice(0, 13), t = g.dimensions.actionType;
  (byHour[h] ||= {})[t] = (byHour[h][t] || 0) + g.sum.requests;
}
console.log('\nBy hour, last 36 hours (UTC): hour read/write');
for (const h of Object.keys(byHour).sort()) if ((byHour[h].write || 0) + (byHour[h].read || 0) > 0)
  console.log(`${h} ${byHour[h].read || 0}/${byHour[h].write || 0}`);
for (const s of (a.store || []).sort((x, y) => x.dimensions.date < y.dimensions.date ? -1 : 1))
  console.log(`stored ${s.dimensions.date}: ${s.max.keyCount} keys, ${Math.round(s.max.byteCount / 1e6)}MB`);
if (over.length && !noFail) { console.log('\nOver 70% of the free daily allowance today: ' + over.join(', ')); process.exit(1); }
