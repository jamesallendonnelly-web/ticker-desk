// Missed-run watch: what counts as late
import test from 'node:test';
import assert from 'node:assert/strict';
import {lateness, WATCH} from '../scripts/runwatch.mjs';

const NOW = Date.parse('2026-12-17T12:00:00Z');
test('on time, late, never run, switched off', () => {
  assert.equal(lateness({state: 'active', last: '2026-12-17T05:00:00Z'}, 10, NOW), null);
  assert.match(lateness({state: 'active', last: '2026-12-16T20:00:00Z'}, 10, NOW), /16 hours ago \(expected within 10\)/);
  assert.match(lateness({state: 'active', last: null}, 10, NOW), /No successful run/);
  assert.match(lateness({state: 'disabled_inactivity', last: '2026-12-17T11:00:00Z'}, 10, NOW), /switched it off \(disabled inactivity\)/);
});
test('the Drive check gets the weekend: Friday to Monday is on time', () => {
  assert.equal(lateness({state: 'active', last: '2026-12-11T11:40:00Z'}, WATCH['ticker-desk-drive.yml'].hours, Date.parse('2026-12-14T12:30:00Z')), null);
});
