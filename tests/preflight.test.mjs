import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync, spawnSync} from 'node:child_process';
import {mkdtempSync, mkdirSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join, dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {repoOf, problems, REPO} from '../scripts/preflight.mjs';

const SCRIPT = join(dirname(fileURLToPath(import.meta.url)), '..', 'scripts', 'preflight.mjs');
const ok = {'research/research.json': true};

test('repoOf reads owner/name from every remote form', () => {
  assert.equal(repoOf('https://github.com/jamesallendonnelly-web/ticker-desk'), REPO);
  assert.equal(repoOf('https://github.com/jamesallendonnelly-web/ticker-desk.git/'), REPO);
  assert.equal(repoOf('git@github.com:jamesallendonnelly-web/ticker-desk.git'), REPO);
  assert.equal(repoOf('http://proxy@127.0.0.1:41234/git/JamesAllenDonnelly-Web/Ticker-Desk'), REPO);
  assert.equal(repoOf('https://github.com/jamesallendonnelly-web/factor-heatmap'), 'jamesallendonnelly-web/factor-heatmap');
  assert.equal(repoOf(''), '');
});

test('the old private repository (factor-heatmap, now Oracle) fails loudly', () => {
  const p = problems({origin: 'https://github.com/jamesallendonnelly-web/factor-heatmap', branch: 'ticker-desk', files: ok}, {branch: 'main'});
  assert.equal(p.length, 2);
  assert.match(p[0], /expected jamesallendonnelly-web\/ticker-desk.*old private repository/);
  assert.match(p[1], /branch is ticker-desk, expected main/);
  assert.equal(problems({origin: 'https://github.com/jamesallendonnelly-web/oracle', branch: 'main', files: ok}).length, 1);
  assert.equal(problems({origin: 'https://github.com/someone-else/ticker-desk', branch: 'main', files: ok}).length, 1);
});

test('a ticker-desk checkout on main passes; a missing file or origin does not', () => {
  assert.deepEqual(problems({origin: 'https://github.com/jamesallendonnelly-web/ticker-desk', branch: 'main', files: ok}, {branch: 'main'}), []);
  assert.match(problems({origin: '', branch: 'main', files: ok})[0], /origin is missing/);
  assert.match(problems({origin: 'https://github.com/jamesallendonnelly-web/ticker-desk', branch: 'main', files: {'research/research.json': false}})[0], /research\.json is missing/);
});

test('the command exits 1 with PREFLIGHT FAILED in a checkout of another repository', () => {
  const d = mkdtempSync(join(tmpdir(), 'preflight-'));
  execFileSync('git', ['init', '-q', '-b', 'ticker-desk', d]);
  execFileSync('git', ['-C', d, 'remote', 'add', 'origin', 'https://github.com/jamesallendonnelly-web/factor-heatmap']);
  mkdirSync(join(d, 'research'));
  writeFileSync(join(d, 'research', 'research.json'), '{}');
  const r = spawnSync(process.execPath, [SCRIPT, d, '--branch', 'main'], {encoding: 'utf8'});
  assert.equal(r.status, 1);
  assert.match(r.stderr, /^PREFLIGHT FAILED: .*expected jamesallendonnelly-web\/ticker-desk/);
});
