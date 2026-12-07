// Berkshire Hathaway, the way its shareholder letters value it (docs/berkshire.md). Pure functions: readers for the
// figures Berkshire states only in its 10-K and 10-Q text (after-tax earnings by business, float), run at build time,
// and the yardsticks the letters use, worked out on the page.
const num = v => typeof v === 'number' && Number.isFinite(v);
const MONTHS = {january: 1, february: 2, march: 3, april: 4, may: 5, june: 6, july: 7, august: 8, september: 9, october: 10, november: 11, december: 12};
const iso = s => { const m = String(s).match(/([A-Za-z]+)\s+(\d{1,2}),\s*(\d{4})/); if (!m || !MONTHS[m[1].toLowerCase()]) return null; return `${m[3]}-${String(MONTHS[m[1].toLowerCase()]).padStart(2, '0')}-${m[2].padStart(2, '0')}`; };

// A table's columns from the words above its first row: "Third Quarter First Nine Months 2026 2025 2026 2025" (the
// quarter and the year to date, each with the year before) or "2025 2024 2023" (fiscal years)
function colsOf(head) {
  const qm = head.match(/(First|Second|Third|Fourth) Quarter/i), years = (head.match(/\b(?:19|20)\d\d\b/g) || []).map(Number);
  if (!qm) return years.map(year => ({kind: 'FY', year}));
  const q = {first: 1, second: 2, third: 3, fourth: 4}[qm[1].toLowerCase()], ys = years.slice(0, 2);
  return [...ys.map(year => ({kind: 'Q', year, q})), ...(q > 1 && /Months/i.test(head) ? years.slice(2, 4).map(year => ({kind: 'YTD', year, q})) : [])];
}
const figs = (body, n) => (body.match(/\(\s*[\d,]+\s*\)|[\d,]*\d|–/g) || []).slice(0, n).map(x => x === '–' ? 0 : (/\(/.test(x) ? -1 : 1) * +x.replace(/[(),\s]/g, ''));

// The MD&A table "Net earnings attributable to Berkshire shareholders … disaggregated in the table that follows",
// after tax and after noncontrolling interests, in millions. The 10-K gives three years; a 10-Q gives the quarter and
// the year to date, each with the year before. Returns {cols: [{kind: 'FY'|'Q'|'YTD', year, q}], rows: {key: [v…]}}.
const ROWS = [
  ['uw', /Insurance\s*[–-]\s*underwriting/i],
  ['inv', /Insurance\s*[–-]\s*investment income/i],
  ['bnsf', /\bBNSF\b/],
  ['bhe', /Berkshire Hathaway Energy|\bBHE\b/],
  ['msr', /Manufacturing, service and retailing/i],
  ['gains', /Investment (?:and derivative (?:contract )?)?gains(?: \(losses\))?/i],
  ['impair', /Other-than-temporary impairments? of [^0-9(–]*/i],
  ['other', /\bOther\b(?!-than)/],
  ['ni', /Net earnings attributable to Berkshire shareholders/i],
];
export const AT_LABELS = {uw: 'Insurance underwriting', inv: 'Insurance investment income', bnsf: 'BNSF', bhe: 'BHE', msr: 'Manufacturing, service and retailing',
  gains: 'Investment gains', impair: 'Impairments of investments', other: 'Other', ni: 'Net earnings'};
export function afterTaxFromText(t) {
  const s0 = String(t || ''), at = s0.search(/disaggregated in the table that follows/i);
  if (at < 0) return null;
  const s = s0.slice(at, at + 4000).replace(/[|$/]/g, ' ').replace(/\s+/g, ' ');
  const head = s.slice(0, s.search(ROWS[0][1]));
  if (!head) return null;
  const cols = colsOf(head);
  if (!cols.length) return null;
  // each row's figures sit between its label and the next row's label
  let pos = 0; const found = [];
  for (const [k, re] of ROWS) { const m = s.slice(pos).match(re); if (!m) continue; const i = pos + m.index; found.push({k, i, j: i + m[0].length}); pos = i + m[0].length; if (k === 'ni') break; }
  const rows = {};
  found.forEach((f, n) => {
    const body = s.slice(f.j, n + 1 < found.length ? found[n + 1].i : f.j + 200);
    const vals = figs(body, cols.length);
    if (vals.length === cols.length) rows[f.k] = vals.map(v => v * 1e6);
  });
  return rows.ni && rows.uw ? {cols, rows} : null;
}

// The MD&A table of pre-tax underwriting earnings by insurance group ("Pre-tax underwriting earnings: GEICO … BH
// Primary … BHRG … Pre-tax underwriting earnings …"), in dollars, the columns as in afterTaxFromText. The cost of
// float the filings and letters use is this pre-tax figure against float.
export function uwPretaxFromText(t) {
  const s0 = String(t || ''), at = s0.search(/Pre-tax underwriting earnings:/i);
  if (at < 0) return null;
  const s = s0.slice(Math.max(0, at - 300), at + 2500).replace(/[|$/]/g, ' ').replace(/\s+/g, ' ');
  const k = s.search(/Pre-tax underwriting earnings:/i), cols = colsOf(s.slice(0, k).split(/\(dollars in millions\)\.?/i).pop());
  if (!cols.length) return null;
  const b = s.slice(k + 30), rows = {};
  for (const [key, re, nx] of [['geico', /\bGEICO\b/, /BH Primary/], ['primary', /BH Primary/, /\bBHRG\b/], ['bhrg', /\bBHRG\b/, /Pre-tax underwriting earnings/i], ['total', /Pre-tax underwriting earnings/i, /Income taxes/i]]) {
    const m = b.match(re); if (!m) continue; const rest = b.slice(m.index + m[0].length), e = rest.search(nx);
    const v = figs(e > 0 ? rest.slice(0, e) : rest.slice(0, 120), cols.length); if (v.length === cols.length) rows[key] = v.map(x => x * 1e6);
  }
  return rows.total ? {cols, rows} : null;
}

// Equity securities at cost and at market: the note "Investments in equity securities are summarized as follows (in
// millions)", then columns of cost, net unrealized gains and fair value at <date> … $ cost $ gains $ fair value", the first date's
// totals, in dollars. The 2018 letter values the stocks net of the tax on selling them, which is the tax on these gains.
export function eqGainsFromText(t) {
  const s0 = String(t || ''), at = s0.search(/Investments in equity securities are summarized/i);
  if (at < 0) return null;
  const s = s0.slice(at, at + 3000).replace(/[|]/g, ' ').replace(/\s+/g, ' ');
  const end = iso(s); if (!end) return null;
  // the rows by industry, then their total: the first set of three that adds up the sets before it
  const v = x => (/\(/.test(x) ? -1 : 1) * +x.replace(/[(),$\s]/g, '') * 1e6;
  const tr = [...s.matchAll(/\$?\s*(\(?[\d,]{3,}\)?)\s+\$?\s*(\(?[\d,]{3,}\)?)\s+\$?\s*(\(?[\d,]{3,}\)?)(?![\d,])/g)].map(m => [v(m[1]), v(m[2]), v(m[3])]);
  for (let i = 2; i < tr.length; i++) {
    const sum = [0, 1, 2].map(j => tr.slice(0, i).reduce((a, r) => a + r[j], 0));
    if (sum.every((x, j) => Math.abs(x - tr[i][j]) <= 3e6)) { const [cost, gains, fv] = tr[i]; return Math.abs(cost + gains - fv) <= 2e6 ? {end, cost, gains, fv} : null; }
  }
  return null;
}

// Float as the filing states it ("Float was approximately $176 billion at December 31, 2025, $171 billion at …"),
// newest first, in dollars.
export function floatFromText(t) {
  const s = String(t || '').replace(/\s+/g, ' '), out = new Map();
  for (const m of s.matchAll(/Float was approximately ((?:,? (?:and )?\$[\d.]+ billion at [A-Z][a-z]+ \d{1,2}, \d{4})+|\$[\d.]+ billion at [A-Z][a-z]+ \d{1,2}, \d{4}(?:(?:,| and|, and) \$[\d.]+ billion at [A-Z][a-z]+ \d{1,2}, \d{4})*)/g))
    for (const x of m[1].matchAll(/\$([\d.]+) billion at ([A-Z][a-z]+ \d{1,2}, \d{4})/g)) { const d = iso(x[2]); if (d && !out.has(d)) out.set(d, +x[1] * 1e9); }
  for (const m of s.matchAll(/float has increased from approximately \$([\d.]+) billion at the end of (\d{4}) to approximately \$([\d.]+) billion at the end of (\d{4})/gi)) {
    for (const [v, y] of [[m[1], m[2]], [m[3], m[4]]]) { const d = `${y}-12-31`; if (!out.has(d)) out.set(d, +v * 1e9); }
  }
  return [...out].map(([end, v]) => ({end, v})).sort((a, b) => b.end.localeCompare(a.end));
}
