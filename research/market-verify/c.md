# Cross-check, part c (verified 2026-12-06)

Market sources shared by all six tickers were each re-opened once.

## Shared markets

**US private credit loans outstanding** (all six)
- size $1,493.5B 2025: confirmed (Fed FEDS Note Oct 2026, Table 6; text says ~$1.5T to US businesses; >$2.6T vehicle AUM). IMF ~$2.1T global / ~3/4 US (2023) confirmed. Second source: no independent 2025 US loans-outstanding figure; Fed Nov 2026 note ($1.9T US-domiciled vehicle assets) is same publisher.
- growth 19.1% 2025 YoY: confirmed (Claude-derived, 1,253.6 -> 1,493.5; 2023-25 CAGR 19.7% checks). Second source: ACC/AIMA global private credit AUM +17% in 2025 (Oct 2026 release); agrees within 20%.
- share: confirmed per ticker below (Claude-derived, portfolio FV / $1,493.5B).

**US publicly traded BDCs, total financial assets** (all six)
- size $181.0B 2025: confirmed (Fed Z.1 S.124.5 line 16 traded perpetual: 151.9/163.8/181.0; 2026:Q2 173.2; all BDCs 572.2). Second source: Houlihan Lokey BDC Monitor Spring 2026 (Advantage Data): all BDCs $550.9B, private $394.2B at Q4 2025 -> ~$157B public portfolio FV, ~13% below Fed (investments vs total assets).
- growth 10.5%: confirmed (Claude-derived 181.0/163.8-1). No independent second source for public-only growth.
- share: confirmed per ticker below.

**US venture debt deal value** (HTGC)
- size $68.8B 2025: confirmed (Runway/PitchBook release and report PDF). Second source: PitchBook-NVCA Venture Monitor Q4 2025 shows $62.4B (earlier vintage, ~10% lower). Both PitchBook data; no independent publisher found.
- growth: changed 0.298 -> 0.119. Old figure compared $68.8B with the 2024-25 review's 'over $53B' (older vintage); the 2025-26 report chart restates 2024 at $61.5B. Monitor vintage gives +2.1% (61.1 -> 62.4). Still Claude-derived.
- share 3.3% (HTGC 2025 gross fundings $2.28B, 8-K Ex.99.1): confirmed; 3.7% on $62.4B noted.

## Company figures (share numerators)

- HTGC: confirmed $4,466.6M. Source: 8-K Ex.99.1 (sec.gov).
- GBDC: confirmed $8,639.2M (deck; '87.1% one stop' not on page, deck shows 87% -> note now ~87%). Source: 8-K Ex.99.1 earnings presentation (sec.gov).
- OBDC: confirmed $16,470.9M and 73.1% first lien. Source: company IR release.
- BXSL: confirmed $14,207M (was 'approx. $14.2B'; share BDC 0.07845 -> 0.07849, PC unchanged 0.00951). Source: 8-K Ex.99.1 (sec.gov).
- ARCC: confirmed $29,485M; 'largest publicly traded BDC by market cap' on page. Source: 8-K Ex.99.1 (sec.gov).
- TSLX: confirmed $3,347.3M. Source: gcs-web link refused a plain fetch (403); replaced with 8-K Ex.99.1 on sec.gov, figure confirmed there.

## Not changed / still unverified
- All growth and share fields remain Claude-derived (in `claude`), inputs sourced.
- Private credit size has no independent second publisher for the same (loans outstanding) basis; range of AUM-basis figures given in note.
