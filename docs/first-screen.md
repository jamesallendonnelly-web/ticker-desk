# First screen: price against the market, why it moved, and what insiders did

The top of every company page (public/js/movechart.js for the calculations, `firstChart` / `drawChart` in
public/js/app.js for the drawing; tests in tests/movechart.test.mjs).

## Chart
- Change since the start of the range, so every line starts at 0%: the stock (solid), the S&P 500 (SPY,
  dashed) and the company's SPDR sector ETF (dotted), picked from its SEC industry code (`sectorEtf`).
  MLM (SIC 1400) gets Materials, XLB. No sector line when the code doesn't map.
- Ranges 1M, 3M, YTD (default), 1Y, 3Y, 5Y. YTD starts from the prior year's last close, as quoted
  elsewhere. The price feed holds five years, so there is no Max yet.
- Prices are closes only (no dividends), for the stock and the benchmarks alike.
- The legend gives each line's change and the stock's change relative to the S&P 500,
  (1 + stock) ÷ (1 + S&P) − 1.

## Callouts
- A callout marks a day when the stock's return less the S&P 500's is at least 3 standard deviations of
  that difference over the range and at least 4%. Days within 5 trading days of a bigger one are the same
  event. Up to 2 (1M), 3 (3M), 4 (YTD), 5 (1Y) or 6 (3Y, 5Y), biggest first.
- The reason is the SEC filing made from 4 days before the move to the day of it: a results 8-K (item
  2.02) first, then other 8-K items in order of how much they usually move a stock (non-reliance,
  bankruptcy, completed deal, material agreement, impairment, ...), then a 10-Q or 10-K. A results release
  shows the quarter it reported: revenue, growth and diluted EPS (continuing operations) from the statements.
  Each links to the filing (R results, 8 other 8-K, Q 10-Q, K 10-K).
- A move with no filing near the date gets no callout at all (James, Dec 5 2026). Next: Claude writes a
  one-line reason from the news or a peer's results, labelled "Claude" until checked, and those moves return.
- Callouts are small numbered dots just off the line (above a rise, below a fall), nudged apart so none
  overlap each other, the axis labels or the edges. They appear once the S&P 500 has loaded.
- The reasons sit in a closed "Why it moved" section under the chart; tap to open.

## Insider buying and selling
- Form 4 codes P (open-market purchase) and S (open-market sale) only, in dollars (shares × price), as bars
  under the chart on the same dates and as totals in the legend. The five largest trades in the range are
  listed with the person, role, date, shares, price and whether a 10b5-1 plan covered it.
- Left out: grants and awards (A), option exercises and conversions (M, C, X), shares withheld for tax (F),
  gifts (G), and transfers between a person's own accounts or entities (J and others). A sale on the same day
  as an option exercise in the same filing is the sell side of the exercise: it is left out too and counted
  separately in the hover note.
- Totals and bars are always shown; the exclusions note and the five largest trades sit in a closed
  "Insider detail" section.
- Form 4s read: the last five years, up to 300 filings.
