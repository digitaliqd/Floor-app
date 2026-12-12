import test from 'node:test';
import assert from 'node:assert/strict';
import { rebaseLevels } from '../js/levels.js';

const close = (a, b, eps = 1e-9) => assert.ok(Math.abs(a - b) <= eps * Math.max(1, Math.abs(b)), `${a} != ${b}`);

test('the stale state seen live (entry 0.144 on a $58 SOL) is re-based, keeping the user\'s distances', () => {
  // saved: long, entry 0.14408, stop 0.1345, tp 0.15272 (from a different, cheap asset)
  const r = rebaseLevels({ entry: 0.14408, stop: 0.1345, tp: 0.15272, side: 'long' }, 58);
  assert.equal(r.kept, false);
  const d = (0.14408 - 0.1345) / 0.14408;           // 6.649% stop
  const rr = (0.15272 - 0.14408) / (0.14408 - 0.1345); // 0.902R
  close(r.entry, 58); close(r.stop, 58 * (1 - d)); close(r.tp, 58 * (1 + d * rr));
  assert.ok(r.stop < 58 && r.tp > 58);
});

test('levels that still fit the live price are kept', () => {
  const r = rebaseLevels({ entry: 57.5, stop: 56, tp: 61, side: 'long' }, 58);
  assert.equal(r.kept, true);
  assert.equal(r.entry, 58); assert.equal(r.stop, 56); assert.equal(r.tp, 61);
  close(r.r, 3 / 2);
});

test('a stop the price has already crossed forces a re-base', () => {
  const r = rebaseLevels({ entry: 58.5, stop: 58.2, tp: 59.1, side: 'long' }, 58); // price fell through the stop
  assert.equal(r.kept, false);
  close(r.stop, 58 * (1 - 0.3 / 58.5));
  assert.ok(r.stop < 58);
});

test('a target the price has passed forces a re-base', () => {
  const r = rebaseLevels({ entry: 56, stop: 55, tp: 57, side: 'long' }, 58);
  assert.equal(r.kept, false); assert.ok(r.tp > 58 && r.stop < 58);
});

test('shorts mirror correctly', () => {
  const r = rebaseLevels({ entry: 100, stop: 103, tp: 94, side: 'short' }, 150);
  assert.equal(r.kept, false);
  close(r.stop, 150 * 1.03); close(r.tp, 150 * (1 - 0.03 * 2));
  const k = rebaseLevels({ entry: 149, stop: 153, tp: 140, side: 'short' }, 150);
  assert.equal(k.kept, true); assert.equal(k.stop, 153);
});

test('nonsense levels fall back to a 3% stop and a 2R target', () => {
  for (const saved of [
    { entry: '', stop: '', tp: 'x', side: 'long' },
    { entry: 100, stop: 120, tp: 130, side: 'long' }, // stop on the winning side
    { entry: 100, stop: 50, tp: 130, side: 'long' },  // 50% stop
  ]) {
    const r = rebaseLevels(saved, 40);
    close(r.stop, 40 * 0.97); close(r.tp, 40 * 1.06); assert.equal(r.kept, false);
  }
});

test('a target the user cleared stays cleared', () => {
  const k = rebaseLevels({ entry: 58, stop: 56, tp: '', side: 'long' }, 58.2);
  assert.equal(k.kept, true); assert.equal(k.tp, null);
  const r = rebaseLevels({ entry: 1, stop: 0.9, tp: '', side: 'long' }, 58);
  assert.equal(r.kept, false); assert.equal(r.tp, null); close(r.stop, 58 * 0.9);
});

test('rejects a bad live price', () => {
  assert.throws(() => rebaseLevels({ entry: 1, stop: 0.9, tp: 1.2, side: 'long' }, 0));
});
