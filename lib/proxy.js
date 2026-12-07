// Shared pass-through helpers for the two API functions. They fetch a fixed upstream URL, cache the
// raw response at Cloudflare's edge and stream it to the browser without parsing it (the free plan
// allows ~10 ms of CPU per request; the browser does the parsing).

export async function cachedFetch(ctx, url, {ttl, headers, hosts}) {
  const cache = caches.default;
  const key = new Request('https://cache.ticker-desk.internal/' + encodeURIComponent(url));
  const hit = await cache.match(key);
  if (hit) return withHeaders(hit, ttl, 'HIT');
  let last = null;
  for (const u of hosts ? hosts.map(h => url.replace(/^https:\/\/[^/]+/, h)) : [url]) {
    try {
      const r = await fetch(u, {headers, cf: {cacheTtl: 0}});
      if (r.ok) {
        const body = await r.arrayBuffer();
        const res = new Response(body, {status: 200, headers: {'content-type': r.headers.get('content-type') || 'application/json',
          'cache-control': `public, max-age=${ttl}`}});
        ctx.waitUntil(cache.put(key, res.clone()));
        return withHeaders(res, ttl, 'MISS');
      }
      last = r.status;
    } catch (e) { last = String(e && e.message || e); }
  }
  return json({error: 'upstream failed', status: last}, 502);
}

function withHeaders(res, ttl, state) {
  const h = new Headers(res.headers);
  h.set('cache-control', `private, max-age=${Math.min(ttl, 300)}`);
  h.set('x-cache', state);
  return new Response(res.body, {status: res.status, headers: h});
}

export const json = (obj, status = 200) => new Response(JSON.stringify(obj), {status,
  headers: {'content-type': 'application/json', 'cache-control': 'no-store'}});
