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

// Ownership filings about a company (Schedule 13D and 13G, filed by holders): whether the company's own filing list
// (data.sec.gov submissions) carries them, under which form names, and what one looks like. "O" lines.
for (const [sym, cik] of [['AMZN', 1018724], ['KSS', 885639], ['CVNA', 1690820], ['PLBY', 1803914], ['JBI', 1839839]]) {
  try {
    await sleep(300);
    const r = await fetch(`https://data.sec.gov/submissions/CIK${String(cik).padStart(10, '0')}.json`, {headers: H}); if (!r.ok) throw new Error('http ' + r.status);
    const j = await r.json(), rc = j.filings.recent, hits = [];
    rc.form.forEach((f, i) => { if (/13D|13G/i.test(f)) hits.push({f, d: rc.filingDate[i], acc: rc.accessionNumber[i], doc: rc.primaryDocument[i], desc: rc.primaryDocDescription[i]}); });
    const kinds = {}; for (const h of hits) kinds[h.f] = (kinds[h.f] || 0) + 1;
    console.log('O', sym, 'recent', rc.form.length, 'ownership', hits.length, JSON.stringify(kinds), 'from', hits.at(-1)?.d, 'files', (j.filings.files || []).length);
    for (const h of hits.slice(0, 3)) console.log('O', sym, h.f, h.d, h.acc, h.doc, h.desc);
    const h = hits[0];
    if (h) {
      await sleep(300);
      const x = await fetch(`https://www.sec.gov/Archives/edgar/data/${cik}/${h.acc.replace(/-/g, '')}/${h.doc}`, {headers: H});
      const t = (await x.text()).replace(/\s+/g, ' ');
      console.log('O', sym, 'doc', x.status, t.length, t.slice(0, 1800));
      await sleep(300);
      const ix = await fetch(`https://www.sec.gov/Archives/edgar/data/${cik}/${h.acc.replace(/-/g, '')}/${h.acc}-index.htm`, {headers: H});
      const it = (await ix.text()).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
      console.log('O', sym, 'index', ix.status, it.slice(it.indexOf('Filed by') - 10, it.indexOf('Filed by') + 500));
    }
  } catch (e) { console.log('O', sym, 'ERR', e.message); }
}
