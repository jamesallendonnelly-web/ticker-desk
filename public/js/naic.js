// NAIC market share reports (pdftotext -layout output) → {year, lines: [{line, total: {...}, rows: [...]}]},
// and matching a listed insurer to its NAIC group by name.
const num = v => typeof v === 'number' && isFinite(v);
const n = s => +String(s).replace(/,/g, '');

export function parseNaic(text, kind) {
  const pages = String(text || '').split('\f');
  const lines = []; let year = null;
  for (const pg of pages) {
    const ls = pg.split('\n');
    const yi = ls.findIndex(l => /\b(20\d\d)\s+TOP\s+\d+\s+GROUPS/i.test(l)); if (yi < 0) continue;
    year = year || +ls[yi].match(/(20\d\d)/)[1];
    let name = null;
    for (let i = yi + 1; i < Math.min(ls.length, yi + 4); i++) { const t = ls[i].trim(); if (t && !/States, U\.S\. Territories/i.test(t)) { name = t.replace(/^[\d.,\s]+-/, '').trim(); break; } }
    const rows = []; let total = null;
    for (const l of ls) {
      const m = l.match(/^\s*(\d{1,2})\s+(\d{1,6})\s+(.+?)\s+([\d,]{5,})\s+([\d,.\s]+?)\s*$/);
      const tm = l.match(/\*\*INDUSTRY TOTAL\*\*\s+([\d,]{5,})\s+([\d,.\s]+?)\s*$/);
      const rest = s => s.trim().split(/\s+/).map(n);
      if (m) {
        const r = rest(m[5]);
        rows.push(kind === 'pc' ? {rank: +m[1], code: +m[2], group: m[3].trim(), dpw: n(m[4]), dpe: r[0], lossRatio: r[1] / 100, lossDccRatio: r[2] / 100, share: r[3] / 100}
          : {rank: +m[1], code: +m[2], group: m[3].trim(), premiums: n(m[4]), share: r[0] / 100});
      } else if (tm) {
        const r = rest(tm[2]);
        total = kind === 'pc' ? {dpw: n(tm[1]), dpe: r[0], lossRatio: r[1] / 100, lossDccRatio: r[2] / 100} : {premiums: n(tm[1])};
      }
    }
    if (name && rows.length) lines.push({line: name, total, rows});
  }
  return {year, lines};
}

const EXPAND = {INTL: 'INTERNATIONAL', INS: 'INSURANCE', FIN: 'FINANCIAL', MUT: 'MUTUAL', NATL: 'NATIONAL', CAS: 'CASUALTY', AMER: 'AMERICA', SERV: 'SERVICES', SVCS: 'SERVICES', SVC: 'SERVICES', FINL: 'FINANCIAL', BANCORPORATION: 'BANCORP', ASSN: 'ASSOCIATION', HLDG: 'HOLDINGS'};
const DROP = new Set(['INC', 'CORP', 'CORPORATION', 'CO', 'COMPANY', 'GROUP', 'GRP', 'THE', 'HOLDINGS', 'HOLDING', 'LTD', 'LIMITED', 'PLC', 'SA', 'AG', 'NV', 'DE', 'OF', 'AND', 'N', 'V']);
const COMMON = new Set(['AMERICAN', 'NATIONAL', 'FIRST', 'UNITED', 'GENERAL', 'GLOBAL', 'FINANCIAL', 'INSURANCE', 'MUTUAL', 'LIFE', 'SECURITY', 'STATE']);
export const tokens = s => String(s || '').toUpperCase().replace(/\s*[\/\\][A-Z]{2}[\/\\]?\s*$/, '').replace(/&/g, ' ').replace(/[^A-Z0-9 ]+/g, ' ').replace(/\b([A-Z])\s+(?=[A-Z]\b)/g, '$1').split(/\s+/).filter(Boolean).map(t => EXPAND[t] || t).filter(t => !DROP.has(t));

// The group rows for a company in every line where it is in the top 25.
export function naicFor(data, companyName) {
  if (!data) return null;
  const want = tokens(companyName); if (!want.length) return null;
  const matches = g => { const have = new Set(tokens(g)); const hit = want.filter(t => have.has(t)).length;
    return hit === want.length || (have.has(want[0]) && !COMMON.has(want[0])) || (want.length === 1 && have.has(want[0])); };
  const out = [];
  for (const kind of ['pc', 'life']) for (const ln of data[kind]?.lines || []) {
    const r = ln.rows.find(x => matches(x.group)); if (r) out.push({kind, line: ln.line, year: data[kind].year, total: ln.total, ...r});
  }
  return out.length ? out : [];
}
