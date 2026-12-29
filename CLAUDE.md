# Ticker Desk: notes for working on this repo

Personal research app for one user. Keep it simple: no framework, no build step, no paid data.

**This repository is public.** James's rule: his personal holdings and any detail of his portfolio (positions,
share counts, dollar amounts, account numbers) are never made public. `scripts/public-guard.mjs` checks every file
(it runs in `npm test` and as the first step of every workflow); never weaken it to get a push through. No
earnings-call text and no Google account numbers (`ouid=` in Drive links) go in any file either.

## Layout
- `public/index.html`, `public/style.css`, `public/js/*.js`: the whole front end (ES modules).
  - `sec.js` parses SEC companyfacts into `{annual, quarters, data:{line:{periodKey:{v,d?}}}}`.
  - `yahoo.js` parses Yahoo's chart, the last-resort price. No statements or search from Yahoo (dropped Dec 2026).
  - `model.js` builds LTM, derived lines, ratios, ROIC/ROE and incremental windows.
  - `dcf.js` is a 10-year FCFF DCF (Damodaran style) with reverse-DCF solvers.
  - `app.js` is the router (`#/t/SYM`, `#/t/SYM/<tab>`), search, home page and the company page, drawn one tab at a
    time (docs/tabs.md). Each tab's sections live in `tab-<tab>.js`, shared helpers in `ui.js`, and what changes while
    the page runs (and `redraw`) in `state.js`; a tab module never imports app.js. `compute.js` works out everything a page shows and runs in a worker (`worker.js`); keep it
    free of page, storage and network calls. `fmt.js` holds the number and date formats. `hmult.js` works out the
    header's multiples by year (CY/FY, 53-week years, leverage and its limit from the filings).
- `functions/api/sec.js` (SEC), `px.js` (Stooq/Nasdaq prices, Treasury/FRED yield, Yahoo chart as the last resort):
  pass-throughs that save every answer via `lib/store.js` (Workers KV binding `TD`, edge cache if absent). Keep them
  thin (free plan: ~10 ms CPU, 50 subrequests). Never parse big JSON server-side.
- `lib/proxy.js`: shared fetch + cache helper (outside `functions/` so it isn't a route).
- `public/models.json`: ticker → link to a hand-built model page, shown on that company's page.

## Conventions (match the hand-built models)
- James's standing rule: big numbers always carry a unit suffix, K / M / B / T ($36B, $850M), never bare millions. Table corners show the currency code only.
- Rounding is strategic: no decimals by default ($36B, 23%, 18x). One decimal only where it carries information: values under 10 of a unit ($1.4B, 3.2%, 7.5x), and in the statement tables (IS, BS, CF and industry tables), where margins, growth, ratios and amounts under 100 of a unit keep one decimal. Per-share values stay at 2 decimals. Formatters: `big` (tables), `short` (everything else), `fmt.pct` / `fmt.pct1` in public/js/fmt.js.
- Minus sign `−`, YoY shown under each line. Statement tabs are named IS, BS and CF.
- Quarters derived from year-to-date figures are marked computed (`d: true`); Q4 = FY − 9M.
- When a period is restated, the latest filing wins.
- EV = market cap + debt − cash − short-term investments (operating leases excluded).
- Invested capital = debt + equity − cash − short-term investments (operating leases left out, as in EV; a lease-adjusted line adds them beside it).
- NOPAT = EBIT × (1 − 25%). ROIC uses average invested capital.
- Financials (SIC 6000–6411, 6726, 6799): ROE instead of ROIC, no DCF.
- DCF defaults come from the company's own history; Bull/Bear are ±5 pts growth and ±3 pts margin. The discount rate is James's 10% hurdle (Dec 24 2026), or a higher cost of equity stated in his research.

## Time series: always left to right
- James's standing rule: every time series reads left to right, oldest to newest, with periods (quarters,
  years, release dates) as columns. Never list periods down the rows. Draw them with `periodTable()` in
  public/js/ptable.js (sorts columns by date, pins the label column, scrolls sideways on a phone).
  tests/timeseries.test.mjs fails if a table starts with a Quarter/Year/Date column or puts periods in row headers.

