import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { buildCatalog, readConfig, BLOOM_OPTIONS, SITE } from '../shared/catalog.js';
import { buildFeedEntries, escapeXml, renderMerchantFeed } from '../shared/feed.js';
import { homePage } from '../src/templates/pages/home.js';
import { checkoutPage } from '../src/templates/pages/checkout.js';

/** Parse RSS with the Google `g:` namespace via Python's ElementTree (no new npm deps). */
function parseFeed(xml) {
  const script = `
import sys, json, xml.etree.ElementTree as ET
G = "http://base.google.com/ns/1.0"
root = ET.fromstring(sys.stdin.read())
channel = root.find("channel")
assert channel is not None, "missing channel"
items = []
saw_g = False
for item in channel.findall("item"):
    row = {}
    for child in item:
        tag = child.tag
        if tag.startswith("{" + G + "}"):
            saw_g = True
            tag = "g:" + tag.split("}", 1)[1]
        row[tag] = child.text or ""
    items.append(row)
print(json.dumps({"version": root.get("version"), "hasGoogleNs": saw_g, "count": len(items), "items": items}))
`;
  const out = execFileSync('python3', ['-c', script], { input: xml, encoding: 'utf8' });
  return JSON.parse(out);
}

test('escapeXml escapes the five XML special characters', () => {
  assert.equal(escapeXml(`A&B <C> "D" 'E'`), 'A&amp;B &lt;C&gt; &quot;D&quot; &apos;E&apos;');
});

test('feed entries match catalog prices and availability (including sold-out)', () => {
  const cat = buildCatalog(readConfig({ VITE_SOLD_OUT: 'nad' }));
  const entries = buildFeedEntries(cat);
  const byId = new Map(entries.map((e) => [e.id, e]));

  assert.equal(byId.get('nad').availability, 'out_of_stock');
  assert.equal(byId.get('nad').price, '9900 CRC');
  assert.equal(byId.get('focus').availability, 'in_stock');
  assert.equal(byId.get('focus').price, '9900 CRC');
  assert.equal(byId.get('combo-trio').price, `${cat.products['combo-trio'].price} CRC`);
  assert.equal(byId.get('combo-trio').availability, 'in_stock');

  // Combos that include a sold-out patch are out of stock too (none of the static
  // combos include nad; Full House rebuilds without it).
  assert.ok(byId.has('combo-full'));
  assert.equal(byId.get('combo-full').availability, 'in_stock');
  assert.ok(!byId.get('combo-full').title.toLowerCase().includes('nad'));

  for (const opt of BLOOM_OPTIONS) {
    const e = byId.get(`bloom-${opt.qty}`);
    assert.ok(e, `missing bloom-${opt.qty}`);
    assert.equal(e.itemGroupId, 'bloom');
    assert.equal(e.size, opt.label);
    assert.equal(e.price, `${cat.linePrice('bloom', opt.qty)} CRC`);
    assert.equal(e.link, `${SITE.url}${cat.products.bloom.path}`);
  }

  // Every catalog product that is not bloom (handled as variants) has exactly one entry.
  for (const p of Object.values(cat.products)) {
    if (p.key === 'bloom') continue;
    const e = byId.get(p.key);
    assert.ok(e, `missing feed entry for ${p.key}`);
    assert.equal(e.price, `${p.price} CRC`);
    assert.equal(e.availability, cat.isSoldOut(p.key) ? 'out_of_stock' : 'in_stock');
    assert.equal(e.link, `${SITE.url}${p.path}`);
    assert.equal(e.brand, 'PatchHouse');
    assert.match(e.imageLink, /^https:\/\/www\.patchhouse\.shopping\/images\/.+-gallery\.webp$/);
  }
});

test('sold-out combo containing a sold-out patch is out_of_stock in the feed', () => {
  const cat = buildCatalog(readConfig({ VITE_SOLD_OUT: 'focus' }));
  const byId = new Map(buildFeedEntries(cat).map((e) => [e.id, e]));
  assert.equal(byId.get('focus').availability, 'out_of_stock');
  assert.equal(byId.get('combo-trio').availability, 'out_of_stock');
  assert.equal(byId.get('combo-energia-foco').availability, 'out_of_stock');
  assert.equal(byId.get('energy').availability, 'in_stock');
});

test('renderMerchantFeed is valid RSS 2.0 with the Google namespace and matching fields', () => {
  const cat = buildCatalog(readConfig({ VITE_SOLD_OUT: 'nad,bloom' }));
  const xml = renderMerchantFeed(cat);
  const parsed = parseFeed(xml);

  assert.equal(parsed.version, '2.0');
  assert.equal(parsed.hasGoogleNs, true);
  assert.match(xml, /xmlns:g="http:\/\/base\.google\.com\/ns\/1\.0"/);
  assert.equal(parsed.count, buildFeedEntries(cat).length);

  const byId = new Map(parsed.items.map((i) => [i['g:id'], i]));
  assert.equal(byId.get('nad')['g:availability'], 'out_of_stock');
  assert.equal(byId.get('bloom-1')['g:availability'], 'out_of_stock');
  assert.equal(byId.get('bloom-2')['g:item_group_id'], 'bloom');
  assert.equal(byId.get('bloom-2')['g:size'], '2 paquetes');
  assert.equal(byId.get('focus')['g:price'], '9900 CRC');
  assert.equal(byId.get('focus')['g:brand'], 'PatchHouse');
  assert.equal(byId.get('focus')['g:link'], `${SITE.url}/producto/focus-patch/`);

  for (const item of parsed.items) {
    for (const key of ['g:id', 'g:title', 'g:description', 'g:link', 'g:image_link', 'g:availability', 'g:price', 'g:brand']) {
      assert.ok(item[key], `item ${item['g:id']} missing ${key}`);
    }
    assert.match(item['g:availability'], /^(in_stock|out_of_stock)$/);
    assert.match(item['g:price'], /^\d+ CRC$/);
  }
});

test('home page advertises the feed; checkout honeypot stays out of the a11y tree', () => {
  const cat = buildCatalog(readConfig({ VITE_SOLD_OUT: 'nad' }));
  const home = homePage(cat);
  assert.match(
    home,
    /<link rel="alternate" type="application\/rss\+xml" title="Product feed" href="https:\/\/www\.patchhouse\.shopping\/feed\.xml">/
  );

  const checkout = checkoutPage();
  assert.match(checkout, /class="hp"[^>]*aria-hidden="true"[^>]*inert/);
  assert.match(checkout, /name="website"[^>]*tabindex="-1"[^>]*aria-hidden="true"/);
  assert.doesNotMatch(checkout, /No llenar este campo/);
});

test('feed XML round-trips through a temp file without inventing GTINs or ratings', () => {
  const xml = renderMerchantFeed(buildCatalog(readConfig({})));
  const tmp = path.join(os.tmpdir(), `patchhouse-feed-${process.pid}.xml`);
  fs.writeFileSync(tmp, xml);
  try {
    parseFeed(fs.readFileSync(tmp, 'utf8'));
    assert.doesNotMatch(xml, /g:gtin|g:identifier_exists|aggregateRating|g:shipping|g:return/i);
  } finally {
    fs.rmSync(tmp, { force: true });
  }
});
