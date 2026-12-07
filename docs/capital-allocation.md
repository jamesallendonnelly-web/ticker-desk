# Capital allocation: the standard

The capital allocation section on each company page shows where each year's earnings went, as a share
of normalized earnings (100% = normalized earnings), not of operating cash flow. Code:
public/js/capalloc.js; tests: tests/capalloc.test.mjs.

## Normalized earnings

- Start from net income to common, as reported.
- Add back one-off charges and take out one-off gains, after tax. One-offs come from the company's own
  statements as reported: the add-backs on the cash flow statement (impairments, deal costs, litigation,
  debt extinguishment, divestiture gains, discontinued operations) and one-off lines on the face of the
  income statement (restructuring). Working capital lines are never one-offs.
- The tax rate is the company's own effective rate over the years shown (0 to 35%), 25% when that rate is
  negative or missing, and 0% for a company with no income tax line (a pass-through) or a BDC.
- Banks, insurers and exchanges keep gains and losses on loans, investments and securities, since they are
  the business. A BDC also takes out realized and unrealized gains and losses, leaving net investment income.
- A year whose one-offs can't be read from the statements as reported shows "n/c" and stays at reported.

## Organic reinvestment, net

Organic reinvestment = capex − D&A + the build in working capital and other operating investment, where
the working capital and other figure is what ties operating cash flow back to normalized earnings:

    working capital and other = normalized earnings + D&A + stock pay + non-cash one-offs − CFO

so normalized earnings − organic reinvestment = CFO − capex − stock pay, apart from the cash part of
one-offs. Capex is the standardized line, or the company's own capex rows on its cash flow statement where those show
more (Rayonier tags capex only by continuing and discontinued operations). Real estate development spending
counts as capex. It can be negative (D&A above capex, working capital released), and is then drawn below zero and
adds to what is kept. The memo row shows the change in invested capital less acquisitions as a cross-check;
it is noisier (currency, OCI, reclassifications).

## The other uses

Acquisitions, debt paydown, dividends and buybacks are each a share of normalized earnings; whatever is
left is kept. Uses beyond earnings are shown as funded by new debt, then stock, then cash. The all-years
column sums the actual years (never the LTM). Anything beyond 10× earnings shows n/m. Financials show only
dividends, buybacks, acquisitions and what is kept.
