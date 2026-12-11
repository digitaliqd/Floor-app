import { handle } from './core.js';
export default { fetch: (req, env, ctx) => handle(req, env, ctx).catch(() => new Response(JSON.stringify({ error: 'Proxy error' }), { status: 502, headers: { 'content-type': 'application/json', 'access-control-allow-origin': 'https://www.floortrade.fun' } })) };
