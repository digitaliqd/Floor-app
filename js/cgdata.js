// CoinGecko data for Risk Check. With CONFIG.cgProxy set, every call goes through Floor's proxy, which holds
// the API key (Analyst plan: hourly candles, top holders). Without it, CoinGecko's public endpoints are used.
import { CONFIG } from './config.js';

const PUBLIC_V3 = 'https://api.coingecko.com/api/v3';
const PUBLIC_ONCHAIN = 'https://api.geckoterminal.com/api/v2';
const proxy = () => (CONFIG.cgProxy || '').replace(/\/+$/, '');
export const hasKey = () => !!proxy();

/** Map a CoinGecko API path (as in the docs, e.g. /onchain/networks/solana/...) to a URL. */
export function urlFor(path, base = proxy()) {
  if (base) return base + path;
  return path.startsWith('/onchain/') ? PUBLIC_ONCHAIN + path.slice('/onchain'.length) : PUBLIC_V3 + path;
}

const cache = new Map();
async function get(path, ttlMs = 120e3, { signal } = {}) {
  const c = cache.get(path);
  if (c && Date.now() - c.at < ttlMs) return c.data;
  const r = await fetch(urlFor(path), { headers: { accept: 'application/json' }, signal });
  if (r.status === 429) throw new Error('CoinGecko is busy. Try again in a minute.');
  if (!r.ok) { const e = new Error('CoinGecko ' + r.status); e.status = r.status; throw e; }
  const data = await r.json();
  cache.set(path, { at: Date.now(), data });
  return data;
}

const COIN_IDS = { SOL: 'solana', BTC: 'bitcoin', ETH: 'ethereum', JUP: 'jupiter-exchange-solana', BONK: 'bonk', WIF: 'dogwifcoin', JTO: 'jito-governance-token', PYTH: 'pyth-network', HYPE: 'hyperliquid', XRP: 'ripple', DOGE: 'dogecoin', SUI: 'sui', BNB: 'binancecoin' };
/** CoinGecko coin id for a ticker: known ids first, else the best-ranked exact symbol match from /search. */
export async function coinId(symbol, opts) {
  const S = String(symbol || '').toUpperCase().replace(/-PERP$/, '');
  if (COIN_IDS[S]) return COIN_IDS[S];
  const j = await get('/search?query=' + encodeURIComponent(S), 24 * 3600e3, opts);
  const hits = (j.coins || []).filter((c) => String(c.symbol).toUpperCase() === S);
  hits.sort((a, b) => (a.market_cap_rank ?? 1e9) - (b.market_cap_rank ?? 1e9));
  return hits[0] ? hits[0].id : null;
}

/** Candles for a coin: hourly over 7 days with the key, 30-minute over 1 day on the public API (days must be 1, 7, 14, 30...). */
export async function coinCandles(id, opts) {
  if (hasKey()) return { rows: await get(`/coins/${id}/ohlc?vs_currency=usd&days=7&interval=hourly`, 300e3, opts), perDay: 24, label: '1-hour candles, 7 days' };
  return { rows: await get(`/coins/${id}/ohlc?vs_currency=usd&days=1`, 300e3, opts), perDay: 48, label: '30-minute candles, 1 day' };
}
export const derivatives = (opts) => get('/derivatives', 120e3, opts);

const NET = '/onchain/networks/solana';
export const tokenInfo = (mint, opts) => get(`${NET}/tokens/${mint}/info`, 600e3, opts);
export const tokenPools = (mint, opts) => get(`${NET}/tokens/${mint}/pools?page=1`, 120e3, opts);
export const poolCandles = (pool, mint, opts) => get(`${NET}/pools/${pool}/ohlcv/hour?aggregate=1&limit=168&currency=usd&token=${mint}`, 300e3, opts);
export const poolTrades = (pool, opts) => get(`${NET}/pools/${pool}/trades`, 60e3, opts);
/** Top holders need the Analyst key; returns null without it or when unavailable. */
export async function topHolders(mint, opts) {
  if (!hasKey()) return null;
  try { return await get(`${NET}/tokens/${mint}/top_holders`, 600e3, opts); } catch { return null; }
}
