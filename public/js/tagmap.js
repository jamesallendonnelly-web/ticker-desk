// The tag map (docs/tagmap.md). Each statement line is filled from a list of XBRL tags tried in order (sec.js
// LINES), so a company that changed tags still gets a continuous line. Where the default order picks a tag that
// means something else at one company, a hand-kept entry here puts that company's tags first, keyed by SEC CIK,
// with the reason. The Sources tab shows which tag filled each line, year by year, and marks these entries.
export const TAG_OVERRIDES = {
  // 1234567: {sga: {tags: ['GeneralAndAdministrativeExpense'], why: 'selling costs sit in cost of revenue'}},
};

// A line's tags for one company: its own tags first, then the default order.
export function tagsFor(name, tags, cik) {
  const o = TAG_OVERRIDES[+cik]?.[name];
  return o ? [...o.tags, ...tags.filter(t => !o.tags.includes(t))] : tags;
}

export const overrideOf = (name, cik) => TAG_OVERRIDES[+cik]?.[name] || null;

// Which tag filled a line over the given periods (in time order), as runs: [{tag, from, to, n}]. From the cell
// sources (sec.js cellSources): c[line][period] is a filing index, or [filing, tag] when the tag isn't lt[line].
export function tagRuns(src, line, keys) {
  const row = src?.c?.[line]; if (!row) return [];
  const runs = [];
  for (const k of keys) {
    const v = row[k]; if (v == null) continue;
    const tag = src.t[Array.isArray(v) ? v[1] : src.lt[line]];
    const last = runs[runs.length - 1];
    if (last && last.tag === tag) { last.to = k; last.n++; } else runs.push({tag, from: k, to: k, n: 1});
  }
  return runs;
}
