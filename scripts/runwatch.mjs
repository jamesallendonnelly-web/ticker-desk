// Missed-run watch: for each scheduled Ticker Desk workflow, when did it last succeed on main, and is
// that longer ago than its schedule allows? Each late or switched-off workflow raises a phone alert
// (scripts/alert.mjs; one a day per workflow). Run by the health check and the build, so each watches
// the other. Needs GITHUB_TOKEN (actions: read) and GITHUB_REPOSITORY. Always exits 0.
// Limit: if GitHub switches off every scheduled workflow at once (it does after 60 days with no
// commits in a public repo), nothing is left running to notice.
import {execFileSync} from 'node:child_process';

// workflow file -> hours since its last success before it counts as missed (schedule + GitHub's delays)
export const WATCH = {
  'ticker-desk-build.yml':  {name: 'Company page build (every 6 hours)', hours: 10},
  'ticker-desk.yml':        {name: 'Site deploy (daily)', hours: 28},
  'ticker-desk-health.yml': {name: 'Health check (daily)', hours: 28},
  'ticker-desk-drive.yml':  {name: 'Drive check (weekdays)', hours: 80},
  'ticker-desk-catalysts.yml': {name: 'Special situations deadlines (Saturdays)', hours: 8 * 24 + 6},
};

// What is wrong with one workflow, or null: {state} from the workflow, {last} = time of its last success
export function lateness({state, last}, hours, now = Date.now()) {
  if (state && state !== 'active') return `GitHub has switched it off (${state.replace(/_/g, ' ')}).`;
  if (!last) return 'No successful run found on main.';
  const h = (now - Date.parse(last)) / 3600e3;
  return h > hours ? `Last successful run was ${Math.round(h)} hours ago (expected within ${hours}).` : null;
}

async function gh(path) {
  const r = await fetch('https://api.github.com/repos/' + process.env.GITHUB_REPOSITORY + path, {signal: AbortSignal.timeout(20000),
    headers: {authorization: 'Bearer ' + process.env.GITHUB_TOKEN, accept: 'application/vnd.github+json', 'user-agent': 'ticker-desk-runwatch'}});
  if (!r.ok) throw new Error(path + ' ' + r.status);
  return r.json();
}

if (process.argv[1] && process.argv[1].endsWith('runwatch.mjs')) {
  const repo = process.env.GITHUB_REPOSITORY;
  for (const [file, w] of Object.entries(WATCH)) {
    try {
      const wf = await gh(`/actions/workflows/${file}`);
      const runs = await gh(`/actions/workflows/${file}/runs?branch=main&status=success&per_page=1`);
      const last = runs.workflow_runs && runs.workflow_runs[0] && runs.workflow_runs[0].updated_at;
      const late = lateness({state: wf.state, last}, w.hours);
      console.log(`${file}: ${late || 'on time'}${last ? ' (last success ' + last + ')' : ''}`);
      if (late) execFileSync('node', ['scripts/alert.mjs', 'stale', 'stale:' + file, `${w.name} missed its run`, late,
        `https://github.com/${repo}/actions/workflows/${file}`], {stdio: 'inherit'});
    } catch (e) {
      console.log(`${file}: couldn't check (${e.message})`);
    }
  }
}
