// Turns SEC EDGAR "companyfacts" XBRL JSON into a standard set of annual and quarterly lines.
// Pure functions only (no DOM, no fetch) so the same code runs in the browser and in node tests.
//
// How periods are built
// - Fiscal years: 350–380 day durations reported in a 10-K / 20-F / 40-F for the core lines.
// - Quarters: a reported ~3-month value when the filing has one; otherwise year-to-date
//   differences (6M − 3M, 9M − 6M, FY − 9M). Differenced values are flagged `d: true`
//   ("computed here") so the page can style them.
// - Restatements: when two filings report the same period, the later filing wins.
// - Balance sheet: point-in-time values at each fiscal year end and quarter end.

import {tagsFor} from './tagmap.js';

const DAY = 86400000;
const dur = (s, e) => (Date.parse(e) - Date.parse(s)) / DAY + 1;
const near = (a, b, tol = 10) => Math.abs(Date.parse(a) - Date.parse(b)) <= tol * DAY;
const ANNUAL_FORMS = /^(10-K|10-KT|20-F|40-F|PROSPECTUS)(\/A)?$/;   // PROSPECTUS: audited years read from a new listing's S-1 / 424B4 (prospectus.js)
const OK_FORMS = /^(10-K|10-KT|10-Q|20-F|40-F|6-K|PROSPECTUS)(\/A)?$/;

