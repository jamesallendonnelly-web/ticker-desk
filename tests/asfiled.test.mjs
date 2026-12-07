// Every filed version: the statements can show each restated figure as the company first filed it
import test from 'node:test';
import assert from 'node:assert/strict';
import {firstReported} from '../public/js/ui.js';

test('as first reported is the value before the earliest restatement of that period', () => {
  const m = {annual: [{key: 'FY2011', fy: 2011, start: '2011-01-01', end: '2011-12-31'}], quarters: [{key: 'Q1-2011', q: 1, fy: 2011, end: '2011-03-31'}],
    restated: [{line: 'revenue', changes: [
      {start: '2011-01-01', end: '2011-03-31', from: 9857, to: 13185, filed: '2013-01-30'},
      {start: '2011-01-01', end: '2011-12-31', from: 48077, to: 50000, filed: '2014-01-31'},
      {start: '2011-01-01', end: '2011-12-31', from: 47000, to: 48077, filed: '2013-01-30'}]}]};
  assert.deepEqual(firstReported(m, 'revenue', 'Q1-2011'), {v: 9857, to: 13185, filed: '2013-01-30', n: 1});
  const y = firstReported(m, 'revenue', 'FY2011');
  assert.equal(y.v, 47000); assert.equal(y.filed, '2013-01-30'); assert.equal(y.n, 2);
  assert.equal(firstReported(m, 'netIncome', 'FY2011'), null);
});
