// Wallet tab portfolio: SOL and every token the connected wallet holds, valued with Jupiter prices.
// Reads balances from the user's RPC (Token and Token-2022 programs) and token data from Jupiter (keyless).
import { rpc } from './wallet.js';
import { SOL, normToken, safety } from './swap.js';
import { riskLevel } from './launches.js';

export const TOKEN_PROGRAM = 'TokenkegQfeZyiLWbXKF7ksMhw8bPHrAD6znNnHaV1ZA';
export const TOKEN_2022 = 'TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb';
const SEARCH = 'https://lite-api.jup.ag/tokens/v2/search?query=';
const SMALL_USD = 1;

/** getTokenAccountsByOwner (jsonParsed) results -> Map(mint -> { amount, decimals }), summing accounts, skipping zero. */
export function parseTokenAccounts(...results) {
  const out = new Map();
  for (const r of results) for (const acc of (r && r.value) || []) {
    const info = acc && acc.account && acc.account.data && acc.account.data.parsed && acc.account.data.parsed.info;
    const ta = info && info.tokenAmount;
    if (!info || !ta) continue;
    const amt = Number(ta.uiAmountString ?? ta.uiAmount ?? 0);
    if (!(amt > 0)) continue;
    const prev = out.get(info.mint);
    out.set(info.mint, { amount: (prev ? prev.amount : 0) + amt, decimals: ta.decimals });
  }
  return out;
}

/** Balances + Jupiter token records -> holdings sorted by USD value, with safety level. */
export function buildHoldings(balances, tokens, now = Date.now()) {
  const byMint = new Map(tokens.filter(Boolean).map((t) => [t.mint, t]));
  const list = [];
  for (const [mint, b] of balances) {
    const t = byMint.get(mint);
    const value = t && t.price != null ? b.amount * t.price : null;
    const flags = t ? safety(t, now) : [{ level: 'warn', text: 'Unknown token: no market data found' }];
    list.push({
      mint, amount: b.amount, value,
      token: t || { mint, symbol: mint.slice(0, 4) + '…', name: 'Unknown token', decimals: b.decimals, icon: null },
      known: !!t, flags, risk: riskLevel(flags),
    });
  }
  list.sort((a, b) => (b.value ?? -1) - (a.value ?? -1) || b.amount - a.amount);
  const total = list.reduce((s, h) => s + (h.value || 0), 0);
  return { list, total, main: list.filter((h) => h.value != null && h.value >= SMALL_USD), small: list.filter((h) => !(h.value != null && h.value >= SMALL_USD)) };
}

async function fetchTokens(mints, signal) {
  const out = [];
  for (let i = 0; i < mints.length; i += 50) {
    const r = await fetch(SEARCH + encodeURIComponent(mints.slice(i, i + 50).join(',')), { signal });
    if (r.status === 429) throw new Error('busy');
    if (!r.ok) throw new Error('Jupiter ' + r.status);
    const j = await r.json();
    out.push(...(Array.isArray(j) ? j : []).map(normToken));
  }
  return out;
}

export async function loadPortfolio(rpcUrl, owner, { signal } = {}) {
  const [lam, a, b] = await Promise.all([
    rpc(rpcUrl, 'getBalance', [owner, { commitment: 'confirmed' }]),
    rpc(rpcUrl, 'getTokenAccountsByOwner', [owner, { programId: TOKEN_PROGRAM }, { encoding: 'jsonParsed', commitment: 'confirmed' }]),
    rpc(rpcUrl, 'getTokenAccountsByOwner', [owner, { programId: TOKEN_2022 }, { encoding: 'jsonParsed', commitment: 'confirmed' }]).catch(() => null),
  ]);
  const balances = parseTokenAccounts(a, b);
  const sol = (lam && lam.value != null ? lam.value : lam) / 1e9;
  if (sol > 0) balances.set(SOL.mint, { amount: (balances.get(SOL.mint)?.amount || 0) + sol, decimals: 9 });
  const tokens = balances.size ? await fetchTokens([...balances.keys()], signal) : [];
  return buildHoldings(balances, tokens);
}

