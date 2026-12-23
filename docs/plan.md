# Ticker Desk: game plan (Dec 2026)

Goal: open the app on a phone, type a ticker, and see the data James cares about, laid out neatly, with every
figure right. Very accurate, very thorough, $0 a month. Built out one company at a time.

## Decisions (James, Dec 5 2026)
- Phone first, with a bottom tab bar. Desktop uses the full width.
- Keep the black-and-white minimal look, tightened and a little denser, like a trading screen.
- A figure that fails a check shows as a blank with a note saying why. Every failure goes on a list and is tracked
  down and fixed at the source; blanks are temporary.
- First screen: a price chart against the S&P 500 or another relevant benchmark, starting at 0%, YTD by default,
  with buttons for other periods (1M, 3M, YTD, 1Y, 3Y, 5Y, Max). Callout boxes mark the dates of big moves and
  say why they happened. Under the chart, insider buying and selling in dollars: open-market purchases and sales
  only (Form 4 codes P and S). Option grants, exercises, tax withholding, gifts and transfers between a person's
  own entities are left out.
- Then the default Overview: key multiples, growth, margins and ROIC, the latest quarter against guidance, and the
  research summary. Everything else is one tap away.
- Small fixes go straight to `ticker-desk`; the big restructure goes in a pull request to try first.
- Portfolio Risk (now on James's desktop) moves to the cloud later, after the security design below.

## What we keep (it already matches the $0 plan)
- EDGAR as the only source of record; parsing in the browser and in GitHub Actions, never in the Workers.
- Pages built ahead of time by GitHub Actions (co-pages branch) and served as static files, which are free and
  unlimited on Cloudflare. This is better than R2 or KV for pages: KV's 1,000 writes a day is too few.
- Cloudflare Pages + Access sign-in; private data served only through Access-checked functions (lib/access.js).
- GitHub Actions instead of the desktop as the data warehouse, so nothing depends on a computer being awake.

## Phase 1: accuracy, one company at a time
A repeatable **company verification pass**, run by Claude for each name:
1. Read the 10-Ks and 10-Qs of the last five years, results 8-Ks and the latest proxy.
2. Write a golden file (`tests/golden/<TICKER>.json`): revenue, gross profit, EBIT, net income, diluted EPS,
   diluted shares, CFO, capex, cash, debt, equity, for 5 fiscal years and 8 quarters, each with the filing and
   page it came from. Tests fail if the site's figure differs.
3. Every check that fails for the company is traced to its cause and fixed in the parser, with a test.
4. The company gets a "verified" date shown on its page; figures not yet verified are shown as such.
   Each figure checked by hand is underlined in green in the statements, naming its filing on hover; a cell is
   marked only while the figure shown still matches the golden file (checks.js vfOf, from public/verified.json).

Verified so far: **MLM** (Dec 5 2026; tests/golden/MLM.json against the FY2025 10-K and Q3 2026 10-Q, with a
trimmed companyfacts fixture in tests/fixtures/sec-MLM.json.gz). Fixed on the way: restatement basis and held
figures, balance-sheet as-of snapshot, continuing-ops EPS, pro forma DCF start after the LNA deal.
**CVNA** (Dec 6 2026; 190 figures, FY2021-FY2025 and Q4 2024-Q3 2026, against four 10-Ks and six 10-Qs). Its
fixture (`node scripts/golden-fixture.mjs CVNA`) also holds the statement pages of the 12 filings the page reads,
so the test runs the page's own steps: parsed facts, then the filings' statements filling and correcting them.
Fixed on the way: debt from the balance sheet's face (it had been understated every year), split-adjusted
statements as filed (5-for-1, May 2026), pretax by its label, D&A from the company's own tag, and Amazon's split
applied twice (docs/statements-standard.md, "Found in the verification pass").
**TPB** (Dec 7 2026; 205 figures, FY2021-FY2025 and Q4 2024-Q3 2026, against four 10-Ks and six 10-Qs; FY2022 on
is the continuing-operations basis the FY2024 10-K recast to, FY2021 as first reported). Fixed on the way: parent
equity net of the non-controlling interest (it had been the total since 3Q24), cash from the balance sheet's face
(not the cash flow figure with cash held for sale), debt from a single "notes payable and long-term debt" row, and
D&A on the recast basis.
**RYN** (Dec 7 2026; 37 figures, FY2023-FY2025, against the FY2025 and FY2024 10-Ks; continuing operations
without New Zealand, as the FY2025 10-K recast). Fixed on the way: capex without timberland purchases, D&A from
continuing operations without depletion from large timberland sales, and debt at carrying value. Q4-2024 revenue
($650.5M, with the large Oregon sale) is the recast year less recast quarters, all one basis. Open: quarters and
Q1-2026 (PotlatchDeltic merger) not checked yet.
**GFL** (Dec 7 2026; 30 figures, FY2023-FY2025, against its FY2025 and FY2024 40-Fs; IFRS, Canadian dollars,
no quarterly filings). Every figure matched; nothing to fix. Open: D&A is the whole company's (the cash flow
statement doesn't split it), and there is no operating income line to read.
**JPM** (Dec 7 2026; 49 figures, FY2023-FY2025, against the FY2025 10-K). Fixed on the way: preferred stock, which
JPMorgan tags with its paid-in capital (it had been missing, so tangible common equity kept $20B of preferred).
Loans are the credit note's retained loans, not the balance sheet's total with loans at fair value.
**BRK.B** (Dec 7 2026; 33 figures, FY2023-FY2025, against the FY2025 10-K). Fixed on the way: premiums, losses
(with life, annuity and health benefits) and underwriting expenses, which Berkshire tags only under Insurance and Other,
and EPS per Class B share in every year (the site had taken the Class A row where the 10-Q's figures didn't reach).
Premiums are a quarter of revenue, so the insurer estimate model isn't used. Estimates run on the group model
(Dec 7 2026, runGrp in forecast.js): underwriting on premiums and the loss and expense ratios; investment income at
a yield on cash, Treasury bills, fixed maturities and stocks; the operating businesses on their revenue growth and
pretax margin (after their interest and corporate costs); equity-method earnings at the 3-year median. No investment
gains are forecast, so estimates are operating earnings. The opening balance sheet comes from the segment note's
balance sheet by group; what operations leave goes into Treasury bills. LTM growth that came with acquisitions
(16.4B spent in the year to Q3 2026) isn't repeated: the businesses grow at 4%. Ties in every estimate period.
How to verify the next company: `node scripts/golden-fixture.mjs TICKER`, read the statements of each 10-K and
10-Q, write tests/golden/TICKER.json (MLM and CVNA show the format; per-share and share figures on today's split
basis), fix what fails with a test, then `node scripts/verified.mjs` so the page shows the date.

Parser fixes already known (from running the checks on 30 saved pages, 23 had at least one failure):
- **Restatements across a break** (RYN, EVC, MLM, TPB, CRON, PLBY): done with the restatement basis (MLM work);
  the Dec 6 check run shows no Q4 = FY − 9M errors left on these names.
- **Figures filed at the wrong scale** (Dec 6, done): EPS re-filed 1,000x in later 10-Ks keeps the first-filed scale
  (QURE); EPS only ever filed at 1,000x is divided back when EPS × shares is a power of ten off net income (QURE
  2019, PLBY 2021, CLPT 2020); share counts re-filed in thousands are no longer taken for 1,000-for-1 splits (ALLY,
  AXP). Temporary equity under a custom tag is worked out from the tagged liabilities-and-equity total (CVNA 2016).
  Tests: tests/scale.test.mjs.
- **Second Dec 6 pass** (done, docs/statements-standard.md "Tags that change or disagree"): KSS gross profit rebuilt
  after revenue moved tags; Q4 from the year less three quarters when tags differ (ALLY, AXP, COF); diluted EPS
  numerator (NRP, TPB, HTGC, ARCC, TSLX); unit counts filed in thousands (NRP); splits dated by the first filing on
  the new scale (RYN, and AMZN 2020-21 and MA 2011-12, whose counts had been adjusted twice); replaced and recast
  balance sheets (PLBY, TPB, WRBY, AXP 2010). Tests: tests/scale.test.mjs.
- **Third Dec 6 pass** (done): balance sheets keep to the currency total assets were filed in (CRON's CAD years
  balance, with a currency note under the tables); an equity total that doesn't balance falls back to an earlier
  filed one that does; share counts filed in millions or thousands put back on scale (KSS FY19, AXP 1Q18); a zero
  EPS re-filing keeps the first figure (CLPT 3Q14); diluted numerators from the company's own lines (preferred
  dividends: GFL, ALLY; dilutive adjustments: CRON 2019; filed Q4 numerators: NRP); EPS restated without its net
  income is not tested (ALLY 2023); quarter sums pass on net income before allocation (COF, AXP, HTGC, CVNA FY16);
  EBIT above gross profit allowed for gains, equity income, or revenue less total costs (RYN 2009, CLPT 1Q14).
  public/js/known.js holds what only the filing's text settles, each with its link: AXP 1Q-2Q09 EPS numerators
  (TARP preferred) and the real share jumps (CRON 2017 and Altria 2019, CLPT 2017, TPB's 2016 IPO, NRP 2021).
- **Left as flagged, because they're real**: operating margins out of range at CRON (tiny early revenue, write-downs)
  and NRP (equity income above revenue), CRON revenue FY16 to FY17.
- **Gross profit, EBIT above gross profit, balance sheet not balancing**: trace tag choices per company.
- **Stale built pages** after a parser bump (AMZN, KSS, YOU): rebuild every page when PARSER changes. Done Dec 7 2026: a push that changes data.js starts the build, which rebuilds every page from an older parser (any data.js push, so a bump whose own run was replaced by a newer push still rebuilds).

Also from the $0 plan:
- **Click-through to source**: every cell records the tag and filing (accession) that filled it; tap a number to
  open the filing. Done Dec 7 2026 (sec.js cellSources, checks.js srcOf; PARSER 72).
- **Keep every filed version** of a figure; the page shows the latest, and a "as first reported" view is possible.
  Done Dec 7 2026: the statements' "As first reported" button shows each restated amount as first filed (ui.js
  firstReported, from stm.restated); margins and growth stay on today's basis.
