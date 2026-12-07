import test from 'node:test';
import assert from 'node:assert/strict';
import {oneOffSeries} from '../public/js/forecast.js';

test('one-off cost lines by label, a line restated under a new tag counted once', () => {
  const asRep = {is: {rows: [
    {key: 'a', label: 'Acquisition and integration expenses'},
    {key: 'b', label: 'Acquisition, divestiture and integration expenses'},
    {key: 'c', label: 'Selling, general and administrative expenses'}],
    vals: {a: {FY2022: 9.1}, b: {FY2022: 9.1, 'Q3-2026': 84}, c: {FY2022: 400}}}};
  const s = oneOffSeries(asRep, {oneOffs: ['acquisition.*integration']});
  assert.deepEqual(s, {FY2022: 9.1, 'Q3-2026': 84});
  assert.equal(oneOffSeries(asRep, {}), null);
});