// Line definitions. `tags` are tried in order per period (first one reported wins), so a company
// that switched tags between years still gets a continuous line. `unit` is the XBRL unit key.
export const LINES = {
  // Income statement (flows)
  revenue: {flow: true, tags: ['Revenues', 'RevenueFromContractWithCustomerExcludingAssessedTax',
    'RevenueFromContractWithCustomerIncludingAssessedTax', 'SalesRevenueNet', 'SalesRevenueGoodsNet',
    'RevenuesNetOfInterestExpense', 'RevenueFromContractWithCustomerProductAndService', 'TotalRevenuesAndOtherIncome',
    'GrossInvestmentIncomeOperating', 'InvestmentIncomeInterestAndDividend', 'InterestAndDividendIncomeOperating',
    'TdRevenueFromFilings']},   // last: read from the filings' own tables where companyfacts stops (see revenueFromFilings)
  cogs: {flow: true, tags: ['CostOfRevenue', 'CostOfGoodsAndServicesSold', 'CostOfGoodsSold', 'CostOfServices',
    'CostOfGoodsAndServiceExcludingDepreciationDepletionAndAmortization']},
  grossProfit: {flow: true, tags: ['GrossProfit']},
  rnd: {flow: true, tags: ['ResearchAndDevelopmentExpense', 'ResearchAndDevelopmentExpenseExcludingAcquiredInProcessCost']},
  sga: {flow: true, tags: ['SellingGeneralAndAdministrativeExpense', 'GeneralAndAdministrativeExpense']},
  opex: {flow: true, tags: ['OperatingExpenses', 'CostsAndExpenses']},
  opIncome: {flow: true, tags: ['OperatingIncomeLoss']},
  // other operating income, gains on asset and business sales included (why EBIT can sit above gross profit)
  otherOpIncome: {flow: true, tags: ['OtherOperatingIncomeExpenseNet', 'OtherOperatingIncome']},
  // gains on selling assets (VMC's $236M in 1Q14 sits in operating income), for the EBIT-above-gross-profit check
  // total costs and expenses as the company tags it (RYN 2009 nets its fuel tax credits in it), for the EBIT check
  totalCosts: {flow: true, tags: ['CostsAndExpenses']},
  // equity-method earnings, which some companies count in operating income (NRP's stake in Sisecam Wyoming)
  equityIncome: {flow: true, tags: ['IncomeLossFromEquityMethodInvestments']},
  gainOnSale: {flow: true, tags: ['GainLossOnDispositionOfAssets1', 'GainLossOnDispositionOfAssets', 'GainLossOnSaleOfPropertyPlantEquipment', 'GainLossOnSaleOfOtherAssets',
    'GainLossOnDispositionOfIntangibleAssets']},
  interestExp: {flow: true, tags: ['InterestExpense', 'InterestExpenseNonoperating', 'InterestExpenseDebt',
    'InterestAndDebtExpense', 'InterestExpenseNet', 'InterestExpenseOperating']},
  interestNonopNet: {flow: true, tags: ['InterestIncomeExpenseNonoperatingNet']},
  pretax: {flow: true, tags: ['IncomeLossFromContinuingOperationsBeforeIncomeTaxesExtraordinaryItemsNoncontrollingInterest',
    'IncomeLossFromContinuingOperationsBeforeIncomeTaxesMinorityInterestAndIncomeLossFromEquityMethodInvestments',
    'IncomeLossFromContinuingOperationsBeforeIncomeTaxesDomestic']},
  tax: {flow: true, tags: ['IncomeTaxExpenseBenefit']},
  netIncomeTotal: {flow: true, tags: ['ProfitLoss']},
  // net income before preferred dividends (to fill net income including NCI where the company has none)
  netIncomeParent: {flow: true, tags: ['NetIncomeLoss']},
  netIncome: {flow: true, tags: ['NetIncomeLossAvailableToCommonStockholdersBasic', 'NetIncomeLoss', 'NetIncomeLossAllocatedToLimitedPartners', 'ProfitLoss']},
  // the numerator of diluted EPS where the company tags it (convertible preferred or units added back: NRP)
  netIncomeDiluted: {flow: true, tags: ['NetIncomeLossAvailableToCommonStockholdersDiluted', 'NetIncomeLossAttributableToParentDiluted',
    'NetIncomeLossFromContinuingOperationsAvailableToCommonShareholdersDiluted']},
  // the adjustment from net income to the diluted numerator (CRON 2019: warrant and derivative gains taken out)
  dilutiveAdj: {flow: true, tags: ['DilutiveSecurities']},
  // preferred dividends (GFL's IFRS net income to owners is before them; its EPS is after)
  prefDiv: {flow: true, tags: ['PreferredStockDividendsIncomeStatementImpact', 'DividendsPreferredStock']},
  // discontinued operations (a business sold or held for sale), after tax: earnings for multiples leave it out
  discOps: {flow: true, tags: ['IncomeLossFromDiscontinuedOperationsNetOfTaxAttributableToReportingEntity', 'IncomeLossFromDiscontinuedOperationsNetOfTax',
    'IncomeLossFromDiscontinuedOperationsNetOfTaxIncludingPortionAttributableToNoncontrollingInterest']},
  epsContDiluted: {flow: true, unit: 'USD/shares', perShare: true, tags: ['IncomeLossFromContinuingOperationsPerDilutedShare', 'IncomeLossFromContinuingOperationsPerBasicAndDilutedShare']},
  epsDiluted: {flow: true, unit: 'USD/shares', perShare: true, tags: ['EarningsPerShareDiluted', 'EarningsPerShareBasicAndDiluted',
    'NetIncomeLossNetOfTaxPerOutstandingLimitedPartnershipUnitDiluted', 'NetIncomeLossPerOutstandingLimitedPartnershipAndGeneralPartnershipUnitBasicAndDiluted', 'NetIncomeLossPerOutstandingLimitedPartnershipUnitBasicNetOfTax']},
  epsBasic: {flow: true, unit: 'USD/shares', perShare: true, tags: ['EarningsPerShareBasic', 'EarningsPerShareBasicAndDiluted',
    'NetIncomeLossPerOutstandingLimitedPartnershipUnitBasicNetOfTax', 'NetIncomeLossPerOutstandingLimitedPartnershipAndGeneralPartnershipUnitBasicAndDiluted']},
  sharesDiluted: {flow: true, unit: 'shares', avg: true, tags: ['WeightedAverageNumberOfDilutedSharesOutstanding',
    'WeightedAverageNumberOfShareOutstandingBasicAndDiluted', 'WeightedAverageLimitedPartnershipUnitsOutstandingDiluted', 'WeightedAverageLimitedPartnershipUnitsOutstanding']},
  sharesBasic: {flow: true, unit: 'shares', avg: true, tags: ['WeightedAverageNumberOfSharesOutstandingBasic',
    'WeightedAverageNumberOfShareOutstandingBasicAndDiluted', 'WeightedAverageLimitedPartnershipUnitsOutstanding']},
  // Cash flow (flows)
  da: {flow: true, tags: ['DepreciationDepletionAndAmortization', 'DepreciationAmortizationAndAccretionNet',
    'DepreciationAndAmortization', 'Depreciation']},
  sbc: {flow: true, tags: ['ShareBasedCompensation', 'AllocatedShareBasedCompensationExpense']},
  cfo: {flow: true, tags: ['NetCashProvidedByUsedInOperatingActivities', 'NetCashProvidedByUsedInOperatingActivitiesContinuingOperations']},
  // "other" PP&E before "productive assets": the second can include purchases of land and other assets beside
  // capital expenditures (Rayonier's timberland purchases, $458.5M in 2022)
  capexPPE: {flow: true, tags: ['PaymentsToAcquirePropertyPlantAndEquipment', 'PaymentsToAcquireOtherPropertyPlantAndEquipment', 'PaymentsToAcquireProductiveAssets',
    'PaymentsForCapitalImprovements', 'PaymentsToAcquireOilAndGasPropertyAndEquipment', 'PaymentsToExploreAndDevelopOilAndGasProperties',
    'PaymentsToAcquireMiningAssets']},
  capexSoftware: {flow: true, tags: ['PaymentsToDevelopSoftware', 'PaymentsForSoftware']},
  acquisitions: {flow: true, tags: ['PaymentsToAcquireBusinessesNetOfCashAcquired', 'PaymentsToAcquireBusinessesGross',
    'PaymentsToAcquireBusinessesNetOfCashAcquiredAndPurchasesOfIntangibleAndOtherAssets']},
  // Capital allocation extras: property bought and developed (REITs), stock sold, net short-term borrowing
  reAcquisitions: {flow: true, tags: ['PaymentsToAcquireRealEstate', 'PaymentsToAcquireRealEstateHeldForInvestment', 'PaymentsToAcquireCommercialRealEstate']},
  reDevelop: {flow: true, tags: ['PaymentsToDevelopRealEstateAssets', 'PaymentsForConstructionInProcess']},
  stockIssued: {flow: true, tags: ['ProceedsFromIssuanceOfCommonStock', 'ProceedsFromIssuanceOrSaleOfEquity']},
  optionsExercised: {flow: true, tags: ['ProceedsFromStockOptionsExercised']},
  stDebtNet: {flow: true, tags: ['ProceedsFromRepaymentsOfShortTermDebt', 'ProceedsFromRepaymentsOfCommercialPaper']},
  cfi: {flow: true, tags: ['NetCashProvidedByUsedInInvestingActivities', 'NetCashProvidedByUsedInInvestingActivitiesContinuingOperations']},
  buybacks: {flow: true, tags: ['PaymentsForRepurchaseOfCommonStock', 'PaymentsForRepurchaseOfEquity']},
  // Share counts behind the dilution bridge (House Style V2, 3.2), from the equity statement. Only facts tagged
  // without a class axis reach companyfacts, so many companies show some of these and not others.
  shRepurchased: {flow: true, unit: 'shares', tags: ['StockRepurchasedDuringPeriodShares', 'StockRepurchasedAndRetiredDuringPeriodShares', 'TreasuryStockSharesAcquired']},
  shIssOptions: {flow: true, unit: 'shares', tags: ['StockIssuedDuringPeriodSharesStockOptionsExercised']},
  shIssAwards: {flow: true, unit: 'shares', tags: ['StockIssuedDuringPeriodSharesRestrictedStockAwardNetOfForfeitures', 'StockIssuedDuringPeriodSharesShareBasedCompensation',
    'StockIssuedDuringPeriodSharesRestrictedStockAwardGross', 'StockIssuedDuringPeriodSharesVestingOfRestrictedStockUnits']},
  shIssEspp: {flow: true, unit: 'shares', tags: ['StockIssuedDuringPeriodSharesEmployeeStockPurchasePlans']},
  shIssConvert: {flow: true, unit: 'shares', tags: ['StockIssuedDuringPeriodSharesConversionOfConvertibleSecurities']},
  shIssAcq: {flow: true, unit: 'shares', tags: ['StockIssuedDuringPeriodSharesAcquisitions']},
  shIssNew: {flow: true, unit: 'shares', tags: ['StockIssuedDuringPeriodSharesNewIssues']},
  dividends: {flow: true, tags: ['PaymentsOfDividendsCommonStock', 'PaymentsOfDividends', 'PaymentsOfOrdinaryDividends',
    'DistributionMadeToLimitedPartnerCashDistributionsPaid', 'PaymentsOfCapitalDistribution', 'DistributionMadeToLimitedLiabilityCompanyLLCMemberCashDistributionsPaid']},
  debtIssued: {flow: true, tags: ['ProceedsFromIssuanceOfLongTermDebt', 'ProceedsFromIssuanceOfDebt', 'ProceedsFromDebtNetOfIssuanceCosts']},
  debtRepaid: {flow: true, tags: ['RepaymentsOfLongTermDebt', 'RepaymentsOfDebt']},
  cff: {flow: true, tags: ['NetCashProvidedByUsedInFinancingActivities', 'NetCashProvidedByUsedInFinancingActivitiesContinuingOperations']},
  fx: {flow: true, tags: ['EffectOfExchangeRateOnCashCashEquivalentsRestrictedCashAndRestrictedCashEquivalents', 'EffectOfExchangeRateOnCashAndCashEquivalents']},
  cashChange: {flow: true, tags: ['CashCashEquivalentsRestrictedCashAndRestrictedCashEquivalentsPeriodIncreaseDecreaseIncludingExchangeRateEffect',
    'CashAndCashEquivalentsPeriodIncreaseDecrease', 'CashCashEquivalentsRestrictedCashAndRestrictedCashEquivalentsPeriodIncreaseDecreaseExcludingExchangeRateEffect']},
  // Balance sheet (instants)
  cash: {tags: ['CashAndCashEquivalentsAtCarryingValue', 'CashCashEquivalentsRestrictedCashAndRestrictedCashEquivalents', 'Cash']},
  stInvest: {tags: ['ShortTermInvestments', 'MarketableSecuritiesCurrent', 'AvailableForSaleSecuritiesDebtSecuritiesCurrent']},
  // Non-core long-term holdings (securities, equity-method stakes): taken out of EV, since their income sits below EBITDA
  ltInvest: {tags: ['LongTermInvestments', 'MarketableSecuritiesNoncurrent', 'AvailableForSaleSecuritiesDebtSecuritiesNoncurrent', 'EquityMethodInvestments']},
  receivables: {tags: ['AccountsReceivableNetCurrent', 'ReceivablesNetCurrent', 'AccountsNotesAndLoansReceivableNetCurrent']},
  inventory: {tags: ['InventoryNet', 'InventoryFinishedGoodsNetOfReserves']},
  currentAssets: {tags: ['AssetsCurrent']},
  // mineral rights where a company has no PP&E line (Natural Resource Partners: its depletion runs on them)
  ppe: {tags: ['PropertyPlantAndEquipmentNet', 'PropertyPlantAndEquipmentAndFinanceLeaseRightOfUseAssetAfterAccumulatedDepreciationAndAmortization', 'MineralPropertiesNet']},
  rou: {tags: ['OperatingLeaseRightOfUseAsset']},
  goodwill: {tags: ['Goodwill']},
  intangibles: {tags: ['IntangibleAssetsNetExcludingGoodwill', 'FiniteLivedIntangibleAssetsNet']},
  assets: {tags: ['Assets']},
  payables: {tags: ['AccountsPayableCurrent', 'AccountsPayableAndAccruedLiabilitiesCurrent']},
  currentLiab: {tags: ['LiabilitiesCurrent']},
  debtTotal: {tags: ['LongTermDebt', 'DebtLongtermAndShorttermCombinedAmount', 'LongTermDebtAndCapitalLeaseObligationsIncludingCurrentMaturities',
    'DebtInstrumentCarryingAmount']},
  debtNoncurrent: {tags: ['LongTermDebtNoncurrent', 'LongTermDebtAndCapitalLeaseObligations', 'LongTermNotesPayable',
    'ConvertibleNotesPayableNoncurrent', 'SeniorLongTermNotes']},
  debtCurrent: {tags: ['LongTermDebtCurrent', 'DebtCurrent', 'LongTermDebtAndCapitalLeaseObligationsCurrent']},
  notesPay: {tags: ['NotesPayable', 'SeniorNotes', 'UnsecuredDebt']},
  securedDebt: {tags: ['SecuredDebt']},
  stBorrow: {tags: ['ShortTermBorrowings', 'CommercialPaper', 'LinesOfCreditCurrent']},
  leaseLiab: {tags: ['OperatingLeaseLiability']},
  leaseLiabCur: {tags: ['OperatingLeaseLiabilityCurrent']},
  leaseLiabNon: {tags: ['OperatingLeaseLiabilityNoncurrent']},
  // Operating lease cost (straight-line rent) and the lease discount rate, for the lease-adjusted figures
  leaseCost: {flow: true, tags: ['OperatingLeaseCost', 'OperatingLeaseExpense', 'OperatingLeasesRentExpenseNet']},
  leaseRate: {unit: 'pure', tags: ['OperatingLeaseWeightedAverageDiscountRatePercent']},
  liabilities: {tags: ['Liabilities']},
  cashTotal: {tags: ['CashCashEquivalentsRestrictedCashAndRestrictedCashEquivalents', 'CashAndCashEquivalentsAtCarryingValue']},
  liabAndEquity: {tags: ['LiabilitiesAndStockholdersEquity']},
  tempEquity: {tags: ['TemporaryEquityCarryingAmountIncludingPortionAttributableToNoncontrollingInterests', 'RedeemableNoncontrollingInterestEquityCarryingAmount',
    'TemporaryEquityCarryingAmountAttributableToParent']},
  // the two parts, for filers that tag both and no total (PLBY 2024: redeemable minority interest and preferred)
  tempEquityNci: {tags: ['RedeemableNoncontrollingInterestEquityCarryingAmount']},
  tempEquityParent: {tags: ['TemporaryEquityCarryingAmountAttributableToParent']},
  equity: {tags: ['StockholdersEquity', 'StockholdersEquityIncludingPortionAttributableToNoncontrollingInterest', 'PartnersCapital', 'MembersEquity',
    'PartnersCapitalIncludingPortionAttributableToNoncontrollingInterest']},
  // noncontrolling interests in equity: what the total has beyond the parent's equity
  nci: {tags: ['MinorityInterest']},
  equityTotal: {tags: ['StockholdersEquityIncludingPortionAttributableToNoncontrollingInterest', 'StockholdersEquity',
    'PartnersCapitalIncludingPortionAttributableToNoncontrollingInterest', 'PartnersCapital', 'MembersEquity']},
  sharesOut: {unit: 'shares', tags: ['CommonStockSharesOutstanding', 'LimitedPartnersCapitalAccountUnitsOutstanding']},
  employees: {unit: 'pure', dei: true, tags: ['EntityNumberOfEmployees']},
  // Banks
  interestIncome: {flow: true, tags: ['InterestAndDividendIncomeOperating', 'InterestIncomeOperating', 'InterestAndFeeIncomeLoansAndLeases']},
  nii: {flow: true, tags: ['InterestIncomeExpenseNet', 'InterestIncomeExpenseOperatingNet']},
  provision: {flow: true, tags: ['ProvisionForLoanLeaseAndOtherLosses', 'ProvisionForLoanAndLeaseLosses', 'ProvisionForCreditLossesNet', 'CreditLossExpenseReversal', 'ProvisionForLoanLossesExpensed']},
  nonIntIncome: {flow: true, tags: ['NoninterestIncome']},
  nonIntExpense: {flow: true, tags: ['NoninterestExpense']},
  nco: {flow: true, tags: ['FinancingReceivableExcludingAccruedInterestAllowanceForCreditLossWriteoffAfterRecovery', 'AllowanceForLoanAndLeaseLossesWriteOffsNet', 'FinancingReceivableAllowanceForCreditLossesWriteOffsNet']},
  deposits: {tags: ['Deposits']},
  // For deposit and loan betas: interest paid on deposits, interest-bearing deposits, and interest and fees on loans
  depIntExp: {flow: true, tags: ['InterestExpenseDeposits']},
  ibDeposits: {tags: ['InterestBearingDepositLiabilities']},
  ibDepDom: {tags: ['InterestBearingDepositLiabilitiesDomestic']},
  ibDepFor: {tags: ['InterestBearingDepositLiabilitiesForeign']},
  loanIntInc: {flow: true, tags: ['InterestAndFeeIncomeLoansAndLeases', 'InterestAndFeeIncomeLoansAndLeasesHeldInPortfolio']},
  loans: {tags: ['FinancingReceivableExcludingAccruedInterestBeforeAllowanceForCreditLoss', 'LoansAndLeasesReceivableNetOfDeferredIncome', 'LoansAndLeasesReceivableGrossCarryingAmount', 'FinancingReceivableBeforeAllowanceForCreditLoss']},
  allowance: {tags: ['FinancingReceivableAllowanceForCreditLossExcludingAccruedInterest', 'FinancingReceivableAllowanceForCreditLosses', 'LoansAndLeasesReceivableAllowance']},
  securitiesAfs: {tags: ['AvailableForSaleSecuritiesDebtSecurities', 'DebtSecuritiesAvailableForSaleExcludingAccruedInterest']},
  securitiesHtm: {tags: ['HeldToMaturitySecurities', 'DebtSecuritiesHeldToMaturityExcludingAccruedInterestAfterAllowanceForCreditLoss', 'HeldToMaturitySecuritiesAmortizedCostAfterAllowanceForCreditLoss']},
  // Preferred carried in paid-in capital at a nominal par (American Express from 2026): valued at shares × liquidation preference
  prefSharesOut: {unit: 'shares', tags: ['PreferredStockSharesOutstanding']},
  prefLiqPerShare: {unit: 'USD/shares', perShare: true, tags: ['PreferredStockLiquidationPreference', 'PreferredStockRedemptionPricePerShare']},
  preferred: {tags: ['PreferredStockValue', 'PreferredStockValueOutstanding', 'PreferredStockIncludingAdditionalPaidInCapitalNetOfDiscount', 'PreferredStockIncludingAdditionalPaidInCapital']},
  // Insurers
  // Prior-year reserve development: negative is favorable (Progressive's 10-Q supplemental table, the 10-K roll-forward)
  pyd: {flow: true, tags: ['SupplementalInformationForPropertyCasualtyInsuranceUnderwritersPriorYearClaimsAndClaimsAdjustmentExpense', 'LiabilityForUnpaidClaimsAndClaimsAdjustmentExpenseIncurredClaimsPriorYears']},
  premiumsEarned: {flow: true, tags: ['PremiumsEarnedNet', 'PremiumsEarnedNetPropertyAndCasualty', 'PremiumsEarnedNetLife']},
  premiumsWritten: {flow: true, tags: ['PremiumsWrittenNet', 'SupplementaryInsuranceInformationPremiumsWritten']},
  lossesIncurred: {flow: true, tags: ['PolicyholderBenefitsAndClaimsIncurredNet', 'IncurredClaimsPropertyCasualtyAndLiability', 'LiabilityForUnpaidClaimsAndClaimsAdjustmentExpenseIncurredClaims1', 'BenefitsLossesAndExpenses']},
  acqCost: {flow: true, tags: ['DeferredPolicyAcquisitionCostAmortizationExpense', 'SupplementaryInsuranceInformationAmortizationOfDeferredPolicyAcquisitionCosts']},
  otherUwExp: {flow: true, tags: ['OtherUnderwritingExpense', 'GeneralInsuranceExpense', 'OtherCostAndExpenseOperating']},
  netInvIncome: {flow: true, tags: ['NetInvestmentIncome', 'InterestAndDividendIncomeOperating']},
  claimReserves: {tags: ['LiabilityForClaimsAndClaimsAdjustmentExpense', 'LiabilityForUnpaidClaimsAndClaimsAdjustmentExpenseNet']},
  unearnedPrem: {tags: ['UnearnedPremiums']},
  investments: {tags: ['Investments', 'InvestmentsFairValueDisclosure', 'MarketableSecurities']},
  // REITs
  reGross: {tags: ['RealEstateInvestmentPropertyAtCost', 'RealEstateGrossAtCarryingValue']},
  reNet: {tags: ['RealEstateInvestmentPropertyNet']},
  reImpair: {flow: true, tags: ['ImpairmentOfRealEstate', 'RealEstateImpairmentCharges']},
  reGain: {flow: true, tags: ['GainLossOnSaleOfRealEstateInvestmentProperty', 'GainsLossesOnSalesOfInvestmentRealEstate', 'GainLossOnSaleOfPropertiesNetOfApplicableIncomeTaxes', 'GainLossOnSaleOfProperties', 'GainLossOnDispositionOfRealEstateDiscontinuedOperations']},
  reDA: {flow: true, tags: ['DepreciationAndAmortizationRealEstate', 'RealEstateDepreciationAndAmortization', 'DepreciationDepletionAndAmortization', 'DepreciationAndAmortization']},
  // Commodity producers
  explorationExp: {flow: true, tags: ['ExplorationExpense', 'ResultsOfOperationsExplorationExpense']},
  liftingCost: {flow: true, tags: ['ResultsOfOperationsProductionOrLiftingCosts']},
  prodTax: {flow: true, tags: ['ProductionTaxExpense', 'TaxesExcludingIncomeAndExciseTaxes']},
  ogRevenue: {flow: true, tags: ['ResultsOfOperationsRevenueFromOilAndGasProducingActivities']},
  ogResults: {flow: true, tags: ['ResultsOfOperationsOilAndGasProducingActivitiesNetIncomeExcludingCorporateOverheadAndInterestCosts']},
  hedgeGain: {flow: true, tags: ['GainLossOnOilAndGasHedgingActivity', 'DerivativeGainLossOnDerivativeNet']},
  impairOG: {flow: true, tags: ['ImpairmentOfOilAndGasProperties', 'ImpairmentOfLongLivedAssetsHeldForUse']},
  aro: {tags: ['AssetRetirementObligation', 'AssetRetirementObligationsNoncurrent']},
  // Debt maturities as of each balance-sheet date (principal due in year 1 to 5 and after); the forecast repays on this schedule
  debtMat1: {tags: ['LongTermDebtMaturitiesRepaymentsOfPrincipalInNextTwelveMonths', 'LongTermDebtMaturitiesRepaymentsOfPrincipalRemainderOfFiscalYear']},
  debtMat2: {tags: ['LongTermDebtMaturitiesRepaymentsOfPrincipalInYearTwo']},
  debtMat3: {tags: ['LongTermDebtMaturitiesRepaymentsOfPrincipalInYearThree']},
  debtMat4: {tags: ['LongTermDebtMaturitiesRepaymentsOfPrincipalInYearFour']},
  debtMat5: {tags: ['LongTermDebtMaturitiesRepaymentsOfPrincipalInYearFive']},
  debtMatAfter: {tags: ['LongTermDebtMaturitiesRepaymentsOfPrincipalAfterYearFive']},
  restrictedCash: {tags: ['RestrictedCashCurrent', 'RestrictedCashAndCashEquivalentsAtCarryingValue']},
  ogCapex: {flow: true, tags: ['CostsIncurredOilAndGasPropertyAcquisitionExplorationAndDevelopmentActivities']},
};

