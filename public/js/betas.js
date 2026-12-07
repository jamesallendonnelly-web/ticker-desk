// Deposit and loan betas for banks: how much of each move in the fed funds rate the bank passed on to what
// it pays on deposits and what it earns on loans. Quarterly cost of deposits = interest expense on deposits,
// annualized by the days in the quarter, over the average of the opening and closing deposits; loan yield the
// same with interest and fees on loans over average loans. Fed funds = the average effective rate over the
// quarter's months (FRED FEDFUNDS).
// Cycle betas run from each turn in the fed funds rate (a move of at least 0.75 points) to the next turn or
// the latest quarter. Estimates carry the latest cycle's beta forward on the Fed's own median projection
// (FOMC Summary of Economic Projections), and say so.
const num = v => typeof v === 'number' && isFinite(v);
const DAY = 864e5;

// Average monthly fed funds over the three months ending in the quarter's last month
export function quarterFF(rates, end) {
  if (!rates?.ff?.length) return null;
  const e = new Date(end + 'T12:00:00Z'), ms = [0, 1, 2].map(i => { const d = new Date(Date.UTC(e.getUTCFullYear(), e.getUTCMonth() - i, 15)); return d.toISOString().slice(0, 7); });
  const by = Object.fromEntries(rates.ff);
  const vs = ms.map(m => by[m]).filter(num);
  return vs.length === 3 ? vs.reduce((s, v) => s + v, 0) / 300 : null;   // percent -> fraction
}

// Turning points in a quarterly series: a zigzag that needs a move of at least min to call a turn. The first
// point is the low (or high) before the first big move, not simply the first quarter.
export function turns(xs, min = 0.0075) {
  const pts = xs.map((x, i) => ({i, v: x.ff})).filter(p => num(p.v));
  if (pts.length < 2) return [];
  const out = []; let hi = pts[0], lo = pts[0], dir = 0, ext = null;
  for (const p of pts) {
    if (!dir) {
      if (p.v >= hi.v) hi = p; if (p.v <= lo.v) lo = p;   // the last quarter at the level, just before the move
      if (hi.v - lo.v >= min) { if (hi.i > lo.i) { out.push(lo); dir = 1; ext = hi; } else { out.push(hi); dir = -1; ext = lo; } }
    } else if (dir === 1) {
      if (p.v >= ext.v) ext = p; else if (ext.v - p.v >= min) { out.push(ext); dir = -1; ext = p; }
    } else {
      if (p.v <= ext.v) ext = p; else if (p.v - ext.v >= min) { out.push(ext); dir = 1; ext = p; }
    }
  }
  return out.map(p => p.i);
}

