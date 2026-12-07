/** Catalogue access shared by the public API, the admin API and checkout. */

const { getStore, getJSON } = require('./_blobs');
const SEED = require('./_seed.json');

const STORE = 'products';
const KEY = 'catalogue';
const IMAGE_STORE = 'images';

function slugify(text) {
  return String(text || '')
    .toLowerCase()
    .replace(/&/g, 'and')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80);
}

function money(value) {
  const n = Number(value);
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : 0;
}

function text(value, max = 2000) {
  return String(value == null ? '' : value).replace(/\r\n/g, '\n').trim().slice(0, max);
}

function normalize(raw, index) {
  const name = text(raw && raw.name, 120);
  if (!name) return null;
  const slug = slugify(raw.slug || name) || 'crystal-' + (index + 1);
  const images = Array.isArray(raw.images)
    ? raw.images.filter((image) => typeof image === 'string' && image.trim()).slice(0, 6)
    : raw.image
      ? [raw.image]
      : [];

  return {
    id: text(raw.id, 80) || slug,
    slug,
    name,
    price: money(raw.price),
    form: text(raw.form, 60) || 'Tumbles',
    stone: text(raw.stone, 60),
    size: text(raw.size, 80),
    origin: text(raw.origin, 80),
    summary: text(raw.summary, 200),
    description: text(raw.description, 2000),
    intention: text(raw.intention, 200),
    badge: text(raw.badge, 40),
    in_stock: raw.in_stock !== false,
    featured: raw.featured === true,
    images,
    image: images[0] || '',
    created: raw.created || null,
    updated: raw.updated || null
  };
}

function seedProducts() {
  return (SEED.products || [])
    .map((product, index) => normalize({ ...product, id: product.id || slugify(product.slug || product.name) }, index))
    .filter(Boolean);
}

async function readCatalogue(event) {
  const existing = await getJSON(event, STORE, KEY);
  if (existing && Array.isArray(existing.products) && existing.products.length) {
    return { products: existing.products, updatedAt: existing.updatedAt || null, seeded: false };
  }

  const products = seedProducts();
  const record = { products, updatedAt: new Date().toISOString(), seeded: true };
  await getStore(event, STORE).set(KEY, JSON.stringify(record), { contentType: 'application/json' });
  return record;
}

async function writeCatalogue(event, products) {
  const record = { products, updatedAt: new Date().toISOString(), seeded: false };
  await getStore(event, STORE).set(KEY, JSON.stringify(record), { contentType: 'application/json' });
  return record;
}

function findProduct(products, id) {
  const key = String(id || '');
  return products.find((product) => product.id === key || product.slug === key) || null;
}

module.exports = {
  STORE,
  KEY,
  IMAGE_STORE,
  slugify,
  money,
  normalize,
  readCatalogue,
  writeCatalogue,
  findProduct
};
