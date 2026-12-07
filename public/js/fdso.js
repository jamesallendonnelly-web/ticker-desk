// Fully diluted shares outstanding (FDSO), built from scratch from the latest 10-Q or 10-K.
// Pure functions (no DOM, no fetch), so node tests run the same code as the page.
//
// The build:
//   basic shares of the traded class (cover page count, the latest date the company gives)
// + other share classes, each at its conversion rate into the traded class
// + options, by the treasury method at today's price
// + RSUs and PSUs not yet vested
// + warrants, by the treasury method
// + convertible notes that are in the money, as if converted
// It is checked against the company's own diluted weighted-average count for the latest period.
//
// The cover-page counts by class, conversion rates and convertible notes are tagged with XBRL
// dimensions, which SEC's companyfacts file leaves out, so they're read from the filing's own
// inline XBRL (parseIx). Option and RSU counts come from companyfacts.

const num = v => typeof v === 'number' && isFinite(v);
const DAY = 86400000;

// Inline XBRL (the facts embedded in a 10-Q / 10-K .htm). Returns only what the share build and the
// per-class EPS fill need, so the saved copy stays small.
export const SHARE_TAGS = /SharesOutstanding|ConversionRatio|ConversionRate|ExchangeRatio|WeightedAverageNumberOf|EarningsPerShare|IncrementalCommonShares|DebtInstrumentConvertible|DebtInstrumentFaceAmount|ConvertibleNotesPayable|OptionsOutstanding|NonvestedNumber|ClassOfWarrantOrRight|StockSplit/i;
export function parseIx(html, want = SHARE_TAGS, textWant = null) {
  if (!html || !/ix:nonFraction/i.test(html)) return null;
  const ctx = {};
  for (const m of html.matchAll(/<xbrli:context\b[^>]*\bid="([^"]+)"[^>]*>([\s\S]*?)<\/xbrli:context>/gi)) {
    const b = m[2], dims = {};
    for (const d of b.matchAll(/<xbrldi:explicitMember[^>]*dimension="([^"]+)"[^>]*>\s*([^<\s]+)\s*</gi)) dims[d[1].split(':').pop()] = d[2].split(':').pop();
    const t = tag => (b.match(new RegExp(`<xbrli:${tag}>\\s*([^<\\s]+)\\s*<`, 'i')) || [])[1] || null;
    ctx[m[1]] = {start: t('startDate'), end: t('endDate') || t('instant'), instant: !!t('instant'), dims, typed: /typedMember/i.test(b)};
  }
  const facts = [];
  for (const m of html.matchAll(/<ix:nonFraction\b([^>]*)>([\s\S]*?)<\/ix:nonFraction>/gi)) {
    const a = m[1], at = n => (a.match(new RegExp(`\\b${n}="([^"]*)"`, 'i')) || [])[1];
    const name = at('name') || ''; if (!want.test(name)) continue;
    const c = ctx[at('contextRef')]; if (!c || c.typed) continue;
    let raw = m[2].replace(/<[^>]+>/g, '').trim();
    let v;
    if (/^(—|–|-|&#8212;|&#8211;|nil)?$/i.test(raw) || /xsi:nil="true"/i.test(a)) v = 0;
    else { v = +raw.replace(/[,\s$]/g, ''); if (!num(v)) continue; }
    const scale = +(at('scale') || 0); v *= 10 ** scale; if (at('sign') === '-') v = -v;
    facts.push({n: name.split(':').pop(), ns: name.split(':')[0], v, s: c.start, e: c.end, i: c.instant, d: c.dims, u: at('unitRef') || null});
  }
  // Trading symbols with their share class (dei:TradingSymbol is a text fact)
  const symbols = [];
  for (const m of html.matchAll(/<ix:nonNumeric\b([^>]*name="dei:TradingSymbol"[^>]*)>([\s\S]*?)<\/ix:nonNumeric>/gi)) {
    const c = ctx[(m[1].match(/contextRef="([^"]*)"/i) || [])[1]];
    symbols.push({sym: m[2].replace(/<[^>]+>/g, '').trim().toUpperCase(), cls: c?.dims?.StatementClassOfStockAxis || null});
  }
  // Other text facts the caller asked for (e.g. the CEO's name in a proxy)
  const texts = [];
  if (textWant) for (const m of html.matchAll(/<ix:nonNumeric\b([^>]*)>([\s\S]*?)<\/ix:nonNumeric>/gi)) {
    const name = (m[1].match(/\bname="([^"]*)"/i) || [])[1] || ''; if (!textWant.test(name)) continue;
    const c = ctx[(m[1].match(/contextRef="([^"]*)"/i) || [])[1]]; if (!c) continue;
    texts.push({n: name.split(':').pop(), v: m[2].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 300), s: c.start, e: c.end, d: c.dims});
  }
  return {facts, symbols, texts};
}

const clsOf = f => f.d.StatementClassOfStockAxis || null;
const onlyDims = (f, allowed) => Object.keys(f.d).every(k => allowed.includes(k));
const days = f => f.s ? (Date.parse(f.e) - Date.parse(f.s)) / DAY + 1 : 0;

// Latest companyfacts value of a us-gaap tag (undimensioned), with its date.
function latestFact(facts, tag, unit = 'shares') {
  const u = facts?.['us-gaap']?.[tag]?.units?.[unit] || [];
  let best = null;
  for (const e of u) if (num(e.val) && (!best || e.end > best.end || (e.end === best.end && (e.filed || '') > (best.filed || '')))) best = e;
  return best ? {v: best.val, date: best.end} : null;
}

// Everything the build needs that doesn't depend on the price. Saved with the company.
export function capitalFacts(ix, facts, sym, filing) {
  if (!ix) return null;
  const F = ix.facts;
  // Cover-page counts by class, at the latest date given
  const cover = F.filter(f => f.n === 'EntityCommonStockSharesOutstanding' && onlyDims(f, ['StatementClassOfStockAxis']));
  const coverDate = cover.reduce((m, f) => f.e > m ? f.e : m, '');
  const byClass = new Map();
  for (const f of cover) if (f.e === coverDate) byClass.set(clsOf(f) || 'Common', f.v);
  if (!byClass.size) return null;
  // Traded class: the class whose trading symbol is this ticker; else Class A; else the largest.
  const S = sym.toUpperCase(), alt = S.replace(/[.\-]/g, '');
  const symHit = ix.symbols.find(x => x.sym === S || x.sym.replace(/[.\-]/g, '') === alt);
  let traded = symHit?.cls && byClass.has(symHit.cls) ? symHit.cls : null;
  if (!traded && byClass.size === 1) traded = [...byClass.keys()][0];
  if (!traded) traded = [...byClass.keys()].find(k => /ClassA(Member)?$|ClassA[A-Z]/i.test(k) && !/ClassA\d/.test(k)) || [...byClass.entries()].sort((a, b) => b[1] - a[1])[0][0];
  // Conversion rates into the traded class, tagged by class
  const ratios = {};
  for (const f of F) {
    if (!/Conversion(Ratio|Rate)|ExchangeRatio/i.test(f.n) || /Split/i.test(f.n)) continue;
    const c = clsOf(f); if (!c || c === traded || !byClass.has(c) || !onlyDims(f, ['StatementClassOfStockAxis'])) continue;
    if (!(f.v > 0 && f.v <= 1000)) continue;
    if (!ratios[c] || f.e > ratios[c].date) ratios[c] = {v: f.v, date: f.e, tag: f.n};
  }
  // The company's own counts for the latest period (traded class, or no class dimension)
  const own = name => {
    const c = F.filter(f => f.n === name && (clsOf(f) === traded || !clsOf(f)) && onlyDims(f, ['StatementClassOfStockAxis']) && !f.i);
    if (!c.length) return null;
    const end = c.reduce((m, f) => f.e > m ? f.e : m, '');
    const latest = c.filter(f => f.e === end).sort((a, b) => days(a) - days(b));
    const pref = latest.find(f => clsOf(f) === traded) || latest[0];
    return {v: pref.v, start: pref.s, end: pref.e};
  };
  const diluted = own('WeightedAverageNumberOfDilutedSharesOutstanding');
  const basic = own('WeightedAverageNumberOfSharesOutstandingBasic');
  const incr = diluted ? F.filter(f => /^IncrementalCommonShares/.test(f.n) && f.e === diluted.end && f.s === diluted.start && onlyDims(f, ['StatementClassOfStockAxis', 'AwardTypeAxis', 'AntidilutiveSecuritiesExcludedFromComputationOfEarningsPerShareByAntidilutiveSecuritiesAxis']) && (!clsOf(f) || clsOf(f) === traded)) : [];
  // Sum award types once each (skip a total that repeats the parts)
  const incrBy = new Map(); for (const f of incr) incrBy.set(f.n + '|' + (f.d.AwardTypeAxis || ''), f.v);
  const parts = [...incrBy.entries()].filter(([k]) => !k.endsWith('|')), totals = [...incrBy.entries()].filter(([k]) => k.endsWith('|'));
  const incremental = parts.length ? parts.reduce((s, [, v]) => s + v, 0) : totals.reduce((s, [, v]) => s + v, 0);
  const perClassEps = F.some(f => /WeightedAverageNumberOfDilutedSharesOutstanding/.test(f.n) && clsOf(f));
  // Convertible notes: conversion price and size by debt instrument
  const notes = new Map();
  for (const f of F) {
    if (!/DebtInstrumentConvertibleConversionPrice|DebtInstrumentConvertibleNumberOfEquityInstruments|DebtInstrumentFaceAmount/.test(f.n)) continue;
    const id = f.d.DebtInstrumentAxis; if (!id || !onlyDims(f, ['DebtInstrumentAxis', 'LongtermDebtTypeAxis', 'ShortTermDebtTypeAxis'])) continue;
    const n = notes.get(id) || {id}; const k = /Price/.test(f.n) ? 'price' : /NumberOf/.test(f.n) ? 'shares' : 'face';
    if (!(n[k + 'Date'] && n[k + 'Date'] > f.e)) { n[k] = f.v; n[k + 'Date'] = f.e; }
    notes.set(id, n);
  }
  const converts = [...notes.values()].filter(n => n.price > 0 && (n.shares > 0 || n.face > 0))
    .map(n => ({id: n.id, price: n.price, shares: n.shares > 0 ? n.shares : n.face / n.price, face: n.face || null}));
  // Options, RSUs and warrants: companyfacts (usually tagged once a year in the 10-K)
  const cf = tag => latestFact(facts, tag);
  const options = cf('ShareBasedCompensationArrangementByShareBasedPaymentAwardOptionsOutstandingNumber');
  const strike = latestFact(facts, 'ShareBasedCompensationArrangementByShareBasedPaymentAwardOptionsOutstandingWeightedAverageExercisePrice', 'USD/shares');
  const rsu = cf('ShareBasedCompensationArrangementByShareBasedPaymentAwardEquityInstrumentsOtherThanOptionsNonvestedNumber');
  const warrants = cf('ClassOfWarrantOrRightOutstanding');
  const wStrike = latestFact(facts, 'ClassOfWarrantOrRightExercisePriceOfWarrantsOrRights1', 'USD/shares') || latestFact(facts, 'ClassOfWarrantOrRightExercisePriceOfWarrantsOrRights', 'USD/shares');
  return {form: filing?.form || null, filed: filing?.date || null, url: filing?.url || null, coverDate, traded,
    classes: [...byClass.entries()].map(([c, v]) => ({cls: c, shares: v})), ratios, diluted, basic, incremental, perClassEps,
    converts, options, strike, rsu, warrants, wStrike};
}

// Conversion rates between share classes from a filing's text, where they aren't tagged ("Each share of Class A
// common stock is convertible, at the option of the holder, into 1,500 shares of Class B common stock")
const WORDN = {one: 1, two: 2, three: 3, four: 4, five: 5, ten: 10};
export function classRatiosFromText(text) {
  const out = [];
  for (const m of String(text || '').matchAll(/Each (?:outstanding )?share of Class ([A-Z])\b[^.]{0,60}?(?:is|are|shall be|may be) convertible[^.]{0,80}?into ([\d,.]+|one|two|three|four|five|ten) (?:fully paid[^.]{0,30}?)?shares? of Class ([A-Z])\b/gi)) {
    const v = WORDN[m[2].toLowerCase()] ?? +m[2].replace(/,/g, '');
    if (v > 0 && v <= 100000 && m[1].toUpperCase() !== m[3].toUpperCase()) out.push({from: m[1].toUpperCase(), to: m[3].toUpperCase(), v, text: m[0].slice(0, 240)});
  }
  return out;
}
// Fill a class's rate into the traded class from the text when the filing tags none
export function withTextRatios(cap, text, date) {
  if (!cap?.classes?.length || !text) return cap;
  const letter = c => (String(c || '').match(/Class([A-Z])(?:Member)?$/) || [])[1] || null, to = letter(cap.traded);
  if (!to) return cap;
  const rs = classRatiosFromText(text), ratios = {...(cap.ratios || {})};
  for (const c of cap.classes) {
    const from = letter(c.cls); if (!from || c.cls === cap.traded || ratios[c.cls]) continue;
    const r = rs.find(x => x.from === from && x.to === to); if (r) ratios[c.cls] = {v: r.v, date, tag: 'text', text: r.text};
  }
  return {...cap, ratios};
}
export const className = c => !c || c === 'Common' ? 'Common stock' : c.replace(/Member$/, '').replace(/^CommonClass/, 'Class ').replace(/^Common/, '').replace(/([a-z])([A-Z])/g, '$1 $2').trim();

// The build at a given price. Returns {total, rows, check} or null.
export function buildFdso(cap, price, asOf = Date.now()) {
  if (!cap || !cap.classes?.length) return null;
  const rows = [], flags = [];
  const trad = cap.classes.find(c => c.cls === cap.traded) || cap.classes[0];
  rows.push({label: `${className(trad.cls)} outstanding`, shares: trad.shares, note: `cover page, ${cap.coverDate}`});
  let total = trad.shares;
  const others = cap.classes.filter(c => c !== trad && c.shares > 0);
  // Conversion of other classes. Known rates first; for classes without a tagged rate, the company's
  // own as-converted count (diluted − basic − equity-award shares) when it reports EPS by class and
  // that differs a lot from 1:1; otherwise 1:1.
  const known = others.filter(c => cap.ratios[c.cls]);
  const unknown = others.filter(c => !cap.ratios[c.cls]);
  for (const c of known) { const r = cap.ratios[c.cls].v, s = c.shares * r; rows.push({label: `${className(c.cls)} × ${fmtR(r)} conversion`, shares: s, note: `${fmtM(c.shares)} shares, ${cap.ratios[c.cls].tag === 'text' ? 'rate stated in the filing: ' + cap.ratios[c.cls].text : 'rate tagged in the filing'}`}); total += s; }
  if (unknown.length) {
    const atPar = unknown.reduce((s, c) => s + c.shares, 0);
    const implied = cap.diluted && cap.basic ? cap.diluted.v - cap.basic.v - (cap.incremental || 0) - known.reduce((s, c) => s + c.shares * cap.ratios[c.cls].v, 0) : null;
    const names = unknown.map(c => className(c.cls)).join(', ');
    if (cap.perClassEps && num(implied) && implied > 0 && Math.abs(implied / atPar - 1) > 0.2) {
      rows.push({label: `${names}, as converted`, shares: implied, note: `the company's own as-converted count (diluted − basic − award shares, ${cap.diluted.end}); ${fmtM(atPar)} shares before conversion`});
      total += implied;
    } else {
      rows.push({label: `${names} (1:1)`, shares: atPar, note: 'no conversion rate tagged, so counted one for one'});
      total += atPar;
      if (unknown.length && cap.perClassEps) flags.push('Other share classes are counted one for one because no conversion rate is tagged.');
    }
  }
  const stale = d => !d || (asOf - Date.parse(d)) / DAY > 460;
  let awards = 0;
  if (cap.options && !stale(cap.options.date) && cap.options.v > 0) {
    const k = cap.strike && !stale(cap.strike.date) ? cap.strike.v : null;
    if (num(k) && num(price) && price > 0) {
      const s = price > k ? cap.options.v * (1 - k / price) : 0;
      rows.push({label: 'Options (treasury method)', shares: s, note: `${fmtM(cap.options.v)} at a $${k.toFixed(2)} average strike, ${cap.options.date}`}); awards += s;
    }
  }
  if (cap.rsu && !stale(cap.rsu.date) && cap.rsu.v > 0) { rows.push({label: 'RSUs and PSUs unvested', shares: cap.rsu.v, note: cap.rsu.date}); awards += cap.rsu.v; }
  if (!awards && cap.incremental > 0) { rows.push({label: 'Equity awards (company\'s treasury-method count)', shares: cap.incremental, note: `${cap.diluted.start} to ${cap.diluted.end}`}); awards += cap.incremental; }
  total += awards;
  if (cap.warrants && !stale(cap.warrants.date) && cap.warrants.v > 0 && cap.wStrike && num(price)) {
    const k = cap.wStrike.v, s = price > k ? cap.warrants.v * (1 - k / price) : 0;
    rows.push({label: 'Warrants (treasury method)', shares: s, note: `${fmtM(cap.warrants.v)} at $${k.toFixed(2)}, ${cap.warrants.date}`}); total += s;
  }
  for (const n of cap.converts || []) {
    const itm = num(price) && price >= n.price;
    rows.push({label: `Convertible ${n.id.replace(/Member$/, '').replace(/([a-z])([A-Z0-9])/g, '$1 $2')}`, shares: itm ? n.shares : 0,
      note: `${fmtM(n.shares)} shares at a $${n.price.toFixed(2)} conversion price, ${itm ? 'in the money' : 'out of the money, so excluded'}`});
    if (itm) total += n.shares;
  }
  // shares from the other classes (Up-C LLC units and the like), which many companies leave out of diluted EPS
  const otherShares = rows.filter(r => !/outstanding$|Options|RSUs|Equity awards|Warrants|^Convertible/.test(r.label)).reduce((s, r) => s + r.shares, 0);
  const check = cap.diluted ? {reported: cap.diluted.v, period: `${cap.diluted.start} to ${cap.diluted.end}`, diff: total / cap.diluted.v - 1,
    ...(otherShares > 0 ? {otherShares, diffExOther: (total - otherShares) / cap.diluted.v - 1} : {})} : null;
  if (check && Math.abs(check.diff) > 0.1 && num(check.diffExOther) && Math.abs(check.diffExOther) <= 0.1) check.explained = 'other classes';
  else if (check && Math.abs(check.diff) > 0.1) flags.push(`Built count is ${(check.diff * 100).toFixed(0)}% ${check.diff > 0 ? 'above' : 'below'} the company's diluted count for ${check.period}. Usual reasons: share classes or LLC units the company leaves out of diluted EPS as anti-dilutive, or buybacks and issuance since.`);
  return {total, rows, check, flags, date: cap.coverDate, form: cap.form, filed: cap.filed, url: cap.url};
}
const fmtM = v => { const a = Math.abs(v); return a >= 1e9 ? (a / 1e9).toFixed(a < 1e10 ? 1 : 0) + 'B' : a >= 1e6 ? (a / 1e6).toFixed(a < 1e7 ? 1 : 0) + 'M' : Math.round(a / 1e3) + 'K'; };
const fmtR = r => r >= 10 ? r.toFixed(0) : r.toFixed(r < 1 ? 4 : 3).replace(/0+$/, '').replace(/\.$/, '');

// Fill per-share history the company only tags by share class (diluted EPS and weighted shares
// of the traded class), where companyfacts has nothing undimensioned. Mutates stm.data.
export function fillClassPerShare(stm, ix, traded) {
  if (!stm || !ix || !traded) return 0;
  let n = 0;
  const map = {EarningsPerShareDiluted: 'epsDiluted', EarningsPerShareBasic: 'epsBasic', WeightedAverageNumberOfDilutedSharesOutstanding: 'sharesDiluted', WeightedAverageNumberOfSharesOutstandingBasic: 'sharesBasic'};
  const near = (a, b, t) => Math.abs(Date.parse(a) - Date.parse(b)) <= t * DAY;
  for (const f of ix.facts) {
    const line = map[f.n]; if (!line || f.i || clsOf(f) !== traded || !onlyDims(f, ['StatementClassOfStockAxis'])) continue;
    const d = days(f);
    const per = d > 350 ? stm.annual.find(a => near(a.end, f.e, 10) && near(a.start, f.s, 10)) : d > 75 && d < 105 ? stm.quarters.find(q => near(q.end, f.e, 10)) : null;
    if (!per) continue;
    const row = stm.data[line] = stm.data[line] || {};
    if (row[per.key] && num(row[per.key].v)) continue;
    row[per.key] = {v: f.v}; n++;
  }
  return n;
}
