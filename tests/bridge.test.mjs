import test from 'node:test';
import assert from 'node:assert/strict';
import {epsBridge, bridgeSVG} from '../public/js/bridge.js';

// A small bank: four reported quarters and four estimates, with the company's own adjustments
function model() {
  const ends = ['2025-09-30', '2025-12-31', '2026-03-31', '2026-06-30', '2026-09-30', '2026-12-31', '2027-03-31', '2027-06-30', '2027-09-30'];
  const quarters = ends.map((end, i) => ({key: 'q' + i, label: 'Q' + i, end, est: i >= 5}));
  const lines = {};
  const set = (n, f) => { lines[n] = {}; quarters.forEach((q, i) => { lines[n][q.key] = {v: f(i)}; }); };
  set('nii', i => (100 + i) * 1e6); set('nonIntIncome', () => 30e6); set('nonIntExpense', i => (i >= 5 ? 70 : 72) * 1e6);
  set('provision', i => (i >= 5 ? 22 : 18) * 1e6); set('nco', i => 20e6);
  set('tax', () => 0); set('nciPref', () => 1e6); set('sharesDiluted', i => (i >= 5 ? 9.5 : 10) * 1e6);
  set('pretax', i => lines.nii['q' + i].v + 30e6 - lines.nonIntExpense['q' + i].v - lines.provision['q' + i].v);
  set('tax', i => lines.pretax['q' + i].v * 0.2);
  set('netIncome', i => lines.pretax['q' + i].v * 0.8 - 1e6 + (i === 1 ? 2e6 : 0));   // a discontinued gain in Q1
  set('eps', i => lines.netIncome['q' + i].v / lines.sharesDiluted['q' + i].v);
  set('cash', () => 100e6); set('secTotal', () => 100e6); set('loans', i => (1000 + 10 * i) * 1e6); set('allowance', i => (1000 + 10 * i) * 5e4);
  set('periodDays', () => 91);
  return {quarters, estQuarters: quarters.filter(q => q.est), lines};
}
const adj = {source: 'test', quarters: ['2025-09-30', '2025-12-31', '2026-03-31', '2026-06-30', '2026-09-30'].map((end, i) => ({end, amort: 5, integration: {A: 3}, legal: 0, fdic: 0,
  gain: i === 1 ? -2.5 : 0, gainAT: i === 1 ? -2 : 0, taxImpact: 2 + (i === 1 ? -0.5 : 0), adjNI: 0, adjEps: 0, nco: 20})), ntm: {integration: {q: [3, 1, 1, 1]}}};

test('the steps add up to each total, cent for cent', () => {
  const b = epsBridge(model(), adj);
  assert.ok(b);
  assert.ok(b.drift < 1e-9, 'drift ' + b.drift);
  const ids = b.steps.map(s => s.id);
  assert.deepEqual(ids.filter(id => ['ltm', 'ltmAdj', 'ntmAdj', 'ntm'].includes(id)), ['ltm', 'ltmAdj', 'ntmAdj', 'ntm']);
  // GAAP endpoints are net income over average diluted shares
  assert.ok(Math.abs(b.ltm.gaap - ((101 + 102 + 103 + 104 - 240) * 0.8e6 - 4e6 + 2e6) / 10e6) < 1e-9);
  // the discontinued gain comes out of the LTM base, and the share buyback adds
  assert.ok(b.steps.find(s => s.id === 'gainL').v < 0);
  assert.ok(b.steps.find(s => s.id === 'sh').v > 0);
  // provision above charge-offs in the estimates is a reserve build: it takes away
  assert.ok(b.steps.find(s => s.id === 'res').v < 0);
});

test('no bridge without four estimate quarters or the company adjustments for the LTM quarters', () => {
  const m = model();
  assert.equal(epsBridge({...m, estQuarters: m.estQuarters.slice(0, 2)}, adj), null);
  assert.equal(epsBridge(m, {...adj, quarters: adj.quarters.slice(0, 2)}), null);
});

test('waterfall draws a bar per step, totals from the axis floor', () => {
  const b = epsBridge(model(), adj);
  const {svg, lo} = bridgeSVG(b);
  assert.equal((svg.match(/<rect /g) || []).length, b.steps.length);
  assert.ok(Number.isFinite(lo));
  assert.ok(!/NaN|undefined/.test(svg));
});
