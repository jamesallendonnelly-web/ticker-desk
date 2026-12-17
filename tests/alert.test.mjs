// Phone alerts: the daily cap, one alert per key a day, and the two kinds of endpoint.
import test from 'node:test';
import assert from 'node:assert/strict';
import {sendAlert, endpointOf, DAILY_CAP} from '../lib/alert.js';

const kv = () => { const m = new Map(); return {m, get: async k => m.has(k) ? m.get(k) : null, put: async (k, v) => { m.set(k, v); }}; };
const sink = () => { const f = async (url, init) => { f.calls.push({url, init}); return {ok: true, status: 200}; }; f.calls = []; return f; };
const NOW = Date.parse('2026-12-17T12:00:00Z');

test('endpoint: ntfy topic, Telegram bot, and nothing else', () => {
  assert.deepEqual(endpointOf('https://ntfy.sh/td-abc'), {type: 'ntfy', url: 'https://ntfy.sh/td-abc'});
  assert.deepEqual(endpointOf('https://api.telegram.org/bot123:XYZ/sendMessage?chat_id=42'),
    {type: 'telegram', url: 'https://api.telegram.org/bot123:XYZ/sendMessage', chat: '42'});
  for (const bad of ['', undefined, 'http://ntfy.sh/x', 'https://ntfy.sh/', 'https://api.telegram.org/bot1/getMe?chat_id=1', 'nonsense'])
    assert.equal(endpointOf(bad), null, String(bad));
});

test('no secret: nothing sent, no storage used', async () => {
  const store = kv(), f = sink();
  const r = await sendAlert({TD: store}, {kind: 'job', title: 't'}, {now: NOW, fetchFn: f});
  assert.equal(r.sent, false); assert.equal(f.calls.length, 0); assert.equal(store.m.size, 0);
});

test('at most 10 a day, and the 10th says so', async () => {
  const env = {TD: kv(), ALERT_ENDPOINT: 'https://ntfy.sh/td-abc'}, f = sink();
  const out = [];
  for (let i = 0; i < 25; i++) out.push(await sendAlert(env, {kind: 'job', key: 'k' + i, title: 'Job ' + i, text: 'x'}, {now: NOW, fetchFn: f}));
  assert.equal(f.calls.length, DAILY_CAP);
  assert.equal(out.filter(o => o.sent).length, DAILY_CAP);
  assert.equal(out[24].reason, 'daily cap');
  assert.match(f.calls[DAILY_CAP - 1].init.body, /any more wait until tomorrow/);
  // the next day starts again
  const r = await sendAlert(env, {kind: 'job', key: 'k0', title: 'again'}, {now: NOW + 86400e3, fetchFn: f});
  assert.equal(r.sent, true);
});

test('the same key alerts once a day', async () => {
  const env = {TD: kv(), ALERT_ENDPOINT: 'https://ntfy.sh/td-abc'}, f = sink();
  for (let i = 0; i < 5; i++) await sendAlert(env, {kind: 'stale', key: 'build', title: 'Build missed'}, {now: NOW, fetchFn: f});
  assert.equal(f.calls.length, 1);
});

test('ntfy gets headers; Telegram gets JSON; a failing send never throws', async () => {
  let f = sink();
  await sendAlert({TD: kv(), ALERT_ENDPOINT: 'https://ntfy.sh/td-abc'}, {kind: 'catalyst', title: 'SEER tender — Dec 29', text: 'body', url: 'https://example.com/a'}, {now: NOW, fetchFn: f});
  const c = f.calls[0];
  assert.equal(c.url, 'https://ntfy.sh/td-abc');
  assert.equal(c.init.headers.Title, 'SEER tender  Dec 29');   // headers stay ASCII
  assert.equal(c.init.headers.Click, 'https://example.com/a');
  assert.equal(c.init.body, 'body');
  f = sink();
  await sendAlert({TD: kv(), ALERT_ENDPOINT: 'https://api.telegram.org/bot1:A/sendMessage?chat_id=9'}, {kind: 'job', title: 'T', text: 'B'}, {now: NOW, fetchFn: f});
  assert.deepEqual(JSON.parse(f.calls[0].init.body), {chat_id: '9', text: 'T\nB', disable_web_page_preview: true});
  const r = await sendAlert({TD: kv(), ALERT_ENDPOINT: 'https://ntfy.sh/x1'}, {kind: 'job', title: 'T'}, {now: NOW, fetchFn: async () => { throw new Error('down'); }});
  assert.equal(r.sent, false); assert.equal(r.reason, 'error');
  assert.equal((await sendAlert({TD: kv(), ALERT_ENDPOINT: 'https://ntfy.sh/x1'}, {kind: 'nope'})).sent, false);
});
