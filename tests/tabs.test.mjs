// The company page: worked out once (compute.js, in a background worker) and drawn one tab at a time (docs/tabs.md).
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync, readdirSync} from 'node:fs';
import {computeCtx} from '../public/js/compute.js';

const fx = n => JSON.parse(readFileSync(new URL(`./fixtures/fc-${n}.json`, import.meta.url), 'utf8'));
const src = f => readFileSync(new URL(`../public/js/${f}`, import.meta.url), 'utf8');
// the company page: the router and render in app.js, each tab's sections in its own module (docs/tabs.md)
const page = () => ['app.js', 'ui.js', 'state.js', 'tab-overview.js', 'tab-financials.js', 'tab-valuation.js', 'tab-industry.js', 'tab-research.js', 'tab-sources.js'].map(src).join('\n');

test('the figures for a page are worked out without a page, and can be handed back from a worker', () => {
  for (const n of ['WRBY', 'JPM', 'PGR', 'ARCC']) {
    const f = fx(n), co = {...f, filings: [], problems: []};
    const ctx = computeCtx(co, {view: '5y'});
    assert.ok(ctx.m && ctx.mv && Array.isArray(ctx.checks), n);
    const {co: _, ...rest} = ctx;
    assert.doesNotThrow(() => structuredClone(rest), n);   // nothing a worker can't send (no functions)
  }
});

test('your forecast and DCF edits come in as inputs, not read from storage', () => {
  const f = fx('WRBY'), co = {...f, filings: [], problems: []};
  const a = computeCtx(co, {view: '5y'}), b = computeCtx(co, {view: '5y', dcfEdits: {b: {g1: 0.31}}});
  assert.ok(a.dc && b.dc);
  assert.equal(b.dc.cases.b.g1, 0.31);
  assert.notEqual(a.dc.cases.b.g1, 0.31);
});

test('the worker\'s modules never touch the page, storage or the network', () => {
  const seen = new Set(), todo = ['worker.js'];
  while (todo.length) { const f = todo.pop(); if (seen.has(f)) continue; seen.add(f);
    const s = src(f);
    for (const m of s.matchAll(/^import [^;]*? from '\.\/([\w.]+)';/gm)) todo.push(m[1]);
    assert.doesNotMatch(s.replace(/\/\/.*$/gm, ''), /\b(document\.|localStorage|sessionStorage|indexedDB|fetch\()/, `${f} touches the page, storage or network`);
  }
  assert.ok(seen.has('compute.js') && seen.has('model.js'));
});

test('six tabs, each section on one of them, and the page draws only the open tab', () => {
  const app = src('app.js');
  const tabs = app.match(/export const TABS = \[([\s\S]*?)\];/)[1];
  assert.deepEqual([...tabs.matchAll(/\['(\w+)'/g)].map(m => m[1]), ['overview', 'financials', 'valuation', 'industry', 'research', 'sources']);
  const secs = app.slice(app.indexOf('function sectionsOf('), app.indexOf('const tabOfSec'));
  for (const t of [...secs.matchAll(/S\('(\w+)'/g)].map(m => m[1])) assert.ok(tabs.includes(`'${t}'`), t);
  // price chart first, research near the end (CLAUDE.md, page order)
  const ids = [...secs.matchAll(/\['(\w+)', '[^']+'\]/g)].map(m => m[1]);
  assert.equal(ids[0], 'snap'); assert.equal(ids[1], 'cs');
  assert.ok(ids.indexOf('mine') > ids.indexOf('dcf'));
});

test('every module is in the offline shell', () => {
  const sw = readFileSync(new URL('../public/sw.js', import.meta.url), 'utf8');
  for (const f of readdirSync(new URL('../public/js/', import.meta.url))) if (f.endsWith('.js')) assert.ok(sw.includes(`'/js/${f}'`), f);
});

test('the capital structure keeps its explanations behind the labels, not as footnotes', () => {
  const app = src('tab-overview.js');
  const cs = app.slice(app.indexOf('function capStructSection('), app.indexOf('function keyFinancials('));
  for (const t of ['Treasury stock method', 'operating leases left out', 'matched with EBITDAR', 'company\'s own diluted count'])
    assert.ok(cs.includes(t), t);
  assert.doesNotMatch(cs, /class="formula"/);
  assert.match(cs, /tipd\(/);
  // one column, today's figures: the multiples by year moved to the header
  assert.doesNotMatch(cs, /yearMultiples|tr class="mx"/);
});

test('the header carries the multiples by year with a CY/FY switch and the leverage limit', () => {
  const app = page();
  const h = app.slice(app.indexOf('function headTable('), app.indexOf('function wireHead('));
  assert.match(h, /data-hb/);
  // a December year end shows no switch (calendar and fiscal years are the same), a label in its place
  assert.match(h, /FY = CY \(Dec year end\)/);
  assert.match(h, /!cal && basis === 'cy'/);
  assert.match(h, /class="lim"/);
  assert.match(app, /\$\{full \? headTable\(ctx\) : ''\}/);
});
