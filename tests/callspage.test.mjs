// The Calls page: the Coverage scoreboard read from its CSV, the weighted value checked, live distance to the buy level
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {parseCsv, parseScoreboard} from '../scripts/scoreboard.mjs';
import {rowsOf} from '../public/js/calls.js';

const CSV = `Ticker,Price,Downside,Base,Upside,Odds,Weighted value,Buy level,Price vs buy pct,Exp return 12m pct,Exp return 3yr ann pct,Call,Source,Note
ALLY,37.59,37,62,75,25/50/25,59,55,-31.7,,20,Buy,Run 6,"3-year return; downside, small"
BRK B,590.92,427,479,527,25/50/25,478,461,28.2,-14.2,,Hold,Run 6,
BAD,10,5,10,20,25/50/25,99,9,11.1,,,Hold,x,
,,,,,,,,,,,,,
Not yet on the 10% framework (watchlist names with older or no V2 values):,,,,,,,,,,,,,
"ARCC, BXSL, HAYPP",,,,,,,,,,,,,
"Prices: IBKR last trade Dec 29, 2026. Buy level = price at which the weighted return equals the 10% hurdle.",,,,,,,,,,,,,
`;

test('scoreboard: rows, pending names, the price date, and a weighted value that does not add up', () => {
  const s = parseScoreboard(parseCsv(CSV), {title: 'Coverage scoreboard - 2026-12-29'});
  assert.equal(s.rows.length, 3);
  assert.deepEqual(s.rows.map(r => r.t), ['ALLY', 'BRK.B', 'BAD']);
  assert.equal(s.rows[0].note, '3-year return; downside, small');
  assert.deepEqual(s.rows[0].odds, [0.25, 0.5, 0.25]);
  assert.equal(s.rows[0].weightedCalc, 59); assert.equal(s.rows[0].mismatch, false);
  assert.equal(s.rows[0].ret3y, 0.2); assert.equal(s.rows[1].ret12, -0.142);
  assert.equal(s.rows[2].weightedCalc, 11.25); assert.equal(s.rows[2].mismatch, true);
  assert.deepEqual(s.pending, ['ARCC', 'BXSL', 'HAYPP']);
  assert.equal(s.pricesAsOf, 'Dec 29, 2026');
});

test('calls: distance to the buy level from today\'s price where it has come in, most below first', () => {
  const s = parseScoreboard(parseCsv(CSV));
  const rows = rowsOf(s, new Map([['ALLY', {last: 44}]]));
  assert.equal(rows[0].t, 'ALLY'); assert.equal(rows[0].live, true);
  assert.ok(Math.abs(rows[0].vsBuy - (44 / 55 - 1)) < 1e-12);
  const brk = rows.find(r => r.t === 'BRK.B'); assert.equal(brk.live, false); assert.ok(Math.abs(brk.vsBuy - (590.92 / 461 - 1)) < 1e-12);
});

test('buy-level alerts: a close that crossed the buy level, once, and only for a recent close', async () => {
  const {crossings} = await import('../scripts/buyalerts.mjs');
  const D = s => Date.parse(s + 'T21:00:00Z');
  const rows = [{t: 'AAA', buy: 50, call: 'Buy', weighted: 60}, {t: 'BBB', buy: 20}, {t: 'CCC', buy: 10}];
  const closes = {AAA: [[D('2026-12-28'), 51], [D('2026-12-29'), 49.5]], BBB: [[D('2026-12-28'), 19], [D('2026-12-29'), 21]], CCC: [[D('2026-12-28'), 12], [D('2026-12-29'), 11]]};
  const a = crossings(rows, closes, '2026-12-30');
  assert.deepEqual(a.map(x => x.title), ['AAA below its buy level', 'BBB back above its buy level']);
  assert.match(a[0].text, /\$49\.50 on 2026-12-29, under its \$50\.00 buy level \(-1\.0%\)/);
  assert.equal(a[0].key, 'buy:AAA:2026-12-29');
  assert.equal(crossings(rows, closes, '2027-01-01').length, 0, 'a Friday close is not sent again on Sunday');
});
