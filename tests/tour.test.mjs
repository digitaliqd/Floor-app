import test from 'node:test';
import assert from 'node:assert/strict';
import { STEPS } from '../js/tour.js';
test('tour has three short steps with a title, body and tip, and only real tabs', () => {
  assert.equal(STEPS.length, 3);
  for (const s of STEPS) { assert.ok(s.title && s.body && s.tip); assert.ok(s.body.length < 260); assert.ok(s.go === null || ['#trade', '#markets'].includes(s.go)); }
});
