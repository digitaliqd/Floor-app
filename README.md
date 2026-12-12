# Floor

**Know your risk before you trade.** Floor is a Solana trading app for new and experienced traders: it sizes perpetual-futures trades from the risk you choose, checks a market's volatility and a token's safety with CoinGecko data before you commit, and places the trade from your own wallet.

**Live app:** https://floortrade.fun
**Long Tail track:** Trading & Financial Markets

Copyright (c) 2026 DIGITALIQD. All rights reserved, except the Perp Sizer code noted below (MIT).

---

## The problem

Most retail losses on perps are not bad calls, they are bad sizing: a stop placed inside normal price noise, or a position so large that one wick ends the account. And on the spot side, new Solana tokens can be impossible to sell, mintable without limit, or so thin that a small order moves the price by double digits.

## What Floor does

1. **Risk Check (new, CoinGecko-powered).** For the market you are trading, Floor pulls CoinGecko price candles and computes the Average True Range (Wilder, 14 periods) and realised daily volatility. It shows three stops 1×, 2× and 3× ATR from your entry. Tap one and Floor's sizer recomputes the position so that hitting that stop loses exactly the risk you set, fees included. It warns when your own stop sits inside one ATR (likely to be hit by noise) and shows perpetual funding for the same asset across venues from CoinGecko derivatives data.
2. **Swap Risk Check.** When you swap into or out of a token, Floor reads CoinGecko onchain data for it: mint and freeze authority, honeypot flag, top-10 holder share, holder count and CoinGecko's trust score; the deepest pool's liquidity; a slippage estimate for your trade size; the last hour's buy/sell flow; and volatility from the pool's hourly candles. One plain-language verdict sits on top ("Higher risk", "Trade with care", "No red flags found"), and it never claims a token is safe.
3. **Risk-based sizing for spot buys (new).** Long-tail tokens have no stop orders and thin pools, so "how much should I buy?" is the real question. Choose how much you can lose and a stop 1×, 2× or 3× the token's hourly ATR (from its top pool's CoinGecko candles). Floor solves for the buy size where selling at that stop loses that amount, counting swap fees and slippage on both the buy and the sell, caps it so the buy's slippage stays under 1%, and fills the swap with one tap.
4. **Position sizer** (Perp Sizer engine): risk-based size, liquidation price with Phoenix's exact margin math, leverage tiers, fees and funding.
5. **Execution on Solana:** perps on Phoenix and spot swaps through Jupiter, signed in your own wallet (browser wallets, or Mobile Wallet Adapter on Android/Seeker).
6. Markets pulse, Pump.fun launches and trending tokens, a token sheet with chart, portfolio, news, and a wallet-signed community feed.

## How CoinGecko API is used

All CoinGecko calls go through `cg-proxy/`, a Cloudflare Worker that holds the API key (Analyst plan). The key is never in the app or this repo. Each screen that shows CoinGecko data carries an attribution next to it, following CoinGecko's attribution guide: the Risk Check cards show the official CoinGecko API logo (unmodified, from the CoinGecko brand kit, light and dark versions in `brand/coingecko/`) linked to the API page with "Data powered by" beside it, and other screens use the guide's text wording ("Source: CoinGecko", "Data provided by CoinGecko").

| Floor feature | CoinGecko endpoint | Used for |
| --- | --- | --- |
| Perps Risk Check | `GET /search` | ticker → coin id |
| Perps Risk Check | `GET /coins/{id}/ohlc?interval=hourly&days=7` | ATR(14), realised volatility, ATR stops |
| Perps Risk Check | `GET /derivatives` | perpetual funding and open interest across venues |
| Swap Risk Check | `GET /onchain/networks/solana/tokens/{address}/info` | mint/freeze authority, honeypot, holders, top-10 share, trust score |
| Swap Risk Check | `GET /onchain/networks/solana/tokens/{address}/pools` | deepest pool and its liquidity (slippage estimate) |
| Swap Risk Check | `GET /onchain/networks/solana/pools/{pool}/ohlcv/hour` | token volatility (ATR, realised), ATR stops for spot sizing |
| Swap Risk Check | `GET /onchain/networks/solana/pools/{pool}/trades` | last-hour buy/sell flow |
| Token sheet chart | `GET /onchain/networks/solana/pools/{pool}/ohlcv/{tf}` | 1D / 7D / 30D price chart |

The maths lives in `js/riskcore.js` (pure functions, unit-tested with hand-checked values in `tests/riskcore.test.mjs`). Without a proxy configured, Floor falls back to CoinGecko's public endpoints (30-minute candles over one day instead of hourly over seven).

**The numbers.** True range = max(high − low, |high − previous close|, |low − previous close|); ATR seeds with the mean of the first 14 true ranges, then Wilder smoothing `ATR = (ATR × 13 + TR) / 14`. Realised daily volatility = standard deviation of close-to-close log returns × √(candles per day). Slippage estimate for a constant-product pool holding R in total: s / (R / 2) average slippage for a trade of s; Jupiter's live quote, shown above it, is the real number. Funding rates are shown per funding period as each venue reports them.

