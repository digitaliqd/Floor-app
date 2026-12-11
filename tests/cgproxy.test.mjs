import test from 'node:test';
import assert from 'node:assert/strict';
import { route, handle } from '../cg-proxy/core.js';

test('only the Risk Check endpoints and parameters pass', () => {
  assert.deepEqual(route('/coins/solana/ohlc', '?vs_currency=usd&interval=hourly&days=7'), { path: '/coins/solana/ohlc?days=7&interval=hourly&vs_currency=usd', ttl: 300 });
  assert.ok(route('/onchain/networks/solana/tokens/DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263/info', ''));
  assert.ok(route('/onchain/networks/solana/pools/5zpyutJu9ee6jFymDGoK7F6S5Kczqtc9FomP3ueKuyA9/ohlcv/hour', '?aggregate=1&limit=168&currency=usd&token=X'));
  assert.equal(route('/coins/solana/ohlc', '?x_cg_pro_api_key=steal'), null);       // no key smuggling
  assert.equal(route('/coins/list', ''), null);                                     // not used by Floor
  assert.equal(route('/onchain/networks/eth/tokens/0xabc/info', ''), null);         // Solana only
  assert.equal(route('/onchain/networks/solana/tokens/../../key/info', ''), null);
  assert.equal(route('/search', '?query=' + 'x'.repeat(101)), null);
});

const req = (path, init = {}) => new Request('https://floor-cg.example.workers.dev' + path, { headers: { origin: 'https://www.floortrade.fun' }, ...init });
function fakeCache() { const m = new Map(); return { match: async (k) => m.get(k.url)?.clone(), put: async (k, r) => { m.set(k.url, r); }, size: () => m.size }; }

test('adds the key upstream, never returns it, caches, and sets CORS', async () => {
  const calls = []; const cache = fakeCache(); const waits = [];
  const fetchFn = async (url, init) => { calls.push({ url, key: init.headers['x-cg-pro-api-key'] }); return new Response('{"ok":1}', { status: 200 }); };
  const env = { CG_API_KEY: 'CG-secret' }; const ctx = { waitUntil: (p) => waits.push(p) };
  const r1 = await handle(req('/derivatives'), env, ctx, { fetchFn, cache }); await Promise.all(waits);
  assert.equal(r1.status, 200); assert.equal(await r1.text(), '{"ok":1}');
  assert.equal(r1.headers.get('access-control-allow-origin'), 'https://www.floortrade.fun');
  assert.equal(calls[0].url, 'https://pro-api.coingecko.com/api/v3/derivatives'); assert.equal(calls[0].key, 'CG-secret');
  const r2 = await handle(req('/derivatives'), env, ctx, { fetchFn, cache });
  assert.equal(await r2.text(), '{"ok":1}'); assert.equal(calls.length, 1); // served from cache
  for (const [, v] of r1.headers) assert.ok(!String(v).includes('CG-secret'));
});
test('refuses writes, unknown paths, and works only once the key is set', async () => {
  const fetchFn = async () => { throw new Error('should not fetch'); };
  assert.equal((await handle(req('/derivatives', { method: 'POST' }), { CG_API_KEY: 'k' }, {}, { fetchFn, cache: null })).status, 405);
  assert.equal((await handle(req('/coins/list'), { CG_API_KEY: 'k' }, {}, { fetchFn, cache: null })).status, 404);
  assert.equal((await handle(req('/derivatives'), {}, {}, { fetchFn, cache: null })).status, 503);
});
test('upstream errors pass through but are not cached', async () => {
  const cache = fakeCache(); const waits = [];
  const r = await handle(req('/derivatives'), { CG_API_KEY: 'k' }, { waitUntil: (p) => waits.push(p) }, { fetchFn: async () => new Response('{"error":"rate"}', { status: 429 }), cache });
  assert.equal(r.status, 429); assert.equal(waits.length, 0);
});
