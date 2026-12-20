# Helpers for James's scheduled routines

Two scripts here serve Claude Code routines that run outside this site. Both are public and hold no
personal data.

## scripts/preflight.mjs
`node scripts/preflight.mjs <dir> --branch main` exits 1 with "PREFLIGHT FAILED: …" unless `<dir>` is
a checkout of jamesallendonnelly-web/ticker-desk on that branch, with the research files present.
The daily 3 AM "Ticker Desk research refresh" routine runs it right after cloning (research/SYNC.md,
research/routine-prompt.txt). `scripts/deploy.sh` runs it on its own source folder whenever that folder
is a git checkout. Until Dec 17, 2026 the routine cloned the old private repository's stale
`ticker-desk` branch and reported "nothing to refresh"; a deploy from such a checkout would have copied
Dec 14 code over `main`.

## scripts/px-fallback.mjs
Secondary prices for the Saturday net-net screen and the special situations refresh when the IBKR
session has expired. IBKR stays the primary source. Run it only for tickers IBKR could not price:
`node scripts/px-fallback.mjs QVCG BRK-B` tries Stooq, then Nasdaq. It uses the same feeds and parsers
as /api/px (public/js/sources.js) and prints `{price, prev_close, asof, source, secondary_price: true,
tried}` per ticker. `asof` is the New York trading day. It handles US listings only; anything else
gets `price: null`. The routines fetch the script and sources.js from `main` on raw.githubusercontent.com.
They flag each such price as secondary and remind James to re-authenticate IBKR.
Stooq closes connections from Claude's cloud containers (checked Dec 17, 2026), so Nasdaq usually answers there.
