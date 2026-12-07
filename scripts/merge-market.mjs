// Builds public/market.json (market size, growth and share per company) from research/market-parts/*.json.
// Every figure is either tied to a public source that was read, or labelled as Claude's own estimate.
// A figure with no source for it is treated as Claude's, whatever the part file says.
// Usage: node scripts/merge-market.mjs
import {readFileSync, writeFileSync, readdirSync, existsSync} from 'node:fs';

const FIELDS = ['size', 'growth', 'share'];
const txt = (s, n = 400) => typeof s === 'string' ? s.replace(/\s+/g, ' ').trim().slice(0, n) : null;
const num = (x, lo, hi) => Number.isFinite(x) && x >= lo && x <= hi ? x : null;
const yr = x => Number.isInteger(x) && x >= 1990 && x <= 2040 ? x : null;

export function cleanUrl(u) {
  if (typeof u !== 'string') return null;
  try {
    const x = new URL(u.trim());
    if (x.protocol !== 'https:' || x.username || x.password || x.port) return null;
    if (/^[\d.]+$/.test(x.hostname) || x.hostname.includes(':') || !x.hostname.includes('.')) return null;
    return x.href;
  } catch { return null; }
}

export function cleanMarket(m) {
  if (!m || typeof m !== 'object') return null;
  const name = txt(m.name, 120);
  if (!name) return null;
  const sources = (Array.isArray(m.sources) ? m.sources : []).map(s => {
    const url = cleanUrl(s?.url);
    if (!url) return null;
    const what = FIELDS.includes(s.what) ? s.what : 'context';
    return {what, publisher: txt(s.publisher, 80), title: txt(s.title, 200), url, date: txt(s.date, 20)};
  }).filter(Boolean).slice(0, 8);
  const out = {
    name, geo: txt(m.geo, 40),
    size: num(m.size, 1, 1e15), currency: /^[A-Z]{3}$/.test(m.currency) ? m.currency : 'USD',
    sizeUnits: m.sizeUnits && Number.isFinite(m.sizeUnits.n) && txt(m.sizeUnits.what, 40) ? {n: m.sizeUnits.n, what: txt(m.sizeUnits.what, 40)} : null,
    sizeYear: yr(m.sizeYear),
    growth: num(m.growth, -1, 5), growthPeriod: txt(m.growthPeriod, 40),
    share: num(m.share, 0, 1), shareYear: yr(m.shareYear), shareBasis: txt(m.shareBasis, 200),
    note: txt(m.note, 600), sources,
    // yearly figures from a source (or marked claude), the unit volumes counted, a Fed series the market moves with, and the company line its share moves with
    history: (Array.isArray(m.history) ? m.history : []).map(h => ({year: yr(h?.year), size: num(h?.size, 1, 1e15), units: num(h?.units, 1, 1e13), coUnits: num(h?.coUnits, 0, 1e13), share: num(h?.share, 0, 1), claude: h?.claude === true}))
      .filter(h => h.year && (h.size != null || h.share != null || h.units != null)).slice(0, 12),
    unitWhat: txt(m.unitWhat, 30), historyNote: txt(m.historyNote, 500),
    verified: /^\d{4}-\d{2}-\d{2}$/.test(m.verified || '') ? m.verified : null,
    series: /^[A-Z0-9]{3,20}$/.test(m.series || '') ? m.series : null, driver: ['deposits', 'loans', 'assets', 'revenue', 'none'].includes(m.driver) ? m.driver : null,
  };
  if (out.size == null && out.sizeUnits == null && out.growth == null && out.share == null) return null;
  const said = new Set(Array.isArray(m.claude) ? m.claude.filter(f => FIELDS.includes(f)) : []);
  // A figure counts as sourced only if a source backs that figure and the part didn't call it Claude's.
  out.claude = FIELDS.filter(f => (f === 'size' ? out.size ?? out.sizeUnits : out[f]) != null && (said.has(f) || !sources.some(s => s.what === f)));
  return out;
}

export function mergeMarket(parts) {
  const out = {};
  for (const part of parts) for (const [t, v] of Object.entries(part || {})) {
    if (!/^[A-Z][A-Z0-9.\-]{0,9}$/.test(t)) continue;
    const ms = (Array.isArray(v?.markets) ? v.markets : []).map(cleanMarket).filter(Boolean).slice(0, 3);
    if (ms.length) out[t] = {markets: ms};
  }
  return out;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const dir = 'research/market-parts';
  const parts = existsSync(dir) ? readdirSync(dir).filter(f => f.endsWith('.json')).sort().map(f => {
    try { return JSON.parse(readFileSync(`${dir}/${f}`, 'utf8')); } catch (e) { console.error(`skip ${f}: ${e.message}`); return null; }
  }) : [];
  const data = mergeMarket(parts);
  data._meta = {builtAt: new Date().toISOString(), note: 'Public sources, with Claude estimates labelled.'};
  writeFileSync('public/market.json', JSON.stringify(data));
  const n = Object.keys(data).length - 1, ms = Object.values(data).flatMap(x => x.markets || []);
  console.log(`${n} companies, ${ms.length} markets, ${ms.reduce((a, m) => a + m.claude.length, 0)} Claude figures`);
}
