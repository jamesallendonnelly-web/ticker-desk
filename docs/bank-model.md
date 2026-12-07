# Bank model: fees, capital and the NTM P/E

## Non-interest income
Each estimated quarter starts from the four quarters just before it. Each of those is turned into fees per day and
divided by its quarter's seasonal index (the typical pattern of the last three fiscal years; a year far off the median,
such as one with an acquisition closing mid-year, is left out). The average is multiplied by the new quarter's index and
days, and grown at the fee growth driver over the 2.5 quarters from the window's middle. A step change (an acquisition's
fees) shows up within a year, and a one-off in one quarter counts for a quarter.

## CET1 and buybacks
- The CET1 ratio is held at the latest reported figure: the filing's tagged ratio, the ratio read from a 10-Q's text
  where the 10-Q doesn't tag its capital table (Capital One, American Express), or the company's own financial
  supplement in `public/data/adjusted.json`, whichever is newest.
- Buybacks keep tangible common equity at that ratio of risk-weighted assets.
- Where the supplement gives acquisition amortization, goodwill and intangibles fall by it each quarter, so tangible
  equity grows by the amortization as well as by net income (it's a non-cash charge).
- The risk-weighted assets headline is the dollar figure (`RiskWeightedAssets`), never a ratio whose tag contains the words.

## Margin and tax
Neither is moved to the latest quarter. The bridge's margin check shows how far the same quarter ran above or below
its own four quarters in each of the last three years, so a seasonally high quarter reads as seasonal.

## P/E NTM
When the NTM EPS is adjusted (your number with an adjusted basis, or adjusted EPS guidance), the LTM tile beside it
shows the company's own adjusted EPS for the last four quarters, with GAAP in its sub-line, so the two tiles compare
like with like. Your figure's fiscal year is named where your basis gives one.
