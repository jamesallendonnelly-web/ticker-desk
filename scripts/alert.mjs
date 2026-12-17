// Sends a phone alert through the site (/api/alert, which holds where alerts go). For the GitHub jobs:
//   node scripts/alert.mjs <kind> <key> "<title>" "<text>" [url]
// Needs TD_ACCESS_ID and TD_ACCESS_SECRET (the service token); TD_SITE defaults to the live site.
// Always exits 0, so an alert that can't go out never fails the job that raised it.
const [kind, key, title, text = '', url = ''] = process.argv.slice(2);
const site = process.env.TD_SITE || 'https://td-a36557b4.pages.dev';
try {
  if (!kind || !process.env.TD_ACCESS_ID) throw new Error(kind ? 'no service token' : 'usage: alert.mjs kind key title text [url]');
  const r = await fetch(site + '/api/alert', {method: 'POST', signal: AbortSignal.timeout(20000),
    headers: {'content-type': 'application/json', 'cf-access-client-id': process.env.TD_ACCESS_ID,
      'cf-access-client-secret': process.env.TD_ACCESS_SECRET || ''},
    body: JSON.stringify({kind, key, title, text: text.replace(/\\n/g, '\n'), url})});
  const out = await r.json().catch(() => ({status: r.status}));
  console.log('alert:', kind, key, JSON.stringify({sent: out.sent, reason: out.reason, count: out.count}));
} catch (e) {
  console.log('alert not sent:', String(e && e.message || e));
}
