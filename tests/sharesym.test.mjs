import test from 'node:test';
import assert from 'node:assert/strict';

// data.js reads localStorage and fetch at call time only; stub the two lists resolveSym uses
globalThis.fetch = async url => {
  const u = String(url);
  if (u.includes('/data/co/index.json')) return {ok: true, json: async () => ({'BRK.B': {parser: 1}})};
  if (u.includes('tickers')) return {ok: true, json: async () => ({fields: ['cik', 'name', 'ticker', 'exchange'], data: [[1067983, 'Berkshire', 'BRK-B', 'NYSE'], [1067983, 'Berkshire', 'BRK-A', 'NYSE'], [1, 'Turning Point', 'TPB', 'NYSE'], [2, 'Brown-Forman', 'BF-B', 'NYSE']]})};
  return {ok: false, json: async () => ({})};
};
const {canonSym, resolveSym} = await import('../public/js/data.js');

test('share classes: BRK.B, BRK-B, BRK/B, brk b all mean BRK.B', () => {
  for (const s of ['BRK.B', 'BRK-B', 'BRK/B', 'brk b', ' brk-b ']) assert.equal(canonSym(s), 'BRK.B');
  assert.equal(canonSym('TPB'), 'TPB');
  assert.equal(canonSym('HAYPP.ST'), 'HAYPP.ST');
  assert.equal(canonSym('YOU.L'), 'YOU.L');
});

test('BRKB with no separator finds BRK.B; plain tickers stay as they are', async () => {
  assert.equal(await resolveSym('BRKB'), 'BRK.B');
  assert.equal(await resolveSym('BRK-B'), 'BRK.B');
  assert.equal(await resolveSym('BFB'), 'BF.B');
  assert.equal(await resolveSym('TPB'), 'TPB');
  assert.equal(await resolveSym('ZZZZ'), 'ZZZZ');
});
