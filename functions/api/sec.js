// GET /api/sec?f=tickers                  SEC ticker -> CIK list (company_tickers_exchange.json)
// GET /api/sec?f=facts&cik=320193         XBRL company facts (every number tagged in 10-Ks and 10-Qs)
// GET /api/sec?f=subs&cik=320193          filings list and company profile (SIC, fiscal year end)
// GET /api/sec?f=subsfile&cik=…&name=CIK…-submissions-001.json   an older page of the filings list
// GET /api/sec?f=idx&cik=320193&acc=…     one filing's index page (lists its exhibits: press releases,
//                                         shareholder letters, investor presentations)
// GET /api/sec?f=dir&cik=320193&acc=…     one filing's file list
// GET /api/sec?f=doc&cik=320193&acc=…&doc=x.htm   one document of a filing (10-Q/10-K text and
//                                         inline XBRL, earnings release, Form 4 XML); edge cache only
// Everything is saved (lib/store.js) so companies opened before load quickly; add &fresh=1 to refetch.
// SEC asks automated clients to name themselves and give a contact, hence the User-Agent.
import {stored, grab, head} from '../../lib/store.js';
import {json} from '../../lib/proxy.js';

const SEC_UA = 'TickerDesk personal research chucktheanalyst@gmail.com';
const isJSON = b => head(b, 1) === '{';

export async function onRequestGet(ctx) {
  const u = new URL(ctx.request.url), p = u.searchParams, f = p.get('f');
  const headers = {'User-Agent': ctx.env.SEC_UA || SEC_UA, 'Accept-Encoding': 'gzip, deflate'};
  if (f === 'tickers') return stored(ctx, 'sec:tickers', 86400,
    () => grab('https://www.sec.gov/files/company_tickers_exchange.json', headers, isJSON, 'SEC'));
  const cik = (p.get('cik') || '').replace(/^0+/, '');
  if (!/^\d{1,10}$/.test(cik)) return json({error: 'bad cik'}, 400);
  const c10 = cik.padStart(10, '0');
  if (f === 'facts') return stored(ctx, 'sec:facts:' + cik, 12 * 3600,
    () => grab(`https://data.sec.gov/api/xbrl/companyfacts/CIK${c10}.json`, headers, isJSON, 'SEC'));
  if (f === 'subs') return stored(ctx, 'sec:subs:' + cik, 3 * 3600,
    () => grab(`https://data.sec.gov/submissions/CIK${c10}.json`, headers, isJSON, 'SEC'));
  if (f === 'subsfile') {   // an older page of the filings list, for companies that file a lot (banks' note offerings)
    const name = p.get('name') || '';
    if (!new RegExp(`^CIK${c10}-submissions-\\d{3}\\.json$`).test(name)) return json({error: 'bad name'}, 400);
    return stored(ctx, 'sec:subsfile:' + name, 7 * 86400,
      () => grab(`https://data.sec.gov/submissions/${name}`, headers, isJSON, 'SEC'), {edge: true});
  }
  if (f === 'idx') {
    const acc = p.get('acc') || '';
    if (!/^\d{10}-\d{2}-\d{6}$/.test(acc)) return json({error: 'bad acc'}, 400);
    // A filing never changes once made: its index is kept, never refetched, in the edge cache.
    return stored(ctx, 'sec:idx:' + acc, 365 * 86400,
      () => grab(`https://www.sec.gov/Archives/edgar/data/${cik}/${acc.replace(/-/g, '')}/${acc}-index.htm`, headers,
        b => /<html/i.test(head(b, 400)), 'SEC', 'text/html; charset=utf-8'), {edge: true, immutable: true});
  }
  if (f === 'dir') {   // a filing's file list (index.json), to find the annual report when it's an exhibit
    const acc = p.get('acc') || '';
    if (!/^\d{10}-\d{2}-\d{6}$/.test(acc)) return json({error: 'bad acc'}, 400);
    return stored(ctx, 'sec:dir:' + acc, 365 * 86400,
      () => grab(`https://www.sec.gov/Archives/edgar/data/${cik}/${acc.replace(/-/g, '')}/index.json`, headers, isJSON, 'SEC'), {edge: true, immutable: true});
  }
  if (f === 'doc') {
    const acc = p.get('acc') || '', doc = p.get('doc') || '';
    if (!/^\d{10}-\d{2}-\d{6}$/.test(acc) || !/^[A-Za-z0-9][A-Za-z0-9_.\-]{0,120}\.(htm|html|xml|txt)$/i.test(doc)) return json({error: 'bad params'}, 400);
    const xml = /\.xml$/i.test(doc);
    return stored(ctx, `sec:doc:${acc}:${doc}`, 365 * 86400,
      () => grab(`https://www.sec.gov/Archives/edgar/data/${cik}/${acc.replace(/-/g, '')}/${doc}`, headers,
        b => b.byteLength > 50, 'SEC', xml ? 'application/xml; charset=utf-8' : 'text/html; charset=utf-8'), {edge: true, immutable: true});
  }
  return json({error: 'unknown f'}, 400);
}
