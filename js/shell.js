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
