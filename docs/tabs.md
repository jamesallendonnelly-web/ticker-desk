# Company page: tabs and speed (Phase 2, Dec 2026)

## Tabs
The company page is split into six tabs. Only the open tab is drawn. The address carries the tab
(`#/t/AMZN/financials`; the Overview has no suffix), so back, forward and shared links land on the same tab.

| Tab | Sections |
| --- | --- |
| Overview | Price chart and insiders, Capital structure (with P/E, EV/EBITDA and key financials), Guidance vs Base case, KPIs, Charts |
| Financials | IS, Segments, CF, BS, Debt, As reported, the layout's own sections (bank, insurer, REIT…), ROIC or ROE, Capital allocation |
| Valuation & DCF | Value, Model (estimates), EPS bridge, DCF |
| Industry | Market size and share, Commodity, Deposit and loan betas, FDIC/Fed or NAIC, Operations |
| Research | Your research (Drive), Events, Management pay |
| Sources | Data checks, Company materials, Filings, Notes |

The page order rule still holds inside the tabs: the price chart first, then the capital structure; research near the end.

- **Phone**: a bar along the bottom (safe-area aware). Tabs with several sections keep the sticky jump bar under
  the app bar. The Sources tab shows the number of failed checks.
- **Desktop** (1,100 px and wider): the tabs are a column on the left, with the open tab's sections listed under it.
- The full header (meta line, refresh, data warnings, the link to a hand-built model) shows on the Overview; other
  tabs show a slim header (name, ticker, price). The colour legend shows on Financials and Valuation.
- Links to a section on another tab (the data warning's "See the checks", "Full segment detail") open that tab and
  scroll to the section.

## Speed
- **Worked out once.** `public/js/compute.js` works out everything a page shows (statements reconciled, the forecast,
  both models, valuation, DCF, NTM, checks, KPIs). It runs in a background worker (`worker.js`) so the page stays
  responsive; where a module worker can't start, the same code runs on the page. Inputs that live on the device (your
  forecast and DCF edits, the 5-year or every-year view) are passed in, so compute.js touches no page, storage or
  network (tests/tabs.test.mjs).
- **Kept until the inputs change**: a new filing, the price, releases read, your edits, or calls, betas, rates,
  commodity or market data arriving. Switching tabs draws from the kept figures, and each tab's markup is kept too.
- While a new price is being worked in, the last figures stand in; the very first open shows the header and tabs
  with a placeholder for a moment.
- Redraws asked for together (price, calls, betas, rates and market data all arriving at once) are folded into one.
- Sections off screen are not laid out or painted until they come near it (`content-visibility: auto`), and each
  table is scrolled to its newest column as it comes near the screen, not all at once.
- Formats live in `public/js/fmt.js` (shared by the page and the worker).

## Measured (local copy of the site, phone size, CPU slowed 4x, Dec 6 2026)
| | Before | After |
| --- | --- | --- |
| First open, AMZN | 4.2 s, longest freeze 1.4 s | 1.5 s, longest freeze 0.2 s |
| First open, COF | 4.8 s, longest freeze 1.7 s | 1.1 s, longest freeze 0.3 s |
| Page length (AMZN) | 52 screens | Overview 5 screens |
| Redraw / tab switch | 1.0–1.3 s every redraw | 60–230 ms; Financials 0.4–0.6 s the first time |

Split by tab (Dec 7 2026): app.js keeps the router, search, home, compare and the page's machinery (worker, redraw,
refresh, the tab bar); each tab's sections are in their own module (tab-overview.js, tab-financials.js,
tab-valuation.js, tab-industry.js, tab-research.js, tab-sources.js), the helpers two or more of them use in ui.js,
and what changes while the page runs (market data, commodity prices, the last figures, redraw) in state.js, so no
tab imports app.js. All load up front: the service worker keeps them offline and they parse in a few ms, so
loading a tab's code on first open wouldn't be noticed. Still long: Financials (statement tables).

