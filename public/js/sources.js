// Parsers for the non-Yahoo sources: Stooq price CSVs, FRED's 10-year yield CSV and SEC filing
// index pages (to find the press releases, letters and decks attached to 8-Ks). Pure functions.

const DAY = 86400000;
const lines = csv => String(csv || '').trim().split(/\r?\n/).map(l => l.split(','));

// Offset in minutes of a time zone at a given UTC instant (e.g. Europe/Warsaw = +60 or +120).
export function tzOffset(ms, tz) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', {timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit',
    day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit'}).formatToParts(new Date(ms)).map(x => [x.type, x.value]));
  return Math.round((Date.UTC(+p.year, p.month - 1, +p.day, +p.hour, +p.minute, +p.second) - ms) / 60000);
}

// Daily closes [[ms, close]] plus an optional later quote {last, day, ts} -> the shape parseChart
// gives for Yahoo: {last, prevClose, chg, chgPct, ts, currency, series, hi52, lo52, source}.
export function buildPrice(series, quote, source) {
  series = series.filter(x => isFinite(x[0]) && isFinite(x[1]) && x[1] > 0).sort((a, b) => a[0] - b[0]);
  if (!series.length) return null;
  let last = series[series.length - 1][1], ts = series[series.length - 1][0], tradeDay = new Date(ts).toISOString().slice(0, 10);
  if (quote && isFinite(quote.last) && quote.last > 0 && /^\d{4}-\d\d-\d\d$/.test(quote.day || '') && quote.day >= tradeDay) {
    last = quote.last; tradeDay = quote.day; ts = quote.ts || Date.parse(quote.day + 'T21:00:00Z');
    if (series[series.length - 1][0] < Date.parse(quote.day + 'T00:00:00Z')) series.push([Date.parse(quote.day + 'T21:00:00Z'), last]);
    else series[series.length - 1][1] = last;
  }
  let prev = null;
  for (let i = series.length - 1; i >= 0; i--) if (new Date(series[i][0]).toISOString().slice(0, 10) < tradeDay) { prev = series[i][1]; break; }
  const yr = series.filter(x => x[0] >= ts - 365 * DAY).map(x => x[1]);
  return {last, prevClose: prev, chg: prev ? last - prev : null, chgPct: prev ? last / prev - 1 : null, ts, currency: 'USD', series,
    hi52: yr.length ? Math.max(...yr) : null, lo52: yr.length ? Math.min(...yr) : null, name: null, exchange: null, source};
}

// Stooq daily CSV (Date,Open,High,Low,Close,Volume); quoteCsv is its latest-quote CSV, whose
// times are Warsaw local time.
export function parseStooq(csv, quoteCsv) {
  const rows = lines(csv);
  if (!rows.length || rows[0][0] !== 'Date') return null;
  const iC = rows[0].indexOf('Close');
  const series = rows.slice(1).filter(r => /^\d{4}-\d\d-\d\d$/.test(r[0])).map(r => [Date.parse(r[0] + 'T21:00:00Z'), +r[iC]]);
  let quote = null;
  const q = lines(quoteCsv);
  if (q.length > 1 && /^symbol$/i.test(q[0][0])) {
    const h = q[0].map(x => x.toLowerCase()), r = q[1], d = r[h.indexOf('date')], t = r[h.indexOf('time')];
    if (/^\d{4}-\d\d-\d\d$/.test(d)) {
      const naive = Date.parse(`${d}T${/^\d\d:\d\d:\d\d$/.test(t) ? t : '22:00:00'}Z`);
      quote = {last: +r[h.indexOf('close')], day: d, ts: naive - tzOffset(naive, 'Europe/Warsaw') * 60000};
    }
  }
  return buildPrice(series, quote, 'Stooq');
}

const money = v => parseFloat(String(v ?? '').replace(/[$,\s]/g, ''));
const mdy = v => { const m = String(v || '').match(/^(\d\d)\/(\d\d)\/(\d{4})$/); return m ? `${m[3]}-${m[1]}-${m[2]}` : null; };

