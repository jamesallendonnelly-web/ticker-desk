// Reading company documents: outlook (guidance) from earnings releases, market size (TAM) and
// market share from the 10-K, and insider buys and sells from Form 4s. Pure functions.

const num = v => typeof v === 'number' && isFinite(v);

export function htmlToText(h) {
  return String(h || '').replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<ix:header[\s\S]*?<\/ix:header>/gi, ' ')
    .replace(/<\/(td|th)\s*>/gi, ' | ').replace(/<\/(p|div|tr|li|h\d|br)\s*>|<br\s*\/?>/gi, '$& \n ')
    .replace(/<\/?(?:span|a|b|i|u|em|strong|font|sup|sub|small|ix:[a-z]+)\b[^>]*>/gi, '')   // inline tags split words ("Pr<span>operties</span>")
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;|&#160;|&#xa0;/gi, ' ').replace(/&amp;|&#38;/g, '&').replace(/&#8217;|&rsquo;|&#x2019;/gi, "'")
    .replace(/&#8220;|&#8221;|&ldquo;|&rdquo;/g, '"').replace(/&#8211;|&ndash;|&#8212;|&mdash;/g, '–').replace(/&#36;/g, '$')
    .replace(/&#?[a-z0-9]+;/gi, ' ').replace(/[ \t\r\f\v]+/g, ' ').replace(/\s*\n\s*/g, '\n').trim();
}
const sentences = t => t.replace(/\n+/g, ' \n ').split(/(?<=[.;!?])\s+(?=[A-Z"(•])|\s\n\s(?=[A-Z•])/).map(s => s.replace(/\s*\n\s*/g, ' ').replace(/(?:\s*\|)+\s*$/, '').replace(/(?:\s*\|){2,}\s*/g, ' ').trim()).filter(s => s.length > 20 && s.length < 900);

const MULT = {trillion: 1e12, tn: 1e12, billion: 1e9, bn: 1e9, b: 1e9, million: 1e6, mm: 1e6, m: 1e6, thousand: 1e3, k: 1e3};
const amount = (n, u) => { const v = +String(n).replace(/,/g, ''); return num(v) ? v * (MULT[(u || '').toLowerCase()] || 1) : null; };

// Metrics a company may guide to, most specific first.
const METRICS = [
  // REITs guide to FFO and AFFO per share; named ...Eps so they format as per-share figures
  ['affoEps', 'AFFO per share', /\bAFFO\b|adjusted\s+funds\s+from\s+operations/i],
  ['ffoEps', 'FFO per share', /\b(core\s+|normalized\s+)?FFO\b|funds\s+from\s+operations/i],
  ['adjEbitda', 'Adjusted EBITDA', /adjusted\s+ebitda(?!\s+margin)/i],
  ['ebitda', 'EBITDA', /\bebitda(?!\s+margin)/i],
  ['adjOpIncome', 'Adjusted operating income', /adjusted\s+operating\s+(?:income|margin)/i],
  ['opIncome', 'Operating income', /operating\s+(?:income|margin)|income\s+from\s+operations/i],
  // Retailers and restaurants guide to comparable (same-store) sales growth
  ['comps', 'Comparable sales', /comparable\s+(?:store\s+|restaurant\s+|club\s+|brand\s+|owned\s+)?sales|same[- ](?:store|restaurant)\s+sales|\bcomps\b/i],
  ['adjEps', 'Adjusted EPS', /adjusted\s+(diluted\s+)?(eps|earnings\s+per\s+(diluted\s+)?share)|non-gaap\s+(diluted\s+)?(eps|earnings\s+per)/i],
  ['eps', 'EPS', /\b(diluted\s+)?(eps|earnings\s+per\s+(diluted\s+)?share)/i],
  ['fcf', 'Free cash flow', /free\s+cash\s+flow/i],
  ['netIncome', 'Net income', /net\s+income/i],
  ['revenue', 'Revenue', /\b(net\s+|total\s+)?(revenues?|net\s+sales|sales)\b/i],
  ['capex', 'Capex', /capital\s+expenditures?|capex/i],
];
const UNIT1 = '(store|restaurant|unit|location|club|showroom|studio|shop|cafe|outlet)';
// "350 to 370 new restaurant openings", "50 new store openings", "open 315 to 345 new restaurants" (not "opened")
const OPENINGS = new RegExp(`\\b(?:approximately\\s+|about\\s+|around\\s+)?(\\d[\\d,]*)(?:\\s*(?:to|-|–)\\s*(\\d[\\d,]*))?\\s+(?:net\\s+)?new\\s+(?:company[- ](?:owned|operated)\\s+|[\\w-]+\\s+)?${UNIT1}\\s+openings\\b|\\bopen(?:ing)?\\s+(?:approximately\\s+|about\\s+|between\\s+)?(\\d[\\d,]*)(?:\\s*(?:to|-|–|and)\\s*(\\d[\\d,]*))?\\s+(?:net\\s+)?new\\s+(?:company[- ](?:owned|operated)\\s+)?${UNIT1}s?\\b`, 'i');
const RANGE = /\$\s?([\d,]+(?:\.\d+)?)\s*(trillion|billion|million|bn|mm|[bmk])?\b\s*(?:to|–|-|and)\s*\$?\s?([\d,]+(?:\.\d+)?)\s*(trillion|billion|million|bn|mm|[bmk])?\b/i;
const POINT = /(?:of|at|approximately|about|around|least|exceed(?:ing)?|over)\s+\$\s?([\d,]+(?:\.\d+)?)\s*(trillion|billion|million|bn|mm|[bmk])?\b/i;
// A guided % range, signed: "4.7% to 4.9%", "decrease of 2.5% to 3.5%" (−3.5% to −2.5%), "flat to 0.5%",
// "flat to down 2%", "down 1% to up 1%". Returns [low, high] as fractions, or null.
export function pctRange(p) {
  const s = String(p).replace(/[−–—]/g, '-');
  const NEG = /down|decrease|decline|lower|negative|minus|-/i;
  let m = s.match(/\bflat\s+to\s+(up|down|an?\s+(?:increase|decrease|decline)\s+of|positive|negative|\+|-)?\s*([\d.]+)\s*%/i);
  if (m) { const v = +m[2] / 100; return m[1] && NEG.test(m[1]) ? [-v, 0] : [0, v]; }
  // "2% to 4%", "(2)% to 1%", "a decrease of (5%) to a decrease of (7%)": a bracket or a minus marks a negative
  m = s.match(/(-|\bdown\s+|\bnegative\s+)?(\()?([\d.]+)\s*(%?)\s*\)?\s*%?\s*(?:to|-|and|through)\s*(?:an?\s+(increase|decrease|decline|reduction)\s+of\s+)?(-|\bdown\s+|\bup\s+|\bpositive\s+|\bnegative\s+|\+)?(\()?([\d.]+)\s*(%?)\s*\)?\s*(%?)/i);
  if (!m || !(m[9] || m[10]) || +m[3] >= 100 || +m[8] >= 100) return null;
  let a = +m[3], b = +m[8];
  // "Net sales decrease of 2.5% to 3.5%": the word before the range signs both ends
  const negAll = !m[1] && !m[6] && !m[5] && /\b(decrease|decline|down|lower|reduction|contraction)\b[^%\d]{0,30}$/i.test(s.slice(0, m.index));
  if (m[1] || m[2] || negAll) a = -a;
  if ((m[6] && NEG.test(m[6])) || (m[5] && NEG.test(m[5])) || m[7] || negAll) b = -b;
  return [Math.min(a, b) / 100, Math.max(a, b) / 100];
}
// "Fourth Quarter 2026 Financial Outlook", "… the following outlook for the fourth quarter:"
const Q_INTRO = /\bfor\s+the\s+(first|second|third|fourth)\s+(?:fiscal\s+)?quarter(?:\s+(?:of\s+)?(?:fiscal\s+)?(?:year\s+)?(20\d\d))?|\b(first|second|third|fourth)\s+quarter(?:\s+(?:of\s+)?(?:fiscal\s+)?(?:year\s+)?(20\d\d))?\s+(?:financial\s+|fiscal\s+)?(?:outlook|guidance)/i;

// A quarter named as the comparison ("… grow 12% to 16% compared with fourth quarter 2025", "… compared with $21.2
// billion in fourth quarter 2025") is not the guided quarter
const Q_VS = /\b(?:compared (?:with|to)|versus|vs\.?|over|from|relative to)\s+(?:the\s+)?(?:[$€£]?[\d.,]+\s*(?:billion|million|thousand|%)?\s+(?:in|for)\s+(?:the\s+)?)?(?:prior[- ]year\s+|year[- ]ago\s+)?(?:first|second|third|fourth|q[1-4])\b\s*(?:fiscal\s+)?(?:quarter)?(?:\s+of)?(?:\s+(?:fiscal\s+)?(?:year\s+)?['’]?(?:20\d\d|\d\d)\b)?/gi;

function periodOf(s, ctx, releaseDate, intro = '', head = '') {
  const vsQ = Q_VS.test(s); Q_VS.lastIndex = 0; s = s.replace(Q_VS, ' ');
  let q = s.match(/\b(first|second|third|fourth|q[1-4])\s*(?:fiscal\s*)?(?:quarter)?\s*(?:of\s*)?(?:fiscal\s*)?(20\d\d)?/i);
  // a sentence set against a quarter is about a quarter: the one in the heading above it ("Fourth Quarter 2026 Guidance")
  const qintro = intro || (vsQ && !/full[- ]year|fiscal(?: year)?\s+20|for the year/i.test(s) ? (head || ctx || '').replace(Q_VS, ' ') : '');
  if (!(q && /quarter|q[1-4]/i.test(q[0])) && qintro) { const qi = qintro.match(Q_INTRO); if (qi) q = [qi[0] + ' quarter', qi[1] || qi[3], qi[2] || qi[4] || (qintro.match(/\b(20\d\d)\b/) || [])[1]]; }
  // A year after "over", "compared with", "versus" or "from" is the comparison, not the guided year
  const strip = x => x.replace(/\b(?:over|compared (?:with|to)|versus|vs\.?|from|relative to|prior)\s+(?:the\s+)?(?:full[- ]year\s+|fiscal(?: year)?\s+|fy\s*)?['’]?(?:20\d\d|\d\d)\b/gi, ' ');
  const s2 = strip(s), c2 = strip(ctx || '');
  const FY1 = /\b(?:full[- ]year|fiscal(?: year)?|fy|calendar(?: year)?|year)\s*(?:of\s*)?['’]?(20\d\d|\d\d)\b/i, FY2 = /\b(20\d\d)\s+(?:outlook|guidance|full[- ]year)/i;
  // "our 2026 AFFO per share guidance": a year a few words before guidance/outlook
  const FY3 = /\b(20\d\d)\s+(?:[A-Za-z&-]+\s+){1,4}(?:guidance|outlook)\b/i;
  // "For 2026, management is anticipating the following:" in the line that introduced the rows
  const FY4 = /^\W*(?:for|in|during)\s+(20\d\d)\b/i;
  // "We continue to expect 2026 cash capital expenditures to be approximately $220 billion"
  const FY5 = /\b(?:expect|anticipate|forecast|project)\w*\s+(?:(?:our|the|full)\s+)?(20\d\d)\s+(?!(?:first|second|third|fourth)\b)[a-z]/i;
  const fy = s2.match(FY1) || s2.match(FY2) || s2.match(FY5) || c2.match(FY1) || c2.match(FY2) || c2.match(FY5) || c2.match(FY3) || strip(intro || '').match(FY4);
  // A guided quarter can't have ended well before the release: a quarter named with a past year is a reported one
  const ry = releaseDate ? +releaseDate.slice(0, 4) : null, rm = releaseDate ? +releaseDate.slice(5, 7) : 0;
  const past = y => ry && y && (y < ry - 1 || (y === ry - 1 && rm >= 6));
  if (q && /quarter|q[1-4]/i.test(q[0]) && !past(q[2] ? +q[2] : null)) {
    const n = {first: 1, second: 2, third: 3, fourth: 4}[q[1].toLowerCase()] || +q[1].slice(1);
    let qy = q[2] ? +q[2] : fy && (fy[1] || fy[2]).length === 4 ? +(fy[1] || fy[2]) : null;
    if (past(qy)) qy = null;
    return {kind: 'Q', q: n, year: qy, label: `Q${n}${qy ? ' ' + qy : ''}`};
  }
  if (fy) { const y = fy[1] || fy[2]; let yr = y.length === 2 ? 2000 + +y : +y;
    // Guidance can't be for a year that ended well before the release
    const ry = releaseDate ? +releaseDate.slice(0, 4) : null, rm = releaseDate ? +releaseDate.slice(5, 7) : 0;
    if (ry && (yr < ry - 1 || (yr === ry - 1 && rm >= 4))) return {kind: 'FY', year: null, label: 'Full year'};
    return {kind: 'FY', year: yr, label: 'FY' + yr}; }
  if (/full[- ]year|for the year|annual/i.test(s)) return {kind: 'FY', year: releaseDate ? +releaseDate.slice(0, 4) : null, label: 'Full year'};
  return {kind: '?', label: 'Period not stated'};
}

// Outlook section of an earnings release: the guided items with ranges, plus the outlook sentences.
export function extractOutlook(text, releaseDate) {
  const t = text || '';
  // Outlook headings ("2026 Financial Outlook", "Fourth Quarter 2026 Guidance") each start a zone. A
  // headline bullet ("Raises full year 2026 outlook") is not one: its zone is the quarter's results.
  const heads = []; { let pos = 0;
    for (const l of t.split('\n')) { const h = l.replace(/[|•·\s]+/g, ' ').trim();
      if (h.length > 5 && h.length < 90 && /\b(outlook|guidance)\b/i.test(h) && !/[.;,]$/.test(h) && !/forward-looking|safe harbor|conference call|webcast/i.test(h)
        && !/^(?:[\w.&'’-]+\s+){0,3}?(raises?|raised|raising|reaffirms?|reiterates?|updates?|lowers?|narrows?|maintains?|provides?|issues?|introduces?|increases?|tightens?|confirms?)\b/i.test(h)) heads.push(pos);
      pos += l.length + 1; } }
  let i = t.search(/\b(outlook|guidance)\b/i);
  // Skip a forward-looking-statements boilerplate hit
  while (i >= 0 && /forward-looking|safe harbor/i.test(t.slice(Math.max(0, i - 200), i + 60))) { const j = t.slice(i + 8).search(/\b(outlook|guidance)\b/i); i = j < 0 ? -1 : i + 8 + j; }
  const zone = heads.length ? heads.slice(0, 4).map(h => t.slice(h, h + 3500)).join('\n')
    : i >= 0 ? t.slice(Math.max(0, i - 300), i + 3500) : t.slice(0, 6000);
  const ss = sentences(zone).filter(s => /outlook|guidance|expect|anticipate|forecast|project|target|reaffirm|raising|narrowing|updat/i.test(s) && !/forward-looking statements|safe harbor|risks and uncertainties/i.test(s));
  // Guidance tables ("… as follows:" then one row per metric): each row, read with the line (and the
  // heading above it) that introduced it, so its period and its "expect" wording come from there.
  const rows = [], opens = [];
  { const ls = zone.split('\n'); let intro = [], since = 99;
    for (const l of ls) {
      if (/outlook|guidance|expect|as follows|following/i.test(l) && !/forward-looking|safe harbor/i.test(l) && l.length > 15) {
        const head = l.length < 90 && !/[.:]\s*\|?\s*$/.test(l.trim());
        intro = head || since > 3 ? [l] : [...intro.slice(-1), l]; since = 0; continue; }
      if (++since > 25 || !intro.length) continue;
      const cl = l.replace(/\s*\|\s*/g, ' ').replace(/^[•·\s]+/, '').trim();
      if (cl.length < 8 || cl.length > 400 || !/[\d]/.test(cl)) continue;
      if (OPENINGS.test(cl)) { opens.push({s: cl, ctx: intro.join(' ')}); continue; }
      if (METRICS.some(([, , re]) => re.test(cl.slice(0, 60)))) rows.push({s: cl, ctx: intro.join(' ')});
    } }
  // The outlook heading nearest above a sentence ("Fourth Quarter 2026 Guidance"), for a sentence set against a quarter
  const headAbove = x => { const at = zone.indexOf(x.slice(0, 50)); if (at < 0) return '';
    return zone.slice(0, at).split('\n').reverse().map(l => l.replace(/[|•·\s]+/g, ' ').trim()).find(l => l.length > 5 && l.length < 90 && /\b(outlook|guidance)\b/i.test(l) && !/[.;,:]$/.test(l)) || ''; };
  const items = [];
  // Table rows first: they carry their period in the heading above them
  const cands = [...rows, ...ss.map(s => ({s, ctx: ''}))];
  for (const {s, ctx} of cands) {
    const held = /reaffirm|reiterat|maintain|unchanged|confirm/i.test(s + ' ' + ctx);
    // Split lists like "Net revenue of $966 to $976 million … Adjusted EBITDA of $117 to $119 million"
    const parts = s.split(/(?<!\b(?:adjusted|non-gaap|diluted|net|total|gaap)[\s-])(?=\b(?:net revenue|revenue|net sales|adjusted ebitda|ebitda|operating income|adjusted operating|free cash flow|diluted eps|adjusted eps|eps|earnings per share|capital expenditures|affo|normalized ffo|core ffo|ffo|net income)\b)/i);
    for (const p of parts) {
      // The metric named first wins; at the same place, the more specific one (list order)
      let m = null, at = 1e9; for (const x of METRICS) { const k = p.slice(0, 60).search(x[2]); if (k >= 0 && k < at) { m = x; at = k; } } if (!m) continue;
      // "Net income per share of $1.37 to $1.42" is a per-share figure, not net income in dollars
      if (m[0] === 'netIncome' && /per\s+(diluted\s+)?share/i.test(p.slice(0, 90))) m = ['eps', 'Net income per share'];
      const per = periodOf(p, s + ' ' + ctx + ' ' + zone.slice(0, 400), releaseDate, ctx, headAbove(s));
      const fwd = ctx || s;
      const r = m[0] === 'comps' ? null : p.match(RANGE);
      if (r) {
        const u = r[4] || r[2], lo = amount(r[1], r[2] || u), hi = amount(r[3], u);
        if (num(lo) && num(hi) && hi >= lo && hi > 0) { items.push({metric: m[0], label: m[1], low: lo, high: hi, unit: '$', period: per, held, text: s}); continue; }
      }
      const pr = pctRange(p.slice(0, 220));
      // Sales and comps ranges in % are growth; other % ranges need "margin" or growth wording
      const salesLike = m[0] === 'revenue' || m[0] === 'comps';
      if (pr && (salesLike || /margin|growth|grow|increase|decrease|decline/i.test(p.slice(0, 160)))) {
        const margin = !salesLike && /margin/i.test(p.slice(0, 80));
        const head = p.slice(0, p.search(/\d|\bflat\b/i) >= 0 ? p.search(/\d|\bflat\b/i) : 60);
        // "Net sales and comparable sales: flat to 0.5%" guides both
        const ms = salesLike && /\band\b/i.test(head) ? METRICS.filter(([k, , re]) => (k === 'revenue' || k === 'comps') && re.test(head)) : [m];
        for (const mm of ms) {
          const id = mm[0] === 'comps' ? 'comps' : mm[0] + (margin ? 'Margin' : 'Growth');
          const label = mm[0] === 'comps' ? 'Comparable sales' : margin ? mm[1].replace(/ income$/, '') + ' margin' : mm[1] + ' growth';
          items.push({metric: id, label, low: pr[0], high: pr[1], unit: '%', period: per, held, text: s});
        }
        continue;
      }
      if (m[0] === 'comps') continue;
      // A single figure counts only when guidance wording comes before it (not "… exceeding guidance")
      // and the sentence isn't reporting a result.
      const pt = p.match(POINT);
      const before = ctx ? ctx + ' ' + p.slice(0, pt?.index || 0) : s.slice(0, s.indexOf(p) + (pt?.index || 0));
      // "… GUIDANCE TO 10% Q2 EARNINGS PER SHARE OF $4.53 ROSE 11%": a quarter's result in a headline, not guidance
      const lead = s.slice(Math.max(0, s.indexOf(p) - 40), s.indexOf(p));
      const result = /\b(was|were|generated|delivered|reported|achieved|totaled|grew|increased|decreased|rose|fell|declined|climbed|jumped|came in)\b/i.test(p.slice(0, (pt?.index || 0) + 40))
        || /\b(Q[1-4]|(first|second|third|fourth)[\s-]quarter)\s*$/i.test(lead)
        // "Adjusted EBITDA of $43.6 million, a 1.2% increase compared to $43.1 million for the third quarter of 2024"
        || /^[^.;]{0,60}\b(?:increase|decrease|decline|improvement)\s+(?:compared|from|over|versus)\b|\bcompared (?:to|with)\s+(?:a\s+)?(?:loss of\s+)?\$/i.test(p.slice((pt?.index || 0) + (pt?.[0]?.length || 0)));
      if (pt && /expect|outlook|guidance|anticipate|forecast|target/i.test(before) && !result) { const v = amount(pt[1], pt[2]); if (num(v) && v > 0) items.push({metric: m[0], label: m[1], low: v, high: v, unit: '$', period: per, held, text: fwd === s ? s : ctx + ' ' + s}); }
    }
  }
  // Retailers and restaurants guide to new units: "350 to 370 new restaurant openings", "open 50 new stores"
  for (const {s, ctx} of [...opens, ...ss.filter(x => OPENINGS.test(x)).map(x => ({s: x, ctx: ''}))]) {
    const m = s.match(OPENINGS); if (!m) continue;
    const lo = +String(m[1] || m[4]).replace(/,/g, ''), hi = +String(m[2] || m[5] || m[1] || m[4]).replace(/,/g, '');
    if (!(lo > 0 && hi >= lo && hi < 5000)) continue;
    const what = (m[3] || m[6]).toLowerCase().replace(/s$/, '');
    items.push({metric: 'openings', label: `New ${what} openings`, low: lo, high: hi, unit: '#', period: periodOf(s, s + ' ' + ctx + ' ' + zone.slice(0, 400), releaseDate, ctx),
      held: /reaffirm|reiterat|maintain|unchanged|confirm/i.test(s + ' ' + ctx), text: s});
  }
  // One item per metric and period (first mention wins); an item with no period is dropped when the
  // same figure appears with one
  const seen = new Set();
  const known = new Set(items.filter(x => x.period.kind !== '?').map(x => x.metric + '|' + x.low + '|' + x.high));
  const uniq = items.filter(x => { if (x.period.kind === '?' && known.has(x.metric + '|' + x.low + '|' + x.high)) return false;
    const k = x.metric + x.period.label; if (seen.has(k)) return false; seen.add(k); return true; });
  return {items: uniq, sentences: ss.slice(0, 6)};
}

// Market size and share from a 10-K: sentences about the addressable market, the industry's size,
// and the company's share, with the dollar or unit size parsed where it can be.
export function extractMarket(text) {
  const ss = sentences(text || '');
  const out = [];
  const seen = new Set();
  for (const s of ss) {
    if (!/addressable|market opportunity|market share|share of the (?:\w+ )?market|total (?:u\.s\. |global |worldwide )?market|market (?:size|is estimated|was estimated|represents)|industry (?:is|was|represents|generated|totaled)|(?:billion|trillion)[- ](?:dollar )?(?:market|industry|opportunity)|spend(?:ing)? (?:on|in) .* (?:billion|trillion)/i.test(s)) continue;
    if (/forward-looking|could adversely|may not|risk factors?/i.test(s) && !/addressable|market share/i.test(s)) continue;
    const key = s.slice(0, 80); if (seen.has(key)) continue; seen.add(key);
    const d = s.match(/\$\s?([\d,]+(?:\.\d+)?)\s*(trillion|billion|million)/i);
    const u = s.match(/([\d,]+(?:\.\d+)?)\s*(million|billion)\s+(?:used |new |u\.s\. )?(?:\w+ ){0,3}(transactions|units|vehicles|customers|consumers|people|households|users|patients|subscribers|cars|homes|businesses)/i);
    const share = s.match(/market share (?:of )?(?:only )?(?:approximately |about |roughly |nearly |less than |over )?([\d.]+)\s*%|([\d.]+)\s*%\s+(?:market share|share of)/i);
    const yr = s.match(/\b(?:in|for|by|of)\s+(20\d\d)\b/);
    out.push({text: s, usd: d ? amount(d[1], d[2]) : null, units: u ? {n: amount(u[1], u[2]), what: u[3].toLowerCase()} : null,
      share: share ? +(share[1] || share[2]) / 100 : null, year: yr ? +yr[1] : null,
      tam: /addressable|market opportunity|market size|total .*market/i.test(s)});
  }
  // Most useful first: stated sizes and shares, then TAM wording
  const score = x => (x.usd ? 3 : 0) + (x.units ? 2 : 0) + (x.share != null ? 3 : 0) + (x.tam ? 1 : 0);
  return out.sort((a, b) => score(b) - score(a)).slice(0, 6);
}

// One Form 4 (raw XML): open-market buys (P) and sells (S) of common stock.
export function parseForm4(xml) {
  if (!xml || !/<ownershipDocument/i.test(xml)) return null;
  const tag = (b, t) => { const m = b.match(new RegExp(`<${t}>\\s*(?:<value>)?\\s*([^<]*?)\\s*(?:</value>)?\\s*</${t}>`, 'i')); return m ? m[1].trim() : ''; };
  const owner = tag(xml, 'rptOwnerName');
  const rel = xml.match(/<reportingOwnerRelationship>([\s\S]*?)<\/reportingOwnerRelationship>/i)?.[1] || '';
  const role = tag(rel, 'officerTitle') || (/<isDirector>\s*(1|true)/i.test(rel) ? 'Director' : /<isTenPercentOwner>\s*(1|true)/i.test(rel) ? '10% owner' : 'Insider');
  const plan = /<aff10b5One>\s*(1|true)/i.test(xml);
  // Dates on which this filing exercised or converted options (code M, C or X): an open-market sale that day
  // is the sell side of an exercise, flagged ex so the chart can leave it out with the exercise itself.
  const exDays = new Set();
  for (const m of xml.matchAll(/<(?:non)?[dD]erivativeTransaction>([\s\S]*?)<\/(?:non)?[dD]erivativeTransaction>/g)) {
    if (/^[MCX]$/.test(tag(m[1], 'transactionCode'))) exDays.add(tag(m[1], 'transactionDate').slice(0, 10)); }
  const tx = [];
  for (const m of xml.matchAll(/<nonDerivativeTransaction>([\s\S]*?)<\/nonDerivativeTransaction>/gi)) {
    const b = m[1], code = tag(b, 'transactionCode');
    if (code !== 'P' && code !== 'S') continue;
    const sh = +tag(b, 'transactionShares'), px = +tag(b, 'transactionPricePerShare'), d = tag(b, 'transactionDate');
    if (!(sh > 0) || !/^\d{4}-\d\d-\d\d/.test(d)) continue;
    tx.push({d: d.slice(0, 10), c: code, sh, px: px > 0 ? px : null, own: owner, role, plan, ...(code === 'S' && exDays.has(d.slice(0, 10)) ? {ex: true} : {})});
  }
  return tx;
}

// Insider buys and sells in buckets across a date range (for the bars under the price chart).
export function insiderBuckets(txs, t0, t1, n = 40) {
  const w = (t1 - t0) / n, out = Array.from({length: n}, (_, i) => ({t: t0 + i * w, buy: 0, sell: 0, nb: 0, ns: 0}));
  let buy = 0, sell = 0, nb = 0, ns = 0, exS = 0, nex = 0;
  for (const x of txs || []) {
    const t = Date.parse(x.d + 'T12:00:00Z'); if (!(t >= t0 && t <= t1)) continue;
    if (x.ex) { exS += x.sh * (x.px || 0); nex++; continue; }   // sale of shares from a same-day option exercise
    const i = Math.min(n - 1, Math.floor((t - t0) / w)), v = x.sh * (x.px || 0);
    if (x.c === 'P') { out[i].buy += v; out[i].nb++; buy += v; nb++; } else { out[i].sell += v; out[i].ns++; sell += v; ns++; }
  }
  return {bins: out, buy, sell, nb, ns, exS, nex};
}
