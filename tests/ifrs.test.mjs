// IFRS filers (40-F, 20-F): the statements map from ifrs-full tags, D&A adds up from its parts, and
// operating profit is revenue less cost of sales and SG&A when the filer tags none. Synthetic facts only.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {parseCompanyFacts} from '../public/js/sec.js';
import {buildModel} from '../public/js/model.js';

const flow = (val, fy) => ({start: `${fy}-01-01`, end: `${fy}-12-31`, val, form: '40-F', fp: 'FY', fy, filed: `${fy + 1}-02-20`, accn: 'a' + fy});
const inst = (val, fy) => ({end: `${fy}-12-31`, val, form: '40-F', fp: 'FY', fy, filed: `${fy + 1}-02-20`, accn: 'a' + fy});
const T = (kind, vals) => ({units: {CAD: [2024, 2025].map((fy, i) => kind(vals[i], fy))}});
const facts = {'ifrs-full': {
  RevenueFromContractsWithCustomers: T(flow, [6000e6, 6600e6]), CostOfSales: T(flow, [4800e6, 5200e6]), SellingGeneralAndAdministrativeExpense: T(flow, [900e6, 1000e6]),
  InterestExpense: T(flow, [500e6, 450e6]), ProfitLossBeforeTax: T(flow, [-100e6, 230e6]), IncomeTaxExpenseContinuingOperations: T(flow, [-20e6, 30e6]),
  ProfitLossAttributableToOwnersOfParent: T(flow, [-80e6, 200e6]), ProfitLoss: T(flow, [-80e6, 200e6]),
  DepreciationPropertyPlantAndEquipment: T(flow, [900e6, 1000e6]), AmortisationIntangibleAssetsOtherThanGoodwill: T(flow, [250e6, 260e6]),
  CashFlowsFromUsedInOperatingActivities: T(flow, [1200e6, 1300e6]), PurchaseOfPropertyPlantAndEquipmentIntangibleAssetsOtherThanGoodwillInvestmentPropertyAndOtherNoncurrentAssets: T(flow, [900e6, 1100e6]),
  RepaymentsOfBorrowingsClassifiedAsFinancingActivities: T(flow, [100e6, 4800e6]), PaymentsToAcquireOrRedeemEntitysShares: T(flow, [0, 2900e6]),
  CashAndCashEquivalents: T(inst, [130e6, 86e6]), Assets: T(inst, [20000e6, 19300e6]), Liabilities: T(inst, [13000e6, 11800e6]),
  Borrowings: T(inst, [9000e6, 7400e6]), EquityAttributableToOwnersOfParent: T(inst, [7000e6, 7300e6]), Equity: T(inst, [7000e6, 7500e6]),
}};

test('IFRS: lines map from ifrs-full tags, D&A from its parts, operating profit by function', () => {
  const p = parseCompanyFacts({facts});
  assert.ok(p.ok); assert.equal(p.ifrs, true); assert.equal(p.currency, 'CAD');
  assert.equal(p.data.da.FY2025.v, 1260e6, 'depreciation + amortization');
  assert.equal(p.data.buybacks.FY2025.v, 2900e6); assert.equal(p.data.debtRepaid.FY2025.v, 4800e6);
  assert.equal(p.data.capexPPE.FY2025.v, 1100e6); assert.equal(p.data.debtTotal.FY2025.v, 7400e6);
  const m = buildModel(p, {years: 5});
  assert.equal(m.lines.opIncome.FY2025.v, 400e6, 'revenue - cost of sales - SG&A');
  assert.equal(m.lines.otherNonop.FY2025.v, 230e6 - 400e6 + 450e6, 'finance costs and other items stay below the line');
});
