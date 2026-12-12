// Floor service worker: network first for the app's own files (so updates show at once),
// falling back to the cache offline. Market data, wallets and other sites are never cached.
const CACHE = 'floor-v27';
const SHELL = ['./', 'index.html', 'css/app.css', 'js/app.js', 'js/shell.js', 'js/risk.js', 'js/phoenix.js',
  'js/order.js', 'js/wallet.js', 'js/pulse.js', 'js/trending.js', 'js/config.js', 'js/swap.js', 'js/swapui.js', 'js/launches.js', 'js/news.js', 'news-relay/feeds.js', 'js/portfolio.js', 'js/token.js', 'js/tour.js', 'js/community.js', 'community/core.js', 'js/riskcore.js', 'js/cgdata.js', 'js/riskcheck.js', 'js/levels.js', 'brand/coingecko/CGAPI-Lockup-1.svg', 'brand/coingecko/CGAPI-Lockup.svg', 'manifest.json', 'icons/icon-192.png'];
self.addEventListener('install', (e) => { e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting())); });
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== self.location.origin) return;
  // revalidate with the server every time, so a new deploy is picked up at once
  e.respondWith(fetch(e.request, { cache: 'no-cache' }).then((r) => {
    if (r.ok) { const copy = r.clone(); caches.open(CACHE).then((c) => c.put(e.request, copy)); }
    return r;
  }).catch(() => caches.match(e.request).then((m) => m || caches.match('index.html'))));
});
