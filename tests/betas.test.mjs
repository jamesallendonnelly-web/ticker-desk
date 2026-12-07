import test from 'node:test';
import assert from 'node:assert/strict';
import {quarterFF, turns, bankBetas, betaComments} from '../public/js/betas.js';
import {callBetas} from '../scripts/calls.mjs';

// Fed funds: flat at 0.1% through 2021, up to 5.3% by mid 2023, flat, then down to 4.3% by late 2025
const ff = [];
for (let y = 2021; y <= 2026; y++) for (let mo = 1; mo <= 12; mo++) {
  const t = y * 12 + mo, a = 2022 * 12 + 3, b = 2023 * 12 + 7, c = 2024 * 12 + 9, d = 2025 * 12 + 12;
  const v = t < a ? 0.1 : t < b ? 0.1 + 5.2 * (t - a) / (b - a) : t < c ? 5.3 : t < d ? 5.3 - (t - c) / (d - c) : 4.3;
  ff.push([`${y}-${String(mo).padStart(2, '0')}`, +v.toFixed(3)]);
}
const rates = {ff, sep: [[2026, 4.3], [2027, 3.8]], longer: 3.0};

test('quarter fed funds is the average of its three months, as a fraction', () => {
  assert.ok(Math.abs(quarterFF(rates, '2021-06-30') - 0.001) < 1e-9);
  assert.equal(quarterFF(rates, '2030-03-31'), null);
  assert.equal(quarterFF({}, '2021-06-30'), null);
});

test('turns find the low before the hikes and the high before the cuts', () => {
  const xs = [0.001, 0.001, 0.01, 0.03, 0.05, 0.053, 0.053, 0.048, 0.043].map(v => ({ff: v}));
  assert.deepEqual(turns(xs), [1, 6]);   // the last quarter at the low before the move, the last at the peak
});

// A bank whose deposit cost passes on 40% of fed funds moves and loan yield 60%
function bank() {
  const ends = [];
  for (let y = 2021; y <= 2027; y++) for (const md of ['03-31', '06-30', '09-30', '12-31']) ends.push(`${y}-${md}`);
  const quarters = ends.filter(e => e <= '2027-06-30').map((end, i) => ({key: 'q' + i, label: end.slice(0, 7), end, est: end > '2026-09-30'}));
  const lines = {depIntExp: {}, loanIntInc: {}, deposits: {}, loans: {}};
  quarters.forEach((q, i) => {
    if (q.est) return;
    const f = quarterFF(rates, q.end), prev = quarters[i - 1];
    const days = prev ? (Date.parse(q.end) - Date.parse(prev.end)) / 864e5 : 91;
    lines.deposits[q.key] = {v: 1000}; lines.loans[q.key] = {v: 800};
    lines.depIntExp[q.key] = {v: (0.002 + 0.4 * f) * 1000 * days / 365};
    lines.loanIntInc[q.key] = {v: (0.04 + 0.6 * f) * 800 * days / 365};
  });
  return {quarters, lines};
}

test('cycle betas recover what the bank passed on, both ways', () => {
  const b = bankBetas(bank(), rates);
  assert.ok(b && !b.none);
  const up = b.cycles.find(c => c.up), down = b.cycles.find(c => !c.up);
  assert.ok(up && down, 'a hiking and a cutting cycle');
  assert.ok(Math.abs(up.dep - 0.4) < 1e-6 && Math.abs(up.loan - 0.6) < 1e-6);
  assert.ok(Math.abs(down.dep - 0.4) < 1e-6 && Math.abs(down.loan - 0.6) < 1e-6);
});

test('estimates carry the beta forward on the Fed path and are marked as estimates', () => {
  const b = bankBetas(bank(), rates);
  const e = b.rows.filter(r => r.est);
  assert.ok(e.length && e.every(r => r.ffEst && r.depEst && r.loanEst));
  assert.ok(b.est.dep.from.includes('cycle'));
  // fed funds falls toward 3.8% in 2027, so the cost of deposits falls with it
  assert.ok(e.at(-1).dep < b.rows.filter(r => !r.est).at(-1).dep);
});

test('a bank whose filings carry neither line says so', () => {
  const m = bank(); delete m.lines.depIntExp; delete m.lines.loanIntInc;
  assert.equal(bankBetas(m, rates).none, true);
});

test('call betas: kind, range, sense and direction, numbers only', () => {
  const got = callBetas({text: 'We expect our cumulative deposit beta to be 50% to 55% as rates fall. Our loan beta in the prior cycle was 70%.'});
  assert.deepEqual(got[0], {kind: 'deposit', sense: 'expected', cycle: 'cutting', lo: 0.5, hi: 0.55});
  assert.equal(got[1].kind, 'loan'); assert.equal(got[1].sense, 'prior cycle'); assert.equal(got[1].v, 0.7);
  assert.deepEqual(callBetas({text: 'Beta testing went well, up 12% this year.'}), []);
  assert.equal(betaComments([{title: 'Q3', date: '2026-10-20', betas: got}]).length, 2);
});

test('a turn quarter missing the balance borrows the nearest quarter at the same fed funds level, and says so', () => {
  const m = bank();
  const b0 = bankBetas(m, rates), up0 = b0.cycles.find(c => c.up);
  const k = m.quarters.find(q => q.label === up0.from).key;
  delete m.lines.loans[k];   // no average loans at the turn quarter or the one after it
  const up = bankBetas(m, rates).cycles.find(c => c.up);
  assert.ok(Math.abs(up.loan - 0.6) < 1e-6);
  assert.ok(up.loanSpan && up.loanSpan[0] !== up.from);
  assert.equal(up.depSpan, undefined);
});

test('a negative cycle beta is never carried into the estimates', () => {
  const m = bank();
  // loan yield falls as fed funds rises: a mix shift, not pricing
  m.quarters.forEach(q => { if (m.lines.loanIntInc[q.key]) m.lines.loanIntInc[q.key].v = (0.08 - 0.3 * quarterFF(rates, q.end)) * 800 * 91 / 365; });
  const b = bankBetas(m, rates);
  assert.ok(b.cycles.some(c => c.loan < 0));
  assert.ok(b.est.loan.flat && b.est.loan.v === 0);
  const e = b.rows.filter(r => r.est && r.loanEst);
  assert.ok(e.every(r => Math.abs(r.loan - b.rows.filter(x => !x.est).at(-1).loan) < 1e-12));
});

test('call betas: savings-rate betas count as deposit betas, pricing beta on originated yield as loan', () => {
  const got = callBetas({text: 'We cut liquid savings rates again. That brings our cumulative beta to 63%. We are running at our expected 80% pricing beta on originated yield.'});
  assert.deepEqual(got.map(g => [g.kind, g.v]), [['deposit', 0.63], ['loan', 0.8]]);
});
