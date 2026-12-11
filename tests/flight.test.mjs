import test from 'node:test';
import assert from 'node:assert/strict';
import { flightActive, flightFeeRate, flightFields } from '../js/order.js';
import { CONFIG } from '../js/config.js';

test('shipped config: Floor builder fee is 3 bps with the registered builder and collector', async () => {
  assert.equal(flightActive(), true); assert.equal(flightFeeRate(), 0.0003);
  assert.deepEqual(await flightFields(), { flightBuilderAuthority: CONFIG.flight.builderAuthority, flightFeeCollectorTrader: '9N5UckL1rv9HvPhJzDYPDpJCRifhsDcnfZMDp4saQs1B' });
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
