// Shared by the relay (Cloudflare Worker) and the tests: which feeds, and a small RSS/Atom reader.
// Floor shows only each story's headline, source and time, and links to the publisher's own page.
export const FEEDS = [
  { id: 'coindesk', name: 'CoinDesk', url: 'https://www.coindesk.com/arc/outboundfeeds/rss/' },
  { id: 'cointelegraph', name: 'Cointelegraph', url: 'https://cointelegraph.com/rss' },
  { id: 'btcmag', name: 'Bitcoin Magazine', url: 'https://bitcoinmagazine.com/.rss/full/' },
];
// Feeds that allow browsers to read them (CORS) are read by the app itself, not the relay.
// solana.com refuses requests from Cloudflare (429) but serves browsers fine.
export const DIRECT_FEEDS = [
  { id: 'solana', name: 'Solana', url: 'https://solana.com/news/rss.xml' },
];

const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
export function decode(s) {
  return String(s || '')
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/<[^>]+>/g, '')
    .replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) => {
      if (e[0] === '#') { const n = e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10); return Number.isFinite(n) ? String.fromCodePoint(n) : m; }
      return ENT[e.toLowerCase()] ?? m;
    })
    .replace(/\s+/g, ' ').trim();
}
const tag = (xml, name) => { const m = xml.match(new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`, 'i')); return m ? m[1] : ''; };

/** RSS 2.0 or Atom text -> [{ title, link, published (ms) }] with http(s) links only. */
export function parseFeed(xml) {
  const out = [];
  const blocks = xml.match(/<item[\s>][\s\S]*?<\/item>/gi) || xml.match(/<entry[\s>][\s\S]*?<\/entry>/gi) || xml.match(/<url[\s>][\s\S]*?<\/url>/gi) || [];
  for (const b of blocks) {
    const title = decode(tag(b, 'title') || tag(b, 'news:title'));
    let link = decode(tag(b, 'link') || tag(b, 'loc'));
    if (!link) { const m = b.match(/<link[^>]*href="([^"]+)"/i); link = m ? decode(m[1]) : ''; }
    const when = Date.parse(decode(tag(b, 'pubDate') || tag(b, 'published') || tag(b, 'updated') || tag(b, 'dc:date') || tag(b, 'news:publication_date')));
    if (!title || !/^https?:\/\//i.test(link)) continue;
    out.push({ title: title.slice(0, 240), link, published: Number.isFinite(when) ? when : null });
  }
  return out;
}

/** Merge feeds newest first, drop duplicate links, keep a fixed number. */
export function merge(perFeed, limit = 120) {
  const seen = new Set(); const all = [];
  for (const { source, items } of perFeed) for (const it of items) {
    if (seen.has(it.link)) continue; seen.add(it.link); all.push({ ...it, source });
  }
  return all.sort((a, b) => (b.published || 0) - (a.published || 0)).slice(0, limit);
}
