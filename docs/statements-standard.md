# Statements as reported: the standard

The "Statements as reported" tables on each company page are built from the statement pages
(the R files) of the company's last 4 annual and 8 quarterly reports. They should read like a
spread an analyst would hand a PM: every line the company shows, in its own order and words,
one row per line, no unexplained gaps, nothing double counted. This is the standard
`buildAsReported` (public/js/asreported.js) is held to, and the checks that hold it there.

## 1. One row per line

- A line keeps one row across reports even when the company retags it (Visa moving
  "Preferred stock and additional paid-in capital" between tags) or rewords it.
- Two rows are the same line when they never appear in the same report, are the same kind
  (money, per share, shares), sit in the same section, agree wherever their periods overlap,
  and either share a normalized label, share a tag with similar wording, or agree on at least
  one period with some shared wording.
- The row takes the newest report's label.
- Two lines that appear side by side in any one report are never merged.
- Unit noise is stripped from labels ("(in dollars per share)", "[Member]").

## 2. No holes

A blank cell is never left without a reason.

- **Nil is zero.** A dash on the face of a statement is 0, as is a blank cell in a row the
  report shows with other figures.
- **A line a report leaves out between two reports of the same kind that show it is nil**
  (Visa's current maturities of debt in quarters it had none).
- **But not across kinds.** A 10-K line that the condensed 10-Qs fold into "other" (Vulcan's
  accrued interest) was not reported as nil, so those quarters show "n/d" (not shown separately).
- **Year to date becomes quarters.** Flows given only year to date are differenced
  (Q2 = 6M − 3M, Q4 = FY − 9M).
- **Q4 shares and per-share figures.** Q4 average shares = 4 × FY − 3 × 9M, kept only within 25%
  of the 9M count. Q4 EPS = (FY EPS × FY shares − 9M EPS × 9M shares) ÷ Q4 shares, using the
  matching class and basic/diluted count. Dividends per share: FY − 9M.
- **Cash at the start and end of each quarter.** It comes from the quarters around it: the end
  is the year-to-date end, and the start is the previous quarter's end.
- Everything worked out is shown in grey italics with a tooltip saying how.
- What can't be worked out honestly stays "n/d". Examples: a quarter the company never broke
  out, or a Q4 share count where rounding would swamp the answer.

## 3. Breakdowns only where they are on the face

- Rows by member (class of stock, segment, product, geography) sit indented under the line they
  split, and only when the members add up to that line (within 1%).
- A single member that just repeats its line (Class A EPS when there is only Class A) folds into
  the line.
- A partial "of which" member (Visa's Class A share of a total, consolidated VIEs at a bank) is
  left out.
- A member with no parent line keeps the parent's label as a prefix
  ("Basic EPS: Class B-1 common stock").

## 4. The newest figure wins

- Each period's figure is the newest report's, so restatements and reclassifications replace
  the originals.
- A report's own quarter outranks a later report's comparative only where the later report
  mislabels its columns (a nine-month total tagged as three months).
- Every value a period has had is kept (`hist` in sec.js). A **material restatement** is a group of changes
  (filed within 120 days of each other, or 400 days when they only finish re-reporting older periods) where
  every change is 0.5% or more and at least one is 2% or more: typically a business moved to discontinued
  operations. Each cell carries a basis `b`: how many of its line's restatement groups began after its value
  was filed. Figures on different bases are never differenced (Q4 = FY − 9M), summed (LTM), grown or compared
  (quarters-sum check); those cells are blank with a reason.
- A **stale** cell is one whose period had another core income-statement line restated after it (revenue was
  re-reported, EBIT wasn't). Cost of revenue and gross profit are rebuilt from each other where one of them
  was restated; anything else is held back (blank, marked !) with the reason in the P&L note.
- Each balance-sheet date is read as of the latest filing that reported total liabilities for it, so a
  later filing that re-reports only total assets can't unbalance it.
- Where discontinued operations exist, P/E, EPS growth and the forecast use diluted EPS from continuing
  operations (the company's tag, else (net income − discontinued) ÷ diluted shares); reported EPS stays
  beside it as its own row.

## 5. Units and reading the pages

- Money scale comes from the page title ("$ in Millions", "EUR in Thousands"), upper-case
  currency codes only, so "shares in Thousands" never scales dollars.
- A row is per-share when its label or tag says so, including `…PerBasicShare` and
  `…PerDilutedShare` tags. A row is a share count when its label or tag says shares.
- Display: B/M/K suffixes, one decimal under 100 of a unit, per-share to 2 decimals,
  nil as "–", not shown as "n/d".
- Each statement shows only the periods it has figures for, oldest to newest, left to right.
- Companies whose filing list runs past the recent page (big banks' note offerings) have their
  older 10-Ks and 10-Qs found from the filings their XBRL facts name. Foreign filers' 40-Fs count
  as annual reports.

## 6. Errors in the company's own filing

- Two figures transposed between neighbouring lines of the company's balance sheet go back where they
  belong, marked with * and a tooltip. A pair counts as transposed when each figure is 20 times off its
  own line's usual level and within 3 times of the other line's. Clear Secure's June 2024 10-Q is the
  example: its marketable securities sat on the receivables line, and the reverse.
- The standardized lines get the same fix, but only for a pair of lines the statements as reported
  show were swapped.

## Checks

The audit (scratchpad rev2) runs over every covered company and flags:

- holes: a blank between filled periods;
- duplicate rows: the same concept twice, or a line split across a tag switch;
- members that don't add up;
- rows that are all zero;
- figures more than 100× a line's median (a scale error);
- totals that don't tie to the lines above them;
- A ≠ L + E.

Remaining flags should be explainable from the filings themselves (for example a company's own
tagging error, as in Clear Secure's Q2 2024 10-Q receivables). The flags themselves are not
features of the parser.

Unit tests: tests/statements-standard.test.mjs, tests/asreported.test.mjs.

## Figures filed at the wrong scale (Dec 2026)
- A per-share figure re-filed in a later report at 100x or more (a power of ten) of the first filing, with no split
  to explain it, keeps the first-filed scale (QURE's 2020 10-K gave 2017 EPS as −2940 for −2.94).
- EPS filed only at the wrong scale is divided back when EPS × weighted shares is a power of ten away from net
  income (net income less discontinued operations for continuing EPS); the fix is listed with the held figures.
- A share count re-filed at another scale is not a split when a later filing returns to the old count or the same
  period's EPS did not move the other way (ALLY's 2017 10-K gave 2015 shares in thousands).
- Temporary equity the company tagged only with its own extension tag is worked out as liabilities-and-equity less
  liabilities less equity, computed, when that gap is over 1% (CVNA's 2016 redeemable preferred units).
- Share counts filed in thousands in a few reports (under 1/100 of the median count, with 1,000x in line with it)
  are multiplied back and listed as fixed (NRP's diluted units, 2021-22).
- A split is dated by the first filing whose share counts are on the new scale, not the first period re-filed on
  both sides, so counts filed after the split aren't adjusted twice (RYN 2011, MA 2014, AMZN 2022).

## Tags that change or disagree (Dec 2026)
- A restatement filed under a new tag counts as a restatement when the old tag stopped being filed (KSS's 2019 10-K
  moved revenue to RevenueFromContractWithCustomer, adding other revenue). Income statement lines only; a tag filed
  with the opposite sign is a sign convention, not a restatement. A figure re-filed unchanged under any of the
  line's tags counts as re-filed then.
- Gross profit not re-filed when revenue was restated and cost of revenue re-filed is rebuilt as revenue − cost of
  revenue, computed and listed as fixed (KSS fiscal 2016-17).
- Q4 is the year less its three reported quarters when Q4's own figure, or the nine-month figure, comes from a
  lower-priority tag than the year and all four are on one tag and basis (ALLY's net income to common: Q4 was tagged
  before preferred dividends; COF's Q4 revenue was interest income alone).
- Diluted EPS is checked against the company's diluted numerator where it tags one
  (NetIncomeLossAvailableToCommonStockholdersDiluted, NetIncomeLossAttributableToParentDiluted: NRP's preferred
  distributions, TPB's convertible notes, BDC convertibles).
- Balance sheet: a figure last filed before total assets were replaced outright (changed by more than half, as in
  PLBY's 2021 reverse merger) is left out; equity re-filed after both totals last were (TPB's 2021 recast 8-K, WRBY
  3Q22, AXP 2010) is taken as it stood when they were. Temporary equity tagged in two parts with no total (redeemable
  minority interests and preferred, PLBY 2024) is their sum.
- The EBIT-above-gross-profit check allows gains on asset sales and equity-method earnings (VMC 1Q14, NRP).

## Read from the filing (Dec 2026)
Some checks can't be settled from tags: the numerator a company used for EPS in an unusual quarter, or why diluted
shares jumped (an IPO, a strategic stake, a conversion). public/js/known.js lists those, each with what the filing
says and a link to it on sec.gov (tests/known.test.mjs). An EPS entry gives the check the company's stated
numerator; a share entry clears the jump. Both appear in the check's note as "Read from the filing", and nothing
there changes a figure on the page. Balance-sheet lines keep to the currency total assets were filed in, and a
note under the tables names any years in another currency.


## Found in the verification pass (Dec 2026)
- **Debt is the balance sheet's.** The current portion and long-term debt rows on the face of the balance sheet
  replace tags read from the debt note, and where the debt total disagrees with the two, the two are the total.
  Carvana tagged its note's principal maturities ($4,918M in 2025, no finance leases or issuance costs) as the total
  and a note-basis current portion; the site had understated its debt in every year by up to $2.0B (2021).
- **Up-C units are not a share-count error.** The fully diluted count includes the other share classes as
  converted (Carvana's Class B, the LLC units), which the company leaves out of diluted EPS. When taking them out
  brings the build within 10% of the company's diluted count, the check passes and says so; any other gap of
  more than 10% still flags (public/js/fdso.js, check 10 in checks.js).
- **Capex is capital expenditures, not every asset purchase.** PaymentsToAcquireOtherPropertyPlantAndEquipment comes
  before PaymentsToAcquireProductiveAssets, which can add land or other assets bought (Rayonier's timberland
  purchases: capex had read $102.5M for 2024, where the filing's capital expenditures are $79.8M). Capex is the whole
  company's, continuing and discontinued, to match operating cash flow.
- **D&A from continuing operations where the company splits it.** A company's own D&A row labeled continuing
  operations, or the older row the company later split that way, replaces a standard tag's figure (Rayonier's
  standard tag adds depletion from large timberland sales: $249.4M for 2023, against $136.6M). A row that includes
  discontinued operations (Entravision's) still stays out.
- **Debt at carrying value.** A long-term debt row with a note reference in its label ("Long-term debt, net (Note 8)")
  is still the balance sheet's row (Rayonier's: $1,044.4M for 2024, where the site had shown the $1,050M principal).
- **Preferred stock with its paid-in capital.** PreferredStockIncludingAdditionalPaidInCapitalNetOfDiscount (and
  without the discount) fill preferred stock after PreferredStockValue: JPMorgan has tagged it that way since 2009,
  so the site had shown no preferred and left $20B in tangible common equity.
- **IFRS continuing EPS.** DilutedEarningsLossPerShareFromContinuingOperations and ProfitLossFromDiscontinuedOperations
  fill continuing EPS and discontinued operations for IFRS filers, so P/E leaves out a sale's gain (GFL 2025: 108x
  on continuing EPS of $0.56, where the total's $9.99 had made it 6x).
- **Splits reach the statements as filed.** Share counts and per-share figures read from a statement filed before
  a split go on the post-split basis, as the standardized lines do (Carvana's 5-for-1 of May 2026).
- **Pretax by its label.** A "net income before income taxes" row tagged with an unusual concept (Carvana's
  IncomeLossIncludingPortionAttributableToNoncontrollingInterest) fills pretax.
- **One split, once.** A split found from two sets of re-filings is one split (Amazon's 2022 20-for-1 had been
  applied twice, putting 2019 at 201,600M shares and $0.06 EPS).
- **Parent equity, not the total** (TPB, Dec 7). From 3Q24 Turning Point tags only total equity and the
  non-controlling interest, so equity fell back to the total ($372.0M against $354.3M at the end of 2025). Where the
  parent's equity equals the total and a non-controlling interest is tagged (MinorityInterest, line `nci`), the
  parent's is the total less the interest, marked computed.
- **Cash as the balance sheet shows it** (TPB). The cash tag for a date can be the cash flow statement's, which
  counts cash held for sale ($48.9M at the end of 2024 against $46.2M on the face). The balance sheet's cash row wins;
  the newest filing's row first, so a recast balance sheet's figure replaces the original (2023: $116.7M, not $117.9M).
- **Book value per share on period-end shares** (COF). Book and tangible book per share are common equity (preferred
  out) over the shares outstanding at the period's end, falling back to the weighted average only where no count is
  tagged. On the weighted average, Capital One's 2025 book value per share was $209.89 against $181.76 (Discover's
  shares were issued in May); the BDCs' figures now match their reported NAV per share (BXSL $26.66, HTGC $11.43, 2023).
- **A line shown only under one business group** (BRK.B). Where the income statement has no total row and one
  group's row per tag (Berkshire's premiums, losses and benefits under Insurance and Other), that row fills the line,
  rows of different tags added; one of several segments is never taken. Per-share rows shown only by class fill from
  the traded class (Class B on BRK.B), never another class's.
- **One long-term debt row on the face** (TPB). "Notes payable and long-term debt" (or plain "long-term debt") below
  total current liabilities is the noncurrent debt, and where no current portion is on the face or tagged for the
  date, the total is that row: $293.6M at the end of 2025, not the 2032 notes' $300M principal.
- **D&A on the recast basis** (TPB). Where a later filing recast a year for discontinued operations, the company's
  own D&A row from that filing replaces the original tagged figure, so EBITDA adds back the D&A of the same
  business as its EBIT (2022: $3.4M, not $5.3M; 2023: $4.1M, not $6.4M). Only where the cash flow statement shows
  operating cash flow from continuing operations apart, so its adjustments are the kept business's (Entravision's
  D&A row includes discontinued operations and is left alone). Quarters worked out from year-to-date figures keep
  the original, since a recast year to date less an unrecast quarter would mix bases.
- **Effect on the other built pages** (33 re-run with the change): debt moves to the balance sheet's carrying amount
  at AMZN (2024 $57,640M, was the notes' $58,000M face value), JBI, EVC and TPB, and Macy's picks up its short-term
  debt row (3Q24 $2,865M, was $2,779M); cash moves to the face at EVC (2022 $110.7M), HTGC, PGR (cash without
  restricted cash, $141M at 3Q26) and RYN (2Q-3Q24); parent equity net of small interests at MA 2Q09, V 3Q09, NRP
  2012-14 and PGR 2015-16. With the interests now read, MLM's 2016 quarters no longer take net income as the
  total with interests (MLM had interests then).
- **Oil and gas by recent revenue** (NRP). A company outside the oil and gas industry codes is typed oil and gas only
  when it reported oil and gas revenue in one of its last three fiscal years. Natural Resource Partners, a coal royalty
  owner (SIC 1221) that sold its oil and gas business after 2015, now gets the mining layout.
- **Mineral rights as PP&E where no PP&E is tagged** (NRP). A company that tags no PP&E but carries mineral rights
  (Natural Resource Partners: $367M at the end of 2025, depleted as it mines) gets them as its PP&E line, so
  depreciation and depletion estimates run on them instead of falling to zero. A PP&E tag always comes first.
- **A blank is nil only in a column that shows most of the statement** (CRON). Cronos's 2024 10-Qs give the first
  quarter's net loss and opening cash a column of their own, blank on every other line; those blanks were read as
  nil, so 2023's first-quarter cash from operations showed $0 (it was −$47.7M) and the second quarter took the whole
  half year. A column now counts only where it fills at least a third as many lines as the fullest one. The same fix
  corrects a quarter's cash from operations at CLPT, GBDC and OBDC, and TPB's 2023 first and fourth quarter pretax.
- **A second or third quarter on the line's own tag** (CRON). When a quarter's three-month figure sits under a lower
  tag than the year-to-date figures and disagrees with their difference, the difference wins, so the quarters add up
  to the year on one definition. Cronos tags only the income statement's part of depreciation by quarter (2025's
  second quarter: $0.9M) and the cash flow statement's whole D&A year to date ($4.2M); its 2026 D&A estimate had
  fallen to half of 2025's. The same rule moves quarters of stock pay at EVC, CVNA, HTGC, CLPT, NRP and Clear (YOU.L),
  QURE's D&A, and RYN's third-quarter 2024 capex onto its capital expenditures line ($16.2M, not $24.0M).
- **Held-to-maturity securities as investments** (QURE). The data feed gives uniQure's held-to-maturity securities
  only as one total; the balance sheet's current and noncurrent rows now fill short- and long-term investments
  ($570M and $100M at 3Q26), so enterprise value is $916M, not $1,586M.
- **Revenue without equity earnings and gains** (NRP). Where revenue is read from a filing's own total that adds
  equity-method earnings and gains on asset sales ("Total revenues and other income"), those are taken out, but only
  where the filing's product or service lines add up to what's left, in every period read. NRP's 2024 revenue is
  $245M (royalties $234M, transport $11M), not $268M; 2025's is $202M. The product lines may also carry the segment
  axis (NRP tags its one segment on them). The segment note's $232M for 2024 is contract revenue only, so it stays
  flagged against $245M; 2023 is still on the standard contract-revenue tag ($279M, without $15M of transport).
