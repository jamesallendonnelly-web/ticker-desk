# Tag map

Each statement line is filled from a list of XBRL tags tried in order, period by period (`LINES` in
`public/js/sec.js`, plus `IFRS` for IFRS filers). The first tag a company reported for a period wins, so a
company that moved from `SalesRevenueNet` to the ASC 606 revenue tag still gets one continuous revenue line.

## What the page shows
The Sources tab's **Tag map** lists, for every income statement, cash flow and balance sheet line, which tag
filled it in each fiscal year, latest first. Lines that changed tags are shaded: the newer tag can be defined a
little differently (cash with or without restricted cash, D&A with or without amortization, equity with or
without noncontrolling interests), so check the definition carried over before comparing across the change.
It comes from the cell sources the parser already records for click-through (`cellSources`), so it costs nothing
extra to build.

## Per-company overrides
`public/js/tagmap.js` holds `TAG_OVERRIDES`, keyed by SEC CIK. An entry puts that company's tags first for one
line, ahead of the default order, with the reason:

```js
1234567: {sga: {tags: ['GeneralAndAdministrativeExpense'], why: 'selling costs sit in cost of revenue'}},
```

Add one only when the default order picks a tag that means something else at that company, and say why in
`why` (the page shows it). Bump `PARSER` in `public/js/data.js` in the same commit so built pages rebuild, and add
a test with the company's fixture. None are needed yet: the tag switches in the fixtures (KSS and CVNA revenue,
BRK.B and JPM cash, JPM equity) are the companies' own changes, shown on the page rather than overridden.
