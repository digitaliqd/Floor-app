// Floor news relay: a free Cloudflare Worker. Browsers cannot read news sites' RSS directly (no CORS),
// so this fetches the feeds, keeps headlines only, caches the result for 10 minutes and serves JSON.
// Deploy: Cloudflare dashboard > Workers & Pages > Create > Worker > paste worker.js (built by build.mjs)
// (or run `npx wrangler deploy` in this folder). Then put the worker URL in js/config.js (newsUrl).
import { FEEDS, parseFeed, merge } from './feeds.js';

const TTL = 600; // seconds
const UAS = ['FloorNews/1.0 (+https://floortrade.fun; headlines with links back)',
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36'];
const cors = { 'access-control-allow-origin': '*', 'access-control-allow-methods': 'GET', 'content-type': 'application/json; charset=utf-8' };

async function build() {
  const perFeed = await Promise.all(FEEDS.map(async (f) => {
    let error = 'empty';
    for (const url of [f.url, f.alt].filter(Boolean)) for (const ua of UAS) {
      try {
        const r = await fetch(url, { headers: { 'user-agent': ua, accept: 'application/rss+xml, application/xml, text/xml, */*' }, cf: { cacheTtl: TTL } });
        if (!r.ok) { error = r.status; continue; }
        const items = parseFeed(await r.text()).slice(0, 30);
        if (items.length) return { source: f.id, items };
      } catch (e) { error = 'fetch'; }
    }
    return { source: f.id, items: [], error };
  }));
  return {
    updated: Date.now(),
    sources: FEEDS.map((f) => { const p = perFeed.find((x) => x.source === f.id); return { id: f.id, name: f.name, ok: !p.error, count: p.items.length, ...(p.error ? { error: p.error } : {}) }; }),
    items: merge(perFeed),
  };
}

export default {
  async fetch(req, env, ctx) {
    if (req.method === 'OPTIONS') return new Response(null, { headers: cors });
    const url = new URL(req.url);
    if (url.pathname !== '/' && url.pathname !== '/news') return new Response('Not found', { status: 404, headers: cors });
    const cache = caches.default; const key = new Request(url.origin + '/news?v=3'); // bump v to skip the old saved copy after an update
    let res = await cache.match(key);
    if (!res) {
      res = new Response(JSON.stringify(await build()), { headers: { ...cors, 'cache-control': `public, max-age=${TTL}` } });
      ctx.waitUntil(cache.put(key, res.clone()));
    }
    return res;
  },
};
