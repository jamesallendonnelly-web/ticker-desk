import fs from 'node:fs';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {cleanMarket, cleanUrl, mergeMarket} from '../scripts/merge-market.mjs';

test('only plain https source links survive', () => {
  assert.equal(cleanUrl('https://www.federalreserve.gov/x'), 'https://www.federalreserve.gov/x');
  for (const u of ['http://a.com', 'javascript:alert(1)', 'https://1.2.3.4/x', 'https://u:p@a.com', 'https://localhost/x', 'https://a.com:8443/']) assert.equal(cleanUrl(u), null, u);
});

test('a figure with no source is labelled Claude', () => {
  const m = cleanMarket({name: 'X', size: 1e9, growth: 0.05, share: 0.1, claude: ['share'],
    sources: [{what: 'size', url: 'https://a.com/s'}, {what: 'share', url: 'https://a.com/sh'}]});
  assert.deepEqual(m.claude, ['growth', 'share']);
});

test('bad numbers and tickers are dropped', () => {
  const out = mergeMarket([{'V': {markets: [{name: 'Y', size: -5, share: 3, growth: NaN}, {name: 'Z', share: 0.2, sources: [{what: 'share', url: 'https://b.org'}]}]}, '<x>': {markets: [{name: 'A', share: 0.1}]}}]);
  assert.deepEqual(Object.keys(out), ['V']);
  assert.equal(out.V.markets.length, 1);
  assert.deepEqual(out.V.markets[0].claude, []);
});

// A company's own figures link to its SEC filing or its own site. Market size, share and alt data may come from
// any source, so only sites that do nothing but copy company documents (filings, releases, call transcripts) fail.
test('market sources: no copy-site versions of company documents', () => {
  const m = JSON.parse(fs.readFileSync(new URL('../public/market.json', import.meta.url)));
  const copy = u => /(^|\.)(stocktitan\.net|finviz\.com|boardroomalpha\.com|marketscreener\.com)$/.test(u.hostname)
    || /\/(earnings\/)?call-transcripts?\//.test(u.pathname) && !/(^|\.)sec\.gov$/.test(u.hostname);
  const bad = [];
  for (const [t, co] of Object.entries(m)) for (const mk of co.markets || []) for (const s of mk.sources || [])
    if (copy(new URL(s.url))) bad.push(`${t} ${mk.name}: ${s.url}`);
  assert.deepEqual(bad, []);
});