// Minimal IFRS mapping so foreign filers (20-F) still get the core lines.
const IFRS = {
  revenue: ['Revenue', 'RevenueFromContractsWithCustomers'], cogs: ['CostOfSales'], grossProfit: ['GrossProfit'],
  rnd: ['ResearchAndDevelopmentExpense'], sga: ['SellingGeneralAndAdministrativeExpense'],
  opIncome: ['ProfitLossFromOperatingActivities'], interestExp: ['InterestExpense', 'FinanceCosts'],
  pretax: ['ProfitLossBeforeTax'], tax: ['IncomeTaxExpenseContinuingOperations'],
  netIncome: ['ProfitLossAttributableToOwnersOfParent', 'ProfitLoss'], netIncomeTotal: ['ProfitLoss'],
  prefDiv: ['AdjustmentToProfitLossForPreferenceShareDividends'],
  epsDiluted: ['DilutedEarningsLossPerShare'], epsBasic: ['BasicEarningsLossPerShare'],
  // continuing operations, for P/E when a business was sold (GFL's Environmental Services, 2025)
  epsContDiluted: ['DilutedEarningsLossPerShareFromContinuingOperations'], discOps: ['ProfitLossFromDiscontinuedOperations'],
  sharesDiluted: ['AdjustedWeightedAverageShares'], sharesBasic: ['WeightedAverageShares'],
  da: ['DepreciationAndAmortisationExpense', 'DepreciationAmortisationAndImpairmentLossReversalOfImpairmentLossRecognisedInProfitOrLoss'],
  sbc: ['AdjustmentsForSharebasedPayments', 'ExpenseFromSharebasedPaymentTransactionsWithEmployees'],
  cfo: ['CashFlowsFromUsedInOperatingActivities'],
  capexPPE: ['PurchaseOfPropertyPlantAndEquipmentClassifiedAsInvestingActivities', 'PurchaseOfPropertyPlantAndEquipmentIntangibleAssetsOtherThanGoodwillInvestmentPropertyAndOtherNoncurrentAssets'],
  capexSoftware: ['PurchaseOfIntangibleAssetsClassifiedAsInvestingActivities'],
  acquisitions: ['CashFlowsUsedInObtainingControlOfSubsidiariesOrOtherBusinessesClassifiedAsInvestingActivities'],
  cfi: ['CashFlowsFromUsedInInvestingActivities'],
  stockIssued: ['ProceedsFromIssuingShares', 'ProceedsFromIssueOfOrdinaryShares'], buybacks: ['PaymentsToAcquireOrRedeemEntitysShares'],
  dividends: ['DividendsPaidClassifiedAsFinancingActivities', 'DividendsPaid'],
  debtIssued: ['ProceedsFromBorrowingsClassifiedAsFinancingActivities', 'ProceedsFromNoncurrentBorrowings'],
  debtRepaid: ['RepaymentsOfBorrowingsClassifiedAsFinancingActivities', 'RepaymentsOfNoncurrentBorrowings'],
  cff: ['CashFlowsFromUsedInFinancingActivities'], fx: ['EffectOfExchangeRateChangesOnCashAndCashEquivalents'],
  cashChange: ['IncreaseDecreaseInCashAndCashEquivalents'],
  cash: ['CashAndCashEquivalents'], receivables: ['TradeAndOtherCurrentReceivables', 'CurrentTradeReceivables'], inventory: ['Inventories'],
  assets: ['Assets'], currentAssets: ['CurrentAssets'], ppe: ['PropertyPlantAndEquipment', 'PropertyPlantAndEquipmentIncludingRightofuseAssets'],
  ltInvest: ['InvestmentsAccountedForUsingEquityMethod', 'NoncurrentFinancialAssets'],
  rou: ['RightofuseAssets'], goodwill: ['Goodwill'], intangibles: ['IntangibleAssetsOtherThanGoodwill'],
  payables: ['TradeAndOtherCurrentPayables'], currentLiab: ['CurrentLiabilities'],
  debtTotal: ['Borrowings'], debtNoncurrent: ['NoncurrentPortionOfNoncurrentBorrowings', 'LongtermBorrowings'],
  debtCurrent: ['CurrentBorrowingsAndCurrentPortionOfNoncurrentBorrowings', 'CurrentPortionOfLongtermBorrowings'],
  leaseLiab: ['LeaseLiabilities'], leaseLiabCur: ['CurrentLeaseLiabilities'], leaseLiabNon: ['NoncurrentLeaseLiabilities'],
  // Under IFRS 16 rent is lease principal plus lease interest, both paid in cash
  leaseCost: ['PaymentsOfLeaseLiabilitiesClassifiedAsFinancingActivities', 'RepaymentsOfLeaseLiabilities'],
  leaseInt: ['InterestExpenseOnLeaseLiabilities', 'InterestPaidOnLeaseLiabilities'],
  liabilities: ['Liabilities'], liabAndEquity: ['EquityAndLiabilities'],
  equity: ['EquityAttributableToOwnersOfParent'], equityTotal: ['Equity'], sharesOut: ['NumberOfSharesOutstanding'],
};
// IFRS filers often tag depreciation and amortization only as their parts
const IFRS_DA_PARTS = ['DepreciationPropertyPlantAndEquipment', 'AmortisationIntangibleAssetsOtherThanGoodwill', 'DepreciationRightofuseAssets'];

// Pull the entries for one tag in one unit, keeping only periodic report forms. For a duplicated
// period, the most recently filed value wins.
// Share counts and per-share values filed before a stock split are put on the post-split basis
// (shares × factor, per-share ÷ factor) and marked adjusted. Filings after the split restate the
// recent comparatives themselves; older periods only exist on the old basis.
let SPLITS = [];
let CIK = 0;   // the company being parsed, for its hand-kept tag choices (tagmap.js)
function adjustForSplits(e, unit) {
  if (!SPLITS.length || !(unit === 'shares' || /\/shares$/.test(unit))) return e;
  let f = 1;
  for (const sp of SPLITS) if ((e.filed || '') < sp.after && e.end < sp.after) f *= sp.factor;
  if (f === 1) return e;
  return {...e, val: unit === 'shares' ? e.val * f : e.val / f, adj: true};
}

