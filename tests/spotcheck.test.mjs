import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {spotOf} from '../public/js/guidance.js';

const SPOT = JSON.parse(readFileSync(new URL('../public/spotcheck.json', import.meta.url)));

test('a guided figure is marked checked only when release, figure, period and range all match', () => {
  const it = {metric: 'revenue', low: 240e9, high: 247e9, period: {label: 'Q4 2026'}};
  assert.ok(spotOf(SPOT.AMZN, '2026-10-29', it));
  assert.equal(spotOf(SPOT.AMZN, '2026-10-29', {...it, period: {label: 'Q4 2025'}}), null, 'the year-early label the spot-check found');
  assert.equal(spotOf(SPOT.AMZN, '2026-07-30', it), null);
  assert.equal(spotOf(SPOT.AMZN, '2026-10-29', {...it, high: 250e9}), null);
  assert.equal(spotOf(null, '2026-10-29', it), null);
});

test('every spot-check entry is complete and holds public figures only', () => {
  for (const [sym, s] of Object.entries(SPOT)) {
    if (sym.startsWith('_')) continue;
    assert.match(s.on, /^\d{4}-\d{2}-\d{2}$/);
    for (const g of s.guidance) {
      assert.match(g.date, /^\d{4}-\d{2}-\d{2}$/); assert.ok(g.metric && g.period, sym);
      assert.ok(Number.isFinite(g.low) && Number.isFinite(g.high) && g.high >= g.low, sym + ' ' + g.metric);
    }
  }
});
