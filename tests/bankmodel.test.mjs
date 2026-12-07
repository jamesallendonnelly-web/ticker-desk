// Bank model follow-ups: fees on a rolling window, intangible amortization in CET1, the CET1 ratio read from a 10-Q's
// text, the RWA headline, and a quarter's result in a headline not read as guidance. `node --test tests/`
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {buildModel} from '../public/js/model.js';
import {conventions, periodLines} from '../public/js/periods.js';
import {forecast, extend} from '../public/js/forecast.js';
import {cet1FromText, capitalHeadline} from '../public/js/ops.js';
import {extractOutlook} from '../public/js/text.js';

const load = () => JSON.parse(readFileSync(new URL('./fixtures/fc-JPM.json', import.meta.url)));
function run(co, opts = {}) {
  const p = co.stm, cv = conventions(p);
  const m0 = buildModel(p, {years: 60, financial: true}); periodLines(m0, cv);
  const fc = forecast(p, m0, cv, {kind: 'bank', price: co.price.last, cet1: co.cet1, ...opts});
  return {fc, m: buildModel(extend(p, fc), {years: 5, financial: true})};
}
const firstEst = m => m.estQuarters[0].key;

test('fees: a step up in the latest quarter carries into the next estimate', () => {
  const base = run(load());
  const co = load(), lq = co.stm.quarters.at(-1).key;
  co.stm.data.nonIntIncome[lq].v *= 1.2;
  const up = run(co);
  const k = firstEst(base.m), a = base.m.lines.nonIntIncome[k].v, b = up.m.lines.nonIntIncome[k].v;
  // the latest quarter is one of the four in the window, so about a quarter of its 20% shows up
  assert.ok(b / a > 1.03 && b / a < 1.08, `next quarter's fees moved ${(b / a - 1) * 100}%`);
  assert.ok(up.m.lines.nonIntIncome[firstEst(up.m)].v > 0);
});

test('intangible amortization adds to tangible equity: more buybacks, CET1 still held, the balance sheet ties', () => {
  const co = load(), a = run(co), b = run(co, {intangAmortQ: 500e6});
  const sum = (fc, n) => fc.qPer.slice(0, 4).reduce((t, q) => t + (fc.flows[n]?.[q.key] || 0), 0);
  assert.ok(sum(b.fc, 'buybacks') - sum(a.fc, 'buybacks') > 1.5e9, 'about $2B more bought back over four quarters');
  for (const q of b.fc.qPer.slice(0, 4)) assert.ok(Math.abs(b.fc.bal.cet1Ratio[q.key] - 0.14) < 0.002);
  const worst = Math.max(...b.m.estPeriods.map(x => Math.abs(b.m.lines.balanceCheck?.[x.key]?.v ?? 0)));
  assert.ok(worst < 1, 'balance check ' + worst);
});

test('CET1 ratio from a 10-Q that sets its capital table out without tags', () => {
  const cof = 'Our CET1 ratio increased to 13.8% as of September 30, 2026. Table 12: Capital Ratios Common equity Tier 1 capital(1) $ 73,512 13.8 % 4.5 % N/A '
    + 'Tier 1 capital $ 79,018 14.8 % 6.0 % 8.0 %. We are subject to a minimum CET1 capital ratio requirement of 4.5% plus a stress capital buffer.';
  assert.equal(cet1FromText(cof), 0.138);
  assert.equal(cet1FromText('Risk-Based Capital Ratios Common Equity Tier 1 10.5 % 10.5 % 4.5 %'), 0.105);
  assert.equal(cet1FromText('Common equity Tier 1 capital(1) | $ | 73,512 | 13.8 | % | 4.5 | % |\nTier 1 capital | $ | 79,018 | 14.8 | % |'), 0.138);
  assert.equal(cet1FromText('No capital figures here. Tier 1 leverage 9.1%'), null);
});

test('risk-weighted assets are the dollar figure, not the CET1 ratio whose tag contains the words', () => {
  const h = capitalHeadline({date: '2025-12-31', rows: [
    {tag: 'CommonEquityTierOneCapitaltoRiskWeightedAssets', dims: '', v: 0.143, ratio: true},
    {tag: 'RiskWeightedAssets', dims: '', v: 511e9, ratio: false}]});
  assert.equal(h.rwa.v, 511e9);
  assert.equal(capitalHeadline({date: '2025-12-31', rows: [{tag: 'CommonEquityTierOneCapitaltoRiskWeightedAssets', dims: '', v: 0.143, ratio: true}]}).rwa, null);
});

test('a quarter\'s EPS in a guidance headline is a result, not guidance', () => {
  const o = extractOutlook('AMERICAN EXPRESS RAISES FY 2026 REVENUE GROWTH GUIDANCE TO 10% Q2 EARNINGS PER SHARE OF $4.53 ROSE 11%\n\nWe expect full-year 2026 EPS of $17.30 to $17.90.', '2026-07-24');
  const eps = o.items.filter(i => i.metric === 'eps');
  assert.deepEqual(eps.map(i => [i.low, i.high]), [[17.3, 17.9]]);
});
