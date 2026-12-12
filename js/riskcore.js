// Risk Check engine: pure functions over CoinGecko data. No network, no DOM, fully tested.
// Inputs are CoinGecko API shapes (coins/{id}/ohlc, onchain ohlcv / pools / trades / token info, derivatives).

const num = (v) => { const n = typeof v === 'string' ? parseFloat(v) : v; return Number.isFinite(n) ? n : null; };

/** CoinGecko /coins/{id}/ohlc rows [tMs, o, h, l, c] -> candles, oldest first. */
export function fromCoinOhlc(rows) {
  return (Array.isArray(rows) ? rows : [])
    .map((r) => ({ t: num(r[0]), o: num(r[1]), h: num(r[2]), l: num(r[3]), c: num(r[4]) }))
    .filter((k) => k.t && k.o > 0 && k.h > 0 && k.l > 0 && k.c > 0 && k.h >= k.l)
    .sort((a, b) => a.t - b.t);
}
/** CoinGecko onchain pool ohlcv_list rows [tSec, o, h, l, c, vol] -> candles, oldest first. */
export function fromPoolOhlcv(rows) {
  return (Array.isArray(rows) ? rows : [])
    .map((r) => ({ t: num(r[0]) * 1000, o: num(r[1]), h: num(r[2]), l: num(r[3]), c: num(r[4]), v: num(r[5]) }))
    .filter((k) => k.t && k.o > 0 && k.h > 0 && k.l > 0 && k.c > 0 && k.h >= k.l)
    .sort((a, b) => a.t - b.t);
}

/**
 * Average True Range with Wilder smoothing (the standard definition).
 * TR = max(high - low, |high - prevClose|, |low - prevClose|); first ATR = mean of the first n TRs.
 * Returns { atr, atrPct (of last close), last, n } or null if there are fewer than n + 1 candles.
 */
export function atr(candles, n = 14) {
  if (!Array.isArray(candles) || candles.length < n + 1) return null;
  const tr = [];
  for (let i = 1; i < candles.length; i++) {
    const { h, l } = candles[i]; const pc = candles[i - 1].c;
    tr.push(Math.max(h - l, Math.abs(h - pc), Math.abs(l - pc)));
  }
  let a = tr.slice(0, n).reduce((s, x) => s + x, 0) / n;
  for (let i = n; i < tr.length; i++) a = (a * (n - 1) + tr[i]) / n;
  const last = candles[candles.length - 1].c;
  return { atr: a, atrPct: a / last, last, n };
}

/** Realised volatility of close-to-close log returns, scaled to one day. periodsPerDay: 24 for hourly candles. */
export function dailyVol(candles, periodsPerDay) {
  if (!Array.isArray(candles) || candles.length < 3) return null;
  const r = [];
  for (let i = 1; i < candles.length; i++) r.push(Math.log(candles[i].c / candles[i - 1].c));
  const m = r.reduce((s, x) => s + x, 0) / r.length;
  const v = r.reduce((s, x) => s + (x - m) ** 2, 0) / (r.length - 1);
  return Math.sqrt(v) * Math.sqrt(periodsPerDay);
}

export const STOP_KS = [{ k: 1, label: 'Tight' }, { k: 2, label: 'Normal' }, { k: 3, label: 'Wide' }];
/** Stop prices k ATRs away from entry, on the losing side. */
export function atrStops(entry, atrAbs, long) {
  if (!(entry > 0) || !(atrAbs > 0)) return [];
  return STOP_KS.map(({ k, label }) => ({ k, label, price: long ? entry - k * atrAbs : entry + k * atrAbs }))
    .filter((s) => s.price > 0);
}
/** How many ATRs the user's stop sits from entry (wrong-side stops give null). */
export function stopInAtrs(entry, stop, atrAbs, long) {
  if (!(entry > 0) || !(stop > 0) || !(atrAbs > 0)) return null;
  const d = long ? entry - stop : stop - entry;
  return d > 0 ? d / atrAbs : null;
}

/**
 * Average slippage of a trade of sizeUsd against a constant-product pool holding reserveUsd in total
 * (about half on each side). Buying with s against quote reserve Q fills at an average price Q+s over Q
 * times the mid price, so the average slippage is s / Q. Concentrated-liquidity pools can be deeper or
 * shallower than this; Jupiter's live quote stays the real number.
 */
export function poolSlippage(sizeUsd, reserveUsd) {
  if (!(sizeUsd > 0) || !(reserveUsd > 0)) return null;
  return sizeUsd / (reserveUsd / 2);
}

