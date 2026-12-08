// News tab: headlines from the Floor news relay (news-relay/worker.js). Headline, source and time only;
// each opens the publisher's page. The last feed is kept on the device so the tab opens instantly.
import { CONFIG } from './config.js';
import { DIRECT_FEEDS, parseFeed, merge } from '../news-relay/feeds.js';

export const SOURCES = { coindesk: 'CoinDesk', cointelegraph: 'Cointelegraph', btcmag: 'Bitcoin Magazine', solana: 'Solana' };
const KEY = 'floor.news.v1';
const REFRESH_MS = 5 * 60e3;

export function ago(ms, now = Date.now()) {
  if (!ms) return '';
  const m = Math.max(0, Math.floor((now - ms) / 60e3));
  if (m < 1) return 'just now';
  if (m < 60) return m + 'm ago';
  const h = Math.round(m / 60);
  return h < 24 ? h + 'h ago' : Math.round(h / 24) + 'd ago';
}

/** Keep valid items from a known source, optionally one source only. */
export function pick(data, src = 'all') {
  const items = data && Array.isArray(data.items) ? data.items : [];
  return items.filter((it) => it && typeof it.title === 'string' && /^https:\/\//.test(it.link || '') && SOURCES[it.source] && (src === 'all' || it.source === src));
}

if (typeof document !== 'undefined' && document.getElementById('nwList')) {
  const list = document.getElementById('nwList');
  const state = document.getElementById('nwState');
  const tabs = [...document.querySelectorAll('#nwSrc [data-src]')];
  let src = 'all'; let data = null; let at = 0; let busy = false;
  try { const c = JSON.parse(localStorage.getItem(KEY) || 'null'); if (c && c.data) { data = c.data; } src = localStorage.getItem(KEY + '.src') || 'all'; } catch {}
  if (!tabs.some((b) => b.dataset.src === src)) src = 'all';

  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
  function msg(t) { list.replaceChildren(el('li', 'opt', t)); }

  function draw() {
    tabs.forEach((b) => b.setAttribute('aria-selected', String(b.dataset.src === src)));
    if (!CONFIG.newsUrl) { msg('The news feed is being connected. Check back soon.'); return; }
    if (!data) return;
    const items = pick(data, src);
    if (!items.length) {
      const s = (data.sources || []).find((x) => x.id === src);
      msg(s && !s.ok ? `${SOURCES[src]} is not responding right now.` : 'No headlines yet.'); return;
    }
    list.replaceChildren(...items.slice(0, 60).map((it) => {
      const li = el('li', 'nwItem');
      const a = el('a', null, it.title); a.href = it.link; a.target = '_blank'; a.rel = 'noopener noreferrer';
      li.append(a, el('span', 'nwMeta', `${SOURCES[it.source]} · ${ago(it.published)}`));
      return li;
    }));
  }

  async function load() {
    if (!CONFIG.newsUrl || busy || Date.now() - at < REFRESH_MS) { draw(); return; }
    busy = true; state.textContent = 'loading'; state.className = 'live';
    try {
      const [relay, ...direct] = await Promise.allSettled([
        fetch(CONFIG.newsUrl).then((r) => { if (!r.ok) throw new Error(String(r.status)); return r.json(); }),
        ...DIRECT_FEEDS.map((f) => fetch(f.url).then((r) => { if (!r.ok) throw new Error(String(r.status)); return r.text(); })
          .then((xml) => ({ source: f.id, items: parseFeed(xml).slice(0, 30) }))),
      ]);
      const directOk = direct.filter((d) => d.status === 'fulfilled').map((d) => d.value);
      if (relay.status === 'rejected' && !directOk.length) throw relay.reason;
      const base = relay.status === 'fulfilled' ? relay.value : { items: [], sources: [] };
      const relayItems = (base.items || []).filter((it) => !DIRECT_FEEDS.some((f) => f.id === it.source));
      const byId = new Map(relayItems.map((it) => [it.link, it]));
      const items = merge([{ source: null, items: [] }, ...directOk], 120).concat([...byId.values()])
        .sort((a, b) => (b.published || 0) - (a.published || 0));
      const sources = (base.sources || []).filter((s) => !DIRECT_FEEDS.some((f) => f.id === s.id))
        .concat(DIRECT_FEEDS.map((f, i) => ({ id: f.id, name: f.name, ok: direct[i].status === 'fulfilled', count: direct[i].status === 'fulfilled' ? direct[i].value.items.length : 0 })));
      data = { updated: Date.now(), sources, items }; at = Date.now();
      try { localStorage.setItem(KEY, JSON.stringify({ data })); } catch {}
      state.textContent = 'live'; state.className = 'live on';
    } catch {
      state.textContent = 'offline'; state.className = 'live';
      if (!data) msg('Could not load headlines. Check your connection and try again.');
    } finally { busy = false; }
    draw();
  }

  const onNews = () => location.hash === '#news';
  tabs.forEach((b) => b.addEventListener('click', () => { src = b.dataset.src; try { localStorage.setItem(KEY + '.src', src); } catch {} draw(); }));
  window.addEventListener('hashchange', () => { if (onNews()) load(); });
  document.addEventListener('visibilitychange', () => { if (!document.hidden && onNews()) load(); });
  setInterval(() => { if (onNews() && !document.hidden) load(); }, REFRESH_MS);
  draw(); if (onNews()) load();
}
