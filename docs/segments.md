# Segments

Every company page has a Segments section after the income statement, and the Model shows reported segment revenue and profit under the estimates.

## Where the figures come from

- Every 10-K and 10-Q the page reads (10 years of annual reports, 12 or more quarters), from the XBRL segment note.
- Each period takes the newest filing's figure, so restated history uses the current segments.
- Quarter 4 is the full year less the first nine months, and is shown grey as computed.
- GFL's IFRS tags are read the same way.
- HAYPP.ST and NTDOY have no SEC segment data. Their tables come from the research documents in Drive (see `research/extract-brief.txt`, field `segments`), with the document and page named under the table.

## Rules

1. **The company's own measure.** Segment profit is whatever the company reports to its chief operating decision maker, named as the company names it ("Segment profit as Amazon measures it: operating income"). It is never assumed to be operating income.
2. **At least two segments.** A profit measure counts only if it is tagged for two or more segments in the latest years. If the company tags it only as a total (Progressive's pretax underwriting profit), the page says so and shows nothing worked out from other lines.
3. **No plugs.** Reconciling items (corporate, eliminations, intersegment) are shown as their own rows. Segments plus reconciling items are checked against the consolidated figure the company tags, and that figure against the income statement. A gap over 0.5% is flagged in Checks.
4. **Insurers.** Segment revenue is premiums earned, so it is not compared with income-statement revenue, which adds investment income.
5. **Changes in segments.** Only the newest basis is shown in the main tables. Years reported on an older basis, and not restated, sit in a separate block below. They are never joined to the new basis.
6. **Separate tables.** Segments, products or services, and regions are separate tables. A % of total appears only inside a group of members that adds up to the total in that period.
7. **One segment.** Companies with one reportable segment (V, WRBY, KSS, the BDCs) say so and show the significant expenses the chief operating decision maker sees (ASU 2023-07).
8. **Segment KPIs.** Tons and price per ton, ratios and counts are shown when tagged by segment. Segment return on equity is shown only where the company allocates equity; no segment ROTCE unless tangible equity is allocated.
9. **Formatting.** Periods run left to right, money uses B and M, growth and margins keep one decimal.
10. **Revenue line.** Where a company tags more than one revenue line by segment (AXP: contract revenue and revenue net of interest expense), the one whose consolidated figure matches the income statement is shown as segment revenue; the other goes under Other figures.
11. **Netted totals.** A product split whose lines include costs netted against the others (JPM card income less rewards) gets no % of total, and says why.
12. **Ratios.** Ratios tagged by segment (JPM's return on equity and overhead ratio) are never added across quarters for the LTM column. A segment KPI needs at least two segments tagged.
13. **Reconciling items.** A member renamed between filings is one line; two members tagged with the same figures are counted once.
14. **External and gross revenue.** Where a company tags each segment both before and after intersegment sales, the after figure is segment revenue and the before figure is shown as including intersegment. A prior period tagged only before intersegment, in a filing that shows no intersegment for that period (Rayonier's 2025 quarters, before its merger brought wood products), is external revenue.
15. **Members outside the segments.** A member that isn't one of the reportable segments (Berkshire's "Insurance, corporate and other", which overlaps the insurance segment) is shown but not added into the tie. Berkshire's revenue now ties; its pretax profit still doesn't, because the investment gains and other reconciling items aren't tagged on the segment axis.
16. **Eliminations tagged twice.** Where a company tags the same eliminations both as intersegment and as consolidation eliminations (Janus), and the two agree in most periods they share, they are one line, so the segments aren't netted twice. Where they differ (Janus's 2025 10-K tags $6.6M of consolidation eliminations against $3.3M intersegment), the intersegment figure is used, which is the one that ties.

Fixed 2026-12-05: until then the page read the segment basis from the wrong level of the saved data, so only product and region tables showed on every company.
