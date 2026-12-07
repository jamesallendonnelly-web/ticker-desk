# Spot-checks of figures read automatically

Guidance, retail KPIs and other figures read from earnings releases come from pattern matching on the release
text (public/js/text.js, retail.js). They are shown as read, with the release linked, and are not marked checked
until someone has read the release and confirmed the figure, its period and its range.

## How a check is recorded
`public/spotcheck.json` holds, per ticker, the date of the check and each confirmed figure as the release gives
it: release date, metric, period label, low and high. The Guidance section marks a figure ✓ only while what the
site reads still matches the entry (guidance.js `spotOf`), so a figure read differently after a parser change
falls back to unchecked rather than keeping a stale mark. The section's note says how many of its figures were
checked and when, or that none were.

To check: point scripts/probe.mjs at the releases (it prints each release's outlook lines beside what the site
reads), compare line by line, fix any misread with a test, then add the confirmed figures here.

## Checks so far
- Dec 7 2026: AMZN (Oct 29 2026 release), WRBY (Nov 5), KSS (Nov 24), CVNA (Oct 28). The AMZN check found every
  quarter Amazon guided since 2017 labelled a year early ("compared with fourth quarter 2025" read as the guided
  quarter), and two results read as guidance (JBI, TPB); fixed in PARSER 73 with tests. KSS's EPS ranges were not
  in the lines printed, so they stay unchecked. CVNA guides "the higher end of" its $2.7–3.0B range; the site shows
  the whole range.
- Not yet: retail KPIs (comps, store counts) and the Guidance history columns. Price-move callouts aren't read
  from text: each is tied to the results date or 8-K filed that week and links to it.

## Retail KPIs

`kpis` entries mark comparable sales and store counts the same way: the quarter label, the field (`comps` or `stores`), the value and the date of the source it was read from. A cell gets the ✓ only while the page reads the same value from that same source. Checked on 2026-12-07: Kohl's 3Q26 comparable sales +1.2% (release of 2026-11-24, "comparable sales increased 1.2%") and Warby Parker's 364 stores at the end of 3Q26 (release of 2026-11-05, "ending Q3 with 364 stores"). Kohl's 1,149 stores come from its 10-Q and stay unchecked until that line is read.
