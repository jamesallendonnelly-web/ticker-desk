// The saved-data layer keeps KV writes inside the free plan's 1,000 a day.
import test from 'node:test';
import assert from 'node:assert/strict';

const mem = new Map();
globalThis.caches = {default: {
  match: async r => mem.has(r.url) ? new Response(mem.get(r.url).body, {headers: mem.get(r.url).headers}) : undefined,
  put: async (r, res) => { mem.set(r.url, {body: await res.arrayBuffer(), headers: Object.fromEntries(res.headers)}); },
}};
const {stored} = await import('../lib/store.js');

function fakeKV() {
  const m = new Map(); const kv = {writes: 0, reads: 0,
    getWithMetadata: async k => { kv.reads++; const v = m.get(k); return v ? {value: v.value, metadata: v.metadata} : {value: null, metadata: null}; },
    put: async (k, value, {metadata}) => { kv.writes++; m.set(k, {value, metadata}); }};
  return kv;
}
const enc = s => new TextEncoder().encode(s).buffer;
function ctx(kv, url = 'https://x/api') { const jobs = []; return {request: new Request(url), env: {TD: kv}, waitUntil: p => jobs.push(p), done: () => Promise.all(jobs)}; }
const loader = body => { const f = async () => { f.calls++; return {body: enc(body()), source: 'SEC'}; }; f.calls = 0; return f; };

test('a refetch that matches the saved copy is not written again', async () => {
  const kv = fakeKV(); let v = '{"a":1}'; const load = loader(() => v);
  let c = ctx(kv); await stored(c, 'k1', 3600, load); await c.done();
  assert.equal(kv.writes, 1);
  for (let i = 0; i < 5; i++) { c = ctx(kv, 'https://x/api?fresh=1'); await stored(c, 'k1', 3600, load); await c.done(); }
  assert.equal(load.calls, 6); assert.equal(kv.writes, 1, 'unchanged refetches cost no writes');
  v = '{"a":2}'; c = ctx(kv, 'https://x/api?fresh=1'); const r = await stored(c, 'k1', 3600, load); await c.done();
  assert.equal(await r.text(), '{"a":2}'); assert.equal(kv.writes, 2, 'a change is written');
});

test('the time shown is when the data was last confirmed, even without a write', async () => {
  const kv = fakeKV(); const load = loader(() => '{"b":1}');
  let c = ctx(kv); await stored(c, 'k2', 3600, load); await c.done();
  const before = Date.now(); await new Promise(r => setTimeout(r, 5));
  c = ctx(kv, 'https://x/api?fresh=1'); await stored(c, 'k2', 3600, load); await c.done();
  c = ctx(kv); const r = await stored(c, 'k2', 3600, load);
  assert.ok(Date.parse(r.headers.get('x-fetched')) > before); assert.equal(kv.writes, 1);
});

test('filings never change: Refresh and age do not refetch them, and they never touch KV', async () => {
  const kv = fakeKV(); const load = loader(() => '<html>index</html>');
  let c = ctx(kv); await stored(c, 'sec:idx:1', 1, load, {edge: true, immutable: true}); await c.done();
  await new Promise(r => setTimeout(r, 1100));
  for (let i = 0; i < 3; i++) { c = ctx(kv, 'https://x/api?fresh=1'); await stored(c, 'sec:idx:1', 1, load, {edge: true, immutable: true}); await c.done(); }
  assert.equal(load.calls, 1); assert.equal(kv.writes + kv.reads, 0);
});

test('one background refresh per key at a time', async () => {
  const kv = fakeKV(); let v = 1; const load = loader(() => `{"c":${v}}`);
  let c = ctx(kv); await stored(c, 'k3', 0.05, load); await c.done();
  v = 2; await new Promise(r => setTimeout(r, 80));
  const cs = [ctx(kv), ctx(kv), ctx(kv)];
  await Promise.all(cs.map(x => stored(x, 'k3', 0.05, load))); await Promise.all(cs.map(x => x.done()));
  assert.equal(load.calls, 2); assert.equal(kv.writes, 2);
});

test('a copy far past its age waits for the upstream answer', async () => {
  const kv = fakeKV(); let v = 1; const load = loader(() => `{"d":${v}}`);
  let c = ctx(kv); await stored(c, 'k4', 0.001, load); await c.done();
  v = 2; await new Promise(r => setTimeout(r, 20));
  c = ctx(kv); const r = await stored(c, 'k4', 0.001, load); await c.done();
  assert.equal(await r.text(), '{"d":2}');
});
