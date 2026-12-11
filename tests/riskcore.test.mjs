import test from 'node:test';
import assert from 'node:assert/strict';
import { fromCoinOhlc, fromPoolOhlcv, atr, dailyVol, atrStops, stopInAtrs, poolSlippage, flow, tokenChecks, fundingRows, median, verdict, tradeItems } from '../js/riskcore.js';

const close = (a, b, eps = 1e-9) => assert.ok(Math.abs(a - b) < eps, `${a} != ${b}`);
const K = (h, l, c, t) => ({ t, o: c, h, l, c });
const series = [K(11, 9, 10, 1), K(12, 10, 11, 2), K(11.5, 10.5, 11, 3), K(14, 11, 13, 4), K(13, 9, 10, 5)];

test('ATR uses true range and Wilder smoothing (hand-checked)', () => {
  // TRs: 2, 1, 3, 4. n=2: seed (2+1)/2 = 1.5 -> (1.5+3)/2 = 2.25 -> (2.25+4)/2 = 3.125
  const r = atr(series, 2);
  close(r.atr, 3.125); close(r.atrPct, 0.3125); assert.equal(r.last, 10);
  assert.equal(atr(series.slice(0, 2), 2), null);
});
test('true range counts gaps from the previous close', () => {
  // gap up: prev close 10, candle 15-14 -> TR = |15 - 10| = 5, not 1
  const r = atr([K(10, 10, 10, 1), K(15, 14, 14.5, 2)], 1); close(r.atr, 5);
});
test('daily volatility from hourly log returns', () => {
  const c = [100, 101, 100, 101, 100].map((x, i) => ({ t: i, o: x, h: x, l: x, c: x }));
  const r = [Math.log(1.01), Math.log(100 / 101), Math.log(1.01), Math.log(100 / 101)];
  const m = r.reduce((s, x) => s + x, 0) / 4; const sd = Math.sqrt(r.reduce((s, x) => s + (x - m) ** 2, 0) / 3);
  close(dailyVol(c, 24), sd * Math.sqrt(24));
});
test('parsers: coin ohlc in ms, pool ohlcv in seconds, both sorted, bad rows dropped', () => {
  const a = fromCoinOhlc([[2000, 1, 2, 0.5, 1.5], [1000, 1, 2, 0.5, 1.2], [3000, 1, 0.4, 0.5, 1]]);
  assert.deepEqual(a.map((k) => k.t), [1000, 2000]);
  const b = fromPoolOhlcv([[20, '1', '2', '0.5', '1.5', '99'], [10, 1, 2, 0.5, 1.4, 5]]);
  assert.deepEqual(b.map((k) => k.t), [10000, 20000]); assert.equal(b[1].v, 99);
});
test('ATR stops sit k ATRs on the losing side, and stop distance in ATRs', () => {
  assert.deepEqual(atrStops(100, 2, true).map((s) => s.price), [98, 96, 94]);
  assert.deepEqual(atrStops(100, 2, false).map((s) => s.price), [102, 104, 106]);
  assert.deepEqual(atrStops(5, 2, true).map((s) => s.price), [3, 1]); // no negative prices
  close(stopInAtrs(100, 97, 2, true), 1.5); close(stopInAtrs(100, 103, 2, false), 1.5);
  assert.equal(stopInAtrs(100, 103, 2, true), null);
});
test('constant-product slippage: s / (reserve / 2)', () => {
  close(poolSlippage(1000, 200000), 0.01); assert.equal(poolSlippage(0, 1), null); assert.equal(poolSlippage(1, 0), null);
});
test('flow totals buys and sells in the window and skips anomalous trades', () => {
  const tr = (kind, usd, iso, anomalous = false) => ({ attributes: { kind, volume_in_usd: String(usd), block_timestamp: iso, is_anomalous: anomalous } });
  const f = flow([tr('buy', 100, '2026-12-11T12:00:00Z'), tr('sell', 300, '2026-12-11T11:30:00Z'), tr('sell', 999, '2026-12-11T11:40:00Z', true), tr('buy', 50, '2026-12-11T10:00:00Z')], 3600e3);
  assert.equal(f.buy, 100); assert.equal(f.sell, 300); assert.equal(f.trades, 2); close(f.sellShare, 0.75);
});
test('token checks read CoinGecko onchain info', () => {
  const c = tokenChecks({ attributes: { mint_authority: 'no', freeze_authority: 'yes', gt_score: 25, holders: { count: 120, distribution_percentage: { top_10: '62.5' } } } });
  assert.deepEqual(c.map((x) => x.level), ['ok', 'bad', 'bad', 'warn', 'warn']);
  assert.match(c[2].text, /62\.5%/);
  assert.deepEqual(tokenChecks({}), []);
});
test('funding rows: one asset, perpetuals only, biggest open interest first', () => {
  const t = [
    { market: 'Binance (Futures)', symbol: 'SOLUSDT', index_id: 'SOL', contract_type: 'perpetual', funding_rate: 0.0047, open_interest: 5e8 },
    { market: 'Hyperliquid (Futures)', symbol: 'SOL-USD', index_id: 'SOL', contract_type: 'perpetual', funding_rate: 0.00125, open_interest: 9e8 },
    { market: 'X', symbol: 'SOL-0329', index_id: 'SOL', contract_type: 'futures', funding_rate: 0.1, open_interest: 1e9 },
    { market: 'Y', symbol: 'BTCUSDT', index_id: 'BTC', contract_type: 'perpetual', funding_rate: 0.01, open_interest: 1e10 },
  ];
  const r = fundingRows(t, 'sol'); assert.deepEqual(r.map((x) => x.venue), ['Hyperliquid (Futures)', 'Binance (Futures)']); assert.equal(r[0].hourly, true);
  assert.equal(median([3, 1, 2]), 2); assert.equal(median([4, 1, 2, 3]), 2.5); assert.equal(median([]), null);
});
test('verdict: worst level wins and never claims safety', () => {
  assert.equal(verdict([{ level: 'ok' }, { level: 'warn' }]).level, 'warn');
  assert.equal(verdict([{ level: 'bad' }, { level: 'warn' }]).title, 'Higher risk');
  assert.match(verdict([{ level: 'ok' }]).text, /not a guarantee/);
});
test('trade items flag a stop inside normal noise', () => {
  const it = tradeItems({ entry: 100, stop: 99.5, long: true, atrAbs: 1, atrPct: 0.01, dayVol: 0.04 });
  assert.equal(it[0].level, 'bad'); assert.match(it[0].text, /0\.50×/);
  assert.equal(tradeItems({ entry: 100, stop: 97, long: true, atrAbs: 1 })[0].level, 'ok');
  assert.equal(tradeItems({ entry: 100, stop: 101, long: true, atrAbs: 1 })[0].level, 'warn');
  const s = tradeItems({ slippage: 0.03, sizeUsd: 5000 }); assert.equal(s[0].level, 'bad'); assert.match(s[0].text, /\$5,000/);
});
