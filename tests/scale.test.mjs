// Figures a company filed at the wrong scale (trimmed from the real SEC companyfacts files).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import zlib from 'node:zlib';
import {parseCompanyFacts, detectSplits} from '../public/js/sec.js';

const load = n => JSON.parse(zlib.gunzipSync(fs.readFileSync(new URL(`./fixtures/sec-${n}-scale.json.gz`, import.meta.url))));

test('QURE: EPS re-filed at 1,000x in later 10-Ks keeps the first-filed scale', () => {
  const p = parseCompanyFacts(load('QURE'));
  assert.equal(p.data.epsDiluted.FY2017.v, -2.94);      // the 2020 10-K re-filed it as -2940
  assert.equal(p.data.epsDiluted.FY2018.v, -2.34);
  assert.equal(p.data.epsDiluted['Q1-2018'].v, -0.59);
});

test('QURE: EPS only ever filed at 1,000x is divided back, checked against net income, and listed', () => {
  const p = parseCompanyFacts(load('QURE'));
  const c = p.data.epsDiluted['Q1-2019'];
  assert.ok(Math.abs(c.v - -0.74) < 1e-9, String(c.v));
  assert.ok(p.held.some(h => h.line === 'epsDiluted' && h.key === 'Q1-2019' && h.fixed && h.was === -740));
});

test('ALLY: shares re-filed in thousands are not a 1,000-for-1 split; the real 310-for-1 split still is', () => {
  const f = load('ALLY');
  const sp = detectSplits(f.facts);
  assert.ok(sp.every(s => s.factor === 310), JSON.stringify(sp));
  const p = parseCompanyFacts(f);
  assert.equal(p.data.sharesDiluted.FY2015.v, 482873000);  // not 482.9 billion
});

test('CVNA: redeemable preferred units under a custom tag are worked out from the tagged total, so 2016 balances', () => {
  const p = parseCompanyFacts(load('CVNA'));
  const k = 'FY2016', te = p.data.tempEquity[k];
  assert.equal(te.c, true);
  assert.equal(te.v, 250972000);
  assert.equal(p.data.liabilities[k].v + p.data.equityTotal[k].v + te.v, p.data.assets[k].v);
});

test('KSS: gross profit not re-filed after revenue was restated is rebuilt as revenue − cost of revenue', () => {
  const p = parseCompanyFacts(load('KSS'));
  const g = p.data.grossProfit.FY2016;
  assert.equal(p.data.revenue.FY2016.v, 19681000000);     // 2019 10-K, with other revenue
  assert.equal(g.v, 19681000000 - 11944000000);
  assert.equal(g.c, true);
  assert.ok(p.held.some(h => h.line === 'grossProfit' && h.key === 'FY2016' && h.fixed && h.was === 6742000000));
});

test('RYN: a split is dated by the first filing on the new scale, so counts re-filed after it are not adjusted twice', () => {
  const f = load('RYN');
  assert.deepEqual(detectSplits(f.facts).map(s => [s.factor, s.after]), [[1.5, '2011-10-28']]);
  const p = parseCompanyFacts(f);
  assert.equal(p.data.sharesDiluted['Q1-2011'].v, 124295459);   // re-filed April 2012, after the August 2011 split
  assert.equal(p.data.epsDiluted['Q1-2011'].v, 0.47);
});

test('NRP: unit counts filed in thousands are multiplied back; diluted EPS ties to the diluted numerator', () => {
  const p = parseCompanyFacts(load('NRP'));
  assert.equal(p.data.sharesDiluted['Q3-2022'].v, 19718000);
  assert.ok(p.held.some(h => h.line === 'sharesDiluted' && h.key === 'Q3-2022' && h.fixed && h.was === 19718));
  assert.ok(Math.abs(p.data.epsDiluted['Q3-2021'].v - 1.1) < 1e-9);  // filed as 1100 with the count in thousands
  const k = 'FY2021', n = p.data.netIncomeDiluted[k].v;
  assert.equal(n, 106724000);                                       // preferred distributions added back
  assert.ok(Math.abs(p.data.epsDiluted[k].v * p.data.sharesDiluted[k].v / n - 1) < 0.01);
});

test('PLBY: a balance sheet replaced after the merger drops the old equity total; both temporary equity parts count', () => {
  const p = parseCompanyFacts(load('PLBY'));
  assert.equal(p.data.equityTotal.FY2020, undefined);              // the shell company's figure, never re-filed
  assert.equal(p.data.equity.FY2020.v, 83019000);
  const k = 'FY2024', te = p.data.tempEquity[k];
  assert.equal(te.v, 23861000 - 208000);
  assert.ok(Math.abs(p.data.liabilities[k].v + p.data.equity[k].v + te.v - p.data.assets[k].v) < 1e6);
});

test('ALLY: Q4 is the year less three quarters when Q4 alone was tagged before preferred dividends', () => {
  const p = parseCompanyFacts(load('ALLYQ'));
  const q = ['Q1-2015', 'Q2-2015', 'Q3-2015', 'Q4-2015'].map(k => p.data.netIncome[k].v);
  assert.equal(q[3], -952000000);
  assert.equal(q.reduce((a, b) => a + b, 0), p.data.netIncome.FY2015.v);
});

test('VMC: gains on selling assets count against EBIT above gross profit', () => {
  const p = parseCompanyFacts(load('VMC'));
  const k = 'Q1-2014';
  assert.equal(p.data.gainOnSale[k].v, 236364000);
  assert.ok(p.data.opIncome[k].v <= p.data.grossProfit[k].v + p.data.gainOnSale[k].v);
});

test('CRON: balance sheets keep to the currency total assets were filed in, so CAD years balance', () => {
  const p = parseCompanyFacts(load('CRON'));
  const a = p.data.assets.FY2017, l = p.data.liabilities.FY2017, e = p.data.equity.FY2017;
  assert.equal(a.cur, 'CAD'); assert.equal(l.cur, 'CAD'); assert.equal(e.cur, 'CAD');
  assert.equal(a.v, l.v + e.v);
});

test('KSS: a share count filed in millions (158) is put back on the scale of the other filings', () => {
  const p = parseCompanyFacts(load('KSS2'));
  assert.equal(p.data.sharesDiluted.FY2019.v, 158e6);
});

test('CLPT: a later re-filing of EPS as zero keeps the non-zero figure first filed', () => {
  const p = parseCompanyFacts(load('CLPT'));
  assert.equal(p.data.epsDiluted['Q3-2014'].v, -0.06);
});

test('GFL: the diluted numerator takes off preferred dividends when that is what EPS × shares ties to', () => {
  const p = parseCompanyFacts(load('GFL'));
  const d = p.data;
  assert.equal(d.prefDiv.FY2024.v, 80.3e6);
  assert.equal(d.netIncomeDiluted.FY2024.v, d.netIncome.FY2024.v - d.prefDiv.FY2024.v);
  assert.ok(Math.abs(d.epsDiluted.FY2024.v * d.sharesDiluted.FY2024.v / d.netIncomeDiluted.FY2024.v - 1) < 0.02);
});

test('AMZN: the 2022 20-for-1 split found from two sets of re-filings is one split, not 400x', () => {
  const p = parseCompanyFacts(load('AMZN'));
  assert.deepEqual(p.splits.map(s => [s.factor, s.after]), [[20, '2022-07-29']]);
  assert.ok(Math.abs(p.data.sharesDiluted.FY2019.v / 1e6 - 10080) < 1);   // 504M pre-split (2019 10-K) × 20
  assert.ok(Math.abs(p.data.epsDiluted.FY2019.v - 23.01 / 20) < 0.001);
});
