// Bank EPS bridge: last four reported quarters (LTM) to the model's next four (NTM), in dollars a share.
// GAAP LTM -> the company's own adjustments -> adjusted LTM -> drivers -> adjusted NTM -> back to GAAP NTM.
// Every step is net income divided by average diluted shares, so the bars add up exactly; LTM driver steps are
// taken at LTM shares and the LTM adjusted tax rate, and the share-count bar carries the change in shares.
// adj: the company's non-GAAP reconciliation by quarter (public/data/adjusted.json), in millions.
const num = v => typeof v === 'number' && isFinite(v);
const M = 1e6;

export function epsBridge(m, adj) {
  if (!m?.estQuarters?.length || !adj?.quarters?.length) return null;
  const act = m.quarters.filter(q => !q.est);
  const qa = act.slice(-4), qe = m.estQuarters.slice(0, 4);
  if (qa.length < 4 || qe.length < 4) return null;
  const v = (n, q) => m.lines[n]?.[q.key]?.v;
  const sum = (n, qs) => { const xs = qs.map(q => v(n, q)); return xs.every(num) ? xs.reduce((a, b) => a + b, 0) : null; };
  const avg = (n, qs) => { const s = sum(n, qs); return num(s) ? s / qs.length : null; };
  // The company's adjustments for the same four quarters (by period end)
  const A = qa.map(q => adj.quarters.find(x => Math.abs(Date.parse(x.end) - Date.parse(q.end)) < 20 * 864e5));
  if (A.some(x => !x)) return null;
  const aSum = f => A.reduce((s, x) => s + (f(x) || 0), 0) * M;
  const L = {nii: sum('nii', qa), fee: sum('nonIntIncome', qa), opex: sum('nonIntExpense', qa), prov: sum('provision', qa), pre: sum('pretax', qa),
    tax: sum('tax', qa), pref: sum('nciPref', qa) || 0, ni: sum('netIncome', qa), sh: avg('sharesDiluted', qa), nco: aSum(x => x.nco)};
  const N = {nii: sum('nii', qe), fee: sum('nonIntIncome', qe), opex: sum('nonIntExpense', qe), prov: sum('provision', qe), pre: sum('pretax', qe),
    tax: sum('tax', qe), pref: sum('nciPref', qe) || 0, ni: sum('netIncome', qe), sh: avg('sharesDiluted', qe), nco: sum('nco', qe)};
  for (const o of [L, N]) for (const k of Object.keys(o)) if (!num(o[k])) return null;
  const integ = x => Object.values(x.integration || {}).reduce((a, b) => a + b, 0);
  // LTM one-offs, pre-tax; the company's tax impacts are spread over the continuing items pro rata, and the
  // discontinued-operations gain comes out after its own tax
  const one = {amort: aSum(x => x.amort), integ: aSum(integ), legal: aSum(x => (x.legal || 0) + (x.fdic || 0))};
  const gainPre = aSum(x => x.gain), gainAT = aSum(x => x.gainAT);
  const contPre = one.amort + one.integ + one.legal;
  const contTax = aSum(x => x.taxImpact) - (gainPre - gainAT);   // total impacts less the gain's own tax
  const r1 = contPre ? contTax / contPre : 0.21;
  const ps = (x, sh) => x / sh;
  const steps = [];
  const gaapL = ps(L.ni, L.sh);
  steps.push({id: 'ltm', label: 'LTM EPS (GAAP)', v: gaapL, total: true, src: 'company'});
  steps.push({id: 'amortL', label: 'Acquisition amortization', v: ps(one.amort * (1 - r1), L.sh), src: 'company', base: true});
  steps.push({id: 'integL', label: 'Integration costs', v: ps(one.integ * (1 - r1), L.sh), src: 'company', base: true});
  if (one.legal) steps.push({id: 'legalL', label: 'Legal reserve, FDIC', v: ps(one.legal * (1 - r1), L.sh), src: 'company', base: true});
  // Discontinued operations come out whole (mostly the gain the company adjusts out; the rest is a few million)
  const disc = L.ni - (L.pre - L.tax - L.pref);
  if (Math.abs(disc) / L.sh >= 0.005) steps.push({id: 'gainL', label: gainAT ? 'Home loan sale gain' : 'Discontinued operations', v: ps(-disc, L.sh), src: 'company', base: true, note: gainAT ? adj.gainLabel : null});
  // LTM adjusted = GAAP plus the bars above (the company's own total can differ by a few cents: it also leaves in
  // small discontinued items, and summing its quarters weights each by that quarter's shares)
  const adjL = steps.reduce((a, s) => a + s.v, 0);
  steps.push({id: 'ltmAdj', label: 'LTM EPS (adjusted)', v: adjL, total: true, src: 'company'});
  // NTM one-offs: amortization held at the latest quarter, integration per the data file's stated assumption
  const last = A.at(-1);
  const amortN = (adj.ntm?.amort?.q || [0, 1, 2, 3].map(() => last.amort)).reduce((a, b) => a + b, 0) * M;
  const integN = (adj.ntm?.integration?.q || [0, 1, 2, 3].map(() => integ(last))).reduce((a, b) => a + b, 0) * M;
  // Adjusted P&L both sides (acquisition amortization treated as expense; the company's small revenue piece is inside it)
  const adjOpexL = L.opex - contPre, adjOpexN = N.opex - amortN - integN;
  const adjPreL = L.pre + contPre, adjPreN = N.pre + amortN + integN;
  const tL = (L.tax + contTax) / adjPreL, tN = (N.tax + (amortN + integN) * r1) / adjPreN;
  const k = (1 - tL) / L.sh;
  // NII: balances at the LTM margin, the day count, and the change in margin
  const ea = q => { const i = m.quarters.indexOf(q), p = i > 0 ? m.quarters[i - 1] : null; const b = x => (v('cash', x) || 0) + (v('secTotal', x) ?? ((v('securitiesAfs', x) || 0) + (v('securitiesHtm', x) || 0))) + (v('loans', x) || 0);
    return p ? (b(q) + b(p)) / 2 : null; };
  const days = q => v('periodDays', q) || 91.25;
  const eaL = qa.map(ea), eaN = qe.map(ea);
  let nim = null;
  if (eaL.every(num) && eaN.every(num)) {
    const wL = qa.reduce((s, q, i) => s + eaL[i] * days(q) / 365, 0), wN = qe.reduce((s, q, i) => s + eaN[i] * days(q) / 365, 0);
    const dL = qa.reduce((s, q) => s + days(q), 0), dN = qe.reduce((s, q) => s + days(q), 0);
    const yL = L.nii / wL, avgL = wL * 365 / dL, avgN = wN * 365 / dN;
    const bal = yL * (avgN - avgL) * dL / 365, day = yL * avgN * (dN - dL) / 365, mar = N.nii - yL * avgN * dN / 365;
    // the latest quarter's margin on the same basis, for the check against the model's
    const ql = qa.at(-1), yQ = v('nii', ql) / (eaL.at(-1) * days(ql) / 365);
    // Seasonality: how far the same quarter ran above or below its own four quarters in each of the last three years
    // (the median, so one odd year, an acquisition's, doesn't set it)
    const yq = q => { const e = ea(q); return num(e) && num(v('nii', q)) ? v('nii', q) / (e * days(q) / 365) : null; };
    const iL = m.quarters.indexOf(ql), sea = [];
    for (const j of [4, 8, 12]) { const w = m.quarters.slice(iL - j - 3, iL - j + 1); if (iL - j - 3 < 1 || w.length < 4 || w.some(q => q.est)) continue;
      const ys = w.map(yq), ws = w.map(q => ea(q) * days(q) / 365); if (!ys.every(num) || !ws.every(num)) continue;
      sea.push({label: w[3].label, dev: ys[3] - w.reduce((t, q) => t + v('nii', q), 0) / ws.reduce((t, x) => t + x, 0)}); }
    const med = sea.length ? [...sea.map(x => x.dev)].sort((a, b) => a - b)[Math.floor((sea.length - 1) / 2)] : null;
    nim = {yL, yN: N.nii / wN, yQ, avgL, avgN, bal, day, mar, dL, dN, seas: sea.length >= 2 ? {med, years: sea} : null};
    steps.push({id: 'niiBal', label: 'NII: balance growth', v: bal * k, src: 'model'});
    if (Math.abs(day * k) >= 0.005) steps.push({id: 'niiDay', label: 'NII: day count', v: day * k, src: 'model'});
    steps.push({id: 'niiMar', label: 'NII: margin', v: mar * k, src: 'model'});
  } else steps.push({id: 'nii', label: 'Net interest income', v: (N.nii - L.nii) * k, src: 'model'});
  steps.push({id: 'fee', label: 'Non-interest income', v: (N.fee - L.fee) * k, src: 'model'});
  steps.push({id: 'opex', label: 'Adjusted expenses', v: -(adjOpexN - adjOpexL) * k, src: 'model'});
  steps.push({id: 'nco', label: 'Net charge-offs', v: -(N.nco - L.nco) * k, src: 'model'});
  steps.push({id: 'res', label: 'Reserve build/release', v: -((N.prov - N.nco) - (L.prov - L.nco)) * k, src: 'model'});
  steps.push({id: 'tax', label: 'Tax rate', v: -(tN - tL) * adjPreN / L.sh, src: 'model'});
  if (Math.abs(N.pref - L.pref) / L.sh >= 0.005) steps.push({id: 'pref', label: 'Preferred dividends', v: -(N.pref - L.pref) / L.sh, src: 'model'});
  const adjNI_N = adjPreN * (1 - tN) - N.pref;
  steps.push({id: 'sh', label: 'Share count', v: adjNI_N / N.sh - adjNI_N / L.sh, src: 'model'});
  const adjN = adjNI_N / N.sh;
  steps.push({id: 'ntmAdj', label: 'NTM EPS (adjusted)', v: adjN, total: true, src: 'model'});
  steps.push({id: 'amortN', label: 'Acquisition amortization', v: -amortN * (1 - r1) / N.sh, src: 'assumption', note: adj.ntm?.amort?.note});
  steps.push({id: 'integN', label: 'Integration costs', v: -integN * (1 - r1) / N.sh, src: 'assumption', note: adj.ntm?.integration?.note});
  const gaapN = N.ni / N.sh;
  steps.push({id: 'ntm', label: 'NTM EPS (GAAP)', v: gaapN, total: true, src: 'model'});
  // Checks: the steps must land on each total
  let run = 0, drift = 0;
  for (const s of steps) { if (s.total) { if (s !== steps[0]) drift = Math.max(drift, Math.abs(run - s.v)); run = s.v; } else run += s.v; }
  const avgBal = (n, qs) => { const xs = qs.map(q => { const i = m.quarters.indexOf(q), p = m.quarters[i - 1]; return p && num(v(n, q)) && num(v(n, p)) ? (v(n, q) + v(n, p)) / 2 : null; }); return xs.every(num) ? xs.reduce((a, b) => a + b, 0) / xs.length : null; };
  const loansL = avgBal('loans', qa), loansN = avgBal('loans', qe);
  const credit = {ncoL: loansL ? L.nco / loansL : null, ncoN: loansN ? N.nco / loansN : null, ncoQ: num(v('loans', qa.at(-1))) && num(v('loans', qa.at(-2))) ? A.at(-1).nco * M * 365 / days(qa.at(-1)) / ((v('loans', qa.at(-1)) + v('loans', qa.at(-2))) / 2) : null,
    resL: L.prov - L.nco, resN: N.prov - N.nco, cover: num(v('allowance', qa.at(-1))) && num(v('loans', qa.at(-1))) ? v('allowance', qa.at(-1)) / v('loans', qa.at(-1)) : null, gLoans: loansL && loansN ? loansN / loansL - 1 : null};
  return {steps, drift, L, N, credit, ltm: {from: qa[0].label, to: qa.at(-1).label, gaap: gaapL, adj: adjL, sumQ: sum('eps', qa), adjSumQ: A.reduce((s, x) => s + (x.adjEps || 0), 0)},
    ntm: {from: qe[0].label, to: qe.at(-1).label, gaap: gaapN, adj: adjN, sumQ: sum('eps', qe)},
    rates: {tL, tN, r1, taxQ: v('tax', qa.at(-1)) / v('pretax', qa.at(-1))}, nim, oneN: {amort: amortN, integ: integN},
    fees: {next: v('nonIntIncome', qe[0]), latest: v('nonIntIncome', qa.at(-1)), yearAgo: v('nonIntIncome', qa[0])},
    adjOpex: {L: adjOpexL, N: adjOpexN}, cet1: {model: m.fc?.drivers?.val?.cet1 ? Object.values(m.fc.drivers.val.cet1)[0] : null, actual: adj.cet1?.v},
    buybacks: {L: sum('buybacks', qa), N: sum('buybacks', qe), latest: v('buybacks', qa.at(-1))}, commentary: adj.commentary || [], source: adj.source};
}

