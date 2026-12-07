import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import {tagsFor, tagRuns, TAG_OVERRIDES} from '../public/js/tagmap.js';
import {parseCompanyFacts} from '../public/js/sec.js';

const fx = f => JSON.parse(gunzipSync(readFileSync(new URL('./fixtures/' + f, import.meta.url))));

test('tagsFor puts a company\'s own tags first and keeps the rest in order', () => {
  TAG_OVERRIDES[999] = {sga: {tags: ['GeneralAndAdministrativeExpense'], why: 'test'}};
  try {
    assert.deepEqual(tagsFor('sga', ['SellingGeneralAndAdministrativeExpense', 'GeneralAndAdministrativeExpense'], 999), ['GeneralAndAdministrativeExpense', 'SellingGeneralAndAdministrativeExpense']);
    assert.deepEqual(tagsFor('sga', ['A', 'B'], 1), ['A', 'B']);
  } finally { delete TAG_OVERRIDES[999]; }
});

test('tagRuns groups the years each tag filled, in time order', () => {
  const r = parseCompanyFacts(fx('sec-KSS-scale.json.gz'));
  const keys = r.annual.map(a => a.key), runs = tagRuns(r.src, 'revenue', keys);
  assert.ok(runs.length >= 2, 'KSS moved from SalesRevenueNet to the ASC 606 revenue tag');
  assert.equal(runs[0].tag, 'us-gaap:SalesRevenueNet');
  assert.equal(runs[runs.length - 1].tag, 'us-gaap:RevenueFromContractWithCustomerExcludingAssessedTax');
  assert.equal(runs.reduce((s, x) => s + x.n, 0), keys.filter(k => r.src.c.revenue[k] != null).length);
});

test('an override changes which tag the parser reads for that company only', () => {
  const j = fx('sec-KSS-scale.json.gz'), base = parseCompanyFacts(j), keys = base.annual.map(a => a.key);
  TAG_OVERRIDES[+j.cik] = {revenue: {tags: ['RevenueFromContractWithCustomerExcludingAssessedTax'], why: 'test'}};
  try {
    const r = parseCompanyFacts(j), runs = tagRuns(r.src, 'revenue', keys);
    assert.equal(runs[runs.length - 1].tag, 'us-gaap:RevenueFromContractWithCustomerExcludingAssessedTax');
    assert.deepEqual(r.annual.map(a => a.key), keys);
  } finally { delete TAG_OVERRIDES[+j.cik]; }
  const again = parseCompanyFacts(fx('sec-CVNA.json.gz'));
  assert.ok(again.ok);
});
