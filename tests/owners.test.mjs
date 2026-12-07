import {test} from 'node:test';
import assert from 'node:assert/strict';
const {parse13, holders} = await import('../public/js/owners.js');

// Shortened from EDGAR's structured filings (Dec 2026): a 13G about Kohl's, a group 13D/A about Playboy, and Amazon's
// own 13G about another company
const g13 = (filer, issuer, name, shares, pct, event, rule = 'b', form = 'SCHEDULE 13G') => `<edgarSubmission><headerData><submissionType>${form}</submissionType><filerInfo><filer><filerCredentials><cik>${filer}</cik></filerCredentials></filer></filerInfo></headerData>
<formData><coverPageHeader><securitiesClassTitle>Common Stock</securitiesClassTitle><eventDateRequiresFilingThisStatement>${event}</eventDateRequiresFilingThisStatement><issuerInfo><issuerCik>${issuer}</issuerCik><issuerName>Kohl&apos;s Corp</issuerName></issuerInfo>
<designateRulesPursuantThisScheduleFiled><designateRulePursuantThisScheduleFiled>Rule 13d-1(${rule})</designateRulePursuantThisScheduleFiled></designateRulesPursuantThisScheduleFiled></coverPageHeader>
<coverPageHeaderReportingPersonDetails><reportingPersonName>${name}</reportingPersonName><reportingPersonBeneficiallyOwnedAggregateNumberOfShares>${shares}</reportingPersonBeneficiallyOwnedAggregateNumberOfShares><classPercent>${pct}</classPercent><typeOfReportingPerson>IA</typeOfReportingPerson></coverPageHeaderReportingPersonDetails>
<items><item4><classPercent>${pct}</classPercent></item4></items><signatureInformation><reportingPersonName>${name}</reportingPersonName><signatureDetails><date>10/08/2026</date></signatureDetails></signatureInformation></formData></edgarSubmission>`;
const d13 = `<edgarSubmission><headerData><submissionType>SCHEDULE 13D/A</submissionType><filerInfo><filer><filerCredentials><cik>0002044274</cik></filerCredentials></filer></filerInfo></headerData><formData><coverPageHeader>
<amendmentNo>9</amendmentNo><securitiesClassTitle>Common Stock, par value $0.0001 per share</securitiesClassTitle><dateOfEvent>12/02/2026</dateOfEvent><issuerInfo><issuerCIK>0001803914</issuerCIK><issuerName>Playboy, Inc.</issuerName></issuerInfo></coverPageHeader>
<reportingPersons><reportingPersonInfo><reportingPersonCIK>0002044274</reportingPersonCIK><reportingPersonName>Docler Holding S.a. r.l.</reportingPersonName><aggregateAmountOwned>23940875</aggregateAmountOwned><percentOfClass>20.4</percentOfClass><typeOfReportingPerson>OO</typeOfReportingPerson></reportingPersonInfo>
<reportingPersonInfo><reportingPersonCIK>0002053703</reportingPersonCIK><reportingPersonName>Gyorgy Gattyan</reportingPersonName><aggregateAmountOwned>24105391</aggregateAmountOwned><percentOfClass>20.5</percentOfClass><typeOfReportingPerson>IN</typeOfReportingPerson></reportingPersonInfo></reportingPersons>
<signatureInformation><signaturePerson><signatureReportingPerson>Docler Holding S.a. r.l.</signatureReportingPerson><signatureDetails><date>12/04/2026</date></signatureDetails></signaturePerson></signatureInformation></formData></edgarSubmission>`;