// Waterfall, left to right: totals stand on the axis floor, the steps float between them
export function bridgeSVG(b, {fmt = x => x.toFixed(2)} = {}) {
  const st = b.steps;
  let run = 0; const bars = st.map(s => { const y0 = s.total ? 0 : run, y1 = s.total ? s.v : run + s.v; run = s.total ? s.v : run + s.v; return {...s, y0, y1}; });
  const tops = bars.flatMap(x => x.total ? [x.y1] : [x.y0, x.y1]);
  const lo = Math.floor(Math.min(...tops) - 2), hi = Math.ceil(Math.max(...tops) + 1);
  const W = 70, H = 260, padL = 34, padT = 22, padB = 78, w = padL + bars.length * W + 8, h = padT + H + padB;
  const Y = x => padT + H - (Math.max(x, lo) - lo) / (hi - lo) * H;
  const ticks = []; const stepT = hi - lo > 12 ? 4 : 2; for (let t = Math.ceil(lo / stepT) * stepT; t <= hi; t += stepT) ticks.push(t);
  const words = s => { const ws = s.label.split(' '); const out = ['']; for (const x of ws) { if ((out.at(-1) + ' ' + x).trim().length > 11 && out.at(-1)) out.push(x); else out[out.length - 1] = (out.at(-1) + ' ' + x).trim(); } return out.slice(0, 4); };
  const esc = s => String(s).replace(/[&<>"]/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;'}[c]));
  const g = bars.map((s, i) => {
    const x = padL + i * W + 8, bw = W - 16, top = Y(Math.max(s.y0, s.y1)), bot = Y(Math.min(s.y0, s.y1)), hgt = Math.max(1.5, bot - top);
    const cls = s.total ? 'wf-tot' : s.v >= 0 ? 'wf-up' : 'wf-dn';
    const val = s.total ? '$' + fmt(s.v) : (s.v >= 0 ? '+' : '−') + fmt(Math.abs(s.v));
    const lab = words(s).map((t, j) => `<tspan x="${x + bw / 2}" dy="${j ? 12 : 0}">${esc(t)}</tspan>`).join('');
    const link = i < bars.length - 1 ? `<line class="wf-link" x1="${x + bw}" x2="${x + W}" y1="${Y(s.y1)}" y2="${Y(s.y1)}"/>` : '';
    return `<g><title>${esc(s.label)}: ${esc(val)}${s.note ? ' (' + esc(s.note) + ')' : ''}</title><rect class="${cls}${s.src === 'assumption' ? ' wf-asm' : ''}" x="${x}" y="${top}" width="${bw}" height="${hgt}" rx="2"/>${link}
      <text class="wf-v" x="${x + bw / 2}" y="${top - 5}" text-anchor="middle">${esc(val)}</text>
      <text class="wf-l" x="${x + bw / 2}" y="${padT + H + 16}" text-anchor="middle">${lab}</text></g>`;
  }).join('');
  const grid = ticks.map(t => `<line class="wf-grid" x1="${padL}" x2="${w - 4}" y1="${Y(t)}" y2="${Y(t)}"/><text class="wf-ax" x="${padL - 6}" y="${Y(t) + 4}" text-anchor="end">${t}</text>`).join('');
  return {lo, svg: `<svg class="wf" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" role="img" aria-label="EPS bridge from LTM to NTM">${grid}${g}</svg>`};
}
