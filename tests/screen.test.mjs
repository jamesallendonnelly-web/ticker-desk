import test from 'node:test';
import assert from 'node:assert/strict';
globalThis.window ??= {addEventListener() {}};
globalThis.localStorage ??= {getItem: () => null, setItem() {}, removeItem() {}};
const {passes} = await import('../public/js/screen.js');

const y = 2026;
const row = (t, s) => ({t, name: t + ' Inc', s: {k: 'std', sic: 5331, yrs: [2025, 2026, 2027], m: {pe: [10, 12, 9], ev: [6, 7, 5]}, lev: {label: 'Net debt / EBITDA', unit: 'x', vals: [1, 2, 1.5]}, ret: 0.18, g: 0.05, ...s}});

test('screen filters: text, division and limits', () => {
  const r = row('KSS');
  assert.ok(passes(r, {}, y));
  assert.ok(passes(r, {q: 'kss'}, y));
  assert.ok(!passes(r, {q: 'amzn'}, y));
  assert.ok(passes(r, {div: 'retail trade'}, y));
  assert.ok(!passes(r, {div: 'finance'}, y));
  assert.ok(passes(r, {pe: '12x'}, y) && !passes(r, {pe: '11'}, y));
  assert.ok(passes(r, {mm: '7'}, y) && !passes(r, {mm: '6.5'}, y));
  assert.ok(passes(r, {ret: '15%'}, y) && !passes(r, {ret: '20'}, y));
  assert.ok(passes(r, {g: '5'}, y) && !passes(r, {g: '6%'}, y));
  assert.ok(passes(r, {lev: '2'}, y) && !passes(r, {lev: '1.9'}, y));
  // a limit leaves out a row without the figure (a loss, or a capital ratio for leverage)
  assert.ok(!passes(row('X', {m: {pe: [null, -3, null], ev: [6, 7, 5]}}), {pe: '20'}, y));
  assert.ok(!passes(row('B', {k: 'bank', lev: {label: 'CET1', unit: 'p', vals: [0.12, 0.12, 0.12]}, m: {pe: [10, 10, 10], tbv: [1.2, 1.3, 1.4]}}), {lev: '5'}, y));
  assert.ok(passes(row('B', {k: 'bank', m: {pe: [10, 10, 10], tbv: [1.2, 1.3, 1.4]}}), {mm: '1.5'}, y));
});
