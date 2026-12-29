// Your own research per ticker, read from your Stock Research Drive folder into research/research.json.
// It is not a static file: this function hands it out only to someone Cloudflare Access has signed in
// (ACCESS_TEAM, and ACCESS_AUD for the application) as a person, never to a service token.
// Everyone else gets {locked: true}, so a person who only has the site's address can't read it.
import data from '../../research/research.json';
import calls from '../../research/calls.json';   // the Coverage scoreboard, for the Calls page
import {verifyAccess, personOf} from '../../lib/access.js';

const HEAD = {'content-type': 'application/json; charset=utf-8', 'cache-control': 'private, no-store'};
const out = (o, status = 200) => new Response(JSON.stringify(o), {status, headers: HEAD});

export async function onRequestGet({request, env}) {
  const asOf = data._meta?.syncedAt || null;
  const body = () => out({...data, _calls: calls});
  const team = (env.ACCESS_TEAM || '').trim();
  if (!team) return out({locked: true, why: 'access-off', asOf});
  const jwt = request.headers.get('cf-access-jwt-assertion');
  // Only a signed-in person (the GitHub checks' service token gets in to the site, not to your research),
  // and, when ACCESS_EMAILS is set, only those addresses
  const who = jwt ? personOf(jwt) : null;
  const allowed = (env.ACCESS_EMAILS || '').toLowerCase().split(/[\s,]+/).filter(Boolean);
  if (who && (!allowed.length || allowed.includes(who)) && await verifyAccess(jwt, team, (env.ACCESS_AUD || '').trim()).catch(() => false)) return body();
  return out({locked: true, why: 'sign-in', asOf});
}

