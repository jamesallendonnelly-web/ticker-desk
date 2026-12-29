// The Coverage scoreboard (a sheet in the Stock Research folder: one row per covered name with its three scenario
// values, odds, weighted value, buy level and call) read into research/calls.json for the Calls page. Research values
// only: no holdings, positions or amounts of James's own. The weighted value is worked out here from the odds and the
// three values and compared with the sheet's, so a typo in the sheet shows on the page instead of passing silently.
const n = v => { const x = parseFloat(String(v ?? '').replace(/[$,%\s]/g, '').replace(/^\\-/, '-')); return Number.isFinite(x) ? x : null; };   // (a \- left by a markdown export)
const txt = (s, k) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, k);
const sym = s => txt(s, 12).toUpperCase().replace(/\s+/g, '.');   // "BRK B" -> BRK.B

// RFC 4180 CSV (the Drive export), quoted fields with commas and doubled quotes
export function parseCsv(t) {
  const rows = []; let row = [], f = '', q = false;
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (q) { if (c === '"') { if (t[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += c; continue; }
    if (c === '"') q = true; else if (c === ',') { row.push(f); f = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && t[i + 1] === '\n') i++; row.push(f); rows.push(row); row = []; f = ''; }
    else f += c;
  }
  if (f !== '' || row.length) { row.push(f); rows.push(row); }
  return rows;
}

const COLS = {t: /^ticker$/i, price: /^price$/i, down: /^down/i, base: /^base/i, up: /^up/i, odds: /^odds/i, weighted: /^weighted/i,
  buy: /^buy level/i, vsBuy: /^price vs buy/i, ret12: /12\s*m/i, ret3y: /3\s*y/i, call: /^call/i, src: /^source/i, note: /^note/i};

export function parseScoreboard(rows, meta = {}) {
  const h = rows.findIndex(r => r.some(c => /^ticker$/i.test(String(c).trim())));
  if (h < 0) return null;
  const idx = Object.fromEntries(Object.entries(COLS).map(([k, re]) => [k, rows[h].findIndex(c => re.test(String(c).trim()))]));
  const get = (r, k) => idx[k] >= 0 ? r[idx[k]] : null;
  const out = [], pending = []; let foot = '';
  for (let i = h + 1; i < rows.length; i++) {
    const r = rows[i], first = txt(r[0], 400);
    if (!first) continue;
    if (/^not yet on/i.test(first)) { const next = txt(rows[i + 1]?.[0], 400); if (next) pending.push(...next.split(/[,\s]+/).filter(x => /^[A-Z][A-Z0-9.\-]{0,9}$/.test(x))); i++; continue; }
    if (/^prices?:/i.test(first)) { foot = txt(first, 400); continue; }
    const t = sym(first); if (!/^[A-Z][A-Z0-9.\-]{0,9}$/.test(t)) continue;
    const odds = String(get(r, 'odds') || '').split('/').map(n);
    const vals = [n(get(r, 'down')), n(get(r, 'base')), n(get(r, 'up'))];
    const ok = odds.length === 3 && odds.every(x => x != null) && vals.every(x => x != null) && Math.abs(odds.reduce((a, b) => a + b, 0) - 100) < 0.5;
    const calc = ok ? Math.round(vals.reduce((s, v, j) => s + v * odds[j] / 100, 0) * 100) / 100 : null;
    const w = n(get(r, 'weighted'));
    out.push({t, price: n(get(r, 'price')), down: vals[0], base: vals[1], up: vals[2], odds: ok ? odds.map(x => x / 100) : null,
      weighted: w, weightedCalc: calc, mismatch: calc != null && w != null && Math.abs(calc - w) > Math.max(0.01 * Math.abs(w), 0.02),
      buy: n(get(r, 'buy')), ret12: n(get(r, 'ret12')) == null ? null : n(get(r, 'ret12')) / 100, ret3y: n(get(r, 'ret3y')) == null ? null : n(get(r, 'ret3y')) / 100,
      call: txt(get(r, 'call'), 60), src: txt(get(r, 'src'), 80), note: txt(get(r, 'note'), 300)});
  }
  if (!out.length) return null;
  const asOf = (foot.match(/(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]* \d{1,2}, \d{4}/) || [])[0] || null;
  return {title: txt(meta.title, 120) || null, link: meta.link || null, modified: meta.modified || null, pricesAsOf: asOf, basis: foot || null, rows: out, pending};
}

// Seed or refresh from a CSV file: node scripts/scoreboard.mjs <csv> "<title>" "<link>" "<modified>"
import {readFileSync, writeFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const [csv, title, link, modified] = process.argv.slice(2);
  const res = parseScoreboard(parseCsv(readFileSync(csv, 'utf8')), {title, link, modified});
  if (!res) { console.error('no scoreboard table found'); process.exit(1); }
  writeFileSync(new URL('../research/calls.json', import.meta.url), JSON.stringify(res, null, 1) + '\n');
  console.log(`${res.rows.length} names, ${res.pending.length} not yet on the framework, ${res.rows.filter(r => r.mismatch).length} weighted values that don't add up`);
}