// Find splits from the data itself: the same period re-reported in a later filing with every share
// count multiplied by one round factor (2, 3, 5, 10, 1/10 …). At least two periods must agree.
export function detectSplits(facts) {
  const list = [];
  // EPS for a period as filed by a date (on or before it) or in a filing on or after it
  const epsList = ['EarningsPerShareDiluted', 'EarningsPerShareBasicAndDiluted', 'EarningsPerShareBasic'].flatMap(t => facts?.['us-gaap']?.[t]?.units?.['USD/shares'] || []);
  const epsAt = (start, end, filed, after) => {
    const xs = epsList.filter(e => e.start === start && e.end === end && e.val && (after ? e.filed >= filed : e.filed <= filed)).sort((a, b) => a.filed.localeCompare(b.filed));
    return (after ? xs[0] : xs[xs.length - 1])?.val || null;
  };
  for (const tag of ['WeightedAverageNumberOfDilutedSharesOutstanding', 'WeightedAverageNumberOfSharesOutstandingBasic']) {
    const u = facts?.['us-gaap']?.[tag]?.units?.shares || [];
    const by = new Map();
    for (const e of u) { if (!e.start || !OK_FORMS.test(e.form || '') || !(e.val > 0)) continue; const k = e.start + '|' + e.end; (by.get(k) || by.set(k, []).get(k)).push(e); }
    for (const es of by.values()) {
      es.sort((a, b) => (a.filed || '').localeCompare(b.filed || ''));
      for (let i = 1; i < es.length; i++) {
        const r = es[i].val / es[i - 1].val;
        if (r > 0.7 && r < 1.4) continue;
        // A share count re-filed at the wrong scale (ALLY's 2017 10-K gave 2015 shares in thousands), not a split:
        // a later filing goes back to the old count, or the same period's EPS didn't move the other way
        if (es.slice(i + 1).some(x => Math.abs(x.val / es[i - 1].val - 1) < 0.03)) break;
        const e0 = epsAt(es[i].start, es[i].end, es[i - 1].filed, false), e1 = epsAt(es[i].start, es[i].end, es[i].filed, true);
        if (e0 && e1 && Math.abs(e1 / e0 - 1) < 0.03) break;
        list.push({r, after: es[i].filed, end: es[i].end, lo: es[i - 1].filed, v0: es[i - 1].val});
        break;
      }
    }
  }
  const nice = r => { const x = r >= 1 ? r : 1 / r; const n = Math.round(x * 2) / 2; return Math.abs(x / n - 1) < 0.03 && n >= 1.5 ? (r >= 1 ? n : 1 / n) : null; };
  const groups = [];
  for (const c of list) {
    const n = nice(c.r); if (!n) continue;
    const g = groups.find(g => g.factor === n && Math.abs(Date.parse(g.after) - Date.parse(c.after)) < 200 * DAY);
    if (g) { g.n++; if (c.after < g.after) g.after = c.after; if (c.lo > g.lo) { g.lo = c.lo; g.v0 = c.v0; } } else groups.push({factor: n, after: c.after, n: 1, lo: c.lo, v0: c.v0});
  }
  // The split took effect between the last filing on the old scale and the first re-filing on the new one; the first
  // filing in between whose share counts are already on the new scale moves the date back (RYN's 3-for-2 split of
  // August 2011: its Q1 2011 count was re-filed on the new scale in April 2012, before Q2 2011's in July 2012)
  const allSh = (facts?.['us-gaap']?.WeightedAverageNumberOfDilutedSharesOutstanding?.units?.shares || []).filter(e => e.start && e.val > 0 && OK_FORMS.test(e.form || ''));
  for (const g of groups) {
    const x = allSh.filter(e => e.filed > g.lo && e.filed < g.after && Math.abs(e.val / g.v0 / g.factor - 1) < 0.2).sort((a, b) => a.filed.localeCompare(b.filed))[0];
    if (x) g.after = x.filed;
  }
  // two groups the date step moved onto the same split are one split (Amazon's 20-for-1 of 2022 was found twice, from
  // the 2022 re-filings and from later ones, and its older years were multiplied by 400)
  for (let i = groups.length - 1; i > 0; i--) {
    const j = groups.findIndex((g, k) => k < i && g.factor === groups[i].factor && Math.abs(Date.parse(g.after) - Date.parse(groups[i].after)) < 200 * DAY);
    if (j >= 0) { const a = groups[j], b = groups.splice(i, 1)[0]; a.n += b.n; if (b.after < a.after) a.after = b.after; }
  }
  const out = groups.filter(g => g.n >= 2);
  // The company's own split ratio tag (an instant on the split date). Its direction convention varies
  // (5-for-1 is tagged 5 or 0.2), so the share counts filed either side of the date decide it. This
  // catches splits whose pre-split periods are never re-reported in a later filing.
  const tagged = (facts?.['us-gaap']?.StockholdersEquityNoteStockSplitConversionRatio1?.units?.pure || []).filter(e => !e.start && e.val > 0 && e.end);
  const dil = (facts?.['us-gaap']?.WeightedAverageNumberOfDilutedSharesOutstanding?.units?.shares || facts?.['us-gaap']?.WeightedAverageNumberOfSharesOutstandingBasic?.units?.shares || []).filter(e => e.start && e.val > 0 && OK_FORMS.test(e.form || ''));
  for (const d of [...new Set(tagged.map(e => e.end))].sort()) {
    const v = tagged.find(e => e.end === d).val, f = nice(v >= 1 ? v : 1 / v); if (!f || f < 1.5) continue;
    if (out.some(g => Math.abs(Date.parse(g.after) - Date.parse(d)) < 200 * DAY)) continue;
    const before = dil.filter(e => e.filed < d).sort((a, b) => a.filed.localeCompare(b.filed) || a.end.localeCompare(b.end)).pop();
    const after = dil.filter(e => e.filed >= d).sort((a, b) => a.filed.localeCompare(b.filed) || b.end.localeCompare(a.end))[0];
    if (!before || !after) continue;
    const r = after.val / before.val;
    if (r > 1.8) out.push({factor: f, after: d, n: 0, tag: true});
    else if (r < 0.55) out.push({factor: 1 / f, after: d, n: 0, tag: true});
  }
  return out.sort((a, b) => a.after.localeCompare(b.after)).map(({factor, after, n, tag}) => ({factor, after, periods: n, ...(tag ? {from: 'split ratio tag'} : {})}));
}

function entries(facts, ns, tag, unit) {
  const u = facts?.[ns]?.[tag]?.units;
  if (!u) return [];
  let list = u[unit];
  // no figure in the reporting currency: another currency's, marked with it (CRON's IFRS years were in CAD)
  if (!list && unit === 'USD') { const k = Object.keys(u).find(x => /^[A-Z]{3}$/.test(x)); list = k ? u[k].map(e => ({...e, cur: k})) : null; }
  if (!list) return [];
  const best = new Map(), all = new Map();
  for (const e of list) {
    if (!OK_FORMS.test(e.form || '') || typeof e.val !== 'number') continue;
    const key = (e.start || '') + '|' + e.end;
    const prev = best.get(key);
    if (!prev || (e.filed || '') > (prev.filed || '')) best.set(key, adjustForSplits(e, unit));
    (all.get(key) || all.set(key, []).get(key)).push(e);
  }
  // Each period's latest figure. Beside it: `since`, the date its current value was first filed, and `hist`,
  // every value the period has had in the order filed ({val, first, form}), when it has had more than one
  // (a year restated after a business was sold, say). restatements() reads these.
  // A per-share figure re-filed at the wrong scale (QURE's 2020-21 10-Ks gave earlier years' EPS 1,000x, -2940 for
  // -2.94): when the latest value is a power of ten (100x or more) away from the first one filed, and no split
  // explains it, the latest value on the first one's scale is kept instead.
  // A per-share figure re-filed as exactly zero after a non-zero one (CLPT's 2015 10-Q gave 3Q14 EPS as 0, first
  // filed as −0.06): the last non-zero value is kept
  if (/\/shares$/.test(unit)) for (const [k, e] of best) {
    if (e.val !== 0) continue;
    const nz = [...all.get(k)].filter(x => x.val !== 0).sort((a, b) => (a.filed || '').localeCompare(b.filed || '')).pop();
    if (nz) { best.set(k, adjustForSplits(nz, unit)); all.set(k, all.get(k).filter(x => x.val !== 0)); }
  }
  // (share counts too: KSS's 2022 10-K gave fiscal 2019 diluted shares as 158, in millions)
  if (/\/shares$/.test(unit) || unit === 'shares') for (const [k, e] of best) {
    const es = [...all.get(k)].sort((a, b) => (a.filed || '').localeCompare(b.filed || ''));
    // per-share figures against the first filing; share counts against the middle of all the filings for the period
    // (NRP's first filing of 2014 units was itself 1,000x too large)
    const first = unit === 'shares' ? [...es].sort((a, b) => a.val - b.val)[es.length >> 1] : es[0];
    if (!first || e.adj || !first.val || !e.val) continue;
    const r = Math.abs(e.val / first.val), p = Math.round(Math.log10(r));
    if (Math.abs(p) < 2 || Math.abs(r / 10 ** p - 1) > 0.01) continue;
    const ok = es.filter(x => same(x.val, first.val)).pop();
    best.set(k, {...adjustForSplits(ok, unit), scaleFixed: e.val});
    all.set(k, es.filter(x => !(Math.abs(Math.round(Math.log10(Math.abs(x.val / first.val) || 1))) >= 2)));
  }
  return [...best.entries()].map(([k, e]) => {
    const h = history(all.get(k));
    return h.length > 1 ? {...e, since: h[h.length - 1].first, hist: h} : {...e, since: h[0]?.first || e.filed};
  });
}
// Distinct values of one period in filing order; a value equal to the one before it (within 0.05%) is the same value
const same = (a, b) => Math.abs(a - b) <= 0.0005 * Math.max(Math.abs(a), Math.abs(b)) + 1e-9;
function history(es) {
  const out = [];
  for (const e of [...es].sort((a, b) => (a.filed || '').localeCompare(b.filed || ''))) {
    const last = out[out.length - 1];
    if (last && same(last.val, e.val)) continue;
    out.push({val: e.val, first: e.filed || '', form: e.form, accn: e.accn});
  }
  return out;
}

// The reporting currency: of the currencies a core line is tagged in, the one its latest annual or quarterly report
// uses. A company that changed currency (51Talk: yuan to 2021, dollars from its 2022 20-F) is read in today's, not
// left at the year it switched; with one currency, that one.
function currencyOf(facts) {
  for (const ns of ['us-gaap', 'ifrs-full']) {
    for (const tag of ['Revenues', 'Revenue', 'Assets', 'NetIncomeLoss', 'ProfitLoss']) {
      const u = facts?.[ns]?.[tag]?.units; if (!u) continue;
      const ks = Object.keys(u).filter(x => /^[A-Z]{3}$/.test(x)); if (!ks.length) continue;
      if (ks.length === 1) return ks[0];
      const last = k => (u[k] || []).filter(e => OK_FORMS.test(e.form || '')).reduce((m, e) => (e.filed || '') > m ? e.filed : m, '');
      const n = k => (u[k] || []).filter(e => OK_FORMS.test(e.form || '')).length;
      return ks.filter(k => n(k) >= 2).sort((a, b) => last(b).localeCompare(last(a)))[0] || ks[0];
    }
  }
  return 'USD';
}

// All candidate entry lists for a line, in priority order.
function sources(facts, name, currency) {
  const def = LINES[name];
  const unit = def.unit === 'USD/shares' ? currency + '/shares' : (def.unit || currency);
  const out = tagsFor(name, def.tags, CIK).map(t => entries(facts, def.dei ? 'dei' : 'us-gaap', t, unit));
  for (const t of IFRS[name] || []) out.push(entries(facts, 'ifrs-full', t, unit));
  return out.filter(l => l.length);
}

// Find the fiscal years: annual-length periods from annual forms, on the core lines.
function fiscalYears(facts, currency) {
  const ends = [];
  const accnEnd = new Map(); // accession -> latest period end it reports (the filing's own year)
  for (const name of ['revenue', 'netIncome', 'cfo', 'opIncome', 'assets']) {
    for (const list of sources(facts, name, currency)) {
      for (const e of list) {
        const a = accnEnd.get(e.accn); if (!a || e.end > a) accnEnd.set(e.accn, e.end);
        if (!e.start || !ANNUAL_FORMS.test(e.form)) continue;
        const d = dur(e.start, e.end); if (d < 350 || d > 380) continue;
        ends.push(e);
      }
    }
  }
  ends.sort((a, b) => a.end.localeCompare(b.end));
  const fys = [];
  for (const e of ends) {
    const last = fys[fys.length - 1];
    if (last && near(last.end, e.end, 20)) continue;
    fys.push({start: e.start, end: e.end});
  }
  // Label each year by the fiscal year the company gave it in its own 10-K (the filing whose
  // latest period is this year); fall back to the calendar year of the year end.
  for (const fy of fys) {
    let label = null;
    for (const e of ends) {
      if (!near(e.end, fy.end, 20) || e.fp !== 'FY' || !e.fy) continue;
      const own = accnEnd.get(e.accn); if (own && near(own, fy.end, 20)) { label = e.fy; break; }
    }
    fy.own = label;
  }
  // The company's own labels sit at the calendar year of the year end, or one before it for years
  // ending in the first weeks of January. Use the offset most of its own labels agree on for every
  // year, so one mis-tagged filing can't push the whole history a year or two out.
  const endY = f => new Date(Date.parse(f.end) - 7 * DAY).getUTCFullYear();   // a year ending Jan 2 belongs to the year before
  const offs = {};
  for (const f of fys) if (f.own) { const o = f.own - endY(f); if (o === 0 || o === -1) offs[o] = (offs[o] || 0) + 1; }
  const off = (offs[-1] || 0) > (offs[0] || 0) ? -1 : 0;
  for (const f of fys) { f.fy = endY(f) + off; delete f.own; }
  // A 52/53-week year can end on Jan 1 one year and Dec 30 the next: keep labels unique.
  for (let i = 1; i < fys.length; i++) if (fys[i].fy <= fys[i - 1].fy) fys[i].fy = fys[i - 1].fy + 1;
  return fys;
}

// Quarter ends inside a fiscal year (from durations that start at the year's start, or discrete
// ~3-month periods ending inside it).
function quarterEnds(facts, currency, fy, complete) {
  const cands = [];
  for (const name of ['revenue', 'netIncome', 'cfo', 'opIncome']) {
    for (const list of sources(facts, name, currency)) {
      for (const e of list) {
        if (!e.start) continue;
        const d = dur(e.start, e.end);
        const inside = Date.parse(e.end) > Date.parse(fy.start) + 60 * DAY && Date.parse(e.end) <= Date.parse(fy.end) + 10 * DAY;
        if (!inside) continue;
        if ((near(e.start, fy.start, 10) && d > 75 && d < 290) || (d > 75 && d < 105)) cands.push(e.end);
      }
    }
  }
  cands.sort();
  const out = [];
  for (const c of cands) { if (!out.length || !near(out[out.length - 1], c, 20)) out.push(c); }
  const q = out.filter(c => !near(c, fy.end, 20));
  if (complete) q.push(fy.end);
  return q.slice(-4);
}