// ---------- UI ----------
const fmtUsd = (v) => (v == null ? '—' : v.toLocaleString('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: v < 1 ? 4 : 2 }));
const fmtAmt = (v) => v.toLocaleString('en-US', { maximumFractionDigits: v >= 1000 ? 2 : v >= 1 ? 4 : 6 });

if (typeof document !== 'undefined' && document.getElementById('pfList')) {
  const $ = (id) => document.getElementById(id);
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
  let w = {}; let data = null; let at = 0; let busy = false; let showSmall = false;

  function row(h) {
    const r = el('div', 'pfRow'); r.setAttribute('role', 'listitem');
    const ic = el('div', 'lnIc');
    if (h.token.icon) { const im = el('img'); im.src = h.token.icon; im.alt = ''; im.loading = 'lazy'; im.referrerPolicy = 'no-referrer'; im.onerror = () => im.remove(); ic.append(im); }
    else ic.textContent = (h.token.symbol || '?').slice(0, 1);
    const main = el('button', 'pfMain'); main.type = 'button';
    main.setAttribute('aria-label', `Details for ${h.token.symbol}`);
    const top = el('div', 'lnTop'); top.append(el('strong', null, h.token.symbol), el('span', 'lnName', h.token.name));
    const sub = el('div', 'lnSub', `${fmtAmt(h.amount)} ${h.token.symbol}`);
    const ch = h.token.change24h;
    if (ch != null) sub.append(el('span', ch >= 0 ? 'lnUp' : 'lnDn', ` ${ch >= 0 ? '+' : ''}${ch.toFixed(1)}% 24h`));
    main.append(top, sub);
    if (h.risk !== 'ok') { const worst = h.flags.find((f) => f.level === h.risk); main.append(el('div', 'lnRisk ' + h.risk, (h.risk === 'bad' ? 'Red flag: ' : 'Caution: ') + worst.text)); }
    if (h.known) main.addEventListener('click', () => window.dispatchEvent(new CustomEvent('floor:token', { detail: { mint: h.mint, token: h.token } })));
    else main.disabled = true;
    const right = el('div', 'pfRight');
    right.append(el('div', 'pfVal', fmtUsd(h.value)));
    if (h.known) {
      const sell = el('button', 'btn sm pfSwap', 'Swap'); sell.type = 'button';
      sell.setAttribute('aria-label', 'Swap ' + h.token.symbol);
      sell.addEventListener('click', () => window.dispatchEvent(new CustomEvent('floor:sell', { detail: { mint: h.mint, token: h.token } })));
      right.append(sell);
    }
    r.append(ic, main, right);
    return r;
  }

  function draw() {
    const list = $('pfList');
    if (!w.pk) { $('pfTotal').textContent = '—'; list.replaceChildren(el('p', 'opt', 'Connect a wallet to see what you hold.')); $('pfSmall').hidden = true; return; }
    if (!data) return;
    $('pfTotal').textContent = fmtUsd(data.total);
    const rows = showSmall ? data.list : data.main;
    list.replaceChildren(...(rows.length ? rows.map(row) : [el('p', 'opt', data.list.length ? 'Only small balances under $1.' : 'This wallet holds no SOL or tokens yet.')]));
    $('pfSmall').hidden = !data.small.length;
    $('pfSmall').textContent = showSmall ? 'Hide small and unknown balances' : `Show ${data.small.length} small or unknown balance${data.small.length === 1 ? '' : 's'}`;
  }

  async function load(force = false) {
    if (!w.pk || busy || (!force && Date.now() - at < 30e3)) { draw(); return; }
    busy = true; $('pfState').textContent = 'loading'; $('pfState').className = 'live';
    const pk = w.pk;
    try {
      const d = await loadPortfolio(w.rpcUrl, pk);
      if (pk !== w.pk) return;
      data = d; at = Date.now(); $('pfState').textContent = 'live'; $('pfState').className = 'live on';
    } catch (e) {
      $('pfState').textContent = 'offline'; $('pfState').className = 'live';
      if (!data) $('pfList').replaceChildren(el('p', 'opt', e.message === 'busy' ? 'Jupiter is busy. Tap Refresh in a moment.' : 'Could not read balances. Tap Refresh, or set another RPC under Connect wallet.'));
    } finally { busy = false; }
    draw();
  }

  window.addEventListener('floor:wallet', (e) => {
    const n = e.detail || {};
    if (n.pk !== w.pk) { data = null; at = 0; }
    w = n; draw(); if (w.pk && location.hash === '#wallet') load();
  });
  window.addEventListener('hashchange', () => { if (location.hash === '#wallet') load(); });
  $('pfRefresh').addEventListener('click', () => load(true));
  $('pfSmall').addEventListener('click', () => { showSmall = !showSmall; draw(); });
  draw();
}
