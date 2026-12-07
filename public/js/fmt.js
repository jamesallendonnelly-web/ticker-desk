// Number and date formats for the whole site (CLAUDE.md, Conventions): unit suffixes, strategic rounding, the minus sign,
// and one unit per company for statements and calculations shown in parts.
const num = v => typeof v === 'number' && isFinite(v);
export const MINUS = '−';
export const signed = (s, v) => v < 0 ? MINUS + s : s;
export const f0 = new Intl.NumberFormat('en-US', {maximumFractionDigits: 0});
export const f1 = new Intl.NumberFormat('en-US', {minimumFractionDigits: 1, maximumFractionDigits: 1});
export const f2 = new Intl.NumberFormat('en-US', {minimumFractionDigits: 2, maximumFractionDigits: 2});
// Big numbers always carry a unit suffix: K thousands, M millions, B billions, T trillions.
// Rounding: no decimals by default ($36B, $850M, 23%, 18x); one decimal only where it carries
// information: below 10 of a unit ($1.4B, 3.2%, 7.5x), and in the statement tables, where margins,
// growth and amounts under 100 of a unit keep one decimal so small moves show. Per-share: 2 decimals.
const UNITS = [[1e12, 'T'], [1e9, 'B'], [1e6, 'M'], [1e3, 'K']];
const unitOf = a => UNITS.find(([d]) => a >= d * 0.9995) || [1, ''];
const unitFmt = (a, lim) => { const [d, u] = unitOf(a), x = a / d; return (u && x < lim ? f1.format(x) : f0.format(x)) + u; };
export const big = a => unitFmt(a, 100);    // statement tables
export const short = a => unitFmt(a, 10);   // tiles, prose, everything else
// One unit for every amount in a company's statements and in any calculation shown in parts (the cap structure
// build, the debt tables): all millions or all billions, never mixed. It can differ by company: billions once
// revenue reaches $10B, millions below that. Share counts are always in millions.
let CU = null;
export function setCoUnit(m) {
  const peak = ks => { let hi = 0; for (const k of ks) for (const c of Object.values(m?.lines?.[k] || {})) if (num(c?.v)) hi = Math.max(hi, Math.abs(c.v)); return hi; };
  const hi = peak(['revenue', 'bankRevenue']) || peak(['assets']);
  CU = hi ? (hi >= 1e10 ? [1e9, 'B'] : [1e6, 'M']) : null;
}
const cuFmt = a => { const [d, u] = CU, x = a / d; return (x >= 100 || x === 0 ? f0 : u === 'B' && x < 1 ? f2 : f1).format(x) + u; };
export const fmt = {
  m: v => signed(CU ? cuFmt(Math.abs(v)) : big(Math.abs(v)), v),
  // an amount inside a statement or calculation, with its currency, in the company's one unit
  cm: (v, cur = 'USD') => (v < 0 ? MINUS : '') + (cur === 'USD' ? '$' : cur + ' ') + (CU ? cuFmt(Math.abs(v)) : short(Math.abs(v))),
  shm: v => { const x = Math.abs(v) / 1e6; return (x >= 100 ? f0 : f1).format(x) + 'M'; },
  pct: v => signed((Math.abs(v) < 0.1 ? f1 : f0).format(Math.abs(v) * 100) + '%', v),
  pct1: v => signed(f1.format(Math.abs(v) * 100) + '%', v),
  ps: v => signed(f2.format(Math.abs(v)), v),
  sh: v => short(Math.abs(v)),
  x: v => signed((Math.abs(v) < 9.95 ? f1 : f0).format(Math.abs(v)) + 'x', v),
  money: (v, cur = 'USD') => { const s = cur === 'USD' ? '$' : cur + ' '; const a = Math.abs(v);
    const t = short(a);
    return (v < 0 ? MINUS : '') + s + t; },
  price: (v, cur = 'USD') => (cur === 'USD' ? '$' : cur + ' ') + f2.format(v),
};
export const dateFmt = d => new Date(d + (d.length === 10 ? 'T12:00:00Z' : '')).toLocaleDateString('en-US', {month: 'short', day: 'numeric', year: 'numeric'});
