# Market cross-check, part d (2026-12-06)

One line per figure: confirmed | changed (old -> new, why) | unverified (why), and the second source used.

## GFL
**US solid waste and recycling services**
- size $104.63B (2024): confirmed on Waste Dive (WBJ data). Second source: none independent read; other free totals (Statista/Census waste and remediation, MarketLine, MarketsandMarkets) use much broader scopes ($145B-$780B), so not comparable.
- growth 7.2% (Claude): confirmed inputs ($91B 2022 and $104.63B 2024 on the same Waste Dive page); stays Claude.
- share 2.9% (Claude): confirmed GFL 2024 USA revenue C$4,198.4M (Q4 2025 release, q4cdn). FX ~1.37 is assumed. Stays Claude.

**Canada waste collection plus treatment and disposal**
- size C$13.3B (Claude): confirmed IBISWorld $7.9B collection + $5.4B disposal (2026). Second source: Statistics Canada business-sector revenues C$8.17B (2018, excl. municipalities). They differ by >20% (scope and year). Added StatCan as context. Stays Claude.
- growth 1.3% (Claude): confirmed IBISWorld CAGRs (0.9%; disposal page says both 0.4% and 2.0%). StatCan 2010-18 CAGR 3.9% added to the note. Stays Claude.
- share 16% (Claude): confirmed GFL 2025 Canada revenue C$2,162.6M.

## RYN
**US South timber harvest**
- size: 286M green tons removals confirmed (Texas A&M Forest Service). Dollar size $4.5B (Claude) is supported by RYN's Q3 2026 weighted stumpage $15.33/ton (8-K). Second source: unverified. The NCASI one-pager (USDA 2022: ~391M tons harvest, Southeast) refused automated reads, so it isn't cited.
- growth 1% (Claude): unverified, still Claude's estimate (growth 500M tons a year vs removals 286M, confirmed).
- share 4.3%: changed basis, figure unchanged. The Q1 guide of 12.1-12.6M tons became 12.2-12.4M tons in the Q3 2026 8-K (midpoint 12.3M); added that 8-K as a source.

**North American softwood lumber**
- size 56.5 BBF: confirmed (Fastmarkets guide). Dollar size $25B (Claude): note now gives $25-30B, because RYN's Q3 realization is $528/MBF. Second source: none read. The only other 2025 total found (worldmetrics, attributed to FEA) is AI-generated and was rejected.
- growth −2.0%: confirmed (Fastmarkets; −0.7% is a separate wood-products demand figure).
- share 2.1% (Claude): confirmed (327 MMBF in Q3; ~1.1 BBF for 11 months, from the 8-K).

