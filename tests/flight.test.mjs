import test from 'node:test';
import assert from 'node:assert/strict';
import { flightActive, flightFeeRate, flightFields } from '../js/order.js';
import { CONFIG } from '../js/config.js';

test('builder fee is off in the shipped config', async () => {
  assert.equal(flightActive(), false); assert.equal(flightFeeRate(), 0); assert.deepEqual(await flightFields(), {});
  assert.equal(CONFIG.flight.builderAuthority, '');
});
test('fee needs both a builder wallet and a positive fee', () => {
  assert.equal(flightActive({ flight: { builderAuthority: 'X', feeBps: 0 } }), false);
  assert.equal(flightActive({ flight: { builderAuthority: '', feeBps: 5 } }), false);
  assert.equal(flightFeeRate({ flight: { builderAuthority: 'X', feeBps: 5 } }), 0.0005);
});
test('order fields use the configured fee collector when given', async () => {
  const f = await flightFields({ flight: { builderAuthority: 'Auth111', feeBps: 5, feeCollectorTrader: 'Coll111' } });
  assert.deepEqual(f, { flightBuilderAuthority: 'Auth111', flightFeeCollectorTrader: 'Coll111' });
});
