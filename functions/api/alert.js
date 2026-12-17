// Phone alerts (lib/alert.js). The GitHub jobs post here with their service token; nothing here says where
// alerts go, that is the ALERT_ENDPOINT secret.
// POST /api/alert  {kind, key, title, text, url}   service token only
// GET  /api/alert?status=1                         signed in: set up or not, and alerts sent today
// GET  /api/alert?test=1                           signed in: send a test alert (counts toward the day's cap)
import {signedIn} from '../../lib/access.js';
import {json} from '../../lib/proxy.js';
import {sendAlert, endpointOf, dayOf, DAILY_CAP} from '../../lib/alert.js';

export async function onRequestPost({request, env}) {
  if (await signedIn(request, env) !== 'service') return json({error: 'not allowed'}, 403);
  let a; try { a = await request.json(); } catch { return json({error: 'bad body'}, 400); }
  return json(await sendAlert(env, a || {}));
}

export async function onRequestGet({request, env}) {
  const who = await signedIn(request, env), p = new URL(request.url).searchParams;
  if (!who) return json({error: 'not signed in'}, 403);
  if (p.has('test')) return json(await sendAlert(env, {kind: 'test', key: 'test', title: 'Ticker Desk alerts are working',
    text: 'This is a test from Ticker Desk. Job failures, missed runs, data check failures and special situation deadlines will arrive here.'}));
  const today = env.TD ? Number(await env.TD.get('alert:' + dayOf(Date.now()))) || 0 : null;
  return json({setUp: !!endpointOf(env.ALERT_ENDPOINT), today, cap: DAILY_CAP});
}