/** Buy/sell volume from CoinGecko pool trades within windowMs of the newest trade (anomalous trades skipped). */
export function flow(trades, windowMs = 3600e3) {
  const list = (Array.isArray(trades) ? trades : []).map((t) => t.attributes || t)
    .filter((t) => t && !t.is_anomalous && (t.kind === 'buy' || t.kind === 'sell'))
    .map((t) => ({ kind: t.kind, usd: num(t.volume_in_usd) || 0, t: Date.parse(t.block_timestamp) }))
    .filter((t) => Number.isFinite(t.t));
  if (!list.length) return null;
  const newest = Math.max(...list.map((t) => t.t));
  const win = list.filter((t) => newest - t.t <= windowMs);
  const buy = win.filter((t) => t.kind === 'buy').reduce((s, t) => s + t.usd, 0);
  const sell = win.filter((t) => t.kind === 'sell').reduce((s, t) => s + t.usd, 0);
  return { buy, sell, trades: win.length, sellShare: buy + sell > 0 ? sell / (buy + sell) : null, spanMs: windowMs };
}

/** Plain-language checks from CoinGecko onchain token info (and optional top holders). */
export function tokenChecks(info) {
  const a = (info && (info.attributes || info)) || {};
  const out = [];
  const yes = (v) => v != null && String(v).toLowerCase() !== 'no';
  if (a.mint_authority === undefined && a.freeze_authority === undefined) return out;
  out.push(yes(a.mint_authority) ? { level: 'bad', text: 'Creator can still mint more tokens (mint authority on)' } : { level: 'ok', text: 'No one can mint more tokens' });
  out.push(yes(a.freeze_authority) ? { level: 'bad', text: 'Creator can freeze holders (freeze authority on)' } : { level: 'ok', text: 'No one can freeze your tokens' });
  if (a.is_honeypot === true) out.push({ level: 'bad', text: 'Flagged as a honeypot: you may not be able to sell' });
  const d = a.holders && a.holders.distribution_percentage; const top10 = d ? num(d.top_10) : null;
  if (top10 != null) out.push({ level: top10 > 50 ? 'bad' : top10 > 30 ? 'warn' : 'ok', text: `Top 10 wallets hold ${top10.toFixed(1)}% of supply` });
  const holders = a.holders ? num(a.holders.count) : null;
  if (holders != null) out.push({ level: holders < 500 ? 'warn' : 'ok', text: `${holders.toLocaleString('en-US')} holders` });
  const score = num(a.gt_score);
  if (score != null) out.push({ level: score < 30 ? 'warn' : 'ok', text: `CoinGecko trust score ${score.toFixed(0)}/100` });
  return out;
}

/** CoinGecko /derivatives tickers -> perpetual funding rows for one asset, biggest open interest first. */
export function fundingRows(tickers, symbol, max = 6) {
  const S = String(symbol || '').toUpperCase();
  return (Array.isArray(tickers) ? tickers : [])
    .filter((t) => t && String(t.index_id || '').toUpperCase() === S && t.contract_type === 'perpetual' && num(t.funding_rate) != null)
    .map((t) => ({ venue: t.market, symbol: t.symbol, ratePct: num(t.funding_rate), oiUsd: num(t.open_interest), hourly: /hyperliquid/i.test(t.market || '') }))
    .sort((a, b) => (b.oiUsd || 0) - (a.oiUsd || 0))
    .slice(0, max);
}
export function median(xs) {
  const v = xs.filter((x) => Number.isFinite(x)).sort((a, b) => a - b);
  if (!v.length) return null;
  const m = Math.floor(v.length / 2);
  return v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2;
}

/**
 * Overall reading: the worst level found decides. Never says "safe": only how much to watch out.
 * items: [{ level: 'ok'|'warn'|'bad', text }]
 */
export function verdict(items) {
  const bad = items.filter((i) => i.level === 'bad').length; const warn = items.filter((i) => i.level === 'warn').length;
  if (bad) return { level: 'bad', title: 'Higher risk', text: `${bad} red flag${bad > 1 ? 's' : ''}${warn ? ` and ${warn} caution${warn > 1 ? 's' : ''}` : ''}. Size down or skip.` };
  if (warn) return { level: 'warn', title: 'Trade with care', text: `${warn} thing${warn > 1 ? 's' : ''} to watch. Check them before you size.` };
  return { level: 'ok', title: 'No red flags found', text: 'Nothing unusual in the checks below. That is not a guarantee.' };
}

