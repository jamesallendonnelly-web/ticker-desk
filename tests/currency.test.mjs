// A company that changed reporting currency is read in today's currency (51Talk/COE: yuan to 2021, dollars after),
// and an as-reported table in another currency never fills the statements
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {parseCompanyFacts} from '../public/js/sec.js';
import {buildAsReported} from '../public/js/asreported.js';

test('reporting currency follows the latest annual report', () => {
  const facts = {cik: 1, entityName: 'X', facts: {'us-gaap': {Assets: {units: {
    CNY: [{end: '2020-12-31', val: 2e9, form: '20-F', filed: '2021-04-20'}, {end: '2021-12-31', val: 1.2e9, form: '20-F', filed: '2022-04-20'}],
    USD: [{end: '2022-12-31', val: 4e8, form: '20-F', filed: '2023-04-06'}, {end: '2023-12-31', val: 4.5e8, form: '20-F', filed: '2024-04-29'}]}}}}};
  assert.equal(parseCompanyFacts(facts).currency, 'USD');
  const one = {cik: 1, entityName: 'X', facts: {'us-gaap': {Assets: {units: {CAD: [{end: '2023-12-31', val: 1, form: '40-F', filed: '2024-03-01'}]}}}}};
  assert.equal(parseCompanyFacts(one).currency, 'CAD');
});

test('an as-reported table in another currency is left out', () => {
  const tab = cur => ({title: 'Balance Sheets', currency: cur, cols: [{end: '2021-12-31', months: null}],
    rows: [{label: 'Total assets', concept: 'us-gaap:Assets', member: null, abstract: false, total: true, vals: [cur === 'USD' ? 187e6 : 1192e6]}], scale: {money: 1, shares: 1}});
  const periods = {annual: [{key: 'FY2021', fy: 2021, end: '2021-12-31'}], quarters: [], currency: 'CNY'};
  const rep = buildAsReported([{form: '20-F', date: '2023-04-06', st: {bs: tab('USD')}}, {form: '20-F', date: '2022-04-20', st: {bs: tab('CNY')}}], periods);
  assert.equal(Object.values(rep.bs.vals)[0].FY2021, 1192e6);
});
