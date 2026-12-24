// What the reported periods cover when a merger changes the company (Chuck's model review, Dec 23 2026). Each
// company's periods get a basis label, and the pro forma combined figures the filings give sit beside the reported
// ones, never spliced into them. Figures are read from the company's own filings and linked; nothing here changes a
// figure in the statements. Reported totals beside them are worked out here from the statement lines.
import {esc, num} from './ui.js';
import {fmt, f0} from './fmt.js';

const SEC = 'https://www.sec.gov/Archives/edgar/data/';
export const BASES = {
  RYN: {
    deal: 'PotlatchDeltic merger, closed Jan 30, 2026, with Rayonier the accounting acquirer',
    src: SEC + '52827/000005282726000106/ryn-20260930.htm', srcName: 'Q3 2026 10-Q, Note 2',
    bases: [{to: '2025-12-31', label: 'Legacy Rayonier (reported)', span: 'to 4Q25'}, {from: '2026-01-01', label: 'Combined (reported)', span: 'from 1Q26'}],
    partial: {'Q1-2026': 'two months of PotlatchDeltic (from Jan 31)'},
    // Pro forma combined sales (ASC 805, unaudited): as if the merger had closed on Jan 1, 2024
    proForma: [
      {label: 'FY2024', v: 2050e6, keys: ['FY2024'], src: 'the 8-K/A unaudited pro forma exhibit (99.3)'},
      {label: '9M 2025', v: 1224e6, keys: ['Q1-2025', 'Q2-2025', 'Q3-2025']},
      {label: '9M 2026', v: 1312e6, keys: ['Q1-2026', 'Q2-2026', 'Q3-2026']},
    ],
    proFormaShares: [{label: 'FY2024', v: 302.0e6}, {label: '9M 2025', v: 307.4e6}],
    shares: [
      {period: '2026', what: 'issued for PotlatchDeltic (M&A, 1.8185 per PotlatchDeltic share)', n: 140872342},
      {period: '2025', what: 'stock part of the two special dividends, not stock pay or buybacks', n: 15.07e6},
    ],
    memo: 'Finance leases ($12.8M at Sep 30, 2026) belong in debt but are tagged only in the Q1 2026 10-Q; the interest rate swaps are an asset of $156.0M.',
  },
};

// The basis label for a period of this company, and any partial-period flag
export function basisOf(sym, per) {
  const b = BASES[String(sym || '').toUpperCase()]; if (!b || !per?.end) return null;
  const x = b.bases.find(z => (!z.from || per.end >= z.from) && (!z.to || per.end <= z.to));
  return x ? {label: x.label, partial: b.partial?.[per.key] || null} : null;
}

export function basisSection({co, m}) {
  const b = BASES[String(co?.sym || co?.entry?.t || '').toUpperCase()]; if (!b || !m) return '';
  const L = (n, k) => { const v = m.lines[n]?.[k]?.v; return num(v) && !m.lines[n][k].e ? v : null; };
  const rep = keys => { const vs = keys.map(k => L('revenue', k)); return vs.every(num) ? vs.reduce((a, c) => a + c, 0) : null; };
  const rows = b.proForma.map(p => ({...p, r: rep(p.keys)}));
  const cur = co.stm?.currency || 'USD', money = v => num(v) ? (cur === 'USD' ? '$' : cur + ' ') + f0.format(v / 1e6) + 'M' : '—';   // one unit: millions
  const shM = v => (v / 1e6).toFixed(2) + 'M';
  const head = rows.map(r => `<th scope="col">${esc(r.label)}</th>`).join('');
  const tr = (label, f) => `<tr><th scope="row" class="lft">${label}</th>${rows.map(r => `<td>${f(r)}</td>`).join('')}</tr>`;
  const sh = b.proFormaShares || [];
  const parts = b.bases.map(x => `<b>${esc(x.label)}</b> ${esc(x.span)}`).join('; ');
  const partial = Object.entries(b.partial || {}).map(([k, w]) => `${esc((m.quarters || []).find(q => q.key === k)?.label || k)} has ${esc(w)}`).join('; ');
  return `<section id="basis"><h2>Merger basis</h2>
    <p class="lead">${esc(b.deal)}. Periods: ${parts}.${partial ? ' ' + partial[0].toUpperCase() + partial.slice(1) + '.' : ''} The pro forma figures sit beside the reported ones and are never joined to them.</p>
    <div class="tw"><table class="gtab"><thead><tr><th class="corner lft" scope="col">${esc(cur)}</th>${head}</tr></thead><tbody>
      ${tr('Reported sales', r => money(r.r))}
      ${tr('Pro forma combined sales (ASC 805, unaudited)', r => money(r.v))}
      ${tr('Reported as % of pro forma', r => num(r.r) && r.v ? fmt.pct(r.r / r.v) : '—')}
      ${sh.length ? tr('Pro forma diluted shares', r => { const s = sh.find(x => x.label === r.label); return s ? (s.v / 1e6).toFixed(1) + 'M' : '—'; }) : ''}
    </tbody></table></div>
    <p class="note">Share issuance kept apart from stock pay and buybacks: ${b.shares.map(s => `${esc(s.period)}, ${shM(s.n)} ${esc(s.what)}`).join('; ')}. Per-share growth across the merger needs the pro forma share count, not the reported weighted average.</p>
    ${b.memo ? `<p class="note">${esc(b.memo)}</p>` : ''}
    <p class="formula">Pro forma sales and shares from the company's <a href="${esc(b.src)}" target="_blank" rel="noopener">${esc(b.srcName)}</a>${b.proForma.some(p => p.src) ? ' and ' + esc(b.proForma.find(p => p.src).src) : ''}; reported sales add up the statement quarters here.</p></section>`;
}
