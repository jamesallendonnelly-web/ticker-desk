// Company pages built ahead of time (scripts/build-co.mjs, run by .github/workflows/ticker-desk-build.yml
// every 6 hours) open instantly. A company opened on the site that has no built page yet is put on a
// short list here, and the next build makes its page.
// POST /api/build?s=CVNA        ask for a page (anyone signed in; one KV write per new name)
// GET  /api/build?list=1        the names asked for (the build job's service token only)
// POST /api/build?done=CVNA,WRBY take names off the list once built (service token only)
import {signedIn} from '../../lib/access.js';
import {json} from '../../lib/proxy.js';

const SYM = /^[A-Z][A-Z0-9.\-]{0,9}$/;
const MAX = 50;   // names waiting at once

export async function onRequestPost({request, env}) {
  const kv = env.TD, p = new URL(request.url).searchParams, who = await signedIn(request, env);
  if (!kv || !who) return json({error: 'not signed in'}, 403);
  if (p.has('done')) {
    if (who !== 'service') return json({error: 'not allowed'}, 403);
    const syms = (p.get('done') || '').toUpperCase().split(',').filter(s => SYM.test(s)).slice(0, MAX);
    await Promise.all(syms.map(s => kv.delete('req:' + s)));
    return json({done: syms.length});
  }
  const s = (p.get('s') || '').toUpperCase();
  if (!SYM.test(s)) return json({error: 'bad symbol'}, 400);
  if (await kv.get('req:' + s) !== null) return json({queued: true, already: true});
  await kv.put('req:' + s, String(Date.now()), {expirationTtl: 14 * 86400});
  return json({queued: true});
}

export async function onRequestGet({request, env}) {
  const kv = env.TD, p = new URL(request.url).searchParams;
  if (!p.has('list')) return json({error: 'unknown'}, 400);
  if (!kv || await signedIn(request, env) !== 'service') return json({error: 'not allowed'}, 403);
  const r = await kv.list({prefix: 'req:', limit: MAX});
  return json({syms: r.keys.map(k => k.name.slice(4))});
}
