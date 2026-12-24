// Merger basis: periods labeled, pro forma beside reported, never spliced
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {basisOf, basisSection} from '../public/js/bases.js';

test('Rayonier periods: legacy to 4Q25, combined from 1Q26 with 1Q26 flagged partial', () => {
  assert.equal(basisOf('RYN', {key: 'Q4-2025', end: '2025-12-31'}).label, 'Legacy Rayonier (reported)');
  const q1 = basisOf('RYN', {key: 'Q1-2026', end: '2026-03-31'});
  assert.equal(q1.label, 'Combined (reported)'); assert.match(q1.partial, /two months/);
  assert.equal(basisOf('AXP', {key: 'Q1-2026', end: '2026-03-31'}), null);
});

test('reported sales are added up from the statement quarters, beside the pro forma, in one unit', () => {
  const lines = {revenue: {'Q1-2026': {v: 276.787e6}, 'Q2-2026': {v: 396.479e6}, 'Q3-2026': {v: 565.567e6}, FY2024: {v: 988e6}}};
  const html = basisSection({co: {sym: 'RYN', stm: {currency: 'USD'}}, m: {lines, quarters: []}});
  assert.match(html, /\$1,239M/); assert.match(html, /\$1,312M/); assert.match(html, /94%/);
  assert.doesNotMatch(html, /\$1\.\dB/, 'no billions mixed in');
  assert.equal(basisSection({co: {sym: 'AXP'}, m: {lines}}), '');
});
