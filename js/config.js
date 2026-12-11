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
  flight: { builderAuthority: '', feeBps: 0, pdaIndex: 0, subaccountIndex: 0, feeCollectorTrader: '' },
  newsUrl: 'https://floor-news.digitaliqdd.workers.dev/news',
};
