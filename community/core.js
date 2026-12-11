// Floor Community API: a Cloudflare Worker with a D1 database (binding "DB").
// Sign-in with a Solana wallet signature (no email, no password), short posts, reports, admin moderation.
// Secrets/vars: SESSION_SECRET (secret, required), ADMINS (comma-separated wallet addresses).

export const ORIGINS = ['https://floortrade.fun', 'https://www.floortrade.fun', 'https://floor-app-sdkf.onrender.com'];
export const DOMAIN = 'floortrade.fun';
export const LIMITS = { maxLen: 280, minGapMs: 30e3, perDay: 30, hideAt: 3, signInMaxAgeMs: 10 * 60e3, sessionMs: 7 * 24 * 3600e3, page: 50 };

// ---------- base58 / base64url ----------
const B58 = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
export function b58decode(s) {
  if (typeof s !== 'string' || !s || /[^1-9A-HJ-NP-Za-km-z]/.test(s)) return null;
  const bytes = [];
  for (const ch of s) {
    let carry = B58.indexOf(ch);
    for (let i = 0; i < bytes.length; i++) { carry += bytes[i] * 58; bytes[i] = carry & 0xff; carry >>= 8; }
    while (carry) { bytes.push(carry & 0xff); carry >>= 8; }
  }
  for (const ch of s) { if (ch === '1') bytes.push(0); else break; }
  return Uint8Array.from(bytes.reverse());
}
export const isWallet = (s) => { const b = b58decode(s); return !!b && b.length === 32; };
const b64u = (bytes) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64u = (s) => { try { const t = s.replace(/-/g, '+').replace(/_/g, '/'); return Uint8Array.from(atob(t + '==='.slice((t.length + 3) % 4)), (c) => c.charCodeAt(0)); } catch { return null; } };
export const fromB64 = (s) => { try { return Uint8Array.from(atob(String(s)), (c) => c.charCodeAt(0)); } catch { return null; } };

// ---------- sign-in message ----------
export function signInMessage(wallet, issuedAt) {
  return `${DOMAIN} wants you to sign in to Floor Community with your Solana account:\n${wallet}\n\n` +
    'Sign in to post and report in Floor Community. This is not a transaction and costs nothing.\n\n' +
    `Issued At: ${issuedAt}`;
}
/** Returns the wallet if the message is a fresh Floor sign-in for that wallet, else null. */
export function checkSignIn(message, wallet, now = Date.now()) {
  if (typeof message !== 'string' || !isWallet(wallet)) return null;
  const m = message.match(/Issued At: (\S+)$/);
  if (!m) return null;
  const t = Date.parse(m[1]);
  if (!Number.isFinite(t) || now - t > LIMITS.signInMaxAgeMs || t - now > 60e3) return null;
  return message === signInMessage(wallet, m[1]) ? wallet : null;
}
export async function verifySig(wallet, message, sigBytes) {
  const pk = b58decode(wallet);
  if (!pk || pk.length !== 32 || !sigBytes || sigBytes.length !== 64) return false;
  const msg = new TextEncoder().encode(message);
  for (const alg of [{ name: 'Ed25519' }, { name: 'NODE-ED25519', namedCurve: 'NODE-ED25519' }]) {
    try { const key = await crypto.subtle.importKey('raw', pk, alg, false, ['verify']); return await crypto.subtle.verify(alg, key, sigBytes, msg); } catch {}
  }
  return false;
}

// ---------- sessions (HMAC-signed, no server storage) ----------
async function hmac(secret, data) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(data)));
}
export async function makeToken(secret, wallet, now = Date.now()) {
  const body = b64u(new TextEncoder().encode(JSON.stringify({ w: wallet, exp: now + LIMITS.sessionMs })));
  return `${body}.${b64u(await hmac(secret, body))}`;
}
export async function readToken(secret, token, now = Date.now()) {
  if (typeof token !== 'string' || !token.includes('.')) return null;
  const [body, sig] = token.split('.');
  const want = b64u(await hmac(secret, body));
  if (sig.length !== want.length) return null;
  let diff = 0; for (let i = 0; i < want.length; i++) diff |= want.charCodeAt(i) ^ sig.charCodeAt(i);
  if (diff) return null;
  try { const p = JSON.parse(new TextDecoder().decode(unb64u(body))); return p && isWallet(p.w) && p.exp > now ? p.w : null; } catch { return null; }
}

