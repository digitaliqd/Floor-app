import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { handle, checkPost, checkSignIn, signInMessage, b58decode, isWallet, resetSchemaCacheForTests } from '../community/core.js';

// --- minimal D1 on top of node:sqlite ---
function d1() {
  const db = new DatabaseSync(':memory:');
  const stmt = (sql, args = []) => ({
    bind: (...a) => stmt(sql, a),
    all: async () => ({ results: db.prepare(sql).all(...args) }),
    first: async () => db.prepare(sql).get(...args) ?? null,
    run: async () => { const r = db.prepare(sql).run(...args); return { meta: { changes: r.changes } }; },
  });
  return { prepare: (sql) => stmt(sql), batch: async (list) => Promise.all(list.map((s) => s.run())) };
}
const B58 = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
function b58(bytes) { let n = 0n; for (const b of bytes) n = n * 256n + BigInt(b); let s = ''; while (n > 0n) { s = B58[Number(n % 58n)] + s; n /= 58n; } for (const b of bytes) { if (b === 0) s = '1' + s; else break; } return s; }
async function wallet() {
  const k = await crypto.subtle.generateKey({ name: 'Ed25519' }, true, ['sign', 'verify']);
  const raw = new Uint8Array(await crypto.subtle.exportKey('raw', k.publicKey));
  return { addr: b58(raw), sign: async (msg) => btoa(String.fromCharCode(...new Uint8Array(await crypto.subtle.sign('Ed25519', k.privateKey, new TextEncoder().encode(msg))))) };
}
const ORIGIN = 'https://www.floortrade.fun';
let now = Date.parse('2026-12-11T06:00:00Z');
function call(env, method, path, { body, token } = {}) {
  const headers = { origin: ORIGIN, 'content-type': 'application/json' }; if (token) headers.authorization = 'Bearer ' + token;
  return handle(new Request('https://floor-community.example.workers.dev' + path, { method, headers, body: body ? JSON.stringify(body) : undefined }), env, now)
    .then(async (r) => ({ status: r.status, cors: r.headers.get('access-control-allow-origin'), json: r.status === 204 ? null : await r.json() }));
}
async function signIn(env, w) {
  const msg = signInMessage(w.addr, new Date(now).toISOString());
  return call(env, 'POST', '/auth', { body: { wallet: w.addr, message: msg, signature: await w.sign(msg) } });
}

test('base58 round trip and wallet check', () => {
  assert.equal(b58decode('11111111111111111111111111111111').length, 32);
  assert.ok(isWallet('So11111111111111111111111111111111111111112')); assert.ok(!isWallet('0OIl')); assert.ok(!isWallet('abc'));
});
test('post rules: length, no links, no addresses, ticker format', () => {
  assert.deepEqual(checkPost('  SOL looks strong above 140  ', '$sol'), { body: 'SOL looks strong above 140', ticker: 'SOL' });
  assert.ok(checkPost('', '').error); assert.ok(checkPost('x'.repeat(281)).error);
  for (const bad of ['free airdrop at https://x.y', 'go to claim-now.xyz', 'www.scam', 'join t.me/abc', 'discord.gg/abc']) assert.match(checkPost(bad).error, /Links/);
  assert.match(checkPost('buy DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263 now').error, /addresses/);
  assert.ok(checkPost('ok', 'TOO-LONG-TICKER').error);
  assert.equal(checkPost('Target 3.5x on this, stop at 1.2').error, undefined);
});
test('sign-in message must be fresh, exact and for the same wallet', () => {
  const w = 'So11111111111111111111111111111111111111112'; const iso = new Date(now).toISOString();
  assert.equal(checkSignIn(signInMessage(w, iso), w, now), w);
  assert.equal(checkSignIn(signInMessage(w, iso), w, now + 11 * 60e3), null);
  assert.equal(checkSignIn(signInMessage(w, iso).replace('Floor', 'Evil'), w, now), null);
  assert.equal(checkSignIn(signInMessage(w, iso), '11111111111111111111111111111111', now), null);
});

