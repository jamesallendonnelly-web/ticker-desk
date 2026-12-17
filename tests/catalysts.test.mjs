// Special situations deadlines: which rows fall in the next 14 days
import test from 'node:test';
import assert from 'node:assert/strict';
import {upcoming, merge, alertText} from '../scripts/catalysts.mjs';

const CAL = [['Date', 'Ticker', 'Event', 'Why it matters', 'Status', 'Next 14 days?', 'Date confirmed at'],
  ['2026-12-03', 'IP / DS Smith', 'Record date', '', '', '', ''],          // past
  ['2026-12-17', 'SANG', 'Close', '', '', '', ''],                         // today
  ['2026-12-29', 'SEER', 'Tender expiry (odd lots first)', '', '', '', ''],
  ['2026-12-31', 'BHF', 'Outside date', '', 'Completed', '', ''],          // done
  ['2027-01-01', 'XYZ', 'Vote', '', '', '', ''],                           // 15 days out
  ['Feb-Mar 2027', 'WW', 'Q4 results', '', '', '', '']];                   // not a date
const TRK = [['Rank', 'Ticker', 'Next catalyst', 'Catalyst date'], ['1', 'SEER', 'Tender', '2026-12-29'], ['2', 'RGS', 'Demerger', '2026-12-20 (expected)']];

test('only open dates from today through 14 days out', () => {
  assert.deepEqual(upcoming(CAL, '2026-12-17').map(x => x.ticker), ['SANG', 'SEER']);
  assert.deepEqual(upcoming(TRK, '2026-12-17', 14, {dateCol: 'Catalyst date', eventCol: 'Next catalyst'}).map(x => x.date), ['2026-12-29', '2026-12-20']);
  assert.deepEqual(upcoming([['No date column'], ['x']], '2026-12-17'), []);
});
test('calendar and tracker merge without repeats, by date', () => {
  const m = merge(upcoming(CAL, '2026-12-17'), upcoming(TRK, '2026-12-17', 14, {dateCol: 'Catalyst date', eventCol: 'Next catalyst'}));
  assert.deepEqual(m.map(x => x.ticker + ' ' + x.date), ['SANG 2026-12-17', 'RGS 2026-12-20', 'SEER 2026-12-29']);
  assert.match(alertText(m), /^Thu, Dec 17: SANG, Close\nSun, Dec 20: RGS, Demerger\nTue, Dec 29: SEER, Tender expiry/);
});
