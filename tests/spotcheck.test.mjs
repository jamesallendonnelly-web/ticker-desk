import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {spotOf, spotKpi} from '../public/js/guidance.js';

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

test('a retail KPI cell is marked checked only for the same quarter, field, source date and value', () => {
  const comps = {v: 0.012, src: {kind: 'release', date: '2026-11-24'}};
  assert.ok(spotKpi(SPOT.KSS, '3Q26', 'comps', comps));
  assert.equal(spotKpi(SPOT.KSS, '2Q26', 'comps', comps), null);
  assert.equal(spotKpi(SPOT.KSS, '3Q26', 'comps', {...comps, v: 0.013}), null);
  assert.equal(spotKpi(SPOT.KSS, '3Q26', 'comps', {...comps, src: {date: '2026-12-03'}}), null, 'another source');
  assert.ok(spotKpi(SPOT.WRBY, '3Q26', 'stores', {n: 364, src: {date: '2026-11-05'}}));
  assert.equal(spotKpi(SPOT.WRBY, '3Q26', 'stores', {n: 363, src: {date: '2026-11-05'}}), null);
  assert.equal(spotKpi(SPOT.WRBY, '3Q26', 'stores', null), null);
  for (const [sym, s] of Object.entries(SPOT)) for (const k of s.kpis || []) {
    assert.match(k.date, /^\d{4}-\d{2}-\d{2}$/, sym); assert.match(k.label, /^[1-4]Q\d\d$/, sym);
    assert.ok(['comps', 'stores'].includes(k.field) && Number.isFinite(k.v), sym);
  }
});
