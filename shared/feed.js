/**
 * Google Merchant Center RSS 2.0 product feed.
 * Built from the same catalog the pages and API use (shared/catalog.js).
 */
import { SITE, BLOOM_OPTIONS, PATCH_ORDER, COMBO_ORDER } from './catalog.js';

const G = 'g';
const BRAND = 'PatchHouse';

/** Escape text for XML element / attribute content. */
export function escapeXml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

const abs = (path) => `${SITE.url}${path.startsWith('/') ? path : `/${path}`}`;

const imageLink = (p) => abs(`/images/${p.image}-gallery.webp`);

const availability = (sold) => (sold ? 'out_of_stock' : 'in_stock');

const priceCrc = (n) => `${Math.round(n)} CRC`;

function patchDescription(p) {
  return [p.tagline, p.result].filter(Boolean).join('. ');
}

function comboDescription(p, cat) {
  const names = (p.includes || []).map((k) => cat.products[k]?.name).filter(Boolean);
  const base = p.subtitle || p.name;
  return names.length ? `${base}. Incluye: ${names.join(', ')}.` : base;
}

/**
 * One Merchant feed entry per purchasable variant.
 * Bloom pack sizes are variants (item_group_id); everything else is a single SKU.
 */
export function buildFeedEntries(cat) {
  const entries = [];

  for (const key of PATCH_ORDER) {
    const p = cat.products[key];
    if (!p) continue;
    entries.push({
      id: p.key,
      title: p.name,
      description: patchDescription(p),
      link: abs(p.path),
      imageLink: imageLink(p),
      availability: availability(cat.isSoldOut(p.key)),
      price: priceCrc(p.price),
      brand: BRAND
    });
  }

  const bloom = cat.products.bloom;
  if (bloom) {
    const sold = cat.isSoldOut('bloom');
    for (const opt of BLOOM_OPTIONS) {
      const total = cat.linePrice('bloom', opt.qty);
      entries.push({
        id: `bloom-${opt.qty}`,
        itemGroupId: 'bloom',
        title: `${bloom.name} – ${opt.label}`,
        description: patchDescription(bloom),
        link: abs(bloom.path),
        imageLink: imageLink(bloom),
        availability: availability(sold),
        price: priceCrc(total),
        brand: BRAND,
        size: opt.label
      });
    }
  }

  for (const key of COMBO_ORDER) {
    const p = cat.products[key];
    if (!p) continue;
    entries.push({
      id: p.key,
      title: p.name,
      description: comboDescription(p, cat),
      link: abs(p.path),
      imageLink: imageLink(p),
      availability: availability(cat.isSoldOut(p.key)),
      price: priceCrc(p.price),
      brand: BRAND
    });
  }

  return entries;
}

function itemXml(entry) {
  const lines = [
    '    <item>',
    `      <${G}:id>${escapeXml(entry.id)}</${G}:id>`,
    entry.itemGroupId ? `      <${G}:item_group_id>${escapeXml(entry.itemGroupId)}</${G}:item_group_id>` : null,
    `      <${G}:title>${escapeXml(entry.title)}</${G}:title>`,
    `      <${G}:description>${escapeXml(entry.description)}</${G}:description>`,
    `      <${G}:link>${escapeXml(entry.link)}</${G}:link>`,
    `      <${G}:image_link>${escapeXml(entry.imageLink)}</${G}:image_link>`,
    `      <${G}:availability>${escapeXml(entry.availability)}</${G}:availability>`,
    `      <${G}:price>${escapeXml(entry.price)}</${G}:price>`,
    `      <${G}:brand>${escapeXml(entry.brand)}</${G}:brand>`,
    entry.size ? `      <${G}:size>${escapeXml(entry.size)}</${G}:size>` : null,
    entry.color ? `      <${G}:color>${escapeXml(entry.color)}</${G}:color>` : null,
    '    </item>'
  ];
  return lines.filter(Boolean).join('\n');
}

/** Full RSS 2.0 document with the Google Merchant namespace. */
export function renderMerchantFeed(cat) {
  const entries = buildFeedEntries(cat);
  const body = entries.map(itemXml).join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:g="http://base.google.com/ns/1.0">
  <channel>
    <title>${escapeXml(SITE.name)} – Product feed</title>
    <link>${escapeXml(SITE.url)}</link>
    <description>Catálogo de productos de ${escapeXml(SITE.name)}. Entrega en 2–3 días.</description>
${body}
  </channel>
</rss>
`;
}
