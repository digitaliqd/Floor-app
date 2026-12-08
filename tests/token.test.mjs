import test from 'node:test';
import assert from 'node:assert/strict';
import { toSeries, chartPath, fmtPrice } from '../js/token.js';

test('series sorts oldest first and drops bad rows', () => {
  const s = toSeries([[200, 1, 1, 1, 2, 0], [100, 1, 1, 1, 1, 0], [300, 1, 1, 1, 'x', 0], [400, 1, 1, 1, 0, 0]]);
  assert.deepEqual(s.map((p) => p.c), [1, 2]); assert.equal(s[0].t, 100000);
});
test('chart path spans the box and reports change, low and high', () => {
  const g = chartPath([{ t: 1, c: 1 }, { t: 2, c: 3 }, { t: 3, c: 2 }], 320, 120, 6);
  assert.ok(g.d.startsWith('M6.0,114.0')); assert.equal(g.lo, 1); assert.equal(g.hi, 3); assert.equal(g.change, 100);
  assert.equal(chartPath([{ t: 1, c: 1 }]), null);
});
test('flat series does not divide by zero', () => { assert.ok(!chartPath([{ t: 1, c: 5 }, { t: 2, c: 5 }]).d.includes('NaN')); });
test('price formatting for big and tiny prices', () => {
  assert.equal(fmtPrice(1234.5), '$1,234.50'); assert.equal(fmtPrice(0.1234), '$0.1234'); assert.equal(fmtPrice(0.00000192), '$0.00000192'); assert.equal(fmtPrice(null), '—');
});
