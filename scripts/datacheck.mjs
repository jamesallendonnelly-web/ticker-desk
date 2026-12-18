// Back-end data checks for Ticker Desk (see public/js/quality.js for what is checked). Opens each company
// with the site's own loaders, straight from SEC, and lists every figure the checks held back and every
// statement tie-out that failed. Nothing here changes the site; the page already holds those figures back.
// With --issue (on GitHub), keeps one issue, "Ticker Desk data checks", up to date and comments when the
// list changes, so GitHub emails you. Logs name only public tickers and SEC figures.
// Usage: SEC_UA="name contact" node scripts/datacheck.mjs [CMG,KSS,...] [--issue]
import {appendFileSync, writeFileSync} from 'node:fs';
await import('./secshim.mjs');
const {loadCompany, loadDeep, getCalls, callsFor} = await import('../public/js/data.js');
const {buildModel} = await import('../public/js/model.js');
const {retailSeries, kpiSources, retailKpisApply} = await import('../public/js/retail.js');
const {guidanceHistory, withTranscripts} = await import('../public/js/guidance.js');
const {runChecks} = await import('../public/js/checks.js');
const {modelIssues} = await import('../public/js/quality.js');

const args = process.argv.slice(2), issueMode = args.includes('--issue');
const TICKERS = (args.find(a => !a.startsWith('--')) || process.env.TD_CHECK_TICKERS || 'CMG,KSS,WRBY,TXRH,CVNA,V,JPM,MLM,AAPL,O,COST,SBUX').split(',').map(s => s.trim().toUpperCase()).filter(Boolean);
const report = {}, broken = [];
// Companies with earnings calls read join the list, up to six a day in turn, so each gets checked within days
const callSyms = Object.keys(await getCalls()).filter(s => s !== '_meta' && !TICKERS.includes(s)).sort();
if (!args.find(a => !a.startsWith('--')) && callSyms.length) { const day = Math.floor(Date.now() / 864e5), n = Math.min(6, callSyms.length);
  for (let i = 0; i < n; i++) TICKERS.push(callSyms[(day * n + i) % callSyms.length]); }

for (const sym of TICKERS) {
  const list = report[sym] = [];
  try {
    const co = await loadCompany(sym);
    if (!co?.stm) { broken.push(`${sym}: no statements loaded`); continue; }
    co.recentForms = (co.recentForms || []).filter(f => /^10-[KQ]/.test(f.form));
    const deep = await loadDeep(co, {});
    // Earnings-call figures join as on the page; where a call and the release disagree, it's logged
    const calls = callsFor(sym, co.entry?.t), clash = [];
    if (calls?.length) deep.outlooks = withTranscripts(deep.outlooks, calls, {issues: clash});
    for (const x of clash) list.push('Calls: ' + x);
    const m = buildModel(co.stm, {years: 10, financial: co.financial});
    for (const x of modelIssues(m, runChecks(m, {sym, financial: co.financial, splits: co.stm.splits}))) list.push('Statements: ' + x);
    const kpis = retailKpisApply(co.type, co) ? retailSeries({releases: kpiSources(deep, co), facts: co.storeFacts || [], m, cik: co.entry?.cik}) : [];
    for (const x of kpis.issues || []) list.push('KPIs: ' + x);
    const g = [];
    guidanceHistory(deep.outlooks, m, {issues: g});
    for (const x of g) list.push('Guidance: ' + x);
  } catch (e) { broken.push(`${sym}: ${e.message}`); }
}

const n = Object.values(report).reduce((s, l) => s + l.length, 0);
const md = [`### Ticker Desk data checks: ${n} figure(s) held back or flagged across ${TICKERS.length} companies${broken.length ? `, ${broken.length} not checked` : ''}`, '',
  'These are already held back on the page (or, for statement tie-outs, flagged here only). Nothing to do unless a company keeps showing up.', '',
  ...Object.entries(report).filter(([, l]) => l.length).flatMap(([s, l]) => [`**${s}** (${l.length})`, ...l.slice(0, 25).map(x => '- ' + x), ...(l.length > 25 ? [`- …and ${l.length - 25} more`] : []), '']),
  ...(broken.length ? ['**Not checked**', ...broken.map(x => '- ' + x)] : [])].join('\n');
console.log(md);
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, md + '\n');
writeFileSync('datacheck.md', md);

// One issue that always shows the latest list; a comment only when the list changed since the last run
if (issueMode && process.env.GITHUB_TOKEN && process.env.GITHUB_REPOSITORY) {
  const api = (path, init = {}) => fetch('https://api.github.com/repos/' + process.env.GITHUB_REPOSITORY + path, {...init,
    headers: {authorization: 'Bearer ' + process.env.GITHUB_TOKEN, accept: 'application/vnd.github+json', 'content-type': 'application/json', ...(init.headers || {})}}).then(r => r.ok ? r.json() : Promise.reject(new Error(path + ' ' + r.status)));
  const TITLE = 'Ticker Desk data checks';
  try {
    const open = (await api('/issues?state=open&per_page=100')).find(i => i.title === TITLE);
    const sig = 'sig:' + [...md.split('\n').filter(l => l.startsWith('- '))].sort().join('|').length + ':' + hash(md.split('\n').filter(l => l.startsWith('- ')).sort().join('\n'));
    const body = md + `\n\n<!-- ${sig} -->`;
    if (!open) { if (n || broken.length) await api('/issues', {method: 'POST', body: JSON.stringify({title: TITLE, body})}); }
    else if (!open.body?.includes(sig)) {
      await api('/issues/' + open.number, {method: 'PATCH', body: JSON.stringify({body})});
      await api(`/issues/${open.number}/comments`, {method: 'POST', body: JSON.stringify({body: n || broken.length ? 'The list changed:\n\n' + md : 'All clear: nothing held back or flagged today.'})});
    }
  } catch (e) { console.log('::warning::could not update the data checks issue: ' + e.message); }
}
for (const x of broken) console.log(`::warning::${x}`);

function hash(s) { let h = 0; for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0; return (h >>> 0).toString(36); }
