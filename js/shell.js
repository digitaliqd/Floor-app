// Floor app shell: tab routing on the URL hash, wallet tab, install as an app (PWA).
const TABS = ['trade', 'markets', 'news', 'community', 'wallet'];
const $ = (id) => document.getElementById(id);

function show(name) {
  const tab = TABS.includes(name) ? name : 'trade';
  for (const t of TABS) $('tab-' + t).hidden = t !== tab;
  for (const a of document.querySelectorAll('.tabbar [data-go]')) {
    if (a.dataset.go === tab) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
  }
  document.body.dataset.tab = tab;
  // Market cards size themselves to the grid; let them re-measure now the tab is visible.
  window.dispatchEvent(new Event('resize'));
}
window.addEventListener('hashchange', () => { show(location.hash.slice(1)); window.scrollTo(0, 0); });
show(location.hash.slice(1));

// Wallet tab mirrors the wallet the Trade screen connects.
window.addEventListener('floor:wallet', (e) => {
  const w = e.detail || {};
  $('wlStatus').textContent = w.pk ? 'Connected' : 'Not connected';
  $('wlAddr').textContent = w.pk || '—';
  $('wlBal').textContent = w.usdc != null ? w.usdc.toLocaleString('en-US', { style: 'currency', currency: 'USD' }) : '—';
  $('wlConnect').textContent = w.pk ? 'Disconnect or switch' : 'Connect wallet';
});
$('wlConnect').addEventListener('click', () => $('walletBtn').click());

// Installable app: cache the shell so Floor opens fast and offline.
if ('serviceWorker' in navigator && location.protocol === 'https:') {
  window.addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => {}));
}

// ---------- Simple / Pro view ----------
// Simple shows the essentials for someone new: size, loss, margin, liquidation, the ruler and the order.
// Pro adds fees, funding, margin mode and the planning tables.
const VKEY = 'floor.view.v1';
function setView(v) {
  const view = v === 'pro' ? 'pro' : 'simple';
  document.body.dataset.view = view;
  $('viewSimple').setAttribute('aria-pressed', String(view === 'simple'));
  $('viewPro').setAttribute('aria-pressed', String(view === 'pro'));
  $('modeHint').textContent = view === 'simple'
    ? 'The essentials. Switch to Pro for fees, funding and margin options.'
    : 'Everything: fees, funding, cross margin and planning tables.';
  // Cross margin is a Pro option: Simple always sizes isolated.
  if (view === 'simple' && $('modeCross').getAttribute('aria-pressed') === 'true') $('modeIso').click();
  try { localStorage.setItem(VKEY, view); } catch {}
}
$('viewSimple').addEventListener('click', () => setView('simple'));
$('viewPro').addEventListener('click', () => setView('pro'));
let savedView = null; try { savedView = localStorage.getItem(VKEY); } catch {}
setView(savedView || 'simple');

// ---------- plain-English explainers ----------
const TIPS = {
  risk: 'How much of your balance you are willing to lose if this trade goes wrong. A common rule of thumb is 1–2%, so one bad trade cannot do much damage.',
  stop: 'The price where you would close the trade at a loss. Floor uses it to size the position: the further away the stop, the smaller the position.',
  leverage: 'Lets you open a bigger position than the money you put up. It does not change what you lose at your stop. It changes how much money is locked up, and how close liquidation is.',
  loss: 'What you lose if the price hits your stop, trading fees included. It equals your balance times your risk %.',
  margin: 'The money set aside to hold this position. Higher leverage means less margin, but it also moves liquidation closer.',
  liq: 'If the price reaches this level, the exchange closes your position and you lose the margin. Keep it well beyond your stop, so your stop closes the trade first.',
};
let tipFrom = null;
function closeTip() { $('tipPop').hidden = true; if (tipFrom) tipFrom.focus(); tipFrom = null; }
document.addEventListener('click', (e) => {
  const b = e.target.closest('.tip');
  if (b && TIPS[b.dataset.tip]) {
    e.preventDefault(); e.stopPropagation();
    tipFrom = b; $('tipText').textContent = TIPS[b.dataset.tip];
    $('tipPop').hidden = false; $('tipClose').focus();
    return;
  }
  if (!$('tipPop').hidden && !e.target.closest('#tipPop')) closeTip();
});
$('tipClose').addEventListener('click', closeTip);
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !$('tipPop').hidden) closeTip(); });