- **Tag map**: a hand-kept table of which XBRL tags fill each line, with per-company overrides. Done Dec 7 2026
  (docs/tagmap.md): the Sources tab shows which tag filled each line year by year and shades lines that changed
  tags; tagmap.js TAG_OVERRIDES puts a company's own tags first, by CIK, with the reason shown on the page.
- **Usage budget**: count calls per source per day; stop a job before a free cap is hit. Done Dec 7 2026:
  scripts/usage.mjs counts Pages Functions requests and KV operations per day against the free allowances (the health
  run fails past 70%); the build and screenshot jobs check it first and stop past 80% of any; every job that runs
  the site's loaders prints its calls per source and stops calling the site past TD_SITE_BUDGET (4,000) a run.
- **Staleness alert**: the health check opens an issue if pages haven't rebuilt in 36 hours. Done Dec 7 2026
  (scripts/staleness.mjs; also flags pages still on an older parser 12 hours after a bump; closes itself when fresh).
- **Spot-check flag** on anything Claude extracts (guidance, KPIs, move reasons): "verified" only after a check. Started Dec 7
  2026 (docs/spotcheck.md): guidance figures confirmed against the release are marked ✓ (spotcheck.json); the first
  check found Amazon's guided quarters a year off, fixed. KPIs next.

