// The home page's watchlist: figures read from the built pages' index without opening each page
import test from 'node:test';
import assert from 'node:assert/strict';
import {watchSummary, nextResults, newSince} from '../public/js/watch.js';

test('LTM EPS from the last four quarters, else the latest year', () => {
  const stm = {currency: 'USD', annual: [{key: 'FY2025', end: '2025-12-31'}], quarters: ['Q4-2025:2025-12-31', 'Q1-2026:2026-03-31', 'Q2-2026:2026-06-30', 'Q3-2026:2026-09-30'].map(x => ({key: x.split(':')[0], end: x.split(':')[1]})),
    data: {epsDiluted: {FY2025: {v: 7}, 'Q4-2025': {v: 1.95}, 'Q1-2026': {v: 2.78}, 'Q2-2026': {v: 5.75}, 'Q3-2026': {v: 1.89}}}};
  assert.equal(watchSummary({stm}).eps, 12.37);
  delete stm.data.epsDiluted['Q1-2026'];
  assert.equal(watchSummary({stm}).eps, 7);
});

test('next results a year after last year\'s matching release', () => {
  const res = ['2025-02-06', '2025-05-01', '2025-07-31', '2025-10-30', '2026-02-05', '2026-04-29', '2026-07-30', '2026-10-29'];
  assert.equal(nextResults(res, '2026-12-07').date, '2027-02-04');
  assert.equal(nextResults(['2026-10-29'], '2026-12-07').date, '2027-01-28');
  assert.equal(nextResults([], '2026-12-07'), null);
});

test('new filings since the last look', () => {
  assert.equal(newSince([['8-K', '2026-12-04'], ['10-Q', '2026-10-30']], '2026-11-01'), 1);
  assert.equal(newSince([['8-K', '2026-12-04']], null), 0);
});
