import test from 'node:test';
import assert from 'node:assert/strict';
import { swapSize, poolSlippage } from '../js/riskcore.js';

const close = (a, b, eps = 1e-9) => assert.ok(Math.abs(a - b) <= eps * Math.max(1, Math.abs(b)), `${a} != ${b}`);

test('hand example: $10 risk, 1% hourly ATR, 2x stop, 0.1% fee, $81K pool', () => {
  // d = 0.02, b = 0.022, a = 4/81000; s = (-0.022 + sqrt(0.022^2 + 4a*10)) / 2a
  const a = 4 / 81000, b = 0.022;
  const want = (-b + Math.sqrt(b * b + 4 * a * 10)) / (2 * a);
  const r = swapSize({ riskUsd: 10, atrPct: 0.01, k: 2, reserveUsd: 81000, feeRate: 0.001 });
  close(r.size, want);
  assert.ok(r.size > 279 && r.size < 280, `size ${r.size}`); // about $279.4, worked by hand
  close(r.stopPct, 0.02);
  close(r.lossAtStop, 10, 1e-9);               // the loss at the stop is exactly the risk
  close(r.slipPct, poolSlippage(r.size, 81000));
  assert.equal(r.capped, false);
});

test('without pool data the size is risk / (stop + round-trip fees)', () => {
  const r = swapSize({ riskUsd: 20, atrPct: 0.025, k: 2, feeRate: 0.001 });
  close(r.size, 20 / (0.05 + 0.002)); close(r.lossAtStop, 20); assert.equal(r.slipPct, 0);
});

test('a shallow pool caps the size at 1% buy slippage, and the loss is then below the risk', () => {
  const r = swapSize({ riskUsd: 100, atrPct: 0.004, k: 1, reserveUsd: 20000, feeRate: 0.001 });
  assert.equal(r.capped, true); close(r.size, 0.01 * 10000); close(r.slipPct, 0.01);
  assert.ok(r.lossAtStop < 100);
  close(r.lossAtStop, 100 * (0.004 + 0.002 + 0.02));
});

test('slippage makes the size smaller than the no-pool size, never larger', () => {
  const free = swapSize({ riskUsd: 10, atrPct: 0.01, k: 2, feeRate: 0.001 }).size;
  const pool = swapSize({ riskUsd: 10, atrPct: 0.01, k: 2, reserveUsd: 1e6, feeRate: 0.001, maxSlip: 1 }).size;
  assert.ok(pool < free);
});

test('wider stops give smaller sizes', () => {
  const s = [1, 2, 3].map((k) => swapSize({ riskUsd: 10, atrPct: 0.01, k, reserveUsd: 5e5, feeRate: 0.001 }).size);
  assert.ok(s[0] > s[1] && s[1] > s[2]);
});

test('unusable inputs give null', () => {
  assert.equal(swapSize({ riskUsd: 0, atrPct: 0.01 }), null);
  assert.equal(swapSize({ riskUsd: 10, atrPct: 0 }), null);
  assert.equal(swapSize({ riskUsd: 10, atrPct: 0.4, k: 3 }), null); // stop below zero
  assert.equal(swapSize({ riskUsd: 10, atrPct: 0.01, feeRate: -1 }), null);
});

import { effectiveReserve } from '../js/riskcore.js';

test('live quote with more impact than the model makes the pool shallower (seen live: $285.55 at 0.81% on an $80.6K pool)', () => {
  const r = effectiveReserve(80625, 285.55, 0.81);
  assert.equal(r.calibrated, true);
  close(r.reserve, (2 * 285.55) / 0.0081);           // about $70.5K
  close(poolSlippage(285.55, r.reserve), 0.0081);      // the model now reproduces the quote
  const s = swapSize({ riskUsd: 10, atrPct: 0.00943, k: 2, reserveUsd: r.reserve, feeRate: 0.001 });
  const s0 = swapSize({ riskUsd: 10, atrPct: 0.00943, k: 2, reserveUsd: 80625, feeRate: 0.001 });
  assert.ok(s.size < s0.size); close(s.lossAtStop, 10);
});

test('a quote with less impact than the model never makes the pool deeper; tiny impacts are ignored', () => {
  assert.deepEqual(effectiveReserve(80625, 285.55, 0.2), { reserve: 80625, calibrated: false });
  assert.deepEqual(effectiveReserve(80625, 285.55, 0.01), { reserve: 80625, calibrated: false });
  assert.deepEqual(effectiveReserve(80625, null, 2), { reserve: 80625, calibrated: false });
  assert.deepEqual(effectiveReserve(null, 100, 1), { reserve: null, calibrated: false });
});