## KPIs and guidance: accuracy first
- Read every results 8-K exhibit (release, supplement, deck, letter), investor-material 8-Ks, every 10-Q and
  10-K of the last five years, and transcripts in the Drive folders (private, with the research). Slow is fine.
- Company-stated figures first; computed ones are marked and say how. Each row stays on one basis (stated
  AUV, average weekly sales and Claude's sales-per-unit estimate are separate rows).
- Every figure shows a source letter linking to its document (R release, S supplement, D deck, L letter,
  T transcript, Q 10-Q, K 10-K, X tag). A store count out of line with the quarters around it is replaced by a
  source that agrees with them, or left blank. Audit with `node scripts/kpiaudit.mjs CMG,KSS` (needs SEC access).

## Charts
- `CHARTS` in public/js/tab-overview.js: per layout, an amount as bars with up to two ratios as lines on a % axis (revenue + growth + EBITDA margin, FCF + FCF margin + ROIC; banks NIM, ROTCE, loan and deposit growth; P&C premiums + combined ratio; REIT FFO). Black and white: solid line first, dashed second. Same columns as the tables, last 8.

## Market size and share (public/market.json)
- Built by `node scripts/merge-market.mjs` from research/market-parts/*.json (one file per research batch, schema in research/market-brief.txt).
- Every figure is either tied to a public source that was read (https only) or listed in the market's `claude` array and shown with a "Claude" tag. A figure with no source for it is treated as Claude's, whatever the part file says.
- Public data only (no paid reports, nothing from the private Drive research), so it ships in public/ and works offline.

## James's standing rules (apply everywhere on the site)
- Company data comes from the company's SEC filings or its own website (IR site, including the hosts it serves
  documents from, such as q4cdn, gcs-web or MFN), nothing else: statements, KPIs, guidance, call figures,
  event details and any company figure in market data. A results release is linked as its 8-K exhibit, not a
  newswire or aggregator copy. Call figures come only from transcripts the company posted or filed; Alpha
  Vantage's copies are for private reading only (scripts/calls.mjs `ownSource`). tests/market.test.mjs fails on
  copy sites. Prices, rates and commodity prices are market data from exchanges and the Fed/Treasury. FX rates come
  from FRED (H.10), with Yahoo's currency quote as the approved last resort (James, Dec 6 2026).
- Market size, market share and alt data (search trends, app downloads, web traffic, card-spend panels) can come
  from any source, but verify for accuracy: cross-check against a second independent source where one exists,
  say the range when they differ, prefer the original publisher over a summary of it, and for alt data record
  the exact query, region and date range so it can be rerun.
- Avoid EV/sales. Use it only when no other multiple works.
- Operating leases stay out of headline EV, net debt and invested capital. Alongside, show lease-adjusted EV and
  leverage with matched numerator and denominator (lease liabilities added to net debt, lease expense added back to
  EBITDA, i.e. EBITDAR). Airlines and similar may be the exception.
- Every company has a Debt and leverage section: net debt to EBITDA, each tranche with its rate rolling up to a
  weighted average rate, and callouts for off-balance-sheet items such as underfunded pensions (docs/debt-leverage.md).
- Banks and other balance-sheet businesses: ROTCE next to ROE, and deposit and loan betas, actuals and estimates,
  plus management's comments where given (docs/betas.md, docs/bank-model.md).
- Segment data for every company where it exists, handled company by company (docs/segments.md).
- Market size and share over time, not one point; any figure without a source read is labelled "Claude".
- Models tie across all three statements with no cash plug, every line item present in every period, and
  period conventions tracked (13-week quarters, 53rd weeks).
- Free plans only: never move Cloudflare or anything else to a paid plan.
- Chuck's email (chucktheanalyst@gmail.com) is used for the SEC contact in the workflows and, since Dec 5 2026, for
  webcast registrations by the transcript agent (First name Chuck, Last name M, Company "Chuck the Analyst"; nothing
  else). Events go on Chuck's calendar, never James's. Never ask for a key or password in chat.
- No personal trades or private details on the site.
- Page order (2026-12-06, revised the same day): price chart first, then Capital structure on the left (one table:
  common classes and the adjustments that build to fully diluted shares by the treasury method, × price = market
  cap, + debt, preferred, minority interests, redeemable equity, − cash, short- and long-term investments = EV, then
  lease-adjusted EV; memo lines hidden) and Key financials on the right (latest reported year and three estimate
  years). The multiples sit in the header, right of the name and price: EV/EBITDA (P/TBV for banks and other
  balance-sheet businesses), P/E, dividend yield and LFCF and UFCF yields (FCF after SBC), with a CY/FY switch, then leverage by year with its limit
  under it (net debt/EBITDA and the covenant; CET1 and the requirement for banks; docs/tabs.md for insurers and
  BDCs). Every multiple uses the capital structure's figures at the latest price and the model's years, 53-week
  years scaled to 52. No Snapshot section. Research sits near the end. Desktop fills the width. Charts show their
  numbers on hover or tap; no extra features beyond that.
- One unit per statement or calculation (2026-12-06): "For financial statements and anything showing components
  of a calculation, keep in millions or billions etc and do not toggle between the two"; "Can be different for
  each company". Billions once revenue reaches $10B, else millions (fmt.m, fmt.cm); share counts in millions.
- Layout check: run the "Ticker Desk screenshots" workflow (scripts/shots.mjs) for phone and desktop pictures.

## Earnings-call figures
- Transcripts stay in a private repository and never come here. Its daily run builds `calls.json` with this repo's
  `scripts/calls.mjs` (numbers, periods and labels only) and pushes it to this repo's `calls` branch, which the deploy,
  build and health workflows read.

## Game plan
- docs/plan.md: phases, decisions and the per-company verification pass. Read it before starting work.

## Working on it from Claude Code
- The `main` branch of this repo (jamesallendonnelly-web/ticker-desk) is the live code. Every push to it runs the tests and deploys to
  https://td-a36557b4.pages.dev in a few minutes (.github/workflows/ticker-desk.yml). Commit straight to the
  branch, or open a pull request into it if you want to review first. A branch named `td-*` deploys a preview to
  https://<branch>.td-a36557b4.pages.dev (tests run first; the live site is untouched).
- Run `npm test` before pushing, bump `VERSION` in public/sw.js when front-end files change, and update the
  matching doc in docs/ when behavior changes.
- Company pages are prebuilt by `ticker-desk-build.yml` (run it with `tickers=COF,JPM` after a parser change
  and bump `PARSER` in public/js/data.js). Built pages live on the `co-pages` branch.
- The same code is also kept in James's Claude Duet project, which deploys with scripts/deploy.sh. That script
  takes branch changes into its copy before each deploy, so work done here is kept.

## Before pushing
- `npm test` must pass; add a test for any parser or model change.
- Bump `VERSION` in `public/sw.js` when shell files change, so installed apps pick up the update.
- Deploys go only to the `main` branch and the `td-a36557b4` Pages project. Market Monitor lives in another
  repository; don't touch it.

## Your research (Drive sync)
- `research/research.json` is built from the Stock Research Drive folder by `scripts/merge-research.mjs`
  (validates fields, Drive-only links, finite numbers). See `research/SYNC.md` for the refresh routine.
- Served only by `functions/api/research.js` (a signed-in person's Access JWT via `lib/access.js`; service tokens get nothing; there is no open switch); never put it in `public/`.
- Deploy with `bash scripts/deploy.sh "message"` (set TD_WORKTREE to reuse a checkout).
- Margin and ratio rows get a "YoY change, bp" row under them (`bpOf` in model.js); growth rows and FCF % NI don't.