// ---------- post rules ----------
const URLISH = /(https?:\/\/|www\.|\b[a-z0-9-]+\.(com|io|xyz|fun|app|net|org|co|gg|ly|me|tv|to|link|site|online|live|finance|trade|money|club|pro|top|vip|cc|ru|cn|info|biz|dev|so|ai)\b|t\.me\/|discord\.gg)/i;
const ADDRESSISH = /\b[1-9A-HJ-NP-Za-km-z]{32,44}\b/;
/** Returns { body, ticker } or { error } (a message to show the poster). */
export function checkPost(rawBody, rawTicker) {
  const body = String(rawBody ?? '').replace(/\r/g, '').replace(/\n{3,}/g, '\n\n').trim();
  if (!body) return { error: 'Write something first.' };
  if ([...body].length > LIMITS.maxLen) return { error: `Keep it under ${LIMITS.maxLen} characters.` };
  if (URLISH.test(body)) return { error: 'Links are not allowed in Community. This keeps scam links out.' };
  if (ADDRESSISH.test(body)) return { error: 'Wallet and contract addresses are not allowed. Mention the ticker instead, e.g. $SOL.' };
  let ticker = String(rawTicker ?? '').trim().replace(/^\$/, '').toUpperCase();
  if (ticker && !/^[A-Z0-9]{1,10}$/.test(ticker)) return { error: 'Tickers are 1–10 letters or numbers.' };
  return { body, ticker: ticker || null };
}

// ---------- database ----------
const SCHEMA = [
  'CREATE TABLE IF NOT EXISTS posts (id INTEGER PRIMARY KEY AUTOINCREMENT, wallet TEXT NOT NULL, body TEXT NOT NULL, ticker TEXT, created INTEGER NOT NULL, reports INTEGER NOT NULL DEFAULT 0, hidden INTEGER NOT NULL DEFAULT 0)',
  'CREATE INDEX IF NOT EXISTS posts_wallet ON posts (wallet, created)',
  'CREATE TABLE IF NOT EXISTS reports (post_id INTEGER NOT NULL, wallet TEXT NOT NULL, created INTEGER NOT NULL, PRIMARY KEY (post_id, wallet))',
  'CREATE TABLE IF NOT EXISTS bans (wallet TEXT PRIMARY KEY, created INTEGER NOT NULL)',
];
let ready = null;
const ensure = (db) => (ready ||= db.batch(SCHEMA.map((s) => db.prepare(s))).catch((e) => { ready = null; throw e; }));
export const resetSchemaCacheForTests = () => { ready = null; };

// ---------- HTTP ----------
function cors(req) {
  const o = req.headers.get('origin');
  return {
    'access-control-allow-origin': ORIGINS.includes(o) ? o : ORIGINS[0],
    'access-control-allow-methods': 'GET, POST, DELETE, OPTIONS',
    'access-control-allow-headers': 'content-type, authorization',
    'access-control-max-age': '86400', vary: 'origin',
  };
}
const json = (req, data, status = 200) => new Response(JSON.stringify(data), { status, headers: { ...cors(req), 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } });
const admins = (env) => String(env.ADMINS || '').split(',').map((s) => s.trim()).filter(isWallet);

