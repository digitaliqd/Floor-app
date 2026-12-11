// First-visit walkthrough: three short cards for new traders. Shown once; "Quick tour" in the footer reopens it.
const KEY = 'floor.tour.v1';
export const STEPS = [
  { title: 'Welcome to Floor', go: null,
    body: 'Trade, swap and follow Solana in one place. Floor never holds your money: every trade is signed in your own wallet, and you can say no to anything.',
    tip: 'Start by connecting a wallet. Phantom, Solflare or Backpack on a computer; on a Seeker or Android phone, use the mobile wallet option.', action: 'Connect wallet' },
  { title: 'Know your risk before you trade', go: '#trade',
    body: 'On Trade → Perps, tell Floor how much you can afford to lose and where your stop is. It works out the size and shows your liquidation price before you place anything.',
    tip: 'Tap any ? for a plain-word explanation. Simple view keeps only what you need; switch to Pro when you want more.' },
  { title: 'Swap and explore safely', go: '#markets',
    body: 'Trade → Swap buys and sells any Solana token through Jupiter. Markets shows what is moving, new Pump.fun launches and trending tokens. Tap a coin for its chart and safety checks.',
    tip: 'A red flag means a common scam risk. Start small: most new launches lose most of their value.' },
];

if (typeof document !== 'undefined' && document.getElementById('tour')) {
  const $ = (id) => document.getElementById(id);
  const box = $('tour'); let i = 0; let lastFocus = null;
  const seen = () => { try { return localStorage.getItem(KEY) === '1'; } catch { return true; } };
  const markSeen = () => { try { localStorage.setItem(KEY, '1'); } catch {} };

  function draw() {
    const s = STEPS[i];
    $('tourStep').textContent = `Step ${i + 1} of ${STEPS.length}`;
    $('tourTitle').textContent = s.title; $('tourBody').textContent = s.body; $('tourTip').textContent = s.tip;
    $('tourDots').replaceChildren(...STEPS.map((_, k) => { const d = document.createElement('span'); d.className = 'tourDot' + (k === i ? ' on' : ''); return d; }));
    $('tourBack').hidden = i === 0;
    $('tourAct').hidden = !s.action; $('tourAct').textContent = s.action || '';
    $('tourNext').textContent = i === STEPS.length - 1 ? 'Start trading' : 'Next';
    if (s.go && location.hash !== s.go) location.hash = s.go;
  }
  function open() { lastFocus = document.activeElement; i = 0; box.hidden = false; draw(); $('tourNext').focus(); }
  function close() { box.hidden = true; markSeen(); if (location.hash !== '#trade') location.hash = '#trade'; if (lastFocus && lastFocus.focus) lastFocus.focus(); }

  $('tourNext').addEventListener('click', () => { if (i < STEPS.length - 1) { i++; draw(); } else close(); });
  $('tourBack').addEventListener('click', () => { if (i > 0) { i--; draw(); } });
  $('tourSkip').addEventListener('click', close);
  $('tourAct').addEventListener('click', () => { box.hidden = true; markSeen(); $('walletBtn').click(); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !box.hidden) close(); });
  $('tourOpen').addEventListener('click', open);
  if (!seen()) setTimeout(() => { if (box.hidden && document.querySelector('.modal:not([hidden])') == null) open(); }, 600);
}