test('full flow: sign in, post, rate limit, report, hide, delete, ban', async () => {
  resetSchemaCacheForTests();
  const a = await wallet(), b = await wallet(), c = await wallet(), d = await wallet(), admin = await wallet();
  const env = { DB: d1(), SESSION_SECRET: 'test-secret-123', ADMINS: admin.addr };
  assert.equal((await call(env, 'GET', '/posts')).json.posts.length, 0);
  assert.equal((await call(env, 'POST', '/posts', { body: { body: 'hi', agree: true } })).status, 401);

  // forged signature is rejected
  const msg = signInMessage(a.addr, new Date(now).toISOString());
  const forged = await call(env, 'POST', '/auth', { body: { wallet: a.addr, message: msg, signature: await b.sign(msg) } });
  assert.equal(forged.status, 401);

  const ta = (await signIn(env, a)).json.token; const tb = (await signIn(env, b)).json.token;
  const tc = (await signIn(env, c)).json.token; const td = (await signIn(env, d)).json.token;
  const sAdmin = await signIn(env, admin); assert.equal(sAdmin.json.isAdmin, true);
  assert.ok(ta && tb);

  assert.equal((await call(env, 'POST', '/posts', { token: ta, body: { body: 'hello' } })).status, 400); // must agree
  const p1 = await call(env, 'POST', '/posts', { token: ta, body: { body: 'SOL long idea: stop 130', ticker: 'sol', agree: true } });
  assert.equal(p1.status, 201); assert.equal(p1.json.post.ticker, 'SOL'); assert.equal(p1.cors, ORIGIN);
  assert.equal((await call(env, 'POST', '/posts', { token: ta, body: { body: 'again', agree: true } })).status, 429); // 30 s gap
  now += 31e3;
  assert.equal((await call(env, 'POST', '/posts', { token: ta, body: { body: 'see https://evil.example', agree: true } })).status, 400);
  const feed = await call(env, 'GET', '/posts', { token: tb });
  assert.equal(feed.json.posts.length, 1); assert.equal(feed.json.me, b.addr); assert.equal(feed.json.isAdmin, false);

  const id = p1.json.post.id;
  assert.equal((await call(env, 'POST', `/posts/${id}/report`, { token: ta })).status, 400); // own post
  await call(env, 'POST', `/posts/${id}/report`, { token: tb }); await call(env, 'POST', `/posts/${id}/report`, { token: tb }); // duplicate ignored
  await call(env, 'POST', `/posts/${id}/report`, { token: tc });
  assert.equal((await call(env, 'GET', '/posts')).json.posts.length, 1); // 2 reports: still visible
  await call(env, 'POST', `/posts/${id}/report`, { token: td });
  assert.equal((await call(env, 'GET', '/posts')).json.posts.length, 0); // 3 reports: hidden
  assert.equal((await call(env, 'GET', '/reported', { token: tb })).status, 403);
  assert.equal((await call(env, 'GET', '/reported', { token: sAdmin.json.token })).json.posts[0].reports, 3);
  await call(env, 'POST', `/posts/${id}/restore`, { token: sAdmin.json.token });
  assert.equal((await call(env, 'GET', '/posts')).json.posts.length, 1);

  assert.equal((await call(env, 'DELETE', `/posts/${id}`, { token: tb })).status, 403); // not theirs
  const p2 = await call(env, 'POST', '/posts', { token: tb, body: { body: 'BTC chop today', agree: true } });
  assert.equal((await call(env, 'DELETE', `/posts/${p2.json.post.id}`, { token: tb })).status, 200);

  assert.equal((await call(env, 'POST', '/ban', { token: tb, body: { wallet: a.addr } })).status, 403);
  assert.equal((await call(env, 'POST', '/ban', { token: sAdmin.json.token, body: { wallet: a.addr } })).status, 200);
  assert.equal((await call(env, 'GET', '/posts')).json.posts.length, 0); // banned wallet's posts disappear
  now += 31e3;
  assert.equal((await call(env, 'POST', '/posts', { token: ta, body: { body: 'still here?', agree: true } })).status, 403);
  assert.equal((await signIn(env, a)).status, 403);

  // tampered or expired session
  assert.equal((await call(env, 'POST', '/posts', { token: tb.replace(/.$/, (ch) => (ch === 'A' ? 'B' : 'A')), body: { body: 'x', agree: true } })).status, 401);
  now += 8 * 24 * 3600e3;
  assert.equal((await call(env, 'POST', '/posts', { token: tb, body: { body: 'x', agree: true } })).status, 401);
});
test('not set up: clear message, and unknown origins get the default origin', async () => {
  const r = await call({}, 'GET', '/posts'); assert.equal(r.status, 503);
  const res = await handle(new Request('https://x/posts', { method: 'OPTIONS', headers: { origin: 'https://evil.example' } }), {}, now);
  assert.equal(res.headers.get('access-control-allow-origin'), 'https://floortrade.fun');
});

test('client time labels', async () => {
  const { ago } = await import('../js/community.js');
  const n = 1e12; assert.equal(ago(n - 20e3, n), 'just now'); assert.equal(ago(n - 5 * 60e3, n), '5m'); assert.equal(ago(n - 3 * 3600e3, n), '3h'); assert.equal(ago(n - 50 * 3600e3, n), '2d');
});
