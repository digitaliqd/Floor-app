// Risk Check (new for the CoinGecko Long Tail hackathon, built from 11 Dec 2026).
// Perps: CoinGecko candles -> ATR and realised volatility -> stop suggestions that feed the position sizer,
//        plus perpetual funding across venues from CoinGecko derivatives data.
// Swap:  CoinGecko onchain token info, top pool, pool candles and trades -> security, liquidity, flow and
//        volatility checks for the token being bought or sold.
import { fromCoinOhlc, fromPoolOhlcv, atr, dailyVol, atrStops, poolSlippage, flow, tokenChecks, fundingRows, median, verdict, tradeItems } from './riskcore.js';
import { coinId, coinCandles, derivatives, tokenInfo, tokenPools, poolCandles, poolTrades, hasKey } from './cgdata.js';

const USDC = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';
const SOLM = 'So11111111111111111111111111111111111111112';
const CORE = new Set([USDC, SOLM, 'Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB']);

/** Which token of a swap pair to check: the one that is not a core asset (SOL/USDC/USDT); else the one bought. */
export function subjectOf(from, to) {
  if (to && !CORE.has(to.mint)) return to;
  if (from && !CORE.has(from.mint)) return from;
  return to && to.mint !== USDC ? to : from;
}
export const fmtPx = (p) => (p == null ? '—' : p >= 1000 ? p.toLocaleString('en-US', { maximumFractionDigits: 2 }) : p >= 1 ? p.toFixed(4).replace(/0+$/, '').replace(/\.$/, '') : p.toPrecision(4));
export const fmtUsdShort = (v) => (v == null ? '—' : v >= 1e9 ? '$' + (v / 1e9).toFixed(2) + 'B' : v >= 1e6 ? '$' + (v / 1e6).toFixed(1) + 'M' : v >= 1e3 ? '$' + (v / 1e3).toFixed(0) + 'K' : '$' + v.toFixed(0));

