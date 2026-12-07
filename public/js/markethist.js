// Market size and the company's share, year by year, oldest to newest. Each year's figure says where it came from:
// 'src'  a public source gives that year (market.json, as given, or its history list);
// 'fed'  the market moves with a public yearly series (a Fed series via FRED), scaled to the sourced year;
// 'kpi'  your research file's own yearly figures;
// 'cl'   Claude's: the market runs at the source's growth rate, and the share moves with the company's revenue
//        (or loans, deposits or assets) against the market.
const num = v => typeof v === 'number' && isFinite(v);

// mk: one market from market.json; m: the company's model (annual columns, estimates included);
// opts.by: the company line the share moves with; opts.series: {year: value} for mk.series (yearly, from FRED)
export function marketHistory(mk, m, {back = 4, fwd = 3, scaleShare = true, by = 'revenue', series = null} = {}) {
  if (!mk || !num(mk.sizeYear) || !(num(mk.size) || (mk.history || []).some(h => num(h?.share)))) return null;
  const g = num(mk.growth) ? mk.growth : null, base = mk.sizeYear;
  const line = y => { const v = m?.lines?.[by]?.['FY' + y]?.v; return num(v) ? v : null; };
  const estKeys = new Set((m?.estAnnual || []).map(c => c.key)), est = y => estKeys.has('FY' + y);
  const fys = [...(m?.allAnnual || []), ...(m?.estAnnual || [])].map(c => c.key).filter(k => /^FY\d{4}$/.test(k)).map(k => +k.slice(2));
  const lastFy = Math.max(base, ...fys);
  // the company's last few reported years and the model's estimate years, so the table lines up with the rest of the page
  const lastAct = Math.max(...(m?.allAnnual || []).map(c => c.key).filter(k => /^FY\d{4}$/.test(k) && !estKeys.has(k)).map(k => +k.slice(2)), -Infinity);
  const top = isFinite(lastAct) ? Math.min(lastFy, lastAct + fwd) : base + fwd, from = (isFinite(lastAct) ? lastAct : base) - back;
  const hist = new Map((mk.history || []).filter(h => num(h.year)).map(h => [h.year, h]));
  // reach back to the first sourced year, up to seven years before the last reported one
  const start = Math.max(Math.min(from, ...hist.keys()), (isFinite(lastAct) ? lastAct : base) - 7);
  const years = []; for (let y = start; y <= top; y++) years.push(y);
  const ser = series && num(series[base]) ? series : null;
  const sized = y => num(hist.get(y)?.size) ? [hist.get(y).size, hist.get(y).claude ? 'cl' : 'src'] : !num(mk.size) ? [null, null] : y === base ? [mk.size, mk.claude?.includes('size') ? 'cl' : 'src']
    : ser && num(ser[y]) ? [mk.size * ser[y] / ser[base], 'fed'] : g != null ? [mk.size * Math.pow(1 + g, y - base), 'cl'] : [null, null];
  const S = years.map(sized), size = S.map(x => x[0]), sizeTag = S.map(x => x[1]);
  const growth = years.map((y, i) => i && num(size[i]) && num(size[i - 1]) ? size[i] / size[i - 1] - 1 : null);
  const sy = num(mk.shareYear) ? mk.shareYear : base, s0 = num(mk.share) ? mk.share : null;
  // anchor on the share's year, or the last earlier year the company reported (a share from mid-year is held for it)
  let ay = sy; while (ay > sy - 2 && !num(line(ay))) ay--;
  if (!num(line(ay))) ay = sy;
  const sizeAt = y => sized(y)[0], r0 = line(ay);
  const sh = years.map(y => {
    if (num(hist.get(y)?.share)) return [hist.get(y).share, hist.get(y).claude ? 'cl' : 'src'];
    if (!num(s0)) return [null, null];
    if (y === sy) return [s0, mk.claude?.includes('share') ? 'cl' : 'src'];
    if (!scaleShare || !num(r0) || r0 <= 0 || !num(line(y)) || !num(sizeAt(y)) || !num(sizeAt(sy))) return [null, null];
    const v = s0 * (line(y) / r0) / (sizeAt(y) / sizeAt(ay));
    return num(v) && v >= 0 && v <= 1 && v / s0 < 2 && s0 / v < 2 ? [v, 'cl'] : [null, null];
  });
  const vol = years.map(y => num(hist.get(y)?.units) ? hist.get(y).units : null), coVol = years.map(y => num(hist.get(y)?.coUnits) ? hist.get(y).coUnits : null);
  return {name: mk.name, currency: mk.currency, years, est: years.map(est), size, sizeTag, sizeSrc: sizeTag.map(t => t === 'src' || t === 'fed'),
    growth, rev: years.map(line), share: sh.map(x => x[0]), shareTag: sh.map(x => x[1]), shareSrc: sh.map(x => x[1] === 'src'),
    vol: vol.some(num) ? vol : null, coVol: coVol.some(num) ? coVol : null, unitWhat: mk.unitWhat || null, note: mk.historyNote || null, base, shareYear: sy, by, series: ser ? mk.series : null};
}

// Markets read from your research file: the company's yearly volume and its share of the networks' volume, so the market is volume ÷ share
export function kpiMarket(kpis, {name, volume, share}) {
  const rows = kpis?.rows || [], per = kpis?.periods || [];
  const v = rows.find(r => r.label === volume)?.values, s = rows.find(r => r.label === share)?.values;
  if (!v || !s) return null;
  const years = [], size = [], sh = [], co = [];
  per.forEach((p, i) => { const y = +String(p).replace(/^(CY|FY)/, ''); if (!/^(CY|FY)?\d{4}$/.test(p) || !num(y)) return;
    years.push(y); co.push(num(v[i]) ? v[i] : null); sh.push(num(s[i]) && s[i] > 0 ? s[i] : null); size.push(num(v[i]) && num(s[i]) && s[i] > 0 ? v[i] / s[i] : null); });
  if (sh.filter(num).length < 2) return null;
  const n = years.length, growth = size.map((x, i) => i && num(x) && num(size[i - 1]) ? x / size[i - 1] - 1 : null);
  return {name, currency: 'USD', years, est: years.map(() => false), size, sizeTag: size.map(x => num(x) ? 'kpi' : null), sizeSrc: size.map(num), growth,
    rev: co, share: sh, shareTag: sh.map(x => num(x) ? 'kpi' : null), shareSrc: sh.map(num), vol: null, coVol: null, by: 'volume', kpi: {volume, share}, n};
}
