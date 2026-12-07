// Company verification pass (docs/plan.md, Phase 1): figures read by hand from each company's filings, held in
// tests/golden/<TICKER>.json, must match what the parser makes of a saved, trimmed SEC companyfacts file.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import zlib from 'node:zlib';
import {parseCompanyFacts} from '../public/js/sec.js';
import {buildModel} from '../public/js/model.js';
import {defaultCases} from '../public/js/dcf.js';
import {runChecks, vfOf} from '../public/js/checks.js';
import {buildAsReported, laterQuarters, reconcile, withDerived} from '../public/js/asreported.js';

const dir = new URL('./golden/', import.meta.url);
const load = f => JSON.parse(f.endsWith('.gz') ? zlib.gunzipSync(fs.readFileSync(new URL('../' + f, import.meta.url))) : fs.readFileSync(new URL('../' + f, import.meta.url)));
const goldens = fs.readdirSync(dir).filter(f => f.endsWith('.json')).map(f => JSON.parse(fs.readFileSync(new URL(f, dir))));
const parsed = {};
// what the company page shows: the parsed facts, then (where the fixture holds the statement pages of the filings
// the page reads, from scripts/golden-fixture.mjs) the filing's own statements filling and correcting them
const parse = g => parsed[g.ticker] ||= (() => {
  const fx = load(g.fixture), p = parseCompanyFacts(fx);
  if (!fx.filings) return p;
  const later = laterQuarters(p, fx.filings);
  const asRep = {...buildAsReported(fx.filings, {annual: p.annual, quarters: [...p.quarters, ...later], splits: p.splits || []}), ...(later.length ? {laterQuarters: later} : {})};
  return reconcile(withDerived(p, g.type || 'standard'), asRep, g.cls ? {cls: g.cls} : {}).stm;
})();

for (const g of goldens) {
  test(`${g.ticker}: every golden figure matches the filing it came from`, () => {
    const p = parse(g), bad = [];
    for (const [line, ks] of Object.entries(g.figures)) for (const [k, [want, src]] of Object.entries(ks)) {
      const ps = /eps/i.test(line), sh = /^shares/.test(line), c = p.data[line]?.[k]?.v;
      const got = c == null ? null : ps ? c : c / 1e6, tol = ps ? g.tolerance.perShare : sh ? g.tolerance.shares : g.tolerance.amount;
      if (got == null || Math.abs(got - want) > tol) bad.push(`${line} ${k}: site ${got} vs ${src} ${want}`);
    }
    assert.deepEqual(bad, []);
  });
}

test('MLM: restatement basis, held figures and the as-first-reported years', () => {
  const p = parse(goldens.find(g => g.ticker === 'MLM'));
  // 2022 and earlier are as first reported (cement still in); 2023 on is the restated basis
  assert.equal(p.data.revenue.FY2022.b, 1);
  assert.ok(!p.data.revenue.FY2023.b);
  // Q1-Q2 2024: the restating filings re-reported revenue and gross profit but not EBIT, pretax or SG&A
  const held = new Set(p.held.filter(h => !h.fixed).map(h => h.line + '|' + h.key));
  for (const l of ['opIncome', 'pretax', 'sga']) for (const k of ['Q1-2024', 'Q2-2024']) assert.ok(held.has(l + '|' + k), l + ' ' + k);
  const fixed = p.held.filter(h => h.fixed).map(h => h.line + '|' + h.key).sort();
  assert.deepEqual(fixed, ['cogs|Q1-2024', 'cogs|Q2-2024']);
  assert.ok(p.restated.some(r => r.line === 'revenue' && r.forms.includes('10-K')));
});

test('MLM: continuing-operations EPS for P/E; reported EPS kept beside it', () => {
  const p = parse(goldens.find(g => g.ticker === 'MLM'));
  const m = buildModel(p, {years: 5});
  // 2026 net income includes the $1.43B gain on the business exchanged with QUIKRETE (discontinued operations)
  assert.ok(m.lines.discOps['Q1-2026'].v > 1e9);
  assert.ok(Math.abs(m.lines.eps.FY2025.v - 16.34) < 0.005);
  assert.ok(Math.abs(m.lines.epsTotal.FY2025.v - 18.77) < 0.005);
  assert.ok(m.lines.eps.LTM.v < m.lines.epsTotal.LTM.v - 10);
});