if (typeof document !== 'undefined' && document.getElementById('rcPerp')) {
  const $ = (id) => document.getElementById(id);
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
  const itemLi = (i) => el('li', 'lnRisk ' + i.level, i.text);
  function showVerdict(box, items) {
    if (!items.length) { box.replaceChildren(); return; }
    const v = verdict(items); const d = el('div', 'rcVerdict ' + v.level);
    d.append(el('strong', null, v.title), el('span', null, ' ' + v.text)); box.replaceChildren(d);
  }
  const src = () => (hasKey() ? 'Pro data via Floor proxy' : 'public endpoints');

  // ---------------- Perps ----------------
  const P = { base: null, perp: null, vol: null, fund: null, seq: 0, timer: null };
  async function loadPerp() {
    const base = P.perp && P.perp.base; if (!base || base === 'units') return;
    const my = ++P.seq; P.base = base; P.vol = null; P.fund = null;
    $('rcPState').textContent = 'loading'; $('rcPState').className = 'live'; $('rcPErr').textContent = '';
    try {
      const id = await coinId(base);
      if (!id) throw new Error(`CoinGecko has no coin for ${base}.`);
      const [c, d] = await Promise.all([coinCandles(id), derivatives().catch(() => null)]);
      if (my !== P.seq) return;
      const candles = fromCoinOhlc(c.rows);
      const a = atr(candles, 14);
      P.vol = a ? { ...a, dayVol: dailyVol(candles.slice(-Math.min(candles.length, c.perDay * 2 + 1)), c.perDay), label: c.label, id, perDay: c.perDay } : null;
      P.fund = d ? fundingRows(d, base) : null;
      $('rcPState').textContent = 'live'; $('rcPState').className = 'live on';
    } catch (e) {
      if (my !== P.seq) return;
      $('rcPState').textContent = 'offline'; $('rcPState').className = 'live'; $('rcPErr').textContent = e.message;
    }
    drawPerp();
  }
  function drawPerp() {
    const p = P.perp || {}; const v = P.vol;
    $('rcPSub').textContent = p.base && p.base !== 'units' ? `${p.base}: volatility and funding from CoinGecko.` : 'Pick a market to check it.';
    const stopsBox = $('rcPStops'); stopsBox.replaceChildren();
    const long = p.side !== 'short';
    if (v) {
      const per = v.perDay === 24 ? 'hourly' : '30-minute';
      $('rcPAtr').textContent = `ATR (14 × ${per}): ${fmtPx(v.atr)} = ${(v.atrPct * 100).toFixed(2)}% of price · ${v.label}`;
      for (const s of atrStops(p.entry, v.atr, long)) {
        const b = el('button', 'btn sm rcStop'); b.type = 'button';
        b.append(el('strong', null, `${s.label} ${s.k}× ATR`), el('span', null, ' ' + fmtPx(s.price)));
        b.setAttribute('aria-label', `Use ${s.label.toLowerCase()} stop at ${fmtPx(s.price)}`);
        if (p.stop && Math.abs(p.stop - s.price) / s.price < 0.0005) b.setAttribute('aria-pressed', 'true');
        b.addEventListener('click', () => window.dispatchEvent(new CustomEvent('floor:setstop', { detail: { price: s.price } })));
        stopsBox.append(b);
      }
    } else $('rcPAtr').textContent = '';
    const items = v ? tradeItems({ entry: p.entry, stop: p.stop, long, atrAbs: v.atr, atrPct: v.atrPct, dayVol: v.dayVol }) : [];
    const fund = P.fund || [];
    if (fund.length) {
      const med = median(fund.map((f) => f.ratePct));
      const crowd = long ? med > 0.03 : med < -0.03; // 0.01% per 8h is the usual neutral rate
      items.push({ level: crowd ? 'warn' : 'ok', text: `Median funding across ${fund.length} venues: ${med >= 0 ? '+' : ''}${med.toFixed(4)}% per period (${med > 0 ? 'longs pay shorts' : med < 0 ? 'shorts pay longs' : 'flat'})` });
    }
    $('rcPItems').replaceChildren(...items.map(itemLi));
    showVerdict($('rcPVerdict'), items);
    const tb = $('rcPFundRows'); tb.replaceChildren();
    for (const f of fund) {
      const tr = el('tr');
      tr.append(el('td', null, f.venue.replace(/ \(Futures\)$/, '')), el('td', 'num ' + (f.ratePct > 0 ? 'lnDn' : f.ratePct < 0 ? 'lnUp' : ''), `${f.ratePct >= 0 ? '+' : ''}${f.ratePct.toFixed(4)}%${f.hourly ? ' /1h' : ''}`), el('td', 'num', fmtUsdShort(f.oiUsd)));
      tb.append(tr);
    }
    $('rcPFund').hidden = !fund.length;
    $('rcPSrc').textContent = src();
  }
  window.addEventListener('floor:perp', (e) => {
    P.perp = e.detail || {};
    if (P.perp.base !== P.base) { clearTimeout(P.timer); P.timer = setTimeout(loadPerp, 700); }
    drawPerp();
  });
  $('rcPRun').addEventListener('click', () => { P.base = null; loadPerp(); });

  // ---------------- Swap ----------------
  const W = { tok: null, data: null, usd: null, seq: 0, timer: null };
  async function loadSwap() {
    const t = W.tok; if (!t) return;
    const my = ++W.seq; W.data = null; $('rcSErr').textContent = ''; $('rcSState').textContent = 'loading'; $('rcSState').className = 'live';
    drawSwap();
    try {
      const [info, pools] = await Promise.all([tokenInfo(t.mint).catch(() => null), tokenPools(t.mint)]);
      const all = (pools.data || []).map((p) => ({ address: p.attributes.address, name: p.attributes.name, reserve: parseFloat(p.attributes.reserve_in_usd), dex: p.relationships && p.relationships.dex && p.relationships.dex.data && p.relationships.dex.data.id, base: p.relationships && p.relationships.base_token && p.relationships.base_token.data && p.relationships.base_token.data.id }))
        .filter((p) => p.reserve > 0);
      // Prefer pools where this token is the base side: a pool that only quotes it in SOL says little about the token itself.
      const own = all.filter((p) => typeof p.base === 'string' && p.base.endsWith(t.mint));
      const top = (own.length ? own : all).sort((a, b) => b.reserve - a.reserve)[0];
      let candles = [], trades = null;
      if (top) {
        const [o, tr] = await Promise.all([poolCandles(top.address, t.mint).catch(() => null), poolTrades(top.address).catch(() => null)]);
        candles = fromPoolOhlcv(o && o.data && o.data.attributes && o.data.attributes.ohlcv_list);
        trades = tr && tr.data;
      }
      if (my !== W.seq) return;
      const a = atr(candles, 14);
      W.data = { info, top, a, dayVol: candles.length > 25 ? dailyVol(candles.slice(-49), 24) : null, flowRes: flow(trades, 3600e3) };
      $('rcSState').textContent = 'live'; $('rcSState').className = 'live on';
    } catch (e) {
      if (my !== W.seq) return;
      $('rcSState').textContent = 'offline'; $('rcSState').className = 'live'; $('rcSErr').textContent = e.message || 'CoinGecko did not answer.';
    }
    drawSwap();
  }
  function drawSwap() {
    const t = W.tok; const d = W.data;
    $('rcSTok').textContent = t ? t.symbol : '';
    if (!d) { $('rcSItems').replaceChildren(); showVerdict($('rcSVerdict'), []); $('rcSPool').textContent = ''; return; }
    const items = [...tokenChecks(d.info)];
    if (d.top) items.push({ level: d.top.reserve < 50e3 ? 'bad' : d.top.reserve < 250e3 ? 'warn' : 'ok', text: `Deepest pool holds ${fmtUsdShort(d.top.reserve)} of liquidity` });
    else items.push({ level: 'bad', text: 'CoinGecko found no trading pool for this token' });
    items.push(...tradeItems({ atrPct: d.a ? d.a.atrPct : null, dayVol: d.dayVol, slippage: d.top && W.usd ? poolSlippage(W.usd, d.top.reserve) : null, sizeUsd: W.usd, flowRes: d.flowRes }));
    $('rcSItems').replaceChildren(...items.map(itemLi));
    showVerdict($('rcSVerdict'), items);
    $('rcSPool').textContent = d.top ? `Top pool: ${d.top.name}${d.top.dex ? ' on ' + d.top.dex : ''}. Slippage is a constant-product estimate; Jupiter's quote above is the live number.` : '';
    $('rcSSrc').textContent = src();
  }
  window.addEventListener('floor:swappair', (e) => {
    const s = subjectOf(e.detail.from, e.detail.to);
    if (!s || (W.tok && W.tok.mint === s.mint)) return;
    W.tok = s; W.usd = null; clearTimeout(W.timer); W.timer = setTimeout(loadSwap, 600); drawSwap();
  });
  window.addEventListener('floor:swapquote', (e) => { W.usd = e.detail.usd || null; drawSwap(); });
  $('rcSRun').addEventListener('click', loadSwap);
}
