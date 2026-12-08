import test from 'node:test';
import assert from 'node:assert/strict';
import { parseTokenAccounts, buildHoldings } from '../js/portfolio.js';

const acct = (mint, ui, decimals = 6) => ({ account: { data: { parsed: { info: { mint, tokenAmount: { uiAmountString: String(ui), decimals } } } } } });
test('sums accounts per mint across both token programs and skips empty ones', () => {
  const m = parseTokenAccounts({ value: [acct('A', 1.5), acct('B', 0), acct('A', 2)] }, { value: [acct('C', 7, 9)] }, null);
  assert.deepEqual([...m.keys()].sort(), ['A', 'C']);
  assert.equal(m.get('A').amount, 3.5); assert.equal(m.get('C').decimals, 9);
});
test('values holdings, sorts by value, separates small and unknown', () => {
  const bal = new Map([['A', { amount: 2, decimals: 6 }], ['B', { amount: 1000, decimals: 6 }], ['X', { amount: 5, decimals: 6 }], ['D', { amount: 1, decimals: 6 }]]);
  const tok = (mint, price, extra = {}) => ({ mint, symbol: mint, name: mint, decimals: 6, price, verified: true, mintOff: true, freezeOff: true, liquidity: 1e7, ...extra });
  const h = buildHoldings(bal, [tok('A', 50), tok('B', 0.01), tok('D', 0.5)]);
  assert.deepEqual(h.list.map((x) => x.mint), ['A', 'B', 'D', 'X']);
  assert.equal(h.total, 100 + 10 + 0.5);
  assert.deepEqual(h.main.map((x) => x.mint), ['A', 'B']);
  assert.deepEqual(h.small.map((x) => x.mint), ['D', 'X']);
  const x = h.list.find((v) => v.mint === 'X'); assert.equal(x.known, false); assert.equal(x.value, null); assert.equal(x.risk, 'warn');
});
