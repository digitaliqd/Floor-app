# Floor Community API

Cloudflare Worker + D1 (free plan). Wallet sign-in (the wallet signs a message, not a transaction),
280-character posts with an optional ticker, no links or addresses, 1 post / 30 s and 30 / day per wallet,
reports (3 hide a post), admin delete / restore / ban. Tables are created automatically on first request.

Setup: create a D1 database, create a Worker, paste `worker.js` (run `node build.mjs` after editing
`core.js` or `handler.js`), bind the database as `DB`, add the secret `SESSION_SECRET` (long random
string) and the variable `ADMINS` (your wallet address; comma-separate several). Put the Worker URL in
`js/config.js` as `communityUrl`.
