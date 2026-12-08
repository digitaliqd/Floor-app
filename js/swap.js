// Spot swaps through Jupiter (Swap API v2, keyless), plus token search and safety signals.
// Order: GET  https://api.jup.ag/swap/v2/order?inputMint&outputMint&amount&taker  -> { transaction, requestId, outAmount, ... }
// Execute: POST https://api.jup.ag/swap/v2/execute { signedTransaction, requestId } -> { status, signature, code, error }
// Tokens: GET  https://lite-api.jup.ag/tokens/v2/search?query=...  (metadata, price, liquidity, audit, verification)
export const SOL = { mint: 'So11111111111111111111111111111111111111112', symbol: 'SOL', name: 'Solana', decimals: 9, verified: true };
export const USDC = { mint: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v', symbol: 'USDC', name: 'USD Coin', decimals: 6, verified: true };
const SWAP = 'https://api.jup.ag/swap/v2';
const TOKENS = 'https://lite-api.jup.ag/tokens/v2';
const WEB3 = 'https://esm.sh/@solana/web3.js@1.98.0';

const num = (v) => (v === null || v === undefined || v === '' || !isFinite(Number(v)) ? null : Number(v));
const https = (u) => (typeof u === 'string' && u.startsWith('https://') ? u : null);

/** Jupiter token record -> the fields Floor shows. */
export function normToken(t) {
  if (!t || !t.id) return null;
  const a = t.audit || {};
  return {
    mint: String(t.id), symbol: String(t.symbol || '?'), name: t.name ? String(t.name) : '', icon: https(t.icon),
    decimals: Number.isInteger(t.decimals) ? t.decimals : null,
    price: num(t.usdPrice), mcap: num(t.mcap), liquidity: num(t.liquidity), holders: num(t.holderCount),
    change24h: num(t.stats24h && t.stats24h.priceChange),
    change1h: num(t.stats1h && t.stats1h.priceChange),
    change5m: num(t.stats5m && t.stats5m.priceChange),
    change6h: num(t.stats6h && t.stats6h.priceChange),
    vol24h: t.stats24h ? (num(t.stats24h.buyVolume) || 0) + (num(t.stats24h.sellVolume) || 0) : null,
    vol1h: t.stats1h ? (num(t.stats1h.buyVolume) || 0) + (num(t.stats1h.sellVolume) || 0) : null,
    verified: !!t.isVerified, organic: t.organicScoreLabel ? String(t.organicScoreLabel) : null,
    mintOff: a.mintAuthorityDisabled === true ? true : a.mintAuthorityDisabled === false ? false : null,
    freezeOff: a.freezeAuthorityDisabled === true ? true : a.freezeAuthorityDisabled === false ? false : null,
    topHolders: num(a.topHoldersPercentage),
    createdAt: t.createdAt ? Date.parse(t.createdAt) || null : null,
    launchpad: t.launchpad ? String(t.launchpad) : null,
    graduated: !!(t.graduatedPool || t.graduatedAt),
  };
}

/** Plain-English safety signals for a token. level: ok | warn | bad. */
export function safety(tok, now = Date.now()) {
  if (!tok) return [];
  if (tok.mint === SOL.mint || tok.mint === USDC.mint) return [{ level: 'ok', text: 'Core Solana asset' }];
  const out = [];
  out.push(tok.verified ? { level: 'ok', text: 'Verified by Jupiter' } : { level: 'warn', text: 'Not verified: anyone can copy a name and logo' });
  if (tok.mintOff === false) out.push({ level: 'bad', text: 'Creator can still mint more tokens' });
  if (tok.freezeOff === false) out.push({ level: 'bad', text: 'Creator can freeze your tokens' });
  if (tok.mintOff && tok.freezeOff) out.push({ level: 'ok', text: 'Supply fixed, tokens cannot be frozen' });
  if (tok.topHolders != null) out.push(tok.topHolders > 30
    ? { level: 'warn', text: `Top holders own ${tok.topHolders.toFixed(0)}% of supply` }
    : { level: 'ok', text: `Top holders own ${tok.topHolders.toFixed(0)}% of supply` });
  if (tok.liquidity != null && tok.liquidity < 50_000) out.push({ level: 'warn', text: 'Low liquidity: prices can swing hard' });
  if (tok.organic === 'low') out.push({ level: 'warn', text: 'Little real trading activity' });
  if (tok.createdAt && now - tok.createdAt < 24 * 3600e3) out.push({ level: 'warn', text: 'Less than a day old' });
  return out;
}

/** "1.5" with 6 decimals -> "1500000" (string, exact; extra decimals are cut, never rounded up). */
export function toUnits(amount, decimals) {
  const s = String(amount ?? '').trim();
  if (!/^\d*\.?\d*$/.test(s) || s === '' || s === '.') return null;
  const [w, f = ''] = s.split('.');
  const units = (w || '0') + f.padEnd(decimals, '0').slice(0, decimals);
  const out = units.replace(/^0+(?=\d)/, '');
  return /^0+$/.test(out) ? null : out;
}
export const fromUnits = (units, decimals) => (units == null ? null : Number(units) / 10 ** decimals);

export async function searchTokens(query, { signal } = {}) {
  const q = String(query || '').trim();
  if (!q) return [];
  const r = await fetch(`${TOKENS}/search?query=${encodeURIComponent(q)}`, { signal });
  if (!r.ok) throw new Error('Token search failed (' + r.status + ')');
  const list = await r.json();
  return (Array.isArray(list) ? list : []).map(normToken).filter((t) => t && t.decimals != null);
}

/** Quote (no taker) or ready-to-sign order (with taker). */
export async function getOrder({ inputMint, outputMint, amount, taker }, { signal } = {}) {
  const p = new URLSearchParams({ inputMint, outputMint, amount });
  if (taker) p.set('taker', taker);
  const r = await fetch(`${SWAP}/order?${p}`, { signal });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || j.error || j.errorCode) throw new Error(j.error || j.errorMessage || ('Jupiter could not quote this swap (' + (j.errorCode || r.status) + ')'));
  return j;
}

function b64ToBytes(b64) { const s = atob(b64); const a = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) a[i] = s.charCodeAt(i); return a; }
function bytesToB64(bytes) { let s = ''; for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000)); return btoa(s); }

/**
 * Sign the order's transaction in the user's wallet, then land it through Jupiter's /execute.
 * If /execute refuses (for example it starts requiring an API key), send the same signed bytes over RPC.
 */
export async function signAndExecute({ provider, order, rpcUrl }) {
  if (!order || !order.transaction) throw new Error('No transaction to sign. Connect a wallet and get a fresh quote.');
  const web3 = await import(WEB3);
  const tx = web3.VersionedTransaction.deserialize(b64ToBytes(order.transaction));
  const signed = await provider.signTransaction(tx);
  const raw = signed.serialize();
  const r = await fetch(`${SWAP}/execute`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ signedTransaction: bytesToB64(raw), requestId: order.requestId }),
  }).catch(() => null);
  if (r && r.ok) {
    const j = await r.json();
    if (j.status === 'Success') return { signature: j.signature, via: 'jupiter' };
    throw new Error(j.error || 'Swap failed (code ' + j.code + ')');
  }
  if (r && r.status !== 401 && r.status !== 403) {
    const j = await r.json().catch(() => ({}));
    throw new Error(j.error || 'Swap failed (' + r.status + ')');
  }
  const conn = new web3.Connection(rpcUrl, 'confirmed');
  const sig = await conn.sendRawTransaction(raw, { skipPreflight: false, maxRetries: 3 });
  return { signature: sig, via: 'rpc' };
}
