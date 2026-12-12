// Swap screen: pick two tokens, see a live Jupiter quote and safety signals, sign in the wallet.
import { SOL, USDC, searchTokens, getOrder, signAndExecute, safety, toUnits, fromUnits } from './swap.js';
import { rpc } from './wallet.js';

const $ = (id) => document.getElementById(id);
// Popular tokens by mint: SOL, USDC, JUP, BONK, WIF, JTO, PYTH, RAY. One request fetches them all
// (Jupiter's token search takes a comma-separated list of mints; its keyless limit is small).
const POPULAR = ['So11111111111111111111111111111111111111112', 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v',
  'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN', 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263',
  'EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm', 'jtojtomepa8beP8AuQc6eXt5FriJwfFMwQx2v2f9mCL',
  'HZ1JovNiVvGrGNiiYvEozEVgZ58xaU3RKwX8eACQBCt3', '4k3Dyjzvzp8eMZWUXbBCjEvwSkkk59S5iCNLY3QrkX6R'];
const st = { from: { ...USDC }, to: { ...SOL }, quote: null, wallet: {}, busy: false, bal: {}, picking: null };
const meta = new Map([[SOL.mint, { ...SOL }], [USDC.mint, { ...USDC }]]);   // mint -> full token record

const fmt = (v, d = 6) => (v == null || !isFinite(v) ? '—' : v.toLocaleString('en-US', { maximumFractionDigits: v >= 1000 ? 2 : v >= 1 ? 4 : d }));
const usd = (v) => (v == null || !isFinite(v) ? '' : '≈ ' + v.toLocaleString('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: v < 1 ? 4 : 2 }));
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// ---------- Perps / Swap switch ----------
function showPane(which) {
  const swap = which === 'swap';
  $('perpsPane').hidden = swap; $('swapPane').hidden = !swap;
  $('tsPerps').setAttribute('aria-pressed', String(!swap)); $('tsSwap').setAttribute('aria-pressed', String(swap));
  try { localStorage.setItem('floor.tradepane.v1', swap ? 'swap' : 'perps'); } catch {}
  if (swap) { refreshMeta(); requestQuote(); }
}
$('tsPerps').addEventListener('click', () => showPane('perps'));
$('tsSwap').addEventListener('click', () => showPane('swap'));

// ---------- token buttons, balances, safety ----------
function tokBtnHtml(t) {
  const img = t.icon ? `<img src="${esc(t.icon)}" alt="" width="22" height="22" referrerpolicy="no-referrer">` : '<span class="ph"></span>';
  return `${img}<span>${esc(t.symbol)}</span><span class="car">&#9662;</span>`;
}
function drawTokens() {
  window.dispatchEvent(new CustomEvent('floor:swappair', { detail: { from: st.from, to: st.to } }));
  $('swFromBtn').innerHTML = tokBtnHtml(st.from);
  $('swToBtn').innerHTML = tokBtnHtml(st.to);
  const b = st.bal[st.from.mint];
  $('swFromBal').textContent = b != null ? `Balance: ${fmt(b)} ${st.from.symbol}` : '';
  $('swMax').hidden = !(b > 0);
  // safety for the token that is not SOL or USDC (the one people need to check)
  const core = (t) => t.mint === SOL.mint || t.mint === USDC.mint;
  const focus = !core(st.to) ? st.to : !core(st.from) ? st.from : st.to;
  $('swSafeH').textContent = 'Safety check: ' + focus.symbol;
  const sig = safety(focus);
  $('swSafe').innerHTML = sig.map((x) => `<li class="${x.level}">${esc(x.text)}</li>`).join('')
    + (focus.liquidity != null ? `<li class="info">Liquidity ${esc(usd(focus.liquidity).replace('≈ ', ''))}${focus.holders ? ' · ' + esc(focus.holders.toLocaleString('en-US')) + ' holders' : ''}</li>` : '');
}
async function refreshMeta() {
  // fill in icons, prices and audit data for the two chosen tokens
  const need = ['from', 'to'].filter((side) => !(st[side].icon && st[side].price != null));
  if (need.length) {
    try {
      const hits = await searchTokens(need.map((side) => st[side].mint).join(','));
      for (const hit of hits) { meta.set(hit.mint, hit); for (const side of need) if (st[side].mint === hit.mint) st[side] = hit; }
    } catch {}
  }
  drawTokens(); drawUsd();
}
async function loadBalances() {
  const w = st.wallet; st.bal = {};
  if (!w.pk || !w.rpcUrl) { drawTokens(); return; }
  if (w.usdc != null) st.bal[USDC.mint] = w.usdc;
  try { const lam = await rpc(w.rpcUrl, 'getBalance', [w.pk, { commitment: 'confirmed' }]); st.bal[SOL.mint] = (lam && lam.value != null ? lam.value : lam) / 1e9; } catch {}
  for (const t of [st.from, st.to]) {
    if (t.mint === SOL.mint || t.mint === USDC.mint) continue;
    try {
      const r = await rpc(w.rpcUrl, 'getTokenAccountsByOwner', [w.pk, { mint: t.mint }, { encoding: 'jsonParsed', commitment: 'confirmed' }]);
      st.bal[t.mint] = (r && r.value ? r.value : []).reduce((s, a) => s + Number(a.account?.data?.parsed?.info?.tokenAmount?.uiAmountString || 0), 0);
    } catch {}
  }
  drawTokens();
}

// ---------- quotes (Jupiter's keyless limit is about one request every two seconds) ----------
let qTimer = null, lastQuote = 0, qCtl = null;
function requestQuote() { clearTimeout(qTimer); qTimer = setTimeout(runQuote, Math.max(700, 2100 - (Date.now() - lastQuote))); }
function drawUsd() {
  const amt = Number($('swIn').value);
  $('swFromUsd').textContent = st.from.price != null && amt > 0 ? usd(amt * st.from.price) : '';
}
async function runQuote() {
  drawUsd();
  const units = toUnits($('swIn').value, st.from.decimals);
  st.quote = null; $('swQuote').hidden = true; $('swOut').textContent = '0'; $('swToUsd').textContent = '';
  if (!units || st.from.mint === st.to.mint) { setGo(); return; }
  if (qCtl) qCtl.abort(); qCtl = new AbortController();
  lastQuote = Date.now(); $('swNote').textContent = 'Getting the best price…';
  try {
    const q = await getOrder({ inputMint: st.from.mint, outputMint: st.to.mint, amount: units }, { signal: qCtl.signal });
    st.quote = q;
    const out = fromUnits(q.outAmount, st.to.decimals), inn = fromUnits(q.inAmount, st.from.decimals);
    $('swOut').textContent = fmt(out);
    $('swToUsd').textContent = q.outUsdValue != null ? usd(Number(q.outUsdValue)) : '';
    $('swRate').textContent = `1 ${st.from.symbol} = ${fmt(out / inn)} ${st.to.symbol}`;
    const imp = Math.abs(Number(q.priceImpactPct || 0)) * 100;
    $('swImpact').textContent = imp < 0.01 ? '< 0.01%' : imp.toFixed(2) + '%';
    $('swImpact').className = imp > 3 ? 'bad' : imp > 1 ? 'warn' : '';
    window.dispatchEvent(new CustomEvent('floor:swapquote', { detail: { from: st.from, to: st.to, usd: q.outUsdValue != null ? Number(q.outUsdValue) : null, impactPct: imp, feeBps: q.feeBps != null ? Number(q.feeBps) : null, inUsd: st.from.price > 0 ? inn * st.from.price : null } }));
    $('swFee').textContent = q.feeBps != null ? (q.feeBps / 100).toFixed(2) + '%' : '—';
    $('swRoute').textContent = q.router === 'metis' ? 'Jupiter router' : q.router ? String(q.router) : 'Jupiter';
    $('swQuote').hidden = false;
    $('swNote').textContent = imp > 3 ? 'High price impact: this trade moves the price a lot. Consider a smaller amount.' : '';
  } catch (e) {
    if (e.name === 'AbortError') return;
    $('swNote').textContent = e.message;
  }
  setGo();
}
// Risk Check's sizing asks for a dollar amount; convert it to the token being paid with.
window.addEventListener('floor:swapsize', (e) => {
  const usdAmt = Number(e.detail && e.detail.usd), p = Number(st.from.price);
  if (!(usdAmt > 0)) return;
  if (!(p > 0)) { $('swNote').textContent = `No ${st.from.symbol} price yet, so enter about $${usdAmt.toFixed(2)} worth yourself.`; return; }
  const dec = Math.min(st.from.decimals, 6);
  const amt = Math.floor((usdAmt / p) * 10 ** dec) / 10 ** dec;
  if (!(amt > 0)) return;
  const txt = amt.toFixed(dec);
  $('swIn').value = txt.includes('.') ? txt.replace(/0+$/, '').replace(/\.$/, '') : txt;
  requestQuote();
  $('swIn').scrollIntoView({ behavior: 'smooth', block: 'center' });
});
$('swIn').addEventListener('input', () => { $('swIn').value = $('swIn').value.replace(',', '.').replace(/[^\d.]/g, ''); requestQuote(); });
$('swMax').addEventListener('click', () => {
  const b = st.bal[st.from.mint]; if (!(b > 0)) return;
  const keep = st.from.mint === SOL.mint ? 0.01 : 0;          // leave SOL for network fees
  $('swIn').value = String(Math.max(0, Math.floor((b - keep) * 10 ** Math.min(st.from.decimals, 6)) / 10 ** Math.min(st.from.decimals, 6)));
  requestQuote();
});
$('swFlip').addEventListener('click', () => { [st.from, st.to] = [st.to, st.from]; drawTokens(); refreshMeta(); loadBalances(); requestQuote(); });

// ---------- swap ----------
function setGo() {
  const b = $('swGo'), w = st.wallet;
  const amt = Number($('swIn').value), bal = st.bal[st.from.mint];
  b.disabled = false;
  if (!w.pk) { b.textContent = 'Connect wallet'; return; }
  if (st.busy) { b.textContent = 'Waiting for wallet…'; b.disabled = true; return; }
  if (!(amt > 0)) { b.textContent = 'Enter an amount'; b.disabled = true; return; }
  if (bal != null && amt > bal) { b.textContent = `Not enough ${st.from.symbol}`; b.disabled = true; return; }
  if (!st.quote) { b.textContent = 'Getting price…'; b.disabled = true; return; }
  b.textContent = `Swap ${st.from.symbol} for ${st.to.symbol}`;
}
$('swGo').addEventListener('click', async () => {
  const w = st.wallet;
  if (!w.pk) { $('walletBtn').click(); return; }
  const units = toUnits($('swIn').value, st.from.decimals); if (!units) return;
  st.busy = true; setGo(); $('swNote').textContent = 'Preparing the transaction…';
  try {
    const order = await getOrder({ inputMint: st.from.mint, outputMint: st.to.mint, amount: units, taker: w.pk });
    $('swNote').textContent = 'Approve the swap in your wallet…';
    const res = await signAndExecute({ provider: w.provider, order, rpcUrl: w.rpcUrl });
    const link = 'https://solscan.io/tx/' + encodeURIComponent(res.signature);
    $('swNote').innerHTML = `Swap sent. <a href="${link}" target="_blank" rel="noopener">View on Solscan</a>`;
    $('swIn').value = ''; st.quote = null;
    setTimeout(loadBalances, 4000);
  } catch (e) {
    $('swNote').textContent = /reject|denied|cancel/i.test(e.message) ? 'You cancelled the swap in your wallet.' : 'Swap failed: ' + e.message;
  }
  st.busy = false; setGo(); requestQuote();
});

// ---------- token picker ----------
function openPick(side) {
  st.picking = side; $('tokPick').hidden = false; $('tokQ').value = ''; drawList(null); $('tokQ').focus();
}
function closePick() { $('tokPick').hidden = true; ($(st.picking === 'from' ? 'swFromBtn' : 'swToBtn')).focus(); st.picking = null; }
function rowHtml(t) {
  const flags = safety(t); const bad = flags.some((f) => f.level === 'bad'); const warn = !bad && flags.some((f) => f.level === 'warn');
  const img = t.icon ? `<img src="${esc(t.icon)}" alt="" width="32" height="32" loading="lazy" referrerpolicy="no-referrer">` : '<span class="ph"></span>';
  const badge = t.verified ? '<span class="vf" title="Verified by Jupiter">&#10003;</span>' : '';
  const risk = bad ? '<span class="rk bad">High risk</span>' : warn ? '<span class="rk warn">Check risks</span>' : '';
  return `<button type="button" class="tokRow" role="option" data-mint="${esc(t.mint)}">${img}<span class="tn"><b>${esc(t.symbol)} ${badge}</b><small>${esc(t.name)}</small></span><span class="tm">${t.mcap ? 'MC ' + esc(usd(t.mcap).replace('≈ ', '')) : ''}${risk}</span></button>`;
}
let sTimer = null, sCtl = null, popular = null, popularLoad = null, listSeq = 0;
async function drawList(q) {
  const box = $('tokList'); const my = ++listSeq;   // only the latest request may draw
  if (!q) {
    if (!popular) {
      box.innerHTML = '<p class="opt">Loading popular tokens…</p>';

      popularLoad = popularLoad || searchTokens(POPULAR.join(','))
        .then((hits) => { popular = POPULAR.map((m) => hits.find((t) => t.mint === m)).filter(Boolean); popular.forEach((t) => meta.set(t.mint, t)); })
        .catch(() => { popularLoad = null; popular = null; });
      await popularLoad;
      if (my !== listSeq) return;
      if (!popular) { box.innerHTML = '<p class="opt">Could not load popular tokens. Search by name or address.</p>'; return; }
    }
    box.innerHTML = '<p class="opt">Popular</p>' + popular.map(rowHtml).join('');
    return;
  }
  if (sCtl) sCtl.abort(); sCtl = new AbortController();
  box.innerHTML = '<p class="opt">Searching…</p>';
  try {
    const list = (await searchTokens(q, { signal: sCtl.signal })).slice(0, 20);
    if (my !== listSeq) return;
    list.forEach((t) => meta.set(t.mint, t));
    box.innerHTML = list.length ? list.map(rowHtml).join('') : '<p class="opt">No tokens found. Check the spelling, or paste the token address.</p>';
  } catch (e) { if (e.name !== 'AbortError' && my === listSeq) box.innerHTML = '<p class="opt">' + (/429/.test(e.message) ? 'Too many searches at once. Wait a moment and type again.' : 'Search failed. Try again.') + '</p>'; }
}
$('tokQ').addEventListener('input', () => { clearTimeout(sTimer); const q = $('tokQ').value.trim(); sTimer = setTimeout(() => drawList(q), q ? 600 : 0); });
$('tokList').addEventListener('click', (e) => {
  const b = e.target.closest('.tokRow'); if (!b) return;
  const t = meta.get(b.dataset.mint); if (!t) return;
  const side = st.picking, other = side === 'from' ? 'to' : 'from';
  if (st[other].mint === t.mint) st[other] = st[side];        // picking the same token as the other side swaps them
  st[side] = t; closePick(); drawTokens(); loadBalances(); requestQuote();
});
$('swFromBtn').addEventListener('click', () => openPick('from'));
$('swToBtn').addEventListener('click', () => openPick('to'));
$('tokPickClose').addEventListener('click', closePick);
$('tokPick').addEventListener('click', (e) => { if (e.target === $('tokPick')) closePick(); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !$('tokPick').hidden) closePick(); });

// ---------- wallet ----------
window.addEventListener('floor:wallet', (e) => { st.wallet = e.detail || {}; loadBalances(); setGo(); });

// Other screens can open the swap with a token chosen: dispatch 'floor:buy' or 'floor:sell' with { mint, token? }.
async function tokenFor(detail) {
  const mint = detail && detail.mint; if (!mint) return null;
  let t = meta.get(mint) || (detail.token && detail.token.mint === mint && detail.token.decimals != null ? detail.token : null);
  if (!t) { try { t = (await searchTokens(mint)).find((x) => x.mint === mint); } catch {} }
  if (t) meta.set(t.mint, t);
  return t;
}
function openSwap() { if (location.hash !== '#trade') location.hash = '#trade'; showPane('swap'); drawTokens(); loadBalances(); }
window.addEventListener('floor:buy', async (e) => {
  const t = await tokenFor(e.detail); if (!t) return;
  st.from = st.from.mint === t.mint ? (t.mint === USDC.mint ? { ...SOL } : { ...USDC }) : st.from; st.to = t; openSwap();
});
window.addEventListener('floor:sell', async (e) => {
  const t = await tokenFor(e.detail); if (!t) return;
  st.from = t; st.to = t.mint === USDC.mint ? { ...SOL } : { ...USDC }; openSwap();
});

let pane = 'perps'; try { pane = localStorage.getItem('floor.tradepane.v1') || 'perps'; } catch {}
drawTokens(); setGo(); showPane(pane);
