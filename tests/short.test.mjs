import {test} from 'node:test';
import assert from 'node:assert/strict';
globalThis.addEventListener ??= () => {};
const {parseShort} = await import('../public/js/data.js');
const {shortText} = await import('../public/js/tab-overview.js');

// FINRA's consolidated short interest rows as its API returns them (AMZN, Nov 2025 and Nov 2026, shortened)
const rows = [
  {settlementDate: '2025-11-14', currentShortPositionQuantity: 70637204, averageDailyVolumeQuantity: 44704250, daysToCoverQuantity: 1.58},
  {settlementDate: '2026-10-31', currentShortPositionQuantity: 94358323, averageDailyVolumeQuantity: 50000000, daysToCoverQuantity: 1.89},
  {settlementDate: '2026-11-13', currentShortPositionQuantity: 101201166, averageDailyVolumeQuantity: 50099000, daysToCoverQuantity: 2.02},
];

test('short interest: rows sorted oldest first, the latest against the report before, a year earlier and shares out', () => {
  const s = parseShort([rows[2], rows[0], rows[1]]);
  assert.deepEqual(s.map(r => r.date), ['2025-11-14', '2026-10-31', '2026-11-13']);
  const t = shortText(s, 10.6e9);
  assert.match(t, /^Short interest 101\.2M shares on Nov 13, 2026, 1\.0% of shares outstanding, 2\.0 days to cover/);
  assert.match(t, /\+7%<\/span> on the report before/);
  assert.match(t, /\+43%<\/span> on a year earlier \(70\.6M\)/);
  assert.equal(parseShort([]), null);
  assert.equal(parseShort({error: 'x'}), null);
});
