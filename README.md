# Ticker Desk

A personal research site and phone app. Type a ticker, get the same standard page for every company:
price and chart, P&L to EPS, cash flow to FCF per share, balance sheet and invested capital,
ROIC and incremental ROIC (ROE for banks and insurers), a Base / Bull / Bear DCF you can edit,
company materials (earnings releases, shareholder letters, presentations) and the latest filings.

## How it works

- **Static site** in `public/` (plain HTML, CSS and ES modules, no build step), installable as an app
  (manifest + service worker, works offline for pages already opened).
- **Thin pass-through functions** in `functions/api/` fetch data and save it (`lib/store.js`):
  - `/api/sec` → SEC EDGAR: ticker list, XBRL company facts, filings list, filing indexes (for 8-K
    exhibits). Sends the contact SEC asks for (Chuck's research address).
  - `/api/px` → prices from Stooq's free CSVs, then Nasdaq's public quote API; the 10-year Treasury
    yield from Treasury.gov, then FRED. Yahoo's chart only when those have nothing (prices only:
    statements come only from SEC filings and search only from SEC's ticker list).
- **Saved companies.** Every answer is kept in Workers KV (binding `TD`) with the time it was fetched.
  The next open reads the saved copy; copies older than a few hours are refreshed in the background.
  The browser also keeps each company it has opened (IndexedDB), so pages open instantly and offline.
  Each page shows when it was last refreshed, and its Refresh button refetches everything (`?fresh=1`).
- All parsing and modelling runs in the browser (`public/js/sec.js`, `sources.js`, `model.js`, `dcf.js`),
  which keeps the functions inside Cloudflare's free plan limits.
- Watchlist and edited DCF inputs live in the browser (localStorage) on each device.
- IR site links: `public/ir.json` (ticker → URL). Add a line to give a company its link.

## Cost

$0. Cloudflare Pages and Workers KV free plans (KV: 100k reads and 1k writes a day, 1 GB), plus SEC EDGAR,
Stooq and FRED, which are free.

## Deploy

Pushing the `main` branch runs `.github/workflows/ticker-desk.yml`: offline tests, then
`wrangler pages deploy public` to the Pages project `td-a36557b4`, then a smoke test of the live site.
It reuses the repo secrets `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`, binds the KV
namespace `td-store` (made once in the Cloudflare account), and writes `wrangler.toml` (the KV binding and `SEC_UA`) at deploy time.
If the deploy fails it is retried up to three times and never redeployed without the KV binding; if all tries fail, the last good deploy stays live.
A Monday run redeploys so the saved SEC ticker list stays current.

## Keeping it private

The address is unguessable and every page is `noindex`. To require a sign-in, add a Cloudflare Access
(Zero Trust) application for `td-a36557b4.pages.dev` with a policy that allows only your email.
That's free for one person.

## Tests

`npm test` runs offline tests on a synthetic SEC filing set (fiscal years, quarters from year-to-date
figures, restatements, LTM, ROIC, DCF identities, Yahoo chart parsing) and the per-company golden files in tests/golden/.
