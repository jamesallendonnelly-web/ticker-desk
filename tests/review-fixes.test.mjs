// Fixes from the Dec 27 2026 second-opinion review (Gemini 4 Neon, checked by parallel reviewers)
import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import zlib from 'node:zlib';
import {defaultCases} from '../public/js/dcf.js';
import {parseCompanyFacts} from '../public/js/sec.js';
import {buildModel} from '../public/js/model.js';

test('DCF defaults with a pro forma year and no LTM column do not crash (was a ReferenceError)', () => {
  const m = {latestKey: 'FY2025', ltm: null, proForma: {v: 150e6, end: '2025-12-31'},
    allAnnual: [{key: 'FY2024', end: '2024-12-31'}, {key: 'FY2025', end: '2025-12-31'}],
    lines: {revenue: {FY2024: {v: 90e6}, FY2025: {v: 100e6}}, opMargin: {FY2025: {v: 0.1}}}};
  assert.doesNotThrow(() => defaultCases(m, {}));
});

test('ROE is on common equity, the same basis as net income to common and ROTCE', () => {
  const m = buildModel(parseCompanyFacts(JSON.parse(zlib.gunzipSync(fs.readFileSync(new URL('./fixtures/sec-JPM.json.gz', import.meta.url))))), {});
  const k = m.annual.filter(a => !a.est).at(-1).key, v = (l, kk = k) => m.lines[l]?.[kk]?.v;
  assert.ok(v('preferred') > 0, 'JPM has preferred');
  assert.ok(v('commonEquity') < v('equity'));
  const prev = m.annual.filter(a => !a.est).at(-2).key;
  assert.ok(Math.abs(v('avgEquity') - (v('commonEquity') + v('commonEquity', prev)) / 2) < 1);
});