// m: the model (quarters with est flags, lines {key: {v}}); rates: rates.json; calls: the company's calls
export function bankBetas(m, rates) {
  const L = (n, k) => m.lines[n]?.[k]?.v;
  const qs = m.quarters.filter(q => q.end);
  if (!qs.length) return null;
  const rows = [];
  qs.forEach((q, i) => {
    const prev = i ? qs[i - 1] : null;
    const days = prev ? (Date.parse(q.end) - Date.parse(prev.end)) / DAY : null;
    const ann = days && days > 80 && days < 100 ? 365 / days : null;
    // Interest-bearing deposits: the total, or domestic plus foreign where only the two are tagged
    const bal = (n, k) => n !== 'ibDeposits' || num(L(n, k)) ? L(n, k) : num(L('ibDepDom', k)) ? L('ibDepDom', k) + (L('ibDepFor', k) || 0) : null;
    const avg = n => { const a = bal(n, q.key), b = prev ? bal(n, prev.key) : null; return num(a) && num(b) && a + b > 0 ? (a + b) / 2 : null; };
    const r = (flow, bal) => { const f = L(flow, q.key), a = avg(bal); return !q.est && ann && num(f) && num(a) && a > 0 ? Math.abs(f) * ann / a : null; };
    rows.push({key: q.key, label: q.label, end: q.end, est: !!q.est, ff: quarterFF(rates, q.end),
      dep: r('depIntExp', 'deposits'), ibDep: r('depIntExp', 'ibDeposits'), loan: r('loanIntInc', 'loans')});
  });
  const act = rows.filter(r => !r.est && num(r.ff));
  if (!act.some(r => num(r.dep) || num(r.loan))) return {rows, cycles: [], none: true};
  // Quarter-on-quarter betas where fed funds moved at least 10 basis points
  for (let i = 1; i < rows.length; i++) {
    const a = rows[i - 1], b = rows[i], dff = num(a.ff) && num(b.ff) ? b.ff - a.ff : null;
    if (!num(dff) || Math.abs(dff) < 0.001) continue;
    for (const k of ['dep', 'ibDep', 'loan']) if (num(a[k]) && num(b[k])) b[k + 'Q'] = (b[k] - a[k]) / dff;
  }
  // Cycles: from each turn in fed funds to the next turn (or the latest quarter), where the bank's own figures cover both ends
  const t = turns(act);
  const cycles = [];
  // Where a turn quarter lacks the bank's figure, the nearest quarter (up to two away) at the same fed funds level
  const at = (i, k, dir) => {
    if (num(act[i]?.[k])) return act[i];
    for (const d of [dir, -dir, 2 * dir, -2 * dir]) { const r = act[i + d]; if (r && num(r[k]) && Math.abs(r.ff - act[i].ff) < 0.0015) return r; }
    return null;
  };
  for (let j = 0; j < t.length; j++) {
    const si = t[j], ei = t[j + 1] ?? act.length - 1, s = act[si], e = act[ei];
    if (!e || e === s) continue;
    const dff = e.ff - s.ff; if (Math.abs(dff) < 0.0025) continue;
    const c = {from: s.label, to: e.label, fromEnd: s.end, toEnd: e.end, up: dff > 0, open: t[j + 1] == null, dff};
    for (const k of ['dep', 'ibDep', 'loan']) {
      const a = at(si, k, 1), z = at(ei, k, -1);
      if (!a || !z || a === z || Math.abs(z.ff - a.ff) < 0.0025) continue;
      c[k] = (z[k] - a[k]) / (z.ff - a.ff);
      if (a !== s || z !== e) c[k + 'Span'] = [a.label, z.label];
    }
    if (num(c.dep) || num(c.loan) || num(c.ibDep)) cycles.push(c);
  }
  // Estimates: fed funds from the Fed's median year-end projections, straight-line from the latest month; each
  // rate carried forward with the beta of the current cycle if it has moved half a point, else the last full
  // cycle in the same direction
  const last = act.at(-1);
  const lastMonth = rates?.ff?.at(-1);
  const sep = (rates?.sep || []).filter(([y]) => num(y));
  const ffAt = d => {
    if (!lastMonth) return null;
    const t0 = Date.parse(lastMonth[0] + '-15T12:00:00Z'), v0 = lastMonth[1];
    const pts = [[t0, v0], ...sep.map(([y, v]) => [Date.parse(`${y}-12-15T12:00:00Z`), v]).filter(([x]) => x > t0)];
    if (!rates.sep?.length || pts.length < 2) return v0 / 100;
    const x = Date.parse(d + 'T12:00:00Z');
    for (let i = 1; i < pts.length; i++) if (x <= pts[i][0]) { const [a, va] = pts[i - 1], [b, vb] = pts[i]; return (va + (vb - va) * (x - a) / (b - a)) / 100; }
    return pts.at(-1)[1] / 100;
  };
  const cur = cycles.at(-1);
  const pick = (k, up) => {
    if (cur?.open && Math.abs(cur.dff) >= 0.005 && num(cur[k]) && cur[k] >= 0 && cur.up === up) return {v: cur[k], from: `the current cycle (${cur.from} to ${cur.to})`};
    const c = [...cycles].reverse().find(x => !x.open && x.up === up && num(x[k]) && x[k] >= 0);
    return c ? {v: c[k], from: `the last ${up ? 'hiking' : 'cutting'} cycle (${c.from} to ${c.to})`} : null;
  };
  const est = {};
  if (last) for (const r of rows.filter(r => r.est && r.end > last.end)) {
    // fed funds for an estimate quarter: the average of its three months on the projected path
    const e = new Date(r.end + 'T12:00:00Z');
    const vs = [0, 1, 2].map(i => ffAt(new Date(Date.UTC(e.getUTCFullYear(), e.getUTCMonth() - i, 15)).toISOString().slice(0, 10))).filter(num);
    r.ff = vs.length ? vs.reduce((s, v) => s + v, 0) / vs.length : null; r.ffEst = true;
    if (!num(r.ff) || !num(last.ff)) continue;
    const d = r.ff - last.ff, up = d >= 0;
    for (const k of ['dep', 'ibDep', 'loan']) {
      if (!num(last[k])) continue;
      const b = pick(k, up) || pick(k, !up) || (cycles.some(c => num(c[k])) ? {v: 0, flat: true, from: 'no cycle with a positive beta (the measured ones are negative, a sign of mix rather than pricing), so it is held flat'} : null);
      if (!b) continue;
      r[k] = Math.max(0, last[k] + b.v * d); r[k + 'Est'] = true; est[k] = b;
    }
  }
  return {rows, cycles, est, sep: sep.length ? {path: sep, longer: rates.longer ?? null} : null, lastFF: lastMonth || null};
}

// What management said about betas on its calls (numbers only, from build-time reading of the transcripts)
export function betaComments(calls) {
  const out = [];
  for (const c of calls || []) for (const b of c.betas || []) out.push({...b, title: c.title, date: c.date});
  return out.sort((a, b) => String(b.date).localeCompare(String(a.date)));
}