## MLM: US construction aggregates
- size $39.6B / 2.37B t: confirmed (USGS MCS 2026, crushed stone and construction sand and gravel). Second source: NSSGA "nearly $40 billion in sales annually", within 1%. Changed the USGS sources from `context` to `size` (the merge was treating the size as Claude's because no source backed it).
- growth 3% (Claude): confirmed. USGS 2024 $38.48B to 2025 $39.6B (rounded) is +2.9%; using unit values it's $40.4B, +4.9%. Stays Claude.
- share 7.6% (Claude): confirmed 198.5M tons (FY2025 8-K). Value share check: aggregates revenue $5,004M, ~12.6%.
- history: every input re-checked (USGS 2021-25 tonnage and unit values; MLM 201.2/207.7/198.8/191.1/198.5M tons). Changed every year to `claude: true`, because the sizes and shares are Claude's arithmetic on sourced inputs (brief rule 6). historyNote updated.

## VMC: US construction aggregates
- size: confirmed, as for MLM. Second source NSSGA; USGS sources relabelled `size`.
- growth 3% (Claude): as for MLM.
- share 8.7% (Claude): confirmed 226.8M tons and $21.98 freight-adjusted price, so $4.99B and ~12.6% by value (8-K and contentstack PDF).
- history: VMC 222.9/236.3/234.3/219.9/226.8M tons confirmed. Marked `claude: true` as for MLM.

## NTDOY
**Global console games**
- size: changed $45B -> $44.7B. $45B was Newzoo's preliminary figure; $44.7B is the final one (PC Gamer, Newzoo data). Second source: Epyllion (Matthew Ball) console software $41.6B (via Wccftech), 7% lower and a narrower scope.
- growth +2.8%: confirmed (GamesBeat, Newzoo final).
- share 11% (Claude): figure kept, inputs now sourced. Nintendo says digital sales of ¥407.6B are 54.6% of its platform software sales, so software is ~¥746B, ~US$5.0B at an assumed ¥150. Before, this rested on an unsourced hardware estimate. Added Nintendo's explanatory material as a source.

**Global console hardware units**
- size ~43M units (Claude): unverified, no free worldwide total (Circana is US only; VGChartz estimates not used). The PS5 and Xbox inputs are unsourced, and the note now says so.
- share ~50% (Claude): unverified, as above. Nintendo's own figures confirmed: 19.86M Switch 2 and 3.80M Switch in FY3/2026; 26.35M Switch 2 life-to-date at 30 Sep 2026.

## HAYPP.ST
**Online pouches and snus, Sweden and Norway**
- size SEK 3.27B (Claude): confirmed inputs (Core net sales SEK 2,782.1M; ~85% share, annual report on MFN). Second source: none found free (Euromonitor and Statista are paywalled).
- growth 6% (Claude): confirmed, 2,619.0 to 2,782.1 = +6.2%.
- share 85% (company claim): confirmed; the mid-30% online penetration is also confirmed.

**US nicotine pouches**
- size ~1.15B cans / $7B (Claude): inputs confirmed from Altria's 8-K. Fixed the note: pouches were 53.3% of oral for the full year, not "~52%". New cross-check: on! had 15.4% of pouches, and 177.8/0.154 = 1.15B. Second dollar source: a Goldman/Nielsen ~$4.8B figure (measured-channel retail) was seen only in search snippets and not read, so it isn't cited.
- growth 30% (Claude): changed source. The CSP Daily News citation was a news site carrying PMI's own figure, which breaks the company-figure rule. Replaced it with PMI's 8-K exhibits: ZYN US 794M cans in 2025 against a 2025 guide of 780-820M (+34-41%), so ~+36%. on! +10.9%.
- share 1.9% (Claude): confirmed inputs (online ~2.5% of US; Haypp ~75% of US online, both company claims).

## YOU.L
**Global market research**
- size $56B: confirmed (ESOMAR GMR 2025). Second source: none independent; other free figures quote ESOMAR. Added ESOMAR's 2024 edition (2023: $54B) as context.
- growth +4.8%: confirmed. Added ESOMAR as a `growth` source: it is sourced, and before this the merge labelled it Claude's.
- share 0.94% (Claude): confirmed YouGov FY26 revenue £396.6M (+2%). FX assumed.

**Global insights industry**
- size $153B: confirmed.
- growth: changed 4.6% "2025 YoY forecast" -> 7.7% "2024 YoY" (Claude). It is now worked out from actuals, ESOMAR's $142B for 2023 to $153B for 2024, instead of a forecast threshold.
- share 0.34% (Claude): confirmed inputs.

## CLPT
**Existing neurosurgery device markets**
- size $1.0B (company claim): confirmed in the Q2 2026 deck, along with the pillar split and the 20% / $200M target. Second source: free market-research summaries disagree wildly (MRI-guided ablation ~$0.75B; EVD $0.3B-$6.9B), so none were adopted. The note now says so.
- growth 8% (Claude): unverified, still Claude's estimate.
- share 3.7% (Claude): confirmed 2025 revenue $37.0M (8-K).

**Pre-commercial biologics and drug delivery**
- size $300M+ (company claim): confirmed. No independent source.
- growth 10% (Claude): unverified, anchored to the confirmed +10% in this line.
- share 6.3% (Claude): confirmed $19.0M (8-K).

## Summary
14 markets checked, all marked verified 2026-12-06. Every cited page was re-opened and its figure found as stated; no cited page was gone.
- Changed: NTDOY console size ($45B to $44.7B, final Newzoo); YOU.L insights growth (4.6% forecast to 7.7% 2024 actual); NTDOY share inputs (now Nintendo's own software sales); MLM and VMC size now count as sourced (USGS relabelled, NSSGA added); YOU.L market research growth now counts as sourced; RYN share basis (Q3 guidance); Haypp US growth source (news site replaced by PMI 8-Ks); MLM and VMC history marked Claude.
- Still unverified, or Claude's with no second source: RYN removals and lumber volume (single source each); NTDOY console units and share; CLPT and RYN growth estimates; Haypp and US pouch dollar sizes; GFL US size (no comparable second total).
