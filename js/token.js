// Token detail sheet: opens on 'floor:token' { mint, token? } from Markets or the portfolio.
// Price history from GeckoTerminal (free, keyless, attribution required); token data from Jupiter.
import { searchTokens, safety, SOL, USDC } from './swap.js';
import { fmtUsd, fmtAge } from './launches.js';

const GT = 'https://api.geckoterminal.com/api/v2/networks/solana';
export const RANGES = { '1D': { tf: 'hour', aggregate: 1, limit: 24 }, '7D': { tf: 'hour', aggregate: 4, limit: 42 }, '30D': { tf: 'day', aggregate: 1, limit: 30 } };

/** GeckoTerminal ohlcv_list -> [{ t (ms), c }] oldest first, valid closes only. */
export function toSeries(list) {
  return (Array.isArray(list) ? list : [])
    .map((r) => ({ t: Number(r[0]) * 1000, c: Number(r[4]) }))
    .filter((p) => Number.isFinite(p.t) && Number.isFinite(p.c) && p.c > 0)
    .sort((a, b) => a.t - b.t);
}

/** Series -> SVG path within w x h (with padding), plus min/max and change. */
export function chartPath(series, w = 320, h = 120, pad = 6) {
  if (series.length < 2) return null;
  const cs = series.map((p) => p.c); const lo = Math.min(...cs); const hi = Math.max(...cs);
  const span = hi - lo || hi || 1;
  const x = (i) => pad + (i / (series.length - 1)) * (w - 2 * pad);
  const y = (c) => pad + (1 - (c - lo) / span) * (h - 2 * pad);
  const d = series.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(p.c).toFixed(1)}`).join('');
  const first = cs[0]; const last = cs[cs.length - 1];
  return { d, area: `${d}L${x(series.length - 1).toFixed(1)},${h}L${x(0).toFixed(1)},${h}Z`, lo, hi, change: ((last - first) / first) * 100 };
}

export function fmtPrice(p) {
  if (p == null) return '—';
  if (p >= 1) return p.toLocaleString('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 2 });
  if (p >= 0.01) return '$' + p.toFixed(4);
  const s = p.toPrecision(3); return '$' + (s.includes('e') ? Number(s).toFixed(12).replace(/0+$/, '') : s);
}

if (typeof document !== 'undefined' && document.getElementById('tokSheet')) {
  const $ = (id) => document.getElementById(id);
  const sheet = $('tokSheet');
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
  const poolCache = new Map(); const seriesCache = new Map();
  let cur = null; let range = '1D'; let seq = 0; let lastFocus = null; let openMint = null;

  async function pool(mint) {
    if (poolCache.has(mint)) return poolCache.get(mint);
    const r = await fetch(`${GT}/tokens/${mint}/pools?page=1`, { headers: { accept: 'application/json' } });
    if (r.status === 429) throw new Error('busy');
    if (!r.ok) throw new Error('none');
    const j = await r.json(); const p = j.data && j.data[0];
    const addr = p && p.attributes && p.attributes.address;
    poolCache.set(mint, addr || null); return addr || null;
  }
  async function series(mint, rg) {
    const key = mint + rg; const c = seriesCache.get(key);
    if (c && Date.now() - c.at < 5 * 60e3) return c.s;
    const addr = await pool(mint); if (!addr) throw new Error('none');
    const R = RANGES[rg];
    const r = await fetch(`${GT}/pools/${addr}/ohlcv/${R.tf}?aggregate=${R.aggregate}&limit=${R.limit}&currency=usd&token=${mint}`, { headers: { accept: 'application/json' } });
    if (r.status === 429) throw new Error('busy');
    if (!r.ok) throw new Error('none');
    const s = toSeries((await r.json()).data?.attributes?.ohlcv_list);
    seriesCache.set(key, { at: Date.now(), s }); return s;
  }

  async function drawChart() {
    const box = $('tsChart'); const my = ++seq; const t = cur;
    document.querySelectorAll('#tsRange [data-rg]').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.rg === range)));
    box.replaceChildren(el('p', 'opt', 'Loading chart…'));
    try {
      const s = await series(t.mint, range);
      if (my !== seq) return;
      const g = chartPath(s);
      if (!g) { box.replaceChildren(el('p', 'opt', 'Not enough trading history for a chart yet.')); return; }
      const up = g.change >= 0; const NS = 'http://www.w3.org/2000/svg';
      const svg = document.createElementNS(NS, 'svg'); svg.setAttribute('viewBox', '0 0 320 120'); svg.setAttribute('class', 'tsSvg ' + (up ? 'up' : 'down'));
      svg.setAttribute('role', 'img'); svg.setAttribute('aria-label', `${t.symbol} price over ${range}: ${up ? 'up' : 'down'} ${Math.abs(g.change).toFixed(1)}%, low ${fmtPrice(g.lo)}, high ${fmtPrice(g.hi)}`);
      const area = document.createElementNS(NS, 'path'); area.setAttribute('d', g.area); area.setAttribute('class', 'tsArea');
      const line = document.createElementNS(NS, 'path'); line.setAttribute('d', g.d); line.setAttribute('class', 'tsLine');
      svg.append(area, line);
      const meta = el('div', 'tsChartMeta');
      meta.append(el('span', up ? 'lnUp' : 'lnDn', `${up ? '+' : ''}${g.change.toFixed(1)}% ${range}`), el('span', 'opt', `Low ${fmtPrice(g.lo)} · High ${fmtPrice(g.hi)}`));
      box.replaceChildren(svg, meta);
    } catch (e) {
      if (my !== seq) return;
      box.replaceChildren(el('p', 'opt', e.message === 'busy' ? 'Chart data is busy. Try again in a minute.' : 'No chart for this token yet.'));
    }
  }

  function stat(label, value) { const d = el('div'); d.append(el('dt', null, label), el('dd', null, value)); return d; }

  function render(t) {
    const ic = $('tsIc'); ic.replaceChildren();
    if (t.icon) { const im = el('img'); im.src = t.icon; im.alt = ''; im.referrerPolicy = 'no-referrer'; im.onerror = () => im.remove(); ic.append(im); } else ic.textContent = (t.symbol || '?').slice(0, 1);
    $('tsSym').textContent = t.symbol; $('tsName').textContent = t.name;
    $('tsPrice').textContent = fmtPrice(t.price);
    const ch = $('tsCh'); ch.className = t.change24h == null ? 'opt' : t.change24h >= 0 ? 'lnUp' : 'lnDn';
    ch.textContent = t.change24h == null ? '' : `${t.change24h >= 0 ? '+' : ''}${t.change24h.toFixed(1)}% 24h`;
    const moves = [['5m', t.change5m], ['1h', t.change1h], ['6h', t.change6h], ['24h', t.change24h]].filter(([, v]) => v != null);
    $('tsMoves').replaceChildren(...moves.map(([k, v]) => el('span', 'tsMove ' + (v >= 0 ? 'lnUp' : 'lnDn'), `${k} ${v >= 0 ? '+' : ''}${v.toFixed(1)}%`)));
    $('tsStats').replaceChildren(
      stat('Market cap', fmtUsd(t.mcap)), stat('Liquidity', fmtUsd(t.liquidity)), stat('Volume 24h', fmtUsd(t.vol24h)),
      stat('Holders', t.holders != null ? t.holders.toLocaleString('en-US') : '—'), stat('Age', t.createdAt ? fmtAge(t.createdAt) : '—'),
      stat('Launched on', t.launchpad || '—'));
    const flags = safety(t);
    $('tsSafe').replaceChildren(...flags.map((f) => { const li = el('li', 'lnRisk ' + f.level, f.text); return li; }));
    $('tsMint').textContent = t.mint;
    $('tsSolscan').href = 'https://solscan.io/token/' + encodeURIComponent(t.mint);
    const core = t.mint === SOL.mint || t.mint === USDC.mint;
    $('tsBuy').textContent = 'Buy ' + t.symbol; $('tsSell').textContent = 'Sell ' + t.symbol;
    $('tsSell').hidden = false; $('tsBuy').hidden = false;
    if (core) $('tsSell').textContent = 'Swap from ' + t.symbol;
  }

  async function open(detail) {
    const mint = detail && detail.mint; if (!mint) return;
    if (sheet.hidden) lastFocus = document.activeElement;
    openMint = mint; cur = null; seq++;
    const t = detail.token && detail.token.mint === mint ? detail.token : null;
    sheet.hidden = false; document.body.classList.add('sheetOpen');
    if (t) { cur = t; render(t); }
    else {
      $('tsSym').textContent = 'Loading…'; $('tsName').textContent = ''; $('tsPrice').textContent = ''; $('tsCh').textContent = '';
      ['tsIc', 'tsMoves', 'tsStats', 'tsSafe', 'tsChart'].forEach((id) => $(id).replaceChildren());
      $('tsMint').textContent = ''; $('tsBuy').hidden = true; $('tsSell').hidden = true;
    }
    $('tsClose').focus();
    // Refresh with full Jupiter data (stats, audit) when the token came from a short list.
    try { const fresh = (await searchTokens(mint)).find((x) => x.mint === mint); if (fresh && openMint === mint) { cur = fresh; render(fresh); } } catch {}
    if (openMint !== mint) return;
    if (!cur) { $('tsSym').textContent = 'Token not found'; return; }
    drawChart();
  }
  function close() { sheet.hidden = true; document.body.classList.remove('sheetOpen'); seq++; cur = null; openMint = null; if (lastFocus && lastFocus.focus) lastFocus.focus(); }

  window.addEventListener('floor:token', (e) => open(e.detail));
  $('tsClose').addEventListener('click', close);
  sheet.addEventListener('click', (e) => { if (e.target === sheet) close(); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !sheet.hidden) close(); });
  document.querySelectorAll('#tsRange [data-rg]').forEach((b) => b.addEventListener('click', () => { range = b.dataset.rg; if (cur) drawChart(); }));
  $('tsBuy').addEventListener('click', () => { const t = cur; close(); window.dispatchEvent(new CustomEvent('floor:buy', { detail: { mint: t.mint, token: t } })); });
  $('tsSell').addEventListener('click', () => { const t = cur; close(); window.dispatchEvent(new CustomEvent('floor:sell', { detail: { mint: t.mint, token: t } })); });
  $('tsCopy').addEventListener('click', async () => { try { await navigator.clipboard.writeText(cur.mint); $('tsCopy').textContent = 'Copied'; setTimeout(() => { $('tsCopy').textContent = 'Copy'; }, 1500); } catch {} });
}
