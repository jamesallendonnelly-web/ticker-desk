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

const parse = t => parseCompanyFacts(JSON.parse(zlib.gunzipSync(fs.readFileSync(new URL(`./fixtures/sec-${t}.json.gz`, import.meta.url)))));

test('a June quarter end is Q2 even when the year has only two quarter ends, and no six-month "Q4" is made', () => {
  const p = parse('ALLYQ-scale');
  const jun = p.quarters.find(q => q.end === '2009-06-30');
  assert.ok(jun, 'the June 2009 end is a quarter'); assert.equal(jun.q, 2);
  const dec = p.quarters.find(q => q.end === '2009-12-31');
  if (dec) assert.equal(p.data.netIncome?.[dec.key]?.d, undefined, 'Dec 2009 is not FY minus H1');
});

test('no temporary-equity plug when the balance sheet balances on parent equity', () => {
  const p = parse('TPB');
  for (const k of ['Q1-2020', 'Q2-2020', 'Q3-2020']) assert.equal(p.data.tempEquity?.[k]?.c ? p.data.tempEquity[k].v : undefined, undefined, k);
});

test('alerts: a failed send frees its key so the alert can go again', async () => {
  const {sendAlert} = await import('../lib/alert.js');
  const m = new Map(), kv = {get: async k => m.get(k) ?? null, put: async (k, v) => { m.set(k, v); }, delete: async k => { m.delete(k); }};
  const env = {TD: kv, ALERT_ENDPOINT: 'https://ntfy.sh/td-test'};
  const now = Date.parse('2026-12-27T12:00:00Z');
  const bad = await sendAlert(env, {kind: 'job', key: 'x', title: 't', text: 'a'}, {now, fetchFn: async () => ({ok: false, status: 502})});
  assert.equal(bad.sent, false);
  const good = await sendAlert(env, {kind: 'job', key: 'x', title: 't', text: 'a'}, {now, fetchFn: async () => ({ok: true, status: 200})});
  assert.equal(good.sent, true);
});

test('data functions refuse requests with no sign-in when Access is configured', async () => {
  const {onRequest} = await import('../functions/api/_middleware.js');
  const mk = url => ({request: new Request(url), env: {ACCESS_TEAM: 'team', ACCESS_AUD: 'x'}, data: {}, next: async () => new Response('ok')});
  assert.equal((await onRequest(mk('https://abc.td-a36557b4.pages.dev/api/sec?f=tickers'))).status, 403);
  assert.equal(await (await onRequest(mk('https://abc.td-a36557b4.pages.dev/api/research'))).text(), 'ok', 'research checks itself');
  assert.equal(await (await onRequest({...mk('https://x/api/px?f=rf'), env: {}})).text(), 'ok', 'no Access configured: unchanged');
});

test('DCF discount rate: the 10% hurdle, or a higher cost of equity from the research', () => {
  const m = {latestKey: 'FY2025', ltm: null, allAnnual: [{key: 'FY2025', end: '2025-12-31'}],
    lines: {revenue: {FY2025: {v: 100e6}}, opMargin: {FY2025: {v: 0.1}}}};
  assert.equal(defaultCases(m, {}).b.wacc, 0.10);
  assert.equal(defaultCases(m, {costOfEquity: 0.115}).b.wacc, 0.115);
  assert.equal(defaultCases(m, {costOfEquity: 0.08}).b.wacc, 0.10, 'never below the hurdle');
});
