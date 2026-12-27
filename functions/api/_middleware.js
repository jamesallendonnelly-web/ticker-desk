// Sign-in check in the functions themselves for the data pass-throughs (SEC, prices, FDIC). Cloudflare Access
// guards td-a36557b4.pages.dev at the edge, but not the per-deploy and branch addresses (<hash>.td-a36557b4.pages.dev),
// which wrangler prints into this public repo's Actions logs; without this, anyone with one of those could use the
// functions as an open proxy and spend the store's free daily writes. The research, alert and build functions
// check sign-in themselves. With no Access team configured (local tests) nothing changes.
import {signedIn} from '../../lib/access.js';

const GUARDED = new Set(['/api/sec', '/api/px', '/api/fdic']);

export async function onRequest(ctx) {
  const path = new URL(ctx.request.url).pathname.replace(/\/+$/, '');
  if (!GUARDED.has(path) || !(ctx.env.ACCESS_TEAM || '').trim()) return ctx.next();
  const who = await signedIn(ctx.request, ctx.env);
  if (!who) return new Response(JSON.stringify({error: 'not signed in'}), {status: 403,
    headers: {'content-type': 'application/json; charset=utf-8', 'cache-control': 'private, no-store'}});
  ctx.data.who = who;
  return ctx.next();
}
