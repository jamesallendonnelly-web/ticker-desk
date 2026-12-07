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
