/**
 * Sacred HaLo — order request endpoint (Netlify Function)
 *
 * Receives the shop's order-request payload and emails it to Heather.
 * Required environment variables (Site configuration → Environment variables):
 *   RESEND_API_KEY  – API key from resend.com
 *   ORDER_FROM      – verified sender, e.g. "Sacred HaLo Shop <shop@sacredhaloconnection.com>"
 *   ORDER_TO        – where orders go, e.g. "hello@sacredhaloconnection.com"
 *
 * Without RESEND_API_KEY this answers 501 and the shop falls back to the
 * customer's own mail app (a pre-filled email), so checkout never dead-ends.
 */

const { readCatalogue, findProduct } = require('./_catalogue');

const DEFAULT_TO = 'hello@sacredhaloconnection.com';

function json(statusCode, body) {
  return {
    statusCode,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
    body: JSON.stringify(body)
  };
}

function text(value, max = 500) {
  return String(value == null ? '' : value).replace(/[\r\n]+/g, ' ').trim().slice(0, max);
}

function money(cents) {
  return '$' + (cents / 100).toFixed(2);
}

function totals(items) {
  const subtotal = items.reduce((sum, item) => sum + item.unit, 0);
  return subtotal;
}

function buildEmail(order, subtotal, shipping, total) {
  const c = order.customer || {};
  const a = order.address || {};
  const lines = [
    'Sacred HaLo — crystal order request',
    'Order ' + order.ref,
    'Placed ' + (order.placedAt || new Date().toISOString()),
    '',
    'ITEMS',
    ...order.items.map(
      (item) =>
        item.qty + ' × ' + item.name + ' — ' + money(item.unitPrice) + ' each — ' + money(item.unit)
    ),
    '',
    'Subtotal: ' + money(subtotal),
    'Shipping: ' + (shipping === 0 ? (order.fulfillment === 'pickup' ? 'Local pickup' : 'Free') : money(shipping)),
    'Total: ' + money(total),
    '',
    'CUSTOMER',
    'Name: ' + c.firstName + ' ' + c.lastName,
    'Email: ' + c.email,
    c.phone ? 'Phone: ' + c.phone : null,
    'Fulfillment: ' + (order.fulfillment === 'pickup' ? 'Local pickup (Treasure Valley)' : 'Ship to address'),
    order.fulfillment === 'ship'
      ? 'Address: ' + [a.line1, a.line2, a.city, a.state, a.zip, a.country].filter(Boolean).join(', ')
      : null,
    order.notes ? '' : null,
    order.notes ? 'Notes: ' + order.notes : null,
    '',
    'Reply to this email to confirm the order and send the payment link.'
  ];
  return lines.filter((line) => line !== null).join('\n');
}

exports.handler = async (event) => {
  if (event.httpMethod === 'OPTIONS') {
    return { statusCode: 204, headers: { 'Access-Control-Allow-Methods': 'POST' }, body: '' };
  }
  if (event.httpMethod !== 'POST') {
    return json(405, { ok: false, error: 'method_not_allowed' });
  }

  let order;
  try {
    order = JSON.parse(event.body || '{}');
  } catch (error) {
    return json(400, { ok: false, error: 'bad_json' });
  }

  const customer = order.customer || {};
  const items = Array.isArray(order.items) ? order.items : [];
  if (!items.length || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(String(customer.email || ''))) {
    return json(400, { ok: false, error: 'invalid_order' });
  }

  // Recompute money on the server from the live catalogue — never trust the
  // browser's prices. If the catalogue is unreachable, fall back to what the
  // shop posted so an order is never lost.
  let catalogue = [];
  try {
    catalogue = (await readCatalogue(event)).products;
  } catch (error) {
    catalogue = [];
  }

  const safeItems = items
    .filter((item) => item && Number(item.qty) > 0)
    .map((item) => {
      const product = findProduct(catalogue, item.slug);
      const qty = Math.min(Number(item.qty), 20);
      const unitPrice = product ? Math.round(Number(product.price) * 100) : Math.round(Number(item.price) * 100);
      return {
        name: text(product ? product.name : item.name, 120),
        qty,
        unit: unitPrice * qty,
        unitPrice
      };
    })
    .filter((item) => item.unit > 0);
  const subtotal = totals(safeItems);
  const shipping = order.fulfillment === 'pickup' ? 0 : subtotal >= 7500 ? 0 : 600;
  const total = subtotal + shipping;

  const clean = {
    ref: text(order.ref, 24) || 'SH-' + Date.now().toString(36).toUpperCase(),
    placedAt: text(order.placedAt, 40),
    items: safeItems,
    customer: {
      firstName: text(customer.firstName, 80),
      lastName: text(customer.lastName, 80),
      email: text(customer.email, 160),
      phone: text(customer.phone, 40)
    },
    fulfillment: order.fulfillment === 'pickup' ? 'pickup' : 'ship',
    address: {
      line1: text((order.address || {}).line1, 160),
      line2: text((order.address || {}).line2, 160),
      city: text((order.address || {}).city, 80),
      state: text((order.address || {}).state, 40),
      zip: text((order.address || {}).zip, 12),
      country: text((order.address || {}).country, 60) || 'United States'
    },
    notes: text(order.notes, 600),
    subtotal,
    shipping,
    total
  };

  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey) {
    return json(501, {
      ok: false,
      configured: false,
      error: 'email_not_configured',
      hint: 'Set RESEND_API_KEY, ORDER_FROM and ORDER_TO in Netlify environment variables.'
    });
  }

  const response = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: 'Bearer ' + apiKey,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      from: process.env.ORDER_FROM || 'Sacred HaLo <onboarding@resend.dev>',
      to: [process.env.ORDER_TO || DEFAULT_TO],
      reply_to: clean.customer.email,
      subject: 'Crystal order request ' + clean.ref + ' — ' + clean.customer.firstName + ' ' + clean.customer.lastName,
      text: buildEmail(clean, clean.subtotal, clean.shipping, clean.total)
    })
  });

  if (!response.ok) {
    return json(502, { ok: false, configured: true, error: 'send_failed' });
  }

  return json(200, { ok: true, emailed: true, ref: clean.ref, total: clean.total });
};
