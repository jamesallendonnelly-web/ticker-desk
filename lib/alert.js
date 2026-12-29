// Phone alerts for Ticker Desk, at no cost: a POST to an ntfy.sh topic (the ntfy app on the phone shows it)
// or to a Telegram bot. Where to send lives only in the Cloudflare secret ALERT_ENDPOINT, never in this repo:
//   ntfy:     https://ntfy.sh/<long random topic>
//   Telegram: https://api.telegram.org/bot<token>/sendMessage?chat_id=<chat id>
// At most DAILY_CAP alerts a day (UTC), counted in KV, so a retry loop can't flood the phone, and the same
// key (one failing job, one catalyst) alerts once a day. sendAlert never throws.

export const DAILY_CAP = 10;

// What can raise an alert; anything else is refused
export const KINDS = {
  job:       {tags: 'rotating_light', priority: 'high'},     // a scheduled job failed
  stale:     {tags: 'hourglass', priority: 'high'},          // a scheduled job missed its run window
  datacheck: {tags: 'x', priority: 'high'},                  // a golden-file data check failed on deploy
  catalyst:  {tags: 'calendar', priority: 'default'},        // a special situation deadline within 14 days
  price:     {tags: 'chart_with_downwards_trend', priority: 'default'},   // a covered name crossed its buy level
  test:      {tags: 'white_check_mark', priority: 'low'},    // a test from the site
};

export const dayOf = now => new Date(now).toISOString().slice(0, 10);
const ascii = (s, n) => String(s || '').replace(/[^\x20-\x7e]/g, '').slice(0, n);
const cleanKey = s => String(s || '').toLowerCase().replace(/[^a-z0-9:._-]+/g, '-').slice(0, 80);

// The secret, read as an ntfy or Telegram target; null when unset or not https
export function endpointOf(raw) {
  let u; try { u = new URL(String(raw || '').trim()); } catch { return null; }
  if (u.protocol !== 'https:') return null;
  if (u.hostname === 'api.telegram.org') {
    const chat = u.searchParams.get('chat_id');
    if (!/^\/bot[^/]+\/sendMessage$/.test(u.pathname) || !chat) return null;
    return {type: 'telegram', url: u.origin + u.pathname, chat};
  }
  if (u.pathname.length < 2) return null;
  return {type: 'ntfy', url: u.origin + u.pathname};
}

export async function sendAlert(env, a, {now = Date.now(), fetchFn = fetch} = {}) {
  let kv = null, key = null;
  try {
    const kind = KINDS[a && a.kind];
    if (!kind) return {sent: false, reason: 'unknown kind'};
    const ep = endpointOf(env && env.ALERT_ENDPOINT);
    if (!ep) return {sent: false, reason: 'not set up'};
    kv = env.TD;
    if (!kv) return {sent: false, reason: 'no storage'};
    const day = 'alert:' + dayOf(now); key = a.key ? day + ':k:' + cleanKey(a.key) : null;
    if (key && await kv.get(key) !== null) return {sent: false, reason: 'already sent today'};
    const n = Number(await kv.get(day)) || 0;
    if (n >= DAILY_CAP) return {sent: false, reason: 'daily cap', count: n};
    await kv.put(day, String(n + 1), {expirationTtl: 3 * 86400});
    if (key) await kv.put(key, '1', {expirationTtl: 2 * 86400});
    const title = ascii(a.title, 120) || 'Ticker Desk';
    let text = String(a.text || '').slice(0, 1500);
    if (n + 1 === DAILY_CAP) text += `\n\n(${DAILY_CAP}th alert today; any more wait until tomorrow.)`;
    const link = /^https:\/\//.test(a.url || '') ? String(a.url).slice(0, 500) : '';
    let r;
    if (ep.type === 'telegram') {
      r = await fetchFn(ep.url, {method: 'POST', headers: {'content-type': 'application/json'},
        body: JSON.stringify({chat_id: ep.chat, text: `${title}\n${text}${link ? '\n' + link : ''}`, disable_web_page_preview: true})});
    } else {
      const h = {Title: title, Tags: kind.tags, Priority: kind.priority};
      if (link) h.Click = link;
      r = await fetchFn(ep.url, {method: 'POST', headers: h, body: text || title});
    }
    // A failed send frees the key again, so the same alert can go once the endpoint is back (the daily count stays
    // as the flood guard)
    if (!(r && r.ok) && key && kv.delete) await Promise.resolve(kv.delete(key)).catch(() => {});
    return {sent: !!(r && r.ok), status: r && r.status, count: n + 1};
  } catch (e) {
    if (key && kv?.delete) await Promise.resolve(kv.delete(key)).catch(() => {});
    return {sent: false, reason: 'error', error: String(e && e.message || e).slice(0, 200)};
  }
}