// Value of one line over [start, end] (flow) or at `end` (instant), trying each source in order.
function pickE(srcs, start, end, flow, tolEnd = 10) {
  for (const list of srcs) {
    for (const e of list) {
      if (flow) { if (e.start && near(e.start, start, 10) && near(e.end, end, tolEnd)) return e; }
      else if (!e.start && near(e.end, end, 5)) return e;
    }
  }
  return null;
}
const pick = (...a) => { const e = pickE(...a); return e ? e.val : null; };
const cell = e => ({...(e.adj ? {v: e.val, d: true, s: true} : {v: e.val}), ...(e.cur ? {cur: e.cur} : {})});

// ---------- Restatements ----------
// When a filing restates earlier periods (a business sold and shown as discontinued, a new accounting standard,
// a reclassification), the periods it re-reports move to a new basis and the ones it doesn't stay on the old one.
// For each line, a restatement is the set of filings in which earlier periods' values changed by more than 0.5%
// (and at least one by 2% or more; smaller corrections just replace the figure):
// changes within 120 days of each other are one restatement, and so are later changes within 400 days that only
// finish re-reporting values first filed before it began (the next 10-K re-reporting the years a 10-Q didn't).
// A figure's basis `b` is how many of its line's restatements came after its value was first filed (0 = current).
// Figures on different bases are never subtracted, summed or compared, and a figure a restatement should have
// replaced but didn't (another line of the same period was restated) is held back.
const REL = 0.005;
function restatements(srcs, crossTag) {
  const ch = [];
  for (const list of srcs) for (const e of list) {
    if (!e.start || !e.hist) continue;
    for (let i = 1; i < e.hist.length; i++) {
      const a = e.hist[i - 1], c = e.hist[i];
      if (Math.abs(c.val - a.val) <= REL * Math.max(Math.abs(a.val), Math.abs(c.val))) continue;
      ch.push({t: c.first, from: a.val, to: c.val, fromFirst: a.first, start: e.start, end: e.end, form: c.form, accn: c.accn});
    }
  }
  // A restatement filed under a different tag (KSS's 2019 10-K re-filed fiscal 2016 revenue as
  // RevenueFromContractWithCustomer, $19.7B, where the old SalesRevenueNet was $18.7B): a higher-priority tag
  // first filed for a period after a lower-priority tag was last filed for it, with a different value
  const byPer = new Map();
  srcs.forEach((list, i) => { for (const e of list) if (e.start) { const k = e.start + '|' + e.end; (byPer.get(k) || byPer.set(k, []).get(k)).push({i, e}); } });
  // only a tag the company stopped using (KSS's SalesRevenueNet after 2018): two tags that both stay in use are two
  // definitions (capex with and without other productive assets, say), not a restatement
  const lastIn = srcs.map(l => l.reduce((t, e) => (e.filed || '') > t ? e.filed : t, ''));
  // income statement lines only; a tag filed with the opposite sign is a sign convention, not a restatement
  if (crossTag) for (const xs of byPer.values()) for (const n of xs) for (const o of xs) {
    if (o.i <= n.i || Math.abs(n.e.val + o.e.val) <= REL * Math.abs(n.e.val)) continue;
    if (lastIn[o.i] >= (n.e.hist ? n.e.hist[0].first : n.e.since)) continue;
    const first = n.e.hist ? n.e.hist[0].first : n.e.since, oVal = o.e.val;
    if (!first || !(first > (o.e.filed || '')) || Math.abs(n.e.val - oVal) <= REL * Math.max(Math.abs(n.e.val), Math.abs(oVal))) continue;
    if (ch.some(c => c.start === n.e.start && c.end === n.e.end && c.t === first)) continue;
    ch.push({t: first, from: oVal, to: n.e.hist ? n.e.hist[0].val : n.e.val, fromFirst: o.e.since || o.e.filed, start: n.e.start, end: n.e.end, form: n.e.form, accn: n.e.accn, tag: true});
  }
  ch.sort((x, y) => x.t.localeCompare(y.t));
  const groups = [];
  for (const c of ch) {
    const g = groups[groups.length - 1];
    const close = g && (Date.parse(c.t) - Date.parse(g.end)) / DAY <= 120;
    const finishing = g && (Date.parse(c.t) - Date.parse(g.start)) / DAY <= 400 && c.fromFirst < g.start;
    if (close || finishing) { g.end = c.t; g.changes.push(c); }
    else groups.push({start: c.t, end: c.t, changes: [c]});
  }
  // Only material restatements (some value moved 2% or more) change the basis; smaller corrections just replace the figure
  return groups.filter(g => g.changes.some(c => Math.abs(c.to - c.from) >= 0.02 * Math.max(Math.abs(c.from), Math.abs(c.to))));
}
const basisOf = (groups, since) => groups ? groups.filter(g => g.start > (since || '')).length : 0;
// The value an entry had on basis b (an older value from its history), with the date it was first filed
function onBasis(e, b, groups) {
  if (basisOf(groups, e.since) === b) return {val: e.val, since: e.since};
  for (let i = (e.hist || []).length - 2; i >= 0; i--) if (basisOf(groups, e.hist[i].first) === b) return {val: e.hist[i].val, since: e.hist[i].first};
  return null;
}
// An entry's value as it stood on date t (the last value filed by then), or null if it wasn't filed yet
function asOf(e, t) {
  if (!e.hist) return (e.since || e.filed || '') <= t ? e : null;
  for (let i = e.hist.length - 1; i >= 0; i--) if (e.hist[i].first <= t) return i === e.hist.length - 1 ? e : {...e, val: e.hist[i].val, filed: e.hist[i].first};
  return null;
}
// Income statement lines checked together: when one is restated for a period, the others must be too
const CORE_IS = ['revenue', 'cogs', 'grossProfit', 'opIncome', 'pretax', 'sga'];

// Some companies move their top line to a tag of their own (NRP: nrp:RevenueNetIncludingGainLossOnDispositionOfAssets,
// "Total revenues and other income"), which SEC's companyfacts file leaves out, so revenue stops there.
// revenueGap says which filings to read; revenueFromFilings takes the total from each filing's own inline
// XBRL (undimensioned facts only) and returns companyfacts-style entries for the synthetic tag
// TdRevenueFromFilings, which comes last in the revenue tags, so it only fills periods with no standard tag.
const REV_STD = /^(Revenues|RevenueFromContractWithCustomer(Excluding|Including)AssessedTax|SalesRevenueNet)$/;
const REV_OWN = /^(Total)?(Net)?(Operating)?Revenues?(Net|AndOtherIncome|Net[A-Za-z]*|Including[A-Za-z]*)?$/i;
const REV_NOT = /Deferred|Cost|PerShare|PerUnit|Remaining|Unbilled|Receivable|Percent|Related|Proforma|ProForma|Segment/i;
// Read from the filings too: what a total "including gains" adds to revenue, so it can be taken back out
const NON_REV = /^(IncomeLossFromEquityMethodInvestments|GainLossOnDispositionOfAssets1?|GainLossOnSaleOfPropertyPlantEquipment)$/;
export const REV_WANT = /(?:^|:)([A-Za-z]*Revenue[A-Za-z]*|IncomeLossFromEquityMethodInvestments|GainLossOnDispositionOfAssets1?|GainLossOnSaleOfPropertyPlantEquipment)$/;
export function revenueGap(facts, recent) {
  const g = facts?.['us-gaap'] || {}, lastEnd = tags => tags.map(t => Object.values(g[t]?.units || {}).flat().filter(e => OK_FORMS.test(e.form || '')).map(e => e.end).sort().at(-1) || '').sort().at(-1) || '';
  const rev = lastEnd(LINES.revenue.tags.filter(t => t !== 'TdRevenueFromFilings')), other = lastEnd(['OperatingIncomeLoss', 'NetIncomeLoss', 'ProfitLoss', 'Assets']);
  if (!rev || !other || dur(rev, other) < 80 || !recent?.form) return [];
  const out = [];
  for (let i = 0; i < recent.form.length && out.length < 10; i++) {
    if (!/^(10-Q|10-K|10-KT)$/.test(recent.form[i]) || !/\.htm/i.test(recent.primaryDocument[i] || '')) continue;
    out.push({form: recent.form[i], acc: recent.accessionNumber[i], doc: recent.primaryDocument[i], filed: recent.filingDate[i], period: recent.reportDate[i]});
    if ((recent.reportDate[i] || '') <= rev) break;   // one filing from before the gap too, for its year-ago figures
  }
  return out;
}
export function revenueFromFilings(facts, filings) {
  const g = facts?.['us-gaap'] || {}, byAccn = new Map();
  for (const t of ['OperatingIncomeLoss', 'NetIncomeLoss', 'ProfitLoss', 'Assets', 'CashAndCashEquivalentsAtCarryingValue'])
    for (const e of Object.values(g[t]?.units || {}).flat()) if (e.accn && e.fy && !byAccn.has(e.accn)) byAccn.set(e.accn, {fy: e.fy, fp: e.fp});
  const out = [], tags = new Set();
  for (const f of filings) {
    const fs = (f.ix?.facts || []).filter(x => !x.i && x.s && x.e && Object.keys(x.d || {}).length === 0 && typeof x.v === 'number');
    const pool = fs.filter(x => (x.ns === 'us-gaap' && REV_STD.test(x.n)) || (x.ns !== 'us-gaap' && REV_OWN.test(x.n) && !REV_NOT.test(x.n)));
    if (!pool.length) continue;
    // one tag per filing: the top line, i.e. the largest revenue total for the filing's own latest period
    const main = pool.filter(x => x.e === (f.period || pool.map(y => y.e).sort().at(-1)));
    const pick = (main.length ? main : pool).reduce((a, b) => (b.v > a.v ? b : a)), key = pick.ns + ':' + pick.n;
    const meta = byAccn.get(f.acc) || {fy: +String(f.period || f.filed).slice(0, 4), fp: /^10-K/.test(f.form) ? 'FY' : null};
    // A total that adds equity-method earnings and gains on asset sales to revenue (NRP's "Total revenues and other
    // income"): revenue is the total less those, where the filing's product or service lines add up to what's left
    const plus = /Gain|OtherIncome/i.test(pick.n) ? x => {
      const same = y => y.s === x.s && y.e === x.e, add = {}, byTag = {};
      for (const y of fs) if (y.ns === 'us-gaap' && NON_REV.test(y.n) && same(y)) add[y.n] = y.v;
      // product lines, alone or also by segment (NRP tags its one segment too); each set of axes summed on its own
      for (const y of f.ix.facts) {
        const ax = Object.keys(y.d || {}).sort();
        if (y.ns !== 'us-gaap' || !REV_STD.test(y.n) || !same(y) || typeof y.v !== 'number' || !ax.includes('ProductOrServiceAxis') || ax.some(a => !/^(ProductOrServiceAxis|StatementBusinessSegmentsAxis)$/.test(a))) continue;
        (byTag[y.n + '|' + ax.join()] = byTag[y.n + '|' + ax.join()] || {})[ax.map(a => y.d[a]).join('|')] = y.v;
      }
      const left = x.v - Object.values(add).reduce((a, b) => a + b, 0);
      return Object.values(byTag).some(m => Math.abs(Object.values(m).reduce((a, b) => a + b, 0) - left) <= Math.abs(left) * 0.005) ? left : null;
    } : null;
    for (const x of pool) if (x.ns + ':' + x.n === key && x.v > 0) out.push({start: x.s, end: x.e, val: x.v, form: f.form, filed: f.filed, accn: f.acc, fy: meta.fy, fp: meta.fp, ...(plus ? {net: plus(x)} : {})});
    tags.add(key);
  }
  // Taken out only if every figure can be, so the series keeps one definition
  const withGains = out.filter(e => 'net' in e);
  const net = withGains.length && withGains.every(e => e.net != null && e.net > 0);
  for (const e of withGains) { if (net) e.val = e.net; delete e.net; }
  // Switch over at the start of the earliest fiscal year whose first quarter the filings cover, so a year is
  // never half one definition and half the other: from there on only the filings' figures count.
  const yStarts = new Set(out.filter(e => dur(e.start, e.end) > 100).map(e => e.start));
  const cutoff = out.filter(e => yStarts.has(e.start) && dur(e.start, e.end) >= 80 && dur(e.start, e.end) <= 100).map(e => e.start).sort()[0] || null;
  return {entries: cutoff ? out.filter(e => e.start >= cutoff) : out, tags: [...tags], cutoff};
}
// The companyfacts object with the filings' revenue added (and the standard tags' figures from the switch-over on dropped)
export function withFilingRevenue(facts, r, currency) {
  const g = {...(facts['us-gaap'] || {})};
  if (r.cutoff) for (const t of LINES.revenue.tags) if (g[t]) g[t] = {...g[t], units: Object.fromEntries(Object.entries(g[t].units).map(([u, l]) => [u, l.filter(e => !(e.start && e.start >= r.cutoff))]))};
  g.TdRevenueFromFilings = {units: {[currency]: r.entries}};
  return {...facts, 'us-gaap': g};
}

