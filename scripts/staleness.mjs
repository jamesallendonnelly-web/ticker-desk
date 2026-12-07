// Staleness alert (docs/plan.md): the built company pages should be rebuilt every 6 hours (ticker-desk-build.yml).
// Reads the co-pages branch's index (tickers and build times only) and keeps one issue, "Ticker Desk pages are
// stale", open while the newest page is more than 36 hours old or pages lag the parser; closes it once they're fresh.
// Usage: node scripts/staleness.mjs <index.json> [--issue]   (the health check passes the co-pages index)
import {readFileSync} from 'node:fs';
const {PARSER} = await import('../public/js/data.js');
const [file] = process.argv.slice(2).filter(a => !a.startsWith('--')), issueMode = process.argv.includes('--issue');
const HOURS = 36, TITLE = 'Ticker Desk pages are stale';
const index = JSON.parse(readFileSync(file, 'utf8'));
const rows = Object.entries(index).filter(([, v]) => v && typeof v.at === 'number');
const newest = Math.max(0, ...rows.map(([, v]) => v.at)), age = (Date.now() - newest) / 36e5;
const oldParser = rows.filter(([, v]) => v.parser !== PARSER).map(([s]) => s);
const stale = !rows.length || age > HOURS;
// pages from an older parser are rebuilt by the build that the parser bump starts; flag them only once that has had time
const lag = oldParser.length && age > 12;
const lines = [];
if (stale) lines.push(`The newest built page is ${rows.length ? Math.round(age) + ' hours' : 'missing (no pages)'} old; the build runs every 6 hours, so it has stopped (check the "Ticker Desk build" runs).`);
if (lag) lines.push(`${oldParser.length} of ${rows.length} pages were built by an older parser than ${PARSER}: ${oldParser.slice(0, 30).join(', ')}${oldParser.length > 30 ? ', …' : ''}. The site reads them live until they're rebuilt, which is slow.`);
console.log(`pages: ${rows.length}, newest ${Math.round(age * 10) / 10} h old, older parser: ${oldParser.length}${lines.length ? '\n' + lines.join('\n') : ' (fresh)'}`);
if (issueMode && process.env.GITHUB_TOKEN && process.env.GITHUB_REPOSITORY) {
  const api = (path, init = {}) => fetch('https://api.github.com/repos/' + process.env.GITHUB_REPOSITORY + path, {...init,
    headers: {authorization: 'Bearer ' + process.env.GITHUB_TOKEN, accept: 'application/vnd.github+json', 'content-type': 'application/json', ...(init.headers || {})}}).then(r => r.ok ? r.json() : Promise.reject(new Error(path + ' ' + r.status)));
  try {
    const open = (await api('/issues?state=open&per_page=100')).find(i => i.title === TITLE);
    if (lines.length) {
      const body = lines.join('\n\n') + `\n\nChecked ${new Date().toISOString().slice(0, 16).replace('T', ' ')} UTC by the daily health check.`;
      if (!open) await api('/issues', {method: 'POST', body: JSON.stringify({title: TITLE, body})});
      else await api('/issues/' + open.number, {method: 'PATCH', body: JSON.stringify({body})});
    } else if (open) {
      await api(`/issues/${open.number}/comments`, {method: 'POST', body: JSON.stringify({body: 'Fresh again: the newest page is under 36 hours old and every page is on the current parser.'})});
      await api('/issues/' + open.number, {method: 'PATCH', body: JSON.stringify({state: 'closed'})});
    }
  } catch (e) { console.log('::warning::could not update the staleness issue: ' + e.message); }
}
if (lines.length) process.exitCode = 1;
