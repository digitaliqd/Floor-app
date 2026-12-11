// Community tab: short trade ideas and market talk, signed in with a Solana wallet signature.
// Server: community/worker.js (Cloudflare Worker + D1). No links or addresses allowed; reports hide posts.
import { CONFIG } from './config.js';
import { signText, short } from './wallet.js';
import { signInMessage, checkPost, LIMITS } from '../community/core.js';

const KEY = 'floor.cm.v1';
export function ago(ms, now = Date.now()) {
  const m = Math.max(0, Math.floor((now - ms) / 60e3));
  if (m < 1) return 'just now'; if (m < 60) return m + 'm';
  const h = Math.floor(m / 60); return h < 24 ? h + 'h' : Math.floor(h / 24) + 'd';
}

if (typeof document !== 'undefined' && document.getElementById('cmFeed')) {
  const $ = (id) => document.getElementById(id);
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
  const API = (CONFIG.communityUrl || '').replace(/\/+$/, '');
  let w = {}; let sess = null; let posts = []; let busy = false; let timer = null; let showReported = false;
  try { sess = JSON.parse(localStorage.getItem(KEY) || 'null'); } catch {}
  let agreed = false; try { agreed = localStorage.getItem(KEY + '.agree') === '1'; } catch {}

  const signedIn = () => !!(sess && sess.token && w.pk && sess.wallet === w.pk);
  async function api(method, path, body) {
    const headers = { 'content-type': 'application/json' };
    if (signedIn()) headers.authorization = 'Bearer ' + sess.token;
    const r = await fetch(API + path, { method, headers, body: body ? JSON.stringify(body) : undefined });
    let j = {}; try { j = await r.json(); } catch {}
    if (r.status === 401 && signedIn() && path !== '/auth') { sess = null; save(); drawHead(); }
    if (!r.ok) throw new Error(j.error || 'Community is not responding (' + r.status + ').');
    return j;
  }
  function save() { try { sess ? localStorage.setItem(KEY, JSON.stringify(sess)) : localStorage.removeItem(KEY); } catch {} }
  function note(t, bad = false) { const n = $('cmNote'); n.textContent = t || ''; n.className = 'cmNote' + (bad ? ' bad' : ''); }

  function drawHead() {
    const btn = $('cmSignIn'); const comp = $('cmCompose');
    if (!API) { btn.hidden = true; comp.hidden = true; $('cmWho').textContent = ''; return; }
    if (signedIn()) {
      btn.hidden = false; btn.textContent = 'Sign out'; comp.hidden = false;
      $('cmWho').textContent = `Posting as ${short(sess.wallet)}${sess.isAdmin ? ' · admin' : ''}`;
      $('cmAgreeRow').hidden = agreed; $('cmAdmin').hidden = !sess.isAdmin;
    } else {
      btn.hidden = false; comp.hidden = true; $('cmAdmin').hidden = true;
      btn.textContent = w.pk ? 'Sign in to post' : 'Connect wallet to post';
      $('cmWho').textContent = w.pk ? 'Reading as a guest. Signing in is free: your wallet signs a message, not a transaction.' : 'Reading as a guest.';
    }
  }

  function postEl(p) {
    const li = el('li', 'cmPost');
    const head = el('div', 'cmMeta');
    head.append(el('strong', null, p.wallet === (sess && sess.wallet) ? 'You' : short(p.wallet)), el('span', 'opt', ' · ' + ago(p.created)));
    if (p.ticker) head.append(el('span', 'cmTick', '$' + p.ticker));
    if (p.reports != null) head.append(el('span', 'lnRisk warn', ` ${p.reports} report${p.reports === 1 ? '' : 's'}${p.hidden ? ', hidden' : ''}`));
    const body = el('p', 'cmBody', p.body);
    const acts = el('div', 'cmActs');
    const mine = signedIn() && p.wallet === sess.wallet; const admin = signedIn() && sess.isAdmin;
    const act = (label, fn, cls = '') => { const b = el('button', 'linkbtn ' + cls, label); b.type = 'button'; b.addEventListener('click', async () => { b.disabled = true; try { await fn(); } catch (e) { note(e.message, true); } b.disabled = false; }); acts.append(b); };
    if (signedIn() && !mine && p.reports == null) act('Report', async () => { await api('POST', `/posts/${p.id}/report`); note('Thanks. Posts with several reports are hidden for review.'); });
    if (mine || admin) act('Delete', async () => { await api('DELETE', `/posts/${p.id}`); posts = posts.filter((x) => x.id !== p.id); draw(); if (showReported) loadReported(); });
    if (admin && p.reports != null && p.hidden) act('Restore', async () => { await api('POST', `/posts/${p.id}/restore`); loadReported(); load(true); });
    if (admin && !mine) act('Ban wallet', async () => { await api('POST', '/ban', { wallet: p.wallet }); note('Wallet banned; its posts are hidden.'); load(true); if (showReported) loadReported(); }, 'danger');
    li.append(head, body, acts);
    return li;
  }

  function draw() {
    const feed = $('cmFeed');
    if (!API) { feed.replaceChildren(el('li', 'opt', 'Community is being set up. Check back soon.')); return; }
    if (!posts.length) { feed.replaceChildren(el('li', 'opt', 'No posts yet. Be the first to share a trade idea.')); return; }
    feed.replaceChildren(...posts.map(postEl));
  }

  async function load(force = false) {
    if (!API || busy || document.hidden) return;
    busy = true; $('cmState').textContent = 'loading'; $('cmState').className = 'live';
    try {
      const j = await api('GET', '/posts');
      posts = j.posts || []; $('cmState').textContent = 'live'; $('cmState').className = 'live on';
      if (signedIn() && j.me === sess.wallet) { sess.isAdmin = !!j.isAdmin; save(); drawHead(); }
    } catch (e) { $('cmState').textContent = 'offline'; $('cmState').className = 'live'; if (!posts.length) $('cmFeed').replaceChildren(el('li', 'opt', e.message)); busy = false; return; }
    busy = false; draw();
  }
  async function loadReported() {
    const box = $('cmReported');
    try { const j = await api('GET', '/reported'); box.replaceChildren(...(j.posts.length ? j.posts.map(postEl) : [el('li', 'opt', 'No reported posts.')])); }
    catch (e) { box.replaceChildren(el('li', 'opt', e.message)); }
  }

  async function signIn() {
    if (signedIn()) { sess = null; save(); drawHead(); draw(); note('Signed out.'); return; }
    if (!w.pk) { $('walletBtn').click(); return; }
    note('Check your wallet: it will ask you to sign a message (free, not a transaction).');
    try {
      const message = signInMessage(w.pk, new Date().toISOString());
      const sig = await signText(w.provider, message);
      const j = await api('POST', '/auth', { wallet: w.pk, message, signature: btoa(String.fromCharCode(...sig)) });
      sess = { wallet: j.wallet, token: j.token, isAdmin: !!j.isAdmin }; save(); note('Signed in.'); drawHead(); draw();
    } catch (e) { note('Not signed in: ' + e.message, true); }
  }

  async function post() {
    if (!agreed) { if (!$('cmAgree').checked) { note('Please agree to the community rules first.', true); return; } agreed = true; try { localStorage.setItem(KEY + '.agree', '1'); } catch {} }
    const c = checkPost($('cmText').value, $('cmTicker').value);
    if (c.error) { note(c.error, true); return; }
    $('cmPost').disabled = true;
    try {
      const j = await api('POST', '/posts', { body: c.body, ticker: c.ticker, agree: true });
      posts = [j.post, ...posts]; $('cmText').value = ''; $('cmTicker').value = ''; count(); note('Posted.'); drawHead(); draw();
    } catch (e) { note(e.message, true); }
    $('cmPost').disabled = false;
  }
  function count() { const n = [...$('cmText').value].length; $('cmCount').textContent = `${n}/${LIMITS.maxLen}`; $('cmCount').className = n > LIMITS.maxLen ? 'lnDn' : 'opt'; }

  const onTab = () => location.hash === '#community';
  function tick() { clearInterval(timer); timer = null; if (onTab()) { load(); timer = setInterval(() => { if (onTab()) load(); }, 20e3); } }

  window.addEventListener('floor:wallet', (e) => { w = e.detail || {}; drawHead(); draw(); });
  window.addEventListener('hashchange', tick);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) tick(); });
  $('cmSignIn').addEventListener('click', signIn);
  $('cmPost').addEventListener('click', post);
  $('cmText').addEventListener('input', count);
  $('cmShowReported').addEventListener('click', () => { showReported = !showReported; $('cmReported').hidden = !showReported; $('cmShowReported').textContent = showReported ? 'Hide reported posts' : 'Show reported posts'; if (showReported) loadReported(); });
  drawHead(); draw(); count(); tick();
}