// A figure a restatement should have replaced but didn't: another core income statement line of the same
// period was restated after this figure was filed, and this line was being restated at the time (the filing
// re-reported the period's revenue but not its operating income, say). Cost and gross profit are rebuilt from
// each other where the other one is current; anything else is held back, with the reason.
function repairStale(data, basis, since, annual, quarters) {
  const held = [];
  for (const per of [...annual, ...quarters]) {
    const isQ = !per.start;
    const match = c => isQ ? near(c.end, per.end, 10) && dur(c.start, c.end) > 75 && dur(c.start, c.end) < 105
      : near(c.start, per.start, 10) && near(c.end, per.end, 10);
    const times = CORE_IS.flatMap(n => (basis[n] || []).flatMap(g => g.changes.filter(match).map(c => c.t)));
    if (!times.length) continue;
    const stale = new Set();
    for (const n of CORE_IS) {
      const c = data[n]?.[per.key], s = since[n]?.[per.key];
      if (!c || !s || c.s) continue;
      const gs = basis[n] || [];
      const late = times.find(t => Date.parse(t) - Date.parse(s) > 30 * DAY && gs.some(g => Date.parse(t) >= Date.parse(g.start) - 30 * DAY && Date.parse(t) <= Date.parse(g.end) + 30 * DAY));
      if (late) stale.add(n + '|' + late);
    }
    const isStale = n => [...stale].some(x => x.startsWith(n + '|'));
    for (const x of stale) {
      const [n, t] = x.split('|');
      const r = data.revenue?.[per.key];
      const other = n === 'cogs' ? 'grossProfit' : n === 'grossProfit' ? 'cogs' : null;
      const o = other && data[other]?.[per.key];
      if (o && r && !isStale(other) && !isStale('revenue')) {
        data[n][per.key] = {v: r.v - o.v, c: true, ...(r.b ? {b: r.b} : {})};
        held.push({line: n, key: per.key, fixed: true, why: `rebuilt as ${n === 'cogs' ? 'revenue − gross profit' : 'revenue − cost of revenue'}: the filing of ${t} restated this period but not this line`});
        continue;
      }
      held.push({line: n, key: per.key, was: data[n][per.key].v, why: `not restated: the filing of ${t} restated this period's other lines, so the figure last filed ${since[n][per.key]} is on the old basis`});
      delete data[n][per.key];
    }
  }
  return held;
}

