# Floor news relay

News sites don't let browsers read their RSS from another site (no CORS), so Floor uses this tiny
Cloudflare Worker (free plan). It fetches the four feeds, keeps **headline, link and time only**,
caches for 10 minutes, and serves JSON to the News tab.

Deploy (dashboard, about 5 minutes):
1. `node build.mjs` (already done in the repo; regenerates `worker.js`).
2. Cloudflare dashboard → Workers & Pages → Create → Worker → name it `floor-news` → Deploy.
3. Edit code → replace everything with the contents of `worker.js` → Deploy.
4. Copy the URL (`https://floor-news.<account>.workers.dev`) into `newsUrl` in `js/config.js`.

Feeds are listed in `feeds.js`. Floor never copies article text or images.
