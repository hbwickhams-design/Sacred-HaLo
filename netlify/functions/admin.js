/**
 * /api/admin — the back office API.
 *
 * GET  ?action=session   → { configured, authenticated }
 * GET  ?action=list      → { products }            (signed in)
 * POST { action: 'login', password }
 * POST { action: 'logout' }
 * POST { action: 'save', product, images }          (signed in)
 * POST { action: 'delete', id }                     (signed in)
 * POST { action: 'purge_sold_out' }                  (signed in)
 * GET  ?action=payments   → { stripe: { configured, mode, masked, source } }
 * POST { action: 'save_payment', stripeSecretKey }    (signed in)
 */

const crypto = require('crypto');
const { getStore } = require('./_blobs');
const {
  readCatalogue,
  updateCatalogue,
  normalize,
  slugify,
  findProduct,
  IMAGE_STORE
} = require('./_catalogue');
const auth = require('./_auth');
const { readSettings, writeSettings, stripeSecret, looksLikeStripeKey, keyMode, maskKey } = require('./_settings');

const MAX_IMAGE_BYTES = 3 * 1024 * 1024;
const MAX_IMAGES = 6;

function uniqueSlug(base, products, ignoreId) {
  let slug = base || 'crystal';
  let n = 2;
  const taken = (candidate) =>
    products.some((product) => product.slug === candidate && product.id !== ignoreId);
  while (taken(slug)) {
    slug = `${base}-${n++}`;
  }
  return slug;
}

function imageIdFromUrl(url) {
  const match = /^\/api\/image\?id=([a-z0-9_-]+)$/i.exec(String(url || ''));
  return match ? match[1] : null;
}

async function storeImage(event, dataUrl) {
  const match = /^data:(image\/(?:png|jpeg|jpg|webp|gif));base64,([A-Za-z0-9+/=\s]+)$/.exec(
    String(dataUrl || '').trim()
  );
  if (!match) return null;
  const buffer = Buffer.from(match[2].replace(/\s+/g, ''), 'base64');
  if (!buffer.length || buffer.length > MAX_IMAGE_BYTES) return null;
  const contentType = match[1] === 'image/jpg' ? 'image/jpeg' : match[1];
  const key = 'img_' + crypto.randomBytes(9).toString('hex');
  await getStore(event, IMAGE_STORE).set(key, buffer, { contentType });
  return '/api/image?id=' + key;
}

async function collectImages(event, body) {
  const images = [];
  const queue = Array.isArray(body.images) ? body.images.slice(0, MAX_IMAGES) : [];
  for (const item of queue) {
    if (images.length >= MAX_IMAGES) break;
    if (typeof item === 'string') {
      if (imageIdFromUrl(item)) images.push(item);
      continue;
    }
    if (!item) continue;
    if (item.url && imageIdFromUrl(item.url)) {
      images.push(item.url);
      continue;
    }
    if (item.data) {
      const stored = await storeImage(event, item.data);
      if (stored) images.push(stored);
    }
  }
  return images;
}

async function saveProduct(event, body) {
  const images = await collectImages(event, body);
  const incoming = body.product || {};
  let saved = null;
  let failure = null;

  const result = await updateCatalogue(event, (products) => {
    const existing = incoming.id ? findProduct(products, incoming.id) : null;

    const merged = {
      ...incoming,
      images,
      in_stock: incoming.in_stock !== false,
      featured: incoming.featured === true,
      created: existing ? existing.created : new Date().toISOString(),
      updated: new Date().toISOString()
    };

    const baseSlug = existing ? existing.slug : slugify(incoming.name) || 'crystal';
    merged.slug = existing ? existing.slug : uniqueSlug(baseSlug, products, null);
    merged.id = existing ? existing.id : merged.slug;

    const product = normalize(merged, products.length);
    if (!product) {
      failure = { error: 'name_required', status: 400 };
      return failure;
    }
    if (!(product.price > 0)) {
      failure = { error: 'price_required', status: 400 };
      return failure;
    }
    if (existing) product.slug = existing.slug;
    product.id = existing ? existing.id : product.slug;

    const index = products.findIndex((item) => item.id === product.id);
    if (index === -1) products.push(product);
    else products[index] = product;

    saved = product;
    return { products };
  });

  if (result.error) return failure || { error: result.error, status: result.status };
  return { product: saved, count: result.count };
}

async function deleteProduct(event, body) {
  let target = null;

  const result = await updateCatalogue(event, (products) => {
    const found = findProduct(products, body.id);
    if (!found) return { error: 'not_found', status: 404 };

    target = found;
    return { products: products.filter((product) => product.id !== found.id) };
  });

  if (result.error) return { error: result.error, status: result.status };

  if (target) {
    const stillUsed = new Set(result.products.flatMap((product) => product.images || []));
    const images = getStore(event, IMAGE_STORE);
    for (const url of target.images || []) {
      if (stillUsed.has(url)) continue;
      const key = imageIdFromUrl(url);
      if (key) {
        try {
          await images.remove(key);
        } catch (error) {
          /* an orphan image is harmless */
        }
      }
    }
  }
  return { removed: body.id, count: result.count };
}