export function parseCompanyFacts(json) {
  const facts = json && json.facts ? json.facts : json;   // accepts the whole companyfacts file
  const currency = currencyOf(facts);
  CIK = +(json?.cik || 0);
  SPLITS = []; const splits = detectSplits(facts); SPLITS = splits;
  const fys = fiscalYears(facts, currency);
  if (!fys.length) return {ok: false, error: 'No annual financial statements in the SEC data', currency};

  // Current, incomplete fiscal year: starts the day after the last fiscal year end.
  const lastFy = fys[fys.length - 1];
  const curStart = new Date(Date.parse(lastFy.end) + DAY).toISOString().slice(0, 10);
  const curEndGuess = new Date(Date.parse(lastFy.end) + 365 * DAY).toISOString().slice(0, 10);
  const cur = {start: curStart, end: curEndGuess, fy: lastFy.fy + 1, partial: true};

  const years = fys.map(f => ({...f, quarters: quarterEnds(facts, currency, f, true)}));
  const curQ = quarterEnds(facts, currency, cur, false);
  if (curQ.length) years.push({...cur, quarters: curQ});

  // Period keys
  const annual = fys.map(f => ({key: 'FY' + f.fy, label: 'FY' + String(f.fy).slice(-2), fy: f.fy, start: f.start, end: f.end}));
  const quarters = [];
  for (const y of years) {
    const n = y.quarters.length, offset = y.partial ? 0 : 4 - n;   // fallback: a complete year with < 4 ends, the oldest missing
    // Quarters numbered by days from the year start (a half-year filer's June end is Q2, not Q3), when that order holds
    const byDays = y.quarters.map(end => Math.min(4, Math.max(1, Math.round(dur(y.start, end) / 91.3))));
    const okDays = byDays.every((x, i) => i === 0 || x > byDays[i - 1]);
    y.quarters.forEach((end, i) => {
      const qn = okDays ? byDays[i] : i + 1 + offset;
      quarters.push({key: `Q${qn}-${y.fy}`, label: `${qn}Q${String(y.fy).slice(-2)}`, fy: y.fy, q: qn, end,
        yStart: y.start, prevEnd: i > 0 ? y.quarters[i - 1] : null, first: i === 0 && qn === 1});
    });
  }

  // The filing date each balance sheet date is read as of: the latest filing that reported total liabilities (or
  // liabilities and equity) for it, when total assets were re-reported later on their own
  const lastFiled = tag => { const m = new Map(); for (const e of Object.values(facts['us-gaap']?.[tag]?.units || {}).flat()) {
    if (e.start || !OK_FORMS.test(e.form || '')) continue; if (!m.has(e.end) || e.filed > m.get(e.end)) m.set(e.end, e.filed); } return m; };
  const fA = lastFiled('Assets'), fL = lastFiled('Liabilities'), fLE = lastFiled('LiabilitiesAndStockholdersEquity');
  const bsAsOf = end => { const a = fA.get(end), l = [fL.get(end), fLE.get(end)].filter(Boolean).sort().at(-1); return a && l && l < a ? l : null; };
  const eqFiled = {};   // every value filed for each equity date, for the balance repair below
  // when a balance sheet date's total assets were replaced outright (changed by more than half: a reverse merger)
  const assetsNow = new Map(), assetsSince = new Map();
  for (const x of Object.values(facts['us-gaap']?.Assets?.units || {}).flat().filter(x => !x.start && OK_FORMS.test(x.form || '')).sort((a, b) => a.filed.localeCompare(b.filed))) {
    const was = assetsNow.get(x.end);
    if (was !== x.val) { assetsNow.set(x.end, x.val); if (was && Math.abs(x.val / was - 1) > 0.5) assetsSince.set(x.end, x.filed); } }
  const data = {}, basis = {}, since = {};
  for (const name of Object.keys(LINES)) {
    const def = LINES[name];
    const srcs = sources(facts, name, currency);
    const row = {};
    if (!srcs.length) { data[name] = row; continue; }
    if (def.flow) {
      // restatements of this line (not per-share figures or share counts: splits move those, see detectSplits)
      const groups = def.perShare || def.avg ? null : restatements(srcs, CORE_IS.includes(name) || name === 'netIncome');
      if (groups?.length) basis[name] = groups;
      const sinceRow = since[name] = {};   // the latest filing that reported each figure
      // the latest filing that reported the figure, under any of the line's tags (KSS's 2019 10-K re-filed its 2017
      // quarters' revenue unchanged under the new revenue tag, which confirms them on the new basis)
      const tagOf = e => srcs.findIndex(l => l.includes(e)), tagRow = {};
      const seen = e => { let t = e.filed || ''; for (const l of srcs) for (const x of l) if (x.start === e.start && x.end === e.end && (x.filed || '') > t
        && Math.abs(x.val - e.val) <= 0.0005 * Math.abs(e.val)) t = x.filed; return t; };
      const put = (k, e) => { const c = cell(e), b = basisOf(groups, e.since); if (b) c.b = b; if (def.perShare && e.hist) c.rs = e.since; row[k] = c; sinceRow[k] = seen(e); tagRow[k] = tagOf(e); };
      for (const a of annual) { const e = pickE(srcs, a.start, a.end, true); if (e) put(a.key, e); }
      // Quarters: discrete value first, then YTD differences.
      const discrete = (q) => {
        for (const list of srcs) for (const e of list) {
          if (!e.start || !near(e.end, q.end, 10)) continue;
          const d = dur(e.start, e.end); if (d > 75 && d < 105) return e;
        }
        return null;
      };
      for (const q of quarters) {
        const de = discrete(q);
        const ytdDiff = () => {
          if (def.perShare || def.avg) return null;      // per-share and average counts can't be differenced
          const cum = q.q === 1 ? null : pick(srcs, q.yStart, q.end, true, 12);
          const prevQ = q.prevEnd ? quarters.find(x => x.fy === q.fy && x.end === q.prevEnd) : null;
          if (cum == null || !prevQ || prevQ.q !== q.q - 1) return null;   // a gap of more than one quarter is not a quarter
          const prevE = prevQ.q === 1 ? null : pickE(srcs, q.yStart, prevQ.end, true, 12);
          const prevCum = prevQ.q === 1 ? (row[prevQ.key]?.v ?? null) : prevE?.val ?? null;
          if (prevCum == null) return null;
          // Both figures on one basis: a year restated after its quarters were filed (a business sold and shown
          // as discontinued, say) is taken as it stood on the quarters' basis; with no such figure, no quarter
          const cumE = pickE(srcs, q.yStart, q.end, true, 12);
          const pb = prevQ.q === 1 ? (row[prevQ.key]?.b || 0) : basisOf(groups, prevE.since);
          // last reported: the earlier of the two figures' latest filings (repairStale reads it)
          const pSeen = prevQ.q === 1 ? sinceRow[prevQ.key] : prevE.filed, older = (a, b) => (a || '') < (b || '') ? a : b;
          // the tags of both figures, so a quarter can tell whether they're the line's own (see below)
          const tag = tagOf(cumE), ptag = prevQ.q === 1 ? tagRow[prevQ.key] : tagOf(prevE);
          if (!groups?.length || cumE.adj) return {cum, prevCum, b: pb, since: older(cumE.filed, pSeen), tag, ptag};
          const on = onBasis(cumE, pb, groups);
          if (!on) return null;
          return {cum: on.val, prevCum, b: pb, since: on.val === cumE.val ? older(cumE.filed, pSeen) : older(on.since, pSeen), tag, ptag};
        };
        const putD = (y) => { const c = {v: y.cum - y.prevCum, d: true}; if (y.b) c.b = y.b; row[q.key] = c; sinceRow[q.key] = y.since; };
        // the year less its three reported quarters, when all four are on one basis (see below)
        const rest = () => {
          if (def.perShare || def.avg) return null;
          const a = annual.find(x => x.fy === q.fy && near(x.end, q.end, 10)), ya = a && row[a.key];
          const prior = ya ? quarters.filter(x => x.fy === q.fy && x.q < q.q).map(x => row[x.key]) : [];
          const pk = ya ? quarters.filter(x => x.fy === q.fy && x.q < q.q).map(x => x.key) : [];
          return prior.length === 3 && prior.every((c, i) => c && !c.d && (c.b || 0) === (ya.b || 0) && tagRow[pk[i]] === tagRow[a.key])
            ? {cum: ya.v, prevCum: prior.reduce((t, c) => t + c.v, 0), b: ya.b || 0, since: sinceRow[a.key], tag: tagRow[a.key]} : null;
        };
        if (de) {
          // a fourth quarter under a lower-priority tag than the year's (ALLY's 10-K tags net income before preferred
          // for Q4, net income to common for the year and the other quarters): the year less the three quarters
          const r = q.q === 4 ? rest() : null;
          if (r && tagOf(de) > r.tag && Math.abs(de.val - (r.cum - r.prevCum)) > 0.005 * Math.abs(r.cum)) { putD(r); continue; }
          // a three-month fact that repeats the year-to-date total is a mislabeled context: use the difference
          const y = q.q > 1 ? ytdDiff() : null;
          if (y && Math.abs(de.val - y.cum) <= 0.005 * Math.abs(y.cum) && Math.abs(y.prevCum) > 0.01 * Math.abs(y.cum)) { putD(y); continue; }
          // a three-month fact under a lower-priority tag than the year to date's, which gives another figure: the
          // difference on the line's own tag (Cronos tags only the income statement's part of depreciation by quarter,
          // the cash flow statement's whole D&A year to date: 2025's second quarter was $0.9M against $4.2M)
          if (y && q.q < 4 && y.ptag === y.tag && tagOf(de) > y.tag && Math.abs(de.val - (y.cum - y.prevCum)) > 0.005 * Math.max(Math.abs(y.cum), Math.abs(de.val))) { putD(y); continue; }
          put(q.key, de); continue;
        }
        let y = ytdDiff();
        // Q4 from a year-to-date figure under another tag than the year's own (ALLY tags net income to common for
        // the year and each quarter but not for nine months, so FY − 9M mixed it with net income before preferred):
        // the year less its three reported quarters, when all four are on one basis
        const r = q.q === 4 ? rest() : null;
        if (r && (!y || Math.abs(y.cum - r.cum) > 0.005 * Math.abs(r.cum))) y = r;
        if (y) putD(y);
      }
    } else {
      // Balance sheet figures as they stood in the last filing that showed the whole balance sheet for that date, so
      // a later filing that re-reports only some lines (total assets after a reclassification, say) can't unbalance it
      // A figure last filed before total assets took their current value is from a balance sheet since replaced (PLBY's
      // 2020 10-K showed the shell company before the merger; the merged company's balance sheet re-filed every line but
      // equity including minority interests): left out, so the line falls back to the next one
      // every line of a balance sheet date in the currency of its total assets (CRON 2016-17: assets in CAD from the
      // IFRS 40-F, equity in USD from a later US GAAP 10-K/A; the CAD equity is the one that balances)
      const put = (k, end) => { const ac = data.assets?.[k]?.cur || null;
        const e = name === 'assets' ? pickE(srcs, null, end, false) : pickE(srcs.map(l => l.filter(x => (x.cur || null) === ac)), null, end, false) || (ac ? null : pickE(srcs, null, end, false));
        if (!e) return; const t = bsAsOf(end), a = t ? asOf(e, t) : e;
        if (!a) return;
        if ((name === 'equity' || name === 'equityTotal') && e.hist) (eqFiled[name] ||= {})[k] = e.hist.map(h => h.val); const as = assetsSince.get(end); if (name !== 'assets' && as && (a.filed || '') < as) return;
        row[k] = cell(a); };
      for (const a of annual) put(a.key, a.end);
      for (const q of quarters) put(q.key, q.end);
    }
    data[name] = row;
  }

  const held = repairStale(data, basis, since, annual, quarters);
  // Gross profit not re-filed when revenue was restated and cost of revenue re-filed with it (KSS's 2019 10-K added
  // other revenue to fiscal 2016 revenue and stopped tagging gross profit): rebuilt as revenue − cost of revenue
  for (const per of [...annual, ...quarters]) {
    const k = per.key, g = data.grossProfit?.[k], r = data.revenue?.[k], c = data.cogs?.[k];
    if (!g || !r || !c || g.c || Math.abs(g.v - (r.v - c.v)) <= 0.005 * Math.abs(r.v)) continue;
    const sg = since.grossProfit?.[k], sr = since.revenue?.[k], sc = since.cogs?.[k];
    if (!sg || !sr || !sc || Date.parse(sr) - Date.parse(sg) < 30 * DAY || Date.parse(sc) < Date.parse(sr) - 30 * DAY) continue;
    held.push({line: 'grossProfit', key: k, fixed: true, was: g.v, why: `rebuilt as revenue − cost of revenue: the filing of ${sr} restated revenue and re-filed cost of revenue but not gross profit (last filed ${sg})`});
    data.grossProfit[k] = {v: r.v - c.v, c: true, ...(r.b ? {b: r.b} : {})};
  }
  const restated = Object.entries(basis).flatMap(([line, gs]) => gs.map(g => ({line, start: g.start, end: g.end, forms: [...new Set(g.changes.map(c => c.form))],
    changes: g.changes.map(c => ({start: c.start, end: c.end, from: c.from, to: c.to, filed: c.t, accn: c.accn}))})));

  // IFRS filers (no US GAAP statements): D&A as the sum of its tagged parts where no total is tagged
  const ifrs = !!facts['ifrs-full'] && !LINES.revenue.tags.some(t => facts['us-gaap']?.[t]) && !LINES.assets.tags.some(t => facts['us-gaap']?.[t]);
  if (ifrs) {
    const parts = IFRS_DA_PARTS.map(t => entries(facts, 'ifrs-full', t, currency)).filter(l => l.length);
    const row = data.da || (data.da = {});
    if (parts.length) for (const per of [...annual, ...quarters]) {
      if (row[per.key]) continue;
      const start = per.start || (per.prevEnd ? new Date(Date.parse(per.prevEnd) + DAY).toISOString().slice(0, 10) : per.yStart);
      if (!start) continue;
      const vs = parts.map(l => pickE([l], start, per.end, true)).filter(Boolean);
      if (vs.length) row[per.key] = {v: vs.reduce((a, e) => a + e.val, 0), c: true};
    }
  }
  // Weighted-average shares where none are tagged (some partnerships give only per-unit earnings):
  // earnings to common ÷ earnings per share, computed
  for (const [sh, eps] of [['sharesDiluted', 'epsDiluted'], ['sharesBasic', 'epsBasic']]) {
    const row = data[sh] || (data[sh] = {}); if (Object.keys(row).length) continue;
    for (const per of [...annual, ...quarters]) { const n = data.netIncome?.[per.key]?.v, e = data[eps]?.[per.key]?.v;
      if (Number.isFinite(n) && Number.isFinite(e) && Math.abs(e) >= 0.05 && n / e > 0) row[per.key] = {v: Math.round(n / e), c: true}; }
  }
  // A fourth quarter with no tagged share count or EPS (many companies give only the year): its weighted
  // shares are 4 × the year's less the first three quarters' (each quarter's average weighs about the same),
  // kept only when close to the third quarter's; EPS is then its earnings ÷ those shares. Both computed.
  for (const a of annual) {
    const qk = n => `Q${n}-${a.fy}`;
    for (const [sh, eps] of [['sharesDiluted', 'epsDiluted'], ['sharesBasic', 'epsBasic']]) {
      const row = data[sh]; if (!row || row[qk(4)] || !row[a.key]) continue;
      const q = [1, 2, 3].map(n => row[qk(n)]?.v); if (!q.every(Number.isFinite)) continue;
      const v = 4 * row[a.key].v - q[0] - q[1] - q[2];
      if (!(v > 0) || Math.abs(v / q[2] - 1) > 0.1) continue;
      row[qk(4)] = {v: Math.round(v), c: true};
      const ni = data.netIncome?.[qk(4)]?.v, er = data[eps] || (data[eps] = {});
      if (!er[qk(4)] && Number.isFinite(ni)) er[qk(4)] = {v: Math.round(ni / v * 100) / 100, c: true};
    }
  }
  for (const per of [...annual, ...quarters]) {
    const k = per.key, n = data.tempEquityNci?.[k], p = data.tempEquityParent?.[k], t = data.tempEquity?.[k];
    if (n && p && t && (t.v === n.v || t.v === p.v)) (data.tempEquity[k] = {v: n.v + p.v, c: true});
  }
  // Equity re-filed later on another basis while assets and liabilities weren't (TPB's 2018 equity in a 2021 recast
  // 8-K; WRBY 3Q22; AXP 2010, where a later filing gave the 2011 figure): where the latest doesn't balance against the
  // filed totals and a value the company filed earlier for the date does, that one is used and listed as fixed
  for (const per of [...annual, ...quarters]) {
    const k = per.key, A = data.assets?.[k]?.v, Lb = data.liabilities?.[k]?.v, te = data.tempEquity?.[k]?.v || 0;
    const line = data.equityTotal?.[k] ? 'equityTotal' : 'equity', c = data[line]?.[k];
    if (![A, Lb].every(Number.isFinite) || !c || c.cur !== data.assets[k].cur) continue;
    const gap = v => Math.abs(A - Lb - te - v);
    if (gap(c.v) <= 0.005 * Math.abs(A)) continue;
    const alt = (eqFiled[line]?.[k] || []).filter(v => gap(v) <= 0.001 * Math.abs(A)).sort((x, y) => gap(x) - gap(y))[0];
    if (alt == null) continue;
    held.push({line, key: k, fixed: true, was: c.v, why: `the value filed with the balance sheet's totals, ${alt}, balances them; the later ${c.v} came from a filing that re-filed equity alone`});
    for (const l of new Set([line, 'equity', 'equityTotal'])) if (data[l]?.[k]?.v === c.v) data[l][k] = {...data[l][k], v: alt};
  }
  // Parent equity untagged, so equity fell back to the total with noncontrolling interests (TPB from 3Q24 tags only
  // the total and the interests): the parent's is the total less the interests, computed
  for (const per of [...annual, ...quarters]) {
    const k = per.key, e = data.equity?.[k], t = data.equityTotal?.[k], n = data.nci?.[k]?.v;
    if (e && t && e.v === t.v && Number.isFinite(n) && n !== 0) data.equity[k] = {...e, v: t.v - n, c: true};
  }
  // Temporary (mezzanine) equity the company tagged with its own tag, which companyfacts doesn't carry (CVNA's
  // redeemable preferred units, 2016): where the tagged "liabilities and equity" total is more than liabilities
  // plus equity, the gap is that equity, computed. Only when nothing was tagged as temporary equity for the date.
  for (const per of [...annual, ...quarters]) {
    const k = per.key, le = data.liabAndEquity?.[k]?.v, l = data.liabilities?.[k]?.v, e = (data.equityTotal?.[k] ?? data.equity?.[k])?.v;
    if (![le, l, e].every(Number.isFinite) || data.tempEquity?.[k]) continue;
    const pe = data.equity?.[k]?.v; if (Number.isFinite(pe) && Math.abs(le - l - pe) <= 0.005 * Math.abs(le)) continue;   // balances on parent equity: the total is off, not a missing mezzanine line
    const gap = le - l - e;
    if (gap > 0.01 * Math.abs(le)) (data.tempEquity || (data.tempEquity = {}))[k] = {v: gap, c: true};
  }
  // EPS restated in a filing that didn't re-file the period's net income (ALLY's 2024 10-K restated 2023's quarterly
  // EPS, 0.96 to 0.89, but not the quarters' net income): marked, so the two aren't compared across bases
  for (const l of ['epsDiluted', 'epsBasic']) for (const [k, c] of Object.entries(data[l] || {})) {
    const r = c.rs; delete c.rs; const ns = since.netIncome?.[k];
    if (r && ns && Date.parse(r) - Date.parse(ns) > 30 * DAY) c.nb = true;
  }
  // Only continuing-operations EPS tagged, with no discontinued operations (AXP 2015-16): that is the EPS
  for (const [k, c] of Object.entries(data.epsContDiluted || {})) {
    if (data.epsDiluted?.[k] || data.discOps?.[k]?.v) continue;
    (data.epsDiluted ||= {})[k] = {...c};
  }
  for (const [k, a] of Object.entries(data.dilutiveAdj || {})) {
    const n = data.netIncome?.[k]?.v;
    if (!data.netIncomeDiluted?.[k] && Number.isFinite(n) && a.v) (data.netIncomeDiluted ||= {})[k] = {v: n + a.v, c: true};
  }
  // Net income before preferred dividends where EPS is after them (GFL under IFRS): the EPS check's numerator is net
  // income less preferred dividends, only where that is what diluted EPS × shares gives
  for (const [k, d] of Object.entries(data.prefDiv || {})) {
    const n = data.netIncome?.[k]?.v, e = data.epsDiluted?.[k]?.v, w = data.sharesDiluted?.[k]?.v;
    if (data.netIncomeDiluted?.[k] || !(d.v > 0) || ![n, e, w].every(Number.isFinite)) continue;
    if (Math.abs(e * w - (n - d.v)) <= 0.02 * Math.abs(n - d.v) && Math.abs(e * w - n) > 0.02 * Math.abs(n)) (data.netIncomeDiluted ||= {})[k] = {v: n - d.v, c: true};
  }
  // Share counts filed in thousands in a few 10-Qs (NRP's diluted units, 2021-22): a count under 1/100 of the median
  // of the company's other counts whose 1,000x is in line with them is multiplied back and listed as fixed
  for (const sh of ['sharesDiluted', 'sharesBasic']) {
    const row = data[sh] || {}, vs = Object.values(row).map(c => c.v).filter(v => v > 0).sort((a, b) => a - b);
    if (vs.length < 4) continue;
    const med = vs[vs.length >> 1];
    for (const [k, c] of Object.entries(row)) {
      const f = [1e3, 1e6].find(f => c.v * f / med <= 2.5 && c.v * f / med >= 0.4);
      if (!(c.v > 0) || c.v * 100 > med || !f) continue;
      held.push({line: sh, key: k, fixed: true, was: c.v, why: `filed in ${f === 1e3 ? 'thousands' : 'millions'}: ${c.v} against about ${Math.round(med)} in the other periods, so multiplied by ${f.toLocaleString('en-US')}`});
      row[k] = {...c, v: c.v * f};
    }
  }
  // EPS at the wrong scale with no correct filing to fall back on: EPS × weighted shares is a power of ten (100x or
  // more) away from net income, so the EPS is divided by it and the fix is listed with the held figures.
  for (const [eps, sh] of [['epsDiluted', 'sharesDiluted'], ['epsBasic', 'sharesBasic'], ['epsContDiluted', 'sharesDiluted']]) {
    for (const [k, c] of Object.entries(data[eps] || {})) {
      const n = ((eps === 'epsBasic' ? null : data.netIncomeDiluted?.[k]?.v) ?? data.netIncome?.[k]?.v ?? NaN) - (eps === 'epsContDiluted' ? data.discOps?.[k]?.v || 0 : 0), w = data[sh]?.[k]?.v;
      if (!Number.isFinite(c.v) || !Number.isFinite(n) || !(w > 0) || !c.v || Math.abs(n) < 1e5) continue;
      const r = c.v * w / n, p = Math.round(Math.log10(Math.abs(r)));
      if (r <= 0 || Math.abs(p) < 2 || Math.abs(r / 10 ** p - 1) > 0.05) continue;
      held.push({line: eps, key: k, fixed: true, was: c.v, why: `filed at ${10 ** p}x scale: ${c.v} × ${Math.round(w)} shares ≠ net income, so divided by ${10 ** p}`});
      c.v = c.v / 10 ** p;
    }
  }
  // Shares outstanding for market cap: cover-page count, else balance-sheet count, else latest diluted.
  const shares = latestShares(facts, data, quarters, annual);
  const proForma = proFormaRevenue(facts, currency, data, quarters, annual);
  SPLITS = [];
  const fyEndMonth = +lastFy.end.slice(5, 7);
  const src = cellSources(facts, currency, data, annual, quarters);
  return {ok: true, currency, ifrs, annual, quarters, data, shares, fyEndMonth, splits, restated, held, proForma, src,
    lastPeriodEnd: (quarters[quarters.length - 1] || annual[annual.length - 1]).end};
}