## Capital structure and the header multiples (Dec 6 2026)
Overview, desktop: the price chart across the width, then Capital structure on the left and Key financials on the
right. Phone: the same order, one under the other. A dotted underline marks a label with an explanation behind it
(hover, tap or focus; screen readers get it as text).
- **Capital structure**: one table, today's figures in one column. Each common class and each adjustment that
  builds to fully diluted shares (treasury method behind the total, the filing as its source letter, the gap to the
  company's own diluted count in the same tip), × share price = market cap, + debt, preferred, noncontrolling
  interests, redeemable equity, − cash, short- and long-term investments = EV, + operating lease liabilities =
  lease-adjusted EV. Banks, insurers and BDCs stop at market cap (+ preferred).
- **Key financials**: the latest reported year and three estimate years; each amount with its growth or margin
  under it in the same cell (net debt / EBITDA with the lease-adjusted figure under it; banks ROE with ROTCE, book
  value with tangible book).
- **Multiples in the header** (public/js/hmult.js, worked out in the worker with everything else): right of the
  name and price on desktop, under them on the phone. Latest reported year and three estimate years, with a CY/FY
  switch (saved on the device; for a December year end the figures are the same and only the labels change):
  - EV / EBITDA: the capital structure's EV ÷ the year's EBITDA. Banks, insurers and other balance-sheet
    businesses: P / TBV (BDCs: P / NAV) at the year's end.
  - P / E: today's price ÷ the year's diluted EPS (market cap ÷ net income, and market cap ÷ tangible book for P / TBV,
    where the per-share lines aren't reported per traded share, as at Berkshire). Dividend yield: the year's common
    dividends ÷ diluted shares ÷ today's price; 0% for a year whose cash flow statement has no dividend line.
  - LFCF yield: the year's free cash flow burdened by stock pay (cash from operations − capex − stock-based
    compensation, after interest) ÷ today's market cap. UFCF yield: that plus interest expense × (1 − 25%), ÷ today's EV. Not shown for banks, insurers and BDCs.
  - Leverage, with its limit on the row under it:
    | Business | Leverage row | Limit row | Where the limit comes from |
    |---|---|---|---|
    | Most companies (REITs too) | Net debt / EBITDA (net debt at the year's end, the model's in estimate years) | Covenant max | The latest 10-Q, else 10-K: the maximum leverage ratio the credit agreement sets, on its own definitions. Where the covenant is another test (interest or fixed charge cover, debt to capital), a springing test, no covenant, or a level the filing doesn't state, the row says so in words |
    | Banks | CET1 ratio (the reported year: the 10-K's ratio at that year end, else the latest filed ratio, dated; estimate years: the model's CET1 capital ÷ RWA, with buybacks holding it at the target, the latest reported ratio unless the research sets one) | Required | The CET1 requirement including buffers as the filing states it, else 4.5% + the stress capital buffer (or the 2.5% conservation buffer) + any G-SIB surcharge the filing gives, else the 7.0% floor |
    | Property and casualty insurers | Premiums / equity (net premiums written ÷ equity) | Guideline max | The premiums-to-surplus limit the 10-K states (usually 3 to 1 on statutory surplus; the tip gives the company's statutory ratio) |
    | BDCs | Debt / equity | 1940 Act max | 2.0x where the company has adopted the 150% asset coverage floor, else 1.0x (200%); the tip gives the latest asset coverage |
    | Other financials (life insurers, brokers, exchanges) | Debt / capital | Covenant max | A debt-to-capitalization covenant where the filing states one |
  - A fiscal year of 53 weeks is scaled to 52 (× 52/53) in FY mode. Calendar years for a company whose year doesn't
    end in December are built from the fiscal years by days (each fiscal year's earnings spread evenly over its
    days, which also takes care of a 53rd week); balances are read at December 31 on a straight line between the
    fiscal year ends around it. A calendar year that takes in any estimate months is marked E; its column tip says
    how it was built (e.g. "CY25 = 1 month of FY24 + 11 months of FY25").
  - The limits are read at build time from the 10-Q and 10-K text (ops.js: covenantsFromText, capitalReqFromText,
    bdcCoverageFromText, premiumLimitFromText; stored as `terms`, PARSER 55), each with its source letter. Where the 10-Q and
    10-K only say the company complies, the newest credit agreement or amendment linked from the 10-K's exhibit
    index that states a level is read instead (creditAgreementLinks; up to five documents; source letter A). A page saved
    before the reader existed says "Not read yet: refresh the company" rather than "none".
- Statements in one currency and a price in another (GFL: Canadian dollar statements, a US dollar price): the price is
  converted at FRED's latest daily rate (H.10 series; Yahoo's CAD=X quote as the last resort; `/api/px?f=fx&s=CAD`, stored as `fx`) before market cap, EV,
  the multiples, the DCF and the forecast's buybacks; the capital structure's price row says the rate and its date,
  and the header shows both prices. Without a rate, the multiples aren't worked out.
- Gaps filled from the statements as reported so every year has its figures (asreported.js `reconcile`): D&A under a
  company's own tag (Carvana; Turning Point Brands, whose "depreciation and other amortization" gets the amortization
  of intangibles added), capex shown only by continuing and discontinued operations (added), and a capex row a filing
  drops in a period with none (zero). Share classes convert at the rate the filing's text states where it tags none
  (Berkshire's Class A at 1,500 Class B).
- Industry figures that used to sit under the build (EV / mid-cycle EBIT, EV per proved BOE) are on the Valuation
  tab with P/FFO.
- Dividend estimates (forecast.js `payoutOf`): dividends grow with earnings at the lower of the latest year's
  payout and the 3-year average, so a dividend the board has just cut isn't raised back to its old payout.
