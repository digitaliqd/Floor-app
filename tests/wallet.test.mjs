import test from 'node:test';
import assert from 'node:assert/strict';
import { fromStandard, usableStandard } from '../js/wallet.js';

function fakeWallet() {
  const calls = [];
  return { calls, name: 'Mobile Wallet Adapter', chains: ['solana:mainnet'], accounts: [], features: {
    'standard:connect': { connect: async () => ({ accounts: [{ address: 'Addr1', chains: ['solana:mainnet'] }] }) },
    'standard:disconnect': { disconnect: async () => calls.push('disc') },
    'solana:signTransaction': { signTransaction: async (input) => { calls.push(input); return [{ signedTransaction: new Uint8Array([9, 9]) }]; } },
  } };
}
test('standard wallet connects, signs mainnet transactions and returns serializable bytes', async () => {
  const w = fakeWallet(); const p = fromStandard(w);
  await assert.rejects(p.signTransaction({ serialize: () => new Uint8Array([1]) }));
  const res = await p.connect(); assert.equal(res.publicKey.toString(), 'Addr1');
  const signed = await p.signTransaction({ serialize: () => new Uint8Array([1, 2]) });
  assert.deepEqual([...signed.serialize()], [9, 9]);
  assert.equal(w.calls[0].chain, 'solana:mainnet'); assert.equal(w.calls[0].account.address, 'Addr1');
  await p.disconnect(); assert.equal(w.calls[1], 'disc');
});
test('only wallets that can connect and sign Solana transactions are used', () => {
  assert.ok(usableStandard(fakeWallet()));
  const evm = fakeWallet(); evm.chains = ['eip155:1']; assert.ok(!usableStandard(evm));
  const noSign = fakeWallet(); delete noSign.features['solana:signTransaction']; assert.ok(!usableStandard(noSign));
});
