/**
 * Sacred HaLo — Stripe Checkout endpoint (Netlify Function)
 *
 * POST { items: [{ slug, qty }] }  →  { url } for Stripe's hosted checkout.
 *
 * This is the switch behind shop/assets/shop-config.js → mode: 'stripe'.
 * Required environment variables (Site configuration → Environment variables):
 *   STRIPE_SECRET_KEY  – sk_live_… or sk_test_…
 *   URL                – set automatically by Netlify (used for success/cancel links)
 *
 * Prices come from shop/products.json on the server, never from the browser,
 * so a customer cannot change what a stone costs.
 */

const PRODUCTS_PATH = '/shop/products.json';
const CURRENCY = 'usd';

function json(statusCode, body) {
  return {
    statusCode,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
    body: JSON.stringify(body)
  };
}

function siteUrl(event) {
  if (process.env.URL) return process.env.URL.replace(/\/$/, '');
  const host = (event.headers && (event.headers.host || event.headers.Host)) || '';
  return host ? 'https://' + host : '';
}

exports.handler = async (event) => {
  if (event.httpMethod === 'OPTIONS') {
    return { statusCode: 204, headers: { 'Access-Control-Allow-Methods': 'POST' }, body: '' };
  }
  if (event.httpMethod !== 'POST') {
    return json(405, { ok: false, error: 'method_not_allowed' });
  }

  const secret = process.env.STRIPE_SECRET_KEY;
  if (!secret) {
    return json(501, {
      ok: false,
      configured: false,
      error: 'stripe_not_configured',
      hint: 'Set STRIPE_SECRET_KEY in Netlify environment variables, then set mode to "stripe" in shop-config.js.'
    });
  }

  let body;
  try {
    body = JSON.parse(event.body || '{}');
  } catch (error) {
    return json(400, { ok: false, error: 'bad_json' });
  }
  const wanted = Array.isArray(body.items) ? body.items : [];
  if (!wanted.length) return json(400, { ok: false, error: 'empty_cart' });

  const base = siteUrl(event);
  const catalogueResponse = await fetch(base + PRODUCTS_PATH);
  if (!catalogueResponse.ok) return json(502, { ok: false, error: 'catalogue_unavailable' });
  const catalogue = await catalogueResponse.json();
  const bySlug = {};
  (catalogue.products || []).forEach((product) => {
    const slug =
      product.slug ||
      String(product.name || '')
        .toLowerCase()
        .replace(/&/g, 'and')
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '');
    bySlug[slug] = product;
  });

  const params = new URLSearchParams();
  params.set('mode', 'payment');
  params.set('success_url', base + '/shop/checkout.html?paid=1');
  params.set('cancel_url', base + '/shop/cart.html');
  params.set('shipping_address_collection[allowed_countries][0]', 'US');
  params.set('billing_address_collection', 'auto');

  let line = 0;
  let subtotal = 0;
  for (const item of wanted) {
    const product = bySlug[item && item.slug];
    const qty = Math.min(Math.max(parseInt(item && item.qty, 10) || 0, 1), 20);
    if (!product || product.in_stock === false) continue;
    const amount = Math.round(Number(product.price) * 100);
    if (!Number.isFinite(amount) || amount <= 0) continue;
    subtotal += amount * qty;

    params.set(`line_items[${line}][quantity]`, String(qty));
    params.set(`line_items[${line}][price_data][currency]`, CURRENCY);
    params.set(`line_items[${line}][price_data][unit_amount]`, String(amount));
    params.set(`line_items[${line}][price_data][product_data][name]`, String(product.name).slice(0, 120));
    if (product.image && /^https?:\/\//.test(product.image)) {
      params.set(`line_items[${line}][price_data][product_data][images][0]`, product.image);
    } else if (product.image) {
      params.set(`line_items[${line}][price_data][product_data][images][0]`, base + product.image);
    }
    line += 1;
  }

  if (!line) return json(400, { ok: false, error: 'nothing_available' });

  // Same shipping rule the cart shows: free over $75, otherwise $6 flat.
  if (subtotal < 7500) {
    params.set('shipping_options[0][shipping_rate_data][type]', 'fixed_amount');
    params.set('shipping_options[0][shipping_rate_data][fixed_amount][amount]', '600');
    params.set('shipping_options[0][shipping_rate_data][fixed_amount][currency]', CURRENCY);
    params.set('shipping_options[0][shipping_rate_data][display_name]', 'Standard shipping (3–5 business days)');
  }

  const response = await fetch('https://api.stripe.com/v1/checkout/sessions', {
    method: 'POST',
    headers: {
      Authorization: 'Bearer ' + secret,
      'Content-Type': 'application/x-www-form-urlencoded'
    },
    body: params.toString()
  });

  const session = await response.json();
  if (!response.ok || !session.url) {
    return json(502, { ok: false, configured: true, error: (session.error && session.error.message) || 'stripe_error' });
  }

  return json(200, { ok: true, url: session.url, id: session.id });
};