// Where each figure came from, so a statement cell can open its filing: the latest filing that reported the period
// under one of the line's tags, preferring one whose figure matches the cell (a split or currency adjustment can
// move it). A quarter worked out as a difference points at the filing of its year-to-date or full-year figure.
// Compact: f lists [accession, form, filed], t the tags, c[line][period] a filing index, or [filing, tag] when the
// tag isn't the line's first (lt).
export function cellSources(facts, currency, data, annual, quarters) {
  const f = [], fi = new Map(), t = [], ti = new Map(), c = {}, lt = {};
  const idx = (m, arr, k, v) => { if (!m.has(k)) { m.set(k, arr.length); arr.push(v); } return m.get(k); };
  const per = new Map([...annual.map(a => [a.key, {end: a.end, lo: 350, hi: 380}]), ...quarters.map(q => [q.key, {end: q.end, lo: 75, hi: 105, ytd: q.yStart}])]);
  for (const [name, row] of Object.entries(data)) {
    const def = LINES[name]; if (!def) continue;
    const unit = def.unit === 'USD/shares' ? currency + '/shares' : (def.unit || currency);
    const lists = [...tagsFor(name, def.tags, CIK).map(g => [(def.dei ? 'dei:' : 'us-gaap:') + g, entries(facts, def.dei ? 'dei' : 'us-gaap', g, unit)]),
      ...(IFRS[name] || []).map(g => ['ifrs-full:' + g, entries(facts, 'ifrs-full', g, unit)])].filter(([, l]) => l.length);
    if (!lists.length) continue;
    const out = {}; let first = null;
    for (const [k, cell] of Object.entries(row)) {
      const p = per.get(k); if (!p || !Number.isFinite(cell?.v)) continue;
      let best = null; const dv = (cell.d && !cell.s) || cell.c;   // worked out here; cell.s: split-adjusted, as filed otherwise
      for (const [tag, l] of lists) for (const e of l) {
        if (!e.accn || !near(e.end, p.end, 10)) continue;
        if (def.flow) { const d = e.start ? dur(e.start, e.end) : 0;
          // a worked-out quarter: the year-to-date or full-year figure it was taken from
          if (dv ? !(e.start && p.ytd && near(e.start, p.ytd, 10) && d > p.hi) && !(d >= 350 && d <= 380) : d < p.lo || d > p.hi) continue; }
        const hit = dv || Math.abs(e.val - cell.v) <= 0.0005 * Math.abs(cell.v) + 1e-9;
        const rank = (hit ? 2 : 0) + (dv && e.start && p.ytd && near(e.start, p.ytd, 10) ? 1 : 0);
        if (!best || rank > best.rank || (rank === best.rank && (e.filed || '') > (best.e.filed || ''))) best = {e, tag, rank};
      }
      if (!best) continue;
      const a = idx(fi, f, best.e.accn, [best.e.accn, best.e.form || '', best.e.filed || '']), g = idx(ti, t, best.tag, best.tag);
      if (first == null) first = g;
      out[k] = g === first ? a : [a, g];
    }
    if (Object.keys(out).length) { c[name] = out; lt[name] = first; }
  }
  return {f, t, c, lt};
}

// Pro forma revenue (ASC 805: as if this year's acquisitions had closed at the start of the prior year), from the
// latest filing that gives it for the latest period. When a material deal closed inside the last twelve months,
// reported LTM revenue holds only part of it while the balance sheet holds all of it; the DCF starts from this.
// LTM = this year's pro forma year to date + the rest of last year, scaled by last year's pro forma ÷ reported for
// the same months (marked as an estimate, since the company gives no pro forma for those months).
export function proFormaRevenue(facts, currency, data, quarters, annual) {
  const es = entries(facts, 'us-gaap', 'BusinessAcquisitionsProFormaRevenue', currency);
  const last = quarters[quarters.length - 1], fy = annual[annual.length - 1];
  if (!es.length || !last) return null;
  const end = last.end > (fy?.end || '') ? last.end : fy.end, yStart = last.end > (fy?.end || '') ? last.yStart : fy.start;
  const cur = es.find(e => e.end === end && e.start === yStart);
  if (!cur) return null;
  const src = {filed: cur.filed, accn: cur.accn, form: cur.form};
  const rev = k => data.revenue?.[k]?.v;
  if (end === fy?.end) {   // a full fiscal year: the pro forma year is the LTM figure
    const r = rev(fy.key); return Number.isFinite(r) ? {v: cur.val, reported: r, end, est: false, ...src} : null; }
  const qs = quarters.filter(q => q.fy === last.fy && q.end <= last.end), prevQs = quarters.filter(q => q.fy === last.fy - 1);
  const prevFy = annual.find(a => a.fy === last.fy - 1);
  if (!prevFy || prevQs.length < qs.length) return null;
  const ytd = qs.map(q => rev(q.key)), prevYtdQs = prevQs.filter(q => q.q <= last.q), restQs = prevQs.filter(q => q.q > last.q);
  const prevYtd = prevYtdQs.map(q => rev(q.key)), rest = restQs.map(q => rev(q.key));
  if (![...ytd, ...prevYtd, ...rest].every(Number.isFinite) || prevYtdQs.length !== qs.length) return null;
  const pyEnd = prevYtdQs[prevYtdQs.length - 1].end;
  const prior = es.filter(e => e.end === pyEnd && e.start === prevFy.start && e.accn === cur.accn)[0] || es.find(e => e.end === pyEnd && e.start === prevFy.start);
  const sum = a => a.reduce((x, y) => x + y, 0), restV = sum(rest), prevYtdV = sum(prevYtd);
  if (!prior || !(prevYtdV > 0)) return null;
  const scale = prior.val / prevYtdV;
  return {v: Math.round(cur.val + restV * scale), reported: sum(ytd) + restV, end, est: restV > 0, ytd: cur.val, rest: Math.round(restV * scale), scale, ...src};
}

function latestShares(facts, data, quarters, annual) {
  // Candidates: cover-page count, balance-sheet count, latest diluted weighted-average count.
  // The newest wins; on the same date the cover page beats the balance sheet beats diluted.
  // (A stale count, e.g. one only tagged years ago, must never beat a current one.)
  const c = [];
  const cover = facts?.dei?.EntityCommonStockSharesOutstanding?.units?.shares || [];
  if (cover.length) {
    const lastEnd = cover.reduce((m, e) => e.end > m ? e.end : m, '');
    const same = cover.filter(e => e.end === lastEnd);
    // Several entries on one date (one per share class, same filing): add them up.
    const accn = same.sort((a, b) => (b.filed || '').localeCompare(a.filed || ''))[0].accn;
    const total = same.filter(e => e.accn === accn).reduce((s, e) => s + e.val, 0);
    if (total > 0) c.push({value: total, date: lastEnd, basis: 'cover page shares outstanding', rank: 3});
  }
  const pick = (row, basis, rank) => {
    const r = row || {};
    const ps = [...quarters, ...annual].filter(p => r[p.key] && r[p.key].v > 0).sort((a, b) => a.end.localeCompare(b.end));
    if (ps.length) { const p = ps[ps.length - 1]; c.push({value: r[p.key].v, date: p.end, basis, rank}); }
  };
  pick(data.sharesOut, 'balance-sheet shares outstanding', 2);
  pick(data.sharesDiluted, 'latest diluted weighted-average shares', 1);
  // A count dated long before the latest statements (e.g. a cover tag the filer stopped using
  // in 2010) is no count at all.
  const lastEnd = [...quarters, ...annual].reduce((m, p) => p.end > m ? p.end : m, '');
  const floor = lastEnd ? new Date(Date.parse(lastEnd) - 400 * 86400000).toISOString().slice(0, 10) : '';
  for (let i = c.length - 1; i >= 0; i--) if (c[i].date < floor) c.splice(i, 1);
  if (!c.length) return null;
  // Compare by month, so a cover date a few weeks after quarter end doesn't lose to it on a technicality.
  const month = d => d.slice(0, 7);
  const newest = c.reduce((m, x) => x.date > m ? x.date : m, '');
  const cutoff = new Date(Date.parse(newest) - 120 * 86400000).toISOString().slice(0, 10);
  const best = c.filter(x => x.date >= cutoff).sort((a, b) => b.rank - a.rank || month(b.date).localeCompare(month(a.date)))[0];
  const {rank, ...out} = best; return out;
}
