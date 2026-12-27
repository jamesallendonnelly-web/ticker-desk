import test from 'node:test';
import assert from 'node:assert/strict';
import {verifyAccess} from '../lib/access.js';

const enc = o => Buffer.from(JSON.stringify(o)).toString('base64url');
async function make(claims, kid = 'k1') {
  const kp = await crypto.subtle.generateKey({name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256'}, true, ['sign', 'verify']);
  const jwk = {...await crypto.subtle.exportKey('jwk', kp.publicKey), kid};
  const hp = enc({alg: 'RS256', kid}) + '.' + enc(claims);
  const sig = Buffer.from(await crypto.subtle.sign('RSASSA-PKCS1-v1_5', kp.privateKey, new TextEncoder().encode(hp))).toString('base64url');
  return {jwt: hp + '.' + sig, keys: [jwk]};
}
const now = 1_800_000_000, iss = 'https://team.cloudflareaccess.com';

test('a signed, current token for the right team and app passes', async () => {
  const {jwt, keys} = await make({iss, aud: ['app1'], exp: now + 600});
  assert.equal(await verifyAccess(jwt, 'team', 'app1', now, keys), true);
});
test('wrong audience, wrong team, expired or tampered tokens fail', async () => {
  const {jwt, keys} = await make({iss, aud: ['app1'], exp: now + 600});
  assert.equal(await verifyAccess(jwt, 'team', 'other', now, keys), false);
  assert.equal(await verifyAccess(jwt, 'evil', 'app1', now, keys), false);
  assert.equal(await verifyAccess(jwt, 'team', 'app1', now + 601, keys), false);
  const [h, , s] = jwt.split('.');
  assert.equal(await verifyAccess(h + '.' + enc({iss, aud: ['app1'], exp: now + 9e6}) + '.' + s, 'team', 'app1', now, keys), false);
  const other = await make({iss, aud: ['app1'], exp: now + 600});
  assert.equal(await verifyAccess(jwt, 'team', 'app1', now, other.keys), false);
});

test('research goes to a signed-in person, not to a service token', async () => {
  const {personOf} = await import('../lib/access.js');
  assert.equal(personOf(enc({alg: 'RS256'}) + '.' + enc({iss, email: 'Me@Example.com'}) + '.x'), 'me@example.com');
  assert.equal(personOf(enc({alg: 'RS256'}) + '.' + enc({iss, common_name: 'abc.access', email: ''}) + '.x'), null);
  assert.equal(personOf('garbage'), null);
});

test('several audience tags (production and previews) may be set; none set accepts no one', async () => {
  const {jwt, keys} = await make({iss, aud: ['app2'], exp: now + 600});
  assert.equal(await verifyAccess(jwt, 'team', 'app1, app2', now, keys), true);
  assert.equal(await verifyAccess(jwt, 'team', 'app1', now, keys), false);
  assert.equal(await verifyAccess(jwt, 'team', '', now, keys), false);
});
