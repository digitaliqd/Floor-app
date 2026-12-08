# Floor

The all-in-one Solana trading app: size and place trades, follow the markets and the news, and talk with other traders. Built as a web app (PWA) and packaged for the Solana dApp Store.

**Live:** https://floortrade.fun (also floor-app-sdkf.onrender.com)

Private repository. Copyright (c) 2026 DIGITALIQD. All rights reserved, except the parts noted below.

## Status

| Phase | What | State |
| --- | --- | --- |
| 1 | App shell: Trade, Markets, News, Community and Wallet tabs; installable app | built |
| 1b | Simple / Pro view, plain-English explainers, watchlist | built |
| 2 | News feed (small server that collects headlines) | next |
| 3 | Spot swaps through Jupiter | planned |
| 4 | Community: wallet sign-in, chat rooms, shared trade ideas | planned |
| 5 | Android package with `solana-mobile webshell`, dApp Store submission | planned |

## Run it

It is a static site with no build step:

```
python3 -m http.server 8000      # then open http://localhost:8000
npm test                         # unit tests (Node 20+)
```

Render deploys it from `render.yaml` as the static site `floor-app`.

## Layout

```
index.html        the app: tab bar and five tabs
js/shell.js       tab routing, wallet tab, service worker registration
js/app.js         Trade and Markets screens (from Perp Sizer)
js/risk.js ...    risk engine, Phoenix client, orders, pulse, trending (from Perp Sizer)
sw.js             service worker: network first, offline fallback for the app's own files
manifest.json     install metadata and icons
```

## Perp Sizer

The Trade and Markets screens reuse [Perp Sizer](https://github.com/digitaliqd/perp-sizer), released under the MIT licence; its licence is kept in `LICENSE-perp-sizer`. Perp Sizer itself stays a separate, public project.

Not financial advice.


## Phase B and C
- **Markets → Solana tokens:** new Pump.fun launches and trending tokens from Jupiter, with safety flags and a Buy button into Swap (`js/launches.js`).
- **News:** headlines from CoinDesk, Cointelegraph, Bitcoin Magazine and Solana's official news via a small Cloudflare Worker (`news-relay/`, see its README). Set `newsUrl` in `js/config.js`.
