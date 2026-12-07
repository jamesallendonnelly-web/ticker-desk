// Figures and explanations read from filings (public/js/known.js) must say why and link to the filing on sec.gov.
import test from 'node:test';
import assert from 'node:assert/strict';
import {KNOWN} from '../public/js/known.js';
import {runChecks} from '../public/js/checks.js';

test('every known entry has a reason and an https sec.gov link', () => {
  for (const [sym, kinds] of Object.entries(KNOWN)) for (const [kind, rows] of Object.entries(kinds))
    for (const [label, r] of Object.entries(rows)) {
      assert.match(r.src, /^https:\/\/www\.sec\.gov\/Archives\/edgar\/data\/\d+\//, `${sym} ${kind} ${label}`);
      assert.ok(r.why && r.why.length > 20, `${sym} ${kind} ${label}`);
      if (kind === 'eps') assert.ok(Number.isFinite(r.n), `${sym} ${label}`);
      if (kind === 'split') assert.match(label, /^(FY|CY)?\d{2,4} to (FY|CY)?\d{2,4}$/);
    }
});

test('runChecks accepts a sym and survives a company with no known entries', () => {
  const m = {annual: [], quarters: [], lines: {}};
  assert.doesNotThrow(() => runChecks(m, {sym: 'ZZZZ'}));
});
