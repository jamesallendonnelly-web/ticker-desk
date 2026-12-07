// Berkshire's group model: underwriting, investment income and the operating businesses each on their own driver
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {computeCtx} from '../public/js/compute.js';
import {groupInputs} from '../public/js/forecast.js';

const brk = () => ({...JSON.parse(readFileSync(new URL('./fixtures/fc-BRK.json', import.meta.url), 'utf8')), filings: [], problems: []});

test('a group that is mostly not insurance gets estimates that tie, with no investment gains', () => {
  const ctx = computeCtx(brk(), {view: '5y'});
  assert.equal(ctx.fc?.kind, 'grp', ctx.fcWhy);
  const m = ctx.m, est = m.estPeriods.map(x => x.key);
  assert.ok(est.length >= 5);
  for (const k of est) {
    assert.ok(Math.abs(m.lines.balanceCheck[k].v) < 1, 'balance ' + k);
    assert.ok(Math.abs(m.lines.cashCheck?.[k]?.v ?? 0) < 1, 'cash ' + k);
  }
  for (const a of ctx.fc.aPer.slice(1)) {
    const k = a.key, L = n => m.lines[n]?.[k]?.v;
    // pretax = revenue − costs + equity-method earnings (no gains in estimate years)
    assert.ok(Math.abs(L('pretax') - (L('revenue') - L('opex') + L('equityIncome'))) < 1, 'pretax ' + k);
    assert.equal(m.lines.fc_gains[k].v, 0);
    // revenue = premiums + investment income + the operating businesses' revenue
    assert.ok(Math.abs(L('revenue') - L('premiumsEarned') - L('fc_invIncome') - L('fc_opsRevenue')) < 1, 'revenue ' + k);
    // EPS on the share count the reported EPS implies (Berkshire's Class B equivalents on the live page)
    assert.ok(L('eps') > 0 && Math.abs(L('eps') * L('sharesDiluted') / L('netIncome') - 1) < 1e-6, 'EPS ' + k);
  }
});

test('the group balance sheet reads the segment note by group, summed across groups', () => {
  const row = (c, name, v) => ({c, role: 'seg', name, m: name, Q: {'2026-09-30': v}});
  const seg = {prod: {rows: [row('CashAndCashEquivalentsAtCarryingValue', 'Ins', 36), row('CashAndCashEquivalentsAtCarryingValue', 'Rail', 5), row('USTreasuryBills', 'Ins', 337),
    row('EquitySecuritiesFvNi', 'Ins', 335), row('DebtAndCapitalLeaseObligations', 'Ins', 46), row('DebtAndCapitalLeaseObligations', 'Rail', 85),
    {c: 'InvestmentIncomeInterestDividendAndOther', role: 'seg', name: 'Ins', Q: {'2025-12-31': 6, '2026-03-31': 5, '2026-06-30': 6, '2026-09-30': 5.5, '2025-09-30': 9}}]},
    main: {rows: [row('USTreasuryBills', 'Ins', 337)]}};   // the same row in another block counts once
  const g = groupInputs(seg), b = g.bal('2026-09-30');
  assert.equal(b.liquid, 378); assert.equal(b.equities, 335); assert.equal(b.debt, 131);
  assert.equal(g.invLTM('2026-09-30'), 22.5);
  assert.equal(groupInputs({main: {rows: [row('CashAndCashEquivalentsAtCarryingValue', 'A', 1)]}}), null);
});
