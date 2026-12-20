#!/usr/bin/env node
// Preflight for unattended runs (the 3 AM research routine, deploy.sh): stop loudly when the checkout
// is not this repository, instead of "finding nothing to refresh" in a stale copy and reporting success.
// Usage: node scripts/preflight.mjs [dir] [--branch main]
// Prints "PREFLIGHT OK ..." and exits 0, or "PREFLIGHT FAILED: ..." on stderr and exits 1.
import {execFileSync} from 'node:child_process';
import {existsSync} from 'node:fs';
import {join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

export const REPO = 'jamesallendonnelly-web/ticker-desk';

// owner/name from a git remote URL: https, ssh (git@host:owner/name) or a local git proxy
// (http://proxy@127.0.0.1:port/git/owner/name). Case-insensitive; a trailing .git or / is dropped.
export function repoOf(url) {
  const s = String(url || '').trim().replace(/\/+$/, '').replace(/\.git$/i, '');
  const parts = s.split(/[/:]/).filter(Boolean);
  return parts.length >= 2 ? `${parts.at(-2)}/${parts.at(-1)}`.toLowerCase() : '';
}

// What is wrong with a checkout, or [] when it is a ticker-desk checkout on the expected branch.
// facts: {origin, branch, files: {path: exists}}
export function problems({origin, branch, files = {}}, want = {}) {
  const out = [];
  const repo = repoOf(origin);
  if (repo !== REPO) out.push(`origin is ${origin ? `"${repo || origin}"` : 'missing'}, expected ${REPO}` +
    (/factor-heatmap|oracle/i.test(origin || '') ? ' (that is the old private repository; Ticker Desk moved out of it)' : ''));
  if (want.branch && branch !== want.branch) out.push(`branch is ${branch || 'unknown'}, expected ${want.branch}`);
  for (const [f, ok] of Object.entries(files)) if (!ok) out.push(`${f} is missing`);
  return out;
}

function git(dir, ...args) {
  try { return execFileSync('git', ['-C', dir, '-c', `safe.directory=${dir}`, ...args], {encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore']}).trim(); }
  catch { return ''; }
}

export function inspect(dir) {
  const need = ['package.json', 'scripts/merge-research.mjs', 'research/research.json', 'research/extract-brief.txt'];
  return {
    origin: git(dir, 'remote', 'get-url', 'origin'),
    branch: git(dir, 'rev-parse', '--abbrev-ref', 'HEAD'),
    files: Object.fromEntries(need.map(f => [f, existsSync(join(dir, f))])),
  };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const bi = args.indexOf('--branch');
  const branch = bi >= 0 ? args[bi + 1] : '';
  const dir = resolve(args.find((a, i) => !a.startsWith('--') && i !== bi + 1) || '.');
  const facts = inspect(dir);
  const bad = problems(facts, {branch});
  if (bad.length) {
    console.error(`PREFLIGHT FAILED: ${dir} is not a usable ${REPO} checkout: ${bad.join('; ')}`);
    process.exit(1);
  }
  console.log(`PREFLIGHT OK: ${dir} is ${REPO} on ${facts.branch} (${git(dir, 'rev-parse', '--short', 'HEAD')})`);
}
