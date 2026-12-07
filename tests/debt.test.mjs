import test from 'node:test';
import assert from 'node:assert/strict';
import {parseDebtInstance, buildDebt, mergeDebt, trancheName} from '../public/js/debt.js';

const at = '2025-12-31';
const f = (n, v, o = {}) => ({n, v, s: null, e: at, i: true, ax: null, m: null, axn: null, rng: null, u: 'USD', ...o});
const d = (m, n, v, o = {}) => f(n, v, {ax: 'debt', m, axn: 'DebtInstrumentAxis', ...o});

test('weighted average over tranches with amount and rate; type totals and issues kept out', () => {
  const facts = [f('Assets', 100e9), f('LongTermDebt', 3e9),
    d('A5Member', 'LongTermDebt', 1e9), d('A5Member', 'DebtInstrumentInterestRateStatedPercentage', 0.05, {u: 'pure'}), d('A5Member', 'DebtInstrumentMaturityDate', '2030-06-01', {u: null}),
    d('B3Member', 'LongTermDebt', 2e9), d('B3Member', 'DebtInstrumentInterestRateStatedPercentage', 0.03, {u: 'pure'}),
    d('SeniorNotesMember', 'LongTermDebt', 3e9, {axn: 'LongtermDebtTypeAxis'}),
    d('NewNoteMember', 'DebtInstrumentFaceAmount', 5e8, {e: '2025-03-01'}), d('NewNoteMember', 'DebtInstrumentInterestRateStatedPercentage', 0.06, {u: 'pure', e: '2025-03-01'})];
  const b = buildDebt(facts);
  assert.equal(b.rated, 2);
  assert.equal(b.ratedSum, 3e9);
  assert.ok(Math.abs(b.wavg - (0.05 + 2 * 0.03) / 3) < 1e-9);
  assert.equal(b.wavgKind, 'stated');
  assert.equal(b.tranches.find(t => t.m === 'SeniorNotesMember').type, true);
  assert.equal(b.overlap, false);
  assert.equal(b.issues.length, 1);
});

test('coupon ranges only: weighted at range midpoints and labeled as an estimate', () => {
  const facts = [f('Assets', 100e9), f('LongTermDebt', 3e9),
    d('N2021Member', 'LongTermDebt', 1e9), d('N2021Member', 'DebtInstrumentInterestRateStatedPercentage', 0.01, {u: 'pure', rng: 'MinimumMember'}), d('N2021Member', 'DebtInstrumentInterestRateStatedPercentage', 0.03, {u: 'pure', rng: 'MaximumMember'}),
    d('N2022Member', 'LongTermDebt', 2e9), d('N2022Member', 'DebtInstrumentInterestRateStatedPercentage', 0.04, {u: 'pure', rng: 'MinimumMember'}), d('N2022Member', 'DebtInstrumentInterestRateStatedPercentage', 0.05, {u: 'pure', rng: 'MaximumMember'})];
  const b = buildDebt(facts);
  assert.equal(b.wavgKind, 'range midpoint');
  assert.ok(Math.abs(b.wavg - (0.02 + 2 * 0.045) / 3) < 1e-9);
});

test('pensions: funded status, negative when underfunded; outside items listed', () => {
  const facts = [f('Assets', 1e9), f('DefinedBenefitPlanBenefitObligation', 500, {ax: 'plan', m: 'PensionPlansDefinedBenefitMember'}), f('DefinedBenefitPlanFairValueOfPlanAssets', 400, {ax: 'plan', m: 'PensionPlansDefinedBenefitMember'}),
    f('LettersOfCreditOutstandingAmount', 50)];
  const b = buildDebt(facts);
  assert.equal(b.plans[0].funded, -100);
  assert.equal(b.outside[0].label, 'Letters of credit outstanding');
});

test('10-Q replaces the 10-K tranches only when it rates enough of them; ladder stays from the 10-K', () => {
  const k = {at: '2025-12-31', rated: 3, wavgKind: 'stated', tranches: [], ladder: [{label: 'Year 2', v: 1}], plans: [], outside: []};
  const q = {at: '2026-09-30', rated: 4, wavgKind: 'stated', tranches: [1], ladder: [], plans: [], outside: []};
  const m = mergeDebt(k, q);
  assert.equal(m.from, '10-Q'); assert.equal(m.ladder.length, 1); assert.equal(m.annualAt, '2025-12-31');
  assert.equal(mergeDebt(k, {...q, rated: 1}).from, '10-K');
  assert.equal(mergeDebt(k, {...q, wavgKind: 'range midpoint'}).from, '10-K');
});

test('member names spelled in words read as notes', () => {
  assert.equal(trancheName('FivePointSixTwoFivePercentSeniorNotesDueTwentyThirtySixMember'), '5.625% senior notes due 2036');
});

test('instance parser keeps facts on two debt axes, naming the instrument', () => {
  const xml = `<xbrl><context id="c1"><entity><segment><xbrldi:explicitMember dimension="us-gaap:LongtermDebtTypeAxis">us-gaap:SeniorNotesMember</xbrldi:explicitMember><xbrldi:explicitMember dimension="us-gaap:DebtInstrumentAxis">amzn:Notes2021Member</xbrldi:explicitMember></segment></entity><period><instant>2025-12-31</instant></period></context>
  <unit id="usd"><measure>iso4217:USD</measure></unit><us-gaap:LongTermDebt contextRef="c1" unitRef="usd" decimals="-6">15000000000</us-gaap:LongTermDebt></xbrl>`;
  const fs = parseDebtInstance(xml);
  assert.equal(fs.length, 1);
  assert.equal(fs[0].m, 'Notes2021Member'); assert.equal(fs[0].axn, 'DebtInstrumentAxis'); assert.equal(fs[0].u, 'USD');
});
