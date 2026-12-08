// Solana wallet connection (Phantom, Solflare, Backpack and any injected provider) and USDC balance.
export const USDC_MINT = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';
export const DEFAULT_RPC = 'https://api.mainnet-beta.solana.com';

const MWA_URL = 'https://esm.sh/@solana-mobile/wallet-standard-mobile@0.7.1';
const APP_URL = 'https://esm.sh/@wallet-standard/app@1.1.1';
const CHAIN = 'solana:mainnet';
export const MWA_NAME = 'Mobile Wallet Adapter';

/**
 * Wallet Standard wallet -> the small provider shape Floor uses:
 * connect() -> { publicKey }, disconnect(), signTransaction(tx) -> { serialize() }.
 */
export function fromStandard(w) {
  let account = null;
  return {
    standard: w,
    async connect() {
      const res = await w.features['standard:connect'].connect();
      const accts = (res && res.accounts && res.accounts.length ? res.accounts : w.accounts) || [];
      account = accts.find((a) => !a.chains || a.chains.includes(CHAIN)) || accts[0] || null;
      if (!account) throw new Error('The wallet did not share an address.');
      return { publicKey: { toString: () => account.address } };
    },
    async disconnect() { const d = w.features['standard:disconnect']; if (d) await d.disconnect(); account = null; },
    async signTransaction(tx) {
      if (!account) throw new Error('Connect the wallet first.');
      const [out] = await w.features['solana:signTransaction'].signTransaction({ account, chain: CHAIN, transaction: tx.serialize() });
      return { serialize: () => out.signedTransaction };
    },
  };
}
export const usableStandard = (w) => !!(w && w.features && w.features['standard:connect'] && w.features['solana:signTransaction']
  && (!w.chains || !w.chains.length || w.chains.some((c) => String(c).startsWith('solana:'))));

let standardWallets = [];
/** Register Mobile Wallet Adapter (Android / Seeker; inside the dApp Store app too) and collect Wallet Standard wallets. */
export async function initWallets() {
  if (typeof window === 'undefined') return;
  try {
    const m = await import(MWA_URL);
    m.registerMwa({
      appIdentity: { name: 'Floor', uri: location.origin, icon: 'icons/icon-192.png' },
      authorizationCache: m.createDefaultAuthorizationCache(),
      chains: [CHAIN],
      chainSelector: m.createDefaultChainSelector(),
      onWalletNotFound: m.createDefaultWalletNotFoundHandler(),
    });
  } catch (e) { console.warn('Mobile Wallet Adapter unavailable:', e && e.message); }
  try {
    const { getWallets } = await import(APP_URL);
    const api = getWallets();
    const refresh = () => { standardWallets = api.get().filter(usableStandard); };
    refresh(); api.on('register', refresh); api.on('unregister', refresh);
  } catch (e) { console.warn('Wallet Standard unavailable:', e && e.message); }
}

export function providers() {
  const w = window, list = [];
  const add = (name, p) => { if (p && typeof p.connect === 'function' && !list.some((x) => x.p === p || x.name === name)) list.push({ name, p }); };
  add('Phantom', w.phantom && w.phantom.solana);
  add('Solflare', w.solflare);
  add('Backpack', w.backpack && w.backpack.solana);
  // Mobile Wallet Adapter first on phones; other standard wallets only if not already listed by name.
  for (const sw of [...standardWallets].sort((a, b) => (b.name === MWA_NAME) - (a.name === MWA_NAME))) {
    if (list.some((x) => x.name.toLowerCase() === String(sw.name).toLowerCase())) continue;
    list.push({ name: sw.name === MWA_NAME ? 'Mobile wallet (Seed Vault, Phantom, Solflare…)' : sw.name, p: fromStandard(sw), icon: sw.icon });
  }
  if (!list.length) add('Wallet', w.solana);
  return list;
}

export async function connect(provider) {
  const res = await provider.connect();
  const pk = (res && res.publicKey) || provider.publicKey;
  if (!pk) throw new Error('The wallet did not share an address.');
  return pk.toString();
}

export async function disconnect(provider) {
  try { await provider.disconnect(); } catch {}
}

export async function rpc(url, method, params) {
  const res = await fetch(url, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
  });
  if (!res.ok) throw new Error(`RPC ${res.status}: ${res.statusText}`);
  const j = await res.json();
  if (j.error) throw new Error(`RPC: ${j.error.message || 'error'}`);
  return j.result;
}

/** Sum of the wallet's USDC token accounts, in USDC. */
export async function usdcBalance(rpcUrl, owner) {
  const r = await rpc(rpcUrl, 'getTokenAccountsByOwner', [owner, { mint: USDC_MINT }, { encoding: 'jsonParsed', commitment: 'confirmed' }]);
  return (r && r.value ? r.value : []).reduce((sum, acc) => {
    const amt = acc.account && acc.account.data && acc.account.data.parsed && acc.account.data.parsed.info.tokenAmount;
    return sum + (amt ? Number(amt.uiAmountString ?? amt.uiAmount ?? 0) : 0);
  }, 0);
}

export const short = (pk) => (pk ? pk.slice(0, 4) + '…' + pk.slice(-4) : '');
