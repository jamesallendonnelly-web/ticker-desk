// A year with a quarter missing (Home Depot's page broke on it): the period conventions still build
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {conventions} from '../public/js/periods.js';

test('a fiscal year with a missing quarter does not break the period conventions', () => {
  const ends = ['2024-04-28', '2024-07-28', '2024-10-27', '2025-02-02', '2025-05-04', '2025-08-03', '2025-11-02', '2026-02-01'];
  const annual = [{key: 'FY2024', label: 'FY24', fy: 2024, start: '2024-01-29', end: '2025-02-02'}, {key: 'FY2025', label: 'FY25', fy: 2025, start: '2025-02-03', end: '2026-02-01'}];
  const quarters = ends.map((end, i) => ({key: `Q${i}`, label: `Q${i}`, fy: 2024 + (i >> 2), q: (i % 4) + 1, end,
    start: i ? new Date(Date.parse(ends[i - 1]) + 864e5).toISOString().slice(0, 10) : '2024-01-29'}));
  quarters.splice(1, 1);   // FY2024 Q2 missing: a sparse slot in that year's array
  assert.doesNotThrow(() => conventions({annual, quarters}));
});
