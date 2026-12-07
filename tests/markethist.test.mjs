import test from 'node:test';
import assert from 'node:assert/strict';
import {marketHistory, kpiMarket} from '../public/js/markethist.js';

test('market size runs at its growth rate and the share moves with revenue against it', () => {
  const lines = {revenue: {FY2023: {v: 100}, FY2024: {v: 110}, FY2025: {v: 121}, FY2026: {v: 140}}};
  const allAnnual = ['FY2023', 'FY2024', 'FY2025'].map(key => ({key})), estAnnual = [{key: 'FY2026'}];
  const h = marketHistory({name: 'x', size: 1000, sizeYear: 2025, growth: 0.1, share: 0.121, shareYear: 2025, claude: []}, {lines, allAnnual, estAnnual}, {back: 2, fwd: 1});
  assert.deepEqual(h.years, [2023, 2024, 2025, 2026]);
  assert.ok(Math.abs(h.size[0] - 1000 / 1.21) < 1e-6);
  assert.ok(Math.abs(h.share[0] - 0.121) < 1e-9);          // revenue grew with the market
  assert.ok(h.share[3] > 0.121); assert.equal(h.est[3], true);
  assert.deepEqual(h.shareSrc, [false, false, true, false]);
  const f = marketHistory({name: 'x', size: 1000, sizeYear: 2025, growth: 0.1, share: 0.1, shareYear: 2025, claude: []}, {lines, allAnnual, estAnnual}, {back: 2, fwd: 1, scaleShare: false});
  assert.deepEqual(f.share, [null, null, 0.1, null]);
});

test('sourced years win, a Fed series moves the size between them, and Claude years stay tagged', () => {
  const lines = {deposits: {FY2022: {v: 90}, FY2023: {v: 100}, FY2024: {v: 104}, FY2025: {v: 110}}};
  const allAnnual = ['FY2022', 'FY2023', 'FY2024', 'FY2025'].map(key => ({key}));
  const mk = {name: 'US deposits', currency: 'USD', size: 2000, sizeYear: 2024, growth: 0.03, share: 0.052, shareYear: 2024, claude: [],
    history: [{year: 2022, size: 1900, share: 0.05, claude: false}]};
  const h = marketHistory(mk, {lines, allAnnual, estAnnual: []}, {back: 3, fwd: 0, by: 'deposits', series: {2022: 18, 2023: 19, 2024: 20, 2025: 22}});
  assert.deepEqual(h.years, [2022, 2023, 2024, 2025]);
  assert.equal(h.size[0], 1900); assert.equal(h.sizeTag[0], 'src');
  assert.ok(Math.abs(h.size[1] - 1900) < 1e-9); assert.equal(h.sizeTag[1], 'fed');   // 2000 × 19/20
  assert.equal(h.sizeTag[2], 'src'); assert.ok(Math.abs(h.size[3] - 2200) < 1e-9);
  assert.equal(h.share[0], 0.05); assert.equal(h.shareTag[0], 'src'); assert.equal(h.shareTag[2], 'src');
  assert.equal(h.shareTag[1], 'cl'); assert.equal(h.rev[3], 110);
});

test('volume history gives market and company volume rows', () => {
  const allAnnual = ['FY2024', 'FY2025'].map(key => ({key}));
  const mk = {name: 'Aggregates', currency: 'USD', size: 38.5e9, sizeYear: 2024, share: 0.0728, shareYear: 2024, claude: [], unitWhat: 'short tons',
    history: [{year: 2024, units: 2623e6, coUnits: 191.1e6, share: 0.0728}, {year: 2025, units: 2612e6, coUnits: 198.5e6, share: 0.076}]};
  const h = marketHistory(mk, {lines: {}, allAnnual, estAnnual: []}, {back: 1, fwd: 0, scaleShare: false});
  assert.deepEqual(h.years, [2024, 2025]); assert.equal(h.vol[1], 2612e6); assert.equal(h.coVol[0], 191.1e6); assert.equal(h.share[1], 0.076);
});

test('a card network market is the company volume divided by its share', () => {
  const kpis = {periods: ['CY2023', 'CY2024', 'CY2025'], rows: [{label: 'PV', values: [12e12, 13e12, 14e12]}, {label: 'S', values: [0.6, 0.65, null]}]};
  const h = kpiMarket(kpis, {name: 'Cards', volume: 'PV', share: 'S'});
  assert.deepEqual(h.years, [2023, 2024, 2025]); assert.equal(h.size[0], 20e12); assert.equal(h.size[2], null); assert.equal(h.sizeTag[1], 'kpi');
  assert.equal(kpiMarket(kpis, {name: 'x', volume: 'nope', share: 'S'}), null);
});
