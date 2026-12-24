// Merges the per-group research files in research/parts/*.json into research/research.json.
// Each part is {TICKER: {...}} as read from the Stock Research Drive folder. Only known fields are
// kept, numbers must be finite, links must be Google Docs/Drive links, and text is length-capped,
// so nothing unexpected (or anything a document tried to slip in) reaches the site.
// Usage: node scripts/merge-research.mjs [--keep]   (--keep: keep tickers missing from the parts)
import {readFileSync, writeFileSync, readdirSync, existsSync} from 'node:fs';
import {join, dirname} from 'node:path';
import {fileURLToPath} from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', 'research');
const DRIVE = /^https:\/\/(docs|drive)\.google\.com\/[^\s"'<>]*$/;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const txt = (s, n) => typeof s === 'string' && s.trim() ? s.replace(/\s+/g, ' ').trim().slice(0, n) : undefined;
const fin = x => typeof x === 'number' && Number.isFinite(x) ? x : undefined;
const day = d => typeof d === 'string' && DAY.test(d) ? d : undefined;
const clean = o => { for (const k of Object.keys(o)) if (o[k] === undefined || (o[k] && typeof o[k] === 'object' && !Object.keys(o[k]).length)) delete o[k]; return o; };

// Which currency your NTM numbers are in: said in the basis text (C$, yen, £, €), else the value's, else USD.
export function ntmCurrency(basis, valueCur) {
  const b = String(basis || '');
  if (/\bC\$|\bCAD\b|Canadian/.test(b)) return 'CAD';
  if (/¥|\byen\b|\bJPY\b/i.test(b)) return 'JPY';
  if (/£|\bGBP\b|sterling/i.test(b)) return 'GBP';
  if (/€|\bEUR\b|euro/i.test(b)) return 'EUR';
  if (/\bSEK\b|kronor/i.test(b)) return 'SEK';
  if (/\bUSD\b|US\$/.test(b)) return 'USD';
  return /^[A-Z]{3}$/.test(valueCur || '') ? valueCur : 'USD';
}

const list = (a, n, len) => Array.isArray(a) ? a.map(x => txt(x, len)).filter(Boolean).slice(0, n) : undefined;
const UNITS = new Set(['n', '$', '$M', '$B', '%', 'x', 'bp']);
// A small table of the KPIs you track, periods left to right (oldest first, newest last).
export function cleanKpis(k) {
  if (!k || typeof k !== 'object' || !Array.isArray(k.periods) || !Array.isArray(k.rows)) return undefined;
  const periods = k.periods.map(p => txt(String(p ?? ''), 12)).filter(Boolean).slice(-12);
  if (periods.length < 2 || periods.length !== Math.min(k.periods.length, 12)) return undefined;
  const cut = k.periods.length - periods.length;
  const rows = k.rows.filter(r => r && txt(r.label, 48) && Array.isArray(r.values) && r.values.length === k.periods.length).slice(0, 16)
    .map(r => ({label: txt(r.label, 48), unit: UNITS.has(r.unit) ? r.unit : 'n', values: r.values.slice(cut).map(v => fin(v) ?? null)}))
    .filter(r => r.values.some(v => v !== null));
  // A margin is worked out here, in code, from the profit and sales rows beside it, never taken as a model typed it
  const find = re => rows.find(r => r.unit !== '%' && re.test(r.label.trim()));
  const sales = find(/^(net\s+)?(sales|revenues?)$/i);
  const BASE = {gross: /^gross\s+profit$/i, operating: /^operating\s+(profit|income)$/i, ebitda: /^(adjusted\s+)?ebitda$/i, ebit: /^ebit$/i, net: /^net\s+(income|profit)\b/i};
  if (sales) for (const r of rows) {
    const mm = r.unit === '%' && r.label.trim().match(/^(gross|operating|ebitda|ebit|net)\s+(?:profit\s+)?margin$/i), p = mm && find(BASE[mm[1].toLowerCase()]);
    if (!p) continue;
    r.values = r.values.map((v, i) => typeof p.values[i] === 'number' && typeof sales.values[i] === 'number' && sales.values[i] !== 0 ? Math.round(p.values[i] / sales.values[i] * 1e4) / 1e4 : v);
    r.calc = true;
  }
  return rows.length ? clean({source: txt(k.source, 140), currency: /^[A-Z]{3}$/.test(k.currency || '') ? k.currency : undefined, periods, rows}) : undefined;
}

// Segment figures for companies with no SEC segment data (HAYPP.ST, NTDOY), from the person's documents, with the
// page they cite. Periods left to right; the company's own segments and profit measure, nothing computed.
export function cleanSegments(k) {
  if (!k || typeof k !== 'object' || !Array.isArray(k.periods) || !Array.isArray(k.rows)) return undefined;
  const n = k.periods.length; if (n < 1 || n > 12) return undefined;
  const periods = k.periods.map(p => txt(String(p ?? ''), 12));
  if (periods.some(p => !p)) return undefined;
  const rows = k.rows.filter(r => r && txt(r.segment, 60) && Array.isArray(r.values) && r.values.length === n).slice(0, 24)
    .map(r => ({segment: txt(r.segment, 60), measure: txt(r.measure, 40) || 'revenue', values: r.values.map(v => fin(v) ?? null)}))
    .filter(r => r.values.some(v => v !== null));
  return rows.length ? clean({source: txt(k.source, 160), page: txt(k.page, 60), currency: /^[A-Z]{3}$/.test(k.currency || '') ? k.currency : undefined,
    basis: txt(k.basis, 240), profitLabel: txt(k.profitLabel, 60), periods, rows}) : undefined;
}

export function cleanEntry(e) {
  if (!e || typeof e !== 'object') return null;
  const v = e.value && typeof e.value === 'object' ? clean({base: fin(e.value.base), bull: fin(e.value.bull), bear: fin(e.value.bear),
    currency: /^[A-Z]{3}$/.test(e.value.currency || '') ? e.value.currency : 'USD', unit: txt(e.value.unit, 30), doc: txt(e.value.doc, 140), date: day(e.value.date)}) : undefined;
  const ntm = e.ntm && typeof e.ntm === 'object' ? clean(Object.fromEntries(['revenue', 'ebit', 'ebitda', 'eps', 'fcf'].map(k => [k, fin(e.ntm[k])]))) : undefined;
  const events = e.events && typeof e.events === 'object' ? clean(Object.fromEntries(Object.entries(e.events).filter(([d]) => DAY.test(d)).slice(0, 6).map(([d, t]) => [d, txt(t, 240)]))) : undefined;
  const docs = Array.isArray(e.docs) ? e.docs.filter(d => d && DRIVE.test(d.url || '')).slice(0, 8).map(d => clean({title: txt(d.title, 140) || 'Document', url: d.url, date: day(d.date)})) : undefined;
  let out = clean({name: txt(e.name, 120), folder: DRIVE.test(e.folder || '') ? e.folder : undefined, asOf: day(e.asOf), summary: txt(e.summary, 900),
    value: v && (v.base ?? v.bull ?? v.bear) !== undefined ? v : undefined, ntm: ntm && Object.keys(ntm).length ? ntm : undefined,
    ntmBasis: ntm && Object.keys(ntm).length ? txt(e.ntmBasis, 160) : undefined,
    ntmCurrency: ntm && Object.keys(ntm).length ? ntmCurrency(e.ntmBasis, e.value?.currency) : undefined, tam: txt(e.tam, 400), guidance: txt(e.guidance, 400), cashConv: txt(e.cashConv, 400), dilution: txt(e.dilution, 400),
    events, docs: docs?.length ? docs : undefined,
    view: txt(e.view, 220), thesis: list(e.thesis, 6, 220), risks: list(e.risks, 6, 220), watch: list(e.watch, 5, 220),
    valuation: Array.isArray(e.valuation) ? e.valuation.filter(x => x && txt(x.label, 48) && txt(String(x.value ?? ''), 48)).slice(0, 10).map(x => ({label: txt(x.label, 48), value: txt(String(x.value), 48)})) : undefined,
    catalysts: Array.isArray(e.catalysts) ? e.catalysts.filter(c => c && day(c.date) && txt(c.what, 180)).slice(0, 5).map(c => ({date: c.date, what: txt(c.what, 180)})) : undefined,
    kpis: cleanKpis(e.kpis), kpisMonthly: cleanKpis(e.kpisMonthly), segments: cleanSegments(e.segments)});
  for (const k of ['thesis', 'risks', 'watch', 'valuation', 'catalysts']) if (Array.isArray(out[k]) && !out[k].length) delete out[k];
  return Object.keys(out).length ? out : null;
}

// Model specs (research/models/<TICKER>.json, {TICKER: {...}}): what your numbers, guidance and Claude's judgment set
// in the forecast. Only known drivers and metrics, finite numbers, sources Y/G/C and short notes get through.
const MODEL_DRIVERS = new Set(['g', 'gVol', 'gPrice', 'gm', 'em', 'capexPct', 'sbcPct', 'taxRate', 'intRate', 'bbPct', 'dps', 'gLoans', 'gDep', 'nim', 'gFee', 'eff', 'ncoRate', 'aclRatio', 'cet1', 'gNpe', 'lossRatio', 'expRatio', 'invYield', 'pts', 'yld', 'opexRate', 'gainRate', 'lev']);
const MODEL_METRICS = new Set(['revenue', 'opIncome', 'ebitda', 'adjEbitda', 'nii', 'nonIntExpense', 'netIncome', 'netInvIncome', 'premiumsEarned', 'eps']);
const SRCS = new Set(['Y', 'G', 'C']);
const year = y => Number.isInteger(+y) && +y >= 2000 && +y <= 2100 ? +y : undefined;
export function cleanModel(m) {
  if (!m || typeof m !== 'object') return undefined;
  const cell = c => c && fin(c.v) !== undefined && SRCS.has(c.s) ? clean({v: c.v, s: c.s, note: txt(c.note, 220)}) : undefined;
  const drivers = {};
  for (const [k, byFy] of Object.entries(m.drivers || {})) { if (!MODEL_DRIVERS.has(k) || !byFy || typeof byFy !== 'object') continue;
    const o = {}; for (const [fy, c] of Object.entries(byFy)) { const y = year(fy), v = cell(c); if (y && v) o[y] = v; }
    if (Object.keys(o).length) drivers[k] = o; }
  const targets = Array.isArray(m.targets) ? m.targets.filter(t => t && MODEL_METRICS.has(t.metric) && year(t.fy) && cell(t)).slice(0, 20)
    .map(t => ({metric: t.metric, fy: year(t.fy), ...cell(t)})) : [];
  const out = clean({asOf: day(m.asOf), drivers, targets: targets.length ? targets : undefined,
    build: txt(m.build?.kpi, 48) ? {kpi: txt(m.build.kpi, 48), label: txt(m.build.label, 48)} : undefined,
    adjKpi: txt(m.adjKpi, 48),
    adjEbitdaAdds: Array.isArray(m.adjEbitdaAdds) ? m.adjEbitdaAdds.filter(a => ['da', 'sbc'].includes(a)) : undefined,
    policy: m.policy && typeof m.policy === 'object' ? clean({minCash: fin(m.policy.minCash), refinance: typeof m.policy.refinance === 'boolean' ? m.policy.refinance : undefined}) : undefined,
    // one-off operating cost lines by label: plain words with .* and | only, so a pattern stays simple
    oneOffs: Array.isArray(m.oneOffs) ? m.oneOffs.filter(x => typeof x === 'string' && /^[a-z ,.*|-]{3,60}$/i.test(x)).slice(0, 4) : undefined,
    oneOffLabel: txt(m.oneOffLabel, 80),
    notes: list(m.notes, 6, 240)});
  if (Array.isArray(out.oneOffs) && !out.oneOffs.length) delete out.oneOffs;
  if (out.build) clean(out.build);
  if (Array.isArray(out.notes) && !out.notes.length) delete out.notes;
  return Object.keys(out).length ? out : undefined;
}

// Group files (a.json, b.json…) first, then one-company files (CVNA.json) so a company's own,
// newer file always wins over the group file it first came from.
const oneCo = f => /^[A-Z][A-Z0-9.\-]{0,9}\.json$/.test(f);
export const partOrder = (a, b) => (oneCo(a) - oneCo(b)) || a.localeCompare(b);

export function merge(parts, prev = {}, keep = false, models = {}) {
  const res = keep ? Object.fromEntries(Object.entries(prev).filter(([k]) => k !== '_meta')) : {};
  // kept entries get today's KPI rules too (margins worked out in code)
  for (const e of Object.values(res)) for (const f of ['kpis', 'kpisMonthly']) if (e?.[f]) { const k = cleanKpis(e[f]); if (k) e[f] = k; else delete e[f]; }
  for (const p of parts) for (const [t, e] of Object.entries(p || {})) {
    const sym = String(t).toUpperCase().trim();
    if (!/^[A-Z][A-Z0-9.\-]{0,9}$/.test(sym)) continue;
    const c = cleanEntry(e);
    if (c) res[sym] = c;
  }
  // Model specs attach to the company's entry (and replace any it had)
  for (const e of Object.values(res)) delete e.model;
  for (const [t, m] of Object.entries(models || {})) { const sym = String(t).toUpperCase().trim(), c = cleanModel(m); if (res[sym] && c) res[sym].model = c; }
  return {_meta: {syncedAt: new Date().toISOString(), tickers: Object.keys(res).length}, ...res};
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const dir = join(root, 'parts');
  const parts = existsSync(dir) ? readdirSync(dir).filter(f => f.endsWith('.json')).sort(partOrder).map(f => {
    try { return JSON.parse(readFileSync(join(dir, f), 'utf8')); } catch (e) { console.error('skipped', f, e.message); return {}; }
  }) : [];
  const file = join(root, 'research.json');
  const prev = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {};
  const mdir = join(root, 'models');
  const models = existsSync(mdir) ? Object.assign({}, ...readdirSync(mdir).filter(f => f.endsWith('.json')).sort().map(f => {
    try { return JSON.parse(readFileSync(join(mdir, f), 'utf8')); } catch (e) { console.error('skipped model', f, e.message); return {}; }
  })) : {};
  const out = merge(parts, prev, process.argv.includes('--keep'), models);
  writeFileSync(file, JSON.stringify(out, null, 1) + '\n');
  console.log(`research.json: ${out._meta.tickers} companies`, Object.keys(out).filter(k => k !== '_meta').join(' '));
}