test('MLM: pro forma LTM revenue for the DCF start after LNA; growth only between years on one basis', () => {
  const p = parse(goldens.find(g => g.ticker === 'MLM'));
  // 9 months 2026 pro forma $6,911M (Q3 2026 10-Q) + Q4 2025 scaled by 9M 2025 pro forma $6,234M / reported
  assert.equal(p.proForma.ytd, 6911e6);
  assert.equal(p.proForma.est, true);
  assert.ok(Math.abs(p.proForma.v / 1e6 - 8982) < 1);
  const m = buildModel(p, {years: 5}); m.proForma = p.proForma;
  const d = defaultCases(m, {rf: 0.042, netCash: 0, shares: p.shares.value});
  assert.equal(d.b.rev0, p.proForma.v);
  // 3-year CAGR would compare FY2022 (as first reported) with FY2025 (restated): it uses FY2023-FY2025 instead
  assert.ok(Math.abs(d.basis.cagr - (Math.sqrt(6150 / 5851) - 1)) < 0.001);
});

test('MLM: balance sheet balances, quarters sum to years, EPS ties (no check fails)', () => {
  const p = parse(goldens.find(g => g.ticker === 'MLM'));
  const m = buildModel(p, {years: 60});
  const failed = runChecks(m).filter(c => c.bad?.length).map(c => c.id + ': ' + c.bad.slice(0, 3).join('; '));
  assert.deepEqual(failed, []);
});

test('CVNA: debt is the balance sheet\'s, every year and quarter; the 5-for-1 split puts old filings on one basis', () => {
  const g = goldens.find(g => g.ticker === 'CVNA'), p = parse(g), m = buildModel(p, {years: 60});
  // revolver + current portion + long-term debt, as the balance sheet shows them (not the debt note's $4,918M)
  const face = {FY2021: 5413, FY2022: 8309, FY2023: 6273, FY2024: 5632, FY2025: 5115, 'Q1-2026': 5154, 'Q2-2026': 5236, 'Q3-2026': 5228};
  for (const [k, v] of Object.entries(face)) assert.ok(Math.abs(m.lines.debt[k].v / 1e6 - v) < 0.5, `debt ${k}: ${m.lines.debt[k].v / 1e6} vs ${v}`);
  assert.deepEqual(p.splits.map(s => s.factor), [5]);
  // Q1 2026 (filed before the split) and Q2 2026 (after) diluted shares on one basis
  assert.ok(Math.abs(p.data.sharesDiluted['Q1-2026'].v / p.data.sharesDiluted['Q2-2026'].v - 1) < 0.01);
});

test('CVNA: balance sheet balances, quarters sum to years, EPS ties (no check fails)', () => {
  const p = parse(goldens.find(g => g.ticker === 'CVNA'));
  const failed = runChecks(buildModel(p, {years: 60}), {splits: p.splits}).filter(c => c.bad?.length).map(c => c.id + ': ' + c.bad.slice(0, 3).join('; '));
  assert.deepEqual(failed, []);
});

test('public/verified.json lists every golden file (run node scripts/verified.mjs)', async () => {
  const {verifiedIndex} = await import('../scripts/verified.mjs');
  assert.deepEqual(JSON.parse(fs.readFileSync(new URL('../public/verified.json', import.meta.url))), verifiedIndex());
});

test('TPB: parent equity net of the noncontrolling interest where only the total is tagged', () => {
  const p = parse(goldens.find(g => g.ticker === 'TPB'));
  // FY2022: StockholdersEquity tagged (111.645); FY2025: only the total (371.983) and the interest (17.679)
  assert.equal(p.data.equity.FY2022.v, 111645000);
  assert.ok(!p.data.equity.FY2022.c);
  assert.equal(p.data.equity.FY2025.v, 371983000 - 17679000);
  assert.ok(p.data.equity.FY2025.c);
  assert.equal(p.data.equityTotal.FY2025.v, 371983000);
});

