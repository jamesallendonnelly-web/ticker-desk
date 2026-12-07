# Berkshire Hathaway: valued the way its letters value it

Berkshire's page (BRK.B) adds a section on the Valuation tab built on the yardsticks Berkshire's shareholder letters
use. Each part names the letter it comes from. The letters read are every one Berkshire posts (1977 to 2025, the
2025 letter by Greg Abel); 1965 to 1976 aren't on its site, and the 2014 letter's look back covers those years.

## Read from the filings at build time (public/js/brk.js)
- **After-tax earnings by business**: the MD&A table "Net earnings attributable to Berkshire shareholders … disaggregated
  in the table that follows" (insurance underwriting, insurance investment income, BNSF, BHE, manufacturing, service
  and retailing, investment gains, impairments, other). The 10-K gives three years; the latest 10-Q the quarter and
  the year to date with the year before, so the last twelve months are the 10-K year plus this year to date less
  last year's. Each row is checked to add to net earnings. Stored as `brk` on the page (PARSER 69).
- **Float**: the sentence "Float was approximately $X billion at <date>" in the 10-Q and 10-K (the 10-K also gives
  the two years before and the level five years back).
- **Pre-tax underwriting by group**: the table after "Pre-tax underwriting earnings:" (GEICO, BH Primary, BHRG,
  total) in the 10-K and 10-Q (PARSER 70).
- **Stocks at cost and at market**: the total row of "Investments in equity securities are summarized…", the first
  triple of cost, unrealized gain and fair value that equals the sum of the rows above it (PARSER 71).

## Worked out on the page (brkValue in public/js/brk.js; the Value review section in app.js)
Every figure runs on four columns: the last three fiscal years and the last twelve months.

| Part | What the page shows | Letters |
| --- | --- | --- |
| Operating earnings | After-tax earnings by business, without investment gains, losses and impairments; per B share; price ÷ operating earnings against price ÷ GAAP earnings | 2017, 2018 ("focus on operating earnings"), 2022 ("100% misleading" quarterly or annually), 2023 ("worse-than-useless"), 2024, 2025 ("the best measure") |
| Header P/E | The header's P/E row becomes price ÷ operating earnings. Reported years from the 10-K table; the year in progress is the model's net income less this year's gains to date; later years the model's net income, which forecasts no gains | 2018, 2025 |
| Float and its cost | Float at the year's end and on average; pre-tax underwriting by group; cost of float = − underwriting ÷ average float, against the 10-year Treasury; float per B share | 1990–1998 (the cost-of-float tables), 1993 (the long bond as the test), 1997, 1998 and 2018 (float worth more than equity while underwriting profits), 2000–2001 (retroactive reinsurance), 2020, 2021 ("less than nothing" over 55 years), 2024, 2025 ("will write less") |
| Two-column value | Investments per share (cash + Treasury bills − bills payable + fixed maturities + stocks + equity-method investments, the insurance and other group's balances from the segment note), plus 8, 10 and 12 times pre-tax earnings per share of the businesses other than insurance (the last four quarters of each segment's pre-tax earnings) | 1995–2015 (the two columns), 2008 (insurance left out because float is in the first column) |
| Two-column with underwriting | The same, adding the average pre-tax underwriting of the fiscal years shown | 2015 (the first letter to include underwriting, at the decade's average of $1,434 an A share) |
| Two-column net of tax | The first column less 21% of the stocks' unrealized gains | 2018 (the deferred tax accrued at 21%) |
| Two-column history | Investments and pre-tax earnings per A share, 1970 to 2015, against today's; compound rates since 1970 and 2015 | 2010 (decade table 1970–2010), 2011–2015 (each year's figures; 2015 includes underwriting) |
| Price against value | Book value per share and price ÷ book; 120% of book; value conservatively (8x, net of tax); price ÷ that value; LTM buybacks; cash and bills above the $30B floor | 2011 (110% of book), 2012 (120%), 2016, 2018 (book value dropped as the yardstick; buybacks below intrinsic value), 2021 ($30B floor), the 10-Q (the floor and the "conservatively determined" test) |
| Groves and look-through earnings | A note, not a number: the filings don't give investees' retained earnings. The letters' own figures are quoted | 1990–2000 (look-through earnings), 2014 (Big Four $4.7B share of earnings, $1.6B dividends), 2018 (five groves; top five retained $6.8B vs $3.0B dividends), 2019 (top ten $8.3B vs $3.8B), 2021 (Apple $5.6B vs $0.785B) |
| Forecast | The loss ratio fades so the combined ratio reaches 92.2% by the fourth estimate year; the expense ratio holds at LTM | 2025 (combined ratio averages: 90.7% over 5 years, 93.0% over 10, 92.2% over 20), 2015 (underwriting through the cycle) |

## Where your research comes in
When your research for BRK.B is loaded (signed in), the price-against-value part compares your bear, base and bull
values with the letters' range (8x net of tax up to 12x with underwriting). Nothing from your research is stored in
this repository.
