// The fully diluted share check: a gap that the other share classes (Up-C LLC units, which the company leaves
// out of diluted EPS) account for is expected and passes with a note; any other gap still flags.
import test from 'node:test';
import assert from 'node:assert/strict';
import {buildFdso} from '../public/js/fdso.js';
import {runChecks} from '../public/js/checks.js';

const cap = (b, dil) => ({traded: 'CommonClassAMember', coverDate: '2026-10-29', ratios: {},
  classes: [{cls: 'CommonClassAMember', shares: 140e6}, ...(b ? [{cls: 'CommonClassBMember', shares: b}] : [])],
  diluted: {v: dil, start: '2026-07-01', end: '2026-09-30'}, basic: {v: dil - 2e6}, incremental: 2e6});

test('Up-C units explain the gap', () => {
  const f = buildFdso(cap(60e6, 141e6), 100);
  assert.ok(f.check.diff > 0.3);
  assert.equal(f.check.explained, 'other classes');
  assert.equal(f.flags.length, 0);
  const m = {lines: {}, annual: [], quarters: []};
  const c = runChecks(m, {fdso: f}).find(x => x.id === 'fdso');
  assert.equal(c.status, 'pass');
  assert.match(c.note, /leaves them out of diluted EPS/);
});

test('a gap the other classes do not explain still flags', () => {
  const f = buildFdso(cap(0, 100e6), 100);
  assert.ok(f.check.diff > 0.3);
  assert.equal(f.check.explained, undefined);
  const c = runChecks({lines: {}, annual: [], quarters: []}, {fdso: f}).find(x => x.id === 'fdso');
  assert.equal(c.status, 'flag');
});
