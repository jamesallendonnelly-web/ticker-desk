# Debt and leverage section

Every company page has a Debt section after the balance sheet.

- **Ratios over time** (model.js): debt, cash, short-term investments, net debt, EBITDA, net debt ÷ EBITDA, debt ÷ EBITDA,
  interest expense, operating income ÷ interest, EBITDA ÷ interest, interest ÷ average debt, debt ÷ equity, debt ÷ (debt + equity).
  Annual and LTM only for flow-over-balance ratios.
- **Operating leases**: never in the headline net debt or EV. Shown beside it: lease-adjusted net debt ÷ EBITDAR
  (lease liabilities added to net debt and operating lease cost added back to EBITDA, so numerator and denominator match).
- **Financials** (banks, insurers, BDCs): net debt ÷ EBITDA doesn't apply; debt ÷ equity and debt ÷ capital instead.
- **Limits** (header multiples, docs/tabs.md): the covenant the latest 10-Q or 10-K states (maximum leverage, minimum
  interest or fixed charge cover, maximum debt to capital, springing or not), a bank's CET1 requirement with buffers,
  a BDC's 1940 Act asset coverage floor, a P&C insurer's premiums-to-surplus guideline. Each is shown with its sentence
  behind the label and the filing's source letter; a covenant the filing names without its level says so.
- **Tranches** (debt.js, from the XBRL of the latest 10-K, or a newer 10-Q that rates at least as many tranches):
  amount, rate (stated, effective, weighted average, or the coupon in the note's own name), maturity, facility size.
  The weighted average covers tranches with both an amount and a rate, with coverage of total debt stated.
  Debt-type totals that sum the instruments (Amazon "Senior notes") are listed by type and kept out of the average.
  Where only coupon ranges are tagged, the average uses range midpoints and is labeled an estimate.
  Notes tagged only at issue (face amount) are listed apart and never weighted.
- **Maturity ladder** from the 10-K, left to right; flagged when debt has grown a lot since.
- **Outside net debt**: pension and OPEB funded status (underfunded in red), purchase obligations, guarantees, letters of
  credit, unconsolidated-entity exposure, unfunded commitments, AROs, contingent consideration. Called out, never added.