/** Risk items for a sized trade given volatility (and optional liquidity) context. */
export function tradeItems({ entry, stop, long, atrAbs, atrPct, dayVol, slippage, sizeUsd, flowRes }) {
  const items = [];
  const inAtr = stopInAtrs(entry, stop, atrAbs, long);
  if (atrAbs > 0 && entry > 0) {
    if (inAtr == null) items.push({ level: 'warn', text: 'Set a stop on the losing side of your entry to compare it with volatility' });
    else if (inAtr < 1) items.push({ level: 'bad', text: `Your stop is ${inAtr.toFixed(2)}× the hourly ATR away: normal price noise can hit it` });
    else if (inAtr < 1.5) items.push({ level: 'warn', text: `Your stop is ${inAtr.toFixed(2)}× the hourly ATR away: tight for this market` });
    else items.push({ level: 'ok', text: `Your stop is ${inAtr.toFixed(2)}× the hourly ATR away` });
  }
  if (atrPct != null) items.push({ level: atrPct > 0.03 ? 'warn' : 'ok', text: `Typical hourly move (ATR): ${(atrPct * 100).toFixed(2)}% of price` });
  if (dayVol != null) items.push({ level: dayVol > 0.1 ? 'warn' : 'ok', text: `Daily volatility (realised, last 48 h): ${(dayVol * 100).toFixed(1)}%` });
  if (slippage != null) items.push({ level: slippage > 0.02 ? 'bad' : slippage > 0.005 ? 'warn' : 'ok', text: `Estimated slippage for $${Math.round(sizeUsd).toLocaleString('en-US')} in the top pool: ${(slippage * 100).toFixed(2)}%` });
  if (flowRes && flowRes.sellShare != null && flowRes.trades >= 10) items.push({ level: flowRes.sellShare > 0.65 ? 'warn' : 'ok', text: `Last hour: ${(flowRes.sellShare * 100).toFixed(0)}% of traded volume was selling (${flowRes.trades} trades)` });
  return items;
}

/**
 * Risk-based size for a spot buy: how much to spend so that selling at the stop loses about riskUsd.
 *
 * A Solana swap has no stop order, so the stop is the price where the trader plans to sell.
 * The stop sits k hourly ATRs below the price (d = k x atrPct). Buying and selling each pay the
 * swap fee f and the constant-product slippage of the pool, slip(s) = s / (R / 2). The loss at the
 * stop on a buy of s dollars is therefore
 *     L(s) = s(d + 2f) + 2 s slip(s) = s(d + 2f) + 4 s^2 / R,
 * and the size is the positive root of L(s) = riskUsd. Without pool data the slippage term drops out.
 * The size is capped so the buy's estimated slippage stays at or under maxSlip.
 * Returns { size, stopPct, slipPct, costPct, lossAtStop, capped, cap } or null if inputs are unusable.
 */
export function swapSize({ riskUsd, atrPct, k = 2, reserveUsd = null, feeRate = 0, maxSlip = 0.01 }) {
  if (!(riskUsd > 0) || !(atrPct > 0) || !(k > 0) || !(feeRate >= 0) || !(maxSlip > 0)) return null;
  const d = k * atrPct;
  if (!(d < 1)) return null; // a stop at or below zero is not a stop
  const R = reserveUsd > 0 ? reserveUsd : null;
  const b = d + 2 * feeRate;
  let s;
  if (R) { const a = 4 / R; s = (-b + Math.sqrt(b * b + 4 * a * riskUsd)) / (2 * a); }
  else s = riskUsd / b;
  const cap = R ? maxSlip * (R / 2) : null;
  const capped = cap != null && s > cap;
  const size = capped ? cap : s;
  const slipPct = R ? poolSlippage(size, R) : 0;
  const costPct = 2 * feeRate + 2 * slipPct;
  return { size, stopPct: d, slipPct, costPct, lossAtStop: size * (d + costPct), capped, cap };
}

/**
 * Pool depth to size against: CoinGecko's reserve, made shallower when a live quote for quoteUsd shows a
 * larger price impact (impactPct, in percent) than the constant-product model predicts. The model gives
 * impact = s / (R / 2), so the depth implied by the quote is R = 2s / impact. Never deeper than the reserve;
 * impacts under 0.05% are treated as noise. Returns { reserve, calibrated }.
 */
export function effectiveReserve(reserveUsd, quoteUsd, impactPct) {
  if (!(reserveUsd > 0)) return { reserve: null, calibrated: false };
  if (quoteUsd > 0 && impactPct >= 0.05) {
    const rq = (2 * quoteUsd) / (impactPct / 100);
    if (rq < reserveUsd) return { reserve: rq, calibrated: true };
  }
  return { reserve: reserveUsd, calibrated: false };
}