**Spot sizing.** With stop distance d = k × ATR% (k = 1, 2 or 3), swap fee f each way and pool depth R, selling at the stop after buying s dollars loses L(s) = s(d + 2f) + 2s · s/(R/2) = s(d + 2f) + 4s²/R. Floor solves L(s) = your risk for the positive root, s = (−b + √(b² + 16·risk/R)) / (8/R) with b = d + 2f, then caps s at 1% buy slippage (s ≤ 0.01 · R/2). If Jupiter's live quote shows more price impact than the model for the same amount, R is lowered to the depth that quote implies (R = 2s / impact), never raised. Worked example, live on 11 Dec: $10 risk, LetsBONK hourly ATR 0.943%, 2× stop, 0.1% fee, $80.6K pool → buy $285.55, sell at −1.9%, loss $10.00. Tests: `tests/swapsize.test.mjs`.

## How Solana is used

- **Wallets:** Phantom, Solflare and Backpack in the browser; Mobile Wallet Adapter on Android and Seeker (`@solana-mobile/wallet-standard-mobile`).
- **Perps on Phoenix:** isolated market orders with a protective stop are built by Phoenix's API, signed in the user's wallet and sent to Solana. Orders route through Phoenix Flight with a disclosed 0.03% builder fee that Floor counts in the sizing.
- **Swaps through Jupiter:** Jupiter Swap API order → wallet signs → Jupiter executes (RPC fallback).
- **Onchain data:** balances from Solana RPC; token and pool data from CoinGecko's Solana onchain endpoints.
- **Community:** sign-in by signing a message with a Solana wallet (Ed25519, verified on the server).

## Built during the hackathon (1–15 Dec 2026)

Every line here was written in the build window. Perp Sizer, the sizing engine, was started on 5 Dec and submitted to the Solana Foundation Perps hackathon; Floor started on 7 Dec on top of it.

**New for Long Tail, built from 11 Dec: Risk Check** (`js/riskcore.js`, `js/riskcheck.js`, `js/cgdata.js`, `cg-proxy/`): CoinGecko ATR stops that feed the sizer, realised volatility, funding across venues, the swap token check (security, liquidity, slippage, flow, volatility), risk-based sizing for spot buys, and re-basing saved trade levels on the live price.

Built 7–10 Dec (Floor, before Risk Check): Jupiter swaps with Jupiter safety signals, Pump.fun launches and trending tokens, token sheet with GeckoTerminal chart, portfolio, news relay, community (Cloudflare Worker + D1), beginner walkthrough, Mobile Wallet Adapter support, Android build for the dApp Store, Phoenix Flight builder fee.

## Run it

Floor is a static site with no build step.

```
python3 -m http.server 8000      # open http://localhost:8000
npm test                         # 76 unit tests (Node 22+)
```

Settings are in `js/config.js` (all public values). Secrets live only in the Cloudflare Workers; see `.env.example`.

**CoinGecko proxy** (`cg-proxy/`): create a Cloudflare Worker, paste `cg-proxy/worker.js` (built with `node cg-proxy/build.mjs`), add the secret `CG_API_KEY`, then put the Worker URL in `js/config.js` as `cgProxy`. The proxy forwards only the endpoints in the table above, with fixed parameters, and caches at the edge.

Other servers: `news-relay/` (headlines) and `community/` (posts, Cloudflare D1), each with its own README.

## Layout

```
index.html          the app: Trade, Markets, News, Community and Wallet tabs
js/riskcore.js      Risk Check maths (ATR, volatility, slippage, flow, token checks, funding)
js/riskcheck.js     Risk Check screens (perps card, swap panel)
js/cgdata.js        CoinGecko client (proxy or public endpoints)
js/app.js, risk.js  position sizer and Phoenix trading (from Perp Sizer)
js/swap*.js         Jupiter swaps
cg-proxy/           CoinGecko key proxy (Cloudflare Worker)
community/          community API (Cloudflare Worker + D1)
news-relay/         news headlines relay (Cloudflare Worker)
tests/              unit tests
```

## Screenshots

Live from floortrade.fun on Dec 11, 2026.

| Risk-based perp sizing (Phoenix) | Risk Check: ATR stops and funding (CoinGecko) |
|---|---|
| ![Perp sizing](docs/screenshots/1-perp-sizing.jpg) | ![Risk Check](docs/screenshots/2-risk-check.jpg) |
| **Swap with safety and Risk Check on a long-tail token** | **Risk-based sizing for a spot buy** |
| ![Swap risk check](docs/screenshots/3-swap-risk-check.jpg) | ![Spot sizing](docs/screenshots/4-spot-sizing.jpg) |

## Perp Sizer

The sizing engine reuses [Perp Sizer](https://github.com/digitaliqd/perp-sizer), released under the MIT licence; its licence is kept in `LICENSE-perp-sizer`.

Not financial advice. Trading perpetual futures and new tokens is high risk.
