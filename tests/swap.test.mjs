import { test } from 'node:test';
import assert from 'node:assert/strict';
import { toUnits, fromUnits, normToken, safety, SOL } from '../js/swap.js';

test('converts amounts to token units exactly', () => {
  assert.equal(toUnits('1.5', 6), '1500000');
  assert.equal(toUnits('0.000001', 6), '1');
  assert.equal(toUnits('0.0000019', 6), '1');            // extra decimals cut, never rounded up
  assert.equal(toUnits('12', 9), '12000000000');
  assert.equal(toUnits('.25', 2), '25');
  assert.equal(toUnits('0', 6), null);
  assert.equal(toUnits('abc', 6), null);
  assert.equal(toUnits('', 6), null);
  assert.equal(fromUnits('5952123', 6), 5.952123);
});

// shape captured from Jupiter's tokens/v2/search on 2026-12-08
const raw = { id: 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN', name: 'Jupiter', symbol: 'JUP', icon: 'https://static.jup.ag/jup/icon.png', decimals: 6,
  usdPrice: 0.41, mcap: 1.2e9, liquidity: 9e6, holderCount: 800000, isVerified: true, organicScoreLabel: 'high',
  stats24h: { priceChange: -6.2 }, audit: { mintAuthorityDisabled: true, freezeAuthorityDisabled: true, topHoldersPercentage: 14.9 }, createdAt: '2024-01-01T00:00:00Z' };

test('reads a Jupiter token record', () => {
  const t = normToken(raw);
  assert.equal(t.symbol, 'JUP'); assert.equal(t.decimals, 6); assert.equal(t.verified, true);
  assert.equal(t.mintOff, true); assert.equal(t.freezeOff, true); assert.equal(t.topHolders, 14.9);
  assert.equal(normToken({ ...raw, icon: 'javascript:x' }).icon, null);
  assert.equal(normToken(null), null);
});

test('safety signals in plain words', () => {
  const ok = safety(normToken(raw)).map((s) => s.level);
  assert.ok(!ok.includes('bad') && !ok.includes('warn'));
  const risky = normToken({ ...raw, isVerified: false, liquidity: 9000, organicScoreLabel: 'low',
    audit: { mintAuthorityDisabled: false, freezeAuthorityDisabled: false, topHoldersPercentage: 62 }, createdAt: new Date().toISOString() });
  const s = safety(risky);
  assert.equal(s.filter((x) => x.level === 'bad').length, 2);
  assert.ok(s.some((x) => /Top holders own 62%/.test(x.text)));
  assert.ok(s.some((x) => /Less than a day old/.test(x.text)));
  assert.deepEqual(safety({ ...SOL }).map((x) => x.level), ['ok']);
});
