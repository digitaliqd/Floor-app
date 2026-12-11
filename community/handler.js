import { handle } from './core.js';
export default { fetch: (req, env) => handle(req, env).catch((e) => new Response(JSON.stringify({ error: 'Server error' }), { status: 500, headers: { 'content-type': 'application/json', 'access-control-allow-origin': 'https://www.floortrade.fun' } })) };
