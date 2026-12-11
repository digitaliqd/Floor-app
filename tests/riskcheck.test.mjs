import test from 'node:test';
import assert from 'node:assert/strict';
import { subjectOf, fmtPx, fmtUsdShort } from '../js/riskcheck.js';
import { urlFor } from '../js/cgdata.js';
const USDC = { mint: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v' }, SOL = { mint: 'So11111111111111111111111111111111111111112' }, BONK = { mint: 'DezX' };
test('risk check looks at the non-core token of a swap', () => {
  assert.equal(subjectOf(USDC, BONK), BONK); assert.equal(subjectOf(BONK, USDC), BONK); assert.equal(subjectOf(USDC, SOL), SOL); assert.equal(subjectOf(SOL, USDC), SOL);
});
test('CoinGecko URLs: proxy keeps the API path; public splits onchain and v3', () => {
  assert.equal(urlFor('/derivatives', 'https://p.dev'), 'https://p.dev/derivatives');
  assert.equal(urlFor('/onchain/networks/solana/tokens/X/info', ''), 'https://api.geckoterminal.com/api/v2/networks/solana/tokens/X/info');
  assert.equal(urlFor('/coins/solana/ohlc?vs_currency=usd&days=2', ''), 'https://api.coingecko.com/api/v3/coins/solana/ohlc?vs_currency=usd&days=2');
});
test('formatting', () => { assert.equal(fmtPx(57.3), '57.3'); assert.equal(fmtPx(95123.456), '95,123.46'); assert.equal(fmtPx(0.00000186218), '0.000001862'); assert.equal(fmtUsdShort(180289), '$180K'); });
