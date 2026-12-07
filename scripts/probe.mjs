// Prints what live sources look like (also ownership filings about a company, "O" lines), so parsers can be checked against them. Read-only.
// Now: the outlook section of a few recent earnings releases (public SEC filings) beside what the site reads from
// it, for the hand spot-check of guidance (docs/spotcheck.md). Prints "L <ticker> <line>" for the release's outlook
// lines, "K <ticker> <line>" for its KPI lines and "R <ticker> <metric> <low> <high> <period>" for each figure read.
import {htmlToText, extractOutlook} from '../public/js/text.js';
const UA = process.env.SEC_UA || 'TickerDesk personal research';
const H = {'User-Agent': UA, 'Accept-Encoding': 'gzip, deflate'};
const sleep = ms => new Promise(r => setTimeout(r, ms));
const RELEASES = [
  ['AMZN', '2026-10-29', 'https://www.sec.gov/Archives/edgar/data/1018724/000101872426000038/amzn-20260930xex991.htm'],
  ['WRBY', '2026-11-05', 'https://www.sec.gov/Archives/edgar/data/1504776/000150477626000022/warbyparkerincearningsrele.htm'],
  ['KSS', '2026-11-24', 'https://www.sec.gov/Archives/edgar/data/885639/000119312526473133/d168523dex991.htm'],
  ['CVNA', '2026-10-28', 'https://www.sec.gov/Archives/edgar/data/1690820/000169082026000066/ex99_1q32026.htm'],
];
for (const [sym, date, url] of RELEASES) {
  try {
    await sleep(400);
    const r = await fetch(url, {headers: H}); if (!r.ok) throw new Error('http ' + r.status);
    const text = htmlToText(await r.text()), lines = text.split('\n').map(l => l.replace(/\s+/g, ' ').trim()).filter(Boolean);
    // the outlook section: from each line naming outlook or guidance (not the safe-harbor boilerplate), the next 14 lines
    const keep = new Set();
    lines.forEach((l, i) => { if (/\b(outlook|guidance)\b/i.test(l) && !/forward-looking|safe harbor/i.test(l)) for (let k = i; k < Math.min(lines.length, i + 14); k++) keep.add(k); });
    for (const i of [...keep].sort((a, b) => a - b).slice(0, 60)) console.log('L', sym, lines[i].slice(0, 400));
    // retail KPI lines (comparable sales, store counts), for the KPI spot-check
    for (const l of lines.filter(l => /comparable sales|ending Q\d with|stores? (?:as of|at (?:the )?(?:end|quarter))|operat\w+ [\d,]+ (?:stores|restaurants)/i.test(l)).slice(0, 8)) console.log('K', sym, l.slice(0, 300));
    for (const it of extractOutlook(text, date).items) console.log('R', sym, it.metric, it.low, it.high, it.unit, it.period.label);
    console.log('END', sym);
  } catch (e) { console.log('ERR', sym, e.message); }
}

// Ownership filings about a company: the raw XML of a structured Schedule 13G and 13D (primary_doc.xml), every
// element with text, so the parser can be written against it. "X" lines.
for (const [sym, cik, acc] of [['KSS', 885639, '0000354204-26-001082'], ['PLBY', 1803914, '0002044274-26-000006'], ['CVNA', 1690820, '0001193125-26-445725'], ['AMZN', 1018724, '0001104659-26-126255']]) {
  try {
    await sleep(300);
    const r = await fetch(`https://www.sec.gov/Archives/edgar/data/${cik}/${acc.replace(/-/g, '')}/primary_doc.xml`, {headers: H});
    const t = await r.text();
    console.log('X', sym, acc, r.status, t.length);
    const re = /<([A-Za-z0-9:]+)[^>]*>([^<]{1,300})<\/\1>/g; let m, n = 0;
    while ((m = re.exec(t)) && n++ < 120) if (m[2].trim()) console.log('X', sym, m[1], '=', m[2].trim().slice(0, 200));
  } catch (e) { console.log('X', sym, 'ERR', e.message); }
}
