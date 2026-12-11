// Floor CoinGecko proxy: a Cloudflare Worker that holds the CoinGecko API key (secret CG_API_KEY) so it never
// ships in the app or the repo. It forwards only the read-only endpoints Floor's Risk Check uses, with fixed
// query parameters, and caches answers at the edge so the key's rate limit is shared sensibly.

export const ORIGINS = ['https://floortrade.fun', 'https://www.floortrade.fun', 'https://floor-app-sdkf.onrender.com'];
export const UPSTREAM = 'https://pro-api.coingecko.com/api/v3';
const ADDR = '[1-9A-HJ-NP-Za-km-z]{32,44}';
// [path pattern, allowed query keys, cache seconds]
export const ROUTES = [
  [/^\/coins\/[a-z0-9-]{1,80}\/ohlc$/, ['vs_currency', 'days', 'interval', 'precision'], 300],
  [/^\/search$/, ['query'], 86400],
  [/^\/derivatives$/, ['include_tickers'], 120],
  [/^\/simple\/price$/, ['ids', 'vs_currencies', 'include_24hr_change'], 60],
  [new RegExp(`^/onchain/networks/solana/tokens/${ADDR}/(info|pools|top_holders)$`), ['page', 'include', 'sort'], 600],
  [new RegExp(`^/onchain/networks/solana/pools/${ADDR}/trades$`), ['trade_volume_in_usd_greater_than', 'token'], 60],
  [new RegExp(`^/onchain/networks/solana/pools/${ADDR}/ohlcv/(minute|hour|day)$`), ['aggregate', 'limit', 'currency', 'token', 'before_timestamp'], 300],
];

export function route(pathname, search) {
  for (const [re, keys, ttl] of ROUTES) {
    if (!re.test(pathname)) continue;
    const q = new URLSearchParams();
    for (const [k, v] of new URLSearchParams(search)) {
      if (!keys.includes(k) || v.length > 100) return null; // unknown or oversized parameter: refuse
      q.append(k, v);
    }
    q.sort();
    const qs = q.toString();
    return { path: pathname + (qs ? '?' + qs : ''), ttl };
  }
  return null;
}

function cors(req) {
  const o = req.headers.get('origin');
  return { 'access-control-allow-origin': ORIGINS.includes(o) ? o : ORIGINS[0], 'access-control-allow-methods': 'GET, OPTIONS', 'access-control-max-age': '86400', vary: 'origin' };
}
const json = (req, data, status) => new Response(JSON.stringify(data), { status, headers: { ...cors(req), 'content-type': 'application/json' } });

export async function handle(req, env, ctx, { fetchFn = fetch, cache = (typeof caches !== 'undefined' ? caches.default : null) } = {}) {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors(req) });
  if (req.method !== 'GET') return json(req, { error: 'Only GET is allowed.' }, 405);
  if (!env.CG_API_KEY) return json(req, { error: 'Proxy is not set up yet.' }, 503);
  const url = new URL(req.url);
  const r = route(url.pathname, url.search);
  if (!r) return json(req, { error: 'This request is not allowed.' }, 404);
  const key = new Request('https://cg-cache.floor/' + r.path);
  let res = cache ? await cache.match(key) : null;
  if (!res) {
    const up = await fetchFn(UPSTREAM + r.path, { headers: { accept: 'application/json', 'x-cg-pro-api-key': env.CG_API_KEY } });
    const body = await up.text();
    res = new Response(body, { status: up.status, headers: { 'content-type': 'application/json', 'cache-control': `public, max-age=${up.ok ? r.ttl : 15}` } });
    if (up.ok && cache && ctx && ctx.waitUntil) ctx.waitUntil(cache.put(key, res.clone()));
  }
  const out = new Response(res.body, res);
  for (const [k, v] of Object.entries(cors(req))) out.headers.set(k, v);
  out.headers.delete('set-cookie');
  return out;
}