test('TPB: cash, debt and D&A as the statements show them', () => {
  const p = parse(goldens.find(g => g.ticker === 'TPB'));
  // cash on the face, not the cash flow statement's figure with cash held for sale; 2023 from the recast balance sheet
  assert.equal(p.data.cash.FY2024.v, 46158000);
  assert.equal(p.data.cash.FY2023.v, 116725000);
  // debt: current portion + "Notes payable and long-term debt", not the notes' $300M principal; no current row in 2025
  assert.equal(p.data.debtTotal.FY2025.v, 293625000);
  assert.equal(p.data.debtTotal.FY2023.v, 58294000 + 307064000);
  const m = buildModel(p, {years: 6});
  assert.equal(m.lines.debt['Q3-2026'].v, 294405000);
  // D&A for the recast years without the business sold, like their EBIT
  assert.equal(p.data.da.FY2022.v, 2859000 + 524000);
  assert.equal(p.data.da.FY2023.v, 2921000 + 1197000);
});

test('TPB: no check fails from 2021 on', () => {
  const p = parse(goldens.find(g => g.ticker === 'TPB'));
  const failed = runChecks(buildModel(p, {years: 60}), {splits: p.splits}).flatMap(c => (c.bad || []).map(b => c.id + ': ' + b))
    .filter(b => /(?:FY|Q\d-|[1-4]Q)(?:20)?2[1-6]\b/.test(b));
  assert.deepEqual(failed, []);
});

test('recast D&A only from a cash flow statement that shows continuing operations apart (not Entravision\'s, with them in)', () => {
  const fx = load('tests/fixtures/sec-TPB.json.gz');
  const strip = f => ({...f, st: {...f.st, cf: f.st.cf && {...f.st.cf, rows: f.st.cf.rows.filter(r => !/ContinuingOperations$/.test(r.concept))}}});
  const filings = fx.filings.map(strip), p = parseCompanyFacts(fx);
  const asRep = buildAsReported(filings, {annual: p.annual, quarters: [...p.quarters, ...laterQuarters(p, filings)], splits: p.splits || []});
  const s = reconcile(withDerived(p, 'standard'), asRep).stm;
  assert.equal(s.data.da.FY2022.v, 5299000);   // as first reported: no sign the statement's rows leave the business sold out
});

test('the statements mark each golden figure the page shows, and only when the figure matches', async () => {
  const {verifiedIndex} = await import('../scripts/verified.mjs');
  const V = verifiedIndex();
  for (const g of goldens) {
    const m = buildModel(parse(g), {years: 6}), missing = [];
    for (const [line, ks] of Object.entries(g.figures)) for (const k of Object.keys(ks)) {
      const c = m.lines[line]?.[k];
      if (c && typeof c.v === 'number' && !vfOf(V[g.ticker], line, k, c.v)) missing.push(line + ' ' + k);
    }
    assert.deepEqual(missing, [], g.ticker);
  }
  const R = V.RYN, [want, src] = R.marks.revenue.FY2025;
  assert.match(vfOf(R, 'revenue', 'FY2025', want * 1e6), /^10-K FY2025/);
  assert.equal(vfOf(R, 'revenue', 'FY2025', (want + 1) * 1e6), null);     // a figure that has since changed isn't vouched for
  assert.equal(vfOf(R, 'revenue', 'FY2019', want * 1e6), null);
  assert.ok(src);
  // the page's diluted EPS and capex lines take the golden diluted EPS and PP&E capex
  assert.ok(vfOf(R, 'eps', 'FY2025', R.marks.epsDiluted.FY2025[0]));
  assert.ok(vfOf(R, 'capex', 'FY2025', -R.marks.capexPPE.FY2025[0] * 1e6));
});