// Nasdaq's quote API: /historical (rows of MM/DD/YYYY and "$1,234.56") and /info (latest sale).
export function parseNasdaq(hist, info) {
  const rows = hist?.data?.tradesTable?.rows || [];
  const series = rows.map(r => { const d = mdy(r.date); return d ? [Date.parse(d + 'T21:00:00Z'), money(r.close)] : null; }).filter(Boolean);
  let quote = null;
  const pd = info?.data?.primaryData;
  if (pd && isFinite(money(pd.lastSalePrice))) {
    const m = String(pd.lastTradeTimestamp || '').match(/([A-Z][a-z]{2}) (\d{1,2}), (\d{4})(?: (\d{1,2}):(\d\d) ([AP]M))?/);
    if (m) {
      const mon = 'JanFebMarAprMayJunJulAugSepOctNovDec'.indexOf(m[1]) / 3 + 1;
      const day = `${m[3]}-${String(mon).padStart(2, '0')}-${m[2].padStart(2, '0')}`;
      let ts = null;
      if (m[4]) { const h = (+m[4] % 12) + (m[6] === 'PM' ? 12 : 0), naive = Date.parse(`${day}T${String(h).padStart(2, '0')}:${m[5]}:00Z`);
        ts = naive - tzOffset(naive, 'America/New_York') * 60000; }
      quote = {last: money(pd.lastSalePrice), day, ts};
    }
  }
  const p = buildPrice(series, quote, 'Nasdaq');
  if (p && info?.data?.companyName) p.name = info.data.companyName;
  return p;
}

// Treasury.gov daily par yield curve CSV ("Date","1 Mo",…,"10 Yr",…; newest first, MM/DD/YYYY).
export function parseTreasury(csv) {
  const rows = lines(String(csv || '').replace(/"/g, ''));
  if (!rows.length) return null;
  const i = rows[0].indexOf('10 Yr');
  if (i < 0) return null;
  let best = null;
  for (const r of rows.slice(1)) { const d = mdy(r[0]), v = parseFloat(r[i]); if (d && isFinite(v) && (!best || d > best.date)) best = {rf: v / 100, date: d}; }
  return best;
}

// FRED fredgraph.csv for DGS10 -> latest yield as a decimal, with its date. Missing days are ".".
// A FRED H.10 exchange rate CSV -> units of the currency per dollar at the latest date (DEXUS.. series are quoted the
// other way round, dollars per unit)
export function parseFx(csv) {
  const rows = lines(csv), id = String(rows[0]?.[1] || '').trim();
  for (let i = rows.length - 1; i > 0; i--) { const v = parseFloat(rows[i][1]); if (isFinite(v) && v > 0) return {perUSD: /^DEXUS/.test(id) ? 1 / v : v, date: rows[i][0], series: id}; }
  return null;
}
export function parseFred(csv) {
  const rows = lines(csv);
  for (let i = rows.length - 1; i > 0; i--) { const v = parseFloat(rows[i][1]); if (isFinite(v)) return {rf: v / 100, date: rows[i][0]}; }
  return null;
}

const strip = s => s.replace(/<[^>]*>/g, ' ').replace(/&nbsp;|&#160;/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();

// SEC "-index.htm" page -> [{type, desc, url}] for each document in the filing.
export function parseFilingIndex(html) {
  const out = [];
  const table = (html.match(/<table[^>]*class="tableFile"[^>]*>([\s\S]*?)<\/table>/i) || [])[1] || '';
  for (const tr of table.match(/<tr[\s\S]*?<\/tr>/gi) || []) {
    const td = [...tr.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/gi)].map(m => m[1]);
    if (td.length < 4) continue;
    const href = (td[2].match(/href="([^"]+)"/i) || [])[1];
    if (!href) continue;
    const path = href.replace(/^\/ix\?doc=/, '');
    if (!/^\/Archives\/edgar\/data\//.test(path)) continue;
    out.push({type: strip(td[3]), desc: strip(td[1]), url: 'https://www.sec.gov' + path});
  }
  return out;
}

// What an 8-K's items say it is. 2.02 = results; 7.01 = Reg FD (decks, letters, investor-day
// material); 8.01 = other events.
export function materialKind(items) {
  const it = String(items || '');
  if (/2\.02/.test(it)) return 'Results';
  if (/7\.01/.test(it)) return 'Investor material';
  return null;
}

// Pick the documents worth showing from one 8-K: the 99-series exhibits (press releases,
// shareholder letters, presentations), skipping cover pages, XBRL and graphics.
export function pickExhibits(docs) {
  return docs.filter(d => /^EX-99/i.test(d.type) && /\.(htm|html|pdf|txt)$/i.test(d.url))
    .map(d => ({type: d.type.toUpperCase(), label: niceLabel(d), url: d.url}));
}
function niceLabel(d) {
  const t = (d.desc && !/^EX-?\d/i.test(d.desc) ? d.desc : '').toLowerCase();
  if (/letter/.test(t)) return 'Shareholder letter';
  if (/presentation|slides|deck/.test(t)) return 'Presentation';
  if (/press release|earnings release|results/.test(t)) return 'Press release';
  if (/transcript/.test(t)) return 'Transcript';
  return t ? t.replace(/^\w/, c => c.toUpperCase()) : 'Exhibit ' + d.type.replace(/^EX-/i, '');
}
