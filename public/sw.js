// Ticker Desk service worker: the app shell works offline, and the last data loaded for each
// company stays readable without a connection. Bump VERSION when shell files change.
const VERSION = 'td-v183';
const SHELL = ['/', '/index.html', '/style.css', '/fonts/fonts.css', '/js/app.js', '/js/ui.js', '/js/state.js', '/js/watch.js', '/js/export.js', '/js/xlsx.js', '/js/bases.js', '/js/calls.js', '/js/tab-overview.js', '/js/tab-financials.js', '/js/tab-valuation.js', '/js/tab-industry.js', '/js/tab-research.js', '/js/tab-sources.js', '/js/data.js', '/js/sec.js', '/js/tagmap.js', '/js/prospectus.js', '/js/brk.js', '/js/asreported.js', '/js/yahoo.js', '/js/movechart.js', '/js/model.js', '/js/dcf.js', '/js/sources.js', '/js/saved.js',
  '/js/checks.js', '/js/known.js', '/js/fmt.js', '/js/compute.js', '/js/hmult.js', '/js/worker.js', '/js/fdso.js', '/js/layouts.js', '/js/naic.js', '/js/ops.js', '/js/text.js', '/js/guidance.js', '/js/retail.js', '/js/capalloc.js', '/js/ptable.js', '/js/quality.js', '/js/periods.js', '/js/forecast.js', '/js/commodity.js', '/js/markethist.js', '/js/segments.js', '/js/debt.js', '/js/betas.js', '/js/bridge.js', '/js/peers.js', '/js/screen.js', '/js/owners.js', '/ir.json', '/market.json',
  '/manifest.webmanifest', '/models.json', '/verified.json', '/spotcheck.json', '/icons/icon-192.png', '/icons/icon-512.png'];
// Built at deploy time and sometimes missing (a source was down), so one failure mustn't stop the install.
const EXTRA = ['/tickers.json', '/data/naic.json', '/data/h8.csv'];
self.addEventListener('install', e => { e.waitUntil(caches.open(VERSION).then(c => c.addAll(SHELL).then(() => Promise.all(EXTRA.map(u => c.add(u).catch(() => null))))).then(() => self.skipWaiting())); });
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== VERSION && k !== 'td-data').map(k => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin) return;
  if (u.pathname === '/api/research') return;   // your research: never kept in the offline cache
  if (u.pathname.startsWith('/data/co/')) return; // built company pages: kept on the device by the app itself
  if (u.pathname.startsWith('/api/')) {
    if (u.searchParams.has('fresh')) return;     // Refresh button: straight to the network
    // Network first; fall back to the last good response when offline.
    // Whole filing documents and directory listings aren't kept (several MB each; companies are kept parsed on the
    // device), and the cache keeps its newest 300 answers so it can't fill the phone's storage
    const big = u.pathname === '/api/sec' && /^(doc|idx|dir|subsfile)$/.test(u.searchParams.get('f') || '');
    e.respondWith(fetch(e.request).then(r => { if (r.ok && !big) { const c = r.clone(); caches.open('td-data').then(x => x.put(e.request, c).then(() => x.keys()).then(ks => Promise.all(ks.slice(0, Math.max(0, ks.length - 300)).map(k => x.delete(k))))).catch(() => {}); } return r; })
      .catch(() => caches.open('td-data').then(x => x.match(e.request)).then(r => r || new Response('{"error":"offline"}', {status: 503, headers: {'content-type': 'application/json'}}))));
    return;
  }
  // Shell: network first so updates show up, cache when offline.
  e.respondWith(fetch(e.request).then(r => { if (r.ok) { const c = r.clone(); caches.open(VERSION).then(x => x.put(e.request, c)); } return r; })
    .catch(() => caches.match(e.request).then(r => r || (e.request.mode === 'navigate' ? caches.match('/index.html') : Response.error()))));   // the app page only for a page load
});
