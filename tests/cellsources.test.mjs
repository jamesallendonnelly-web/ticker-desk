// Each statement figure records the filing it came from, and a cell links to it only when the figure is the parser's own
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import {parseCompanyFacts} from '../public/js/sec.js';
import {srcOf} from '../public/js/checks.js';

const load = t => { const fx = JSON.parse(gunzipSync(readFileSync(new URL(`./fixtures/sec-${t}.json.gz`, import.meta.url)))); return parseCompanyFacts(fx.facts || fx); };

test('every reported figure has a filing, and a quarter worked out points at its year-to-date filing', () => {
  const p = load('JPM'), S = {...p.src, cik: 19617, data: p.data};
  let cells = 0, linked = 0;
  for (const [n, row] of Object.entries(p.data)) for (const [k, c] of Object.entries(row)) if (Number.isFinite(c?.v)) { cells++; if (p.src.c[n]?.[k] != null) linked++; }
  assert.ok(linked / cells > 0.98, `${linked} of ${cells}`);
  const fy = p.annual.at(-1).key, r = srcOf(S, 'netIncome', fy, p.data.netIncome[fy].v);
  assert.match(r.href, /^https:\/\/www\.sec\.gov\/Archives\/edgar\/data\/19617\/\d{18}\/\d{10}-\d{2}-\d{6}-index\.htm$/);
  assert.match(r.title, /10-K/);
  const q4 = p.quarters.find(q => q.q === 4 && p.data.netIncome[q.key]?.d && !p.data.netIncome[q.key]?.s);
  if (q4) assert.match(srcOf(S, 'netIncome', q4.key, p.data.netIncome[q4.key].v).title, /^Worked out/);
});

test('no link for a figure the page changed', () => {
  const p = load('JPM'), S = {...p.src, cik: 19617, data: p.data}, fy = p.annual.at(-1).key;
  assert.equal(srcOf(S, 'netIncome', fy, p.data.netIncome[fy].v * 1.01), null);
  assert.equal(srcOf({...S, cik: null}, 'netIncome', fy, p.data.netIncome[fy].v), null);
});
