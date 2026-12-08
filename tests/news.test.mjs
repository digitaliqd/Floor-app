import test from 'node:test';
import assert from 'node:assert/strict';
import { parseFeed, merge, decode } from '../news-relay/feeds.js';
import { pick, ago } from '../js/news.js';

const RSS = `<rss><channel><item><title><![CDATA[ETF flows &amp; <b>BTC</b>]]></title><link>https://a.com/1</link><pubDate>Mon, 07 Dec 2026 20:00:00 GMT</pubDate><description>long text</description></item>
<item><title>No link</title></item><item><title>Bad link</title><link>javascript:alert(1)</link></item></channel></rss>`;
const ATOM = `<feed><entry><title>Atom post</title><link rel="alternate" href="https://b.com/x"/><updated>2026-12-07T21:00:00Z</updated></entry></feed>`;

test('reads RSS: decodes entities and CDATA, strips tags, keeps only http(s) links, ignores body', () => {
  const it = parseFeed(RSS);
  assert.equal(it.length, 1);
  assert.deepEqual(Object.keys(it[0]).sort(), ['link', 'published', 'title']);
  assert.equal(it[0].title, 'ETF flows & BTC');
});
test('reads Atom links', () => { assert.equal(parseFeed(ATOM)[0].link, 'https://b.com/x'); });
test('decode handles numeric entities', () => { assert.equal(decode('Bitcoin&#8217;s &#x24;100K'), 'Bitcoin’s $100K'); });
test('merge sorts newest first and removes duplicates', () => {
  const out = merge([{ source: 'coindesk', items: parseFeed(RSS) }, { source: 'solana', items: [...parseFeed(ATOM), ...parseFeed(RSS)] }]);
  assert.deepEqual(out.map((x) => x.source), ['solana', 'coindesk']);
});
test('client keeps only https items from known sources', () => {
  const data = { items: [{ title: 'a', link: 'https://x', source: 'coindesk' }, { title: 'b', link: 'http://x', source: 'coindesk' }, { title: 'c', link: 'https://y', source: 'evil' }, { title: 'd', link: 'https://z', source: 'btcmag' }] };
  assert.equal(pick(data).length, 2); assert.equal(pick(data, 'btcmag').length, 1); assert.deepEqual(pick(null), []);
});
test('time ago', () => { const n = 1e12; assert.equal(ago(n - 30e3, n), 'just now'); assert.equal(ago(n - 5 * 60e3, n), '5m ago'); assert.equal(ago(n - 3 * 3600e3, n), '3h ago'); });
test('reads a Google News sitemap', () => {
  const x = `<urlset><url><loc>https://solana.com/news/a</loc><news:news><news:publication_date>2026-12-06T08:00:00.000Z</news:publication_date><news:title>Solana post</news:title></news:news></url></urlset>`;
  const it = parseFeed(x); assert.equal(it[0].title, 'Solana post'); assert.equal(it[0].link, 'https://solana.com/news/a'); assert.ok(it[0].published);
});