/** Remove every piece marked Sold out in one go — the bulk tidy-up. */
async function purgeSoldOut(event) {
  const gone = [];

  const result = await updateCatalogue(event, (products) => {
    const keep = products.filter((product) => product.in_stock !== false);
    gone.length = 0;
    products.forEach((product) => {
      if (product.in_stock === false) gone.push(product);
    });
    return { products: keep };
  });

  if (result.error) return { error: result.error, status: result.status };

  const stillUsed = new Set(result.products.flatMap((product) => product.images || []));
  const images = getStore(event, IMAGE_STORE);
  for (const product of gone) {
    for (const url of product.images || []) {
      if (stillUsed.has(url)) continue;
      const key = imageIdFromUrl(url);
      if (!key) continue;
      try {
        await images.remove(key);
      } catch (error) {
        /* an orphan image is harmless */
      }
    }
  }

  return { removed: gone.length, count: result.count };
}

exports.handler = async (event) => {
  const method = event.httpMethod;

  if (method === 'GET') {
    const action = (event.queryStringParameters && event.queryStringParameters.action) || 'session';
    if (action === 'session') {
      return auth.json(200, { configured: auth.configured(), authenticated: auth.isAuthenticated(event) });
    }
    if (action === 'payments') {
      if (!auth.isAuthenticated(event)) return auth.json(401, { error: 'unauthorized' });
      const key = await stripeSecret(event);
      const settings = await readSettings(event);
      return auth.json(200, {
        stripe: {
          configured: Boolean(key),
          mode: keyMode(key),
          masked: key ? maskKey(key) : '',
          source: process.env.STRIPE_SECRET_KEY ? 'netlify' : settings.stripeSecretKey ? 'admin' : null
        }
      });
    }

    if (action === 'list') {
      if (!auth.isAuthenticated(event)) return auth.json(401, { error: 'unauthorized' });
      const { products } = await readCatalogue(event);
      return auth.json(200, { products });
    }
    return auth.json(400, { error: 'unknown_action' });
  }

  if (method !== 'POST') return auth.json(405, { error: 'method_not_allowed' });

  let body;
  try {
    body = JSON.parse(event.body || '{}');
  } catch (error) {
    return auth.json(400, { error: 'bad_json' });
  }

  const action = body.action;

  if (action === 'login') {
    if (!auth.configured()) {
      return auth.json(503, { error: 'setup_required', message: 'ADMIN_PASSWORD is not set in Netlify.' });
    }
    if (!auth.checkPassword(body.password)) {
      return auth.json(401, { error: 'wrong_password' });
    }
    return auth.json(200, { ok: true }, { 'Set-Cookie': auth.createCookie() });
  }

  if (action === 'logout') {
    return auth.json(200, { ok: true }, { 'Set-Cookie': auth.clearCookie() });
  }

  if (!auth.isAuthenticated(event)) return auth.json(401, { error: 'unauthorized' });

  try {
    if (action === 'save') {
      const result = await saveProduct(event, body);
      if (result.error) return auth.json(result.status || 400, { error: result.error });
      return auth.json(200, { ok: true, product: result.product, count: result.count });
    }

    if (action === 'save_payment') {
      const key = String(body.stripeSecretKey || '').trim();
      if (!key) {
        await writeSettings(event, { stripeSecretKey: '' });
        return auth.json(200, { ok: true, stripe: { configured: false, mode: null, masked: '', source: null } });
      }
      if (!looksLikeStripeKey(key)) {
        return auth.json(400, { error: 'bad_stripe_key' });
      }
      const settings = await writeSettings(event, { stripeSecretKey: key });
      return auth.json(200, {
        ok: true,
        stripe: {
          configured: true,
          mode: keyMode(key),
          masked: maskKey(settings.stripeSecretKey),
          source: process.env.STRIPE_SECRET_KEY ? 'netlify' : 'admin'
        }
      });
    }

    if (action === 'purge_sold_out') {
      const result = await purgeSoldOut(event);
      if (result.error) return auth.json(result.status || 400, { error: result.error });
      return auth.json(200, { ok: true, removed: result.removed, count: result.count });
    }

    if (action === 'delete') {
      const result = await deleteProduct(event, body);
      if (result.error) return auth.json(result.status || 400, { error: result.error });
      return auth.json(200, { ok: true, removed: result.removed, count: result.count });
    }
  } catch (error) {
    const message = String(error.message || error);
    if (message === 'catalogue_read_back_mismatch') {
      return auth.json(503, { error: 'save_not_persisted', message });
    }
    return auth.json(500, { error: 'storage_error', message });
  }

  return auth.json(400, { error: 'unknown_action' });
};
