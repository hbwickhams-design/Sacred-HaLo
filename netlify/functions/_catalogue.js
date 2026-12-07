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
  if (existing && Array.isArray(existing.products)) {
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

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Read-modify-write the whole catalogue, safely.
 *
 * The catalogue lives in one blob, so an edit that is based on a stale read
 * overwrites the edit before it — one toggle would undo the previous one.
 * Each attempt writes a record stamped with its own timestamp and reads it
 * straight back; if the stamped copy is not visible yet the edit is retried,
 * so a stale read never silently wins.
 */
async function updateCatalogue(event, mutate) {
  const store = getStore(event, STORE);
  let failure = null;

  for (let attempt = 0; attempt < 4; attempt++) {
    const record = await readCatalogue(event);
    const products = record.products.map((product) => ({ ...product }));

    const outcome = await mutate(products);
    if (outcome && outcome.error) return { error: outcome.error, status: outcome.status || 400 };

    const next = Array.isArray(outcome && outcome.products) ? outcome.products : products;
    const stamped = { products: next, updatedAt: new Date().toISOString(), seeded: false };
    await store.set(KEY, JSON.stringify(stamped), { contentType: 'application/json' });

    const check = await readCatalogue(event);
    if (check.seeded === false && check.updatedAt === stamped.updatedAt) {
      return { products: next, updatedAt: stamped.updatedAt, count: next.length, attempts: attempt + 1 };
    }

    failure = new Error('catalogue_read_back_mismatch');
    await sleep(150 + attempt * 250);
  }

  throw failure || new Error('catalogue_write_failed');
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
  updateCatalogue,
  findProduct
};
