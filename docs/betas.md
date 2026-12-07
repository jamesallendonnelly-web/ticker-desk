# Deposit and loan betas (banks)

Every bank page shows how much of each move in the fed funds rate the bank passed on to what it pays on
deposits and what it earns on loans.

## Actuals
- **Cost of deposits:** interest expense on deposits, annualized by the days in the quarter, over the average
  of opening and closing total deposits. Where the filing tags interest-bearing deposits, the cost of
  interest-bearing deposits is shown too (domestic plus foreign where only the two are tagged).
- **Loan yield:** interest and fees on loans (or on loans held in portfolio, where that is all the filing tags), annualized the same way, over average loans.
- **Fed funds:** the average effective rate over the quarter's three months (FRED FEDFUNDS, pulled into
  `rates.json` at deploy).
- **Quarter betas:** change in the rate over change in fed funds, where fed funds moved at least 10 basis points.
- **Cycle betas:** from each turn in fed funds (a move of at least 0.75 points) to the next turn or the latest
  quarter. A cycle starts at the last quarter at the old level, just before the move. Where the filings lack a
  figure at a turn, the nearest quarter (up to two away) at the same fed funds level is used, and the page marks
  it with a dagger.
- **Negative betas:** a rate that moved against fed funds points to mix (an acquisition, a shift toward
  higher-yielding loans or costlier deposits), not pricing. The page says so and never carries one into the
  estimates.

## Estimates
Fed funds follows the Fed's own median year-end projections (Summary of Economic Projections), straight-line
from the latest month. Each rate is carried forward with the current cycle's beta once fed funds has moved half
a point in it, otherwise the last full cycle in the same direction, otherwise the last cycle the other way. Only
positive betas are used; with none, the rate is held flat. The page says which cycle it used.

## Company commentary
Betas management states on its calls, read at build time: which beta (deposit, interest-bearing, liquid
deposit, loan, asset), the figure or range, whether it is achieved, expected or from a prior cycle, and which
way rates were moving. Numbers and labels only; no wording is kept.
Where management talks about betas without a figure (or the figure needs context), Claude's own short
summaries go in `public/data/adjusted.json` under `_betaNotes`, by ticker and call, and show as "What
management said". They are summaries, never quotes.

## When it's hidden
The section shows only when the filings carry interest on deposits or on loans, or management has given a beta
on a call.