export async function handle(req, env, now = Date.now()) {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors(req) });
  if (!env.DB || !env.SESSION_SECRET) return json(req, { error: 'Community is not set up yet.' }, 503);
  const url = new URL(req.url); const path = url.pathname.replace(/\/+$/, '') || '/';
  const db = env.DB; await ensure(db);
  const auth = (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
  const me = auth ? await readToken(env.SESSION_SECRET, auth, now) : null;
  const isAdmin = !!me && admins(env).includes(me);
  const body = async () => { try { return await req.json(); } catch { return {}; } };
  const banned = async (w) => !!(await db.prepare('SELECT 1 FROM bans WHERE wallet = ?').bind(w).first());

  if (req.method === 'GET' && (path === '/posts' || path === '/')) {
    const before = Math.max(0, parseInt(url.searchParams.get('before') || '0', 10) || 0);
    const q = before
      ? db.prepare('SELECT p.id, p.wallet, p.body, p.ticker, p.created FROM posts p WHERE p.hidden = 0 AND p.id < ? AND p.wallet NOT IN (SELECT wallet FROM bans) ORDER BY p.id DESC LIMIT ?').bind(before, LIMITS.page)
      : db.prepare('SELECT p.id, p.wallet, p.body, p.ticker, p.created FROM posts p WHERE p.hidden = 0 AND p.wallet NOT IN (SELECT wallet FROM bans) ORDER BY p.id DESC LIMIT ?').bind(LIMITS.page);
    const { results } = await q.all();
    return json(req, { posts: results || [], me, isAdmin });
  }

  if (req.method === 'POST' && path === '/auth') {
    const { wallet, message, signature } = await body();
    if (!checkSignIn(message, wallet, now)) return json(req, { error: 'This sign-in request is out of date. Try again.' }, 400);
    if (!(await verifySig(wallet, message, fromB64(signature)))) return json(req, { error: 'The wallet signature did not match.' }, 401);
    if (await banned(wallet)) return json(req, { error: 'This wallet is blocked from Community.' }, 403);
    return json(req, { token: await makeToken(env.SESSION_SECRET, wallet, now), wallet, isAdmin: admins(env).includes(wallet) });
  }

  if (!me) return json(req, { error: 'Sign in with your wallet first.' }, 401);
  if (await banned(me)) return json(req, { error: 'This wallet is blocked from Community.' }, 403);

  if (req.method === 'POST' && path === '/posts') {
    const b = await body(); if (!b.agree) return json(req, { error: 'Please agree to the community rules first.' }, 400);
    const c = checkPost(b.body, b.ticker); if (c.error) return json(req, { error: c.error }, 400);
    const last = await db.prepare('SELECT MAX(created) AS t, SUM(CASE WHEN created > ? THEN 1 ELSE 0 END) AS n FROM posts WHERE wallet = ?').bind(now - 24 * 3600e3, me).first();
    if (last && last.t && now - last.t < LIMITS.minGapMs) return json(req, { error: 'Slow down: one post every 30 seconds.' }, 429);
    if (last && last.n >= LIMITS.perDay) return json(req, { error: `Daily limit reached (${LIMITS.perDay} posts). Try again tomorrow.` }, 429);
    const r = await db.prepare('INSERT INTO posts (wallet, body, ticker, created) VALUES (?, ?, ?, ?) RETURNING id').bind(me, c.body, c.ticker, now).first();
    return json(req, { post: { id: r.id, wallet: me, body: c.body, ticker: c.ticker, created: now } }, 201);
  }

  const m = path.match(/^\/posts\/(\d+)(\/report)?$/);
  if (m) {
    const id = Number(m[1]);
    const post = await db.prepare('SELECT id, wallet, hidden FROM posts WHERE id = ?').bind(id).first();
    if (!post) return json(req, { error: 'That post is gone.' }, 404);
    if (req.method === 'POST' && m[2]) {
      if (post.wallet === me) return json(req, { error: 'You cannot report your own post.' }, 400);
      const ins = await db.prepare('INSERT OR IGNORE INTO reports (post_id, wallet, created) VALUES (?, ?, ?)').bind(id, me, now).run();
      if (ins.meta && ins.meta.changes) await db.prepare('UPDATE posts SET reports = reports + 1, hidden = CASE WHEN reports + 1 >= ? THEN 1 ELSE hidden END WHERE id = ?').bind(LIMITS.hideAt, id).run();
      return json(req, { ok: true });
    }
    if (req.method === 'DELETE' && !m[2]) {
      if (post.wallet !== me && !isAdmin) return json(req, { error: 'You can only delete your own posts.' }, 403);
      await db.prepare('DELETE FROM posts WHERE id = ?').bind(id).run();
      await db.prepare('DELETE FROM reports WHERE post_id = ?').bind(id).run();
      return json(req, { ok: true });
    }
  }

  if (req.method === 'POST' && path === '/ban') {
    if (!isAdmin) return json(req, { error: 'Admins only.' }, 403);
    const { wallet } = await body();
    if (!isWallet(wallet) || admins(env).includes(wallet)) return json(req, { error: 'Not a wallet that can be banned.' }, 400);
    await db.prepare('INSERT OR IGNORE INTO bans (wallet, created) VALUES (?, ?)').bind(wallet, now).run();
    return json(req, { ok: true });
  }
  if (req.method === 'GET' && path === '/reported') {
    if (!isAdmin) return json(req, { error: 'Admins only.' }, 403);
    const { results } = await db.prepare('SELECT id, wallet, body, ticker, created, reports, hidden FROM posts WHERE reports > 0 ORDER BY reports DESC, id DESC LIMIT 100').all();
    return json(req, { posts: results || [] });
  }
  if (req.method === 'POST' && /^\/posts\/\d+\/restore$/.test(path)) {
    if (!isAdmin) return json(req, { error: 'Admins only.' }, 403);
    await db.prepare('UPDATE posts SET hidden = 0, reports = 0 WHERE id = ?').bind(Number(path.split('/')[2])).run();
    await db.prepare('DELETE FROM reports WHERE post_id = ?').bind(Number(path.split('/')[2])).run();
    return json(req, { ok: true });
  }
  return json(req, { error: 'Not found' }, 404);
}
