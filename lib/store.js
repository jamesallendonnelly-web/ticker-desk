// The saved-data layer behind the API functions. Every company anyone has opened is kept in
// Cloudflare KV (binding TD) with the time it was fetched, so the next open is a quick read
// instead of a trip to SEC or the price source. Stored copies older than maxAge are served at once
// and refreshed in the background; ?fresh=1 (the page's Refresh button) always goes upstream.
// Without a KV binding it falls back to Cloudflare's edge cache, which keeps copies for a while
// but can drop them.
//
// The free plan allows 1,000 KV writes a day, so writes are kept for data that is slow to fetch
// and actually changed:
// - opts.edge keeps an answer in the edge cache only (filings' index pages and documents, older
//   pages of the filings list, prices), which has no daily allowance.
// - opts.immutable marks things that never change once made (a filing's index or documents):
//   ?fresh=1 and age don't refetch them.
// - A refetch whose body matches the saved copy byte for byte isn't written again; the time it was
//   checked goes in the edge cache instead, so the page still shows when the data was last checked.
// - One refresh per key at a time in each worker.
//
// load() returns {body: ArrayBuffer, type, source} on success or {error, status} on failure.
// Responses carry x-fetched (ISO time the data was last fetched or confirmed upstream), x-source
// and x-store.

const KEEP = 60 * 86400;     // edge-cache copies are kept up to 60 days
const busy = new Set();      // keys being refreshed by this worker

export async function stored(ctx, key, maxAge, load, opts = {}) {
  const fresh = !opts.immutable && new URL(ctx.request.url).searchParams.has('fresh');
  const kv = opts.edge ? null : ctx.env && ctx.env.TD;
  const saved = await readSaved(kv, key);
  // A copy far past its age (an old edge copy, or a company not opened in days) waits for the
  // upstream answer instead of being shown first; it's still the fallback if upstream fails.
  const tooOld = saved && !opts.immutable && (Date.now() - saved.meta.t) / 1000 > 4 * maxAge;
  if (saved && !fresh && !tooOld) {
    if (!opts.immutable && (Date.now() - saved.meta.t) / 1000 > maxAge && !busy.has(key)) {
      busy.add(key);
      ctx.waitUntil(refresh(kv, key, load, saved).catch(() => {}).finally(() => busy.delete(key)));
    }
    return respond(saved.body, saved.meta, kv ? 'kv' : 'edge');
  }
  const r = await load().catch(e => ({error: String(e && e.message || e), status: 0}));
  if (r && r.body) {
    const meta = {t: Date.now(), type: r.type || 'application/json', src: r.source || ''};
    ctx.waitUntil(save(kv, key, r.body, meta, saved).catch(() => {}));
    return respond(r.body, meta, 'fresh');
  }
  // Upstream failed: an older saved copy beats an error.
  if (saved) return respond(saved.body, saved.meta, 'stale');
  return new Response(JSON.stringify({error: 'upstream failed', status: r && r.status, detail: r && r.error}), {status: 502,
    headers: {'content-type': 'application/json', 'cache-control': 'no-store'}});
}

async function refresh(kv, key, load, saved) {
  const r = await load();
  if (r && r.body) await save(kv, key, r.body, {t: Date.now(), type: r.type || 'application/json', src: r.source || ''}, saved);
}

// Write only what changed; an unchanged refetch just records when it was checked.
export async function save(kv, key, body, meta, saved) {
  if (kv && saved && saved.meta.src === meta.src && same(saved.body, body)) return markChecked(key, meta.t);
  return writeSaved(kv, key, body, meta);
}

export function same(a, b) {
  if (!a || !b || a.byteLength !== b.byteLength) return false;
  // Workers' native compare: a byte loop over a 20 MB filing in JS would use up the free plan's CPU time
  if (globalThis.crypto?.subtle?.timingSafeEqual) return crypto.subtle.timingSafeEqual(a, b);
  const x = new Uint8Array(a), y = new Uint8Array(b);
  for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return false;
  return true;
}

const cacheKey = key => new Request('https://store.ticker-desk.internal/' + encodeURIComponent(key));
const checkedKey = key => new Request('https://checked.ticker-desk.internal/' + encodeURIComponent(key));
const edge = () => (typeof caches !== 'undefined' && caches.default) || null;

async function markChecked(key, t) {
  const c = edge(); if (!c) return;
  await c.put(checkedKey(key), new Response(String(t), {headers: {'cache-control': `public, max-age=${KEEP}`}}));
}
async function lastChecked(key) {
  try { const c = edge(); const hit = c && await c.match(checkedKey(key)); const t = hit ? +(await hit.text()) : 0; return isFinite(t) ? t : 0; }
  catch { return 0; }
}

async function readSaved(kv, key) {
  try {
    if (kv) {
      const [{value, metadata}, checked] = await Promise.all([kv.getWithMetadata(key, 'arrayBuffer'), lastChecked(key)]);
      if (!(value && metadata && metadata.t)) return null;
      return {body: value, meta: checked > metadata.t ? {...metadata, t: checked} : metadata};
    }
    const hit = await edge().match(cacheKey(key));
    if (!hit) return null;
    const t = Date.parse(hit.headers.get('x-fetched') || '');
    return isFinite(t) ? {body: await hit.arrayBuffer(), meta: {t, type: hit.headers.get('content-type'), src: hit.headers.get('x-source') || ''}} : null;
  } catch { return null; }
}

async function writeSaved(kv, key, body, meta) {
  if (kv) {
    if (body.byteLength > 24 * 1024 * 1024) return;      // KV's value limit is 25 MiB
    return kv.put(key, body, {metadata: meta});
  }
  return edge().put(cacheKey(key), new Response(body, {headers: {'content-type': meta.type,
    'x-fetched': new Date(meta.t).toISOString(), 'x-source': meta.src, 'cache-control': `public, max-age=${KEEP}`}}));
}

function respond(body, meta, how) {
  return new Response(body, {status: 200, headers: {
    'content-type': meta.type || 'application/json', 'cache-control': 'private, no-cache',
    'x-fetched': new Date(meta.t).toISOString(), 'x-source': meta.src || '', 'x-store': how,
    'access-control-expose-headers': 'x-fetched, x-source, x-store'}});
}

// Fetch one upstream URL; ok only for a 200 whose body passes check().
export async function grab(url, headers, check, source, type, init = {}) {
  const r = await fetch(url, {headers, cf: {cacheTtl: 0}, ...init});
  if (!r.ok) return {error: 'http ' + r.status, status: r.status};
  const body = await r.arrayBuffer();
  if (check && !check(body)) return {error: 'unexpected body', status: r.status};
  return {body, type: type || r.headers.get('content-type') || 'application/json', source};
}

// Cheap look at the first bytes without parsing the whole body (keeps CPU inside the free plan).
export const head = (buf, n = 64) => new TextDecoder().decode(buf.slice(0, n));