First screen built (Dec 5 2026, docs/first-screen.md): relative chart vs SPY and the sector ETF, callouts with the
filing behind each move, insider dollars excluding exercise sales. Open: Claude-written reasons for moves with no
filing, and a Max range (needs a longer price feed).

## Phase 2: structure and speed
Done Dec 6 2026 on a preview branch (docs/tabs.md): six tabs, bottom bar on the phone and a left column on desktop,
only the open tab drawn; figures worked out once in a background worker (compute.js) and kept until their inputs
change; redraws folded together; off-screen sections not laid out. AMZN first open 4.2 s → 1.5 s, longest freeze
1.4 s → 0.2 s, Overview 5 screens. app.js split by tab Dec 7 2026 (docs/tabs.md). Financials shortened Dec 7 2026: the long tail of segment
lines (expenses the CODM sees, D&A, capex, assets) and the non-revenue product and region splits sit behind
summaries that remember being opened; JPM's tab went from about 460 table rows to 160, AMZN's from 290 to 230.
- Tabs: Overview · Financials · Valuation & DCF · Industry · Research · Sources. Bottom bar on the phone, side
  navigation on desktop. Only the open tab is drawn.
- Calculate once; a price update changes the price and multiples only. Heavy calculations off the main thread.
- Targets on a mid-range phone: saved company opens under 1 s, no freeze over 0.1 s, each tab 5–10 screens.
  (Measured Dec 5: about 4 s to open, freezes up to 1.9 s, 1.2–1.5 s on every redraw, page about 65 screens long.)