test('parse13: a 13G cover page, the signature block left out', () => {
  const p = parse13(g13('0000354204', '0000885639', 'Dimensional Fund Advisors LP', '6929849.00', '6.1', '09/30/2026'));
  assert.equal(p.form, 'SCHEDULE 13G'); assert.equal(p.issuerCik, 885639); assert.equal(p.filerCik, 354204); assert.equal(p.issuer, "Kohl's Corp");
  assert.equal(p.event, '2026-09-30'); assert.equal(p.rule, 'b'); assert.equal(p.signed, '2026-10-08');
  assert.deepEqual(p.people, [{name: 'Dimensional Fund Advisors LP', cik: null, shares: 6929849, pct: 6.1, type: 'IA'}]);
});
test('parse13: a 13D group, each person with the CIK given before the name', () => {
  const p = parse13(d13);
  assert.equal(p.issuerCik, 1803914); assert.equal(p.amendNo, 9); assert.equal(p.event, '2026-12-02');
  assert.deepEqual(p.people.map(x => [x.name, x.cik, x.pct]), [['Docler Holding S.a. r.l.', 2044274, 20.4], ['Gyorgy Gattyan', 2053703, 20.5]]);
  assert.equal(parse13('<ownershipDocument/>'), null);
});
test("holders: latest per filer, change on the previous, exits last, the company's own filings about others left out", () => {
  const F = (acc, date, xml) => ({acc, date, doc: 'xslSCHEDULE_13G_X02/primary_doc.xml', p: parse13(xml)});
  const fs = [
    F('0000354204-26-000841', '2026-07-14', g13('0000354204', '0000885639', 'Dimensional Fund Advisors LP', '6500000', '5.7', '06/30/2026', 'b', 'SCHEDULE 13G/A')),
    F('0000354204-26-001082', '2026-10-08', g13('0000354204', '0000885639', 'Dimensional Fund Advisors LP', '6929849', '6.1', '09/30/2026')),
    F('0000052388-26-000219', '2026-08-14', g13('0000052388', '0000885639', 'Some Fund', '3000000', '2.6', '06/30/2026', 'c', 'SCHEDULE 13G/A')),
    F('0000885639-26-000001', '2026-09-01', g13('0000885639', '0002074973', 'Kohls Corp', '100', '9', '08/30/2026', 'c')),
  ];
  const r = holders(fs, 885639);
  assert.deepEqual(r.map(x => [x.name, x.pct, x.kind, x.exit]), [['Dimensional Fund Advisors LP', 6.1, 'institution', false], ['Some Fund', 2.6, 'passive', true]]);
  assert.ok(Math.abs(r[0].chg - 0.4) < 1e-9); assert.equal(r[0].n, 2); assert.equal(r[1].chg, null);
  const g = holders([{acc: '0002044274-26-000006', date: '2026-12-04', doc: 'x', p: parse13(d13)}], 1803914);
  assert.deepEqual([g[0].name, g[0].pct, g[0].others, g[0].kind], ['Gyorgy Gattyan', 20.5, 1, 'active']);
});

test('insiders by person and cluster buying', async () => {
  const {insidersByPerson, buyClusters} = await import('../public/js/owners.js');
  const now = Date.parse('2026-12-07T12:00:00Z');
  const tx = (own, d, c, sh, px, extra = {}) => ({own, role: 'Director', d, c, sh, px, plan: false, ...extra});
  const txs = [tx('A', '2026-03-01', 'P', 100, 10), tx('B', '2026-03-20', 'P', 50, 10), tx('C', '2026-05-15', 'P', 10, 10),
    tx('A', '2024-01-01', 'S', 100, 20, {plan: true}), tx('A', '2026-06-01', 'S', 10, 30, {ex: true}), tx('D', '2026-02-01', 'S', 5, null)];
  const rows = insidersByPerson(txs, now), a = rows.find(r => r.own === 'A');
  assert.equal(a.b1, 1000); assert.equal(a.s1, 0); assert.equal(a.s, 2000); assert.equal(a.planShare, 1);
  assert.deepEqual(a.last, {d: '2026-03-01', c: 'P'});   // the exercise-day sale is left out
  assert.equal(rows.find(r => r.own === 'D').ns, 1);
  const cl = buyClusters(txs);
  assert.equal(cl.length, 1); assert.equal(cl[0].people, 3); assert.equal(cl[0].v, 1600);
  assert.equal(cl[0].from, '2026-03-01'); assert.equal(cl[0].to, '2026-05-15');
  assert.equal(buyClusters(txs.filter(x => x.own !== 'C')).length, 0);
});
