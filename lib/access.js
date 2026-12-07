let CERTS = null, CERTS_AT = 0;
// Cloudflare Access sign-in check, shared by the research function and its tests.
const b64u = s => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4)), c => c.charCodeAt(0));
const dec = s => JSON.parse(new TextDecoder().decode(b64u(s)));

// Checks the RS256 signature against the team's published keys, then expiry, issuer and audience.
// A person, not a service token: the signed claims carry an email (service tokens carry a common_name)
export const personOf = jwt => { try { const c = dec(jwt.split('.')[1]); return c.email && !c.common_name ? String(c.email).toLowerCase() : null; } catch { return null; } };

// A service token (the GitHub jobs), not a person
export const serviceOf = jwt => { try { const c = dec(jwt.split('.')[1]); return c.common_name && !c.email ? String(c.common_name) : null; } catch { return null; } };

// Signed in through the site's Access application: 'person', 'service' or null
export async function signedIn(request, env) {
  const team = (env.ACCESS_TEAM || '').trim(), jwt = request.headers.get('cf-access-jwt-assertion');
  if (!team || !jwt || !await verifyAccess(jwt, team, (env.ACCESS_AUD || '').trim()).catch(() => false)) return null;
  return personOf(jwt) ? 'person' : serviceOf(jwt) ? 'service' : null;
}

export async function verifyAccess(jwt, team, aud, now = Date.now() / 1000, certs = null) {
  const [h, p, s] = jwt.split('.');
  if (!h || !p || !s) return false;
  const head = dec(h), claims = dec(p);
  if (head.alg !== 'RS256') return false;
  const iss = `https://${team}.cloudflareaccess.com`;
  if (claims.iss !== iss) return false;
  if (!(claims.exp > now) || (claims.nbf && claims.nbf > now + 60)) return false;
  if (aud && !(Array.isArray(claims.aud) ? claims.aud : [claims.aud]).includes(aud)) return false;
  const keys = certs || await teamKeys(iss);
  const jwk = keys.find(k => k.kid === head.kid);
  if (!jwk) return false;
  const key = await crypto.subtle.importKey('jwk', jwk, {name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256'}, false, ['verify']);
  return crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, b64u(s), new TextEncoder().encode(h + '.' + p));
}

async function teamKeys(iss) {
  if (CERTS && Date.now() - CERTS_AT < 3600e3) return CERTS;
  const r = await fetch(iss + '/cdn-cgi/access/certs');
  if (!r.ok) throw new Error('certs ' + r.status);
  CERTS = (await r.json()).keys || []; CERTS_AT = Date.now();
  return CERTS;
}
