// For scripts run on GitHub: answers the app's /api/sec calls straight from SEC (rate limited, with the
// SEC_UA user agent), so the site's own loaders can run outside the browser and outside the site's sign-in.
const UA = process.env.SEC_UA || 'TickerDesk personal research';
const real = globalThis.fetch;
let last = 0;
const sec = async url => {
  const w = Math.max(0, last + 130 - Date.now()); last = Date.now() + w; await new Promise(r => setTimeout(r, w));
  for (let i = 0; i < 4; i++) { const r = await real(url, {headers: {'User-Agent': UA}}); if (r.status !== 429 && r.status !== 503) return r; await new Promise(r => setTimeout(r, 1500 * (i + 1))); }
  return real(url, {headers: {'User-Agent': UA}});
};
globalThis.fetch = async (url, opts) => {
  url = String(url);
  if (url === '/tickers.json' || url.startsWith('/api/sec?f=tickers')) return sec('https://www.sec.gov/files/company_tickers_exchange.json');
  if (url.startsWith('/api/sec?')) {
    const p = new URLSearchParams(url.split('?')[1]), f = p.get('f'), cik = (p.get('cik') || '').replace(/^0+/, ''), c10 = cik.padStart(10, '0'), acc = p.get('acc') || '', a = acc.replace(/-/g, '');
    const u = {facts: `https://data.sec.gov/api/xbrl/companyfacts/CIK${c10}.json`, subs: `https://data.sec.gov/submissions/CIK${c10}.json`,
      subsfile: `https://data.sec.gov/submissions/${p.get('name')}`, idx: `https://www.sec.gov/Archives/edgar/data/${cik}/${a}/${acc}-index.htm`,
      dir: `https://www.sec.gov/Archives/edgar/data/${cik}/${a}/index.json`, doc: `https://www.sec.gov/Archives/edgar/data/${cik}/${a}/${p.get('doc')}`}[f];
    return u ? sec(u) : new Response('{}', {status: 404});
  }
  // Small files that ship with the site, read from this checkout
  if (url === '/ir.json' || url === '/market.json') { try { const {readFileSync} = await import('node:fs'); return new Response(readFileSync(new URL('../public' + url, import.meta.url))); } catch { return new Response('{}', {status: 404}); } }
  // The earnings-call figures built for the site, read from the local build
  if (url === '/data/calls.json') { try { const {readFileSync} = await import('node:fs'); return new Response(readFileSync(new URL('../public/data/calls.json', import.meta.url))); } catch { return new Response('{}', {status: 404}); } }
  // Prices and regulators' data: from the live site's own functions, through its
  // sign-in with the jobs' service token (TD_SITE, TD_ACCESS_ID, TD_ACCESS_SECRET)
  if (process.env.TD_SITE && /^\/(api\/(px|fdic)\?|data\/(naic\.json|h8\.csv)$)/.test(url)) {
    const h = process.env.TD_ACCESS_ID ? {'cf-access-client-id': process.env.TD_ACCESS_ID, 'cf-access-client-secret': process.env.TD_ACCESS_SECRET} : {};
    return real(process.env.TD_SITE + url, {headers: {'user-agent': 'TickerDesk build', ...h}, redirect: 'manual'});
  }
  if (/^https?:/.test(url)) return real(url, opts);
  return new Response('{}', {status: 404});
};
