// Balances some filers give only in the 10-K, and preferred stock carried inside paid-in capital (American Express)
import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import zlib from 'node:zlib';
import {parseCompanyFacts} from '../public/js/sec.js';
import {buildModel} from '../public/js/model.js';

const raw = () => JSON.parse(zlib.gunzipSync(fs.readFileSync(new URL('./fixtures/sec-JPM.json.gz', import.meta.url))));
const v = (m, l, k) => m.lines[l]?.[k];

test('goodwill missing from the 10-Qs takes the last 10-K figure, marked; a 10-K without it ends the carry', () => {
  const f = raw(), gw = f.facts['us-gaap'].Goodwill.units.USD;
  f.facts['us-gaap'].Goodwill.units.USD = gw.filter(e => e.form !== '10-Q');
  const m = buildModel(parseCompanyFacts(f), {});
  const fy = m.annual.filter(a => !a.est).at(-1), q = m.quarters.find(x => !x.est && x.end > fy.end);
  assert.ok(q, 'a quarter after the last 10-K');
  assert.equal(v(m, 'goodwill', q.key).v, v(m, 'goodwill', fy.key).v);
  assert.equal(v(m, 'goodwill', q.key).carried, fy.end);
  assert.ok(v(m, 'tce', q.key).v < v(m, 'equity', q.key).v - v(m, 'goodwill', q.key).v + 1);
});

test('preferred at a nominal par is valued at shares × liquidation preference', () => {
  const f = raw(), g = f.facts['us-gaap'];
  const fyEnd = g.Goodwill.units.USD.filter(e => e.form === '10-K').map(e => e.end).sort().at(-1);
  const filed = g.Goodwill.units.USD.filter(e => e.form === '10-K' && e.end === fyEnd)[0];
  const fact = val => ({...filed, val});
  g.PreferredStockValue = {units: {USD: [fact(0)]}};
  for (const t of ['PreferredStockValueOutstanding', 'PreferredStockIncludingAdditionalPaidInCapitalNetOfDiscount', 'PreferredStockIncludingAdditionalPaidInCapital']) delete g[t];
  g.PreferredStockSharesOutstanding = {units: {shares: [fact(1600)]}};
  g.PreferredStockRedemptionPricePerShare = {units: {'USD/shares': [fact(1e6)]}};
  const m = buildModel(parseCompanyFacts(f), {});
  const fy = m.annual.find(a => a.end === fyEnd);
  assert.equal(v(m, 'preferred', fy.key).v, 1.6e9);
  assert.equal(v(m, 'preferred', fy.key).basis, 'liquidation');
  assert.equal(v(m, 'commonEquity', fy.key).v, v(m, 'equity', fy.key).v - 1.6e9);
});
