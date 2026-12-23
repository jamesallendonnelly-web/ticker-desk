import {test} from 'node:test';
import assert from 'node:assert/strict';
globalThis.addEventListener ??= () => {};
const {peersOf, repriced, atYear, median, PEER_V} = await import('../public/js/peers.js');

const pr = (k, sic, mcap, x = {}) => ({v: PEER_V, k, sic, desc: '', cur: 'USD', px: 20, mcap, ev: k === 'std' ? mcap * 1.2 : null, yrs: [2025, 2026, 2027], est: [false, true, true],
  m: {ev: k === 'std' ? [10, 9, 8] : null, tbv: k === 'std' ? null : [2, 1.8, 1.6], pe: [20, 15, 12], dy: [0.02, 0.02, 0.02]}, lev: {label: 'Net debt / EBITDA', unit: 'x', vals: [2, 1.8, 1.5]}, ret: 0.1, g: 0.05, ...x});
const idx = {
  KSS: {name: "Kohl's", pr: pr('std', 5311, 3e9)}, M: {name: "Macy's", pr: pr('std', 5311, 5e9)},
  AMZN: {name: 'Amazon', pr: pr('std', 5961, 2e12)}, CVNA: {name: 'Carvana', pr: pr('std', 5500, 6e10)},
  WRBY: {name: 'Warby Parker', pr: pr('std', 3851, 2e9)}, TPB: {name: 'Turning Point', pr: pr('std', 2100, 1e9)},
  JPM: {name: 'JPMorgan', pr: pr('bank', 6021, 8e11)}, COF: {name: 'Capital One', pr: pr('bank', 6021, 1e11)}, ALLY: {name: 'Ally', pr: pr('bank', 6022, 1e10)},
  V: {name: 'Visa', pr: pr('std', 7389, 6e11)}, ARCC: {name: 'Ares Capital', pr: pr('bdc', null, 1.4e10)}, HTGC: {name: 'Hercules', pr: pr('bdc', null, 3e9)},
  OLD: {name: 'Old layout', pr: {...pr('std', 5311, 1e9), v: PEER_V - 1}},
};

test('peers: the closest industry code first, then wider tiers until there are three', () => {
  const p = peersOf('KSS', idx);
  assert.deepEqual(p.tiers.map(t => t.list.map(x => x.t)), [['M'], ['AMZN', 'CVNA']]);
  assert.match(p.tiers[0].basis, /SIC 5311/);
  assert.match(p.tiers[1].basis, /retail trade/);
});
test('peers: banks only against banks, BDCs against BDCs, older summaries left out', () => {
  assert.deepEqual(peersOf('JPM', idx).tiers.flatMap(t => t.list.map(x => x.t)), ['COF', 'ALLY']);
  assert.deepEqual(peersOf('ARCC', idx).tiers[0].list.map(x => x.t), ['HTGC']);
  assert.ok(!peersOf('KSS', idx).tiers.flatMap(t => t.list).some(x => x.t === 'OLD'));
});
test('peers: no SIC division match across manufacturing; none when nothing is close', () => {
  assert.equal(peersOf('WRBY', idx), null);
  assert.equal(peersOf('V', idx), null);
  assert.equal(peersOf('NOPE', idx), null);
});
test('repriced: multiples move with the price, EV by the change in market cap, the yield inversely', () => {
  const s = repriced(idx.KSS.pr, 30);   // 20 → 30
  assert.equal(s.mcap, 4.5e9);
  assert.equal(s.m.pe[1], 22.5);
  // EV 3.6B + 1.5B = 5.1B; EV/EBITDA scales by 5.1 / 3.6
  assert.ok(Math.abs(s.m.ev[1] - 9 * 5.1 / 3.6) < 1e-9);
  assert.ok(Math.abs(s.m.dy[0] - 0.02 / 1.5) < 1e-12);
  assert.deepEqual(s.lev, idx.KSS.pr.lev);
  assert.equal(repriced(idx.KSS.pr, null), idx.KSS.pr);
  const b = repriced(idx.JPM.pr, 10);
  assert.equal(b.m.tbv[0], 1); assert.equal(b.m.ev, null);
});
test('atYear and median', () => {
  assert.equal(atYear(idx.KSS.pr, idx.KSS.pr.m.pe, 2026), 15);
  assert.equal(atYear(idx.KSS.pr, idx.KSS.pr.m.pe, 2030), null);
  assert.equal(median([3, null, 1, 2]), 2);
  assert.equal(median([4, 1, 3, 2]), 2.5);
  assert.equal(median([]), null);
});

test('peers over time: the last three reported years, oldest first, worked out from the model', async () => {
  const fs = await import('node:fs'), zlib = await import('node:zlib');
  const {parseCompanyFacts} = await import('../public/js/sec.js'), {buildModel} = await import('../public/js/model.js'), {histOf} = await import('../public/js/peers.js');
  const m = buildModel(parseCompanyFacts(JSON.parse(zlib.gunzipSync(fs.readFileSync(new URL('./fixtures/sec-MLM.json.gz', import.meta.url))))), {});
  const h = histOf(m, 'std'), fy = m.allAnnual.filter(a => !a.est).slice(-3);
  assert.deepEqual(h.fy, fy.map(a => a.fy));
  const L = (n, k) => m.lines[n][k].v, k = fy[2].key, p = fy[1].key;
  assert.ok(Math.abs(h.g[2] - (L('revenue', k) / L('revenue', p) - 1)) < 1e-3);
  assert.ok(Math.abs(h.om[2] - L('opIncome', k) / L('revenue', k)) < 1e-3);
  assert.ok(Math.abs(h.fm[2] - L('fcf', k) / L('revenue', k)) < 1e-3);
});