- Overview first screen: name, price, the benchmark chart with callouts, insider bars, then key tiles.
- Self-host fonts: done Dec 7 2026 (public/fonts, latin and latin-ext only, OFL). Split public/js/app.js by tab: done Dec 7 2026.

## Phase 3: daily use and change alerts
- Home = watchlist: price, day move, P/E, next earnings date, verified badge, new filings since last look.
  Done Dec 7 2026 (watch.js; figures from the built pages' index, prices live; next results estimated from last
  year's release dates until consensus dates exist).
- **Consensus**: a weekly Claude scheduled task reads IBKR earnings previews and recaps (next quarter EPS and
  revenue, price-target range, actual vs estimate) for watchlist names and archives them. Served behind Access
  only (licensed for personal use; never in public/).
- **Transcripts** (Dec 5 2026, running): the daily collector on the transcripts branch fills five years from company
  sites, SEC-filed transcripts and Alpha Vantage (20 a day, about a month to complete; Alpha Vantage copies are for
  private reading only, and only calls the company posted or filed feed figures to the site), with a coverage grid
  (transcripts/STATUS.md) and a stall issue. A weekly Claude agent (transcripts/AGENT.md, Sunday evenings) puts upcoming calls,
  conferences and investor days on Chuck's calendar and hunts transcripts and replays right after. Next: replay audio
  turned into transcripts with Cloudflare Workers AI's free speech-to-text where no transcript exists.
- **Callout reasons**: earnings dates and 8-K items mark the date automatically; Claude writes the one-line
  reason from the release or filing, with a source link, labelled "Claude" until checked.
- **Short interest**: done Dec 7 2026. Under the price chart, FINRA's latest twice-monthly report (its public API,
  no key): shares short, % of shares outstanding, days to cover, change on the report before and on a year earlier.
- **Max range** on the price chart: done Dec 7 2026, loaded only when pressed. Stooq refuses the build and probe
  runners, so it is usually Nasdaq's ten years; Yahoo's full history only where both fail.
- **Peers**: done Dec 7 2026. On the Industry tab, the companies built here of the same kind (banks with banks, BDCs
  with BDCs) on the closest SIC code, widening a tier at a time to three peers (the SIC division only for retail,
  wholesale and finance). Calendar-year P / E and EV / EBITDA (P / TBV or NAV and yield for financials), leverage,
  ROIC or ROE, growth, and the peer median. The build saves each page's multiples at its build price (index.json "pr",
  public/js/peers.js); the page re-prices them with today's quotes. No research numbers: every row is the model.
- **Screen**: done Dec 7 2026. #/s, linked from the home page: every built company in one sortable table per kind,
  the peer table's columns, re-priced with today's quotes four at a time (public/js/screen.js).
- **Holders (13D/13G)**: done Dec 7 2026. On the Research tab, each holder of 5% or more from its latest structured
  Schedule 13D or 13G (EDGAR XML since December 2024): stake, shares, form and kind, change on its previous filing,
  exits under 5%, and the stakes the company itself has reported in others. Older text filings are counted, not read.
- **Screen filters**: done Dec 7 2026. Name or ticker, SIC division, and limits on P/E, EV/EBITDA or P/TBV, ROIC or
  ROE, revenue growth and leverage, saved on the device; a limit leaves out a company without that figure.
- **Insiders by person**: done Dec 7 2026. On the Research tab, each insider's open-market buys and sells over 12
  months and the whole period read, the share of sales under a 10b5-1 plan, the last trade, and cluster buying (three
  or more insiders buying within 90 days). From the Form 4s already read for the price chart.
- Later: 13F (no free reverse lookup by issuer), alerts (web push or Telegram).
- **Yahoo dropped** (Dec 5 2026; its terms forbid this use): statements only from EDGAR, search only from SEC's
  ticker list; /api/yf removed. Yahoo's chart stays as the last-resort price after Stooq and Nasdaq (James's call), and as the last-resort FX rate
  after FRED, which Workers can't reach (James, Dec 6 2026);
  Tiingo's free tier could replace it. Tickers with no SEC filings (YOU.L, HAYPP.ST, NTDOY) now show price only.

## Professional grade (James, Dec 23 2026)

