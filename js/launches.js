// Solana token discovery on the Markets tab: new Pump.fun launches and trending tokens.
// Data: Jupiter Tokens v2 (keyless lite-api). One request per list, refreshed at most once a minute,
// and only while the Markets tab is open. Buy opens the swap with the token chosen ('floor:buy').
import { normToken, safety } from './swap.js';

const TOKENS = 'https://lite-api.jup.ag/tokens/v2';
const LISTS = {
  new: { url: `${TOKENS}/recent`, hint: 'Newest coins launched on Pump.fun.', keep: (t) => t.launchpad === 'pump.fun' },
  trend: { url: `${TOKENS}/toptrending/1h?limit=50`, hint: 'Most-traded Solana tokens over the last hour, by Jupiter.', keep: () => true },
};
const REFRESH_MS = 60_000;

/** Worst safety level of a token: 'bad' beats 'warn' beats 'ok'. */
export function riskLevel(flags) {
  if (flags.some((f) => f.level === 'bad')) return 'bad';
  if (flags.some((f) => f.level === 'warn')) return 'warn';
  return 'ok';
}

/** Raw Jupiter list -> tokens for a view (filtered, flagged). */
export function prepare(raw, view, { safeOnly = false, now = Date.now() } = {}) {
  const spec = LISTS[view];
  return (Array.isArray(raw) ? raw : []).map(normToken)
    .filter((t) => t && t.decimals != null && spec.keep(t))
    .map((t) => { const flags = safety(t, now); return { ...t, flags, risk: riskLevel(flags) }; })
    .filter((t) => !safeOnly || t.risk !== 'bad');
}

export function fmtUsd(v) {
  if (v == null) return '—';
  const a = Math.abs(v);
  if (a >= 1e9) return '$' + (v / 1e9).toFixed(2) + 'B';
  if (a >= 1e6) return '$' + (v / 1e6).toFixed(2) + 'M';
  if (a >= 1e3) return '$' + (v / 1e3).toFixed(1) + 'K';
  return '$' + v.toFixed(0);
}
export function fmtAge(ms, now = Date.now()) {
  if (!ms) return '—';
  const m = Math.max(0, Math.round((now - ms) / 60e3));
  if (m < 60) return m + 'm';
  const h = Math.round(m / 60);
  return h < 48 ? h + 'h' : Math.round(h / 24) + 'd';
}

const RISK_TEXT = { ok: 'Checks passed', warn: 'Caution', bad: 'Red flag' };

if (typeof document !== 'undefined' && document.getElementById('lnList')) {
  const list = document.getElementById('lnList');
  const state = document.getElementById('lnState');
  const hint = document.getElementById('lnHint');
  const safeBox = document.getElementById('lnSafeOnly');
  const tabs = [...document.querySelectorAll('[data-ln]')];
  const cache = {}; // view -> { at, raw }
  let view = 'new'; let busy = false; let timer = null;
  try { view = localStorage.getItem('floor.ln.v1') === 'trend' ? 'trend' : 'new'; safeBox.checked = localStorage.getItem('floor.lnsafe.v1') === '1'; } catch {}

  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };

  function draw() {
    hint.textContent = LISTS[view].hint;
    tabs.forEach((b) => b.setAttribute('aria-selected', String(b.dataset.ln === view)));
    const c = cache[view];
    if (!c) return;
    const toks = prepare(c.raw, view, { safeOnly: safeBox.checked });
    list.replaceChildren();
    if (!toks.length) { list.append(el('p', 'opt', safeBox.checked ? 'Every token in this list has a red flag right now. Untick the filter to see them.' : 'No tokens right now. Try again in a minute.')); return; }
    for (const t of toks.slice(0, 30)) {
      const row = el('div', 'lnRow'); row.setAttribute('role', 'listitem');
      const ic = el('div', 'lnIc');
      if (t.icon) { const im = el('img'); im.src = t.icon; im.alt = ''; im.loading = 'lazy'; im.referrerPolicy = 'no-referrer'; im.onerror = () => im.remove(); ic.append(im); }
      else ic.textContent = t.symbol.slice(0, 1);
      const main = el('button', 'lnMain pfMain'); main.type = 'button';
      main.setAttribute('aria-label', `Details for ${t.symbol}`);
      main.addEventListener('click', () => window.dispatchEvent(new CustomEvent('floor:token', { detail: { mint: t.mint, token: t } })));
      const top = el('div', 'lnTop');
      top.append(el('strong', null, t.symbol), el('span', 'lnName', t.name));
      const sub = el('div', 'lnSub');
      const ch = t.change1h;
      const bits = view === 'new'
        ? [`${fmtAge(t.createdAt)} old`, `MC ${fmtUsd(t.mcap)}`, `Liq ${fmtUsd(t.liquidity)}`]
        : [`MC ${fmtUsd(t.mcap)}`, `Vol 1h ${fmtUsd(t.vol1h)}`];
      sub.textContent = bits.join(' · ');
      if (view === 'trend' && ch != null) { const s = el('span', ch >= 0 ? 'lnUp' : 'lnDn', ` ${ch >= 0 ? '+' : ''}${ch.toFixed(1)}%`); sub.append(s); }
      const worst = t.flags.find((f) => f.level === t.risk);
      const risk = el('div', 'lnRisk ' + t.risk, RISK_TEXT[t.risk] + (worst && t.risk !== 'ok' ? ': ' + worst.text : ''));
      risk.title = t.flags.map((f) => f.text).join('\n');
      main.append(top, sub, risk);
      const buy = el('button', 'btn dark lnBuy', 'Buy'); buy.type = 'button';
      buy.setAttribute('aria-label', 'Buy ' + t.symbol);
      buy.addEventListener('click', () => window.dispatchEvent(new CustomEvent('floor:buy', { detail: { mint: t.mint, token: t } })));
      row.append(ic, main, buy);
      list.append(row);
    }
  }

  async function load(force = false) {
    const c = cache[view];
    if (busy || (!force && c && Date.now() - c.at < REFRESH_MS)) { draw(); return; }
    busy = true; state.textContent = 'loading'; state.className = 'live';
    const v = view;
    try {
      const r = await fetch(LISTS[v].url);
      if (r.status === 429) throw new Error('busy');
      if (!r.ok) throw new Error(String(r.status));
      cache[v] = { at: Date.now(), raw: await r.json() };
      state.textContent = 'live'; state.className = 'live on';
    } catch (e) {
      state.textContent = 'offline'; state.className = 'live';
      if (!cache[v]) { list.replaceChildren(el('p', 'opt', e.message === 'busy' ? 'Jupiter is busy. Trying again in a minute.' : 'Could not load tokens. Trying again in a minute.')); }
    } finally { busy = false; }
    if (v === view) draw();
  }

  const onMarkets = () => location.hash === '#markets';
  function tick() { clearInterval(timer); timer = null; if (onMarkets()) { load(); timer = setInterval(() => { if (onMarkets() && !document.hidden) load(); }, REFRESH_MS); } }

  tabs.forEach((b) => b.addEventListener('click', () => { view = b.dataset.ln; try { localStorage.setItem('floor.ln.v1', view); } catch {} draw(); load(); }));
  safeBox.addEventListener('change', () => { try { localStorage.setItem('floor.lnsafe.v1', safeBox.checked ? '1' : '0'); } catch {} draw(); });
  window.addEventListener('hashchange', tick);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) tick(); });
  tick(); draw();
}
