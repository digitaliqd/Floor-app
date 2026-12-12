// Site settings. Edit these before deploying.
export const CONFIG = {
  // Solana wallet that receives tips (USDC or SOL). Leave empty to hide the tip section.
  tipAddress: '',
  // Public repository link shown in the footer.
  repoUrl: 'https://github.com/digitaliqd/perp-sizer',
  // Default Solana RPC. Users can change it under Settings; a dedicated RPC is more reliable.
  rpcUrl: 'https://api.mainnet-beta.solana.com',
  // News relay (news-relay/worker.js on Cloudflare). Empty = News tab shows "being connected".
  // Phoenix Flight builder fee (https://flight.phoenix.trade). Off while builderAuthority is empty.
  // feeBps must equal the fee registered for that builder wallet: Floor shows it on the order ticket
  // and counts it in position sizing so a stop-out still loses no more than the chosen risk.
  flight: { builderAuthority: '93F7HqH8wEifj1UJaS4LFeSHVLcDvivdC9V4LeT2XkLn', feeBps: 3, pdaIndex: 0, subaccountIndex: 0, feeCollectorTrader: '9N5UckL1rv9HvPhJzDYPDpJCRifhsDcnfZMDp4saQs1B' },
  // Community API (community/worker.js on Cloudflare with a D1 database). Empty = tab shows "being set up".
  communityUrl: 'https://floor-community.digitaliqdd.workers.dev',
  // CoinGecko API proxy (cg-proxy/worker.js on Cloudflare; holds the API key). Empty = CoinGecko's public endpoints.
  cgProxy: 'https://floor-cg.digitaliqdd.workers.dev',
  newsUrl: 'https://floor-news.digitaliqdd.workers.dev/news',
};