Audited against a professional terminal. Already there: source and as-of line, hand-checked figures, failed-check banner, peers, compare, guidance history, filings, transcripts, watchlist. Built, each its own commit:
- [x] Data trust: Home Depot's page error (a year with a missing quarter); balance-sheet totals read as zero from a blank filing column (Forgent Power); companies that changed reporting currency (51Talk) and as-reported tables in another currency.
- [x] Math in code: the research brief forbids model arithmetic; KPI margins are worked out in code and marked.
- [x] Excel export of each model (Financials tab, or e).
- [x] Keyboard: / search, 1-6 tabs, [ ] sections, e Excel, h home, ? list.
- [x] Peers over time: three fiscal years of growth and margins (or ROE) with medians.
- [x] Calendar on each company: next results (estimated), your catalysts, latest results and filings.
- [ ] Consensus estimates: no free licensed source; needs a paid feed if ever wanted.
- [ ] Roku shows no statements: its build found no SEC ticker entry (checked on GitHub, not reachable from here).

## House Style V2 (James, Dec 17 2026)

His "Analytical House Style & Methodological Standards V2" (Drive) applies to the Financials tab, the dossier extraction brief and every recurring job.

- [x] Working capital and cash conversion (V2 3.1): Financials → Cash conversion. DSO, DIO, DPO and the cycle for every year and quarter, left to right; FCF ÷ net income and FCF ÷ EBITDA for each year and over three years (sums over sums, only when all three denominators are positive). Flags DSO or DIO above the same period a year earlier two periods running, and a 3-year FCF ÷ net income under 80% with what drove it. Skipped for banks and insurers.
- [x] SBC and dilution bridge (V2 3.2): Financials → SBC. FCF − SBC, SBC ÷ FCF and per share by year; EV ÷ (FCF − SBC) on today's EV before leases, to one decimal, and the FCF − SBC yield. Share bridge for each fiscal year: start, gross issuance (net change + shares bought back), the issuance the company tags by kind (options, awards, ESPP, convertibles, acquisitions, offerings) and the rest, buybacks, end, each as % of the start, average price paid; then basic, dilutive and diluted weighted shares. Seven new share-count lines from the equity statement (PARSER 75). Companyfacts only carries the ones tagged without a class axis, so where shares bought back aren't tagged the page says gross issuance can't be split.
- [x] research/extract-brief.txt: the 3 AM refresh also takes what his documents say on cash conversion and on stock pay and dilution (shown on the Research tab and under the two new blocks), and follows V2's conventions when it copies figures: left to right, multiples to one decimal, EV before leases, secondary sources labelled, no EV / sales.

## Phone alerts ($0, Dec 17 2026)
- ntfy.sh topic (or a Telegram bot), never Web Push. Where alerts go is only the Cloudflare Pages secret
  ALERT_ENDPOINT, set by James (`wrangler pages secret put ALERT_ENDPOINT --project-name td-a36557b4`);
  nothing in the repo or GitHub secrets says where they go.
- lib/alert.js sends; /api/alert takes posts from the GitHub jobs' service token; scripts/alert.mjs is the
  jobs' sender and never fails a job. At most 10 a day (KV counter), one per key a day.
- Raised by: a scheduled job failing, a job missing its run window, a golden-file data check failing on
  deploy, and a special-situations deadline within 14 days (ticker-desk-catalysts.yml, Saturdays after the 6 AM
  run, reading the tracker sheet's Calendar tab and Tracker catalyst dates; also flags a sheet not refreshed
  in 8 days).

## Portfolio Risk in the cloud: security first
- Holdings never go in the repo, public/, built pages or logs.
- Stored in Cloudflare D1 (free) and served only through functions that check the Access sign-in for James's
  email, like /api/research. Service tokens get nothing.
- Positions read from IBKR through the Claude connector, read-only; no broker passwords or keys stored anywhere.
- A remote MCP connector for Claude (from the $0 plan) can't sit behind Access, so it would expose market and
  filing data only, never holdings, and be protected by a secret header kept in Cloudflare's secrets.
- Same look, navigation and data code as Ticker Desk, so the two can join as one app behind one sign-in.

## Not doing (no free source, or not worth it)
Full-year consensus and revision history, historical option quotes, real-time prices, paid fundamentals.
Webcast recording (the Chuck capture agent) only if the free transcript sources leave real gaps.
