// James's rule: every time series reads left to right, oldest to newest, with periods as columns.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {periodTable, sortPeriods} from '../public/js/ptable.js';
import {guidanceHistory, guideMatrix} from '../public/js/guidance.js';

const heads = html => [...html.match(/<thead>[\s\S]*?<\/thead>/)[0].matchAll(/<th scope="col"[^>]*>([^<]*)/g)].map(m => m[1]);

test('period tables put periods across, oldest first, whatever order they come in', () => {
  const cols = [{key: 'c', sort: '2026-09-30', label: '3Q26'}, {key: 'a', sort: '2025-12-31', label: '4Q25'}, {key: 'b', sort: '2026-03-31', label: '1Q26'}];
  const html = periodTable({corner: 'Quarter', cols, rows: [{label: 'Comps', cell: c => c.key}]});
  assert.deepEqual(heads(html), ['4Q25', '1Q26', '3Q26']);
  assert.deepEqual([...html.matchAll(/<td>([^<]*)<\/td>/g)].map(m => m[1]), ['a', 'b', 'c']);
  assert.match(html, /<th scope="row" class="lft">Comps<\/th>/);
  assert.match(html, /class="tw ts"/);
  assert.deepEqual(sortPeriods([{sort: '2024'}, {sort: '2022'}]).map(c => c.sort), ['2022', '2024']);
});

test('guidance history runs left to right by release date', () => {
  const it = (low, high, year) => ({metric: 'capex', label: 'Capex', unit: '$', low, high, period: {kind: 'FY', year, label: 'FY' + year}});
  const outlooks = {
    c: {date: '2026-11-05', url: 'u3', items: [it(440e6, 440e6, 2026)]},
    a: {date: '2026-02-19', url: 'u1', items: [it(400e6, 400e6, 2026)]},
    b: {date: '2026-05-07', url: 'u2', items: [it(400e6, 400e6, 2026)]}};
  const {cols, rows} = guideMatrix(guidanceHistory(outlooks, null));
  assert.deepEqual(cols.map(c => c.date), ['2026-02-19', '2026-05-07', '2026-11-05']);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].byDate['2026-11-05'].word, 'Raised');
});

test('no table on the site lists periods down its rows', () => {
  // the company page: app.js and its tab modules
  const app = ['app.js', 'ui.js', 'state.js', 'tab-overview.js', 'tab-financials.js', 'tab-valuation.js', 'tab-industry.js', 'tab-research.js', 'tab-sources.js'].map(f => readFileSync(new URL('../public/js/' + f, import.meta.url), 'utf8')).join('\n');
  // A corner or first column named for a period means periods run down the rows
  for (const w of ['Quarter', 'Issued', 'Year', 'Date', 'Period', 'Fiscal year', 'Month']) {
    const bad = [...app.matchAll(new RegExp(`<th class="corner lft" scope="col">${w}</th>`, 'g'))];
    assert.equal(bad.length, 0, `a table starts with a "${w}" column; draw time series with periodTable() so periods run across`);
  }
  // Period labels as row headers
  assert.doesNotMatch(app, /scope="row"[^>]*>\$\{(?:esc\()?(?:r|x|q|p)\.(?:date|year|end|period|quarter)\b/, 'periods as row headers; use periodTable()');
  // Every time series in the KPI, guidance and pay sections goes through periodTable
  for (const fn of ['retailSection', 'guideHistory', 'paySection']) {
    const i = app.indexOf(`function ${fn}(`);
    if (i < 0) continue;
    const body = app.slice(i, app.indexOf('\nfunction ', i + 10));
    assert.match(body, /periodTable\(/, `${fn} should draw its periods with periodTable()`);
  }
});

test('transcripts fill guidance and KPIs the release leaves out, labelled as transcripts', async () => {
  const {withTranscripts} = await import('../public/js/guidance.js');
  const it = (metric, low, high) => ({metric, label: metric, unit: '$', low, high, period: {kind: 'FY', year: 2026, label: 'FY2026'}});
  const outlooks = {a: {date: '2026-10-28', kind: 'Results', url: 'rel', items: [it('revenue', 10e9, 11e9)], kpi: {q: 3, fy: 2026, end: '2026-09-30'}}};
  const tr = [{url: 'https://docs.google.com/x', title: 'X - Q3 2026 transcript', date: '2026-11-02', q: 3, fy: 2026, items: [it('revenue', 9e9, 9e9), it('capex', 2e9, 3e9)], kpi: {comps: {v: 0.02, text: ''}}}];
  const o = withTranscripts(outlooks, tr).a;
  assert.equal(o.items.length, 2);
  assert.equal(o.items[1].metric, 'capex'); assert.equal(o.items[1].src.kind, 'Transcript');
  assert.equal(o.docs.at(-1).kind, 'Transcript'); assert.equal(o.docs.at(-1).kpi.end, '2026-09-30');
  const gs = guidanceHistory(withTranscripts(outlooks, tr), null);
  assert.equal(gs.find(g => g.metric === 'capex').rows[0].kind, 'Transcript');
  assert.equal(gs.find(g => g.metric === 'revenue').rows[0].kind, 'Release');
});

test('Drive check reads a transcript into figures and keeps only short excerpts', async () => {
  const {readTranscript, isTranscript, quarterOf} = await import('../scripts/drive-refresh.mjs');
  assert.ok(isTranscript({name: 'CVNA - Q3 2026 full earnings call transcript.md', mimeType: 'text/markdown'}));
  assert.ok(!isTranscript({name: 'transcript.pdf', mimeType: 'application/pdf'}));
  assert.deepEqual(quarterOf('MA - Q3 2026 full earnings call transcript.md'), {q: 3, fy: 2026});
  const r = readTranscript('Third quarter 2026 earnings call. Comparable restaurant sales increased 2.1%. For fiscal 2026, we now expect capital expenditures of $400 million to $440 million.', {name: 'CMG - Q3 2026 transcript.md', webViewLink: 'https://docs.google.com/document/d/1', modifiedTime: '2026-10-30T12:00:00Z'});
  assert.equal(r.q, 3); assert.equal(r.fy, 2026);
  assert.ok(Math.abs(r.kpi.comps.v - 0.021) < 1e-9);
  assert.ok(r.items.every(x => !x.text || x.text.length <= 300));
});
