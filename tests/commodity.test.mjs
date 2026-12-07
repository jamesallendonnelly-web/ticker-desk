import test from 'node:test';
import assert from 'node:assert/strict';
import {quarterAvg, corr, commodityView, keyEvents} from '../public/js/commodity.js';

test('a quarter\'s price is the average of its three months', () => {
  const pts = [['2026-06', 10], ['2026-07', 20], ['2026-08', 30], ['2026-09', 40], ['2026-10', 50]];
  assert.equal(quarterAvg(pts, '2026-09-30'), 30);
  assert.equal(quarterAvg(pts, '2026-12-31'), null);   // one month only
});

test('correlation needs eight pairs and finds a perfect fit', () => {
  const a = [1, 2, 3, 4, 5, 6, 7, 8], b = a.map(x => 2 * x + 1);
  assert.ok(Math.abs(corr(a, b).r - 1) < 1e-9);
  assert.equal(corr(a.slice(0, 7), b.slice(0, 7)), null);
});

test('a company\'s charts line the price up with its quarters, left to right', () => {
  const quarters = [], lines = {revenue: {}, opIncome: {}}, points = [];
  for (let i = 0; i < 20; i++) { const y = 2022 + Math.floor(i / 4), q = i % 4 + 1, mo = q * 3, key = `Q${q}-${y}`;
    quarters.push({key, end: `${y}-${String(mo).padStart(2, '0')}-${mo === 6 || mo === 9 ? 30 : 31}`});
    lines.revenue[key] = {v: 100 + i * 5 + (i % 3)}; lines.opIncome[key] = {v: 20 + i * 2 + (i % 2)};
    for (const k of [2, 1, 0]) points.push([`${y}-${String(mo - k).padStart(2, '0')}`, 50 + i * 3 + (i % 3)]); }
  const v = commodityView('NRP', {quarters, lines}, {asOf: '2026-12-01', series: {PCOALAUUSDM: {label: 'coal', unit: '$/t', src: 'IMF via FRED', points}}}, 16);
  assert.equal(v.charts.length, 1);
  const c = v.charts[0];
  assert.equal(c.cols.length, 16); assert.equal(c.cols[0].key, 'Q1-2023'); assert.equal(c.cols.at(-1).key, 'Q4-2026');
  assert.equal(c.price.at(-1), 50 + 19 * 3 + 1);
  assert.ok(c.cRev && c.cRev.n >= 8);
  assert.equal(commodityView('MA', {quarters, lines}, {series: {}}), null);
});

test('callouts: a market event lands in its quarter, then deals, then the peak and low', () => {
  const cols = [], rev = [], op = [], price = [], lines = {acquisitions: {}};
  for (let i = 0; i < 8; i++) { const y = 2021 + Math.floor((i + 3) / 4), q = (i + 3) % 4 + 1, mo = q * 3;
    cols.push({key: `Q${q}-${y}`, end: `${y}-${String(mo).padStart(2, '0')}-28`}); rev.push(100); op.push(20); price.push(100 + (i === 2 ? 80 : 0) - (i === 6 ? 30 : 0)); }
  lines.acquisitions[cols[5].key] = {v: 250e6};
  rev[5] = 150e6;
  const ev = keyEvents({id: 'PCOALAUUSDM', unit: '$/t', cols, rev, op, price}, {lines});
  assert.deepEqual(ev.map(e => [e.i, e.kind]), [[1, 'mkt'], [2, 'px'], [5, 'co'], [6, 'px']]);
  assert.equal(ev.find(e => e.i === 1).text, 'Russia invades Ukraine');   // Feb 2022 is in Q1-2022
  assert.equal(ev.find(e => e.i === 2).text, 'Peak $180/t');
  assert.equal(ev.find(e => e.i === 5).text, '$250M of acquisitions');
});
