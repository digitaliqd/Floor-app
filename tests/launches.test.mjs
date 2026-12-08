import test from 'node:test';
import assert from 'node:assert/strict';
import { prepare, riskLevel, fmtUsd, fmtAge } from '../js/launches.js';

const now = Date.parse('2026-12-07T12:00:00Z');
const tok = (o) => ({ id: 'M' + Math.random(), symbol: 'X', name: 'X', decimals: 6, usdPrice: 0.001, mcap: 9000, liquidity: 4000,
  createdAt: '2026-12-07T11:40:00Z', launchpad: 'pump.fun', audit: { mintAuthorityDisabled: true, freezeAuthorityDisabled: true }, ...o });

test('new list keeps only pump.fun launches', () => {
  const out = prepare([tok({}), tok({ launchpad: 'bags.fun' }), tok({ launchpad: undefined })], 'new', { now });
  assert.equal(out.length, 1);
});
test('trending keeps every token and reads 1h stats', () => {
  const out = prepare([tok({ launchpad: undefined, stats1h: { priceChange: 12.5, buyVolume: 1000, sellVolume: 500 } })], 'trend', { now });
  assert.equal(out.length, 1); assert.equal(out[0].change1h, 12.5); assert.equal(out[0].vol1h, 1500);
});
test('red-flag filter hides mint/freeze authority tokens', () => {
  const raw = [tok({}), tok({ audit: { mintAuthorityDisabled: false, freezeAuthorityDisabled: true } })];
  assert.equal(prepare(raw, 'new', { now }).length, 2);
  const safe = prepare(raw, 'new', { now, safeOnly: true });
  assert.equal(safe.length, 1); assert.notEqual(safe[0].risk, 'bad');
});
test('risk level picks the worst flag', () => {
  assert.equal(riskLevel([{ level: 'ok' }, { level: 'warn' }]), 'warn');
  assert.equal(riskLevel([{ level: 'warn' }, { level: 'bad' }]), 'bad');
  assert.equal(riskLevel([{ level: 'ok' }]), 'ok');
});
test('drops tokens without decimals and bad input', () => {
  assert.equal(prepare([tok({ decimals: undefined }), null], 'new', { now }).length, 0);
  assert.deepEqual(prepare({ error: 'x' }, 'new', { now }), []);
});
test('formatting', () => {
  assert.equal(fmtUsd(9000), '$9.0K'); assert.equal(fmtUsd(2.5e6), '$2.50M'); assert.equal(fmtUsd(null), '—');
  assert.equal(fmtAge(now - 20 * 60e3, now), '20m'); assert.equal(fmtAge(now - 5 * 3600e3, now), '5h'); assert.equal(fmtAge(now - 72 * 3600e3, now), '3d');
});
