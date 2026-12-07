// Yahoo Finance chart parsing, for the last-resort price (functions/api/px.js tries Stooq and Nasdaq first).
// Statements and search no longer come from Yahoo: its terms don't allow this use, and EDGAR is the source of
// record. Pure function.

// Daily chart -> {last, prevClose, chg, chgPct, ts, currency, series: [[ms, close]], hi52, lo52, name, exchange}
export function parseChart(json) {
  const r = json?.chart?.result?.[0];
  if (!r) return null;
  const m = r.meta || {}, q = r.indicators?.quote?.[0] || {};
  const series = [];
  (r.timestamp || []).forEach((t, i) => { const c = q.close?.[i]; if (typeof c === 'number') series.push([t * 1000, c]); });
  if (!series.length && typeof m.regularMarketPrice !== 'number') return null;
  const last = typeof m.regularMarketPrice === 'number' ? m.regularMarketPrice : series[series.length - 1][1];
  // Prior close = the last daily close before the latest trade's date
  const tradeDay = m.regularMarketTime ? new Date(m.regularMarketTime * 1000).toISOString().slice(0, 10) : null;
  let prev = null;
  for (let i = series.length - 1; i >= 0; i--) { const day = new Date(series[i][0]).toISOString().slice(0, 10); if (!tradeDay || day < tradeDay) { prev = series[i][1]; break; } }
  if (prev == null && typeof m.chartPreviousClose === 'number') prev = m.chartPreviousClose;
  const yearAgo = Date.now() - 365 * 86400000;
  const yr = series.filter(x => x[0] >= yearAgo).map(x => x[1]);
  return {last, prevClose: prev, chg: prev ? last - prev : null, chgPct: prev ? last / prev - 1 : null,
    ts: m.regularMarketTime ? m.regularMarketTime * 1000 : null, currency: m.currency || 'USD', series,
    hi52: yr.length ? Math.max(...yr) : null, lo52: yr.length ? Math.min(...yr) : null,
    name: m.longName || m.shortName || null, exchange: m.fullExchangeName || m.exchangeName || null, symbol: m.symbol};
}
